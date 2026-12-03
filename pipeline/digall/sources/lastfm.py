"""Last.fm (opcional): artistas parecidos. É o que substitui as recomendações do Spotify, descontinuadas.

Chave grátis em last.fm/api. Sem LASTFM_API_KEY o digest de músicas usa só gêneros.
"""
from __future__ import annotations

import logging
import os

import requests

log = logging.getLogger(__name__)
URL = "https://ws.audioscrobbler.com/2.0/"


def enabled() -> bool:
    return bool(os.environ.get("LASTFM_API_KEY", "").strip())


def similar_artists(name: str, limit: int = 8, session: requests.Session | None = None) -> list[str]:
    try:
        r = (session or requests).get(
            URL,
            params={"method": "artist.getsimilar", "artist": name, "limit": limit, "autocorrect": 1,
                    "api_key": os.environ["LASTFM_API_KEY"].strip(), "format": "json"},
            timeout=10,
        )
        r.raise_for_status()
        return [a["name"] for a in r.json().get("similarartists", {}).get("artist", []) if a.get("name")]
    except Exception as e:  # opcional: nunca derruba o job
        log.warning("last.fm falhou para %r: %s", name, e)
        return []
