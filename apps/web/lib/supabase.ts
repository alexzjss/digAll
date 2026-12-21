import { createBrowserClient } from "@supabase/ssr";

export { CATEGORIES } from "@digall/core";
export type { Item, ItemKind, Kind, Rating } from "@digall/core";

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
