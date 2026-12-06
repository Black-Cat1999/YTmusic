/* oxlint-disable @stylistic/no-mixed-operators */
import { AtmosphereRenderer } from './atmosphere-renderer';
import { computeWordTiming } from './lyric-lookup';
import {
  DEFAULT_WALLPAPER_PALETTE,
  type WallpaperPalette,
} from './palette-extractor';
import { ParticleSystem } from './particle-system';
import {
  buildConstellationLayout,
  type ConstellationLayout,
  rescaleLayout,
} from './seeded-layout';

import type {
  LyricLine,
  VisualizerFrameContext,
  VisualizerRenderer,
} from './types';

interface LineLayerSnapshot {
  lineIndex: number;
  line: LyricLine;
  nextLineTimeMs: number | undefined;
  layout: ConstellationLayout;
  enteredAtMs: number;
  fadingOutStartedAtMs: number | null;
}

const CROSSFADE_OUT_MS = 1200;
const CROSSFADE_IN_MS = 550;
const WORD_DECAY_RATE_PER_SEC = 0.36;
const INSTRUMENTAL_GAP_MS = 8000;

function easeOutCubic(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - clamped, 3);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Reused Constellation lyrics renderer adapted directly from the standalone
 * Cinema Mode application for Pear Desktop.
 */
export class ConstellationRenderer implements VisualizerRenderer {
  readonly id = 'constellation';
  readonly name = 'Constellation';

  private ctx: CanvasRenderingContext2D | null = null;
  private atmosphere = new AtmosphereRenderer();
  private particles = new ParticleSystem();
  private palette: WallpaperPalette = DEFAULT_WALLPAPER_PALETTE;

  private activeSnapshot: LineLayerSnapshot | null = null;
  private outgoingSnapshots: LineLayerSnapshot[] = [];

  private spotlightX = 0;
  private spotlightY = 0;
  private lastEmptyOrQuietSinceMs: number | null = null;
  private musicPhase = 0;
  private liveXBuffer: number[] = [];
  private liveYBuffer: number[] = [];

  init(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    this.ctx = ctx;
    this.spotlightX = width * 0.5;
    this.spotlightY = height * 0.5;
    this.atmosphere.init(DEFAULT_WALLPAPER_PALETTE);
    this.particles.init(width, height);
  }

  setPalette(palette: WallpaperPalette): void {
    this.palette = palette;
    this.atmosphere.setPalette(palette);
  }

  resize(width: number, height: number): void {
    this.particles.resize(width, height);
    if (this.activeSnapshot) {
      this.activeSnapshot.layout = rescaleLayout(
        this.activeSnapshot.layout,
        width,
        height,
      );
    }
    for (const out of this.outgoingSnapshots) {
      out.layout = rescaleLayout(out.layout, width, height);
    }
  }

  resetForTrack(): void {
    this.activeSnapshot = null;
    this.outgoingSnapshots = [];
    this.lastEmptyOrQuietSinceMs = null;
  }

  dispose(): void {
    this.activeSnapshot = null;
    this.outgoingSnapshots = [];
    this.atmosphere.dispose();
    this.ctx = null;
  }

