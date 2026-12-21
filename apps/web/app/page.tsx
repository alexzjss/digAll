"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import { CATEGORIES, fetchFeedPage, fetchToday, type FeedItem, type Item, type Kind, type Rating } from "@digall/core";
import { requireUser, supabase } from "@/lib/supabase";
import { logEvent, openOriginal, saveRating, session } from "@/lib/signals";
import Reel from "@/components/Reel";
import Sheet from "@/components/Sheet";
import ShareSheet from "@/components/ShareSheet";
import { badges as loadBadges, feedPins, type Badge } from "@/lib/social";
import { KIND, UndoIcon } from "@/components/icons";
import { ONBOARDED_KEY, labelOf, loadCatalog, norm, type Catalog } from "@/lib/keywords";

type Tab = "today" | Kind;
type FeedState = { items: FeedItem[]; loading: boolean; done: boolean; error: boolean };
const EMPTY: FeedState = { items: [], loading: false, done: false, error: false };
const PAGE = 8;

export default function Home() {
  const [userId, setUserId] = useState<string | null>(null);
  const [categories, setCategories] = useState<Kind[]>(CATEGORIES);
  const [needsProfile, setNeedsProfile] = useState(false);
  const [tab, setTab] = useState<Tab>("today");
  const [visited, setVisited] = useState<Set<Tab>>(new Set(["today"]));
  const [digest, setDigest] = useState<FeedItem[] | null>(null);
  const [feeds, setFeeds] = useState<Record<Kind, FeedState>>({ news: EMPTY, paper: EMPTY, video: EMPTY, book: EMPTY });
  const [ratings, setRatings] = useState<Record<number, Rating>>({});
  const [sheet, setSheet] = useState<Item | null>(null);
  const [toast, setToast] = useState<{ id: number; text: string; undo?: () => void } | null>(null);
  const [sharing, setSharing] = useState<Item | null>(null);
  const [social, setSocial] = useState<Record<number, Badge>>({});
  const [digestAt, setDigestAt] = useState(0);
  const [interests, setInterests] = useState<string[]>([]);
  const [filter, setFilter] = useState<string | null>(null);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const feedsRef = useRef(feeds);
  feedsRef.current = feeds;
  const digestRef = useRef<FeedItem[]>([]);

  // --- sessão, perfil e digest do dia ---
  useEffect(() => {
    requireUser().then(async (uid) => {
      if (!uid) return;
      setUserId(uid);
      const { data: p } = await supabase.from("profiles").select("about, categories, topics, about_tags, notes_tags, avoid_tags").eq("id", uid).single();
      const mine: string[] = [...new Set([...(p?.topics ?? []), ...(p?.about_tags ?? []), ...(p?.notes_tags ?? [])] as string[])];
      const empty = !mine.length && !(p?.avoid_tags ?? []).length && !p?.about?.trim();
      setNeedsProfile(empty);
      setInterests(mine);
      if (mine.length) loadCatalog().then(setCatalog).catch(() => {});
      if (empty && !localStorage.getItem(ONBOARDED_KEY)) {
        window.location.href = "/bem-vindo";
        return;
      }
      const cats = CATEGORIES.filter((c) => (p?.categories ?? CATEGORIES).includes(c));
      setCategories(cats.length ? cats : CATEGORIES);
      const saved = localStorage.getItem("digall.tab") as Tab | null;
      if (saved && (saved === "today" || cats.includes(saved))) selectTab(saved);

      let items: FeedItem[];
      try {
        items = await fetchToday("", null);
      } catch {
        const { data: last } = await supabase.from("feed").select("day").eq("user_id", uid).order("day", { ascending: false }).limit(1);
        const day = last?.[0]?.day;
        if (!day) {
          setDigest([]);
          return;
        }
        const { data } = await supabase.from("feed_view").select("*").eq("user_id", uid).eq("day", day).order("position");
        items = (data as FeedItem[]) ?? [];
      }
      digestRef.current = items;
      setDigest(items);
      addBadges(items);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // selo social ("Ana e +2 que você segue curtiram"): busca em lote para cada página que chega
  const addBadges = useCallback((items: Item[]) => {
    loadBadges(items.map((i) => i.item_id)).then((b) => Object.keys(b).length && setSocial((s) => ({ ...s, ...b })));
  }, []);

  function selectTab(t: Tab) {
    setTab(t);
    setVisited((v) => (v.has(t) ? v : new Set(v).add(t)));
    localStorage.setItem("digall.tab", t);
  }

  // --- feed infinito por categoria (ranqueado no Postgres, reage às avaliações da sessão) ---
  const inflight = useRef(new Set<Kind>());
  const loadMore = useCallback(async (kind: Kind) => {
    const cur = feedsRef.current[kind];
    // trava síncrona: o efeito de abrir a aba e o "faltam poucos cards" podem disparar juntos
    if (cur.loading || cur.done || inflight.current.has(kind)) return;
    inflight.current.add(kind);
    setFeeds((f) => ({ ...f, [kind]: { ...f[kind], loading: true, error: false } }));
    const exclude = [...cur.items, ...digestRef.current].map((i) => i.item_id);
    // em paralelo: a página ranqueada e, no máximo, 1 pin de quem você segue (≈ 1 a cada 9 cards)
    const rankedRequest = fetchFeedPage("", null, {
      kind,
      exclude,
      session_likes: [...session.likes],
      session_dislikes: [...session.dislikes],
    });
    const pinsRequest = feedPins(kind, exclude, 1);
    let page: FeedItem[] = [];
    let error = false;
    try {
      page = await rankedRequest;
    } catch {
      const fallback = await supabase.rpc("next_items", {
        p_kind: kind,
        p_limit: PAGE,
        p_exclude: exclude,
        p_likes: [...session.likes],
        p_dislikes: [...session.dislikes],
      });
      page = (fallback.data as FeedItem[]) ?? [];
      error = !!fallback.error;
    }
    const pins = await pinsRequest.catch(() => []);
    inflight.current.delete(kind);
    for (const p of pins) {
      const at = page.findIndex((i) => i.item_id === p.item_id);
      if (at >= 0) page[at] = { ...page[at], pin: p.pin }; // o ranking já trouxe: só ganha a etiqueta
      else if (page.length) page = [...page.slice(0, 3), p, ...page.slice(3)];
    }
    if (!error) addBadges(page);
    setFeeds((f) => {
      const prev = f[kind];
      if (error) return { ...f, [kind]: { ...prev, loading: false, error: true } };
      const ids = new Set(prev.items.map((i) => i.item_id));
      const fresh = page.filter((i) => !ids.has(i.item_id));
      return { ...f, [kind]: { items: [...prev.items, ...fresh], loading: false, done: fresh.length === 0, error: false } };
    });
  }, [addBadges]);

  useEffect(() => {
    if (userId && tab !== "today" && feeds[tab].items.length === 0 && !feeds[tab].done) loadMore(tab);
  }, [userId, tab, feeds, loadMore]);

  // --- avaliar (com desfazer) ---
  const rate = useCallback(
    (item: Item, value: Rating) => {
      if (!userId) return;
      const prev = ratings[item.item_id] ?? item.rating ?? null;
      const apply = (v: Rating, revertTo: Rating) => {
        setRatings((r) => ({ ...r, [item.item_id]: v }));
        saveRating(userId, item, v).then((ok) => !ok && setRatings((r) => ({ ...r, [item.item_id]: revertTo })));
      };
      apply(value, prev);
      if (value !== null) {
        setToast({
          id: Date.now(),
          text: value === 1 ? "Curtido. Vai para os seus curtidos." : "Passou. Vai aparecer menos disso.",
          undo: () => {
            apply(prev, value);
            setToast(null);
          },
        });
      }
    },
    [userId, ratings],
  );

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const open = useCallback((item: Item) => userId && openOriginal(userId, item), [userId]);
  const read = useCallback(
    (item: Item) => {
      if (item.kind === "music") return void open(item); // música não tem texto para ler: abre no Spotify
      if (userId) logEvent(userId, item.item_id, "expand");
      setToast(null);
      setSheet(item);
    },
    [userId, open],
  );
  const share = useCallback((item: Item) => {
    setToast(null);
    setSharing(item);
  }, []);
  const closeShare = useCallback(() => setSharing(null), []);
  const shareDone = useCallback((text: string) => setToast({ id: Date.now(), text }), []);

  // Filtro temporário por palavra-chave (não altera o perfil): casa o rótulo, a tradução e os apelidos no texto do item.
  const filterTerms = useMemo(() => {
    if (!filter) return null;
    const k = catalog?.byValue.get(norm(filter));
    return [filter, ...(k ? [k.en, k.pt, ...k.aliases] : [])].map(norm).filter((t) => t.length >= 3);
  }, [filter, catalog]);
  const matches = useCallback(
    (i: Item) => {
      if (!filterTerms) return true;
      const text = ` ${norm(`${i.title} ${i.summary ?? ""} ${i.author ?? ""}`)} `;
      return filterTerms.some((t) => text.includes(` ${t}`));
    },
    [filterTerms],
  );

  const tabs: Tab[] = ["today", ...categories];
  const digestItems = (digest ?? []).filter((i) => (i.kind === "music" || categories.includes(i.kind)) && matches(i));
  const shown = (kind: Kind) => feeds[kind].items.filter(matches);

  // com filtro ligado, continua buscando páginas até achar itens (o feed é ranqueado, não filtrado, no servidor)
  useEffect(() => {
    if (!userId || !filter || tab === "today") return;
    const f = feeds[tab];
    if (!f.loading && !f.done && !f.error && f.items.filter(matches).length < 4 && f.items.length < 160) loadMore(tab);
  }, [userId, filter, tab, feeds, matches, loadMore]);

  return (
    <main className="app" data-tab={tab}>
      <header className="topbar">
        {tab === "today" && digestItems.length > 0 && (
          <ol className="story" aria-label={`Digest de hoje: item ${Math.min(digestAt + 1, digestItems.length)} de ${digestItems.length}`}>
            {digestItems.map((it, i) => {
              const r = ratings[it.item_id] ?? it.rating ?? null;
              return <li key={it.item_id} className={`seg cat-${it.kind}`} data-state={i < digestAt || r !== null ? "done" : i === digestAt ? "now" : "next"} />;
            })}
          </ol>
        )}
        <nav className="tabs" role="tablist" aria-label="Categorias">
          {tabs.map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} className={`tab ${t === "today" ? "" : `cat-${t}`}`} onClick={() => selectTab(t)}>
              {t === "today" ? "Hoje" : KIND[t].tab}
            </button>
          ))}
        </nav>
        {interests.length > 0 && (
          <div className="kwfilter" role="group" aria-label="Filtrar por tema">
            {interests.map((v) => (
              <button key={v} type="button" aria-pressed={filter === v} onClick={() => setFilter(filter === v ? null : v)}>
                {labelOf(catalog, v)}
              </button>
            ))}
          </div>
        )}
      </header>

      {!userId || digest === null ? (
        <div className="reel"><section className="slide"><Loading /></section></div>
      ) : (
        tabs.filter((t) => visited.has(t)).map((t) => (
          <div key={t} className="pane" hidden={tab !== t}>
            {t === "today" ? (
              <Reel
                userId={userId}
                items={digestItems}
                ratings={ratings}
                visible={tab === t && !sheet && !sharing}
                keyboard={tab === t && !sheet && !sharing}
                onActive={setDigestAt}
                footer={<DigestEnd items={digestItems} ratings={ratings} needsProfile={needsProfile} categories={categories} onPick={selectTab} filtered={!!filter} onClearFilter={() => setFilter(null)} />}
                onRate={rate}
                onRead={read}
                onOpen={open}
                onShare={share}
                badges={social}
              />
            ) : (
              <Reel
                userId={userId}
                items={shown(t)}
                ratings={ratings}
                visible={tab === t && !sheet && !sharing}
                keyboard={tab === t && !sheet && !sharing}
                footer={<FeedEnd state={feeds[t]} kind={t} onRetry={() => loadMore(t)} onPick={selectTab} categories={categories} filtered={!!filter} onClearFilter={() => setFilter(null)} />}
                onRate={rate}
                onRead={read}
                onOpen={open}
                onShare={share}
                badges={social}
                onNearEnd={() => loadMore(t)}
              />
            )}
          </div>
        ))
      )}

      <Sheet item={sheet} onClose={() => setSheet(null)} onOpen={(i) => open(i)} onShare={(i) => { setSheet(null); share(i); }} />
      {userId && <ShareSheet userId={userId} item={sharing} onClose={closeShare} onDone={shareDone} />}

      <AnimatePresence>
        {toast && (
          <motion.div key={toast.id} className="toast" role="status" initial={{ y: 24, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 24, opacity: 0 }} transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}>
            <span>{toast.text}</span>
            {toast.undo && <button onClick={toast.undo}><UndoIcon size={18} />Desfazer</button>}
          </motion.div>
        )}
      </AnimatePresence>
    </main>
  );
}

