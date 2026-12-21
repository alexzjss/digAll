import Constants from "expo-constants";
import {
  AndroidImportance,
  getExpoPushTokenAsync,
  getPermissionsAsync,
  requestPermissionsAsync,
  setNotificationChannelAsync,
} from "expo-notifications";
import { Platform } from "react-native";
import { supabase } from "./supabase";

export async function registerExpoPushToken(userId: string): Promise<void> {
  if (Platform.OS === "web") return;

  try {
    if (Platform.OS === "android") {
      await setNotificationChannelAsync("default", {
        name: "Notificações do digAll",
        importance: AndroidImportance.DEFAULT,
      });
    }

    const { status: initialStatus } = await getPermissionsAsync();
    const status =
      initialStatus === "granted"
        ? initialStatus
        : (await requestPermissionsAsync()).status;
    if (status !== "granted") return;

    const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
    if (!projectId) return;

    const { data: token } = await getExpoPushTokenAsync({ projectId });
    const { error } = await supabase
      .from("expo_push_tokens")
      .upsert({ token, user_id: userId }, { onConflict: "token" });
    if (error) return;
  } catch {
    return;
  }
}
