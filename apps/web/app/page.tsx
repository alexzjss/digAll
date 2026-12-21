"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import { CATEGORIES, createSurpriseCadence, fetchFeedPage, fetchToday, markDigestDone, myStreak, type FeedItem, type Item, type Kind, type Rating, type StreakState } from "@digall/core";
import { requireUser, supabase } from "@/lib/supabase";
import { logEvent, openOriginal, saveRating, session } from "@/lib/signals";
import Reel from "@/components/Reel";
import Sheet from "@/components/Sheet";
import ShareSheet from "@/components/ShareSheet";
import StoryViewer from "@/components/StoryViewer";
import StreakModal from "@/components/StreakModal";
import { badges as loadBadges, feedPins, pin as pinItem, unpin as unpinItem, type Badge } from "@/lib/social";
import { FlameIcon, KIND, Mark, TodayIcon, UndoIcon } from "@/components/icons";
import { ACTIVE_TOPIC_KEY, ONBOARDED_KEY, loadCatalog, norm, type Catalog } from "@/lib/keywords";
import { useRetentionPreferences } from "@/hooks/useRetentionPreferences";
import { playRetentionCue } from "@/lib/retention-effects";

type Tab = "for-you" | Kind;
type FeedKey = "all" | Kind;
type FeedState = { items: FeedItem[]; loading: boolean; done: boolean; error: boolean };
const EMPTY: FeedState = { items: [], loading: false, done: false, error: false };
const PAGE = 8;
const STREAK_MILESTONES = [3, 7, 14, 30, 50, 100, 365];
const emptyFeeds = (): Record<FeedKey, FeedState> => ({
  all: { ...EMPTY, items: [] },
  news: { ...EMPTY, items: [] },
  paper: { ...EMPTY, items: [] },
  video: { ...EMPTY, items: [] },
  book: { ...EMPTY, items: [] },
});

function localDayKey(timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const year = parts.find((part) => part.type === "year")?.value ?? "";
  const month = parts.find((part) => part.type === "month")?.value ?? "";
  const day = parts.find((part) => part.type === "day")?.value ?? "";
  return `${year}-${month}-${day}`;
}

