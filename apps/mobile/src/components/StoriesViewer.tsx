import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Modal, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaView } from "react-native-safe-area-context";
import Animated, { cancelAnimation, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from "react-native-reanimated";
import { markDigestDone, myStreak, saveRating, type FeedItem, type Rating, type StreakState } from "@digall/core";
import { colors } from "@/theme";
import { supabase } from "@/lib/supabase";
import { trackEvent } from "@/lib/events";
import { FeedCard } from "./FeedCard";
import { useRetention } from "@/providers/RetentionProvider";

const STORY_DURATION = 8000;
const confettiColors = [colors.news, colors.paper, colors.video, colors.book, colors.text];

function ConfettiPiece({ index }: { index: number }) {
  const reduceMotion = useReducedMotion();
  const progress = useSharedValue(0);
  const style = useAnimatedStyle(() => ({
    opacity: Math.max(0, 0.9 - progress.value * 0.5),
    transform: [
      { translateY: progress.value * 640 },
      { translateX: Math.sin(index * 2.1) * (14 + index * 2) },
      { rotateZ: `${progress.value * (index % 2 ? 550 : -550)}deg` },
    ],
  }));
  useEffect(() => {
    if (reduceMotion) return;
    progress.value = withRepeat(withTiming(1, { duration: 2000 + (index % 4) * 180 }), -1, false);
    return () => cancelAnimation(progress);
  }, [index, progress, reduceMotion]);
  if (reduceMotion) return null;
  return (
    <Animated.View
      style={[
        styles.confetti,
        style,
        {
          backgroundColor: confettiColors[index % confettiColors.length],
          left: `${(index * 31 + 7) % 100}%`,
          top: -10 - (index % 5) * 24,
          width: index % 3 === 0 ? 7 : 5,
        },
      ]}
    />
  );
}

export function StoriesViewer({
  items,
  initialIndex = 0,
  onClose,
  onRead,
  onShare,
  onSource,
  pauseForReading,
  userId,
  onStreakUpdate,
  children,
}: {
  items: FeedItem[];
  initialIndex?: number;
  onClose: () => void;
  onRead: (item: FeedItem) => void;
  onShare: (item: FeedItem) => void;
  onSource: (item: FeedItem) => void;
  pauseForReading: boolean;
  userId: string | null;
  onStreakUpdate: (state: StreakState | null) => void;
  children?: ReactNode;
}) {
  const { height: screenHeight } = useWindowDimensions();
  const { playCue } = useRetention();
  const reduceMotion = useReducedMotion();
  const [index, setIndex] = useState(() => Math.min(Math.max(0, initialIndex), Math.max(0, items.length - 1)));
  const [playerOpen, setPlayerOpen] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [ratings, setRatings] = useState<Record<number, Rating>>({});
  const remaining = useRef(STORY_DURATION);
  const startedAt = useRef<number | null>(null);
  const completedOnce = useRef(false);
  const progress = useSharedValue(0);
  const current = items[index];
  const currentRating = current
    ? Object.prototype.hasOwnProperty.call(ratings, current.item_id)
      ? ratings[current.item_id]
      : current.rating ?? null
    : null;
  const paused = playerOpen || pauseForReading || completed;
  const animatedProgress = useAnimatedStyle(() => ({ width: `${progress.value * 100}%` }));

  const pieces = useMemo(() => Array.from({ length: 24 }, (_, piece) => piece), []);

  const complete = useCallback(() => {
    if (completedOnce.current) return;
    completedOnce.current = true;
    setCompleted(true);
    setPlayerOpen(false);
    playCue("complete");
    void markDigestDone(supabase)
      .then(() => myStreak(supabase))
      .then(onStreakUpdate)
      .catch(() => undefined);
  }, [onStreakUpdate, playCue]);

  const goTo = useCallback((next: number) => {
    if (!items.length) return;
    if (next >= items.length) {
      complete();
      return;
    }
    const safeIndex = Math.max(0, next);
    // eslint-disable-next-line react-hooks/immutability
    progress.value = 0;
    setPlayerOpen(false);
    setIndex(safeIndex);
  }, [complete, items.length, progress]);

  async function rate(next: Rating) {
    if (!current || !userId) return;
    const previous = currentRating;
    const value = previous === next ? null : next;
    setRatings((state) => ({ ...state, [current.item_id]: value }));
    playCue(value === -1 ? "pass" : "like");
    const saved = await saveRating(supabase, userId, current, value);
    if (!saved) setRatings((state) => ({ ...state, [current.item_id]: previous }));
  }

  useEffect(() => {
    remaining.current = STORY_DURATION;
  }, [index]);

  useEffect(() => {
    if (!current || paused) return;
    const duration = Math.max(0, remaining.current);
    const started = Date.now();
    startedAt.current = started;
    if (reduceMotion) {
      // eslint-disable-next-line react-hooks/immutability
      progress.value = 1;
    } else {
      progress.value = withTiming(1, { duration });
    }
    const timer = setTimeout(() => goTo(index + 1), duration);
    return () => {
      clearTimeout(timer);
      cancelAnimation(progress);
      if (startedAt.current !== null) {
        remaining.current = Math.max(0, remaining.current - (Date.now() - startedAt.current));
        startedAt.current = null;
      }
    };
  }, [current, goTo, index, paused, progress, reduceMotion]);

  useEffect(() => {
    if (!current || !userId) return;
    const startedAt = Date.now();
    trackEvent(userId, current.item_id, "view");
    const timer = setTimeout(() => trackEvent(userId, current.item_id, "dwell", 8), 8000);
    return () => {
      clearTimeout(timer);
      const seconds = Math.floor((Date.now() - startedAt) / 1000);
      if (seconds >= 5 && seconds < 8) trackEvent(userId, current.item_id, "dwell", seconds);
    };
  }, [current, userId]);

  if (items.length === 0) return null;

  return (
    <Modal animationType={reduceMotion ? "none" : "fade"} onRequestClose={onClose} visible>
      <GestureHandlerRootView style={{ flex: 1 }}>
        <SafeAreaView edges={["top", "bottom"]} style={styles.safe}>
          {!completed && current ? (
            <>
              <View style={styles.progressRow}>
                {items.map((story, storyIndex) => (
                  <View key={story.item_id} style={styles.progressTrack}>
                    <Animated.View
                      style={[
                        styles.progressFill,
                        storyIndex < index && styles.progressComplete,
                        storyIndex === index && animatedProgress,
                      ]}
                    />
                  </View>
                ))}
              </View>
              <View style={styles.topline}>
                <View>
                  <Text style={styles.eyebrow}>DIGEST DE HOJE</Text>
                  <Text style={styles.counter}>{index + 1} de {items.length}</Text>
                </View>
                <Pressable accessibilityLabel="Fechar histórias" onPress={onClose} style={styles.close}>
                  <Text style={styles.closeGlyph}>×</Text>
                </Pressable>
              </View>
              <View style={styles.cardStage}>
                <FeedCard
                  key={current.item_id}
                  active
                  height={screenHeight - 134}
                  item={current}
                  onPlayerOpenChange={setPlayerOpen}
                  onRate={(value) => void rate(value)}
                  onRevealed={() => playCue("reveal")}
                  onRead={onRead}
                  onShare={onShare}
                  onSource={onSource}
                  playerOpen={playerOpen}
                  rating={currentRating}
                />
                <Pressable accessibilityLabel="História anterior" disabled={playerOpen} onPress={() => goTo(index - 1)} pointerEvents={playerOpen ? "none" : "auto"} style={[styles.tapZone, styles.leftZone]} />
                <Pressable accessibilityLabel="Próxima história" disabled={playerOpen} onPress={() => goTo(index + 1)} pointerEvents={playerOpen ? "none" : "auto"} style={[styles.tapZone, styles.rightZone]} />
                <Pressable accessibilityLabel="Próxima história" onPress={() => goTo(index + 1)} style={styles.nextButton}>
                  <Text style={styles.nextText}>{index + 1 === items.length ? "Concluir" : "Próxima"} ›</Text>
                </Pressable>
              </View>
            </>
          ) : (
            <View style={styles.completion}>
              <View pointerEvents="none" style={StyleSheet.absoluteFill}>
                {pieces.map((piece) => <ConfettiPiece index={piece} key={piece} />)}
              </View>
              <Text style={styles.completionEmoji}>✦</Text>
              <Text style={styles.completionEyebrow}>DIGEST CONCLUÍDO</Text>
              <Text style={styles.completionTitle}>Você chegou até o fim.</Text>
              <Text style={styles.completionCopy}>Um pouco de curiosidade por dia muda o jeito de ver o mundo.</Text>
              <Pressable onPress={onClose} style={styles.doneButton}>
                <Text style={styles.doneText}>Continuar no Para você</Text>
              </Pressable>
            </View>
          )}
        </SafeAreaView>
        {children}
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safe: { backgroundColor: colors.ink, flex: 1 },
  progressRow: { flexDirection: "row", gap: 4, paddingHorizontal: 12, paddingTop: 6 },
  progressTrack: { backgroundColor: "rgba(255,255,255,0.26)", borderRadius: 4, flex: 1, height: 3, overflow: "hidden" },
  progressFill: { backgroundColor: colors.text, height: 3 },
  progressComplete: { width: "100%" },
  topline: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 18, paddingVertical: 10 },
  eyebrow: { color: colors.faint, fontFamily: "Inter_600SemiBold", fontSize: 9, letterSpacing: 1.4 },
  counter: { color: colors.text, fontFamily: "Inter_600SemiBold", fontSize: 13, marginTop: 2 },
  close: { alignItems: "center", backgroundColor: colors.raised, borderColor: colors.line, borderRadius: 21, borderWidth: 1, height: 42, justifyContent: "center", width: 42 },
  closeGlyph: { color: colors.text, fontFamily: "Inter_400Regular", fontSize: 27, lineHeight: 30, marginTop: -2 },
  cardStage: { flex: 1, position: "relative" },
  tapZone: { bottom: 0, position: "absolute", top: 0, zIndex: 6 },
  leftZone: { left: 0, width: "24%" },
  rightZone: { right: 72, width: "24%" },
  nextButton: { backgroundColor: "rgba(0,0,0,0.60)", borderColor: "rgba(255,255,255,0.38)", borderRadius: 18, borderWidth: 1, bottom: 18, paddingHorizontal: 15, paddingVertical: 10, position: "absolute", right: 78, zIndex: 9 },
  nextText: { color: colors.text, fontFamily: "Inter_600SemiBold", fontSize: 12 },
  completion: { alignItems: "center", flex: 1, justifyContent: "center", overflow: "hidden", padding: 28 },
  confetti: { height: 13, position: "absolute", width: 5 },
  completionEmoji: { color: colors.video, fontSize: 48, marginBottom: 20 },
  completionEyebrow: { color: colors.paper, fontFamily: "Inter_600SemiBold", fontSize: 11, letterSpacing: 1.6 },
  completionTitle: { color: colors.text, fontFamily: "Fraunces_600SemiBold", fontSize: 34, lineHeight: 40, marginTop: 14, textAlign: "center" },
  completionCopy: { color: colors.muted, fontFamily: "Inter_400Regular", fontSize: 15, lineHeight: 22, marginTop: 12, maxWidth: 300, textAlign: "center" },
  doneButton: { backgroundColor: colors.text, borderRadius: 22, marginTop: 32, paddingHorizontal: 22, paddingVertical: 14 },
  doneText: { color: colors.ink, fontFamily: "Inter_600SemiBold", fontSize: 14 },
});
