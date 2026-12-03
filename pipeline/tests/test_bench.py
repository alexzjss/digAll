"""Testes da bancada (bench/): o pipeline real rodando dia após dia em datas simuladas.

Precisa de um Postgres com pgvector e de um banco descartável com 'bench' no nome:
    BENCH_DATABASE_URL=postgresql://postgres@localhost:5433/digall_bench pytest tests/test_bench.py
Sem a variável, estes testes são pulados (o resto da suíte roda normalmente).
"""
from __future__ import annotations

import os
from datetime import date

import numpy as np
import pytest

from bench import simulate, world
from digall.models import CATEGORIES

URL = os.environ.get("BENCH_DATABASE_URL", "")
needs_db = pytest.mark.skipif(not URL, reason="defina BENCH_DATABASE_URL (Postgres + pgvector, banco com 'bench')")


def _rows(rep, name):
    return [r for r in rep.days if r["persona"] == name]


def _aproveitamento(rep, name):
    rows = _rows(rep, name)
    possible = sum(r["possible"] for r in rows)
    return sum(r["hits"] for r in rows) / possible if possible else None


def _feed_aproveitamento(rep, name):
    """De cada categoria: quantos dos relevantes recentes não vistos entraram no top 8."""
    cap_total = hits_total = 0
    for k in CATEGORIES:
        _, recent, _, hits, n = rep.sql_precision[name][k]
        if not n or not recent:
            continue
        cap = min(8, recent)
        cap_total += cap
        hits_total += min(hits, cap)
    return hits_total / cap_total if cap_total else None


@pytest.fixture(scope="module")
def virada_de_ano():
    """40 dias cruzando 31/12. Pausa de 3 dias em 27–29/12 (índices 7–9), rerun sem --force (dia 4), --force (dia 6)."""
    return simulate.simulate(
        URL, start=date(2026, 12, 20), days=40, gap=frozenset({7, 8, 9}),
        rerun_on=frozenset({4}), force_on=frozenset({6}), verbose=False,
    )


@pytest.fixture(scope="module")
def fevereiro_bissexto():
    """14 dias cruzando 29/02/2028 (ano bissexto)."""
    return simulate.simulate(URL, start=date(2028, 2, 20), days=14, gap=frozenset({10, 11, 12}), verbose=False)


@needs_db
def test_invariantes_nunca_violados(virada_de_ano, fevereiro_bissexto):
    assert virada_de_ano.failures == []
    assert fevereiro_bissexto.failures == []


@needs_db
def test_datas_simuladas_cruzam_virada_de_ano_e_bissexto(virada_de_ano, fevereiro_bissexto):
    dias = {r["day"] for r in virada_de_ano.days}
    assert date(2026, 12, 31) in dias and date(2027, 1, 1) in dias
    assert not dias & {date(2026, 12, 27), date(2026, 12, 28), date(2026, 12, 29)}  # a pausa
    assert date(2028, 2, 29) in {r["day"] for r in fevereiro_bissexto.days}


@needs_db
def test_pausa_de_tres_dias_nao_traz_item_velho(virada_de_ano):
    # janela de 7 dias (60 para livros) é calculada pela data simulada, não pelo último digest
    assert not [f for f in virada_de_ano.failures if "dias apareceu" in f[2]]
    assert date(2026, 12, 30) in {r["day"] for r in virada_de_ano.days}


@needs_db
def test_digest_aproveita_o_que_o_pool_permitia(virada_de_ano):
    # o piso é mais baixo que o observado (Felipe ~75%) porque os primeiros dias dele são de aprendizado
    for p in world.PERSONAS:
        apro = _aproveitamento(virada_de_ano, p.name)
        assert apro is None or apro >= 0.7, (p.name, apro)


@needs_db
def test_digest_fica_bem_acima_do_acaso(virada_de_ano):
    for p in world.PERSONAS:
        rows = _rows(virada_de_ano, p.name)
        late = np.nanmean([r["precision"] for r in rows[-10:]])
        chance = np.nanmean([r["chance"] for r in rows])
        assert late - chance >= 0.2, (p.name, late, chance)


