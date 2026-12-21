import { useCallback, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { Image } from "expo-image";
import { Page } from "@/components/ui";
import { Icon } from "@/components/Icon";
import { ReadingSheet } from "@/components/ReadingSheet";
import { ShareSheet } from "@/components/ShareSheet";
import { saveRating, type FeedItem } from "@digall/core";
import { useAuth } from "@/providers/AuthProvider";
import { openOriginal, trackEvent } from "@/lib/events";
import { supabase } from "@/lib/supabase";
import { colors, categoryColors } from "@/theme";

export default function LikedScreen() {
  const { userId } = useAuth();
  const [items, setItems] = useState<FeedItem[]>([]);
  const [selected, setSelected] = useState<FeedItem | null>(null);
  const [sharing, setSharing] = useState<FeedItem | null>(null);
  const [loading, setLoading] = useState(true);

  useFocusEffect(
    useCallback(() => {
      if (!userId) {
        setLoading(false);
        return;
      }
      let active = true;
      setLoading(true);
      Promise.resolve(
        supabase
          .from("liked_view")
          .select("item_id, url, source, kind, title, summary, author, published_at, image_url, liked_at")
          .eq("user_id", userId)
          .order("liked_at", { ascending: false })
          .limit(100),
      )
        .then(({ data }) => {
          if (active) setItems((data ?? []).map((item) => ({ ...item, rating: 1 })) as FeedItem[]);
        })
        .finally(() => {
          if (active) setLoading(false);
        });
      return () => {
        active = false;
      };
    }, [userId]),
  );

  async function unlike(item: FeedItem) {
    if (!userId) return;
    const saved = await saveRating(supabase, userId, item, null);
    if (saved) setItems((current) => current.filter((candidate) => candidate.item_id !== item.item_id));
  }

  return (
    <Page title="Curtidos">
      {loading ? <Text style={styles.muted}>Carregando seus itens…</Text> : null}
      {!loading && items.length === 0 ? (
        <View style={styles.empty}>
          <Icon color={colors.news} filled name="heart" size={36} />
          <Text style={styles.emptyTitle}>Seus próximos favoritos começam aqui.</Text>
          <Text style={styles.muted}>Toque em Gostei no feed para guardar uma descoberta.</Text>
        </View>
      ) : null}
      {items.map((item) => (
        <View key={item.item_id} style={styles.card}>
          <Pressable
            onPress={() => {
              if (userId) trackEvent(userId, item.item_id, "expand");
              setSelected(item);
            }}
            style={styles.row}
          >
            {item.image_url ? (
              <Image cachePolicy="memory-disk" contentFit="cover" source={{ uri: item.image_url }} style={styles.image} />
            ) : (
              <View style={[styles.image, styles.fallback, { backgroundColor: `${categoryColors[item.kind]}22` }]}>
                <Text style={[styles.fallbackText, { color: categoryColors[item.kind] }]}>{item.kind.slice(0, 1).toUpperCase()}</Text>
              </View>
            )}
            <View style={styles.copy}>
              <Text numberOfLines={1} style={[styles.kind, { color: categoryColors[item.kind] }]}>{item.kind.toUpperCase()}</Text>
              <Text numberOfLines={3} style={styles.title}>{item.title}</Text>
              <Text numberOfLines={1} style={styles.source}>{item.source}</Text>
            </View>
          </Pressable>
          <View style={styles.actions}>
            <Pressable accessibilityRole="button" onPress={() => void unlike(item)} style={styles.action}>
              <Icon color={colors.news} filled name="heart" size={14} />
              <Text style={styles.actionText}>Tirar dos curtidos</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => setSharing(item)} style={styles.action}>
              <Icon color={colors.muted} name="send" size={14} />
              <Text style={styles.actionText}>Enviar</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => void openOriginal(userId ?? "", item)} style={styles.action}><Text style={styles.actionText}>Original</Text></Pressable>
          </View>
        </View>
      ))}
      <ReadingSheet item={selected} onClose={() => setSelected(null)} onOpenOriginal={(item) => void openOriginal(userId ?? "", item)} userId={userId ?? ""} visible={!!selected} />
      <ShareSheet item={sharing} onClose={() => setSharing(null)} userId={userId ?? ""} visible={!!sharing} />
    </Page>
  );
}

const styles = StyleSheet.create({
  muted: { color: colors.faint, fontFamily: "Inter_400Regular", fontSize: 13, lineHeight: 20 },
  empty: { alignItems: "center", gap: 12, paddingHorizontal: 20, paddingVertical: 54 },
  emptyTitle: { color: colors.text, fontFamily: "Fraunces_600SemiBold", fontSize: 22, textAlign: "center" },
  card: { backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 16, borderWidth: 1, marginBottom: 12, overflow: "hidden" },
  row: { flexDirection: "row", gap: 12, padding: 12 },
  image: { borderRadius: 10, height: 100, width: 100 },
  fallback: { alignItems: "center", justifyContent: "center" },
  fallbackText: { fontFamily: "Fraunces_600SemiBold", fontSize: 30 },
  copy: { flex: 1, gap: 5, justifyContent: "center" },
  kind: { fontFamily: "Inter_600SemiBold", fontSize: 10, letterSpacing: 1 },
  title: { color: colors.text, fontFamily: "Fraunces_500Medium", fontSize: 17, lineHeight: 22 },
  source: { color: colors.muted, fontFamily: "Inter_400Regular", fontSize: 11 },
  actions: { borderTopColor: colors.line, borderTopWidth: StyleSheet.hairlineWidth, flexDirection: "row", flexWrap: "wrap", paddingHorizontal: 10, paddingVertical: 5 },
  action: { alignItems: "center", flexDirection: "row", gap: 5, minHeight: 42, justifyContent: "center", paddingHorizontal: 9 },
  actionText: { color: colors.muted, fontFamily: "Inter_600SemiBold", fontSize: 11 },
});
