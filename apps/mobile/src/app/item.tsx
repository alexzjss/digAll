import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { ReadingSheet } from "@/components/ReadingSheet";
import { useAuth } from "@/providers/AuthProvider";
import { openOriginal, trackEvent } from "@/lib/events";
import { supabase } from "@/lib/supabase";
import { colors } from "@/theme";
import type { FeedItem } from "@digall/core";

export default function ItemScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { userId, loading } = useAuth();
  const [item, setItem] = useState<FeedItem | null>(null);
  const [failedItemId, setFailedItemId] = useState<number | null>(null);
  const tracked = useRef(false);
  const itemId = Number(id);
  const validItemId = Number.isSafeInteger(itemId) && itemId > 0;

  useEffect(() => {
    if (loading || !userId || !validItemId) return;
    let active = true;
    Promise.resolve(
      supabase
        .from("items")
        .select("id, url, source, kind, title, summary, author, published_at, image_url")
        .eq("id", itemId)
        .maybeSingle(),
    )
      .then(({ data }) => {
        if (!active) return;
        if (!data) {
          setFailedItemId(itemId);
          return;
        }
        const row = { ...data, item_id: Number(data.id), rating: null } as FeedItem;
        setItem(row);
        if (!tracked.current) trackEvent(userId, row.item_id, "expand");
        tracked.current = true;
      })
      .catch(() => {
        if (active) setFailedItemId(itemId);
      });
    return () => {
      active = false;
    };
  }, [id, itemId, loading, userId, validItemId]);

  if (loading) return <View style={styles.message}><ActivityIndicator color={colors.text} /></View>;
  if (!userId) return <View style={styles.message}><Text style={styles.copy}>Entre na sua conta para abrir essa história.</Text></View>;
  if (!validItemId || failedItemId === itemId) {
    return <View style={styles.message}><Text style={styles.copy}>Não foi possível abrir essa história.</Text></View>;
  }
  if (!item || item.item_id !== itemId) {
    return <View style={styles.message}><ActivityIndicator color={colors.text} /></View>;
  }
  return (
    <ReadingSheet
      item={item}
      onClose={() => router.back()}
      onOpenOriginal={(selected) => void openOriginal(userId, selected)}
      userId={userId}
      visible
    />
  );
}

const styles = StyleSheet.create({
  message: { alignItems: "center", backgroundColor: colors.ink, flex: 1, justifyContent: "center", padding: 24 },
  copy: { color: colors.muted, fontFamily: "Inter_400Regular", fontSize: 14, textAlign: "center" },
});
