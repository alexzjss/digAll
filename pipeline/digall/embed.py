"""Embeddings locais e gratuitos (roda na CPU do GitHub Actions). Multilíngue PT/EN."""
from __future__ import annotations

import os
from functools import lru_cache

import numpy as np

MODEL = os.environ.get("DIGALL_EMBED_MODEL", "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2")
DIM = 384


@lru_cache(maxsize=1)
def _model():
    from sentence_transformers import SentenceTransformer

    return SentenceTransformer(MODEL, device="cpu")


def embed(texts: list[str]) -> np.ndarray:
    """Vetores L2-normalizados, shape (n, 384)."""
    if not texts:
        return np.zeros((0, DIM), dtype=np.float32)
    return _model().encode(texts, batch_size=64, normalize_embeddings=True, show_progress_bar=False).astype(np.float32)


def chunks(text: str, size: int = 800) -> list[str]:
    """Quebra textos longos (notas, CV) em pedaços por parágrafo."""
    paras = [p.strip() for p in (text or "").split("\n") if p.strip()]
    out, cur = [], ""
    for p in paras:
        if len(cur) + len(p) > size and cur:
            out.append(cur)
            cur = ""
        cur = f"{cur}\n{p}" if cur else p
    if cur:
        out.append(cur)
    return out


def text_vector(*texts: str) -> np.ndarray | None:
    """Média normalizada dos pedaços de vários textos → um vetor de 'essência'."""
    parts = [c for t in texts for c in chunks(t)]
    if not parts:
        return None
    v = embed(parts).mean(axis=0)
    return (v / (np.linalg.norm(v) + 1e-9)).astype(np.float32)
