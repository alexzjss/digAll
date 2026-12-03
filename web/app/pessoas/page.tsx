"use client";
import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { requireUser, supabase } from "@/lib/supabase";
import { shortDate } from "@/lib/signals";
import {
  inbox, markSeen, myNetwork, profileUrl, removeReceived, searchPeople, shareLink, suggestPeople, unread,
  digUrl, type Person, type Received,
} from "@/lib/social";
import { Avatar, FollowButton, PersonRow } from "@/components/People";
import { tileImage, TileImage, tileTitle } from "@/components/DigGrid";
import { KIND, LinkIcon, XIcon } from "@/components/icons";

type Tab = "recebidos" | "descobrir" | "seguindo" | "seguidores";
const TABS: { key: Tab; label: string }[] = [
  { key: "recebidos", label: "Recebidos" },
  { key: "descobrir", label: "Descobrir" },
  { key: "seguindo", label: "Seguindo" },
  { key: "seguidores", label: "Seguidores" },
];

export default function PessoasPage() {
  return (
    <Suspense fallback={<main className="page"><div className="center"><span className="loader" aria-label="Carregando"><i /><i /><i /></span></div></main>}>
      <Pessoas />
    </Suspense>
  );
}

/** Rede: o que te enviaram, busca e sugestões por afinidade, quem você segue e quem te segue. */
function Pessoas() {
  const router = useRouter();
  const params = useSearchParams();
  const [uid, setUid] = useState<string | null>(null);
  const [me, setMe] = useState<{ handle: string; is_public: boolean } | null>(null);
  const [tab, setTab] = useState<Tab | null>((params.get("aba") as Tab) || null);
  const [counts, setCounts] = useState({ shares: 0, followers: 0 });

  useEffect(() => {
    requireUser().then(async (id) => {
      if (!id) return;
      setUid(id);
      const [{ data }, u] = await Promise.all([
        supabase.from("profiles").select("handle, is_public").eq("id", id).single(),
        unread(),
      ]);
      setMe(data);
      setCounts(u);
      setTab((t) => t ?? (u.shares > 0 ? "recebidos" : "descobrir"));
    });
  }, []);

  function pick(t: Tab) {
    setTab(t);
    router.replace(`/pessoas?aba=${t}`, { scroll: false });
  }

  return (
    <main className="page">
      <header className="page-top">
        <h1>Pessoas</h1>
        {me && <Link href={profileUrl(me.handle)} className="btn small">@{me.handle}</Link>}
      </header>
      {me && !me.is_public && (
        <p className="notice">Seu perfil está privado: você não aparece em buscas nem sugestões. <Link href="/perfil#social">Mudar no Perfil</Link></p>
      )}

      <div className="filters" role="tablist" aria-label="Seções">
        {TABS.map(({ key, label }) => {
          const n = key === "recebidos" ? counts.shares : key === "seguidores" ? counts.followers : 0;
          return (
            <button key={key} role="tab" aria-selected={tab === key} aria-pressed={tab === key} onClick={() => pick(key)}>
              {label}{n > 0 && <small className="count-new">{n}</small>}
            </button>
          );
        })}
      </div>

      {uid && tab === "recebidos" && <Inbox onSeen={() => setCounts((c) => ({ ...c, shares: 0 }))} />}
      {uid && tab === "descobrir" && <Discover myId={uid} myHandle={me?.handle} />}
      {uid && (tab === "seguindo" || tab === "seguidores") && (
        <Network myId={uid} which={tab === "seguindo" ? "following" : "followers"} newSince={tab === "seguidores" && counts.followers > 0}
          onSeen={() => setCounts((c) => ({ ...c, followers: 0 }))} />
      )}
    </main>
  );
}

function Loading() {
  return <div className="center"><span className="loader" aria-label="Carregando"><i /><i /><i /></span></div>;
}

