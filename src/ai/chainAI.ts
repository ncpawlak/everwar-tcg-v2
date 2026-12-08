/**
 * Ability chaining for the CPU. Some cards pay off when they're sent somewhere
 * (Zero-Soldier re-Sets itself from the GY, Wingman bounces back to the Hand…),
 * so paying a cost with them is cheap or even a gain. Every CPU cost / fodder
 * choice ranks cards by `sendCost` instead of raw card value, which both picks
 * the chaining card as fodder and makes an outlet worth using to trigger it.
 *
 * New chain payoffs plug in as another `PAYOFFS` rule.
 */

import type { AbilityCost, AbilityIR, AuraStat, SetKind } from '../abilities/abilityIR';
import type { Card, CardId, GameState } from '../state/types';
import { RULE } from '../abilities/cardRules';
import { allHold, matchesSelector } from '../abilities/auras';
import { parseAbilities } from '../abilities/parseAbility';
import { requiresTribute, tributeSetKind } from '../board/slotRules';
import { unnervingTag } from '../cards/combatHooks';
import { dominationVictims } from '../abilities/onSet';
import { counterAbility, topSpecialOfFamily } from '../abilities/counters';
import { cardsOf, equipAt, heroesOf, heroSlotsOf, heroAt, otherSide, pileOf, slotOfHero, type Side } from '../cards/sideView';
import { cardValue, equipValue, heroValue } from './values';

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

/* ───────────────────────── Material payoffs ───────────────────────── */

/** Rough worth of Disturbing one card from the opponent's Deck. */
const DISTURB_VALUE = 12;

/**
 * What `side` gets back when Hero `materialId` is used as material to `kind`
 * Set `setCard`: its "used as material" trigger (Shadow Hack) plus anything
 * that chains off being sent to Replen / the GY.
 */
export function materialPayoff(s: GameState, side: Side, materialId: CardId, setCard: Card, kind: SetKind): number {
  const card = cardsOf(s, side)[materialId];
  if (!card) return 0;
  let n = sendPayoff(s, side, materialId, { from: 'field', to: kind === 'commit' ? 'graveyard' : 'replen' });
  for (const ir of parseAbilities(card.abilities ?? [])) {
    if (ir.trigger !== 'usedAsMaterial' || !(ir.setKinds ?? []).includes(kind)) continue;
    if (ir.materialFor?.family && !setCard.name.includes(ir.materialFor.family)) continue;
    if (ir.optional && !usesOptional(s, side)) continue;
    if (ir.effect.kind === 'opponentDeckTopToReplen' && pileOf(s, otherSide(side), 'deck').length > 0) {
      n += DISTURB_VALUE * ir.effect.count;
    }
  }
  return n;
}

/* ───────────────────────── Aura synergy ───────────────────────── */

const STAT_WEIGHT: Record<AuraStat, number> = { hp: 1, dmg: 2, acc: 0.5, armor: 2 };
/** Share of a Hero's worth that "cannot be targeted for attacks" protects. */
const PROTECT_SHARE = 0.4;
/** Weight of synergy with Heroes still in the Hand (they may land later). */
const ANTICIPATION = 0.5;

/** Share of a Hero's worth an extra attack per turn adds. */
const EXTRA_ATTACK_SHARE = 0.3;
/** Share of each ally's worth a "can only target this Hero" wall protects. */
const WALL_SHARE = 0.15;

const otherWith = (heroes: Card[], src: Card, needle: string) =>
  heroes.some((h) => h.id !== src.id && h.name.includes(needle));

/**
 * Worth of `src`'s non-aura abilities that only work while it has a partner
 * ("While you control …"): Echo Lead's second attack, Moonrise/Sunrise
 * Ambush, Polar Presence. Unconditional ones are skipped (they never change).
 */
function comboWorth(src: Card, heroes: Card[], field: { heroes: Card[]; equipmentOf?: (id: string) => Card | undefined }): number {
  let n = 0;
  if (RULE.echoLead(src) && otherWith(heroes, src, 'Echo')) n += EXTRA_ATTACK_SHARE * heroValue(src);
  if (RULE.moonrise(src) && otherWith(heroes, src, 'Daybreak Marksman')) n += EXTRA_ATTACK_SHARE * heroValue(src);
  for (const ir of parseAbilities(src.abilities ?? [])) {
    if (!ir.conditions?.length || !allHold(ir.conditions, src, field)) continue;
    if (ir.trigger === 'activated' && ir.effect.kind === 'extraAttacks') n += EXTRA_ATTACK_SHARE * heroValue(src);
    else if (ir.effect.kind === 'forceTarget')
      n += heroes.filter((h) => h.id !== src.id).reduce((a, h) => a + WALL_SHARE * heroValue(h), 0);
  }
  return n;
}

