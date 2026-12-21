import { useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import { router } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { colors } from "@/theme";
import { supabase } from "@/lib/supabase";

WebBrowser.maybeCompleteAuthSession();

export default function LoginScreen() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function sendMagicLink() {
    const address = email.trim().toLowerCase();
    if (!address) {
      setError("Digite seu e-mail para receber o link.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { error: authError } = await supabase.auth.signInWithOtp({
        email: address,
        options: { emailRedirectTo: Linking.createURL("auth/callback") },
      });
      if (authError) setError("Não foi possível enviar o link. Confira o endereço e tente de novo.");
      else setSent(true);
    } catch {
      setError("Não foi possível enviar o link. Confira o endereço e tente de novo.");
    } finally {
      setBusy(false);
    }
  }

  async function signInWithGoogle() {
    setBusy(true);
    setError(null);
    try {
      const redirectTo = Linking.createURL("auth/callback");
      const { data, error: authError } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo, skipBrowserRedirect: true },
      });
      if (authError || !data.url) {
        setError("Não foi possível iniciar o acesso com Google.");
        return;
      }
      if (Platform.OS === "web") {
        window.location.assign(data.url);
        return;
      }
      const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
      if (result.type !== "success") return;
      const code = Linking.parse(result.url).queryParams?.code;
      if (typeof code === "string") {
        router.replace({ pathname: "/auth/callback", params: { code } });
      }
    } catch {
      setError("Não foi possível iniciar o acesso com Google.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.container}>
        <View style={styles.brand}>
          <Text style={styles.wordmark}>digAll</Text>
          <Text style={styles.tagline}>Notícias, ideias e descobertas no seu ritmo.</Text>
        </View>
        <View style={styles.form}>
          <Text style={styles.heading}>{sent ? "Confira seu e-mail" : "Entre para continuar"}</Text>
          <Text style={styles.copy}>
            {sent
              ? `Enviamos um link de acesso para ${email.trim()}.`
              : "Um feed pessoal que aprende com o que você lê e gosta."}
          </Text>
          {!sent && (
            <>
              <TextInput
                autoCapitalize="none"
                autoComplete="email"
                keyboardType="email-address"
                onChangeText={setEmail}
                onSubmitEditing={() => void sendMagicLink()}
                placeholder="seu@email.com"
                placeholderTextColor={colors.faint}
                returnKeyType="send"
                style={styles.input}
                value={email}
              />
              <Pressable disabled={busy} onPress={() => void sendMagicLink()} style={[styles.primary, busy && styles.disabled]}>
                {busy ? <ActivityIndicator color={colors.ink} /> : <Text style={styles.primaryText}>Receber link por e-mail</Text>}
              </Pressable>
              <View style={styles.divider}><View style={styles.rule} /><Text style={styles.or}>ou</Text><View style={styles.rule} /></View>
              <Pressable disabled={busy} onPress={() => void signInWithGoogle()} style={styles.secondary}>
                <Text style={styles.secondaryText}>Continuar com Google</Text>
              </Pressable>
            </>
          )}
          {error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
          {sent && <Pressable onPress={() => setSent(false)}><Text style={styles.link}>Usar outro endereço</Text></Pressable>}
          <Text style={styles.legal}>Ao continuar, você concorda com os Termos e a Política de Privacidade do digAll.</Text>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.ink },
  container: { flex: 1, justifyContent: "center", alignSelf: "center", width: "100%", maxWidth: 500, paddingHorizontal: 24 },
  brand: { marginBottom: 64 },
  wordmark: { color: colors.text, fontFamily: "Fraunces_600SemiBold", fontSize: 46, letterSpacing: -2 },
  tagline: { color: colors.muted, fontFamily: "Inter_400Regular", fontSize: 15, marginTop: 8 },
  form: { gap: 14 },
  heading: { color: colors.text, fontFamily: "Fraunces_600SemiBold", fontSize: 30 },
  copy: { color: colors.muted, fontFamily: "Inter_400Regular", fontSize: 15, lineHeight: 22, marginBottom: 10 },
  input: { backgroundColor: colors.raised, borderColor: colors.line, borderRadius: 14, borderWidth: 1, color: colors.text, fontFamily: "Inter_400Regular", fontSize: 16, minHeight: 54, paddingHorizontal: 16 },
  primary: { alignItems: "center", backgroundColor: colors.text, borderRadius: 14, justifyContent: "center", minHeight: 54, paddingHorizontal: 18 },
  primaryText: { color: colors.ink, fontFamily: "Inter_600SemiBold", fontSize: 15 },
  disabled: { opacity: 0.7 },
  divider: { alignItems: "center", flexDirection: "row", gap: 12, marginVertical: 4 },
  rule: { backgroundColor: colors.line, flex: 1, height: 1 },
  or: { color: colors.faint, fontFamily: "Inter_500Medium", fontSize: 13 },
  secondary: { alignItems: "center", borderColor: colors.line, borderRadius: 14, borderWidth: 1, justifyContent: "center", minHeight: 54 },
  secondaryText: { color: colors.text, fontFamily: "Inter_600SemiBold", fontSize: 15 },
  error: { color: colors.news, fontFamily: "Inter_500Medium", fontSize: 13 },
  link: { color: colors.text, fontFamily: "Inter_600SemiBold", fontSize: 14, textAlign: "center" },
  legal: { color: colors.faint, fontFamily: "Inter_400Regular", fontSize: 12, lineHeight: 18, marginTop: 20, textAlign: "center" },
});
