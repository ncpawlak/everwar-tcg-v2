import { describe, expect, it } from 'vitest';
import { FLASH_PERIOD_MS, flashAt } from './flash';
import { addTrauma, decayTrauma, getTrauma, resetTrauma, shakeOffset, TRAUMA_DECAY } from './shake';
import { aliveCount, createPool, emitBurst, particleVisual, stepPool, writeVisuals, type BurstSpec } from './particles/particleSim';
import { landingPoint, landingWeight } from './LandingFx';
import { shockwave, shockwaves, stepShockwaves } from './shockwaves';
import { clearCardMotion, kick, LUNGE_MS, LUNGE_STRIKE_MS, lungeCurve, RECOIL_MS, sampleCardMotion } from './cardMotion';
import { freshHits, hitInfo } from './CombatFx';
import type { GameState } from '../state/types';

describe('flashAt', () => {
  it('starts dark, peaks early in the period, and repeats', () => {
    expect(flashAt(0)).toBeCloseTo(0);
    expect(flashAt(FLASH_PERIOD_MS * 0.28)).toBeCloseTo(1);
    expect(flashAt(FLASH_PERIOD_MS * 0.9)).toBeLessThan(0.1);
    expect(flashAt(FLASH_PERIOD_MS * 3.5)).toBeCloseTo(flashAt(FLASH_PERIOD_MS * 0.5));
  });

  it('stays within 0..1 everywhere', () => {
    for (let ms = -2000; ms < 4000; ms += 37) {
      const v = flashAt(ms);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
  });
});

describe('camera shake trauma', () => {
  it('caps at 1 and decays to 0', () => {
    resetTrauma();
    addTrauma(0.7);
    addTrauma(0.7);
    expect(getTrauma()).toBe(1);
    decayTrauma(1 / TRAUMA_DECAY);
    expect(getTrauma()).toBe(0);
  });

  it('produces no offset without trauma and a bounded one with it', () => {
    const z = shakeOffset(0, 1.23);
    expect(Math.abs(z.x) + Math.abs(z.y) + Math.abs(z.roll)).toBe(0);
    const o = shakeOffset(1, 1.23);
    expect(Math.abs(o.x)).toBeLessThanOrEqual(0.09);
    expect(Math.abs(o.roll)).toBeLessThanOrEqual(0.012);
  });
});

const SPEC: BurstSpec = {
  count: 10,
  shape: 'ring',
  spawnRadius: 0.5,
  speed: [1, 1],
  life: [0.5, 0.5],
  size: [0.2, 0.2],
  grow: 2,
  colors: [[1, 1, 1]],
  alpha: 1,
  drag: 0,
  gravity: 0,
};

describe('particle pool', () => {
  it('emits, moves outward along the mat, and expires after its life', () => {
    const p = createPool(32);
    emitBurst(p, SPEC, [0, 0, 0], () => 0.25);
    expect(aliveCount(p)).toBe(10);
    const r0 = Math.hypot(p.pos[0], p.pos[2]);
    stepPool(p, 0.1);
    expect(Math.hypot(p.pos[0], p.pos[2])).toBeGreaterThan(r0);
    expect(p.pos[1]).toBe(0);
    stepPool(p, 0.5);
    expect(aliveCount(p)).toBe(0);
    expect(particleVisual(p, 0)).toEqual({ size: 0, alpha: 0 });
  });

  it('overwrites the oldest particles once full', () => {
    const p = createPool(8);
    emitBurst(p, SPEC, [0, 0, 0]);
    expect(aliveCount(p)).toBe(8);
    expect(p.cursor).toBe(2);
  });

  it('writeVisuals matches particleVisual and zeroes dead slots; stepPool reports idle', () => {
    const p = createPool(16);
    expect(stepPool(p, 0.1)).toBe(0);
    emitBurst(p, SPEC, [0, 0, 0], () => 0.25);
    expect(stepPool(p, 0.2)).toBe(10);
    const sizes = new Float32Array(16).fill(9);
    const alphas = new Float32Array(16).fill(9);
    writeVisuals(p, sizes, alphas);
    for (let i = 0; i < 16; i++) {
      const v = particleVisual(p, i);
      expect(sizes[i]).toBeCloseTo(v.size, 5);
      expect(alphas[i]).toBeCloseTo(v.alpha, 5);
    }
    expect(sizes[12]).toBe(0);
  });

  it('scales burst size (reduced motion)', () => {
    const p = createPool(32);
    emitBurst(p, SPEC, [0, 0, 0], Math.random, 0.3);
    expect(aliveCount(p)).toBe(3);
  });
});

describe('landing', () => {
  it('maps opponent slots to the far side of the table', () => {
    const a = landingPoint('A2')!;
    const o = landingPoint('O2')!;
    expect(o[2]).toBeLessThan(a[2]);
    expect(landingPoint('OB3')).not.toBeNull();
    expect(landingPoint('nope')).toBeNull();
  });

  it('lands heavier Heroes harder and non-Heroes soft', () => {
    expect(landingWeight({ type: 'B' })).toBe(0);
    expect(landingWeight({ type: 'A' })).toBe(1);
    expect(landingWeight({ type: 'A', level: 3 })).toBe(3);
  });
});

describe('shockwaves', () => {
  it('expire after their duration', () => {
    shockwave([0, 0, 0], { duration: 0.5 });
    stepShockwaves(0.3);
    expect(shockwaves.length).toBe(1);
    stepShockwaves(0.3);
    expect(shockwaves.length).toBe(0);
  });
});

describe('combat card motion', () => {
  it('lunge winds back, strikes at the strike frame, and returns home', () => {
    expect(lungeCurve(0)).toBe(0);
    expect(lungeCurve(0.1)).toBeLessThan(0);
    expect(lungeCurve(LUNGE_STRIKE_MS / LUNGE_MS)).toBeCloseTo(1);
    expect(lungeCurve(0.999)).toBeCloseTo(0, 2);
  });

  it('kicks offset the card toward the target, flash on recoil, then expire', () => {
    clearCardMotion();
    kick('t', 'lunge', [0, -2], { amp: 0.5, now: 0 });
    const strike = sampleCardMotion('t', LUNGE_STRIKE_MS);
    expect(strike.z).toBeCloseTo(-0.5);
    expect(strike.x).toBeCloseTo(0);
    kick('r', 'recoil', [1, 0], { now: 0 });
    expect(sampleCardMotion('r', 20).flash).toBeGreaterThan(0.5);
    expect(sampleCardMotion('t', LUNGE_MS + 1)).toEqual({ x: 0, y: 0, z: 0, flash: 0 });
    expect(sampleCardMotion('r', RECOIL_MS + 1).flash).toBe(0);
  });
});

describe('combat hits', () => {
  it('freshHits reports only new or increased damage', () => {
    expect(freshHits({ O1: 40, O2: 20 }, { O1: 40 })).toEqual([['O2', 20]]);
    expect(freshHits({ O1: 70 }, { O1: 40 })).toEqual([['O1', 30]]);
    expect(freshHits({}, { O1: 40 })).toEqual([]);
  });

  it('hitInfo lists connecting attackers and flags crits', () => {
    const s = {
      attackTargets: { A1: 'O2', A2: 'O2', A3: 'O1', A4: 'O1' },
      board: { A1: 'h1', A2: 'h2', A3: 'h3', A4: 'h4' },
      resolutionResults: { A1: { outcome: 'crit' }, A2: { outcome: 'fumble' }, A3: { outcome: 'normal' }, A4: { outcome: 'miss' } },
    } as unknown as GameState;
    expect(hitInfo(s, 'opponent', 'O2')).toEqual({ attackers: [{ slot: 'A1', fxKey: 'p:h1' }], crit: true });
    // A miss chips half damage, so it still connects.
    expect(hitInfo(s, 'opponent', 'O1')).toEqual({
      attackers: [{ slot: 'A3', fxKey: 'p:h3' }, { slot: 'A4', fxKey: 'p:h4' }],
      crit: false,
    });
  });
});
