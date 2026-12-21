import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { colors } from "@/theme";
import { supabase } from "@/lib/supabase";

export default function AuthCallbackScreen() {
  const { code } = useLocalSearchParams<{ code?: string }>();
  const exchanged = useRef(false);
  const [message, setMessage] = useState("Concluindo seu acesso…");

  useEffect(() => {
    if (!code || exchanged.current) return;
    exchanged.current = true;
    supabase.auth
      .exchangeCodeForSession(code)
      .then(({ error }) => {
        if (error) {
          setMessage("Este link expirou ou já foi usado. Peça um novo link de acesso.");
          return;
        }
        router.replace("/(tabs)");
      })
      .catch(() => setMessage("Este link expirou ou já foi usado. Peça um novo link de acesso."));
  }, [code]);

  return (
    <View style={styles.container}>
      <ActivityIndicator color={colors.text} />
      <Text style={styles.message}>{message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { alignItems: "center", backgroundColor: colors.ink, flex: 1, gap: 16, justifyContent: "center", padding: 24 },
  message: { color: colors.muted, fontFamily: "Inter_500Medium", fontSize: 15, textAlign: "center" },
});
