/* oxlint-disable @stylistic/no-mixed-operators */
export interface WallpaperPalette {
  primary: string;
  secondary: string;
  glow: string;
  /** RGB tuple string e.g. "248, 250, 252" for high-contrast lyric labels */
  lyricTextRgb: string;
  /** RGB tuple string for active word glow, star core, and active constellation line */
  lyricAccentRgb: string;
  /** Contrasting outline/shadow color behind lyric text */
  lyricOutline: string;
  /** Adaptive dark scrim opacity (0.24..0.54) */
  scrimAlpha: number;
  /** 3 vibrant hex stops matching & contrasting the album cover for WebGL Aurora */
  auroraStops: [string, string, string];
}

export const DEFAULT_WALLPAPER_PALETTE: WallpaperPalette = {
  primary: 'rgb(28, 44, 82)',
  secondary: 'rgb(48, 60, 102)',
  glow: 'rgba(176, 198, 232, 0.34)',
  lyricTextRgb: '248, 250, 252',
  lyricAccentRgb: '186, 220, 255',
  lyricOutline: 'rgba(4, 6, 14, 0.85)',
  scrimAlpha: 0.32,
  auroraStops: ['#5227FF', '#7CFF67', '#5227FF'],
};

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) =>
    clampChannel(n, 0, 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function clampChannel(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;

  if (max === min) {
    return [0, 0, l];
  }

  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === rn) {
    h = (gn - bn) / d + (gn < bn ? 6 : 0);
  } else if (max === gn) {
    h = (bn - rn) / d + 2;
  } else {
    h = (rn - gn) / d + 4;
  }
  return [h / 6, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) {
    const v = Math.round(l * 255);
    return [v, v, v];
  }

  const hue2rgb = (p: number, q: number, tRaw: number): number => {
    let t = tRaw;
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };

  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [
    Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
    Math.round(hue2rgb(p, q, h) * 255),
    Math.round(hue2rgb(p, q, h - 1 / 3) * 255),
  ];
}

/**
 * Downscales artwork onto an offscreen canvas and extracts dominant colors
 * plus a contrast-adaptive lyric palette so unblurred album art and
 * constellation lyrics stay crisp and legible together.
 */
export async function extractArtworkPalette(
  artworkUrl?: string | null,
): Promise<WallpaperPalette> {
  if (!artworkUrl || typeof document === 'undefined') {
    return DEFAULT_WALLPAPER_PALETTE;
  }

  return new Promise<WallpaperPalette>((resolve) => {
    const img = new Image();
    if (!artworkUrl.startsWith('blob:') && !artworkUrl.startsWith('data:')) {
      img.crossOrigin = 'anonymous';
    }

    img.onload = () => {
      try {
        const size = 24;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(DEFAULT_WALLPAPER_PALETTE);
          return;
        }

        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);

        let rSum = 0;
        let gSum = 0;
        let bSum = 0;
        let lumSum = 0;
        let count = 0;

        let accentR = 0;
        let accentG = 0;
        let accentB = 0;
        let bestScore = -1;

        for (let i = 0; i < data.length; i += 4) {
          const a = data[i + 3] ?? 0;
          if (a < 128) {
            continue;
          }
          const r = data[i] ?? 0;
          const g = data[i + 1] ?? 0;
          const b = data[i + 2] ?? 0;

          rSum += r;
          gSum += g;
          bSum += b;
          lumSum += 0.2126 * r + 0.7152 * g + 0.0722 * b;
          count += 1;

          const maxC = Math.max(r, g, b);
          const minC = Math.min(r, g, b);
          const saturation = maxC - minC;
          const brightness = (r + g + b) / 3;
          const score = saturation * (1 - Math.abs(brightness - 135) / 160);

          if (score > bestScore) {
            bestScore = score;
            accentR = r;
            accentG = g;
            accentB = b;
          }
        }

        if (count === 0) {
          resolve(DEFAULT_WALLPAPER_PALETTE);
          return;
        }

        const avgR = rSum / count;
        const avgG = gSum / count;
        const avgB = bSum / count;
        const avgLum = lumSum / count; // 0..255

        const pR = clampChannel(avgR * 0.68, 22, 165);
        const pG = clampChannel(avgG * 0.68, 24, 165);
        const pB = clampChannel(avgB * 0.72, 28, 178);

        const sR = clampChannel(accentR * 0.85, 28, 210);
        const sG = clampChannel(accentG * 0.85, 28, 210);
        const sB = clampChannel(accentB * 0.88, 34, 220);

        const gR = clampChannel(120 + accentR * 0.5, 140, 250);
        const gG = clampChannel(130 + accentG * 0.5, 145, 250);
        const gB = clampChannel(145 + accentB * 0.45, 160, 252);

        // Compute a complementary/high-luminance accent that contrasts well
        // against the album art's dominant hue while keeping starlight clarity
        const [accentH, accentS] = rgbToHsl(accentR, accentG, accentB);
        const compHue = (accentH + 0.48) % 1;
        const contrastSat = Math.max(0.45, Math.min(0.92, accentS + 0.25));
        const [compR, compG, compB] = hslToRgb(compHue, contrastSat, 0.78);
        const [tintR, tintG, tintB] = hslToRgb(compHue, 0.28, 0.96);

        // Brighter artworks get a slightly deeper protective scrim so luminous
        // stars & text stay crisp without hiding the unblurred cover
        const scrimAlpha = Number(
          Math.max(0.26, Math.min(0.56, 0.24 + (avgLum / 255) * 0.32)).toFixed(
            2,
          ),
        );

        // Build 3 vivid Aurora color stops: artwork dominant hue, vibrant contrast
        // complement in the center, and shifted harmonic hue on the right
        const [a1R, a1G, a1B] = hslToRgb(
          accentH,
          Math.max(0.65, Math.min(0.95, accentS + 0.3)),
          0.56,
        );
        const [a2R, a2G, a2B] = hslToRgb(
          compHue,
          Math.max(0.7, Math.min(0.98, accentS + 0.35)),
          0.64,
        );
        const [a3R, a3G, a3B] = hslToRgb(
          (accentH + 0.14) % 1,
          Math.max(0.62, Math.min(0.92, accentS + 0.25)),
          0.52,
        );

        resolve({
          primary: `rgb(${String(pR)}, ${String(pG)}, ${String(pB)})`,
          secondary: `rgb(${String(sR)}, ${String(sG)}, ${String(sB)})`,
          glow: `rgba(${String(gR)}, ${String(gG)}, ${String(gB)}, 0.36)`,
          lyricTextRgb: `${String(tintR)}, ${String(tintG)}, ${String(tintB)}`,
          lyricAccentRgb: `${String(compR)}, ${String(compG)}, ${String(compB)}`,
          lyricOutline: 'rgba(4, 6, 14, 0.88)',
          scrimAlpha,
          auroraStops: [
            rgbToHex(a1R, a1G, a1B),
            rgbToHex(a2R, a2G, a2B),
            rgbToHex(a3R, a3G, a3B),
          ],
        });
      } catch {
        resolve(DEFAULT_WALLPAPER_PALETTE);
      }
    };

    img.onerror = () => {
      resolve(DEFAULT_WALLPAPER_PALETTE);
    };

    img.src = artworkUrl;
  });
}
