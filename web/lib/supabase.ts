import { createClient } from "@supabase/supabase-js";

// Chave anon é pública por design: a segurança vem das políticas RLS no banco.
export const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL || "http://localhost:54321",
  process.env.NEXT_PUBLIC_SUPABASE_ANON || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "public-anon-key",
);

export type FeedItem = {
  item_id: number;
  day: string;
  position: number;
  explore: boolean;
  url: string;
  source: string;
  kind: "paper" | "news" | "video" | "post";
  title: string;
  summary: string | null;
  author: string | null;
  published_at: string | null;
  rating: -1 | 1 | null;
};