// ---------- Recebidos ----------
function Inbox({ onSeen }: { onSeen: () => void }) {
  const [items, setItems] = useState<Received[] | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    inbox()
      .then((r) => {
        setItems(r);
        if (r.some((x) => !x.seen_at)) markSeen().then(onSeen);
      })
      .catch(() => setError(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function remove(id: number) {
    const before = items;
    setItems((xs) => (xs ?? []).filter((x) => x.share_id !== id));
    try {
      await removeReceived(id);
    } catch {
      setItems(before);
    }
  }

  if (error) return <p className="muted">Não deu para carregar. Tente de novo em instantes.</p>;
  if (!items) return <Loading />;
  if (!items.length) {
    return (
      <div className="empty">
        <h2>Nada recebido ainda</h2>
        <p className="muted">Quando alguém que te segue enviar um dig para você, ele aparece aqui.</p>
      </div>
    );
  }
  return (
    <ul className="inbox">
      {items.map((r) => {
        const name = r.sender_name || r.sender_handle;
        const img = tileImage(r);
        return (
          <li key={r.share_id} className={`received cat-${r.kind} ${r.seen_at ? "" : "is-new"}`}>
            <div className="received-from">
              <Link href={profileUrl(r.sender_handle)} className="person-main">
                <Avatar src={r.sender_avatar} name={name} size={32} />
                <span className="person-text"><strong>{name}</strong><small>@{r.sender_handle} · {shortDate(r.created_at)}</small></span>
              </Link>
              <button className="icon-btn" onClick={() => remove(r.share_id)} aria-label="Remover dos recebidos"><XIcon size={18} /></button>
            </div>
            {r.note && <p className="received-note">“{r.note}”</p>}
            <Link href={digUrl(r.item_id)} className="received-dig">
              {img && <span className="received-img"><TileImage src={img} /></span>}
              <span className="received-text">
                <small>{KIND[r.kind].label}</small>
                <strong>{tileTitle(r)}</strong>
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

// ---------- Descobrir: busca + gosto parecido ----------
function Discover({ myId, myHandle }: { myId: string; myHandle?: string }) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Person[] | null>(null);
  const [sugg, setSugg] = useState<Person[] | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const seq = useRef(0);

  useEffect(() => {
    suggestPeople(12).then(setSugg).catch(() => setSugg([]));
  }, []);

  useEffect(() => {
    const term = q.trim();
    if (term.replace(/^@/, "").length < 2) return setResults(null);
    const n = ++seq.current;
    const t = setTimeout(() => {
      searchPeople(term).then((r) => n === seq.current && setResults(r)).catch(() => n === seq.current && setResults([]));
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  async function invite() {
    if (!myHandle) return;
    const r = await shareLink(profileUrl(myHandle), "Meu perfil no digAll");
    setCopied(r === "copied" ? "Link do seu perfil copiado." : r === "failed" ? "Não deu para copiar o link." : null);
  }

  const list = results ?? sugg;
  return (
    <>
      <input type="search" className="people-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por nome ou @usuário" aria-label="Buscar pessoas" autoComplete="off" />
      <h2 className="section-title">{results ? "Resultados" : "Gosto parecido com o seu"}</h2>
      {!results && <p className="hint">Calculado pelo que vocês curtem e pelos temas do perfil. Quanto mais você avalia, melhor fica.</p>}
      {list === null ? <Loading /> : list.length === 0 ? (
        <div className="empty">
          <p className="muted">{results ? "Ninguém encontrado com esse nome. Só perfis públicos aparecem na busca." : "Ainda não há sugestões. Convide quem você conhece: mande o link do seu perfil."}</p>
          {myHandle && <button className="btn" onClick={invite}><LinkIcon size={18} />Convidar com meu link</button>}
          {copied && <p className="muted" role="status">{copied}</p>}
        </div>
      ) : (
        <ul className="people">
          {list.map((p) => <PersonRow key={p.id} p={p} action={<FollowButton myId={myId} person={p} />} />)}
        </ul>
      )}
    </>
  );
}

// ---------- Seguindo / Seguidores ----------
function Network({ myId, which, newSince, onSeen }: { myId: string; which: "following" | "followers"; newSince: boolean; onSeen: () => void }) {
  const [list, setList] = useState<Person[] | null>(null);
  useEffect(() => {
    setList(null);
    myNetwork(which).then(setList).catch(() => setList([]));
    if (newSince) markSeen().then(onSeen);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [which]);

  if (!list) return <Loading />;
  if (!list.length) {
    return (
      <div className="empty">
        <p className="muted">{which === "following" ? "Você ainda não segue ninguém. Veja quem tem gosto parecido em Descobrir." : "Ninguém te segue ainda. Compartilhe o link do seu perfil."}</p>
      </div>
    );
  }
  return (
    <ul className="people">
      {list.map((p) => (
        <PersonRow key={p.id} p={p} sub={p.since ? <> · desde {shortDate(p.since)}</> : null} action={<FollowButton myId={myId} person={p} />} />
      ))}
    </ul>
  );
}
