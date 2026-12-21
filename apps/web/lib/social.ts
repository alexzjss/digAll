"use client";
import { supabase } from "./supabase";
import {
  badges as loadBadges,
  block as addBlock,
  feedPins as loadFeedPins,
  follow as addFollow,
  getProfile as loadProfile,
  inbox as loadInbox,
  markSeen as markSocialSeen,
  myBlocks as loadMyBlocks,
  myNetwork as loadMyNetwork,
  myPin as loadMyPin,
  personDigs as loadPersonDigs,
  pin as pinItem,
  removeReceived as removeReceivedItem,
  searchPeople as findPeople,
  sendTo as sendDig,
  suggestPeople as loadSuggestions,
  unfollow as removeFollow,
  unblock as removeBlock,
  unread as loadUnread,
  unpin as unpinItem,
} from "@digall/core";
import type { Badge, Dig, ListKind, Person, Profile, Received } from "@digall/core";

export {
  badgeText,
  digUrl,
  HANDLE_RE,
  handleProblem,
  profileUrl,
  type Badge,
  type Dig,
  type ListKind,
  type Person,
  type Profile,
  type Received,
} from "@digall/core";

export const getProfile = (handle: string): Promise<Profile | null> => loadProfile(supabase, handle);
export const personDigs = (userId: string, list: ListKind): Promise<Dig[]> => loadPersonDigs(supabase, userId, list);
export const searchPeople = (query: string): Promise<Person[]> => findPeople(supabase, query);
export const suggestPeople = (limit = 12): Promise<Person[]> => loadSuggestions(supabase, limit);
export const myNetwork = (which: "following" | "followers"): Promise<Person[]> => loadMyNetwork(supabase, which);

export async function follow(myId: string, target: string) {
  await addFollow(supabase, myId, target, () => notify({ kind: "follow", user: target }));
}

export const unfollow = (myId: string, target: string) => removeFollow(supabase, myId, target);
export const block = (target: string) => addBlock(supabase, target);
export const unblock = (myId: string, target: string) => removeBlock(supabase, myId, target);
export const myBlocks = (): Promise<Person[]> => loadMyBlocks(supabase);
export const myPin = (myId: string, itemId: number): Promise<{ note: string } | null> => loadMyPin(supabase, myId, itemId);
export const pin = (myId: string, itemId: number, note: string) => pinItem(supabase, myId, itemId, note);
export const unpin = (myId: string, itemId: number) => unpinItem(supabase, myId, itemId);

export function sendTo(myId: string, recipients: string[], itemId: number, note: string): Promise<number> {
  return sendDig(supabase, myId, recipients, itemId, note, (id) => notify({ kind: "share", id }));
}

export const inbox = (): Promise<Received[]> => loadInbox(supabase);
export const removeReceived = (shareId: number) => removeReceivedItem(supabase, shareId);
export const unread = (): Promise<{ shares: number; followers: number }> => loadUnread(supabase);

export const UNREAD_EVENT = "digall:unread";
export async function markSeen() {
  await markSocialSeen(supabase);
  window.dispatchEvent(new Event(UNREAD_EVENT));
}

export const badges = (itemIds: number[]): Promise<Record<number, Badge>> => loadBadges(supabase, itemIds);
export const feedPins = (kind: string, exclude: number[], limit = 1) => loadFeedPins(supabase, kind, exclude, limit);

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
