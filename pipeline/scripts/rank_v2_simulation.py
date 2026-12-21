#!/usr/bin/env python3
"""Exercise Rank v2 locally with a synthetic topic preference and real API impressions.

Requires a running local Supabase and Next app, plus SUPABASE_ANON_KEY,
SUPABASE_SERVICE_ROLE_KEY, and DATABASE_URL in the environment.
"""
from __future__ import annotations

import json
import os
import secrets
import sys
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from digall import db, interests, ltr  # noqa: E402


SUPABASE_URL = os.environ.get("SUPABASE_URL", "http://127.0.0.1:54321").rstrip("/")
NEXT_APP_URL = os.environ.get("NEXT_APP_URL", "http://127.0.0.1:3000").rstrip("/")
ANON_KEY = os.environ.get("SUPABASE_ANON_KEY") or os.environ.get("NEXT_PUBLIC_SUPABASE_ANON_KEY", "")
SERVICE_KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
DATABASE_URL = os.environ.get("DATABASE_URL", "")
PAGE_COUNT = int(os.environ.get("RANK_V2_SIMULATION_PAGES", "100"))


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
        raise RuntimeError(f"{method} {urllib.parse.urlsplit(url).path} returned {error.code}: {detail}") from error
    return json.loads(raw) if raw else None


def auth_headers(token: str, anon_key: str = ANON_KEY) -> dict[str, str]:
    return {"apikey": anon_key, "Authorization": f"Bearer {token}"}


def rest_url(resource: str, params: dict[str, str] | None = None) -> str:
    url = f"{SUPABASE_URL}/rest/v1/{resource}"
    return f"{url}?{urllib.parse.urlencode(params or {}, safe='(),.*:')}" if params else url


def rest_get(resource: str, params: dict[str, str], token: str):
    return request_json("GET", rest_url(resource, params), headers=auth_headers(token))


def rest_write(method: str, resource: str, params: dict[str, str], rows, token: str, prefer: str = "return=minimal"):
    return request_json(
        method,
        rest_url(resource, params),
        body=rows,
        headers={**auth_headers(token), "Prefer": prefer},
    )


def parse_vector(value) -> np.ndarray | None:
    if isinstance(value, str):
        try:
            value = json.loads(value)
        except json.JSONDecodeError:
            return None
    if not isinstance(value, list):
        return None
    vector = np.asarray(value, dtype=np.float32)
    return vector if vector.ndim == 1 and np.isfinite(vector).all() else None


def create_user() -> tuple[str, str, str]:
    if not ANON_KEY or not SERVICE_KEY or not DATABASE_URL:
        raise RuntimeError("Set SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, and DATABASE_URL.")
    email = f"rank-v2-demo-{secrets.token_hex(6)}@example.test"
    password = secrets.token_urlsafe(24)
    created = request_json(
        "POST",
        f"{SUPABASE_URL}/auth/v1/admin/users",
        body={
            "email": email,
            "password": password,
            "email_confirm": True,
            "user_metadata": {"full_name": "Usuário sintético Rank v2"},
        },
        headers={"apikey": SERVICE_KEY, "Authorization": f"Bearer {SERVICE_KEY}"},
    )
    user_id = created.get("id") or created.get("user", {}).get("id")
    if not user_id:
        raise RuntimeError("Supabase Auth did not return the synthetic user id.")
    session = request_json(
        "POST",
        f"{SUPABASE_URL}/auth/v1/token?grant_type=password",
        body={"email": email, "password": password},
        headers={"apikey": ANON_KEY},
    )
    token = session.get("access_token")
    if not token:
        raise RuntimeError("Supabase Auth did not return a user access token.")
    return user_id, email, token