/** Worth of the passive auras / protection / partner combos `heroes` project
 *  on each other and on `foes`, honoring `While …` conditions and "Only 1 …
 *  active" caps. `equipmentOf` lets "While equipped with …" conditions hold. */
export function auraTotal(heroes: Card[], foes: Card[] = [], equipmentOf?: (heroId: string) => Card | undefined): number {
  let total = 0;
  const counts = new Map<string, number>();
  const field = { heroes, equipmentOf };
  for (const src of heroes) {
    total += comboWorth(src, heroes, field);
    for (const ir of parseAbilities(src.abilities ?? [])) {
      if (ir.trigger !== 'passive' || !allHold(ir.conditions, src, field)) continue;
      const effects = [ir.effect, ...(ir.riders ?? []).filter((r) => allHold(r.conditions, src, field)).map((r) => r.effect)];
      let worth = 0;
      for (const e of effects) {
        if (e.kind === 'statAura') {
          const ally = e.target.side === 'ally';
          const hit = (ally ? heroes : foes).filter((h) => matchesSelector(h, e.target, e.target.side, src.id)).length;
          worth += hit * (ally ? e.amount : -e.amount) * STAT_WEIGHT[e.stat];
        } else if (e.kind === 'untargetable') {
          worth += heroes
            .filter((h) => matchesSelector(h, e.target, 'ally', src.id))
            .reduce((n, h) => n + PROTECT_SHARE * heroValue(h), 0);
        }
      }
      if (!worth) continue;
      const cap = ir.constraints.find((c) => c.kind === 'maxActiveByName');
      if (cap) {
        const seen = counts.get(cap.name) ?? 0;
        if (seen >= cap.max) continue;
        counts.set(cap.name, seen + 1);
      }
      total += worth;
    }
  }
  return total;
}

const fieldCards = (s: GameState, side: Side, without: readonly CardId[] = []) =>
  heroesOf(s, side)
    .filter((h) => !without.includes(h.id))
    .map((h) => h.card);

/**
 * How much aura value Setting `card` adds on `side`'s field (after `without`
 * leave it, e.g. tribute materials): its auras on allies plus allies' auras on
 * it. Heroes still in the Hand count at a discount, so Shield of Zero is
 * worth more while "Zero" Specials wait to be Set.
 */
export function auraSynergy(s: GameState, side: Side, card: Card, without: readonly CardId[] = []): number {
  const field = fieldCards(s, side, without);
  const foes = fieldCards(s, otherSide(side));
  const now = auraTotal([...field, card], foes) - auraTotal(field, foes);
  const cards = cardsOf(s, side);
  const hand = pileOf(s, side, 'hand')
    .map((id) => cards[id])
    .filter((c): c is Card => c?.type === 'A' && c.id !== card.id);
  if (!hand.length) return now;
  const later = auraTotal([...field, ...hand, card], foes) - auraTotal([...field, ...hand], foes);
  return now + ANTICIPATION * Math.max(0, later - now);
}

/** Aura value `side` loses if `ids` leave its field. */
export function auraLoss(s: GameState, side: Side, ids: readonly CardId[]): number {
  const foes = fieldCards(s, otherSide(side));
  return auraTotal(fieldCards(s, side), foes) - auraTotal(fieldCards(s, side, ids), foes);
}

/* ───────────────────────── Set-path setup ───────────────────────── */

/** Share of a locked tribute Hero's worth credited to the Hero that unlocks it. */
const SETUP_SHARE = 0.3;

/** Could some subset of `mats` tribute Set `card` (level sum or a material
 *  permission like Troop Lead's "Replen Set with 1 Infantry Hero")? */
export function canTributeWith(card: Card, mats: readonly Card[]): boolean {
  for (let mask = 1; mask < 1 << mats.length; mask++) {
    if (tributeSetKind(card, mats.filter((_, i) => mask & (1 << i)))) return true;
  }
  return false;
}

/**
 * Bonus for Setting `card` because it meets the Set condition of a tribute
 * Hero in the Hand that nothing on the field meets yet — e.g. an Infantry Hero
 * so Sandman's Troop Lead can Replen Set him next turn, or the level that
 * completes a level-sum tribute. Look for the condition first, then Set.
 */
