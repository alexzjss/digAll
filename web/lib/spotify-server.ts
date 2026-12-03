// Spotify no servidor do app: OAuth e a playlist "digAll" (onde os 👍 em músicas são guardados).
// O client secret e o refresh token nunca chegam ao navegador.
//
// Escopos mínimos: user-top-read (o pipeline lê os seus top artistas para sugerir músicas) e
// playlist-modify-private (criar e alimentar a playlist privada "digAll").
// O player usa o embed do Spotify (iframe) e não precisa de escopo nenhum.

export const SPOTIFY_SCOPES = "user-top-read playlist-modify-private";
const ACCOUNTS = "https://accounts.spotify.com";
const API = "https://api.spotify.com/v1";
export const STATE_COOKIE = "digall_sp_state";

export type SpotifyConfig = { id: string; secret: string };

export function spotifyConfig(): SpotifyConfig | null {
  const id = (process.env.SPOTIFY_CLIENT_ID || "").trim();
  const secret = (process.env.SPOTIFY_CLIENT_SECRET || "").trim();
  return id && secret ? { id, secret } : null;
}

/** A URL de retorno precisa estar cadastrada igualzinha no painel do Spotify (https, ou http://127.0.0.1 em dev). */
export function redirectUri(origin: string): string {
  return (process.env.SPOTIFY_REDIRECT_URI || "").trim() || `${origin}/api/spotify/callback`;
}

export function authorizeUrl(cfg: SpotifyConfig, origin: string, state: string): string {
  const q = new URLSearchParams({
    response_type: "code", client_id: cfg.id, scope: SPOTIFY_SCOPES, redirect_uri: redirectUri(origin), state,
  });
  return `${ACCOUNTS}/authorize?${q}`;
}

export class Revoked extends Error {}

type Fetch = typeof fetch;

async function token(cfg: SpotifyConfig, body: Record<string, string>, f: Fetch = fetch) {
  const r = await f(`${ACCOUNTS}/api/token`, {
    method: "POST",
    headers: {
      authorization: `Basic ${Buffer.from(`${cfg.id}:${cfg.secret}`).toString("base64")}`,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams(body),
  });
  const j = await r.json().catch(() => ({}));
  if (r.status === 400 && j.error === "invalid_grant") throw new Revoked();
  if (!r.ok) throw new Error(`spotify token ${r.status}`);
  return j as { access_token: string; refresh_token?: string; scope?: string };
}

export const exchangeCode = (cfg: SpotifyConfig, code: string, origin: string, f?: Fetch) =>
  token(cfg, { grant_type: "authorization_code", code, redirect_uri: redirectUri(origin) }, f);

export const refreshAccess = (cfg: SpotifyConfig, refresh: string, f?: Fetch) =>
  token(cfg, { grant_type: "refresh_token", refresh_token: refresh }, f);

async function api(access: string, path: string, init: RequestInit = {}, f: Fetch = fetch) {
  const r = await f(`${API}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${access}`, "content-type": "application/json", ...(init.headers ?? {}) },
  });
  const j = r.status === 204 ? {} : await r.json().catch(() => ({}));
  return { status: r.status, ok: r.ok, body: j as Record<string, unknown> };
}

export async function me(access: string, f?: Fetch) {
  const r = await api(access, "/me", {}, f);
  if (!r.ok) throw new Error(`spotify /me ${r.status}`);
  return { id: String(r.body.id), name: (r.body.display_name as string | null) || String(r.body.id) };
}

/** Cria a playlist privada "digAll" na conta da pessoa. */
export async function createPlaylist(access: string, f?: Fetch): Promise<string> {
  const body = JSON.stringify({ name: "digAll", public: false, description: "Músicas que você curtiu no digest do digAll." });
  let r = await api(access, "/me/playlists", { method: "POST", body }, f);
  if (r.status === 404 || r.status === 405) {
    // rota antiga (antes da migração de fev/2026): precisa do id do usuário
    const { id } = await me(access, f);
    r = await api(access, `/users/${id}/playlists`, { method: "POST", body }, f);
  }
  if (!r.ok || !r.body.id) throw new Error(`spotify criar playlist ${r.status}`);
  return String(r.body.id);
}

/** Adiciona/remove uma faixa. A rota nova é /items; cai para /tracks se o Spotify ainda a aceitar só assim. */
export async function setTrack(access: string, playlistId: string, trackId: string, add: boolean, f?: Fetch) {
  const uri = `spotify:track:${trackId}`;
  const call = (seg: "items" | "tracks") =>
    api(
      access,
      `/playlists/${playlistId}/${seg}`,
      add
        ? { method: "POST", body: JSON.stringify({ uris: [uri] }) }
        : { method: "DELETE", body: JSON.stringify(seg === "items" ? { items: [{ uri }] } : { tracks: [{ uri }] }) },
      f,
    );
  let r = await call("items");
  if (r.status === 404 && playlistId) {
    const legacy = await call("tracks");
    // 404 nos dois = a playlist não existe mais (a pessoa a apagou)
    r = legacy.status === 404 ? r : legacy;
  }
  return r;
}

export function trackIdFromUrl(url: unknown): string | null {
  const m = typeof url === "string" ? /^https:\/\/open\.spotify\.com\/track\/([A-Za-z0-9]{10,30})(?:[/?#]|$)/.exec(url) : null;
  return m ? m[1] : null;
}
