import { describe, expect, it } from 'vitest';
import {
  coinPose,
  COIN_REST_FRACTION,
  DICE_TRAY,
  attackerColumnX,
} from './diceTray';
import { MIRROR_CZ, OPP_FULL_SLOT_POSITIONS, SLOT_POSITIONS } from './boardConfig';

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
