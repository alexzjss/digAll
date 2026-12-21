import { cosineSimilarity } from "./types";
import type { RankCandidate, RankPolicy, ScoredCandidate } from "./types";

export const PAGE_SIZE = 8;
export const MMR_LAMBDA = 0.75;

function storyKey(candidate: RankCandidate): string {
  return candidate.story_id == null ? `item:${candidate.item_id}` : `story:${candidate.story_id}`;
}

function trailingCount<T>(items: T[], select: (item: T) => string | null): number {
  if (!items.length) return 0;
  const last = select(items[items.length - 1]);
  if (last === null) return 0;
  let count = 0;
  for (let index = items.length - 1; index >= 0 && select(items[index]) === last; index -= 1) count += 1;
  return count;
}

function canAppend(
  candidate: ScoredCandidate,
  page: ScoredCandidate[],
  mixed: boolean,
  limit: number,
): boolean {
  if (page.some((item) => storyKey(item) === storyKey(candidate))) return false;
  const topicCount = candidate.topic
    ? page.filter((item) => item.topic === candidate.topic).length
    : 0;
  if (topicCount >= 3) return false;
  if (trailingCount(page, (item) => item.source || null) >= 2 && page.at(-1)?.source === candidate.source) {
    return false;
  }
  if (
    mixed &&
    trailingCount(page, (item) => item.kind || null) >= 2 &&
    page.at(-1)?.kind === candidate.kind
  ) {
    return false;
  }
  if (mixed) {
    const newsNeeded = Math.max(0, 4 - page.filter((item) => item.kind === "news").length);
    const slotsAfterAppend = limit - page.length - 1;
    if (candidate.kind !== "news" && slotsAfterAppend < newsNeeded) return false;
  }
  return true;
}

function selectCore(
  candidates: ScoredCandidate[],
  mixed: boolean,
  limit: number,
  lambda: number,
): ScoredCandidate[] {
  const page: ScoredCandidate[] = [];
  const remaining = new Set(candidates);
  while (page.length < limit && remaining.size) {
    let best: ScoredCandidate | null = null;
    let bestScore = Number.NEGATIVE_INFINITY;
    for (const candidate of remaining) {
      if (!canAppend(candidate, page, mixed, limit)) continue;
      const diversity = page.length
        ? Math.max(...page.map((item) => cosineSimilarity(candidate.embedding, item.embedding)))
        : 0;
      const score = lambda * candidate.finalScore - (1 - lambda) * diversity;
      if (score > bestScore) {
        best = candidate;
        bestScore = score;
      }
    }
    if (!best) break;
    page.push(best);
    remaining.delete(best);
  }
  return page;
}

export function selectPage(
  candidates: ScoredCandidate[],
  options: { mixed?: boolean; limit?: number; lambda?: number } = {},
): ScoredCandidate[] {
  const mixed = options.mixed ?? true;
  const limit = options.limit ?? PAGE_SIZE;
  const lambda = options.lambda ?? MMR_LAMBDA;
  const selected = selectCore(candidates, mixed, limit, lambda);
  return selected.map((candidate) => {
    const withoutBonus = candidates.map((item) =>
      item.item_id === candidate.item_id
        ? { ...item, finalScore: item.baseScore }
        : item,
    );
    const withoutBonusIds = new Set(
      selectCore(withoutBonus, mixed, limit, lambda).map((item) => item.item_id),
    );
    const enteredByBonus = candidate.thompsonBonus > 0 && !withoutBonusIds.has(candidate.item_id);
    return {
      ...candidate,
      policy:
        enteredByBonus
          ? "thompson"
          : candidate.policy === "thompson"
            ? undefined
            : candidate.policy,
    };
  });
}

function validPage(page: ScoredCandidate[], mixed: boolean, limit: number): boolean {
  const seenStories = new Set<string>();
  const topicCounts = new Map<string, number>();
  for (const candidate of page) {
    const story = storyKey(candidate);
    if (seenStories.has(story)) return false;
    seenStories.add(story);
    if (candidate.topic) {
      const count = (topicCounts.get(candidate.topic) ?? 0) + 1;
      if (count > 3) return false;
      topicCounts.set(candidate.topic, count);
    }
  }
  for (let index = 0; index < page.length; index += 1) {
    if (index >= 2 && page[index].source === page[index - 1].source && page[index].source === page[index - 2].source) {
      return false;
    }
    if (
      mixed &&
      index >= 2 &&
      page[index].kind === page[index - 1].kind &&
      page[index].kind === page[index - 2].kind
    ) {
      return false;
    }
  }
  return !mixed || page.length !== limit || page.filter((candidate) => candidate.kind === "news").length >= 4;
}

