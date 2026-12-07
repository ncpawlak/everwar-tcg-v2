/**
 * Shared activated-ability engine. Every "Once per turn, you can …" Hero ability
 * resolves here for whichever side controls the Hero, so the player and the CPU
 * run the same rules: the same costs, targets, feasibility checks and effects.
 * The store only supplies the picks (the player through the selection modal,
 * the CPU through `activationAI`) and performs any Hero placement.
 */

import type { CardId, GameState, OppSlotId, SlotId } from '../state/types';
import type { AbilityIR } from '../abilities/abilityIR';
import { matchesSelector } from '../abilities/auras';
import { topSpecialOfFamily } from '../abilities/counters';
import { effectiveStats, opponentEffectiveStats } from '../state/combatStats';
import { Draft, cardsOf, heroSlotsOf, heroesOf, otherSide, pileOf, slotOfHero, heroAt, type Side } from './sideView';

/** Effects the runtime applies. Others stay inert, so a cost is never paid
 *  for nothing. */
const ENFORCED_EFFECTS = new Set([
  'selfStatBuff',
  'targetStatBuff',
  'healTarget',
  'recoverFromGraveyard',
  'enemyStatDebuff',
  'forceTarget',
  'armorBarsLock',
  'extraAttacks',
  'setFromDeck',
  'revealSetFromDeck',
  'markEnemy',
]);
const ENFORCED_COSTS = new Set([
  'sendHandToReplen',
  'discardHand',
  'sendReplenToGraveyard',
  'discardDeckTop',
  'destroyOtherAlly',
  'destroySelf',
  'sendAllyToReplen',
]);

/** True when the engine can fully resolve this activated ability. */
export function isEnforcedActivated(ir: AbilityIR): boolean {
  if (ir.trigger !== 'activated') return false;
  if (!ENFORCED_EFFECTS.has(ir.effect.kind)) return false;
  return !ir.cost || ENFORCED_COSTS.has(ir.cost.kind);
}

/** Where a cost's cards come from and how many to pick. `zone: 'field'` picks
 *  allied Heroes. Null when the cost needs no pick (none, Deck top, this Hero). */
export interface CostPick {
  zone: 'hand' | 'replen' | 'field';
  min: number;
  max: number;
}

export function costPick(ir: AbilityIR): CostPick | null {
  const c = ir.cost;
  switch (c?.kind) {
    case 'sendHandToReplen':
      return { zone: 'hand', min: c.count, max: c.count };
    case 'discardHand':
      return { zone: 'hand', min: c.upTo ? 1 : c.count, max: c.count };
    case 'sendReplenToGraveyard':
      return { zone: 'replen', min: c.count, max: c.count };
    case 'destroyOtherAlly':
    case 'sendAllyToReplen':
      return { zone: 'field', min: 1, max: 1 };
    default:
      return null;
  }
}

/** Cards that can pay the cost. The source Hero is never its own material. */
export function costOptions(s: GameState, side: Side, sourceId: CardId, ir: AbilityIR): CardId[] {
  const c = ir.cost;
  const pick = costPick(ir);
  if (!c || !pick) return [];
  if (pick.zone === 'field') {
    return heroesOf(s, side)
      .filter((h) => h.id !== sourceId && (c.kind !== 'sendAllyToReplen' || matchesSelector(h.card, c.target, 'ally', sourceId)))
      .map((h) => h.id);
  }
  return pileOf(s, side, pick.zone).filter((id) => id !== sourceId);
}

/** True when the cost can be paid right now. */
export function costPayable(s: GameState, side: Side, sourceId: CardId, ir: AbilityIR): boolean {
  const c = ir.cost;
  if (!c) return true;
  if (c.kind === 'discardDeckTop') return pileOf(s, side, 'deck').length >= c.count;
  if (c.kind === 'destroySelf') return !!slotOfHero(s, side, sourceId);
  const pick = costPick(ir);
  return !!pick && costOptions(s, side, sourceId, ir).length >= pick.min;
}

/** True when the effect needs a target pick (Hero, GY card or revealed card). */
export function needsTarget(ir: AbilityIR): boolean {
  const k = ir.effect.kind;
  return (
    k === 'targetStatBuff' || k === 'healTarget' || k === 'recoverFromGraveyard' || k === 'enemyStatDebuff' || k === 'revealSetFromDeck' ||
    k === 'markEnemy'
  );
}

/** Holo-Target marks live in `turnTags` as `holo:<side>:<enemyId>:<amount>`. */
const HOLO = 'holo:';

