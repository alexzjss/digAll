import { createAudioPlayer, type AudioPlayer } from "expo-audio";
import * as Haptics from "expo-haptics";
import {
  DEFAULT_RETENTION_PREFERENCES,
  retentionPreferencesFromProfile,
  updateRetentionPreference,
  type RetentionPreferenceKey,
  type RetentionPreferences,
} from "@digall/core";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type PropsWithChildren } from "react";
import { useAuth } from "./AuthProvider";
import { supabase } from "@/lib/supabase";

export type Cue = "like" | "pass" | "reveal" | "complete" | "milestone";

type RetentionState = {
  preferences: RetentionPreferences;
  ready: boolean;
  setPreference: (key: RetentionPreferenceKey, enabled: boolean) => Promise<boolean>;
  playCue: (kind: Cue) => void;
};

const RetentionContext = createContext<RetentionState>({
  preferences: DEFAULT_RETENTION_PREFERENCES,
  ready: false,
  setPreference: async () => false,
  playCue: () => undefined,
});

const SOURCES: Record<Cue, number> = {
  like: require("../../assets/sounds/like.wav"),
  pass: require("../../assets/sounds/pass.wav"),
  reveal: require("../../assets/sounds/reveal.wav"),
  complete: require("../../assets/sounds/complete.wav"),
  milestone: require("../../assets/sounds/milestone.wav"),
};

export function RetentionProvider({ children }: PropsWithChildren) {
  const { userId } = useAuth();
  const [storedPreferences, setStoredPreferences] = useState<RetentionPreferences>(DEFAULT_RETENTION_PREFERENCES);
  const [loadedUserId, setLoadedUserId] = useState<string | null>(null);
  const preferences = userId && loadedUserId === userId ? storedPreferences : DEFAULT_RETENTION_PREFERENCES;
  const ready = !userId || loadedUserId === userId;
  const players = useRef<Partial<Record<Cue, AudioPlayer>>>({});

  useEffect(() => {
    try {
      players.current = Object.fromEntries(
        Object.entries(SOURCES).map(([kind, source]) => [kind, createAudioPlayer(source)]),
      ) as Record<Cue, AudioPlayer>;
    } catch {
      players.current = {};
    }
    return () => {
      Object.values(players.current).forEach((player) => player?.remove());
      players.current = {};
    };
  }, []);

  useEffect(() => {
    let active = true;
    if (!userId) return;
    Promise.resolve(
      supabase
        .from("profiles")
        .select("sound_on, haptics_on")
        .eq("id", userId)
        .maybeSingle(),
    )
      .then(({ data }) => {
        if (!active) return;
        setStoredPreferences(retentionPreferencesFromProfile(data));
        setLoadedUserId(userId);
      })
      .catch(() => {
        if (active) setLoadedUserId(userId);
      });
    return () => {
      active = false;
    };
  }, [userId]);

  const setPreference = useCallback(
    async (key: RetentionPreferenceKey, enabled: boolean) => {
      if (!userId) return false;
      const previous = preferences;
      const next = updateRetentionPreference(previous, key, enabled);
      setStoredPreferences(next);
      const column = key === "soundOn" ? "sound_on" : "haptics_on";
      const { error } = await supabase.from("profiles").update({ [column]: enabled }).eq("id", userId);
      if (error) setStoredPreferences(previous);
      return !error;
    },
    [preferences, userId],
  );

  const playCue = useCallback(
    (kind: Cue) => {
      if (preferences.soundOn) {
        const player = players.current[kind];
        if (player) {
          try {
            player.seekTo(0);
            player.play();
          } catch {}
        }
      }
      if (!preferences.hapticsOn) return;
      if (kind === "complete" || kind === "milestone") {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      } else {
        const style = kind === "pass" ? Haptics.ImpactFeedbackStyle.Light : Haptics.ImpactFeedbackStyle.Medium;
        void Haptics.impactAsync(style).catch(() => undefined);
      }
    },
    [preferences],
  );

  return (
    <RetentionContext.Provider value={{ preferences, ready, setPreference, playCue }}>
      {children}
    </RetentionContext.Provider>
  );
}

export function useRetention() {
  return useContext(RetentionContext);
}
