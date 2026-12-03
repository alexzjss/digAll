"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import { CATEGORIES, requireUser, supabase, type Item, type Kind, type Rating } from "@/lib/supabase";
import { logEvent, openOriginal, saveRating, session } from "@/lib/signals";
import Reel from "@/components/Reel";
import Sheet from "@/components/Sheet";
import { KIND, UndoIcon } from "@/components/icons";

type Tab = "today" | Kind;
type FeedState = { items: Item[]; loading: boolean; done: boolean; error: boolean };
const EMPTY: FeedState = { items: [], loading: false, done: false, error: false };
const PAGE = 8;

export default function Home() {
  const [userId, setUserId] = useState<string | null>(null);
  const [categories, setCategories] = useState<Kind[]>(CATEGORIES);
  const [needsProfile, setNeedsProfile] = useState(false);
  const [tab, setTab] = useState<Tab>("today");
  const [visited, setVisited] = useState<Set<Tab>>(new Set(["today"]));
  const [digest, setDigest] = useState<Item[] | null>(null);
  const [feeds, setFeeds] = useState<Record<Kind, FeedState>>({ news: EMPTY, paper: EMPTY, video: EMPTY, book: EMPTY });
  const [ratings, setRatings] = useState<Record<number, Rating>>({});
  const [sheet, setSheet] = useState<Item | null>(null);
  const [toast, setToast] = useState<{ id: number; text: string; undo: () => void } | null>(null);
  const [digestAt, setDigestAt] = useState(0);
  const feedsRef = useRef(feeds);
  feedsRef.current = feeds;
  const digestRef = useRef<Item[]>([]);

  // --- sessão, perfil e digest do dia ---
  useEffect(() => {
    requireUser().then(async (uid) => {
      if (!uid) return;
      setUserId(uid);
      const { data: p } = await supabase.from("profiles").select("about, categories").eq("id", uid).single();
      setNeedsProfile(!p?.about?.trim());
      const cats = CATEGORIES.filter((c) => (p?.categories ?? CATEGORIES).includes(c));
      setCategories(cats.length ? cats : CATEGORIES);
      const saved = localStorage.getItem("digall.tab") as Tab | null;
      if (saved && (saved === "today" || cats.includes(saved))) selectTab(saved);

      const { data: last } = await supabase.from("feed").select("day").eq("user_id", uid).order("day", { ascending: false }).limit(1);
      const day = last?.[0]?.day;
      if (!day) return setDigest([]);
      const { data } = await supabase.from("feed_view").select("*").eq("user_id", uid).eq("day", day).order("position");
      const items = (data as Item[]) ?? [];
      digestRef.current = items;
      setDigest(items);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
    const { data, error } = await supabase.rpc("next_items", {
      p_kind: kind,
      p_limit: PAGE,
      p_exclude: exclude,
      p_likes: [...session.likes],
      p_dislikes: [...session.dislikes],
    });
    inflight.current.delete(kind);
    setFeeds((f) => {
      const prev = f[kind];
      if (error) return { ...f, [kind]: { ...prev, loading: false, error: true } };
      const ids = new Set(prev.items.map((i) => i.item_id));
      const fresh = ((data as Item[]) ?? []).filter((i) => !ids.has(i.item_id));
      return { ...f, [kind]: { items: [...prev.items, ...fresh], loading: false, done: fresh.length === 0, error: false } };
    });
  }, []);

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

  const read = useCallback(
    (item: Item) => {
      if (userId) logEvent(userId, item.item_id, "expand");
      setToast(null);
      setSheet(item);
    },
    [userId],
  );
  const open = useCallback((item: Item) => userId && openOriginal(userId, item), [userId]);

  const tabs: Tab[] = ["today", ...categories];
  const digestItems = (digest ?? []).filter((i) => categories.includes(i.kind));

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
                visible={tab === t && !sheet}
                keyboard={tab === t && !sheet}
                onActive={setDigestAt}
                footer={<DigestEnd items={digestItems} ratings={ratings} needsProfile={needsProfile} categories={categories} onPick={selectTab} />}
                onRate={rate}
                onRead={read}
                onOpen={open}
              />
            ) : (
              <Reel
                userId={userId}
                items={feeds[t].items}
                ratings={ratings}
                visible={tab === t && !sheet}
                keyboard={tab === t && !sheet}
                footer={<FeedEnd state={feeds[t]} kind={t} onRetry={() => loadMore(t)} onPick={selectTab} categories={categories} />}
                onRate={rate}
                onRead={read}
                onOpen={open}
                onNearEnd={() => loadMore(t)}
              />
            )}
          </div>
        ))
      )}

      <Sheet item={sheet} onClose={() => setSheet(null)} onOpen={(i) => open(i)} />

      <AnimatePresence>
        {toast && (
          <motion.div key={toast.id} className="toast" role="status" initial={{ y: 24, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 24, opacity: 0 }} transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}>
            <span>{toast.text}</span>
            <button onClick={toast.undo}><UndoIcon size={18} />Desfazer</button>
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

function DigestEnd({ items, ratings, needsProfile, categories, onPick }: {
  items: Item[]; ratings: Record<number, Rating>; needsProfile: boolean; categories: Kind[]; onPick: (t: Tab) => void;
}) {
  const r = (i: Item) => ratings[i.item_id] ?? i.rating ?? null;
  const rated = items.filter((i) => r(i) !== null).length;
  const liked = items.filter((i) => r(i) === 1).length;
  return (
    <div className="card card-end">
      <div className="end-inner">
        {items.length === 0 ? (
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
                  <span className="recap-title">{it.kind === "book" ? it.author || it.title : it.title}</span>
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

function FeedEnd({ state, kind, onRetry, onPick, categories }: {
  state: FeedState; kind: Kind; onRetry: () => void; onPick: (t: Tab) => void; categories: Kind[];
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
  return (
    <div className={`card card-end cat-${kind}`}><div className="end-inner">
      <h2>{state.items.length ? `Acabaram ${KIND[kind].tab.toLowerCase()} por hoje` : `Ainda não há ${KIND[kind].tab.toLowerCase()}`}</h2>
      <p className="muted">Itens novos chegam todo dia de manhã.</p>
      <CategoryLinks categories={categories.filter((c) => c !== kind)} onPick={onPick} />
      <button className="btn" onClick={() => onPick("today")}>Voltar ao digest</button>
    </div></div>
  );
}
