"""Papers do arXiv: novidades por categoria + buscas por palavra-chave geradas do perfil."""
from __future__ import annotations

import logging
import re
import time
import urllib.parse

from digall.sources.feeds import parse_feed
from digall.models import Item

log = logging.getLogger(__name__)
API = "https://export.arxiv.org/api/query"


def _query(search: str, n: int) -> list[Item]:
    params = urllib.parse.urlencode(
        {"search_query": search, "sortBy": "submittedDate", "sortOrder": "descending", "max_results": n}
    )
    items = parse_feed(f"{API}?{params}", "arxiv", "paper", n)
    time.sleep(3)  # regra de uso da API do arXiv: 1 requisição a cada 3s
    return items


def fetch(cfg: dict, keyword_queries: list[str]) -> list[Item]:
    a = cfg.get("arxiv") or {}
    out: list[Item] = []
    for cat in a.get("categories", []):
        out += _query(f"cat:{cat}", a.get("per_category", 40))
    for q in keyword_queries:
        phrase = q.replace('"', "")
        out += _query(f'all:"{phrase}"', a.get("per_query", 15))
    # arXiv devolve http://arxiv.org/abs/<id>v1 — normaliza para deduplicar versões
    for it in out:
        it.url = re.sub(r"v\d+$", "", it.url.replace("http://", "https://"))
    log.info("arxiv: %d itens (%d buscas por keyword)", len(out), len(keyword_queries))
    return out
