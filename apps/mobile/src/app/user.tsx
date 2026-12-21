import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { Redirect, router, useLocalSearchParams } from "expo-router";
import { follow, getProfile, personDigs, unfollow, type Dig, type Profile } from "@digall/core";
import { Page } from "@/components/ui";
import { useAuth } from "@/providers/AuthProvider";
import { supabase } from "@/lib/supabase";
import { colors } from "@/theme";

export default function UserProfileScreen() {
  const { handle } = useLocalSearchParams<{ handle: string }>();
  const { userId, loading: authLoading } = useAuth();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [digs, setDigs] = useState<Dig[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    if (authLoading || !userId || !handle) return;
    getProfile(supabase, handle)
      .then(async (nextProfile) => {
        const nextDigs = nextProfile ? await personDigs(supabase, nextProfile.id, "pins") : [];
        if (!active) return;
        setProfile(nextProfile);
        setDigs(nextDigs);
        setLoading(false);
      })
      .catch(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [authLoading, handle, userId]);

  if (authLoading) return <ActivityIndicator color={colors.text} style={styles.loading} />;
  if (!userId) return <Redirect href="/login" />;

  async function toggleFollow() {
    if (!userId || !profile) return;
    setBusy(true);
    try {
      if (profile.is_me) return;
      if (profile.i_follow) await unfollow(supabase, userId, profile.id);
      else await follow(supabase, userId, profile.id);
      setProfile({ ...profile, i_follow: !profile.i_follow });
    } catch {
      return;
    } finally {
      setBusy(false);
    }
  }

  return (
    <Page title={profile?.display_name || (handle ? `@${handle}` : "Pessoa")} right={<Pressable onPress={() => router.back()}><Text style={styles.back}>Voltar</Text></Pressable>}>
      {loading ? <ActivityIndicator color={colors.text} /> : null}
      {!loading && !profile ? <Text style={styles.muted}>Esse perfil não está disponível.</Text> : null}
      {profile ? (
        <>
          <View style={styles.identity}>
            {profile.avatar_url ? <Image cachePolicy="memory-disk" source={{ uri: profile.avatar_url }} style={styles.avatar} /> : <View style={styles.avatarFallback}><Text style={styles.avatarText}>{profile.handle.slice(0, 1).toUpperCase()}</Text></View>}
            <View style={styles.bio}>
              <Text style={styles.handle}>@{profile.handle}</Text>
              <Text style={styles.counts}>{profile.followers} seguidores · {profile.following} seguindo</Text>
            </View>
          </View>
          {!profile.is_me && (
            <Pressable disabled={busy} onPress={() => void toggleFollow()} style={styles.followButton}>
              <Text style={styles.followText}>{profile.i_follow ? "Seguindo" : "Seguir"}</Text>
            </Pressable>
          )}
          <Text style={styles.section}>Digs salvos</Text>
          {digs.length ? digs.map((dig) => (
            <Pressable key={dig.item_id} onPress={() => router.push({ pathname: "/item", params: { id: String(dig.item_id) } })} style={styles.dig}>
              <Text numberOfLines={2} style={styles.digTitle}>{dig.title}</Text>
              <Text style={styles.digSource}>{dig.source}</Text>
            </Pressable>
          )) : <Text style={styles.muted}>Nenhum dig público por enquanto.</Text>}
        </>
      ) : null}
    </Page>
  );
}

const styles = StyleSheet.create({
  back: { color: colors.muted, fontFamily: "Inter_600SemiBold", fontSize: 12 },
  loading: { backgroundColor: colors.ink, flex: 1, justifyContent: "center" },
  muted: { color: colors.faint, fontFamily: "Inter_400Regular", fontSize: 13 },
  identity: { alignItems: "center", backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 16, borderWidth: 1, flexDirection: "row", gap: 14, padding: 15 },
  avatar: { borderRadius: 28, height: 56, width: 56 },
  avatarFallback: { alignItems: "center", backgroundColor: colors.paper, borderRadius: 28, height: 56, justifyContent: "center", width: 56 },
  avatarText: { color: colors.text, fontFamily: "Fraunces_600SemiBold", fontSize: 25 },
  bio: { flex: 1, gap: 5 },
  handle: { color: colors.text, fontFamily: "Inter_600SemiBold", fontSize: 14 },
  counts: { color: colors.faint, fontFamily: "Inter_400Regular", fontSize: 11 },
  followButton: { alignItems: "center", backgroundColor: colors.text, borderRadius: 14, minHeight: 44, justifyContent: "center" },
  followText: { color: colors.ink, fontFamily: "Inter_600SemiBold", fontSize: 13 },
  section: { color: colors.text, fontFamily: "Inter_600SemiBold", fontSize: 14, marginTop: 8 },
  dig: { backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 14, borderWidth: 1, gap: 6, padding: 14 },
  digTitle: { color: colors.text, fontFamily: "Fraunces_500Medium", fontSize: 17, lineHeight: 22 },
  digSource: { color: colors.faint, fontFamily: "Inter_400Regular", fontSize: 11 },
});
