import { CATEGORIES, type RankPolicy } from "@digall/core";
import { NextResponse } from "next/server";
import { authenticateRankRequest } from "@/lib/rank-auth";
import { insertImpressions, rankPage } from "@/lib/rank-serving";
import { corsPreflight, withCors } from "@/lib/cors";

export const runtime = "nodejs";
const methods = "POST, OPTIONS";

function respond(request: Request, payload: unknown, init?: ResponseInit) {
  return withCors(request, NextResponse.json(payload, init), methods);
}

type Body = {
  kind?: unknown;
  exclude?: unknown;
  session_likes?: unknown;
  session_dislikes?: unknown;
};

function idList(value: unknown, limit: number): number[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > limit) return null;
  return value.every((id) => Number.isSafeInteger(id) && id > 0) ? (value as number[]) : null;
}

export async function POST(request: Request) {
  const auth = await authenticateRankRequest(request);
  if (!auth) return respond(request, { error: "unauthenticated" }, { status: 401 });

  let body: Body;
  try {
    const payload: unknown = await request.json();
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      return respond(request, { error: "bad request" }, { status: 400 });
    }
    body = payload as Body;
  } catch {
    return respond(request, { error: "bad request" }, { status: 400 });
  }

  const kind =
    body.kind === undefined || body.kind === null || body.kind === "all"
      ? body.kind === "all"
        ? "all"
        : null
      : typeof body.kind === "string" && CATEGORIES.includes(body.kind as (typeof CATEGORIES)[number])
        ? body.kind
        : undefined;
  const exclude = idList(body.exclude, 2000);
  const sessionLikes = idList(body.session_likes, 100);
  const sessionDislikes = idList(body.session_dislikes, 100);
  if (kind === undefined || exclude === null || sessionLikes === null || sessionDislikes === null) {
    return respond(request, { error: "bad request" }, { status: 400 });
  }

  try {
    const { items, modelVersion } = await rankPage(auth.client, auth.user.id, {
      kind,
      exclude,
      sessionLikes,
      sessionDislikes,
      mixed: kind === null || kind === "all",
      limit: 8,
    });
    await insertImpressions(auth.client, auth.user.id, items, "feed", modelVersion);
    return respond(request,
      items.map((item) => ({
        item_id: item.item_id,
        url: item.url,
        source: item.source,
        kind: item.kind,
        title: item.title,
        summary: item.summary ?? null,
        author: item.author ?? null,
        published_at: item.published_at ?? null,
        image_url: item.image_url ?? null,
        rating: null,
        explore: item.policy === "thompson",
        reason: item.reason,
        policy: item.policy as RankPolicy,
        story_n_sources: item.story_n_sources ?? 1,
        pop_likes: item.pop_likes ?? null,
        pop_readers_24h: item.pop_readers_24h ?? null,
      })),
    );
  } catch {
    return respond(request, { error: "feed_unavailable" }, { status: 500 });
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, methods);
}
