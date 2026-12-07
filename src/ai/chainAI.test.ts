import { describe, it, expect } from 'vitest';
import { createInitialState } from '../state/cardData';
import type { GameState } from '../state/types';
import { cheapestHandCard } from './chainAI';

const base = createInitialState();
const opp = (n: string) => Object.values(base.opponentCards).find((c) => c.name === n)!;
const filler = Object.values(base.opponentCards).find((c) => c.type === 'B')!;
const zero = opp('Zero-Soldier');
const emptyBoard = { O1: null, O2: null, O3: null, O4: null };
const cpu = (patch: Partial<GameState> = {}): GameState => ({
  ...base,
  difficulty: 'hard',
  opponentBoard: emptyBoard,
  opponentHand: [zero.id, filler.id],
  ...patch,
});

describe('chain-aware hand costs', () => {
  it('spends Zero-Soldier on a Hand → GY cost so Unnerving Survival re-Sets it', () => {
    expect(cheapestHandCard(cpu(), 'spell', 'graveyard')).toBe(zero.id);
  });

  it('keeps Zero-Soldier when nothing chains off the send', () => {
    const full = { O1: 'a', O2: 'b', O3: 'c', O4: 'd' };
    expect(cheapestHandCard(cpu(), 'spell', 'replen')).toBe(filler.id);
    expect(cheapestHandCard(cpu({ opponentBoard: full }), 'spell', 'graveyard')).toBe(filler.id);
    expect(cheapestHandCard(cpu({ difficulty: 'easy' }), 'spell', 'graveyard')).toBe(filler.id);
    const used = { [zero.id]: [`Unnerving Survival#${base.turn}`] };
    expect(cheapestHandCard(cpu({ usedActivatedAbilities: used }), 'spell', 'graveyard')).toBe(filler.id);
  });
});
