"""Job diário do digAll (roda no GitHub Actions).

  1. Re-vetoriza perfis que mudaram (questionário/notas).
  2. Gera buscas personalizadas por palavra-chave (sem LLM) a partir de perfis + 👍 recentes.
  3. Coleta arXiv + RSS + YouTube + Reddit + livros (Gutenberg e citações) para o pool compartilhado.
  4. Vetoriza os itens novos.
  5. Para cada pessoa: recalcula os vetores de interesse (geral e por categoria, usados pelo feed
     infinito no Postgres) e grava o digest de hoje: 1 item por categoria ligada.
  6. Completa imagens, limpa itens antigos e envia a notificação 'seu digest chegou'.

Uso:  python -m digall.run_daily [--force] [--skip-fetch]
"""
from __future__ import annotations

import argparse
import logging
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime
from pathlib import Path
from zoneinfo import ZoneInfo

import numpy as np
import yaml

from digall import db, enrich, push, rank
from digall.embed import embed, text_vector
from digall.keywords import keyphrases
from digall.models import CATEGORIES
from digall.sources import arxiv, books, feeds

log = logging.getLogger("digall")
TZ = ZoneInfo("America/Sao_Paulo")
CFG = Path(__file__).resolve().parent.parent / "sources.yaml"


def build_queries(conn, user_rows, per_user: int = 4, cap: int = 40) -> list[str]:
    queries: list[str] = []
    for uid, topics, _ in user_rows:
        queries += [t.strip() for t in (topics or []) if t.strip()]
        texts = db.liked_texts(conn, uid) or [db.profile_text(conn, uid)]
        queries += keyphrases(texts, embed, top_n=per_user)
    seen, out = set(), []
    for q in queries:
        if q.lower() not in seen:
            seen.add(q.lower())
            out.append(q)
    return out[:cap]


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--force", action="store_true", help="refaz o digest de hoje mesmo se já existir")
    ap.add_argument("--skip-fetch", action="store_true", help="não coleta fontes, só ranqueia")
    args = ap.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    cfg = yaml.safe_load(CFG.read_text())
    with db.connect() as conn:
        run(
            conn,
            cfg=cfg,
            today=datetime.now(TZ).date(),
            rng=np.random.default_rng(),
            force=args.force,
            skip_fetch=args.skip_fetch,
        )


def run(
    conn,
    *,
    cfg: dict,
    today: date,
    rng: np.random.Generator,
    force: bool = False,
    skip_fetch: bool = False,
    images: bool = True,
    notify: bool = True,
) -> set[str]:
    """Um dia do pipeline. Separado de main() para a bancada (tests/bench) simular outras datas
    e pular rede (coleta, og:image, push). Devolve os ids das pessoas que ganharam digest novo."""
    limits = cfg.get("limits", {})

    # 1) perfis
    for uid, about, notes, avoid in db.stale_profiles(conn):
        db.set_profile_vectors(conn, uid, text_vector(about, notes), text_vector(avoid))
        log.info("perfil vetorizado: %s", uid)
    conn.commit()

    user_rows = db.users(conn)

    # 2–4) coleta + embeddings
    if not skip_fetch:
        queries = build_queries(conn, user_rows)
        log.info("buscas de hoje: %s", queries)
        items = feeds.fetch_all(cfg) + arxiv.fetch(cfg, queries) + books.fetch(cfg)
        log.info("novos itens: %d", db.upsert_items(conn, items))
        conn.commit()
    missing = db.items_missing_embedding(conn)
    for start in range(0, len(missing), 256):
        batch = missing[start : start + 256]
        vecs = embed([f"{t}. {s}"[:2000] for _, t, s in batch])
        db.set_item_embeddings(conn, [r[0] for r in batch], list(vecs))
        conn.commit()
    log.info("itens vetorizados: %d", len(missing))

    # 4b) temas "Em alta" para o seletor de palavras-chave (extraídos dos itens recentes, sem LLM)
    trending = keyphrases(db.recent_item_texts(conn), embed, top_n=30)
    log.info("temas em alta: %d", db.upsert_trending_keywords(conn, trending))
    conn.commit()

    # 5) vetores de interesse + digest por pessoa
    new_digests: set[str] = set()
    for uid, _, categories in user_rows:
        categories = [c for c in CATEGORIES if c in (categories or CATEGORIES)]
        u = db.user_state(conn, uid, categories)
        rate = rank.explore_rate(u.explore_stats)
        general = rank.interest_vector(u)
        vectors = {"all": general} | {k: rank.category_vector(u, k, general) for k in CATEGORIES}
        db.write_user_vectors(conn, uid, vectors, rate)
        conn.commit()

        exists = conn.execute("select 1 from feed where user_id=%s and day=%s limit 1", (uid, today)).fetchone()
        if exists and not force:
            continue
        if exists:
            conn.execute(
                """delete from feed f where f.user_id=%s and f.day=%s and not exists
                   (select 1 from ratings r where r.user_id=f.user_id and r.item_id=f.item_id)""",
                (uid, today),
            )
        ids, kinds, X = db.candidates(conn, uid, limits.get("candidate_days", 7))
        if not ids:
            log.warning("sem candidatos para %s", uid)
            continue
        scores = rank.score(u, X, kinds, rng)
        picks = rank.daily_digest(scores, kinds, categories, rate, rng)
        db.write_feed(conn, uid, today, [(ids[i], pos, s, e) for pos, (i, s, e) in enumerate(picks)])
        conn.commit()
        new_digests.add(str(uid))
        log.info(
            "digest %s: %s (exploração %.0f%%, 👍%d 👎%d)",
            uid, [kinds[i] for i, _, _ in picks], rate * 100, len(u.liked), len(u.disliked),
        )

    # 6a) imagens: completa og:image das notícias recentes (em paralelo: são requisições lentas)
    todo = db.recent_items_missing_image(conn) if images else []
    with ThreadPoolExecutor(max_workers=16) as pool:
        found = list(pool.map(lambda r: (r[0], enrich.og_image(r[1])), todo))
    for item_id, img in found:
        if img:
            db.set_item_image(conn, item_id, img)
    conn.commit()
    log.info("imagens completadas via og:image: %d de %d", sum(bool(i) for _, i in found), len(todo))

    log.info("limpeza: %d itens antigos removidos", db.cleanup(conn, limits.get("keep_days", 60)))
    conn.commit()

    # 6b) notificação para quem ganhou digest novo
    titles = db.digest_titles(conn, today)
    payloads = {uid: push.message(titles.get(uid, [])) for uid in new_digests} if notify else {}
    db.delete_push_subscriptions(conn, push.send_all(db.push_subscriptions(conn), payloads))
    conn.commit()
    return new_digests


if __name__ == "__main__":
    main()
