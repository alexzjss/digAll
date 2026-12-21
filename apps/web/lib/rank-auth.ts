import { createServerClient } from "@supabase/ssr";
import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { baseUrl, supabaseAnon } from "./supabase";

export type AuthenticatedSupabase = { client: SupabaseClient; user: User };

export async function authenticateRankRequest(request: Request): Promise<AuthenticatedSupabase | null> {
  const url = baseUrl(process.env.NEXT_PUBLIC_SUPABASE_URL);
  const anonKey = supabaseAnon();
  const authorization = request.headers.get("authorization");
  const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];

  if (authorization && !token) return null;
  if (token) {
    const client = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const { data, error } = await client.auth.getUser(token);
    return !error && data.user ? { client, user: data.user } : null;
  }

  const store = await cookies();
  const client = createServerClient(url, anonKey, {
    cookies: {
      getAll: () => store.getAll(),
      setAll(values) {
        try {
          values.forEach(({ name, value, options }) => store.set(name, value, options));
        } catch {
          return;
        }
      },
    },
  });
  const { data, error } = await client.auth.getUser();
  return !error && data.user ? { client, user: data.user } : null;
}
