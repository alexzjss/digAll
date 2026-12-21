import type { ItemKind } from "../types";

export type VectorValue = readonly number[] | string | null | undefined;
export type RankPolicy =
  | "exploit"
  | "thompson"
  | "trending"
  | "developing"
  | "social"
  | "fresh";

export type BetaArm = { alpha: number; beta: number };
export type InterestSlot = {
  embedding: VectorValue;
  weight: number;
  label: string | null;
  horizon?: "long" | "short";
};

export type RankCandidate = {
  item_id: number;
  kind: ItemKind;
  source: string;
  title: string;
  url?: string;
  summary?: string | null;
  author?: string | null;
  published_at?: string | null;
  fetched_at?: string | null;
  image_url?: string | null;
  embedding: VectorValue;
  story_id?: number | null;
  story_n_sources?: number | null;
  story_last_seen?: string | null;
  topic?: string | null;
  area?: string | null;
  source_tag: "a" | "b" | "c" | "d" | "e";
  pop_likes?: number | null;
  pop_views?: number | null;
  pop_readers_24h?: number | null;
  followee_likes?: number | null;
};

export type RankContext = {
  longInterests: InterestSlot[];
  shortInterest?: InterestSlot | null;
  profileEmbedding?: VectorValue;
  avoidEmbedding?: VectorValue;
  userArms: Record<string, BetaArm | undefined>;
  globalArms: Record<string, BetaArm | undefined>;
  kindArms: Record<string, BetaArm | undefined>;
  sessionLikes?: VectorValue[];
  sessionDislikes?: VectorValue[];
  now?: Date;
};

export type ScoredCandidate = RankCandidate & {
  features: number[];
  baseScore: number;
  modelScore: number;
  finalScore: number;
  thompsonBonus: number;
  story_developing: boolean;
  policy?: RankPolicy;
  reason?: string;
};

export function vectorFrom(value: VectorValue): number[] | null {
  if (Array.isArray(value)) {
    const vector = value.map(Number);
    return vector.length && vector.every(Number.isFinite) ? vector : null;
  }
  if (typeof value !== "string") return null;
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? vectorFrom(parsed as number[]) : null;
  } catch {
    return null;
  }
}

export function cosineSimilarity(left: VectorValue, right: VectorValue): number {
  const a = vectorFrom(left);
  const b = vectorFrom(right);
  if (!a || !b || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let index = 0; index < a.length; index += 1) {
    dot += a[index] * b[index];
    normA += a[index] * a[index];
    normB += b[index] * b[index];
  }
  if (!normA || !normB) return 0;
  return dot / Math.sqrt(normA * normB);
}
