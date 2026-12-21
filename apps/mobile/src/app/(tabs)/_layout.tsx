import { Redirect, Tabs } from "expo-router";
import { StyleSheet } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Icon, type IconName } from "@/components/Icon";
import { LoadingScreen } from "@/components/ui";
import { useAuth } from "@/providers/AuthProvider";
import { colors } from "@/theme";

const icons: Record<string, IconName> = {
  index: "home",
  explore: "explore",
  liked: "heart",
  people: "people",
  profile: "profile",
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
          height: 78 + insets.bottom,
          paddingBottom: Math.max(insets.bottom, 10),
          paddingTop: 8,
        },
        tabBarLabelStyle: styles.label,
        tabBarIcon: ({ color }) => <Icon color={String(color ?? colors.text)} name={icons[route.name] ?? "home"} size={22} />,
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
  label: { fontFamily: "Inter_600SemiBold", fontSize: 11, lineHeight: 14, marginTop: 2 },
});