export default function Home() {
  const [userId, setUserId] = useState<string | null>(null);
  const [categories, setCategories] = useState<Kind[]>(CATEGORIES);
  const [needsProfile, setNeedsProfile] = useState(false);
  const [timezone, setTimezone] = useState("America/Sao_Paulo");
  const [localHour, setLocalHour] = useState(0);
  const [tab, setTab] = useState<Tab>("for-you");
  const [visited, setVisited] = useState<Set<Tab>>(new Set(["for-you"]));
  const [digest, setDigest] = useState<FeedItem[] | null>(null);
  const [feeds, setFeeds] = useState<Record<FeedKey, FeedState>>(emptyFeeds);
  const [ratings, setRatings] = useState<Record<number, Rating>>({});
  const [savedItems, setSavedItems] = useState<Set<number>>(new Set());
  const [savingItems, setSavingItems] = useState<Set<number>>(new Set());
  const [savedItemsReady, setSavedItemsReady] = useState(false);
  const [savedItemsError, setSavedItemsError] = useState(false);
  const [sheet, setSheet] = useState<Item | null>(null);
  const [toast, setToast] = useState<{ id: number; text: string; undo?: () => void } | null>(null);
  const [sharing, setSharing] = useState<Item | null>(null);
  const [social, setSocial] = useState<Record<number, Badge>>({});
  const [digestAt, setDigestAt] = useState(0);
  const [storyStart, setStoryStart] = useState(0);
  const [storiesOpen, setStoriesOpen] = useState(false);
  const [storyCompleted, setStoryCompleted] = useState(false);
  const [digestSeenDay, setDigestSeenDay] = useState<string | null>(null);
  const [digestRefreshing, setDigestRefreshing] = useState(false);
  const [streak, setStreak] = useState<StreakState | null>(null);
  const [streakOpen, setStreakOpen] = useState(false);
  const [filter, setFilter] = useState<string | null>(null);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [milestoneCuePending, setMilestoneCuePending] = useState(false);
  const feedsRef = useRef(feeds);
  feedsRef.current = feeds;
  const digestRef = useRef<FeedItem[]>([]);
  const digestDoneRef = useRef(false);
  const surpriseCadence = useRef(createSurpriseCadence());
  const surprisePending = useRef(false);
  const { preferences, ready: preferencesReady } = useRetentionPreferences(userId);
  const digestSeen = digestSeenDay === localDayKey(timezone);

  useEffect(() => {
    const update = () => {
      const hour = new Intl.DateTimeFormat("en-US", { timeZone: timezone, hour: "2-digit", hourCycle: "h23" })
        .formatToParts(new Date())
        .find((part) => part.type === "hour")?.value;
      setLocalHour(Number(hour ?? 0));
    };
    update();
    const timer = window.setInterval(update, 60_000);
    return () => window.clearInterval(timer);
  }, [timezone]);

  const refreshStreak = useCallback(async (uid: string) => {
    const next = await myStreak(supabase);
    setStreak(next);
    if (STREAK_MILESTONES.includes(next.current)) {
      const key = `digall.streak-milestone.${uid}`;
      if (localStorage.getItem(key) !== String(next.current)) {
        localStorage.setItem(key, String(next.current));
        setStreakOpen(true);
        setMilestoneCuePending(true);
      }
    }
  }, []);

  useEffect(() => {
    if (!preferencesReady || !milestoneCuePending) return;
    setMilestoneCuePending(false);
    playRetentionCue(preferences, "milestone");
  }, [milestoneCuePending, preferences, preferencesReady]);

  // --- sessão, perfil e digest do dia ---
  useEffect(() => {
    requireUser().then(async (uid) => {
      if (!uid) return;
      setUserId(uid);
      Promise.resolve(supabase.from("pins").select("item_id").eq("user_id", uid)).then(({ data, error }) => {
        if (error) {
          setSavedItemsError(true);
          setToast({ id: Date.now(), text: "Não foi possível carregar seus itens salvos." });
          return;
        }
        setSavedItems(new Set((data ?? []).map((row) => Number(row.item_id))));
        setSavedItemsReady(true);
      }).catch(() => {
        setSavedItemsError(true);
        setToast({ id: Date.now(), text: "Não foi possível carregar seus itens salvos." });
      });
      const { data: p } = await supabase.from("profiles").select("about, categories, topics, about_tags, notes_tags, avoid_tags, tz").eq("id", uid).single();
      const profileTimezone = p?.tz ?? "America/Sao_Paulo";
      setTimezone(profileTimezone);
      refreshStreak(uid).catch(() => {});
      const mine: string[] = [...new Set([...(p?.topics ?? []), ...(p?.about_tags ?? []), ...(p?.notes_tags ?? [])] as string[])];
      const empty = !mine.length && !(p?.avoid_tags ?? []).length && !p?.about?.trim();
      setNeedsProfile(empty);
      if (mine.length) loadCatalog().then(setCatalog).catch(() => {});
      if (empty && !localStorage.getItem(ONBOARDED_KEY)) {
        window.location.href = "/bem-vindo";
        return;
      }
      const cats = CATEGORIES.filter((c) => (p?.categories ?? CATEGORIES).includes(c));
      setCategories(cats.length ? cats : CATEGORIES);
      const saved = localStorage.getItem("digall.tab") as Tab | null;
      if (saved && (saved === "for-you" || cats.includes(saved))) selectTab(saved);
      const exploreTopic = localStorage.getItem("digall.explore-topic");
      if (exploreTopic) {
        setFilter(exploreTopic);
        localStorage.removeItem("digall.explore-topic");
        localStorage.setItem(ACTIVE_TOPIC_KEY, exploreTopic);
      } else {
        const activeTopic = localStorage.getItem(ACTIVE_TOPIC_KEY);
        if (activeTopic) setFilter(activeTopic);
      }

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
      const { data: activity } = await supabase
        .from("daily_activity")
        .select("day,digest_done")
        .eq("user_id", uid)
        .order("day", { ascending: false })
        .limit(1)
        .maybeSingle();
      const seenDay = activity?.digest_done === true && activity.day === localDayKey(profileTimezone) ? activity.day : null;
      setDigestSeenDay(seenDay);
      if (items.length > 0 && !seenDay) {
        setStoryStart(0);
        setStoriesOpen(true);
      }
      addBadges(items);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshStreak]);

  // selo social ("Ana e +2 que você segue curtiram"): busca em lote para cada página que chega
  const addBadges = useCallback((items: Item[]) => {
    loadBadges(items.map((i) => i.item_id)).then((b) => Object.keys(b).length && setSocial((s) => ({ ...s, ...b })));
  }, []);

  function selectTab(t: Tab) {
    setTab(t);
    setVisited((v) => (v.has(t) ? v : new Set(v).add(t)));
    localStorage.setItem("digall.tab", t);
  }

  function clearFilter() {
    setFilter(null);
    localStorage.removeItem(ACTIVE_TOPIC_KEY);
    localStorage.removeItem("digall.explore-topic");
  }

  // --- feed infinito por categoria (ranqueado no Postgres, reage às avaliações da sessão) ---
  const inflight = useRef(new Set<FeedKey>());
  const loadMore = useCallback(async (kind: FeedKey) => {
    const cur = feedsRef.current[kind];
    // trava síncrona: o efeito de abrir a aba e o "faltam poucos cards" podem disparar juntos
    if (cur.loading || cur.done || inflight.current.has(kind)) return;
    inflight.current.add(kind);
    setFeeds((f) => ({ ...f, [kind]: { ...f[kind], loading: true, error: false } }));
    const exclude = [...cur.items, ...digestRef.current].map((i) => i.item_id);
    const rankedRequest = fetchFeedPage("", null, {
      kind: kind === "all" ? "all" : kind,
      exclude,
      session_likes: [...session.likes],
      session_dislikes: [...session.dislikes],
    });
    const pinsRequest = kind === "all" ? Promise.resolve([]) : feedPins(kind, exclude, 1);
    let page: FeedItem[] = [];
    let error = false;
    try {
      page = await rankedRequest;
    } catch {
      if (kind === "all") error = true;
      else {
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
    }
    const pins = await pinsRequest.catch(() => []);
    inflight.current.delete(kind);
    for (const p of pins) {
      const at = page.findIndex((i) => i.item_id === p.item_id);
      if (at >= 0) page[at] = { ...page[at], pin: p.pin }; // o ranking já trouxe: só ganha a etiqueta
      else if (page.length) page = [...page.slice(0, 3), p, ...page.slice(3)];
    }
    if (kind === "all" && !error) {
      page = page.map((item) => {
        if (surpriseCadence.current.advance()) surprisePending.current = true;
        if (surprisePending.current && item.policy === "thompson") {
          surprisePending.current = false;
          return { ...item, surprise: true };
        }
        return item;
      });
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
    const key: FeedKey = tab === "for-you" ? "all" : tab;
    if (userId && digest !== null && feeds[key].items.length === 0 && !feeds[key].done) loadMore(key);
  }, [userId, tab, feeds, digest, loadMore]);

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
        playRetentionCue(preferences, value === 1 ? "like" : "pass");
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
    [userId, ratings, preferences],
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
  const toggleSave = useCallback(async (item: Item) => {
    if (!userId || savingItems.has(item.item_id)) return;
    const saved = savedItems.has(item.item_id);
    setSavingItems((current) => new Set(current).add(item.item_id));
    try {
      if (saved) {
        await unpinItem(userId, item.item_id);
        setSavedItems((current) => {
          const next = new Set(current);
          next.delete(item.item_id);
          return next;
        });
        setToast({ id: Date.now(), text: "Removido dos seus itens salvos." });
      } else {
        await pinItem(userId, item.item_id, "");
        setSavedItems((current) => new Set(current).add(item.item_id));
        setToast({ id: Date.now(), text: "Salvo no seu perfil; quem te segue pode ver." });
      }
    } catch (error) {
      setToast({ id: Date.now(), text: `Não foi possível salvar: ${(error as Error).message}` });
    } finally {
      setSavingItems((current) => {
        const next = new Set(current);
        next.delete(item.item_id);
        return next;
      });
    }
  }, [savedItems, savingItems, userId]);
  const shareDone = useCallback((text: string) => {
    setToast({ id: Date.now(), text });
    if (!sharing) return;
    if (text.startsWith("Fixado no seu perfil")) setSavedItems((current) => new Set(current).add(sharing.item_id));
    if (text.startsWith("Desafixado do seu perfil")) {
      setSavedItems((current) => {
        const next = new Set(current);
        next.delete(sharing.item_id);
        return next;
      });
    }
  }, [sharing]);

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

  const tabs: Tab[] = ["for-you", ...categories];
  const digestItems = (digest ?? []).filter((i) => i.kind === "music" || categories.includes(i.kind));
  const newStoriesCount = digestItems.filter((item) => item.new_since_last_open).length;
  const shown = (kind: FeedKey) => feeds[kind].items.filter(matches);
  const activeFeed: FeedKey = tab === "for-you" ? "all" : tab;

  function openStories(index = 0) {
    setStoryStart(Math.max(0, index));
    setDigestAt(Math.max(0, index));
    const seenToday = digestSeenDay === localDayKey(timezone);
    setStoryCompleted(seenToday);
    digestDoneRef.current = seenToday;
    setStoriesOpen(true);
  }

  async function refreshDigest() {
    if (!userId || digestRefreshing) return;
    setDigestRefreshing(true);
    try {
      const items = await fetchToday("", null);
      digestRef.current = items;
      setDigest(items);
      addBadges(items);
    } catch {
      setToast({ id: Date.now(), text: "Não foi possível atualizar as histórias agora." });
    } finally {
      setDigestRefreshing(false);
    }
  }

  const storyTouchStart = useRef<number | null>(null);
  function startStoryPull(event: React.TouchEvent<HTMLButtonElement>) {
    storyTouchStart.current = event.touches[0]?.clientY ?? null;
  }
  function endStoryPull(event: React.TouchEvent<HTMLButtonElement>) {
    const start = storyTouchStart.current;
    storyTouchStart.current = null;
    const end = event.changedTouches[0]?.clientY;
    if (start !== null && end !== undefined && end - start > 64) void refreshDigest();
  }

  const onStoryActive = useCallback((index: number) => {
    setDigestAt(index);
    if (index < digestItems.length || digestItems.length === 0 || digestDoneRef.current) return;
    digestDoneRef.current = true;
    setStoryCompleted(true);
    playRetentionCue(preferences, "complete");
    markDigestDone(supabase)
      .then(() => {
        setDigestSeenDay(localDayKey(timezone));
        if (userId) return refreshStreak(userId);
      })
      .catch(() => setToast({ id: Date.now(), text: "Não foi possível salvar a conclusão. Tente novamente." }));
  }, [digestItems.length, preferences, refreshStreak, timezone, userId]);

  // com filtro ligado, continua buscando páginas até achar itens (o feed é ranqueado, não filtrado, no servidor)
  useEffect(() => {
    if (!userId || !filter) return;
    const key: FeedKey = tab === "for-you" ? "all" : tab;
    const f = feeds[key];
    if (!f.loading && !f.done && !f.error && f.items.filter(matches).length < 4 && f.items.length < 160) loadMore(key);
  }, [userId, filter, tab, feeds, matches, loadMore]);

  return (
    <main className="app" data-tab={activeFeed}>
      <header className="topbar">
        <div className="topline">
          <div className="wordmark"><Mark size={25} /><span>digAll</span></div>
          {streak && (
            <button className={`streak-pill ${localHour >= 18 && !streak.today_done ? "is-late" : ""} ${streak.today_done ? "is-done" : ""}`} onClick={() => setStreakOpen(true)} aria-label={`Sequência de ${streak.current} dias, melhor ${streak.best}`}>
              <span aria-hidden="true"><FlameIcon size={16} /></span><strong>{streak.current}</strong>
              {localHour >= 18 && !streak.today_done ? <small>!</small> : <small>{streak.freezes} proteção{streak.freezes === 1 ? "" : "ões"}</small>}
            </button>
          )}
        </div>
        <div className="story-row" aria-label="Histórias de hoje">
          <button className={`story-bubble story-bubble-today ${digestSeen ? "is-seen" : ""} ${digestRefreshing ? "is-refreshing" : ""}`} onClick={() => openStories()} onTouchStart={startStoryPull} onTouchEnd={endStoryPull} disabled={digest === null || digestItems.length === 0} aria-label={`Abrir histórias de hoje, ${newStoriesCount} novas`}>
            <span className="story-ring"><TodayIcon size={22} /></span>
            <span>Hoje</span>
            <small>{digestRefreshing ? "Atualizando…" : newStoriesCount > 0 ? `${newStoriesCount} novas` : `${digestItems.length} histórias`}</small>
          </button>
          {categories.map((kind) => {
            const { Icon, tab: label } = KIND[kind];
            const count = digestItems.filter((item) => item.kind === kind).length;
            const start = digestItems.findIndex((item) => item.kind === kind);
            return (
              <button key={kind} className={`story-bubble cat-${kind} ${digestSeen ? "is-seen" : ""}`} onClick={() => openStories(start < 0 ? 0 : start)} disabled={count === 0} aria-label={`Histórias de ${label}, ${count}`}>
                <span className="story-ring"><Icon size={21} /></span>
                <span>{label}</span>
                <small>{count} {count === 1 ? "história" : "histórias"}</small>
              </button>
            );
          })}
        </div>
        <nav className="tabs" role="tablist" aria-label="Seu feed">
          {tabs.map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} className={`tab ${t === "for-you" ? "" : `cat-${t}`}`} onClick={() => selectTab(t)}>
              {t === "for-you" ? "Para você" : KIND[t].tab}
            </button>
          ))}
        </nav>
      </header>

      {!userId || digest === null ? (
        <div className="reel"><section className="slide"><Loading /></section></div>
      ) : (
        tabs.filter((t) => visited.has(t)).map((t) => (
          <div key={t} className="pane" hidden={tab !== t}>
            <Reel
              userId={userId}
              items={shown(t === "for-you" ? "all" : t)}
              ratings={ratings}
              visible={tab === t && !sheet && !sharing && !storiesOpen}
              keyboard={tab === t && !sheet && !sharing && !storiesOpen}
              footer={<FeedEnd state={feeds[t === "for-you" ? "all" : t]} kind={t === "for-you" ? "all" : t} onRetry={() => loadMore(t === "for-you" ? "all" : t)} onPick={selectTab} categories={categories} filtered={!!filter} onClearFilter={clearFilter} />}
              onRate={rate}
              onRead={read}
              onOpen={open}
              onShare={share}
              badges={social}
              onNearEnd={() => loadMore(t === "for-you" ? "all" : t)}
              onReveal={() => playRetentionCue(preferences, "reveal")}
            />
          </div>
        ))
      )}

      {storiesOpen && userId && (
        <StoryViewer
          userId={userId}
          items={digestItems}
          ratings={ratings}
          active={digestAt}
          initialIndex={storyStart}
          completed={storyCompleted}
          pauseAutoplay={!!sheet || !!sharing}
          footer={<DigestEnd items={digestItems} ratings={ratings} needsProfile={needsProfile} categories={categories} onPick={(next) => { setStoriesOpen(false); selectTab(next); }} filtered={!!filter} onClearFilter={clearFilter} completed={storyCompleted} />}
          badges={social}
          onActive={onStoryActive}
          onClose={() => setStoriesOpen(false)}
          onRate={rate}
          onRead={read}
          onOpen={open}
          onShare={share}
        />
      )}

      <StreakModal streak={streak} open={streakOpen} onClose={() => setStreakOpen(false)} />
      <Sheet
        item={sheet}
        onClose={() => setSheet(null)}
        onOpen={open}
        onSave={toggleSave}
        saved={sheet ? savedItems.has(sheet.item_id) : false}
        saving={sheet ? savingItems.has(sheet.item_id) : false}
        saveReady={savedItemsReady}
        saveLoadError={savedItemsError}
        onShare={(i) => { setSheet(null); share(i); }}
      />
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

function DigestEnd({ items, ratings, needsProfile, categories, onPick, filtered, onClearFilter, completed }: {
  items: Item[]; ratings: Record<number, Rating>; needsProfile: boolean; categories: Kind[]; onPick: (t: Tab) => void;
  filtered: boolean; onClearFilter: () => void; completed: boolean;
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
            <p className="eyebrow">Digest de hoje</p>
            <h2>{completed ? "Você chegou ao fim." : "Mais uma história."}</h2>
            <ul className="recap">
              {items.map((it) => (
                <li key={it.item_id} className={`cat-${it.kind}`} data-rating={r(it) ?? 0}>
                  <span className="recap-title">{it.kind === "book" ? it.author || it.title : it.kind === "music" ? `${it.title} · ${it.author ?? ""}` : it.title}</span>
                  <span className="recap-mark">{r(it) === 1 ? "gostei" : r(it) === -1 ? "passo" : "sem nota"}</span>
                </li>
              ))}
            </ul>
            <p className="muted">{liked} curtido{liked === 1 ? "" : "s"} de {items.length}. Cada nota ajuda a ajustar o próximo digest.</p>
            {completed && <button className="btn primary" onClick={() => onPick("for-you")}>Continuar no Para você</button>}
          </>
        )}
        {needsProfile && <Link href="/perfil" className="btn primary">Contar do que você gosta</Link>}
        <h3>{completed ? "Seu próximo mergulho" : "Continuar por categoria"}</h3>
        <CategoryLinks categories={categories} onPick={onPick} />
      </div>
    </div>
  );
}

function FeedEnd({ state, kind, onRetry, onPick, categories, filtered, onClearFilter }: {
  state: FeedState; kind: FeedKey; onRetry: () => void; onPick: (t: Tab) => void; categories: Kind[];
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
      <h2>{kind === "all" ? "Você chegou ao fim por agora" : state.items.length ? `Acabaram ${KIND[kind].tab.toLowerCase()} por hoje` : `Ainda não há ${KIND[kind].tab.toLowerCase()}`}</h2>
      <p className="muted">Novas histórias chegam conforme as fontes são atualizadas.</p>
      <CategoryLinks categories={categories.filter((c) => kind === "all" || c !== kind)} onPick={onPick} />
      <button className="btn" onClick={() => onPick("for-you")}>Voltar para você</button>
    </div></div>
  );
}
