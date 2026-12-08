/**
 * CPU decisions for activated Hero abilities. The rules live in
 * `activationEngine`; this only decides whether an ability is worth using and
 * which cost / target cards to pick. Easy never activates abilities.
 */

import type { CardId, Difficulty, GameState, OppSlotId, SlotId } from '../state/types';
import type { AbilityIR } from '../abilities/abilityIR';
import { parseAbilities } from '../abilities/parseAbility';
import { cardValue, heroValue } from '../ai/opponentAI';
import { byFodder, costMove, recoverPayoff, sendCost, sendPayoff } from '../ai/chainAI';
import { effectiveStats, heroBars, heroCanAttack, opponentEffectiveStats } from '../state/combatStats';
import { activationUsable, costOptions, costPick, maxTargets, targetOptions } from './activationEngine';
import { cardsOf, heroesOf, otherSide, pileOf, slotOfHero, type Side } from './sideView';

export interface ActivationPlan {
  sourceId: CardId;
  ir: AbilityIR;
  costIds: CardId[];
  targetIds: CardId[];
  /** Paying the cost sets off a chain payoff (Unnerving Survival…). */
  chains: boolean;
}

const statsOf = (s: GameState, side: Side, slot: string) =>
  side === 'player' ? effectiveStats(s, slot as SlotId) : opponentEffectiveStats(s, slot as OppSlotId);

/** Max / current HP of a Hero on the field. */
function hpOf(s: GameState, side: Side, id: CardId): { max: number; cur: number } {
  const slot = slotOfHero(s, side, id);
  const max = slot ? statsOf(s, side, slot).hp.value : 0;
  return { max, cur: s.currentHp[id] ?? max };
}

const canAttack = (s: GameState, side: Side, id: CardId) => {
  const slot = slotOfHero(s, side, id);
  return !!slot && heroCanAttack(s, side, slot as SlotId | OppSlotId);
};

