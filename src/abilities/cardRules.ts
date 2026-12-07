/**
 * One-off card rules the generic grammar doesn't model. Each predicate spots a
 * specific printed ability on a Hero or Equipment; the store and combat seams
 * enforce them. Keeping the text checks here means a reworded card breaks in one
 * place.
 */

import type { Card, CardId, GameState, OppCSlotId, OppSlotId, SlotId } from '../state/types';
import { parseAbilities } from './parseAbility';
import { matchesSelector } from './auras';
import type { AbilityIR } from './abilityIR';
import { matchesDeckSelector, parseSpell, spellUsable, type SpellContext } from './spells';

const has = (card: Card | undefined, re: RegExp) => !!card?.abilities?.some((a) => re.test(a));

export const RULE = {
  weaponRequired: (c?: Card) => has(c, /cannot attack unless this Hero is equipped with a Weapon/i),
  echoLead: (c?: Card) => has(c, /^Echo Lead:/i),
  whiteout: (c?: Card) => has(c, /^Whiteout:/i),
  disruptivePrecision: (c?: Card) => has(c, /^Disruptive Precision:/i),
  pinkMist: (c?: Card) => has(c, /^Pink Mist:/i),
  makeAnExample: (c?: Card) => has(c, /^Make An Example:/i),
  scavenge: (c?: Card) => has(c, /^Scavenge The Dead:/i),
  unnervingSurvival: (c?: Card) => has(c, /^Unnerving Survival:/i),
  overpower: (c?: Card) => has(c, /^Overpower:/i),
  moonrise: (c?: Card) => has(c, /^Moonrise Ambush:/i),
  shadowHack: (c?: Card) => has(c, /^Shadow Hack:/i),
  /** Equipment: a Successful Hit makes its bearer untargetable next turn (Whisper). */
  hitStealth: (e?: Card) => has(e, /lands a Successful Hit, this Hero cannot be targeted/i),
  /** Equipment: eliminating an enemy makes the opponent discard (Anvil). */
  eliminateDiscard: (e?: Card) => has(e, /eliminates an enemy Hero, your opponent discards 1 random card/i),
  /** Equipment: the first trip to the GY returns it to the Hand (Wingman). */
  returnsFromGy: (e?: Card) => has(e, /first time this Weapon is sent to the GY, return it to your Hand/i),
};

type Side = 'player' | 'opponent';

/** A side's on-field Heroes with their slots. */
export function sideHeroes(s: GameState, side: Side): { slot: SlotId | OppSlotId; id: CardId; card: Card }[] {
  const out: { slot: SlotId | OppSlotId; id: CardId; card: Card }[] = [];
  if (side === 'player') {
    for (const slot of ['A1', 'A2', 'A3', 'A4'] as SlotId[]) {
      const id = s.board[slot];
      if (id && s.cardsById[id]) out.push({ slot, id, card: s.cardsById[id] });
    }
  } else {
    for (const slot of ['O1', 'O2', 'O3', 'O4'] as OppSlotId[]) {
      const id = s.opponentBoard[slot];
      if (id && s.opponentCards[id]) out.push({ slot, id, card: s.opponentCards[id] });
    }
  }
  return out;
}

function equipOf(s: GameState, side: Side, slot: SlotId | OppSlotId): Card | undefined {
  const col = slot[slot.length - 1];
  const id = side === 'player' ? s.board[`C${col}` as SlotId] : s.opponentCBoard[`OC${col}` as OppCSlotId];
  return id ? (side === 'player' ? s.cardsById[id] : s.opponentCards[id]) : undefined;
}

const controlsOtherFamily = (s: GameState, side: Side, selfId: CardId, family: string) =>
  sideHeroes(s, side).some((h) => h.id !== selfId && h.card.name.includes(family));

