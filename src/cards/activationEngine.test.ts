import { describe, it, expect } from 'vitest';
import { createInitialState } from '../state/cardData';
import type { Card, GameState } from '../state/types';
import { parseAbilities } from '../abilities/parseAbility';
import { effectiveStats } from '../state/combatStats';
import { activationUsable, applyActivation, targetOptions } from './activationEngine';
import { cpuActivationPlan } from './activationAI';

const base = createInitialState();
const opp = (pred: (c: Card) => boolean) => Object.values(base.opponentCards).find(pred)!;
const mine = (pred: (c: Card) => boolean) => Object.values(base.cardsById).find(pred)!;
const activated = (c: Card) => parseAbilities(c.abilities).find((ir) => ir.trigger === 'activated')!;
const named = (n: string) => (c: Card) => c.name === n;

/** CPU Main phase on turn 4 with `heroes` Set in O1..O4. */
function cpu(heroes: Card[], over: Partial<GameState> = {}): GameState {
  const opponentBoard = { ...base.opponentBoard };
  heroes.forEach((c, i) => (opponentBoard[`O${i + 1}` as 'O1'] = c.id));
  return { ...base, turn: 4, activePlayer: 'opponent', phase: 'main', opponentBoard, ...over };
}

describe('activation engine — same rules for both sides', () => {
  it('CPU heals its most damaged Hero with First Aid Patch', () => {
    const medic = opp(named('Recovery Medic'));
    const hurt = opp((c) => c.type === 'A' && c.id !== medic.id);
    const s = cpu([medic, hurt], { currentHp: { [hurt.id]: 5 } });
    const plan = cpuActivationPlan(s, 'opponent', 'hard');
    expect(plan).toMatchObject({ sourceId: medic.id, targetIds: [hurt.id] });
    const r = applyActivation(s, 'opponent', plan!.sourceId, plan!.ir, plan!.costIds, plan!.targetIds);
    expect(r.patch.currentHp?.[hurt.id]).toBe(15);
    expect(r.patch.usedActivatedAbilities?.[medic.id]).toEqual([plan!.ir.name]);
    // Once per turn.
    expect(activationUsable({ ...s, ...r.patch }, 'opponent', medic.id, plan!.ir)).toBe(false);
  });

  it('CPU Heavy Suppression lowers the player Heroes\' ACC', () => {
    const goliath = opp(named('Goliath'));
    const target = mine((c) => c.type === 'A' && (c.acc ?? 0) > 0);
    const s = cpu([goliath], { board: { ...base.board, A1: target.id } });
    const before = effectiveStats(s, 'A1').acc.value;
    const r = applyActivation(s, 'opponent', goliath.id, activated(goliath), [], [target.id]);
    expect(r.applied).toBe(true);
    expect(effectiveStats({ ...s, ...r.patch }, 'A1').acc.value).toBe(before - 20);
  });

  it('By Any Means sends another Dictate Hero to Replen for an extra attack', () => {
    const king = opp(named('King, Jackal Lead'));
    const fodder = opp((c) => c.type === 'A' && c.allegiance === 'Dictate' && c.id !== king.id);
    const s = cpu([king, fodder]);
    const r = applyActivation(s, 'opponent', king.id, activated(king), [fodder.id], []);
    expect(r.applied).toBe(true);
    expect(r.patch.opponentBoard?.O2).toBeNull();
    expect(r.patch.opponentReplen).toContain(fodder.id);
    expect(r.patch.opponentGraveyard ?? s.opponentGraveyard).not.toContain(fodder.id);
    expect(r.patch.bonusAttacks?.[king.id]).toBe(1);
  });

  it('Continuation destroys the source and Sets the top "Zero" Special Hero in its slot', () => {
    const loss = opp(named('Zero-Loss'));
    const zero = opp((c) => c.type === 'A' && c.id !== loss.id && (c.level ?? 1) >= 3 && c.name.includes('Zero'));
    const s = cpu([loss], { opponentDeck: ['opp-a', zero.id, 'opp-top'] });
    const r = applyActivation(s, 'opponent', loss.id, activated(loss), [], []);
    expect(r.applied).toBe(true);
    expect(r.setHero).toEqual({ cardId: zero.id, slot: 'O1' });
    expect(r.patch.opponentGraveyard).toContain(loss.id);
    expect(r.patch.opponentDeck).toEqual(['opp-a']);
    expect(r.patch.opponentReplen).toEqual(['opp-top']);
  });

  it('Dictate Call-In reveals 3, Sets the picked Dictate Normal Hero and sends the rest to Replen', () => {
    const ks = opp(named('Killswitch'));
    const dictate = opp((c) => c.type === 'A' && c.allegiance === 'Dictate' && (c.level ?? 1) <= 2);
    const other = opp((c) => c.type === 'B');
    const s = cpu([ks], { opponentDeck: ['opp-bottom', other.id, dictate.id] });
    const ir = activated(ks);
    expect(targetOptions(s, 'opponent', ks.id, ir)).toEqual([dictate.id]);
    const r = applyActivation(s, 'opponent', ks.id, ir, [], [dictate.id]);
    expect(r.setHero).toEqual({ cardId: dictate.id, slot: 'O2' });
    expect(r.patch.opponentDeck).toEqual([]);
    expect(r.patch.opponentReplen).toEqual(['opp-bottom', other.id]);
  });

  it('Sunrise Ambush needs Midnight Marksman and grants 1 attack per discarded card (up to 2)', () => {
    const day = mine(named('Daybreak Marksman'));
    const night = mine(named('Midnight Marksman'));
    const ir = activated(day);
    const field = (both: boolean): GameState => ({
      ...base,
      activePlayer: 'player',
      phase: 'main',
      hand: ['h0', 'h1', 'h2'],
      board: { ...base.board, A1: day.id, A2: both ? night.id : null },
    });
    expect(activationUsable(field(false), 'player', day.id, ir)).toBe(false);
    const s = field(true);
    expect(applyActivation(s, 'player', day.id, ir, ['h0', 'h1', 'h2'], []).applied).toBe(false);
    const r = applyActivation(s, 'player', day.id, ir, ['h0', 'h1'], []);
    expect(r.patch.hand).toEqual(['h2']);
    expect(r.patch.graveyard).toEqual(['h0', 'h1']);
    expect(r.patch.bonusAttacks?.[day.id]).toBe(2);
  });

  it('the player can use Armored Aggro, destroying another Hero to force targets', () => {
    const bison = mine(named('Bison, The Jackal Wall'));
    const fodder = mine((c) => c.type === 'A' && c.id !== bison.id);
    const s: GameState = { ...base, activePlayer: 'player', phase: 'main', board: { ...base.board, A1: bison.id, A2: fodder.id } };
    const r = applyActivation(s, 'player', bison.id, activated(bison), [fodder.id], []);
    expect(r.applied).toBe(true);
    expect(r.patch.board?.A2).toBeNull();
    expect(r.patch.graveyard).toContain(fodder.id);
    expect(r.patch.forcedTarget).toBe(bison.id);
  });

  it('Easy CPUs never activate abilities', () => {
    const medic = opp(named('Recovery Medic'));
    const hurt = opp((c) => c.type === 'A' && c.id !== medic.id);
    expect(cpuActivationPlan(cpu([medic, hurt], { currentHp: { [hurt.id]: 5 } }), 'opponent', 'easy')).toBeNull();
  });

  it('CPU uses Urgent Treatment unhurt when its Replen cost re-Sets Zero-Soldier', () => {
    const nurse = opp(named('Masked Nurse'));
    const zero = opp(named('Zero-Soldier'));
    const filler = opp((c) => c.type === 'B');
    const over = { difficulty: 'hard' as const, opponentReplen: [filler.id, zero.id] };
    const plan = cpuActivationPlan(cpu([nurse], over), 'opponent', 'hard', true);
    expect(plan).toMatchObject({ sourceId: nurse.id, costIds: [zero.id], chains: true });
    // Without the chain card there's nothing to heal, so it holds.
    expect(cpuActivationPlan(cpu([nurse], { ...over, opponentReplen: [filler.id] }), 'opponent', 'hard')).toBeNull();
  });
});
