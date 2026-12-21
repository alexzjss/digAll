"""Acesso ao Postgres (Supabase). O pipeline usa a connection string direta (role postgres)."""
from __future__ import annotations

import os

import numpy as np
import psycopg
from pgvector.psycopg import register_vector

from digall.models import CATEGORIES, Item, UserState

SKIP_SECONDS = 2  # card passado em menos que isso, sem avaliar = sinal fraco negativo
LINGER_SECONDS = 10  # card na tela por mais que isso, sem avaliar = sinal fraco positivo


def connect() -> psycopg.Connection:
    conn = psycopg.connect(os.environ["DATABASE_URL"], prepare_threshold=None)
    register_vector(conn)
    return conn


# ---------- perfis ----------
def stale_profiles(conn):
    return conn.execute(
        """select id,
                  concat_ws(E'\n', nullif(about,''), nullif(array_to_string(topics, ', '),''), nullif(array_to_string(about_tags, ', '),'')),
                  concat_ws(E'\n', nullif(notes,''), nullif(array_to_string(notes_tags, ', '),'')),
                  concat_ws(E'\n', nullif(avoid,''), nullif(array_to_string(avoid_tags, ', '),''))
           from profiles where embedded_at is null or updated_at > embedded_at"""
    ).fetchall()


def set_profile_vectors(conn, uid, vec, avoid_vec):
    conn.execute(
        "update profiles set embedding=%s, avoid_embedding=%s, embedded_at=now() where id=%s",
        (vec, avoid_vec, uid),
    )


def users(conn):
    """[(id, topics, categorias ligadas)]"""
    return conn.execute(
        "select id, topics, coalesce(categories, %s::text[]) from profiles", (list(CATEGORIES),)
    ).fetchall()


# ---------- palavras-chave do seletor ----------
def recent_item_texts(conn, days: int = 3, limit: int = 400) -> list[str]:
    return [
        f"{t}. {s or ''}"
        for t, s in conn.execute(
            """select title, summary from items where kind in ('paper','news')
               and fetched_at > now() - make_interval(days => %s) order by fetched_at desc limit %s""",
            (days, limit),
        ).fetchall()
    ]


def upsert_trending_keywords(conn, phrases: list[str], keep_days: int = 14) -> int:
    """Temas "Em alta" extraídos dos itens coletados: aparecem no seletor ao lado do catálogo curado."""
    import re
    import unicodedata

    n = 0
    for ph in phrases:
        label = ph.strip()
        slug = re.sub(r"[^a-z0-9]+", "-", unicodedata.normalize("NFKD", label.lower()).encode("ascii", "ignore").decode()).strip("-")
        if len(label) < 4 or not slug or label.isdigit():
            continue
        conn.execute(
            """insert into keywords (slug, label_en, label_pt, area, source, trending_at)
               values (%s,%s,%s,'Em alta','auto',now())
               on conflict (slug) do update set trending_at = now() where keywords.source = 'auto'""",
            (slug, label, label),
        )
        n += 1
    conn.execute("delete from keywords where source='auto' and trending_at < now() - make_interval(days => %s)", (keep_days,))
    return n


def keywords_missing_embedding(conn):
    return conn.execute(
        "select slug, label_pt, label_en from public.keywords where embedding is null order by slug"
    ).fetchall()


def set_keyword_embeddings(conn, slugs, vectors):
    with conn.cursor() as cur:
        cur.executemany(
            "update public.keywords set embedding=%s where slug=%s",
            list(zip(vectors, slugs)),
        )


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


def recent_items_missing_image(conn, news_limit: int = 500, other_limit: int = 250):
    """Enriquecimento em lote: até 500 notícias e um lote menor dos demais formatos."""
    return conn.execute(
        """select id, url, kind
             from (
               (select id, url, kind from items
                 where image_url is null and kind = 'news'
                 order by fetched_at desc limit %s)
               union all
               (select id, url, kind from items
                 where image_url is null and kind in ('paper', 'video', 'book')
                 order by fetched_at desc limit %s)
             ) candidates
            order by kind, id desc""",
        (news_limit, other_limit),
    ).fetchall()


