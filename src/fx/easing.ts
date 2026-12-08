/**
 * Animation polish — shared easing curves for hand-driven (useFrame) FX. Springs
 * (motionConfig) drive card motion; these drive one-shot effects whose timing is
 * authored rather than simulated. All take/return normalized 0..1 progress.
 */

export const clamp01 = (t: number) => (t < 0 ? 0 : t > 1 ? 1 : t);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Map `v` from [a, b] onto 0..1 (clamped). */
export const progress = (v: number, a: number, b: number) => clamp01((v - a) / (b - a));

export const easeOutCubic = (t: number) => 1 - (1 - clamp01(t)) ** 3;
export const easeInCubic = (t: number) => clamp01(t) ** 3;
export const easeInOutSine = (t: number) => 0.5 - 0.5 * Math.cos(Math.PI * clamp01(t));
export const easeOutExpo = (t: number) => {
  const c = clamp01(t);
  return c === 1 ? 1 : 1 - 2 ** (-10 * c);
};
/** Overshoots past 1 before settling — for pops and stamps. */
export const easeOutBack = (t: number, s = 1.70158) => {
  const c = clamp01(t) - 1;
  return 1 + (s + 1) * c ** 3 + s * c ** 2;
};
