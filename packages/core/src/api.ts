import type { Item, Kind } from "./types";
import type { RankPolicy } from "./rank/types";

export type FeedItem = Item & {
  reason?: string;
  policy?: RankPolicy;
  story_n_sources?: number;
};

export type FeedPageParams = {
  kind: Kind | "all" | null;
  exclude?: number[];
  session_likes?: number[];
  session_dislikes?: number[];
};

function endpoint(baseUrl: string, path: string): string {
  return baseUrl ? new URL(path, baseUrl).toString() : path;
}

async function responseItems(response: Response): Promise<FeedItem[]> {
  const payload: unknown = await response.json();
  if (!response.ok) {
    const message =
      payload && typeof payload === "object" && "error" in payload
        ? String((payload as { error: unknown }).error)
        : `Request failed (${response.status})`;
    throw new Error(message);
  }
  const items =
    Array.isArray(payload)
      ? payload
      : payload && typeof payload === "object" && "items" in payload
        ? (payload as { items: unknown }).items
        : null;
  if (!Array.isArray(items)) throw new Error("Invalid feed response");
  return items as FeedItem[];
}

function authHeaders(token: string | null): Record<string, string> {
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export async function fetchFeedPage(
  baseUrl: string,
  token: string | null,
  params: FeedPageParams,
): Promise<FeedItem[]> {
  const response = await fetch(endpoint(baseUrl, "/api/feed"), {
    method: "POST",
    credentials: "include",
    headers: { ...authHeaders(token), "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  return responseItems(response);
}

export async function fetchToday(baseUrl: string, token: string | null): Promise<FeedItem[]> {
  const response = await fetch(endpoint(baseUrl, "/api/today"), {
    credentials: "include",
    headers: authHeaders(token),
  });
  return responseItems(response);
}
