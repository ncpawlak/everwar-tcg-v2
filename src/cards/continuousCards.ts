/**
 * Continuous Ability Cards (timing "Cont.") stay in the B row and act on their
 * own; the generic spell grammar doesn't model them. Each is spotted by its
 * printed text and resolved automatically for whichever side controls it.
 */

import type { Card, CardId, GameState } from '../state/types';
import { isSpecialHero } from '../state/diceRules';
import { cardsOf, Draft, otherSide, pileOf, taggedThisTurn, tagPatch, type Side } from './sideView';

const text = (c?: Card) => c?.effect ?? '';

export const CONT = {
  /** Target Designation: mill the enemy's top card on an elimination (1/turn). */
  targetDesignation: (c?: Card) => /when you (?:destroy or )?eliminate an enemy Hero, send the top card of your opponent's Deck to the GY/i.test(text(c)),
  /** Reinforcement Chopper: 1 counter per turn; at 3, tutor a Coalition Special Hero. */
  chopper: (c?: Card) => /place 1 counter on this card\. When this card reaches (\d+) counters, draw the top (\w+) Special Hero/i.test(text(c)),
  /** Battlefield Scavenge: add the top Replen card to Hand (1/turn); destroyed at 2 counters. */
  scavenge: (c?: Card) => /add the top card from your Replen pile to your Hand\. If you do, place 1 counter on this card/i.test(text(c)),
};

/** Is `card` a Continuous card the engine resolves? */
export const isKnownContinuous = (card?: Card) => !!card?.continuous && Object.values(CONT).some((f) => f(card));

const B_SLOTS = { player: ['B1', 'B2', 'B3', 'B4'], opponent: ['OB1', 'OB2', 'OB3', 'OB4'] } as const;

/** `side`'s face-up Ability Cards in its B row. */
export function bRowOf(s: GameState, side: Side): { slot: string; id: CardId; card: Card }[] {
  const row = (side === 'player' ? s.board : s.opponentBBoard) as Record<string, CardId | null>;
  const cards = cardsOf(s, side);
  return B_SLOTS[side].flatMap((slot) => {
    const id = row[slot];
    return id && cards[id] ? [{ slot, id, card: cards[id] }] : [];
  });
}

/** "Only 1 "X" Ability can be active on your field at once": a reason when
 *  `side` already has an X face-up, else null. */
export function continuousLimitBlocked(s: GameState, side: Side, card: Card): string | null {
  const m = /Only 1 "([^"]+)" Ability can be active on your field at once/i.exec(card.effect ?? '');
  if (!m) return null;
  return bRowOf(s, side).some((b) => b.card.name === m[1]) ? `Only 1 "${m[1]}" can be active on your field at once` : null;
}

function destroyB(d: Draft, side: Side, slot: string, id: CardId) {
  const s = d.s;
  if (side === 'player') d.set({ board: { ...s.board, [slot]: null } });
  else d.set({ opponentBBoard: { ...s.opponentBBoard, [slot]: null } });
  d.setPile(side, 'graveyard', [...pileOf(d.s, side, 'graveyard'), id]);
  const counters = { ...d.s.counters };
  delete counters[id];
  d.set({ counters });
}

const bump = (d: Draft, id: CardId): number => {
  const n = (d.s.counters[id] ?? 0) + 1;
  d.set({ counters: { ...d.s.counters, [id]: n } });
  return n;
};

/**
 * Battlefield Scavenge activation ("Once per turn, you can…"): `side` may pull
 * the top Replen card into Hand when the card is face-up, the Replen pile has a
 * card and it hasn't been used this turn.
 */
export function scavengeActivatable(s: GameState, side: Side, id: CardId): boolean {
  const b = bRowOf(s, side).find((x) => x.id === id);
  return !!b && CONT.scavenge(b.card) && pileOf(s, side, 'replen').length > 0 && !taggedThisTurn(s, `scav:${id}`);
}

