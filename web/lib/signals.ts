"use client";
// Tudo que o app ensina ao modelo: avaliações (explícitas) e eventos (implícitos).
import { supabase, type Item, type Rating } from "./supabase";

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

export function youtubeId(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.hostname.endsWith("youtu.be")) return u.pathname.slice(1) || null;
    if (u.pathname.startsWith("/shorts/")) return u.pathname.split("/")[2] || null;
    return u.searchParams.get("v");
  } catch {
    return null;
  }
}

export function spotifyTrackId(url: string): string | null {
  const m = /open\.spotify\.com\/(?:intl-[a-z]+\/)?track\/([A-Za-z0-9]+)/.exec(url);
  return m ? m[1] : null;
}

export function sourceLabel(item: Pick<Item, "source">) {
  const s = item.source;
  if (s === "gutenberg") return "Project Gutenberg";
  if (s === "zenquotes") return "ZenQuotes";
  if (s === "arxiv") return "arXiv";
  if (s === "spotify") return "Spotify";
  return s.includes(":") ? s.split(":").slice(1).join(":") : s;
}

export function shortDate(iso: string | null) {
  return iso ? new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "short" }) : null;
}

/** Notícia com mais de 7 dias ganha selo de data (o feed amplia a janela quando acabam os recentes). */
export function isOld(item: Item) {
  return item.kind !== "book" && !!item.published_at && Date.now() - new Date(item.published_at).getTime() > 7 * 864e5;
}
