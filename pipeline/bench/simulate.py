"""Bancada de testes do digest: roda o pipeline real dia após dia, em datas simuladas.

O que é real: schema (migrations 0001–0004 aplicadas no Postgres com pgvector), `digall.db`,
`digall.rank`, `digall.run_daily.run` (o mesmo passo do job diário) e a função SQL `next_items`.
O que é simulado: embeddings (`world.fake_embed`), o corpus de cada dia (`world.make_day`),
as reações das pessoas (👍/👎/tempo de tela) e a rede (coleta, og:image e push ficam desligados).

Para cada dia e cada persona a bancada confere invariantes (1 item por categoria ligada, sem
repetir item, janela de 7 dias / 60 para livros, idempotência ao rodar de novo, --force preserva o
que foi avaliado) e mede a precisão do digest: a fração dos 4 itens que de fato interessam à
pessoa, comparada ao acaso (proporção de itens relevantes no corpus da mesma categoria).

Uso:  BENCH_DATABASE_URL=postgresql://postgres@localhost:5433/digall_bench python -m bench.simulate
O banco precisa ter 'bench' no nome: o script apaga e recria o schema dele.
"""
from __future__ import annotations

import argparse
import copy
import os
import uuid
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta
from pathlib import Path

import numpy as np
import psycopg
import yaml
from psycopg.conninfo import conninfo_to_dict

import digall.embed as embed_mod
from digall import db, run_daily
from digall.models import CATEGORIES, Item

from bench import world

ROOT = Path(__file__).resolve().parent.parent  # pipeline/
MIGRATIONS = ROOT.parent / "supabase" / "migrations"
CFG = yaml.safe_load((ROOT / "sources.yaml").read_text())
NS = uuid.UUID("6f1c2a52-0000-4000-8000-d16e57000000")

# Supabase fornece o schema `auth`; aqui basta um stub com a mesma função auth.uid().
STUBS = """
create schema if not exists auth;
create table if not exists auth.users (id uuid primary key, email text);
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
create schema if not exists extensions;
"""


@dataclass
class Report:
    days: list = field(default_factory=list)  # uma linha por (dia, persona) com digest
    failures: list = field(default_factory=list)  # invariantes violados
    sql_precision: dict = field(default_factory=dict)  # persona -> {kind: precisão@8 via next_items}
    baseline: dict = field(default_factory=dict)  # kind -> fração de itens relevantes no corpus (acaso)
    queries: dict = field(default_factory=dict)  # persona -> buscas geradas pelo pipeline
    changes: list = field(default_factory=list)  # (dia, persona) em que o perfil mudou
    avoid_chance: dict = field(default_factory=dict)  # persona -> fração do corpus que ela evita


# ---------- banco ----------
def reset_database(url: str) -> None:
    dbname = conninfo_to_dict(url).get("dbname", "")
    if "bench" not in dbname:
        raise SystemExit(f"recuso apagar o banco '{dbname}': o nome precisa conter 'bench'")
    with psycopg.connect(url, autocommit=True, prepare_threshold=None) as c:
        c.execute(
            "drop schema if exists public cascade; drop schema if exists auth cascade;"
            " drop schema if exists extensions cascade; create schema public; grant all on schema public to public;"
        )
        c.execute(STUBS)
        for f in sorted(MIGRATIONS.glob("*.sql")):
            c.execute(f.read_text())


def create_personas(conn, personas) -> dict[str, uuid.UUID]:
    ids = {}
    for p in personas:
        uid = uuid.uuid5(NS, p.name)
        ids[p.name] = uid
        conn.execute("insert into auth.users (id, email) values (%s, %s)", (uid, f"{p.name}@bench.local"))
        conn.execute(
            "update profiles set about=%s, avoid=%s, categories=%s where id=%s",
            (p.about, p.avoid, list(p.categories), uid),
        )
    conn.commit()
    return ids


def add_corpus(conn, docs: list[world.Doc], registry: dict, today: date) -> None:
    for d in docs:
        db.upsert_items(conn, [Item(url=d.url, source=f"bench:{d.kind}", kind=d.kind, title=d.title,
                                    summary=d.summary, published_at=datetime.combine(d.sim_day, time()))])
    rows = conn.execute("select id, url from items").fetchall()
    by_url = {d.url: d for d in docs}
    for item_id, url in rows:
        if url in by_url:
            registry[item_id] = by_url[url]
    conn.commit()


