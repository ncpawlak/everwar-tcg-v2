/**
 * Side-agnostic combat and passive hooks for one-off card rules (RULE.*). Both
 * the player's and the CPU's attack / turn paths call these, so a card behaves
 * the same whichever side controls it.
 */

import type { Card, CardId, Difficulty, GameState, OppCSlotId, OppSlotId, RollOutcome, SlotId } from '../state/types';
import { RULE, sideHeroes } from '../abilities/cardRules';

export type Side = 'player' | 'opponent';

export const enemyOf = (side: Side): Side => (side === 'player' ? 'opponent' : 'player');

export const cardOf = (s: GameState, side: Side, id: CardId | null | undefined): Card | undefined =>
  id ? (side === 'player' ? s.cardsById[id] : s.opponentCards[id]) : undefined;

const used = (s: { usedActivatedAbilities: GameState['usedActivatedAbilities'] }, id: CardId, tag: string) =>
  (s.usedActivatedAbilities[id] ?? []).includes(tag);

/** Mutable copies an attack path threads through every hit of a Resolution. */
export interface HitRiderAcc {
  untargetableTurn: GameState['untargetableTurn'];
  attackLockTurn: GameState['attackLockTurn'];
  bonusAttacks: GameState['bonusAttacks'];
  usedActivatedAbilities: GameState['usedActivatedAbilities'];
  /** Random discards the defender owes (Anvil). */
  discards: number;
  notices: string[];
}

export const newHitRiderAcc = (s: GameState): HitRiderAcc => ({
  untargetableTurn: { ...s.untargetableTurn },
  attackLockTurn: { ...s.attackLockTurn },
  bonusAttacks: { ...s.bonusAttacks },
  usedActivatedAbilities: { ...s.usedActivatedAbilities },
  discards: 0,
  notices: [],
});

export interface LandedHit {
  attackerId: CardId;
  atkCard: Card | undefined;
  atkEq: Card | undefined;
  targetId: CardId;
  outcome: Exclude<RollOutcome, 'miss'>;
  hpDamage: number;
  killed: boolean;
}

/**
 * Riders on a landed (non-miss) hit:
 * - Whisper: a Successful Hit makes the attacker untargetable next turn.
 * - Whiteout: inflicting damage while holding a Precision Weapon does the same.
 * - Pink Mist: once per turn, crit damage grants 1 extra attack.
 * - Make An Example: once per turn, damage stops the target attacking next turn.
 * - Anvil: an elimination makes the defender discard 1 random card.
 */
export function applyHitRiders(s: GameState, acc: HitRiderAcc, h: LandedHit): void {
  const next = s.turn + 1;
  const dealt = h.hpDamage > 0;
  if (RULE.hitStealth(h.atkEq)) acc.untargetableTurn[h.attackerId] = next;
  if (dealt && RULE.whiteout(h.atkCard) && h.atkEq?.subType === 'Weapon' && h.atkEq.weaponClass === 'Precision') {
    acc.untargetableTurn[h.attackerId] = next;
  }
  const tag = (name: string) => {
    acc.usedActivatedAbilities[h.attackerId] = [...(acc.usedActivatedAbilities[h.attackerId] ?? []), name];
  };
  if (dealt && h.outcome === 'crit' && RULE.pinkMist(h.atkCard) && !used(acc, h.attackerId, 'Pink Mist')) {
    acc.bonusAttacks[h.attackerId] = (acc.bonusAttacks[h.attackerId] ?? 0) + 1;
    tag('Pink Mist');
    acc.notices.push(`Pink Mist: ${h.atkCard?.name} can make 1 additional attack`);
  }
  if (dealt && RULE.makeAnExample(h.atkCard) && !used(acc, h.attackerId, 'Make An Example')) {
    acc.attackLockTurn[h.targetId] = next;
    tag('Make An Example');
    acc.notices.push(`Make An Example: the struck Hero can't attack next turn`);
  }
  if (h.killed && RULE.eliminateDiscard(h.atkEq)) acc.discards++;
}

