#!/usr/bin/env python3
"""Run a local-only, multi-user Rank v2 simulation against the running app."""
from __future__ import annotations

import argparse
import json
import math
import os
import secrets
import sys
import urllib.error
import urllib.parse
import urllib.request
import zlib
from collections import Counter
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np

SUPABASE_URL = os.environ.get("SUPABASE_URL", "").rstrip("/")
NEXT_APP_URL = os.environ.get("NEXT_APP_URL", "http://127.0.0.1:3000").rstrip("/")
ANON_KEY = os.environ.get("SUPABASE_ANON_KEY") or os.environ.get("NEXT_PUBLIC_SUPABASE_ANON_KEY", "")
SERVICE_KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
DATABASE_URL = os.environ.get("DATABASE_URL", "")
OUTPUT_PATH = Path("/home/ubuntu/artifacts/pr2/simulation.json")
SEED = 20261221
ROUNDS = int(os.environ.get("RANK_V2_SIMULATION_ROUNDS", "3"))
ITEMS_PER_USER_PER_ROUND = int(os.environ.get("RANK_V2_SIMULATION_ITEMS_PER_ROUND", "64"))
PAGE_SIZE = 8
KINDS_PER_TOPIC = {"news": 50, "paper": 17, "video": 17, "book": 16}
POLICIES = ("exploit", "thompson", "trending", "developing", "social", "fresh")
TOPIC_WEIGHTS = (
    (0.42, 0.24, 0.10, 0.08, 0.06, 0.04, 0.03, 0.03),
    (0.03, 0.06, 0.42, 0.24, 0.10, 0.06, 0.05, 0.04),
    (0.04, 0.06, 0.08, 0.07, 0.10, 0.25, 0.36, 0.04),
)
SOURCE_BIAS_INDEXES = (0, 4, 8)
USER_NAMES = ("Lia", "Caio", "Bia")
ALLOWED_HOSTS = {"localhost", "127.0.0.1"}


def require_local_targets() -> None:
    for name, value in (
        ("SUPABASE_URL", SUPABASE_URL),
        ("DATABASE_URL", DATABASE_URL),
        ("NEXT_APP_URL", NEXT_APP_URL),
    ):
        parsed = urllib.parse.urlsplit(value)
        if parsed.hostname not in ALLOWED_HOSTS:
            raise RuntimeError(
                f"{name} must point to localhost or 127.0.0.1; refusing to use a non-local service."
            )
    if not ANON_KEY or not SERVICE_KEY:
        raise RuntimeError("Set the local SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY.")


def load_pipeline_modules() -> None:
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    global arms, db, interests, ltr
    from digall import arms, db, interests, ltr


def request_json(method: str, url: str, body=None, headers=None):
    request_headers = {"Accept": "application/json"}
    if body is not None:
        request_headers["Content-Type"] = "application/json"
    request_headers.update(headers or {})
    payload = json.dumps(body).encode() if body is not None else None
    request = urllib.request.Request(url, data=payload, method=method, headers=request_headers)
    try:
        with urllib.request.urlopen(request, timeout=45) as response:
            raw = response.read()
    except urllib.error.HTTPError as error:
        detail = error.read().decode("utf-8", errors="replace")[:500]
        raise RuntimeError(
            f"{method} {urllib.parse.urlsplit(url).path} returned {error.code}: {detail}"
        ) from error
    return json.loads(raw) if raw else None


def auth_headers(token: str, anon_key: str = ANON_KEY) -> dict[str, str]:
    return {"apikey": anon_key, "Authorization": f"Bearer {token}"}


def rest_url(resource: str, params: dict[str, str] | None = None) -> str:
    url = f"{SUPABASE_URL}/rest/v1/{resource}"
    return f"{url}?{urllib.parse.urlencode(params or {}, safe='(),.*:')}" if params else url


def rest_get(resource: str, params: dict[str, str], token: str):
    return request_json("GET", rest_url(resource, params), headers=auth_headers(token))


def rest_write(
    method: str,
    resource: str,
    params: dict[str, str],
    rows,
    token: str,
    prefer: str = "return=minimal",
):
    return request_json(
        method,
        rest_url(resource, params),
        body=rows,
        headers={**auth_headers(token), "Prefer": prefer},
    )


