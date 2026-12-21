import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { ReactNode } from "react";
import { colors } from "@/theme";

export function LoadingScreen() {
  return (
    <View style={styles.loading}>
      <ActivityIndicator color={colors.text} />
    </View>
  );
}

export function Page({
  children,
  title,
  right,
  scroll = true,
}: {
  children: ReactNode;
  title: string;
  right?: ReactNode;
  scroll?: boolean;
}) {
  const content = (
    <>
      <View style={styles.pageHeader}>
        <Text style={styles.pageTitle}>{title}</Text>
        {right}
      </View>
      {children}
    </>
  );
  return (
    <SafeAreaView edges={["top", "left", "right"]} style={styles.safe}>
      {scroll ? (
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {content}
        </ScrollView>
      ) : (
        <View style={[styles.content, styles.fill]}>{content}</View>
      )}
    </SafeAreaView>
  );
}

export function ActionButton({
  label,
  onPress,
  secondary = false,
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  secondary?: boolean;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.action,
        secondary && styles.secondary,
        pressed && styles.pressed,
        disabled && styles.disabled,
      ]}
    >
      <Text style={[styles.actionText, secondary && styles.secondaryText]}>{label}</Text>
    </Pressable>
  );
}

export function SectionTitle({ children, detail }: { children: ReactNode; detail?: ReactNode }) {
  return (
    <View style={styles.sectionHeader}>
      <Text style={styles.sectionTitle}>{children}</Text>
      {detail}
    </View>
  );
}

const styles = StyleSheet.create({
  loading: { alignItems: "center", backgroundColor: colors.ink, flex: 1, justifyContent: "center" },
  safe: { backgroundColor: colors.ink, flex: 1 },
  content: { gap: 20, padding: 20, paddingBottom: 28 },
  fill: { flex: 1 },
  pageHeader: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", marginBottom: 4 },
  pageTitle: { color: colors.text, fontFamily: "Fraunces_600SemiBold", fontSize: 30 },
  sectionHeader: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", marginTop: 8 },
  sectionTitle: { color: colors.text, fontFamily: "Inter_600SemiBold", fontSize: 16 },
  action: { alignItems: "center", backgroundColor: colors.text, borderRadius: 12, justifyContent: "center", minHeight: 48, paddingHorizontal: 16 },
  actionText: { color: colors.ink, fontFamily: "Inter_600SemiBold", fontSize: 14 },
  secondary: { backgroundColor: colors.raised, borderColor: colors.line, borderWidth: 1 },
  secondaryText: { color: colors.text },
  pressed: { opacity: 0.76 },
  disabled: { opacity: 0.5 },
});