def age_items(conn, registry: dict, today: date) -> None:
    """Faz o relógio do Postgres valer para a data simulada: fetched_at = now() − (hoje − dia da coleta).
    Assim as janelas do pipeline (now() − 7 dias, 60 para livros) passam a ser as do dia simulado."""
    with conn.cursor() as cur:
        cur.executemany(
            "update items set fetched_at = now() - make_interval(days => %s) where id = %s",
            [((today - d.sim_day).days, item_id) for item_id, d in registry.items()],
        )
    conn.commit()


def feed_of(conn, uid, day) -> list[tuple[int, int, bool]]:
    return conn.execute(
        "select item_id, position, explore from feed where user_id=%s and day=%s order by position", (uid, day)
    ).fetchall()


# ---------- reações simuladas ----------
def react(p: world.Persona, rng: np.random.Generator, topics: frozenset) -> int | None:
    """👍 = 1, 👎 = -1, None = sem avaliação."""
    if topics & p.avoid_topics:
        return -1 if rng.random() < 0.9 else None
    if topics & p.true_tastes:
        return 1 if rng.random() < 0.8 else None
    return -1 if rng.random() < 0.4 else None


def record_reaction(conn, uid, item_id: int, rating: int | None, view_seconds: float) -> None:
    if rating is not None:
        conn.execute(
            """insert into ratings (user_id, item_id, rating) values (%s,%s,%s)
               on conflict (user_id, item_id) do update set rating=excluded.rating, created_at=now()""",
            (uid, item_id, rating),
        )
    else:
        conn.execute("insert into events (user_id, item_id, kind, value) values (%s,%s,'view',%s)",
                     (uid, item_id, view_seconds))