def unit(vector: np.ndarray) -> np.ndarray:
    vector = np.asarray(vector, dtype=np.float32)
    return vector / max(float(np.linalg.norm(vector)), 1e-9)


def partition_story_items(topic_index: int) -> list[int]:
    sizes = [3, 3, 3, 3] if topic_index < 4 else [3, 3, 3, 4]
    members: list[int] = []
    start = 0
    for size in sizes:
        members.extend(range(start, start + size))
        start += size
    return members


def build_catalog(run_id: str, now: datetime) -> tuple[list[dict], list[dict], np.ndarray, list[str], list[str]]:
    rng = np.random.default_rng(SEED)
    centroids = np.asarray([unit(rng.normal(size=384)) for _ in range(8)], dtype=np.float32)
    topics = [f"sim-topic-{run_id}-{index + 1:02d}" for index in range(8)]
    sources = [f"sim:{run_id}:source-{index + 1:02d}" for index in range(12)]
    records: list[dict] = []
    stories: list[dict] = []
    story_lookup: dict[tuple[int, int], tuple[int, int, np.ndarray]] = {}

    for topic_index, topic in enumerate(topics):
        group_members = partition_story_items(topic_index)
        group_sizes = [3, 3, 3, 3] if topic_index < 4 else [3, 3, 3, 4]
        offset = 0
        for group_index, group_size in enumerate(group_sizes):
            story_noise = unit(rng.normal(size=384))
            group_id = len(stories)
            stories.append({"id": group_id, "topic": topic, "members": []})
            for member_index in range(group_size):
                local_index = offset + member_index
                story_lookup[(topic_index, local_index)] = (group_id, member_index, story_noise)
            offset += group_size
        if len(group_members) != sum(group_sizes):
            raise RuntimeError("Synthetic story-group construction did not match the requested item count.")

        for kind, count in KINDS_PER_TOPIC.items():
            for local_index in range(count):
                group = story_lookup.get((topic_index, local_index)) if kind == "news" else None
                individual_noise = unit(rng.normal(size=384))
                if group:
                    group_id, member_index, story_noise = group
                    noise = unit(0.75 * story_noise + 0.25 * individual_noise)
                    source = sources[(group_id * 4 + member_index) % len(sources)]
                else:
                    noise = individual_noise
                    source = sources[int(rng.integers(0, len(sources)))]
                embedding = unit(centroids[topic_index] + 0.35 * noise)
                fetched_at = now - timedelta(hours=float(rng.uniform(0, 6 * 24)))
                item_index = len(records)
                record = {
                    "url": f"https://simulation.local/{run_id}/{kind}/{item_index:04d}",
                    "source": source,
                    "kind": kind,
                    "title": f"{kind.title()} sintético: tema {topic_index + 1}, pauta {local_index + 1}",
                    "summary": (
                        f"Conteúdo de demonstração sobre o tema sintético {topic_index + 1}; "
                        "dados gerados localmente para avaliar a adaptação do ranking."
                    ),
                    "author": f"Equipe de {source.rsplit('-', 1)[-1]}",
                    "published_at": fetched_at - timedelta(hours=float(rng.uniform(0, 12))),
                    "fetched_at": fetched_at,
                    "embedding": embedding,
                    "image_url": None,
                    "topic": topic,
                    "area": f"sim-area-{topic_index % 4 + 1}",
                    "topic_sim": float(np.dot(embedding, centroids[topic_index])),
                    "topic_index": topic_index,
                    "story_group": group[0] if group else None,
                }
                records.append(record)
                if group:
                    stories[group[0]]["members"].append(item_index)

    if len(records) != 800 or sum(row["kind"] == "news" for row in records) != 400:
        raise RuntimeError("Synthetic catalog must contain 800 items with 400 news items.")
    return records, stories, centroids, topics, sources


def reset_previous_simulation(conn) -> None:
    conn.execute(
        """delete from public.ratings
            where user_id in (
              select id from auth.users
               where email like 'rank-v2-sim-%@example.test'
                  or email like 'rank-v2-demo-%@example.test'
            )"""
    )
    conn.execute(
        """delete from public.events
            where user_id in (
              select id from auth.users
               where email like 'rank-v2-sim-%@example.test'
                  or email like 'rank-v2-demo-%@example.test'
            )"""
    )
    conn.execute(
        """delete from auth.users
            where email like 'rank-v2-sim-%@example.test'
               or email like 'rank-v2-demo-%@example.test'"""
    )
    conn.execute("delete from public.items where source like 'sim:%'")
    conn.execute("delete from public.stories where title like 'sim:%'")
    conn.execute("delete from public.keywords where slug like 'sim-topic-%'")
    conn.execute("delete from public.global_arms")
    conn.execute("delete from public.rank_models")