def topic_catalog(token: str) -> tuple[str, dict[int, str], np.ndarray]:
    rows = rest_get(
        "items",
        {
            "select": "id,topic,embedding,kind",
            "topic": "not.is.null",
            "embedding": "not.is.null",
            "kind": "eq.news",
            "limit": "1000",
        },
        token,
    )
    counts = Counter(row["topic"] for row in rows if row.get("topic"))
    requested = os.environ.get("RANK_V2_POSITIVE_TOPIC")
    topic = requested or next((name for name, count in sorted(counts.items()) if count >= 5), None)
    if not topic or counts.get(topic, 0) < 5:
        raise RuntimeError("No news topic with at least five embedded items is available; run the pipeline first.")
    vectors = [parse_vector(row["embedding"]) for row in rows if row.get("topic") == topic]
    vectors = [vector for vector in vectors if vector is not None]
    if not vectors:
        raise RuntimeError(f"No item embeddings are available for topic {topic!r}.")
    mean = np.mean(np.asarray(vectors), axis=0)
    norm = float(np.linalg.norm(mean))
    if not norm:
        raise RuntimeError(f"Could not derive a profile vector for topic {topic!r}.")
    return topic, {int(row["id"]): row["topic"] for row in rows}, mean / norm


def set_profile_preference(user_id: str, token: str, topic: str, vector: np.ndarray) -> None:
    encoded = "[" + ",".join(f"{float(value):.8f}" for value in vector) + "]"
    rest_write(
        "PATCH",
        "profiles",
        {"id": f"eq.{user_id}"},
        {"embedding": encoded, "topics": [topic], "about_tags": [topic]},
        token,
    )


def metadata_for(ids: set[int], topics: dict[int, str], token: str) -> dict[int, str | None]:
    missing = ids.difference(topics)
    if missing:
        rows = rest_get(
            "items",
            {"select": "id,topic", "id": f"in.({','.join(map(str, sorted(missing)))})"},
            token,
        )
        topics.update({int(row["id"]): row.get("topic") for row in rows})
    return {item_id: topics.get(item_id) for item_id in ids}


def feed_page(
    token: str,
    kind,
    likes: list[int],
    dislikes: list[int],
    exclude: list[int] | None = None,
):
    return request_json(
        "POST",
        f"{NEXT_APP_URL}/api/feed",
        body={
            "kind": kind,
            "exclude": exclude or [],
            "session_likes": likes[:100],
            "session_dislikes": dislikes[:100],
        },
        headers=auth_headers(token),
    )


def assert_ranked_page(items, expected: int | None = None) -> None:
    if not isinstance(items, list) or (expected is not None and len(items) != expected):
        raise RuntimeError(f"/api/feed returned {len(items) if isinstance(items, list) else 'invalid data'} items.")
    if any(not item.get("reason") for item in items):
        raise RuntimeError("/api/feed returned an item without a reason.")


def submit_feedback(user_id: str, token: str, topics: dict[int, str], item_ids: set[int], topic: str) -> tuple[list[int], list[int]]:
    labels = metadata_for(item_ids, topics, token)
    events = []
    ratings = []
    positive, negative = [], []
    for item_id, item_topic in labels.items():
        liked = item_topic == topic
        value = 8 if liked else 1
        events.append({"user_id": user_id, "item_id": item_id, "kind": "view", "value": value})
        ratings.append({"user_id": user_id, "item_id": item_id, "rating": 1 if liked else -1})
        (positive if liked else negative).append(item_id)
    if events:
        rest_write("POST", "events", {}, events, token)
        rest_write("POST", "ratings", {"on_conflict": "user_id,item_id"}, ratings, token, "resolution=merge-duplicates,return=minimal")
    return positive, negative


