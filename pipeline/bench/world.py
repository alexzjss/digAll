"""Mundo simulado da bancada: corpus com 'verdade de chão', embedding determinístico e personas.

- `fake_embed` substitui o modelo multilíngue (que precisa de torch e rede). Cada tópico tem um
  vetor fixo; um texto aponta para os tópicos cujas palavras-chave ele contém, mais um ruído
  pequeno e determinístico. Assim, itens e perfis que falam do mesmo assunto ficam próximos.
- O corpus gerado sabe os tópicos reais de cada item, então dá para medir se o digest acerta.
- As personas têm um perfil escrito (o que dizem querer) e 'gostos reais' (o que de fato
  curtiriam). Quando os dois divergem, a bancada mede se o feedback corrige o digest.
"""
from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass, field
from datetime import date

import numpy as np

DIM = 384

TOPICS: dict[str, list[str]] = {
    "ia": ["inteligência artificial", "aprendizado de máquina", "redes neurais", "modelos de linguagem",
           "machine learning", "neural network", "language model", "transformer"],
    "biologia": ["biologia", "genética", "genoma", "evolução", "células", "biology", "genome", "evolution"],
    "saude": ["saúde", "medicina", "vacina", "doença", "health", "vaccine", "disease"],
    "clima": ["clima", "aquecimento global", "carbono", "climate", "emissões", "energia solar"],
    "filosofia": ["filosofia", "estoicismo", "virtude", "philosophy", "stoicism", "virtue"],
    "economia": ["economia", "inflação", "juros", "mercado", "economy", "inflation", "interest rates"],
    "historia": ["história", "império", "revolução", "history", "empire", "revolution"],
    "musica": ["música", "álbum", "concerto", "guitarra", "music", "album", "guitar"],
}
TOPIC_NAMES = tuple(TOPICS)


def _unit(v: np.ndarray) -> np.ndarray:
    return v / (np.linalg.norm(v) + 1e-9)


def _seed(text: str) -> int:
    return int.from_bytes(hashlib.sha256(text.encode()).digest()[:8], "little")


CENTERS = {t: _unit(np.random.default_rng(_seed("topic:" + t)).normal(size=DIM)) for t in TOPICS}


def topics_in(text: str) -> set[str]:
    low = text.lower()
    return {t for t, kws in TOPICS.items() if any(k in low for k in kws)}


def fake_embed(texts: list[str]) -> np.ndarray:
    """Mesma assinatura de digall.embed.embed: vetores L2-normalizados (n, 384), float32."""
    if not texts:
        return np.zeros((0, DIM), dtype=np.float32)
    out = []
    for t in texts:
        v = np.zeros(DIM)
        for topic in topics_in(t):
            v += CENTERS[topic]
        v += 0.1 * np.random.default_rng(_seed("noise:" + t)).normal(size=DIM) / np.sqrt(DIM)
        out.append(_unit(v))
    return np.asarray(out, dtype=np.float32)


# ---------- corpus ----------
@dataclass(frozen=True)
class Doc:
    url: str
    kind: str  # news | paper | video | book
    title: str
    summary: str
    topics: frozenset
    sim_day: date  # dia (simulado) em que o item foi coletado


NEWS_TPL = [
    "Avanços em {a} mudam o debate sobre {b}",
    "Por que {a} importa para {b}",
    "Notícia: {a} e {b} entram na pauta",
    "{a}: o que a semana trouxe sobre {b}",
]
PAPER_TPL = ["Scaling {a} for {b}", "A study of {a} and {b}", "Towards robust {a}: evidence from {b}"]
VIDEO_TPL = ["{a} explicado em 10 minutos", "Por dentro de {a} e {b}"]
BOOK_TPL = ["Trecho sobre {a}", "Reflexão: {a} e {b}"]
PER_DAY = {"news": 8, "paper": 5, "video": 4, "book": 2}


def make_day(day: date, rng: np.random.Generator, prefix: str = "bench") -> list[Doc]:
    docs: list[Doc] = []
    for kind, n in PER_DAY.items():
        tpls = {"news": NEWS_TPL, "paper": PAPER_TPL, "video": VIDEO_TPL, "book": BOOK_TPL}[kind]
        for i in range(n):
            t1 = TOPIC_NAMES[rng.integers(len(TOPIC_NAMES))]
            t2 = TOPIC_NAMES[rng.integers(len(TOPIC_NAMES))] if rng.random() < 0.35 else t1
            a = TOPICS[t1][rng.integers(len(TOPICS[t1]))]
            b = TOPICS[t2][rng.integers(len(TOPICS[t2]))]
            title = tpls[rng.integers(len(tpls))].format(a=a, b=b)
            title = title[0].upper() + title[1:]
            summary = f"{title}. Texto de teste sobre {a} e {b}."
            docs.append(
                Doc(
                    url=f"https://{prefix}.local/{day.isoformat()}/{kind}/{i}",
                    kind=kind,
                    title=title,
                    summary=summary,
                    topics=frozenset(topics_in(summary)),
                    sim_day=day,
                )
            )
    return docs


# ---------- personas ----------
@dataclass
class Persona:
    name: str
    about: str  # o que a pessoa escreveu no perfil
    avoid: str = ""  # 'não quero ver'
    categories: tuple = ("news", "paper", "video", "book")
    true_tastes: frozenset = frozenset()  # o que ela de fato curtiria
    avoid_topics: frozenset = frozenset()
    # mudança de interesse em um dia simulado: {dia_index: (novo_about, novos_gostos_reais)}
    changes: dict = field(default_factory=dict)
    seed: int = 0

    def relevant(self, topics) -> bool:
        return bool(topics & self.true_tastes) and not (topics & self.avoid_topics)


PERSONAS = [
    Persona(
        "ana", about="Pesquisadora de inteligência artificial: aprendizado de máquina e modelos de linguagem",
        avoid="economia e mercado", true_tastes=frozenset({"ia"}), avoid_topics=frozenset({"economia"}), seed=1,
    ),
    Persona(
        "bruno", about="Biólogo: genética, evolução e células; saúde e vacinas",
        true_tastes=frozenset({"biologia", "saude"}), seed=2,
        changes={15: ("Biólogo: genética, evolução e células; também estudo inteligência artificial em saúde",
                      frozenset({"biologia", "saude", "ia"}))},
    ),
    Persona(
        "carla", about="Estudo filosofia, estoicismo e ética", avoid="música",
        categories=("book", "news"), true_tastes=frozenset({"filosofia", "historia"}),
        avoid_topics=frozenset({"musica"}), seed=3,
    ),
    Persona(
        "diego", about="Economia, mercado e juros; política pública",
        categories=("news",), true_tastes=frozenset({"economia", "clima"}), seed=4,
    ),
    # cold start: sem perfil nenhum; só o feedback ensina
    Persona("eva", about="", true_tastes=frozenset({"musica"}), seed=5),
    # o perfil diz 'música', mas o que ela curte de verdade é IA e clima: o feedback tem que corrigir
    Persona(
        "felipe", about="Música: guitarra, álbum e concerto",
        true_tastes=frozenset({"ia", "clima"}), seed=6,
    ),
]
