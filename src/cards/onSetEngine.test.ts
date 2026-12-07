import { describe, it, expect } from 'vitest';
import { createInitialState } from '../state/cardData';
import type { Card, GameState } from '../state/types';
import { applyMaterialTrigger, applyOnSetAuto, applyOnSetPick, materialTriggers, onSetOptions, onSetTriggers } from './onSetEngine';

const base = createInitialState();
const opp = (pred: (c: Card) => boolean) => Object.values(base.opponentCards).find(pred)!;
const mine = (pred: (c: Card) => boolean) => Object.values(base.cardsById).find(pred)!;
const trigger = (s: GameState, id: string, kind: 'normal' | 'replen' | 'commit') => onSetTriggers(s, 'opponent', id, kind)[0].ir;

describe('On-Set engine (CPU side)', () => {
  it('Extra Baggage draws for the CPU when Replen Set', () => {
    const byrd = opp((c) => c.name.startsWith('Byrd'));
    const s: GameState = { ...base, opponentBoard: { ...base.opponentBoard, O1: byrd.id } };
    expect(applyOnSetAuto(s, 'opponent', 'O1', trigger(s, byrd.id, 'replen'), 1)).toMatchObject({ applied: true, draw: 1 });
  });

  it('Stay Armed equips the top Weapon of the CPU Deck, then Disturbs', () => {
    const sandman = opp((c) => c.name.includes('Sandman'));
    const weapon = opp((c) => c.type === 'C' && c.subType === 'Weapon');
    const filler = opp((c) => c.type === 'A' && c.id !== sandman.id);
    const s: GameState = {
      ...base,
      opponentBoard: { ...base.opponentBoard, O2: sandman.id },
      opponentDeck: [filler.id, weapon.id, 'opp-top'],
    };
    const r = applyOnSetAuto(s, 'opponent', 'O2', trigger(s, sandman.id, 'replen'), 1);
    expect(r.applied).toBe(true);
    expect(r.patch.opponentCBoard?.OC2).toBe(weapon.id);
    expect(r.patch.opponentDeck).toEqual([filler.id]);
    expect(r.patch.opponentReplen).toEqual(['opp-top']);
  });

  it('Domination destroys only the player\'s Normal (level ≤ 2) Heroes and records the losses', () => {
    const glad = opp((c) => c.name === 'Gladiator');
    const normal = mine((c) => c.type === 'A' && (c.level ?? 1) <= 2);
    const special = mine((c) => c.type === 'A' && (c.level ?? 1) >= 3);
    const s: GameState = {
      ...base,
      turn: 4,
      board: { ...base.board, A1: normal.id, A2: special.id },
      opponentBoard: { ...base.opponentBoard, O1: glad.id },
    };
    const r = applyOnSetAuto(s, 'opponent', 'O1', trigger(s, glad.id, 'commit'), 2);
    expect(r.patch.board?.A1).toBeNull();
    expect(r.patch.board?.A2).toBe(special.id);
    expect(r.patch.graveyard).toContain(normal.id);
    expect(r.patch.playerHeroLosses).toEqual([{ cardId: normal.id, turn: 4 }]);
  });

  it('Field Disruption picks player Equipment (any column) and sends it to the player\'s Replen', () => {
    const comm = opp((c) => c.name === 'Zero-Comm');
    const weapon = mine((c) => c.type === 'C' && c.subType === 'Weapon');
    const s: GameState = { ...base, board: { ...base.board, C3: weapon.id }, opponentBoard: { ...base.opponentBoard, O1: comm.id } };
    const ir = trigger(s, comm.id, 'normal');
    expect(onSetOptions(s, 'opponent', ir)).toEqual([weapon.id]);
    const r = applyOnSetPick(s, 'opponent', ir, weapon.id);
    expect(r.patch.board?.C3).toBeNull();
    expect(r.patch.replen).toEqual([weapon.id]);
  });

  it('Shadow Hack fires only for a Jackal Replen Set and mills the player\'s Deck', () => {
    const hack = opp((c) => c.name === 'Jackal Infiltrator');
    const king = opp((c) => c.name.startsWith('King'));
    const other = opp((c) => c.type === 'A' && !c.name.includes('Jackal'));
    const s: GameState = { ...base, opponentReplen: [hack.id] };
    expect(materialTriggers(s, 'opponent', other.id, 'replen', [hack.id])).toEqual([]);
    const [hit] = materialTriggers(s, 'opponent', king.id, 'replen', [hack.id]);
    expect(hit.ir.name).toBe('Shadow Hack');
    const r = applyMaterialTrigger(s, 'opponent', hit);
    expect(r.patch.opponentGraveyard).toEqual([hack.id]);
    expect(r.patch.opponentReplen).toEqual([]);
    expect(r.patch.replen).toEqual([base.deck[base.deck.length - 1]]);
  });
});
