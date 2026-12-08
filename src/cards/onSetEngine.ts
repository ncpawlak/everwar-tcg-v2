/**
 * Shared On-Set (and used-as-material) trigger resolution. Like the spell
 * engine, every function takes the `side` that owns the Hero, so the player's
 * and the CPU's Heroes resolve through the same code; the store only decides
 * who makes the picks and how draws are animated.
 */

import type { CardId, Difficulty, GameState } from '../state/types';
import type { AbilityIR, SetKind } from '../abilities/abilityIR';
import { parseAbilities } from '../abilities/parseAbility';
import { dominationVictims, onSetAbilities, type OnSetHit } from '../abilities/onSet';
import { equipValue } from '../ai/values';
import { nextDrawValue } from '../ai/chainAI';
import { Draft, cardsOf, equipAt, heroSlotsOf, heroesOf, otherSide, pileOf, type Side } from './sideView';

export interface OnSetResult {
  patch: Partial<GameState>;
  /** False when the effect had nothing to do (no showcase). */
  applied: boolean;
  /** Cards to draw for `side` (the store animates the draws). */
  draw?: number;
  /** Notice text, e.g. "No applicable cards available". */
  notice?: string;
  /** Short past-tense summary for the other side's log ("X sent to Replen"). */
  log?: string;
}

/** The Hero's On-Set abilities that fire for this Set kind. */
export const onSetTriggers = (s: GameState, side: Side, cardId: CardId, kind: SetKind): OnSetHit[] =>
  onSetAbilities(cardsOf(s, side)[cardId], kind);

/** True when the On-Set effect needs a card pick. */
export function onSetNeedsPick(ir: AbilityIR): boolean {
  return (
    ir.effect.kind === 'opponentEquipmentToReplen' ||
    ir.effect.kind === 'peekDeckTop' ||
    (ir.effect.kind === 'recoverFromGraveyard' && ir.effect.to === 'hand')
  );
}

/** Forward Intel: the top `count` cards of `side`'s Deck, next draw first. */
export const deckTopCards = (s: GameState, side: Side, count: number): CardId[] => pileOf(s, side, 'deck').slice(-count).reverse();

/** Put `order` (next draw first) back on top of `side`'s Deck. */
export function reorderDeckTop(s: GameState, side: Side, order: CardId[]): OnSetResult {
  const deck = pileOf(s, side, 'deck');
  if (!order.length || !order.every((id) => deck.includes(id))) return { patch: {}, applied: false };
  const d = new Draft(s);
  d.setPile(side, 'deck', [...deck.filter((id) => !order.includes(id)), ...[...order].reverse()]);
  return { patch: d.patch, applied: true, log: `reordered the top ${order.length} cards of the Deck` };
}

/** Legal picks for a pick-based On-Set effect owned by `side`. */
export function onSetOptions(s: GameState, side: Side, ir: AbilityIR): CardId[] {
  const e = ir.effect;
  if (e.kind === 'opponentEquipmentToReplen') {
    const foe = otherSide(side);
    return heroSlotsOf(foe).flatMap((slot) => {
      const id = equipAt(s, foe, slot);
      return id ? [id] : [];
    });
  }
  if (e.kind === 'recoverFromGraveyard' && e.to === 'hand') {
    const cards = cardsOf(s, side);
    return pileOf(s, side, 'graveyard').filter((id) => cards[id]?.type === e.cardType);
  }
  if (e.kind === 'peekDeckTop') {
    const top = deckTopCards(s, side, e.count);
    return top.length > 1 ? top : [];
  }
  return [];
}

/** Resolve a pick-based On-Set effect with `pick`. */
export function applyOnSetPick(s: GameState, side: Side, ir: AbilityIR, pick: CardId): OnSetResult {
  const d = new Draft(s);
  const e = ir.effect;
  if (e.kind === 'opponentEquipmentToReplen') {
    const foe = otherSide(side);
    const slot = heroSlotsOf(foe).find((sl) => equipAt(s, foe, sl) === pick);
    if (!slot) return { patch: {}, applied: false };
    d.setEquip(foe, slot, null);
    d.setPile(foe, 'replen', [...pileOf(d.s, foe, 'replen'), pick]);
    return { patch: d.patch, applied: true, log: `${cardsOf(s, foe)[pick]?.name} sent to Replen` };
  }
  if (e.kind === 'recoverFromGraveyard') {
    if (!pileOf(s, side, 'graveyard').includes(pick)) return { patch: {}, applied: false };
    d.move(side, 'graveyard', 'hand', [pick]);
    return { patch: d.patch, applied: true };
  }
  if (e.kind === 'peekDeckTop') {
    // One pick: that card goes on top; the rest keep their order beneath it.
    const top = deckTopCards(s, side, e.count);
    if (!top.includes(pick)) return { patch: {}, applied: false };
    return reorderDeckTop(s, side, [pick, ...top.filter((id) => id !== pick)]);
  }
  return { patch: {}, applied: false };
}

/**
 * Resolve an automatic On-Set effect of the Hero in `slot`. `materials` is
 * the number of Heroes used to Set it (Domination's "up to" cap).
 */