# ---------- simulação ----------
def simulate(
    url: str,
    *,
    start: date,
    days: int,
    seed: int = 0,
    gap: frozenset = frozenset(),  # índices de dia em que o job não rodou (nada coletado, nada gerado)
    rerun_on: frozenset = frozenset(),  # roda de novo sem --force: o digest do dia não pode mudar
    force_on: frozenset = frozenset(),  # roda com --force: o que a pessoa avaliou tem que ficar
    personas=None,
    verbose: bool = True,
) -> Report:
    os.environ["DATABASE_URL"] = url
    embed_mod.embed = world.fake_embed  # text_vector() usa o nome do módulo
    run_daily.embed = world.fake_embed  # e run_daily/keywords usam o nome importado
    personas = copy.deepcopy(list(personas or world.PERSONAS))
    report = Report()
    reset_database(url)
    registry: dict[int, world.Doc] = {}
    all_docs: list[world.Doc] = []

    with db.connect() as conn:
        ids = create_personas(conn, personas)
        for i in range(days):
            today = start + timedelta(days=i)
            if i in gap:
                continue
            rng_day = np.random.default_rng(seed * 1000 + i)

            # mudanças de interesse da pessoa (perfil é revetorizado no próprio dia)
            changed_profiles = {}
            for p in personas:
                if i in p.changes:
                    new_about, new_tastes = p.changes[i]
                    p.about = new_about
                    p.true_tastes = new_tastes
                    conn.execute("update profiles set about=%s where id=%s", (new_about, ids[p.name]))
                    changed_profiles[p.name] = conn.execute(
                        "select embedded_at from profiles where id=%s", (ids[p.name],)).fetchone()[0]
                    report.changes.append((today, p.name))
            conn.commit()

            docs = world.make_day(today, rng_day)
            all_docs += docs
            add_corpus(conn, docs, registry, today)
            age_items(conn, registry, today)

            run_kwargs = dict(cfg=CFG, today=today, skip_fetch=True, images=False, notify=False)
            run_daily.run(conn, rng=np.random.default_rng(seed * 1000 + i + 1), **run_kwargs)

            for name, before in changed_profiles.items():
                after = conn.execute("select embedded_at from profiles where id=%s", (ids[name],)).fetchone()[0]
                if after is None or after == before:
                    report.failures.append((today, name, "perfil alterado não foi revetorizado no dia"))

            if i in rerun_on:
                before_feed = {p.name: feed_of(conn, ids[p.name], today) for p in personas}
                run_daily.run(conn, rng=np.random.default_rng(0), **run_kwargs)
                for p in personas:
                    if feed_of(conn, ids[p.name], today) != before_feed[p.name]:
                        report.failures.append((today, p.name, "rodar de novo sem --force mudou o digest"))

            # avaliação do dia (antes das reações de hoje)
            baseline_now = _baseline(registry, personas)
            for p in personas:
                uid = ids[p.name]
                picks = feed_of(conn, uid, today)
                _check_day(conn, report, p, uid, today, picks, registry, personas, CFG)
                if picks:
                    rows = [(registry[iid], explore) for iid, _, explore in picks if iid in registry]
                    # o que o pool de hoje permitia: candidatos que sobraram + os que entraram no digest
                    pool_ids, pool_kinds, _ = db.candidates(conn, uid, CFG["limits"].get("candidate_days", 7))
                    pool_ids = list(pool_ids) + [iid for iid, _, _ in picks]
                    pool_docs = [registry[iid] for iid in pool_ids if iid in registry]
                    possible_kinds = {d.kind for d in pool_docs if p.relevant(d.topics)}
                    possible = [d for d, _ in rows if d.kind in possible_kinds]
                    prec = float(np.mean([p.relevant(d.topics) for d, _ in rows])) if rows else float("nan")
                    chance = float(np.mean([baseline_now[p.name][d.kind] for d, _ in rows])) if rows else float("nan")
                    report.days.append(dict(
                        day=today, idx=i, persona=p.name, kinds=[d.kind for d, _ in rows],
                        precision=prec, chance=chance, explore=sum(e for _, e in rows),
                        n=len(rows),
                        possible=len(possible),
                        hits=sum(p.relevant(d.topics) for d in possible),
                        avoid_hits=sum(bool(d.topics & p.avoid_topics) for d, _ in rows),
                        # itens a evitar que NÃO vieram da exploração (a exploração é aleatória por desenho)
                        avoid_exploit=sum(bool(d.topics & p.avoid_topics) and not e for d, e in rows),
                    ))

            if i in force_on:
                for p in personas:
                    uid = ids[p.name]
                    rated_before = {r[0] for r in conn.execute(
                        "select item_id from ratings where user_id=%s", (uid,)).fetchall()}
                    keep = {iid for iid, _, _ in feed_of(conn, uid, today) if iid in rated_before}
                    run_daily.run(conn, rng=np.random.default_rng(1), force=True, **run_kwargs)
                    now_ids = {iid for iid, _, _ in feed_of(conn, uid, today)}
                    if not keep <= now_ids:
                        report.failures.append((today, p.name, "--force apagou item já avaliado"))

            # reações: cada pessoa avalia alguns itens e ignora outros (sinais fracos)
            for p in personas:
                uid = ids[p.name]
                rng_p = np.random.default_rng(p.seed * 100_000 + i)
                for iid, _, _ in feed_of(conn, uid, today):
                    if iid not in registry:
                        continue
                    topics = registry[iid].topics
                    rating = react(p, rng_p, topics) if rng_p.random() < 0.7 else None
                    view = float(rng_p.choice([1.0, 5.0, 15.0]))
                    record_reaction(conn, uid, iid, rating, view)
            conn.commit()

            if verbose:
                row = [r for r in report.days if r["idx"] == i]
                summary = "  ".join(f"{r['persona']}={r['precision']:.2f}" for r in row)
                print(f"{today.isoformat()}  precisão: {summary}")

        report.baseline = _baseline(registry, personas)  # acaso médio por persona (corpus inteiro)
        for p in personas:
            report.avoid_chance[p.name] = float(np.mean([bool(d.topics & p.avoid_topics) for d in registry.values()]))
        report.sql_precision = _sql_check(conn, personas, ids, registry)
        report.queries = {
            p.name: run_daily.build_queries(conn, [(ids[p.name], None, None)]) for p in personas
        }
    return report


