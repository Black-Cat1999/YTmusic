import { createEffect, createRoot, createSignal } from 'solid-js';

import { getLoadedRendererPlugin } from '@/loader/renderer';
import {
  type ProviderName,
  providerNames,
  type ProviderState,
} from '@/plugins/synced-lyrics/providers';
import { config as syncedLyricsConfig } from '@/plugins/synced-lyrics/renderer/renderer';
import { lyricsStore } from '@/plugins/synced-lyrics/renderer/store';

import type { LyricLine, LyricsResult } from '../engine/types';
import type { LyricResult as SyncedLyricResult } from '@/plugins/synced-lyrics/types';

export interface ActiveLyricsState {
  videoId: string | null;
  result: LyricsResult;
  isLoading: boolean;
}

const EMPTY_LYRICS: LyricsResult = {
  kind: 'none',
  source: 'lrclib',
  lines: [],
};

const [lyricsState, setLyricsState] = createSignal<ActiveLyricsState>({
  videoId: null,
  result: EMPTY_LYRICS,
  isLoading: false,
});

export { lyricsState };

const [activeSongVideoId, setActiveSongVideoId] = createSignal<string | null>(
  null,
);
let disposeSyncedBridge: (() => void) | undefined;

function isSyncedLyricsActive(): boolean {
  return Boolean(
    getLoadedRendererPlugin('synced-lyrics') && syncedLyricsConfig()?.enabled,
  );
}

function readStarredProvider(videoId: string): ProviderName | null {
  try {
    const raw = localStorage.getItem(`ytmd-sl-starred-${videoId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { provider?: string };
    if (
      parsed.provider &&
      (providerNames as readonly string[]).includes(parsed.provider)
    ) {
      return parsed.provider as ProviderName;
    }
  } catch {
    // Ignore malformed localStorage entries
  }
  return null;
}

function convertSyncedLyricResult(data: SyncedLyricResult): LyricsResult {
  if (data.lines && data.lines.length > 0) {
    let hasWords = false;
    const lines: LyricLine[] = data.lines.map((line) => {
      if (line.words && line.words.length > 0) {
        hasWords = true;
        return {
          timeMs: line.timeInMs,
          text: line.text,
          words: line.words.map((w) => ({
            timeMs: w.timeInMs,
            text: w.word,
          })),
        };
      }
      return {
        timeMs: line.timeInMs,
        text: line.text,
      };
    });

    return {
      kind: hasWords ? 'synced-word' : 'synced-line',
      source: 'lrclib',
      lines,
    };
  }

  if (data.lyrics?.trim()) {
    const plainLines: LyricLine[] = data.lyrics
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
      .map((text) => ({ timeMs: 0, text }));

    if (plainLines.length > 0) {
      return {
        kind: 'plain',
        source: 'lrclib',
        lines: plainLines,
      };
    }
  }

  return EMPTY_LYRICS;
}

function hasUsableData(state: ProviderState | undefined): boolean {
  return Boolean(
    state?.state === 'done' &&
    ((state.data?.lines && state.data.lines.length > 0) ||
      Boolean(state.data?.lyrics?.trim())),
  );
}

function pickBestProviderState(videoId: string): {
  state: ProviderState | undefined;
  anyFetching: boolean;
} {
  const starred = readStarredProvider(videoId);
  if (starred && hasUsableData(lyricsStore.lyrics[starred])) {
    return { state: lyricsStore.lyrics[starred], anyFetching: false };
  }

  const preferred = syncedLyricsConfig()?.preferredProvider;
  if (preferred && hasUsableData(lyricsStore.lyrics[preferred])) {
    return { state: lyricsStore.lyrics[preferred], anyFetching: false };
  }

  const active = lyricsStore.lyrics[lyricsStore.provider];
  if (hasUsableData(active)) {
    return { state: active, anyFetching: false };
  }

  let bestSynced: ProviderState | undefined;
  let bestPlain: ProviderState | undefined;
  let anyFetching = false;

  for (const name of providerNames) {
    const candidate = lyricsStore.lyrics[name];
    if (!candidate) continue;
    if (candidate.state === 'fetching') {
      anyFetching = true;
      continue;
    }
    if (candidate.state !== 'done' || !candidate.data) continue;

    if (candidate.data.lines && candidate.data.lines.length > 0) {
      const hasWords = candidate.data.lines.some(
        (line) => line.words && line.words.length > 0,
      );
      if (hasWords) {
        return { state: candidate, anyFetching: false };
      }
      bestSynced ??= candidate;
    } else if (candidate.data.lyrics?.trim()) {
      bestPlain ??= candidate;
    }
  }

  return {
    state: bestSynced ?? bestPlain,
    anyFetching,
  };
}

export function initLyricsStore(): void {
  disposeSyncedBridge?.();
  createRoot((dispose) => {
    disposeSyncedBridge = dispose;

    createEffect(() => {
      const videoId = activeSongVideoId();
      const providerSnapshots = providerNames.map((name) => ({
        state: lyricsStore.lyrics[name]?.state,
        data: lyricsStore.lyrics[name]?.data,
      }));
      const activeProvider = lyricsStore.provider;
      const syncedCfg = syncedLyricsConfig();

      if (
        !videoId ||
        !isSyncedLyricsActive() ||
        !activeProvider ||
        !syncedCfg
      ) {
        setLyricsState({
          videoId,
          result: EMPTY_LYRICS,
          isLoading: false,
        });
        return;
      }

      const { state: picked, anyFetching } = pickBestProviderState(videoId);
      if (picked?.data) {
        setLyricsState({
          videoId,
          result: convertSyncedLyricResult(picked.data),
          isLoading: false,
        });
        return;
      }

      const allSettled = providerSnapshots.every((p) => p.state !== 'fetching');
      setLyricsState({
        videoId,
        result: EMPTY_LYRICS,
        isLoading: anyFetching && !allSettled,
      });
    });
  });
}

export function setActiveLyricsVideoId(videoId: string): void {
  setActiveSongVideoId(videoId);
}

export function clearLyricsStore(): void {
  disposeSyncedBridge?.();
  disposeSyncedBridge = undefined;
  setActiveSongVideoId(null);
  setLyricsState({
    videoId: null,
    result: EMPTY_LYRICS,
    isLoading: false,
  });
}