def insert_catalog(
    conn,
    run_id: str,
    records: list[dict],
    stories: list[dict],
    centroids: np.ndarray,
    topics: list[str],
) -> None:
    for topic_index, topic in enumerate(topics):
        conn.execute(
            """insert into public.keywords
                 (slug, label_en, label_pt, area, aliases, source, embedding)
               values (%s, %s, %s, %s, '{}', 'curated', %s)
               on conflict (slug) do update
                 set label_en=excluded.label_en, label_pt=excluded.label_pt,
                     area=excluded.area, embedding=excluded.embedding""",
            (
                topic,
                f"Synthetic topic {topic_index + 1}",
                f"Tema simulado {topic_index + 1}",
                f"Área simulada {topic_index % 4 + 1}",
                centroids[topic_index],
            ),
        )

    for record in records:
        item_id = conn.execute(
            """insert into public.items
                 (url, source, kind, title, summary, author, published_at, fetched_at,
                  embedding, image_url, topic, area, topic_sim)
               values (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
               returning id""",
            (
                record["url"],
                record["source"],
                record["kind"],
                record["title"],
                record["summary"],
                record["author"],
                record["published_at"],
                record["fetched_at"],
                record["embedding"],
                record["image_url"],
                record["topic"],
                record["area"],
                record["topic_sim"],
            ),
        ).fetchone()[0]
        record["id"] = int(item_id)

    for story in stories:
        members = [records[index] for index in story["members"]]
        centroid = unit(np.mean([row["embedding"] for row in members], axis=0))
        first_seen = min(row["fetched_at"] for row in members)
        last_seen = max(row["fetched_at"] for row in members)
        representative = max(members, key=lambda row: (row["fetched_at"], row["id"]))
        story_id = conn.execute(
            """insert into public.stories
                 (centroid, title, rep_item_id, first_seen, last_seen, n_items, n_sources)
               values (%s, %s, %s, %s, %s, %s, %s)
               returning id""",
            (
                centroid,
                f"sim:{run_id}:história:{story['topic']}",
                representative["id"],
                first_seen,
                last_seen,
                len(members),
                len({row["source"] for row in members}),
            ),
        ).fetchone()[0]
        member_ids = [row["id"] for row in members]
        conn.execute(
            "update public.items set story_id=%s where id=any(%s)",
            (story_id, member_ids),
        )


def add_local_catalog_records(conn, records_by_id: dict[int, dict]) -> int:
    rows = conn.execute(
        """select id, source, kind, area from public.items
            where source is null or source not like 'sim:%'"""
    ).fetchall()
    for item_id, source, kind, area in rows:
        label = area or f"{kind}:{source or 'unknown'}"
        records_by_id[int(item_id)] = {
            "source": source or "",
            "topic_index": zlib.crc32(label.encode("utf-8")) % len(TOPIC_WEIGHTS[0]),
        }
    return len(rows)


def create_user(run_id: str, name: str) -> tuple[str, str, str]:
    email = f"rank-v2-sim-{run_id}-{name.lower()}@example.test"
    password = secrets.token_urlsafe(24)
    created = request_json(
        "POST",
        f"{SUPABASE_URL}/auth/v1/admin/users",
        body={
            "email": email,
            "password": password,
            "email_confirm": True,
            "user_metadata": {"full_name": f"Rank Sim {name}"},
        },
        headers={"apikey": SERVICE_KEY, "Authorization": f"Bearer {SERVICE_KEY}"},
    )
    user_id = created.get("id") or created.get("user", {}).get("id")
    if not user_id:
        raise RuntimeError("Local Supabase Auth did not return a synthetic user id.")
    session = request_json(
        "POST",
        f"{SUPABASE_URL}/auth/v1/token?grant_type=password",
        body={"email": email, "password": password},
        headers={"apikey": ANON_KEY},
    )
    token = session.get("access_token")
    if not token:
        raise RuntimeError("Local Supabase Auth did not return a synthetic user access token.")
    return user_id, email, token


