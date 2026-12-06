export interface LyricWord {
  timeMs: number;
  text: string;
}

export interface LyricLine {
  timeMs: number;
  text: string;
  words?: LyricWord[];
}

export type LyricsKind = 'synced-word' | 'synced-line' | 'plain' | 'none';
export type LyricsSource = 'lrclib' | 'file';

export interface LyricsResult {
  kind: LyricsKind;
  source: LyricsSource;
  lines: LyricLine[];
}

export interface AudioMetrics {
  /** Normalized 0..1 overall energy */
  energy: number;
  /** Normalized 0..1 low-frequency energy */
  bass: number;
  /** Reusable frequency bin buffer (0..255), null before AudioContext attaches */
  frequencyData: Uint8Array | null;
}

export interface VisualizerFrameContext {
  width: number;
  height: number;
  dpr: number;
  nowMs: number;
  deltaMs: number;
  currentTimeMs: number;
  adjustedTimeMs: number;
  durationMs: number;
  isPlaying: boolean;
  audioMetrics: AudioMetrics;
  lyrics: LyricsResult;
  activeLineIndex: number;
  reducedMotion: boolean;
  showAtmosphere: boolean;
  lyricsMotion: 'dynamic' | 'static';
}

export interface VisualizerRenderer {
  readonly id: string;
  readonly name: string;
  init(ctx: CanvasRenderingContext2D, width: number, height: number): void;
  resize(width: number, height: number, dpr: number): void;
  render(frame: VisualizerFrameContext): void;
  dispose(): void;
}
