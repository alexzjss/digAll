"""Coleta via RSS/Atom: notícias/blogs, YouTube e Reddit — tudo grátis e sem chave.

Reddit entra como notícia; quando o post aponta para um paper do arXiv, vira o próprio paper.
"""
from __future__ import annotations

import html
import logging
import re
from datetime import datetime, timezone

import feedparser

from digall.models import Item

log = logging.getLogger(__name__)
UA = "digall/0.1 (personal research digest)"
_TAG = re.compile(r"<[^>]+>")


def clean(text: str | None, limit: int = 1200) -> str:
    text = html.unescape(_TAG.sub(" ", text or ""))
    return re.sub(r"\s+", " ", text).strip()[:limit]


def _date(entry) -> datetime | None:
    t = entry.get("published_parsed") or entry.get("updated_parsed")
    return datetime(*t[:6], tzinfo=timezone.utc) if t else None


_IMG = re.compile(r"""<img[^>]+src=["']([^"']+)["']""", re.I)


def https_image(url: str | None) -> str | None:
    """Só aceita imagens https (o app roda em https; http seria bloqueado como conteúdo misto)."""
    if not url:
        return None
    url = html.unescape(url.strip())
    if url.startswith("//"):
        url = "https:" + url
    if url.startswith("http://"):
        url = "https://" + url[len("http://"):]
    if not url.startswith("https://") or len(url) > 1000:
        return None
    if any(bad in url.lower() for bad in ("pixel", "spacer", "1x1", "/emoji/", "feedburner")):
        return None
    return url


def entry_image(e) -> str | None:
    """Miniatura do item: media:thumbnail (YouTube), media:content, enclosure ou 1º <img> do HTML."""
    for key in ("media_thumbnail", "media_content"):
        for m in e.get(key) or []:
            if m.get("url") and (key == "media_thumbnail" or "image" in (m.get("type") or "image")):
                if img := https_image(m["url"]):
                    return img
    for link in e.get("links") or []:
        if link.get("rel") == "enclosure" and "image" in (link.get("type") or ""):
            if img := https_image(link.get("href")):
                return img
    blobs = [e.get("summary") or ""] + [c.get("value", "") for c in e.get("content") or []]
    for blob in blobs:
        if m := _IMG.search(blob):
            if img := https_image(m.group(1)):
                return img
    return None


def parse_feed(url: str, source: str, kind: str, limit: int) -> list[Item]:
    feed = feedparser.parse(url, agent=UA)
    if feed.bozo and not feed.entries:
        log.warning("feed falhou %s: %s", url, feed.get("bozo_exception"))
        return []
    items = []
    for e in feed.entries[:limit]:
        link = e.get("link")
        title = clean(e.get("title"), 300)
        if not link or not title:
            continue
        summary = e.get("summary") or ""
        if not summary and e.get("media_description"):  # YouTube
            summary = e["media_description"]
        item = Item(
            url=link,
            source=source,
            kind=kind,
            title=title,
            summary=clean(summary),
            author=clean(e.get("author"), 200),
            published_at=_date(e),
            image_url=None if kind == "video" else entry_image(e),
        )
        items.append(reddit_item(item, summary) if source.startswith("reddit:") else item)
    return items


_ARXIV = re.compile(r"https?://(?:www\.)?arxiv\.org/(?:abs|pdf)/(\d{4}\.\d{4,5})")


def reddit_item(it: Item, raw_html: str = "") -> Item:
    """Post do Reddit que linka um paper do arXiv vira o paper (mesma URL que a coleta do arXiv usa)."""
    if m := _ARXIV.search(f"{it.url} {raw_html} {it.summary}"):
        it.kind = "paper"
        it.url = f"https://arxiv.org/abs/{m.group(1)}"
    return it


def fetch_all(cfg: dict) -> list[Item]:
    limit = cfg.get("limits", {}).get("per_feed", 30)
    out: list[Item] = []
    for name, url in (cfg.get("rss") or {}).items():
        out += parse_feed(url, f"rss:{name}", "news", limit)
    for name, channel in (cfg.get("youtube") or {}).items():
        url = f"https://www.youtube.com/feeds/videos.xml?channel_id={channel}"
        out += parse_feed(url, f"youtube:{name}", "video", limit)
    for sub in cfg.get("reddit") or []:
        url = f"https://www.reddit.com/r/{sub}/top/.rss?t=day"
        out += parse_feed(url, f"reddit:r/{sub}", "news", limit)
    log.info("feeds: %d itens", len(out))
    return out
