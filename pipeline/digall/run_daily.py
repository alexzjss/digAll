"""Job diário do digAll (roda no GitHub Actions).

  1. Re-vetoriza perfis que mudaram (questionário/notas).
  2. Gera buscas personalizadas por palavra-chave (sem LLM) a partir de perfis + 👍 recentes.
  3. Coleta arXiv + RSS + YouTube + Reddit para o pool compartilhado.
  4. Vetoriza os itens novos.
  5. Para cada pessoa: pontua candidatos, aplica o bandit de exploração e grava o digest de hoje.

Uso:  python -m digall.run_daily [--force] [--skip-fetch]
"""
from __future__ import annotations

import argparse
import logging
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

import numpy as np
import yaml

from digall import db, enrich, rank
from digall.embed import embed, text_vector
from digall.keywords import keyphrases
from digall.sources import arxiv, feeds

log = logging.getLogger("digall")
TZ = ZoneInfo("America/Sao_Paulo")
CFG = Path(__file__).resolve().parent.parent / "sources.yaml"


def build_queries(conn, user_rows, per_user: int = 4, cap: int = 25) -> list[str]:
    queries: list[str] = []
    for uid, _, topics in user_rows:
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
    limits = cfg.get("limits", {})
    today = datetime.now(TZ).date()
    rng = np.random.default_rng()

    with db.connect() as conn:
        # 1) perfis
        for uid, about, notes, avoid in db.stale_profiles(conn):
            db.set_profile_vectors(conn, uid, text_vector(about, notes), text_vector(avoid))
            log.info("perfil vetorizado: %s", uid)
        conn.commit()

        user_rows = db.users(conn)

        # 2–4) coleta + embeddings
        if not args.skip_fetch:
            queries = build_queries(conn, user_rows)
            log.info("buscas de hoje: %s", queries)
            items = feeds.fetch_all(cfg) + arxiv.fetch(cfg, queries)
            log.info("novos itens: %d", db.upsert_items(conn, items))
            conn.commit()
        missing = db.items_missing_embedding(conn)
        for start in range(0, len(missing), 256):
            batch = missing[start : start + 256]
            vecs = embed([f"{t}. {s}"[:2000] for _, t, s in batch])
            db.set_item_embeddings(conn, [r[0] for r in batch], list(vecs))
            conn.commit()
        log.info("itens vetorizados: %d", len(missing))

        # 5) digest por pessoa
        for uid, per_day, _ in user_rows:
            exists = conn.execute("select 1 from feed where user_id=%s and day=%s limit 1", (uid, today)).fetchone()
            if exists and not args.force:
                continue
            if exists:
                conn.execute(
                    """delete from feed f where f.user_id=%s and f.day=%s and not exists
                       (select 1 from ratings r where r.user_id=f.user_id and r.item_id=f.item_id)""",
                    (uid, today),
                )
            u = db.user_state(conn, uid, per_day)
            ids, kinds, X = db.candidates(conn, uid, limits.get("candidate_days", 7))
            if not ids:
                log.warning("sem candidatos para %s", uid)
                continue
            scores = rank.score(u, X, rng)
            rate = rank.explore_rate(u.explore_stats)
            picks = rank.select(scores, X, kinds, per_day or 15, rate, rng)
            db.write_feed(conn, uid, today, [(ids[i], pos, s, e) for pos, (i, s, e) in enumerate(picks)])
            conn.commit()
            log.info(
                "digest %s: %d itens (exploração %.0f%%, 👍%d 👎%d)",
                uid, len(picks), rate * 100, len(u.liked), len(u.disliked),
            )

        # imagens: completa og:image só dos itens que aparecem no feed de hoje
        filled = 0
        for item_id, url in db.feed_items_missing_image(conn, today):
            if img := enrich.og_image(url):
                db.set_item_image(conn, item_id, img)
                filled += 1
        conn.commit()
        log.info("imagens completadas via og:image: %d", filled)

        log.info("limpeza: %d itens antigos removidos", db.cleanup(conn, limits.get("keep_days", 60)))
        conn.commit()


if __name__ == "__main__":
    main()