function shuffle<T>(items: T[], random: () => number): T[] {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swap = Math.min(index, Math.floor(random() * (index + 1)));
    [result[index], result[swap]] = [result[swap], result[index]];
  }
  return result;
}

function rewardPlacement(
  page: ScoredCandidate[],
  candidate: ScoredCandidate,
  mixed: boolean,
  limit: number,
  random: () => number,
): ScoredCandidate[] | null {
  const currentIndex = page.findIndex((item) => item.item_id === candidate.item_id);
  const withoutCandidate = page.filter((item) => item.item_id !== candidate.item_id);
  const replacementIndexes =
    currentIndex >= 0
      ? [null]
      : page
          .map((candidate, index) => ({ candidate, index }))
          .filter(
            ({ candidate, index }) =>
              index > 0 &&
              candidate.policy !== "thompson" &&
              candidate.policy !== "developing" &&
              candidate.policy !== "trending",
          )
          .map(({ index }) => index)
          .reverse();
  for (const replaceIndex of replacementIndexes) {
    const base =
      replaceIndex === null
        ? withoutCandidate
        : page.filter((_, index) => index !== replaceIndex && index !== currentIndex);
    const maxPosition = Math.min(limit - 1, base.length);
    const positions = shuffle(
      Array.from({ length: Math.max(0, maxPosition) }, (_, index) => index + 1),
      random,
    );
    for (const position of positions) {
      const next = [...base];
      next.splice(position, 0, candidate);
      if (next.length === page.length && validPage(next, mixed, limit)) return next;
    }
  }
  return null;
}

function applyReward(
  page: ScoredCandidate[],
  pool: ScoredCandidate[],
  policy: Extract<RankPolicy, "thompson" | "developing" | "trending">,
  mixed: boolean,
  limit: number,
  random: () => number,
  used: Set<number>,
): ScoredCandidate[] {
  const eligible =
    policy === "thompson"
      ? page.filter((candidate) => candidate.policy === "thompson")
      : pool.filter((candidate) =>
          policy === "developing"
            ? candidate.story_developing
            : candidate.source_tag === "c",
        );
  const candidate = eligible
    .filter((item) => !used.has(item.item_id))
    .sort((left, right) => right.finalScore - left.finalScore)[0];
  if (!candidate) return page;
  const placed = rewardPlacement(page, candidate, mixed, limit, random);
  if (!placed) {
    return policy === "thompson"
      ? page.map((item) => (item.item_id === candidate.item_id ? { ...item, policy: undefined } : item))
      : page;
  }
  used.add(candidate.item_id);
  return placed.map((item) =>
    item.item_id === candidate.item_id ? { ...item, policy } : item,
  );
}

export function placeRewardSlots(
  page: ScoredCandidate[],
  candidates: ScoredCandidate[],
  options: { mixed?: boolean; limit?: number; random?: () => number } = {},
): ScoredCandidate[] {
  const mixed = options.mixed ?? true;
  const limit = options.limit ?? PAGE_SIZE;
  const random = options.random ?? Math.random;
  const thompsonCandidates = page
    .filter((candidate) => candidate.policy === "thompson")
    .sort((left, right) => right.thompsonBonus - left.thompsonBonus);
  const keepThompson = thompsonCandidates[0]?.item_id;
  let result = page.map((candidate) =>
    candidate.policy === "thompson" && candidate.item_id !== keepThompson
      ? { ...candidate, policy: undefined }
      : candidate,
  );
  const used = new Set<number>();
  result = applyReward(result, candidates, "thompson", mixed, limit, random, used);
  result = applyReward(result, candidates, "developing", mixed, limit, random, used);
  result = applyReward(result, candidates, "trending", mixed, limit, random, used);
  return result.map((candidate) => {
    if (candidate.policy) return candidate;
    const policy: RankPolicy = candidate.followee_likes
      ? "social"
      : candidate.source_tag === "d"
        ? "fresh"
        : "exploit";
    return { ...candidate, policy };
  });
}
