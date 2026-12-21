import fixture from "../fixtures/lgbm_fixture.json";
import { describe, expect, it } from "vitest";
import { predictLightgbm, type LightGbmDump } from "../../src/rank/lgbm";

describe("LightGBM JSON serving", () => {
  it("matches Python predict_proba for the generated fixture", () => {
    const model = fixture.model as unknown as LightGbmDump;
    const predictions = fixture.rows.map((row) => predictLightgbm(model, row));
    expect(predictions).toHaveLength(50);
    predictions.forEach((prediction, index) => {
      expect(Math.abs(prediction - fixture.expected[index])).toBeLessThan(1e-6);
    });
  });

  it("uses LightGBM's <= threshold and default-left missing behavior", () => {
    const model: LightGbmDump = {
      tree_info: [
        {
          tree_structure: {
            split_feature: 0,
            threshold: 1,
            decision_type: "<=",
            default_left: true,
            missing_type: "NaN",
            left_child: { leaf_value: -1 },
            right_child: { leaf_value: 1 },
          },
        },
      ],
    };
    expect(predictLightgbm(model, [1])).toBeLessThan(0.5);
    expect(predictLightgbm(model, [2])).toBeGreaterThan(0.5);
    expect(predictLightgbm(model, [null])).toBeLessThan(0.5);
  });
});
