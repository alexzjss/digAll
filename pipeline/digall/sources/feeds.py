"""Coleta via RSS/Atom: notícias/blogs, YouTube e Reddit — tudo grátis e sem chave."""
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
        items.append(
            Item(
                url=link,
                source=source,
                kind=kind,
                title=title,
                summary=clean(summary),
                author=clean(e.get("author"), 200),
                published_at=_date(e),
            )
        )
    return items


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
        out += parse_feed(url, f"reddit:r/{sub}", "post", limit)
    log.info("feeds: %d itens", len(out))
    return out
