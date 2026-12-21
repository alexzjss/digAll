#!/usr/bin/env python3
"""Generate the five short retention cues used by the mobile app."""

import math
import wave
from pathlib import Path

import numpy as np


SAMPLE_RATE = 22_050
OUTPUT = Path(__file__).resolve().parents[1] / "assets" / "sounds"


def gain_envelope(length: int, end: float, peak: float) -> np.ndarray:
    times = np.arange(length, dtype=np.float64) / SAMPLE_RATE
    attack = 0.012
    attack_gain = 0.0001 * np.exp(np.log(peak / 0.0001) * np.minimum(times / attack, 1))
    decay_progress = np.clip((times - attack) / max(end - attack, 1e-6), 0, 1)
    decay_gain = peak * np.exp(np.log(0.0001 / peak) * decay_progress)
    return np.where(times < attack, attack_gain, decay_gain)


def tone(frequency: float, end_frequency: float | None, length: int, peak: float) -> np.ndarray:
    times = np.arange(length, dtype=np.float64) / SAMPLE_RATE
    if end_frequency is None:
        frequencies = np.full(length, frequency, dtype=np.float64)
    else:
        frequencies = frequency * np.exp(np.log(end_frequency / frequency) * times / (length / SAMPLE_RATE))
    phase = 2 * np.pi * np.cumsum(frequencies) / SAMPLE_RATE
    return np.sin(phase) * gain_envelope(length, length / SAMPLE_RATE, peak)


def note_sequence(frequencies: list[float], duration: float) -> np.ndarray:
    note_duration = duration * 0.68
    offset = 0.08
    total = int((offset * (len(frequencies) - 1) + note_duration) * SAMPLE_RATE)
    output = np.zeros(total, dtype=np.float64)
    note_length = int(note_duration * SAMPLE_RATE)
    for index, frequency in enumerate(frequencies):
        start = int(index * offset * SAMPLE_RATE)
        output[start : start + note_length] += tone(frequency, None, note_length, 0.15 / len(frequencies))
    return output


def pass_cue() -> np.ndarray:
    length = int(0.12 * SAMPLE_RATE)
    rng = np.random.default_rng(19)
    noise = rng.uniform(-1, 1, length) * (1 - np.arange(length) / length)
    alpha = 1 - math.exp(-2 * math.pi * 1500 / SAMPLE_RATE)
    filtered = np.empty(length, dtype=np.float64)
    previous = 0.0
    for index, sample in enumerate(noise):
        previous += alpha * (sample - previous)
        filtered[index] = previous
    return filtered * gain_envelope(length, 0.12, 0.15)


def write(name: str, samples: np.ndarray) -> None:
    OUTPUT.mkdir(parents=True, exist_ok=True)
    pcm = np.clip(samples, -1, 1)
    pcm = np.round(pcm * 32767).astype("<i2")
    with wave.open(str(OUTPUT / f"{name}.wav"), "wb") as output:
        output.setnchannels(1)
        output.setsampwidth(2)
        output.setframerate(SAMPLE_RATE)
        output.writeframes(pcm.tobytes())


def main() -> None:
    like_length = int(0.08 * SAMPLE_RATE)
    reveal_length = int(0.16 * SAMPLE_RATE)
    write("like", tone(660, 990, like_length, 0.15))
    write("pass", pass_cue())
    write("reveal", tone(520, 1040, reveal_length, 0.15))
    write("complete", note_sequence([523.25, 659.25, 783.99], 0.34))
    write("milestone", note_sequence([698.46, 880, 1046.5], 0.48))


if __name__ == "__main__":
    main()