function Loading() {
  return (
    <div className="card card-loading" aria-busy="true" aria-label="Carregando">
      <span className="loader" aria-hidden="true"><i /><i /><i /></span>
    </div>
  );
}

function CategoryLinks({ categories, onPick }: { categories: Kind[]; onPick: (t: Tab) => void }) {
  return (
    <div className="cat-links">
      {categories.map((c) => {
        const { Icon, tab } = KIND[c];
        return (
          <button key={c} className={`cat-link cat-${c}`} onClick={() => onPick(c)}>
            <span>{tab}</span><Icon size={22} />
          </button>
        );
      })}
    </div>
  );
}

function DigestEnd({ items, ratings, needsProfile, categories, onPick, filtered, onClearFilter }: {
  items: Item[]; ratings: Record<number, Rating>; needsProfile: boolean; categories: Kind[]; onPick: (t: Tab) => void;
  filtered: boolean; onClearFilter: () => void;
}) {
  const r = (i: Item) => ratings[i.item_id] ?? i.rating ?? null;
  const rated = items.filter((i) => r(i) !== null).length;
  const liked = items.filter((i) => r(i) === 1).length;
  return (
    <div className="card card-end">
      <div className="end-inner">
        {items.length === 0 && filtered ? (
          <>
            <h2>Nada do digest com esse tema</h2>
            <p className="muted">Nenhum item de hoje fala disso. Veja as categorias, que têm bem mais.</p>
            <button className="btn primary" onClick={onClearFilter}>Limpar filtro</button>
          </>
        ) : items.length === 0 ? (
          <>
            <h2>O primeiro digest chega amanhã cedo</h2>
            <p className="muted">A coleta roda todo dia por volta das 6h. Enquanto isso, as categorias já têm o que ver.</p>
          </>
        ) : (
          <>
            <h2>{rated === items.length ? "Digest de hoje: feito" : `Faltam ${items.length - rated} para fechar o dia`}</h2>
            <ul className="recap">
              {items.map((it) => (
                <li key={it.item_id} className={`cat-${it.kind}`} data-rating={r(it) ?? 0}>
                  <span className="recap-title">{it.kind === "book" ? it.author || it.title : it.kind === "music" ? `${it.title} · ${it.author ?? ""}` : it.title}</span>
                  <span className="recap-mark">{r(it) === 1 ? "gostei" : r(it) === -1 ? "passo" : "sem nota"}</span>
                </li>
              ))}
            </ul>
            <p className="muted">
              {liked} curtido{liked === 1 ? "" : "s"} de {items.length}. Cada nota ajusta o que chega amanhã.
            </p>
          </>
        )}
        {needsProfile && <Link href="/perfil" className="btn primary">Contar do que você gosta</Link>}
        <h3>Continuar por categoria</h3>
        <CategoryLinks categories={categories} onPick={onPick} />
      </div>
    </div>
  );
}

