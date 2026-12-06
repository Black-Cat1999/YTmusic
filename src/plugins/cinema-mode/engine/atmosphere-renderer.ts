/* oxlint-disable @stylistic/no-mixed-operators */
import type { WallpaperPalette } from './palette-extractor';

interface SlimeBlob {
  /** Perimeter angle (0..2*PI) around the screen border */
  angle: number;
  angularSpeed: number;
  wobblePhase: number;
  stretchPhase: number;
  radiusRatio: number;
  alphaBase: number;
  sprite: HTMLCanvasElement | null;
}

const SLIME_COUNT = 5;
const SPRITE_SIZE = 180;

function parseRgbChannels(
  color: string,
  fallback: [number, number, number],
): [number, number, number] {
  const match = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(color);
  if (!match) {
    return fallback;
  }
  return [
    Number.parseInt(match[1] ?? String(fallback[0]), 10),
    Number.parseInt(match[2] ?? String(fallback[1]), 10),
    Number.parseInt(match[3] ?? String(fallback[2]), 10),
  ];
}

function createSlimeSprite(
  rgb: [number, number, number],
): HTMLCanvasElement | null {
  if (typeof document === 'undefined') {
    return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = SPRITE_SIZE;
  canvas.height = SPRITE_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return null;
  }

  const half = SPRITE_SIZE / 2;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(
    0,
    `rgba(${String(rgb[0])}, ${String(rgb[1])}, ${String(rgb[2])}, 0.94)`,
  );
  grad.addColorStop(
    0.42,
    `rgba(${String(rgb[0])}, ${String(rgb[1])}, ${String(rgb[2])}, 0.56)`,
  );
  grad.addColorStop(
    0.74,
    `rgba(${String(rgb[0])}, ${String(rgb[1])}, ${String(rgb[2])}, 0.16)`,
  );
  grad.addColorStop(
    1,
    `rgba(${String(rgb[0])}, ${String(rgb[1])}, ${String(rgb[2])}, 0)`,
  );

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);
  return canvas;
}

/**
 * Renders an organic, blurred slime-like aura moving along the viewport border
 * in Normal mode while keeping the central album wallpaper crisp.
 */
export class AtmosphereRenderer {
  private blobs: SlimeBlob[] = [];
  private currentPaletteKey = '';

  init(palette: WallpaperPalette): void {
    this.blobs = Array.from({ length: SLIME_COUNT }, (_, i) => ({
      angle: (i / SLIME_COUNT) * Math.PI * 2 + Math.random() * 0.4,
      angularSpeed: (i % 2 === 0 ? 1 : -1) * (0.14 + i * 0.025),
      wobblePhase: i * 1.41,
      stretchPhase: i * 2.09,
      radiusRatio: 0.24 + (i % 3) * 0.045,
      alphaBase: 0.42 - (i % 3) * 0.05,
      sprite: null,
    }));
    this.setPalette(palette);
  }

  setPalette(palette: WallpaperPalette): void {
    const key = `${palette.primary}|${palette.secondary}|${palette.glow}|${palette.lyricAccentRgb}`;
    if (key === this.currentPaletteKey && this.blobs.length === SLIME_COUNT) {
      return;
    }
    this.currentPaletteKey = key;

    const primary = parseRgbChannels(palette.primary, [42, 74, 148]);
    const secondary = parseRgbChannels(palette.secondary, [88, 108, 180]);
    const glow = parseRgbChannels(palette.glow, [186, 210, 248]);
    const accent = parseRgbChannels(
      `rgb(${palette.lyricAccentRgb})`,
      [180, 224, 255],
    );

    const colors: [number, number, number][] = [
      accent,
      secondary,
      glow,
      primary,
      accent,
    ];
    this.blobs.forEach((blob, idx) => {
      blob.sprite = createSlimeSprite(colors[idx % colors.length] ?? accent);
    });
  }

  updateAndDraw(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    deltaSec: number,
    nowSec: number,
    audioEnergy: number,
    reducedMotion: boolean,
  ): void {
    if (this.blobs.length === 0) {
      return;
    }

    const minDim = Math.min(width, height);
    ctx.save();
    ctx.globalCompositeOperation = 'screen';

    for (let i = 0; i < this.blobs.length; i += 1) {
      const b = this.blobs[i];
      if (!b || !b.sprite) continue;

      if (!reducedMotion) {
        const speedMod =
          1 +
          audioEnergy * 0.8 +
          0.35 * Math.sin(nowSec * 0.65 + b.wobblePhase);
        b.angle += b.angularSpeed * speedMod * deltaSec;
      }

      // Superellipse-like perimeter path hugs the screen border smoothly
      const cosA = Math.cos(b.angle);
      const sinA = Math.sin(b.angle);
      const borderSquircle = 0.86 + 0.14 * Math.cos(4 * b.angle);
      const inwardWobble = reducedMotion
        ? 0
        : Math.sin(nowSec * 0.9 + b.wobblePhase) * 0.07;

      const rx = (0.47 * borderSquircle + inwardWobble) * width;
      const ry = (0.46 * borderSquircle + inwardWobble) * height;
      const cx = width * 0.5 + cosA * rx;
      const cy = height * 0.5 + sinA * ry;

      // Squish & stretch along the tangent to give a fluid slime-like feel
      const stretchX = reducedMotion
        ? 1.25
        : 1.35 +
          0.35 * Math.sin(nowSec * 1.1 + b.stretchPhase) +
          audioEnergy * 0.25;
      const stretchY = reducedMotion
        ? 0.9
        : 0.95 + 0.25 * Math.cos(nowSec * 0.95 + b.stretchPhase);

      const baseR = minDim * b.radiusRatio;
      const alpha = reducedMotion
        ? b.alphaBase
        : Math.max(
            0.22,
            Math.min(
              0.68,
              b.alphaBase +
                0.08 * Math.sin(nowSec * 0.8 + b.wobblePhase) +
                audioEnergy * 0.18,
            ),
          );

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(b.angle + Math.PI / 2);
      ctx.scale(stretchX, stretchY);
      ctx.globalAlpha = alpha;
      ctx.drawImage(b.sprite, -baseR, -baseR, baseR * 2, baseR * 2);
      ctx.restore();
    }

    ctx.restore();
  }

  dispose(): void {
    for (const b of this.blobs) {
      b.sprite = null;
    }
    this.blobs = [];
    this.currentPaletteKey = '';
  }
}
