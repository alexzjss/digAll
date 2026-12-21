"use client";
// Tudo que o app ensina ao modelo: avaliações (explícitas) e eventos (implícitos).
import type { Item, Rating } from "@digall/core";
import { supabase } from "./supabase";
export { isOld, shortDate, sourceLabel, spotifyTrackId, youtubeId } from "@digall/core";

/** Avaliações feitas nesta sessão: vão para o feed infinito, que reage na hora. */
export const session = { likes: new Set<number>(), dislikes: new Set<number>() };

export async function saveRating(userId: string, item: Item, value: Rating) {
  session.likes.delete(item.item_id);
  session.dislikes.delete(item.item_id);
  if (value === 1) session.likes.add(item.item_id);
  if (value === -1) session.dislikes.add(item.item_id);
  const q = value === null
    ? supabase.from("ratings").delete().match({ user_id: userId, item_id: item.item_id })
    : supabase.from("ratings").upsert({ user_id: userId, item_id: item.item_id, rating: value, created_at: new Date().toISOString() });
  const { error } = await q;
  return !error;
}

export function logEvent(userId: string, itemId: number, kind: "click" | "dwell" | "view" | "expand", value = 1) {
  supabase.from("events").insert({ user_id: userId, item_id: itemId, kind, value }).then();
}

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
  logEvent(userId, item.item_id, "click");
  pending = { itemId: item.item_id, userId, t: Date.now() };
  window.open(item.url, "_blank", "noopener,noreferrer");
}