def _baseline(registry, personas) -> dict[str, dict[str, float]]:
    """Por persona e categoria: fração dos itens do corpus que interessariam a ela (= acaso)."""
    out = {}
    for p in personas:
        out[p.name] = {}
        for k in CATEGORIES:
            docs = [d for d in registry.values() if d.kind == k]
            out[p.name][k] = float(np.mean([p.relevant(d.topics) for d in docs])) if docs else 0.0
    return out


def _check_day(conn, report, p, uid, today, picks, registry, personas, cfg) -> None:
    """Invariantes do digest de uma pessoa em um dia."""
    limits = cfg.get("limits", {})
    enabled = [c for c in CATEGORIES if c in p.categories]
    kinds = [registry[iid].kind for iid, _, _ in picks if iid in registry]
    if not picks:
        # só é aceitável não ter digest se não houver nenhum candidato em nenhuma categoria ligada
        ids, _, _ = db.candidates(conn, uid, limits.get("candidate_days", 7))
        if ids:
            report.failures.append((today, p.name, "sem digest apesar de haver candidatos"))
        return
    if kinds != [c for c in CATEGORIES if c in kinds]:
        report.failures.append((today, p.name, f"ordem das categorias fora do padrão: {kinds}"))
    if len(set(kinds)) != len(kinds):
        report.failures.append((today, p.name, f"categoria repetida no digest: {kinds}"))
    if not set(kinds) <= set(enabled):
        report.failures.append((today, p.name, f"categoria desligada apareceu: {kinds}"))
    # toda categoria ligada com item disponível tem que aparecer
    _, pool_kinds, _ = db.candidates(conn, uid, limits.get("candidate_days", 7))
    for k in enabled:
        if k in pool_kinds and k not in kinds:
            report.failures.append((today, p.name, f"categoria '{k}' tinha candidato e ficou de fora"))
    for iid, _, _ in picks:
        if iid not in registry:
            continue
        doc = registry[iid]
        lag = (today - doc.sim_day).days
        window = 60 if doc.kind == "book" else limits.get("candidate_days", 7)
        if lag >= window:
            report.failures.append((today, p.name, f"item de {lag} dias apareceu (janela {window})"))
    picked_ids = [iid for iid, _, _ in picks]
    repeated = conn.execute(
        "select count(*) from feed where user_id=%s and day<%s and item_id = any(%s)",
        (uid, today, picked_ids),
    ).fetchone()[0]
    if repeated:
        report.failures.append((today, p.name, f"{repeated} item(ns) repetido(s) de dias anteriores"))
    rated = conn.execute(
        "select count(*) from ratings where user_id=%s and item_id = any(%s)", (uid, picked_ids)
    ).fetchone()[0]
    if rated:
        report.failures.append((today, p.name, "digest trouxe item já avaliado"))


def _sql_check(conn, personas, ids, registry) -> dict:
    """Confere o feed infinito (next_items, no Postgres) com os vetores que o pipeline gravou.

    Para cada pessoa e categoria devolve (precisão do top 8, relevantes não vistos na janela
    de recência, relevantes não vistos em 60 dias, acertos no top 8, itens no top 8).
    A função prefere o que foi coletado nos últimos 7 dias (livros: 60) e só amplia se esgotar,
    então o 'disponível' é mostrado nas duas janelas."""
    out = {}
    for p in personas:
        uid = ids[p.name]
        out[p.name] = {}
        unseen = conn.execute(
            """select i.id, i.kind, (i.fetched_at > now() - interval '7 days' or i.kind = 'book') as recent
               from items i where i.embedding is not null
               and i.fetched_at > now() - interval '60 days'
               and not exists (select 1 from feed f where f.user_id=%s and f.item_id=i.id)
               and not exists (select 1 from ratings r where r.user_id=%s and r.item_id=i.id)
               and not exists (select 1 from events e where e.user_id=%s and e.item_id=i.id and e.kind='view')""",
            (uid, uid, uid),
        ).fetchall()
        with conn.cursor() as cur:
            cur.execute("select set_config('request.jwt.claim.sub', %s, true)", (str(uid),))
            for k in CATEGORIES:
                rel = [(iid, recent) for iid, kind, recent in unseen
                       if iid in registry and kind == k and p.relevant(registry[iid].topics)]
                rel_recent, rel_all = sum(r for _, r in rel), len(rel)
                rows = cur.execute("select item_id from next_items(%s, 8)", (k,)).fetchall()
                got = [registry[r[0]] for r in rows if r[0] in registry]
                hits = sum(p.relevant(d.topics) for d in got)
                prec = hits / len(got) if got else float("nan")
                out[p.name][k] = (prec, rel_recent, rel_all, hits, len(got))
        conn.commit()
    return out


