from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime


@dataclass
class Item:
    url: str
    source: str
    kind: str  # paper | news | video | post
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
    items_per_day: int
    profile_vec: "object | None"  # np.ndarray (384,)
    avoid_vec: "object | None"
    liked: list = field(default_factory=list)  # embeddings dos 👍
    disliked: list = field(default_factory=list)  # embeddings dos 👎
    clicked: list = field(default_factory=list)  # embeddings clicados sem rating
    explore_stats: dict = field(default_factory=dict)  # {"explore": (likes, n), "exploit": (likes, n)}
