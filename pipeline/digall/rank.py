"""O 'cérebro' do digAll: pontua candidatos para cada pessoa e monta o digest do dia.

Camadas:
  1. Rocchio — vetor de interesse = perfil + média(👍) + média(cliques) − média(👎) − 'não quero ver'.
     Funciona desde o dia 1, mesmo sem feedback.
  2. Modelo aprendido — regressão logística nos embeddings dos itens avaliados.
     Entra aos poucos: peso = min(1, nº de avaliações / 100).
  3. Bandit de exploração — reserva ~20% do digest para descoberta e ajusta essa fração
     conforme os itens de descoberta recebem mais ou menos 👍 que os 'seguros'.
"""
from __future__ import annotations

import math

import numpy as np
from sklearn.linear_model import LogisticRegression

from digall.models import UserState

MIN_RATINGS_FOR_MODEL = 12
FULL_MODEL_AT = 100
BASE_EXPLORE = 0.2


def _unit(v: np.ndarray) -> np.ndarray:
    return v / (np.linalg.norm(v) + 1e-9)


def _mean(vecs: list) -> np.ndarray | None:
    return np.mean(np.asarray(vecs, dtype=np.float32), axis=0) if len(vecs) else None


def interest_vector(u: UserState) -> np.ndarray | None:
    parts = [
        (1.0, u.profile_vec),
        (0.8, _mean(u.liked)),
        (0.3, _mean(u.clicked)),
        (-0.5, _mean(u.disliked)),
        (-0.5, u.avoid_vec),
    ]
    acc = None
    for w, v in parts:
        if v is None:
            continue
        acc = w * np.asarray(v, dtype=np.float32) if acc is None else acc + w * np.asarray(v, dtype=np.float32)
    if acc is None or np.linalg.norm(acc) < 1e-6:
        return None
    return _unit(acc)


def learned_scores(u: UserState, X: np.ndarray) -> tuple[np.ndarray | None, float]:
    """Probabilidade de 👍 segundo um classificador treinado no histórico da pessoa."""
    n_pos, n_neg = len(u.liked), len(u.disliked)
    if n_pos + n_neg < MIN_RATINGS_FOR_MODEL or min(n_pos, n_neg) < 3:
        return None, 0.0
    feats = [*u.liked, *u.disliked, *u.clicked]
    y = [1] * n_pos + [0] * n_neg + [1] * len(u.clicked)
    w = [1.0] * (n_pos + n_neg) + [0.3] * len(u.clicked)  # clique = sinal fraco
    clf = LogisticRegression(C=2.0, class_weight="balanced", max_iter=500)
    clf.fit(np.asarray(feats, dtype=np.float32), y, sample_weight=w)
    alpha = min(1.0, (n_pos + n_neg) / FULL_MODEL_AT)
    return clf.predict_proba(X)[:, 1], alpha


def score(u: UserState, X: np.ndarray, rng: np.random.Generator) -> np.ndarray:
    """Nota em [0, 1] para cada candidato (linhas de X, vetores normalizados)."""
    q = interest_vector(u)
    if q is None:  # cold start total: sem perfil nem feedback → aleatório (exploração pura)
        return rng.random(len(X))
    base = (X @ q + 1) / 2
    learned, alpha = learned_scores(u, X)
    return base if learned is None else (1 - alpha) * base + alpha * learned


def explore_rate(stats: dict) -> float:
    """Bandit simples: compara a taxa de 👍 (média Beta(1,1)) de itens de descoberta vs. seguros."""

    def mean(key):
        likes, n = stats.get(key, (0, 0))
        return (1 + likes) / (2 + n)

    return float(np.clip(BASE_EXPLORE + 0.5 * (mean("explore") - mean("exploit")), 0.1, 0.35))


def select(
    scores: np.ndarray,
    X: np.ndarray,
    kinds: list[str],
    n: int,
    rate: float,
    rng: np.random.Generator,
    mmr_lambda: float = 0.75,
) -> list[tuple[int, float, bool]]:
    """Escolhe n itens: (1−rate) pelos melhores com diversidade (MMR) + rate de descoberta.

    Retorna [(índice, score, é_exploração)] já na ordem de exibição.
    """
    m = len(scores)
    n = min(n, m)
    if n == 0:
        return []
    n_explore = min(round(n * rate), max(0, m - 1))
    n_exploit = n - n_explore
    kind_cap = max(3, math.ceil(0.6 * n))
    order = np.argsort(-scores)

    # 1) Exploit com MMR: relevante, mas sem 5 itens quase iguais; limita tipo dominante.
    pool = list(order[: max(200, n * 10)])
    chosen: list[int] = []
    kind_count: dict[str, int] = {}
    while len(chosen) < n_exploit and pool:
        if chosen:
            red = (X[pool] @ X[chosen].T).max(axis=1)
            mmr = mmr_lambda * scores[pool] - (1 - mmr_lambda) * red
        else:
            mmr = scores[pool]
        for j in np.argsort(-mmr):
            i = pool[j]
            if kind_count.get(kinds[i], 0) < kind_cap:
                break
        else:
            i = pool[int(np.argmax(mmr))]
        chosen.append(i)
        kind_count[kinds[i]] = kind_count.get(kinds[i], 0) + 1
        pool.remove(i)

    # 2) Explore: faixa intermediária do ranking, favorecendo o que é diferente do já escolhido.
    taken = set(chosen)
    band = [i for i in order[n_exploit : max(n_exploit + n_explore * 4, m // 2)] if i not in taken]
    explore: list[int] = []
    if band and n_explore:
        novelty = 1 - (X[band] @ X[chosen].T).max(axis=1) if chosen else np.ones(len(band))
        p = np.clip(novelty, 1e-3, None)
        explore = list(rng.choice(band, size=min(n_explore, len(band)), replace=False, p=p / p.sum()))

    # 3) Intercala: um item de descoberta a cada ~5 posições.
    out: list[tuple[int, float, bool]] = []
    ex = iter(explore)
    for k, i in enumerate(chosen):
        out.append((int(i), float(scores[i]), False))
        if (k + 1) % 4 == 0:
            nxt = next(ex, None)
            if nxt is not None:
                out.append((int(nxt), float(scores[nxt]), True))
    out += [(int(i), float(scores[i]), True) for i in ex]
    return out[:n]
