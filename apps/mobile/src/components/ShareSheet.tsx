import { useEffect, useMemo, useState } from "react";
import { Modal, Pressable, Share, StyleSheet, Text, TextInput, View, FlatList } from "react-native";
import { Image } from "expo-image";
import { useReducedMotion } from "react-native-reanimated";
import { searchPeople, sendTo, suggestPeople, type FeedItem, type Person } from "@digall/core";
import { colors } from "@/theme";
import { supabase } from "@/lib/supabase";
import { ActionButton } from "./ui";

export function ShareSheet({
  item,
  userId,
  visible,
  onClose,
}: {
  item: FeedItem | null;
  userId: string;
  visible: boolean;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [note, setNote] = useState("");
  const [people, setPeople] = useState<Person[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const reduceMotion = useReducedMotion();
  const selectedPeople = useMemo(() => new Set(selected), [selected]);

  useEffect(() => {
    setSelected([]);
    setNote("");
    setQuery("");
    setMessage("");
  }, [item?.item_id, visible]);

  useEffect(() => {
    if (!visible) return;
    let active = true;
    const timer = setTimeout(() => {
      const load = query.trim().length >= 2 ? searchPeople(supabase, query.trim()) : suggestPeople(supabase, 24);
      load.then((results) => {
        if (active) setPeople(results);
      }).catch(() => {
        if (active) setPeople([]);
      });
    }, 180);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, visible]);

  async function send() {
    if (!item) return;
    if (!selected.length) {
      await Share.share({ message: `${item.title}\n${item.url}` });
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const count = await sendTo(supabase, userId, selected, item.item_id, note);
      setMessage(count > 0 ? "Enviado." : "Essas pessoas já receberam este dig.");
      setSelected([]);
      setNote("");
    } catch {
      setMessage("Não foi possível enviar agora. Tente novamente.");
    } finally {
      setBusy(false);
    }
  }

  function toggle(id: string) {
    setSelected((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id]);
  }

  return (
    <Modal animationType={reduceMotion ? "none" : "slide"} onRequestClose={onClose} transparent visible={visible}>
      <View style={styles.backdrop}>
        <Pressable accessibilityLabel="Fechar envio" onPress={onClose} style={styles.dismiss} />
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View>
              <Text style={styles.title}>Enviar um dig</Text>
              <Text numberOfLines={1} style={styles.subtitle}>{item?.title ?? ""}</Text>
            </View>
            <Pressable accessibilityLabel="Fechar" onPress={onClose} style={styles.close}>
              <Text style={styles.closeText}>×</Text>
            </Pressable>
          </View>
          <TextInput
            autoCapitalize="none"
            onChangeText={setQuery}
            placeholder="Buscar pessoas"
            placeholderTextColor={colors.faint}
            style={styles.input}
            value={query}
          />
          <FlatList
            data={people}
            keyExtractor={(person) => person.id}
            keyboardShouldPersistTaps="handled"
            ListEmptyComponent={<Text style={styles.empty}>Nenhuma pessoa encontrada.</Text>}
            renderItem={({ item: person }) => (
              <Pressable onPress={() => toggle(person.id)} style={styles.person}>
                {person.avatar_url ? (
                  <Image cachePolicy="memory-disk" source={{ uri: person.avatar_url }} style={styles.avatar} />
                ) : (
                  <View style={styles.avatarFallback}><Text style={styles.avatarText}>{person.handle.slice(0, 1).toUpperCase()}</Text></View>
                )}
                <View style={styles.personCopy}>
                  <Text style={styles.personName}>{person.display_name || `@${person.handle}`}</Text>
                  <Text style={styles.handle}>@{person.handle}</Text>
                </View>
                <View style={[styles.check, selectedPeople.has(person.id) && styles.checked]}>
                  {selectedPeople.has(person.id) && <Text style={styles.checkText}>✓</Text>}
                </View>
              </Pressable>
            )}
            style={styles.list}
          />
          {selected.length > 0 && (
            <TextInput
              maxLength={280}
              onChangeText={setNote}
              placeholder="Adicionar uma nota (opcional)"
              placeholderTextColor={colors.faint}
              style={[styles.input, styles.note]}
              value={note}
            />
          )}
          {message ? <Text style={styles.message}>{message}</Text> : null}
          <View style={styles.footer}>
            <ActionButton label={selected.length ? `Enviar para ${selected.length}` : "Compartilhar link"} onPress={() => void send()} disabled={busy} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { backgroundColor: "rgba(0,0,0,0.68)", flex: 1, justifyContent: "flex-end" },
  dismiss: { flex: 1 },
  sheet: { backgroundColor: colors.surface, borderColor: colors.line, borderTopLeftRadius: 24, borderTopRightRadius: 24, borderWidth: 1, maxHeight: "84%", minHeight: "58%", paddingBottom: 22, paddingHorizontal: 18, paddingTop: 14 },
  header: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", marginBottom: 14 },
  title: { color: colors.text, fontFamily: "Fraunces_600SemiBold", fontSize: 24 },
  subtitle: { color: colors.muted, fontFamily: "Inter_400Regular", fontSize: 12, marginTop: 2, maxWidth: 260 },
  close: { alignItems: "center", borderColor: colors.line, borderRadius: 20, borderWidth: 1, height: 40, justifyContent: "center", width: 40 },
  closeText: { color: colors.text, fontFamily: "Inter_400Regular", fontSize: 25, lineHeight: 28, marginTop: -2 },
  input: { backgroundColor: colors.raised, borderColor: colors.line, borderRadius: 12, borderWidth: 1, color: colors.text, fontFamily: "Inter_400Regular", fontSize: 14, minHeight: 48, paddingHorizontal: 14 },
  note: { marginTop: 8 },
  list: { flexGrow: 0, marginTop: 8 },
  person: { alignItems: "center", borderBottomColor: colors.line, borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: "row", gap: 12, minHeight: 62 },
  avatar: { borderRadius: 22, height: 42, width: 42 },
  avatarFallback: { alignItems: "center", backgroundColor: colors.raised, borderRadius: 22, height: 42, justifyContent: "center", width: 42 },
  avatarText: { color: colors.text, fontFamily: "Inter_600SemiBold", fontSize: 15 },
  personCopy: { flex: 1, gap: 2 },
  personName: { color: colors.text, fontFamily: "Inter_600SemiBold", fontSize: 14 },
  handle: { color: colors.faint, fontFamily: "Inter_400Regular", fontSize: 12 },
  check: { alignItems: "center", borderColor: colors.faint, borderRadius: 11, borderWidth: 1, height: 22, justifyContent: "center", width: 22 },
  checked: { backgroundColor: colors.text, borderColor: colors.text },
  checkText: { color: colors.ink, fontFamily: "Inter_600SemiBold", fontSize: 13 },
  empty: { color: colors.faint, fontFamily: "Inter_400Regular", paddingVertical: 24, textAlign: "center" },
  message: { color: colors.muted, fontFamily: "Inter_500Medium", fontSize: 13, marginTop: 8 },
  footer: { marginTop: 12 },
});
