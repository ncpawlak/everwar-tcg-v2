import { describe, it, expect } from 'vitest';
import { createInitialState } from '../state/cardData';
import type { Card, GameState } from '../state/types';
import { cheapestHandCard, materialPayoff, setupBonus } from './chainAI';
import { pickFreeHero } from './opponentAI';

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

describe('Set-path setup and aura synergy', () => {
  const clone = (c: Card, patch: Partial<Card>): Card => ({ ...c, ...patch });
  const grunt = opp('Wasteland Soldier');
  const sandman = clone(grunt, {
    id: 'sandman', name: 'Devil Dog 1: Sandman', level: 3, hp: 130, dmg: 80, acc: 100, armor: 20,
    abilities: ['Troop Lead: This Hero can be Replen Set with 1 Infantry Hero.'],
  });
  const recon = clone(grunt, { id: 'recon', subType: 'Recon', hp: 150 });
  const withCards = (extra: Card[], patch: Partial<GameState>) =>
    cpu({ opponentCards: { ...base.opponentCards, ...Object.fromEntries(extra.map((c) => [c.id, c])) }, ...patch });

  it('Sets the Infantry Hero that unlocks Troop Lead before a stronger Hero', () => {
    expect(pickFreeHero(withCards([recon], { opponentHand: [recon.id, grunt.id] }), 'hard')).toBe(recon.id);
    const s = withCards([recon, sandman], { opponentHand: [recon.id, grunt.id, sandman.id] });
    expect(setupBonus(s, 'opponent', grunt)).toBeGreaterThan(0);
    expect(pickFreeHero(s, 'hard')).toBe(grunt.id);
  });

  it('pairs Shield of Zero with the Zero Heroes it protects', () => {
    const shield = opp('Shield of Zero');
    const rifle = opp('Hooded Rifleman');
    const hand = { opponentHand: [shield.id, rifle.id] };
    expect(pickFreeHero(cpu(hand), 'hard')).toBe(rifle.id);
    expect(pickFreeHero(cpu({ ...hand, opponentBoard: { ...emptyBoard, O1: zero.id } }), 'hard')).toBe(shield.id);
  });

  it('credits Shadow Hack when Jackal Infiltrator is a Jackal tribute material', () => {
    const hack = opp('Jackal Infiltrator');
    const king = opp('King, Jackal Lead');
    expect(materialPayoff(cpu(), 'opponent', hack.id, king, 'replen')).toBeGreaterThan(0);
    expect(materialPayoff(cpu(), 'opponent', hack.id, zero, 'replen')).toBe(0);
  });
});
