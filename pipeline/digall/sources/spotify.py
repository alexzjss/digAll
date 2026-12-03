"""Cliente mínimo da Web API do Spotify (só o que o digest de músicas precisa).

Só busca de faixas, com o token do próprio app (client credentials): ninguém precisa conectar a conta do
Spotify. Respeita o limite atual de 10 resultados por busca e não usa recomendações, artistas relacionados
nem endpoints em lote (foram removidos da API).

Segredos (variáveis de ambiente): SPOTIFY_CLIENT_ID e SPOTIFY_CLIENT_SECRET. Sem eles, o digest de
músicas é simplesmente pulado.
"""
from __future__ import annotations

import base64
import logging
import os
import time
from datetime import datetime, timezone

import requests

from digall.models import Item

log = logging.getLogger(__name__)
ACCOUNTS = "https://accounts.spotify.com/api/token"
API = "https://api.spotify.com/v1"
SEARCH_MAX = 10  # limite máximo por página desde fev/2026
TIMEOUT = 15


def credentials() -> tuple[str, str] | None:
    cid, secret = os.environ.get("SPOTIFY_CLIENT_ID", "").strip(), os.environ.get("SPOTIFY_CLIENT_SECRET", "").strip()
    return (cid, secret) if cid and secret else None


class Spotify:
    def __init__(self, client_id: str, client_secret: str, market: str = "BR", session: requests.Session | None = None):
        self._basic = base64.b64encode(f"{client_id}:{client_secret}".encode()).decode()
        self.market = market
        self.http = session or requests.Session()
        self._app: tuple[str, float] | None = None

    # ---------- tokens ----------
    def _token(self, data: dict) -> dict:
        r = self.http.post(ACCOUNTS, data=data, headers={"Authorization": f"Basic {self._basic}"}, timeout=TIMEOUT)
        r.raise_for_status()
        return r.json()

    def app_token(self) -> str:
        if not self._app or self._app[1] < time.time() + 30:
            j = self._token({"grant_type": "client_credentials"})
            self._app = (j["access_token"], time.time() + j.get("expires_in", 3600))
        return self._app[0]

    # ---------- chamadas ----------
    def _get(self, path: str, token: str, **params) -> dict:
        for attempt in range(3):
            r = self.http.get(f"{API}{path}", params=params, headers={"Authorization": f"Bearer {token}"}, timeout=TIMEOUT)
            if r.status_code == 429:  # limite de taxa: respeita o Retry-After
                time.sleep(min(int(r.headers.get("Retry-After", "2")), 20))
                continue
            r.raise_for_status()
            return r.json()
        raise RuntimeError("Spotify: limite de taxa excedido")

    def search_tracks(self, query: str, offset: int = 0) -> list[dict]:
        j = self._get("/search", self.app_token(), q=query, type="track", limit=SEARCH_MAX, offset=offset, market=self.market)
        return [t for t in (j.get("tracks", {}).get("items") or []) if t and t.get("id") and t.get("is_playable", True)]


# ---------- conversão ----------
def _release(date: str | None) -> datetime | None:
    try:
        parts = [int(p) for p in (date or "").split("-")]
        return datetime(parts[0], parts[1] if len(parts) > 1 else 1, parts[2] if len(parts) > 2 else 1, tzinfo=timezone.utc)
    except (ValueError, IndexError):
        return None


def _cover(images: list[dict]) -> str | None:
    """Maior imagem até 640px; o card mostra a capa grande."""
    imgs = sorted((i for i in images or [] if i.get("url")), key=lambda i: i.get("width") or 0, reverse=True)
    return imgs[0]["url"] if imgs else None


def track_url(track_id: str) -> str:
    return f"https://open.spotify.com/track/{track_id}"


def to_item(track: dict, tag: str) -> Item:
    """Faixa do Spotify → Item. `tag` diz de onde ela veio (gênero buscado ou 'parecido com X'): vai no
    resumo porque a faixa não traz gênero, e é isso que dá ao embedding algum sinal de estilo."""
    album = track.get("album") or {}
    artists = ", ".join(a["name"] for a in track.get("artists") or [] if a.get("name"))
    year = (album.get("release_date") or "")[:4]
    summary = f"{tag}. Álbum: {album.get('name', '')}{f' ({year})' if year else ''}"
    return Item(
        url=track_url(track["id"]),
        source="spotify",
        kind="music",
        title=track.get("name", ""),
        summary=summary,
        author=artists,
        published_at=_release(album.get("release_date")),
        image_url=_cover(album.get("images")),
    )
