import { describe, it, expect, vi } from 'vitest';
import { createGameStore, SUMMON_SHOWCASE_MS, DICE_ROLL_MS, DICE_HOLD_MS, OUTCOME_POPUP_MS, ATTACK_GAP_MS, RETARGET_PAUSE_MS, GRAVEYARD_TRAVEL_MS, RESOLUTION_ROLL_DELAY_MS, SHUFFLE_SPREAD_MS, END_PHASE_DWELL_MS, DRAW_PHASE_DWELL_MS, OPP_PHASE_STEP_MS, OPP_PLAY_SHOWCASE_MS, OPP_PLAY_STEP_MS, OPP_MAIN_DURATION_MS, ON_SENT_PROMPT_MS, HAND_TARGET_FLASH_MS, HAND_TARGET_TRAVEL_MS, ABILITY_SHOWCASE_MS, SET_LAND_MS, SEQ_BEAT_MS } from './gameStore';
import { COALITION_DECK, createInitialState, DECK_SIZE } from './cardData';
import type { GameState, Card, OppSlotId } from './types';
import { effectiveStats } from './combatStats';
import { heroCanAttack, opponentEffectiveStats } from './combatStats';
import { counterAbility } from '../abilities/counters';
import { registerVolleyPlanner } from './dicePhysics';

/** Build a store with a deterministic hand (cards removed from the deck). */
function storeWithHand(hand: GameState['cardsById'][string]['id'][]) {
  const base = createInitialState();
  return createGameStore({
    ...base,
    hand: [...hand],
    deck: base.deck.filter((id) => !hand.includes(id)),
    // Cards can only be set during Main; put drop tests in the Main phase.
    phase: 'main',
  });
}

/**
 * Seed a single opponent A-card onto an opponent board slot for combat tests.
 * The opponent board now starts EMPTY (Slice 4 retired the dummy seeds), so
 * player-attack tests must place a target explicitly. Returns a partial state
 * to spread into createGameStore.
 */
function withOpponent(base: GameState, slot: OppSlotId, card?: Partial<Card>): Partial<GameState> {
  const id = `opp-${slot}`;
  const full = {
    id, type: 'A', name: 'Test Sentinel', cost: 4, hp: 4000, dmg: 1600, acc: 120, rarity: 'Epic',
    effect: '', flavor: '', ...card,
  } as Card;
  return {
    opponentBoard: { ...base.opponentBoard, [slot]: id },
    opponentCards: { ...base.opponentCards, [id]: full },
  };
}

describe('P2-S02/S08 game store actions', () => {
  it('drawCard moves the top deck card into the hand', () => {
    const store = createGameStore();
    const topId = store.getState().deck.at(-1)!;
    store.getState().drawCard();
    const s = store.getState();
    expect(s.deck).toHaveLength(DECK_SIZE - 1);
    expect(s.hand).toEqual([topId]);
  });

  it('drawCard is a no-op on an empty deck', () => {
    const store = createGameStore({ ...createInitialState(), deck: [] });
    store.getState().drawCard();
    expect(store.getState().hand).toEqual([]);
  });

  it('draws in top-of-deck order across multiple draws', () => {
    const store = createGameStore();
    const deck = [...store.getState().deck];
    store.getState().drawCard();
    store.getState().drawCard();
    expect(store.getState().hand).toEqual([deck.at(-1), deck.at(-2)]);
  });

  it('beginDrag only works for a card in hand and when not already dragging', () => {
    const store = storeWithHand(['card-hero-6']);

    store.getState().beginDrag('card-ability-1'); // not in hand
    expect(store.getState().dragging).toBeNull();

    store.getState().beginDrag('card-hero-6');
    expect(store.getState().dragging?.cardId).toBe('card-hero-6');

    // second beginDrag ignored while dragging
    store.getState().beginDrag('card-hero-6');
    expect(store.getState().dragging?.cardId).toBe('card-hero-6');
  });

  it('dropCard on a matching empty slot moves the card hand -> board', () => {
    const store = storeWithHand(['card-hero-6']);
    store.getState().beginDrag('card-hero-6');
    store.getState().dropCard('card-hero-6', 'A2');

    const s = store.getState();
    expect(s.board.A2).toBe('card-hero-6');
    expect(s.hand).not.toContain('card-hero-6');
    expect(s.dragging).toBeNull();
  });

  it('dropCard on a wrong-type slot returns the card to the hand', () => {
    const store = storeWithHand(['card-hero-6']);
    store.getState().beginDrag('card-hero-6');
    store.getState().dropCard('card-hero-6', 'B1'); // wrong type

    const s = store.getState();
    expect(s.board.B1).toBeNull();
    expect(s.hand).toContain('card-hero-6');
    expect(s.dragging).toBeNull();
  });

  it('dropCard on a filled slot returns the card to the hand', () => {
    const store = storeWithHand(['card-hero-6', 'card-hero-7']);
    store.getState().beginDrag('card-hero-6');
    store.getState().dropCard('card-hero-6', 'A3');

    store.getState().beginDrag('card-hero-7');
    store.getState().dropCard('card-hero-7', 'A3'); // occupied

    const s = store.getState();
    expect(s.board.A3).toBe('card-hero-6');
    expect(s.hand).toContain('card-hero-7');
    expect(s.dragging).toBeNull();
  });

  it('dropCard blocks a C card when its linked A slot is empty', () => {
    const store = storeWithHand(['card-equipment-1']);
    store.getState().beginDrag('card-equipment-1');
    store.getState().dropCard('card-equipment-1', 'C1'); // A1 is empty -> illegal

    const s = store.getState();
    expect(s.board.C1).toBeNull();
    expect(s.hand).toContain('card-equipment-1');
    expect(s.dragging).toBeNull();
  });

  it('dropCard sets a C card on its linked A column (no random stat buff)', () => {
    vi.useFakeTimers();
    const store = storeWithHand(['card-hero-6', 'card-equipment-1']);
    store.getState().beginDrag('card-hero-6');
    store.getState().dropCard('card-hero-6', 'A1');
    vi.advanceTimersByTime(5000); // input waits for the summon showcase

    store.getState().beginDrag('card-equipment-1');
    store.getState().dropCard('card-equipment-1', 'C1'); // now legal: A1 occupied
    vi.useRealTimers();

    const s = store.getState();
    expect(s.board.C1).toBe('card-equipment-1');
    expect(s.cardsById['card-equipment-1']).not.toHaveProperty('buff');
  });

  it('dropCard starts a summon reveal that clears after the showcase window', () => {
    vi.useFakeTimers();
    const store = storeWithHand(['card-hero-6']);
    store.getState().beginDrag('card-hero-6');
    store.getState().dropCard('card-hero-6', 'A2');

    // Card is placed immediately, and the transient summon points at it.
    expect(store.getState().board.A2).toBe('card-hero-6');
    expect(store.getState().summon).toEqual({ cardId: 'card-hero-6', slotId: 'A2' });

    vi.advanceTimersByTime(SUMMON_SHOWCASE_MS + SET_LAND_MS);
    expect(store.getState().summon).toBeNull();
    vi.useRealTimers();
  });

  it('an invalid drop does not start a summon reveal', () => {
    const store = storeWithHand(['card-hero-6']);
    store.getState().beginDrag('card-hero-6');
    store.getState().dropCard('card-hero-6', 'B1'); // wrong type
    expect(store.getState().summon).toBeNull();
  });

  it('a level-3 A card cannot be dropped with no materials (stays in hand, no prompt)', () => {
    // card-hero-40 is level 3; nothing on the board to tribute.
    const store = storeWithHand(['card-hero-40']);
    store.getState().beginDrag('card-hero-40');
    store.getState().dropCard('card-hero-40', 'A2');
    const s = store.getState();
    expect(s.board.A2).toBeNull();
    expect(s.hand).toContain('card-hero-40');
    expect(s.pendingTribute).toBeNull();
    expect(s.dragging).toBeNull();
  });

  it('dropping a level-3 A card with valid materials opens the tribute prompt (card held in hand)', () => {
    const base = createInitialState();
    const store = createGameStore({
      ...base,
      hand: ['card-hero-40'], // level 3
      deck: base.deck.filter((id) => !['card-hero-40', 'card-hero-1', 'card-hero-17'].includes(id)),
      // card-hero-1 = level 1, card-hero-17 = level 2 → sum 3.
      board: { ...base.board, A1: 'card-hero-1', A2: 'card-hero-17' },
      phase: 'main',
    });
    store.getState().beginDrag('card-hero-40');
    store.getState().dropCard('card-hero-40', 'A3'); // drop opens the picker
    const s = store.getState();
    expect(s.pendingTribute).toEqual({ cardId: 'card-hero-40' });
    expect(s.hand).toContain('card-hero-40'); // still in hand until confirmed
    expect(s.dragging).toBeNull();
  });

  it('confirming a tribute sends materials (and linked C) to replen, then a chosen slot summons the card', () => {
    const base = createInitialState();
    const store = createGameStore({
      ...base,
      hand: ['card-hero-40'],
      deck: base.deck.filter(
        (id) => !['card-hero-40', 'card-hero-1', 'card-hero-17', 'card-equipment-1'].includes(id),
      ),
      board: { ...base.board, A1: 'card-hero-1', A2: 'card-hero-17', C1: 'card-equipment-1' },
      phase: 'main',
    });
    store.getState().beginDrag('card-hero-40');
    store.getState().dropCard('card-hero-40', 'A3');
    store.getState().confirmTributeSummon(['A1', 'A2']); // levels 1 + 2 = 3

    // Materials are gone and the card now awaits slot selection (still in hand).
    let s = store.getState();
    expect(s.board.A1).toBeNull();
    expect(s.board.A2).toBeNull();
    expect(s.board.C1).toBeNull(); // linked C tributed too
    expect(s.replen).toEqual(expect.arrayContaining(['card-hero-1', 'card-hero-17', 'card-equipment-1']));
    expect(s.pendingTribute).toBeNull();
    expect(s.pendingSummon).toMatchObject({ cardId: 'card-hero-40', setKind: 'replen', materials: 2 });
    expect(s.hand).toContain('card-hero-40'); // not placed until a slot is picked

    // Pick an open slot — now the card is summoned there.
    store.getState().placePendingSummon('A3');
    s = store.getState();
    expect(s.board.A3).toBe('card-hero-40');
    expect(s.hand).not.toContain('card-hero-40');
    expect(s.pendingSummon).toBeNull();
  });

  it('a tribute can keep 1 material Equipment, which moves onto the new Hero (a Weapon lets it attack)', () => {
    const base = createInitialState();
    const weapon = Object.values(base.cardsById).find((c) => c.type === 'C' && c.subType === 'Weapon')!.id;
    const other = Object.values(base.cardsById).find((c) => c.type === 'C' && c.id !== weapon)!.id;
    const store = createGameStore({
      ...base,
      hand: ['card-hero-40'],
      deck: base.deck.filter((id) => !['card-hero-40', 'card-hero-1', 'card-hero-17', weapon, other].includes(id)),
      board: { ...base.board, A1: 'card-hero-1', A2: 'card-hero-17', C1: weapon, C2: other },
      phase: 'main',
    });
    store.getState().beginDrag('card-hero-40');
    store.getState().dropCard('card-hero-40', 'A3');
    store.getState().confirmTributeSummon(['A1', 'A2'], 'C1');
    let s = store.getState();
    expect(s.replen).toEqual(expect.arrayContaining(['card-hero-1', 'card-hero-17', other]));
    expect(s.replen).not.toContain(weapon);

    store.getState().placePendingSummon('A3');
    s = store.getState();
    expect(s.board.A3).toBe('card-hero-40');
    expect(s.board.C3).toBe(weapon);
    expect(s.board.C1).toBeNull();
    expect(heroCanAttack(s, 'player', 'A3')).toBe(true);
  });

  it('a keep slot outside the materials is ignored', () => {
    const base = createInitialState();
    const store = createGameStore({
      ...base,
      hand: ['card-hero-40'],
      deck: base.deck.filter((id) => !['card-hero-40', 'card-hero-1', 'card-hero-17', 'card-hero-4', 'card-equipment-1'].includes(id)),
      board: { ...base.board, A1: 'card-hero-1', A2: 'card-hero-17', A4: 'card-hero-4', C4: 'card-equipment-1' },
      phase: 'main',
    });
    store.getState().beginDrag('card-hero-40');
    store.getState().dropCard('card-hero-40', 'A3');
    store.getState().confirmTributeSummon(['A1', 'A2'], 'C4');
    expect(store.getState().pendingSummon?.keptEquip).toBeUndefined();
    expect(store.getState().board.C4).toBe('card-equipment-1');
  });

  it('confirming a COMMANDER tribute sends materials (and linked C) to the graveyard', () => {
    const base = createInitialState();
    const store = createGameStore({
      ...base,
      hand: ['card-hero-56'], // Commander (level 4)
      deck: base.deck.filter(
        (id) => !['card-hero-56', 'card-hero-17', 'card-hero-21', 'card-equipment-1'].includes(id),
      ),
      board: { ...base.board, A1: 'card-hero-17', A2: 'card-hero-21', C1: 'card-equipment-1' },
      phase: 'main',
    });
    store.getState().beginDrag('card-hero-56');
    store.getState().dropCard('card-hero-56', 'A3');
    store.getState().confirmTributeSummon(['A1', 'A2']); // levels 2 + 2 = 4
    store.getState().placePendingSummon('A3');

    const s = store.getState();
    expect(s.board.A3).toBe('card-hero-56'); // commander summoned
    expect(s.board.A1).toBeNull();
    expect(s.board.A2).toBeNull();
    expect(s.board.C1).toBeNull();
    // Commander materials go to the graveyard, NOT the replen.
    expect(s.graveyard).toEqual(
      expect.arrayContaining(['card-hero-17', 'card-hero-21', 'card-equipment-1']),
    );
    expect(s.replen).not.toEqual(expect.arrayContaining(['card-hero-17']));
    expect(s.pendingTribute).toBeNull();
    expect(s.pendingSummon).toBeNull();
  });

  it('Replen Sets a level-3 Hero with two level-2 materials (4 ≥ 3)', () => {
    const base = createInitialState();
    const store = createGameStore({
      ...base,
      hand: ['card-hero-40'],
      deck: base.deck.filter((id) => !['card-hero-40', 'card-hero-17', 'card-hero-21'].includes(id)),
      board: { ...base.board, A1: 'card-hero-17', A2: 'card-hero-21' },
      phase: 'main',
    });
    store.getState().beginDrag('card-hero-40');
    store.getState().dropCard('card-hero-40', 'A3');
    store.getState().confirmTributeSummon(['A1', 'A2']); // levels 2 + 2 = 4 ≥ 3
    store.getState().placePendingSummon('A3');

    const s = store.getState();
    expect(s.board.A3).toBe('card-hero-40');
    expect(s.replen).toEqual(expect.arrayContaining(['card-hero-17', 'card-hero-21']));
  });

  it('confirming with materials that do not sum to the level is a no-op', () => {
    const base = createInitialState();
    const store = createGameStore({
      ...base,
      hand: ['card-hero-40'],
      deck: base.deck.filter((id) => !['card-hero-40', 'card-hero-1', 'card-hero-17'].includes(id)),
      board: { ...base.board, A1: 'card-hero-1', A2: 'card-hero-17' },
      phase: 'main',
    });
    store.getState().beginDrag('card-hero-40');
    store.getState().dropCard('card-hero-40', 'A3');
    store.getState().confirmTributeSummon(['A2']); // level 2 ≠ 3

    const s = store.getState();
    expect(s.board.A3).toBeNull();
    expect(s.board.A2).toBe('card-hero-17'); // material untouched
    expect(s.pendingTribute).not.toBeNull(); // prompt still open
  });

  it('cancelTributeSummon clears the prompt and leaves the card in hand', () => {
    const base = createInitialState();
    const store = createGameStore({
      ...base,
      hand: ['card-hero-40'],
      deck: base.deck.filter((id) => !['card-hero-40', 'card-hero-1', 'card-hero-17'].includes(id)),
      board: { ...base.board, A1: 'card-hero-1', A2: 'card-hero-17' },
      phase: 'main',
    });
    store.getState().beginDrag('card-hero-40');
    store.getState().dropCard('card-hero-40', 'A3');
    store.getState().cancelTributeSummon();

    const s = store.getState();
    expect(s.pendingTribute).toBeNull();
    expect(s.hand).toContain('card-hero-40');
    expect(s.board.A3).toBeNull();
  });

  it('a level-3 A card can be tribute-summoned even when all 4 A slots are full', () => {
    // The bug: with every A slot occupied there is no empty slot to drop onto,
    // but tribute materials free up a slot, so the summon must still be possible.
    const base = createInitialState();
    const store = createGameStore({
      ...base,
      hand: ['card-hero-40'], // level 3
      deck: base.deck.filter(
        (id) => !['card-hero-40', 'card-hero-1', 'card-hero-17', 'card-hero-4', 'card-hero-5'].includes(id),
      ),
      // All four A slots filled; A1 (lvl1) + A2 (lvl2) sum to 3.
      board: {
        ...base.board,
        A1: 'card-hero-1',
        A2: 'card-hero-17',
        A3: 'card-hero-4',
        A4: 'card-hero-5',
      },
      phase: 'main',
    });
    store.getState().beginDrag('card-hero-40');
    // Drop lands on an occupied column — still opens the picker (materials free a slot).
    store.getState().dropCard('card-hero-40', 'A1');
    expect(store.getState().pendingTribute).toEqual({ cardId: 'card-hero-40' });

    store.getState().confirmTributeSummon(['A1', 'A2']); // frees A1 and A2
    expect(store.getState().pendingSummon).toMatchObject({ cardId: 'card-hero-40', setKind: 'replen', materials: 2 });

    // A freed slot is now a legal target.
    store.getState().placePendingSummon('A1');
    const s = store.getState();
    expect(s.board.A1).toBe('card-hero-40');
    expect(s.board.A2).toBeNull();
    expect(s.pendingSummon).toBeNull();
    expect(s.hand).not.toContain('card-hero-40');
  });

  it('placePendingSummon ignores an occupied slot and only lands on an empty A slot', () => {
    const base = createInitialState();
    const store = createGameStore({
      ...base,
      hand: ['card-hero-10'],
      deck: base.deck.filter((id) => !['card-hero-10', 'card-hero-1', 'card-hero-6'].includes(id)),
      board: { ...base.board, A1: 'card-hero-1', A2: 'card-hero-6', A4: 'card-hero-7' },
      pendingSummon: { cardId: 'card-hero-10' },
      phase: 'main',
    });
    // A4 is occupied — no-op; A3 is empty — lands.
    store.getState().placePendingSummon('A4');
    expect(store.getState().board.A4).toBe('card-hero-7');
    expect(store.getState().pendingSummon).not.toBeNull();
    store.getState().placePendingSummon('A3');
    expect(store.getState().board.A3).toBe('card-hero-10');
    expect(store.getState().pendingSummon).toBeNull();
  });

  it('dragging the pending summon card onto an open slot places it (no re-tribute)', () => {
    const base = createInitialState();
    const store = createGameStore({
      ...base,
      hand: ['card-hero-10'],
      deck: base.deck.filter((id) => !['card-hero-10', 'card-hero-1'].includes(id)),
      board: { ...base.board, A1: 'card-hero-1' },
      pendingSummon: { cardId: 'card-hero-10' },
      phase: 'main',
    });
    store.getState().beginDrag('card-hero-10');
    store.getState().dropCard('card-hero-10', 'A2'); // open A slot
    const s = store.getState();
    expect(s.board.A2).toBe('card-hero-10');
    expect(s.pendingSummon).toBeNull();
    expect(s.pendingTribute).toBeNull(); // did NOT reopen the material picker
    expect(s.dragging).toBeNull();
  });

  it('dropCard with no slot returns the card to the hand in its original order', () => {
    const store = storeWithHand(['card-hero-6', 'card-ability-1']);
    const handBefore = [...store.getState().hand];

    store.getState().beginDrag('card-hero-6');
    store.getState().dropCard('card-hero-6', null);

    expect(store.getState().hand).toEqual(handBefore);
    expect(store.getState().dragging).toBeNull();
  });

  it('autoPlaceCard quick-sets a hand card into the first legal slot', () => {
    const store = storeWithHand(['card-hero-6']);
    store.getState().autoPlaceCard('card-hero-6');
    const s = store.getState();
    // A cards fill A1 first (board order).
    expect(s.board.A1).toBe('card-hero-6');
    expect(s.hand).not.toContain('card-hero-6');
  });

  it('locks player input while a summon showcase plays, then unlocks', () => {
    vi.useFakeTimers();
    const store = storeWithHand(['card-hero-6', 'card-hero-7']);
    store.getState().autoPlaceCard('card-hero-6');
    store.getState().autoPlaceCard('card-hero-7'); // blocked: showcase still playing
    store.getState().beginDrag('card-hero-7');
    expect(store.getState().board.A2).toBeNull();
    expect(store.getState().dragging).toBeNull();
    vi.advanceTimersByTime(5000);
    store.getState().autoPlaceCard('card-hero-7');
    expect(store.getState().board.A2).toBe('card-hero-7');
    vi.useRealTimers();
  });

  it('autoPlaceCard fills the NEXT free slot when earlier ones are taken', () => {
    vi.useFakeTimers();
    const store = storeWithHand(['card-hero-6', 'card-hero-7']);
    store.getState().autoPlaceCard('card-hero-6'); // -> A1
    vi.advanceTimersByTime(5000);
    store.getState().autoPlaceCard('card-hero-7'); // -> A2 (A1 now taken)
    vi.useRealTimers();
    const s = store.getState();
    expect(s.board.A1).toBe('card-hero-6');
    expect(s.board.A2).toBe('card-hero-7');
  });

  it('autoPlaceCard does nothing when the card has no legal slot (C with no A)', () => {
    const store = storeWithHand(['card-equipment-1']);
    const handBefore = [...store.getState().hand];
    store.getState().autoPlaceCard('card-equipment-1'); // no A card on field -> illegal
    expect(store.getState().hand).toEqual(handBefore);
    expect(Object.values(store.getState().board).every((v) => v !== 'card-equipment-1')).toBe(true);
  });

  it('autoPlaceCard is blocked outside the Main phase', () => {
    const base = createInitialState();
    const store = createGameStore({
      ...base,
      hand: ['card-hero-6'],
      deck: base.deck.filter((id) => id !== 'card-hero-6'),
      phase: 'battle',
    });
    store.getState().autoPlaceCard('card-hero-6');
    expect(store.getState().hand).toContain('card-hero-6');
  });

  it('updateDrag and hoverSlot record drag details', () => {
    const store = storeWithHand(['card-hero-6']);
    store.getState().beginDrag('card-hero-6');
    store.getState().updateDrag([1, 0, 2]);
    store.getState().hoverSlot('C3');

    const d = store.getState().dragging!;
    expect(d.projectedPoint).toEqual([1, 0, 2]);
    expect(d.hoveredSlotId).toBe('C3');
  });

  it('returnToHand cancels the drag without moving the card', () => {
    const store = storeWithHand(['card-hero-6']);
    store.getState().beginDrag('card-hero-6');
    store.getState().returnToHand('card-hero-6');

    expect(store.getState().dragging).toBeNull();
    expect(store.getState().hand).toContain('card-hero-6');
  });

  it('hoverCard raises a hand card and clears with null', () => {
    const store = storeWithHand(['card-hero-6']);

    store.getState().hoverCard('card-hero-6');
    expect(store.getState().hoveredCardId).toBe('card-hero-6');

    store.getState().hoverCard(null);
    expect(store.getState().hoveredCardId).toBeNull();
  });

  it('hoverCard ignores cards not in hand and clears hover while dragging', () => {
    const store = storeWithHand(['card-hero-6']);

    // A card that isn't in the hand cannot be hovered.
    store.getState().hoverCard('card-ability-1');
    expect(store.getState().hoveredCardId).toBeNull();

    // Starting a drag clears any hover, and hover is refused mid-drag.
    store.getState().hoverCard('card-hero-6');
    store.getState().beginDrag('card-hero-6');
    expect(store.getState().hoveredCardId).toBeNull();
    store.getState().hoverCard('card-hero-6');
    expect(store.getState().hoveredCardId).toBeNull();
  });
});

