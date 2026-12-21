import { Redirect } from "expo-router";
import { LoadingScreen } from "@/components/ui";
import { useAuth } from "@/providers/AuthProvider";

export default function IndexRoute() {
  const { session, loading } = useAuth();
  if (loading) return <LoadingScreen />;
  return <Redirect href={session ? "/(tabs)" : "/login"} />;
}