def set_item_image(conn, item_id, image_url):
    conn.execute("update items set image_url=%s where id=%s", (image_url, item_id))
    conn.execute(
        """update public.stories s
              set rep_item_id=i.id, title=i.title
             from public.items i
            where i.id=%s
              and i.story_id=s.id
              and not exists (
                select 1 from public.items rep
                 where rep.id=s.rep_item_id
                   and rep.image_url is not null
                   and rep.fetched_at >= i.fetched_at
              )""",
        (item_id,),
    )


def items_missing_embedding(conn):
    return conn.execute("select id, title, coalesce(summary,'') from items where embedding is null").fetchall()


def set_item_embeddings(conn, ids, vecs):
    with conn.cursor() as cur:
        cur.executemany("update items set embedding=%s where id=%s", list(zip(vecs, ids)))


def cleanup(conn, keep_days: int):
    """Plano grátis tem 500 MB: apaga itens velhos que ninguém avaliou, fixou, enviou nem recebeu no digest."""
    return conn.execute(
        """delete from items i where i.fetched_at < now() - make_interval(days => %s)
           and not exists (select 1 from feed f where f.item_id = i.id)
           and not exists (select 1 from ratings r where r.item_id = i.id)
           and not exists (select 1 from pins p where p.item_id = i.id)
           and not exists (select 1 from shares s where s.item_id = i.id)""",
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


def user_state(conn, uid, categories) -> UserState:
    prof = conn.execute("select embedding, avoid_embedding from profiles where id=%s", (uid,)).fetchone()
    rated = conn.execute(
        """select i.embedding, i.kind, r.rating from ratings r join items i on i.id=r.item_id
           where r.user_id=%s and i.embedding is not null and i.kind <> 'music'""",
        (uid,),
    ).fetchall()
    liked = [(e, k) for e, k, r in rated if r == 1]
    disliked = [(e, k) for e, k, r in rated if r == -1]
    clicked = conn.execute(
        """select i.embedding from items i where i.id in (
             select distinct e.item_id from events e where e.user_id=%s and e.kind in ('click','expand')
             and e.created_at > now() - interval '90 days')
           and i.kind <> 'music'
           and not exists (select 1 from ratings r where r.user_id=%s and r.item_id=i.id)""",
        (uid, uid),
    ).fetchall()
    # Tempo de tela de cada card visto (maior visualização), só para itens não avaliados e não clicados.
    views = conn.execute(
        """select i.embedding, max(e.value) from events e join items i on i.id=e.item_id
           where e.user_id=%s and e.kind='view' and e.created_at > now() - interval '90 days'
             and i.kind <> 'music'
             and not exists (select 1 from ratings r where r.user_id=e.user_id and r.item_id=e.item_id)
             and not exists (select 1 from events c where c.user_id=e.user_id and c.item_id=e.item_id
                             and c.kind in ('click','expand'))
           group by i.id, i.embedding""",
        (uid,),
    ).fetchall()
    stats = {}
    for explore, likes, n in conn.execute(
        """select f.explore, count(*) filter (where r.rating=1), count(*)
           from feed f join items i on i.id=f.item_id and i.kind <> 'music'
           left join ratings r on r.user_id=f.user_id and r.item_id=f.item_id
           where f.user_id=%s and f.day > current_date - 30 group by f.explore""",
        (uid,),
    ).fetchall():
        stats["explore" if explore else "exploit"] = (likes, n)
    return UserState(
        id=uid,
        categories=list(categories),
        profile_vec=_np(prof[0]) if prof else None,
        avoid_vec=_np(prof[1]) if prof else None,
        liked=[_np(e) for e, _ in liked],
        liked_kinds=[k for _, k in liked],
        disliked=[_np(e) for e, _ in disliked],
        disliked_kinds=[k for _, k in disliked],
        clicked=_vecs(clicked),
        lingered=[_np(e) for e, s in views if e is not None and s >= LINGER_SECONDS],
        skipped=[_np(e) for e, s in views if e is not None and s < SKIP_SECONDS],
        explore_stats=stats,
    )


def candidates(conn, uid, days: int, book_days: int = 60):
    """Itens ainda não vistos pela pessoa. Livros não envelhecem: janela maior."""
    rows = conn.execute(
        """select i.id, i.kind, i.embedding from items i
           where i.embedding is not null and i.kind <> 'music'
             and i.fetched_at > now() - make_interval(days => case when i.kind='book' then %s else %s end)
             and not exists (select 1 from feed f where f.user_id=%s and f.item_id=i.id)
             and not exists (select 1 from ratings r where r.user_id=%s and r.item_id=i.id)
             and not exists (select 1 from events e where e.user_id=%s and e.item_id=i.id and e.kind='view')""",
        (book_days, days, uid, uid, uid),
    ).fetchall()
    ids = [r[0] for r in rows]
    kinds = [r[1] for r in rows]
    X = np.asarray([_np(r[2]) for r in rows], dtype=np.float32) if rows else np.zeros((0, 384), np.float32)
    return ids, kinds, X


def followee_likes(conn, uid, days: int = 60) -> dict[int, int]:
    """{item_id: nº de pessoas que `uid` segue e curtiram} — só perfis públicos e sem bloqueio (mesma regra do app)."""
    rows = conn.execute(
        """select r.item_id, count(*) from follows f
             join profiles p on p.id = f.followee and p.is_public
             join ratings r on r.user_id = f.followee and r.rating = 1
                           and r.created_at > now() - make_interval(days => %s)
            where f.follower = %s
              and not exists (select 1 from blocks b where (b.blocker = f.follower and b.blocked = f.followee)
                                                        or (b.blocker = f.followee and b.blocked = f.follower))
            group by r.item_id""",
        (days, uid),
    ).fetchall()
    return {int(i): int(n) for i, n in rows}


def social_summary(conn, hours: int = 24) -> dict[str, tuple[int, int]]:
    """{user_id: (digs recebidos e ainda não vistos, seguidores novos)} nas últimas `hours` horas, para o push diário."""
    out: dict[str, tuple[int, int]] = {}
    for uid, shares, followers in conn.execute(
        """select p.id,
                  (select count(*) from shares s where s.recipient = p.id and s.seen_at is null
                      and s.created_at > now() - make_interval(hours => %s)
                      and not exists (select 1 from blocks b where (b.blocker = s.recipient and b.blocked = s.sender)
                                                                or (b.blocker = s.sender and b.blocked = s.recipient))),
                  (select count(*) from follows f where f.followee = p.id
                      and f.created_at > greatest(p.social_seen_at, now() - make_interval(hours => %s)))
             from profiles p""",
        (hours, hours),
    ).fetchall():
        if shares or followers:
            out[str(uid)] = (int(shares), int(followers))
    return out


def liked_texts(conn, uid, days: int = 30) -> list[str]:
    return [
        f"{t}. {s or ''}"
        for t, s in conn.execute(
            """select i.title, i.summary from ratings r join items i on i.id=r.item_id
               where r.user_id=%s and r.rating=1 and i.kind in ('paper','news')
                 and r.created_at > now() - make_interval(days => %s)""",
            (uid, days),
        ).fetchall()
    ]


def profile_text(conn, uid) -> str:
    row = conn.execute(
        """select concat_ws(E'\n', nullif(about,''), nullif(array_to_string(about_tags, ', '),''),
                            nullif(notes,''), nullif(array_to_string(notes_tags, ', '),''))
           from profiles where id=%s""",
        (uid,),
    ).fetchone()
    return row[0] if row and row[0] else ""


def write_user_vectors(conn, uid, vectors: dict, explore: float):
    """vectors: {'all' | categoria: np.ndarray} — lidos pela função next_items do feed infinito."""
    with conn.cursor() as cur:
        cur.executemany(
            """insert into user_vectors (user_id, kind, embedding, explore, updated_at)
               values (%s,%s,%s,%s,now())
               on conflict (user_id, kind) do update
                 set embedding=excluded.embedding, explore=excluded.explore, updated_at=now()""",
            [(uid, k, v, explore) for k, v in vectors.items() if v is not None],
        )


def write_feed(conn, uid, day, rows):
    """rows: [(item_id, position, score, explore)]"""
    with conn.cursor() as cur:
        cur.executemany(
            """insert into feed (user_id, item_id, day, position, score, explore) values (%s,%s,%s,%s,%s,%s)
               on conflict (user_id, item_id) do nothing""",
            [(uid, i, day, p, s, e) for i, p, s, e in rows],
        )


def digest_titles(conn, day) -> dict[str, list[str]]:
    out: dict[str, list[str]] = {}
    for uid, title in conn.execute(
        """select f.user_id, i.title from feed f join items i on i.id=f.item_id
           where f.day=%s order by f.user_id, f.position""",
        (day,),
    ).fetchall():
        out.setdefault(str(uid), []).append(title)
    return out


# ---------- push ----------
def push_subscriptions(conn):
    return conn.execute("select id, user_id, endpoint, p256dh, auth from push_subscriptions").fetchall()


def delete_push_subscriptions(conn, ids):
    if ids:
        conn.execute("delete from push_subscriptions where id = any(%s)", (list(ids),))


def expo_push_tokens(conn):
    return conn.execute("select token, user_id from public.expo_push_tokens").fetchall()


def delete_expo_push_tokens(conn, tokens):
    if tokens:
        conn.execute("delete from public.expo_push_tokens where token = any(%s)", (list(tokens),))


# ---------- músicas do digest ----------
def music_users(conn):
    """[(id, músicas por dia)] de quem não desligou as músicas."""
    return conn.execute("select id, music_per_day from profiles where music_per_day > 0").fetchall()


def has_music_today(conn, uid, day) -> bool:
    return conn.execute(
        """select 1 from feed f join items i on i.id=f.item_id
           where f.user_id=%s and f.day=%s and i.kind='music' limit 1""",
        (uid, day),
    ).fetchone() is not None


def music_feedback(conn, uid):
    """[(embedding, artista, resumo, nota)] das músicas que a pessoa avaliou."""
    return conn.execute(
        """select i.embedding, i.author, i.summary, r.rating from ratings r join items i on i.id=r.item_id
           where r.user_id=%s and i.kind='music'""",
        (uid,),
    ).fetchall()


def music_pool(conn, uid, days: int):
    """Faixas já coletadas que a pessoa ainda não viu nem avaliou: (ids, urls, artistas, matriz de vetores)."""
    rows = conn.execute(
        """select i.id, i.url, coalesce(i.author,''), i.embedding from items i
           where i.kind='music' and i.embedding is not null
             and i.fetched_at > now() - make_interval(days => %s)
             and not exists (select 1 from feed f where f.user_id=%s and f.item_id=i.id)
             and not exists (select 1 from ratings r where r.user_id=%s and r.item_id=i.id)""",
        (days, uid, uid),
    ).fetchall()
    X = np.asarray([_np(r[3]) for r in rows], dtype=np.float32) if rows else np.zeros((0, 384), np.float32)
    return [r[0] for r in rows], [r[1] for r in rows], [r[2] for r in rows], X


def append_feed(conn, uid, day, rows):
    """Acrescenta faixas ao fim do digest de hoje. rows: [(item_id, score, explore)]"""
    start = conn.execute(
        """select greatest(coalesce(max(position), -1) + 1, 4)
             from feed where user_id=%s and day=%s""",
        (uid, day),
    ).fetchone()[0]
    write_feed(conn, uid, day, [(i, start + k, s, e) for k, (i, s, e) in enumerate(rows)])
