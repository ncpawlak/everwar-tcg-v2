import { easeInCubic, easeOutCubic } from '../easing';

/**
 * Animation polish — renderer-agnostic particle simulation. A fixed-capacity
 * ring-buffer pool (struct-of-arrays) so bursts never allocate; when full, new
 * particles overwrite the oldest. The R3F layer (ParticleLayer) only uploads
 * these arrays to the GPU each frame.
 */

export type Range = readonly [number, number];
export type RGB = readonly [number, number, number];

export interface BurstSpec {
  count: number;
  /** ring = outward along the mat (XZ); sphere = any direction; up = cone around +Y. */
  shape: 'ring' | 'sphere' | 'up';
  /** Radius around the origin particles are born on. */
  spawnRadius: number;
  speed: Range;
  /** Extra upward velocity added to every particle. */
  lift?: Range;
  /** Half-angle (radians) of the 'up' cone. */
  cone?: number;
  /** Seconds. */
  life: Range;
  /** Starting world-space size. */
  size: Range;
  /** End size as a multiple of the start size. */
  grow: number;
  /** Linear RGB; values > 1 bloom. One is picked per particle. */
  colors: readonly RGB[];
  alpha: number;
  /** Exponential velocity damping per second. */
  drag: number;
  /** Downward acceleration (world units/s²). */
  gravity: number;
}

export interface ParticlePool {
  readonly capacity: number;
  pos: Float32Array;
  vel: Float32Array;
  color: Float32Array;
  age: Float32Array;
  life: Float32Array;
  size: Float32Array;
  grow: Float32Array;
  alpha: Float32Array;
  drag: Float32Array;
  gravity: Float32Array;
  cursor: number;
}

export function createPool(capacity: number): ParticlePool {
  return {
    capacity,
    pos: new Float32Array(capacity * 3),
    vel: new Float32Array(capacity * 3),
    color: new Float32Array(capacity * 3),
    age: new Float32Array(capacity).fill(1),
    life: new Float32Array(capacity), // age >= life ⇒ dead
    size: new Float32Array(capacity),
    grow: new Float32Array(capacity),
    alpha: new Float32Array(capacity),
    drag: new Float32Array(capacity),
    gravity: new Float32Array(capacity),
    cursor: 0,
  };
}

export const isAlive = (p: ParticlePool, i: number) => p.age[i] < p.life[i];

export function aliveCount(p: ParticlePool): number {
  let n = 0;
  for (let i = 0; i < p.capacity; i++) if (isAlive(p, i)) n++;
  return n;
}

const pick = (r: Range, rng: () => number) => r[0] + (r[1] - r[0]) * rng();

/** Spawn a burst at `origin`. `scale` multiplies count (e.g. 0.4 for reduced motion). */
export function emitBurst(
  p: ParticlePool,
  spec: BurstSpec,
  origin: readonly [number, number, number],
  rng: () => number = Math.random,
  scale = 1,
): void {
  const n = Math.max(0, Math.round(spec.count * scale));
  for (let k = 0; k < n; k++) {
    const i = p.cursor;
    p.cursor = (p.cursor + 1) % p.capacity;

    let dx: number, dy: number, dz: number;
    if (spec.shape === 'ring') {
      const a = rng() * Math.PI * 2;
      dx = Math.cos(a);
      dy = 0;
      dz = Math.sin(a);
    } else if (spec.shape === 'up') {
      const a = rng() * Math.PI * 2;
      const c = (spec.cone ?? 0.4) * Math.sqrt(rng());
      dx = Math.sin(c) * Math.cos(a);
      dy = Math.cos(c);
      dz = Math.sin(c) * Math.sin(a);
    } else {
      const u = rng() * 2 - 1;
      const a = rng() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      dx = s * Math.cos(a);
      dy = u;
      dz = s * Math.sin(a);
    }

    const r = spec.spawnRadius * (spec.shape === 'ring' ? 0.85 + 0.15 * rng() : rng());
    const sp = pick(spec.speed, rng);
    const lift = spec.lift ? pick(spec.lift, rng) : 0;
    const o = i * 3;
    p.pos[o] = origin[0] + dx * r;
    p.pos[o + 1] = origin[1] + (spec.shape === 'ring' ? 0 : dy * r);
    p.pos[o + 2] = origin[2] + dz * r;
    p.vel[o] = dx * sp;
    p.vel[o + 1] = dy * sp + lift;
    p.vel[o + 2] = dz * sp;
    const c = spec.colors[Math.floor(rng() * spec.colors.length) % spec.colors.length];
    p.color[o] = c[0];
    p.color[o + 1] = c[1];
    p.color[o + 2] = c[2];
    p.age[i] = 0;
    p.life[i] = pick(spec.life, rng);
    p.size[i] = pick(spec.size, rng);
    p.grow[i] = spec.grow;
    p.alpha[i] = spec.alpha;
    p.drag[i] = spec.drag;
    p.gravity[i] = spec.gravity;
  }
}

/** Advance every live particle by `dt` seconds. Returns how many were alive. */
export function stepPool(p: ParticlePool, dt: number): number {
  let alive = 0;
  for (let i = 0; i < p.capacity; i++) {
    if (!isAlive(p, i)) continue;
    alive++;
    p.age[i] += dt;
    const damp = Math.exp(-p.drag[i] * dt);
    const o = i * 3;
    p.vel[o] *= damp;
    p.vel[o + 1] = p.vel[o + 1] * damp - p.gravity[i] * dt;
    p.vel[o + 2] *= damp;
    p.pos[o] += p.vel[o] * dt;
    p.pos[o + 1] += p.vel[o + 1] * dt;
    p.pos[o + 2] += p.vel[o + 2] * dt;
  }
  return alive;
}

/**
 * Write size + opacity for every particle into GPU attribute arrays without
 * allocating (same curve as `particleVisual`).
 */
export function writeVisuals(p: ParticlePool, sizes: Float32Array, alphas: Float32Array): void {
  for (let i = 0; i < p.capacity; i++) {
    const life = p.life[i];
    const age = p.age[i];
    if (age >= life) {
      sizes[i] = 0;
      alphas[i] = 0;
      continue;
    }
    const t = age / life;
    const inv = 1 - t;
    const fadeIn = t < 0.08 ? t / 0.08 : 1;
    sizes[i] = p.size[i] * (1 + (p.grow[i] - 1) * (1 - inv * inv * inv));
    alphas[i] = p.alpha[i] * fadeIn * (1 - t * t * t);
  }
}

/** Size + opacity of particle `i` at its current age (0 when dead). */
export function particleVisual(p: ParticlePool, i: number): { size: number; alpha: number } {
  if (!isAlive(p, i)) return { size: 0, alpha: 0 };
  const t = p.age[i] / p.life[i];
  const fadeIn = Math.min(1, t / 0.08);
  const fadeOut = 1 - easeInCubic(t);
  return {
    size: p.size[i] * (1 + (p.grow[i] - 1) * easeOutCubic(t)),
    alpha: p.alpha[i] * fadeIn * fadeOut,
  };
}
