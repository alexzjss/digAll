from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

import numpy as np

from digall import db, rank
from digall.models import CATEGORIES

LONG_HALF_LIFE_DAYS = 30.0
SHORT_HALF_LIFE_HOURS = 6.0
SHORT_LOOKBACK = timedelta(days=2)
SHORT_MIN_SIGNALS = 3
MAX_LONG_SLOTS = 5


@dataclass(frozen=True)
class Signal:
    embedding: np.ndarray
    base: float
    created_at: datetime


@dataclass(frozen=True)
class InterestSlot:
    horizon: str
    slot: int
    embedding: np.ndarray
    weight: float
    label: str | None


def decay_weight(base: float, age_days: float, half_life_days: float) -> float:
    return float(base * 0.5 ** (max(0.0, age_days) / half_life_days))


def _unit(vector: np.ndarray) -> np.ndarray:
    vector = np.asarray(vector, dtype=np.float32)
    return vector / max(float(np.linalg.norm(vector)), 1e-9)


def spherical_kmeans(
    X: np.ndarray,
    k: int,
    weights: np.ndarray | None = None,
    max_iter: int = 100,
) -> tuple[np.ndarray, np.ndarray]:
    X = np.asarray(X, dtype=np.float32)
    X = X / np.maximum(np.linalg.norm(X, axis=1, keepdims=True), 1e-9)
    k = max(1, min(int(k), len(X)))
    weights = np.ones(len(X), dtype=np.float32) if weights is None else np.asarray(weights, dtype=np.float32)
    centers = [X[0]]
    while len(centers) < k:
        similarities = X @ np.asarray(centers).T
        nearest = similarities.max(axis=1)
        centers.append(X[int(np.argmin(nearest))])
    centers = np.asarray(centers, dtype=np.float32)
    assignments = np.full(len(X), -1, dtype=np.int32)
    for _ in range(max_iter):
        updated_assignments = np.argmax(X @ centers.T, axis=1)
        updated_centers = centers.copy()
        for cluster in range(k):
            mask = updated_assignments == cluster
            if mask.any():
                updated_centers[cluster] = _unit((X[mask] * weights[mask, None]).sum(axis=0))
        if np.array_equal(assignments, updated_assignments) and np.allclose(centers, updated_centers):
            assignments = updated_assignments
            centers = updated_centers
            break
        assignments = updated_assignments
        centers = updated_centers
    return assignments, centers


def _nearest_label(vector: np.ndarray, keywords) -> str | None:
    if not keywords:
        return None
    vectors = np.asarray([db._np(row[1]) for row in keywords], dtype=np.float32)
    vectors = vectors / np.maximum(np.linalg.norm(vectors, axis=1, keepdims=True), 1e-9)
    index = int(np.argmax(vectors @ _unit(vector)))
    return keywords[index][0]


