import { BOARD_Y, MIRROR_CZ, OPP_FULL_SLOT_POSITIONS, SLOT_POSITIONS } from './boardConfig';
import type { OppSlotId, SlotId, Vec3 } from '../state/types';

/**
 * Dice tray — the wooden, felt-floored tray between the two fields where attack
 * dice are thrown and the opening coin is flipped. Pure geometry + motion curves
 * (no three.js) so the render layer stays thin and this stays testable.
 */
export const DICE_TRAY = {
  /** Center of the felt floor, on the board's mirror line. */
  center: [0, BOARD_Y, MIRROR_CZ] as Vec3,
  /** Inner felt size (x by z). */
  length: 6.6,
  depth: 0.9,
  /** Wooden rim thickness and height. */
  rim: 0.15,
  rimHeight: 0.17,
  /** D20 radius for dice thrown into the tray. */
  dieRadius: 0.23,
} as const;

/** Height of a landed die's center above the felt. */
export const DIE_REST_Y = BOARD_Y + DICE_TRAY.dieRadius * 0.85;

/** How far a die may land from its attacker's column (world x). */
const LAND_JITTER_X = 0.3;
/** Where a throw starts: just off the screen edge, at the top of the first arc. */
const THROW_START_X = 4.6;
/** Peak height of the first arc; later bounces decay from it. */
const THROW_ARC = 1.1;
/** Number of half-bounces over the throw (≥ 2 touch-downs before resting). */
const THROW_BOUNCES = 2.6;

export type TraySide = 'player' | 'opponent';

/** World x of the attacker's column (midpoint of its A and C slots). */
export function attackerColumnX(side: TraySide, slot: SlotId | OppSlotId): number {
  const n = slot[1];
  if (side === 'player') {
    return (SLOT_POSITIONS[`A${n}` as SlotId][0] + SLOT_POSITIONS[`C${n}` as SlotId][0]) / 2;
  }
  return (OPP_FULL_SLOT_POSITIONS[`A${n}` as SlotId][0] + OPP_FULL_SLOT_POSITIONS[`C${n}` as SlotId][0]) / 2;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** A random resting spot in the tray, in the attacker's column. */
export function trayLandingSpot(columnX: number, rand: () => number = Math.random): Vec3 {
  const [cx, , cz] = DICE_TRAY.center;
  const halfX = DICE_TRAY.length / 2 - DICE_TRAY.dieRadius;
  const halfZ = DICE_TRAY.depth / 2 - DICE_TRAY.dieRadius;
  const x = clamp(columnX + (rand() * 2 - 1) * LAND_JITTER_X, cx - halfX, cx + halfX);
  const z = cz + (rand() * 2 - 1) * halfZ;
  return [x, DIE_REST_Y, z];
}

/** Where a throw begins: off the attacker's edge (player right, CPU left). */
export function throwStart(side: TraySide, end: Vec3): Vec3 {
  const dir = side === 'player' ? 1 : -1;
  return [dir * THROW_START_X, end[1] + THROW_ARC, end[2] + 0.15 * dir];
}

/**
 * Die position at throw progress `t` (0..1): x eases in from the edge, z drifts
 * to the landing row, and height follows decaying bounces that settle on the
 * felt exactly at t = 1.
 */
export function throwPosition(t: number, start: Vec3, end: Vec3): Vec3 {
  const u = clamp(t, 0, 1);
  if (u === 0) return start;
  const ease = 1 - Math.pow(1 - u, 1.6);
  const x = start[0] + (end[0] - start[0]) * ease;
  const z = start[2] + (end[2] - start[2]) * u;
  const decay = Math.pow(1 - u, 1.4);
  const bounce = THROW_ARC * decay * Math.abs(Math.cos(u * Math.PI * THROW_BOUNCES));
  return [x, end[1] + bounce, z];
}

/** Share of the coin animation spent resting in the tray before the toss. */
export const COIN_REST_FRACTION = 0.15;
/** Peak toss height and whole flips before landing. */
const COIN_TOSS_HEIGHT = 2.1;
const COIN_FLIPS = 4;

/**
 * Coin pose at progress `t` (0..1). The gold (player) face starts up; the coin
 * lands after whole flips plus a half turn when the CPU wins, so the red face
 * ends up. `angle` is the flip rotation about the coin's x axis.
 */
export function coinPose(t: number, winner: TraySide): { height: number; angle: number } {
  const u = clamp(t, 0, 1);
  if (u <= COIN_REST_FRACTION) return { height: 0, angle: 0 };
  const p = (u - COIN_REST_FRACTION) / (1 - COIN_REST_FRACTION);
  const height = 4 * COIN_TOSS_HEIGHT * p * (1 - p);
  const total = COIN_FLIPS * 2 * Math.PI + (winner === 'opponent' ? Math.PI : 0);
  const ease = 1 - Math.pow(1 - p, 2);
  return { height, angle: total * ease };
}
