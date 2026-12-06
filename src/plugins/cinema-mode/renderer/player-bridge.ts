import { createSignal } from 'solid-js';

import { getSongInfo } from '@/providers/song-info-front';

import type { AudioMetrics } from '../engine/types';
import type { SongInfo } from '@/providers/song-info';
import type { MusicPlayer } from '@/types/music-player';

export interface CinemaSongSnapshot {
  videoId: string;
  title: string;
  alternativeTitle?: string;
  artist: string;
  album?: string | null;
  imageSrc?: string | null;
  durationMs: number;
}

const [currentSong, setCurrentSong] = createSignal<CinemaSongSnapshot | null>(
  null,
);
const [isPlaying, setIsPlaying] = createSignal<boolean>(false);
const [durationMs, setDurationMs] = createSignal<number>(0);

export { currentSong, durationMs, isPlaying };

let playerApiRef: MusicPlayer | null = null;
let videoElRef: HTMLVideoElement | null = null;
let analyserNode: AnalyserNode | null = null;
let attachedSourceNode: MediaElementAudioSourceNode | null = null;
let frequencyBuffer: Uint8Array<ArrayBuffer> | null = null;
let cachedAudioGraph: {
  audioContext: AudioContext;
  audioSource: MediaElementAudioSourceNode;
} | null = null;

if (typeof document !== 'undefined') {
  document.addEventListener(
    'peard:audio-can-play',
    (
      event: CustomEvent<{
        audioContext: AudioContext;
        audioSource: MediaElementAudioSourceNode;
      }>,
    ) => {
      cachedAudioGraph = event.detail;
    },
    { passive: true },
  );
}

const cleanupFns: Array<() => void> = [];

function normalizeSongInfo(info: Partial<SongInfo>): CinemaSongSnapshot | null {
  const videoId = info.videoId?.trim();
  const title = info.title?.trim();
  if (!videoId && !title) {
    return null;
  }

  return {
    videoId: videoId || title || 'unknown-track',
    title: title || 'Unknown Track',
    alternativeTitle: info.alternativeTitle,
    artist: info.artist?.trim() || 'Unknown Artist',
    album: info.album,
    imageSrc: info.imageSrc ?? readDomArtworkFallback(),
    durationMs:
      info.songDuration && Number.isFinite(info.songDuration)
        ? Math.round(info.songDuration * 1000)
        : readDomDurationMs(),
  };
}

function readDomArtworkFallback(): string | null {
  const apiThumb = playerApiRef
    ?.getPlayerResponse()
    ?.videoDetails?.thumbnail?.thumbnails?.at(-1)
    ?.url?.split('?')?.[0]
    ?.trim();
  if (apiThumb) {
    return apiThumb;
  }

  const img =
    document.querySelector<HTMLImageElement>(
      '#song-image #img.style-scope.yt-img-shadow',
    ) ??
    document.querySelector<HTMLImageElement>(
      'ytmusic-player-bar img.image.ytmusic-player-bar',
    );
  const src = img?.src?.trim();
  if (!src || src.startsWith('data:image/gif')) {
    return null;
  }
  return src;
}

function readDomDurationMs(): number {
  const video = document.querySelector<HTMLVideoElement>('video');
  if (video && Number.isFinite(video.duration) && video.duration > 0) {
    return Math.round(video.duration * 1000);
  }
  const apiDur = playerApiRef?.getDuration();
  if (apiDur && Number.isFinite(apiDur) && apiDur > 0) {
    return Math.round(apiDur * 1000);
  }
  return 0;
}

function syncFromDomAndApi(): void {
  const video = document.querySelector<HTMLVideoElement>('video');
  if (video) {
    videoElRef = video;
    setIsPlaying(!video.paused && !video.ended);
    if (Number.isFinite(video.duration) && video.duration > 0) {
      setDurationMs(Math.round(video.duration * 1000));
    }
  } else if (playerApiRef) {
    setIsPlaying(playerApiRef.getPlayerState() === 1);
  }

  const info = getSongInfo();
  const normalized = normalizeSongInfo(info);
  if (normalized) {
    setCurrentSong((prev) => {
      if (
        prev &&
        prev.videoId === normalized.videoId &&
        prev.title === normalized.title &&
        prev.artist === normalized.artist &&
        prev.imageSrc === normalized.imageSrc
      ) {
        return prev;
      }
      return normalized;
    });
    if (normalized.durationMs > 0) {
      setDurationMs(normalized.durationMs);
    }
    return;
  }

  // Fallback to MusicPlayer.getVideoData() if SongInfo has not updated yet
  if (playerApiRef) {
    const data = playerApiRef.getVideoData();
    if (data?.video_id || data?.title) {
      setCurrentSong({
        videoId: data.video_id || data.title,
        title: data.title || 'Unknown Track',
        artist: data.author || 'Unknown Artist',
        imageSrc: readDomArtworkFallback(),
        durationMs: readDomDurationMs(),
      });
    }
  }
}

