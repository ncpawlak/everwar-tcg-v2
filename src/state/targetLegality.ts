import type { GameState, OppSlotId, SlotId } from './types';
import { OPP_SLOT_IDS } from '../board/boardConfig';
import { forcedTargetSlots, highGroundAllows, isTargetable, legalTargets } from '../abilities/cardRules';
import { pinnedTarget } from '../cards/combatHooks';
import { heroCanAttack } from './combatStats';

/**
 * Pure attack-declaration rules shared by the store (`assignTarget`) and the
 * Battle UI (target reticles, aim arrow colour, attacker chips), so what the
 * player sees always matches what a click will do.
 */

export type TargetBlock = 'empty' | 'pinned' | 'untargetable' | 'forced' | 'highGround';

export type TargetVerdict =
  | { ok: true; forced: boolean }
  | { ok: false; code: TargetBlock; reason: string };

/** Short on-board label for each blocked reason. */
export const TARGET_BLOCK_LABEL: Record<TargetBlock, string> = {
  empty: '',
  pinned: 'MUST HIT OTHER',
  untargetable: "CAN'T TARGET",
  forced: 'MUST HIT OTHER',
  highGround: 'NEEDS WEAPON',
};

/** Moonrise Ambush: the opponent slot this attacker's next attack is pinned
 *  to, when that pin is still enforceable. */
export function activePinSlot(s: GameState, src: SlotId): OppSlotId | null {
  const srcId = s.board[src];
  const pinned = srcId ? pinnedTarget(s, srcId) : null;
  const slot = pinned ? OPP_SLOT_IDS.find((o) => s.opponentBoard[o] === pinned) : undefined;
  return slot && legalTargets(s, 'opponent').includes(slot) ? slot : null;
}

/** May the player Hero in `src` declare a (non-Weapon) attack on `oppSlot`? */
export function targetLegality(s: GameState, src: SlotId, oppSlot: OppSlotId): TargetVerdict {
  const defId = s.opponentBoard[oppSlot];
  if (!defId) return { ok: false, code: 'empty', reason: 'No Hero there' };
  const nameOf = (slot: OppSlotId) => s.opponentCards[s.opponentBoard[slot]!]?.name;
  const pin = activePinSlot(s, src);
  if (pin) {
    return pin === oppSlot
      ? { ok: true, forced: true }
      : { ok: false, code: 'pinned', reason: `Moonrise Ambush: this attack must target ${nameOf(pin)}` };
  }
  if (!isTargetable(s, 'opponent', oppSlot)) {
    return { ok: false, code: 'untargetable', reason: `${nameOf(oppSlot)} can't be targeted for attacks` };
  }
  const legal = legalTargets(s, 'opponent') as OppSlotId[];
  if (!legal.includes(oppSlot)) {
    return {
      ok: false,
      code: 'forced',
      reason: legal.length ? `You must target ${nameOf(legal[0])}` : 'No legal target',
    };
  }
  if (!highGroundAllows(s, 'opponent', oppSlot, src)) {
    return {
      ok: false,
      code: 'highGround',
      reason: `${nameOf(oppSlot)} can only be targeted by Heroes equipped with a Weapon`,
    };
  }
  return { ok: true, forced: forcedTargetSlots(s, 'opponent').length > 0 };
}

export type AttackerState = 'ready' | 'aiming' | 'declared' | 'blocked';

/** Battle-phase state of the player's Hero in `slot` (null when empty). */
export function attackerState(s: GameState, slot: SlotId): AttackerState | null {
  if (!s.board[slot]) return null;
  if (s.targeting === slot) return 'aiming';
  if (slot in s.attackTargets) return 'declared';
  return heroCanAttack(s, 'player', slot) ? 'ready' : 'blocked';
}

/** Ready-count for the Battle HUD: declared heroes out of every hero that can
 *  (or already did) declare this phase. */
export function battleReadiness(s: GameState): { declared: number; total: number } {
  let declared = 0;
  let total = 0;
  for (const slot of ['A1', 'A2', 'A3', 'A4'] as SlotId[]) {
    const st = attackerState(s, slot);
    if (!st || st === 'blocked') continue;
    total++;
    if (st === 'declared') declared++;
  }
  return { declared, total };
}