/** ACC `attackerSide`'s Heroes gain when attacking `defenderId` (Holo-Target mark). */
export function holoMarkAcc(s: GameState, attackerSide: Side, defenderId: CardId): number {
  const prefix = `${HOLO}${attackerSide}:${defenderId}:`;
  let acc = 0;
  for (const [k, turn] of Object.entries(s.turnTags ?? {})) {
    if (turn === s.turn && k.startsWith(prefix)) acc += Number(k.slice(prefix.length)) || 0;
  }
  return acc;
}

/** How many targets may be picked (Heavy Suppression: up to 2). */
export function maxTargets(ir: AbilityIR): number {
  return ir.effect.kind === 'enemyStatDebuff' ? ir.effect.maxTargets : 1;
}

/** Does the top-N reveal (Dictate Call-In) hold a card it can Set? */
function revealHits(s: GameState, side: Side, ir: AbilityIR): CardId[] {
  const e = ir.effect;
  if (e.kind !== 'revealSetFromDeck') return [];
  const cards = cardsOf(s, side);
  const deck = pileOf(s, side, 'deck');
  return deck.slice(Math.max(0, deck.length - e.count)).filter((id) => {
    const c = cards[id];
    return (
      c?.type === 'A' && (c.level ?? 1) <= 2 && matchesSelector(c, { ...e.target, excludeSelf: false }, 'ally', '') && !uniqueClash(s, side, id)
    );
  });
}

/** Legal targets (card ids) for a targeting effect. */
export function targetOptions(s: GameState, side: Side, sourceId: CardId, ir: AbilityIR): CardId[] {
  const e = ir.effect;
  switch (e.kind) {
    case 'targetStatBuff':
    case 'healTarget':
      return heroesOf(s, side).filter((h) => matchesSelector(h.card, e.target, 'ally', sourceId)).map((h) => h.id);
    case 'recoverFromGraveyard': {
      const cards = cardsOf(s, side);
      return pileOf(s, side, 'graveyard').filter((id) => cards[id]?.type === e.cardType);
    }
    case 'enemyStatDebuff':
    case 'markEnemy':
      return heroesOf(s, otherSide(side)).map((h) => h.id);
    case 'revealSetFromDeck':
      return revealHits(s, side, ir);
    default:
      return [];
  }
}

/** "While you control …" prefix (Sunrise Ambush needs Midnight Marksman). */
export function conditionsMet(s: GameState, side: Side, sourceId: CardId, ir: AbilityIR): boolean {
  return (ir.conditions ?? []).every((c) =>
    c.kind === 'controls' ? heroesOf(s, side).some((h) => matchesSelector(h.card, c.selector, 'ally', sourceId)) : false,
  );
}

/** A Unique Hero can't join a field that already has one of the same name.
 *  `ignore` is a Hero leaving as part of the same resolution. */
function uniqueClash(s: GameState, side: Side, id: CardId, ignore?: CardId): boolean {
  const c = cardsOf(s, side)[id];
  return !!c?.unique && heroesOf(s, side).some((h) => h.id !== ignore && h.card.name === c.name);
}

/** Index in the Deck of the Hero Continuation would Set, or -1. */
function continuationIndex(s: GameState, side: Side, sourceId: CardId, ir: AbilityIR): number {
  if (ir.effect.kind !== 'setFromDeck') return -1;
  const deck = pileOf(s, side, 'deck');
  const i = topSpecialOfFamily(deck, cardsOf(s, side), ir.effect.family);
  return i >= 0 && !uniqueClash(s, side, deck[i], sourceId) ? i : -1;
}

/** Was this once-per-turn ability already used this turn? */
export function abilityUsed(s: GameState, sourceId: CardId, ir: AbilityIR): boolean {
  return !!ir.oncePerTurn && (s.usedActivatedAbilities[sourceId] ?? []).includes(ir.name);
}

/** Effect-specific "would this do anything" checks beyond targets. */
function effectFeasible(s: GameState, side: Side, sourceId: CardId, ir: AbilityIR): boolean {
  const e = ir.effect;
  switch (e.kind) {
    case 'setFromDeck':
      return continuationIndex(s, side, sourceId, ir) >= 0;
    case 'revealSetFromDeck':
      return pileOf(s, side, 'deck').length > 0 && heroSlotsOf(side).some((sl) => !heroAt(s, side, sl));
    case 'selfStatBuff':
    case 'targetStatBuff':
    case 'enemyStatDebuff':
      return e.stat !== 'armor';
    case 'markEnemy':
      return e.stat === 'acc';
    default:
      return true;
  }
}

/** Can `side` activate this ability of Hero `sourceId` right now (ignoring
 *  whose turn / phase it is, which the caller gates)? */