  render(frame: VisualizerFrameContext): void {
    const ctx = this.ctx;
    if (!ctx || frame.width <= 0 || frame.height <= 0) {
      return;
    }

    const {
      width,
      height,
      nowMs,
      deltaMs,
      adjustedTimeMs,
      lyrics,
      activeLineIndex,
      audioMetrics,
    } = frame;
    const deltaSec = Math.min(0.05, Math.max(0.001, deltaMs / 1000));
    const nowSec = nowMs / 1000;
    if (!frame.reducedMotion) {
      this.musicPhase +=
        deltaSec * (1 + audioMetrics.energy * 2.4 + audioMetrics.bass * 1.2);
    }

    ctx.clearRect(0, 0, width, height);

    const isSynced =
      lyrics.kind === 'synced-word' || lyrics.kind === 'synced-line';
    const currentLine =
      isSynced && activeLineIndex >= 0
        ? lyrics.lines[activeLineIndex]
        : undefined;
    const nextLine =
      isSynced && activeLineIndex >= 0
        ? lyrics.lines[activeLineIndex + 1]
        : undefined;
    const hasRenderableText = Boolean(
      currentLine && currentLine.text.trim().length > 0,
    );

    if (hasRenderableText && currentLine) {
      this.lastEmptyOrQuietSinceMs = null;

      if (
        !this.activeSnapshot ||
        this.activeSnapshot.lineIndex !== activeLineIndex
      ) {
        if (this.activeSnapshot) {
          this.activeSnapshot.fadingOutStartedAtMs = nowMs;
          this.outgoingSnapshots.push(this.activeSnapshot);
          if (this.outgoingSnapshots.length > 2) {
            this.outgoingSnapshots.shift();
          }
        }

        const wordList =
          lyrics.kind === 'synced-word' &&
          currentLine.words &&
          currentLine.words.length > 0
            ? currentLine.words.map((w) => w.text)
            : currentLine.text
                .trim()
                .split(/\s+/)
                .filter((w) => w.length > 0);

        this.activeSnapshot = {
          lineIndex: activeLineIndex,
          line: currentLine,
          nextLineTimeMs: nextLine?.timeMs,
          layout: buildConstellationLayout(
            activeLineIndex,
            wordList,
            width,
            height,
          ),
          enteredAtMs: nowMs,
          fadingOutStartedAtMs: null,
        };
      }
    } else {
      if (this.activeSnapshot) {
        this.activeSnapshot.fadingOutStartedAtMs = nowMs;
        this.outgoingSnapshots.push(this.activeSnapshot);
        this.activeSnapshot = null;
      }
      if (this.lastEmptyOrQuietSinceMs === null) {
        this.lastEmptyOrQuietSinceMs = nowMs;
      }
    }

    this.outgoingSnapshots = this.outgoingSnapshots.filter(
      (snap) =>
        snap.fadingOutStartedAtMs !== null &&
        nowMs - snap.fadingOutStartedAtMs < CROSSFADE_OUT_MS,
    );

    const isLongIntroGap =
      isSynced &&
      activeLineIndex === -1 &&
      (lyrics.lines[0]?.timeMs ?? 0) > INSTRUMENTAL_GAP_MS;
    const isLongBreakGap =
      isSynced &&
      !hasRenderableText &&
      currentLine !== undefined &&
      (nextLine?.timeMs ?? adjustedTimeMs + INSTRUMENTAL_GAP_MS + 1) -
        currentLine.timeMs >
        INSTRUMENTAL_GAP_MS;
    const isPastLineLingeringGap =
      isSynced &&
      hasRenderableText &&
      currentLine !== undefined &&
      adjustedTimeMs - currentLine.timeMs > INSTRUMENTAL_GAP_MS &&
      (nextLine === undefined ||
        nextLine.timeMs - currentLine.timeMs > INSTRUMENTAL_GAP_MS);

    const showInstrumentalPulse =
      isLongIntroGap ||
      isLongBreakGap ||
      isPastLineLingeringGap ||
      (isSynced &&
        !hasRenderableText &&
        this.outgoingSnapshots.length === 0 &&
        this.lastEmptyOrQuietSinceMs !== null &&
        nowMs - this.lastEmptyOrQuietSinceMs > 1200);

    let targetSpotX = width * 0.5;
    let targetSpotY = height * 0.48;

    if (this.activeSnapshot && this.activeSnapshot.layout.nodes.length > 0) {
      const timing = computeWordTiming(
        this.activeSnapshot.line,
        lyrics.kind,
        this.activeSnapshot.nextLineTimeMs,
        adjustedTimeMs,
      );
      const focusIdx = Math.max(0, timing.activeWordIndex);
      const focusNode = this.activeSnapshot.layout.nodes[focusIdx];
      if (focusNode) {
        targetSpotX = focusNode.x;
        targetSpotY = focusNode.y;
      }
    }

    const spotSmoothing = frame.reducedMotion
      ? 1
      : 1 - Math.exp(-deltaSec * 4.5);
    this.spotlightX = lerp(this.spotlightX, targetSpotX, spotSmoothing);
    this.spotlightY = lerp(this.spotlightY, targetSpotY, spotSmoothing);

    if (frame.showAtmosphere) {
      this.atmosphere.updateAndDraw(
        ctx,
        width,
        height,
        deltaSec,
        nowSec,
        audioMetrics.energy,
        frame.reducedMotion,
      );
    }
    this.drawSpotlight(ctx, width, height, audioMetrics.energy);
    this.particles.updateAndDraw(
      ctx,
      deltaSec,
      nowSec,
      audioMetrics.energy,
      frame.reducedMotion,
    );

    for (const out of this.outgoingSnapshots) {
      const elapsedOut = nowMs - (out.fadingOutStartedAtMs ?? nowMs);
      const fadeAlpha = 1 - easeOutCubic(elapsedOut / CROSSFADE_OUT_MS);
      if (fadeAlpha > 0.01) {
        this.drawConstellationSnapshot(ctx, out, frame, fadeAlpha, true);
      }
    }

    if (this.activeSnapshot) {
      const fadeIn = frame.reducedMotion
        ? 1
        : easeOutCubic(
            (nowMs - this.activeSnapshot.enteredAtMs) / CROSSFADE_IN_MS,
          );
      this.drawConstellationSnapshot(
        ctx,
        this.activeSnapshot,
        frame,
        fadeIn,
        false,
      );
    } else if (lyrics.kind === 'plain' && lyrics.lines.length > 0) {
      this.drawUnsyncedAmbient(
        ctx,
        width,
        height,
        lyrics.lines,
        nowSec,
        frame.reducedMotion,
      );
    } else if (showInstrumentalPulse || lyrics.kind === 'none') {
      this.drawIdlePulseStar(
        ctx,
        width * 0.5,
        height * 0.48,
        nowSec,
        audioMetrics.bass,
        frame.reducedMotion,
        showInstrumentalPulse ? 'Instrumental' : undefined,
      );
    }
  }

