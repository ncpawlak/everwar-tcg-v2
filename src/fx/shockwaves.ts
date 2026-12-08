import { Color } from 'three';
import { useFxSettings } from './fxSettings';

/**
 * Animation polish — fire-and-forget shockwave rings that skim the mat (card
 * landings, impacts). Like particles, triggers push into a module-level list
 * and the GroundFx layer animates/draws them, so callers never touch React.
 */

export interface Shockwave {
  x: number;
  y: number;
  z: number;
  /** Final outer radius in world units. */
  radius: number;
  /** Linear-space HDR color. */
  color: [number, number, number];
  /** Seconds. */
  duration: number;
  /** Seconds since spawn. */
  age: number;
}

export const MAX_SHOCKWAVES = 8;
export const shockwaves: Shockwave[] = [];

export function shockwave(
  origin: readonly [number, number, number],
  opts: { radius?: number; color?: string; hdr?: number; duration?: number } = {},
): void {
  const c = new Color(opts.color ?? '#ffd36b');
  const hdr = opts.hdr ?? 2.4;
  const reduced = useFxSettings.getState().reducedMotion;
  if (shockwaves.length >= MAX_SHOCKWAVES) shockwaves.shift();
  shockwaves.push({
    x: origin[0],
    y: origin[1],
    z: origin[2],
    radius: (opts.radius ?? 1.4) * (reduced ? 0.7 : 1),
    color: [c.r * hdr, c.g * hdr, c.b * hdr],
    duration: opts.duration ?? 0.5,
    age: 0,
  });
}

/** Advance all waves by `dt`, dropping finished ones. */
export function stepShockwaves(dt: number): void {
  for (let i = shockwaves.length - 1; i >= 0; i--) {
    shockwaves[i].age += dt;
    if (shockwaves[i].age >= shockwaves[i].duration) shockwaves.splice(i, 1);
  }
}
