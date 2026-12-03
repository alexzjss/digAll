"""Acesso ao Postgres (Supabase). O pipeline usa a connection string direta (role postgres)."""
from __future__ import annotations

import os

import numpy as np
import psycopg
from pgvector.psycopg import register_vector

from digall.models import Item, UserState


def connect() -> psycopg.Connection:
    conn = psycopg.connect(os.environ["DATABASE_URL"], prepare_threshold=None)
    register_vector(conn)
    return conn


# ---------- perfis ----------
def stale_profiles(conn):
    return conn.execute(
        """select id, coalesce(about,''), coalesce(notes,''), coalesce(avoid,'')
           from profiles where embedded_at is null or updated_at > embedded_at"""
    ).fetchall()


def set_profile_vectors(conn, uid, vec, avoid_vec):
    conn.execute(
        "update profiles set embedding=%s, avoid_embedding=%s, embedded_at=now() where id=%s",
        (vec, avoid_vec, uid),
    )


def users(conn):
    return conn.execute("select id, items_per_day, topics from profiles").fetchall()


# ---------- itens ----------
def upsert_items(conn, items: list[Item]) -> int:
    """Insere itens novos; para itens já existentes só completa a imagem se ainda não havia."""
    new = 0
    with conn.cursor() as cur:
        for it in items:
            cur.execute(
                """insert into items (url, source, kind, title, summary, author, published_at, image_url)
                   values (%s,%s,%s,%s,%s,%s,%s,%s)
                   on conflict (url) do update set image_url = excluded.image_url
                     where items.image_url is null and excluded.image_url is not null
                   returning (xmax = 0)""",
                (it.url, it.source, it.kind, it.title, it.summary, it.author, it.published_at, it.image_url),
            )
            row = cur.fetchone()
            new += bool(row and row[0])
    return new


def feed_items_missing_image(conn, day, limit: int = 60):
    return conn.execute(
        """select distinct i.id, i.url from feed f join items i on i.id = f.item_id
           where f.day = %s and i.image_url is null and i.kind in ('news','post') limit %s""",
        (day, limit),
    ).fetchall()


def set_item_image(conn, item_id, image_url):
    conn.execute("update items set image_url=%s where id=%s", (image_url, item_id))


def items_missing_embedding(conn):
    return conn.execute("select id, title, coalesce(summary,'') from items where embedding is null").fetchall()


def set_item_embeddings(conn, ids, vecs):
    with conn.cursor() as cur:
        cur.executemany("update items set embedding=%s where id=%s", list(zip(vecs, ids)))


def cleanup(conn, keep_days: int):
    """Plano grátis tem 500 MB: apaga itens velhos que ninguém viu nem avaliou."""
    return conn.execute(
        """delete from items i where i.fetched_at < now() - make_interval(days => %s)
           and not exists (select 1 from feed f where f.item_id = i.id)
           and not exists (select 1 from ratings r where r.item_id = i.id)""",
        (keep_days,),
    ).rowcount


# ---------- estado de cada pessoa ----------
def _np(v):
    """pgvector pode devolver np.ndarray ou pgvector.Vector, dependendo da versão."""
    if v is None:
        return None
    return np.asarray(v.to_numpy() if hasattr(v, "to_numpy") else v, dtype=np.float32)


def _vecs(rows):
    return [_np(r[0]) for r in rows if r[0] is not None]


def user_state(conn, uid, items_per_day) -> UserState:
    prof = conn.execute("select embedding, avoid_embedding from profiles where id=%s", (uid,)).fetchone()
    liked = conn.execute(
        "select i.embedding from ratings r join items i on i.id=r.item_id where r.user_id=%s and r.rating=1", (uid,)
    ).fetchall()
    disliked = conn.execute(
        "select i.embedding from ratings r join items i on i.id=r.item_id where r.user_id=%s and r.rating=-1", (uid,)
    ).fetchall()
    clicked = conn.execute(
        """select i.embedding from items i where i.id in (
             select distinct e.item_id from events e where e.user_id=%s and e.kind='click'
             and e.created_at > now() - interval '90 days')
           and not exists (select 1 from ratings r where r.user_id=%s and r.item_id=i.id)""",
        (uid, uid),
    ).fetchall()
    stats = {}
    for explore, likes, n in conn.execute(
        """select f.explore, count(*) filter (where r.rating=1), count(*)
           from feed f left join ratings r on r.user_id=f.user_id and r.item_id=f.item_id
           where f.user_id=%s and f.day > current_date - 30 group by f.explore""",
        (uid,),
    ).fetchall():
        stats["explore" if explore else "exploit"] = (likes, n)
    return UserState(
        id=uid,
        items_per_day=items_per_day,
        profile_vec=_np(prof[0]) if prof else None,
        avoid_vec=_np(prof[1]) if prof else None,
        liked=_vecs(liked),
        disliked=_vecs(disliked),
        clicked=_vecs(clicked),
        explore_stats=stats,
    )


def candidates(conn, uid, days: int):
    rows = conn.execute(
        """select i.id, i.kind, i.embedding from items i
           where i.embedding is not null and i.fetched_at > now() - make_interval(days => %s)
           and not exists (select 1 from feed f where f.user_id=%s and f.item_id=i.id)
           and not exists (select 1 from ratings r where r.user_id=%s and r.item_id=i.id)""",
        (days, uid, uid),
    ).fetchall()
    ids = [r[0] for r in rows]
    kinds = [r[1] for r in rows]
    X = np.asarray([_np(r[2]) for r in rows], dtype=np.float32) if rows else np.zeros((0, 384), np.float32)
    return ids, kinds, X


def liked_texts(conn, uid, days: int = 30) -> list[str]:
    return [
        f"{t}. {s or ''}"
        for t, s in conn.execute(
            """select i.title, i.summary from ratings r join items i on i.id=r.item_id
               where r.user_id=%s and r.rating=1 and r.created_at > now() - make_interval(days => %s)""",
            (uid, days),
        ).fetchall()
    ]


def profile_text(conn, uid) -> str:
    row = conn.execute("select coalesce(about,''), coalesce(notes,'') from profiles where id=%s", (uid,)).fetchone()
    return f"{row[0]}\n{row[1]}" if row else ""


def write_feed(conn, uid, day, rows):
    """rows: [(item_id, position, score, explore)]"""
    with conn.cursor() as cur:
        cur.executemany(
            """insert into feed (user_id, item_id, day, position, score, explore) values (%s,%s,%s,%s,%s,%s)
               on conflict (user_id, item_id) do nothing""",
            [(uid, i, day, p, s, e) for i, p, s, e in rows],
        )
