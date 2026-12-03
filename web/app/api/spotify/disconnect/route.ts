import { NextResponse } from "next/server";
import { serverSupabase } from "@/lib/supabase-server";

// Apaga o token guardado. (Para revogar também no Spotify: spotify.com/account/apps.)
export async function POST() {
  const supabase = await serverSupabase();
  const { error } = await supabase.rpc("delete_spotify_connection");
  return error ? NextResponse.json({ error: "db" }, { status: 500 }) : NextResponse.json({ ok: true });
}
