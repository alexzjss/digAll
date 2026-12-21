import { createElement, useCallback, useMemo, useRef, useState, type ComponentRef, type ComponentType } from "react";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { BlurView, BlurTargetView } from "expo-blur";
import { WebView } from "react-native-webview";
import {
  badgeText,
  feedBadges,
  readerProof,
  shortDate,
  sourceLabel,
  spotifyTrackId,
  youtubeId,
  type Badge,
  type FeedItem,
  type Rating,
} from "@digall/core";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, { runOnJS, useAnimatedStyle, useReducedMotion, useSharedValue, withSpring } from "react-native-reanimated";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { Icon } from "@/components/Icon";
import { colors, categoryColors, categoryLabels } from "@/theme";

type FeedCardProps = {
  item: FeedItem;
  height: number;
  rating: Rating;
  playerOpen: boolean;
  active?: boolean;
  socialBadge?: Badge;
  onRate: (value: Rating) => void;
  onRead: (item: FeedItem) => void;
  onShare: (item: FeedItem) => void;
  onSource: (item: FeedItem) => void;
  onPlayerOpenChange: (open: boolean) => void;
  onRevealed?: () => void;
};

const IFrame = "iframe" as unknown as ComponentType<Record<string, unknown>>;

export function FeedCard(props: FeedCardProps) {
  const {
    item,
    height,
    rating,
    playerOpen,
    active = true,
    socialBadge,
    onRate,
    onRead,
    onShare,
    onSource,
    onPlayerOpenChange,
    onRevealed,
  } = props;
  const [failedImageId, setFailedImageId] = useState<number | null>(null);
  const [revealedItemId, setRevealedItemId] = useState<number | null>(null);
  const imageFailed = failedImageId === item.item_id;
  const revealed = !item.surprise || revealedItemId === item.item_id;
  const reduceMotion = useReducedMotion();
  const blurTarget = useRef<ComponentRef<typeof View>>(null);
  const offset = useSharedValue(0);
  const kind = item.kind;
  const accent = categoryColors[kind];
  const isMedia = kind === "video" || kind === "music";
  const notifyPlayerOpenChange = useCallback((open: boolean) => onPlayerOpenChange(open), [onPlayerOpenChange]);
  const mediaId = kind === "video" ? youtubeId(item.url) : kind === "music" ? spotifyTrackId(item.url) : null;
  const mediaUrl =
    kind === "video" && mediaId
      ? `https://www.youtube-nocookie.com/embed/${mediaId}?autoplay=1&playsinline=1&rel=0`
      : kind === "music" && mediaId
        ? `https://open.spotify.com/embed/track/${mediaId}?utm_source=generator`
        : null;
  const mediaHtml = mediaUrl
    ? `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{width:100%;height:100%;margin:0;padding:0;overflow:hidden;background:#000}iframe{display:block;width:100%;height:100%;border:0}</style></head><body><iframe src="${mediaUrl}" allow="autoplay; encrypted-media; picture-in-picture; web-share" allowfullscreen></iframe></body></html>`
    : "";
  const badges = useMemo(() => feedBadges(item), [item]);
  const likeCount = Math.max(
    0,
    (item.pop_likes ?? 0) + (rating === 1 && item.rating !== 1 ? 1 : rating !== 1 && item.rating === 1 ? -1 : 0),
  );
  const tapGesture = useMemo(() => {
    const doubleTap = Gesture.Tap()
      .numberOfTaps(2)
      .maxDelay(260)
      .onEnd((_event, success) => {
        if (success) runOnJS(onRate)(1);
      });
    const singleTap = Gesture.Tap()
      .maxDuration(230)
      .onEnd((_event, success) => {
        if (!success) return;
        if (isMedia && mediaUrl) {
          runOnJS(notifyPlayerOpenChange)(true);
        } else {
          runOnJS(onRead)(item);
        }
      });
    const pan = Gesture.Pan()
      .activeOffsetX([-15, 15])
      .failOffsetY([-10, 10])
      .onUpdate((event) => {
        // eslint-disable-next-line react-hooks/immutability
        offset.value = event.translationX;
      })
      .onEnd((event) => {
        const delta = event.translationX;
        if (delta > 105 || event.velocityX > 650) runOnJS(onRate)(1);
        else if (delta < -105 || event.velocityX < -650) runOnJS(onRate)(-1);
        // eslint-disable-next-line react-hooks/immutability
        offset.value = reduceMotion ? 0 : withSpring(0, { damping: 18 });
      });
    return Gesture.Race(pan, Gesture.Exclusive(doubleTap, singleTap));
  }, [isMedia, item, mediaUrl, offset, onRate, notifyPlayerOpenChange, onRead, reduceMotion]);
  const cardStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: offset.value }, { rotateZ: `${offset.value / 30}deg` }],
  }));

  function startPlayer() {
    if (!mediaUrl) return;
    onPlayerOpenChange(true);
  }

  function closePlayer() {
    onPlayerOpenChange(false);
  }

  const photo = item.image_url && !imageFailed;
  const firstBadge = socialBadge ? badgeText(socialBadge) : null;
  const proof = readerProof(item.pop_readers_24h);

  return (
    <View style={[styles.card, { height }]}>
      <BlurTargetView ref={blurTarget} style={styles.body}>
        <GestureDetector gesture={tapGesture} touchAction="pan-y">
        <Animated.View style={[styles.bodyContent, cardStyle]}>
          {photo ? (
            <Image
              cachePolicy="memory-disk"
              contentFit="cover"
              onError={() => setFailedImageId(item.item_id)}
              source={{ uri: item.image_url! }}
              style={StyleSheet.absoluteFill}
              transition={180}
            />
          ) : (
            <LinearGradient
              colors={[`${accent}B8`, "#17181D", "#080809"]}
              end={{ x: 0.9, y: 1 }}
              start={{ x: 0.1, y: 0 }}
              style={StyleSheet.absoluteFill}
            >
              <View style={styles.typeCover}>
                <Text style={[styles.typeCoverLabel, { color: accent }]}>{categoryLabels[kind].singular.toUpperCase()}</Text>
                <Text numberOfLines={2} style={styles.typeCoverTitle}>{sourceLabel(item)}</Text>
              </View>
            </LinearGradient>
          )}
          <LinearGradient
            colors={["transparent", "rgba(0,0,0,0.30)", "rgba(0,0,0,0.94)"]}
            locations={[0, 0.48, 1]}
            style={styles.scrim}
          />
          <View style={[styles.copy, { paddingRight: 80 }]}>
            <View style={styles.metaRow}>
              <Text style={[styles.category, { color: accent }]}>{categoryLabels[kind].singular.toUpperCase()}</Text>
              {item.published_at && <Text style={styles.date}>{shortDate(item.published_at)}</Text>}
            </View>
            <Text numberOfLines={4} style={styles.title}>{item.title}</Text>
            {item.summary ? <Text numberOfLines={3} style={styles.summary}>{item.summary}</Text> : null}
            <Text numberOfLines={1} style={styles.source}>{sourceLabel(item)}</Text>
            {proof ? <Text style={styles.proof}>{proof}</Text> : null}
            {firstBadge ? <Text numberOfLines={1} style={styles.socialProof}>{firstBadge}</Text> : null}
            {item.reason ? <Text numberOfLines={1} style={styles.reason}>{item.reason}</Text> : null}
            {badges.length > 0 && (
              <View style={styles.badges}>
                {badges.map((badge) => (
                  <Text key={badge.kind} style={[styles.badge, { borderColor: `${accent}90`, color: colors.text }]}>
                    {badge.text}
                  </Text>
                ))}
              </View>
            )}
          </View>
          {isMedia && mediaUrl && !playerOpen && active && (
            <Pressable accessibilityLabel={`Reproduzir ${categoryLabels[kind].singular.toLowerCase()}`} onPress={startPlayer} style={styles.playButton}>
              <Icon color={colors.text} name="play" size={22} />
            </Pressable>
          )}
          {playerOpen && mediaUrl && (
            <View style={styles.player}>
              {Platform.OS === "web" ? (
                createElement(IFrame, {
                  allow: "autoplay; encrypted-media; picture-in-picture; web-share",
                  allowFullScreen: true,
                  frameBorder: "0",
                  referrerPolicy: "strict-origin-when-cross-origin",
                  src: mediaUrl,
                  style: { border: 0, height: "100%", width: "100%" },
                  title: item.title,
                })
              ) : (
                <WebView
                  allowsFullscreenVideo
                  javaScriptEnabled
                  mediaPlaybackRequiresUserAction={false}
                  source={{ html: mediaHtml, baseUrl: "https://www.digall.app" }}
                  style={styles.webview}
                />
              )}
            </View>
          )}
        </Animated.View>
        </GestureDetector>
      </BlurTargetView>
      {item.surprise && !revealed && (
        <>
          <BlurView
            blurMethod="dimezisBlurView"
            blurTarget={blurTarget}
            intensity={70}
            pointerEvents="none"
            tint="dark"
            style={styles.surpriseBlur}
          />
          <Pressable
            accessibilityLabel="Revelar descoberta"
            accessibilityRole="button"
            onPress={() => {
              setRevealedItemId(item.item_id);
              onRevealed?.();
            }}
            style={styles.surprise}
          >
            <View style={styles.surpriseContent}>
              <Text style={styles.surpriseEyebrow}>UMA DESCOBERTA PARA VOCÊ</Text>
              <Text style={styles.surpriseTitle}>Fora do seu caminho de sempre.</Text>
              <View style={styles.revealButton}><Text style={styles.revealText}>Revelar</Text></View>
            </View>
          </Pressable>
        </>
      )}
      {playerOpen && mediaUrl && (
        <Pressable
          accessibilityLabel="Fechar player"
          accessibilityRole="button"
          hitSlop={6}
          onPress={closePlayer}
          style={styles.closePlayer}
        >
          <Icon color={colors.text} name="close" size={22} />
        </Pressable>
      )}
      <View style={styles.rail}>
        <Pressable accessibilityLabel={`Fonte: ${sourceLabel(item)}`} accessibilityRole="button" onPress={() => onSource(item)} style={styles.railButton}>
          <View style={[styles.sourceAvatar, { borderColor: accent }]}>
            <Text style={styles.sourceInitial}>{sourceLabel(item).slice(0, 1).toUpperCase()}</Text>
          </View>
          <Text style={styles.railLabel}>Fonte</Text>
        </Pressable>
        <Pressable
          accessibilityLabel={rating === 1 ? "Remover gostei" : "Gostei"}
          accessibilityRole="button"
          onPress={() => onRate(rating === 1 ? null : 1)}
          style={styles.railButton}
        >
          <Icon color={rating === 1 ? colors.news : colors.text} filled={rating === 1} name="heart" size={22} />
          {likeCount > 0 && <Text style={styles.likeCount}>{likeCount}</Text>}
          <Text style={styles.railLabel}>Gostei</Text>
        </Pressable>
        <Pressable accessibilityLabel="Passo" accessibilityRole="button" onPress={() => onRate(rating === -1 ? null : -1)} style={styles.railButton}>
          <Icon color={colors.text} name="pass" size={22} />
          <Text style={styles.railLabel}>Passo</Text>
        </Pressable>
        <Pressable accessibilityLabel="Ler" accessibilityRole="button" onPress={() => onRead(item)} style={styles.railButton}>
          <Icon color={colors.text} name="read" size={22} />
          <Text style={styles.railLabel}>Ler</Text>
        </Pressable>
        <Pressable accessibilityLabel="Enviar" accessibilityRole="button" onPress={() => onShare(item)} style={styles.railButton}>
          <Icon color={colors.text} name="send" size={22} />
          <Text style={styles.railLabel}>Enviar</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, overflow: "hidden", position: "relative", width: "100%" },
  body: { flex: 1, overflow: "hidden" },
  bodyContent: { flex: 1, justifyContent: "flex-end", overflow: "hidden" },
  typeCover: { left: 0, maxHeight: "35%", paddingHorizontal: 28, position: "absolute", right: 0, top: "18%" },
  typeCoverLabel: { fontFamily: "Inter_600SemiBold", fontSize: 12, letterSpacing: 2, marginBottom: 20 },
  typeCoverTitle: { color: colors.text, fontFamily: "Fraunces_600SemiBold", fontSize: 34, lineHeight: 40 },
  scrim: { ...StyleSheet.absoluteFill },
  copy: { gap: 7, paddingBottom: 24, paddingHorizontal: 20, zIndex: 1 },
  metaRow: { alignItems: "center", flexDirection: "row", gap: 10 },
  category: { fontFamily: "Inter_600SemiBold", fontSize: 11, letterSpacing: 1.2 },
  date: { color: colors.muted, fontFamily: "Inter_500Medium", fontSize: 11 },
  title: { color: colors.text, fontFamily: "Fraunces_600SemiBold", fontSize: 29, lineHeight: 35 },
  summary: { color: "rgba(255,255,255,0.87)", fontFamily: "Inter_400Regular", fontSize: 13, lineHeight: 19 },
  source: { color: colors.text, fontFamily: "Inter_600SemiBold", fontSize: 12, marginTop: 3 },
  proof: { color: "rgba(255,255,255,0.76)", fontFamily: "Inter_500Medium", fontSize: 11 },
  socialProof: { color: "rgba(255,255,255,0.76)", fontFamily: "Inter_500Medium", fontSize: 11 },
  reason: { color: colors.faint, fontFamily: "Inter_400Regular", fontSize: 11 },
  badges: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 3 },
  badge: { borderRadius: 11, borderWidth: 1, fontFamily: "Inter_600SemiBold", fontSize: 10, overflow: "hidden", paddingHorizontal: 8, paddingVertical: 4 },
  playButton: { alignItems: "center", backgroundColor: "rgba(0,0,0,0.55)", borderColor: "rgba(255,255,255,0.8)", borderRadius: 32, borderWidth: 1, height: 64, justifyContent: "center", left: "50%", position: "absolute", top: "42%", transform: [{ translateX: -32 }], width: 64, zIndex: 2 },
  surpriseBlur: { ...StyleSheet.absoluteFill, zIndex: 3 },
  surprise: { ...StyleSheet.absoluteFill, alignItems: "center", backgroundColor: "rgba(10,10,12,0.58)", justifyContent: "center", padding: 26, zIndex: 4 },
  surpriseContent: { alignItems: "center", gap: 16, maxWidth: 280 },
  surpriseEyebrow: { color: colors.paper, fontFamily: "Inter_600SemiBold", fontSize: 10, letterSpacing: 1.6, textAlign: "center" },
  surpriseTitle: { color: colors.text, fontFamily: "Fraunces_600SemiBold", fontSize: 28, lineHeight: 34, textAlign: "center" },
  revealButton: { backgroundColor: colors.text, borderRadius: 22, minWidth: 120, paddingHorizontal: 22, paddingVertical: 12 },
  revealText: { color: colors.ink, fontFamily: "Inter_600SemiBold", fontSize: 14, textAlign: "center" },
  player: { ...StyleSheet.absoluteFill, backgroundColor: "#000", zIndex: 5 },
  webview: { backgroundColor: "#000", flex: 1 },
  closePlayer: { alignItems: "center", backgroundColor: "rgba(14,14,16,0.84)", borderColor: "rgba(255,255,255,0.38)", borderRadius: 26, borderWidth: 1, height: 48, justifyContent: "center", left: 14, position: "absolute", top: 14, width: 48, zIndex: 8 },
  rail: { alignItems: "center", bottom: 14, gap: 10, position: "absolute", right: 10, zIndex: 7 },
  railButton: { alignItems: "center", backgroundColor: "rgba(10,10,12,0.42)", borderRadius: 18, justifyContent: "center", minHeight: 56, width: 58 },
  sourceAvatar: { alignItems: "center", backgroundColor: "rgba(255,255,255,0.18)", borderRadius: 18, borderWidth: 1.5, height: 34, justifyContent: "center", width: 34 },
  sourceInitial: { color: colors.text, fontFamily: "Inter_600SemiBold", fontSize: 15 },
  railLabel: { color: colors.text, fontFamily: "Inter_600SemiBold", fontSize: 9, marginTop: 1 },
  likeCount: { color: colors.text, fontFamily: "Inter_600SemiBold", fontSize: 10, marginTop: -2 },
});
