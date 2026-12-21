import Constants from "expo-constants";
import {
  AndroidImportance,
  getExpoPushTokenAsync,
  getPermissionsAsync,
  requestPermissionsAsync,
  setNotificationChannelAsync,
} from "expo-notifications";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";
import { supabase } from "./supabase";

export const EXPO_PUSH_TOKEN_KEY = "digall.expoPushToken";

export async function registerExpoPushToken(): Promise<void> {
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
    const { error } = await supabase.rpc("register_expo_push_token", { p_token: token });
    if (error) return;
    await AsyncStorage.setItem(EXPO_PUSH_TOKEN_KEY, token);
  } catch {
    return;
  }
}
