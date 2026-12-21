import type { RetentionPreferences } from "@digall/core";

export function playRetentionCue(
  preferences: RetentionPreferences,
  kind: "like" | "pass" | "reveal" | "complete" | "milestone",
) {
  if (typeof window === "undefined") return;

  if (preferences.hapticsOn && typeof navigator.vibrate === "function") {
    const vibration = kind === "complete" ? [20, 30, 20]
      : kind === "milestone" ? [30, 40, 30]
        : kind === "pass" ? 8
          : kind === "reveal" ? 18
            : 12;
    navigator.vibrate(vibration);
  }

  if (!preferences.soundOn || typeof window.AudioContext === "undefined") return;
  const context = new window.AudioContext();
  const now = context.currentTime;
  if (kind === "pass") {
    const duration = 0.12;
    const buffer = context.createBuffer(1, Math.ceil(context.sampleRate * duration), context.sampleRate);
    const channel = buffer.getChannelData(0);
    for (let index = 0; index < channel.length; index += 1) channel[index] = (Math.random() * 2 - 1) * (1 - index / channel.length);
    const noise = context.createBufferSource();
    const filter = context.createBiquadFilter();
    const gain = context.createGain();
    noise.buffer = buffer;
    filter.type = "lowpass";
    filter.frequency.value = 1500;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.15, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(context.destination);
    noise.start(now);
    noise.stop(now + duration);
    noise.onended = () => void context.close();
    return;
  }

  const durations = { like: 0.08, reveal: 0.16, complete: 0.34, milestone: 0.48 };
  const tones = kind === "complete" ? [523.25, 659.25, 783.99]
    : kind === "milestone" ? [698.46, 880, 1046.5]
      : [kind === "like" ? 660 : 520];
  const duration = durations[kind];
  const end = tones.length > 1 ? duration * 0.68 : duration;
  tones.forEach((frequency, index) => {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const startAt = now + (tones.length > 1 ? index * 0.08 : 0);
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(frequency, startAt);
    if (kind === "like") oscillator.frequency.exponentialRampToValueAtTime(990, startAt + duration);
    if (kind === "reveal") oscillator.frequency.exponentialRampToValueAtTime(1040, startAt + duration);
    gain.gain.setValueAtTime(0.0001, startAt);
    gain.gain.exponentialRampToValueAtTime(0.15 / tones.length, startAt + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, startAt + end);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start(startAt);
    oscillator.stop(startAt + end);
    oscillator.onended = () => {
      if (index === tones.length - 1) void context.close();
    };
  });
}
