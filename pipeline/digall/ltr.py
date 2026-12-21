from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import numpy as np
from lightgbm import LGBMClassifier, early_stopping
from sklearn.metrics import log_loss, roc_auc_score
from sklearn.metrics import ndcg_score

from psycopg.types.json import Jsonb

OUTCOME_WINDOW = timedelta(hours=24)
TRAINING_WINDOW = timedelta(days=60)
VALIDATION_FRACTION = 0.20
MIN_TRAIN_ROWS = 300
MIN_VALIDATION_ROWS = 50
FEATURES_PATH = Path(__file__).resolve().parents[2] / "packages" / "core" / "src" / "rank" / "features.json"
LOCAL_TZ = ZoneInfo("America/Sao_Paulo")


@dataclass(frozen=True)
class Outcome:
    kind: str
    value: float
    occurred_at: datetime


@dataclass
class TrainingResult:
    model: LGBMClassifier | None
    metrics: dict
    n_train: int
    n_validation: int
    activate: bool


def feature_order() -> list[str]:
    return json.loads(FEATURES_PATH.read_text())


def derive_label(outcomes: list[Outcome]) -> tuple[int, float, str] | None:
    has_rating = any(row.kind == "rating" for row in outcomes)
    eligible: list[tuple[datetime, int, int, float, str]] = []
    for row in outcomes:
        if row.kind == "rating":
            label = 1 if row.value == 1 else 0 if row.value == -1 else None
            if label is not None:
                eligible.append((row.occurred_at, 0, label, 1.0, "rating"))
        elif row.kind in ("click", "expand"):
            eligible.append((row.occurred_at, 1, 1, 0.4, row.kind))
        elif row.kind == "dwell" and row.value > 30:
            eligible.append((row.occurred_at, 1, 1, 0.4, row.kind))
        elif row.kind == "view" and row.value < 2:
            eligible.append((row.occurred_at, 1, 0, 0.4, row.kind))
        elif row.kind == "view" and row.value >= 8 and not has_rating:
            eligible.append((row.occurred_at, 1, 1, 0.4, row.kind))
    if not eligible:
        return None
    _, _, label, weight, kind = min(eligible, key=lambda row: (row[0], row[1]))
    return label, weight, kind


def baseline_probability(features: np.ndarray, names: list[str]) -> np.ndarray:
    values = np.asarray(features, dtype=np.float64)
    if values.ndim == 1:
        values = values.reshape(1, -1)
    indexes = {name: index for index, name in enumerate(names)}

    def column(name: str) -> np.ndarray:
        return values[:, indexes[name]]

    score = (
        1.0 * column("cos_long_max")
        + 0.5 * column("cos_short")
        + 0.4 * column("cos_profile")
        - 0.6 * column("cos_avoid")
        - 0.08 * column("age_hours_log")
        + 0.5 * (column("arm_topic_mean") - 0.5)
        + 0.3 * (column("arm_source_mean") - 0.5)
        + 0.2 * column("pop_like_rate")
        + 0.05 * column("story_n_sources")
        + 0.03 * column("followee_likes")
        + 0.6 * column("session_like_sim")
        - 0.6 * column("session_dislike_sim")
    )
    scaled = 3 * score
    return 1 / (1 + np.exp(-np.clip(scaled, -60, 60)))


def _ranking_ndcg(labels, scores, users, served_at) -> float:
    groups: dict[tuple[str, object], list[int]] = {}
    for index, (uid, timestamp) in enumerate(zip(users, served_at)):
        day = timestamp.astimezone(LOCAL_TZ).date() if timestamp.tzinfo else timestamp.date()
        groups.setdefault((str(uid), day), []).append(index)
    values = []
    for indexes in groups.values():
        target = np.asarray(labels)[indexes]
        if len(indexes) >= 2 and np.any(target > 0):
            values.append(float(ndcg_score(target.reshape(1, -1), np.asarray(scores)[indexes].reshape(1, -1), k=8)))
    return float(np.mean(values)) if values else 0.0


def _first_impressions(rows):
    first_by_user_item = {}
    for row in rows:
        impression_id, user_id, item_id, served_at, _ = row
        key = (user_id, item_id)
        previous = first_by_user_item.get(key)
        if previous is None or (served_at, impression_id) < (previous[3], previous[0]):
            first_by_user_item[key] = row
    return sorted(first_by_user_item.values(), key=lambda row: (row[3], row[0]))


