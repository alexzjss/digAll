"use client";

import { useCallback, useEffect, useState } from "react";
import {
  DEFAULT_RETENTION_PREFERENCES,
  parseRetentionPreferences,
  retentionPreferencesFromProfile,
  serializeRetentionPreferences,
  updateRetentionPreference,
  type RetentionPreferenceKey,
  type RetentionPreferences,
} from "@digall/core";
import { supabase } from "@/lib/supabase";

export const RETENTION_PREFERENCES_KEY = "digall.retention-preferences";

export function useRetentionPreferences(userId: string | null) {
  const [preferences, setPreferences] = useState<RetentionPreferences>(DEFAULT_RETENTION_PREFERENCES);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setReady(false);
    const local = parseRetentionPreferences(localStorage.getItem(RETENTION_PREFERENCES_KEY));
    setPreferences(local);
    if (!userId) {
      setReady(true);
      return () => {
        alive = false;
      };
    }

    Promise.resolve(
      supabase
        .from("profiles")
        .select("sound_on, haptics_on")
        .eq("id", userId)
        .maybeSingle(),
    )
      .then(({ data }) => {
        if (!alive || !data) return;
        const saved = retentionPreferencesFromProfile(data);
        setPreferences(saved);
        localStorage.setItem(RETENTION_PREFERENCES_KEY, serializeRetentionPreferences(saved));
      })
      .catch(() => {})
      .finally(() => alive && setReady(true));
    return () => {
      alive = false;
    };
  }, [userId]);

  const setPreference = useCallback(
    async (key: RetentionPreferenceKey, enabled: boolean) => {
      const next = updateRetentionPreference(preferences, key, enabled);
      setPreferences(next);
      localStorage.setItem(RETENTION_PREFERENCES_KEY, serializeRetentionPreferences(next));
      if (!userId) return;

      const values = key === "soundOn" ? { sound_on: enabled } : { haptics_on: enabled };
      const { error: updateError } = await supabase.from("profiles").update(values).eq("id", userId);
      setError(updateError?.message ?? null);
      if (updateError) throw updateError;
    },
    [preferences, userId],
  );

  return { preferences, setPreference, error, ready };
}
