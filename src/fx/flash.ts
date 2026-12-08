import { easeInOutSine, easeOutCubic } from './easing';

/**
 * Animation polish — the game's one "interaction available" flash.
 *
 * UI rule: **flashing = the player can act here; solid = something is on.**
 * Every flashing affordance (3D or HTML) samples this one curve off the same
 * wall clock so they beat in unison instead of drifting apart.
 *
 * The curve is asymmetric — a quick rise then a slower fall — which reads as a
 * live "beat" rather than a lazy sine wobble.
 */

export const FLASH_PERIOD_MS = 1200;
/** Fraction of the period spent rising to peak. */
const RISE = 0.28;

/** Flash intensity 0..1 at wall-clock time `ms`. */
export function flashAt(ms: number, period = FLASH_PERIOD_MS): number {
  const p = (((ms % period) + period) % period) / period;
  return p < RISE ? easeOutCubic(p / RISE) : 1 - easeInOutSine((p - RISE) / (1 - RISE));
}

/** Current flash intensity remapped onto [min, max]. */
export function flashValue(min: number, max: number, now = performance.now()): number {
  return min + (max - min) * flashAt(now);
}

/**
 * Negative CSS `animation-delay` that phase-locks a CSS animation of
 * {@link FLASH_PERIOD_MS} to the shared clock, so HTML affordances beat with
 * the 3D ones.
 */
export function flashCssDelay(now = performance.now()): string {
  return `-${Math.round(now % FLASH_PERIOD_MS)}ms`;
}

/** CSS keyframe offset of the flash peak (matches the 3D curve's rise). */
export const FLASH_CSS_KEY_PEAK = '28%';