def train_evaluate(
    X,
    y,
    weights,
    users,
    served_at,
    names: list[str],
) -> TrainingResult:
    X = np.asarray(X, dtype=np.float32)
    y = np.asarray(y, dtype=np.int32)
    weights = np.asarray(weights, dtype=np.float32)
    order = np.asarray(sorted(range(len(served_at)), key=lambda index: (served_at[index], index)))
    X, y, weights = X[order], y[order], weights[order]
    users = [users[index] for index in order]
    served_at = [served_at[index] for index in order]
    split = int(len(y) * (1 - VALIDATION_FRACTION))
    n_train, n_validation = split, len(y) - split
    if n_train < MIN_TRAIN_ROWS or n_validation < MIN_VALIDATION_ROWS:
        return TrainingResult(None, {}, n_train, n_validation, False)

    X_train, X_validation = X[:split], X[split:]
    y_train, y_validation = y[:split], y[split:]
    train_weights, validation_weights = weights[:split], weights[split:]
    model = LGBMClassifier(
        n_estimators=300,
        learning_rate=0.05,
        num_leaves=15,
        min_child_samples=20,
        subsample=0.8,
        colsample_bytree=0.8,
        random_state=42,
        verbosity=-1,
    )
    model.fit(
        X_train,
        y_train,
        sample_weight=train_weights,
        feature_name=names,
        eval_set=[(X_validation, y_validation)],
        eval_sample_weight=[validation_weights],
        eval_metric="binary_logloss",
        callbacks=[early_stopping(30, verbose=False)],
    )
    lgbm_prob = model.predict_proba(X_validation)[:, 1]
    linear_prob = baseline_probability(X_validation, names)
    if len(np.unique(y_validation)) == 2:
        auc_lgbm = float(roc_auc_score(y_validation, lgbm_prob, sample_weight=validation_weights))
        auc_linear = float(roc_auc_score(y_validation, linear_prob, sample_weight=validation_weights))
    else:
        auc_lgbm = None
        auc_linear = None
    metrics = {
        "auc_lgbm": auc_lgbm,
        "auc_linear": auc_linear,
        "logloss_lgbm": float(log_loss(y_validation, lgbm_prob, sample_weight=validation_weights, labels=[0, 1])),
        "logloss_linear": float(log_loss(y_validation, linear_prob, sample_weight=validation_weights, labels=[0, 1])),
        "ndcg_at_8_lgbm": _ranking_ndcg(y_validation, lgbm_prob, users[split:], served_at[split:]),
        "ndcg_at_8_linear": _ranking_ndcg(y_validation, linear_prob, users[split:], served_at[split:]),
        "n_validation": n_validation,
    }
    importance = model.booster_.feature_importance(importance_type="gain")
    metrics["top_features"] = [
        {"name": names[index], "importance": float(importance[index])}
        for index in np.argsort(-importance, kind="stable")[:10]
        if importance[index] > 0
    ]
    activate = (
        auc_lgbm is not None
        and auc_linear is not None
        and n_train >= MIN_TRAIN_ROWS
        and n_validation >= MIN_VALIDATION_ROWS
        and auc_lgbm >= auc_linear
    )
    return TrainingResult(model, metrics, n_train, n_validation, activate)


def _labeled_rows(conn, now: datetime):
    names = feature_order()
    rows = conn.execute(
        """select id, user_id, item_id, served_at, features
             from public.impressions
            where served_at > %s and features is not null
            order by served_at, id""",
        (now - TRAINING_WINDOW,),
    ).fetchall()
    rows = _first_impressions(rows)
    if not rows:
        return []
    impression_ids = [row[0] for row in rows]
    feedback = conn.execute(
        """select imp.id, r.created_at, 'rating'::text as kind, r.rating::double precision as value
             from public.impressions imp
             join public.ratings r on r.user_id = imp.user_id and r.item_id = imp.item_id
            where imp.id = any(%s)
              and imp.served_at > %s
              and r.created_at > imp.served_at
              and r.created_at <= imp.served_at + interval '24 hours'
           union all
           select imp.id, e.created_at, e.kind, coalesce(e.value, 0)::double precision
             from public.impressions imp
             join public.events e on e.user_id = imp.user_id and e.item_id = imp.item_id
            where imp.id = any(%s)
              and imp.served_at > %s
              and e.created_at > imp.served_at
              and e.created_at <= imp.served_at + interval '24 hours'
              and e.kind in ('click', 'expand', 'dwell', 'view')
            order by 1, 2""",
        (impression_ids, now - TRAINING_WINDOW, impression_ids, now - TRAINING_WINDOW),
    ).fetchall()
    outcomes: dict[int, list[Outcome]] = {}
    for impression_id, occurred_at, kind, value in feedback:
        outcomes.setdefault(impression_id, []).append(Outcome(kind, float(value), occurred_at))

    labeled = []
    for impression_id, uid, item_id, served_at, features in rows:
        result = derive_label(outcomes.get(impression_id, []))
        if result is not None and len(features) == len(names):
            label, weight, _ = result
            labeled.append((uid, item_id, served_at, np.asarray(features, dtype=np.float32), label, weight))
    return labeled


def run(conn, now: datetime | None = None) -> dict:
    now = now or datetime.now(timezone.utc)
    rows = _labeled_rows(conn, now)
    if not rows:
        return {"n_train": 0, "n_validation": 0, "activated": False}
    names = feature_order()
    result = train_evaluate(
        [row[3] for row in rows],
        [row[4] for row in rows],
        [row[5] for row in rows],
        [row[0] for row in rows],
        [row[2] for row in rows],
        names,
    )
    if result.activate and result.model is not None:
        model_json = result.model.booster_.dump_model()
        version = f"lgbm-{now:%Y%m%d-%H%M}"
        conn.execute("update public.rank_models set active = false where active")
        conn.execute(
            """insert into public.rank_models (version, features, model, metrics, n_train, active)
               values (%s, %s, %s, %s, %s, true)
               on conflict (version) do update
                 set created_at=now(), features=excluded.features, model=excluded.model,
                     metrics=excluded.metrics, n_train=excluded.n_train, active=true""",
            (version, names, Jsonb(model_json), Jsonb(result.metrics), result.n_train),
        )
    return {
        "n_train": result.n_train,
        "n_validation": result.n_validation,
        "activated": result.activate,
        **result.metrics,
    }