export function applyOnSetAuto(
  s: GameState,
  side: Side,
  slot: string,
  ir: AbilityIR,
  materials: number,
  rand: () => number = Math.random,
): OnSetResult {
  const none: OnSetResult = { patch: {}, applied: false };
  const d = new Draft(s);
  const foe = otherSide(side);
  const e = ir.effect;
  switch (e.kind) {
    case 'draw':
      return pileOf(s, side, 'deck').length ? { patch: {}, applied: true, draw: e.count } : none;
    case 'opponentHandToReplen': {
      const hand = [...pileOf(s, foe, 'hand')];
      const sent: CardId[] = [];
      for (let i = 0; i < e.count && hand.length; i++) sent.push(hand.splice(Math.floor(rand() * hand.length), 1)[0]);
      if (!sent.length) return none;
      d.move(foe, 'hand', 'replen', sent);
      const names = sent.map((id) => cardsOf(s, foe)[id]?.name).join(', ');
      return { patch: d.patch, applied: true, log: `${names} sent to Replen` };
    }
    case 'equipFromDeck': {
      if (equipAt(s, side, slot)) return none;
      const deck = pileOf(s, side, 'deck');
      const cards = cardsOf(s, side);
      let idx = -1;
      for (let i = deck.length - 1; i >= 0; i--) {
        const c = cards[deck[i]];
        if (c?.type === 'C' && c.subType === e.subType) {
          idx = i;
          break;
        }
      }
      if (idx < 0) return { ...none, notice: 'No applicable cards available' };
      const eqId = deck[idx];
      const rest = deck.filter((_, i) => i !== idx);
      d.setPile(side, 'deck', rest);
      d.setEquip(side, slot, eqId);
      if (e.disturb && rest.length) d.move(side, 'deck', 'replen', [rest[rest.length - 1]]);
      return { patch: d.patch, applied: true, log: `equipped ${cards[eqId]?.name}` };
    }
    case 'destroyEnemyNormalHeroes': {
      const enemies = heroesOf(s, foe).map((h) => ({ slot: h.slot, card: h.card, hp: s.currentHp[h.id] ?? h.card.hp ?? 0 }));
      const victims = dominationVictims(enemies, e.upToMaterials ? materials : Infinity);
      if (!victims.length) return none;
      for (const v of victims) d.removeHero(foe, v, true);
      return {
        patch: d.patch,
        applied: true,
        log: `${victims.length} Normal Hero${victims.length === 1 ? '' : 'es'} destroyed`,
      };
    }
    default:
      return none;
  }
}

/** Would this automatic On-Set effect do anything right now? */
export const onSetAutoUsable = (s: GameState, side: Side, slot: string, ir: AbilityIR, materials: number) =>
  applyOnSetAuto(s, side, slot, ir, materials, () => 0).applied;

/** The CPU's pick for a pick-based On-Set effect (Easy picks at random). */
export function cpuOnSetPick(s: GameState, side: Side, ir: AbilityIR, options: CardId[], difficulty: Difficulty, rand = Math.random): CardId {
  if (difficulty === 'easy') return options[Math.floor(rand() * options.length)];
  if (ir.effect.kind === 'opponentEquipmentToReplen') {
    const cards = cardsOf(s, otherSide(side));
    return options.reduce((a, b) => (equipValue(cards[b]) > equipValue(cards[a]) ? b : a));
  }
  if (ir.effect.kind === 'peekDeckTop') {
    const cards = cardsOf(s, side);
    // Forward Intel: the card the CPU needs next goes on top.
    const v = new Map(options.map((id) => [id, nextDrawValue(s, side, cards[id])]));
    return options.reduce((a, b) => (v.get(b)! > v.get(a)! ? b : a));
  }
  return options[0];
}

/** A used-as-material trigger (Shadow Hack) that fires for this Set. */
export interface MaterialHit {
  cardId: CardId;
  abilityIndex: number;
  ir: AbilityIR;
}

/**
 * Materials of `side` whose "When this Hero is used as material to <kind> Set a
 * "<family>" Hero" ability fires for the Set of `setCardId`. Only materials
 * still in the pile they were sent to count.
 */
export function materialTriggers(s: GameState, side: Side, setCardId: CardId, kind: SetKind, materials: readonly CardId[]): MaterialHit[] {
  const cards = cardsOf(s, side);
  const setCard = cards[setCardId];
  if (!setCard) return [];
  const pile = pileOf(s, side, kind === 'commit' ? 'graveyard' : 'replen');
  return materials.flatMap((m) => {
    if (!pile.includes(m)) return [];
    return parseAbilities(cards[m]?.abilities)
      .map((ir, abilityIndex) => ({ cardId: m, abilityIndex, ir }))
      .filter(({ ir }) =>
        ir.trigger === 'usedAsMaterial' &&
        (ir.setKinds ?? []).includes(kind) &&
        (!ir.materialFor?.family || setCard.name.includes(ir.materialFor.family)) &&
        materialTriggerUsable(s, side, m, ir),
      );
  });
}

function materialTriggerUsable(s: GameState, side: Side, cardId: CardId, ir: AbilityIR): boolean {
  if (ir.effect.kind !== 'opponentDeckTopToReplen') return false;
  return pileOf(s, otherSide(side), 'deck').length > 0 && !pileOf(s, side, 'graveyard').includes(cardId);
}

/** Resolve a used-as-material trigger: send the material to the GY (if the
 *  ability says so), then the top card(s) of the opponent's Deck to Replen. */
export function applyMaterialTrigger(s: GameState, side: Side, hit: MaterialHit): OnSetResult {
  const e = hit.ir.effect;
  if (e.kind !== 'opponentDeckTopToReplen') return { patch: {}, applied: false };
  const d = new Draft(s);
  const foe = otherSide(side);
  if (hit.ir.selfToGraveyard) {
    const from = pileOf(s, side, 'replen').includes(hit.cardId) ? 'replen' : 'hand';
    d.move(side, from, 'graveyard', [hit.cardId]);
  }
  const deck = pileOf(d.s, foe, 'deck');
  const top = deck.slice(-e.count).reverse();
  if (!top.length) return { patch: d.patch, applied: true };
  d.move(foe, 'deck', 'replen', top);
  return { patch: d.patch, applied: true, log: `top card${top.length === 1 ? ' was' : 's were'} sent to Replen` };
}
