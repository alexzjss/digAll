import { describe, expect, it } from "vitest";
import { sampleBeta, seededRandom } from "../../src/rank/thompson";

describe("Thompson sampling", () => {
  it("samples a Beta distribution with the expected mean using a fixed seed", () => {
    const random = seededRandom(8675309);
    const samples = Array.from({ length: 5000 }, () => sampleBeta(4, 6, random));
    const mean = samples.reduce((sum, value) => sum + value, 0) / samples.length;
    expect(Math.abs(mean - 0.4)).toBeLessThanOrEqual(0.02);
  });
});
