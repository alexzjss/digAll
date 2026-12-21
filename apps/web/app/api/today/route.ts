import { CATEGORIES } from "@digall/core";
import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { authenticateRankRequest } from "@/lib/rank-auth";
import { insertImpressions, rankPage } from "@/lib/rank-serving";
import { corsPreflight, withCors } from "@/lib/cors";

export const runtime = "nodejs";
const methods = "GET, OPTIONS";

function respond(request: Request, payload: unknown, init?: ResponseInit) {
  return withCors(request, NextResponse.json(payload, init), methods);
}

type DigestRow = {
  item_id: number;
  kind: string;
  explore?: boolean;
  [key: string]: unknown;
};

function localDay(date: Date, timezone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const value = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${value("year")}-${value("month")}-${value("day")}`;
}

async function markFirstOpen(client: SupabaseClient, userId: string, day: string) {
  const now = new Date().toISOString();
  const { error: insertError } = await client
    .from("daily_activity")
    .insert({ user_id: userId, day, first_open: now });
  if (insertError && insertError.code !== "23505") throw new Error(insertError.message);

  const { error: updateError } = await client
    .from("daily_activity")
    .update({ first_open: now })
    .eq("user_id", userId)
    .eq("day", day)
    .is("first_open", null);
  if (updateError) throw new Error(updateError.message);
}

async function digestRows(client: SupabaseClient): Promise<DigestRow[]> {
  const { data, error } = await client.rpc("today_digest");
  if (error) throw new Error(error.message);
  return (data ?? []) as DigestRow[];
}

async function addRankMetadata(
  client: SupabaseClient,
  userId: string,
  rows: DigestRow[],
  previousOpen: string | null,
) {
  if (!rows.length) return rows;
  const ids = rows.map((row) => row.item_id);
  const [impressions, items, context] = await Promise.all([
    client
      .from("impressions")
      .select("item_id, policy, reason, served_at")
      .eq("user_id", userId)
      .eq("surface", "today")
      .in("item_id", ids)
      .order("served_at", { ascending: false }),
    client.from("items").select("id, story_id, fetched_at").in("id", ids),
    client.rpc("rank_candidate_context", { p_item_ids: ids }),
  ]);
  if (impressions.error) throw new Error(impressions.error.message);
  if (items.error) throw new Error(items.error.message);
  if (context.error) throw new Error(context.error.message);
  const storyIds = [...new Set((items.data ?? []).map((item) => item.story_id).filter(Boolean))] as number[];
  const [stories, storyItems] = await Promise.all([
    storyIds.length > 0
      ? client.from("stories").select("id, n_sources").in("id", storyIds)
      : Promise.resolve({ data: [], error: null }),
    storyIds.length > 0 && previousOpen
      ? client.from("items").select("story_id, fetched_at").in("story_id", storyIds).gt("fetched_at", previousOpen)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (stories.error) throw new Error(stories.error.message);
  if (storyItems.error) throw new Error(storyItems.error.message);

  const impressionByItem = new Map<number, { policy: string; reason: string }>();
  for (const row of impressions.data ?? []) {
    if (!impressionByItem.has(Number(row.item_id))) {
      impressionByItem.set(Number(row.item_id), { policy: row.policy, reason: row.reason });
    }
  }
  const storyByItem = new Map<number, number>();
  const sourceCount = new Map((stories.data ?? []).map((story) => [Number(story.id), Number(story.n_sources)]));
  for (const item of items.data ?? []) {
    storyByItem.set(Number(item.id), item.story_id ? sourceCount.get(Number(item.story_id)) ?? 1 : 1);
  }
  const rankContextByItem = new Map(
    ((context.data ?? []) as {
      item_id: number;
      pop_likes: number | string | null;
      pop_readers_24h: number | string | null;
      story_n_sources: number | null;
    }[]).map((item) => [Number(item.item_id), item]),
  );
  const newStoryKeys = new Set<string>();
  if (previousOpen) {
    for (const item of items.data ?? []) {
      const key = item.story_id ? `story:${item.story_id}` : `item:${item.id}`;
      if (item.fetched_at && new Date(item.fetched_at) > new Date(previousOpen)) newStoryKeys.add(key);
    }
    for (const item of storyItems.data ?? []) {
      if (item.story_id) newStoryKeys.add(`story:${item.story_id}`);
    }
  }
  const seenNewStories = new Set<string>();

  return rows.map((row) => {
    const rank = impressionByItem.get(Number(row.item_id));
    const popularity = rankContextByItem.get(Number(row.item_id));
    const popLikes = popularity?.pop_likes == null ? null : Number(popularity.pop_likes);
    const popReaders = popularity?.pop_readers_24h == null ? null : Number(popularity.pop_readers_24h);
    const item = (items.data ?? []).find((candidate) => Number(candidate.id) === Number(row.item_id));
    const storyKey = item?.story_id ? `story:${item.story_id}` : `item:${row.item_id}`;
    const isNew = newStoryKeys.has(storyKey) && !seenNewStories.has(storyKey);
    if (isNew) seenNewStories.add(storyKey);
    return {
      ...row,
      reason: rank?.reason,
      policy: rank?.policy ?? (row.explore ? "thompson" : "exploit"),
      story_n_sources: popularity?.story_n_sources ?? storyByItem.get(Number(row.item_id)) ?? 1,
      pop_likes: Number.isFinite(popLikes) ? popLikes : null,
      pop_readers_24h: Number.isFinite(popReaders) ? popReaders : null,
      new_since_last_open: isNew,
    };
  });
}

export async function GET(request: Request) {
  const auth = await authenticateRankRequest(request);
  if (!auth) return respond(request, { error: "unauthenticated" }, { status: 401 });

  try {
    const { client, user } = auth;
    const { data: profile, error: profileError } = await client
      .from("profiles")
      .select("categories, tz")
      .eq("id", user.id)
      .maybeSingle();
    if (profileError) throw new Error(profileError.message);
    const day = localDay(new Date(), profile?.tz ?? "America/Sao_Paulo");
    const { data: previousActivity, error: activityError } = await client
      .from("daily_activity")
      .select("first_open")
      .eq("user_id", user.id)
      .not("first_open", "is", null)
      .order("day", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (activityError) throw new Error(activityError.message);
    await markFirstOpen(client, user.id, day);

    const activeCategories = CATEGORIES.filter((kind) =>
      ((profile?.categories as string[] | null) ?? CATEGORIES).includes(kind),
    );
    const categories = activeCategories.length ? activeCategories : CATEGORIES;
    const existing = await digestRows(client);
    const missing = categories.filter((kind) => !existing.some((row) => row.kind === kind));
    if (!missing.length) {
      return respond(request, await addRankMetadata(client, user.id, existing, previousActivity?.first_open ?? null));
    }
    const selected: { item: Awaited<ReturnType<typeof rankPage>>["items"][number]; modelVersion: string; position: number }[] = [];

    const { data: lastPosition, error: positionError } = await client
      .from("feed")
      .select("position")
      .eq("user_id", user.id)
      .eq("day", day)
      .order("position", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (positionError) throw new Error(positionError.message);
    let position = typeof lastPosition?.position === "number" ? lastPosition.position : -1;

    for (const kind of missing) {
      position += 1;
      const page = await rankPage(client, user.id, {
        kind,
        exclude: [...existing.map((row) => row.item_id), ...selected.map(({ item }) => item.item_id)],
        sessionLikes: [],
        sessionDislikes: [],
        mixed: false,
        limit: 1,
      });
      const item = page.items[0];
      if (item) selected.push({ item, modelVersion: page.modelVersion, position });
    }

    if (selected.length) {
      const { error: feedError } = await client.from("feed").upsert(
        selected.map(({ item, position }) => ({
          user_id: user.id,
          item_id: item.item_id,
          day,
          position,
          score: item.finalScore,
          explore: item.policy === "thompson",
        })),
        { onConflict: "user_id,item_id", ignoreDuplicates: true },
      );
      if (feedError) throw new Error(feedError.message);

      for (const { item, modelVersion } of selected) {
        await insertImpressions(client, user.id, [item], "today", modelVersion);
      }
    }
    return respond(request, await addRankMetadata(client, user.id, await digestRows(client), previousActivity?.first_open ?? null));
  } catch {
    return respond(request, { error: "today_unavailable" }, { status: 500 });
  }
}

export function OPTIONS(request: Request) {
  return corsPreflight(request, methods);
}
