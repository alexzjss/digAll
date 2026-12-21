from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from digall import db

TOPIC_THRESHOLD = 0.30


@dataclass(frozen=True)
class KeywordVectors:
    slugs: list[str]
    areas: list[str]
    vectors: np.ndarray


def _keyword_vectors(value) -> KeywordVectors:
    if isinstance(value, KeywordVectors):
        return value
    if isinstance(value, dict):
        return KeywordVectors(
            slugs=list(value["slugs"]),
            areas=list(value["areas"]),
            vectors=np.asarray(value["vectors"], dtype=np.float32),
        )
    rows = list(value)
    if rows and isinstance(rows[0], dict):
        return KeywordVectors(
            slugs=[row["slug"] for row in rows],
            areas=[row["area"] for row in rows],
            vectors=np.asarray([row["embedding"] for row in rows], dtype=np.float32),
        )
    if rows and len(rows[0]) == 3:
        slugs, areas, vectors = zip(*rows)
        return KeywordVectors(list(slugs), list(areas), np.asarray(vectors, dtype=np.float32))
    raise TypeError("K_keywords must include keyword slugs, areas, and vectors")


def _normalized(vectors: np.ndarray) -> np.ndarray:
    return vectors / np.maximum(np.linalg.norm(vectors, axis=1, keepdims=True), 1e-9)


def assign_topics(X_items, K_keywords) -> tuple[list[str | None], list[str | None], list[float]]:
    K_keywords = _keyword_vectors(K_keywords)
    items = np.asarray(X_items, dtype=np.float32)
    keywords = np.asarray(K_keywords.vectors, dtype=np.float32)
    if items.ndim == 1:
        items = items.reshape(1, -1)
    if not len(items) or not len(keywords):
        return [None] * len(items), [None] * len(items), [0.0] * len(items)

    similarities = _normalized(items) @ _normalized(keywords).T
    slugs: list[str | None] = []
    areas: list[str | None] = []
    scores: list[float] = []
    for row in similarities:
        order = np.argsort(-row, kind="stable")
        best = int(order[0])
        score = float(row[best])
        scores.append(score)
        slugs.append(K_keywords.slugs[best] if score >= TOPIC_THRESHOLD else None)
        if score >= TOPIC_THRESHOLD:
            areas.append(K_keywords.areas[best])
        else:
            top_areas = [K_keywords.areas[int(index)] for index in order[:3]]
            counts = {area: top_areas.count(area) for area in dict.fromkeys(top_areas)}
            areas.append(max(counts, key=counts.get) if counts else None)
    return slugs, areas, scores


def run(conn) -> int:
    keywords = conn.execute(
        "select slug, area, embedding from public.keywords where embedding is not null order by slug"
    ).fetchall()
    items = conn.execute(
        "select id, embedding from public.items where topic is null and embedding is not null"
    ).fetchall()
    if not keywords or not items:
        return 0

    catalog = KeywordVectors(
        slugs=[row[0] for row in keywords],
        areas=[row[1] for row in keywords],
        vectors=np.asarray([db._np(row[2]) for row in keywords], dtype=np.float32),
    )
    slugs, areas, scores = assign_topics(
        np.asarray([db._np(row[1]) for row in items], dtype=np.float32),
        catalog,
    )
    with conn.cursor() as cur:
        cur.executemany(
            "update public.items set topic=%s, area=%s, topic_sim=%s where id=%s and topic is null",
            [(slug, area, score, row[0]) for row, slug, area, score in zip(items, slugs, areas, scores)],
        )
    return len(items)
