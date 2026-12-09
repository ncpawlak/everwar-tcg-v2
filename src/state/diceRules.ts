import type { RollOutcome, RollResult } from './types';

/**
 * Dice rules — pure combat resolution for a single attacker's D20 roll.
 * Side-effect free so the engine can absorb the result and tests can assert the
 * math directly.
 *
 * A card's ACC is a base-10 value that scales onto the d20 by ÷10, so the hit
 * THRESHOLD is `t = acc / 10` (ACC 70 hits on 7 or less). Given a roll `r`:
 *
 *   20                          -> Crit   : double DMG (always, regardless of ACC)
 *   r == t on a Special Hero    -> Crit   : double DMG (L3–4 "exact ACC" crit)
 *   1                           -> Fumble : no damage
 *   2..t                        -> Normal : full DMG
 *   otherwise                   -> Miss   : Miss DMG (chip damage; never breaks an Armor Bar)
 *
 * A "Hit" is normal / crit only (see `isHit`): on-hit riders, finishers and
 * bar-breaking need a real hit.
 *
 * Every Hero has two damage stats (#10): DMG for hits and Miss DMG for misses.
 * A card without its own Miss DMG uses {@link defaultMissDmg} (half DMG,
 * rounded down to a multiple of 10).
 */

export const FUMBLE_ROLL = 1;
export const CRIT_ROLL = 20;

/** True for a successful Hit (normal or crit). A miss only chips; a fumble does nothing. */
export function isHit(outcome: RollOutcome): outcome is 'normal' | 'crit' {
  return outcome === 'normal' || outcome === 'crit';
}

/** Accuracy threshold on the d20 scale (acc 10..200 -> 1..20). */
export function accThreshold(acc: number): number {
  return Math.floor(acc / 10);
}

/** Classify a d20 roll against a card's accuracy into a hit outcome. */
export function classifyRoll(roll: number, acc: number, special = false): RollOutcome {
  const t = accThreshold(acc);
  if (roll === CRIT_ROLL) return 'crit';
  if (special && roll === t) return 'crit';
  if (roll === FUMBLE_ROLL) return 'fumble';
  if (roll <= t) return 'normal';
  return 'miss';
}

/** Special Hero = level 3–4; they get the exact-ACC crit. */
export function isSpecialHero(card: { level?: number } | undefined): boolean {
  return (card?.level ?? 1) >= 3;
}

/** Default Miss DMG: half of DMG, rounded down to a multiple of 10 (70 -> 30). */
export function defaultMissDmg(dmg: number): number {
  return Math.max(0, Math.floor(dmg / 20) * 10);
}

/** A Hero's printed Miss DMG: its own value, else the default for its DMG. */
export function baseMissDmg(card: { dmg?: number; missDmg?: number } | undefined): number {
  return card?.missDmg ?? defaultMissDmg(card?.dmg ?? 0);
}

/** Damage an outcome deals: fumble 0, miss = Miss DMG, normal = DMG, crit = 2 x DMG. */
export function outcomeDamage(outcome: RollOutcome, dmg: number, missDmg: number): number {
  switch (outcome) {
    case 'fumble':
      return 0;
    case 'miss':
      return missDmg;
    case 'normal':
      return dmg;
    case 'crit':
      return dmg * 2;
  }
}

/**
 * Resolve one attacker's roll into an outcome + damage dealt. `dmg` and
 * `missDmg` are the attacker's effective hit and miss damage; `missDmg`
 * defaults to {@link defaultMissDmg}. `special` enables the Special Hero
 * exact-ACC crit.
 */
export function resolveRoll(
  roll: number,
  dmg: number,
  acc: number,
  special = false,
  missDmg = defaultMissDmg(dmg),
): RollResult {
  const outcome = classifyRoll(roll, acc, special);
  return { roll, outcome, damage: outcomeDamage(outcome, dmg, missDmg) };
}

/** Chance of each outcome on one d20 roll at this ACC. */
export function outcomeOdds(acc: number, special = false): Record<RollOutcome, number> {
  const odds: Record<RollOutcome, number> = { fumble: 0, normal: 0, miss: 0, crit: 0 };
  for (let r = 1; r <= 20; r++) odds[classifyRoll(r, acc, special)] += 1;
  for (const o of Object.keys(odds) as RollOutcome[]) odds[o] /= 20;
  return odds;
}

/** Average damage of one roll (before Armor and Armor Bars). */
export function expectedDamage(dmg: number, missDmg: number, acc: number, special = false): number {
  const odds = outcomeOdds(acc, special);
  return (Object.keys(odds) as RollOutcome[]).reduce((sum, o) => sum + odds[o] * outcomeDamage(o, dmg, missDmg), 0);
}
/** Short uppercase label for a roll outcome, shown over the settled die. */
export const OUTCOME_LABEL: Record<RollOutcome, string> = {
  fumble: 'FUMBLE',
  normal: 'HIT',
  miss: 'MISS',
  crit: 'CRIT',
};
