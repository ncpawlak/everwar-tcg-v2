import { describe, expect, it } from 'vitest';
import {
  coinPose,
  COIN_REST_FRACTION,
  DICE_TRAY,
  DIE_REST_Y,
  attackerColumnX,
  throwPosition,
  throwStart,
  trayLandingSpot,
} from './diceTray';
import { MIRROR_CZ, OPP_FULL_SLOT_POSITIONS, SLOT_POSITIONS } from './boardConfig';
import type { Vec3 } from '../state/types';

const seq = (...vals: number[]) => {
  let i = 0;
  return () => vals[i++ % vals.length];
};

const innerHalfX = DICE_TRAY.length / 2 - DICE_TRAY.dieRadius;
const innerHalfZ = DICE_TRAY.depth / 2 - DICE_TRAY.dieRadius;

describe('dice tray layout', () => {
  it('sits centered between the two fields', () => {
    expect(DICE_TRAY.center[2]).toBe(MIRROR_CZ);
    const playerFront = SLOT_POSITIONS.A1[2];
    const oppFront = OPP_FULL_SLOT_POSITIONS.A1[2];
    // Clear of both A/C rows (card half-depth ~0.33 at board scale).
    expect(DICE_TRAY.center[2] + DICE_TRAY.depth / 2 + DICE_TRAY.rim).toBeLessThan(playerFront - 0.3);
    expect(DICE_TRAY.center[2] - DICE_TRAY.depth / 2 - DICE_TRAY.rim).toBeGreaterThan(oppFront + 0.3);
  });

  it('puts each attacker column at the midpoint of its A and C slots', () => {
    expect(attackerColumnX('player', 'A2')).toBeCloseTo((SLOT_POSITIONS.A2[0] + SLOT_POSITIONS.C2[0]) / 2);
    expect(attackerColumnX('opponent', 'O3')).toBeCloseTo(
      (OPP_FULL_SLOT_POSITIONS.A3[0] + OPP_FULL_SLOT_POSITIONS.C3[0]) / 2,
    );
  });
});

describe('trayLandingSpot', () => {
  it('lands near the attacker column, inside the tray, resting on the felt', () => {
    const colX = attackerColumnX('player', 'A2');
    for (const r of [0, 0.25, 0.5, 0.75, 0.999]) {
      const [x, y, z] = trayLandingSpot(colX, seq(r, 1 - r));
      expect(Math.abs(x - colX)).toBeLessThanOrEqual(0.3);
      expect(Math.abs(x - DICE_TRAY.center[0])).toBeLessThanOrEqual(innerHalfX);
      expect(Math.abs(z - DICE_TRAY.center[2])).toBeLessThanOrEqual(innerHalfZ);
      expect(y).toBe(DIE_REST_Y);
    }
  });

  it('varies with the random source', () => {
    const colX = attackerColumnX('opponent', 'O1');
    expect(trayLandingSpot(colX, seq(0.1, 0.1))).not.toEqual(trayLandingSpot(colX, seq(0.9, 0.9)));
  });

  it('clamps a column near the edge into the tray', () => {
    const [x] = trayLandingSpot(99, seq(0.999, 0.5));
    expect(x).toBeLessThanOrEqual(DICE_TRAY.center[0] + innerHalfX);
  });
});

describe('throw path', () => {
  const end: Vec3 = [0.6, DIE_REST_Y, MIRROR_CZ + 0.1];

  it('starts off the attacker side of the screen: player right, CPU left', () => {
    expect(throwStart('player', end)[0]).toBeGreaterThan(DICE_TRAY.length / 2 + 1);
    expect(throwStart('opponent', end)[0]).toBeLessThan(-(DICE_TRAY.length / 2 + 1));
  });

  it('runs from the start to exactly the landing spot and never dips below the felt', () => {
    const start = throwStart('player', end);
    expect(throwPosition(0, start, end)).toEqual(start);
    const last = throwPosition(1, start, end);
    expect(last[0]).toBeCloseTo(end[0]);
    expect(last[1]).toBeCloseTo(end[1]);
    expect(last[2]).toBeCloseTo(end[2]);
    for (let t = 0; t <= 1; t += 0.02) expect(throwPosition(t, start, end)[1]).toBeGreaterThanOrEqual(DIE_REST_Y - 1e-9);
    // Out-of-range progress clamps to the ends.
    expect(throwPosition(2, start, end)).toEqual(throwPosition(1, start, end));
  });

  it('bounces (touches down before the end)', () => {
    const start = throwStart('opponent', end);
    let touches = 0;
    let prev = Infinity;
    let falling = false;
    for (let t = 0; t <= 1; t += 0.005) {
      const y = throwPosition(t, start, end)[1];
      if (y < prev) falling = true;
      else if (falling && y > prev) {
        touches++;
        falling = false;
      }
      prev = y;
    }
    expect(touches).toBeGreaterThanOrEqual(2);
  });
});

describe('coinPose', () => {
  it('rests flat on the felt before the toss', () => {
    expect(coinPose(0, 'player')).toEqual({ height: 0, angle: 0 });
    expect(coinPose(COIN_REST_FRACTION / 2, 'opponent')).toEqual({ height: 0, angle: 0 });
  });

  it('goes up and flips several times mid-toss', () => {
    const mid = coinPose(COIN_REST_FRACTION + (1 - COIN_REST_FRACTION) / 2, 'player');
    expect(mid.height).toBeGreaterThan(1);
    expect(mid.angle).toBeGreaterThan(2 * Math.PI);
  });

  it('lands back flat showing the winner face (gold up for the player, red up for the CPU)', () => {
    const you = coinPose(1, 'player');
    const cpu = coinPose(1, 'opponent');
    expect(you.height).toBeCloseTo(0);
    expect(cpu.height).toBeCloseTo(0);
    expect(Math.cos(you.angle)).toBeCloseTo(1);
    expect(Math.cos(cpu.angle)).toBeCloseTo(-1);
    expect(you.angle).toBeGreaterThanOrEqual(6 * Math.PI);
  });
});
