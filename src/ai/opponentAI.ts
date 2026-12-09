import type { Card, CardId, Difficulty, GameState, OppCSlotId, OppSlotId, RollOutcome, SlotId } from '../state/types';
import { defaultMissDmg, expectedDamage, outcomeDamage, outcomeOdds } from '../state/diceRules';
import { requiresTribute, setThisTurn, tributeSetKind } from '../board/slotRules';
import type { SetKind } from '../abilities/abilityIR';
import { OPP_SLOT_IDS } from '../board/boardConfig';
import { equipAllowedOn } from '../abilities/cardRules';
import { cardValue, equipValue, heroValue } from './values';
import { auraLoss, auraSynergy, equipSynergy, materialPayoff, onSetValue, setupBonus } from './chainAI';

export { cardValue, equipValue, heroValue };

/**
 * Pure CPU decision helpers. The store executes the chosen plays; everything
 * here only reads state so it can be unit tested in isolation.
 */

/** Should the CPU send its opening hand back? Easy never does; Normal when it
 *  holds no free (non-tribute) Hero; Hard when it holds fewer than two. */
export function shouldMulligan(hand: readonly CardId[], cards: Record<CardId, Card>, difficulty: Difficulty): boolean {
  if (difficulty === 'easy') return false;
  const free = hand.filter((id) => {
    const c = cards[id];
    return c?.type === 'A' && !requiresTribute(c);
  }).length;
  return difficulty === 'hard' ? free < 2 : free === 0;
}

export interface TributePlan {
  cardId: CardId;
  materials: OppSlotId[];
  kind: SetKind;
}

/**
 * The cheapest legal tribute Set for a tribute Hero in the CPU hand, or null.
 * Materials are any subset of the CPU's field Heroes that `tributeSetKind`
 * accepts; the lowest-value subset wins. Hard only tributes into an upgrade.
 */
export function planTribute(s: GameState, difficulty: Difficulty): TributePlan | null {
  if (difficulty === 'easy') return null;
  const onField = OPP_SLOT_IDS.flatMap((o) => {
    const id = s.opponentBoard[o];
    const c = id ? s.opponentCards[id] : undefined;
    return id && c ? [{ slot: o, card: c }] : [];
  });
  // Heroes Set this turn can't be materials (but still count for Unique clashes).
  const field = onField.filter((f) => !setThisTurn(f.card.id, s));
  if (field.length === 0) return null;
  const candidates = s.opponentHand
    .map((id) => s.opponentCards[id])
    .filter((c): c is Card => !!c && c.type === 'A' && requiresTribute(c))
    .filter((c) => !(c.unique && onField.some((f) => f.card.name === c.name)))
    .sort((a, b) => heroValue(b) - heroValue(a));
  for (const card of candidates) {
    let best: { slots: OppSlotId[]; kind: SetKind; cost: number; gain: number } | null = null;
    for (let mask = 1; mask < 1 << field.length; mask++) {
      const picked = field.filter((_, i) => mask & (1 << i));
      const kind = tributeSetKind(card, picked.map((p) => p.card));
      if (!kind) continue;
      const ids = picked.map((p) => p.card.id);
      // Materials cost their worth and the auras they carry, minus what chains
      // off using them (Shadow Hack, send-to-pile triggers).
      const cost =
        picked.reduce((acc, p) => acc + heroValue(p.card) - materialPayoff(s, 'opponent', p.card.id, card, kind), 0) +
        auraLoss(s, 'opponent', ids);
      const gain = heroValue(card) + auraSynergy(s, 'opponent', card, ids) + onSetValue(s, 'opponent', card, kind);
      if (!best || cost - gain < best.cost - best.gain) best = { slots: picked.map((p) => p.slot), kind, cost, gain };
    }
    if (!best) continue;
    if (difficulty === 'hard' && best.gain <= best.cost * 0.85) continue;
    return { cardId: card.id, materials: best.slots, kind: best.kind };
  }
  return null;
}

/** The free Hero the CPU should Set next (Easy: first in hand; else the best
 *  by stats, aura synergy with the field, and Set conditions it unlocks). */
export function pickFreeHero(s: GameState, difficulty: Difficulty): CardId | null {
  const onField = new Set(
    OPP_SLOT_IDS.flatMap((o) => {
      const id = s.opponentBoard[o];
      return id ? [s.opponentCards[id]?.name] : [];
    }),
  );
  const free = s.opponentHand.filter((id) => {
    const c = s.opponentCards[id];
    return !!c && c.type === 'A' && !requiresTribute(c) && !(c.unique && onField.has(c.name));
  });
  if (free.length === 0) return null;
  if (difficulty === 'easy') return free[0];
  const score = (id: CardId) => {
    const c = s.opponentCards[id];
    return heroValue(c) + auraSynergy(s, 'opponent', c) + setupBonus(s, 'opponent', c) + onSetValue(s, 'opponent', c, 'normal');
  };
  return free.reduce((a, b) => (score(b) > score(a) ? b : a));
}

export interface EquipPlan {
  cardId: CardId;
  slot: OppCSlotId;
}

/**
 * Which Equipment to play and where. Easy: first C onto the first equippable
 * column. Normal: the best C onto the strongest unequipped Hero. Hard: a Weapon
 * goes first to a Hero Set this turn (so it can attack), else like Normal.
 */
