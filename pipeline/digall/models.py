from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime

# Ordem de exibição das categorias no app e no digest diário.
CATEGORIES = ("news", "paper", "video", "book")


@dataclass
class Item:
    url: str
    source: str
    kind: str  # news | paper | video | book
    title: str
    summary: str = ""
    author: str = ""
    published_at: datetime | None = None
    image_url: str | None = None

    def text(self) -> str:
        """Texto usado para gerar o embedding."""
        return f"{self.title}. {self.summary}"[:2000]


@dataclass
class UserState:
    """Tudo que o ranking precisa saber sobre uma pessoa."""

    id: str
    profile_vec: "object | None"  # np.ndarray (384,)
    avoid_vec: "object | None"
    categories: list = field(default_factory=lambda: list(CATEGORIES))  # categorias ligadas
    liked: list = field(default_factory=list)  # embeddings dos 👍
    liked_kinds: list = field(default_factory=list)  # categoria de cada 👍
    disliked: list = field(default_factory=list)  # embeddings dos 👎
    disliked_kinds: list = field(default_factory=list)
    clicked: list = field(default_factory=list)  # embeddings clicados sem rating
    lingered: list = field(default_factory=list)  # ficou bastante tempo no card, sem avaliar
    skipped: list = field(default_factory=list)  # passou o card em menos de 2s, sem avaliar
    explore_stats: dict = field(default_factory=dict)  # {"explore": (likes, n), "exploit": (likes, n)}
