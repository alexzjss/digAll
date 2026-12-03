"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { requireUser, supabase } from "@/lib/supabase";
import { block, getProfile, personDigs, profileUrl, shareLink, unblock, type Dig, type ListKind, type Profile } from "@/lib/social";
import { labelOf, loadCatalog, norm, type Catalog } from "@/lib/keywords";
import { Avatar, FollowButton } from "@/components/People";
import DigGrid from "@/components/DigGrid";
import { LinkIcon } from "@/components/icons";

const LISTS: { key: ListKind; label: string; count: keyof Profile; empty: string }[] = [
  { key: "pins", label: "Fixados", count: "n_pins", empty: "Nada fixado ainda." },
  { key: "liked", label: "Curtidos", count: "n_liked", empty: "Nada curtido ainda." },
  { key: "read", label: "Abertos", count: "n_read", empty: "Nada aberto ainda." },
];

/** Perfil público: afinidade, temas em comum e as grades de fixados, curtidos e abertos. */
export default function PersonPage() {
  const { handle } = useParams<{ handle: string }>();
  const [uid, setUid] = useState<string | null>(null);
  const [p, setP] = useState<Profile | null | undefined>(undefined);
  const [mine, setMine] = useState<string[]>([]);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [list, setList] = useState<ListKind>("pins");
  const [digs, setDigs] = useState<Partial<Record<ListKind, Dig[]>>>({});
  const [menu, setMenu] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  async function load() {
    const prof = await getProfile(decodeURIComponent(handle)).catch(() => null);
    setP(prof);
    setDigs({});
    if (prof?.visible) {
      // abre na primeira lista que tem algo
      setList(prof.n_pins ? "pins" : prof.n_liked ? "liked" : prof.n_read ? "read" : "pins");
    }
  }

  useEffect(() => {
    loadCatalog().then(setCatalog).catch(() => {});
    requireUser().then(async (id) => {
      if (!id) return;
      setUid(id);
      const { data } = await supabase.from("profiles").select("topics, about_tags, notes_tags").eq("id", id).single();
      setMine([...(data?.topics ?? []), ...(data?.about_tags ?? []), ...(data?.notes_tags ?? [])]);
      await load();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handle]);

  useEffect(() => {
    if (!p?.visible || digs[list]) return;
    personDigs(p.id, list).then((d) => setDigs((x) => ({ ...x, [list]: d }))).catch(() => setDigs((x) => ({ ...x, [list]: [] })));
  }, [p, list, digs]);

  // temas em comum primeiro (comparados sem acento/caixa), depois o resto
  const tags = useMemo(() => {
    const my = new Set(mine.map(norm));
    const all = p?.tags ?? [];
    return { common: all.filter((t) => my.has(norm(t))), other: all.filter((t) => !my.has(norm(t))) };
  }, [p, mine]);

  async function toggleBlock() {
    if (!uid || !p) return;
    setMenu(false);
    if (!p.blocked_by_me && !window.confirm(`Bloquear @${p.handle}? Vocês deixam de se seguir, e a pessoa não vê mais o seu perfil nem pode te enviar digs.`)) return;
    try {
      if (p.blocked_by_me) await unblock(uid, p.id);
      else await block(p.id);
      await load();
      setStatus(p.blocked_by_me ? "Desbloqueado." : "Bloqueado.");
    } catch (e) {
      setStatus(`Erro: ${(e as Error).message}`);
    }
  }

  async function copyLink() {
    if (!p) return;
    const r = await shareLink(profileUrl(p.handle), `${p.display_name || p.handle} no digAll`);
    if (r === "copied") setStatus("Link copiado.");
  }

  if (p === undefined) return <main className="page"><div className="center"><span className="loader" aria-label="Carregando"><i /><i /><i /></span></div></main>;
  if (p === null) {
    return (
      <main className="page">
        <div className="empty">
          <h2>Perfil não encontrado</h2>
          <p className="muted">O @{decodeURIComponent(handle)} não existe ou não está disponível para você.</p>
          <Link href="/pessoas" className="btn primary">Buscar pessoas</Link>
        </div>
      </main>
    );
  }

  const name = p.display_name || p.handle;
  const cur = LISTS.find((l) => l.key === list)!;
  return (
    <main className="page">
      <header className="profile-head">
        <Avatar src={p.avatar_url} name={name} size={84} />
        <div className="profile-id">
          <h1>{name}</h1>
          <p className="muted">@{p.handle}{p.follows_me && !p.is_me && <span className="pill">segue você</span>}</p>
          <p className="profile-counts"><b>{p.followers}</b> seguidor{p.followers === 1 ? "" : "es"} · <b>{p.following}</b> seguindo</p>
        </div>
      </header>

      <div className="profile-actions">
        {p.is_me ? (
          <Link href="/perfil#social" className="btn small">Editar perfil</Link>
        ) : uid && p.visible ? (
          <FollowButton key={`${p.id}-${p.i_follow}`} myId={uid} person={p} onChange={(on) => setP({ ...p, i_follow: on, followers: p.followers + (on ? 1 : -1) })} />
        ) : null}
        <button type="button" className="btn small" onClick={copyLink}><LinkIcon size={16} />Link</button>
        {!p.is_me && (
          <div className="menu">
            <button type="button" className="btn small" aria-expanded={menu} aria-haspopup="menu" onClick={() => setMenu(!menu)} aria-label="Mais opções">•••</button>
            {menu && (
              <div className="menu-list" role="menu">
                <button role="menuitem" onClick={toggleBlock}>{p.blocked_by_me ? "Desbloquear" : `Bloquear @${p.handle}`}</button>
              </div>
            )}
          </div>
        )}
      </div>
      {status && <p className="muted" role="status">{status}</p>}

      {p.blocked_by_me ? (
        <div className="empty"><p className="muted">Você bloqueou esta pessoa. Desbloqueie para ver o perfil de novo.</p></div>
      ) : !p.visible ? (
        <div className="empty">
          <h2>Perfil privado</h2>
          <p className="muted">{name} escolheu não mostrar o que curte e lê.</p>
        </div>
      ) : (
        <>
          {!p.is_me && (
            <section className="affinity" aria-label="O que vocês têm em comum">
              {typeof p.affinity === "number" ? (
                <p className="affinity-num"><strong>{p.affinity}%</strong><span>de afinidade</span></p>
              ) : (
                <p className="hint">A afinidade aparece depois do próximo digest, quando o modelo calcula o gosto de vocês dois.</p>
              )}
              {tags.common.length > 0 && (
                <>
                  <h2 className="section-title">Temas em comum</h2>
                  <ul className="tags">{tags.common.map((t) => <li key={t} className="on">{labelOf(catalog, t)}</li>)}</ul>
                </>
              )}
            </section>
          )}
          {(p.is_me ? p.tags : tags.other).length > 0 && (
            <>
              <h2 className="section-title">{p.is_me ? "Seus temas" : tags.common.length ? "Outros temas" : "Temas"}</h2>
              <ul className="tags">{(p.is_me ? p.tags : tags.other).map((t) => <li key={t}>{labelOf(catalog, t)}</li>)}</ul>
            </>
          )}

          <div className="filters profile-lists" role="tablist" aria-label="Digs">
            {LISTS.map((l) => (
              <button key={l.key} role="tab" aria-selected={list === l.key} aria-pressed={list === l.key} onClick={() => setList(l.key)}>
                {l.label} <small>{p[l.count] as number}</small>
              </button>
            ))}
          </div>
          {!digs[list] ? (
            <div className="center"><span className="loader" aria-label="Carregando"><i /><i /><i /></span></div>
          ) : digs[list]!.length === 0 ? (
            <p className="muted empty-filter">{cur.empty}{p.is_me && list === "pins" && " No feed, toque em Enviar → Fixar."}</p>
          ) : (
            <DigGrid items={digs[list]!} note={list === "pins"} />
          )}
        </>
      )}
    </main>
  );
}
