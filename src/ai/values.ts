import type { Card } from '../state/types';

/** Rough Hero strength used to rank plays, tributes and targets. */
export function heroValue(card: Card | undefined): number {
  if (!card || card.type !== 'A') return 0;
  return (
    (card.hp ?? 0) +
    2 * (card.dmg ?? 0) +
    0.5 * (card.acc ?? 0) +
    2 * (card.armor ?? 0) +
    8 * (card.armorBars ?? 0) +
    5 * (card.level ?? 1)
  );
}

/** Rough Equipment strength (its stat bonuses). */
export function equipValue(card: Card | undefined): number {
  const e = card?.equipStats;
  if (!e) return 0;
  return (e.hp ?? 0) + 2 * (e.dmg ?? 0) + 0.5 * (e.acc ?? 0) + 2 * (e.armor ?? 0) + 8 * (e.armorBars ?? 0);
}

/** Any card's rough worth (Heroes by stats, Equipment by bonuses, Abilities flat). */
export function cardValue(c: Card | undefined): number {
  if (!c) return 0;
  return c.type === 'A' ? heroValue(c) : c.type === 'C' ? equipValue(c) + 10 : 15;
}
