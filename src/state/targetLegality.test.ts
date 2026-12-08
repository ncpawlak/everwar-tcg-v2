import { describe, expect, it } from 'vitest';
import { createInitialState } from './cardData';
import { attackerState, battleReadiness, targetLegality } from './targetLegality';
import { attackBlockReason } from './combatStats';
import type { Card, GameState, OppSlotId } from './types';

function battleState(over: Partial<GameState> = {}): GameState {
  const base = createInitialState();
  const opp = (slot: OppSlotId, name: string): Card =>
    ({ id: `opp-${slot}`, type: 'A', name, cost: 4, hp: 4000, dmg: 1600, acc: 120, rarity: 'Epic', effect: '', flavor: '' }) as Card;
  return {
    ...base,
    phase: 'battle',
    activePlayer: 'player',
    board: { ...base.board, A1: 'card-hero-6', A2: 'card-hero-7' },
    opponentBoard: { ...base.opponentBoard, O1: 'opp-O1', O2: 'opp-O2' },
    opponentCards: { ...base.opponentCards, 'opp-O1': opp('O1', 'Alpha'), 'opp-O2': opp('O2', 'Bravo') },
    ...over,
  };
}

describe('targetLegality', () => {
  it('allows any targetable Hero when nothing is forced', () => {
    const s = battleState();
    expect(targetLegality(s, 'A1', 'O1')).toEqual({ ok: true, forced: false });
    expect(targetLegality(s, 'A1', 'O3')).toMatchObject({ ok: false, code: 'empty' });
  });

  it('flags untargetable Heroes and forced targets with a reason', () => {
    const s = battleState({ untargetableTurn: { 'opp-O1': 1 }, turn: 1 } as Partial<GameState>);
    expect(targetLegality(s, 'A1', 'O1')).toEqual({
      ok: false,
      code: 'untargetable',
      reason: "Alpha can't be targeted for attacks",
    });

    const t = battleState({ oppForcedTarget: { cardId: 'opp-O2', turn: 2 }, turn: 2 } as Partial<GameState>);
    expect(targetLegality(t, 'A1', 'O2')).toEqual({ ok: true, forced: true });
    expect(targetLegality(t, 'A1', 'O1')).toEqual({ ok: false, code: 'forced', reason: 'You must target Bravo' });
  });
});

describe('attacker state', () => {
  it('reports ready / aiming / declared / blocked and the readiness count', () => {
    const s = battleState({
      turn: 3,
      heroSetTurn: { 'card-hero-7': 3 },
      targeting: null,
      attackTargets: { A1: 'O1' },
    } as Partial<GameState>);
    expect(attackerState(s, 'A1')).toBe('declared');
    expect(attackerState(s, 'A2')).toBe('blocked');
    expect(attackBlockReason(s, 'player', 'A2')).toBe('Set this turn');
    expect(attackerState(s, 'A3')).toBeNull();
    expect(battleReadiness(s)).toEqual({ declared: 1, total: 1 });

    const aiming = { ...s, attackTargets: {}, targeting: 'A1' } as GameState;
    expect(attackerState(aiming, 'A1')).toBe('aiming');
    expect(battleReadiness(aiming)).toEqual({ declared: 0, total: 1 });
  });
});
