import type { SupabaseClient } from "@supabase/supabase-js";
import type { Item, Rating } from "./types";

export type LearningEvent = "click" | "dwell" | "view" | "expand";

export const session = { likes: new Set<number>(), dislikes: new Set<number>() };

export async function saveRating(
  client: SupabaseClient,
  userId: string,
  item: Item,
  value: Rating,
): Promise<boolean> {
  const hadLike = session.likes.has(item.item_id);
  const hadDislike = session.dislikes.has(item.item_id);
  session.likes.delete(item.item_id);
  session.dislikes.delete(item.item_id);
  if (value === 1) session.likes.add(item.item_id);
  if (value === -1) session.dislikes.add(item.item_id);
  const query =
    value === null
      ? client.from("ratings").delete().match({ user_id: userId, item_id: item.item_id })
      : client.from("ratings").upsert({
          user_id: userId,
          item_id: item.item_id,
          rating: value,
          created_at: new Date().toISOString(),
        });
  const restoreSession = () => {
    session.likes.delete(item.item_id);
    session.dislikes.delete(item.item_id);
    if (hadLike) session.likes.add(item.item_id);
    if (hadDislike) session.dislikes.add(item.item_id);
  };
  try {
    const { error } = await query;
    if (error) {
      restoreSession();
      return false;
    }
    return true;
  } catch {
    restoreSession();
    return false;
  }
}

export function logEvent(
  client: SupabaseClient,
  userId: string,
  itemId: number,
  kind: LearningEvent,
  value = 1,
): void {
  void client.from("events").insert({ user_id: userId, item_id: itemId, kind, value }).then();
}

export function logOriginalClick(client: SupabaseClient, userId: string, item: Item): void {
  logEvent(client, userId, item.item_id, "click");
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
