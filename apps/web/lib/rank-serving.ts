import {
  RANK_FEATURES,
  assembleFeatures,
  baselineProbability,
  placeRewardSlots,
  predictLightgbm,
  reasonForCandidate,
  selectPage,
  vectorFrom,
  withThompsonBonus,
  type BetaArm,
  type InterestSlot,
  type LightGbmDump,
  type RankCandidate,
  type RankContext,
  type ScoredCandidate,
  type VectorValue,
} from "@digall/core";
import type { SupabaseClient } from "@supabase/supabase-js";

const MODEL_CACHE_MS = 10 * 60_000;
const modelCache = new Map<string, { model: LightGbmDump; expiresAt: number }>();

type ActiveModel = { version: string; model: LightGbmDump };
type SessionVectors = { likes: number[][]; dislikes: number[][]; short: number[] | null };
type PageOptions = {
  kind: string | null;
  exclude: number[];
  sessionLikes: number[];
  sessionDislikes: number[];
  mixed: boolean;
  limit: number;
};

function rowsOrThrow<T>(data: T[] | null, error: { message: string } | null): T[] {
  if (error) throw new Error(error.message);
  return data ?? [];
}

function makeArmMap(rows: { arm: string; alpha: number; beta: number }[]): Record<string, BetaArm> {
  return Object.fromEntries(rows.map(({ arm, alpha, beta }) => [arm, { alpha: Number(alpha), beta: Number(beta) }]));
}

function meanVector(vectors: VectorValue[]): number[] | null {
  const usable = vectors
    .map(vectorFrom)
    .filter((vector): vector is number[] => vector !== null);
  if (!usable.length) return null;
  const dimension = usable[0].length;
  const mean = new Array<number>(dimension).fill(0);
  for (const vector of usable) {
    if (vector.length !== dimension) continue;
    for (let index = 0; index < dimension; index += 1) mean[index] += vector[index];
  }
  const used = usable.filter((vector) => vector.length === dimension).length;
  if (!used) return null;
  const norm = Math.sqrt(mean.reduce((sum, value) => sum + (value / used) ** 2, 0));
  if (!norm) return null;
  return mean.map((value) => value / used / norm);
}

async function sessionItemVectors(client: SupabaseClient, itemIds: number[]): Promise<number[][]> {
  const ids = [...new Set(itemIds.filter((id) => Number.isSafeInteger(id) && id > 0))].slice(0, 100);
  if (!ids.length) return [];
  const { data, error } = await client.from("items").select("embedding").in("id", ids).neq("kind", "music");
  if (error) throw new Error(error.message);
  return (data ?? [])
    .map((row) => vectorFrom(row.embedding))
    .filter((vector): vector is number[] => vector !== null);
}

async function loadSessionVectors(
  client: SupabaseClient,
  likes: number[],
  dislikes: number[],
): Promise<SessionVectors> {
  const [likeVectors, dislikeVectors] = await Promise.all([
    sessionItemVectors(client, likes),
    sessionItemVectors(client, dislikes),
  ]);
  return {
    likes: likeVectors,
    dislikes: dislikeVectors,
    short: meanVector(likeVectors),
  };
}

async function loadActiveModel(client: SupabaseClient): Promise<ActiveModel | null> {
  const { data: active, error: activeError } = await client
    .from("rank_models")
    .select("version, features")
    .eq("active", true)
    .maybeSingle();
  if (activeError) throw new Error(activeError.message);
  if (!active || !Array.isArray(active.features)) return null;
  const features = active.features as string[];
  if (features.length !== RANK_FEATURES.length || features.some((name, index) => name !== RANK_FEATURES[index])) {
    return null;
  }

  const cached = modelCache.get(active.version);
  if (cached && cached.expiresAt > Date.now()) return { version: active.version, model: cached.model };

  const { data, error } = await client
    .from("rank_models")
    .select("version, features, model")
    .eq("version", active.version)
    .eq("active", true)
    .single();
  if (error || !data) throw new Error(error?.message ?? "Active rank model not found");
  const model = data.model as unknown as LightGbmDump;
  modelCache.set(active.version, { model, expiresAt: Date.now() + MODEL_CACHE_MS });
  return { version: active.version, model };
}