export function activationUsable(s: GameState, side: Side, sourceId: CardId, ir: AbilityIR): boolean {
  if (!slotOfHero(s, side, sourceId)) return false;
  if (!isEnforcedActivated(ir) || abilityUsed(s, sourceId, ir)) return false;
  if (!conditionsMet(s, side, sourceId, ir) || !costPayable(s, side, sourceId, ir)) return false;
  if (!effectFeasible(s, side, sourceId, ir)) return false;
  // Dictate Call-In may reveal nothing to Set; it still mills, so no target gate.
  if (ir.effect.kind === 'revealSetFromDeck') return true;
  return !needsTarget(ir) || targetOptions(s, side, sourceId, ir).length > 0;
}

/** Live stats of a Hero for either side. */
function statsOf(s: GameState, side: Side, slot: string) {
  return side === 'player' ? effectiveStats(s, slot as SlotId) : opponentEffectiveStats(s, slot as OppSlotId);
}

export interface ActivationResult {
  patch: Partial<GameState>;
  applied: boolean;
  /** Short log ("discards 1 card", "Sets Killswitch"), for notices. */
  log?: string;
  /** A card glided between piles (the UI waits for it before the showcase). */
  movedCard: boolean;
  /** A Hero to Normal Set (already removed from its pile); the store places it. */
  setHero?: { cardId: CardId; slot: string };
}

type Stat = 'hp' | 'dmg' | 'acc';
const addTo = (map: GameState['activatedStatBuffs'], id: CardId, stat: Stat, amount: number) => ({
  ...map,
  [id]: { ...map[id], [stat]: (map[id]?.[stat] ?? 0) + amount },
});

/**
 * Pay the cost with `costIds` and apply the effect to `targetIds`. Marks the
 * ability used. Returns `applied: false` (and no patch) when the picks are not
 * legal any more.
 */