describe('P3-S02 card selection (inspection)', () => {
  it('selects a card that is in the hand', () => {
    const store = storeWithHand(['card-hero-6']);
    store.getState().selectCard('card-hero-6');
    expect(store.getState().selectedCardId).toBe('card-hero-6');
  });

  it('selects a card that is on the board', () => {
    const base = createInitialState();
    const store = createGameStore({
      ...base,
      board: { ...base.board, C3: 'card-equipment-1' },
    });
    store.getState().selectCard('card-equipment-1');
    expect(store.getState().selectedCardId).toBe('card-equipment-1');
  });

  it('selects a card that is in a pile (deck/graveyard/replen), e.g. via pile search', () => {
    const store = createGameStore();
    // card-ability-1 is still in the deck; pile search lets it be inspected.
    const deckCard = store.getState().deck[0];
    store.getState().selectCard(deckCard);
    expect(store.getState().selectedCardId).toBe(deckCard);
  });

  it('ignores a card id that does not exist', () => {
    const store = storeWithHand(['card-hero-6']);
    store.getState().selectCard('card-does-not-exist');
    expect(store.getState().selectedCardId).toBeNull();
  });

  it('closes the panel when passed null', () => {
    const store = storeWithHand(['card-hero-6']);
    store.getState().selectCard('card-hero-6');
    expect(store.getState().selectedCardId).toBe('card-hero-6');
    store.getState().selectCard(null);
    expect(store.getState().selectedCardId).toBeNull();
  });

  it('switches selection from one card to another', () => {
    const store = storeWithHand(['card-hero-6', 'card-ability-1']);
    store.getState().selectCard('card-hero-6');
    store.getState().selectCard('card-ability-1');
    expect(store.getState().selectedCardId).toBe('card-ability-1');
  });
});

describe('P3-S03 destroy (send occupied zone card -> graveyard)', () => {
  it('sends the A card and its linked C card to the graveyard and clears the slots', () => {
    const base = createInitialState();
    const store = createGameStore({
      ...base,
      board: { ...base.board, A2: 'card-hero-7', C2: 'card-equipment-2' },
    });
    store.getState().destroyZoneA();
    const s = store.getState();
    expect(s.board.A2).toBeNull();
    expect(s.board.C2).toBeNull();
    expect(s.graveyard).toContain('card-hero-7');
    expect(s.graveyard).toContain('card-equipment-2');
    expect(s.graveyard).toHaveLength(2);
  });

  it('sends only the A card when the linked C slot is empty', () => {
    const base = createInitialState();
    const store = createGameStore({
      ...base,
      board: { ...base.board, A1: 'card-hero-6' },
    });
    store.getState().destroyZoneA();
    const s = store.getState();
    expect(s.board.A1).toBeNull();
    expect(s.graveyard).toEqual(['card-hero-6']);
  });

  it('destroyZoneA is a no-op when no Zone A slot is occupied', () => {
    const base = createInitialState();
    const store = createGameStore({
      ...base,
      board: { ...base.board, C1: 'card-equipment-1' },
    });
    store.getState().destroyZoneA();
    const s = store.getState();
    expect(s.board.C1).toBe('card-equipment-1');
    expect(s.graveyard).toEqual([]);
  });

  it('appends to the graveyard across repeated attacks (stacking order preserved)', () => {
    const base = createInitialState();
    const store = createGameStore({
      ...base,
      board: { ...base.board, A1: 'card-hero-6', A2: 'card-hero-7' },
    });
    store.getState().destroyZoneA();
    store.getState().destroyZoneA();
    const s = store.getState();
    expect(s.graveyard).toHaveLength(2);
    expect(s.graveyard).toContain('card-hero-6');
    expect(s.graveyard).toContain('card-hero-7');
    expect(s.board.A1).toBeNull();
    expect(s.board.A2).toBeNull();
  });

  it('destroyZoneB sends the occupied B card to the graveyard (no links)', () => {
    const base = createInitialState();
    const store = createGameStore({
      ...base,
      board: { ...base.board, B3: 'card-ability-3', A3: 'card-hero-1', C3: 'card-equipment-3' },
    });
    store.getState().destroyZoneB();
    const s = store.getState();
    expect(s.board.B3).toBeNull();
    // Zone B has no links: the A3/C3 pair is untouched.
    expect(s.board.A3).toBe('card-hero-1');
    expect(s.board.C3).toBe('card-equipment-3');
    expect(s.graveyard).toEqual(['card-ability-3']);
  });

  it('destroyZoneB is a no-op when no Zone B slot is occupied', () => {
    const base = createInitialState();
    const store = createGameStore({
      ...base,
      board: { ...base.board, A1: 'card-hero-6' },
    });
    store.getState().destroyZoneB();
    const s = store.getState();
    expect(s.board.A1).toBe('card-hero-6');
    expect(s.graveyard).toEqual([]);
  });
});

describe('P3-S04 replen (send cards to the replenish pile)', () => {
  it('replenZoneA sends the A card and its linked C card to replen and clears the slots', () => {
    const base = createInitialState();
    const store = createGameStore({
      ...base,
      board: { ...base.board, A4: 'card-hero-10', C4: 'card-equipment-4' },
    });
    store.getState().replenZoneA();
    const s = store.getState();
    expect(s.board.A4).toBeNull();
    expect(s.board.C4).toBeNull();
    expect(s.replen).toContain('card-hero-10');
    expect(s.replen).toContain('card-equipment-4');
    expect(s.replen).toHaveLength(2);
    // Nothing went to the graveyard.
    expect(s.graveyard).toEqual([]);
  });

  it('replenZoneA is a no-op when no Zone A slot is occupied', () => {
    const store = createGameStore(createInitialState());
    store.getState().replenZoneA();
    expect(store.getState().replen).toEqual([]);
  });

  it('disturbDeck sends the top card of the deck to replen', () => {
    const store = createGameStore();
    const startLen = store.getState().deck.length;
    const topId = store.getState().deck.at(-1)!;
    store.getState().disturbDeck();
    const s = store.getState();
    expect(s.deck).toHaveLength(startLen - 1);
    expect(s.deck).not.toContain(topId);
    expect(s.replen).toEqual([topId]);
  });

  it('disturbDeck is a no-op on an empty deck', () => {
    const store = createGameStore({ ...createInitialState(), deck: [] });
    store.getState().disturbDeck();
    expect(store.getState().replen).toEqual([]);
  });
});

