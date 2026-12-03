"use client";
// Camada social: seguir, fixar, enviar, selos e perfis públicos. As regras de quem vê o quê
// (público/privado, bloqueios) ficam no banco (0005_social.sql); aqui só chamamos as funções.
import { supabase, type Item } from "./supabase";

export type Person = {
  id: string;
  handle: string;
  display_name: string | null;
  avatar_url: string | null;
  i_follow?: boolean;
  affinity?: number | null;
  since?: string;
};

export type Profile = Person & {
  is_public: boolean;
  visible: boolean;
  is_me: boolean;
  tags: string[];
  followers: number;
  following: number;
  follows_me: boolean;
  blocked_by_me: boolean;
  n_pins: number;
  n_liked: number;
  n_read: number;
};

/** Quem fixou o dig, quando ele chega ao feed como pin de alguém que você segue. */
export type PinInfo = { handle: string; name: string | null; avatar: string | null; note: string };
/** "♥ Ana e +2 que você segue". */
export type Badge = { n: number; people: { handle: string; name: string | null; avatar: string | null }[] };

export type ListKind = "pins" | "liked" | "read";
export type Dig = Item & { at: string; note: string | null };

export const HANDLE_RE = /^[a-z0-9][a-z0-9._]{2,23}$/;
const RESERVED = new Set(["admin", "digall", "suporte", "support", "root", "me", "eu", "null", "undefined"]);

/** Mensagem de erro em português para um @ inválido, ou null se estiver ok. */
export function handleProblem(h: string): string | null {
  if (h.length < 3) return "Use pelo menos 3 caracteres.";
  if (h.length > 24) return "Use no máximo 24 caracteres.";
  if (!HANDLE_RE.test(h)) return "Só letras minúsculas sem acento, números, ponto e _. Comece com letra ou número.";
  if (/[._]{2}/.test(h)) return "Não repita ponto ou _ em sequência.";
  if (RESERVED.has(h)) return "Esse @ é reservado.";
  return null;
}

export const profileUrl = (handle: string) => `/u/${handle}`;
export const digUrl = (itemId: number) => `/d/${itemId}`;

export async function getProfile(handle: string): Promise<Profile | null> {
  const { data, error } = await supabase.rpc("social_profile", { p_handle: handle });
  if (error) throw error;
  return ((data as Profile[]) ?? [])[0] ?? null;
}

export async function personDigs(userId: string, list: ListKind): Promise<Dig[]> {
  const { data, error } = await supabase.rpc("person_digs", { p_user: userId, p_list: list, p_limit: 120 });
  if (error) throw error;
  return (data as Dig[]) ?? [];
}

export async function searchPeople(q: string): Promise<Person[]> {
  const { data, error } = await supabase.rpc("search_people", { p_q: q });
  if (error) throw error;
  return (data as Person[]) ?? [];
}

export async function suggestPeople(limit = 12): Promise<Person[]> {
  const { data, error } = await supabase.rpc("suggest_people", { p_limit: limit });
  if (error) throw error;
  return (data as Person[]) ?? [];
}

export async function myNetwork(which: "following" | "followers"): Promise<Person[]> {
  const { data, error } = await supabase.rpc("my_network", { p_which: which });
  if (error) throw error;
  return (data as Person[]) ?? [];
}

export async function follow(myId: string, target: string) {
  const { error } = await supabase.from("follows").insert({ follower: myId, followee: target });
  if (error && error.code !== "23505") throw error; // já seguia: tudo certo
  if (!error) notify({ kind: "follow", user: target });
}

export async function unfollow(myId: string, target: string) {
  const { error } = await supabase.from("follows").delete().match({ follower: myId, followee: target });
  if (error) throw error;
}

export async function block(target: string) {
  const { error } = await supabase.from("blocks").insert({ blocked: target });
  if (error && error.code !== "23505") throw error;
}

export async function unblock(myId: string, target: string) {
  const { error } = await supabase.from("blocks").delete().match({ blocker: myId, blocked: target });
  if (error) throw error;
}

export async function myBlocks(): Promise<Person[]> {
  const { data, error } = await supabase.rpc("my_blocks");
  if (error) throw error;
  return (data as Person[]) ?? [];
}

// ---------- fixar e enviar ----------
export async function myPin(myId: string, itemId: number): Promise<{ note: string } | null> {
  const { data } = await supabase.from("pins").select("note").match({ user_id: myId, item_id: itemId }).maybeSingle();
  return data;
}

