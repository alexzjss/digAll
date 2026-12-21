"""Job diário do digAll (roda no GitHub Actions).

  perfis → coleta → embeddings → keywords/tópicos/histórias → interesses/bandits/LTR
  → músicas → imagens → limpeza → push (o digest textual é criado em /api/today).

Uso:  python -m digall.run_daily [--force] [--skip-fetch]
"""
from __future__ import annotations

import argparse
import logging
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

import numpy as np
import yaml

from digall import arms, db, enrich, interests, ltr, music, push, stories, topics
from digall.embed import embed, text_vector
from digall.keywords import keyphrases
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


def embed_pending(conn) -> int:
    """Vetoriza os itens que ainda não têm embedding (coleta do dia e faixas de música)."""
    missing = db.items_missing_embedding(conn)
    for start in range(0, len(missing), 256):
        batch = missing[start : start + 256]
        vecs = embed([f"{t}. {s}"[:2000] for _, t, s in batch])
        db.set_item_embeddings(conn, [r[0] for r in batch], list(vecs))
        conn.commit()
    return len(missing)


def embed_keyword_catalog(conn) -> int:
    missing = db.keywords_missing_embedding(conn)
    for start in range(0, len(missing), 256):
        batch = missing[start : start + 256]
        vectors = embed([f"{pt} / {en}" for _, pt, en in batch])
        db.set_keyword_embeddings(conn, [row[0] for row in batch], list(vectors))
        conn.commit()
    return len(missing)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--force", action="store_true", help="compatibilidade com o workflow diário")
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

        # 2) coleta
        if not args.skip_fetch:
            queries = build_queries(conn, user_rows)
            log.info("buscas de hoje: %s", queries)
            items = feeds.fetch_all(cfg) + arxiv.fetch(cfg, queries) + books.fetch(cfg)
            log.info("novos itens: %d", db.upsert_items(conn, items))
            conn.commit()

        # 3) embeddings de itens
        log.info("itens vetorizados: %d", embed_pending(conn))

        # 4) embeddings do catálogo de palavras-chave
        trending = keyphrases(db.recent_item_texts(conn), embed, top_n=30)
        log.info("temas em alta: %d", db.upsert_trending_keywords(conn, trending))
        conn.commit()
        log.info("palavras-chave vetorizadas: %d", embed_keyword_catalog(conn))

        # 5–6) tópicos e histórias
        log.info("itens com tópico: %d", topics.run(conn))
        conn.commit()
        log.info("itens agrupados em histórias: %d", stories.run(conn))
        conn.commit()

        # 7–9) interesses, bandits e aprendizado
        log.info("slots de interesse atualizados: %d", interests.run(conn))
        conn.commit()
        log.info("arms globais atualizados: %d", arms.run(conn))
        conn.commit()
        log.info("LTR: %s", ltr.run(conn))
        conn.commit()

        # 10) músicas; a rota /api/today cria o restante do digest sob demanda.
        try:
            log.info("pessoas com músicas novas: %d", music.run(conn, cfg.get("music", {}), today, rng, lambda: embed_pending(conn)))
        except Exception:
            conn.rollback()
            log.exception("etapa de músicas falhou")

        # 11) imagens
        todo = db.recent_items_missing_image(conn)
        with ThreadPoolExecutor(max_workers=16) as pool:
            found = list(pool.map(lambda r: (r[0], enrich.og_image(r[1])), todo))
        for item_id, img in found:
            if img:
                db.set_item_image(conn, item_id, img)
        conn.commit()
        log.info("imagens completadas via og:image: %d de %d", sum(bool(i) for _, i in found), len(todo))

        log.info("limpeza: %d itens antigos removidos", db.cleanup(conn, limits.get("keep_days", 60)))
        conn.commit()

        # 13) push: o digest textual nasce sob demanda; a notificação abre a porta para /api/today.
        subscriptions = db.push_subscriptions(conn)
        social = db.social_summary(conn)
        payloads = {
            str(uid): push.message([], social.get(str(uid)))
            for _, uid, _, _, _ in subscriptions
        }
        expired = push.send_all(subscriptions, payloads)
        db.delete_push_subscriptions(conn, expired)
        conn.commit()


if __name__ == "__main__":
    main()
