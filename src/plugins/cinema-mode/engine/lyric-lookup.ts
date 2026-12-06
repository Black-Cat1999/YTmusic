/* oxlint-disable @stylistic/no-mixed-operators */
import type { LyricLine, LyricsKind } from './types';

export interface WordTimingState {
  words: string[];
  activeWordIndex: number;
  activeWordProgress: number;
  wordStartTimesMs: number[];
  wordDurationsMs: number[];
}

const MAX_LINE_INTERPOLATION_MS = 6000;

/**
 * Binary search for the active lyric line index at `timeMs`.
 * Returns -1 before the first lyric timestamp or when lines are empty.
 */
export function findActiveLineIndex(
  lines: readonly LyricLine[],
  timeMs: number,
): number {
  if (lines.length === 0) {
    return -1;
  }

  const first = lines[0];
  if (!first || timeMs < first.timeMs) {
    return -1;
  }

  let low = 0;
  let high = lines.length - 1;
  let best = 0;

  while (low <= high) {
    const mid = (low + high) >>> 1;
    const candidate = lines[mid];
    if (!candidate) {
      break;
    }

    if (candidate.timeMs <= timeMs) {
      best = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  return best;
}

/**
 * Computes word activation times, durations, and active word index for a lyric line.
 * - `synced-word`: uses exact `<mm:ss.xx>` word timestamps.
 * - `synced-line`: interpolates visually by character weight capped at 6000 ms.
 */
export function computeWordTiming(
  line: LyricLine,
  kind: LyricsKind,
  nextLineTimeMs: number | undefined,
  adjustedTimeMs: number,
): WordTimingState {
  if (kind === 'synced-word' && line.words && line.words.length > 0) {
    const words = line.words.map((w) => w.text);
    const wordStartTimesMs = line.words.map((w) => w.timeMs);
    const wordDurationsMs: number[] = [];

    for (let i = 0; i < wordStartTimesMs.length; i += 1) {
      const start = wordStartTimesMs[i] ?? line.timeMs;
      const next =
        wordStartTimesMs[i + 1] ??
        Math.min(
          nextLineTimeMs ?? start + 900,
          start + MAX_LINE_INTERPOLATION_MS,
        );
      wordDurationsMs.push(Math.max(150, next - start));
    }

    let activeWordIndex = -1;
    for (let i = 0; i < wordStartTimesMs.length; i += 1) {
      const start = wordStartTimesMs[i] ?? 0;
      if (adjustedTimeMs >= start) {
        activeWordIndex = i;
      } else {
        break;
      }
    }

    let activeWordProgress = 0;
    if (activeWordIndex >= 0) {
      const start = wordStartTimesMs[activeWordIndex] ?? line.timeMs;
      const span = Math.max(120, wordDurationsMs[activeWordIndex] ?? 450);
      activeWordProgress = Math.max(
        0,
        Math.min(1, (adjustedTimeMs - start) / span),
      );
    }

    return {
      words,
      activeWordIndex,
      activeWordProgress,
      wordStartTimesMs,
      wordDurationsMs,
    };
  }

  const tokens = line.text
    .trim()
    .split(/\s+/)
    .filter((token) => token.length > 0);
  if (tokens.length === 0) {
    return {
      words: [],
      activeWordIndex: -1,
      activeWordProgress: 0,
      wordStartTimesMs: [],
      wordDurationsMs: [],
    };
  }

  const rawDuration =
    nextLineTimeMs !== undefined && nextLineTimeMs > line.timeMs
      ? nextLineTimeMs - line.timeMs
      : MAX_LINE_INTERPOLATION_MS;
  const lineDurationMs = Math.max(
    600,
    Math.min(rawDuration, MAX_LINE_INTERPOLATION_MS),
  );

  const weights = tokens.map((token) => Math.max(2, token.length));
  const totalWeight = weights.reduce((acc, w) => acc + w, 0);

  const wordStartTimesMs: number[] = [];
  const wordEndTimesMs: number[] = [];
  const wordDurationsMs: number[] = [];
  let cursorMs = line.timeMs;

  for (let i = 0; i < tokens.length; i += 1) {
    const share = ((weights[i] ?? 2) / totalWeight) * lineDurationMs;
    wordStartTimesMs.push(cursorMs);
    cursorMs += share;
    wordEndTimesMs.push(cursorMs);
    wordDurationsMs.push(share);
  }

  let activeWordIndex = -1;
  let activeWordProgress = 0;
  for (let i = 0; i < tokens.length; i += 1) {
    const start = wordStartTimesMs[i] ?? line.timeMs;
    const end = wordEndTimesMs[i] ?? start + 400;
    if (adjustedTimeMs >= start) {
      activeWordIndex = i;
      activeWordProgress = Math.max(
        0,
        Math.min(1, (adjustedTimeMs - start) / Math.max(100, end - start)),
      );
    } else {
      break;
    }
  }

  return {
    words: tokens,
    activeWordIndex,
    activeWordProgress,
    wordStartTimesMs,
    wordDurationsMs,
  };
}
