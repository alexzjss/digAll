import featureOrder from "../../src/rank/features.json";
import { describe, expect, it } from "vitest";
import { baselineLogit, baselineProbability, RANK_FEATURES, assembleFeatures, sigmoid } from "../../src/rank/features";
import type { RankCandidate, RankContext } from "../../src/rank/types";

describe("rank feature contract", () => {
  it("matches the JSON feature order consumed by Python", () => {
    expect(RANK_FEATURES).toEqual(featureOrder);
    expect(RANK_FEATURES).toHaveLength(24);
  });

  it("assembles known feature values and applies the specified linear baseline", () => {
    const candidate: RankCandidate = {
      item_id: 1,
      kind: "news",
      source: "fonte-a",
      source_tag: "c",
      title: "123456789",
      embedding: "[1,0]",
      published_at: "2025-01-01T01:00:00.000Z",
      fetched_at: "2025-01-01T01:00:00.000Z",
      image_url: "https://example.test/image.jpg",
      topic: "ciencia",
      area: "tecnologia",
      story_n_sources: 3,
      story_last_seen: "2025-01-01T02:00:00.000Z",
      pop_likes: 2,
      pop_views: 4,
      pop_readers_24h: 3,
      followee_likes: 2,
    };
    const context: RankContext = {
      longInterests: [{ embedding: [1, 0], weight: 1, label: "Ciência" }],
      shortInterest: { embedding: [0, 1], weight: 1, label: "Música" },
      profileEmbedding: [1, 0],
      avoidEmbedding: [0, 1],
      userArms: {
        "topic:ciencia": { alpha: 3, beta: 1 },
        "area:tecnologia": { alpha: 1, beta: 3 },
        "source:fonte-a": { alpha: 4, beta: 2 },
      },
      globalArms: { "topic:ciencia": { alpha: 5, beta: 2 } },
      kindArms: { news: { alpha: 3, beta: 1 } },
      sessionLikes: [[1, 0]],
      sessionDislikes: [[0, 1]],
      now: new Date("2025-01-01T03:00:00.000Z"),
    };

    const features = assembleFeatures(candidate, context);
    expect(features).toHaveLength(24);
    expect(features.slice(0, 6)).toEqual([1, 1, 0, 1, 0, Math.log(3)]);
    expect(features.slice(6, 12)).toEqual([0.75, 2, 0.25, 2 / 3, 4, 0.8]);
    expect(features.slice(12, 20)).toEqual([
      0.5,
      Math.log(4),
      3,
      1,
      2,
      1,
      Math.log(10),
      0.75,
    ]);
    expect(features.slice(20)).toEqual([1, 0, 0, 2]);

    const expectedLogit =
      1 +
      0.5 * 0 +
      0.4 * 1 -
      0.6 * 0 -
      0.08 * Math.log(3) +
      0.5 * (0.75 - 0.5) +
      0.3 * (2 / 3 - 0.5) +
      0.2 * 0.5 +
      0.05 * 3 +
      0.03 * 2 +
      0.6 * 1 -
      0.6 * 0;
    expect(baselineLogit(features)).toBeCloseTo(expectedLogit, 12);
    expect(baselineProbability(features)).toBeCloseTo(sigmoid(3 * expectedLogit), 12);
  });
});