export function setupBonus(s: GameState, side: Side, card: Card): number {
  const field = fieldCards(s, side);
  const names = new Set(field.map((c) => c.name));
  const cards = cardsOf(s, side);
  let best = 0;
  for (const id of pileOf(s, side, 'hand')) {
    const t = cards[id];
    if (!t || t.id === card.id || t.type !== 'A' || !requiresTribute(t)) continue;
    if (t.unique && (names.has(t.name) || t.name === card.name)) continue;
    if (canTributeWith(t, field) || !canTributeWith(t, [...field, card])) continue;
    best = Math.max(best, SETUP_SHARE * heroValue(t));
  }
  return best;
}

/* ───────────────────────── On-Set trigger value ───────────────────────── */

/** Worth of a Hero being Set this way beyond its stats: what its On-Set
 *  triggers would actually do right now (Field Disruption only with enemy
 *  Equipment, Reclaim Ops only with an Ability card in the GY, Domination by
 *  the Normal Heroes it would wipe…). */
export function onSetValue(s: GameState, side: Side, card: Card, kind: SetKind): number {
  const foe = otherSide(side);
  const cards = cardsOf(s, side);
  const deck = pileOf(s, side, 'deck');
  let n = 0;
  for (const ir of parseAbilities(card.abilities ?? [])) {
    if (ir.trigger !== 'onSet' || !(ir.setKinds ?? []).includes(kind)) continue;
    if (ir.optional && !usesOptional(s, side)) continue;
    n += onSetEffectValue(s, side, foe, cards, deck, ir);
  }
  return n;
}

function onSetEffectValue(s: GameState, side: Side, foe: Side, cards: Record<CardId, Card>, deck: CardId[], ir: AbilityIR): number {
  const e = ir.effect;
  switch (e.kind) {
    case 'draw':
      return deck.length ? DRAW_VALUE * Math.min(e.count, deck.length) : 0;
    case 'opponentHandToReplen':
      return DRAW_VALUE * Math.min(e.count, pileOf(s, foe, 'hand').length);
    case 'opponentEquipmentToReplen': {
      const foeCards = cardsOf(s, foe);
      return heroSlotsOf(foe).reduce((m, slot) => {
        const id = equipAt(s, foe, slot);
        return id ? Math.max(m, equipValue(foeCards[id]) + 10) : m;
      }, 0);
    }
    case 'recoverFromGraveyard': {
      const best = pileOf(s, side, 'graveyard').reduce(
        (m, id) => (cards[id]?.type === e.cardType ? Math.max(m, cardValue(cards[id])) : m),
        0,
      );
      return e.to === 'hand' ? best : best * 0.3;
    }
    case 'equipFromDeck': {
      for (let i = deck.length - 1; i >= 0; i--) {
        const c = cards[deck[i]];
        if (c?.type === 'C' && c.subType === e.subType) return equipValue(c) + 10;
      }
      return 0;
    }
    case 'destroyEnemyNormalHeroes': {
      const enemies = heroesOf(s, foe).map((h) => ({ slot: h.id, card: h.card, hp: s.currentHp[h.id] ?? h.card.hp ?? 0 }));
      const foeCards = cardsOf(s, foe);
      return dominationVictims(enemies, Infinity).reduce((m, id) => m + heroValue(foeCards[id]), 0);
    }
    case 'peekDeckTop':
      return deck.length > 1 ? 5 : 0;
    default:
      return 0;
  }
}

/* ───────────────────────── Equipment synergy ───────────────────────── */

/**
 * Extra worth of equipping `eq` to `hero` (on `side`'s field) beyond its
 * stats: "While equipped with a Suppressive Weapon" auras (Siege Gunner,
 * Kodiak), Whiteout's stealth with a Precision Weapon, Echo Lead's unarmed
 * penalty, and Heroes that cannot attack at all without a Weapon.
 */
export function equipSynergy(s: GameState, side: Side, eq: Card, hero: Card): number {
  const cards = cardsOf(s, side);
  const heroes = fieldCards(s, side);
  const foes = fieldCards(s, otherSide(side));
  const current = (id: string) => {
    const slot = slotOfHero(s, side, id);
    const e = slot ? equipAt(s, side, slot) : null;
    return e ? cards[e] : undefined;
  };
  const withEq = (id: string) => (id === hero.id ? eq : current(id));
  let n = auraTotal(heroes, foes, withEq) - auraTotal(heroes, foes, current);
  const weapon = eq.subType === 'Weapon';
  const armed = current(hero.id)?.subType === 'Weapon';
  if (weapon && !armed) {
    if (RULE.weaponRequired(hero)) n += 0.5 * heroValue(hero);
    if (RULE.echoLead(hero)) n += 10;
    if (RULE.whiteout(hero) && eq.weaponClass === 'Precision') n += 0.25 * heroValue(hero);
  }
  return n;
}