export function planEquip(s: GameState, difficulty: Difficulty): EquipPlan | null {
  const empty = OPP_SLOT_IDS.filter((o) => s.opponentBoard[o] && !s.opponentCBoard[`OC${o[1]}` as OppCSlotId]);
  const heroOf = (o: OppSlotId) => s.opponentCards[s.opponentBoard[o]!];
  // "Can only be equipped to …" Equipment only fits matching Heroes.
  const slotsFor = (id: CardId) => empty.filter((o) => equipAllowedOn(s.opponentCards[id], heroOf(o)));
  const hand = s.opponentHand.filter((id) => s.opponentCards[id]?.type === 'C' && slotsFor(id).length > 0);
  if (hand.length === 0) return null;
  const toSlot = (o: OppSlotId) => `OC${o[1]}` as OppCSlotId;
  if (difficulty === 'easy') return { cardId: hand[0], slot: toSlot(slotsFor(hand[0])[0]) };
  // Where each card fits best: synergy (Suppressive → Siege Gunner, a Weapon
  // for a Hero that can't attack unarmed…), then the strongest Hero.
  const fit = (id: CardId, o: OppSlotId) => equipSynergy(s, 'opponent', s.opponentCards[id], heroOf(o)) + 0.01 * heroValue(heroOf(o));
  const bestSlot = (id: CardId, pool: OppSlotId[]) => pool.reduce((a, b) => (fit(id, b) > fit(id, a) ? b : a));
  const score = (id: CardId) => equipValue(s.opponentCards[id]) + fit(id, bestSlot(id, slotsFor(id)));
  const best = [...hand].sort((a, b) => score(b) - score(a));
  if (difficulty === 'hard') {
    const weapon = best.find((id) => s.opponentCards[id]?.subType === 'Weapon');
    const fresh = weapon ? slotsFor(weapon).filter((o) => s.heroSetTurn?.[s.opponentBoard[o]!] === s.turn) : [];
    if (weapon && fresh.length) return { cardId: weapon, slot: toSlot(bestSlot(weapon, fresh)) };
  }
  return { cardId: best[0], slot: toSlot(bestSlot(best[0], slotsFor(best[0]))) };
}

export interface AttackInputs {
  /** CPU attackers with their effective DMG, Miss DMG and ACC (special = the
   *  Special Hero exact-ACC crit). Without cc an attacker is scored as if it
   *  always hits for DMG. damageBonus rewards a hit that inflicts HP damage (a
   *  Zero Guide counter one hit from its payoff). */
  attackers: { slot: OppSlotId; dmg: number; missDmg?: number; acc?: number; special?: boolean; damageBonus?: number }[];
  /** Targetable player Heroes with live HP, Armor Bars and level. */
  targets: { slot: SlotId; hp: number; bars: number; level: number }[];
  forced: SlotId | null;
  difficulty: Difficulty;
  rand?: () => number;
}

/**
 * Assign each CPU attacker a player Hero.
 * - Easy: same column, else random (the original behaviour).
 * - Normal: the Hero it's most likely to finish this roll, else the lowest-HP Hero.
 * - Hard: focus fire — highest expected damage first, each picks the best kill
 *   chance (weighted by the level's points), tracking the HP/bars earlier
 *   attackers are expected to remove.
 * Kill chance counts every d20 outcome (a Miss DMG roll can finish a target too).
 */
export function planAttacks(inp: AttackInputs): Partial<Record<OppSlotId, SlotId>> {
  const out: Partial<Record<OppSlotId, SlotId>> = {};
  const rand = inp.rand ?? Math.random;
  if (inp.targets.length === 0) return out;
  if (inp.forced) {
    for (const a of inp.attackers) out[a.slot] = inp.forced;
    return out;
  }
  if (inp.difficulty === 'easy') {
    for (const a of inp.attackers) {
      const same = `A${a.slot[1]}` as SlotId;
      out[a.slot] = inp.targets.some((t) => t.slot === same)
        ? same
        : inp.targets[Math.floor(rand() * inp.targets.length)].slot;
    }
    return out;
  }
  const live = inp.targets.map((t) => ({ ...t }));
  const profiles = new Map(inp.attackers.map((a) => [a, attackProfile(a)]));
  const order =
    inp.difficulty === 'hard'
      ? [...inp.attackers].sort((a, b) => profiles.get(b)!.expected - profiles.get(a)!.expected)
      : inp.attackers;
  for (const a of order) {
    const prof = profiles.get(a)!;
    const alive = live.filter((t) => t.hp > 0);
    const pool = alive.length ? alive : live;
    let pick = pool[0];
    let bestScore = -Infinity;
    for (const t of pool) {
      const kill = t.bars === 0 ? prof.killChance(t.hp) : 0;
      const score =
        inp.difficulty === 'hard'
          ? kill * (1000 + t.level * 100) - (t.bars > 0 ? 50 : 0) - t.hp + t.level * 5
          : kill * 1000 - t.hp - (t.bars > 0 ? 50 : 0);
      const withBonus = score + (t.bars === 0 ? (a.damageBonus ?? 0) : 0);
      if (withBonus > bestScore) {
        bestScore = withBonus;
        pick = t;
      }
    }
    out[a.slot] = pick.slot;
    if (pick.bars > 0) pick.bars -= 1;
    else pick.hp -= prof.expected;
  }
  return out;
}

/** An attacker's average damage and its chance to deal at least hp in one roll. */
function attackProfile(a: AttackInputs['attackers'][number]): { expected: number; killChance: (hp: number) => number } {
  if (a.acc === undefined) return { expected: a.dmg, killChance: (hp) => (a.dmg >= hp ? 1 : 0) };
  const acc = a.acc;
  const miss = a.missDmg ?? defaultMissDmg(a.dmg);
  const odds = outcomeOdds(acc, a.special);
  const outcomes = Object.keys(odds) as RollOutcome[];
  return {
    expected: expectedDamage(a.dmg, miss, acc, a.special),
    killChance: (hp) => outcomes.reduce((p, o) => p + (outcomeDamage(o, a.dmg, miss) >= hp ? odds[o] : 0), 0),
  };
}
