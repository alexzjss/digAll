"""Músicas do digest: 1 a 3 faixas por pessoa por dia (profiles.music_per_day), entregues junto das demais.

Não é uma categoria: as faixas são itens `kind='music'` que entram no `feed` do dia depois dos itens das
categorias. Notas (👍/👎) nelas ensinam só o gosto musical e NÃO entram no vetor de interesse dos textos.

Como cada pessoa recebe as suas:
  1. Gosto. Se conectou o Spotify: top artistas e faixas dela (gêneros dos artistas). Sempre: artistas e
     estilos das músicas que ela curtiu (+) e rejeitou (−) aqui. Sem nada disso: gêneros padrão do sources.yaml.
  2. Candidatas. Buscas no Spotify por gênero (com ano e página sortidos, para não repetir os mesmos
     hits) e, com LASTFM_API_KEY, por artistas parecidos com os que ela gosta. Somam-se faixas já
     coletadas antes que ela ainda não viu.
  3. Escolha. Similaridade (embedding) com o vetor de gosto; com probabilidade `explore` uma vaga vira
     descoberta (sorteio entre as melhores). No máximo uma faixa por artista no dia.
"""
from __future__ import annotations

import logging
import random
import re
from dataclasses import dataclass, field
from typing import Callable

import numpy as np

from digall import db, rank
from digall.embed import text_vector
from digall.sources import lastfm, spotify

log = logging.getLogger(__name__)

DEFAULT_GENRES = [
    "mpb", "bossa nova", "samba", "jazz", "indie", "rock alternativo", "eletrônica", "hip hop",
    "soul", "folk", "música clássica", "pop", "reggae", "funk", "ambient",
]


@dataclass
class Taste:
    genres: list[str] = field(default_factory=list)  # estilos preferidos (do Spotify e das curtidas)
    artists: list[str] = field(default_factory=list)  # artistas preferidos (sementes de "parecidos")
    avoid_artists: set[str] = field(default_factory=set)  # artistas rejeitados: nunca voltam
    seen_urls: set[str] = field(default_factory=set)  # top faixas dela: não são novidade
    liked_vecs: list = field(default_factory=list)
    disliked_vecs: list = field(default_factory=list)
    seed_vec: np.ndarray | None = None


# ---------- utilitários puros (testados) ----------
def primary_artist(author: str | None) -> str:
    """'Caetano Veloso, Gilberto Gil' → 'caetano veloso' (chave para 'uma faixa por artista')."""
    return re.split(r",|&| feat\.? ", (author or "").lower())[0].strip()


def tag_of(summary: str | None) -> str:
    """O gênero/origem que ficou no começo do resumo ('jazz. Álbum: …' → 'jazz')."""
    return (summary or "").split(". Álbum:")[0].strip()


def pick_tracks(
    scores: np.ndarray, artists: list[str], n: int, explore: float, rng: np.random.Generator, band: int = 12
) -> list[tuple[int, float, bool]]:
    """Escolhe até `n` faixas, no máximo uma por artista. Cada vaga vira descoberta com prob. `explore`:
    sorteia entre as posições 2..band do que sobrou em vez de pegar a melhor. [(índice, score, descoberta)]"""
    order = [int(i) for i in np.argsort(-scores)]
    used: set[str] = set()
    out: list[tuple[int, float, bool]] = []
    while len(out) < n:
        avail = [i for i in order if primary_artist(artists[i]) not in used]
        if not avail:
            break
        is_explore = len(avail) > 1 and rng.random() < explore
        i = int(rng.choice(avail[1:band])) if is_explore else avail[0]
        out.append((i, float(scores[i]), bool(is_explore)))
        used.add(primary_artist(artists[i]))
        order.remove(i)
    return out


