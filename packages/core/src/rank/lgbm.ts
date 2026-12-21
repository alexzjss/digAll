import { sigmoid } from "./features";

type TreeNode = {
  split_feature?: number;
  threshold?: number | string;
  decision_type?: string;
  default_left?: boolean;
  missing_type?: string;
  left_child?: TreeNode;
  right_child?: TreeNode;
  leaf_value?: number;
};

export type LightGbmDump = {
  tree_info: Array<{ tree_structure: TreeNode }>;
};

function leafValue(node: TreeNode, features: readonly (number | null | undefined)[]): number {
  if (node.leaf_value !== undefined) return node.leaf_value;
  if (
    node.split_feature === undefined ||
    !node.left_child ||
    !node.right_child ||
    node.decision_type !== "<="
  ) {
    throw new Error("Unsupported or malformed LightGBM tree node");
  }
  const value = features[node.split_feature];
  const missing =
    value === null ||
    value === undefined ||
    !Number.isFinite(value) ||
    (node.missing_type === "Zero" && value === 0);
  const threshold = Number(node.threshold);
  const goLeft = missing ? Boolean(node.default_left) : Number(value) <= threshold;
  return leafValue(goLeft ? node.left_child : node.right_child, features);
}

export function predictRaw(
  model: LightGbmDump,
  features: readonly (number | null | undefined)[],
): number {
  if (!model || !Array.isArray(model.tree_info)) {
    throw new Error("Invalid LightGBM dump_model JSON");
  }
  return model.tree_info.reduce((sum, tree) => sum + leafValue(tree.tree_structure, features), 0);
}

export function predictLightgbm(
  model: LightGbmDump,
  features: readonly (number | null | undefined)[],
): number {
  return sigmoid(predictRaw(model, features));
}

export function predictLightgbmBatch(model: LightGbmDump, rows: readonly (readonly number[])[]): number[] {
  return rows.map((row) => predictLightgbm(model, row));
}
