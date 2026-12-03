"""Completa a imagem (og:image) dos itens que vão aparecer no feed e vieram sem miniatura."""
from __future__ import annotations

import logging
import re
from urllib.parse import urljoin, urlparse

import requests

from digall.sources.feeds import UA, https_image

log = logging.getLogger(__name__)
_META = re.compile(r"<meta\b[^>]*>", re.I)
_ATTR = re.compile(r"""([a-zA-Z:_-]+)\s*=\s*["']([^"']*)["']""")
ORDER = ("og:image", "og:image:secure_url", "twitter:image", "twitter:image:src")


def og_image(page_url: str, timeout: float = 6.0) -> str | None:
    if urlparse(page_url).scheme not in ("http", "https"):
        return None
    try:
        r = requests.get(page_url, headers={"User-Agent": UA}, timeout=timeout, stream=True)
        if r.status_code != 200 or "html" not in r.headers.get("content-type", ""):
            return None
        head = next(r.iter_content(150_000), b"").decode(r.encoding or "utf-8", errors="ignore")
    except requests.RequestException as e:
        log.debug("og:image falhou %s: %s", page_url, e)
        return None
    found: dict[str, str] = {}
    for tag in _META.findall(head):
        attrs = {k.lower(): v for k, v in _ATTR.findall(tag)}
        key = (attrs.get("property") or attrs.get("name") or "").lower()
        if key in ORDER and attrs.get("content"):
            found.setdefault(key, attrs["content"])
    for key in ORDER:
        if key in found:
            return https_image(urljoin(page_url, found[key]))
    return None
