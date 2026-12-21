export type Kind = "news" | "paper" | "video" | "book";
export const CATEGORIES: Kind[] = ["news", "paper", "video", "book"];
export type ItemKind = Kind | "music";
export type Rating = -1 | 1 | null;

/** Um item como o app o mostra (feed_view, next_items ou liked_view). */
export type Item = {
  item_id: number;
  url: string;
  source: string;
  kind: ItemKind;
  title: string;
  summary: string | null;
  author: string | null;
  published_at: string | null;
  image_url: string | null;
  explore?: boolean;
  rating?: Rating;
  reason?: string;
  policy?: "exploit" | "thompson" | "trending" | "developing" | "social" | "fresh";
  story_n_sources?: number;
  pop_likes?: number | null;
  pop_readers_24h?: number | null;
  new_since_last_open?: boolean;
  surprise?: boolean;
  pin?: { handle: string; name: string | null; avatar: string | null; note: string };
};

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
export type Received = Item & {
  share_id: number;
  created_at: string;
  seen_at: string | null;
  note: string;
  sender_handle: string;
  sender_name: string | null;
  sender_avatar: string | null;
};