# ---------- relatório ----------
def format_report(rep: Report, personas, title: str) -> str:
    lines = [f"## {title}", ""]
    lines.append("**Digest diário.** *Precisão* = fração dos 4 itens que interessam à pessoa. "
                 "*Aproveitamento* = acertos ÷ acertos possíveis (só conta categorias em que o pool "
                 "do dia tinha pelo menos um item relevante). *Acaso* = relevantes no corpus inteiro.")
    lines.append("")
    lines.append("| persona | dias | precisão (início → fim) | aproveitamento | acaso | exploração | a evitar (fora da exploração) |")
    lines.append("|---|---|---|---|---|---|---|")
    for p in personas:
        rows = [r for r in rep.days if r["persona"] == p.name]
        if not rows:
            continue
        early = np.nanmean([r["precision"] for r in rows[:5]])
        late = np.nanmean([r["precision"] for r in rows[-10:]])
        chance = np.nanmean([r["chance"] for r in rows])
        possible = sum(r["possible"] for r in rows)
        hits = sum(r["hits"] for r in rows)
        explore = sum(r["explore"] for r in rows) / max(1, sum(r["n"] for r in rows))
        avoid = sum(r["avoid_exploit"] for r in rows)
        apro = f"{hits / possible:.0%} ({hits}/{possible})" if possible else "—"
        lines.append(f"| {p.name} | {len(rows)} | {early:.2f} → {late:.2f} | {apro} | {chance:.2f} | "
                     f"{explore:.0%} | {avoid} |")
    lines += ["", "**Feed infinito** (`next_items`, top 8 por categoria, depois de tudo que a pessoa já viu). "
              "Cada célula: acertos no top 8 · relevantes não vistos nos últimos 7 dias (livros: 60) · "
              "relevantes não vistos em 60 dias.", ""]
    lines.append("| persona | notícias | papers | vídeos | livros |")
    lines.append("|---|---|---|---|---|")
    for p in personas:
        cells = []
        for k in CATEGORIES:
            _, recent, total, hits, n = rep.sql_precision[p.name][k]
            cells.append(f"{hits}/{n} · {recent} · {total}" if n else f"vazio · {recent} · {total}")
        lines.append(f"| {p.name} | " + " | ".join(cells) + " |")
    lines += ["", "### Invariantes", ""]
    lines.append(f"Violações: **{len(rep.failures)}**")
    for f in rep.failures[:30]:
        lines.append(f"- {f[0]} · {f[1]}: {f[2]}")
    return "\n".join(lines)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--db", default=os.environ.get("BENCH_DATABASE_URL"))
    ap.add_argument("--start", default="2026-12-20", help="primeiro dia simulado (AAAA-MM-DD)")
    ap.add_argument("--days", type=int, default=40)
    ap.add_argument("--seed", type=int, default=0)
    ap.add_argument("--out", help="grava o relatório em Markdown neste caminho")
    args = ap.parse_args()
    if not args.db:
        raise SystemExit("defina BENCH_DATABASE_URL ou passe --db")
    start = date.fromisoformat(args.start)
    rep = simulate(
        args.db, start=start, days=args.days, seed=args.seed,
        gap=frozenset({7, 8, 9}), rerun_on=frozenset({4}), force_on=frozenset({6}),
    )
    text = format_report(rep, world.PERSONAS, f"Bancada: {args.days} dias a partir de {start.isoformat()}")
    print(text)
    if args.out:
        Path(args.out).write_text(text + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