export async function pin(myId: string, itemId: number, note: string) {
  const { error } = await supabase.from("pins").upsert({ user_id: myId, item_id: itemId, note: note.trim().slice(0, 280) }, { onConflict: "user_id,item_id" });
  if (error) throw error;
}

export async function unpin(myId: string, itemId: number) {
  const { error } = await supabase.from("pins").delete().match({ user_id: myId, item_id: itemId });
  if (error) throw error;
}

/** Envia para várias pessoas de uma vez. Quem já tinha recebido este dig de você é ignorado. */
export async function sendTo(myId: string, recipients: string[], itemId: number, note: string): Promise<number> {
  const rows = recipients.map((r) => ({ sender: myId, recipient: r, item_id: itemId, note: note.trim().slice(0, 280) }));
  const { data, error } = await supabase.from("shares").upsert(rows, { onConflict: "sender,recipient,item_id", ignoreDuplicates: true }).select("id");
  if (error) throw error;
  for (const s of data ?? []) notify({ kind: "share", id: s.id as number });
  return data?.length ?? 0;
}

export type Received = Item & {
  share_id: number; created_at: string; seen_at: string | null; note: string;
  sender_handle: string; sender_name: string | null; sender_avatar: string | null;
};

export async function inbox(): Promise<Received[]> {
  const { data, error } = await supabase.rpc("inbox", { p_limit: 200 });
  if (error) throw error;
  return (data as Received[]) ?? [];
}

export async function removeReceived(shareId: number) {
  const { error } = await supabase.from("shares").delete().eq("id", shareId);
  if (error) throw error;
}

// ---------- novidades (ponto na navegação) ----------
export async function unread(): Promise<{ shares: number; followers: number }> {
  const { data } = await supabase.rpc("social_unread");
  const row = ((data as { shares: number; followers: number }[]) ?? [])[0];
  return row ?? { shares: 0, followers: 0 };
}

export const UNREAD_EVENT = "digall:unread";
export async function markSeen() {
  await supabase.rpc("mark_social_seen");
  window.dispatchEvent(new Event(UNREAD_EVENT));
}

// ---------- selo social e pins no feed ----------
export async function badges(itemIds: number[]): Promise<Record<number, Badge>> {
  if (!itemIds.length) return {};
  const { data } = await supabase.rpc("social_badges", { p_items: itemIds });
  const out: Record<number, Badge> = {};
  for (const r of (data as { item_id: number; n: number; people: Badge["people"] }[]) ?? []) out[r.item_id] = { n: r.n, people: r.people ?? [] };
  return out;
}

type PinRow = Item & { pin_note: string; pin_handle: string; pin_name: string | null; pin_avatar: string | null };
export async function feedPins(kind: string, exclude: number[], limit = 1): Promise<(Item & { pin: PinInfo })[]> {
  const { data, error } = await supabase.rpc("feed_pins", { p_kind: kind, p_exclude: exclude, p_limit: limit });
  if (error) return [];
  return ((data as PinRow[]) ?? []).map(({ pin_note, pin_handle, pin_name, pin_avatar, ...it }) => ({
    ...it,
    pin: { handle: pin_handle, name: pin_name, avatar: pin_avatar, note: pin_note },
  }));
}

/** Push na hora (envio ou novo seguidor). Melhor esforço: o servidor confere tudo no banco antes de avisar. */
export function notify(body: { kind: "share"; id: number } | { kind: "follow"; user: string }) {
  fetch("/api/notify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), keepalive: true }).catch(() => {});
}

/** Compartilhar para fora: folha nativa do celular, ou copia o link. Devolve o que aconteceu. */
export async function shareLink(url: string, title: string): Promise<"shared" | "copied" | "cancelled" | "failed"> {
  const full = new URL(url, window.location.origin).href;
  if (navigator.share) {
    try {
      await navigator.share({ title, url: full });
      return "shared";
    } catch (e) {
      if ((e as Error).name === "AbortError") return "cancelled";
    }
  }
  try {
    await navigator.clipboard.writeText(full);
    return "copied";
  } catch {
    return "failed";
  }
}

export function badgeText(b: Badge): string {
  const first = b.people[0];
  if (!first) return "";
  const name = first.name?.split(" ")[0] || `@${first.handle}`;
  return b.n > 1 ? `${name} e +${b.n - 1} que você segue curtiram` : `${name}, que você segue, curtiu`;
}
