"""Livros: trechos de clássicos em domínio público (Project Gutenberg) e citações curtas (ZenQuotes).

Tudo gratuito e sem chave. A lista de livros fica em sources.yaml (books.gutenberg) e cada
execução sorteia alguns deles; os trechos entram no pool e são ranqueados pelo perfil como
qualquer outro item.
"""
from __future__ import annotations

import hashlib
import logging
import random
import re

import requests

from digall.models import Item
from digall.sources.feeds import UA

log = logging.getLogger(__name__)
GUTENBERG_TXT = "https://www.gutenberg.org/cache/epub/{id}/pg{id}.txt"
GUTENBERG_COVER = "https://www.gutenberg.org/cache/epub/{id}/pg{id}.cover.medium.jpg"
GUTENBERG_PAGE = "https://www.gutenberg.org/ebooks/{id}"

_START = re.compile(r"\*\*\*\s*START OF (THE|THIS) PROJECT GUTENBERG.*?\*\*\*", re.I | re.S)
_END = re.compile(r"\*\*\*\s*END OF (THE|THIS) PROJECT GUTENBERG", re.I)
_NOISE = re.compile(
    r"gutenberg|chapter|cap[íi]tulo|footnote|illustration|copyright|\[\d+\]|^\s*(book|livro|part|parte)\s+[ivxlc\d]+",
    re.I,
)


def body(text: str) -> str:
    """Remove o cabeçalho e o rodapé de licença do Project Gutenberg."""
    if m := _START.search(text):
        text = text[m.end():]
    if m := _END.search(text):
        text = text[: m.start()]
    return text


def passages(text: str, min_len: int = 200, max_len: int = 600) -> list[str]:
    """Parágrafos 'citáveis': prosa corrida de 200–600 caracteres, sem sumário, notas ou títulos."""
    out = []
    for raw in re.split(r"\n\s*\n", body(text)):
        p = re.sub(r"\s+", " ", raw).strip()
        if not (min_len <= len(p) <= max_len) or _NOISE.search(p):
            continue
        letters = sum(c.isalpha() for c in p)
        if letters < 0.75 * len(p):  # tabelas, índices, números
            continue
        if sum(c.isupper() for c in p) > 0.3 * letters:  # títulos em caixa alta
            continue
        if not p[-1] in ".!?…»\"'”":  # termina no meio de uma frase
            continue
        out.append(p.strip('_ '))
    return out


def fetch_gutenberg(cfg: dict, rng: random.Random | None = None) -> list[Item]:
    b = cfg.get("books") or {}
    books = b.get("gutenberg") or []
    if not books:
        return []
    rng = rng or random.Random()
    chosen = rng.sample(books, min(b.get("books_per_run", 8), len(books)))
    per_book = b.get("passages_per_book", 6)
    out: list[Item] = []
    for book in chosen:
        gid = int(book["id"])
        try:
            r = requests.get(GUTENBERG_TXT.format(id=gid), headers={"User-Agent": UA}, timeout=30)
            r.raise_for_status()
            r.encoding = r.encoding if r.encoding and r.encoding.lower() != "iso-8859-1" else "utf-8"
            ps = passages(r.text)
        except requests.RequestException as e:
            log.warning("gutenberg %s falhou: %s", gid, e)
            continue
        if not ps:
            log.warning("gutenberg %s: nenhum trecho aproveitável", gid)
            continue
        for p in rng.sample(ps, min(per_book, len(ps))):
            out.append(
                Item(
                    # o hash do trecho mantém a URL única (e estável entre execuções)
                    url=f"{GUTENBERG_PAGE.format(id=gid)}#t-{hashlib.sha1(p.encode()).hexdigest()[:12]}",
                    source="gutenberg",
                    kind="book",
                    title=book["title"],
                    summary=p,
                    author=book.get("author", ""),
                    image_url=GUTENBERG_COVER.format(id=gid),
                )
            )
    log.info("gutenberg: %d trechos de %d livros", len(out), len(chosen))
    return out


def fetch_quotes(cfg: dict) -> list[Item]:
    """Citações curtas (ZenQuotes: 50 aleatórias por chamada, sem chave; pede atribuição no app)."""
    url = (cfg.get("books") or {}).get("quotes_url")
    if not url:
        return []
    try:
        r = requests.get(url, headers={"User-Agent": UA}, timeout=20)
        r.raise_for_status()
        data = r.json()
    except (requests.RequestException, ValueError) as e:
        log.warning("citações falharam: %s", e)
        return []
    out = []
    for q in data if isinstance(data, list) else []:
        text, author = (q.get("q") or "").strip(), (q.get("a") or "").strip()
        if len(text) < 40 or not author or "zenquotes" in text.lower() or author.lower() == "zenquotes.io":
            continue
        out.append(
            Item(
                url=f"https://zenquotes.io/#q-{hashlib.sha1(text.encode()).hexdigest()[:12]}",
                source="zenquotes",
                kind="book",
                title=author,
                summary=text,
                author=author,
            )
        )
    log.info("citações: %d", len(out))
    return out


def fetch(cfg: dict) -> list[Item]:
    return fetch_gutenberg(cfg) + fetch_quotes(cfg)
