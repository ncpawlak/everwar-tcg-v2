/**
 * Animation polish — trauma-based camera shake. Impacts add "trauma" (0..1);
 * it decays linearly and the visible offset scales with trauma², so small hits
 * barely register while heavy ones kick hard and settle fast. Offsets come from
 * layered incommensurate sines (smooth, deterministic noise) rather than random
 * jitter, which reads as a physical jolt instead of a buzzing camera.
 */

/** Trauma lost per second. */
export const TRAUMA_DECAY = 2.2;
/** Max translation (world units) / roll (radians) at trauma 1. */
export const MAX_OFFSET = 0.09;
export const MAX_ROLL = 0.012;

let trauma = 0;

export function addTrauma(amount: number): void {
  trauma = Math.min(1, trauma + Math.max(0, amount));
}

export function getTrauma(): number {
  return trauma;
}

/** Advance decay by `dt` seconds; returns the new trauma. */
export function decayTrauma(dt: number): number {
  trauma = Math.max(0, trauma - TRAUMA_DECAY * dt);
  return trauma;
}

export function resetTrauma(): void {
  trauma = 0;
}

const noise = (t: number, seed: number) =>
  (Math.sin(t * 37.1 + seed) + Math.sin(t * 59.3 + seed * 2.1) * 0.6 + Math.sin(t * 91.7 + seed * 3.7) * 0.3) / 1.9;

/** Camera offset for the given trauma at time `t` (seconds). */
export function shakeOffset(level: number, t: number): { x: number; y: number; roll: number } {
  const k = level * level;
  return {
    x: MAX_OFFSET * k * noise(t, 1.3),
    y: MAX_OFFSET * k * noise(t, 7.9),
    roll: MAX_ROLL * k * noise(t, 4.4),
  };
}
