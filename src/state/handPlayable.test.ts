import { describe, expect, it } from 'vitest';
import { createInitialState } from './cardData';
import { handCardPlayable } from './handPlayable';
import type { Card, GameState } from './types';

const hero = (id: string, level: number): Card =>
  ({ id, type: 'A', name: id, level, hp: 100, dmg: 40, acc: 80, abilities: [] }) as unknown as Card;

function mainState(over: Partial<GameState> = {}): GameState {
  const base = createInitialState();
  const cards = { h1: hero('h1', 1), h3: hero('h3', 3), b1: hero('b1', 1), b2: hero('b2', 1) };
  return {
    ...base,
    phase: 'main',
    activePlayer: 'player',
    turn: 2,
    hand: ['h1', 'h3'],
    cardsById: { ...base.cardsById, ...cards },
    ...over,
  };
}

describe('handCardPlayable', () => {
  it('needs the play window and an open legal slot', () => {
    const s = mainState();
    expect(handCardPlayable(s, 'h1')).toBe(true);
    expect(handCardPlayable({ ...s, phase: 'battle' }, 'h1')).toBe(false);
    expect(handCardPlayable({ ...s, activePlayer: 'opponent' }, 'h1')).toBe(false);
    const full = { ...s, board: { ...s.board, A1: 'x1', A2: 'x2', A3: 'x3', A4: 'x4' } };
    expect(handCardPlayable(full, 'h1')).toBe(false);
  });

  it('gates tribute summons on affordable materials', () => {
    const s = mainState();
    expect(handCardPlayable(s, 'h3')).toBe(false);
    const withMats = { ...s, board: { ...s.board, A1: 'b1', A2: 'b2' }, heroSetTurn: {} };
    // 1 + 1 ≠ 3: still not affordable.
    expect(handCardPlayable(withMats, 'h3')).toBe(false);
    const cards = { ...withMats.cardsById, b2: hero('b2', 2) };
    expect(handCardPlayable({ ...withMats, cardsById: cards }, 'h3')).toBe(true);
  });
});