/** Passive "While …" conditions for the controller's field (controls / equipped). */
function passiveHolds(ir: AbilityIR, s: GameState, side: Side, selfId: CardId, slot: SlotId | OppSlotId): boolean {
  return (ir.conditions ?? []).every((c) => {
    if (c.kind === 'controls') {
      return sideHeroes(s, side).some((h) => matchesSelector(h.card, c.selector, 'ally', selfId));
    }
    if (c.kind === 'equipped') {
      const eq = equipOf(s, side, slot);
      if (!eq || eq.subType !== c.subType) return false;
      if (c.weaponClasses && !c.weaponClasses.includes(eq.weaponClass ?? '')) return false;
      return !c.family || eq.name.includes(c.family);
    }
    return true;
  });
}

/** Attacks this Hero may make this turn: 1, +1 for Echo Lead (with another
 *  "Echo" Hero), plus any granted bonus attacks. */
export function maxAttacks(s: GameState, side: Side, slot: SlotId | OppSlotId): number {
  const h = sideHeroes(s, side).find((x) => x.slot === slot);
  if (!h) return 0;
  const echo = RULE.echoLead(h.card) && controlsOtherFamily(s, side, h.id, 'Echo') ? 1 : 0;
  return 1 + echo + (s.bonusAttacks?.[h.id] ?? 0);
}

/** Echo Lead: the second attack has -20 ACC while not equipped with a Weapon. */
export function echoLeadPenalty(s: GameState, side: Side, slot: SlotId | OppSlotId, attackNumber: number): number {
  const h = sideHeroes(s, side).find((x) => x.slot === slot);
  if (!h || !RULE.echoLead(h.card) || attackNumber < 2) return 0;
  return equipOf(s, side, slot)?.subType === 'Weapon' ? 0 : -20;
}

/** Can the Hero in `slot` be targeted for attacks right now? Checks the
 *  turn-stamped stealth flags and passive "cannot be targeted" auras (Ballistic
 *  Soak) of its own side. */
export function isTargetable(s: GameState, side: Side, slot: SlotId | OppSlotId): boolean {
  const heroes = sideHeroes(s, side);
  const h = heroes.find((x) => x.slot === slot);
  if (!h) return false;
  if (s.untargetableTurn?.[h.id] === s.turn) return false;
  for (const src of heroes) {
    for (const ir of parseAbilities(src.card.abilities)) {
      if (ir.trigger !== 'passive' || ir.effect.kind !== 'untargetable') continue;
      if (!passiveHolds(ir, s, side, src.id, src.slot)) continue;
      if (matchesSelector(h.card, ir.effect.target, 'ally', src.id)) return false;
    }
  }
  return true;
}

/** Heroes on `side` that enemy attacks must target, if able: passive
 *  "only target this Hero" auras (Polar Presence) plus turn-stamped forces
 *  (Iron Wall, Armored Aggro). Only targetable Heroes count. */
export function forcedTargetSlots(s: GameState, side: Side): (SlotId | OppSlotId)[] {
  const out: (SlotId | OppSlotId)[] = [];
  for (const h of sideHeroes(s, side)) {
    if (!isTargetable(s, side, h.slot)) continue;
    const stamped =
      side === 'player'
        ? s.forcedTarget === h.id
        : s.oppForcedTarget?.cardId === h.id && s.oppForcedTarget.turn === s.turn;
    const passive = parseAbilities(h.card.abilities).some(
      (ir) => ir.trigger === 'passive' && ir.effect.kind === 'forceTarget' && passiveHolds(ir, s, side, h.id, h.slot),
    );
    if (stamped || passive) out.push(h.slot);
  }
  return out;
}

/** Legal attack targets on `defSide`: targetable Heroes, narrowed to forced
 *  ones when any exist. */
export function legalTargets(s: GameState, defSide: Side): (SlotId | OppSlotId)[] {
  const forced = forcedTargetSlots(s, defSide);
  if (forced.length) return forced;
  return sideHeroes(s, defSide)
    .filter((h) => isTargetable(s, defSide, h.slot))
    .map((h) => h.slot);
}

/** Restrictions the CPU's field places on the player's Ability Cards
 *  (Disconnected Comms, Comm Jam). Returns a reason when `card` can't be played. */
