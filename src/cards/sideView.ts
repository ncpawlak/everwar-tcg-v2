/**
 * Side-agnostic view of the game state. The player and the CPU keep their
 * zones under different keys (`hand` / `opponentHand`, `board.A1` /
 * `opponentBoard.O1`, …); everything here takes a `side` so card effects are
 * written once and work for whichever side owns the card.
 */

import type { Card, CardId, GameState } from '../state/types';
import { matchesDeckSelector, type DeckCardSelector } from '../abilities/spells';

export type Side = 'player' | 'opponent';
export type Pile = 'hand' | 'deck' | 'graveyard' | 'replen';

export const otherSide = (side: Side): Side => (side === 'player' ? 'opponent' : 'player');

const PILE_KEY = {
  player: { hand: 'hand', deck: 'deck', graveyard: 'graveyard', replen: 'replen' },
  opponent: { hand: 'opponentHand', deck: 'opponentDeck', graveyard: 'opponentGraveyard', replen: 'opponentReplen' },
} as const;

const HERO_SLOTS = { player: ['A1', 'A2', 'A3', 'A4'], opponent: ['O1', 'O2', 'O3', 'O4'] } as const;

export const heroSlotsOf = (side: Side): readonly string[] => HERO_SLOTS[side];

export const cardsOf = (s: GameState, side: Side): Record<CardId, Card> =>
  side === 'player' ? s.cardsById : s.opponentCards;

export const pileOf = (s: GameState, side: Side, pile: Pile): CardId[] => s[PILE_KEY[side][pile]];

export function heroAt(s: GameState, side: Side, slot: string): CardId | null {
  return (side === 'player' ? (s.board as Record<string, CardId | null>) : (s.opponentBoard as Record<string, CardId | null>))[slot] ?? null;
}

/** The Equipment slot linked to Hero slot `slot` (A2 → C2, O3 → OC3). */
export const equipSlotFor = (side: Side, slot: string): string => (side === 'player' ? `C${slot[1]}` : `OC${slot[1]}`);

export function equipAt(s: GameState, side: Side, slot: string): CardId | null {
  const c = equipSlotFor(side, slot);
  return (side === 'player' ? (s.board as Record<string, CardId | null>) : (s.opponentCBoard as Record<string, CardId | null>))[c] ?? null;
}

/** A side's on-field Heroes with their slots. */
export function heroesOf(s: GameState, side: Side): { slot: string; id: CardId; card: Card }[] {
  const cards = cardsOf(s, side);
  return heroSlotsOf(side).flatMap((slot) => {
    const id = heroAt(s, side, slot);
    return id && cards[id] ? [{ slot, id, card: cards[id] }] : [];
  });
}

/** The Hero slot holding `id` on `side`, if any. */
export const slotOfHero = (s: GameState, side: Side, id: CardId): string | undefined =>
  heroSlotsOf(side).find((slot) => heroAt(s, side, slot) === id);

/** Did a Hero matching `sel` on `side`'s field get destroyed/eliminated last turn? */
export function lostLastTurn(s: GameState, side: Side, sel: DeckCardSelector): boolean {
  if (side === 'player') {
    return (s.playerHeroLosses ?? []).some((l) => l.turn === s.turn - 1 && matchesDeckSelector(s.cardsById[l.cardId], sel));
  }
  return sentToGyLastTurn(s, side).some((id) => matchesDeckSelector(s.opponentCards[id], sel));
}

/** Cards in `side`'s GY that were sent there last turn. */
export function sentToGyLastTurn(s: GameState, side: Side): CardId[] {
  const turns = (side === 'player' ? s.playerGySentTurn : s.oppGySentTurn) ?? {};
  return pileOf(s, side, 'graveyard').filter((id) => turns[id] === s.turn - 1);
}

/** Is turn-stamped flag `key` set for the current turn? */
export const taggedThisTurn = (s: GameState, key: string): boolean => s.turnTags?.[key] === s.turn;

