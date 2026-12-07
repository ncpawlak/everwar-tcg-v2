import { afterEach, describe, expect, it, vi } from 'vitest';
import { abilityCardBlocked, abilityCardUnusable, echoLeadPenalty, legalTargets, maxAttacks } from './cardRules';
import { COALITION_DECK, createInitialState } from '../state/cardData';
import { createGameStore } from '../state/gameStore';
import { heroCanAttack } from '../state/combatStats';
import type { Card, GameState } from '../state/types';

const mine = (s: GameState, name: string) => Object.values(s.cardsById).find((c) => c.name === name)!;
const theirs = (s: GameState, name: string) => Object.values(s.opponentCards).find((c) => c.name === name)!;
const firstOther = (cards: Record<string, Card>, pred: (c: Card) => boolean, skip: string[]) =>
  Object.values(cards).find((c) => pred(c) && !skip.includes(c.id))!;

afterEach(() => vi.useRealTimers());

describe('card rules', () => {
  it('Weapon Required: an unarmed Hero cannot attack; a Weapon unlocks it', () => {
    const s = createInitialState();
    const king = theirs(s, 'King, Jackal Lead');
    const weapon = firstOther(s.opponentCards, (c) => c.subType === 'Weapon', []);
    const base: GameState = { ...s, turn: 5, opponentBoard: { ...s.opponentBoard, O1: king.id } };
    expect(heroCanAttack(base, 'opponent', 'O1')).toBe(false);
    const armed = { ...base, opponentCBoard: { ...base.opponentCBoard, OC1: weapon.id } };
    expect(heroCanAttack(armed, 'opponent', 'O1')).toBe(true);
  });

  it('Echo Lead grants a second attack with another Echo Hero, -20 ACC unarmed', () => {
    const s = createInitialState();
    const hill = mine(s, 'Echo 1: Hill');
    const kodiak = mine(s, 'Echo 2: Kodiak');
    const lead = [hill, kodiak].find((c) => c.abilities?.some((a) => a.startsWith('Echo Lead:')))!;
    const other = lead === hill ? kodiak : hill;
    const st: GameState = { ...s, board: { ...s.board, A1: lead.id, A2: other.id } };
    expect(maxAttacks(st, 'player', 'A1')).toBe(2);
    expect(echoLeadPenalty(st, 'player', 'A1', 2)).toBe(-20);
    expect(echoLeadPenalty(st, 'player', 'A1', 1)).toBe(0);
  });

  it('bonus attacks add to the attack count', () => {
    const s = createInitialState();
    const king = theirs(s, 'King, Jackal Lead');
    const st: GameState = { ...s, opponentBoard: { ...s.opponentBoard, O1: king.id }, bonusAttacks: { [king.id]: 1 } };
    expect(maxAttacks(st, 'opponent', 'O1')).toBe(2);
  });

  it('untargetable Heroes drop out and Armored Aggro forces its own target', () => {
    const s = createInitialState();
    const [a, b] = Object.values(s.opponentCards).filter((c) => c.type === 'A' && !c.abilities?.length);
    const bison = theirs(s, 'Bison, The Jackal Wall');
    const st: GameState = {
      ...s,
      turn: 3,
      opponentBoard: { ...s.opponentBoard, O1: a.id, O2: b.id, O3: bison.id },
      untargetableTurn: { [a.id]: 3 },
    };
    expect(legalTargets(st, 'opponent')).toEqual(['O2', 'O3']);
    expect(legalTargets({ ...st, oppForcedTarget: { cardId: bison.id, turn: 3 } }, 'opponent')).toEqual(['O3']);
    expect(legalTargets({ ...st, oppForcedTarget: { cardId: bison.id, turn: 4 } }, 'opponent')).toEqual(['O2', 'O3']);
  });

  it('Ballistic Soak hides other Zero Heroes but never a Shield of Zero, even with two Shields out', () => {
    const s = createInitialState();
    const shield = theirs(s, 'Shield of Zero');
    const shield2: Card = { ...shield, id: `${shield.id}-c2` };
    const head = theirs(s, 'Zero-Head');
    const st: GameState = {
      ...s,
      opponentCards: { ...s.opponentCards, [shield2.id]: shield2 },
      opponentBoard: { ...s.opponentBoard, O1: shield.id, O2: shield2.id, O3: head.id },
    };
    expect(legalTargets(st, 'opponent')).toEqual(['O1', 'O2']);
  });

  it('Disconnected Comms allows 1 Ability Card per turn; Comm Jam bans Continuous ones', () => {
    const s = createInitialState();
    const spell = firstOther(s.cardsById, (c) => c.type === 'B' && !c.continuous, []);
    const cont = firstOther(s.cardsById, (c) => c.type === 'B' && !!c.continuous, []);
    const comm: GameState = { ...s, opponentBoard: { ...s.opponentBoard, O1: theirs(s, 'Zero-Comm').id } };
    expect(abilityCardBlocked(comm, spell)).toBeNull();
    expect(abilityCardBlocked({ ...comm, abilityCardsPlayed: 1 }, spell)).toMatch(/Disconnected Comms/);
    const jam: GameState = { ...s, opponentBoard: { ...s.opponentBoard, O1: theirs(s, 'Killswitch').id } };
    expect(abilityCardBlocked(jam, cont)).toMatch(/Comm Jam/);
    expect(abilityCardBlocked(jam, spell)).toBeNull();
  });

  it('an Ability Card that would do nothing is unusable (player and CPU)', () => {
    const s = createInitialState(Math.random, COALITION_DECK);
    const drop = mine(s, 'Big Weapon Drop');
    const heavy = firstOther(s.cardsById, (c) => c.type === 'A' && c.subType === 'Heavy', []);
    expect(abilityCardUnusable(s, drop, 'player')).toMatch(/can't be played/);
    expect(abilityCardUnusable({ ...s, board: { ...s.board, A1: heavy.id } }, drop, 'player')).toBeNull();
    const snow = theirs(s, 'Snowmobile Transport');
    expect(abilityCardUnusable(s, snow, 'opponent')).toBeNull();
    expect(abilityCardUnusable({ ...s, opponentDeck: [] }, snow, 'opponent')).toMatch(/can't be played/);
  });
});

describe('store ability hooks', () => {
  it('Wingman returns to the Hand the first time it reaches the GY only', () => {
    vi.useFakeTimers();
    const store = createGameStore();
    const wingman = mine(store.getState(), 'Wingman');
    const s = store.getState();
    store.setState({ deck: s.deck.filter((id) => id !== wingman.id), hand: [], graveyard: [wingman.id] });
    vi.advanceTimersByTime(1000);
    expect(store.getState().hand).toContain(wingman.id);
    expect(store.getState().graveyard).not.toContain(wingman.id);
    store.setState({ hand: [], graveyard: [wingman.id] });
    vi.advanceTimersByTime(1000);
    expect(store.getState().graveyard).toContain(wingman.id);
  });

  it('counts CPU Heroes leaving the field on the player turn (Scavenge The Dead)', () => {
    const store = createGameStore();
    const s = store.getState();
    const hero = firstOther(s.opponentCards, (c) => c.type === 'A', []);
    store.setState({ activePlayer: 'player', opponentBoard: { ...s.opponentBoard, O1: hero.id } });
    store.setState({ opponentBoard: { ...store.getState().opponentBoard, O1: null }, opponentGraveyard: [hero.id] });
    expect(store.getState().enemyDownThisTurn).toBe(1);
  });
});
