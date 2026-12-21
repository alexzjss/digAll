"""Completa a imagem (og:image) dos itens que vão aparecer no feed e vieram sem miniatura."""
from __future__ import annotations

import logging
import re
from html.parser import HTMLParser
from urllib.parse import parse_qs, urljoin, urlparse

import requests

from digall.sources.feeds import UA, https_image

log = logging.getLogger(__name__)
_META = re.compile(r"<meta\b[^>]*>", re.I)
_ATTR = re.compile(r"""([a-zA-Z:_-]+)\s*=\s*["']([^"']*)["']""")
ORDER = ("og:image", "og:image:secure_url", "twitter:image", "twitter:image:src")
_ARXIV_ID = re.compile(r"arxiv\.org/(?:abs|pdf|html)/([^?#]+)", re.I)
_GUTENBERG_ID = re.compile(r"(?:/ebooks/|/cache/epub/)(\d+)", re.I)


class _FirstFigureImage(HTMLParser):
    def __init__(self):
        super().__init__()
        self.figure_depth = 0
        self.source: str | None = None

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag == "figure":
            self.figure_depth += 1
        elif tag == "img" and self.figure_depth and self.source is None:
            self.source = dict(attrs).get("src")

    def handle_endtag(self, tag: str) -> None:
        if tag == "figure" and self.figure_depth:
            self.figure_depth -= 1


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
    finally:
        if "r" in locals():
            r.close()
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


def arxiv_figure_image(paper_url: str, timeout: float = 8.0) -> str | None:
    match = _ARXIV_ID.search(paper_url)
    if not match:
        return None
    paper_id = re.sub(r"v\d+$", "", match.group(1))
    page_url = f"https://arxiv.org/html/{paper_id}"
    try:
        response = requests.get(page_url, headers={"User-Agent": UA}, timeout=timeout, stream=True)
        if response.status_code != 200 or "html" not in response.headers.get("content-type", "text/html"):
            return None
        html = next(response.iter_content(300_000), b"").decode(response.encoding or "utf-8", errors="ignore")
    except requests.RequestException as error:
        log.debug("figura do arXiv falhou %s: %s", page_url, error)
        return None
    finally:
        if "response" in locals():
            response.close()
    parser = _FirstFigureImage()
    parser.feed(html)
    if not parser.source:
        return None
    image = https_image(urljoin(page_url, parser.source))
    if image and urlparse(image).scheme == "https" and urlparse(image).netloc:
        return image
    return None


def _youtube_id(video_url: str) -> str | None:
    parsed = urlparse(video_url)
    host = parsed.hostname or ""
    if host == "youtu.be":
        return parsed.path.strip("/").split("/")[0] or None
    if host.endswith("youtube.com"):
        if video_id := parse_qs(parsed.query).get("v", [None])[0]:
            return video_id
        match = re.match(r"^/(?:embed|shorts|live)/([^/?]+)", parsed.path)
        return match.group(1) if match else None
    return None


def _image_exists(url: str, timeout: float = 6.0, minimum_bytes: int = 0) -> bool:
    try:
        response = requests.get(url, headers={"User-Agent": UA}, timeout=timeout, stream=True)
        content_type = response.headers.get("content-type", "").lower()
        content_length = int(response.headers.get("content-length", "0") or 0)
        return response.status_code == 200 and content_type.startswith("image/") and (
            content_length == 0 or content_length >= minimum_bytes
        )
    except (requests.RequestException, ValueError) as error:
        log.debug("verificação de imagem falhou %s: %s", url, error)
        return False
    finally:
        if "response" in locals():
            response.close()


def youtube_thumbnail(video_url: str, timeout: float = 6.0) -> str | None:
    video_id = _youtube_id(video_url)
    if not video_id:
        return None
    for quality, minimum_bytes in (("maxresdefault", 5000), ("hqdefault", 1000)):
        image = f"https://i.ytimg.com/vi/{video_id}/{quality}.jpg"
        if _image_exists(image, timeout, minimum_bytes):
            return image
    return None


def gutenberg_cover(book_url: str, timeout: float = 6.0) -> str | None:
    match = _GUTENBERG_ID.search(book_url)
    if not match:
        return None
    book_id = match.group(1)
    image = f"https://www.gutenberg.org/cache/epub/{book_id}/pg{book_id}.cover.medium.jpg"
    return image if _image_exists(image, timeout, 1000) else None


def image_for(kind: str, url: str) -> str | None:
    if kind == "news":
        return og_image(url)
    if kind == "paper":
        return arxiv_figure_image(url)
    if kind == "video":
        return youtube_thumbnail(url)
    if kind == "book":
        return gutenberg_cover(url)
    return None
