import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { Redirect, router } from "expo-router";
import { LoadingScreen, Page, SectionTitle } from "@/components/ui";
import { useAuth } from "@/providers/AuthProvider";
import { supabase } from "@/lib/supabase";
import { colors } from "@/theme";

type Arm = { arm: string; mean: number; variance?: number; alpha: number; beta: number };
type ModelSnapshot = {
  version: string;
  trained_at: string;
  metrics: Record<string, number | null>;
  features: string[];
  top_features: { name: string; importance: number }[];
};
type AlgorithmSnapshot = {
  interests: { label: string | null; weight: number; horizon: "long" | "short"; slot: number }[];
  arms: { top: Arm[]; uncertain: Arm[] };
  exploration_rate: number;
  model: ModelSnapshot | null;
  counts: { ratings: number; impressions: number; likes_by_category: Record<string, number> };
  streak_days: number;
};

function armLabel(value: string) {
  const [kind, ...rest] = value.split(":");
  const label = rest.join(":") || value;
  const prefix = kind === "topic" ? "Tema" : kind === "area" ? "Área" : kind === "source" ? "Fonte" : kind;
  return `${prefix}: ${label}`;
}

function relativeInterest(snapshot: AlgorithmSnapshot, horizon: "short" | "long", weight: number) {
  const max = Math.max(0, ...snapshot.interests.filter((interest) => interest.horizon === horizon).map((interest) => interest.weight));
  return max > 0 ? Math.round((weight / max) * 100) : 0;
}