/** Stamp flag `key` with the current turn. */
export const tagPatch = (s: GameState, key: string): Partial<GameState> => ({ turnTags: { ...s.turnTags, [key]: s.turn } });

/** The "until the end of your turn" stat-buff map for `side`. */
export const turnBuffKey = (side: Side) => (side === 'player' ? 'turnStatBuffs' : 'oppTurnStatBuffs') as 'turnStatBuffs' | 'oppTurnStatBuffs';

/** Add a turn buff of `amount` `stat` to each of `ids` on `side`. */
export function turnBuffPatch(s: GameState, side: Side, ids: readonly CardId[], stat: 'acc' | 'dmg', amount: number): Partial<GameState> {
  const key = turnBuffKey(side);
  const buffs = { ...(s[key] ?? {}) };
  for (const id of ids) buffs[id] = { ...buffs[id], [stat]: (buffs[id]?.[stat] ?? 0) + amount };
  return { [key]: buffs } as Partial<GameState>;
}

/**
 * Accumulates a state patch over a base state. `s` is always the base with the
 * patch applied, so sequential edits compose; `patch` is what to `set()`.
 */
export class Draft {
  patch: Partial<GameState> = {};
  constructor(private readonly base: GameState) {}

  get s(): GameState {
    return { ...this.base, ...this.patch } as GameState;
  }

  set(p: Partial<GameState>) {
    Object.assign(this.patch, p);
  }

  setPile(side: Side, pile: Pile, ids: CardId[]) {
    this.set({ [PILE_KEY[side][pile]]: ids } as Partial<GameState>);
  }

  /** Remove `ids` from wherever they sit in `from` and append them to `to`. */
  move(side: Side, from: Pile, to: Pile, ids: readonly CardId[]) {
    if (!ids.length) return;
    this.setPile(side, from, pileOf(this.s, side, from).filter((id) => !ids.includes(id)));
    this.setPile(side, to, [...pileOf(this.s, side, to), ...ids]);
  }

  setEquip(side: Side, heroSlot: string, id: CardId | null) {
    const c = equipSlotFor(side, heroSlot);
    if (side === 'player') this.set({ board: { ...this.s.board, [c]: id } });
    else this.set({ opponentCBoard: { ...this.s.opponentCBoard, [c]: id } });
  }

  /** Send the Equipment linked to `heroSlot` to its owner's GY. */
  destroyEquip(side: Side, heroSlot: string) {
    const id = equipAt(this.s, side, heroSlot);
    if (!id) return;
    this.setEquip(side, heroSlot, null);
    this.setPile(side, 'graveyard', [...pileOf(this.s, side, 'graveyard'), id]);
  }

  /** Send the Hero in `slot` (and its Equipment) to the GY. `loss` records a
   *  destroy/eliminate for "lost last turn" checks. */
  removeHero(side: Side, slot: string, loss: boolean) {
    const s = this.s;
    const id = heroAt(s, side, slot);
    if (!id) return;
    const eq = equipAt(s, side, slot);
    const currentHp = { ...s.currentHp };
    const currentArmorBars = { ...s.currentArmorBars };
    const activatedStatBuffs = { ...s.activatedStatBuffs };
    delete currentHp[id];
    delete currentArmorBars[id];
    delete activatedStatBuffs[id];
    if (side === 'player') {
      this.set({ board: { ...s.board, [slot]: null, ...(eq ? { [equipSlotFor(side, slot)]: null } : {}) } });
      if (loss) this.set({ playerHeroLosses: [...s.playerHeroLosses, { cardId: id, turn: s.turn }] });
    } else {
      this.set({
        opponentBoard: { ...s.opponentBoard, [slot]: null },
        ...(eq ? { opponentCBoard: { ...s.opponentCBoard, [equipSlotFor(side, slot)]: null } } : {}),
      });
    }
    this.set({ currentHp, currentArmorBars, activatedStatBuffs });
    this.setPile(side, 'graveyard', [...pileOf(this.s, side, 'graveyard'), id, ...(eq ? [eq] : [])]);
  }
}