/* ───────────────────────── Recovery loops ───────────────────────── */

/** Does `side` have a ready "send 1 card from your Replen to the GY" outlet
 *  (Masked Nurse's Urgent Treatment) it hasn't used this turn? */
export function replenOutletReady(s: GameState, side: Side): boolean {
  return heroesOf(s, side).some((h) =>
    parseAbilities(h.card.abilities ?? []).some(
      (ir) =>
        ir.trigger === 'activated' &&
        ir.cost?.kind === 'sendReplenToGraveyard' &&
        !(ir.oncePerTurn && (s.usedActivatedAbilities[h.id] ?? []).includes(ir.name)),
    ),
  );
}

/**
 * What moving GY card `id` to `to` sets up: back in Replen, a Hero with
 * Unnerving Survival can be sent straight back to the GY by a ready outlet
 * and re-Set itself (Byrd's Jackal Reinforcement → Masked Nurse loop).
 */
export function recoverPayoff(s: GameState, side: Side, id: CardId, to: 'hand' | 'replen'): number {
  if (to === 'replen' && replenOutletReady(s, side)) return sendPayoff(s, side, id, { from: 'replen', to: 'graveyard' });
  return 0;
}

/* ───────────────────────── Counters ───────────────────────── */

/**
 * Should `side` cash in Hero `id`'s optional counter payoff (Devil Dog
 * Reinforcement) now? Only when a matching Special is left in the Deck and it
 * beats the Hero (plus any Equipment) it replaces.
 */
export function counterCashIn(s: GameState, side: Side, id: CardId): boolean {
  const cards = cardsOf(s, side);
  const ca = counterAbility(cards[id]);
  if (!ca) return false;
  const idx = topSpecialOfFamily(pileOf(s, side, 'deck'), cards, ca.effect.setFamily);
  if (idx < 0) return false;
  const special = cards[pileOf(s, side, 'deck')[idx]];
  const slot = slotOfHero(s, side, id);
  const eq = slot ? equipAt(s, side, slot) : null;
  const lost = heroValue(cards[id]) + (eq ? equipValue(cards[eq]) : 0) - sendPayoff(s, side, id, { from: 'field', to: ca.effect.sendTo });
  return heroValue(special) + FREE_SET_BONUS > lost;
}

/** Attack-planning bonus for Hero `id` inflicting damage: a "counter per
 *  damage" Hero (Zero Guide) one hit from its payoff wants an unarmored target. */
export function damageCounterBonus(s: GameState, side: Side, id: CardId): number {
  const cards = cardsOf(s, side);
  const ca = counterAbility(cards[id]);
  if (!ca || ca.effect.gain !== 'inflictDamage') return 0;
  if (topSpecialOfFamily(pileOf(s, side, 'deck'), cards, ca.effect.setFamily) < 0) return 0;
  return (s.counters[id] ?? 0) + 1 >= ca.effect.threshold ? 300 : 40;
}

/* ───────────────────────── Deck-top ordering ───────────────────────── */

/**
 * Worth of drawing `card` next given what `side` needs: a free Hero when it
 * has none to Set (or an empty slot to fill), Equipment for an unarmed Hero
 * that needs it, and anything that completes a tribute in the Hand.
 */
export function nextDrawValue(s: GameState, side: Side, card: Card): number {
  let n = cardValue(card);
  const cards = cardsOf(s, side);
  const hand = pileOf(s, side, 'hand').map((id) => cards[id]).filter((c): c is Card => !!c);
  const heroes = heroesOf(s, side);
  if (card.type === 'A' && !requiresTribute(card)) {
    const freeInHand = hand.some((c) => c.type === 'A' && !requiresTribute(c));
    if (!freeInHand && heroes.length < heroSlotsOf(side).length) n += 60;
    n += setupBonus(s, side, card);
  }
  if (card.type === 'C') {
    const best = heroes
      .filter((h) => !equipAt(s, side, h.slot))
      .reduce((m, h) => Math.max(m, equipSynergy(s, side, card, h.card)), -Infinity);
    if (best > -Infinity && !hand.some((c) => c.type === 'C')) n += 20 + Math.max(0, best);
  }
  return n;
}
