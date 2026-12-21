from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timedelta

import numpy as np

from digall import db

STORY_SIMILARITY = 0.80
ITEM_LOOKBACK = timedelta(hours=72)
STORY_LOOKBACK = timedelta(hours=48)


def _unit(vector: np.ndarray) -> np.ndarray:
    vector = np.asarray(vector, dtype=np.float32)
    return vector / max(float(np.linalg.norm(vector)), 1e-9)


@dataclass
class StoryItem:
    id: int
    title: str
    source: str
    fetched_at: datetime
    embedding: np.ndarray
    image_url: str | None = None


@dataclass
class Story:
    id: int | None
    centroid: np.ndarray
    title: str
    rep_item_id: int
    first_seen: datetime
    last_seen: datetime
    n_items: int = 1
    n_sources: int = 1
    sources: set[str] = field(default_factory=set)
    member_titles: set[tuple[str, str]] = field(default_factory=set)
    rep_image_at: datetime | None = None
    rep_has_image: bool = False


def cluster_items(
    items: list[StoryItem],
    stories: list[Story],
    now: datetime,
) -> list[tuple[StoryItem, Story]]:
    assignments: list[tuple[StoryItem, Story]] = []
    active = [story for story in stories if story.last_seen > now - STORY_LOOKBACK]
    for item in sorted(items, key=lambda row: (row.fetched_at, row.id)):
        if item.fetched_at <= now - ITEM_LOOKBACK:
            continue
        vector = _unit(item.embedding)
        matches: list[tuple[float, Story]] = []
        for story in active:
            if story.last_seen <= now - STORY_LOOKBACK:
                continue
            if (item.source, item.title) in story.member_titles:
                continue
            similarity = float(_unit(story.centroid) @ vector)
            if similarity >= STORY_SIMILARITY:
                matches.append((similarity, story))

        if matches:
            _, story = max(matches, key=lambda pair: (pair[0], pair[1].last_seen, pair[1].id or 0))
            was_latest = item.fetched_at > story.last_seen
            story.centroid = _unit(story.centroid * story.n_items + vector)
            story.n_items += 1
            story.sources.add(item.source)
            story.n_sources = len(story.sources)
            story.last_seen = max(story.last_seen, item.fetched_at)
            story.first_seen = min(story.first_seen, item.fetched_at)
            story.member_titles.add((item.source, item.title))
            if item.image_url and (not story.rep_has_image or item.fetched_at > (story.rep_image_at or datetime.min.replace(tzinfo=item.fetched_at.tzinfo))):
                story.rep_item_id = item.id
                story.title = item.title
                story.rep_image_at = item.fetched_at
                story.rep_has_image = True
            elif not story.rep_has_image and was_latest:
                story.rep_item_id = item.id
                story.title = item.title
                story.rep_image_at = item.fetched_at
        else:
            story = Story(
                id=None,
                centroid=vector,
                title=item.title,
                rep_item_id=item.id,
                first_seen=item.fetched_at,
                last_seen=item.fetched_at,
                sources={item.source},
                member_titles={(item.source, item.title)},
                rep_image_at=item.fetched_at if item.image_url else None,
                rep_has_image=bool(item.image_url),
            )
            active.append(story)
        assignments.append((item, story))
    return assignments


def run(conn, now: datetime | None = None) -> int:
    now = now or datetime.now().astimezone()
    item_rows = conn.execute(
        """select id, title, source, fetched_at, embedding, image_url
             from public.items
            where kind in ('news', 'paper')
              and story_id is null
              and embedding is not null
              and fetched_at > %s
            order by fetched_at, id""",
        (now - ITEM_LOOKBACK,),
    ).fetchall()
    if not item_rows:
        return 0

    story_rows = conn.execute(
        """select id, centroid, title, rep_item_id, first_seen, last_seen, n_items, n_sources
             from public.stories
            where last_seen > %s
            order by id""",
        (now - STORY_LOOKBACK,),
    ).fetchall()
    story_ids = [row[0] for row in story_rows]
    member_rows = conn.execute(
        """select story_id, source, title from public.items
            where story_id = any(%s)""",
        (story_ids,),
    ).fetchall() if story_ids else []
    members: dict[int, list[tuple[str, str]]] = {}
    sources: dict[int, set[str]] = {}
    for story_id, source, title in member_rows:
        members.setdefault(story_id, []).append((source, title))
        sources.setdefault(story_id, set()).add(source)
    rep_ids = [row[3] for row in story_rows if row[3] is not None]
    rep_rows = conn.execute(
        "select id, fetched_at, image_url from public.items where id = any(%s)",
        (rep_ids,),
    ).fetchall() if rep_ids else []
    reps = {row[0]: row[1:] for row in rep_rows}

    stories = [
        Story(
            id=row[0],
            centroid=db._np(row[1]),
            title=row[2],
            rep_item_id=row[3],
            first_seen=row[4],
            last_seen=row[5],
            n_items=row[6],
            n_sources=max(row[7], len(sources.get(row[0], set()))),
            sources=sources.get(row[0], set()),
            member_titles=set(members.get(row[0], [])),
            rep_image_at=reps.get(row[3], (None, None))[0],
            rep_has_image=bool(reps.get(row[3], (None, None))[1]),
        )
        for row in story_rows
    ]
    items = [
        StoryItem(
            id=row[0],
            title=row[1],
            source=row[2],
            fetched_at=row[3],
            embedding=db._np(row[4]),
            image_url=row[5],
        )
        for row in item_rows
    ]
    assignments = cluster_items(items, stories, now)
    updated: dict[int, Story] = {}
    for _, story in assignments:
        updated[id(story)] = story

    for story in updated.values():
        if story.id is None:
            story.id = conn.execute(
                """insert into public.stories
                     (centroid, title, rep_item_id, first_seen, last_seen, n_items, n_sources)
                   values (%s, %s, %s, %s, %s, %s, %s)
                   returning id""",
                (story.centroid, story.title, story.rep_item_id, story.first_seen, story.last_seen, story.n_items, story.n_sources),
            ).fetchone()[0]
        else:
            conn.execute(
                """update public.stories
                      set centroid=%s, title=%s, rep_item_id=%s, first_seen=%s, last_seen=%s,
                          n_items=%s, n_sources=%s
                    where id=%s""",
                (story.centroid, story.title, story.rep_item_id, story.first_seen, story.last_seen, story.n_items, story.n_sources, story.id),
            )

    with conn.cursor() as cur:
        cur.executemany(
            "update public.items set story_id=%s where id=%s and story_id is null",
            [(story.id, item.id) for item, story in assignments],
        )
    return len(assignments)
