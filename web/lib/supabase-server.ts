import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { baseUrl, supabaseAnon } from "@/lib/supabase";

/** Cliente do Supabase no servidor, agindo como a pessoa logada (cookies de sessão): vale o RLS dela. */
export async function serverSupabase() {
  const store = await cookies();
  return createServerClient(baseUrl(process.env.NEXT_PUBLIC_SUPABASE_URL), supabaseAnon(), {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => list.forEach(({ name, value, options }) => store.set(name, value, options)),
    },
  });
}