function scavengeInto(d: Draft, s: GameState, side: Side, b: { slot: string; id: CardId; card: Card }): string {
  const replen = pileOf(d.s, side, 'replen');
  const top = replen[replen.length - 1];
  d.move(side, 'replen', 'hand', [top]);
  d.set(tagPatch(d.s, `scav:${b.id}`));
  const broke = bump(d, b.id) >= 2;
  if (broke) destroyB(d, side, b.slot, b.id);
  return `${b.card.name}: ${cardsOf(s, side)[top]?.name ?? 'a card'} added to Hand${broke ? ' — destroyed at 2 counters' : ''}`;
}

/** Resolve a Battlefield Scavenge activation; null when it can't be used now. */
export function activateScavenge(s: GameState, side: Side, id: CardId): { patch: Partial<GameState>; notice: string } | null {
  if (!scavengeActivatable(s, side, id)) return null;
  const b = bRowOf(s, side).find((x) => x.id === id)!;
  const d = new Draft(s);
  const notice = scavengeInto(d, s, side, b);
  return { patch: d.patch, notice };
}

/**
 * End-of-turn upkeep for `side`'s Continuous cards (run before the Replen pile
 * shuffles back): Reinforcement Chopper gains a counter and pays out at its
 * threshold. Battlefield Scavenge is optional, so the player activates it by
 * hand; the CPU (`autoScavenge`) uses it here if it hasn't yet this turn.
 */
export function continuousEndOfTurn(
  s: GameState,
  side: Side,
  autoScavenge = side === 'opponent',
): { patch: Partial<GameState>; notices: string[] } {
  const d = new Draft(s);
  const notices: string[] = [];
  for (const b of bRowOf(s, side)) {
    if (CONT.scavenge(b.card)) {
      if (!autoScavenge || !scavengeActivatable(d.s, side, b.id)) continue;
      notices.push(scavengeInto(d, s, side, b));
    } else if (CONT.chopper(b.card)) {
      const key = `chopper:${b.id}`;
      if (taggedThisTurn(d.s, key)) continue;
      d.set(tagPatch(d.s, key));
      const m = /reaches (\d+) counters, draw the top (\w+) Special Hero/i.exec(b.card.effect);
      const threshold = Number(m?.[1] ?? 3);
      const allegiance = m?.[2] ?? 'Coalition';
      if (bump(d, b.id) < threshold) {
        notices.push(`${b.card.name}: counter ${d.s.counters[b.id]}/${threshold}`);
        continue;
      }
      const deck = pileOf(d.s, side, 'deck');
      const cards = cardsOf(s, side);
      const hero = [...deck].reverse().find((id) => cards[id]?.type === 'A' && cards[id]?.allegiance === allegiance && isSpecialHero(cards[id]));
      if (hero) d.move(side, 'deck', 'hand', [hero]);
      const after = pileOf(d.s, side, 'deck');
      if (after.length) d.move(side, 'deck', 'replen', [after[after.length - 1]]);
      destroyB(d, side, b.slot, b.id);
      notices.push(hero ? `${b.card.name}: drew ${cards[hero]?.name}` : `${b.card.name}: no ${allegiance} Special Hero in the Deck`);
    }
  }
  return { patch: d.patch, notices };
}

/** Target Designation: when `side` eliminates an enemy Hero, mill the enemy's
 *  top Deck card (once per turn). */
export function targetDesignationMill(s: GameState, side: Side): { patch: Partial<GameState>; notice: string } | null {
  const td = bRowOf(s, side).find((b) => CONT.targetDesignation(b.card));
  if (!td) return null;
  const key = `td:${side}`;
  if (taggedThisTurn(s, key)) return null;
  const enemy = otherSide(side);
  const deck = pileOf(s, enemy, 'deck');
  if (!deck.length) return null;
  const d = new Draft(s);
  const top = deck[deck.length - 1];
  d.move(enemy, 'deck', 'graveyard', [top]);
  d.set(tagPatch(d.s, key));
  return { patch: d.patch, notice: `${td.card.name}: ${cardsOf(s, enemy)[top]?.name} sent to the GY` };
}