  private drawSpotlight(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    energy: number,
  ): void {
    const radius = Math.min(width, height) * (0.42 + energy * 0.08);
    const grad = ctx.createRadialGradient(
      this.spotlightX,
      this.spotlightY,
      0,
      this.spotlightX,
      this.spotlightY,
      radius,
    );
    grad.addColorStop(
      0,
      `rgba(226, 232, 240, ${(0.12 + energy * 0.05).toFixed(3)})`,
    );
    grad.addColorStop(0.45, 'rgba(148, 163, 184, 0.045)');
    grad.addColorStop(1, 'rgba(5, 6, 10, 0)');

    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  }

  private drawConstellationSnapshot(
    ctx: CanvasRenderingContext2D,
    snapshot: LineLayerSnapshot,
    frame: VisualizerFrameContext,
    layerOpacity: number,
    isOutgoing: boolean,
  ): void {
    const { nodes, edges } = snapshot.layout;
    if (nodes.length === 0) {
      return;
    }

    const timing = computeWordTiming(
      snapshot.line,
      frame.lyrics.kind,
      snapshot.nextLineTimeMs,
      frame.adjustedTimeMs,
    );

    const activeIdx = isOutgoing ? nodes.length - 1 : timing.activeWordIndex;
    const energy = frame.audioMetrics.energy;
    const bass = frame.audioMetrics.bass;
    const isDynamic = frame.lyricsMotion === 'dynamic' && !frame.reducedMotion;

    if (this.liveXBuffer.length < nodes.length) {
      this.liveXBuffer.length = nodes.length;
      this.liveYBuffer.length = nodes.length;
    }

    for (let i = 0; i < nodes.length; i += 1) {
      const node = nodes[i];
      if (!node) continue;
      if (!isDynamic) {
        this.liveXBuffer[i] = node.x;
        this.liveYBuffer[i] = node.y;
        continue;
      }
      const isFocused = !isOutgoing && i === activeIdx;
      const ampX = (isFocused ? 14 : 9) * (1 + energy * 1.65 + bass * 0.8);
      const ampY = (isFocused ? 16 : 10) * (1 + energy * 1.65 + bass * 0.9);
      const phase = this.musicPhase * node.driftSpeed;
      this.liveXBuffer[i] = node.x + Math.sin(phase + node.driftPhaseX) * ampX;
      this.liveYBuffer[i] =
        node.y + Math.cos(phase * 0.87 + node.driftPhaseY) * ampY;
    }

    for (const edge of edges) {
      const a = nodes[edge.from];
      const b = nodes[edge.to];
      if (!a || !b) continue;
      const ax = this.liveXBuffer[edge.from] ?? a.x;
      const ay = this.liveYBuffer[edge.from] ?? a.y;
      const bx = this.liveXBuffer[edge.to] ?? b.x;
      const by = this.liveYBuffer[edge.to] ?? b.y;

      const maxEndpoint = Math.max(edge.from, edge.to);
      let drawFraction: number;
      let edgeAlpha: number;

      if (isOutgoing) {
        drawFraction = 1;
        edgeAlpha = 0.22;
      } else if (maxEndpoint < activeIdx) {
        drawFraction = 1;
        const pastStart =
          timing.wordStartTimesMs[maxEndpoint] ?? snapshot.line.timeMs;
        const pastSec = Math.max(0, (frame.adjustedTimeMs - pastStart) / 1000);
        const decay = Math.max(
          0.24,
          Math.exp(-pastSec * WORD_DECAY_RATE_PER_SEC),
        );
        edgeAlpha = (edge.isPathEdge ? 0.5 : 0.28) * decay;
      } else if (maxEndpoint === activeIdx) {
        drawFraction = frame.reducedMotion
          ? 1
          : easeOutCubic(Math.min(1, timing.activeWordProgress * 1.8));
        edgeAlpha = edge.isPathEdge ? 0.68 : 0.36;
      } else {
        drawFraction = 1;
        edgeAlpha = edge.isPathEdge ? 0.09 : 0.04;
      }

      if (drawFraction <= 0.01) continue;

      const endX = lerp(ax, bx, drawFraction);
      const endY = lerp(ay, by, drawFraction);

      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(endX, endY);
      const lineRgb =
        maxEndpoint <= activeIdx && !isOutgoing
          ? this.palette.lyricAccentRgb
          : this.palette.lyricTextRgb;
      ctx.strokeStyle = `rgba(${lineRgb}, ${(edgeAlpha * layerOpacity).toFixed(3)})`;
      ctx.lineWidth = maxEndpoint === activeIdx && !isOutgoing ? 1.5 : 1.0;
      ctx.stroke();
    }

    for (let i = 0; i < nodes.length; i += 1) {
      const node = nodes[i];
      if (!node) continue;
      const liveX = this.liveXBuffer[i] ?? node.x;
      const liveY = this.liveYBuffer[i] ?? node.y;

      const isActive = !isOutgoing && i === activeIdx;
      const isPast = isOutgoing || i < activeIdx;

      // Dynamic word sizing: static mode uses steady duration scale; dynamic mode
      // adds organic variation and live music energy/bass reactivity
      const wordDurationMs = timing.wordDurationsMs[i] ?? 380;
      const durationNorm = Math.max(
        0,
        Math.min(1, (wordDurationMs - 220) / 1100),
      );
      const durationScale = 0.88 + durationNorm * 0.68;
      const musicPulse = isDynamic
        ? Math.sin(this.musicPhase * 1.15 + node.driftPhaseX) *
          (0.06 + energy * 0.18)
        : 0;
      const dynamicScale = isDynamic
        ? Math.max(
            0.74,
            Math.min(1.65, node.sizeBias * durationScale + musicPulse),
          )
        : durationScale;

      let brightness = 0.56;
      let starScale =
        0.95 + durationNorm * 0.35 + (isDynamic ? energy * 0.25 : 0);
      let labelAlpha = 0.52;
      let labelScale = 0.88 * dynamicScale;

      if (isActive) {
        const pop = frame.reducedMotion
          ? 1
          : easeOutCubic(Math.min(1, timing.activeWordProgress * 3));
        const beatScale = isDynamic ? 1.14 + energy * 0.26 + bass * 0.24 : 1.12;
        starScale =
          lerp(1.08, 1.9, pop) * (0.95 + durationNorm * 0.3) +
          (isDynamic ? bass * 0.28 : bass * 0.12);
        brightness = 1.0;
        labelAlpha = 1.0;
        labelScale =
          (frame.reducedMotion
            ? 1.14
            : lerp(1.32, 1.12, Math.min(1, timing.activeWordProgress * 1.4))) *
          dynamicScale *
          (beatScale / 1.14);
      } else if (isPast) {
        const wordStart = timing.wordStartTimesMs[i] ?? snapshot.line.timeMs;
        const pastSec = Math.max(0, (frame.adjustedTimeMs - wordStart) / 1000);
        const decay = Math.max(
          0.38,
          Math.exp(-pastSec * WORD_DECAY_RATE_PER_SEC),
        );
        starScale = lerp(1.0, 1.28, decay) * (0.95 + durationNorm * 0.25);
        brightness = lerp(0.48, 0.88, decay);
        labelAlpha = lerp(0.46, 0.82, decay);
        labelScale = 0.94 * dynamicScale;
      }

      const effectiveAlpha = brightness * layerOpacity;
      const effectiveLabelAlpha = labelAlpha * layerOpacity;

      this.drawStarNode(
        ctx,
        liveX,
        liveY,
        node.baseRadius,
        starScale,
        effectiveAlpha,
        isActive,
        frame.nowMs / 1000,
      );
      this.drawWordLabel(
        ctx,
        node.text,
        liveX,
        liveY,
        node.labelBelow,
        effectiveLabelAlpha,
        labelScale,
        isActive,
        frame.width,
      );
    }
  }