async function loadContext(
  client: SupabaseClient,
  userId: string,
  session: SessionVectors,
): Promise<{ context: RankContext; interests: InterestSlot[] }> {
  const [interestResult, userArmResult, globalArmResult, profileResult, ratingResult] = await Promise.all([
    client.from("user_interests").select("embedding, weight, label, horizon, slot").eq("user_id", userId).order("horizon").order("slot"),
    client.from("user_arms").select("arm, alpha, beta").eq("user_id", userId),
    client.from("global_arms").select("arm, alpha, beta"),
    client.from("profiles").select("embedding, avoid_embedding").eq("id", userId).maybeSingle(),
    client.from("ratings").select("rating, items!inner(kind)").eq("user_id", userId),
  ]);
  if (interestResult.error) throw new Error(interestResult.error.message);
  const userArms = makeArmMap(rowsOrThrow(userArmResult.data, userArmResult.error));
  const globalArms = makeArmMap(rowsOrThrow(globalArmResult.data, globalArmResult.error));
  if (profileResult.error) throw new Error(profileResult.error.message);
  const ratingRows = rowsOrThrow(ratingResult.data, ratingResult.error) as unknown as {
    rating: number;
    items: { kind: string } | { kind: string }[] | null;
  }[];
  const kindArms: Record<string, BetaArm> = {};
  for (const row of ratingRows) {
    const item = Array.isArray(row.items) ? row.items[0] : row.items;
    if (!item?.kind) continue;
    const arm = kindArms[item.kind] ?? { alpha: 1, beta: 1 };
    if (row.rating === 1) arm.alpha += 1;
    else if (row.rating === -1) arm.beta += 1;
    kindArms[item.kind] = arm;
  }

  const interests = (interestResult.data ?? []) as unknown as InterestSlot[];
  const longInterests = interests.filter((slot) => slot.horizon === "long");
  const storedShort = interests.find((slot) => slot.horizon === "short") ?? null;
  const shortInterest = session.short
    ? { embedding: session.short, weight: 1, label: null, horizon: "short" as const }
    : storedShort;
  return {
    interests,
    context: {
      longInterests,
      shortInterest,
      profileEmbedding: profileResult.data?.embedding,
      avoidEmbedding: profileResult.data?.avoid_embedding,
      userArms,
      globalArms,
      kindArms,
      sessionLikes: session.likes,
      sessionDislikes: session.dislikes,
    },
  };
}

export async function rankPage(
  client: SupabaseClient,
  userId: string,
  options: PageOptions,
): Promise<{ items: ScoredCandidate[]; modelVersion: string }> {
  const session = await loadSessionVectors(client, options.sessionLikes, options.sessionDislikes);
  const [loaded, activeModel, candidatesResult] = await Promise.all([
    loadContext(client, userId, session),
    loadActiveModel(client),
    client.rpc("rank_candidates", {
      p_kind: options.kind,
      p_exclude: options.exclude,
      p_short: session.short ? JSON.stringify(session.short) : null,
    }),
  ]);
  const candidates = rowsOrThrow(
    candidatesResult.data as unknown as RankCandidate[] | null,
    candidatesResult.error,
  );
  const modelVersion = activeModel?.version ?? "linear-v1";
  const scored = candidates.map((candidate) => {
    const features = assembleFeatures(candidate, loaded.context);
    const modelScore = activeModel
      ? predictLightgbm(activeModel.model, features)
      : baselineProbability(features);
    const thompson = withThompsonBonus(
      candidate,
      modelScore,
      loaded.context.userArms,
      loaded.context.globalArms,
    );
    return {
      ...candidate,
      features,
      baseScore: modelScore,
      modelScore,
      finalScore: thompson.finalScore,
      thompsonBonus: thompson.thompsonBonus,
      story_developing: features[15] === 1,
    };
  });
  const selected = selectPage(scored, { mixed: options.mixed, limit: options.limit });
  const slotted = placeRewardSlots(selected, scored, { mixed: options.mixed, limit: options.limit });
  const interests = loaded.context.shortInterest
    ? [...loaded.interests, loaded.context.shortInterest]
    : loaded.interests;
  return {
    items: slotted.map((candidate) => ({
      ...candidate,
      reason: reasonForCandidate(candidate, interests),
    })),
    modelVersion,
  };
}

export async function insertImpressions(
  client: SupabaseClient,
  userId: string,
  items: ScoredCandidate[],
  surface: "today" | "feed",
  modelVersion: string,
): Promise<void> {
  if (!items.length) return;
  const { error } = await client.from("impressions").insert(
    items.map((item, position) => ({
      user_id: userId,
      item_id: item.item_id,
      surface,
      position,
      policy: item.policy ?? "exploit",
      score: item.finalScore,
      features: item.features,
      model_version: modelVersion,
      reason: item.reason ?? "",
    })),
  );
  if (error) throw new Error(error.message);
}
