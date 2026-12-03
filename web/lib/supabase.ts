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

export type Kind = "news" | "paper" | "video" | "book";
export const CATEGORIES: Kind[] = ["news", "paper", "video", "book"];
export type Rating = -1 | 1 | null;

/** Um item como o app o mostra (vem do digest `feed_view`, do feed infinito `next_items` ou de `liked_view`). */
export type Item = {
  item_id: number;
  url: string;
  source: string;
  kind: Kind;
  title: string;
  summary: string | null;
  author: string | null;
  published_at: string | null;
  image_url: string | null;
  explore?: boolean;
  rating?: Rating;
};

/** Sai para a tela de login se não houver sessão. */
export async function requireUser(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  const uid = data.session?.user.id ?? null;
  if (!uid) window.location.href = "/login";
  return uid;
}
