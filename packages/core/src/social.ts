import type { SupabaseClient } from "@supabase/supabase-js";
import type { Badge, Dig, Item, ListKind, Person, PinInfo, Profile, Received } from "./types";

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

export async function getProfile(client: SupabaseClient, handle: string): Promise<Profile | null> {
  const { data, error } = await client.rpc("social_profile", { p_handle: handle });
  if (error) throw error;
  return ((data as Profile[]) ?? [])[0] ?? null;
}

export async function personDigs(client: SupabaseClient, userId: string, list: ListKind): Promise<Dig[]> {
  const { data, error } = await client.rpc("person_digs", { p_user: userId, p_list: list, p_limit: 120 });
  if (error) throw error;
  return (data as Dig[]) ?? [];
}

export async function searchPeople(client: SupabaseClient, q: string): Promise<Person[]> {
  const { data, error } = await client.rpc("search_people", { p_q: q });
  if (error) throw error;
  return (data as Person[]) ?? [];
}

export async function suggestPeople(client: SupabaseClient, limit = 12): Promise<Person[]> {
  const { data, error } = await client.rpc("suggest_people", { p_limit: limit });
  if (error) throw error;
  return (data as Person[]) ?? [];
}

export async function myNetwork(client: SupabaseClient, which: "following" | "followers"): Promise<Person[]> {
  const { data, error } = await client.rpc("my_network", { p_which: which });
  if (error) throw error;
  return (data as Person[]) ?? [];
}

export async function follow(client: SupabaseClient, myId: string, target: string, onFollow?: () => void) {
  const { error } = await client.from("follows").insert({ follower: myId, followee: target });
  if (error && error.code !== "23505") throw error;
  if (!error) onFollow?.();
}

export async function unfollow(client: SupabaseClient, myId: string, target: string) {
  const { error } = await client.from("follows").delete().match({ follower: myId, followee: target });
  if (error) throw error;
}

export async function block(client: SupabaseClient, target: string) {
  const { error } = await client.from("blocks").insert({ blocked: target });
  if (error && error.code !== "23505") throw error;
}

export async function unblock(client: SupabaseClient, myId: string, target: string) {
  const { error } = await client.from("blocks").delete().match({ blocker: myId, blocked: target });
  if (error) throw error;
}

export async function myBlocks(client: SupabaseClient): Promise<Person[]> {
  const { data, error } = await client.rpc("my_blocks");
  if (error) throw error;
  return (data as Person[]) ?? [];
}

export async function myPin(client: SupabaseClient, myId: string, itemId: number): Promise<{ note: string } | null> {
  const { data } = await client.from("pins").select("note").match({ user_id: myId, item_id: itemId }).maybeSingle();
  return data;
}

export async function pin(client: SupabaseClient, myId: string, itemId: number, note: string) {
  const { error } = await client.from("pins").upsert({ user_id: myId, item_id: itemId, note: note.trim().slice(0, 280) }, { onConflict: "user_id,item_id" });
  if (error) throw error;
}

export async function unpin(client: SupabaseClient, myId: string, itemId: number) {
  const { error } = await client.from("pins").delete().match({ user_id: myId, item_id: itemId });
  if (error) throw error;
}

/** Envia para várias pessoas de uma vez. Quem já tinha recebido este dig de você é ignorado. */
export async function sendTo(
  client: SupabaseClient,
  myId: string,
  recipients: string[],
  itemId: number,
  note: string,
  onSent?: (shareId: number) => void,
): Promise<number> {
  const rows = recipients.map((r) => ({ sender: myId, recipient: r, item_id: itemId, note: note.trim().slice(0, 280) }));
  const { data, error } = await client.from("shares").upsert(rows, { onConflict: "sender,recipient,item_id", ignoreDuplicates: true }).select("id");
  if (error) throw error;
  for (const s of data ?? []) onSent?.(s.id);
  return data?.length ?? 0;
}

export async function inbox(client: SupabaseClient): Promise<Received[]> {
  const { data, error } = await client.rpc("inbox", { p_limit: 200 });
  if (error) throw error;
  return (data as Received[]) ?? [];
}

export async function removeReceived(client: SupabaseClient, shareId: number) {
  const { error } = await client.from("shares").delete().eq("id", shareId);
  if (error) throw error;
}

export async function unread(client: SupabaseClient): Promise<{ shares: number; followers: number }> {
  const { data } = await client.rpc("social_unread");
  const row = ((data as { shares: number; followers: number }[]) ?? [])[0];
  return row ?? { shares: 0, followers: 0 };
}

export async function markSeen(client: SupabaseClient) {
  await client.rpc("mark_social_seen");
}

export async function badges(client: SupabaseClient, itemIds: number[]): Promise<Record<number, Badge>> {
  if (!itemIds.length) return {};
  const { data } = await client.rpc("social_badges", { p_items: itemIds });
  const out: Record<number, Badge> = {};
  for (const r of (data as { item_id: number; n: number; people: Badge["people"] }[]) ?? []) out[r.item_id] = { n: r.n, people: r.people ?? [] };
  return out;
}

type PinRow = Item & { pin_note: string; pin_handle: string; pin_name: string | null; pin_avatar: string | null };
export async function feedPins(client: SupabaseClient, kind: string, exclude: number[], limit = 1): Promise<(Item & { pin: PinInfo })[]> {
  const { data, error } = await client.rpc("feed_pins", { p_kind: kind, p_exclude: exclude, p_limit: limit });
  if (error) return [];
  return ((data as PinRow[]) ?? []).map(({ pin_note, pin_handle, pin_name, pin_avatar, ...it }) => ({
    ...it,
    pin: { handle: pin_handle, name: pin_name, avatar: pin_avatar, note: pin_note },
  }));
}

export function badgeText(b: Badge): string {
  const first = b.people[0];
  if (!first) return "";
  const name = first.name?.split(" ")[0] || `@${first.handle}`;
  return b.n > 1 ? `${name} e +${b.n - 1} que você segue curtiram` : `${name}, que você segue, curtiu`;
}
