/**
 * CPU decisions for the shared spell engine: which option to pick at a spell's
 * choice step, and whether a spell is worth casting at all. Easy picks at
 * random (but never wastes a card); Normal/Hard pick by card value.
 */

import type { CardId, Difficulty, GameState, OppSlotId, SlotId } from '../state/types';
import { tutorPicks, type SpellIR, type SpellStep } from '../abilities/spells';
import { cardValue, equipValue, heroValue } from '../ai/opponentAI';
import { byFodder, sendCost } from '../ai/chainAI';
import { heroCanAttack } from '../state/combatStats';
import { cardsOf, equipAt, heroesOf, otherSide, pileOf, slotOfHero, type Side } from './sideView';
import {
  allyBuffOptions,
  handOptions,
  recoverOptions,
  sendOwnHeroOptions,
  standoffEnemies,
  standoffOwnOptions,
  teamBuffTargets,
  tutorSelector,
  type StepChoice,
} from './spellEngine';

const argBest = <T,>(xs: readonly T[], value: (x: T) => number): T => xs.reduce((a, b) => (value(b) > value(a) ? b : a));

/** Best Standoff trade for `side`: own Hero, enemy Hero, value gained. */
function bestStandoff(s: GameState, side: Side): { own: CardId; enemy: CardId; gain: number } | null {
  const own = cardsOf(s, side);
  const foe = cardsOf(s, otherSide(side));
  let best: { own: CardId; enemy: CardId; gain: number } | null = null;
  for (const o of standoffOwnOptions(s, side)) {
    for (const e of standoffEnemies(s, side, o)) {
      const gain = heroValue(foe[e]) - heroValue(own[o]);
      if (!best || gain > best.gain) best = { own: o, enemy: e, gain };
    }
  }
  return best;
}

/** The Hero a "send 1 Hero, then draw one of the same Allegiance" spell should
 *  send: prefer the Hand, then the field, cheapest first, whose Allegiance
 *  still has a Hero in the Deck. */
function bestSendOwnHero(s: GameState, side: Side, ir: SpellIR | undefined, options: CardId[]): CardId {
  const cards = cardsOf(s, side);
  const tutor = ir?.steps.find((st): st is Extract<SpellStep, { kind: 'tutor' }> => st.kind === 'tutor' && !!st.sameAllegianceAsSent);
  const hits = (id: CardId) => {
    if (!tutor) return true;
    const sel = tutorSelector(s, side, tutor, id);
    return !!sel && tutorPicks(pileOf(s, side, 'deck'), cards, sel, 1).length > 0;
  };
  const inHand = new Set(pileOf(s, side, 'hand'));
  const to = ir?.steps.find((st): st is Extract<SpellStep, { kind: 'sendOwnHero' }> => st.kind === 'sendOwnHero')?.to ?? 'graveyard';
  const cost = (id: CardId) => sendCost(s, side, id, { from: inHand.has(id) ? 'hand' : 'field', to });
  // A chaining Hero (net cost <= 0) is the best fodder wherever it sits.
  const rank = (id: CardId) => (hits(id) ? 0 : 2) + (inHand.has(id) || cost(id) <= 0 ? 0 : 1);
  return [...options].sort((a, b) => rank(a) - rank(b) || cost(a) - cost(b))[0];
}

/** The step that sends a card from the Hand, if the spell has one. */
const sendStep = (ir: SpellIR | undefined) =>
  ir?.steps.find((st): st is Extract<SpellStep, { kind: 'sendFromHand' }> => st.kind === 'sendFromHand');

/** The CPU's pick for an open spell choice. */
export function cpuSpellPick(
  s: GameState,
  side: Side,
  choice: StepChoice,
  difficulty: Difficulty,
  ir?: SpellIR,
): CardId | null {
  const { options } = choice;
  if (!options.length) return null;
  const own = cardsOf(s, side);
  const foe = cardsOf(s, otherSide(side));
  const pick = (value: (id: CardId) => number) =>
    difficulty === 'easy' ? options[Math.floor(Math.random() * options.length)] : argBest(options, value);
  switch (choice.kind) {
    case 'reveal':
      return pick((id) => cardValue(own[id]));
    case 'equipAlly':
    case 'revealHeroes':
    case 'recoverSentLastTurn':
      return pick((id) => heroValue(own[id]));
    case 'destroyEnemyEquip': {
      const enemy = otherSide(side);
      const bearer = (id: CardId) => heroesOf(s, enemy).find((h) => equipAt(s, enemy, h.slot) === id)?.card;
      return pick((id) => equipValue(foe[id]) + heroValue(bearer(id)));
    }
    case 'standoffOwn':
      return difficulty === 'easy' ? pick(() => 0) : bestStandoff(s, side)?.own ?? options[0];
    case 'standoffEnemy':
      return pick((id) => heroValue(foe[id]));
    case 'sendOwnHero':
      return bestSendOwnHero(s, side, ir, options);
    case 'sendFromHand':
      return byFodder(s, side, options, { from: 'hand', to: sendStep(ir)?.to ?? 'graveyard' })[0];
    case 'allyBuff':
      return pick((id) => (readyToAttack(s, side, id) ? 1000 : 0) + heroValue(own[id]));
  }
  return options[0];
}

/** Can `side`'s Hero `id` still attack this turn? */
function readyToAttack(s: GameState, side: Side, id: CardId): boolean {
  const slot = slotOfHero(s, side, id);
  return !!slot && heroCanAttack(s, side, slot as SlotId | OppSlotId);
}

/** Normal/Hard only cast a (usable) spell when it's actually worth it: every
 *  Deck search finds something, a Standoff trade isn't a loss, and Alliance of
 *  Zero gets back more than it gives up. */
export function cpuSpellWorthIt(s: GameState, side: Side, ir: SpellIR, spellId: CardId, difficulty: Difficulty): boolean {
  if (difficulty === 'easy') return true;
  const cards = cardsOf(s, side);
  const deck = pileOf(s, side, 'deck');
  for (const step of ir.steps) {
    if (step.kind === 'tutor') {
      const sel = step.sameAllegianceAsSent
        ? tutorSelector(s, side, step, bestSendOwnHero(s, side, ir, sendOwnHeroOptions(s, side, spellId)))
        : step.select;
      if (!sel || !tutorPicks(deck, cards, sel, 1).length) return false;
    } else if (step.kind === 'standoff') {
      const best = bestStandoff(s, side);
      if (!best || (difficulty === 'hard' ? best.gain <= 0 : best.gain < -5)) return false;
    } else if (step.kind === 'allyBuff') {
      if (!allyBuffOptions(s, side, step).some((id) => readyToAttack(s, side, id))) return false;
    } else if (step.kind === 'teamBuff') {
      if (!teamBuffTargets(s, side, step).some((id) => readyToAttack(s, side, id))) return false;
    } else if (step.kind === 'recoverSentLastTurn') {
      const back = recoverOptions(s, side, step.select);
      const send = sendStep(ir);
      const fodder = send ? handOptions(s, side, send.select, spellId) : [];
      if (back.length && fodder.length) {
        const paid = Math.min(...fodder.map((id) => sendCost(s, side, id, { from: 'hand', to: send!.to })));
        const gain = Math.max(...back.map((id) => heroValue(cards[id]))) - paid;
        if (gain <= 0) return false;
      }
    }
  }
  return true;
}
