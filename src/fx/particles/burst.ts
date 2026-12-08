import { createPool, emitBurst, type ParticlePool } from './particleSim';
import { PRESETS, type ParticleLayerId, type PresetName } from './presets';
import { useFxSettings } from '../fxSettings';

/**
 * Animation polish — fire-and-forget particle API. Gameplay-side FX triggers
 * call `burst('dust', pos)`; the matching ParticleLayer in the scene simulates
 * and draws it. Module-level pools keep this decoupled from React renders.
 */

export const POOLS: Record<ParticleLayerId, ParticlePool> = {
  additive: createPool(1200),
  normal: createPool(500),
};

/** Reduced motion keeps a hint of the effect but far fewer particles. */
const REDUCED_SCALE = 0.35;

export function burst(
  name: PresetName,
  origin: readonly [number, number, number],
  opts: { scale?: number } = {},
): void {
  const preset = PRESETS[name];
  const reduced = useFxSettings.getState().reducedMotion;
  emitBurst(POOLS[preset.layer], preset, origin, Math.random, (opts.scale ?? 1) * (reduced ? REDUCED_SCALE : 1));
}
