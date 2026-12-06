import {
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  onMount,
  Show,
} from 'solid-js';

import { Aurora } from './Aurora';
import { lyricsState } from './lyrics-store';
import {
  currentSong,
  durationMs,
  getPearAudioMetrics,
  getPlaybackTimeMs,
  isPlaying,
  nextPearTrack,
  previousPearTrack,
  togglePearPlayPause,
} from './player-bridge';

import { ConstellationRenderer } from '../engine/constellation-renderer';
import { findActiveLineIndex } from '../engine/lyric-lookup';
import {
  DEFAULT_WALLPAPER_PALETTE,
  extractArtworkPalette,
  type WallpaperPalette,
} from '../engine/palette-extractor';

import type { VisualizerFrameContext } from '../engine/types';
import type {
  CinemaModeConfig,
  CinemaVisualStyle,
  LyricsMotionMode,
  ReducedMotionPreference,
} from '../types';
import type { RendererContext } from '@/types/contexts';

export interface CinemaOverlayProps {
  config: CinemaModeConfig;
  ipc: RendererContext<CinemaModeConfig>['ipc'];
  onClose: () => void;
  onUpdateConfig: (partial: Partial<Omit<CinemaModeConfig, 'enabled'>>) => void;
}

export const CinemaOverlay = (props: CinemaOverlayProps) => {
  let overlayRef: HTMLDivElement | undefined;
  let canvasRef: HTMLCanvasElement | undefined;
  let rendererInstance: ConstellationRenderer | null = null;

  const [overlayReady, setOverlayReady] = createSignal(false);
  const [artworkSettled, setArtworkSettled] = createSignal(false);
  const [palette, setPalette] = createSignal<WallpaperPalette>(
    DEFAULT_WALLPAPER_PALETTE,
  );
  const [isFullscreen, setIsFullscreen] = createSignal(
    document.fullscreenElement !== null,
  );

  const [systemReduceMotion, setSystemReduceMotion] = createSignal(
    typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );

  const effectiveReducedMotion = createMemo(() => {
    const pref: ReducedMotionPreference = props.config.reducedMotion;
    if (pref === 'reduce') return true;
    if (pref === 'no-preference') return false;
    return systemReduceMotion();
  });

  const visualStyle = (): CinemaVisualStyle =>
    props.config.visualStyle ?? 'aurora';
  const lyricsMotion = (): LyricsMotionMode =>
    props.config.lyricsMotion ?? 'dynamic';
  const auroraHeight = (): number =>
    Math.max(0.15, Math.min(0.9, props.config.auroraHeight ?? 0.45));

  let lastTrackKey = '';
  createEffect(() => {
    const song = currentSong();
    const nextKey = `${song?.videoId ?? 'idle'}:${song?.imageSrc ?? 'none'}`;
    if (nextKey === lastTrackKey) {
      return;
    }
    lastTrackKey = nextKey;

    const imageSrc = song?.imageSrc ?? null;
    let cancelled = false;

    const loadPalette = async () => {
      let paletteSourceUrl: string | null = imageSrc;
      if (imageSrc && !imageSrc.startsWith('data:')) {
        try {
          const dataUrl = (await props.ipc.invoke(
            'cinema-mode:fetch-image',
            imageSrc,
          )) as string | null;
          if (dataUrl) {
            paletteSourceUrl = dataUrl;
          }
        } catch {
          // Fall back to direct URL if IPC fails
        }
      }
      const nextPalette = await extractArtworkPalette(paletteSourceUrl);
      if (cancelled) return;
      setPalette(nextPalette);
      rendererInstance?.setPalette(nextPalette);
    };

    loadPalette().catch(() => {});

    onCleanup(() => {
      cancelled = true;
    });
  });

  const exitOverlay = () => {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
    props.onClose();
  };

  const toggleFullscreen = async () => {
    if (!overlayRef) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await overlayRef.requestFullscreen();
      }
    } catch {
      // Browser/Electron may reject without gesture
    }
  };

  onMount(() => {
    document.documentElement.dataset.pearCinemaOpen = 'true';
    document.dispatchEvent(
      new CustomEvent('pear-cinema:state', { detail: { open: true } }),
    );
    requestAnimationFrame(() => {
      setOverlayReady(true);
      requestAnimationFrame(() => {
        setArtworkSettled(true);
      });
    });

    if (
      props.config.useFullscreen &&
      overlayRef &&
      !document.fullscreenElement
    ) {
      overlayRef.requestFullscreen().catch(() => {});
    }

    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const onMotionChange = (e: MediaQueryListEvent) =>
      setSystemReduceMotion(e.matches);
    mq?.addEventListener('change', onMotionChange);

    const onFullscreenChange = () =>
      setIsFullscreen(document.fullscreenElement !== null);
    document.addEventListener('fullscreenchange', onFullscreenChange);

    const onKeyDown = (event: KeyboardEvent) => {
      const activeTag = document.activeElement?.tagName;
      const isTyping = activeTag === 'INPUT' || activeTag === 'TEXTAREA';

      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        exitOverlay();
        return;
      }

      if (event.key === ' ' && !isTyping) {
        event.preventDefault();
        event.stopPropagation();
        togglePearPlayPause();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);

    const canvas = canvasRef;
    const ctx = canvas?.getContext('2d') ?? null;
    const renderer = new ConstellationRenderer();
    rendererInstance = renderer;

    let width = canvas?.clientWidth || window.innerWidth;
    let height = canvas?.clientHeight || window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const applySize = () => {
      if (!canvas || !ctx) return;
      width = Math.max(1, canvas.clientWidth || window.innerWidth);
      height = Math.max(1, canvas.clientHeight || window.innerHeight);
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      renderer.resize(width, height);
    };

    if (ctx) {
      renderer.init(ctx, width, height);
      renderer.setPalette(palette());
      applySize();
    }

    const resizeObserver =
      canvas && typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => applySize())
        : null;
    if (canvas && resizeObserver) {
      resizeObserver.observe(canvas);
    }

    let rafId = 0;
    let lastFrameMs = performance.now();
    let renderedVideoId = currentSong()?.videoId ?? '';

    const tick = (nowMs: number) => {
      if (document.hidden) {
        rafId = 0;
        return;
      }

      const deltaMs = Math.min(100, Math.max(0, nowMs - lastFrameMs));
      lastFrameMs = nowMs;

      const song = currentSong();
      const nextVideoId = song?.videoId ?? '';
      if (nextVideoId !== renderedVideoId) {
        renderedVideoId = nextVideoId;
        renderer.resetForTrack();
      }

      const currentTimeMs = getPlaybackTimeMs();
      const curLyrics = lyricsState();
      const activeLineIndex =
        curLyrics.result.kind === 'synced-word' ||
        curLyrics.result.kind === 'synced-line'
          ? findActiveLineIndex(curLyrics.result.lines, currentTimeMs)
          : -1;

      if (ctx) {
        const frame: VisualizerFrameContext = {
          width,
          height,
          dpr,
          nowMs,
          deltaMs,
          currentTimeMs,
          adjustedTimeMs: currentTimeMs,
          durationMs: durationMs(),
          isPlaying: isPlaying(),
          audioMetrics: getPearAudioMetrics(),
          lyrics: curLyrics.result,
          activeLineIndex,
          reducedMotion: effectiveReducedMotion(),
          showAtmosphere: visualStyle() === 'classic',
          lyricsMotion: lyricsMotion(),
        };
        renderer.render(frame);
      }

      rafId = window.requestAnimationFrame(tick);
    };

    const onVisibilityChange = () => {
      if (!document.hidden && rafId === 0) {
        lastFrameMs = performance.now();
        rafId = window.requestAnimationFrame(tick);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    if (!document.hidden) {
      rafId = window.requestAnimationFrame(tick);
    }

    onCleanup(() => {
      delete document.documentElement.dataset.pearCinemaOpen;
      document.dispatchEvent(
        new CustomEvent('pear-cinema:state', { detail: { open: false } }),
      );
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
      }
      document.removeEventListener('visibilitychange', onVisibilityChange);
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      window.removeEventListener('keydown', onKeyDown, true);
      mq?.removeEventListener('change', onMotionChange);
      resizeObserver?.disconnect();
      renderer.dispose();
      rendererInstance = null;
    });
  });

  return (
    <div
      data-ready={overlayReady() ? 'true' : 'false'}
      data-reduced-motion={effectiveReducedMotion() ? 'true' : 'false'}
      data-style={visualStyle()}
      id="pear-cinema-mode-overlay"
      ref={(el) => {
        overlayRef = el;
      }}
    >
      {/* Background: WebGL2 Aurora OR unstretched OG album art with black side framing */}
      <Show
        fallback={
          <div aria-hidden="true" class="pcm-normal-bg">
            <Show when={currentSong()?.imageSrc}>
              <img
                alt=""
                class="pcm-normal-bg-img"
                src={currentSong()!.imageSrc!}
              />
            </Show>
            <div
              class="pcm-normal-bg-scrim"
              style={{
                background: `rgba(4, 6, 14, ${String(Math.max(0.18, palette().scrimAlpha * 0.7))})`,
              }}
            />
          </div>
        }
        when={visualStyle() === 'aurora'}
      >
        <Aurora
          amplitude={1}
          blend={0.5}
          brightness={1}
          colorStops={palette().auroraStops}
          direction="top"
          glow={0.6}
          height={auroraHeight()}
          intro={true}
          layers={1}
          lightMode={false}
          mouseInteraction={true}
          opacity={1}
          reducedMotion={effectiveReducedMotion()}
          scale={1}
          speed={1}
        />
      </Show>

      {/* Top Constellation Lyrics (+ moving border blur slime in Normal mode) */}
      <div class="pcm-canvas-wrap">
        <canvas
          aria-label="Constellation lyrics canvas"
          class="pcm-canvas"
          ref={(el) => {
            canvasRef = el;
          }}
        />
      </div>

      {/* Discreet corner controls (never triggered by general mouse movement) */}
      <div class="pcm-corner-actions">
        <Show when={visualStyle() === 'aurora'}>
          <label class="pcm-height-pill" title="Adjust Aurora height">
            <span>Height</span>
            <input
              aria-label="Aurora height"
              class="pcm-height-slider"
              max="0.9"
              min="0.15"
              onInput={(e) =>
                props.onUpdateConfig({
                  auroraHeight: Number(e.currentTarget.value),
                })
              }
              step="0.05"
              type="range"
              value={auroraHeight()}
            />
          </label>
        </Show>

        <button
          aria-label="Toggle lyrics motion mode"
          class="pcm-pill-btn"
          onClick={() =>
            props.onUpdateConfig({
              lyricsMotion: lyricsMotion() === 'dynamic' ? 'static' : 'dynamic',
            })
          }
          title={
            lyricsMotion() === 'dynamic'
              ? 'Switch lyrics to Static mode'
              : 'Switch lyrics to Dynamic mode'
          }
          type="button"
        >
          {lyricsMotion() === 'dynamic' ? 'Dynamic' : 'Static'}
        </button>

        <button
          aria-label="Switch visual style"
          class="pcm-pill-btn"
          onClick={() =>
            props.onUpdateConfig({
              visualStyle: visualStyle() === 'aurora' ? 'classic' : 'aurora',
            })
          }
          title={
            visualStyle() === 'aurora'
              ? 'Switch to Normal mode'
              : 'Switch to Aurora mode'
          }
          type="button"
        >
          {visualStyle() === 'aurora' ? 'Aurora' : 'Normal'}
        </button>

        <button
          aria-label={isFullscreen() ? 'Exit fullscreen' : 'Enter fullscreen'}
          class="pcm-icon-btn"
          onClick={() => {
            toggleFullscreen().catch(() => {});
          }}
          title={isFullscreen() ? 'Exit fullscreen' : 'Enter fullscreen'}
          type="button"
        >
          <svg
            fill="none"
            height="14"
            stroke="currentColor"
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="1.7"
            viewBox="0 0 24 24"
            width="14"
          >
            <Show
              fallback={<path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />}
              when={isFullscreen()}
            >
              <path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7" />
            </Show>
          </svg>
        </button>

        <button
          aria-label="Exit Cinema Mode (Esc)"
          class="pcm-pill-btn"
          onClick={exitOverlay}
          title="Exit Cinema Mode (Esc)"
          type="button"
        >
          Esc
        </button>
      </div>

      {/* Bottom-right album artwork icon (glides slowly from center -> bottom-right) + transport controls */}
      <div class="pcm-corner-dock">
        <div
          class="pcm-artwork-card"
          data-settled={artworkSettled() ? 'true' : 'false'}
        >
          <Show
            fallback={<div class="pcm-artwork-placeholder" />}
            when={currentSong()?.imageSrc}
          >
            <img
              alt={currentSong()?.title ?? 'Album artwork'}
              class="pcm-artwork-thumb"
              src={currentSong()!.imageSrc!}
            />
          </Show>
        </div>

        <div class="pcm-transport-bar">
          <button
            aria-label="Previous track"
            class="pcm-transport-btn"
            onClick={previousPearTrack}
            title="Previous track"
            type="button"
          >
            <svg
              fill="none"
              height="15"
              stroke="currentColor"
              stroke-linecap="round"
              stroke-linejoin="round"
              stroke-width="2"
              viewBox="0 0 24 24"
              width="15"
            >
              <polygon points="19 20 9 12 19 4 19 20" />
              <line x1="5" x2="5" y1="19" y2="5" />
            </svg>
          </button>

          <button
            aria-label={isPlaying() ? 'Pause' : 'Play'}
            class="pcm-play-btn"
            onClick={togglePearPlayPause}
            title={isPlaying() ? 'Pause' : 'Play'}
            type="button"
          >
            <Show
              fallback={
                <svg
                  fill="currentColor"
                  height="16"
                  viewBox="0 0 24 24"
                  width="16"
                >
                  <polygon points="6 4 20 12 6 20 6 4" />
                </svg>
              }
              when={isPlaying()}
            >
              <svg
                fill="currentColor"
                height="16"
                viewBox="0 0 24 24"
                width="16"
              >
                <rect height="16" width="4" x="6" y="4" />
                <rect height="16" width="4" x="14" y="4" />
              </svg>
            </Show>
          </button>

          <button
            aria-label="Next track"
            class="pcm-transport-btn"
            onClick={nextPearTrack}
            title="Next track"
            type="button"
          >
            <svg
              fill="none"
              height="15"
              stroke="currentColor"
              stroke-linecap="round"
              stroke-linejoin="round"
              stroke-width="2"
              viewBox="0 0 24 24"
              width="15"
            >
              <polygon points="5 4 15 12 5 20 5 4" />
              <line x1="19" x2="19" y1="5" y2="19" />
            </svg>
          </button>
        </div>
      </div>
    </div>
  );
};
