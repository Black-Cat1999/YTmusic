import type { PluginConfig } from '@/types/plugins';

export type ReducedMotionPreference = 'system' | 'reduce' | 'no-preference';
export type CinemaVisualStyle = 'aurora' | 'classic';
export type LyricsMotionMode = 'dynamic' | 'static';

export interface CinemaModeConfig extends PluginConfig {
  hotkey: string;
  useFullscreen: boolean;
  visualStyle: CinemaVisualStyle;
  lyricsMotion: LyricsMotionMode;
  auroraHeight: number;
  reducedMotion: ReducedMotionPreference;
}

export const DEFAULT_CINEMA_MODE_CONFIG: CinemaModeConfig = {
  enabled: true,
  hotkey: 'Shift+C',
  useFullscreen: true,
  visualStyle: 'aurora',
  lyricsMotion: 'dynamic',
  auroraHeight: 0.45,
  reducedMotion: 'system',
};
