/**
 * Ability chaining for the CPU. Some cards pay off when they're sent somewhere
 * (Zero-Soldier re-Sets itself from the GY, Wingman bounces back to the Hand…),
 * so paying a cost with them is cheap or even a gain. Every CPU cost / fodder
 * choice ranks cards by `sendCost` instead of raw card value, which both picks
 * the chaining card as fodder and makes an outlet worth using to trigger it.
 *
 * New chain payoffs plug in as another `PAYOFFS` rule.
 */

import type { AbilityCost } from '../abilities/abilityIR';
import type { Card, CardId, GameState } from '../state/types';
import { RULE } from '../abilities/cardRules';
import { parseAbilities } from '../abilities/parseAbility';
import { unnervingTag } from '../cards/combatHooks';
import { cardsOf, heroesOf, heroSlotsOf, heroAt, type Side } from '../cards/sideView';
import { cardValue, heroValue } from './opponentAI';

export type SendFrom = 'hand' | 'field' | 'replen';
export type SendTo = 'graveyard' | 'replen';
export interface SendMove {
  from: SendFrom;
  to: SendTo;
}

/** Extra worth of a free Set on top of the Hero itself (it skips a Set's cost). */
const FREE_SET_BONUS = 25;
/** Rough worth of drawing one card. */
const DRAW_VALUE = 15;

/** Could `side` Normal Set `card` from its GY right now? */
function canReSet(s: GameState, side: Side, card: Card): boolean {
  if (heroesOf(s, side).some((h) => h.card.name === card.name)) return false;
  return heroSlotsOf(side).some((slot) => !heroAt(s, side, slot));
}

/** The CPU only uses optional chain triggers on Normal/Hard. */
const usesOptional = (s: GameState, side: Side) => side === 'player' || (s.difficulty ?? 'easy') !== 'easy';

type PayoffRule = (s: GameState, side: Side, id: CardId, card: Card, move: SendMove) => number;

const PAYOFFS: PayoffRule[] = [
  // Unnerving Survival: Hand/Replen → GY, once per turn, Normal Sets itself.
  (s, side, id, card, { from, to }) =>
    RULE.unnervingSurvival(card) &&
    to === 'graveyard' &&
    from !== 'field' &&
    usesOptional(s, side) &&
    !(s.usedActivatedAbilities[id] ?? []).includes(unnervingTag(s.turn)) &&
    canReSet(s, side, card)
      ? heroValue(card) + FREE_SET_BONUS
      : 0,
  // Unconfirmed Kill: first Hand → GY trip Normal Sets it.
  (s, side, id, card, { from, to }) =>
    RULE.unconfirmedKill(card) && to === 'graveyard' && from === 'hand' && !s.wingmanUsed[`uk:${id}`] && canReSet(s, side, card)
      ? heroValue(card) + FREE_SET_BONUS
      : 0,
  // Wingman: the first trip to the GY returns it to the Hand.
  (s, _side, id, card, { to }) => (RULE.returnsFromGy(card) && to === 'graveyard' && !s.wingmanUsed[id] ? cardValue(card) - 1 : 0),
  // "When this Hero is sent to the <pile>: draw N."
  (_s, _side, _id, card, { to }) =>
    parseAbilities(card.abilities ?? [])
      .filter((ir) => ir.trigger === 'onSentToPile' && ir.pile === to && ir.effect.kind === 'draw')
      .reduce((n, ir) => n + DRAW_VALUE * (ir.effect.kind === 'draw' ? ir.effect.count : 0), 0),
];

/** What `side` gets back from `id`'s own abilities when it makes `move`. */
export function sendPayoff(s: GameState, side: Side, id: CardId, move: SendMove): number {
  const card = cardsOf(s, side)[id];
  if (!card) return 0;
  return PAYOFFS.reduce((n, rule) => n + rule(s, side, id, card, move), 0);
}

/** Net cost of spending `id` on `move`: its value minus what chains off it.
 *  Negative means sending it is a gain. */
export function sendCost(s: GameState, side: Side, id: CardId, move: SendMove): number {
  return cardValue(cardsOf(s, side)[id]) - sendPayoff(s, side, id, move);
}

/** `ids` ordered best fodder first (lowest `sendCost`). */
export function byFodder(s: GameState, side: Side, ids: readonly CardId[], move: SendMove): CardId[] {
  const cost = new Map(ids.map((id) => [id, sendCost(s, side, id, move)]));
  return [...ids].sort((a, b) => cost.get(a)! - cost.get(b)!);
}

/** The CPU's best card to pay a "send 1 card from your Hand to <to>" cost. */
export function cheapestHandCard(
  s: GameState,
  exclude: CardId,
  to: SendTo,
  filter: (c: Card) => boolean = () => true,
): CardId | null {
  const pool = s.opponentHand.filter((id) => id !== exclude && !!s.opponentCards[id] && filter(s.opponentCards[id]));
  return byFodder(s, 'opponent', pool, { from: 'hand', to })[0] ?? null;
}

/** Where an activated ability's cost sends its cards. */
export function costMove(cost: AbilityCost | undefined): SendMove | null {
  switch (cost?.kind) {
    case 'sendHandToReplen':
      return { from: 'hand', to: 'replen' };
    case 'discardHand':
      return { from: 'hand', to: 'graveyard' };
    case 'sendReplenToGraveyard':
      return { from: 'replen', to: 'graveyard' };
    case 'sendAllyToReplen':
      return { from: 'field', to: 'replen' };
    case 'destroyOtherAlly':
      return { from: 'field', to: 'graveyard' };
    default:
      return null;
  }
}
