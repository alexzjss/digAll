import { Redirect, Tabs } from "expo-router";
import { StyleSheet, Text } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LoadingScreen } from "@/components/ui";
import { useAuth } from "@/providers/AuthProvider";
import { colors } from "@/theme";

const icons: Record<string, string> = {
  index: "◉",
  explore: "⌕",
  liked: "♥",
  people: "♧",
  profile: "●",
};

export default function TabLayout() {
  const { session, loading } = useAuth();
  const insets = useSafeAreaInsets();
  if (loading) return <LoadingScreen />;
  if (!session) return <Redirect href="/login" />;

  return (
    <Tabs
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: colors.text,
        tabBarInactiveTintColor: colors.faint,
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopColor: colors.line,
          height: 62 + insets.bottom,
          paddingBottom: Math.max(insets.bottom, 8),
          paddingTop: 7,
        },
        tabBarLabelStyle: styles.label,
        tabBarIcon: ({ color }) => <Text style={[styles.icon, { color }]}>{icons[route.name] ?? "·"}</Text>,
      })}
    >
      <Tabs.Screen name="index" options={{ title: "Início" }} />
      <Tabs.Screen name="explore" options={{ title: "Explorar" }} />
      <Tabs.Screen name="liked" options={{ title: "Curtidos" }} />
      <Tabs.Screen name="people" options={{ title: "Pessoas" }} />
      <Tabs.Screen name="profile" options={{ title: "Perfil" }} />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  icon: { fontFamily: "Inter_600SemiBold", fontSize: 19, lineHeight: 23 },
  label: { fontFamily: "Inter_600SemiBold", fontSize: 10, marginTop: 1 },
});
