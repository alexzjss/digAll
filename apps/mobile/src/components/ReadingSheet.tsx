import { useEffect, useState } from "react";
import { Image } from "expo-image";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useReducedMotion } from "react-native-reanimated";
import { myPin, pin, unpin, type FeedItem } from "@digall/core";
import { colors, categoryColors, categoryLabels } from "@/theme";
import { supabase } from "@/lib/supabase";
import { ActionButton } from "./ui";

export function ReadingSheet({
  item,
  userId,
  visible,
  onClose,
  onOpenOriginal,
}: {
  item: FeedItem | null;
  userId: string;
  visible: boolean;
  onClose: () => void;
  onOpenOriginal: (item: FeedItem) => void;
}) {
  const [saveState, setSaveState] = useState<{ itemId: number | null; saved: boolean; error: boolean }>({
    itemId: null,
    saved: false,
    error: false,
  });
  const [busy, setBusy] = useState(false);
  const reduceMotion = useReducedMotion();
  const itemId = item?.item_id;
  const saveReady = itemId != null && saveState.itemId === itemId && !saveState.error;
  const saved = itemId != null && saveState.itemId === itemId && saveState.saved;
  const saveError = itemId != null && saveState.itemId === itemId && saveState.error;

  useEffect(() => {
    let active = true;
    if (!visible || itemId == null) return;
    myPin(supabase, userId, itemId)
      .then((result) => {
        if (active) setSaveState({ itemId, saved: !!result, error: false });
      })
      .catch(() => {
        if (active) setSaveState({ itemId, saved: false, error: true });
      });
    return () => {
      active = false;
    };
  }, [itemId, userId, visible]);

  if (!item) return null;
  const accent = categoryColors[item.kind];

  async function toggleSave() {
    if (!item || !saveReady) return;
    setBusy(true);
    try {
      if (saved) await unpin(supabase, userId, item.item_id);
      else await pin(supabase, userId, item.item_id, "");
      setSaveState({ itemId: item.item_id, saved: !saved, error: false });
    } catch {
      setSaveState({ itemId: item.item_id, saved, error: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal animationType={reduceMotion ? "none" : "slide"} onRequestClose={onClose} transparent visible={visible}>
      <View style={styles.backdrop}>
        <Pressable accessibilityLabel="Fechar leitura" onPress={onClose} style={styles.dismissArea} />
        <SafeAreaView edges={["bottom"]} style={styles.sheet}>
          <View style={styles.handle} />
          <View style={styles.header}>
            <Text style={[styles.kind, { color: accent }]}>{categoryLabels[item.kind].singular.toUpperCase()}</Text>
            <Pressable accessibilityLabel="Fechar" onPress={onClose} style={styles.closeButton}>
              <Text style={styles.closeText}>×</Text>
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
            {item.image_url ? (
              <Image cachePolicy="memory-disk" contentFit="cover" source={{ uri: item.image_url }} style={styles.image} />
            ) : (
              <View style={[styles.cover, { backgroundColor: `${accent}22` }]}>
                <Text style={[styles.coverLabel, { color: accent }]}>{categoryLabels[item.kind].singular}</Text>
              </View>
            )}
            <Text style={styles.title}>{item.title}</Text>
            <Text style={styles.source}>{item.source}{item.author ? ` · ${item.author}` : ""}</Text>
            {item.summary ? <Text style={styles.summary}>{item.summary}</Text> : null}
            {item.reason ? <Text style={styles.reason}>{item.reason}</Text> : null}
            <View style={styles.actions}>
              <ActionButton disabled={busy || !saveReady} label={saved ? "Salvo" : "Salvar"} onPress={() => void toggleSave()} secondary={!saved} />
              <ActionButton label="Abrir original" onPress={() => onOpenOriginal(item)} />
            </View>
            {saveError ? <Text style={styles.saveError}>Não foi possível atualizar seus itens salvos.</Text> : null}
          </ScrollView>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { backgroundColor: "rgba(0,0,0,0.62)", flex: 1, justifyContent: "flex-end" },
  dismissArea: { flex: 1 },
  sheet: { backgroundColor: colors.surface, borderColor: colors.line, borderTopLeftRadius: 24, borderTopRightRadius: 24, borderWidth: 1, maxHeight: "87%", minHeight: "56%", overflow: "hidden" },
  handle: { alignSelf: "center", backgroundColor: "rgba(255,255,255,0.3)", borderRadius: 3, height: 4, marginTop: 9, width: 42 },
  header: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 20, paddingTop: 10 },
  kind: { fontFamily: "Inter_600SemiBold", fontSize: 11, letterSpacing: 1.4 },
  closeButton: { alignItems: "center", borderColor: colors.line, borderRadius: 20, borderWidth: 1, height: 40, justifyContent: "center", width: 40 },
  closeText: { color: colors.text, fontFamily: "Inter_400Regular", fontSize: 25, lineHeight: 28, marginTop: -2 },
  content: { gap: 12, paddingBottom: 28, paddingHorizontal: 20, paddingTop: 8 },
  image: { borderRadius: 14, height: 190, width: "100%" },
  cover: { alignItems: "center", borderRadius: 14, height: 115, justifyContent: "center" },
  coverLabel: { fontFamily: "Inter_600SemiBold", fontSize: 12, letterSpacing: 1 },
  title: { color: colors.text, fontFamily: "Fraunces_600SemiBold", fontSize: 28, lineHeight: 34 },
  source: { color: colors.muted, fontFamily: "Inter_500Medium", fontSize: 12 },
  summary: { color: "rgba(255,255,255,0.88)", fontFamily: "Inter_400Regular", fontSize: 15, lineHeight: 23 },
  reason: { color: colors.faint, fontFamily: "Inter_400Regular", fontSize: 12, lineHeight: 18 },
  actions: { flexDirection: "row", gap: 10, marginTop: 8 },
  saveError: { color: colors.news, fontFamily: "Inter_400Regular", fontSize: 12 },
});
