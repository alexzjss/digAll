import { cosineSimilarity } from "./types";
import type { InterestSlot, RankPolicy, VectorValue } from "./types";

export type ReasonCandidate = {
  embedding: VectorValue;
  policy?: RankPolicy;
  followee_likes?: number | null;
  story_n_sources?: number | null;
};

export function reasonForCandidate(candidate: ReasonCandidate, interests: InterestSlot[] = []): string {
  if (candidate.policy === "thompson") return "Descoberta: fora do seu padrão";
  if (candidate.policy === "developing") {
    return `História em andamento · ${candidate.story_n_sources ?? 1} fontes`;
  }
  if (candidate.policy === "trending") return "Em alta agora";
  if ((candidate.followee_likes ?? 0) > 0) return "Curtido por quem você segue";

  const nearest = interests
    .filter((slot) => slot.label)
    .map((slot, index) => ({ label: slot.label as string, similarity: cosineSimilarity(candidate.embedding, slot.embedding), index }))
    .sort((left, right) => right.similarity - left.similarity || left.index - right.index)[0];
  return `Porque você curte ${nearest?.label ?? "conteúdos como este"}`;
}