function enforceAudioAlbumArtMode(playerApi: MusicPlayer | null): void {
  const player = document.querySelector<HTMLElement>('ytmusic-player');
  if (player) {
    player.style.margin = 'auto 0px';
    if (player.getAttribute('playback-mode') !== 'ATV_PREFERRED') {
      player.setAttribute('playback-mode', 'ATV_PREFERRED');
    }
  }

  // Switch YouTube Music's AV toggle to Song (audio + album art) mode if available
  const songButton = document.querySelector<HTMLButtonElement>(
    'ytmusic-av-toggle button.song-button',
  );
  const videoButton = document.querySelector<HTMLButtonElement>(
    'ytmusic-av-toggle button.video-button',
  );
  if (songButton && videoButton?.getAttribute('aria-pressed') === 'true') {
    songButton.click();
  }

  const songVideo = document.querySelector<HTMLElement>(
    '#song-video.ytmusic-player',
  );
  if (songVideo) {
    songVideo.style.display = 'none';
  }
  const songImageWrap = document.querySelector<HTMLElement>('#song-image');
  if (songImageWrap) {
    songImageWrap.style.display = 'block';
  }

  const thumbnails =
    playerApi?.getPlayerResponse()?.videoDetails?.thumbnail?.thumbnails;
  const bestThumb = thumbnails?.at(-1)?.url?.split('?')?.[0];
  const img = document.querySelector<HTMLImageElement>(
    '#song-image #img.style-scope.yt-img-shadow',
  );
  if (bestThumb && img && img.src !== bestThumb) {
    img.src = bestThumb;
  }
}

export function attachPearPlayerBridge(
  playerApi: MusicPlayer,
  onSongUpdated: (song: CinemaSongSnapshot) => void,
): void {
  detachPearPlayerBridge();
  playerApiRef = playerApi;
  videoElRef = document.querySelector<HTMLVideoElement>('video');

  enforceAudioAlbumArtMode(playerApi);
  syncFromDomAndApi();
  const initial = currentSong();
  if (initial) {
    onSongUpdated(initial);
  }

  const handleVideoDataChange = () => {
    enforceAudioAlbumArtMode(playerApi);
    syncFromDomAndApi();
    const updated = currentSong();
    if (updated) {
      onSongUpdated(updated);
    }
  };
  playerApi.addEventListener('videodatachange', handleVideoDataChange);
  cleanupFns.push(() => {
    playerApi.removeEventListener('videodatachange', handleVideoDataChange);
  });

  const handlePlay = () => setIsPlaying(true);
  const handlePause = () => setIsPlaying(false);
  const handleLoadedMeta = () => {
    const dur = readDomDurationMs();
    if (dur > 0) {
      setDurationMs(dur);
    }
  };
  const handleSrcChanged = () => {
    enforceAudioAlbumArtMode(playerApi);
    syncFromDomAndApi();
    const updated = currentSong();
    if (updated) {
      onSongUpdated(updated);
    }
  };

  const video = videoElRef;
  if (video) {
    video.addEventListener('play', handlePlay);
    video.addEventListener('playing', handlePlay);
    video.addEventListener('pause', handlePause);
    video.addEventListener('ended', handlePause);
    video.addEventListener('loadedmetadata', handleLoadedMeta);
    video.addEventListener('durationchange', handleLoadedMeta);
    video.addEventListener('peard:src-changed', handleSrcChanged);

    cleanupFns.push(() => {
      video.removeEventListener('play', handlePlay);
      video.removeEventListener('playing', handlePlay);
      video.removeEventListener('pause', handlePause);
      video.removeEventListener('ended', handlePause);
      video.removeEventListener('loadedmetadata', handleLoadedMeta);
      video.removeEventListener('durationchange', handleLoadedMeta);
      video.removeEventListener('peard:src-changed', handleSrcChanged);
    });
  }

  const attachAudioGraph = (detail: {
    audioContext: AudioContext;
    audioSource: MediaElementAudioSourceNode;
  }) => {
    try {
      const { audioContext, audioSource } = detail;
      cachedAudioGraph = detail;
      if (analyserNode && attachedSourceNode === audioSource) {
        return;
      }
      if (analyserNode && attachedSourceNode) {
        try {
          attachedSourceNode.disconnect(analyserNode);
        } catch {}
      }

      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.82;
      audioSource.connect(analyser);

      analyserNode = analyser;
      attachedSourceNode = audioSource;
      frequencyBuffer = new Uint8Array(
        new ArrayBuffer(analyser.frequencyBinCount),
      );
    } catch {
      // Keep visualization functional even if audio graph cannot attach
    }
  };

  if (cachedAudioGraph) {
    attachAudioGraph(cachedAudioGraph);
  }

  // Hook Pear's global AudioContext + MediaElementAudioSourceNode passively without
  // creating a duplicate MediaElementAudioSourceNode on <video>.
  const handleAudioCanPlay = (
    event: CustomEvent<{
      audioContext: AudioContext;
      audioSource: MediaElementAudioSourceNode;
    }>,
  ) => {
    attachAudioGraph(event.detail);
  };

  document.addEventListener('peard:audio-can-play', handleAudioCanPlay, {
    passive: true,
  });
  cleanupFns.push(() => {
    document.removeEventListener('peard:audio-can-play', handleAudioCanPlay);
  });
}

