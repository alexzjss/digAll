import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { baseUrl, safeNext, supabaseAnon } from "@/lib/supabase";

// Renova a sessão (cookies) e barra quem não está logado antes de qualquer página carregar.
export async function middleware(req: NextRequest) {
  if (req.nextUrl.pathname === "/api/feed" || req.nextUrl.pathname === "/api/today") {
    return NextResponse.next();
  }
  let res = NextResponse.next({ request: req });
  const supabase = createServerClient(baseUrl(process.env.NEXT_PUBLIC_SUPABASE_URL), supabaseAnon(), {
    cookies: {
      getAll: () => req.cookies.getAll(),
      setAll(list) {
        list.forEach(({ name, value }) => req.cookies.set(name, value));
        res = NextResponse.next({ request: req });
        list.forEach(({ name, value, options }) => res.cookies.set(name, value, options));
      },
    },
  });
  const { data } = await supabase.auth.getUser();
  const { pathname, search } = req.nextUrl;
  const onLogin = pathname.startsWith("/login");

  if (!data.user && !onLogin) {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.search = `?next=${encodeURIComponent(pathname + search)}`;
    return NextResponse.redirect(url);
  }
  if (data.user && onLogin) {
    const url = req.nextUrl.clone();
    url.pathname = safeNext(req.nextUrl.searchParams.get("next"));
    url.search = "";
    return NextResponse.redirect(url);
  }
  return res;
}

export const config = {
  matcher: ["/((?!auth/callback|privacidade|termos|_next/|icons/|fonts/|sw\\.js|manifest\\.webmanifest|favicon\\.ico).*)"],
};
