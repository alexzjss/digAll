import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { baseUrl, safeNext, supabaseAnon } from "@/lib/supabase";

// Destino do Google e do link por e-mail: troca o código por sessão e volta para onde a pessoa estava.
export async function GET(req: Request) {
  const { searchParams, origin } = new URL(req.url);
  const code = searchParams.get("code");
  const next = safeNext(searchParams.get("next"));
  const fail = (msg: string) => NextResponse.redirect(`${origin}/login?error=${encodeURIComponent(msg)}`);

  const providerError = searchParams.get("error_description") || searchParams.get("error");
  if (providerError) return fail(providerError);
  if (!code) return fail("link_invalido");

  const store = await cookies();
  const supabase = createServerClient(baseUrl(process.env.NEXT_PUBLIC_SUPABASE_URL), supabaseAnon(), {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => list.forEach(({ name, value, options }) => store.set(name, value, options)),
    },
  });
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) return fail(error.message);
  return NextResponse.redirect(`${origin}${next}`);
}
