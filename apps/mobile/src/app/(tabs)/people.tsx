import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { Image } from "expo-image";
import {
  follow,
  inbox,
  markSeen,
  myNetwork,
  removeReceived,
  searchPeople,
  suggestPeople,
  unfollow,
  unread,
  type Person,
  type Received,
} from "@digall/core";
import { router } from "expo-router";
import { Page } from "@/components/ui";
import { useAuth } from "@/providers/AuthProvider";
import { supabase } from "@/lib/supabase";
import { colors } from "@/theme";

type PeopleTab = "suggested" | "following" | "followers" | "inbox";

export default function PeopleScreen() {
  const { userId } = useAuth();
  const [tab, setTab] = useState<PeopleTab>("suggested");
  const [query, setQuery] = useState("");
  const [people, setPeople] = useState<Person[]>([]);
  const [received, setReceived] = useState<Received[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [completedRequest, setCompletedRequest] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const requestKey = `${userId ?? ""}:${tab}:${query.trim()}`;
  const loading = !!userId && completedRequest !== requestKey;

  useEffect(() => {
    let active = true;
    if (!userId) return;
    if (tab === "inbox") {
      Promise.all([inbox(supabase), unread(supabase)]).then(([rows, count]) => {
        if (!active) return;
        setReceived(rows);
        setUnreadCount(count.shares);
        void markSeen(supabase);
        setCompletedRequest(requestKey);
      }).catch(() => {
        if (active) setCompletedRequest(requestKey);
      });
    } else {
      const load = query.trim().length >= 2
        ? searchPeople(supabase, query.trim())
        : tab === "following" || tab === "followers"
          ? myNetwork(supabase, tab)
          : suggestPeople(supabase, 30);
      load.then((rows) => {
        if (active) setPeople(rows);
      }).catch(() => {
        if (active) setPeople([]);
      }).finally(() => {
        if (active) setCompletedRequest(requestKey);
      });
    }
    return () => {
      active = false;
    };
  }, [query, requestKey, tab, userId]);

  async function toggleFollow(person: Person) {
    if (!userId) return;
    setBusyId(person.id);
    try {
      if (person.i_follow) await unfollow(supabase, userId, person.id);
      else await follow(supabase, userId, person.id);
      setPeople((current) => current.map((row) => row.id === person.id ? { ...row, i_follow: !person.i_follow } : row));
    } catch {
      return;
    } finally {
      setBusyId(null);
    }
  }

  async function dismissReceived(share: Received) {
    await removeReceived(supabase, share.share_id);
    setReceived((current) => current.filter((row) => row.share_id !== share.share_id));
  }

  return (
    <Page title="Pessoas">
      <View style={styles.tabs}>
        {([
          ["suggested", "Descobrir"],
          ["following", "Seguindo"],
          ["followers", "Seguidores"],
          ["inbox", `Recebidos${unreadCount ? ` · ${unreadCount}` : ""}`],
        ] as [PeopleTab, string][]).map(([value, label]) => (
          <Pressable key={value} onPress={() => setTab(value)} style={[styles.tab, tab === value && styles.tabActive]}>
            <Text style={[styles.tabText, tab === value && styles.tabTextActive]}>{label}</Text>
          </Pressable>
        ))}
      </View>
      {tab !== "inbox" && (
        <TextInput
          autoCapitalize="none"
          onChangeText={setQuery}
          placeholder="Buscar pessoas"
          placeholderTextColor={colors.faint}
          style={styles.search}
          value={query}
        />
      )}
      {loading ? <Text style={styles.hint}>Carregando…</Text> : null}
      {!loading && tab !== "inbox" && people.length === 0 ? <Text style={styles.hint}>Ainda não há pessoas para mostrar.</Text> : null}
      {tab !== "inbox" && people.map((person) => (
        <View key={person.id} style={styles.personRow}>
          {person.avatar_url ? (
            <Image cachePolicy="memory-disk" source={{ uri: person.avatar_url }} style={styles.avatar} />
          ) : (
            <View style={styles.avatarFallback}><Text style={styles.avatarText}>{person.handle.slice(0, 1).toUpperCase()}</Text></View>
          )}
          <Pressable onPress={() => router.push({ pathname: "/user", params: { handle: person.handle } })} style={styles.personCopy}>
            <Text numberOfLines={1} style={styles.name}>{person.display_name || `@${person.handle}`}</Text>
            <Text style={styles.handle}>@{person.handle}</Text>
          </Pressable>
          <Pressable disabled={busyId === person.id} onPress={() => void toggleFollow(person)} style={[styles.follow, person.i_follow && styles.following]}>
            <Text style={[styles.followText, person.i_follow && styles.followingText]}>{person.i_follow ? "Seguindo" : "Seguir"}</Text>
          </Pressable>
        </View>
      ))}
      {tab === "inbox" && !loading && received.length === 0 ? <Text style={styles.hint}>Seus digs recebidos aparecem aqui.</Text> : null}
      {tab === "inbox" && received.map((share) => (
        <Pressable
          key={share.share_id}
          onPress={() => router.push({ pathname: "/item", params: { id: String(share.item_id) } })}
          style={styles.received}
        >
          <Text style={styles.receivedBy}>@{share.sender_handle} enviou um dig</Text>
          <Text numberOfLines={2} style={styles.receivedTitle}>{share.title}</Text>
          {share.note ? <Text style={styles.note}>“{share.note}”</Text> : null}
          <View style={styles.receivedActions}>
            <Text style={styles.open}>Abrir história ↗</Text>
            <Pressable onPress={(event) => { event.stopPropagation(); void dismissReceived(share); }}><Text style={styles.dismiss}>Remover</Text></Pressable>
          </View>
        </Pressable>
      ))}
    </Page>
  );
}

const styles = StyleSheet.create({
  tabs: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  tab: { backgroundColor: colors.raised, borderColor: colors.line, borderRadius: 16, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 9 },
  tabActive: { backgroundColor: colors.text, borderColor: colors.text },
  tabText: { color: colors.muted, fontFamily: "Inter_600SemiBold", fontSize: 10 },
  tabTextActive: { color: colors.ink },
  search: { backgroundColor: colors.raised, borderColor: colors.line, borderRadius: 12, borderWidth: 1, color: colors.text, fontFamily: "Inter_400Regular", fontSize: 14, minHeight: 48, paddingHorizontal: 14 },
  hint: { color: colors.faint, fontFamily: "Inter_400Regular", fontSize: 13, lineHeight: 20 },
  personRow: { alignItems: "center", borderBottomColor: colors.line, borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: "row", gap: 12, minHeight: 72, paddingVertical: 10 },
  avatar: { borderRadius: 24, height: 46, width: 46 },
  avatarFallback: { alignItems: "center", backgroundColor: colors.raised, borderRadius: 24, height: 46, justifyContent: "center", width: 46 },
  avatarText: { color: colors.text, fontFamily: "Inter_600SemiBold", fontSize: 16 },
  personCopy: { flex: 1, gap: 3 },
  name: { color: colors.text, fontFamily: "Inter_600SemiBold", fontSize: 13 },
  handle: { color: colors.faint, fontFamily: "Inter_400Regular", fontSize: 11 },
  follow: { backgroundColor: colors.text, borderRadius: 15, minWidth: 82, paddingHorizontal: 12, paddingVertical: 9 },
  following: { backgroundColor: colors.raised, borderColor: colors.line, borderWidth: 1 },
  followText: { color: colors.ink, fontFamily: "Inter_600SemiBold", fontSize: 11, textAlign: "center" },
  followingText: { color: colors.text },
  received: { backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 15, borderWidth: 1, gap: 7, marginBottom: 9, padding: 14 },
  receivedBy: { color: colors.paper, fontFamily: "Inter_600SemiBold", fontSize: 11 },
  receivedTitle: { color: colors.text, fontFamily: "Fraunces_500Medium", fontSize: 18, lineHeight: 23 },
  note: { color: colors.muted, fontFamily: "Inter_400Regular", fontSize: 12, lineHeight: 18 },
  receivedActions: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", marginTop: 3 },
  open: { color: colors.text, fontFamily: "Inter_600SemiBold", fontSize: 11 },
  dismiss: { color: colors.faint, fontFamily: "Inter_500Medium", fontSize: 11, padding: 8 },
});