export function abilityCardBlocked(s: GameState, card: Card): string | null {
  for (const h of sideHeroes(s, 'opponent')) {
    for (const ir of parseAbilities(h.card.abilities)) {
      if (ir.trigger !== 'passive' || ir.effect.kind !== 'opponentRestriction') continue;
      if (ir.effect.restriction === 'noContinuousAbilityCards' && card.continuous) {
        return `${ir.name}: you can't activate Continuous Ability Cards`;
      }
      if (ir.effect.restriction === 'abilityCardsPerTurn' && (s.abilityCardsPlayed ?? 0) >= (ir.effect.max ?? 1)) {
        return `${ir.name}: only ${ir.effect.max ?? 1} Ability Card per turn`;
      }
    }
  }
  return null;
}

/** The spell-usability view of one side's state (`spellId` is left out of the Hand). */
export function spellContext(s: GameState, side: Side, spellId: CardId): SpellContext {
  if (side === 'player') {
    return {
      deck: s.deck,
      hand: s.hand.filter((id) => id !== spellId),
      lookup: s.cardsById,
      unequippedAllies: (['A1', 'A2', 'A3', 'A4'] as SlotId[]).flatMap((a) => {
        const id = s.board[a];
        return id && !s.board[`C${a[1]}` as SlotId] && s.cardsById[id] ? [s.cardsById[id]] : [];
      }),
      lostLastTurn: (sel) =>
        (s.playerHeroLosses ?? []).some((l) => l.turn === s.turn - 1 && matchesDeckSelector(s.cardsById[l.cardId], sel)),
    };
  }
  return {
    deck: s.opponentDeck,
    hand: s.opponentHand.filter((id) => id !== spellId),
    lookup: s.opponentCards,
    unequippedAllies: (['O1', 'O2', 'O3', 'O4'] as OppSlotId[]).flatMap((o) => {
      const id = s.opponentBoard[o];
      return id && !s.opponentCBoard[`OC${o[1]}` as OppCSlotId] && s.opponentCards[id] ? [s.opponentCards[id]] : [];
    }),
    lostLastTurn: (sel) =>
      s.opponentGraveyard.some(
        (id) => (s.oppGySentTurn ?? {})[id] === s.turn - 1 && matchesDeckSelector(s.opponentCards[id], sel),
      ),
  };
}

/** Why `side` can't play Ability Card `card` now because it would do nothing
 *  (no legal target, unpayable cost, failed condition), or null. Cards whose
 *  text isn't a parsed spell are never blocked here. */
export function abilityCardUnusable(s: GameState, card: Card, side: Side = 'player'): string | null {
  if (card.type !== 'B') return null;
  const ir = parseSpell(card.effect);
  if (!ir || spellUsable(ir, spellContext(s, side, card.id))) return null;
  return `${card.name}: no applicable cards — it can't be played now`;
}

/** The phase a card is played in: Battle-timed Ability Cards in your Battle
 *  phase, everything else (Heroes, Equipment, Main/Cont. Ability Cards) in Main. */
export function playWindow(card: Card): 'main' | 'battle' {
  return card.type === 'B' && (card.timing ?? '').toLowerCase() === 'battle' ? 'battle' : 'main';
}

/** True when it's the player's turn and `card`'s play window is the current phase. */
export function playerCanPlayNow(s: GameState, card: Card): boolean {
  return s.activePlayer === 'player' && s.phase === playWindow(card);
}

/** Why `card` can't be played in the current phase. */
export function wrongWindowNotice(card: Card): string {
  return playWindow(card) === 'battle'
    ? `${card.name} is a Battle card — play it during your Battle phase`
    : `${card.name} can only be played during your Main phase`;
}

/** Every reason the player can't play Ability Card `card` right now, or null. */
export function playerAbilityCardBlocked(s: GameState, card: Card): string | null {
  return abilityCardBlocked(s, card) ?? abilityCardUnusable(s, card, 'player');
}
