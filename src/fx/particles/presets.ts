import { Color } from 'three';
import type { BurstSpec, RGB } from './particleSim';

/**
 * Animation polish — named particle bursts. Colors are authored as sRGB hex and
 * converted to linear here; an `hdr` multiplier > 1 pushes a color past the
 * bloom threshold so sparks glow while dust stays matte.
 */

export type ParticleLayerId = 'additive' | 'normal';

const rgb = (hex: string, hdr = 1): RGB => {
  const c = new Color(hex);
  return [c.r * hdr, c.g * hdr, c.b * hdr];
};

export interface Preset extends BurstSpec {
  layer: ParticleLayerId;
}

export const PRESETS = {
  /** Kicked-up dust skirting outward along the mat when a card lands. */
  dust: {
    layer: 'normal',
    count: 30,
    shape: 'ring',
    spawnRadius: 0.5,
    speed: [0.9, 1.8],
    lift: [0.12, 0.42],
    life: [0.6, 1.05],
    size: [0.2, 0.34],
    grow: 2.6,
    colors: [rgb('#b8a88f'), rgb('#9c8b72'), rgb('#cdbfa6')],
    alpha: 0.5,
    drag: 4.2,
    gravity: 0.12,
  },
  /** Hot flecks thrown up on a heavy landing. */
  landSparks: {
    layer: 'additive',
    count: 14,
    shape: 'up',
    cone: 1.15,
    spawnRadius: 0.35,
    speed: [1.6, 3.2],
    life: [0.3, 0.6],
    size: [0.035, 0.06],
    grow: 0.4,
    colors: [rgb('#ffd36b', 3), rgb('#fff1c2', 3.5)],
    alpha: 1,
    drag: 2.5,
    gravity: 5,
  },
  /** Motes drifting up behind a summoned card. */
  summonMotes: {
    layer: 'additive',
    count: 34,
    shape: 'sphere',
    spawnRadius: 0.9,
    speed: [0.1, 0.45],
    lift: [0.35, 0.9],
    life: [0.9, 1.5],
    size: [0.04, 0.085],
    grow: 0.3,
    colors: [rgb('#ffd36b', 2.6), rgb('#ffe9a8', 3), rgb('#ffb43c', 2.2)],
    alpha: 1,
    drag: 1.2,
    gravity: -0.25,
  },
  /** Burning embers when a card is destroyed. */
  embers: {
    layer: 'additive',
    count: 30,
    shape: 'sphere',
    spawnRadius: 0.35,
    speed: [0.6, 1.7],
    lift: [0.4, 1.0],
    life: [0.6, 1.25],
    size: [0.035, 0.07],
    grow: 0.35,
    colors: [rgb('#ff7a2e', 3), rgb('#ffb347', 3), rgb('#ff3b2a', 2.5)],
    alpha: 1,
    drag: 1.8,
    gravity: -0.15,
  },
  /** Soot puff when a card is destroyed. */
  smoke: {
    layer: 'normal',
    count: 12,
    shape: 'up',
    cone: 0.9,
    spawnRadius: 0.35,
    speed: [0.25, 0.6],
    life: [0.9, 1.5],
    size: [0.28, 0.42],
    grow: 2.2,
    colors: [rgb('#2b2622'), rgb('#3a332c')],
    alpha: 0.55,
    drag: 1.5,
    gravity: -0.1,
  },
  /** Bright shower at an attack's point of impact. */
  impact: {
    layer: 'additive',
    count: 18,
    shape: 'sphere',
    spawnRadius: 0.05,
    speed: [2.2, 4.2],
    life: [0.15, 0.35],
    size: [0.04, 0.07],
    grow: 0.3,
    colors: [rgb('#ffffff', 3.5), rgb('#ffe2a0', 3)],
    alpha: 1,
    drag: 5,
    gravity: 2,
  },
} satisfies Record<string, Preset>;

export type PresetName = keyof typeof PRESETS;
