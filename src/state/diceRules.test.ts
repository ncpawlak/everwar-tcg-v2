import { describe, it, expect } from 'vitest';
import { accThreshold, classifyRoll, resolveRoll, isSpecialHero, isHit, defaultMissDmg, baseMissDmg, outcomeOdds, expectedDamage } from './diceRules';

describe('diceRules', () => {
  it('accThreshold scales base-10 ACC onto the d20 (÷10)', () => {
    expect(accThreshold(70)).toBe(7);
    expect(accThreshold(130)).toBe(13);
    expect(accThreshold(200)).toBe(20);
    expect(accThreshold(10)).toBe(1);
  });

  it('classifies a Normal Hero with ACC 70 (hits on 7 or less) across the full d20', () => {
    const acc = 70;
    expect(classifyRoll(1, acc)).toBe('fumble');
    for (let r = 2; r <= 7; r++) expect(classifyRoll(r, acc)).toBe('normal');
    for (let r = 8; r <= 19; r++) expect(classifyRoll(r, acc)).toBe('miss');
    expect(classifyRoll(20, acc)).toBe('crit');
  });

  it('a natural 20 always crits, even when above ACC/10', () => {
    expect(classifyRoll(20, 30)).toBe('crit');
    expect(classifyRoll(19, 30)).toBe('miss');
  });

  it('a Special Hero crits on its exact ACC/10, at any ACC', () => {
    expect(classifyRoll(11, 110, true)).toBe('crit');
    expect(classifyRoll(10, 110, true)).toBe('normal');
    expect(classifyRoll(12, 110, true)).toBe('miss');
    expect(classifyRoll(9, 90, true)).toBe('crit');
    // A Normal Hero does not.
    expect(classifyRoll(11, 110)).toBe('normal');
    expect(classifyRoll(9, 90)).toBe('normal');
  });

  it('isSpecialHero is level 3+', () => {
    expect(isSpecialHero({ level: 2 })).toBe(false);
    expect(isSpecialHero({ level: 3 })).toBe(true);
    expect(isSpecialHero({ level: 4 })).toBe(true);
    expect(isSpecialHero(undefined)).toBe(false);
  });

  it('resolveRoll: fumble 0, miss = default Miss DMG, normal = DMG, crit = 2 x DMG', () => {
    const dmg = 40;
    const acc = 70;
    expect(resolveRoll(1, dmg, acc)).toEqual({ roll: 1, outcome: 'fumble', damage: 0 });
    expect(resolveRoll(5, dmg, acc)).toEqual({ roll: 5, outcome: 'normal', damage: 40 });
    expect(resolveRoll(10, dmg, acc)).toEqual({ roll: 10, outcome: 'miss', damage: 20 });
    expect(resolveRoll(20, dmg, acc)).toEqual({ roll: 20, outcome: 'crit', damage: 80 });
    expect(resolveRoll(7, dmg, acc, true)).toEqual({ roll: 7, outcome: 'crit', damage: 80 });
  });

  it('resolveRoll uses the given Miss DMG on a miss only', () => {
    expect(resolveRoll(10, 100, 70, false, 0).damage).toBe(0);
    expect(resolveRoll(10, 50, 70, false, 50).damage).toBe(50);
    expect(resolveRoll(5, 100, 70, false, 0).damage).toBe(100);
    expect(resolveRoll(20, 100, 70, false, 0).damage).toBe(200);
    expect(resolveRoll(1, 50, 70, false, 50).damage).toBe(0);
  });

  it('default Miss DMG is half DMG rounded down to a multiple of 10', () => {
    expect([0, 10, 40, 70, 90, 100, 130].map(defaultMissDmg)).toEqual([0, 0, 20, 30, 40, 50, 60]);
    expect(baseMissDmg({ dmg: 70 })).toBe(30);
    expect(baseMissDmg({ dmg: 100, missDmg: 0 })).toBe(0);
    expect(baseMissDmg(undefined)).toBe(0);
  });

  it('outcomeOdds and expectedDamage follow the d20 table', () => {
    expect(outcomeOdds(70)).toEqual({ fumble: 0.05, normal: 0.3, miss: 0.6, crit: 0.05 });
    // Special Hero: roll 7 crits instead of hitting.
    expect(outcomeOdds(70, true).crit).toBeCloseTo(0.1);
    // ACC 70, 40/20: 0.3*40 + 0.6*20 + 0.05*80 = 28.
    expect(expectedDamage(40, 20, 70)).toBeCloseTo(28);
    expect(expectedDamage(40, 0, 70)).toBeCloseTo(16);
  });

  it('only normal hits and crits count as Hits', () => {
    expect(isHit('normal')).toBe(true);
    expect(isHit('crit')).toBe(true);
    expect(isHit('miss')).toBe(false);
    expect(isHit('fumble')).toBe(false);
  });
});
