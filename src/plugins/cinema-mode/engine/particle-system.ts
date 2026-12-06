/* oxlint-disable @stylistic/no-mixed-operators */
interface DriftParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  alpha: number;
  layer: 0 | 1;
  twinklePhase: number;
}

const PARTICLE_COUNT = 58;

/**
 * 2-layer parallax ambient starlight system.
 * Total particles (58) + active/outgoing lyric stars stays well below the 150-star cap.
 */
export class ParticleSystem {
  private particles: DriftParticle[] = [];
  private width = 0;
  private height = 0;

  init(width: number, height: number): void {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.particles = [];

    for (let i = 0; i < PARTICLE_COUNT; i += 1) {
      const layer: 0 | 1 = i < 36 ? 0 : 1;
      const speedScale = layer === 0 ? 5.5 : 11.5;
      const angle = (i * 2.39996) % (Math.PI * 2);

      this.particles.push({
        x: Math.random() * this.width,
        y: Math.random() * this.height,
        vx: Math.cos(angle) * speedScale,
        vy: Math.sin(angle) * speedScale - (layer === 1 ? 2.5 : 1.0),
        radius: layer === 0 ? 0.7 + (i % 3) * 0.25 : 1.1 + (i % 4) * 0.3,
        alpha: layer === 0 ? 0.14 + (i % 5) * 0.03 : 0.24 + (i % 4) * 0.05,
        layer,
        twinklePhase: i * 0.73,
      });
    }
  }

  resize(width: number, height: number): void {
    if (this.particles.length === 0) {
      this.init(width, height);
      return;
    }
    const sx = width / Math.max(1, this.width);
    const sy = height / Math.max(1, this.height);
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);

    for (const p of this.particles) {
      p.x *= sx;
      p.y *= sy;
    }
  }

  updateAndDraw(
    ctx: CanvasRenderingContext2D,
    deltaSec: number,
    nowSec: number,
    audioEnergy: number,
    reducedMotion: boolean,
  ): void {
    const energyBoost = reducedMotion ? 1 : 1 + audioEnergy * 0.65;

    for (const p of this.particles) {
      if (!reducedMotion) {
        p.x += p.vx * deltaSec * energyBoost;
        p.y += p.vy * deltaSec * energyBoost;

        if (p.x < -8) p.x = this.width + 8;
        if (p.x > this.width + 8) p.x = -8;
        if (p.y < -8) p.y = this.height + 8;
        if (p.y > this.height + 8) p.y = -8;
      }

      const twinkle = reducedMotion
        ? 1
        : 0.78 +
          0.22 *
            Math.sin(nowSec * (p.layer === 1 ? 1.4 : 0.8) + p.twinklePhase);
      const alpha = Math.min(0.65, p.alpha * twinkle + audioEnergy * 0.06);

      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.fillStyle =
        p.layer === 1
          ? `rgba(226, 236, 255, ${alpha.toFixed(3)})`
          : `rgba(186, 204, 235, ${alpha.toFixed(3)})`;
      ctx.fill();
    }
  }
}
