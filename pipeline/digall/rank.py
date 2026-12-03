"""O 'cérebro' do digAll: vetores de interesse por categoria e o digest diário (1 item por categoria).

Camadas:
  1. Rocchio geral: perfil + média(👍) + cliques + tempo de tela − média(👎) − 'não quero ver'.
     Funciona desde o dia 1, mesmo sem feedback.
  2. Ajuste por categoria: soma ao geral o que a pessoa curtiu/rejeitou *naquela* categoria
     (ex.: gosta de vídeos de matemática, mas só de notícias de política).
  3. Modelo aprendido: regressão logística nos embeddings avaliados; entra aos poucos
     (peso = min(1, nº de avaliações / 100)).
  4. Bandit de exploração: a fração de descoberta sobe ou desce conforme os itens de descoberta
     recebem mais ou menos 👍 que os 'seguros'.
  5. Sinal social: itens curtidos por quem a pessoa segue ganham um empurrão leve (até 3 pessoas).
     É um desempate, não um feed de amigos: o gosto da própria pessoa continua mandando.

O feed infinito de cada categoria é ranqueado no Postgres (função next_items) a partir dos
vetores calculados aqui; o digest diário é montado aqui mesmo.
"""
from __future__ import annotations

import numpy as np
from sklearn.linear_model import LogisticRegression

from digall.models import CATEGORIES, UserState

MIN_RATINGS_FOR_MODEL = 12
FULL_MODEL_AT = 100
BASE_EXPLORE = 0.2
CATEGORY_WEIGHT = 0.6  # quanto o gosto específico da categoria desloca o vetor geral
WEAK = 0.2  # peso dos sinais fracos (tempo de tela) relativo a uma avaliação
SOCIAL_BOOST = 0.015  # por pessoa seguida que curtiu (até SOCIAL_CAP); equivale a ~0,03 de cosseno, igual ao next_items
SOCIAL_CAP = 3


def _unit(v: np.ndarray) -> np.ndarray:
    return v / (np.linalg.norm(v) + 1e-9)


def _mean(vecs: list) -> np.ndarray | None:
    return np.mean(np.asarray(vecs, dtype=np.float32), axis=0) if len(vecs) else None


def _combine(parts: list[tuple[float, np.ndarray | None]]) -> np.ndarray | None:
    acc = None
    for w, v in parts:
        if v is None:
            continue
        v = w * np.asarray(v, dtype=np.float32)
        acc = v if acc is None else acc + v
    if acc is None or np.linalg.norm(acc) < 1e-6:
        return None
    return _unit(acc)


def interest_vector(u: UserState) -> np.ndarray | None:
    """Vetor de interesse geral (todas as categorias)."""
    return _combine([
        (1.0, u.profile_vec),
        (0.8, _mean(u.liked)),
        (0.3, _mean(u.clicked)),
        (WEAK, _mean(u.lingered)),
        (-WEAK, _mean(u.skipped)),
        (-0.5, _mean(u.disliked)),
        (-0.5, u.avoid_vec),
    ])


def category_vector(u: UserState, kind: str, general: np.ndarray | None = None) -> np.ndarray | None:
    """Geral + o que a pessoa curtiu/rejeitou especificamente nesta categoria."""
    general = interest_vector(u) if general is None else general
    liked = [v for v, k in zip(u.liked, u.liked_kinds) if k == kind]
    disliked = [v for v, k in zip(u.disliked, u.disliked_kinds) if k == kind]
    if not liked and not disliked:
        return general
    return _combine([
        (1.0, general),
        (CATEGORY_WEIGHT, _mean(liked)),
        (-CATEGORY_WEIGHT * 0.6, _mean(disliked)),
    ])


def learned_scores(u: UserState, X: np.ndarray) -> tuple[np.ndarray | None, float]:
    """Probabilidade de 👍 segundo um classificador treinado no histórico da pessoa."""
    n_pos, n_neg = len(u.liked), len(u.disliked)
    if n_pos + n_neg < MIN_RATINGS_FOR_MODEL or min(n_pos, n_neg) < 3:
        return None, 0.0
    feats = [*u.liked, *u.disliked, *u.clicked, *u.lingered, *u.skipped]
    y = [1] * n_pos + [0] * n_neg + [1] * len(u.clicked) + [1] * len(u.lingered) + [0] * len(u.skipped)
    w = (
        [1.0] * (n_pos + n_neg)
        + [0.3] * len(u.clicked)  # clique = sinal fraco
        + [WEAK] * (len(u.lingered) + len(u.skipped))
    )
    clf = LogisticRegression(C=2.0, class_weight="balanced", max_iter=500)
    clf.fit(np.asarray(feats, dtype=np.float32), y, sample_weight=w)
    alpha = min(1.0, (n_pos + n_neg) / FULL_MODEL_AT)
    return clf.predict_proba(X)[:, 1], alpha


def score(u: UserState, X: np.ndarray, kinds: list[str], rng: np.random.Generator) -> np.ndarray:
    """Nota em [0, 1] para cada candidato (linhas de X, vetores normalizados), usando o vetor da sua categoria."""
    general = interest_vector(u)
    if general is None:  # cold start total: sem perfil nem feedback → aleatório (exploração pura)
        return rng.random(len(X))
    base = np.empty(len(X), dtype=np.float32)
    kinds_arr = np.asarray(kinds)
    for kind in set(kinds):
        mask = kinds_arr == kind
        q = category_vector(u, kind, general)
        base[mask] = (X[mask] @ q + 1) / 2
    learned, alpha = learned_scores(u, X)
    return base if learned is None else (1 - alpha) * base + alpha * learned


def social_boost(scores: np.ndarray, ids: list[int], followee_likes: dict[int, int]) -> np.ndarray:
    """Soma SOCIAL_BOOST por pessoa seguida que curtiu o item (no máximo SOCIAL_CAP pessoas)."""
    if not followee_likes:
        return scores
    bump = np.asarray([min(followee_likes.get(i, 0), SOCIAL_CAP) for i in ids], dtype=np.float32)
    return scores + SOCIAL_BOOST * bump


def explore_rate(stats: dict) -> float:
    """Bandit simples: compara a taxa de 👍 (média Beta(1,1)) de itens de descoberta vs. seguros."""

    def mean(key):
        likes, n = stats.get(key, (0, 0))
        return (1 + likes) / (2 + n)

    return float(np.clip(BASE_EXPLORE + 0.5 * (mean("explore") - mean("exploit")), 0.1, 0.35))


def daily_digest(
    scores: np.ndarray,
    kinds: list[str],
    categories: list[str],
    rate: float,
    rng: np.random.Generator,
    explore_band: int = 12,
) -> list[tuple[int, float, bool]]:
    """Um item por categoria ativa, na ordem fixa Notícias → Papers → Vídeos → Livros.

    Cada vaga, com probabilidade `rate`, vira descoberta: sorteia entre as posições 2..explore_band
    do ranking daquela categoria em vez de pegar a melhor.
    Retorna [(índice, score, é_exploração)].
    """
    kinds_arr = np.asarray(kinds)
    out: list[tuple[int, float, bool]] = []
    for kind in [c for c in CATEGORIES if c in categories]:
        idx = np.where(kinds_arr == kind)[0]
        if not len(idx):
            continue
        order = idx[np.argsort(-scores[idx])]
        explore = len(order) > 1 and rng.random() < rate
        i = int(rng.choice(order[1:explore_band])) if explore else int(order[0])
        out.append((i, float(scores[i]), bool(explore)))
    return out
