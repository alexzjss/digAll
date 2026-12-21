import { useEffect, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Pressable, StyleSheet, Switch, Text, View } from "react-native";
import { router } from "expo-router";
import { Page } from "@/components/ui";
import { useAuth } from "@/providers/AuthProvider";
import { useRetention } from "@/providers/RetentionProvider";
import { EXPO_PUSH_TOKEN_KEY } from "@/lib/push";
import { supabase } from "@/lib/supabase";
import { colors } from "@/theme";

export default function ProfileScreen() {
  const { userId } = useAuth();
  const { preferences, setPreference } = useRetention();
  const [handle, setHandle] = useState<string | null>(null);
  const [displayName, setDisplayName] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!userId) return;
    supabase.from("profiles").select("handle, display_name").eq("id", userId).maybeSingle().then(({ data }) => {
      setHandle(data?.handle ?? null);
      setDisplayName(data?.display_name ?? null);
    });
  }, [userId]);

  async function toggle(key: "soundOn" | "hapticsOn", value: boolean) {
    setSaving(true);
    try {
      await setPreference(key, value);
    } finally {
      setSaving(false);
    }
  }

  async function signOut() {
    try {
      const token = await AsyncStorage.getItem(EXPO_PUSH_TOKEN_KEY);
      if (token) await supabase.from("expo_push_tokens").delete().eq("token", token);
    } catch {}
    await AsyncStorage.removeItem(EXPO_PUSH_TOKEN_KEY).catch(() => undefined);
    await supabase.auth.signOut();
    router.replace("/login");
  }

  return (
    <Page title="Perfil">
      <View style={styles.identity}>
        <View style={styles.avatar}><Text style={styles.avatarGlyph}>{(displayName || handle || "d").slice(0, 1).toUpperCase()}</Text></View>
        <View style={styles.identityCopy}>
          <Text style={styles.name}>{displayName || "Sua conta digAll"}</Text>
          <Text style={styles.handle}>{handle ? `@${handle}` : "Conta pessoal"}</Text>
        </View>
      </View>

      <Pressable onPress={() => router.push("/algorithm")} style={styles.algorithm}>
        <View>
          <Text style={styles.algorithmEyebrow}>TRANSPARÊNCIA</Text>
          <Text style={styles.algorithmTitle}>Seu algoritmo</Text>
          <Text style={styles.algorithmCopy}>Veja como suas escolhas orientam o feed.</Text>
        </View>
        <Text style={styles.arrow}>↗</Text>
      </Pressable>

      <View style={styles.group}>
        <Text style={styles.groupTitle}>Experiência</Text>
        <View style={styles.preference}>
          <View style={styles.preferenceCopy}>
            <Text style={styles.preferenceTitle}>Sons sutis</Text>
            <Text style={styles.preferenceHint}>Pequenos sinais ao curtir, passar e concluir.</Text>
          </View>
          <Switch
            disabled={saving}
            onValueChange={(value) => void toggle("soundOn", value)}
            thumbColor={preferences.soundOn ? colors.text : colors.faint}
            trackColor={{ false: colors.raised, true: colors.paper }}
            value={preferences.soundOn}
          />
        </View>
        <View style={styles.preference}>
          <View style={styles.preferenceCopy}>
            <Text style={styles.preferenceTitle}>Vibração</Text>
            <Text style={styles.preferenceHint}>Toques discretos para acompanhar suas ações.</Text>
          </View>
          <Switch
            disabled={saving}
            onValueChange={(value) => void toggle("hapticsOn", value)}
            thumbColor={preferences.hapticsOn ? colors.text : colors.faint}
            trackColor={{ false: colors.raised, true: colors.paper }}
            value={preferences.hapticsOn}
          />
        </View>
      </View>

      <Pressable
        onPress={() => void signOut()}
        style={styles.signOut}
      >
        <Text style={styles.signOutText}>Sair da conta</Text>
      </Pressable>
    </Page>
  );
}

const styles = StyleSheet.create({
  identity: { alignItems: "center", backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 18, borderWidth: 1, flexDirection: "row", gap: 14, padding: 16 },
  avatar: { alignItems: "center", backgroundColor: colors.paper, borderRadius: 30, height: 58, justifyContent: "center", width: 58 },
  avatarGlyph: { color: colors.text, fontFamily: "Fraunces_600SemiBold", fontSize: 27 },
  identityCopy: { flex: 1, gap: 4 },
  name: { color: colors.text, fontFamily: "Inter_600SemiBold", fontSize: 16 },
  handle: { color: colors.muted, fontFamily: "Inter_400Regular", fontSize: 12 },
  algorithm: { alignItems: "center", backgroundColor: colors.raised, borderColor: colors.line, borderRadius: 18, borderWidth: 1, flexDirection: "row", justifyContent: "space-between", padding: 17 },
  algorithmEyebrow: { color: colors.paper, fontFamily: "Inter_600SemiBold", fontSize: 9, letterSpacing: 1.2 },
  algorithmTitle: { color: colors.text, fontFamily: "Fraunces_600SemiBold", fontSize: 21, marginTop: 5 },
  algorithmCopy: { color: colors.muted, fontFamily: "Inter_400Regular", fontSize: 11, marginTop: 4 },
  arrow: { color: colors.text, fontSize: 22, padding: 4 },
  group: { backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 18, borderWidth: 1, paddingHorizontal: 16 },
  groupTitle: { color: colors.text, fontFamily: "Inter_600SemiBold", fontSize: 14, paddingTop: 15 },
  preference: { alignItems: "center", borderTopColor: colors.line, borderTopWidth: StyleSheet.hairlineWidth, flexDirection: "row", gap: 12, justifyContent: "space-between", minHeight: 76, paddingVertical: 11 },
  preferenceCopy: { flex: 1, gap: 5 },
  preferenceTitle: { color: colors.text, fontFamily: "Inter_600SemiBold", fontSize: 13 },
  preferenceHint: { color: colors.faint, fontFamily: "Inter_400Regular", fontSize: 11, lineHeight: 16 },
  signOut: { alignItems: "center", borderColor: colors.line, borderRadius: 14, borderWidth: 1, minHeight: 48, justifyContent: "center" },
  signOutText: { color: colors.muted, fontFamily: "Inter_600SemiBold", fontSize: 13 },
});
