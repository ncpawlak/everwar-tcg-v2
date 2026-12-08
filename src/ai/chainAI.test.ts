import { describe, it, expect } from 'vitest';
import { createInitialState } from '../state/cardData';
import type { Card, GameState } from '../state/types';
import {
  auraSynergy, cheapestHandCard, counterCashIn, damageCounterBonus, equipSynergy, materialPayoff, nextDrawValue, onSetValue, recoverPayoff, setupBonus,
} from './chainAI';
import { pickFreeHero, planAttacks, planEquip } from './opponentAI';
import { cpuActivationPlan } from '../cards/activationAI';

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

describe('expanded chaining', () => {
  const clone = (c: Card, patch: Partial<Card>): Card => ({ ...c, ...patch });
  const withCards = (extra: Card[], patch: Partial<GameState>) =>
    cpu({ opponentCards: { ...base.opponentCards, ...Object.fromEntries(extra.map((c) => [c.id, c])) }, ...patch });
  const pCard = (pred: (c: Card) => boolean) => Object.values(base.cardsById).find(pred)!;
  const pWeapon = pCard((c) => c.type === 'C' && c.subType === 'Weapon');
  const pNormal = pCard((c) => c.type === 'A' && (c.level ?? 1) <= 2);

  it('values On-Set triggers by what they would hit right now', () => {
    const comm = opp('Zero-Comm');
    const glad = opp('Gladiator');
    expect(onSetValue(cpu(), 'opponent', comm, 'normal')).toBe(0);
    const armed = cpu({ board: { ...base.board, A1: pNormal.id, C1: pWeapon.id } });
    expect(onSetValue(armed, 'opponent', comm, 'normal')).toBeGreaterThan(0);
    expect(onSetValue(cpu(), 'opponent', glad, 'commit')).toBe(0);
    expect(onSetValue(armed, 'opponent', glad, 'commit')).toBeGreaterThan(100);
    expect(onSetValue(armed, 'opponent', glad, 'normal')).toBe(0);
  });

  it('puts the Weapon on the Hero that needs it', () => {
    const grunt = opp('Wasteland Soldier');
    const gunner = clone(grunt, {
      id: 'gunner', hp: 60,
      abilities: ['Recoil Specialist: While this Hero is equipped with a Suppressive Weapon, this Hero gains +20 DMG.'],
    });
    const sar = clone(opp('Tankwalker'), { id: 'sar', subType: 'Weapon', weaponClass: 'Suppressive', equipStats: { dmg: 30 }, abilities: [] });
    const s = withCards([gunner, sar], { opponentBoard: { ...emptyBoard, O1: grunt.id, O2: gunner.id }, opponentHand: [sar.id] });
    expect(equipSynergy(s, 'opponent', sar, gunner)).toBeGreaterThan(0);
    expect(planEquip(s, 'normal')).toEqual({ cardId: sar.id, slot: 'OC2' });
    const king = clone(grunt, { id: 'king', abilities: ['Weapon Required: This Hero cannot attack unless this Hero is equipped with a Weapon.'] });
    expect(equipSynergy(withCards([king], {}), 'opponent', sar, king)).toBeGreaterThan(50);
  });

  it('credits partner combos (Sunrise / Moonrise Ambush)', () => {
    const grunt = opp('Wasteland Soldier');
    const mid = clone(grunt, { id: 'mid', name: 'Midnight Marksman', abilities: ['Moonrise Ambush: While you control "Daybreak Marksman", each time "Daybreak Marksman" attacks, this Hero can make 1 additional attack against the same target.'] });
    const day = clone(grunt, { id: 'day', name: 'Daybreak Marksman', abilities: [] });
    const s = withCards([mid, day], { opponentBoard: { ...emptyBoard, O1: mid.id } });
    expect(auraSynergy(s, 'opponent', day)).toBeGreaterThan(0);
  });

  it('feeds Byrd → Masked Nurse: recovers Zero-Soldier into Replen first', () => {
    const byrd = opp('Byrd, Jackal Support');
    const nurse = opp('Masked Nurse');
    const grunt = opp('Wasteland Soldier');
    const s = cpu({
      opponentBoard: { ...emptyBoard, O1: byrd.id, O2: nurse.id },
      opponentHand: [filler.id],
      opponentGraveyard: [grunt.id, zero.id],
    });
    expect(recoverPayoff(s, 'opponent', zero.id, 'replen')).toBeGreaterThan(0);
    const plan = cpuActivationPlan(s, 'opponent', 'hard', true);
    expect(plan?.sourceId).toBe(byrd.id);
    expect(plan?.targetIds).toEqual([zero.id]);
    const used = { ...s.usedActivatedAbilities, [nurse.id]: ['Urgent Treatment'] };
    expect(recoverPayoff({ ...s, usedActivatedAbilities: used }, 'opponent', zero.id, 'replen')).toBe(0);
  });

  it('cashes in Devil Dog Reinforcement only for a better Special', () => {
    const grunt = opp('Wasteland Soldier');
    const dog = clone(grunt, {
      id: 'dog', name: 'Devil Dog Rifleman',
      abilities: ['Devil Dog Reinforcement: At the end of your turn, place 1 counter on this Hero. When this Hero reaches 3 counters, you can send this Hero to Replen: Normal Set the top "Devil Dog" Special Hero from your Deck, then Disturb your Deck.'],
    });
    const ogre = clone(grunt, { id: 'ogre', name: 'Devil Dog 3: Ogre', level: 3, hp: 200, dmg: 90, abilities: [] });
    const board = { opponentBoard: { ...emptyBoard, O1: dog.id } };
    expect(counterCashIn(withCards([dog, ogre], { ...board, opponentDeck: [ogre.id] }), 'opponent', dog.id)).toBe(true);
    expect(counterCashIn(withCards([dog, ogre], { ...board, opponentDeck: [] }), 'opponent', dog.id)).toBe(false);
  });

  it('a Zero Guide Hero one hit from its payoff attacks an unarmored target', () => {
    const escort = opp('Zero Path Escort');
    const s = cpu({ opponentBoard: { ...emptyBoard, O1: escort.id }, opponentDeck: [opp('Zero-Head').id], counters: { [escort.id]: 2 } });
    const bonus = damageCounterBonus(s, 'opponent', escort.id);
    expect(bonus).toBeGreaterThan(100);
    const targets = [
      { slot: 'A1' as const, hp: 60, bars: 1, level: 3 },
      { slot: 'A2' as const, hp: 150, bars: 0, level: 2 },
    ];
    expect(planAttacks({ attackers: [{ slot: 'O1', dmg: 60 }], targets, forced: null, difficulty: 'hard' }).O1).toBe('A1');
    expect(planAttacks({ attackers: [{ slot: 'O1', dmg: 60, damageBonus: bonus }], targets, forced: null, difficulty: 'hard' }).O1).toBe('A2');
  });

  it('Forward Intel tops a free Hero when the CPU has none to Set', () => {
    const grunt = opp('Wasteland Soldier');
    const s = cpu({ opponentHand: [filler.id] });
    expect(nextDrawValue(s, 'opponent', grunt)).toBeGreaterThan(nextDrawValue(cpu({ opponentHand: [grunt.id] }), 'opponent', grunt));
  });
});
