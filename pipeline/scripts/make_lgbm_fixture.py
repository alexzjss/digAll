from __future__ import annotations

import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import numpy as np
from lightgbm import LGBMClassifier

from digall.ltr import feature_order


def main() -> None:
    rng = np.random.default_rng(41)
    features = feature_order()
    rows = rng.normal(size=(50, len(features))).astype(np.float32)
    labels = (rows[:, 0] + 0.7 * rows[:, 2] - rows[:, 4] > 0).astype(np.int32)
    model = LGBMClassifier(
        n_estimators=4,
        learning_rate=0.2,
        num_leaves=7,
        max_depth=3,
        min_child_samples=3,
        random_state=41,
        verbosity=-1,
    )
    model.fit(rows, labels, feature_name=features)
    fixture = {
        "model": model.booster_.dump_model(),
        "rows": rows.tolist(),
        "expected": model.predict_proba(rows)[:, 1].tolist(),
    }
    output = Path(__file__).resolve().parents[2] / "packages" / "core" / "test" / "fixtures" / "lgbm_fixture.json"
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(fixture, separators=(",", ":")) + "\n")
    print(f"Wrote {len(rows)} parity rows to {output}")


if __name__ == "__main__":
    main()
