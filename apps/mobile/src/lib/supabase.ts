import AsyncStorage from "@react-native-async-storage/async-storage";
import { createClient } from "@supabase/supabase-js";
import { AppState, Platform } from "react-native";

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL || "http://127.0.0.1:54321";
const supabaseAnon = process.env.EXPO_PUBLIC_SUPABASE_ANON || "public-anon-key";

const authStorage = {
  getItem(key: string) {
    return Platform.OS === "web" && typeof window === "undefined" ? Promise.resolve(null) : AsyncStorage.getItem(key);
  },
  setItem(key: string, value: string) {
    return Platform.OS === "web" && typeof window === "undefined" ? Promise.resolve() : AsyncStorage.setItem(key, value);
  },
  removeItem(key: string) {
    return Platform.OS === "web" && typeof window === "undefined" ? Promise.resolve() : AsyncStorage.removeItem(key);
  },
};

export const supabase = createClient(supabaseUrl, supabaseAnon, {
  auth: {
    storage: authStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
    flowType: "pkce",
  },
});

if (Platform.OS !== "web") {
  if (AppState.currentState === "active") void supabase.auth.startAutoRefresh();
  AppState.addEventListener("change", (state) => {
    if (state === "active") void supabase.auth.startAutoRefresh();
    else void supabase.auth.stopAutoRefresh();
  });
}

export const apiUrl = process.env.EXPO_PUBLIC_API_URL || "http://localhost:3000";