/** The CPU's pick for one usable ability, or null to skip it. */
function planOne(s: GameState, side: Side, sourceId: CardId, ir: AbilityIR, d: Difficulty): ActivationPlan | null {
  const cards = cardsOf(s, side);
  const hard = d === 'hard';
  const hand = pileOf(s, side, 'hand');
  // Costs rank by chain-aware net cost: a card that pays off when sent is spent first.
  const move = costMove(ir.cost);
  const costOf = (id: CardId) => (move ? sendCost(s, side, id, move) : cardValue(cards[id]));
  const byValue = (ids: CardId[]) => (move ? byFodder(s, side, ids, move) : [...ids].sort((a, b) => costOf(a) - costOf(b)));
  const weakAlly = (ids: CardId[]) =>
    ids
      .filter((id) => !canAttack(s, side, id) || (cards[id]?.level ?? 1) <= 1 || costOf(id) <= 0)
      .sort((a, b) => costOf(a) - costOf(b))[0];

  // Cost picks.
  const pick = costPick(ir);
  let costIds: CardId[] = [];
  if (pick) {
    const opts = costOptions(s, side, sourceId, ir);
    if (pick.zone === 'field') {
      const f = weakAlly(opts);
      if (!f) return null;
      costIds = [f];
    } else {
      let n = pick.max;
      // "Up to N" Hand discards: Hard spends 2, Normal 1, always keeping a card.
      if (pick.min < pick.max) n = Math.min(hard ? pick.max : pick.min, hand.length - 1);
      if (n < pick.min) return null;
      costIds = byValue(opts).slice(0, n);
    }
  }
  const handCost = pick?.zone === 'hand';
  // A cost that chains into a payoff is free, so even a short Hand can pay it.
  const chained = costIds.length > 0 && costIds.every((id) => costOf(id) <= 0);
  const handOk = !handCost || hard || hand.length >= 3 || chained;
  const targets = targetOptions(s, side, sourceId, ir);
  const chains = !!move && costIds.some((id) => sendPayoff(s, side, id, move) > 0);
  const plan = (targetIds: CardId[] = []): ActivationPlan => ({ sourceId, ir, costIds, targetIds, chains });
  const self = hpOf(s, side, sourceId);
  const e = ir.effect;

  switch (e.kind) {
    case 'selfStatBuff':
      return canAttack(s, side, sourceId) && handOk ? plan() : null;
    case 'targetStatBuff': {
      const best = targets
        .filter((id) => canAttack(s, side, id))
        .sort((a, b) => heroValue(cards[b]) - heroValue(cards[a]))[0];
      return best && handOk ? plan([best]) : null;
    }
    case 'healTarget': {
      const hurt = targets
        .map((id) => ({ id, missing: hpOf(s, side, id).max - hpOf(s, side, id).cur }))
        .filter((t) => t.missing >= Math.min(e.amount, handCost ? 20 : 10))
        .sort((a, b) => b.missing - a.missing)[0];
      if (hurt) return plan([hurt.id]);
      // The cost alone is worth it (Zero-Soldier Replen → GY): heal whoever is lowest.
      const missing = (id: CardId) => hpOf(s, side, id).max - hpOf(s, side, id).cur;
      const any = [...targets].sort((a, b) => missing(b) - missing(a))[0];
      return chains && any ? plan([any]) : null;
    }
    case 'recoverFromGraveyard': {
      // Recovering into Replen can feed a ready Replen → GY outlet (Byrd → Masked Nurse loop).
      const to = e.to === 'hand' ? 'hand' : 'replen';
      const payoff = (id: CardId) => recoverPayoff(s, side, id, to);
      const worth = (id: CardId) => cardValue(cards[id]) + payoff(id);
      const best = targets.filter((id) => !costIds.includes(id)).sort((a, b) => worth(b) - worth(a))[0];
      const paid = costIds.reduce((n, id) => n + costOf(id), 0);
      if (!best || !(handOk || payoff(best) > 0) || worth(best) <= paid + 20) return null;
      return { ...plan([best]), chains: chains || payoff(best) > 0 };
    }
    case 'enemyStatDebuff': {
      const foe = cardsOf(s, otherSide(side));
      const picks = [...targets].sort((a, b) => (foe[b]?.dmg ?? 0) - (foe[a]?.dmg ?? 0)).slice(0, maxTargets(ir));
      return picks.length ? plan(picks) : null;
    }
    case 'markEnemy': {
      // Mark the toughest-to-hit enemy any ready attacker can reach.
      if (!heroesOf(s, side).some((h) => canAttack(s, side, h.id))) return null;
      const foeSide = otherSide(side);
      const best = [...targets].sort((a, b) => heroValue(cardsOf(s, foeSide)[b]) - heroValue(cardsOf(s, foeSide)[a]))[0];
      return best ? plan([best]) : null;
    }
    case 'forceTarget': {
      const sturdy = self.cur >= self.max * 0.6;
      const enough = heroesOf(s, side).length >= (ir.cost?.kind === 'destroyOtherAlly' ? 3 : 2);
      const deckOk = ir.cost?.kind !== 'discardDeckTop' || pileOf(s, side, 'deck').length >= 5;
      return sturdy && enough && deckOk ? plan() : null;
    }
    case 'armorBarsLock': {
      const slot = slotOfHero(s, side, sourceId);
      return slot && heroBars(s, side, slot as SlotId | OppSlotId) > 0 && handOk ? plan() : null;
    }
    case 'extraAttacks':
      return canAttack(s, side, sourceId) && costIds.length ? plan() : null;
    case 'setFromDeck': {
      const deck = pileOf(s, side, 'deck');
      const top = [...deck].reverse().find((id) => cards[id]?.type === 'A' && (cards[id]?.level ?? 1) >= 3 && cards[id]?.name.includes(e.family));
      return top && heroValue(cards[top]) > heroValue(cards[sourceId]) ? plan() : null;
    }
    case 'revealSetFromDeck': {
      if (pileOf(s, side, 'deck').length < e.count) return null;
      const best = [...targets].sort((a, b) => heroValue(cards[b]) - heroValue(cards[a]))[0];
      return plan(best ? [best] : []);
    }
    default:
      return null;
  }
}

/** The next activated ability `side` (CPU) wants to use this Main phase. */
export function cpuActivationPlan(s: GameState, side: Side, d: Difficulty, chainsOnly = false): ActivationPlan | null {
  if (d === 'easy') return null;
  for (const h of heroesOf(s, side)) {
    for (const ir of parseAbilities(h.card.abilities)) {
      if (ir.trigger !== 'activated' || !activationUsable(s, side, h.id, ir)) continue;
      const p = planOne(s, side, h.id, ir, d);
      if (p && (!chainsOnly || p.chains)) return p;
    }
  }
  return null;
}