function FeedEnd({ state, kind, onRetry, onPick, categories, filtered, onClearFilter }: {
  state: FeedState; kind: Kind; onRetry: () => void; onPick: (t: Tab) => void; categories: Kind[];
  filtered: boolean; onClearFilter: () => void;
}) {
  if (state.error) {
    return (
      <div className="card card-end"><div className="end-inner">
        <h2>Não deu para carregar</h2>
        <p className="muted">A conexão caiu no meio do caminho. Tente de novo.</p>
        <button className="btn primary" onClick={onRetry}>Tentar de novo</button>
      </div></div>
    );
  }
  if (!state.done) return <Loading />;
  if (filtered) {
    return (
      <div className={`card card-end cat-${kind}`}><div className="end-inner">
        <h2>Fim dos itens com esse tema</h2>
        <p className="muted">Procuramos nos itens ranqueados para você e não há mais nada que case com o filtro.</p>
        <button className="btn primary" onClick={onClearFilter}>Limpar filtro</button>
      </div></div>
    );
  }
  return (
    <div className={`card card-end cat-${kind}`}><div className="end-inner">
      <h2>{state.items.length ? `Acabaram ${KIND[kind].tab.toLowerCase()} por hoje` : `Ainda não há ${KIND[kind].tab.toLowerCase()}`}</h2>
      <p className="muted">Itens novos chegam todo dia de manhã.</p>
      <CategoryLinks categories={categories.filter((c) => c !== kind)} onPick={onPick} />
      <button className="btn" onClick={() => onPick("today")}>Voltar ao digest</button>
    </div></div>
  );
}
