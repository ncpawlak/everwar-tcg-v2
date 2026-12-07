import { describe, it, expect } from 'vitest';
import { createInitialState } from '../state/cardData';
import type { Card, GameState } from '../state/types';
import {
  applyHitRiders,
  canStrikeWeaponFor,
  cpuPrefersWeaponStrike,
  hitRiderPatch,
  moonriseGrant,
  newHitRiderAcc,
  overpowerPatch,
  pinnedTarget,
  scavengeDraws,
  unnervingCandidate,
  wingmanReturns,
} from './combatHooks';

const base = createInitialState();
const opp = (n: string) => Object.values(base.opponentCards).find((c) => c.name === n)!;
const mine = (n: string) => Object.values(base.cardsById).find((c) => c.name === n)!;
const precision = (cards: Record<string, Card>) =>
  Object.values(cards).find((c) => c.subType === 'Weapon' && c.weaponClass === 'Precision')!;

describe('combat hooks — same rules for both sides', () => {
  it('CPU Snow Viper gets Pink Mist once per turn', () => {
    const viper = opp('Snow Viper');
    const target = mine('Gladiator');
    const s: GameState = { ...base, activePlayer: 'opponent' };
    const acc = newHitRiderAcc(s);
    const hit = { attackerId: viper.id, atkCard: viper, atkEq: undefined, targetId: target.id, outcome: 'crit' as const, hpDamage: 50, killed: false };
    applyHitRiders(s, acc, hit);
    applyHitRiders(s, acc, hit);
    expect(acc.bonusAttacks[viper.id]).toBe(1);
  });

  it('player Zero-Head Make An Example locks the struck CPU Hero next turn, once per turn', () => {
    const head = mine('Zero-Head');
    const [a, b] = [opp('Gladiator'), opp('Snow Viper')];
    const s: GameState = { ...base, turn: 3 };
    const acc = newHitRiderAcc(s);
    const hit = { attackerId: head.id, atkCard: head, atkEq: undefined, outcome: 'normal' as const, hpDamage: 10, killed: false };
    applyHitRiders(s, acc, { ...hit, targetId: a.id });
    applyHitRiders(s, acc, { ...hit, targetId: b.id });
    expect(acc.attackLockTurn).toMatchObject({ [a.id]: 4 });
    expect(acc.attackLockTurn[b.id]).toBeUndefined();
  });

  it('CPU Parka Whiteout needs damage and a Precision Weapon', () => {
    const parka = opp('Echo 3: Parka');
    const rifle = precision(base.opponentCards);
    const s: GameState = { ...base, turn: 2 };
    const acc = newHitRiderAcc(s);
    const hit = { attackerId: parka.id, atkCard: parka, targetId: 'x', outcome: 'normal' as const, killed: false };
    applyHitRiders(s, acc, { ...hit, atkEq: rifle, hpDamage: 0 });
    expect(acc.untargetableTurn[parka.id]).toBeUndefined();
    applyHitRiders(s, acc, { ...hit, atkEq: rifle, hpDamage: 20 });
    expect(acc.untargetableTurn[parka.id]).toBe(3);
  });

  it('player Anvil eliminations make the CPU discard', () => {
    const anvil = mine('Anvil');
    const s: GameState = { ...base, opponentHand: [opp('Gladiator').id, opp('Snow Viper').id] };
    const acc = newHitRiderAcc(s);
    applyHitRiders(s, acc, { attackerId: 'h', atkCard: undefined, atkEq: anvil, targetId: 't', outcome: 'normal', hpDamage: 30, killed: true });
    const patch = hitRiderPatch(s, acc, 'opponent');
    expect(patch.opponentHand).toHaveLength(1);
    expect(patch.opponentGraveyard).toHaveLength(1);
  });

  it('player Gladiator Overpower: +30 ACC per Ability Card this turn', () => {
    const glad = mine('Gladiator');
    const s: GameState = { ...base, board: { ...base.board, A1: glad.id } };
    const once = { ...s, ...overpowerPatch(s, 'player') };
    expect(overpowerPatch(once, 'player').turnStatBuffs?.[glad.id]?.acc).toBe(60);
  });

  it('player Moonrise: Daybreak attacks grant Midnight an attack pinned to that target', () => {
    const [day, mid] = [mine('Daybreak Marksman'), mine('Midnight Marksman')];
    const target = opp('Gladiator');
    const s: GameState = { ...base, board: { ...base.board, A1: day.id, A2: mid.id } };
    const acc = { bonusAttacks: {}, pinnedTargets: {} };
    moonriseGrant(s, 'player', day.id, target.id, acc);
    expect(acc).toEqual({ bonusAttacks: { [mid.id]: 1 }, pinnedTargets: { [mid.id]: target.id } });
    const after: GameState = { ...s, ...acc };
    expect(pinnedTarget(after, mid.id)).toBeNull();
    expect(pinnedTarget({ ...after, attacksMade: { [mid.id]: 1 } }, mid.id)).toBe(target.id);
  });

  it('CPU Ogre Scavenge draws per player Hero downed, up to 2', () => {
    const ogre = opp('Devil Dog 3: Ogre');
    const s: GameState = { ...base, opponentBoard: { ...base.opponentBoard, O1: ogre.id }, enemyDownThisTurn: 3 };
    expect(scavengeDraws(s, 'opponent')).toEqual({ heroId: ogre.id, n: 2 });
    expect(scavengeDraws(s, 'player')).toBeNull();
  });

  it('Wingman returns from either GY once; Unnerving Survival triggers for the player', () => {
    const cpuWing = Object.values(base.opponentCards).find((c) => c.name === 'Wingman')!;
    const prev: GameState = { ...base, opponentGraveyard: [] };
    expect(wingmanReturns(prev, { ...prev, opponentGraveyard: [cpuWing.id] }, 'opponent')).toEqual([cpuWing.id]);
    expect(
      wingmanReturns(prev, { ...prev, opponentGraveyard: [cpuWing.id], wingmanUsed: { [cpuWing.id]: true } }, 'opponent'),
    ).toEqual([]);
    const zero = mine('Zero-Soldier');
    const p: GameState = { ...base, hand: [zero.id], graveyard: [] };
    expect(unnervingCandidate(p, { ...p, hand: [], graveyard: [zero.id] }, 'player')).toBe(zero.id);
  });

  it('CPU Parka strikes a player Weapon only when its hit cannot eliminate', () => {
    const parka = opp('Echo 3: Parka');
    const hero = mine('Gladiator');
    const s: GameState = {
      ...base,
      opponentBoard: { ...base.opponentBoard, O1: parka.id },
      board: { ...base.board, A2: hero.id, C2: precision(base.cardsById).id },
    };
    expect(canStrikeWeaponFor(s, 'opponent', 'O1', 'A2')).toBe(true);
    expect(cpuPrefersWeaponStrike(s, 'O1', 'A2', 100, 190, 'hard')).toBe(true);
    expect(cpuPrefersWeaponStrike(s, 'O1', 'A2', 200, 190, 'hard')).toBe(false);
    expect(cpuPrefersWeaponStrike(s, 'O1', 'A2', 100, 190, 'easy')).toBe(false);
    const usedUp = { ...s, usedActivatedAbilities: { [parka.id]: ['Disruptive Precision'] } };
    expect(canStrikeWeaponFor(usedUp, 'opponent', 'O1', 'A2')).toBe(false);
  });
});
