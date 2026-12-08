import { describe, it, expect } from 'vitest';
import { createInitialState } from '../state/cardData';
import type { Card, GameState } from '../state/types';
import { equipAllowedOn, highGroundAllows, thermalDroneAcc, abilityCardUnusable } from '../abilities/cardRules';
import { applyHitRiders, coverReduction, newHitRiderAcc, unconfirmedKillCandidate } from './combatHooks';
import { parseSpell } from '../abilities/spells';
import { parseAbilities } from '../abilities/parseAbility';
import { beginStep, finishStep } from './spellEngine';
import { applyActivation, holoMarkAcc } from './activationEngine';
import { applyOnSetPick, deckTopCards, reorderDeckTop } from './onSetEngine';
import { activateScavenge, continuousEndOfTurn, scavengeActivatable, targetDesignationMill } from './continuousCards';

const base = createInitialState();
const mine = (n: string) => Object.values(base.cardsById).find((c) => c.name === n)!;
const opp = (n: string) => Object.values(base.opponentCards).find((c) => c.name === n)!;
const weapon = (cards: Record<string, Card>) => Object.values(cards).find((c) => c.subType === 'Weapon')!;
const brick = mine('Devil Dog 4: Brick');
const engineer = mine('Glacial Engineer');
const empty = { A1: null, A2: null, A3: null, A4: null, B1: null, B2: null, B3: null, B4: null, C1: null, C2: null, C3: null, C4: null };

describe('Equipment outside the decklists', () => {
  it('High-Ground Deployment only equips Recon Heroes and blocks unarmed attackers', () => {
    const hg = opp('High-Ground Deployment');
    expect(equipAllowedOn(hg, brick)).toBe(true);
    expect(equipAllowedOn(hg, engineer)).toBe(false);
    const s: GameState = {
      ...base,
      board: { ...base.board, ...empty, A1: mine('Gladiator').id },
      opponentBoard: { ...base.opponentBoard, O1: opp('Devil Dog 4: Brick').id },
      opponentCBoard: { ...base.opponentCBoard, OC1: hg.id },
    };
    expect(highGroundAllows(s, 'opponent', 'O1', 'A1')).toBe(false);
    expect(highGroundAllows({ ...s, board: { ...s.board, C1: weapon(base.cardsById).id } }, 'opponent', 'O1', 'A1')).toBe(true);
  });

  it('Thermal Recon Drone gives +10 ACC per enemy Hero', () => {
    const s: GameState = {
      ...base,
      board: { ...base.board, ...empty, A1: brick.id, C1: mine('Thermal Recon Drone').id },
      opponentBoard: { ...base.opponentBoard, O1: opp('Gladiator').id, O2: opp('Snow Viper').id },
    };
    expect(thermalDroneAcc(s, 'player')).toBe(20);
    expect(thermalDroneAcc(s, 'opponent')).toBe(0);
  });

  it('Deployable Cover absorbs up to 40 once', () => {
    const s: GameState = { ...base, board: { ...base.board, ...empty, A1: brick.id, C1: mine('Deployable Cover').id } };
    const acc = newHitRiderAcc(s);
    expect(coverReduction(s, acc, 'player', brick.id, 30)).toBe(30);
    expect(coverReduction(s, acc, 'player', brick.id, 30)).toBe(0);
    expect(acc.destroyedEquip).toEqual([mine('Deployable Cover').id]);
  });

  it('Mobile Ammo Carrier trades itself for an extra attack after a damaging hit', () => {
    const carrier = mine('Mobile Ammo Carrier');
    const s: GameState = { ...base, activePlayer: 'player', board: { ...base.board, ...empty, A1: brick.id, C1: carrier.id } };
    const acc = newHitRiderAcc(s);
    const hit = { attackerId: brick.id, atkCard: brick, atkEq: carrier, targetId: 'x', outcome: 'normal' as const, killed: false };
    applyHitRiders(s, acc, { ...hit, hpDamage: 0 });
    expect(acc.bonusAttacks[brick.id]).toBeUndefined();
    applyHitRiders(s, acc, { ...hit, hpDamage: 20 });
    expect(acc.bonusAttacks[brick.id]).toBe(1);
    expect(acc.destroyedEquip).toContain(carrier.id);
  });
});

