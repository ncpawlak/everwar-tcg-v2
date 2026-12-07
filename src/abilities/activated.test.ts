import { describe, it, expect } from 'vitest';
import type { Card, GameState } from '../state/types';
import { createInitialState } from '../state/cardData';
import { activatedAbilityViews, hasAvailableActivated } from './activated';
import { costPick, isEnforcedActivated } from '../cards/activationEngine';
import { parseAbility } from './parseAbility';

const WASTELAND_DEADEYE =
  'Wasteland Deadeye: Once per turn, you can discard 1 card from your Hand: this Hero gains +30 ACC until the end of your turn.';
const ECHO_ASSIST =
  'Echo Assist: While this Hero is on your field, all "Echo" Heroes you control gain +10 ACC. Only 1 "Echo Assist" Ability can be active on your field at once.';
const QUICK_RELOAD =
  'Quick Reload: Once per turn, you can send 1 card from your Hand to Replen: select another Infantry Hero you control; that Hero gains +20 ACC.';
const URGENT_TREATMENT =
  'Urgent Treatment: Once per turn, you can send 1 card from your Replen to the GY: select 1 Hero you control; that Hero recovers 30 HP.';
const EQUIPMENT_RETRIEVAL =
  'Equipment Retrieval: Once per turn, you can select 1 Equipment card in your GY and send it to Replen.';
const SHELL_UP =
  "Shell Up: Once per turn, you can discard 1 card from your Hand: this Hero's Armor Bars cannot be reduced during your opponent's next turn.";

function card(id: string, type: 'A' | 'C', subType: string | undefined, abilities: string[] = []): Card {
  return { id, name: id, type, cost: 1, rarity: 'Common', effect: '', flavor: '', subType, abilities } as unknown as Card;
}
const hero = (abilities: string[]) => card('h1', 'A', 'Recon', abilities);

const base = createInitialState();
const filler = (n: number, prefix: string) => Array.from({ length: n }, (_, i) => `${prefix}${i}`);

/** Player Main phase with `field` Set in A1..A4 and the given pile sizes. */
function state(field: Card[], o: { hand?: number; replen?: number; graveyard?: Card[]; main?: boolean; used?: string[] } = {}): GameState {
  const cardsById = { ...base.cardsById };
  for (const c of [...field, ...(o.graveyard ?? [])]) cardsById[c.id] = c;
  const board = { ...base.board };
  field.forEach((c, i) => (board[`A${i + 1}` as 'A1'] = c.id));
  return {
    ...base,
    cardsById,
    board,
    activePlayer: 'player',
    phase: o.main === false ? 'battle' : 'main',
    hand: filler(o.hand ?? 1, 'h'),
    replen: filler(o.replen ?? 0, 'r'),
    graveyard: (o.graveyard ?? []).map((c) => c.id),
    usedActivatedAbilities: o.used ? { [field[0].id]: o.used } : {},
  };
}

describe('activated-ability views (shared engine)', () => {
  it('marks an activated ability activatable during the player Main phase on-board', () => {
    const h = hero([WASTELAND_DEADEYE]);
    const views = activatedAbilityViews(state([h]), h);
    expect(views).toHaveLength(1);
    expect(views[0]).toMatchObject({ index: 0, name: 'Wasteland Deadeye', isActivated: true, activatable: true, used: false });
    expect(hasAvailableActivated(state([h]), h)).toBe(true);
  });

  it('is not activatable off the player board', () => {
    const h = hero([WASTELAND_DEADEYE]);
    expect(hasAvailableActivated(state([]), h)).toBe(false);
  });

  it('is not activatable outside the player Main phase', () => {
    const h = hero([WASTELAND_DEADEYE]);
    expect(activatedAbilityViews(state([h], { main: false }), h)[0].activatable).toBe(false);
  });

  it('is locked when the Hand cannot pay the discard cost', () => {
    const h = hero([WASTELAND_DEADEYE]);
    expect(activatedAbilityViews(state([h], { hand: 0 }), h)[0].activatable).toBe(false);
  });

  it('a once-per-turn ability already used is spent, not activatable', () => {
    const h = hero([WASTELAND_DEADEYE]);
    const view = activatedAbilityViews(state([h], { used: ['Wasteland Deadeye'] }), h)[0];
    expect(view.used).toBe(true);
    expect(view.activatable).toBe(false);
  });

  it('passive auras are never activatable', () => {
    const h = hero([ECHO_ASSIST]);
    const view = activatedAbilityViews(state([h]), h)[0];
    expect(view.isActivated).toBe(false);
    expect(view.activatable).toBe(false);
  });

  it('Shell Up is enforced and activatable with a card to discard', () => {
    expect(isEnforcedActivated(parseAbility(SHELL_UP))).toBe(true);
    const h = hero([SHELL_UP]);
    expect(activatedAbilityViews(state([h]), h)[0].activatable).toBe(true);
  });
});

describe('activated-ability targeting feasibility', () => {
  const source = card('src', 'A', 'Infantry', [QUICK_RELOAD]);
  const ally = card('ally', 'A', 'Infantry');
  const recon = card('recon', 'A', 'Recon');

  it('is activatable with a payable cost and a legal target', () => {
    expect(activatedAbilityViews(state([source, ally]), source)[0].activatable).toBe(true);
  });

  it('is locked when the Hand cannot pay the cost', () => {
    expect(activatedAbilityViews(state([source, ally], { hand: 0 }), source)[0].activatable).toBe(false);
  });

  it('is locked when no legal target exists (only self / wrong sub-type)', () => {
    expect(activatedAbilityViews(state([source, recon]), source)[0].activatable).toBe(false);
  });

  it('Replen-cost heals need a Replen card and any Hero you control (self included)', () => {
    const medic = card('medic', 'A', 'Medic', [URGENT_TREATMENT]);
    expect(costPick(parseAbility(URGENT_TREATMENT))?.zone).toBe('replen');
    expect(activatedAbilityViews(state([medic], { replen: 0 }), medic)[0].activatable).toBe(false);
    expect(activatedAbilityViews(state([medic], { replen: 1 }), medic)[0].activatable).toBe(true);
  });

  it('GY recovery needs a matching card type in the Graveyard', () => {
    const eng = card('eng', 'A', 'Engineer', [EQUIPMENT_RETRIEVAL]);
    const deadHero = card('dead', 'A', 'Infantry');
    const deadGun = card('gun', 'C', 'Weapon');
    expect(activatedAbilityViews(state([eng], { graveyard: [deadHero] }), eng)[0].activatable).toBe(false);
    expect(activatedAbilityViews(state([eng], { graveyard: [deadHero, deadGun] }), eng)[0].activatable).toBe(true);
  });
});