export function handleSongInfoFromIpc(
  info: SongInfo,
  onSongUpdated: (song: CinemaSongSnapshot) => void,
): void {
  const normalized = normalizeSongInfo(info);
  if (!normalized) {
    return;
  }
  setCurrentSong(normalized);
  if (normalized.durationMs > 0) {
    setDurationMs(normalized.durationMs);
  }
  onSongUpdated(normalized);
}

export function detachPearPlayerBridge(): void {
  while (cleanupFns.length > 0) {
    const fn = cleanupFns.pop();
    fn?.();
  }

  if (analyserNode && attachedSourceNode) {
    try {
      attachedSourceNode.disconnect(analyserNode);
    } catch {}
  }
  analyserNode?.disconnect();
  analyserNode = null;
  attachedSourceNode = null;
  frequencyBuffer = null;
  playerApiRef = null;
  videoElRef = null;
}

/** Synchronous playback time read inside requestAnimationFrame. */
export function getPlaybackTimeMs(): number {
  const video = videoElRef ?? document.querySelector<HTMLVideoElement>('video');
  if (video && Number.isFinite(video.currentTime)) {
    return video.currentTime * 1000;
  }
  const sec = playerApiRef?.getCurrentTime() ?? 0;
  return Number.isFinite(sec) ? sec * 1000 : 0;
}

/** Zero-allocation audio reactivity snapshot for Canvas renderer. */
export function getPearAudioMetrics(): AudioMetrics {
  if (!analyserNode || !frequencyBuffer) {
    return { energy: 0, bass: 0, frequencyData: null };
  }

  analyserNode.getByteFrequencyData(frequencyBuffer);
  const len = frequencyBuffer.length;
  if (len === 0) {
    return { energy: 0, bass: 0, frequencyData: frequencyBuffer };
  }

  let total = 0;
  let bassTotal = 0;
  const bassBins = Math.min(8, len);

  for (let i = 0; i < len; i += 1) {
    const value = frequencyBuffer[i] ?? 0;
    total += value;
    if (i < bassBins) {
      bassTotal += value;
    }
  }

  return {
    energy: total / (len * 255),
    bass: bassTotal / (bassBins * 255),
    frequencyData: frequencyBuffer,
  };
}

export function togglePearPlayPause(): void {
  if (playerApiRef) {
    if (playerApiRef.getPlayerState() === 1) {
      playerApiRef.pauseVideo();
    } else {
      playerApiRef.playVideo();
    }
    return;
  }

  const video = videoElRef ?? document.querySelector<HTMLVideoElement>('video');
  if (video) {
    if (video.paused) {
      video.play().catch(() => {});
    } else {
      video.pause();
    }
  }
}

export function nextPearTrack(): void {
  document
    .querySelector<HTMLElement>('.next-button.ytmusic-player-bar')
    ?.click();
}

export function previousPearTrack(): void {
  document
    .querySelector<HTMLElement>('.previous-button.ytmusic-player-bar')
    ?.click();
}

export function seekPearToMs(ms: number): void {
  const targetSec = Math.max(0, ms / 1000);
  if (playerApiRef) {
    playerApiRef.seekTo(targetSec);
    return;
  }
  const video = videoElRef ?? document.querySelector<HTMLVideoElement>('video');
  if (video) {
    video.currentTime = targetSec;
  }
}
