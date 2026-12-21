import { useCallback, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { router, useFocusEffect } from "expo-router";
import {
  ACTIVE_TOPIC_KEY,
  CATEGORIES,
  labelOf,
  loadCatalog,
  type Catalog,
  type Kind,
} from "@digall/core";
import { Page, SectionTitle } from "@/components/ui";
import { useAuth } from "@/providers/AuthProvider";
import { supabase } from "@/lib/supabase";
import { colors, categoryColors, categoryLabels } from "@/theme";

type TrendingTopic = { slug: string; label_pt: string; area: string; trending_at: string | null };
type Story = { id: number; title: string; n_sources: number; last_seen: string; rep_item_id: number; topic: string | null; image_url: string | null };

const ACTIVE_CATEGORY_KEY = "digall.mobile-category";

export default function ExploreScreen() {
  const { userId } = useAuth();
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [interests, setInterests] = useState<string[]>([]);
  const [activeTopic, setActiveTopic] = useState<string | null>(null);
  const [topics, setTopics] = useState<TrendingTopic[]>([]);
  const [stories, setStories] = useState<Story[]>([]);
  const [loading, setLoading] = useState(true);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      setLoading(true);
      if (!userId) {
        setLoading(false);
        return () => {
          active = false;
        };
      }
      const since = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
      Promise.all([
        supabase.from("keywords").select("slug, label_pt, area, trending_at").eq("source", "auto").order("trending_at", { ascending: false }).limit(20),
        supabase.from("stories").select("id, title, n_sources, last_seen, rep_item_id").not("rep_item_id", "is", null).gte("last_seen", since).gte("n_sources", 2).order("last_seen", { ascending: false }).limit(10),
        supabase.from("profiles").select("topics, about_tags, notes_tags").eq("id", userId).maybeSingle(),
        loadCatalog(supabase).catch(() => null),
        AsyncStorage.getItem(ACTIVE_TOPIC_KEY),
      ]).then(async ([topicResult, storyResult, profileResult, keywordCatalog, selected]) => {
        if (!active) return;
        const storyRows = (storyResult.data ?? []) as Omit<Story, "topic" | "image_url">[];
        const ids = storyRows.map((story) => story.rep_item_id);
        const { data: representatives } = ids.length
          ? await supabase.from("items").select("id, topic, image_url").in("id", ids)
          : { data: [] };
        if (!active) return;
        const byId = new Map((representatives ?? []).map((item) => [Number(item.id), item]));
        setStories(storyRows.map((story) => ({
          ...story,
          topic: byId.get(story.rep_item_id)?.topic ?? null,
          image_url: byId.get(story.rep_item_id)?.image_url ?? null,
        })));
        setTopics((topicResult.data ?? []) as TrendingTopic[]);
        setInterests([...new Set([
          ...((profileResult.data?.topics ?? []) as string[]),
          ...((profileResult.data?.about_tags ?? []) as string[]),
          ...((profileResult.data?.notes_tags ?? []) as string[]),
        ])]);
        setCatalog(keywordCatalog);
        setActiveTopic(selected);
        setLoading(false);
      }).catch(() => {
        if (active) setLoading(false);
      });
      return () => {
        active = false;
      };
    }, [userId]),
  );

  async function openTopic(topic: string) {
    await AsyncStorage.setItem(ACTIVE_TOPIC_KEY, topic);
    await AsyncStorage.setItem(ACTIVE_CATEGORY_KEY, "all");
    setActiveTopic(topic);
    router.navigate("/(tabs)");
  }

  async function clearTopic() {
    await AsyncStorage.removeItem(ACTIVE_TOPIC_KEY);
    setActiveTopic(null);
    router.navigate("/(tabs)");
  }

  async function openCategory(kind: Kind) {
    await AsyncStorage.setItem(ACTIVE_CATEGORY_KEY, kind);
    await AsyncStorage.removeItem(ACTIVE_TOPIC_KEY);
    setActiveTopic(null);
    router.navigate("/(tabs)");
  }

  return (
    <Page
      right={
        <Pressable onPress={() => router.push("/algorithm")} style={styles.algorithmButton}>
          <Text style={styles.algorithmText}>Seu algoritmo ↗</Text>
        </Pressable>
      }
      title="Explorar"
    >
      {loading && interests.length === 0 && topics.length === 0 && stories.length === 0 ? (
        <ActivityIndicator color={colors.text} style={styles.loader} />
      ) : null}

      <View style={styles.section}>
        <SectionTitle detail={<Text style={styles.sectionHint}>DO SEU PERFIL</Text>}>Seus temas</SectionTitle>
        {interests.length ? (
          <View style={styles.chips}>
            {interests.map((topic) => (
              <Pressable
                key={topic}
                onPress={() => activeTopic === topic ? void clearTopic() : void openTopic(topic)}
                style={[styles.chip, activeTopic === topic && styles.chipActive]}
              >
                <Text style={[styles.chipText, activeTopic === topic && styles.chipTextActive]}>
                  {labelOf(catalog, topic)}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : (
          <Text style={styles.empty}>Seus temas aparecem aqui conforme você define seus interesses.</Text>
        )}
        {activeTopic && (
          <Pressable onPress={() => void clearTopic()} style={styles.clearTopic}>
            <Text style={styles.clearTopicText}>Limpar filtro de tema</Text>
          </Pressable>
        )}
      </View>

      <View style={styles.section}>
        <SectionTitle detail={<Text style={styles.sectionHint}>AGORA</Text>}>Em alta nas fontes</SectionTitle>
        {topics.length ? (
          <View style={styles.chips}>
            {topics.map((topic) => (
              <Pressable key={topic.slug} onPress={() => void openTopic(topic.label_pt)} style={styles.trendChip}>
                <Text style={styles.trendArrow}>↗</Text>
                <Text style={styles.trendText}>{topic.label_pt}</Text>
              </Pressable>
            ))}
          </View>
        ) : (
          <Text style={styles.empty}>As tendências aparecem quando as fontes publicam novidades.</Text>
        )}
      </View>

      <View style={styles.section}>
        <SectionTitle detail={<Text style={styles.sectionHint}>2 OU MAIS FONTES · 48H</Text>}>Histórias em andamento</SectionTitle>
        {stories.length ? stories.map((story) => (
          <Pressable
            key={story.id}
            onPress={() => router.push({ pathname: "/item", params: { id: String(story.rep_item_id) } })}
            style={styles.storyCard}
          >
            {story.image_url ? (
              <Image cachePolicy="memory-disk" contentFit="cover" source={{ uri: story.image_url }} style={styles.storyImage} />
            ) : (
              <View style={styles.storyFallback}><Text style={styles.storyFallbackText}>dig</Text></View>
            )}
            <View style={styles.storyCopy}>
              <Text style={styles.storyMeta}>{story.n_sources} fontes {story.topic ? `· ${labelOf(catalog, story.topic)}` : ""}</Text>
              <Text numberOfLines={3} style={styles.storyTitle}>{story.title}</Text>
              <Text style={styles.openStory}>Abrir história ↗</Text>
            </View>
          </Pressable>
        )) : <Text style={styles.empty}>Nenhuma história com várias fontes nas últimas 48 horas.</Text>}
      </View>

      <View style={styles.section}>
        <SectionTitle detail={<Text style={styles.sectionHint}>FORMATOS</Text>}>Escolha um caminho</SectionTitle>
        <View style={styles.formats}>
          {CATEGORIES.map((kind) => (
            <Pressable key={kind} onPress={() => void openCategory(kind)} style={[styles.format, { borderColor: `${categoryColors[kind]}66` }]}>
              <Text style={[styles.formatGlyph, { color: categoryColors[kind] }]}>{categoryLabels[kind].singular.slice(0, 1)}</Text>
              <Text style={styles.formatTitle}>{categoryLabels[kind].short}</Text>
              <Text style={styles.formatHint}>Ver no feed →</Text>
            </Pressable>
          ))}
        </View>
      </View>
    </Page>
  );
}

const styles = StyleSheet.create({
  section: { gap: 12 },
  sectionHint: { color: colors.faint, fontFamily: "Inter_600SemiBold", fontSize: 9, letterSpacing: 1 },
  algorithmButton: { backgroundColor: colors.raised, borderColor: colors.line, borderRadius: 16, borderWidth: 1, paddingHorizontal: 11, paddingVertical: 9 },
  algorithmText: { color: colors.text, fontFamily: "Inter_600SemiBold", fontSize: 11 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { backgroundColor: colors.raised, borderColor: colors.line, borderRadius: 18, borderWidth: 1, paddingHorizontal: 13, paddingVertical: 9 },
  chipActive: { backgroundColor: colors.text, borderColor: colors.text },
  chipText: { color: colors.text, fontFamily: "Inter_500Medium", fontSize: 12 },
  chipTextActive: { color: colors.ink },
  clearTopic: { alignSelf: "flex-start", paddingVertical: 4 },
  clearTopicText: { color: colors.muted, fontFamily: "Inter_500Medium", fontSize: 12, textDecorationLine: "underline" },
  trendChip: { alignItems: "center", backgroundColor: "rgba(255,184,0,0.1)", borderColor: "rgba(255,184,0,0.24)", borderRadius: 18, borderWidth: 1, flexDirection: "row", gap: 7, paddingHorizontal: 12, paddingVertical: 9 },
  trendArrow: { color: colors.video, fontFamily: "Inter_600SemiBold", fontSize: 13 },
  trendText: { color: colors.text, fontFamily: "Inter_500Medium", fontSize: 12 },
  storyCard: { backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 16, borderWidth: 1, flexDirection: "row", gap: 12, overflow: "hidden", padding: 10 },
  storyImage: { borderRadius: 10, height: 94, width: 94 },
  storyFallback: { alignItems: "center", backgroundColor: colors.raised, borderRadius: 10, height: 94, justifyContent: "center", width: 94 },
  storyFallbackText: { color: colors.paper, fontFamily: "Fraunces_600SemiBold", fontSize: 23 },
  storyCopy: { flex: 1, gap: 5, justifyContent: "center" },
  storyMeta: { color: colors.paper, fontFamily: "Inter_600SemiBold", fontSize: 10 },
  storyTitle: { color: colors.text, fontFamily: "Fraunces_500Medium", fontSize: 17, lineHeight: 21 },
  openStory: { color: colors.muted, fontFamily: "Inter_600SemiBold", fontSize: 10, marginTop: 1 },
  formats: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  format: { backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1, flexGrow: 1, minHeight: 112, minWidth: "44%", padding: 13 },
  formatGlyph: { fontFamily: "Fraunces_600SemiBold", fontSize: 24 },
  formatTitle: { color: colors.text, fontFamily: "Inter_600SemiBold", fontSize: 13, marginTop: 4 },
  formatHint: { color: colors.faint, fontFamily: "Inter_400Regular", fontSize: 10, marginTop: 4 },
  empty: { color: colors.faint, fontFamily: "Inter_400Regular", fontSize: 13, lineHeight: 19 },
  loader: { marginVertical: 20 },
});
