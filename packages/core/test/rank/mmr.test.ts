import { describe, expect, it } from "vitest";
import { placeRewardSlots, selectPage } from "../../src/rank/mmr";
import type { ScoredCandidate } from "../../src/rank/types";

function item(
  id: number,
  overrides: Partial<ScoredCandidate> = {},
): ScoredCandidate {
  return {
    item_id: id,
    kind: "news",
    source: `source-${id % 4}`,
    source_tag: "a",
    title: `Item ${id}`,
    embedding: [1, 0],
    story_id: null,
    topic: `topic-${Math.floor(id / 3)}`,
    features: [],
    baseScore: 100 - id,
    modelScore: 100 - id,
    finalScore: 100 - id,
    thompsonBonus: 0,
    story_developing: false,
    ...overrides,
  };
}

describe("MMR page selection", () => {
  it("enforces story, source, topic, category, and minimum-news constraints", () => {
    const candidates = Array.from({ length: 24 }, (_, index) =>
      item(index, {
        kind:
          index < 12
            ? "news"
            : index < 16
              ? "paper"
              : index < 20
                ? "video"
                : "book",
        story_id: index < 2 ? 900 : null,
      }),
    );
    const page = selectPage(candidates, { mixed: true });

    expect(page).toHaveLength(8);
    expect(page.filter((candidate) => candidate.story_id === 900)).toHaveLength(1);
    expect(page.filter((candidate) => candidate.kind === "news").length).toBeGreaterThanOrEqual(4);
    expect(page.some((candidate, index) => index >= 2 && candidate.kind === page[index - 1].kind && candidate.kind === page[index - 2].kind)).toBe(false);
    expect(page.some((candidate, index) => index >= 2 && candidate.source === page[index - 1].source && candidate.source === page[index - 2].source)).toBe(false);
    for (const topic of new Set(page.map((candidate) => candidate.topic))) {
      expect(page.filter((candidate) => candidate.topic === topic).length).toBeLessThanOrEqual(3);
    }
  });

  it("places at most one candidate per reward policy away from the first position", () => {
    const candidates = Array.from({ length: 12 }, (_, index) => {
      const score = index < 7 ? 10 - index : index === 7 ? 15 : 3 - index;
      return item(index, {
        kind: "news",
        source: `unique-${index}`,
        topic: `topic-${index}`,
        baseScore: index === 7 ? -10 : score,
        finalScore: score,
        thompsonBonus: index === 7 ? 25 : 0,
        source_tag: index === 9 ? "c" : index === 10 ? "d" : "a",
        story_developing: index === 10,
      });
    });
    const initial = selectPage(candidates, { mixed: false });
    const page = placeRewardSlots(initial, candidates, {
      mixed: false,
      random: () => 0.37,
    });

    expect(page).toHaveLength(8);
    const rewards = ["thompson", "developing", "trending"].map((policy) =>
      page.filter((candidate) => candidate.policy === policy),
    );
    expect(rewards.map((matches) => matches.length)).toEqual([1, 1, 1]);
    expect(rewards.flat().every((candidate) => page.indexOf(candidate) > 0)).toBe(true);
  });
});
