/**
 * Animation polish — transient, additive card motion (attacker lunge, target
 * recoil, hit flash) layered on top of the state-driven pose springs. Triggers
 * push "kicks" into a module map keyed by a card's fx key; MotionCard samples
 * `sampleCardMotion` each frame. Nothing here touches game state.
 */

export type KickKind = 'lunge' | 'recoil';

interface Kick {
  kind: KickKind;
  /** performance.now() at spawn (ms). */
  t0: number;
  /** Unit direction on the mat (x, z). */
  dx: number;
  dz: number;
  /** Peak travel in world units. */
  amp: number;
  /** Hit-flash strength (recoil only). */
  flash: number;
}

/** Lunge: wind back, strike forward, settle home. */
export const LUNGE_MS = 460;
/** Time from lunge start to the strike's furthest point — when the hit lands. */
export const LUNGE_STRIKE_MS = 170;
export const RECOIL_MS = 420;

const kicks = new Map<string, Kick[]>();

export function kick(
  key: string,
  kind: KickKind,
  dir: readonly [number, number],
  opts: { amp?: number; flash?: number; now?: number } = {},
): void {
  const len = Math.hypot(dir[0], dir[1]) || 1;
  const list = kicks.get(key) ?? [];
  list.push({
    kind,
    t0: opts.now ?? performance.now(),
    dx: dir[0] / len,
    dz: dir[1] / len,
    amp: opts.amp ?? (kind === 'lunge' ? 0.45 : 0.16),
    flash: opts.flash ?? (kind === 'recoil' ? 1 : 0),
  });
  kicks.set(key, list);
}

/** Lunge displacement factor over normalized time u ∈ [0,1]. */
export function lungeCurve(u: number): number {
  const strike = LUNGE_STRIKE_MS / LUNGE_MS;
  const wind = strike * 0.45;
  if (u <= 0 || u >= 1) return 0;
  if (u < wind) return -0.22 * Math.sin((u / wind) * (Math.PI / 2)); // anticipation
  if (u < strike) {
    const k = (u - wind) / (strike - wind);
    return -0.22 + 1.22 * (1 - (1 - k) ** 3); // snap forward
  }
  const k = (u - strike) / (1 - strike);
  return (1 - k) ** 2 * (1 + 0.6 * k); // ease home
}

/** Recoil: instant shove, then a damped wobble back to rest. */
export function recoilCurve(u: number): number {
  if (u <= 0 || u >= 1) return 0;
  return Math.exp(-u * 5) * Math.cos(u * Math.PI * 3) * Math.min(1, u * 14);
}

export interface CardMotionSample {
  x: number;
  y: number;
  z: number;
  /** 0–1 additive hit-flash intensity. */
  flash: number;
}

const ZERO: CardMotionSample = { x: 0, y: 0, z: 0, flash: 0 };

export function sampleCardMotion(key: string, now = performance.now()): CardMotionSample {
  const list = kicks.get(key);
  if (!list) return ZERO;
  let x = 0;
  let y = 0;
  let z = 0;
  let flash = 0;
  const live = list.filter((k) => {
    const t = now - k.t0;
    if (t < 0) return true; // scheduled for later
    const dur = k.kind === 'lunge' ? LUNGE_MS : RECOIL_MS;
    if (t >= dur) return false;
    const u = t / dur;
    if (k.kind === 'lunge') {
      const d = lungeCurve(u) * k.amp;
      x += k.dx * d;
      z += k.dz * d;
      y += Math.max(0, d) * 0.35; // rise into the strike
    } else {
      const d = recoilCurve(u) * k.amp;
      x += k.dx * d;
      z += k.dz * d;
      flash = Math.max(flash, k.flash * Math.exp(-u * 7));
    }
    return true;
  });
  if (live.length) kicks.set(key, live);
  else kicks.delete(key);
  return live.length ? { x, y, z, flash } : ZERO;
}

export function clearCardMotion(): void {
  kicks.clear();
}

export const playerFxKey = (id: string) => `p:${id}`;
export const opponentFxKey = (id: string) => `o:${id}`;
