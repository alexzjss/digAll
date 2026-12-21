import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import type { ListViewToken } from "@react-native/virtualized-lists";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useFocusEffect } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { useReducedMotion } from "react-native-reanimated";
import {
  ACTIVE_TOPIC_KEY,
  CATEGORIES,
  badges,
  createSurpriseCadence,
  fetchFeedPage,
  fetchToday,
  labelOf,
  loadCatalog,
  matchesKeyword,
  myStreak,
  saveRating,
  session as rankingSession,
  type Badge,
  type Catalog,
  type FeedItem,
  type Kind,
  type Rating,
  type StreakState,
} from "@digall/core";
import { FeedCard } from "@/components/FeedCard";
import { Icon } from "@/components/Icon";
import { ReadingSheet } from "@/components/ReadingSheet";
import { ShareSheet } from "@/components/ShareSheet";
import { StoriesViewer } from "@/components/StoriesViewer";
import { useAuth } from "@/providers/AuthProvider";
import { useRetention } from "@/providers/RetentionProvider";
import { openOriginal, trackEvent } from "@/lib/events";
import { apiUrl, supabase } from "@/lib/supabase";
import { colors, categoryColors, categoryLabels } from "@/theme";

type FeedKey = "all" | Kind;
type FeedState = { items: FeedItem[]; loading: boolean; done: boolean; error: boolean };
type FeedMap = Record<FeedKey, FeedState>;

const ACTIVE_CATEGORY_KEY = "digall.mobile-category";
const VIEWABILITY_CONFIG = { itemVisiblePercentThreshold: 70, minimumViewTime: 100 };
const emptyFeed = (): FeedState => ({ items: [], loading: false, done: false, error: false });
const emptyFeeds = (): FeedMap => ({ all: emptyFeed(), news: emptyFeed(), paper: emptyFeed(), video: emptyFeed(), book: emptyFeed() });