def set_profile_preference(
    user_id: str,
    token: str,
    topic_weights: np.ndarray,
    topic_centroids: np.ndarray,
    topics: list[str],
) -> None:
    profile_vector = unit((topic_centroids * topic_weights[:, None]).sum(axis=0))
    preferred_topics = np.argsort(-topic_weights, kind="stable")[:3]
    encoded = "[" + ",".join(f"{float(value):.8f}" for value in profile_vector) + "]"
    rest_write(
        "PATCH",
        "profiles",
        {"id": f"eq.{user_id}"},
        {
            "embedding": encoded,
            "topics": [topics[index] for index in preferred_topics],
            "about_tags": [topics[index] for index in preferred_topics],
        },
        token,
    )


def feed_page(
    user: dict,
    items_per_session: int = 16,
) -> list[dict]:
    current_session = user["served_count"] // items_per_session
    if current_session > user["session_index"]:
        user["session_likes"] = []
        user["session_dislikes"] = []
        user["session_index"] = current_session
    result = request_json(
        "POST",
        f"{NEXT_APP_URL}/api/feed",
        body={
            "kind": "all",
            "exclude": sorted(user["excluded"]),
            "session_likes": user["session_likes"][:100],
            "session_dislikes": user["session_dislikes"][:100],
        },
        headers=auth_headers(user["token"]),
    )
    if not isinstance(result, list) or len(result) > PAGE_SIZE:
        count = len(result) if isinstance(result, list) else "invalid data"
        raise RuntimeError(f"/api/feed returned {count} items; expected at most {PAGE_SIZE}.")
    if not result:
        raise RuntimeError("/api/feed returned no candidates before the simulation target was reached.")
    if any(not item.get("reason") for item in result):
        raise RuntimeError("/api/feed returned an item without a reason.")
    page_ids = [int(item["item_id"]) for item in result]
    if len(page_ids) != len(set(page_ids)) or user["excluded"].intersection(page_ids):
        raise RuntimeError("/api/feed repeated an item despite the client's exclude list.")
    return result


def affinity_for(user: dict, record: dict) -> float:
    topic_weight = user["topic_weights"][record["topic_index"]]
    source_shift = 0.16 if record["source"] == user["preferred_source"] else -0.02
    return float(np.clip(0.5 + 1.6 * (topic_weight - 0.125) + source_shift, 0, 1))


def log_feedback(user: dict, page: list[dict], records_by_id: dict[int, dict], rng) -> dict:
    events = []
    ratings = []
    likes = 0
    rated = 0
    served_before_page = user["served_count"]
    for offset, item in enumerate(page):
        current_session = (served_before_page + offset) // 16
        if current_session > user["session_index"]:
            user["session_likes"] = []
            user["session_dislikes"] = []
            user["session_index"] = current_session
        item_id = int(item["item_id"])
        record = records_by_id[item_id]
        affinity = affinity_for(user, record)
        seconds = float(np.clip(1 + 14 * affinity + rng.normal(0, 3.5), 0.4, 24))
        events.append(
            {"user_id": user["id"], "item_id": item_id, "kind": "view", "value": round(seconds, 2)}
        )
        if rng.random() < 0.08 + 0.18 * affinity:
            events.append({"user_id": user["id"], "item_id": item_id, "kind": "click", "value": 1})
        if rng.random() < 0.4:
            probability_like = 1 / (1 + math.exp(-8 * (affinity - 0.5)))
            rating = 1 if rng.random() < probability_like else -1
            ratings.append({"user_id": user["id"], "item_id": item_id, "rating": rating})
            rated += 1
            if rating == 1:
                likes += 1
                user["session_likes"].append(item_id)
            else:
                user["session_dislikes"].append(item_id)
    if events:
        rest_write("POST", "events", {}, events, user["token"])
    if ratings:
        rest_write(
            "POST",
            "ratings",
            {"on_conflict": "user_id,item_id"},
            ratings,
            user["token"],
            "resolution=merge-duplicates,return=minimal",
        )
    return {"served": len(page), "likes": likes, "rated": rated}