/** The state slice for an accumulator, plus the defender's random discards. */
export function hitRiderPatch(s: GameState, acc: HitRiderAcc, defender: Side): Partial<GameState> {
  return {
    untargetableTurn: acc.untargetableTurn,
    attackLockTurn: acc.attackLockTurn,
    bonusAttacks: acc.bonusAttacks,
    usedActivatedAbilities: acc.usedActivatedAbilities,
    ...discardRandom(s, defender, acc.discards),
  };
}

/** `side` discards `n` random Hand cards to its GY. */
export function discardRandom(s: GameState, side: Side, n: number): Partial<GameState> {
  let hand = side === 'player' ? s.hand : s.opponentHand;
  const lost: CardId[] = [];
  for (let i = 0; i < n && hand.length; i++) {
    const c = hand[Math.floor(Math.random() * hand.length)];
    hand = hand.filter((id) => id !== c);
    lost.push(c);
  }
  if (!lost.length) return {};
  return side === 'player'
    ? { hand, graveyard: [...s.graveyard, ...lost] }
    : { opponentHand: hand, opponentGraveyard: [...s.opponentGraveyard, ...lost] };
}

/** Overpower: each Ability Card `side` activates gives its Overpower Heroes
 *  +30 ACC until the end of that turn. */
export function overpowerPatch(s: GameState, side: Side): Partial<GameState> {
  const key = side === 'player' ? 'turnStatBuffs' : 'oppTurnStatBuffs';
  const heroes = sideHeroes(s, side).filter((h) => RULE.overpower(h.card));
  if (!heroes.length) return {};
  const buffs = { ...s[key] };
  for (const h of heroes) buffs[h.id] = { ...buffs[h.id], acc: (buffs[h.id]?.acc ?? 0) + 30 };
  return { [key]: buffs };
}

/** Moonrise Ambush: when a "Daybreak Marksman" on `side` attacks `targetId`,
 *  each other Moonrise Hero there gains 1 attack pinned to that target. */
export function moonriseGrant(
  s: GameState,
  side: Side,
  attackerId: CardId,
  targetId: CardId,
  acc: { bonusAttacks: GameState['bonusAttacks']; pinnedTargets: GameState['pinnedTargets'] },
): void {
  if (!cardOf(s, side, attackerId)?.name.includes('Daybreak Marksman')) return;
  for (const h of sideHeroes(s, side)) {
    if (h.id === attackerId || !RULE.moonrise(h.card)) continue;
    acc.bonusAttacks[h.id] = (acc.bonusAttacks[h.id] ?? 0) + 1;
    acc.pinnedTargets[h.id] = targetId;
  }
}

/** A Hero's pinned target, when its next attack must go there (Moonrise). */
export function pinnedTarget(s: GameState, attackerId: CardId): CardId | null {
  return (s.attacksMade[attackerId] ?? 0) >= 1 ? (s.pinnedTargets[attackerId] ?? null) : null;
}

/** Scavenge The Dead: at the end of `side`'s turn, draw 1 per enemy Hero
 *  eliminated/destroyed this turn, up to 2. */
export function scavengeDraws(s: GameState, side: Side): { heroId: CardId; n: number } | null {
  const ogre = sideHeroes(s, side).find((h) => RULE.scavenge(h.card));
  const deck = side === 'player' ? s.deck : s.opponentDeck;
  const n = Math.min(2, s.enemyDownThisTurn, deck.length);
  return ogre && n > 0 ? { heroId: ogre.id, n } : null;
}

/** Enemy Heroes (from the active side's view) that just left the field for
 *  their GY between `prev` and `s`. */
export function enemyHeroesDowned(prev: GameState, s: GameState): number {
  const enemy = enemyOf(s.activePlayer);
  const [gy, prevGy, field] =
    enemy === 'player'
      ? [s.graveyard, prev.graveyard, Object.values(prev.board)]
      : [s.opponentGraveyard, prev.opponentGraveyard, Object.values(prev.opponentBoard)];
  if (gy === prevGy) return 0;
  const before = new Set(prevGy);
  const onField = new Set(field);
  return gy.filter((id) => !before.has(id) && onField.has(id) && cardOf(s, enemy, id)?.type === 'A').length;
}