  private drawStarNode(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    baseRadius: number,
    scale: number,
    alpha: number,
    isActive: boolean,
    nowSec: number,
  ): void {
    const r = baseRadius * scale;

    const glowRadius = r * (isActive ? 6.5 : 3.2);
    const starRgb = isActive
      ? this.palette.lyricAccentRgb
      : this.palette.lyricTextRgb;
    if (isActive || alpha >= 0.45) {
      const glow = ctx.createRadialGradient(x, y, 0, x, y, glowRadius);
      glow.addColorStop(
        0,
        `rgba(${starRgb}, ${(alpha * (isActive ? 0.62 : 0.28)).toFixed(3)})`,
      );
      glow.addColorStop(
        0.5,
        `rgba(${this.palette.lyricAccentRgb}, ${(alpha * 0.14).toFixed(3)})`,
      );
      glow.addColorStop(1, 'rgba(5, 6, 10, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(x, y, glowRadius, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = `rgba(${starRgb}, ${(alpha * 0.18).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(x, y, glowRadius * 0.65, 0, Math.PI * 2);
      ctx.fill();
    }

    if (isActive) {
      const ringRadius = r * 2.35 + Math.sin(nowSec * 3.5) * 0.9;
      ctx.beginPath();
      ctx.arc(x, y, ringRadius, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(${this.palette.lyricAccentRgb}, ${(alpha * 0.65).toFixed(3)})`;
      ctx.lineWidth = 1.05;
      ctx.stroke();

      const arm = r * 3.8;
      ctx.save();
      ctx.strokeStyle = `rgba(${this.palette.lyricTextRgb}, ${(alpha * 0.88).toFixed(3)})`;
      ctx.lineWidth = 1.05;
      ctx.beginPath();
      ctx.moveTo(x - arm, y);
      ctx.lineTo(x + arm, y);
      ctx.moveTo(x, y - arm);
      ctx.lineTo(x, y + arm);
      ctx.stroke();
      ctx.restore();
    }

    ctx.beginPath();
    ctx.arc(x, y, Math.max(1.5, r * 0.72), 0, Math.PI * 2);
    ctx.fillStyle = `rgba(${isActive ? this.palette.lyricTextRgb : starRgb}, ${alpha.toFixed(3)})`;
    ctx.fill();
  }

  private drawWordLabel(
    ctx: CanvasRenderingContext2D,
    text: string,
    x: number,
    y: number,
    labelBelow: boolean,
    alpha: number,
    scale: number,
    isActive: boolean,
    viewportWidth: number,
  ): void {
    const baseFontPx = viewportWidth < 640 ? 20 : 26;
    const fontSize = Math.round(baseFontPx * scale);
    const weight = isActive ? 700 : 500;

    ctx.save();
    ctx.font = `${String(weight)} ${String(fontSize)}px Inter, "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = labelBelow ? 'top' : 'bottom';

    const offsetY = labelBelow ? 18 : -18;
    const labelX = Math.max(76, Math.min(viewportWidth - 76, x));
    const labelY = y + offsetY;

    // Crisp contrast outline so lyrics pop against any background
    ctx.lineJoin = 'round';
    ctx.lineWidth = isActive ? 4.4 : 3.4;
    ctx.strokeStyle = this.palette.lyricOutline;
    ctx.globalAlpha = Math.max(0.45, alpha);
    ctx.strokeText(text, labelX, labelY);

    if (isActive) {
      ctx.shadowColor = `rgba(${this.palette.lyricAccentRgb}, 0.75)`;
      ctx.shadowBlur = 16;
    }

    ctx.globalAlpha = 1;
    const fillRgb = isActive
      ? this.palette.lyricAccentRgb
      : this.palette.lyricTextRgb;
    ctx.fillStyle = `rgba(${fillRgb}, ${alpha.toFixed(3)})`;
    ctx.fillText(text, labelX, labelY);
    ctx.restore();
  }

  private drawIdlePulseStar(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    nowSec: number,
    bass: number,
    reducedMotion: boolean,
    label?: string,
  ): void {
    const pulse = reducedMotion ? 0.5 : 0.5 + 0.5 * Math.sin(nowSec * 1.35);
    const radius = 3.6 + pulse * 1.4 + bass * 1.5;

    const haloRadius = 46 + pulse * 18 + bass * 14;
    const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, haloRadius);
    grad.addColorStop(
      0,
      `rgba(226, 236, 255, ${(0.3 + pulse * 0.15).toFixed(3)})`,
    );
    grad.addColorStop(0.55, 'rgba(148, 163, 184, 0.06)');
    grad.addColorStop(1, 'rgba(5, 6, 10, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, haloRadius, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx, cy, 13 + pulse * 5, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(226, 232, 240, ${(0.22 + pulse * 0.25).toFixed(3)})`;
    ctx.lineWidth = 0.9;
    ctx.stroke();

    const arm = 12 + pulse * 4;
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.72)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(cx - arm, cy);
    ctx.lineTo(cx + arm, cy);
    ctx.moveTo(cx, cy - arm);
    ctx.lineTo(cx, cy + arm);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(248, 250, 252, 0.92)';
    ctx.fill();

    if (label) {
      ctx.font = '400 11px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(148, 163, 184, 0.55)';
      ctx.fillText(label.toUpperCase(), cx, cy + 38);
    }
  }

  private drawUnsyncedAmbient(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    lines: readonly LyricLine[],
    nowSec: number,
    reducedMotion: boolean,
  ): void {
    this.drawIdlePulseStar(
      ctx,
      width * 0.5,
      height * 0.3,
      nowSec,
      0,
      reducedMotion,
    );

    ctx.save();
    ctx.font = '400 16px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3.2;
    ctx.strokeStyle = this.palette.lyricOutline;

    const preview = lines.slice(0, 6);
    const startY = height * 0.44;
    preview.forEach((line, idx) => {
      const y = startY + idx * 30;
      ctx.strokeText(line.text, width * 0.5, y, width * 0.76);
      ctx.fillStyle = `rgba(${this.palette.lyricTextRgb}, 0.88)`;
      ctx.fillText(line.text, width * 0.5, y, width * 0.76);
    });
    ctx.restore();
  }
}