function localDay(timezone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const part = (name: string) => parts.find((value) => value.type === name)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function topicText(item: FeedItem) {
  return `${item.title} ${item.summary ?? ""} ${item.author ?? ""}`;
}

export default function HomeScreen() {
  const { session, userId } = useAuth();
  const { playCue } = useRetention();
  const reduceMotion = useReducedMotion();
  const { height: viewportHeight } = useWindowDimensions();
  const [feeds, setFeeds] = useState<FeedMap>(emptyFeeds);
  const feedsRef = useRef(feeds);
  const [category, setCategory] = useState<FeedKey>("all");
  const [enabledCategories, setEnabledCategories] = useState<Kind[]>(CATEGORIES);
  const [digest, setDigest] = useState<FeedItem[]>([]);
  const [digestDone, setDigestDone] = useState(false);
  const [streak, setStreak] = useState<StreakState | null>(null);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [topicFilter, setTopicFilter] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [containerHeight, setContainerHeight] = useState(0);
  const [ratings, setRatings] = useState<Record<number, Rating>>({});
  const [socialBadges, setSocialBadges] = useState<Record<number, Badge>>({});
  const [loadingToday, setLoadingToday] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [streakOpen, setStreakOpen] = useState(false);
  const [storyOpen, setStoryOpen] = useState(false);
  const [storyStart, setStoryStart] = useState(0);
  const [playerItemId, setPlayerItemId] = useState<number | null>(null);
  const [readingItem, setReadingItem] = useState<FeedItem | null>(null);
  const [shareItem, setShareItem] = useState<FeedItem | null>(null);
  const cadence = useRef(createSurpriseCadence());
  const inflight = useRef(new Set<FeedKey>());

  useFocusEffect(
    useCallback(() => {
      let active = true;
      Promise.all([AsyncStorage.getItem(ACTIVE_TOPIC_KEY), AsyncStorage.getItem(ACTIVE_CATEGORY_KEY)]).then(([topic, selected]) => {
        if (!active) return;
        setTopicFilter(topic);
        if (topic) setCategory("all");
        else if (selected === "all" || CATEGORIES.includes(selected as Kind)) setCategory(selected as FeedKey);
        setActiveIndex(0);
        setPlayerItemId(null);
      }).catch(() => undefined);
      return () => {
        active = false;
      };
    }, []),
  );

  const loadMore = useCallback(
    async (kind: FeedKey, reset = false) => {
      if (!session || !userId || inflight.current.has(kind)) return;
      const current = feedsRef.current[kind];
      if (!reset && (current.loading || current.done)) return;
      inflight.current.add(kind);
      setFeeds((previous) => {
        const next = { ...previous, [kind]: { ...previous[kind], loading: true, error: false } };
        feedsRef.current = next;
        return next;
      });
      try {
        if (reset) cadence.current = createSurpriseCadence();
        const existing = reset ? [] : feedsRef.current[kind].items;
        const page = await fetchFeedPage(apiUrl, session.access_token, {
          kind: kind === "all" ? "all" : kind,
          exclude: existing.map((item) => item.item_id),
          session_likes: [...rankingSession.likes],
          session_dislikes: [...rankingSession.dislikes],
        });
        const seen = new Set(existing.map((item) => item.item_id));
        const fresh = page
          .filter((item) => !seen.has(item.item_id))
          .map((item) => ({ ...item, surprise: cadence.current.advance() }));
        const nextBadges = await badges(supabase, fresh.map((item) => item.item_id)).catch(() => ({}));
        setSocialBadges((previous) => ({ ...previous, ...nextBadges }));
        setFeeds((previous) => {
          const next = {
            ...previous,
            [kind]: {
              items: reset ? fresh : [...previous[kind].items, ...fresh],
              loading: false,
              done: page.length === 0 || fresh.length === 0,
              error: false,
            },
          };
          feedsRef.current = next;
          return next;
        });
        if (reset) setActiveIndex(0);
      } catch {
        setFeeds((previous) => {
          const next = { ...previous, [kind]: { ...previous[kind], loading: false, error: true } };
          feedsRef.current = next;
          return next;
        });
      } finally {
        inflight.current.delete(kind);
      }
    },
    [session, userId],
  );

  const loadToday = useCallback(async () => {
    if (!session || !userId) return;
    setLoadingToday(true);
    try {
      const { data: profile } = await supabase
        .from("profiles")
        .select("categories, tz")
        .eq("id", userId)
        .maybeSingle();
      const timezone = profile?.tz || "America/Sao_Paulo";
      const day = localDay(timezone);
      const [today, nextStreak, keywordCatalog, activity] = await Promise.all([
        fetchToday(apiUrl, session.access_token),
        myStreak(supabase),
        loadCatalog(supabase).catch(() => null),
        supabase.from("daily_activity").select("digest_done").eq("user_id", userId).eq("day", day).maybeSingle(),
      ]);
      const categories = CATEGORIES.filter((kind) => ((profile?.categories as string[] | null) ?? CATEGORIES).includes(kind));
      setEnabledCategories(categories.length ? categories : CATEGORIES);
      setDigest(today);
      setStreak(nextStreak);
      setCatalog(keywordCatalog);
      setDigestDone(activity.data?.digest_done === true);
    } catch {
      setDigest([]);
    } finally {
      setLoadingToday(false);
    }
  }, [session, userId]);

  useEffect(() => {
    if (!session || !userId) return;
    void loadMore("all", true);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadToday();
  }, [loadMore, loadToday, session, userId]);

  useEffect(() => {
    if (!session || category === "all") return;
    if (!feedsRef.current[category].items.length && !feedsRef.current[category].loading) void loadMore(category, true);
  }, [category, loadMore, session]);

  const sourceFeed = feeds[category];
  const shown = useMemo(
    () => sourceFeed.items.filter((item) => matchesKeyword(catalog, topicFilter, topicText(item))),
    [catalog, sourceFeed.items, topicFilter],
  );
  const cardHeight = containerHeight || Math.max(420, viewportHeight - 198);

  useEffect(() => {
    if (!topicFilter || sourceFeed.loading || sourceFeed.done || sourceFeed.error) return;
    if (shown.length < 4 && sourceFeed.items.length < 160) void loadMore(category);
  }, [category, loadMore, shown.length, sourceFeed.done, sourceFeed.error, sourceFeed.items.length, sourceFeed.loading, topicFilter]);

  useEffect(() => {
    const item = shown[activeIndex];
    if (!item || !userId || storyOpen) return;
    const startedAt = Date.now();
    trackEvent(userId, item.item_id, "view");
    const timer = setTimeout(() => trackEvent(userId, item.item_id, "dwell", 8), 8000);
    return () => {
      clearTimeout(timer);
      const seconds = Math.floor((Date.now() - startedAt) / 1000);
      if (seconds >= 5 && seconds < 8) trackEvent(userId, item.item_id, "dwell", seconds);
    };
  }, [activeIndex, shown, storyOpen, userId]);

  const onViewableItemsChanged = useCallback(({ viewableItems }: { viewableItems: ListViewToken[] }) => {
    const item = viewableItems.find((candidate) => candidate.isViewable && typeof candidate.index === "number");
    if (typeof item?.index === "number") {
      setActiveIndex(item.index);
      setPlayerItemId(null);
    }
  }, []);

  const rate = useCallback(
    async (item: FeedItem, next: Rating) => {
      if (!userId) return;
      const previous = Object.prototype.hasOwnProperty.call(ratings, item.item_id)
        ? ratings[item.item_id]
        : item.rating ?? null;
      const value = previous === next ? null : next;
      setRatings((current) => ({ ...current, [item.item_id]: value }));
      playCue(value === -1 ? "pass" : "like");
      const ok = await saveRating(supabase, userId, item, value);
      if (!ok) setRatings((current) => ({ ...current, [item.item_id]: previous }));
    },
    [playCue, ratings, userId],
  );

  const openStories = useCallback((start = 0) => {
    if (!digest.length) return;
    setStoryStart(Math.max(0, Math.min(start, digest.length - 1)));
    setStoryOpen(true);
  }, [digest.length]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    await Promise.all([loadMore(category, true), loadToday()]);
    setRefreshing(false);
  }, [category, loadMore, loadToday]);

  const clearTopic = useCallback(() => {
    setTopicFilter(null);
    void AsyncStorage.removeItem(ACTIVE_TOPIC_KEY);
  }, []);

  const openOriginalForItem = useCallback((item: FeedItem) => {
    if (userId) void openOriginal(userId, item);
  }, [userId]);

  const openReader = useCallback((item: FeedItem) => {
    if (userId) trackEvent(userId, item.item_id, "expand");
    setReadingItem(item);
  }, [userId]);

  const selectCategory = useCallback((kind: FeedKey) => {
    setCategory(kind);
    setActiveIndex(0);
    setPlayerItemId(null);
    void AsyncStorage.setItem(ACTIVE_CATEGORY_KEY, kind);
  }, []);

  return (
    <SafeAreaView edges={["top", "left", "right"]} style={styles.safe}>
      <View style={styles.topbar}>
        <Text style={styles.wordmark}>digAll</Text>
        <Pressable accessibilityLabel="Ver sua sequência" onPress={() => setStreakOpen(true)} style={styles.streakPill}>
          <Icon color={colors.news} name="flame" size={16} />
          <Text style={styles.streakNumber}>{streak?.current ?? 0}</Text>
          <Text style={styles.streakProtections}>{streak?.freezes ?? 0} proteção{streak?.freezes === 1 ? "" : "ões"}</Text>
        </Pressable>
      </View>
      <ScrollView horizontal contentContainerStyle={styles.storyRow} showsHorizontalScrollIndicator={false} style={styles.storyScroll}>
        <Pressable onPress={() => openStories()} style={styles.storyButton}>
          <View style={[styles.storyRing, digestDone && styles.storySeen]}>
            <Text style={styles.todayGlyph}>✦</Text>
          </View>
          <Text style={styles.storyLabel}>Hoje</Text>
          <Text style={styles.storyDetail}>{digest.length ? `${digest.length} histórias` : "Digest"}</Text>
        </Pressable>
        {enabledCategories.map((kind) => {
          const count = digest.filter((item) => item.kind === kind).length;
          if (!count) return null;
          const first = digest.findIndex((item) => item.kind === kind);
          return (
            <Pressable key={kind} onPress={() => openStories(first)} style={styles.storyButton}>
              <View style={[styles.storyRing, styles.categoryRing, { borderColor: categoryColors[kind] }, digestDone && styles.storySeen]}>
                <Text style={[styles.categoryGlyph, { color: categoryColors[kind] }]}>{categoryLabels[kind].singular.slice(0, 1)}</Text>
              </View>
              <Text style={styles.storyLabel}>{categoryLabels[kind].short}</Text>
              <Text style={styles.storyDetail}>{count} {count === 1 ? "história" : "histórias"}</Text>
            </Pressable>
          );
        })}
        {loadingToday && <ActivityIndicator color={colors.faint} style={styles.storyLoading} />}
      </ScrollView>
      <ScrollView horizontal contentContainerStyle={styles.categoryRow} showsHorizontalScrollIndicator={false} style={styles.categoryScroll}>
        {[
          ["all", "Para você"],
          ...enabledCategories.map((kind) => [kind, categoryLabels[kind].short]),
        ].map(([kind, label]) => (
          <Pressable key={kind} onPress={() => selectCategory(kind as FeedKey)} style={styles.categoryTab}>
            <Text style={[styles.categoryText, category === kind && styles.categoryTextActive]}>
              {label}
            </Text>
            {category === kind && <View style={styles.categoryUnderline} />}
          </Pressable>
        ))}
      </ScrollView>
      {topicFilter && (
        <View style={styles.filterNotice}>
          <Text numberOfLines={1} style={styles.filterText}>Tema: {labelOf(catalog, topicFilter)}</Text>
          <Pressable accessibilityLabel="Limpar filtro de tema" onPress={clearTopic} style={styles.clearFilter}>
            <Text style={styles.clearText}>×</Text>
          </Pressable>
        </View>
      )}
      <View
        onLayout={(event) => setContainerHeight(event.nativeEvent.layout.height)}
        style={styles.feedContainer}
      >
        {sourceFeed.error && shown.length === 0 ? (
          <View style={styles.emptyState}>
            <Text style={styles.emptyTitle}>Não foi possível carregar seu feed.</Text>
            <Pressable onPress={() => void loadMore(category, true)} style={styles.retryButton}>
              <Text style={styles.retryText}>Tentar novamente</Text>
            </Pressable>
          </View>
        ) : shown.length === 0 && (sourceFeed.loading || loadingToday) ? (
          <ActivityIndicator color={colors.text} style={styles.centered} />
        ) : shown.length === 0 ? (
          <View style={styles.emptyState}>
            <Text style={styles.emptyTitle}>{topicFilter ? "Nada com esse tema por enquanto." : "Ainda não há itens por aqui."}</Text>
            {topicFilter && <Pressable onPress={clearTopic}><Text style={styles.retryText}>Limpar filtro</Text></Pressable>}
          </View>
        ) : (
          <FlatList
            data={shown}
            decelerationRate="fast"
            disableIntervalMomentum
            getItemLayout={(_data, index) => ({ length: cardHeight, offset: cardHeight * index, index })}
            initialNumToRender={2}
            keyExtractor={(item) => String(item.item_id)}
            onEndReached={() => {
              if (!sourceFeed.done && !sourceFeed.loading) void loadMore(category);
            }}
            onEndReachedThreshold={0.55}
            onViewableItemsChanged={onViewableItemsChanged}
            pagingEnabled
            refreshControl={<RefreshControl onRefresh={() => void refresh()} refreshing={refreshing} tintColor={colors.text} />}
            renderItem={({ item, index }) => (
              <FeedCard
                active={index === activeIndex}
                height={cardHeight}
                item={item}
                onPlayerOpenChange={(open) => setPlayerItemId(open ? item.item_id : null)}
                playerOpen={playerItemId === item.item_id}
                onRate={(value) => void rate(item, value)}
                onRevealed={() => playCue("reveal")}
                onRead={openReader}
                onShare={setShareItem}
                onSource={openOriginalForItem}
                rating={Object.prototype.hasOwnProperty.call(ratings, item.item_id) ? ratings[item.item_id] : item.rating ?? null}
                socialBadge={socialBadges[item.item_id]}
              />
            )}
            scrollEventThrottle={16}
            showsVerticalScrollIndicator={false}
            snapToAlignment="start"
            snapToInterval={cardHeight}
            style={styles.list}
            viewabilityConfig={VIEWABILITY_CONFIG}
            windowSize={3}
          />
        )}
      </View>
      {storyOpen ? (
        <StoriesViewer
          initialIndex={storyStart}
          items={digest}
          onClose={() => setStoryOpen(false)}
          onRead={openReader}
          onShare={setShareItem}
          onSource={openOriginalForItem}
          onStreakUpdate={(nextStreak) => {
            if (streak?.next_milestone != null && (nextStreak?.current ?? 0) >= streak.next_milestone) {
              setStreakOpen(true);
              playCue("milestone");
            }
            setStreak(nextStreak);
            setDigestDone(true);
          }}
          pauseForReading={!!readingItem || !!shareItem}
          userId={userId}
        >
          <ReadingSheet
            item={readingItem}
            onClose={() => setReadingItem(null)}
            onOpenOriginal={openOriginalForItem}
            userId={userId ?? ""}
            visible={!!readingItem}
          />
          <ShareSheet item={shareItem} onClose={() => setShareItem(null)} userId={userId ?? ""} visible={!!shareItem} />
        </StoriesViewer>
      ) : null}
      {!storyOpen ? (
        <>
          <ReadingSheet
            item={readingItem}
            onClose={() => setReadingItem(null)}
            onOpenOriginal={openOriginalForItem}
            userId={userId ?? ""}
            visible={!!readingItem}
          />
          <ShareSheet item={shareItem} onClose={() => setShareItem(null)} userId={userId ?? ""} visible={!!shareItem} />
        </>
      ) : null}
      <Modal animationType={reduceMotion ? "none" : "fade"} onRequestClose={() => setStreakOpen(false)} transparent visible={streakOpen}>
        <View style={styles.modalBackdrop}>
          <View style={styles.streakModal}>
            <View style={styles.modalFlame}><Icon color={colors.news} name="flame" size={38} /></View>
            <Text style={styles.modalTitle}>{streak?.current ?? 0} dias de curiosidade</Text>
            <Text style={styles.modalCopy}>Sua sequência cresce quando você conclui as histórias ou lê cinco itens em um dia.</Text>
            <View style={styles.statsRow}>
              <View style={styles.stat}><Text style={styles.statValue}>{streak?.best ?? 0}</Text><Text style={styles.statLabel}>recorde</Text></View>
              <View style={styles.stat}><Text style={styles.statValue}>{streak?.freezes ?? 0}</Text><Text style={styles.statLabel}>proteções</Text></View>
              <View style={styles.stat}><Text style={styles.statValue}>{streak?.next_milestone ?? "—"}</Text><Text style={styles.statLabel}>próximo marco</Text></View>
            </View>
            <Pressable onPress={() => setStreakOpen(false)} style={styles.modalButton}>
              <Text style={styles.modalButtonText}>Continuar</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { backgroundColor: colors.ink, flex: 1 },
  topbar: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 18, paddingTop: 4, paddingBottom: 5 },
  wordmark: { color: colors.text, fontFamily: "Fraunces_600SemiBold", fontSize: 27, letterSpacing: -1 },
  streakPill: { alignItems: "center", backgroundColor: colors.raised, borderColor: colors.line, borderRadius: 18, borderWidth: 1, flexDirection: "row", gap: 6, minHeight: 34, paddingHorizontal: 10 },
  streakNumber: { color: colors.text, fontFamily: "Inter_600SemiBold", fontSize: 13 },
  streakProtections: { color: colors.faint, fontFamily: "Inter_500Medium", fontSize: 10 },
  storyScroll: { flexGrow: 0, flexShrink: 0, height: 82 },
  storyRow: { alignItems: "flex-start", gap: 15, paddingHorizontal: 17, paddingBottom: 8, paddingTop: 2 },
  storyButton: { alignItems: "center", minWidth: 58 },
  storyRing: { alignItems: "center", borderColor: colors.paper, borderRadius: 26, borderWidth: 2, height: 48, justifyContent: "center", width: 48 },
  categoryRing: { backgroundColor: colors.raised },
  storySeen: { borderColor: colors.faint, opacity: 0.68 },
  todayGlyph: { color: colors.text, fontSize: 21 },
  categoryGlyph: { fontFamily: "Fraunces_600SemiBold", fontSize: 20 },
  storyLabel: { color: colors.text, fontFamily: "Inter_600SemiBold", fontSize: 10, marginTop: 4 },
  storyDetail: { color: colors.faint, fontFamily: "Inter_400Regular", fontSize: 9, marginTop: 1 },
  storyLoading: { marginHorizontal: 12, marginTop: 15 },
  categoryScroll: { flexGrow: 0, flexShrink: 0, height: 42 },
  categoryRow: { alignItems: "center", gap: 20, paddingHorizontal: 18 },
  categoryTab: { alignItems: "center", justifyContent: "center", minHeight: 38, position: "relative" },
  categoryText: { color: colors.faint, fontFamily: "Inter_600SemiBold", fontSize: 12 },
  categoryTextActive: { color: colors.text },
  categoryUnderline: { backgroundColor: colors.text, borderRadius: 2, bottom: 0, height: 2, left: 0, position: "absolute", right: 0 },
  filterNotice: { alignItems: "center", backgroundColor: colors.raised, borderRadius: 12, flexDirection: "row", justifyContent: "space-between", marginHorizontal: 14, marginVertical: 5, paddingHorizontal: 12, paddingVertical: 5 },
  filterText: { color: colors.muted, flex: 1, fontFamily: "Inter_500Medium", fontSize: 11 },
  clearFilter: { alignItems: "center", height: 26, justifyContent: "center", width: 28 },
  clearText: { color: colors.text, fontFamily: "Inter_400Regular", fontSize: 22, lineHeight: 24 },
  feedContainer: { flex: 1, overflow: "hidden" },
  list: { flex: 1 },
  centered: { flex: 1 },
  emptyState: { alignItems: "center", flex: 1, gap: 16, justifyContent: "center", padding: 28 },
  emptyTitle: { color: colors.muted, fontFamily: "Inter_500Medium", fontSize: 15, lineHeight: 22, textAlign: "center" },
  retryButton: { backgroundColor: colors.text, borderRadius: 18, paddingHorizontal: 17, paddingVertical: 10 },
  retryText: { color: colors.ink, fontFamily: "Inter_600SemiBold", fontSize: 13 },
  modalBackdrop: { alignItems: "center", backgroundColor: "rgba(0,0,0,0.68)", flex: 1, justifyContent: "center", padding: 24 },
  streakModal: { alignItems: "center", backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 24, borderWidth: 1, maxWidth: 400, padding: 24, width: "100%" },
  modalFlame: { marginBottom: 8 },
  modalTitle: { color: colors.text, fontFamily: "Fraunces_600SemiBold", fontSize: 25, textAlign: "center" },
  modalCopy: { color: colors.muted, fontFamily: "Inter_400Regular", fontSize: 14, lineHeight: 20, marginTop: 10, textAlign: "center" },
  statsRow: { flexDirection: "row", justifyContent: "space-around", marginVertical: 22, width: "100%" },
  stat: { alignItems: "center", gap: 5 },
  statValue: { color: colors.text, fontFamily: "Inter_600SemiBold", fontSize: 20 },
  statLabel: { color: colors.faint, fontFamily: "Inter_400Regular", fontSize: 10 },
  modalButton: { alignItems: "center", backgroundColor: colors.text, borderRadius: 18, minHeight: 46, justifyContent: "center", width: "100%" },
  modalButtonText: { color: colors.ink, fontFamily: "Inter_600SemiBold", fontSize: 14 },
});