def build_queries(
    taste: Taste, defaults: list[str], rng: random.Random, n: int, similar: Callable[[str], list[str]] | None = None
) -> list[tuple[str, str]]:
    """[(consulta de busca do Spotify, tag)]. Metade vem de artistas parecidos (se houver Last.fm),
    o resto de gêneros — os dela primeiro; sem nenhum, os gêneros padrão."""
    out: list[tuple[str, str]] = []
    if similar:
        for seed in rng.sample(taste.artists, min(len(taste.artists), max(1, n // 2))):
            for name in similar(seed)[:3]:
                out.append((f'artist:"{name}"', f"parecido com {seed}"))
    genres = list(dict.fromkeys(taste.genres)) or list(defaults)
    rng.shuffle(genres)
    while len(out) < n and genres:
        g = genres.pop()
        year = rng.choice(["", "", "year:2015-2026", "year:1990-2014", "year:1960-1989"])
        out.append((f'genre:"{g}" {year}'.strip(), g))
    return out[:n]


# ---------- gosto da pessoa ----------
def _split_genres(items: list[dict], limit: int = 12) -> list[str]:
    genres: dict[str, int] = {}
    for a in items:
        for g in a.get("genres") or []:
            genres[g] = genres.get(g, 0) + 1
    return [g for g, _ in sorted(genres.items(), key=lambda kv: -kv[1])][:limit]


def taste_for_user(conn, uid, sp: spotify.Spotify | None, user_token: str | None) -> Taste:
    t = Taste()
    for emb, author, summary, rating in db.music_feedback(conn, uid):
        bucket = (t.liked_vecs if rating == 1 else t.disliked_vecs)
        if emb is not None:
            bucket.append(db._np(emb))
        if rating == 1:
            t.artists.append(primary_artist(author))
            if tag_of(summary) and not tag_of(summary).startswith("parecido"):
                t.genres.append(tag_of(summary))
        else:
            t.avoid_artists.add(primary_artist(author))
    if sp and user_token:
        try:
            top_artists = sp.top("artists", user_token)
            top_tracks = sp.top("tracks", user_token)
            t.artists += [a["name"] for a in top_artists[:10]]
            t.genres += _split_genres(top_artists)
            t.seen_urls |= {spotify.track_url(x["id"]) for x in top_tracks if x.get("id")}
            seed_text = ", ".join(t.genres[:12] + [a["name"] for a in top_artists[:10]])
            t.seed_vec = text_vector(seed_text) if seed_text else None
        except Exception as e:  # sem escopo/limite: segue só com o que as notas ensinaram
            log.warning("top do Spotify indisponível para %s: %s", uid, e)
    t.artists = [a for a in dict.fromkeys(t.artists) if a]
    return t


def taste_vector(t: Taste) -> np.ndarray | None:
    parts = [(1.0, t.seed_vec),
             (0.8, np.mean(t.liked_vecs, axis=0) if t.liked_vecs else None),
             (-0.5, np.mean(t.disliked_vecs, axis=0) if t.disliked_vecs else None)]
    return rank._combine(parts)


# ---------- execução diária ----------
def run(conn, cfg: dict, today, rng_np: np.random.Generator, embed_pending: Callable[[], None]) -> int:
    """Monta as músicas de hoje para quem ainda não tem. Devolve quantas pessoas ganharam músicas."""
    creds = spotify.credentials()
    if not creds:
        log.info("músicas: SPOTIFY_CLIENT_ID/SPOTIFY_CLIENT_SECRET não definidos; etapa pulada")
        return 0
    rng = random.Random()
    sp = spotify.Spotify(*creds, market=cfg.get("market", "BR"))
    defaults = cfg.get("default_genres") or DEFAULT_GENRES
    explore = float(cfg.get("explore", 0.25))
    n_queries = int(cfg.get("queries_per_user", 6))
    pool_days = int(cfg.get("pool_days", 30))
    similar = lastfm.similar_artists if lastfm.enabled() else None
    done = 0

    for uid, per_day, refresh in db.music_users(conn):
        if db.has_music_today(conn, uid, today):
            continue
        try:
            token = None
            if refresh:
                try:
                    token, rotated = sp.user_token(refresh)
                    if rotated:
                        db.set_spotify_refresh_token(conn, uid, rotated)
                except spotify.Revoked:
                    db.revoke_spotify(conn, uid)
                    log.info("Spotify revogado por %s: segue sem a conexão", uid)
            taste = taste_for_user(conn, uid, sp, token)

            fresh = []
            for q, tag in build_queries(taste, defaults, rng, n_queries, similar):
                try:
                    tracks = sp.search_tracks(q, offset=rng.randrange(0, 30))
                except Exception as e:
                    log.warning("busca %r falhou: %s", q, e)
                    continue
                fresh += [spotify.to_item(x, tag) for x in tracks]
            if fresh:
                db.upsert_items(conn, fresh)
                conn.commit()
                embed_pending()

            ids, urls, authors, X = db.music_pool(conn, uid, pool_days)
            keep = [i for i, (u, a) in enumerate(zip(urls, authors))
                    if u not in taste.seen_urls and primary_artist(a) not in taste.avoid_artists]
            if not keep:
                log.warning("músicas: sem candidatas para %s", uid)
                continue
            ids, authors, X = [ids[i] for i in keep], [authors[i] for i in keep], X[keep]
            q = taste_vector(taste)
            scores = (X @ q + 1) / 2 if q is not None else rng_np.random(len(X))
            picks = pick_tracks(scores, authors, per_day, explore, rng_np)
            db.append_feed(conn, uid, today, [(ids[i], s, e) for i, s, e in picks])
            conn.commit()
            done += 1
            log.info("músicas %s: %d (%s)", uid, len(picks), [authors[i] for i, _, _ in picks])
        except Exception:
            conn.rollback()
            log.exception("músicas falharam para %s (o digest do dia segue sem elas)", uid)
    return done
