import type { BetaArm, RankCandidate } from "./types";

const EPSILON = Number.EPSILON;

function uniform(random: () => number): number {
  return Math.min(1 - EPSILON, Math.max(EPSILON, random()));
}

function normal(random: () => number): number {
  const radius = Math.sqrt(-2 * Math.log(uniform(random)));
  return radius * Math.cos(2 * Math.PI * uniform(random));
}

export function sampleGamma(shape: number, random: () => number = Math.random): number {
  if (!Number.isFinite(shape) || shape <= 0) throw new Error("Gamma shape must be positive");
  if (shape < 1) return sampleGamma(shape + 1, random) * uniform(random) ** (1 / shape);

  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (let attempt = 0; attempt < 10_000; attempt += 1) {
    const z = normal(random);
    const factor = 1 + c * z;
    if (factor <= 0) continue;
    const cube = factor ** 3;
    const u = uniform(random);
    if (u < 1 - 0.0331 * z ** 4 || Math.log(u) < 0.5 * z * z + d * (1 - cube + Math.log(cube))) {
      return d * cube;
    }
  }
  throw new Error("Gamma sampler did not converge");
}

export function sampleBeta(alpha: number, beta: number, random: () => number = Math.random): number {
  const a = sampleGamma(alpha, random);
  const b = sampleGamma(beta, random);
  return a / (a + b);
}

function normalizedGlobal(arm: BetaArm | undefined): [number, number] {
  if (!arm) return [0.5, 0.5];
  const alpha = Math.max(0, arm.alpha - 1);
  const beta = Math.max(0, arm.beta - 1);
  const total = alpha + beta;
  return total > 0 ? [alpha / total, beta / total] : [0.5, 0.5];
}

function userArm(arm: BetaArm | undefined): BetaArm {
  return arm && arm.alpha > 0 && arm.beta > 0 ? arm : { alpha: 1, beta: 1 };
}

export function withThompsonBonus(
  candidate: RankCandidate,
  modelScore: number,
  userArms: Record<string, BetaArm | undefined>,
  globalArms: Record<string, BetaArm | undefined>,
  random: () => number = Math.random,
): {
  finalScore: number;
  thompsonBonus: number;
  thetaTopic: number;
  thetaSource: number;
} {
  const sourceArm = userArm(userArms[`source:${candidate.source}`]);
  const globalSource = normalizedGlobal(globalArms[`source:${candidate.source}`]);
  const sourceAlpha = sourceArm.alpha + 2 * globalSource[0];
  const sourceBeta = sourceArm.beta + 2 * globalSource[1];
  const thetaSource = sampleBeta(sourceAlpha, sourceBeta, random);
  const meanSource = sourceAlpha / (sourceAlpha + sourceBeta);
  const topicKey = candidate.topic ? `topic:${candidate.topic}` : null;
  const topicArm = userArm(topicKey ? userArms[topicKey] : undefined);
  const globalTopic = normalizedGlobal(topicKey ? globalArms[topicKey] : undefined);
  const topicAlpha = topicArm.alpha + 2 * globalTopic[0];
  const topicBeta = topicArm.beta + 2 * globalTopic[1];
  const thetaTopic = topicKey ? sampleBeta(topicAlpha, topicBeta, random) : topicAlpha / (topicAlpha + topicBeta);
  const meanTopic = topicAlpha / (topicAlpha + topicBeta);
  const bonus =
    0.35 * (thetaTopic - meanTopic) +
    0.2 * (thetaSource - meanSource);
  return {
    finalScore: modelScore + bonus,
    thompsonBonus: bonus,
    thetaTopic,
    thetaSource,
  };
}

export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}