describe('P3-S05 shuffle (animated deck reshuffle)', () => {
  it('shuffleDeck spreads immediately then collapses to a permutation', () => {
    vi.useFakeTimers();
    try {
      const store = createGameStore();
      const before = [...store.getState().deck];

      store.getState().shuffleDeck();
      // Spread phase is active right away.
      expect(store.getState().deckSpread).toBe(true);

      vi.runAllTimers();
      const after = store.getState().deck;
      expect(store.getState().deckSpread).toBe(false);
      expect(after).toHaveLength(before.length);
      expect([...after].sort()).toEqual([...before].sort());
    } finally {
      vi.useRealTimers();
    }
  });

  it('ignores a second shuffle while one is already running', () => {
    vi.useFakeTimers();
    try {
      const store = createGameStore();
      store.getState().shuffleDeck();
      expect(store.getState().deckSpread).toBe(true);
      // Second call is a no-op (does not throw, stays spreading).
      store.getState().shuffleDeck();
      expect(store.getState().deckSpread).toBe(true);
      vi.runAllTimers();
      expect(store.getState().deckSpread).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('replenIntoDeck folds the replen pile into the deck then shuffles', () => {
    vi.useFakeTimers();
    try {
      const base = createInitialState();
      const store = createGameStore({ ...base, replen: ['card-hero-6', 'card-ability-1'] });
      const deckLen = store.getState().deck.length;

      store.getState().replenIntoDeck();
      // Cards moved synchronously; replen emptied; spread begins.
      expect(store.getState().replen).toEqual([]);
      expect(store.getState().deck).toHaveLength(deckLen + 2);
      expect(store.getState().deck).toContain('card-hero-6');
      expect(store.getState().deckSpread).toBe(true);

      vi.runAllTimers();
      expect(store.getState().deckSpread).toBe(false);
      expect(store.getState().deck).toHaveLength(deckLen + 2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('graveyardIntoDeck routes the graveyard into the replen pile (shuffled)', () => {
    const base = createInitialState();
    const store = createGameStore({ ...base, graveyard: ['card-equipment-1'] });
    const replenLen = store.getState().replen.length;
    const deckLen = store.getState().deck.length;

    store.getState().graveyardIntoDeck();
    expect(store.getState().graveyard).toEqual([]);
    // Routes through replen, not the deck itself; replen folds into the deck at End.
    expect(store.getState().replen).toContain('card-equipment-1');
    expect(store.getState().replen).toHaveLength(replenLen + 1);
    expect(store.getState().deck).toHaveLength(deckLen);
  });

  it('handIntoDeck returns the hand to the deck (clearing hover) then shuffles', () => {
    vi.useFakeTimers();
    try {
      const base = createInitialState();
      const store = createGameStore({
        ...base,
        hand: ['card-hero-6', 'card-hero-7'],
        deck: base.deck.filter((id) => id !== 'card-hero-6' && id !== 'card-hero-7'),
        hoveredCardId: 'card-hero-6',
      });
      const deckLen = store.getState().deck.length;

      store.getState().handIntoDeck();
      expect(store.getState().hand).toEqual([]);
      expect(store.getState().hoveredCardId).toBeNull();
      expect(store.getState().deck).toHaveLength(deckLen + 2);
      expect(store.getState().deck).toContain('card-hero-6');

      vi.runAllTimers();
      expect(store.getState().deckSpread).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('pile-search pop-up state', () => {
  it('openPileSearch opens a pile and closePileSearch clears it', () => {
      const store = createGameStore();
      expect(store.getState().pileSearch).toBeNull();
      store.getState().openPileSearch('graveyard');
      expect(store.getState().pileSearch).toBe('graveyard');
      store.getState().openPileSearch('replen');
      expect(store.getState().pileSearch).toBe('replen');
      store.getState().closePileSearch();
      expect(store.getState().pileSearch).toBeNull();
  });
});

describe('P4 turn / phase mechanics', () => {
  it('beginDrawPhase draws up to the hand target then auto-advances to Main', () => {
    vi.useFakeTimers();
    try {
      const base = createInitialState();
      // Start with 5 in hand (like the opening deal), draw phase should top to 6.
      const hand = base.deck.slice(-5);
      const store = createGameStore({
        ...base,
        hand: [...hand],
        deck: base.deck.slice(0, -5),
      });

      store.getState().beginDrawPhase();
      expect(store.getState().phase).toBe('draw');
      expect(store.getState().phaseAnnounce).toBe(1);
      expect(store.getState().hand).toHaveLength(6);

      // After the dwell it auto-advances to Main.
      vi.runAllTimers();
      expect(store.getState().phase).toBe('main');
      expect(store.getState().phaseAnnounce).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('Draw phase draws exactly 1 when the hand is already at or above the target', () => {
    vi.useFakeTimers();
    try {
      const base = createInitialState();
      const hand = base.deck.slice(-6);
      const store = createGameStore({
        ...base,
        hand: [...hand],
        deck: base.deck.slice(0, -6),
      });

      store.getState().beginDrawPhase();
      expect(store.getState().hand).toHaveLength(7);
      vi.runAllTimers();
      expect(store.getState().phase).toBe('main');
    } finally {
      vi.useRealTimers();
    }
  });

  it('phases auto-advance Main -> Battle -> Resolution -> End, and End auto-hands off to the opponent', () => {
    vi.useFakeTimers();
    try {
      const store = createGameStore({ ...createInitialState(), phase: 'main', turn: 2 });

      store.getState().advancePhase();
      expect(store.getState().phase).toBe('battle');

      store.getState().advancePhase(); // battle -> resolution
      expect(store.getState().phase).toBe('resolution');

      // With no attackers, Resolution auto-advances to End after a short beat.
      vi.advanceTimersByTime(RESOLUTION_ROLL_DELAY_MS + 400);
      expect(store.getState().phase).toBe('end');
      expect(store.getState().activePlayer).toBe('player');

      const turnBefore = store.getState().turn;
      // End auto-advances after its dwell, handing control to the opponent.
      vi.advanceTimersByTime(END_PHASE_DWELL_MS);
      expect(store.getState().activePlayer).toBe('opponent');
      expect(store.getState().turn).toBe(turnBefore + 1);
      expect(store.getState().phase).toBe('draw');
    } finally {
      vi.useRealTimers();
    }
  });

  it('the opponent auto-plays a full turn then hands control back to the player', () => {
    vi.useFakeTimers();
    try {
      const base = createInitialState();
      const store = createGameStore({ ...base, phase: 'end', activePlayer: 'player' });
      const turnBefore = store.getState().turn;

      store.getState().advancePhase(); // end -> opponent turn
      expect(store.getState().activePlayer).toBe('opponent');
      expect(store.getState().turn).toBe(turnBefore + 1);

      // Player input is ignored while the opponent is playing.
      store.getState().advancePhase();
      expect(store.getState().activePlayer).toBe('opponent');

      // Let the opponent step through all five phases and hand back.
      vi.runAllTimers();
      expect(store.getState().activePlayer).toBe('player');
      expect(store.getState().turn).toBe(turnBefore + 2);
      // The player's Draw auto-advances to Main once control returns.
      expect(store.getState().phase).toBe('main');
    } finally {
      vi.useRealTimers();
    }
  });

  it('CPU speed-up runs the opponent turn faster without changing player pacing', () => {
    vi.useFakeTimers();
    try {
      const base = createInitialState();
      const oppTurnMs = (speed: number) => {
        const store = createGameStore(
          { ...base, phase: 'end', activePlayer: 'player', opponentHand: [], opponentDeck: [] },
          { cpuSpeed: () => speed },
        );
        store.getState().advancePhase(); // end -> opponent turn
        let ms = 0;
        while (store.getState().activePlayer === 'opponent' && ms < 60_000) {
          vi.advanceTimersByTime(50);
          ms += 50;
        }
        expect(store.getState().activePlayer).toBe('player');
        // Back on the player's turn the Draw dwell is unscaled.
        expect(store.getState().phase).toBe('draw');
        vi.advanceTimersByTime(DRAW_PHASE_DWELL_MS / 2);
        expect(store.getState().phase).toBe('draw');
        return ms;
      };
      const normal = oppTurnMs(1);
      const fast = oppTurnMs(3);
      expect(normal).toBeGreaterThan(END_PHASE_DWELL_MS);
      expect(fast).toBeLessThanOrEqual(Math.ceil(normal / 3 / 50) * 50 + 50);
    } finally {
      vi.useRealTimers();
    }
  });

  it('advancePhase is a no-op during the Draw phase (Draw auto-advances)', () => {
    const store = createGameStore({ ...createInitialState(), phase: 'draw' });
    store.getState().advancePhase();
    expect(store.getState().phase).toBe('draw');
  });

  it('End phase discards non-continuous B cards and keeps continuous ones', () => {
    vi.useFakeTimers();
    try {
      const base = createInitialState();
      const store = createGameStore({
        ...base,
        phase: 'battle',
        board: {
          ...base.board,
          B1: 'card-ability-1', // not continuous (timing Main)
          B3: 'card-ability-12', // continuous (timing Cont.)
        },
      });

      store.getState().advancePhase(); // battle -> resolution
      vi.advanceTimersByTime(RESOLUTION_ROLL_DELAY_MS + 400); // -> end (runEndPhase), before hand-off
      const s = store.getState();
      expect(s.phase).toBe('end');
      expect(s.board.B1).toBeNull();
      expect(s.graveyard).toContain('card-ability-1');
      expect(s.board.B3).toBe('card-ability-12');
      expect(s.graveyard).not.toContain('card-ability-12');
    } finally {
      vi.useRealTimers();
    }
  });

  it('End phase shuffles the replen pile back into the deck', () => {
    vi.useFakeTimers();
    try {
      const base = createInitialState();
      const store = createGameStore({
        ...base,
        phase: 'battle',
        replen: ['card-hero-6'],
      });
      const deckLen = store.getState().deck.length;

      store.getState().advancePhase(); // battle -> resolution
      vi.advanceTimersByTime(RESOLUTION_ROLL_DELAY_MS + SHUFFLE_SPREAD_MS + 400); // -> end, replen folds in + shuffle completes (before hand-off)
      expect(store.getState().replen).toEqual([]);
      expect(store.getState().deck).toContain('card-hero-6');
      expect(store.getState().deck).toHaveLength(deckLen + 1);
      expect(store.getState().deckSpread).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('End phase does NOT shuffle the deck when the replen pile is empty', () => {
    vi.useFakeTimers();
    try {
      const base = createInitialState();
      const store = createGameStore({
        ...base,
        phase: 'battle',
        replen: [],
      });
      const deckBefore = [...store.getState().deck];

      store.getState().advancePhase(); // battle -> resolution
      vi.advanceTimersByTime(RESOLUTION_ROLL_DELAY_MS + 400); // -> end (runEndPhase); no replen, so no shuffle (before hand-off)
      // Deck order is untouched — no needless shuffle fired.
      expect(store.getState().deck).toEqual(deckBefore);
      expect(store.getState().deckSpread).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('dropCard is blocked outside the Main phase', () => {
    const base = createInitialState();
    const store = createGameStore({
      ...base,
      hand: ['card-hero-6'],
      deck: base.deck.filter((id) => id !== 'card-hero-6'),
      phase: 'battle',
    });
    store.getState().beginDrag('card-hero-6');
    store.getState().dropCard('card-hero-6', 'A1');
    expect(store.getState().board.A1).toBeNull();
    expect(store.getState().hand).toContain('card-hero-6');
    expect(store.getState().dragging).toBeNull();
  });

  it('aimAttack begins targeting and assignTarget commits an opponent target during Battle', () => {
    const base = createInitialState();
    const store = createGameStore({
      ...base,
      phase: 'battle',
      board: { ...base.board, A1: 'card-hero-6' },
      ...withOpponent(base, 'O1'),
    });

    store.getState().aimAttack('A1');
    expect(store.getState().targeting).toBe('A1');

    store.getState().assignTarget('O1');
    expect(store.getState().targeting).toBeNull();
    expect(store.getState().attackTargets).toEqual({ A1: 'O1' });

    // Re-aiming the same source drops its old target until a new one is picked.
    store.getState().aimAttack('A1');
    expect(store.getState().targeting).toBe('A1');
    expect(store.getState().attackTargets).toEqual({});

    // Clicking the aiming source again cancels the aim.
    store.getState().aimAttack('A1');
    expect(store.getState().targeting).toBeNull();
  });

  it('aimAttack/assignTarget ignore empty A-slots, non-A slots, empty opponents, and non-Battle', () => {
    const base = createInitialState();
    const store = createGameStore({
      ...base,
      phase: 'battle',
      board: { ...base.board, A1: 'card-hero-6', B1: 'card-ability-1' },
    });

    store.getState().aimAttack('A2'); // empty A-slot
    store.getState().aimAttack('B1'); // non-A slot
    expect(store.getState().targeting).toBeNull();

    store.getState().aimAttack('A1');
    store.getState().assignTarget('O4'); // O4 is empty in the initial seed
    expect(store.getState().attackTargets).toEqual({});
    expect(store.getState().targeting).toBe('A1'); // still aiming, no target set

    const mainStore = createGameStore({
      ...base,
      phase: 'main',
      board: { ...base.board, A1: 'card-hero-6' },
    });
    mainStore.getState().aimAttack('A1'); // not Battle
    expect(mainStore.getState().targeting).toBeNull();
  });

  it('Resolution rolls a die per attacker, drains the targeted opponent, then advances to End', () => {
    vi.useFakeTimers();
    try {
      const base = createInitialState();
      const store = createGameStore({
        ...base,
        phase: 'battle',
        board: { ...base.board, A1: 'card-hero-6', A2: 'card-hero-7' },
        // Both attackers aim at the same opponent; their damage stacks onto O1.
        attackTargets: { A1: 'O1', A2: 'O1' },
        ...withOpponent(base, 'O1'),
      });

      store.getState().advancePhase(); // battle -> resolution
      expect(store.getState().phase).toBe('resolution');
      // Dice wait for the phase banner to clear before they start tumbling.
      expect(store.getState().resolutionRolls).toEqual({});

      vi.advanceTimersByTime(RESOLUTION_ROLL_DELAY_MS);
      // Every attacker's die is thrown into the tray AT ONCE.
      const rolls = store.getState().resolutionRolls;
      expect(Object.keys(rolls).sort()).toEqual(['A1', 'A2']);
      for (const src of ['A1', 'A2']) {
        expect(rolls[src].rolling).toBe(true);
        expect(rolls[src].value).toBeGreaterThanOrEqual(1);
        expect(rolls[src].value).toBeLessThanOrEqual(20);
        expect(store.getState().lastRolls[src]).toBe(rolls[src].value);
      }
      expect(store.getState().outcomePopups).toEqual({});

      vi.advanceTimersByTime(DICE_ROLL_MS);
      expect(store.getState().resolutionRolls.A1.rolling).toBe(false);
      expect(store.getState().resolutionRolls.A2.rolling).toBe(false);

      // Settle-hold, then attacks strike ONE AT A TIME: A1's pop-up + damage land alone.
      vi.advanceTimersByTime(DICE_HOLD_MS);
      expect(store.getState().activeAttacker).toBe('A1');
      expect(store.getState().phase).toBe('resolution');
      expect(Object.keys(store.getState().outcomePopups)).toEqual(['A1']);
      const oppId = store.getState().opponentBoard.O1!;
      const maxHp = store.getState().opponentCards[oppId].hp!;
      const first = store.getState().outcomePopups.A1.damage ?? 0;
      expect(store.getState().currentHp[oppId] ?? maxHp).toBe(maxHp - first);

      // After the dwell, A1's pop-ups clear and A2 rolls next.
      vi.advanceTimersByTime(OUTCOME_POPUP_MS);
      expect(store.getState().outcomePopups).toEqual({});
      // Both dice stay in the tray; A2 strikes with the value it already rolled.
      expect(Object.keys(store.getState().resolutionRolls).sort()).toEqual(['A1', 'A2']);
      vi.advanceTimersByTime(ATTACK_GAP_MS);
      expect(store.getState().activeAttacker).toBe('A2');
      expect(Object.keys(store.getState().outcomePopups)).toEqual(['A2']);
      expect(store.getState().lastRolls.A2).toBe(rolls.A2.value);
      const second = store.getState().outcomePopups.A2.damage ?? 0;
      expect(store.getState().currentHp[oppId] ?? maxHp).toBe(maxHp - first - second);

      vi.advanceTimersByTime(OUTCOME_POPUP_MS + ATTACK_GAP_MS);
      expect(store.getState().phase).toBe('end');
      // Attack declaration + spent dice are cleared entering End; values persist.
      expect(store.getState().attackTargets).toEqual({});
      expect(store.getState().resolutionRolls).toEqual({});
      expect(Object.keys(store.getState().lastRolls).sort()).toEqual(['A1', 'A2']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('flat Armor subtracts from a normal hit and Armor Bars absorb a hit before breaking (P8)', () => {
    vi.useFakeTimers();
    const rnd = vi.spyOn(Math, 'random').mockReturnValue(0.2); // roll 5 -> normal hit
    try {
      const base = createInitialState();
      const store = createGameStore({
        ...base,
        phase: 'battle',
        board: { ...base.board, A1: 'card-hero-6' }, // pinned to dmg 70, acc 70 below
        attackTargets: { A1: 'O1' },
        cardsById: {
          ...base.cardsById,
          'card-hero-6': { ...base.cardsById['card-hero-6'], dmg: 70, acc: 70 },
        },
        ...withOpponent(base, 'O1', { hp: 200, armor: 20, armorBars: 0 }),
      });

      store.getState().advancePhase(); // battle -> resolution
      vi.advanceTimersByTime(RESOLUTION_ROLL_DELAY_MS);
      vi.advanceTimersByTime(DICE_ROLL_MS);
      vi.advanceTimersByTime(DICE_HOLD_MS);

      const s = store.getState();
      const oppId = s.opponentBoard.O1!;
      // 70 raw - 20 armor = 50 to HP.
      expect(s.currentHp[oppId]).toBe(150);
      expect(s.damagePopups.O1).toBe(50);
      expect(s.currentArmorBars[oppId]).toBe(0);
    } finally {
      rnd.mockRestore();
      vi.useRealTimers();
    }
  });

  it('Armor Bars deplete per attacker in slot order (first hit absorbed, second lands) (P8)', () => {
    vi.useFakeTimers();
    const rnd = vi.spyOn(Math, 'random').mockReturnValue(0.2); // roll 5 -> normal hit
    try {
      const base = createInitialState();
      const store = createGameStore({
        ...base,
        phase: 'battle',
        // A1 = card-hero-6 (dmg 70), A2 = card-hero-7 (dmg 80). Both aim at O1.
        board: { ...base.board, A1: 'card-hero-6', A2: 'card-hero-7' },
        attackTargets: { A1: 'O1', A2: 'O1' },
        cardsById: {
          ...base.cardsById,
          'card-hero-6': { ...base.cardsById['card-hero-6'], dmg: 70, acc: 70 },
          'card-hero-7': { ...base.cardsById['card-hero-7'], dmg: 80, acc: 70 },
        },
        ...withOpponent(base, 'O1', { hp: 300, armor: 0, armorBars: 1 }),
      });

      store.getState().advancePhase(); // battle -> resolution
      vi.advanceTimersByTime(RESOLUTION_ROLL_DELAY_MS + DICE_ROLL_MS + DICE_HOLD_MS);
      const oppId = store.getState().opponentBoard.O1!;
      // A1 resolves first and breaks the lone bar (0 dmg)...
      expect(store.getState().currentArmorBars[oppId]).toBe(0);
      expect(store.getState().currentHp[oppId] ?? 300).toBe(300);
      // ...then A2 lands its full 80.
      vi.advanceTimersByTime(OUTCOME_POPUP_MS + ATTACK_GAP_MS + DICE_ROLL_MS + DICE_HOLD_MS);

      const s = store.getState();
      expect(s.currentArmorBars[oppId]).toBe(0);
      expect(s.currentHp[oppId]).toBe(220);
      expect(s.damagePopups.O1).toBe(80);
    } finally {
      rnd.mockRestore();
      vi.useRealTimers();
    }
  });

  it('says so when an Armor Bar breaks and the hit deals no damage', () => {
    vi.useFakeTimers();
    const rnd = vi.spyOn(Math, 'random').mockReturnValue(0.2); // roll 5 -> normal hit
    try {
      const base = createInitialState();
      const store = createGameStore({
        ...base,
        phase: 'battle',
        board: { ...base.board, A1: 'card-hero-6' },
        attackTargets: { A1: 'O1' },
        cardsById: { ...base.cardsById, 'card-hero-6': { ...base.cardsById['card-hero-6'], dmg: 70, acc: 70 } },
        ...withOpponent(base, 'O1', { hp: 300, armor: 0, armorBars: 1 }),
      });
      store.getState().advancePhase();
      vi.advanceTimersByTime(RESOLUTION_ROLL_DELAY_MS + DICE_ROLL_MS + DICE_HOLD_MS);
      const s = store.getState();
      expect(s.currentArmorBars[s.opponentBoard.O1!]).toBe(0);
      expect(s.currentHp[s.opponentBoard.O1!] ?? 300).toBe(300);
      expect(s.notice?.text).toMatch(/Armor Bar broken — no damage$/);
    } finally {
      rnd.mockRestore();
      vi.useRealTimers();
    }
  });

  it.each([
    // [label, roll, opponent bars, expected HP, expected bars]
    ['a miss chips Miss DMG through flat armor', 15, 0, 300 - (30 - 20), 0],
    ['a miss is soaked by an Armor Bar that stays intact', 15, 1, 300, 1],
    ['a fumble (roll 1) deals nothing', 1, 0, 300, 0],
  ] as const)('%s', (_label, roll, armorBars, hp, bars) => {
    vi.useFakeTimers();
    const rnd = vi.spyOn(Math, 'random').mockReturnValue((roll - 1) / 20);
    try {
      const base = createInitialState();
      const store = createGameStore({
        ...base,
        phase: 'battle',
        board: { ...base.board, A1: 'card-hero-6' },
        attackTargets: { A1: 'O1' },
        cardsById: {
          ...base.cardsById,
          'card-hero-6': { ...base.cardsById['card-hero-6'], dmg: 70, missDmg: 30, acc: 70 },
        },
        ...withOpponent(base, 'O1', { hp: 300, armor: 20, armorBars }),
      });

      store.getState().advancePhase(); // battle -> resolution
      vi.advanceTimersByTime(RESOLUTION_ROLL_DELAY_MS + DICE_ROLL_MS + DICE_HOLD_MS);

      const s = store.getState();
      const oppId = s.opponentBoard.O1!;
      expect(s.currentHp[oppId] ?? 300).toBe(hp);
      expect(s.currentArmorBars[oppId] ?? armorBars).toBe(bars);
    } finally {
      rnd.mockRestore();
      vi.useRealTimers();
    }
  });

  it('Resolution with no attackers rolls nothing and still advances to End', () => {
    vi.useFakeTimers();
    try {
      const store = createGameStore({ ...createInitialState(), phase: 'battle' });
      store.getState().advancePhase(); // -> resolution
      expect(store.getState().resolutionRolls).toEqual({});
      vi.advanceTimersByTime(RESOLUTION_ROLL_DELAY_MS + 400); // -> end (before hand-off)
      expect(store.getState().phase).toBe('end');
    } finally {
      vi.useRealTimers();
    }
  });

  it('an opponent reduced to 0 HP is slashed, then removed from the field', () => {
    vi.useFakeTimers();
    // Force a low roll (2) so the remapped Hero's attack is a normal hit (a 1 would fumble).
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.05);
    try {
      const base = createInitialState();
      const oppId = 'opp-O1';
      const store = createGameStore({
        ...base,
        phase: 'battle',
        board: { ...base.board, A1: 'card-hero-6' },
        attackTargets: { A1: 'O1' },
        ...withOpponent(base, 'O1'),
        // O1 is dropped to 1 HP, so any hit is lethal.
        currentHp: { [oppId]: 1 },
      });

      store.getState().advancePhase(); // battle -> resolution
      // Advance through roll + settle + damage apply (banner 1700 + roll 800 +
      // hold 600 = 3100ms): the doomed opponent is now flagged for the slash FX.
      vi.advanceTimersByTime(3100);
      expect(store.getState().destroying).toContain('O1');

      vi.advanceTimersByTime(OUTCOME_POPUP_MS + GRAVEYARD_TRAVEL_MS + ATTACK_GAP_MS + 50); // dwell, remove, -> End (before hand-off)

      const s = store.getState();
      expect(s.phase).toBe('end');
      // The dead opponent leaves its slot and travels into the opponent
      // graveyard (mirror of the player's death → graveyard), so its HP entry
      // is cleared but it persists in state for the travel animation.
      expect(s.opponentBoard.O1).toBeNull();
      expect(s.opponentGraveyard).toContain(oppId);
      expect(s.currentHp[oppId]).toBeUndefined();
      // ...and the slash-FX flag clears once the card actually leaves.
      expect(s.destroying).toEqual([]);
    } finally {
      rand.mockRestore();
      vi.useRealTimers();
    }
  });
});

describe('P7-S3 opponent-as-attacker combat (bidirectional)', () => {
  it('the opponent strikes a player A-card on its turn and sends a doomed one to the player graveyard', () => {
    vi.useFakeTimers();
    // random() = 0.05 -> every D20 rolls a 2 (a hit, or at worst a half-DMG
    // miss), so every opponent attack deals damage > 0.
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.05);
    try {
      const base = createInitialState();
      const store = createGameStore({
        ...base,
        phase: 'battle',
        activePlayer: 'player',
        // A lone player Vanguard on 1 HP: any opponent hit is lethal.
        board: { ...base.board, A1: 'card-hero-6', C1: 'card-equipment-1' },
        currentHp: { 'card-hero-6': 1 },
        // Seed the opponent attacker directly and empty its hand so the AI
        // summon step is a no-op — this test isolates the combat path.
        ...withOpponent(base, 'O1'),
        opponentHand: [],
        opponentDeck: [],
      });

      // Player has no attackers: Battle -> Resolution flows straight to End...
      store.getState().advancePhase();
      vi.advanceTimersByTime(RESOLUTION_ROLL_DELAY_MS + 400);
      expect(store.getState().phase).toBe('end');
      expect(store.getState().activePlayer).toBe('player');

      // ...then the End dwell hands off to the opponent's auto-turn.
      vi.advanceTimersByTime(END_PHASE_DWELL_MS + 20);
      expect(store.getState().activePlayer).toBe('opponent');

      // Step through draw -> main -> battle (attacks declared) -> resolution.
      vi.advanceTimersByTime(OPP_PHASE_STEP_MS * 2 + OPP_MAIN_DURATION_MS + 20);
      expect(store.getState().phase).toBe('resolution');
      // The opponent aimed its same-column Vanguard (O1) at the player's A1.
      expect(store.getState().oppAttackTargets.O1).toBe('A1');

      // Run the opponent Resolution timeline: roll -> settle -> apply -> remove.
      vi.advanceTimersByTime(
        RESOLUTION_ROLL_DELAY_MS + DICE_ROLL_MS + DICE_HOLD_MS + OUTCOME_POPUP_MS + GRAVEYARD_TRAVEL_MS + ATTACK_GAP_MS + 60,
      );

      const s = store.getState();
      // The player's card took lethal damage and was sent to the PLAYER graveyard.
      expect(s.board.A1).toBeNull();
      expect(s.graveyard).toContain('card-hero-6');
      // ...and its linked C-card (same column) fell with it.
      expect(s.board.C1).toBeNull();
      expect(s.graveyard).toContain('card-equipment-1');
      expect(s.currentHp['card-hero-6']).toBeUndefined();
      expect(s.oppDestroying).toEqual([]);

      // Control returns to the player after the opponent's End dwell.
      vi.advanceTimersByTime(END_PHASE_DWELL_MS + 20);
      expect(store.getState().activePlayer).toBe('player');
    } finally {
      rand.mockRestore();
      vi.useRealTimers();
    }
  });

  it('the opponent makes no attacks when the player has no A-cards on the field', () => {
    vi.useFakeTimers();
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0);
    try {
      const base = createInitialState();
      const store = createGameStore({ ...base, phase: 'battle', activePlayer: 'player', opponentHand: [], opponentDeck: [] });
      store.getState().advancePhase();
      vi.advanceTimersByTime(RESOLUTION_ROLL_DELAY_MS + 400);
      vi.advanceTimersByTime(END_PHASE_DWELL_MS + 20);
      expect(store.getState().activePlayer).toBe('opponent');
      vi.advanceTimersByTime(OPP_PHASE_STEP_MS * 2 + OPP_MAIN_DURATION_MS + 20);
      expect(store.getState().oppAttackTargets).toEqual({});
      // With no targets, the opponent's Resolution still resolves and hands back.
      vi.advanceTimersByTime(RESOLUTION_ROLL_DELAY_MS + 400 + END_PHASE_DWELL_MS + 40);
      expect(store.getState().activePlayer).toBe('player');
    } finally {
      rand.mockRestore();
      vi.useRealTimers();
    }
  });
});

describe('P7-S4 opponent AI (draw + summon)', () => {
  it('the opponent draws a card and summons a free Vanguard onto an empty slot on its turn', () => {
    vi.useFakeTimers();
    try {
      const base = createInitialState();
      // Give the opponent a single free Vanguard in hand (A3 is level 1) so the
      // summon is deterministic; empty the deck-drawn ambiguity by controlling
      // the hand contents directly.
      const freeCard = base.opponentCards['opp-deck-hero-1'];
      expect(freeCard.type).toBe('A');
      const store = createGameStore({
        ...base,
        phase: 'battle',
        activePlayer: 'player',
        opponentHand: ['opp-deck-hero-1'],
        opponentDeck: ['opp-deck-hero-6'], // one card to draw (another Vanguard)
        opponentBoard: { O1: null, O2: null, O3: null, O4: null },
      });

      // Player has no attackers -> straight to End, then hand off to opponent.
      store.getState().advancePhase();
      vi.advanceTimersByTime(RESOLUTION_ROLL_DELAY_MS + 400);
      vi.advanceTimersByTime(END_PHASE_DWELL_MS + 20);
      expect(store.getState().activePlayer).toBe('opponent');
      expect(store.getState().phase).toBe('draw');

      // Draw happens immediately on entering the opponent's draw phase.
      expect(store.getState().opponentDeck).toEqual([]);
      expect(store.getState().opponentHand).toContain('opp-deck-hero-6');

      // Advance to Main: the opponent summons its first free Vanguard onto O1 and
      // showcases it (the reveal), removing it from hand. Only one Vanguard plays
      // per turn, so the second A stays in hand.
      vi.advanceTimersByTime(OPP_PHASE_STEP_MS + 20);
      expect(store.getState().phase).toBe('main');
      expect(store.getState().opponentBoard.O1).toBe('opp-deck-hero-1');
      expect(store.getState().opponentHand).not.toContain('opp-deck-hero-1');
      expect(store.getState().opponentHand).toContain('opp-deck-hero-6');
      expect(store.getState().oppSummon).toEqual({ cardId: 'opp-deck-hero-1', slotId: 'O1' });

      // The play showcase self-clears after OPP_PLAY_SHOWCASE_MS.
      vi.advanceTimersByTime(OPP_PLAY_SHOWCASE_MS + 20);
      expect(store.getState().oppSummon).toBeNull();
      // The summoned card stays on the board.
      expect(store.getState().opponentBoard.O1).toBe('opp-deck-hero-1');
    } finally {
      vi.useRealTimers();
    }
  });

  it('the opponent plays nothing when its hand holds no free Vanguard, Bulwark, or Arcane', () => {
    vi.useFakeTimers();
    try {
      const base = createInitialState();
      const store = createGameStore({
        ...base,
        phase: 'battle',
        activePlayer: 'player',
        // Only a tribute-level Commander: not a free summon, and no B/C to set.
        opponentHand: ['opp-deck-hero-56'],
        opponentDeck: [],
        opponentBoard: { O1: null, O2: null, O3: null, O4: null },
      });
      store.getState().advancePhase();
      vi.advanceTimersByTime(RESOLUTION_ROLL_DELAY_MS + 400);
      vi.advanceTimersByTime(END_PHASE_DWELL_MS + 20);
      vi.advanceTimersByTime(OPP_PHASE_STEP_MS + OPP_PLAY_STEP_MS * 2 + OPP_PLAY_SHOWCASE_MS + 20); // main + all paced play attempts
      expect(store.getState().phase).toBe('main');
      expect(Object.values(store.getState().opponentBoard).every((v) => v === null)).toBe(true);
      expect(Object.values(store.getState().opponentBBoard).every((v) => v === null)).toBe(true);
      expect(Object.values(store.getState().opponentCBoard).every((v) => v === null)).toBe(true);
      expect(store.getState().oppSummon).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('the opponent plays one of each row type per turn — a Vanguard, a linked Bulwark, and an Arcane', () => {
    vi.useFakeTimers();
    try {
      const base = createInitialState();
      const store = createGameStore({
        ...base,
        phase: 'battle',
        activePlayer: 'player',
        // A free Vanguard, its linked-column Bulwark, and an Arcane.
        // A3 -> O3, C3 -> OC3 (linked to O3), B1 -> OB1.
        opponentHand: ['opp-deck-hero-1', 'opp-deck-equipment-3', 'opp-deck-ability-1'],
        // Cards left to reveal so the Arcane (Snowmobile Transport) is usable.
        opponentDeck: Array.from({ length: 10 }, (_, i) => `opp-deck-hero-${i + 2}`),
        opponentBoard: { O1: null, O2: null, O3: null, O4: null },
        opponentBBoard: { OB1: null, OB2: null, OB3: null, OB4: null },
        opponentCBoard: { OC1: null, OC2: null, OC3: null, OC4: null },
      });

      store.getState().advancePhase();
      vi.advanceTimersByTime(RESOLUTION_ROLL_DELAY_MS + 400);
      vi.advanceTimersByTime(END_PHASE_DWELL_MS + 20);
      expect(store.getState().activePlayer).toBe('opponent');

      // Advance into Main and let all three paced play attempts fire.
      vi.advanceTimersByTime(OPP_PHASE_STEP_MS + OPP_PLAY_STEP_MS * 2 + OPP_PLAY_SHOWCASE_MS + 20);
      const s = store.getState();

      // Vanguard summoned to the first open O-slot (O1).
      expect(s.opponentBoard.O1).toBe('opp-deck-hero-1');
      // Bulwark set to a linked, occupied OC-slot (OC1, linked to O1).
      expect(s.opponentCBoard.OC1).toBe('opp-deck-equipment-3');
      // Arcane set to the first open OB-slot (OB1).
      expect(s.opponentBBoard.OB1).toBe('opp-deck-ability-1');
      // All three left the hand.
      expect(s.opponentHand).not.toContain('opp-deck-hero-1');
      expect(s.opponentHand).not.toContain('opp-deck-equipment-3');
      expect(s.opponentHand).not.toContain('opp-deck-ability-1');
      // The last reveal has cleared before Battle.
      expect(s.oppSummon).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows the CPU's Deck reveal and holds its turn until the popup is closed", () => {
    vi.useFakeTimers();
    try {
      const base = createInitialState();
      const store = createGameStore({
        ...base,
        phase: 'battle',
        activePlayer: 'player',
        opponentHand: ['opp-deck-ability-1'],
        opponentDeck: Array.from({ length: 10 }, (_, i) => `opp-deck-hero-${i + 2}`),
        opponentBoard: { O1: null, O2: null, O3: null, O4: null },
        opponentBBoard: { OB1: null, OB2: null, OB3: null, OB4: null },
        opponentCBoard: { OC1: null, OC2: null, OC3: null, OC4: null },
      });
      store.getState().advancePhase();
      vi.advanceTimersByTime(RESOLUTION_ROLL_DELAY_MS + 400 + END_PHASE_DWELL_MS + 20);
      vi.advanceTimersByTime(OPP_PHASE_STEP_MS + OPP_PLAY_STEP_MS * 2 + OPP_PLAY_SHOWCASE_MS + 2000);
      const rv = store.getState().opponentReveal;
      expect(rv).toMatchObject({ sourceCardId: 'opp-deck-ability-1', pickedTo: 'its Hand', rest: 'Replen' });
      expect(rv!.cards).toHaveLength(5);
      const phase = store.getState().phase;
      vi.advanceTimersByTime(60_000);
      expect(store.getState().phase).toBe(phase);
      expect(store.getState().activePlayer).toBe('opponent');
      store.getState().closeOpponentReveal();
      vi.advanceTimersByTime(60_000);
      expect(store.getState().opponentReveal).toBeNull();
      expect(store.getState().phase !== phase || store.getState().activePlayer !== 'opponent').toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});

// TODO(ability-engine phase): the pile / combat-trigger blocks below still use
// v1 fixture wording (Salvage Beacon, Field Cache) absent from the v3 catalog.
// The engine is intact; the tests will be rewritten with explicit ability
// fixtures when we build out ability parsing. Quarantined to keep the suite green
// after the catalog swap.
describe('P8 activated abilities (self stat-buff, discard cost, end-of-turn)', () => {
  // Roma (card-hero-49): "Wasteland Deadeye: Once per turn, you can discard 1
  // card from your Hand: this Hero gains +30 ACC until the end of your turn."
  const ROMA = 'card-hero-49';
  const FODDER = 'card-hero-1';
  function withRomaOnBoard(hand: string[] = [FODDER]) {
    const base = createInitialState();
    return createGameStore({
      ...base,
      deck: base.deck.filter((id) => id !== ROMA && !hand.includes(id)),
      board: { ...base.board, A1: ROMA },
      hand,
      phase: 'main',
    });
  }

  it('discards the picked Hand card and folds +30 ACC into effective ACC', () => {
    const store = withRomaOnBoard();
    const before = effectiveStats(store.getState(), 'A1').acc.value;
    store.getState().activateAbility(ROMA, 0);
    expect(store.getState().abilityTargeting).toMatchObject({ sourceCardId: ROMA, step: 'cost' });
    store.getState().chooseAbilityCost(FODDER);
    const s = store.getState();
    expect(s.abilityTargeting).toBeNull();
    expect(s.hand).not.toContain(FODDER);
    expect(s.graveyard).toContain(FODDER);
    expect(s.turnStatBuffs[ROMA]).toEqual({ acc: 30 });
    expect(s.activatedStatBuffs[ROMA]).toBeUndefined();
    expect(s.usedActivatedAbilities[ROMA]).toEqual(['Wasteland Deadeye']);
    expect(effectiveStats(s, 'A1').acc.value).toBe(before + 30);
  });

  it('is once-per-turn: a second activation the same turn is a no-op', () => {
    const store = withRomaOnBoard([FODDER, 'card-hero-2']);
    store.getState().activateAbility(ROMA, 0);
    store.getState().chooseAbilityCost(FODDER);
    store.getState().activateAbility(ROMA, 0);
    expect(store.getState().abilityTargeting).toBeNull();
    expect(store.getState().turnStatBuffs[ROMA]).toEqual({ acc: 30 });
  });

  it('the +30 ACC expires when the player turn ends', () => {
    vi.useFakeTimers();
    try {
      const store = withRomaOnBoard();
      store.getState().activateAbility(ROMA, 0);
      store.getState().chooseAbilityCost(FODDER);
      expect(store.getState().turnStatBuffs[ROMA]).toEqual({ acc: 30 });
      store.setState({ phase: 'end' });
      vi.advanceTimersByTime(5000); // let the activation showcase finish
      store.getState().advancePhase(); // end -> opponent turn
      expect(store.getState().activePlayer).toBe('opponent');
      expect(store.getState().turnStatBuffs).toEqual({});
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not open with an empty Hand (cost unpayable)', () => {
    const store = withRomaOnBoard([]);
    store.getState().activateAbility(ROMA, 0);
    expect(store.getState().abilityTargeting).toBeNull();
  });

  it('does nothing outside the player Main phase or on the opponent turn', () => {
    const store = withRomaOnBoard();
    store.setState({ phase: 'battle' });
    store.getState().activateAbility(ROMA, 0);
    expect(store.getState().abilityTargeting).toBeNull();
    store.setState({ phase: 'main', activePlayer: 'opponent' });
    store.getState().activateAbility(ROMA, 0);
    expect(store.getState().abilityTargeting).toBeNull();
  });

  it('does nothing for a card that is not on the player board', () => {
    const base = createInitialState();
    const store = createGameStore({
      ...base,
      hand: [ROMA, FODDER],
      deck: base.deck.filter((id) => id !== ROMA && id !== FODDER),
      phase: 'main',
    });
    store.getState().activateAbility(ROMA, 0);
    expect(store.getState().abilityTargeting).toBeNull();
  });
});

describe('Moonrise Ambush pin (player)', () => {
  it('a pinned bonus attack must go at Daybreak\'s target', () => {
    const base = createInitialState();
    const mid = Object.values(base.cardsById).find((c) => c.name === 'Midnight Marksman')!;
    const [t1, t2] = Object.values(base.opponentCards).filter((c) => c.type === 'A' && !c.abilities?.length).slice(0, 2);
    const store = createGameStore({
      ...base,
      phase: 'battle',
      board: { ...base.board, A1: mid.id },
      opponentBoard: { ...base.opponentBoard, O1: t1.id, O2: t2.id },
      attacksMade: { [mid.id]: 1 },
      bonusAttacks: { [mid.id]: 1 },
      pinnedTargets: { [mid.id]: t2.id },
    });
    store.getState().aimAttack('A1');
    store.getState().assignTarget('O1');
    expect(store.getState().attackTargets.A1).toBeUndefined();
    expect(store.getState().notice?.text).toMatch(/Moonrise Ambush/);
    store.getState().assignTarget('O2');
    expect(store.getState().attackTargets.A1).toBe('O2');
  });
});

describe('Activated abilities through the shared engine (player)', () => {
  const KING = 'card-hero-48'; // By Any Means
  const KILLSWITCH = 'card-hero-58'; // Dictate Call-In
  const base = createInitialState();
  const dictate = Object.values(base.cardsById).find(
    (c) => c.type === 'A' && c.allegiance === 'Dictate' && (c.level ?? 1) <= 2 && c.id !== KING,
  )!;
  const nonHero = Object.values(base.cardsById).find((c) => c.type === 'B')!;

  it('By Any Means: picks an ally on the field as the cost, sends it to Replen, grants an attack', () => {
    vi.useFakeTimers();
    const store = createGameStore({ ...base, phase: 'main', board: { ...base.board, A1: KING, A2: dictate.id } });
    store.getState().activateAbility(KING, 0);
    expect(store.getState().abilityTargeting).toMatchObject({ step: 'cost' });
    store.getState().chooseAbilityCost([dictate.id]);
    const s = store.getState();
    expect(s.abilityTargeting).toBeNull();
    expect(s.board.A2).toBeNull();
    expect(s.replen).toContain(dictate.id);
    expect(s.bonusAttacks[KING]).toBe(1);
    vi.useRealTimers();
  });

  it('Dictate Call-In: Sets the picked Hero; declining still resolves the reveal', () => {
    vi.useFakeTimers();
    const deck = [...base.deck.filter((id) => ![KILLSWITCH, dictate.id, nonHero.id].includes(id)).slice(0, 3), nonHero.id, dictate.id, 'card-x'];
    const make = () => createGameStore({ ...base, phase: 'main', deck, board: { ...base.board, A1: KILLSWITCH } });

    const picked = make();
    picked.getState().activateAbility(KILLSWITCH, 1);
    expect(picked.getState().abilityTargeting).toMatchObject({ step: 'target' });
    picked.getState().chooseAbilityTargets([dictate.id]);
    expect(picked.getState().board.A2).toBe(dictate.id);
    expect(picked.getState().replen).toEqual([nonHero.id, 'card-x']);

    const declined = make();
    declined.getState().activateAbility(KILLSWITCH, 1);
    declined.getState().cancelAbilityTargeting();
    const s = declined.getState();
    expect(s.abilityTargeting).toBeNull();
    expect(s.deck).toHaveLength(3);
    expect(s.replen).toEqual([nonHero.id, dictate.id, 'card-x']);
    expect(s.usedActivatedAbilities[KILLSWITCH]).toEqual(['Dictate Call-In']);
    vi.useRealTimers();
  });
});

describe('P8 activated abilities (targeted cost: Quick Reload)', () => {
  // Riko (card-hero-43) ability 1: "Quick Reload: Once per turn, you can send 1
  // card from your Hand to Replen: select another Infantry Hero you control;
  // that Hero gains +20 ACC." Tundra Rifleman (card-hero-1) is an Infantry ally.
  const RIKO = 'card-hero-43';
  const ALLY = 'card-hero-1';
  const COST = 'card-hero-2';
  function withDuo(hand: string[] = [COST], ally: string | null = ALLY) {
    const base = createInitialState();
    return createGameStore({
      ...base,
      deck: base.deck.filter((id) => ![RIKO, ALLY, ...hand].includes(id)),
      board: { ...base.board, A1: RIKO, A2: ally },
      hand,
      phase: 'main',
    });
  }

  it('resolves the two-step flow: pay the cost, then buff the chosen target', () => {
    const store = withDuo();
    const beforeAcc = effectiveStats(store.getState(), 'A2').acc.value;
    store.getState().activateAbility(RIKO, 1);
    expect(store.getState().abilityTargeting).toMatchObject({ sourceCardId: RIKO, step: 'cost', costCardIds: [] });
    store.getState().chooseAbilityCost(COST);
    expect(store.getState().abilityTargeting).toMatchObject({ step: 'target', costCardIds: [COST] });
    store.getState().chooseAbilityTarget(ALLY);
    const s = store.getState();
    expect(s.abilityTargeting).toBeNull();
    expect(s.hand).not.toContain(COST);
    expect(s.replen).toContain(COST);
    expect(s.activatedStatBuffs[ALLY]).toEqual({ acc: 20 });
    expect(s.usedActivatedAbilities[RIKO]).toEqual(['Quick Reload']);
    expect(effectiveStats(s, 'A2').acc.value).toBe(beforeAcc + 20);
  });

  it('rejects an illegal target (the source itself)', () => {
    const store = withDuo();
    store.getState().activateAbility(RIKO, 1);
    store.getState().chooseAbilityCost(COST);
    store.getState().chooseAbilityTarget(RIKO);
    expect(store.getState().abilityTargeting).toMatchObject({ step: 'target' });
    expect(store.getState().hand).toContain(COST);
  });

  it('cancelling at the target step spends nothing', () => {
    const store = withDuo();
    store.getState().activateAbility(RIKO, 1);
    store.getState().chooseAbilityCost(COST);
    store.getState().cancelAbilityTargeting();
    const s = store.getState();
    expect(s.abilityTargeting).toBeNull();
    expect(s.hand).toContain(COST);
    expect(s.replen).not.toContain(COST);
    expect(s.activatedStatBuffs[ALLY]).toBeUndefined();
    expect(s.usedActivatedAbilities[RIKO]).toBeUndefined();
  });

  it('does not open the flow when the Hand cannot pay the cost', () => {
    const store = withDuo([]);
    store.getState().activateAbility(RIKO, 1);
    expect(store.getState().abilityTargeting).toBeNull();
  });

  it('does not open the flow when there is no legal target', () => {
    const store = withDuo([COST], null);
    store.getState().activateAbility(RIKO, 1);
    expect(store.getState().abilityTargeting).toBeNull();
  });
});

describe('P8 activated abilities (heal + GY recovery)', () => {
  // Frostline Medic (card-hero-39): "First Aid Kit: ... discard 1 card: select 1
  // Hero you control; that Hero recovers 30 HP."
  // Byrd (card-hero-51) ability 1: "Jackal Reinforcement: ... discard 1 card
  // from your Hand: select 1 Hero in your GY and send that Hero to Replen."
  const MEDIC = 'card-hero-39';
  const BYRD = 'card-hero-51';
  const ALLY = 'card-hero-1';
  const COST = 'card-hero-2';
  const DEAD = 'card-hero-3';

  it('First Aid Kit heals the chosen Hero, capped at max HP', () => {
    vi.useFakeTimers();
    const base = createInitialState();
    const store = createGameStore({
      ...base,
      deck: base.deck.filter((id) => ![MEDIC, ALLY, COST].includes(id)),
      board: { ...base.board, A1: MEDIC, A2: ALLY },
      hand: [COST],
      currentHp: { [ALLY]: 50 },
      phase: 'main',
    });
    store.getState().activateAbility(MEDIC, 0);
    store.getState().chooseAbilityCost(COST);
    store.getState().chooseAbilityTarget(ALLY);
    let s = store.getState();
    expect(s.graveyard).toContain(COST);
    expect(s.currentHp[ALLY]).toBe(80);

    // Next turn: heal from 90/100 caps at 100.
    vi.advanceTimersByTime(5000);
    store.setState({ usedActivatedAbilities: {}, hand: ['card-hero-4'], currentHp: { [ALLY]: 90 } });
    store.getState().activateAbility(MEDIC, 0);
    store.getState().chooseAbilityCost('card-hero-4');
    store.getState().chooseAbilityTarget(ALLY);
    vi.useRealTimers();
    s = store.getState();
    expect(s.currentHp[ALLY]).toBe(effectiveStats(s, 'A2').hp.value);
  });

  it('Jackal Reinforcement moves a Hero from the GY to Replen', () => {
    const base = createInitialState();
    const store = createGameStore({
      ...base,
      deck: base.deck.filter((id) => ![BYRD, COST, DEAD].includes(id)),
      board: { ...base.board, A1: BYRD },
      hand: [COST],
      graveyard: [DEAD],
      phase: 'main',
    });
    store.getState().activateAbility(BYRD, 1);
    store.getState().chooseAbilityCost(COST);
    store.getState().chooseAbilityTarget(DEAD);
    const s = store.getState();
    expect(s.graveyard).toEqual([COST]);
    expect(s.replen).toContain(DEAD);
    expect(s.usedActivatedAbilities[BYRD]).toEqual(['Jackal Reinforcement']);
  });

  it('Jackal Reinforcement does not open with an empty GY', () => {
    const base = createInitialState();
    const store = createGameStore({
      ...base,
      deck: base.deck.filter((id) => ![BYRD, COST].includes(id)),
      board: { ...base.board, A1: BYRD },
      hand: [COST],
      graveyard: [],
      phase: 'main',
    });
    store.getState().activateAbility(BYRD, 1);
    expect(store.getState().abilityTargeting).toBeNull();
  });
});

describe('pile abilities (on-sent prompts, in-pile activation)', () => {
  // No v3 catalog Hero carries these generic pile abilities yet, so the fixture
  // Hero gets them injected.
  const pileBase = (): GameState => {
    const base = createInitialState();
    const hero = base.cardsById['card-hero-5'];
    return {
      ...base,
      cardsById: {
        ...base.cardsById,
        'card-hero-5': {
          ...hero,
          abilities: [
            'Salvage Beacon: When this Hero is sent to the Graveyard: draw 1 card.',
            'Field Cache: While this Hero is in your Replen pile, you can: return it to your Hand.',
          ],
        },
      },
    };
  };
  it('destroyZoneA fires an on-sent prompt after the send, and Use draws a card', () => {
    vi.useFakeTimers();
    const base = pileBase();
    const store = createGameStore({
      ...base,
      board: { ...base.board, A1: 'card-hero-5' },
      phase: 'main',
      activePlayer: 'player',
    });
    store.getState().destroyZoneA();
    expect(store.getState().graveyard).toContain('card-hero-5');
    // Prompt only appears once the send-to-pile travel lands.
    expect(store.getState().abilityPrompt).toBeNull();
    vi.advanceTimersByTime(ON_SENT_PROMPT_MS);
    expect(store.getState().abilityPrompt).toMatchObject({
      cardId: 'card-hero-5',
      abilityName: 'Salvage Beacon',
    });

    const before = store.getState().hand.length;
    store.getState().resolveAbilityPrompt(true);
    expect(store.getState().abilityPrompt).toBeNull();
    expect(store.getState().abilityShowcase).toMatchObject({ cardId: 'card-hero-5' });
    // The draw waits for the showcase beat.
    expect(store.getState().hand.length).toBe(before);
    vi.advanceTimersByTime(ABILITY_SHOWCASE_MS + SEQ_BEAT_MS);
    expect(store.getState().hand.length).toBe(before + 1);
    vi.useRealTimers();
  });

  it('declining an on-sent prompt draws nothing', () => {
    vi.useFakeTimers();
    const base = pileBase();
    const store = createGameStore({
      ...base,
      board: { ...base.board, A1: 'card-hero-5' },
      phase: 'main',
      activePlayer: 'player',
    });
    store.getState().destroyZoneA();
    vi.advanceTimersByTime(ON_SENT_PROMPT_MS);
    const before = store.getState().hand.length;
    store.getState().resolveAbilityPrompt(false);
    expect(store.getState().hand.length).toBe(before);
    expect(store.getState().abilityPrompt).toBeNull();
    vi.useRealTimers();
  });

  it('does not prompt on the opponent turn', () => {
    vi.useFakeTimers();
    const base = pileBase();
    const store = createGameStore({
      ...base,
      board: { ...base.board, A1: 'card-hero-5' },
      phase: 'main',
      activePlayer: 'opponent',
    });
    store.getState().destroyZoneA();
    vi.advanceTimersByTime(ON_SENT_PROMPT_MS);
    expect(store.getState().abilityPrompt).toBeNull();
    vi.useRealTimers();
  });

  it('activatePileAbility returns a Field Cache Hero from Replen to the Hand and closes the pop-up', () => {
    vi.useFakeTimers();
    const base = pileBase();
    const store = createGameStore({
      ...base,
      deck: base.deck.filter((id) => id !== 'card-hero-5'),
      replen: ['card-hero-5'],
      phase: 'main',
      activePlayer: 'player',
      pileSearch: 'replen',
    });
    store.getState().activatePileAbility('card-hero-5');
    const s = store.getState();
    expect(s.replen).not.toContain('card-hero-5');
    expect(s.hand).toContain('card-hero-5');
    expect(s.pileSearch).toBeNull();
    expect(s.abilityShowcase).toMatchObject({ cardId: 'card-hero-5' });
    vi.useRealTimers();
  });

  it('activatePileAbility is a no-op outside the player Main phase', () => {
    const base = pileBase();
    const store = createGameStore({
      ...base,
      deck: base.deck.filter((id) => id !== 'card-hero-5'),
      replen: ['card-hero-5'],
      phase: 'main',
      activePlayer: 'opponent',
    });
    store.getState().activatePileAbility('card-hero-5');
    expect(store.getState().replen).toContain('card-hero-5');
    expect(store.getState().hand).not.toContain('card-hero-5');
  });
});

describe('P8 combat triggers (S6, v3 wording)', () => {
  // Time to advance from entering Resolution to the point the hit lands / the
  // Bunker Busting prompt is raised.
  const TO_HIT = RESOLUTION_ROLL_DELAY_MS + DICE_ROLL_MS + DICE_HOLD_MS;
  // card-hero-57 = Snow Viper (dmg 90, acc 140); card-hero-6 = Back Alley
  // Patrolman (dmg 60, acc 70, no abilities); card-equipment-11 = Headhunter;
  // card-equipment-16 = Anvil.

  it('Hidden Finisher instantly eliminates a low-HP Normal Hero, ignoring armor bars', () => {
    vi.useFakeTimers();
    const rnd = vi.spyOn(Math, 'random').mockReturnValue(0.2); // roll 5 -> hit
    try {
      const base = createInitialState();
      const store = createGameStore({
        ...base,
        phase: 'battle',
        board: { ...base.board, A1: 'card-hero-57' },
        attackTargets: { A1: 'O1' },
        ...withOpponent(base, 'O1', { level: 2, hp: 100, armor: 0, armorBars: 2 }),
        currentHp: { 'opp-O1': 40 }, // under half of 100
      });
      store.getState().advancePhase();
      vi.advanceTimersByTime(TO_HIT);
      const s = store.getState();
      // Finisher pre-empts the bunker prompt and ignores the 2 armor bars.
      expect(s.combatPrompt).toBeNull();
      expect(s.currentHp['opp-O1']).toBe(0);
      expect(s.destroying).toContain('O1');
    } finally {
      rnd.mockRestore();
      vi.useRealTimers();
    }
  });

  it('Hidden Finisher does not fire against a level-3+ Hero; normal armor math applies', () => {
    vi.useFakeTimers();
    const rnd = vi.spyOn(Math, 'random').mockReturnValue(0.2); // roll 5 -> normal hit
    try {
      const base = createInitialState();
      const store = createGameStore({
        ...base,
        phase: 'battle',
        board: { ...base.board, A1: 'card-hero-57' },
        cardsById: { ...base.cardsById, 'card-hero-57': { ...base.cardsById['card-hero-57'], dmg: 90 } },
        attackTargets: { A1: 'O1' },
        ...withOpponent(base, 'O1', { level: 3, hp: 300, armor: 0, armorBars: 0 }),
        currentHp: { 'opp-O1': 100 }, // under half but level 3 -> not eligible
      });
      store.getState().advancePhase();
      vi.advanceTimersByTime(TO_HIT);
      const s = store.getState();
      expect(s.combatPrompt).toBeNull();
      expect(s.currentHp['opp-O1']).toBe(10); // 100 - 90 normal damage
      expect(s.destroying).not.toContain('O1');
    } finally {
      rnd.mockRestore();
      vi.useRealTimers();
    }
  });

  it('Bunker Busting pauses Resolution and raises a prompt when the target has armor bars', () => {
    vi.useFakeTimers();
    const rnd = vi.spyOn(Math, 'random').mockReturnValue(0.2);
    try {
      const base = createInitialState();
      const store = createGameStore({
        ...base,
        phase: 'battle',
        board: { ...base.board, A1: 'card-hero-57' },
        attackTargets: { A1: 'O1' },
        ...withOpponent(base, 'O1', { level: 3, hp: 300, armor: 0, armorBars: 2 }),
      });
      store.getState().advancePhase();
      vi.advanceTimersByTime(TO_HIT);
      const s = store.getState();
      expect(s.phase).toBe('resolution');
      expect(s.combatPrompt).toMatchObject({
        sourceSlot: 'A1',
        targetSlot: 'O1',
        sourceCardId: 'card-hero-57',
        targetCardId: 'opp-O1',
        abilityName: 'Bunker Busting Round',
      });
      // Nothing applied yet — the hit is deferred to the player's choice.
      expect(s.currentHp['opp-O1']).toBeUndefined();
      expect(s.pendingCombatQueue).toEqual([]);
    } finally {
      rnd.mockRestore();
      vi.useRealTimers();
    }
  });

  it('accepting Bunker Busting wipes ALL armor bars, deals no damage, and marks it used', () => {
    vi.useFakeTimers();
    const rnd = vi.spyOn(Math, 'random').mockReturnValue(0.2);
    try {
      const base = createInitialState();
      const store = createGameStore({
        ...base,
        phase: 'battle',
        board: { ...base.board, A1: 'card-hero-57' },
        attackTargets: { A1: 'O1' },
        ...withOpponent(base, 'O1', { level: 3, hp: 300, armor: 0, armorBars: 2 }),
      });
      store.getState().advancePhase();
      vi.advanceTimersByTime(TO_HIT);
      store.getState().resolveCombatPrompt(true);
      const s = store.getState();
      expect(s.combatPrompt).toBeNull();
      expect(s.currentArmorBars['opp-O1']).toBe(0); // both bars wiped
      expect(s.currentHp['opp-O1']).toBeUndefined(); // no HP damage
      expect(s.usedActivatedAbilities['card-hero-57']).toContain('Bunker Busting Round');
      // Resolution resumes and settles to End.
      vi.advanceTimersByTime(OUTCOME_POPUP_MS + ATTACK_GAP_MS + 40);
      expect(store.getState().phase).toBe('end');
    } finally {
      rnd.mockRestore();
      vi.useRealTimers();
    }
  });

  it('declining Bunker Busting applies normal armor math (one bar absorbs) and does not consume it', () => {
    vi.useFakeTimers();
    const rnd = vi.spyOn(Math, 'random').mockReturnValue(0.2);
    try {
      const base = createInitialState();
      const store = createGameStore({
        ...base,
        phase: 'battle',
        board: { ...base.board, A1: 'card-hero-57' },
        attackTargets: { A1: 'O1' },
        ...withOpponent(base, 'O1', { level: 3, hp: 300, armor: 0, armorBars: 2 }),
      });
      store.getState().advancePhase();
      vi.advanceTimersByTime(TO_HIT);
      store.getState().resolveCombatPrompt(false);
      const s = store.getState();
      expect(s.currentArmorBars['opp-O1']).toBe(1); // one bar absorbed the hit
      expect(s.currentHp['opp-O1']).toBeUndefined(); // bar ate it, no HP loss
      expect(s.usedActivatedAbilities['card-hero-57']).toBeUndefined();
    } finally {
      rnd.mockRestore();
      vi.useRealTimers();
    }
  });

  it('Bunker Busting is not offered again once used this turn; normal math applies', () => {
    vi.useFakeTimers();
    const rnd = vi.spyOn(Math, 'random').mockReturnValue(0.2);
    try {
      const base = createInitialState();
      const store = createGameStore({
        ...base,
        phase: 'battle',
        board: { ...base.board, A1: 'card-hero-57' },
        attackTargets: { A1: 'O1' },
        ...withOpponent(base, 'O1', { level: 3, hp: 300, armor: 0, armorBars: 2 }),
        usedActivatedAbilities: { 'card-hero-57': ['Bunker Busting Round'] },
      });
      store.getState().advancePhase();
      vi.advanceTimersByTime(TO_HIT);
      const s = store.getState();
      expect(s.combatPrompt).toBeNull();
      expect(s.currentArmorBars['opp-O1']).toBe(1); // normal math broke one bar
    } finally {
      rnd.mockRestore();
      vi.useRealTimers();
    }
  });

  it('Headhunter (equipped) eliminates on a crit against a target with no Armor Bars', () => {
    vi.useFakeTimers();
    const rnd = vi.spyOn(Math, 'random').mockReturnValue(0.99); // roll 20 -> crit
    try {
      const base = createInitialState();
      const store = createGameStore({
        ...base,
        phase: 'battle',
        board: { ...base.board, A1: 'card-hero-6', C1: 'card-equipment-11' },
        attackTargets: { A1: 'O1' },
        ...withOpponent(base, 'O1', { level: 5, hp: 500, armor: 0, armorBars: 0 }),
      });
      store.getState().advancePhase();
      vi.advanceTimersByTime(TO_HIT);
      const s = store.getState();
      expect(s.currentHp['opp-O1']).toBe(0);
      expect(s.destroying).toContain('O1');
    } finally {
      rnd.mockRestore();
      vi.useRealTimers();
    }
  });

  it('Headhunter does not fire when the target still has an Armor Bar', () => {
    vi.useFakeTimers();
    const rnd = vi.spyOn(Math, 'random').mockReturnValue(0.99); // crit
    try {
      const base = createInitialState();
      const store = createGameStore({
        ...base,
        phase: 'battle',
        board: { ...base.board, A1: 'card-hero-6', C1: 'card-equipment-11' },
        attackTargets: { A1: 'O1' },
        ...withOpponent(base, 'O1', { level: 5, hp: 500, armor: 0, armorBars: 2 }),
      });
      store.getState().advancePhase();
      vi.advanceTimersByTime(TO_HIT);
      const s = store.getState();
      expect(s.currentArmorBars['opp-O1']).toBe(0); // crit broke 2 bars
      expect(s.currentHp['opp-O1']).toBeUndefined();
      expect(s.destroying).not.toContain('O1');
    } finally {
      rnd.mockRestore();
      vi.useRealTimers();
    }
  });

  it('Anvil (equipped) hits ignore Armor Bars: full damage, bars untouched', () => {
    vi.useFakeTimers();
    const rnd = vi.spyOn(Math, 'random').mockReturnValue(0.2); // normal hit
    try {
      const base = createInitialState();
      const store = createGameStore({
        ...base,
        phase: 'battle',
        board: { ...base.board, A1: 'card-hero-6', C1: 'card-equipment-16' },
        attackTargets: { A1: 'O1' },
        ...withOpponent(base, 'O1', { level: 3, hp: 300, armor: 0, armorBars: 2 }),
      });
      store.getState().advancePhase();
      vi.advanceTimersByTime(TO_HIT);
      const s = store.getState();
      const dmg = store.getState().resolutionResults.A1?.damage ?? 0;
      expect(dmg).toBeGreaterThan(0);
      expect(s.currentHp['opp-O1']).toBe(300 - dmg);
      expect(s.currentArmorBars['opp-O1'] ?? 2).toBe(2);
    } finally {
      rnd.mockRestore();
      vi.useRealTimers();
    }
  });

  it('resumes the remaining attackers after a Bunker Busting prompt is resolved', () => {
    vi.useFakeTimers();
    const rnd = vi.spyOn(Math, 'random').mockReturnValue(0.2);
    try {
      const base = createInitialState();
      const oA = withOpponent(base, 'O1', { level: 3, hp: 300, armor: 0, armorBars: 2 });
      const oB = withOpponent(base, 'O2', { level: 3, hp: 300, armor: 0, armorBars: 0 });
      const store = createGameStore({
        ...base,
        phase: 'battle',
        // A1 Snow Viper -> O1 (prompt); A2 card-hero-6 (dmg 60) -> O2 (normal).
        board: { ...base.board, A1: 'card-hero-57', A2: 'card-hero-6' },
        attackTargets: { A1: 'O1', A2: 'O2' },
        opponentBoard: { ...base.opponentBoard, O1: 'opp-O1', O2: 'opp-O2' },
        opponentCards: { ...oA.opponentCards, ...oB.opponentCards },
      });
      store.getState().advancePhase();
      vi.advanceTimersByTime(TO_HIT);
      // A1 paused at the prompt; A2 has not been applied yet.
      expect(store.getState().combatPrompt).not.toBeNull();
      expect(store.getState().currentHp['opp-O2']).toBeUndefined();
      store.getState().resolveCombatPrompt(true);
      expect(store.getState().currentArmorBars['opp-O1']).toBe(0); // A1 bunker-busted
      // A2 resolves next (its own roll) after A1's dwell.
      expect(store.getState().pendingCombatQueue).toBeNull();
      vi.advanceTimersByTime(OUTCOME_POPUP_MS + ATTACK_GAP_MS + DICE_ROLL_MS + DICE_HOLD_MS);
      expect(store.getState().currentHp['opp-O2']).toBe(240); // A2's 60 landed on resume
    } finally {
      rnd.mockRestore();
      vi.useRealTimers();
    }
  });
});

describe('Resolution volley with physics dice', () => {
  it('waits for the planner-reported settle time before the first strike', () => {
    vi.useFakeTimers();
    const seen: Array<[string, Record<string, number>]> = [];
    registerVolleyPlanner((side, values) => {
      seen.push([side, values]);
      return 1500;
    });
    try {
      const base = createInitialState();
      const store = createGameStore({
        ...base,
        phase: 'battle',
        board: { ...base.board, A1: 'card-hero-6', A2: 'card-hero-7' },
        attackTargets: { A1: 'O1', A2: 'O1' },
        ...withOpponent(base, 'O1'),
      });
      store.getState().advancePhase();
      vi.advanceTimersByTime(RESOLUTION_ROLL_DELAY_MS);
      const rolls = store.getState().resolutionRolls;
      expect(seen).toEqual([['player', { A1: rolls.A1.value, A2: rolls.A2.value }]]);
      vi.advanceTimersByTime(1499);
      expect(store.getState().resolutionRolls.A1.rolling).toBe(true); // still tumbling past DICE_ROLL_MS
      vi.advanceTimersByTime(1);
      expect(store.getState().resolutionRolls.A1.rolling).toBe(false);
      vi.advanceTimersByTime(DICE_HOLD_MS - 1);
      expect(store.getState().outcomePopups).toEqual({});
      vi.advanceTimersByTime(1);
      expect(Object.keys(store.getState().outcomePopups)).toEqual(['A1']);
    } finally {
      registerVolleyPlanner(null);
      vi.useRealTimers();
    }
  });
});

describe('Sequential Resolution: immediate elimination + retarget (spec §7)', () => {
  // Roll 2 = a normal hit; O1 sits at 1 HP so A1's first attack kills it.
  const KILL = RESOLUTION_ROLL_DELAY_MS + DICE_ROLL_MS + DICE_HOLD_MS;
  const NEXT = OUTCOME_POPUP_MS + GRAVEYARD_TRAVEL_MS + ATTACK_GAP_MS;
  function twoOnOne(withO2: boolean) {
    const base = createInitialState();
    const o1 = withOpponent(base, 'O1');
    const o2 = withOpponent(base, 'O2');
    return createGameStore({
      ...base,
      phase: 'battle',
      board: { ...base.board, A1: 'card-hero-6', A2: 'card-hero-7' },
      attackTargets: { A1: 'O1', A2: 'O1' },
      opponentBoard: { ...base.opponentBoard, O1: 'opp-O1', ...(withO2 ? { O2: 'opp-O2' } : {}) },
      opponentCards: { ...o1.opponentCards, ...(withO2 ? o2.opponentCards : {}) },
      currentHp: { 'opp-O1': 1 },
    });
  }

  it('removes and scores a fallen Hero before the next attack, then asks the next attacker to retarget', () => {
    vi.useFakeTimers();
    const rnd = vi.spyOn(Math, 'random').mockReturnValue(0.05);
    try {
      const store = twoOnOne(true);
      store.getState().advancePhase();
      vi.advanceTimersByTime(KILL + OUTCOME_POPUP_MS);
      // Eliminated + scored immediately, mid-Resolution.
      expect(store.getState().phase).toBe('resolution');
      expect(store.getState().opponentBoard.O1).toBeNull();
      expect(store.getState().opponentGraveyard).toContain('opp-O1');
      vi.advanceTimersByTime(GRAVEYARD_TRAVEL_MS + ATTACK_GAP_MS);
      expect(store.getState().retargetPrompt).toEqual({ sourceSlot: 'A2' });
      expect(store.getState().targeting).toBe('A2');
      const a2Roll = store.getState().resolutionRolls.A2.value; // thrown in the opening volley
      expect(store.getState().outcomePopups).toEqual({}); // but no strike until a target is confirmed

      store.getState().assignTarget('O2');
      expect(store.getState().retargetPrompt).toBeNull();
      expect(store.getState().attackTargets.A2).toBe('O2');
      // Strikes straight away with the die it already rolled — no re-roll.
      expect(store.getState().resolutionRolls.A2).toEqual({ value: a2Roll, rolling: false });
      expect(store.getState().currentHp['opp-O2']).toBeLessThan(4000);
    } finally {
      rnd.mockRestore();
      vi.useRealTimers();
    }
  });

  it('standing down spends the attack and moves on', () => {
    vi.useFakeTimers();
    const rnd = vi.spyOn(Math, 'random').mockReturnValue(0.05);
    try {
      const store = twoOnOne(true);
      store.getState().advancePhase();
      vi.advanceTimersByTime(KILL + NEXT);
      expect(store.getState().retargetPrompt).not.toBeNull();
      store.getState().standDown();
      vi.advanceTimersByTime(ATTACK_GAP_MS);
      expect(store.getState().phase).toBe('end');
      expect(store.getState().currentHp['opp-O2']).toBeUndefined();
    } finally {
      rnd.mockRestore();
      vi.useRealTimers();
    }
  });

  it('an attack with no legal target left fizzles', () => {
    vi.useFakeTimers();
    const rnd = vi.spyOn(Math, 'random').mockReturnValue(0.05);
    try {
      const store = twoOnOne(false);
      store.getState().advancePhase();
      vi.advanceTimersByTime(KILL + NEXT);
      expect(store.getState().retargetPrompt).toBeNull();
      expect(store.getState().phase).toBe('end');
      expect(store.getState().activeAttacker).not.toBe('A2'); // never struck
    } finally {
      rnd.mockRestore();
      vi.useRealTimers();
    }
  });

  /** Hand the turn to the CPU and run it up to its Resolution. */
  function toCpuResolution(extra: Partial<GameState>) {
    const base = createInitialState();
    const o1 = withOpponent(base, 'O1');
    const o2 = withOpponent(base, 'O2', { dmg: 100 });
    const store = createGameStore({
      ...base,
      phase: 'battle',
      opponentBoard: { ...base.opponentBoard, O1: 'opp-O1', O2: 'opp-O2' },
      opponentCards: { ...o1.opponentCards, ...o2.opponentCards },
      opponentHand: [],
      opponentDeck: [],
      ...extra,
    });
    store.getState().advancePhase();
    vi.advanceTimersByTime(RESOLUTION_ROLL_DELAY_MS + 400 + END_PHASE_DWELL_MS + 20);
    vi.advanceTimersByTime(OPP_PHASE_STEP_MS * 2 + OPP_MAIN_DURATION_MS + 20);
    expect(store.getState().phase).toBe('resolution');
    return store;
  }

  it('the CPU auto-retargets the lowest-HP legal Hero when its target already fell', () => {
    vi.useFakeTimers();
    const rnd = vi.spyOn(Math, 'random').mockReturnValue(0.05);
    try {
      // Easy: O1 -> A1 (same column); O2 has no same-column Hero, picks A1 too.
      const store = toCpuResolution({
        board: { ...createInitialState().board, A1: 'card-hero-6', A3: 'card-hero-7' },
        currentHp: { 'card-hero-6': 1, 'card-hero-7': 1 },
      });
      expect(store.getState().oppAttackTargets).toEqual({ O1: 'A1', O2: 'A1' });
      vi.advanceTimersByTime(KILL + OUTCOME_POPUP_MS);
      expect(store.getState().board.A1).toBeNull();
      expect(store.getState().points.opponent).toBeGreaterThan(0);
      vi.advanceTimersByTime(GRAVEYARD_TRAVEL_MS + ATTACK_GAP_MS);
      expect(store.getState().oppAttackTargets.O2).toBe('A3');
      vi.advanceTimersByTime(RETARGET_PAUSE_MS + DICE_ROLL_MS + DICE_HOLD_MS + OUTCOME_POPUP_MS);
      expect(store.getState().board.A3).toBeNull();
    } finally {
      rnd.mockRestore();
      vi.useRealTimers();
    }
  });

  it('a Normal/Hard CPU orders its attacks weakest hitter first, biggest hitter last', () => {
    vi.useFakeTimers();
    const rnd = vi.spyOn(Math, 'random').mockReturnValue(0.05);
    try {
      const store = toCpuResolution({
        difficulty: 'hard',
        board: { ...createInitialState().board, A1: 'card-hero-6', A2: 'card-hero-7' },
      });
      // O2 (dmg 100) swings before O1 (dmg 1600).
      expect(Object.keys(store.getState().oppAttackTargets)).toEqual(['O2', 'O1']);
    } finally {
      rnd.mockRestore();
      vi.useRealTimers();
    }
  });
});

describe('P8 On-Set triggers (v3 wording)', () => {
  /** Place `cardId` via the tribute hand-off (materials already paid). */
  function storeForSet(cardId: string, setKind: 'replen' | 'commit', materials: number, extra: Partial<GameState> = {}) {
    const base = createInitialState();
    return createGameStore({
      ...base,
      phase: 'main',
      hand: [cardId],
      deck: base.deck.filter((id) => id !== cardId),
      pendingSummon: { cardId, setKind, materials },
      ...extra,
    });
  }

  it('Supply Disruption (Normal Set) sends 1 random opponent Hand card to their Replen', () => {
    vi.useFakeTimers();
    try {
      const base = createInitialState();
      const store = createGameStore({
        ...base,
        phase: 'main',
        hand: ['card-hero-16'],
        deck: base.deck.filter((id) => id !== 'card-hero-16'),
        opponentHand: ['o-1', 'o-2', 'o-3'],
        opponentReplen: [],
      });
      store.getState().autoPlaceCard('card-hero-16');
      vi.advanceTimersByTime(SUMMON_SHOWCASE_MS + SET_LAND_MS);
      const s = store.getState();
      expect(s.opponentHand).toHaveLength(2);
      expect(s.opponentReplen).toHaveLength(1);
      expect(['o-1', 'o-2', 'o-3']).toContain(s.opponentReplen[0]);
      expect(s.abilityShowcase).toMatchObject({ cardId: 'card-hero-16', abilityName: 'Supply Disruption' });
      expect(s.notice?.text).toMatch(/^Supply Disruption — .* sent to Replen$/);
      // Queued behind the showcase, the taken CPU Hand card then flashes in its
      // fan spot, then glides to Replen — one beat at a time.
      expect(s.handTargets).toEqual([expect.objectContaining({ cardId: s.opponentReplen[0], side: 'opponent', to: 'replen', phase: 'queued', fromCount: 3 })]);
      vi.advanceTimersByTime(ABILITY_SHOWCASE_MS);
      expect(store.getState().abilityShowcase).toBeNull();
      expect(store.getState().handTargets?.[0]?.phase).toBe('flash');
      vi.advanceTimersByTime(HAND_TARGET_FLASH_MS);
      expect(store.getState().handTargets?.[0]?.phase).toBe('travel');
      vi.advanceTimersByTime(HAND_TARGET_TRAVEL_MS);
      expect(store.getState().handTargets).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('Extra Baggage draws 1 on a Replen Set but not on a Commit Set', () => {
    vi.useFakeTimers();
    try {
      const store = storeForSet('card-hero-51', 'replen', 1);
      store.getState().placePendingSummon('A1');
      vi.advanceTimersByTime(SUMMON_SHOWCASE_MS + SET_LAND_MS + ABILITY_SHOWCASE_MS + SEQ_BEAT_MS);
      expect(store.getState().hand).toHaveLength(1);
      const commit = storeForSet('card-hero-51', 'commit', 1);
      commit.getState().placePendingSummon('A1');
      vi.advanceTimersByTime(SUMMON_SHOWCASE_MS + SET_LAND_MS + ABILITY_SHOWCASE_MS + SEQ_BEAT_MS);
      expect(commit.getState().hand).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('Stay Armed equips the top Weapon from the Deck, then Disturbs the Deck', () => {
    vi.useFakeTimers();
    try {
      const deck = ['card-hero-6', 'card-equipment-11', 'card-hero-7', 'card-equipment-7'];
      const store = storeForSet('card-hero-52', 'replen', 1, { deck });
      store.getState().placePendingSummon('A2');
      vi.advanceTimersByTime(SUMMON_SHOWCASE_MS + SET_LAND_MS);
      const s = store.getState();
      // Topmost Weapon is Headhunter (card-equipment-7 Tankwalker is not a Weapon).
      expect(s.board.C2).toBe('card-equipment-11');
      // Disturb: top card (Tankwalker) → Replen.
      expect(s.replen).toEqual(['card-equipment-7']);
      expect(s.deck).toEqual(['card-hero-6', 'card-hero-7']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('the Deck rule applies to On-Set abilities too: Stay Armed equips, then Disturbs a beat later', () => {
    vi.useFakeTimers();
    try {
      const deck = ['card-hero-6', 'card-equipment-11', 'card-hero-7', 'card-equipment-7'];
      const store = storeForSet('card-hero-52', 'replen', 1, { deck });
      const released: { id: string; at: number }[] = [];
      store.subscribe((s, prev) => {
        for (const h of prev.deckHolds ?? []) {
          if (!(s.deckHolds ?? []).some((d) => d.cardId === h.cardId)) released.push({ id: h.cardId, at: Date.now() });
        }
      });
      store.getState().placePendingSummon('A2');
      vi.advanceTimersByTime(10_000);
      expect(released.map((r) => r.id)).toEqual(['card-equipment-11', 'card-equipment-7']);
      expect(released[1].at - released[0].at).toBeGreaterThanOrEqual(SEQ_BEAT_MS);
    } finally {
      vi.useRealTimers();
    }
  });

  it('Stay Armed does nothing when the Hero is already equipped', () => {
    vi.useFakeTimers();
    try {
      const base = createInitialState();
      const deck = ['card-equipment-11'];
      const store = storeForSet('card-hero-52', 'replen', 1, { deck, board: { ...base.board, C2: 'card-equipment-16' } });
      store.getState().placePendingSummon('A2');
      vi.advanceTimersByTime(SUMMON_SHOWCASE_MS + SET_LAND_MS);
      expect(store.getState().board.C2).toBe('card-equipment-16');
      expect(store.getState().deck).toEqual(['card-equipment-11']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('Domination destroys every enemy Normal Hero; Special Heroes are immune', () => {
    vi.useFakeTimers();
    try {
      const base = createInitialState();
      const o1 = withOpponent(base, 'O1', { level: 1, hp: 50 });
      const o2 = withOpponent(base, 'O2', { level: 2, hp: 80 });
      const o3 = withOpponent(base, 'O3', { level: 3, hp: 120 });
      const store = storeForSet('card-hero-56', 'commit', 1, {
        opponentBoard: { ...base.opponentBoard, O1: 'opp-O1', O2: 'opp-O2', O3: 'opp-O3' },
        opponentCards: { ...o1.opponentCards, ...o2.opponentCards, ...o3.opponentCards },
      });
      store.getState().placePendingSummon('A1');
      vi.advanceTimersByTime(SUMMON_SHOWCASE_MS + SET_LAND_MS);
      const s = store.getState();
      expect(s.opponentBoard.O1).toBeNull();
      expect(s.opponentBoard.O2).toBeNull(); // no material cap any more
      expect(s.opponentBoard.O3).toBe('opp-O3'); // Special Hero immune
      expect(s.opponentGraveyard).toEqual(expect.arrayContaining(['opp-O1', 'opp-O2']));
    } finally {
      vi.useRealTimers();
    }
  });

  it('Reclaim Ops opens a GY Ability Card choice; confirming adds it to the Hand', () => {
    vi.useFakeTimers();
    try {
      const store = storeForSet('card-hero-58', 'commit', 2, { graveyard: ['card-hero-6', 'card-ability-1'] });
      store.getState().placePendingSummon('A1');
      vi.advanceTimersByTime(SUMMON_SHOWCASE_MS + SET_LAND_MS);
      expect(store.getState().onSetChoice).toMatchObject({ sourceCardId: 'card-hero-58', options: ['card-ability-1'] });
      store.getState().resolveOnSetChoice('card-ability-1');
      const s = store.getState();
      expect(s.onSetChoice).toBeNull();
      expect(s.hand).toContain('card-ability-1');
      expect(s.graveyard).toEqual(['card-hero-6']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('Field Disruption lets the player send an enemy Equipment to their Replen, or skip', () => {
    vi.useFakeTimers();
    try {
      const base = createInitialState();
      const opp = withOpponent(base, 'O1', { level: 2 });
      const eq = { id: 'opp-eq', type: 'C', name: 'Enemy Rifle', subType: 'Weapon', rarity: 'Common' } as Card;
      const extra: Partial<GameState> = {
        ...opp,
        opponentCards: { ...opp.opponentCards, 'opp-eq': eq },
        opponentCBoard: { ...base.opponentCBoard, OC1: 'opp-eq' },
        opponentReplen: [],
      };
      const store = storeForSet('card-hero-46', 'replen', 1, extra);
      store.getState().placePendingSummon('A1');
      vi.advanceTimersByTime(SUMMON_SHOWCASE_MS + SET_LAND_MS);
      expect(store.getState().onSetChoice?.options).toEqual(['opp-eq']);
      store.getState().resolveOnSetChoice('opp-eq');
      expect(store.getState().opponentCBoard.OC1).toBeNull();
      expect(store.getState().opponentReplen).toEqual(['opp-eq']);

      const skip = storeForSet('card-hero-46', 'replen', 1, extra);
      skip.getState().placePendingSummon('A1');
      vi.advanceTimersByTime(SUMMON_SHOWCASE_MS + SET_LAND_MS);
      skip.getState().resolveOnSetChoice(null);
      expect(skip.getState().onSetChoice).toBeNull();
      expect(skip.getState().opponentCBoard.OC1).toBe('opp-eq');
    } finally {
      vi.useRealTimers();
    }
  });
});
describe('set permissions in the store', () => {
  it('Troop Lead: Sandman Replen Sets with a single Infantry Hero', () => {
    const base = createInitialState();
    const store = createGameStore({
      ...base,
      hand: ['card-hero-52'],
      deck: base.deck.filter((id) => !['card-hero-52', 'card-hero-1'].includes(id)),
      board: { ...base.board, A1: 'card-hero-1' },
      phase: 'main',
    });
    store.getState().beginDrag('card-hero-52');
    store.getState().dropCard('card-hero-52', 'A2');
    expect(store.getState().pendingTribute).toEqual({ cardId: 'card-hero-52' });
    store.getState().confirmTributeSummon(['A1']);
    const s = store.getState();
    expect(s.board.A1).toBeNull();
    expect(s.replen).toContain('card-hero-1');
    expect(s.pendingSummon).toMatchObject({ cardId: 'card-hero-52', setKind: 'replen', materials: 1 });
  });

  it('Rapid Deployment: Riko is Normal Set straight into a slot', () => {
    const base = createInitialState();
    const store = createGameStore({
      ...base,
      hand: ['card-hero-43'],
      deck: base.deck.filter((id) => id !== 'card-hero-43'),
      phase: 'main',
    });
    store.getState().beginDrag('card-hero-43');
    store.getState().dropCard('card-hero-43', 'A1');
    expect(store.getState().board.A1).toBe('card-hero-43');
    expect(store.getState().pendingTribute).toBeNull();
  });

  it('Shadow Hack: a Jackal Infiltrator used to Replen Set a Jackal offers to mill the CPU', () => {
    vi.useFakeTimers();
    const base = createInitialState();
    const [hack, other, king] = ['card-hero-34', 'card-hero-1', 'card-hero-48'];
    const store = createGameStore({
      ...base,
      hand: [king],
      deck: base.deck.filter((id) => ![hack, other, king].includes(id)),
      board: { ...base.board, A1: hack, A2: other },
      phase: 'main',
    });
    store.getState().beginDrag(king);
    store.getState().dropCard(king, 'A3');
    store.getState().confirmTributeSummon(['A1', 'A2']);
    store.getState().placePendingSummon('A3');
    vi.advanceTimersByTime(SUMMON_SHOWCASE_MS + SET_LAND_MS);
    expect(store.getState().abilityPrompt).toMatchObject({ cardId: hack, abilityName: 'Shadow Hack' });
    const oppDeck = store.getState().opponentDeck;
    store.getState().resolveAbilityPrompt(true);
    const s = store.getState();
    expect(s.graveyard).toContain(hack);
    expect(s.replen).not.toContain(hack);
    expect(s.opponentReplen).toEqual([oppDeck[oppDeck.length - 1]]);
    expect(s.opponentDeck).toHaveLength(oppDeck.length - 1);
    vi.useRealTimers();
  });
});
describe('B-card spells', () => {
  it('Convoy Incoming: pick a Hand card for the GY, then tutor a Devil Dog and Disturb', () => {
    vi.useFakeTimers();
    const base = createInitialState();
    const dogs = base.deck.filter((id) => base.cardsById[id].type === 'A' && base.cardsById[id].name.includes('Devil Dog'));
    expect(dogs.length).toBeGreaterThan(0);
    const spell = 'card-ability-8';
    const fodder = 'card-hero-1';
    const deck = base.deck.filter((id) => id !== spell && id !== fodder);
    const topDog = [...deck].reverse().find((id) => dogs.includes(id))!;
    const store = createGameStore({ ...base, hand: [spell, fodder], deck, phase: 'main' });
    store.getState().beginDrag(spell);
    store.getState().dropCard(spell, 'B1');
    vi.advanceTimersByTime(SUMMON_SHOWCASE_MS + SET_LAND_MS);
    expect(store.getState().spellCost).toMatchObject({ sourceCardId: spell, to: 'graveyard', options: [fodder] });
    store.getState().resolveSpellCost(fodder);
    vi.advanceTimersByTime(5000);
    const s = store.getState();
    expect(s.spellCost).toBeNull();
    expect(s.graveyard).toContain(fodder);
    expect(s.hand).toContain(topDog);
    expect(s.deck).not.toContain(topDog);
    expect(s.replen.length).toBe(1); // Disturb moved the top deck card to Replen
    vi.useRealTimers();
  });

  it('a Hand cost with nothing to pay blocks the spell (it stays in Hand)', () => {
    vi.useFakeTimers();
    const store = storeWithHand(['card-ability-8']);
    store.getState().beginDrag('card-ability-8');
    store.getState().dropCard('card-ability-8', 'B1');
    vi.advanceTimersByTime(SUMMON_SHOWCASE_MS + SET_LAND_MS);
    expect(store.getState().spellCost).toBeNull();
    expect(store.getState().hand).toEqual(['card-ability-8']);
    expect(store.getState().board.B1).toBeNull();
    vi.useRealTimers();
  });

  it('The Armory draws 2 cards', () => {
    vi.useFakeTimers();
    const store = storeWithHand(['card-ability-20']);
    store.getState().beginDrag('card-ability-20');
    store.getState().dropCard('card-ability-20', 'B1');
    vi.advanceTimersByTime(SUMMON_SHOWCASE_MS + SET_LAND_MS + ABILITY_SHOWCASE_MS + SEQ_BEAT_MS);
    expect(store.getState().hand).toHaveLength(2);
    vi.useRealTimers();
  });

  it('play windows: Main Ability Cards only in Main, Battle ones only in your Battle phase', () => {
    vi.useFakeTimers();
    const base = createInitialState();
    const main = 'card-ability-20'; // The Armory (Main)
    const armory = base.cardsById[main];
    const battle = { ...armory, id: 'card-battle-test', timing: 'Battle' };
    const make = (phase: GameState['phase']) =>
      createGameStore({
        ...base,
        cardsById: { ...base.cardsById, [battle.id]: battle },
        hand: [main, battle.id],
        deck: base.deck.filter((id) => id !== main),
        phase,
        turn: 2,
      });
    const drop = (store: ReturnType<typeof make>, id: string) => {
      store.getState().beginDrag(id);
      store.getState().dropCard(id, 'B1');
    };

    const inMain = make('main');
    drop(inMain, battle.id);
    expect(inMain.getState().board.B1).toBeNull();
    expect(inMain.getState().notice?.text).toMatch(/Battle phase/);
    inMain.getState().autoPlaceCard(battle.id);
    expect(inMain.getState().board.B1).toBeNull();

    const inBattle = make('battle');
    drop(inBattle, main);
    expect(inBattle.getState().board.B1).toBeNull();
    expect(inBattle.getState().notice?.text).toMatch(/Main phase/);
    drop(inBattle, battle.id);
    expect(inBattle.getState().board.B1).toBe(battle.id);
    vi.advanceTimersByTime(SUMMON_SHOWCASE_MS + SET_LAND_MS + ABILITY_SHOWCASE_MS + SEQ_BEAT_MS);
    expect(inBattle.getState().hand).toHaveLength(3); // Main card + 2 drawn
    vi.useRealTimers();
  });

  const cast = (store: ReturnType<typeof createGameStore>, spell: string) => {
    store.getState().beginDrag(spell);
    store.getState().dropCard(spell, 'B1');
    vi.advanceTimersByTime(SUMMON_SHOWCASE_MS + SET_LAND_MS);
  };
  const find = (pred: (c: Card) => boolean) => {
    const base = createInitialState();
    return Object.values(base.cardsById).filter(pred).map((c) => c.id);
  };

  it('Snowmobile Transport: reveal 5, add the picked Echo Hero, rest to Replen', () => {
    vi.useFakeTimers();
    const base = createInitialState();
    const spell = 'card-ability-1';
    const echo = find((c) => c.type === 'A' && c.name.includes('Echo'))[0];
    const others = base.deck.filter((id) => id !== spell && id !== echo && !base.cardsById[id].name.includes('Echo'));
    // Deck end is the top: echo sits 3rd from the top.
    const deck = [...others.slice(4), others[0], others[1], echo, others[2], others[3]];
    const store = createGameStore({ ...base, hand: [spell], deck, phase: 'main' });
    cast(store, spell);
    const sc = store.getState().spellChoice!;
    expect(sc).toMatchObject({ kind: 'reveal', options: [echo] });
    expect(sc.revealed).toHaveLength(5);
    expect(store.getState().deck).toHaveLength(deck.length - 5);
    store.getState().resolveSpellChoice(echo);
    const s = store.getState();
    expect(s.spellChoice).toBeNull();
    expect(s.hand).toEqual([echo]);
    expect(s.replen).toHaveLength(4);
    expect(s.replen).not.toContain(echo);
    vi.useRealTimers();
  });

  it('Snowmobile Transport: no Echo revealed sends all 5 to Replen', () => {
    vi.useFakeTimers();
    const base = createInitialState();
    const spell = 'card-ability-1';
    const deck = base.deck.filter((id) => id !== spell && !base.cardsById[id].name.includes('Echo'));
    const store = createGameStore({ ...base, hand: [spell], deck, phase: 'main' });
    cast(store, spell);
    expect(store.getState().spellChoice).toBeNull();
    expect(store.getState().replen).toHaveLength(5);
    vi.useRealTimers();
  });

  it('Black Duffle Bag: each Weapon leaves the Deck on its own beat, then the Disturb', () => {
    vi.useFakeTimers();
    const base = createInitialState();
    const spell = Object.values(base.cardsById).find((c) => c.name === 'Black Duffle Bag')!.id;
    const weapons = find((c) => c.type === 'C' && c.subType === 'Weapon').slice(0, 2);
    const rest = base.deck.filter((id) => id !== spell && !weapons.includes(id) && base.cardsById[id].subType !== 'Weapon');
    const deck = [...rest, ...weapons];
    const store = createGameStore({ ...base, hand: [spell], deck, phase: 'main' });
    const released: { id: string; at: number }[] = [];
    store.subscribe((s, prev) => {
      for (const h of prev.deckHolds ?? []) {
        if (!(s.deckHolds ?? []).some((d) => d.cardId === h.cardId)) released.push({ id: h.cardId, at: Date.now() });
      }
    });
    cast(store, spell);
    vi.advanceTimersByTime(4000);
    const disturbed = rest[rest.length - 1];
    // Top Weapon first, then the next, then the Disturbed card flips to Replen.
    expect(released.map((r) => r.id)).toEqual([weapons[1], weapons[0], disturbed]);
    expect(released[1].at - released[0].at).toBeGreaterThanOrEqual(SEQ_BEAT_MS);
    expect(released[2].at - released[1].at).toBeGreaterThanOrEqual(SEQ_BEAT_MS);
    expect([...store.getState().hand].sort()).toEqual([...weapons].sort());
    expect(store.getState().replen).toEqual([disturbed]);
    vi.useRealTimers();
  });

  it("Man Down!: can't be played without a Coalition loss last turn", () => {
    vi.useFakeTimers();
    const base = createInitialState();
    const spell = 'card-ability-6';
    const deck = base.deck.filter((id) => id !== spell);
    const store = createGameStore({ ...base, hand: [spell], deck, phase: 'main', turn: 3 });
    cast(store, spell);
    expect(store.getState().hand).toEqual([spell]);
    expect(store.getState().board.B1).toBeNull();
    expect(store.getState().deck).toHaveLength(deck.length);
    vi.useRealTimers();
  });

  it('Man Down!: tutors a Coalition Medic after a Coalition Hero fell last turn', () => {
    vi.useFakeTimers();
    const base = createInitialState();
    const spell = 'card-ability-6';
    const medic = find((c) => c.type === 'A' && c.allegiance === 'Coalition' && c.subType === 'Medic')[0];
    const fallen = find((c) => c.type === 'A' && c.allegiance === 'Coalition' && c.id !== medic)[0];
    const deck = [...base.deck.filter((id) => id !== spell && id !== medic && id !== fallen), medic];
    const store = createGameStore({
      ...base,
      hand: [spell],
      deck,
      phase: 'main',
      turn: 3,
      graveyard: [fallen],
      playerHeroLosses: [{ cardId: fallen, turn: 2 }],
    });
    cast(store, spell);
    vi.advanceTimersByTime(5000);
    const s = store.getState();
    expect(s.hand).toEqual([medic]);
    expect(s.replen).toHaveLength(1);
    vi.useRealTimers();
  });

  it('Big Weapon Drop: equips the top Suppressive Weapon to the chosen Heavy Hero', () => {
    vi.useFakeTimers();
    const base = createInitialState();
    const spell = 'card-ability-9';
    const heavy = find((c) => c.type === 'A' && c.subType === 'Heavy')[0];
    const supp = find((c) => c.type === 'C' && c.subType === 'Weapon' && c.weaponClass === 'Suppressive');
    expect(supp.length).toBeGreaterThan(0);
    const deck = [...base.deck.filter((id) => id !== spell && id !== heavy && !supp.includes(id)), supp[0]];
    const store = createGameStore({
      ...base,
      hand: [spell],
      deck,
      phase: 'main',
      board: { ...base.board, A2: heavy },
    });
    cast(store, spell);
    vi.advanceTimersByTime(5000);
    expect(store.getState().spellChoice).toMatchObject({ kind: 'equipAlly', options: [heavy] });
    store.getState().resolveSpellChoice(heavy);
    vi.advanceTimersByTime(5000);
    const s = store.getState();
    expect(s.spellChoice).toBeNull();
    expect(s.board.C2).toBe(supp[0]);
    expect(s.deck).not.toContain(supp[0]);
    expect(s.replen).toHaveLength(1);
    vi.useRealTimers();
  });

  it("Big Weapon Drop: can't be played (or quick-set) with no unequipped Heavy Hero", () => {
    vi.useFakeTimers();
    const base = createInitialState();
    const spell = 'card-ability-9';
    const deck = base.deck.filter((id) => id !== spell);
    const store = createGameStore({ ...base, hand: [spell], deck, phase: 'main' });
    cast(store, spell);
    expect(store.getState().spellChoice).toBeNull();
    expect(store.getState().hand).toEqual([spell]);
    expect(store.getState().board.B1).toBeNull();
    expect(store.getState().notice?.text).toMatch(/can't be played/);
    store.getState().autoPlaceCard(spell);
    expect(store.getState().hand).toEqual([spell]);
    expect(store.getState().abilityCardsPlayed).toBe(0);
    vi.useRealTimers();
  });

  it('Disarm: destroys the chosen enemy Weapon', () => {
    vi.useFakeTimers();
    const base = createInitialState();
    const spell = 'card-ability-17';
    const oc = Object.values(base.opponentCards);
    const enemy = oc.find((c) => c.type === 'A')!.id;
    const weapon = oc.find((c) => c.type === 'C' && c.subType === 'Weapon')!.id;
    const store = createGameStore({
      ...base,
      hand: [spell],
      deck: base.deck.filter((id) => id !== spell),
      phase: 'battle',
      turn: 2,
      opponentBoard: { ...base.opponentBoard, O1: enemy },
      opponentCBoard: { ...base.opponentCBoard, OC1: weapon },
    });
    cast(store, spell);
    expect(store.getState().spellChoice).toMatchObject({ kind: 'destroyEnemyEquip', options: [weapon] });
    store.getState().resolveSpellChoice(weapon);
    const s = store.getState();
    expect(s.opponentCBoard.OC1).toBeNull();
    expect(s.opponentGraveyard).toContain(weapon);
    expect(s.opponentBoard.O1).toBe(enemy);
    vi.useRealTimers();
  });

  it('Unfortunate Standoff: pick your Hero, then an enemy of equal or lower Level; both are destroyed', () => {
    vi.useFakeTimers();
    const base = createInitialState();
    const spell = 'card-ability-14';
    const mine = Object.values(base.cardsById).filter((c) => c.type === 'A').sort((a, b) => (b.level ?? 1) - (a.level ?? 1))[0];
    const enemy = Object.values(base.opponentCards).find((c) => c.type === 'A' && (c.level ?? 1) <= (mine.level ?? 1))!;
    const store = createGameStore({
      ...base,
      hand: [spell],
      deck: base.deck.filter((id) => id !== spell && id !== mine.id),
      phase: 'battle',
      turn: 2,
      board: { ...base.board, A1: mine.id },
      opponentBoard: { ...base.opponentBoard, O1: enemy.id },
    });
    cast(store, spell);
    expect(store.getState().spellChoice).toMatchObject({ kind: 'standoffOwn', options: [mine.id] });
    store.getState().resolveSpellChoice(mine.id);
    expect(store.getState().spellChoice).toMatchObject({ kind: 'standoffEnemy', options: [enemy.id] });
    store.getState().resolveSpellChoice(enemy.id);
    const s = store.getState();
    expect(s.spellChoice).toBeNull();
    expect(s.board.A1).toBeNull();
    expect(s.graveyard).toContain(mine.id);
    expect(s.opponentBoard.O1).toBeNull();
    expect(s.opponentGraveyard).toContain(enemy.id);
    vi.useRealTimers();
  });

  it('Ruined Patrol: picked revealed Hero to Replen, the rest to GY, then tutor a Jackal and Disturb', () => {
    vi.useFakeTimers();
    const base = createInitialState();
    const spell = 'card-ability-4';
    const isJackal = (id: string) => base.cardsById[id].name.includes('Jackal');
    const all = Object.keys(base.cardsById);
    const heroes = all.filter((id) => base.cardsById[id].type === 'A' && !isJackal(id)).slice(0, 3);
    const jackal = all.find((id) => base.cardsById[id].type === 'A' && isJackal(id))!;
    const rest = base.deck.filter((id) => id !== spell && id !== jackal && !heroes.includes(id) && !isJackal(id));
    // Deck end is the top: three non-Jackal Heroes on top, a Jackal deeper down.
    const deck = [jackal, ...rest, ...heroes];
    const store = createGameStore({ ...base, hand: [spell], deck, phase: 'battle', turn: 2 });
    cast(store, spell);
    const sc = store.getState().spellChoice!;
    expect(sc.kind).toBe('revealHeroes');
    expect([...sc.options].sort()).toEqual([...heroes].sort());
    store.getState().resolveSpellChoice(heroes[0]);
    vi.advanceTimersByTime(5000);
    const s = store.getState();
    expect(s.replen).toContain(heroes[0]);
    expect(s.graveyard).toEqual(expect.arrayContaining([heroes[1], heroes[2]]));
    expect(s.hand).toEqual([jackal]);
    expect(s.replen).toHaveLength(2); // picked Hero + Disturb
    vi.useRealTimers();
  });

  it('Team Contingency: send a Hero to the GY, then tutor a Hero of the same Allegiance', () => {
    vi.useFakeTimers();
    const base = createInitialState();
    const spell = 'card-ability-5';
    const fodder = Object.values(base.cardsById).find((c) => c.type === 'A' && c.allegiance)!;
    const same = base.deck.filter((id) => id !== fodder.id && base.cardsById[id].type === 'A' && base.cardsById[id].allegiance === fodder.allegiance);
    expect(same.length).toBeGreaterThan(0);
    const deck = base.deck.filter((id) => id !== spell && id !== fodder.id);
    const top = [...deck].reverse().find((id) => same.includes(id))!;
    const store = createGameStore({ ...base, hand: [spell, fodder.id], deck, phase: 'main' });
    cast(store, spell);
    expect(store.getState().spellChoice).toMatchObject({ kind: 'sendOwnHero', options: [fodder.id] });
    store.getState().resolveSpellChoice(fodder.id);
    vi.advanceTimersByTime(5000);
    const s = store.getState();
    expect(s.graveyard).toContain(fodder.id);
    expect(s.hand).toContain(top);
    expect(s.replen).toHaveLength(1);
    vi.useRealTimers();
  });

  describe('Alliance of Zero', () => {
    const setup = () => {
      const base = createInitialState();
      const spell = 'card-ability-11';
      const dictate = Object.values(base.cardsById).find((c) => c.type === 'A' && c.allegiance === 'Dictate')!.id;
      const zero = Object.values(base.cardsById).find((c) => c.type === 'A' && c.name.includes('Zero') && c.id !== dictate)!.id;
      const store = createGameStore({
        ...base,
        hand: [spell, zero],
        deck: base.deck.filter((id) => id !== spell && id !== dictate && id !== zero),
        graveyard: [dictate],
        playerGySentTurn: { [dictate]: 2 },
        phase: 'main',
        turn: 3,
      });
      return { store, spell, dictate, zero };
    };

    it('recovers a Dictate Hero sent to the GY last turn, then sends a Zero from Hand', () => {
      vi.useFakeTimers();
      const { store, spell, dictate, zero } = setup();
      cast(store, spell);
      expect(store.getState().spellChoice).toMatchObject({ kind: 'recoverSentLastTurn', options: [dictate], optional: true });
      store.getState().resolveSpellChoice(dictate);
      vi.advanceTimersByTime(5000);
      expect(store.getState().spellChoice).toMatchObject({ kind: 'sendFromHand' });
      store.getState().resolveSpellChoice(zero);
      vi.advanceTimersByTime(5000);
      const s = store.getState();
      expect(s.hand).toContain(dictate);
      expect(s.hand).not.toContain(zero);
      expect(s.graveyard).toContain(zero);
      vi.useRealTimers();
    });

    it('declining the optional recovery fizzles the rest', () => {
      vi.useFakeTimers();
      const { store, spell, dictate, zero } = setup();
      cast(store, spell);
      store.getState().resolveSpellChoice(null);
      const s = store.getState();
      expect(s.spellChoice).toBeNull();
      expect(s.graveyard).toContain(dictate);
      expect(s.hand).toContain(zero);
      vi.useRealTimers();
    });
  });
});

describe('tribute materials Set this turn', () => {
  it("a Hero Set this turn can't be a Replen Set material", () => {
    vi.useFakeTimers();
    const base = createInitialState();
    const hand = ['card-hero-1', 'card-hero-40']; // Lv1, Lv3 (needs 3)
    const store = createGameStore({
      ...base,
      hand,
      deck: base.deck.filter((id) => !hand.includes(id) && id !== 'card-hero-17'),
      board: { ...base.board, A2: 'card-hero-17' }, // Lv2, Set on an earlier turn
      phase: 'main',
      turn: 3,
    });
    store.getState().beginDrag('card-hero-1');
    store.getState().dropCard('card-hero-1', 'A1');
    vi.advanceTimersByTime(SUMMON_SHOWCASE_MS + SET_LAND_MS);
    expect(store.getState().heroSetTurn['card-hero-1']).toBe(3);
    // 1 + 2 = 3, but the Lv1 was Set this turn → no legal materials.
    store.getState().beginDrag('card-hero-40');
    store.getState().dropCard('card-hero-40', 'A3');
    expect(store.getState().pendingTribute).toBeNull();
    store.getState().autoPlaceCard('card-hero-40');
    expect(store.getState().pendingTribute).toBeNull();
    // Even a forced confirm is rejected.
    store.setState({ pendingTribute: { cardId: 'card-hero-40' } });
    store.getState().confirmTributeSummon(['A1', 'A2']);
    expect(store.getState().board.A1).toBe('card-hero-1');
    expect(store.getState().pendingSummon).toBeNull();
    vi.useRealTimers();
  });
});

describe('Set-turn attack rule', () => {
  const HERO = 'card-hero-1';
  const WEAPON = 'card-equipment-13';
  const fresh = (hand: string[]) => {
    const base = createInitialState();
    return createGameStore({ ...base, hand, deck: base.deck.filter((id) => !hand.includes(id)), phase: 'main' });
  };

  it('a Hero Set this turn cannot attack', () => {
    vi.useFakeTimers();
    const store = fresh([HERO]);
    store.getState().beginDrag(HERO);
    store.getState().dropCard(HERO, 'A1');
    vi.advanceTimersByTime(SUMMON_SHOWCASE_MS + 2000);
    expect(store.getState().board.A1).toBe(HERO);
    expect(store.getState().heroSetTurn[HERO]).toBe(store.getState().turn);
    store.setState({ phase: 'battle' });
    store.getState().aimAttack('A1');
    expect(store.getState().targeting).toBeNull();
    vi.useRealTimers();
  });

  it('can attack the turn it is Set once a Weapon is equipped', () => {
    vi.useFakeTimers();
    const store = fresh([HERO, WEAPON]);
    store.getState().beginDrag(HERO);
    store.getState().dropCard(HERO, 'A1');
    vi.advanceTimersByTime(SUMMON_SHOWCASE_MS + 2000);
    store.getState().beginDrag(WEAPON);
    store.getState().dropCard(WEAPON, 'C1');
    vi.advanceTimersByTime(SUMMON_SHOWCASE_MS + 2000);
    expect(store.getState().board.C1).toBe(WEAPON);
    store.setState({ phase: 'battle' });
    store.getState().aimAttack('A1');
    expect(store.getState().targeting).toBe('A1');
    vi.useRealTimers();
  });

  it('a Hero Set on an earlier turn can attack', () => {
    const store = fresh([]);
    store.setState({ board: { ...store.getState().board, A1: HERO } });
    store.setState({ turn: store.getState().turn + 2, phase: 'battle' });
    store.getState().aimAttack('A1');
    expect(store.getState().targeting).toBe('A1');
  });

  it('an opponent Hero placed this turn cannot attack without a Weapon', () => {
    const base = createInitialState();
    const store = createGameStore({ ...base, activePlayer: 'opponent' });
    const opp = 'opp-deck-hero-1';
    store.setState({ opponentBoard: { ...store.getState().opponentBoard, O1: opp } });
    expect(heroCanAttack(store.getState(), 'opponent', 'O1')).toBe(false);
    store.setState({ opponentCBoard: { ...store.getState().opponentCBoard, OC1: 'opp-deck-equipment-13' } });
    expect(heroCanAttack(store.getState(), 'opponent', 'O1')).toBe(true);
  });

  it('entries for cards leaving the field are pruned', () => {
    const store = fresh([]);
    store.setState({ board: { ...store.getState().board, A1: HERO }, counters: { [HERO]: 2 } });
    store.setState({ board: { ...store.getState().board, A1: null } });
    expect(store.getState().heroSetTurn[HERO]).toBeUndefined();
    expect(store.getState().counters[HERO]).toBeUndefined();
  });
});

describe('Goliath abilities', () => {
  const GOLIATH = 'card-hero-59';
  const withGoliath = () => {
    const base = createInitialState();
    const store = createGameStore({
      ...base,
      deck: base.deck.filter((id) => id !== GOLIATH),
      phase: 'main',
    });
    store.setState({
      board: { ...store.getState().board, A1: GOLIATH },
      opponentBoard: { O1: 'opp-deck-hero-1', O2: 'opp-deck-hero-23', O3: 'opp-deck-hero-5', O4: null },
    });
    return store;
  };

  it('Heavy Suppression debuffs up to 2 enemy Heroes until the opponent turn ends', () => {
    vi.useFakeTimers();
    const store = withGoliath();
    const before = opponentEffectiveStats(store.getState(), 'O1').acc.value;
    store.getState().activateAbility(GOLIATH, 0);
    expect(store.getState().abilityTargeting).toMatchObject({ step: 'target' });
    store.getState().chooseAbilityTargets(['opp-deck-hero-1', 'opp-deck-hero-23', 'opp-deck-hero-5']);
    expect(store.getState().abilityTargeting).not.toBeNull(); // 3 > max 2
    store.getState().chooseAbilityTargets(['opp-deck-hero-1', 'opp-deck-hero-23']);
    const s = store.getState();
    expect(s.abilityTargeting).toBeNull();
    expect(Object.keys(s.enemyStatDebuffs).sort()).toEqual(['opp-deck-hero-1', 'opp-deck-hero-23']);
    expect(opponentEffectiveStats(s, 'O1').acc.value).toBeLessThan(before);
    vi.useRealTimers();
  });

  it('Iron Wall forces enemy attacks onto Goliath', () => {
    const store = withGoliath();
    store.getState().activateAbility(GOLIATH, 2);
    const at = store.getState().abilityTargeting;
    if (at) store.getState().chooseAbilityCost(store.getState().hand[0]);
    expect(store.getState().forcedTarget).toBe(GOLIATH);
  });
});

describe('Counters', () => {
  const RIFLEMAN = 'card-hero-19';

  it('Devil Dog Rifleman gains a counter each End; at 3 it can transform into a Devil Dog Special', () => {
    vi.useFakeTimers();
    const base = createInitialState();
    const store = createGameStore({ ...base, deck: base.deck.filter((id) => id !== RIFLEMAN), phase: 'main' });
    store.setState({ board: { ...store.getState().board, A1: RIFLEMAN }, counters: { [RIFLEMAN]: 2 } });
    store.setState({ phase: 'battle' });
    store.getState().advancePhase(); // battle -> resolution
    vi.advanceTimersByTime(RESOLUTION_ROLL_DELAY_MS + 400); // -> end
    expect(store.getState().phase).toBe('end');
    expect(store.getState().counters[RIFLEMAN]).toBe(3);
    expect(store.getState().counterPrompt).toMatchObject({ cardId: RIFLEMAN });
    vi.advanceTimersByTime(END_PHASE_DWELL_MS * 2);
    expect(store.getState().activePlayer).toBe('player'); // hand-off waits on the prompt
    const deckBefore = store.getState().deck;
    store.getState().resolveCounterPrompt(true);
    vi.advanceTimersByTime(SUMMON_SHOWCASE_MS + SET_LAND_MS);
    const s = store.getState();
    expect(s.replen).toContain(RIFLEMAN);
    const special = s.cardsById[s.board.A1!];
    expect(special.name).toContain('Devil Dog');
    expect(special.level).toBeGreaterThanOrEqual(3);
    expect(s.deck.length).toBe(deckBefore.length - 2); // Special pulled + Disturb
    vi.advanceTimersByTime(END_PHASE_DWELL_MS + 10);
    expect(store.getState().activePlayer).toBe('opponent');
    vi.useRealTimers();
  });

  it('two Riflemen hitting 3 together each Set a Special; with none left the prompt is skipped and a notice shows', () => {
    vi.useFakeTimers();
    try {
      const base = createInitialState(Math.random, COALITION_DECK);
      const rifles = Object.keys(base.cardsById).filter((id) => base.cardsById[id].name === 'Devil Dog Rifleman');
      const specials = base.deck.filter((id) => /^Devil Dog \d/.test(base.cardsById[id].name));
      // Keep exactly one Special in the Deck.
      const deck = base.deck.filter((id) => !rifles.includes(id) && !specials.slice(1).includes(id));
      const store = createGameStore({ ...base, deck, phase: 'battle', turn: 3 });
      store.setState({ board: { ...store.getState().board, A1: rifles[0], A2: rifles[1] }, counters: { [rifles[0]]: 2, [rifles[1]]: 2 } });
      store.getState().advancePhase();
      vi.advanceTimersByTime(RESOLUTION_ROLL_DELAY_MS + 400);
      expect(store.getState().counterPrompt?.cardId).toBe(rifles[0]);
      store.getState().resolveCounterPrompt(true);
      vi.advanceTimersByTime(SUMMON_SHOWCASE_MS + SET_LAND_MS);
      const s = store.getState();
      expect(s.board.A1).toBe(specials[0]);
      expect(s.counterPrompt).toBeNull();
      expect(s.board.A2).toBe(rifles[1]); // not sent away for nothing
      expect(s.notice?.text).toMatch(/no "Devil Dog" Special Hero left/);
    } finally {
      vi.useRealTimers();
    }
  });

  it('Zero Path Escort counts damage and hits its threshold (3) for the GY swap', () => {
    const ca = counterAbility(createInitialState().opponentCards['opp-deck-hero-7']);
    expect(ca?.effect).toMatchObject({ gain: 'inflictDamage', threshold: 3, sendTo: 'graveyard', setFamily: 'Zero' });
    expect(ca?.ir.optional).toBeFalsy();
  });
});

describe('turn-1 skip and points', () => {
  it('turn 1 Main skips Battle and goes straight to End (no empty-field points on turn 1)', () => {
    vi.useFakeTimers();
    try {
      const store = createGameStore({ ...createInitialState(), phase: 'main', turn: 1 });
      store.getState().advancePhase();
      expect(store.getState().phase).toBe('end');
      expect(store.getState().points).toEqual({ player: 0, opponent: 0 });
    } finally {
      vi.useRealTimers();
    }
  });

  it('ending a later turn with no Heroes gives the opponent 3 points', () => {
    vi.useFakeTimers();
    try {
      const store = createGameStore({ ...createInitialState(), phase: 'main', turn: 2 });
      store.getState().advancePhase(); // battle
      store.getState().advancePhase(); // resolution
      vi.advanceTimersByTime(RESOLUTION_ROLL_DELAY_MS + 400);
      expect(store.getState().phase).toBe('end');
      expect(store.getState().points.opponent).toBe(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('reaching 15 points declares a winner', () => {
    vi.useFakeTimers();
    try {
      const store = createGameStore({ ...createInitialState(), phase: 'main', turn: 2, points: { player: 0, opponent: 13 } });
      store.getState().advancePhase();
      store.getState().advancePhase();
      vi.advanceTimersByTime(RESOLUTION_ROLL_DELAY_MS + 400);
      expect(store.getState().points.opponent).toBe(16);
      expect(store.getState().winner).toBe('opponent');
    } finally {
      vi.useRealTimers();
    }
  });
});
