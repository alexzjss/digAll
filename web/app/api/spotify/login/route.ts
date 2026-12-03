import { NextResponse } from "next/server";
import { authorizeUrl, spotifyConfig, STATE_COOKIE } from "@/lib/spotify-server";

// Começa a conexão com o Spotify. Só chega aqui quem está logado (o middleware barra o resto).
export async function GET(req: Request) {
  const { origin } = new URL(req.url);
  const cfg = spotifyConfig();
  if (!cfg) return NextResponse.redirect(`${origin}/perfil?spotify=unconfigured`);
  const state = crypto.randomUUID();
  const res = NextResponse.redirect(authorizeUrl(cfg, origin, state));
  res.cookies.set(STATE_COOKIE, state, { httpOnly: true, sameSite: "lax", secure: origin.startsWith("https:"), maxAge: 600, path: "/api/spotify" });
  return res;
}
