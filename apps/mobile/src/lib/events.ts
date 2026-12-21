import * as Linking from "expo-linking";
import { AppState, Platform } from "react-native";
import { logEvent, logOriginalClick } from "@digall/core";
import type { Item } from "@digall/core";
import { supabase } from "./supabase";

type PendingOriginal = { userId: string; itemId: number; startedAt: number };
let pendingOriginal: PendingOriginal | null = null;
let lastState = AppState.currentState;

function finishOriginalDwell() {
  if (!pendingOriginal) return;
  const seconds = Math.floor((Date.now() - pendingOriginal.startedAt) / 1000);
  if (seconds >= 5) logEvent(supabase, pendingOriginal.userId, pendingOriginal.itemId, "dwell", seconds);
  pendingOriginal = null;
}

if (Platform.OS !== "web") {
  AppState.addEventListener("change", (next) => {
    if (next === "active" && lastState !== "active" && pendingOriginal) {
      finishOriginalDwell();
    }
    lastState = next;
  });
} else if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") finishOriginalDwell();
  });
}

export function trackEvent(userId: string, itemId: number, kind: "view" | "dwell" | "expand", value = 1) {
  logEvent(supabase, userId, itemId, kind, value);
}

export async function openOriginal(userId: string, item: Item): Promise<void> {
  logOriginalClick(supabase, userId, item);
  pendingOriginal = { userId, itemId: item.item_id, startedAt: Date.now() };
  try {
    if (Platform.OS === "web") {
      window.open(item.url, "_blank", "noopener,noreferrer");
      return;
    }
    await Linking.openURL(item.url);
  } catch {
    pendingOriginal = null;
  }
}
