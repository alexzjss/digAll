import type { BetaArm, InterestSlot, RankCandidate, RankContext, VectorValue } from "./types";
import { cosineSimilarity } from "./types";

export const RANK_FEATURES = [
  "cos_long_max",
  "cos_long_wmean",
  "cos_short",
  "cos_profile",
  "cos_avoid",
  "age_hours_log",
  "arm_topic_mean",
  "arm_topic_n",
  "arm_area_mean",
  "arm_source_mean",
  "arm_source_n",
  "global_topic_mean",
  "pop_like_rate",
  "pop_readers_24h_log",
  "story_n_sources",
  "story_developing",
  "followee_likes",
  "has_image",
  "title_len_log",
  "kind_like_rate",
  "session_like_sim",
  "session_dislike_sim",
  "hour_of_day/24",
  "retrieval_source",
] as const;

export type RankFeature = (typeof RANK_FEATURES)[number];
export const RANK_FEATURE_INDEX = Object.freeze(
  Object.fromEntries(RANK_FEATURES.map((name, index) => [name, index])) as Record<RankFeature, number>,
);

const RETRIEVAL_SOURCE: Record<RankCandidate["source_tag"], number> = {
  a: 0,
  b: 1,
  c: 2,
  d: 3,
  e: 4,
};

function armMean(arm: BetaArm | undefined): number {
  if (!arm || arm.alpha + arm.beta <= 0) return 0.5;
  return arm.alpha / (arm.alpha + arm.beta);
}

function armStrength(arm: BetaArm | undefined): number {
  if (!arm) return 0;
  return Math.max(0, arm.alpha + arm.beta - 2);
}

function globalMean(arm: BetaArm | undefined): number {
  if (!arm) return 0.5;
  const alpha = Math.max(0, arm.alpha - 1);
  const beta = Math.max(0, arm.beta - 1);
  return alpha + beta > 0 ? alpha / (alpha + beta) : 0.5;
}

function weightedCosine(slots: InterestSlot[], embedding: VectorValue): { max: number; mean: number } {
  if (!slots.length) return { max: 0, mean: 0 };
  let max = -1;
  let weighted = 0;
  let totalWeight = 0;
  for (const slot of slots) {
    const similarity = cosineSimilarity(embedding, slot.embedding);
    max = Math.max(max, similarity);
    weighted += similarity * slot.weight;
    totalWeight += slot.weight;
  }
  return { max, mean: totalWeight > 0 ? weighted / totalWeight : 0 };
}

function maxCosine(vectors: VectorValue[] | undefined, embedding: VectorValue): number {
  if (!vectors?.length) return 0;
  return Math.max(...vectors.map((vector) => cosineSimilarity(embedding, vector)));
}

function hoursSince(date: string | null | undefined, now: Date): number {
  if (!date) return 0;
  const timestamp = Date.parse(date);
  return Number.isFinite(timestamp) ? Math.max(0, (now.getTime() - timestamp) / 3_600_000) : 0;
}

function hourOfDay(now: Date): number {
  const hour = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Sao_Paulo",
    hour: "numeric",
    hourCycle: "h23",
  })
    .formatToParts(now)
    .find((part) => part.type === "hour")?.value;
  return (Number(hour) || 0) / 24;
}

export function assembleFeatures(candidate: RankCandidate, context: RankContext): number[] {
  const now = context.now ?? new Date();
  const long = weightedCosine(context.longInterests, candidate.embedding);
  const short = context.shortInterest
    ? cosineSimilarity(candidate.embedding, context.shortInterest.embedding)
    : 0;
  const topicArm = candidate.topic ? context.userArms[`topic:${candidate.topic}`] : undefined;
  const areaArm = candidate.area ? context.userArms[`area:${candidate.area}`] : undefined;
  const sourceArm = context.userArms[`source:${candidate.source}`];
  const globalTopic = candidate.topic ? context.globalArms[`topic:${candidate.topic}`] : undefined;
  const kindArm = context.kindArms[candidate.kind];
  const likes = Math.max(0, candidate.pop_likes ?? 0);
  const views = Math.max(0, candidate.pop_views ?? 0);
  const storySources = Math.max(1, candidate.story_n_sources ?? 1);
  const storyDeveloping =
    storySources >= 2 &&
    Boolean(candidate.story_last_seen) &&
    hoursSince(candidate.story_last_seen, now) < 24;
  const publishedAge = hoursSince(candidate.published_at ?? candidate.fetched_at, now);
  const features = [
    long.max,
    long.mean,
    short,
    cosineSimilarity(candidate.embedding, context.profileEmbedding),
    cosineSimilarity(candidate.embedding, context.avoidEmbedding),
    Math.log1p(publishedAge),
    armMean(topicArm),
    armStrength(topicArm),
    armMean(areaArm),
    armMean(sourceArm),
    armStrength(sourceArm),
    globalMean(globalTopic),
    (likes + 1) / (views + 2),
    Math.log1p(Math.max(0, candidate.pop_readers_24h ?? 0)),
    storySources,
    storyDeveloping ? 1 : 0,
    Math.max(0, candidate.followee_likes ?? 0),
    candidate.image_url ? 1 : 0,
    Math.log1p(candidate.title.length),
    armMean(kindArm),
    maxCosine(context.sessionLikes, candidate.embedding),
    maxCosine(context.sessionDislikes, candidate.embedding),
    hourOfDay(now),
    RETRIEVAL_SOURCE[candidate.source_tag],
  ];
  return features.map((value) => (Number.isFinite(value) ? value : 0));
}

export function baselineLogit(features: readonly number[]): number {
  if (features.length !== RANK_FEATURES.length) {
    throw new Error(`Expected ${RANK_FEATURES.length} features, received ${features.length}`);
  }
  const at = (name: RankFeature) => features[RANK_FEATURE_INDEX[name]] ?? 0;
  return (
    at("cos_long_max") +
    0.5 * at("cos_short") +
    0.4 * at("cos_profile") -
    0.6 * at("cos_avoid") -
    0.08 * at("age_hours_log") +
    0.5 * (at("arm_topic_mean") - 0.5) +
    0.3 * (at("arm_source_mean") - 0.5) +
    0.2 * at("pop_like_rate") +
    0.05 * at("story_n_sources") +
    0.03 * at("followee_likes") +
    0.6 * at("session_like_sim") -
    0.6 * at("session_dislike_sim")
  );
}

export function sigmoid(value: number): number {
  if (value >= 0) {
    const exp = Math.exp(-value);
    return 1 / (1 + exp);
  }
  const exp = Math.exp(value);
  return exp / (1 + exp);
}

export function baselineProbability(features: readonly number[]): number {
  return sigmoid(3 * baselineLogit(features));
}
