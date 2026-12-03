import { createBrowserClient } from "@supabase/ssr";

// Chave anon é pública por design: a segurança vem das políticas RLS no banco.
// Usa só a raiz da URL: ignora caminhos/barras coladas por engano (ex.: /rest/v1/).
export function baseUrl(raw?: string) {
  try {
    return new URL((raw || "").trim().replace(/^["']|["']$/g, "")).origin;
  } catch {
    return "http://localhost:54321";
  }
}

export const supabaseAnon = () =>
  (process.env.NEXT_PUBLIC_SUPABASE_ANON || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "public-anon-key").trim();

// Cliente de navegador com sessão em cookies: o middleware lê os mesmos cookies para proteger as rotas.
export const supabase = createBrowserClient(baseUrl(process.env.NEXT_PUBLIC_SUPABASE_URL), supabaseAnon());

export type Kind = "news" | "paper" | "video" | "book";
export const CATEGORIES: Kind[] = ["news", "paper", "video", "book"];
/** Música não é categoria (sem aba nem feed infinito): são 1–3 faixas por dia dentro do digest. */
export type ItemKind = Kind | "music";
export type Rating = -1 | 1 | null;

/** Um item como o app o mostra (vem do digest `feed_view`, do feed infinito `next_items` ou de `liked_view`). */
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
};

/** `spotify_status()`: a conexão da pessoa com o Spotify, sem nunca expor o token. */
export async function spotifyStatus(): Promise<{ connected: boolean; name: string | null }> {
  const { data } = await supabase.rpc("spotify_status");
  const row = (data as { connected: boolean; display_name: string | null }[] | null)?.[0];
  return { connected: !!row?.connected, name: row?.display_name ?? null };
}

/** O middleware já barra quem não tem sessão; isto é a rede de segurança (sessão expirada com a aba aberta). */
export async function requireUser(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  const uid = data.session?.user.id ?? null;
  if (!uid) window.location.href = `/login?next=${encodeURIComponent(window.location.pathname)}`;
  return uid;
}

/** Só caminhos internos: evita open redirect via ?next=https://outro-site. */
export function safeNext(next: string | null | undefined): string {
  return next && /^\/(?![/\\])/.test(next) ? next : "/";
}
