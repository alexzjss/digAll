import type { Item } from "./types";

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
