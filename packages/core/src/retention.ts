import type { SupabaseClient } from "@supabase/supabase-js";
import type { Item } from "./types";

export type StreakState = {
  current: number;
  best: number;
  freezes: number;
  today_done: boolean;
  next_milestone: number | null;
};

export async function myStreak(client: SupabaseClient): Promise<StreakState> {
  const { data, error } = await client.rpc("my_streak");
  if (error) throw error;
  return data as StreakState;
}

export async function markDigestDone(client: SupabaseClient): Promise<void> {
  const { error } = await client.rpc("mark_digest_done");
  if (error) throw error;
}

export type SurpriseCadence = { advance: () => boolean };

export function createSurpriseCadence(rng: () => number = Math.random): SurpriseCadence {
  let seen = 0;
  const interval = () => {
    const sample = rng();
    const bounded = Number.isFinite(sample) ? Math.min(Math.max(sample, 0), 1 - Number.EPSILON) : 0;
    return 9 + Math.floor(bounded * 7);
  };
  let nextAt = interval();

  return {
    advance() {
      seen += 1;
      if (seen < nextAt) return false;
      nextAt = seen + interval();
      return true;
    },
  };
}

export type FeedBadge = {
  kind: "developing" | "trending" | "discovery";
  text: string;
};

export function feedBadges(
  item: Pick<Item, "policy" | "story_n_sources">,
): FeedBadge[] {
  const badges: FeedBadge[] = [];
  if (item.policy === "developing" && (item.story_n_sources ?? 0) >= 2) {
    badges.push({ kind: "developing", text: `${item.story_n_sources} fontes` });
  }
  if (item.policy === "trending") badges.push({ kind: "trending", text: "Em alta" });
  if (item.policy === "thompson") badges.push({ kind: "discovery", text: "Descoberta rara" });
  return badges;
}

export function readerProof(popReaders24h: number | null | undefined): string | null {
  return typeof popReaders24h === "number" && popReaders24h >= 3
    ? `${popReaders24h} pessoas leram`
    : null;
}

export type RetentionPreferences = { soundOn: boolean; hapticsOn: boolean };
export type ProfileRetentionPreferences = {
  sound_on?: boolean | null;
  haptics_on?: boolean | null;
};
export type RetentionPreferenceKey = keyof RetentionPreferences;

export const DEFAULT_RETENTION_PREFERENCES: RetentionPreferences = {
  soundOn: true,
  hapticsOn: true,
};

export function retentionPreferencesFromProfile(
  profile: ProfileRetentionPreferences | null | undefined,
): RetentionPreferences {
  return {
    soundOn: profile?.sound_on ?? true,
    hapticsOn: profile?.haptics_on ?? true,
  };
}

export function parseRetentionPreferences(serialized: string | null): RetentionPreferences {
  if (!serialized) return { ...DEFAULT_RETENTION_PREFERENCES };
  try {
    const parsed: unknown = JSON.parse(serialized);
    if (!parsed || typeof parsed !== "object") return { ...DEFAULT_RETENTION_PREFERENCES };
    const values = parsed as Partial<RetentionPreferences>;
    return {
      soundOn: typeof values.soundOn === "boolean" ? values.soundOn : true,
      hapticsOn: typeof values.hapticsOn === "boolean" ? values.hapticsOn : true,
    };
  } catch {
    return { ...DEFAULT_RETENTION_PREFERENCES };
  }
}

export function serializeRetentionPreferences(preferences: RetentionPreferences): string {
  return JSON.stringify(preferences);
}

export function updateRetentionPreference(
  preferences: RetentionPreferences,
  key: RetentionPreferenceKey,
  enabled: boolean,
): RetentionPreferences {
  return { ...preferences, [key]: enabled };
}
