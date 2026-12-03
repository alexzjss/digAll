"""Gera as buscas diárias SEM LLM: palavras-chave estilo KeyBERT a partir do que a pessoa curtiu."""
from __future__ import annotations

import numpy as np
from sklearn.feature_extraction.text import ENGLISH_STOP_WORDS, CountVectorizer

PT_STOP = set(
    """a o as os um uma uns umas de do da dos das em no na nos nas por para pra com sem sobre entre
    e ou mas que se como mais menos muito muita muitos muitas já não sim é são foi ser ter tem há
    eu você vocês ele ela eles elas nós me te lhe isso isto esse essa este esta aquele aquela
    ao aos à às pelo pela pelos pelas seu sua seus suas meu minha quero gosto coisas sobre""".split()
)
STOP = list(ENGLISH_STOP_WORDS | PT_STOP | {"paper", "new", "using", "based", "via", "towards"})


def keyphrases(texts: list[str], embed_fn, top_n: int = 5, diversity: float = 0.6) -> list[str]:
    """Frases de 1–3 palavras mais representativas do conjunto (MMR para não repetir)."""
    docs = [t for t in texts if t and t.strip()]
    if not docs:
        return []
    try:
        cv = CountVectorizer(ngram_range=(1, 3), stop_words=STOP, min_df=1, max_features=400).fit(docs)
    except ValueError:  # vocabulário vazio
        return []
    cands = list(cv.get_feature_names_out())
    if not cands:
        return []
    doc_vec = embed_fn(["\n".join(docs)[:5000]])[0]
    cand_vecs = embed_fn(cands)
    rel = cand_vecs @ doc_vec
    chosen = [int(np.argmax(rel))]
    while len(chosen) < min(top_n, len(cands)):
        red = (cand_vecs @ cand_vecs[chosen].T).max(axis=1)
        mmr = (1 - diversity) * rel - diversity * red
        mmr[chosen] = -np.inf
        chosen.append(int(np.argmax(mmr)))
    return [cands[i] for i in chosen]
