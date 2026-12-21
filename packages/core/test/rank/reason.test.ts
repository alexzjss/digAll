import { describe, expect, it } from "vitest";
import { reasonForCandidate } from "../../src/rank/reason";

describe("feed reason copy", () => {
  it("uses policy priority before social context and nearest interest", () => {
    const candidate = {
      embedding: [1, 0],
      story_n_sources: 4,
      followee_likes: 2,
    };
    const interests = [{ embedding: [1, 0], weight: 1, label: "Ciência" }];
    expect(reasonForCandidate({ ...candidate, policy: "thompson" }, interests)).toBe(
      "Descoberta: fora do seu padrão",
    );
    expect(reasonForCandidate({ ...candidate, policy: "developing" }, interests)).toBe(
      "História em andamento · 4 fontes",
    );
    expect(reasonForCandidate({ ...candidate, policy: "trending" }, interests)).toBe(
      "Em alta agora",
    );
    expect(reasonForCandidate({ ...candidate, policy: "social" }, interests)).toBe(
      "Curtido por quem você segue",
    );
  });

  it("uses the nearest interest label and a safe cold-start fallback", () => {
    expect(
      reasonForCandidate(
        { embedding: [1, 0], policy: "exploit" },
        [
          { embedding: [0, 1], weight: 1, label: "Música" },
          { embedding: [1, 0], weight: 1, label: "Ciência" },
        ],
      ),
    ).toBe("Porque você curte Ciência");
    expect(reasonForCandidate({ embedding: [1, 0] }, [])).toBe(
      "Porque você curte conteúdos como este",
    );
  });
});