export function applyActivation(
  s: GameState,
  side: Side,
  sourceId: CardId,
  ir: AbilityIR,
  costIds: CardId[],
  targetIds: CardId[],
): ActivationResult {
  const fail: ActivationResult = { patch: {}, applied: false, movedCard: false };
  const srcSlot = slotOfHero(s, side, sourceId);
  if (!srcSlot || !activationUsable(s, side, sourceId, ir)) return fail;

  // Validate picks against the pre-cost state.
  const pick = costPick(ir);
  const costs = [...new Set(costIds)];
  if (pick) {
    const legal = costOptions(s, side, sourceId, ir);
    if (costs.length < pick.min || costs.length > pick.max || !costs.every((id) => legal.includes(id))) return fail;
  }
  const targets = [...new Set(targetIds)];
  if (needsTarget(ir)) {
    const legal = targetOptions(s, side, sourceId, ir);
    const optional = ir.effect.kind === 'revealSetFromDeck';
    if ((!optional && targets.length < 1) || targets.length > maxTargets(ir) || !targets.every((id) => legal.includes(id))) {
      return fail;
    }
  }

  const d = new Draft(s);
  let movedCard = false;
  let log: string | undefined;
  const c = ir.cost;
  switch (c?.kind) {
    case 'sendHandToReplen':
      d.move(side, 'hand', 'replen', costs);
      movedCard = true;
      break;
    case 'discardHand':
      d.move(side, 'hand', 'graveyard', costs);
      movedCard = true;
      log = `discards ${costs.length} card${costs.length === 1 ? '' : 's'}`;
      break;
    case 'sendReplenToGraveyard':
      d.move(side, 'replen', 'graveyard', costs);
      movedCard = true;
      break;
    case 'discardDeckTop': {
      const deck = pileOf(d.s, side, 'deck');
      d.move(side, 'deck', 'graveyard', deck.slice(deck.length - c.count));
      movedCard = true;
      break;
    }
    case 'destroyOtherAlly': {
      const slot = slotOfHero(d.s, side, costs[0]);
      if (slot) d.removeHero(side, slot, true);
      log = `destroys ${cardsOf(s, side)[costs[0]]?.name}`;
      break;
    }
    case 'sendAllyToReplen': {
      const slot = slotOfHero(d.s, side, costs[0]);
      if (slot) {
        d.removeHero(side, slot, false);
        // removeHero sends to the GY; this cost sends the Hero (and its Equipment) to Replen.
        const gy = pileOf(s, side, 'graveyard');
        const sent = pileOf(d.s, side, 'graveyard').slice(gy.length);
        d.move(side, 'graveyard', 'replen', sent);
      }
      log = `sends ${cardsOf(s, side)[costs[0]]?.name} to Replen`;
      break;
    }
    case 'destroySelf':
      d.removeHero(side, srcSlot, true);
      break;
    default:
      break;
  }

  const e = ir.effect;
  let setHero: ActivationResult['setHero'];
  const turnKey = side === 'player' ? 'turnStatBuffs' : 'oppTurnStatBuffs';
  switch (e.kind) {
    case 'selfStatBuff':
      if (e.stat === 'armor') break;
      if (ir.duration === 'endOfTurn') d.set({ [turnKey]: addTo(d.s[turnKey], sourceId, e.stat, e.amount) });
      else d.set({ activatedStatBuffs: addTo(d.s.activatedStatBuffs, sourceId, e.stat, e.amount) });
      break;
    case 'targetStatBuff':
      if (e.stat === 'armor') break;
      d.set({ activatedStatBuffs: addTo(d.s.activatedStatBuffs, targets[0], e.stat, e.amount) });
      break;
    case 'healTarget': {
      const slot = slotOfHero(d.s, side, targets[0]);
      if (!slot) break;
      const max = statsOf(d.s, side, slot).hp.value;
      const cur = d.s.currentHp[targets[0]] ?? max;
      d.set({ currentHp: { ...d.s.currentHp, [targets[0]]: Math.min(max, cur + e.amount) } });
      log = `restores ${Math.min(max, cur + e.amount) - cur} HP`;
      break;
    }
    case 'recoverFromGraveyard':
      if (!pileOf(d.s, side, 'graveyard').includes(targets[0])) break;
      d.move(side, 'graveyard', 'replen', [targets[0]]);
      movedCard = true;
      break;
    case 'enemyStatDebuff': {
      if (e.stat === 'armor') break;
      let map = d.s.enemyStatDebuffs;
      for (const id of targets) map = addTo(map, id, e.stat, e.amount);
      d.set({ enemyStatDebuffs: map });
      break;
    }
    case 'forceTarget':
      if (side === 'player') d.set({ forcedTarget: sourceId });
      else d.set({ oppForcedTarget: { cardId: sourceId, turn: s.turn + 1 } });
      break;
    case 'armorBarsLock':
      d.set({ armorLockTurn: { ...d.s.armorLockTurn, [sourceId]: s.turn + 1 } });
      break;
    case 'markEnemy':
      if (e.stat !== 'acc') break;
      d.set({ turnTags: { ...d.s.turnTags, [`${HOLO}${side}:${targets[0]}:${e.amount}`]: s.turn } });
      log = `marks ${cardsOf(s, otherSide(side))[targets[0]]?.name} (+${e.amount} ACC against it)`;
      break;
    case 'extraAttacks': {
      const n = e.count * (e.perCost ? costs.length : 1);
      d.set({ bonusAttacks: { ...d.s.bonusAttacks, [sourceId]: (d.s.bonusAttacks[sourceId] ?? 0) + n } });
      log = `${log ? `${log}: ` : ''}+${n} attack${n === 1 ? '' : 's'} this turn`;
      break;
    }
    case 'setFromDeck': {
      const i = continuationIndex(s, side, sourceId, ir);
      const deck = pileOf(d.s, side, 'deck');
      const heroId = deck[i];
      d.setPile(side, 'deck', deck.filter((_, k) => k !== i));
      setHero = { cardId: heroId, slot: srcSlot };
      disturb(d, side);
      log = `Sets ${cardsOf(s, side)[heroId]?.name}`;
      break;
    }
    case 'revealSetFromDeck': {
      const deck = pileOf(d.s, side, 'deck');
      const revealed = deck.slice(Math.max(0, deck.length - e.count));
      const keep = targets[0];
      const slot = heroSlotsOf(side).find((sl) => !heroAt(d.s, side, sl));
      d.setPile(side, 'deck', deck.slice(0, deck.length - revealed.length));
      d.setPile(side, 'replen', [...pileOf(d.s, side, 'replen'), ...revealed.filter((id) => !(keep && slot && id === keep))]);
      if (keep && slot) setHero = { cardId: keep, slot };
      movedCard = true;
      log = keep && slot ? `Sets ${cardsOf(s, side)[keep]?.name}` : 'finds nothing to Set';
      break;
    }
    default:
      break;
  }

  const used = d.s.usedActivatedAbilities[sourceId] ?? [];
  d.set({ usedActivatedAbilities: { ...d.s.usedActivatedAbilities, [sourceId]: used.includes(ir.name) ? used : [...used, ir.name] } });
  return { patch: d.patch, applied: true, log, movedCard, setHero };
}

/** Send the top card of `side`'s Deck to its Replen. */
function disturb(d: Draft, side: Side) {
  const deck = pileOf(d.s, side, 'deck');
  if (!deck.length) return;
  d.move(side, 'deck', 'replen', [deck[deck.length - 1]]);
}