@needs_db
def test_cold_start_aprende_so_com_feedback(virada_de_ano):
    rows = _rows(virada_de_ano, "eva")  # sem perfil nenhum
    early = np.nanmean([r["precision"] for r in rows[:5]])
    late = np.nanmean([r["precision"] for r in rows[-10:]])
    assert late >= early + 0.2, (early, late)


@needs_db
def test_perfil_escrito_errado_e_corrigido_pelo_feedback(virada_de_ano):
    # o perfil do Felipe diz 'música', mas ele curte IA e clima
    rows = _rows(virada_de_ano, "felipe")
    early = np.nanmean([r["precision"] for r in rows[:5]])
    late = np.nanmean([r["precision"] for r in rows[-10:]])
    assert early < 0.4, early
    assert late >= 0.85, late


@needs_db
def test_mudanca_de_interesse_revetoriza_no_proprio_dia(virada_de_ano):
    assert (date(2027, 1, 4), "bruno") in virada_de_ano.changes  # Bruno passa a estudar IA no dia 15
    assert virada_de_ano.failures == []


@needs_db
def test_nao_entrega_o_que_a_pessoa_evita_com_frequencia_de_acaso(virada_de_ano):
    # 'não quero ver' da Ana (economia): fora da exploração, deve aparecer bem menos que no acaso
    rows = _rows(virada_de_ano, "ana")
    non_explore = sum(r["n"] - r["explore"] for r in rows)
    avoid = sum(r["avoid_exploit"] for r in rows)
    assert avoid / non_explore <= 0.5 * virada_de_ano.avoid_chance["ana"], (avoid, non_explore)


@needs_db
@pytest.mark.parametrize("name", ["ana", "bruno", "carla", "eva"])
def test_feed_infinito_entrega_os_relevantes_disponiveis(virada_de_ano, name):
    apro = _feed_aproveitamento(virada_de_ano, name)
    assert apro is None or apro >= 0.8, (name, apro)


@needs_db
@pytest.mark.xfail(
    strict=True,
    reason="next_items (SQL) ranqueia só pelo centróide do perfil+👍; o modelo logístico entra só no "
           "digest diário. Diego nunca deu 👎, então o modelo nem liga; Felipe ficou preso ao perfil.",
)
@pytest.mark.parametrize("name", ["diego", "felipe"])
def test_feed_infinito_acompanha_quem_mudou_de_gosto(virada_de_ano, name):
    apro = _feed_aproveitamento(virada_de_ano, name)
    assert apro is None or apro >= 0.8, (name, apro)


@needs_db
def test_rankings_e_digest_separam_por_categoria(virada_de_ano):
    # Carla só tem livros e notícias ligados: nunca pode receber vídeo ou paper
    for r in _rows(virada_de_ano, "carla"):
        assert set(r["kinds"]) <= {"book", "news"}


@needs_db
def test_buscas_personalizadas_nao_vazias(virada_de_ano):
    assert all(virada_de_ano.queries[p.name] for p in world.PERSONAS)


# ---------- sem banco ----------
def test_embedding_falso_aproxima_o_mesmo_assunto():
    ia = world.fake_embed(["aprendizado de máquina e redes neurais"])[0]
    ia2 = world.fake_embed(["novo modelo de linguagem para machine learning"])[0]
    musica = world.fake_embed(["concerto de guitarra e álbum novo"])[0]
    assert ia @ ia2 > ia @ musica + 0.3
    assert np.isclose(np.linalg.norm(ia), 1.0, atol=1e-5)


def test_corpus_tem_verdade_de_chao_consistente():
    docs = world.make_day(date(2026, 12, 20), np.random.default_rng(0))
    assert len(docs) == sum(world.PER_DAY.values())
    for d in docs:
        assert d.topics == frozenset(world.topics_in(d.title + " " + d.summary))