export default function AlgorithmScreen() {
  const { userId, loading } = useAuth();
  const [snapshot, setSnapshot] = useState<AlgorithmSnapshot | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    Promise.resolve(supabase.rpc("my_algorithm"))
      .then(({ data, error }) => {
        if (!active) return;
        if (error || !data) setFailed(true);
        else setSnapshot(data as unknown as AlgorithmSnapshot);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [userId]);

  if (loading) return <LoadingScreen />;
  if (!userId) return <Redirect href="/login" />;

  return (
    <Page
      right={<Pressable onPress={() => router.back()} style={styles.back}><Text style={styles.backText}>Voltar</Text></Pressable>}
      title="Seu algoritmo"
    >
      <Text style={styles.lede}>Uma visão transparente do que orienta suas recomendações.</Text>
      {failed ? <Text style={styles.hint}>Não foi possível carregar seus dados agora.</Text> : null}
      {!failed && !snapshot ? <ActivityIndicator color={colors.text} style={styles.loader} /> : null}
      {snapshot ? (
        <>
          <View style={styles.group}>
            <SectionTitle>Como funciona</SectionTitle>
            <View style={styles.stage}><Text style={styles.stageTitle}>Recuperação</Text><Text style={styles.hint}>O banco busca itens recentes e relevantes para seus temas, histórias e fontes.</Text></View>
            <View style={styles.stage}><Text style={styles.stageTitle}>Pontuação</Text><Text style={styles.hint}>O modelo estima a chance de cada item gerar uma reação positiva.</Text></View>
            <View style={styles.stage}><Text style={styles.stageTitle}>Diversidade</Text><Text style={styles.hint}>A exploração encontra opções novas sem perder o contexto que importa.</Text></View>
          </View>

          <View style={styles.group}>
            <SectionTitle>Seus interesses</SectionTitle>
            {snapshot.interests.length ? snapshot.interests.map((interest, index) => {
              const percent = relativeInterest(snapshot, interest.horizon, interest.weight);
              return (
                <View key={`${interest.horizon}-${interest.slot}-${index}`} style={styles.interest}>
                  <View style={styles.interestHead}>
                    <Text numberOfLines={1} style={styles.interestName}>{interest.label || "Tema sem rótulo"} <Text style={styles.horizon}>{interest.horizon === "short" ? "curto prazo" : "longo prazo"}</Text></Text>
                    <Text style={styles.percent}>{percent}%</Text>
                  </View>
                  <View style={styles.bar}><View style={[styles.barFill, { width: `${percent}%` }]} /></View>
                </View>
              );
            }) : <Text style={styles.hint}>Suas avaliações vão formar seus interesses.</Text>}
          </View>

          <View style={styles.group}>
            <SectionTitle>Exploração e confiança</SectionTitle>
            <Text style={styles.metricLead}>{Math.round(snapshot.exploration_rate * 100)}% <Text style={styles.metricLabel}>de exploração recente</Text></Text>
            <Text style={styles.hint}>{snapshot.counts.ratings} avaliações · {snapshot.counts.impressions} impressões · sequência atual de {snapshot.streak_days} dias</Text>
            <Text style={styles.subhead}>Temas mais fortes</Text>
            {snapshot.arms.top.length ? snapshot.arms.top.map((arm) => (
              <View key={arm.arm} style={styles.armRow}><Text style={styles.armName}>{armLabel(arm.arm)}</Text><Text style={styles.armValue}>{Math.round(arm.mean * 100)}%</Text></View>
            )) : <Text style={styles.hint}>Ainda não há sinais suficientes.</Text>}
            <Text style={styles.subhead}>Mais incertos</Text>
            {snapshot.arms.uncertain.length ? snapshot.arms.uncertain.map((arm) => (
              <View key={arm.arm} style={styles.armRow}><Text style={styles.armName}>{armLabel(arm.arm)}</Text><Text style={styles.armValue}>±{Math.sqrt(arm.variance ?? 0).toFixed(2)}</Text></View>
            )) : <Text style={styles.hint}>A incerteza aparece conforme você avalia itens.</Text>}
          </View>

          <View style={styles.group}>
            <SectionTitle>Modelo ativo</SectionTitle>
            <Text style={styles.metricLead}>{snapshot.model?.version ?? "Baseline linear"}</Text>
            {snapshot.model ? (
              <>
                <Text style={styles.hint}>
                  AUC {snapshot.model.metrics.auc_lgbm?.toFixed(3) ?? "—"} · log loss {snapshot.model.metrics.logloss_lgbm?.toFixed(3) ?? "—"} · NDCG@8 {snapshot.model.metrics.ndcg_at_8_lgbm?.toFixed(3) ?? "—"}
                </Text>
                <Text style={styles.hint}>{snapshot.model.features.length} características · treinado em {new Date(snapshot.model.trained_at).toLocaleDateString("pt-BR")}</Text>
                {snapshot.model.top_features.slice(0, 5).map((feature) => (
                  <View key={feature.name} style={styles.armRow}><Text style={styles.armName}>{feature.name}</Text><Text style={styles.armValue}>{feature.importance.toFixed(1)}</Text></View>
                ))}
              </>
            ) : <Text style={styles.hint}>O modelo personalizado será ativado quando houver dados suficientes.</Text>}
          </View>
        </>
      ) : null}
    </Page>
  );
}

const styles = StyleSheet.create({
  back: { backgroundColor: colors.raised, borderColor: colors.line, borderRadius: 16, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 9 },
  backText: { color: colors.text, fontFamily: "Inter_600SemiBold", fontSize: 11 },
  lede: { color: colors.muted, fontFamily: "Inter_400Regular", fontSize: 14, lineHeight: 21, marginTop: -8 },
  loader: { marginVertical: 26 },
  hint: { color: colors.faint, fontFamily: "Inter_400Regular", fontSize: 12, lineHeight: 19 },
  group: { backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 17, borderWidth: 1, gap: 12, padding: 16 },
  stage: { borderTopColor: colors.line, borderTopWidth: StyleSheet.hairlineWidth, gap: 4, paddingTop: 10 },
  stageTitle: { color: colors.text, fontFamily: "Inter_600SemiBold", fontSize: 13 },
  interest: { gap: 7 },
  interestHead: { alignItems: "center", flexDirection: "row", gap: 8, justifyContent: "space-between" },
  interestName: { color: colors.text, flex: 1, fontFamily: "Inter_500Medium", fontSize: 12 },
  horizon: { color: colors.faint, fontFamily: "Inter_400Regular", fontSize: 10 },
  percent: { color: colors.text, fontFamily: "Inter_600SemiBold", fontSize: 11 },
  bar: { backgroundColor: colors.raised, borderRadius: 5, height: 7, overflow: "hidden" },
  barFill: { backgroundColor: colors.paper, borderRadius: 5, height: 7 },
  metricLead: { color: colors.text, fontFamily: "Inter_600SemiBold", fontSize: 18 },
  metricLabel: { color: colors.muted, fontFamily: "Inter_400Regular", fontSize: 12 },
  subhead: { color: colors.muted, fontFamily: "Inter_600SemiBold", fontSize: 12, marginTop: 4 },
  armRow: { alignItems: "center", borderTopColor: colors.line, borderTopWidth: StyleSheet.hairlineWidth, flexDirection: "row", justifyContent: "space-between", minHeight: 35 },
  armName: { color: colors.muted, flex: 1, fontFamily: "Inter_400Regular", fontSize: 11 },
  armValue: { color: colors.text, fontFamily: "Inter_600SemiBold", fontSize: 11 },
});