describe('Ability Cards outside the decklists', () => {
  it('10x Scope buffs a picked Precision-armed Hero; Wind Adjustments buffs every Recon Hero', () => {
    const rifle = Object.values(base.cardsById).find((c) => c.subType === 'Weapon' && c.weaponClass === 'Precision')!;
    const s: GameState = { ...base, board: { ...base.board, ...empty, A1: brick.id, C1: rifle.id, A2: engineer.id } };
    const scope = parseSpell(mine('10x Scope').effect)!.steps[0];
    const r = beginStep(s, 'player', scope);
    expect(r.choice?.options).toEqual([brick.id]);
    const done = finishStep(s, 'player', scope, brick.id, r.memo);
    expect(done.patch.turnStatBuffs?.[brick.id]?.acc).toBe(20);

    const wind = beginStep(s, 'player', parseSpell(mine('Wind Adjustments').effect)!.steps[0]);
    expect(wind.patch.turnStatBuffs?.[brick.id]?.acc).toBe(20);
    expect(wind.patch.turnStatBuffs?.[engineer.id]).toBeUndefined();
  });

  it('Battlefield Scavenge: player activates once per turn, breaks at 2 counters; CPU auto-uses it at End', () => {
    const scav = mine('Battlefield Scavenge');
    let s: GameState = { ...base, turn: 1, board: { ...base.board, ...empty, B1: scav.id }, hand: [], replen: ['r1', 'r2'], graveyard: [] };
    expect(continuousEndOfTurn(s, 'player').patch.hand).toBeUndefined();
    expect(scavengeActivatable(s, 'player', scav.id)).toBe(true);
    s = { ...s, ...activateScavenge(s, 'player', scav.id)!.patch };
    expect(s.hand).toEqual(['r2']);
    expect(s.counters[scav.id]).toBe(1);
    expect(activateScavenge(s, 'player', scav.id)).toBeNull();
    s = { ...s, turn: 3 };
    s = { ...s, ...activateScavenge(s, 'player', scav.id)!.patch };
    expect(s.hand).toEqual(['r2', 'r1']);
    expect(s.board.B1).toBeNull();
    expect(s.graveyard).toContain(scav.id);

    const oppScav = opp('Battlefield Scavenge');
    const o: GameState = {
      ...base,
      turn: 2,
      opponentBBoard: { ...base.opponentBBoard, OB1: oppScav.id },
      opponentHand: [],
      opponentReplen: ['x1'],
    };
    expect(continuousEndOfTurn(o, 'opponent').patch.opponentHand).toEqual(['x1']);
  });

  it('Reinforcement Chopper draws the top Coalition Special Hero at 3 counters', () => {
    const chopper = mine('Reinforcement Chopper');
    let s: GameState = { ...base, board: { ...base.board, ...empty, B1: chopper.id }, hand: [], deck: [brick.id, engineer.id] };
    for (const turn of [1, 3]) s = { ...s, turn, ...continuousEndOfTurn({ ...s, turn }, 'player').patch };
    expect(s.hand).toEqual([]);
    s = { ...s, turn: 5, ...continuousEndOfTurn({ ...s, turn: 5 }, 'player').patch };
    expect(s.hand).toEqual([brick.id]);
    expect(s.board.B1).toBeNull();
  });

  it('Target Designation mills once per turn and only one copy may be active', () => {
    const td = mine('Target Designation');
    const s: GameState = { ...base, turn: 2, board: { ...base.board, ...empty, B1: td.id }, opponentDeck: ['o1', 'o2'], opponentGraveyard: [] };
    const r = targetDesignationMill(s, 'player')!;
    const after = { ...s, ...r.patch };
    expect(after.opponentGraveyard).toEqual(['o2']);
    expect(targetDesignationMill(after, 'player')).toBeNull();
    expect(abilityCardUnusable(s, { ...td, id: 'td-2' }, 'player')).toMatch(/Only 1/);
  });
});

describe('Hero abilities outside the decklists', () => {
  it('Holo-Target marks an enemy for +ACC from your Heroes this turn', () => {
    const foe = opp('Gladiator');
    const s: GameState = {
      ...base,
      turn: 4,
      board: { ...base.board, ...empty, A1: brick.id },
      opponentBoard: { ...base.opponentBoard, O1: foe.id },
    };
    const holo = parseAbilities(brick.abilities).find((ir) => ir.name === 'Holo-Target')!;
    const r = applyActivation(s, 'player', brick.id, holo, [], [foe.id]);
    expect(r.applied).toBe(true);
    const after = { ...s, ...r.patch };
    expect(holoMarkAcc(after, 'player', foe.id)).toBe(10);
    expect(holoMarkAcc(after, 'opponent', foe.id)).toBe(0);
    expect(holoMarkAcc({ ...after, turn: 5 }, 'player', foe.id)).toBe(0);
  });

  it('Unconfirmed Kill fires only on the first Hand → GY trip', () => {
    const prev: GameState = { ...base, hand: [brick.id], graveyard: [] };
    const s: GameState = { ...prev, hand: [], graveyard: [brick.id] };
    expect(unconfirmedKillCandidate(prev, s, 'player')).toBe(brick.id);
    expect(unconfirmedKillCandidate(prev, { ...s, wingmanUsed: { [`uk:${brick.id}`]: true } }, 'player')).toBeNull();
  });

  it('Forward Intel reorders the top 3 of the Deck', () => {
    const s: GameState = { ...base, deck: ['d0', 'd1', 'd2', 'd3'] };
    expect(deckTopCards(s, 'player', 3)).toEqual(['d3', 'd2', 'd1']);
    expect(reorderDeckTop(s, 'player', ['d1', 'd3', 'd2']).patch.deck).toEqual(['d0', 'd2', 'd3', 'd1']);
    const intel = parseAbilities(engineer.abilities)[0];
    expect(applyOnSetPick(s, 'player', intel, 'd1').patch.deck).toEqual(['d0', 'd2', 'd3', 'd1']);
  });
});
