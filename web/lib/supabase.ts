import { createClient } from "@supabase/supabase-js";

// Chave anon é pública por design: a segurança vem das políticas RLS no banco.
// Usa só a raiz da URL: ignora caminhos/barras coladas por engano (ex.: /rest/v1/).
function baseUrl(raw?: string) {
  try {
    return new URL((raw || "").trim().replace(/^["']|["']$/g, "")).origin;
  } catch {
    return "http://localhost:54321";
  }
}

export const supabase = createClient(
  baseUrl(process.env.NEXT_PUBLIC_SUPABASE_URL),
  (process.env.NEXT_PUBLIC_SUPABASE_ANON || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "public-anon-key").trim(),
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
  image_url: string | null;
  rating: -1 | 1 | null;
};