def simulate_user_round(user: dict, records_by_id: dict[int, dict], rng) -> dict:
    totals = {"served": 0, "likes": 0, "rated": 0}
    while totals["served"] < ITEMS_PER_USER_PER_ROUND:
        page = feed_page(user)
        feedback = log_feedback(user, page, records_by_id, rng)
        for item in page:
            item_id = int(item["item_id"])
            user["excluded"].add(item_id)
            user["served_count"] += 1
        totals = {key: totals[key] + feedback[key] for key in totals}
    totals["like_rate"] = totals["likes"] / totals["served"] if totals["served"] else 0.0
    return totals


def policy_distribution(conn, after_id: int) -> dict[str, int]:
    counts = dict(
        conn.execute(
            """select policy, count(*)
                 from public.impressions
                where id > %s
                group by policy""",
            (after_id,),
        ).fetchall()
    )
    return {policy: int(counts.get(policy, 0)) for policy in POLICIES}


def active_model(conn) -> str | None:
    row = conn.execute("select version from public.rank_models where active limit 1").fetchone()
    return row[0] if row else None


def safe_number(value):
    if isinstance(value, dict):
        return {key: safe_number(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [safe_number(item) for item in value]
    if isinstance(value, (np.integer,)):
        return int(value)
    if isinstance(value, (np.floating, float)):
        number = float(value)
        return number if math.isfinite(number) else None
    return value


def metric_text(training: dict, key: str) -> str:
    value = training.get(key)
    return f"{value:.3f}" if isinstance(value, (int, float)) else "—"


def print_summary(result: dict) -> None:
    print(f"Catálogo sintético: {result['catalog']['items']} itens, {result['catalog']['topics']} temas, "
          f"{result['catalog']['story_groups']} histórias multifuente.")
    print(
        f"Itens locais preexistentes mapeados para temas simulados: "
        f"{result['catalog']['preexisting_local_items']}."
    )
    for round_result in result["rounds"]:
        training = round_result["training"]
        model = round_result["model_version"] or "linear-v1"
        metrics = (
            "sem métricas de validação"
            if "auc_lgbm" not in training
            else (
                f"AUC {metric_text(training, 'auc_lgbm')}/{metric_text(training, 'auc_linear')}, "
                f"logloss {metric_text(training, 'logloss_lgbm')}/{metric_text(training, 'logloss_linear')}, "
                f"NDCG@8 {metric_text(training, 'ndcg_at_8_lgbm')}/{metric_text(training, 'ndcg_at_8_linear')}"
            )
        )
        policies = " ".join(f"{key}={value}" for key, value in round_result["policy_distribution"].items())
        print(
            f"Rodada {round_result['round']}: {model}; {metrics}; "
            f"treino/validação {training.get('n_train', 0)}/{training.get('n_validation', 0)}; {policies}"
        )
    for user_result in result["learning_curve"]:
        first = user_result["first_round"]["like_rate"]
        last = user_result["last_round"]["like_rate"]
        print(f"{user_result['name']}: taxa de likes por item servido {first:.1%} → {last:.1%}")
    print(f"Modelo ativo: {result['final_model_version'] or 'linear-v1'}")
    print(f"Servido após o treino: {result['model_served_after_training'] or 'não confirmado'}")
    print(f"Relatório: {OUTPUT_PATH}")


def run_simulation(reset: bool) -> dict:
    if ROUNDS < 3:
        raise RuntimeError("RANK_V2_SIMULATION_ROUNDS must be at least three.")
    if ITEMS_PER_USER_PER_ROUND < 8 or ITEMS_PER_USER_PER_ROUND % PAGE_SIZE:
        raise RuntimeError("RANK_V2_SIMULATION_ITEMS_PER_ROUND must be a positive multiple of eight.")

    run_id = secrets.token_hex(4)
    started_at = datetime.now(timezone.utc)
    records, stories, centroids, topics, sources = build_catalog(run_id, started_at)
    if reset:
        with db.connect() as conn:
            reset_previous_simulation(conn)
    with db.connect() as conn:
        insert_catalog(conn, run_id, records, stories, centroids, topics)

    rng = np.random.default_rng(SEED + 1)
    users = []
    for index, name in enumerate(USER_NAMES):
        user_id, email, token = create_user(run_id, name)
        topic_weights = np.asarray(TOPIC_WEIGHTS[index], dtype=np.float32)
        user = {
            "id": user_id,
            "email": email,
            "name": name,
            "token": token,
            "topic_weights": topic_weights,
            "preferred_source": sources[SOURCE_BIAS_INDEXES[index]],
            "excluded": set(),
            "session_likes": [],
            "session_dislikes": [],
            "served_count": 0,
            "session_index": 0,
            "rounds": [],
        }
        set_profile_preference(user_id, token, topic_weights, centroids, topics)
        users.append(user)

    records_by_id = {row["id"]: row for row in records}
    with db.connect() as conn:
        preexisting_local_items = add_local_catalog_records(conn, records_by_id)
    with db.connect() as conn:
        interests.run(conn, now=started_at)

    round_results = []
    for round_index in range(ROUNDS):
        with db.connect() as conn:
            start_impression_id = int(
                conn.execute("select coalesce(max(id), 0) from public.impressions").fetchone()[0]
            )
        user_results = {}
        for user in users:
            user_results[user["id"]] = simulate_user_round(user, records_by_id, rng)
            user["rounds"].append(user_results[user["id"]])

        simulated_day = started_at + timedelta(days=round_index)
        with db.connect() as conn:
            interest_slots = interests.run(conn, now=simulated_day)
            global_arms_count = arms.run(conn)
            training = safe_number(ltr.run(conn, now=simulated_day))
            model_version = active_model(conn)
            policies = policy_distribution(conn, start_impression_id)

        round_results.append(
            {
                "round": round_index + 1,
                "simulated_day": simulated_day.date().isoformat(),
                "model_version": model_version,
                "training": training,
                "policy_distribution": policies,
                "impressions": sum(policies.values()),
                "interest_slots": int(interest_slots),
                "global_arms": int(global_arms_count),
                "users": user_results,
            }
        )

    with db.connect() as conn:
        interests.run(conn, now=datetime.now(timezone.utc))
        final_model_version = active_model(conn)
    served_model = None
    if final_model_version:
        validation_page = feed_page(users[0])
        if validation_page:
            with db.connect() as conn:
                served_rows = conn.execute(
                    """select model_version from public.impressions
                        where user_id=%s and surface='feed'
                        order by id desc limit %s""",
                    (users[0]["id"], len(validation_page)),
                ).fetchall()
            versions = {row[0] for row in served_rows}
            if len(served_rows) == len(validation_page) and versions == {final_model_version}:
                served_model = final_model_version

    first_and_last = []
    for user in users:
        first = user["rounds"][0]
        last = user["rounds"][-1]
        first_and_last.append(
            {
                "name": user["name"],
                "email": user["email"],
                "hidden_topic_weights": {
                    topics[index]: float(weight) for index, weight in enumerate(user["topic_weights"])
                },
                "source_bias": user["preferred_source"],
                "first_round": first,
                "last_round": last,
                "like_rate_change": last["like_rate"] - first["like_rate"],
            }
        )

    total_policies = {policy: 0 for policy in POLICIES}
    for round_result in round_results:
        for policy, count in round_result["policy_distribution"].items():
            total_policies[policy] += count
    kind_counts = Counter(row["kind"] for row in records)
    story_item_count = sum(len(story["members"]) for story in stories)
    result = {
        "seed": SEED,
        "run_id": run_id,
        "catalog": {
            "items": len(records),
            "kind_counts": dict(kind_counts),
            "topics": len(topics),
            "sources": len(sources),
            "story_groups": len(stories),
            "story_items": story_item_count,
            "preexisting_local_items": preexisting_local_items,
            "embedding_dimension": 384,
            "fetched_at_window_days": 6,
        },
        "rounds": round_results,
        "policy_distribution": total_policies,
        "learning_curve": first_and_last,
        "final_model_version": final_model_version,
        "model_served_after_training": served_model,
    }
    return safe_number(result)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--reset",
        action="store_true",
        help="Delete previous simulation rows, users, derived arms, and local models before seeding.",
    )
    args = parser.parse_args()
    require_local_targets()
    load_pipeline_modules()
    result = run_simulation(args.reset)
    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    with OUTPUT_PATH.open("w", encoding="utf-8") as output:
        json.dump(result, output, ensure_ascii=False, indent=2, sort_keys=True, allow_nan=False)
        output.write("\n")
    print_summary(result)


if __name__ == "__main__":
    main()
