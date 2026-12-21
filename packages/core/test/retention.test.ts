import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import {
  createSurpriseCadence,
  feedBadges,
  markDigestDone,
  myStreak,
  parseRetentionPreferences,
  readerProof,
  retentionPreferencesFromProfile,
  serializeRetentionPreferences,
  updateRetentionPreference,
} from "../src/retention";

describe("surprise cadence", () => {
  it("places rewards every nine to fifteen cards using the injected random source", () => {
    const samples = [0, 0.999];
    const cadence = createSurpriseCadence(() => samples.shift() ?? 0);

    expect(Array.from({ length: 8 }, () => cadence.advance()).some(Boolean)).toBe(false);
    expect(cadence.advance()).toBe(true);
    expect(Array.from({ length: 14 }, () => cadence.advance()).some(Boolean)).toBe(false);
    expect(cadence.advance()).toBe(true);
  });

  it("clamps invalid random samples to a safe interval", () => {
    const cadence = createSurpriseCadence(() => Number.NaN);
    expect(Array.from({ length: 8 }, () => cadence.advance()).some(Boolean)).toBe(false);
    expect(cadence.advance()).toBe(true);
  });
});

describe("feed truth labels", () => {
  it("maps rank policies to the supported badges", () => {
    expect(feedBadges({ policy: "developing", story_n_sources: 4 })).toEqual([
      { kind: "developing", text: "4 fontes" },
    ]);
    expect(feedBadges({ policy: "developing", story_n_sources: 1 })).toEqual([]);
    expect(feedBadges({ policy: "trending" })).toEqual([{ kind: "trending", text: "Em alta" }]);
    expect(feedBadges({ policy: "thompson" })).toEqual([{ kind: "discovery", text: "Descoberta rara" }]);
  });

  it("shows reader proof only when at least three real readers are present", () => {
    expect(readerProof(2)).toBeNull();
    expect(readerProof(3)).toBe("3 pessoas leram");
    expect(readerProof(null)).toBeNull();
  });
});

describe("sound and haptic preferences", () => {
  it("defaults both preferences on and applies saved profile values", () => {
    expect(retentionPreferencesFromProfile(null)).toEqual({ soundOn: true, hapticsOn: true });
    expect(retentionPreferencesFromProfile({ sound_on: false, haptics_on: true })).toEqual({
      soundOn: false,
      hapticsOn: true,
    });
  });

  it("round-trips local preferences and tolerates invalid storage", () => {
    const updated = updateRetentionPreference(
      { soundOn: true, hapticsOn: true },
      "soundOn",
      false,
    );
    expect(parseRetentionPreferences(serializeRetentionPreferences(updated))).toEqual({
      soundOn: false,
      hapticsOn: true,
    });
    expect(parseRetentionPreferences("{")).toEqual({ soundOn: true, hapticsOn: true });
  });
});

describe("retention RPC helpers", () => {
  it("returns typed streak state and marks the digest complete through its RPC", async () => {
    const rpc = vi
      .fn()
      .mockResolvedValueOnce({
        data: { current: 7, best: 12, freezes: 1, today_done: true, next_milestone: 14 },
        error: null,
      })
      .mockResolvedValueOnce({ data: null, error: null });
    const client = { rpc } as unknown as SupabaseClient;

    await expect(myStreak(client)).resolves.toEqual({
      current: 7,
      best: 12,
      freezes: 1,
      today_done: true,
      next_milestone: 14,
    });
    await expect(markDigestDone(client)).resolves.toBeUndefined();
    expect(rpc).toHaveBeenNthCalledWith(1, "my_streak");
    expect(rpc).toHaveBeenNthCalledWith(2, "mark_digest_done");
  });

  it("propagates Supabase errors", async () => {
    const failure = new Error("rpc failed");
    const client = {
      rpc: vi.fn().mockResolvedValue({ data: null, error: failure }),
    } as unknown as SupabaseClient;
    await expect(myStreak(client)).rejects.toBe(failure);
  });
});