def main() -> None:
    if PAGE_COUNT < 96:
        raise RuntimeError("RANK_V2_SIMULATION_PAGES must be at least 96 to pass the training-row activation gate.")
    user_id, email, token = create_user()
    topic, item_topics, profile_vector = topic_catalog(token)
    set_profile_preference(user_id, token, topic, profile_vector)

    with db.connect() as connection:
        interests.run(connection)

    training_ids: set[int] = set()
    first_page = None
    for index in range(PAGE_COUNT):
        page = feed_page(token, "news", [], [])
        assert_ranked_page(page, 8)
        if index == 0:
            first_page = page
            impressions = rest_get(
                "impressions",
                {
                    "select": "model_version,reason",
                    "user_id": f"eq.{user_id}",
                    "surface": "eq.feed",
                    "order": "served_at.desc",
                    "limit": "8",
                },
                token,
            )
            if len(impressions) != 8 or any(not row["reason"] for row in impressions):
                raise RuntimeError("The first /api/feed page did not record eight reasoned impressions.")
        elif not isinstance(page, list) or len(page) != 8:
            raise RuntimeError(f"Training page {index + 1} did not contain eight items.")
        training_ids.update(int(item["item_id"]) for item in page)

    labels = metadata_for(training_ids, item_topics, token)
    preferred_items = [
        int(item["item_id"])
        for item in first_page or []
        if labels.get(int(item["item_id"])) == topic
    ]
    other_items = [
        int(item["item_id"])
        for item in first_page or []
        if labels.get(int(item["item_id"])) != topic
    ]
    if not preferred_items or len(other_items) < 3:
        raise RuntimeError("The news feed did not expose both preferred and non-preferred topics.")
    feedback_ids = {preferred_items[0], *other_items[:3]}
    positive_ids, negative_ids = submit_feedback(user_id, token, item_topics, feedback_ids, topic)

    with db.connect() as connection:
        interests.run(connection)

    with db.connect() as connection:
        metrics = ltr.run(connection)
    if not metrics.get("activated"):
        raise RuntimeError(f"LTR did not activate a model: {json.dumps(metrics, sort_keys=True)}")
    active_models = rest_get(
        "rank_models",
        {"select": "version", "active": "eq.true", "limit": "1"},
        token,
    )
    if len(active_models) != 1 or not active_models[0]["version"].startswith("lgbm-"):
        raise RuntimeError(f"No active lgbm model was stored: {active_models}")
    active_version = active_models[0]["version"]

    served = feed_page(token, "news", positive_ids, negative_ids)
    assert_ranked_page(served)
    if not served:
        raise RuntimeError("/api/feed returned no items after the model was activated.")
    impressions = rest_get(
        "impressions",
        {
            "select": "model_version",
            "user_id": f"eq.{user_id}",
            "surface": "eq.feed",
            "model_version": f"eq.{active_version}",
            "order": "served_at.desc",
            "limit": str(len(served)),
        },
        token,
    )
    served_versions = {row["model_version"] for row in impressions}
    if len(impressions) != len(served) or served_versions != {active_version}:
        raise RuntimeError(f"/api/feed did not serve the active model: {sorted(served_versions)}")

    today_first = request_json("GET", f"{NEXT_APP_URL}/api/today", headers=auth_headers(token))
    today_second = request_json("GET", f"{NEXT_APP_URL}/api/today", headers=auth_headers(token))
    if not isinstance(today_first, list) or not isinstance(today_second, list):
        raise RuntimeError("/api/today did not return an item list.")
    first_ids = [int(item["item_id"]) for item in today_first]
    second_ids = [int(item["item_id"]) for item in today_second]
    if first_ids != second_ids:
        raise RuntimeError("/api/today returned a different digest on the second request.")

    print(
        json.dumps(
            {
                "synthetic_user": email,
                "preferred_topic": topic,
                "positive_feedback_items": len(positive_ids),
                "negative_feedback_items": len(negative_ids),
                "training_impressions": PAGE_COUNT * 8,
                "unique_training_items": len(training_ids),
                "training": metrics,
                "today_items": len(first_ids),
                "active_model": active_version,
                "served_model_versions": sorted(served_versions),
            },
            ensure_ascii=False,
            indent=2,
            sort_keys=True,
        )
    )


if __name__ == "__main__":
    main()
