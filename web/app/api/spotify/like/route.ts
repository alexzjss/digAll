import { NextResponse } from "next/server";
import { serverSupabase } from "@/lib/supabase-server";
import { createPlaylist, refreshAccess, Revoked, setTrack, spotifyConfig, trackIdFromUrl } from "@/lib/spotify-server";

// 👍 numa música → entra na playlist privada "digAll" da pessoa; desfazer → sai.
// 401 = sem conexão (ou o Spotify recusou o acesso): o app para de tentar e o perfil mostra "conectar".
export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const trackId = trackIdFromUrl(body?.url);
  if (!trackId || typeof body?.like !== "boolean") return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const cfg = spotifyConfig();
  if (!cfg) return NextResponse.json({ error: "unconfigured" }, { status: 503 });

  const supabase = await serverSupabase();
  const { data } = await supabase.rpc("spotify_credentials");
  const cred = (data as { refresh_token: string; playlist_id: string | null }[] | null)?.[0];
  if (!cred) return NextResponse.json({ error: "not_connected" }, { status: 401 });

  try {
    const t = await refreshAccess(cfg, cred.refresh_token);
    if (t.refresh_token && t.refresh_token !== cred.refresh_token) await supabase.rpc("update_spotify_connection", { p_refresh_token: t.refresh_token });

    let playlist = cred.playlist_id;
    if (!playlist) {
      if (!body.like) return NextResponse.json({ ok: true }); // nada para remover: a playlist nunca existiu
      playlist = await createPlaylist(t.access_token);
      await supabase.rpc("update_spotify_connection", { p_playlist_id: playlist });
    }
    let r = await setTrack(t.access_token, playlist, trackId, body.like);
    if (r.status === 404 && body.like) {
      // a pessoa apagou a playlist no Spotify: cria outra e tenta de novo
      playlist = await createPlaylist(t.access_token);
      await supabase.rpc("update_spotify_connection", { p_playlist_id: playlist });
      r = await setTrack(t.access_token, playlist, trackId, true);
    }
    // remover de uma playlist que não existe mais já é o resultado desejado
    if (!r.ok && !(r.status === 404 && !body.like)) return NextResponse.json({ error: "spotify", status: r.status }, { status: 502 });
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof Revoked) {
      await supabase.rpc("update_spotify_connection", { p_revoked: true });
      return NextResponse.json({ error: "revoked" }, { status: 401 });
    }
    return NextResponse.json({ error: "spotify" }, { status: 502 });
  }
}