/** Wingman: Equipment that just reached `side`'s GY for the first time. */
export function wingmanReturns(prev: GameState, s: GameState, side: Side): CardId[] {
  const [gy, prevGy] = side === 'player' ? [s.graveyard, prev.graveyard] : [s.opponentGraveyard, prev.opponentGraveyard];
  if (gy === prevGy) return [];
  const before = new Set(prevGy);
  return gy.filter((id) => !before.has(id) && !s.wingmanUsed[id] && RULE.returnsFromGy(cardOf(s, side, id)));
}

export const unnervingTag = (turn: number) => `Unnerving Survival#${turn}`;

/** Unnerving Survival: a Hero of `side` that just went from its Hand or Replen
 *  to the GY and may Normal Set itself (once per turn). */
export function unnervingCandidate(prev: GameState, s: GameState, side: Side): CardId | null {
  const [gy, prevGy, hand, replen] =
    side === 'player'
      ? [s.graveyard, prev.graveyard, prev.hand, prev.replen]
      : [s.opponentGraveyard, prev.opponentGraveyard, prev.opponentHand, prev.opponentReplen];
  if (gy === prevGy) return null;
  const before = new Set(prevGy);
  const fromPile = new Set([...hand, ...replen]);
  const id = gy.find((x) => !before.has(x) && fromPile.has(x) && RULE.unnervingSurvival(cardOf(s, side, x)));
  return id && !used(s, id, unnervingTag(s.turn)) ? id : null;
}

/** Can `side` Normal Set `id` from its GY right now (free slot, no same-name
 *  Hero already there)? Returns the slot. */
export function unnervingSlot(s: GameState, side: Side, id: CardId): SlotId | OppSlotId | null {
  const gy = side === 'player' ? s.graveyard : s.opponentGraveyard;
  if (!gy.includes(id)) return null;
  const name = cardOf(s, side, id)?.name;
  if (sideHeroes(s, side).some((h) => h.card.name === name)) return null;
  const slots = side === 'player' ? (['A1', 'A2', 'A3', 'A4'] as SlotId[]) : (['O1', 'O2', 'O3', 'O4'] as OppSlotId[]);
  const board = (side === 'player' ? s.board : s.opponentBoard) as Record<string, CardId | null>;
  return slots.find((x) => !board[x]) ?? null;
}

/** Disruptive Precision: may the Hero in `src` strike the Weapon equipped to
 *  the `defSlot` enemy Hero this turn? */
export function canStrikeWeaponFor(s: GameState, side: Side, src: SlotId | OppSlotId, defSlot: SlotId | OppSlotId): boolean {
  const atkBoard = (side === 'player' ? s.board : s.opponentBoard) as Record<string, CardId | null>;
  const id = atkBoard[src];
  if (!id || !RULE.disruptivePrecision(cardOf(s, side, id))) return false;
  if (used(s, id, 'Disruptive Precision')) return false;
  const enemy = enemyOf(side);
  const col = defSlot[defSlot.length - 1];
  const wId = enemy === 'player' ? s.board[`C${col}` as SlotId] : s.opponentCBoard[`OC${col}` as OppCSlotId];
  return cardOf(s, enemy, wId)?.subType === 'Weapon';
}

/** CPU Disruptive Precision: on Normal/Hard, strike the planned target's
 *  Weapon instead when this hit can't eliminate the Hero anyway. */
export function cpuPrefersWeaponStrike(
  s: GameState,
  src: OppSlotId,
  target: SlotId,
  dmg: number,
  targetHp: number,
  difficulty: Difficulty,
): boolean {
  if (difficulty === 'easy' || !canStrikeWeaponFor(s, 'opponent', src, target)) return false;
  return dmg < targetHp;
}
