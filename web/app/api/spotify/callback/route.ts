import { NextResponse } from "next/server";
import { serverSupabase } from "@/lib/supabase-server";
import { exchangeCode, me, spotifyConfig, STATE_COOKIE } from "@/lib/spotify-server";

// Volta do Spotify: troca o código por tokens, guarda o refresh token (só o servidor e o pipeline o leem).
export async function GET(req: Request) {
  const { searchParams, origin } = new URL(req.url);
  const back = (s: string) => {
    const res = NextResponse.redirect(`${origin}/perfil?spotify=${s}`);
    res.cookies.delete({ name: STATE_COOKIE, path: "/api/spotify" });
    return res;
  };
  const cookieState = req.headers.get("cookie")?.split(/;\s*/).find((c) => c.startsWith(`${STATE_COOKIE}=`))?.split("=")[1];
  const code = searchParams.get("code");
  const cfg = spotifyConfig();
  if (!cfg) return back("unconfigured");
  if (searchParams.get("error")) return back("denied");
  if (!code || !cookieState || cookieState !== searchParams.get("state")) return back("invalid");

  try {
    const t = await exchangeCode(cfg, code, origin);
    if (!t.refresh_token) return back("error");
    const profile = await me(t.access_token);
    const supabase = await serverSupabase();
    const { error } = await supabase.rpc("save_spotify_connection", {
      p_spotify_user_id: profile.id, p_display_name: profile.name, p_refresh_token: t.refresh_token, p_scope: t.scope ?? null,
    });
    return back(error ? "error" : "ok");
  } catch {
    return back("error");
  }
}
