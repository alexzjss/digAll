"use client";
// Tudo que o app ensina ao modelo: avaliações (explícitas) e eventos (implícitos).
import {
  logEvent as recordEvent,
  logOriginalClick,
  saveRating as recordRating,
  session,
  type Item,
  type LearningEvent,
  type Rating,
} from "@digall/core";
import { supabase } from "./supabase";
export { isOld, shortDate, sourceLabel, spotifyTrackId, youtubeId } from "@digall/core";

export { session };

export const saveRating = (userId: string, item: Item, value: Rating) =>
  recordRating(supabase, userId, item, value);

export const logEvent = (userId: string, itemId: number, kind: LearningEvent, value = 1) =>
  recordEvent(supabase, userId, itemId, kind, value);

// "dwell": quanto tempo a pessoa ficou fora do app depois de abrir o original.
let pending: { itemId: number; userId: string; t: number } | null = null;
if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible" || !pending) return;
    const secs = Math.min((Date.now() - pending.t) / 1000, 1800);
    const { itemId, userId } = pending;
    pending = null;
    if (secs > 5) logEvent(userId, itemId, "dwell", secs);
  });
}

export function openOriginal(userId: string, item: Item) {
  logOriginalClick(supabase, userId, item);
  pending = { itemId: item.item_id, userId, t: Date.now() };
  window.open(item.url, "_blank", "noopener,noreferrer");
}