def build_interests(
    signals: list[Signal],
    profile_vec: np.ndarray | None,
    keywords,
    now: datetime | None = None,
) -> list[InterestSlot]:
    now = now or datetime.now(timezone.utc)
    long_rows: list[tuple[np.ndarray, float]] = []
    short_rows: list[tuple[np.ndarray, float]] = []
    for signal in signals:
        age_days = max(0.0, (now - signal.created_at).total_seconds() / 86400)
        long_weight = decay_weight(signal.base, age_days, LONG_HALF_LIFE_DAYS)
        long_rows.append((_unit(signal.embedding), long_weight))
        if now - signal.created_at <= SHORT_LOOKBACK:
            short_weight = decay_weight(signal.base, age_days, SHORT_HALF_LIFE_HOURS / 24)
            short_rows.append((_unit(signal.embedding), short_weight))

    slots: list[InterestSlot] = []
    positive = [(vector, weight) for vector, weight in long_rows if weight > 0]
    negative = [(vector, abs(weight)) for vector, weight in long_rows if weight < 0]
    if positive:
        X = np.asarray([vector for vector, _ in positive], dtype=np.float32)
        weights = np.asarray([weight for _, weight in positive], dtype=np.float32)
        k = max(1, min(MAX_LONG_SLOTS, math.ceil(len(positive) / 8)))
        assignments, _ = spherical_kmeans(X, k, weights)
        total_weight = float(weights.sum()) or 1.0
        for cluster in range(int(assignments.max()) + 1):
            mask = assignments == cluster
            if not mask.any():
                continue
            cluster_weights = weights[mask]
            centroid = _unit((X[mask] * cluster_weights[:, None]).sum(axis=0))
            if negative:
                neg_vectors = np.asarray([vector for vector, _ in negative], dtype=np.float32)
                neg_weights = np.asarray([weight for _, weight in negative], dtype=np.float32)
                nearest = np.argsort(-(neg_vectors @ centroid), kind="stable")[: max(1, int(mask.sum()))]
                negative_mean = _unit((neg_vectors[nearest] * neg_weights[nearest, None]).sum(axis=0))
                centroid = _unit(centroid - 0.3 * negative_mean)
            slots.append(
                InterestSlot(
                    horizon="long",
                    slot=cluster,
                    embedding=centroid,
                    weight=float(cluster_weights.sum() / total_weight),
                    label=_nearest_label(centroid, keywords),
                )
            )
    elif not signals and profile_vec is not None:
        profile = _unit(profile_vec)
        slots.append(
            InterestSlot(
                horizon="long",
                slot=0,
                embedding=profile,
                weight=1.0,
                label=_nearest_label(profile, keywords),
            )
        )

    if len(short_rows) >= SHORT_MIN_SIGNALS:
        vectors = np.asarray([vector for vector, _ in short_rows], dtype=np.float32)
        weights = np.asarray([weight for _, weight in short_rows], dtype=np.float32)
        short_vector = (vectors * weights[:, None]).sum(axis=0)
        if np.linalg.norm(short_vector) > 1e-8:
            short_vector = _unit(short_vector)
            slots.append(
                InterestSlot(
                    horizon="short",
                    slot=0,
                    embedding=short_vector,
                    weight=float(np.abs(weights).sum()),
                    label=_nearest_label(short_vector, keywords),
                )
            )
    return slots


def run(conn, now: datetime | None = None) -> int:
    now = now or datetime.now(timezone.utc)
    keywords = conn.execute(
        "select label_pt, embedding from public.keywords where embedding is not null order by slug"
    ).fetchall()
    rows = conn.execute(
        """select r.user_id, i.embedding, r.rating, r.created_at
             from public.ratings r
             join public.items i on i.id = r.item_id
            where i.embedding is not null and i.kind <> 'music'
           union all
           select e.user_id, i.embedding,
                  case
                    when e.kind in ('click', 'expand') then 2
                    when e.kind = 'view' and e.value >= 8 then 3
                    when e.kind = 'view' and e.value < 2 then 4
                  end,
                  e.created_at
             from public.events e
             join public.items i on i.id = e.item_id
            where i.embedding is not null and i.kind <> 'music'
              and (e.kind in ('click', 'expand') or (e.kind = 'view' and (e.value >= 8 or e.value < 2)))
              and not exists (
                select 1 from public.ratings r2
                 where r2.user_id = e.user_id and r2.item_id = e.item_id and r2.rating = -1
              )"""
    ).fetchall()
    profile_rows = conn.execute("select id, embedding from public.profiles").fetchall()
    profiles = {row[0]: db._np(row[1]) for row in profile_rows}
    users = db.users(conn)
    by_user: dict[str, list[Signal]] = {}
    for uid, vector, value, created_at in rows:
        if value == 1:
            base = 1.0
        elif value == -1:
            base = -0.5
        elif value == 2:
            base = 0.3
        elif value == 3:
            base = 0.2
        else:
            base = -0.2
        by_user.setdefault(str(uid), []).append(Signal(db._np(vector), base, created_at))

    total = 0
    for uid, _, categories in users:
        uid_key = str(uid)
        slots = build_interests(by_user.get(uid_key, []), profiles.get(uid), keywords, now)
        conn.execute("delete from public.user_interests where user_id=%s", (uid,))
        with conn.cursor() as cur:
            cur.executemany(
                """insert into public.user_interests
                     (user_id, horizon, slot, embedding, weight, label, updated_at)
                   values (%s, %s, %s, %s, %s, %s, now())""",
                [(uid, row.horizon, row.slot, row.embedding, row.weight, row.label) for row in slots],
            )
        enabled = [kind for kind in CATEGORIES if kind in (categories or CATEGORIES)]
        state = db.user_state(conn, uid, enabled)
        rate = rank.explore_rate(state.explore_stats)
        general = rank.interest_vector(state)
        vectors = {"all": general} | {kind: rank.category_vector(state, kind, general) for kind in CATEGORIES}
        db.write_user_vectors(conn, uid, vectors, rate)
        total += len(slots)
    return total
