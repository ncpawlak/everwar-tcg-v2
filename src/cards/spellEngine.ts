/**
 * The single, side-agnostic resolver for Ability (B) card spells. Every step of
 * a parsed {@link SpellIR} is resolved here for whichever side cast it, so a
 * card does the same thing in the player's hands and the CPU's. Steps that need
 * a pick return a {@link StepChoice}; the store asks the player (a modal) or the
 * CPU (`spellAI.ts`) and hands the pick back to {@link finishStep}.
 */

import type { CardId, GameState, SpellChoiceKind, SpellMemo } from '../state/types';
import { matchesDeckSelector, spellCostOptions, tutorPicks, type DeckCardSelector, type SpellIR, type SpellStep } from '../abilities/spells';
import {
  Draft,
  cardsOf,
  equipAt,
  heroesOf,
  lostLastTurn,
  otherSide,
  pileOf,
  sentToGyLastTurn,
  slotOfHero,
  tagPatch,
  taggedThisTurn,
  turnBuffPatch,
  type Side,
} from './sideView';

export interface StepChoice {
  kind: SpellChoiceKind;
  prompt: string;
  button: string;
  options: CardId[];
  revealed?: CardId[];
  optional?: boolean;
}

export interface StepResult {
  patch: Partial<GameState>;
  memo: SpellMemo;
  /** A pick is needed: resolve it with {@link finishStep}. */
  choice?: StepChoice;
  /** Stop resolving the spell (failed condition / declined / no target). */
  fizzle?: boolean;
  /** "Nothing found" feedback (shown to the player only). */
  notice?: string;
  /** Something visible happened to the field (shown for either side). */
  log?: string;
  /** Cards this step sent from the caster's Hand/field to a pile. */
  sent?: { ids: CardId[]; to: 'graveyard' | 'replen' };
}

const NONE = 'No applicable cards available';

// ---- option finders (shared by resolution, usability and the CPU) ---------

/** Unequipped Heroes on `side` matching `sel`. */
export const equipAllyOptions = (s: GameState, side: Side, sel: DeckCardSelector): CardId[] =>
  heroesOf(s, side)
    .filter((h) => !equipAt(s, side, h.slot) && matchesDeckSelector(h.card, sel))
    .map((h) => h.id);

/** Enemy Equipment of `subType` (destroy targets). */
export function enemyEquipOptions(s: GameState, side: Side, subType: string): CardId[] {
  const enemy = otherSide(side);
  const cards = cardsOf(s, enemy);
  return heroesOf(s, enemy).flatMap((h) => {
    const id = equipAt(s, enemy, h.slot);
    return id && cards[id]?.subType === subType ? [id] : [];
  });
}

/** Enemy Heroes of equal or lower Level than own Hero `ownId`. */
export function standoffEnemies(s: GameState, side: Side, ownId: CardId): CardId[] {
  const level = cardsOf(s, side)[ownId]?.level ?? 1;
  return heroesOf(s, otherSide(side))
    .filter((h) => (h.card.level ?? 1) <= level)
    .map((h) => h.id);
}

export const standoffOwnOptions = (s: GameState, side: Side): CardId[] =>
  heroesOf(s, side)
    .filter((h) => standoffEnemies(s, side, h.id).length > 0)
    .map((h) => h.id);

/** Heroes `side` can send from Hand or field (`exclude` = the spell itself). */
export function sendOwnHeroOptions(s: GameState, side: Side, exclude?: CardId): CardId[] {
  const cards = cardsOf(s, side);
  const hand = pileOf(s, side, 'hand').filter((id) => id !== exclude && cards[id]?.type === 'A');
  return [...hand, ...heroesOf(s, side).map((h) => h.id)];
}

export const recoverOptions = (s: GameState, side: Side, sel: DeckCardSelector): CardId[] =>
  sentToGyLastTurn(s, side).filter((id) => matchesDeckSelector(cardsOf(s, side)[id], sel));

export const handOptions = (s: GameState, side: Side, sel: DeckCardSelector, exclude?: CardId): CardId[] =>
  pileOf(s, side, 'hand').filter((id) => id !== exclude && matchesDeckSelector(cardsOf(s, side)[id], sel));

/** Turn-tag key for a per-Hero "Only 1 <tag> … on a Hero at once" limit. */
export const allyBuffTag = (tag: string, heroId: CardId) => `${tag}:${heroId}`;
/** Turn-tag key for a per-side "Only 1 <tag> … per turn" limit. */
export const teamBuffTag = (tag: string, side: Side) => `${tag}:${side}`;
/** Turn-tag key marking a Hero whose attacks ignore Armor this turn. */
export const pierceTag = (heroId: CardId) => `pierce:${heroId}`;

/** Own Heroes an `allyBuff` step may select. */
export function allyBuffOptions(s: GameState, side: Side, step: Extract<SpellStep, { kind: 'allyBuff' }>): CardId[] {
  const cards = cardsOf(s, side);
  return heroesOf(s, side)
    .filter((h) => {
      if (step.weaponClass) {
        const eq = cards[equipAt(s, side, h.slot) ?? ''];
        if (eq?.subType !== 'Weapon' || (eq.weaponClass ?? '').toLowerCase() !== step.weaponClass.toLowerCase()) return false;
      }
      if (step.tag && taggedThisTurn(s, allyBuffTag(step.tag, h.id))) return false;
      if (step.pierce && !step.stat && taggedThisTurn(s, pierceTag(h.id))) return false;
      return true;
    })
    .map((h) => h.id);
}

/** Own Heroes a `teamBuff` step buffs. */
export const teamBuffTargets = (s: GameState, side: Side, step: Extract<SpellStep, { kind: 'teamBuff' }>): CardId[] =>
  heroesOf(s, side).filter((h) => matchesDeckSelector(h.card, step.select)).map((h) => h.id);

/** Top `count` Hero cards of the Deck, top first. */
export const topHeroes = (s: GameState, side: Side, count: number): CardId[] =>
  tutorPicks(pileOf(s, side, 'deck'), cardsOf(s, side), { cardType: 'A' }, count);

/** The selector a tutor step searches with (resolving "the same Allegiance"). */
export function tutorSelector(s: GameState, side: Side, step: Extract<SpellStep, { kind: 'tutor' }>, sent?: CardId): DeckCardSelector | null {
  if (!step.sameAllegianceAsSent) return step.select;
  const allegiance = sent ? cardsOf(s, side)[sent]?.allegiance : undefined;
  return allegiance ? { ...step.select, allegiance } : null;
}

// ---- resolution --------------------------------------------------------------

/** Start resolving `step` for `side`. */
export function beginStep(s: GameState, side: Side, step: SpellStep, memo: SpellMemo = {}): StepResult {
  const d = new Draft(s);
  const cards = cardsOf(s, side);
  const deck = pileOf(s, side, 'deck');
  const done = (extra: Partial<StepResult> = {}): StepResult => ({ patch: d.patch, memo, ...extra });
  const ask = (choice: StepChoice, m: SpellMemo = memo): StepResult => ({ patch: d.patch, memo: m, choice });

  switch (step.kind) {
    case 'draw': {
      d.move(side, 'deck', 'hand', deck.slice(Math.max(0, deck.length - step.count)).reverse());
      return done();
    }
    case 'disturb': {
      if (deck.length) d.move(side, 'deck', 'replen', [deck[deck.length - 1]]);
      return done();
    }
    case 'tutor': {
      const sel = tutorSelector(s, side, step, memo.sent);
      const picks = sel ? tutorPicks(deck, cards, sel, step.count) : [];
      if (!picks.length) return done({ notice: NONE });
      d.move(side, 'deck', 'hand', picks);
      return done();
    }
    case 'requireAllyLostLastTurn':
      return lostLastTurn(s, side, step.select) ? done() : done({ fizzle: true });
    case 'reveal': {
      const n = Math.min(step.count, deck.length);
      if (!n) return done();
      // The deck end is the top; list the revealed cards top-first.
      const revealed = deck.slice(deck.length - n).reverse();
      d.setPile(side, 'deck', deck.slice(0, deck.length - n));
      const options = revealed.filter((id) => matchesDeckSelector(cards[id], step.pick!));
      if (!options.length) {
        d.setPile(side, step.restTo!, [...pileOf(d.s, side, step.restTo!), ...revealed]);
        return done({ notice: 'No applicable cards revealed' });
      }
      const pile = step.restTo === 'graveyard' ? 'the GY' : 'Replen';
      return ask(
        { kind: 'reveal', prompt: `Add 1 revealed card to your Hand; the rest go to ${pile}`, button: 'Add to Hand', options, revealed },
        { ...memo, revealed },
      );
    }
    case 'equipAlly': {
      const hasEquip = !!step.equip && tutorPicks(deck, cards, step.equip, 1).length > 0;
      const options = equipAllyOptions(s, side, step.ally);
      if (!hasEquip || !options.length) return done({ fizzle: true, notice: NONE });
      return ask({ kind: 'equipAlly', prompt: 'Select 1 Hero to equip', button: 'Equip', options });
    }
    case 'destroyEnemyEquip': {
      const options = enemyEquipOptions(s, side, step.subType);
      if (!options.length) return done({ fizzle: true, notice: NONE });
      return ask({ kind: 'destroyEnemyEquip', prompt: `Select 1 enemy ${step.subType} to destroy`, button: 'Destroy', options });
    }
    case 'standoff': {
      const options = standoffOwnOptions(s, side);
      if (!options.length) return done({ fizzle: true, notice: NONE });
      return ask({ kind: 'standoffOwn', prompt: 'Select 1 Hero you control', button: 'Select', options });
    }
    case 'revealHeroes': {
      const revealed = topHeroes(s, side, step.count);
      if (!revealed.length) return done({ notice: 'No Heroes to reveal' });
      d.setPile(side, 'deck', deck.filter((id) => !revealed.includes(id)));
      if (revealed.length <= (step.toGy ?? 0) || !step.toReplen) {
        d.setPile(side, 'graveyard', [...pileOf(d.s, side, 'graveyard'), ...revealed]);
        return done();
      }
      return ask(
        {
          kind: 'revealHeroes',
          prompt: `Select ${step.toReplen} revealed Hero to send to Replen; the rest go to the GY`,
          button: 'Send to Replen',
          options: revealed,
          revealed,
        },
        { ...memo, revealed },
      );
    }
    case 'sendOwnHero': {
      const options = sendOwnHeroOptions(s, side);
      if (!options.length) return done({ fizzle: true, notice: NONE });
      const pile = step.to === 'graveyard' ? 'the GY' : 'Replen';
      return ask({ kind: 'sendOwnHero', prompt: `Send 1 Hero from your Hand or field to ${pile}`, button: `Send to ${step.to === 'graveyard' ? 'GY' : 'Replen'}`, options });
    }
    case 'recoverSentLastTurn': {
      const options = recoverOptions(s, side, step.select);
      if (!options.length) return done({ fizzle: true, notice: NONE });
      return ask({ kind: 'recoverSentLastTurn', prompt: 'You can add 1 Hero sent to your GY last turn to your Hand', button: 'Add to Hand', options, optional: true });
    }
    case 'sendFromHand': {
      const options = handOptions(s, side, step.select);
      if (!options.length) return done({ notice: NONE });
      return ask({ kind: 'sendFromHand', prompt: `Send 1 Hero from your Hand to ${step.to === 'graveyard' ? 'the GY' : 'Replen'}`, button: `Send to ${step.to === 'graveyard' ? 'GY' : 'Replen'}`, options });
    }
    case 'allyBuff': {
      const options = allyBuffOptions(s, side, step);
      if (!options.length) return done({ fizzle: true, notice: NONE });
      const what = step.stat ? `gain +${step.amount} ${step.stat.toUpperCase()}` : 'ignore Armor Bars and Armor Value';
      return ask({ kind: 'allyBuff', prompt: `Select 1 Hero you control to ${what} until the end of your turn`, button: 'Select', options });
    }
    case 'teamBuff': {
      const ids = teamBuffTargets(s, side, step);
      if (step.tag && taggedThisTurn(s, teamBuffTag(step.tag, side))) return done({ fizzle: true, notice: `Only 1 "${step.tag}" per turn` });
      if (!ids.length) return done({ fizzle: true, notice: NONE });
      d.set(turnBuffPatch(s, side, ids, step.stat, step.amount));
      if (step.tag) d.set(tagPatch(d.s, teamBuffTag(step.tag, side)));
      return done({ log: `gave ${ids.length} Hero${ids.length === 1 ? '' : 'es'} +${step.amount} ${step.stat.toUpperCase()}` });
    }
  }
}

/** Apply the pick for a step's open choice (`pick` null = declined). May
 *  return a follow-up choice for the same step (Standoff's enemy pick). */
export function finishStep(s: GameState, side: Side, step: SpellStep, pick: CardId | null, memo: SpellMemo = {}): StepResult {
  const d = new Draft(s);
  const cards = cardsOf(s, side);
  const enemy = otherSide(side);
  const done = (extra: Partial<StepResult> = {}): StepResult => ({ patch: d.patch, memo, ...extra });
  if (pick === null) return done({ fizzle: true });

  switch (step.kind) {
    case 'reveal': {
      const rest = (memo.revealed ?? []).filter((id) => id !== pick);
      d.setPile(side, 'hand', [...pileOf(s, side, 'hand'), pick]);
      d.setPile(side, step.restTo!, [...pileOf(d.s, side, step.restTo!), ...rest]);
      return { patch: d.patch, memo: { ...memo, revealed: undefined } };
    }
    case 'revealHeroes': {
      const rest = (memo.revealed ?? []).filter((id) => id !== pick);
      d.setPile(side, 'replen', [...pileOf(s, side, 'replen'), pick]);
      d.setPile(side, 'graveyard', [...pileOf(d.s, side, 'graveyard'), ...rest]);
      return { patch: d.patch, memo: { ...memo, revealed: undefined } };
    }
    case 'equipAlly': {
      const slot = slotOfHero(s, side, pick);
      const eq = step.equip ? tutorPicks(pileOf(s, side, 'deck'), cards, step.equip, 1)[0] : undefined;
      if (!slot || equipAt(s, side, slot) || !eq) return done({ fizzle: true, notice: NONE });
      d.setPile(side, 'deck', pileOf(s, side, 'deck').filter((id) => id !== eq));
      d.setEquip(side, slot, eq);
      return done();
    }
    case 'destroyEnemyEquip': {
      const h = heroesOf(s, enemy).find((x) => equipAt(s, enemy, x.slot) === pick);
      if (!h) return done({ fizzle: true });
      d.destroyEquip(enemy, h.slot);
      return done({ log: `destroyed ${cardsOf(s, enemy)[pick]?.name ?? 'Equipment'}` });
    }
    case 'standoff': {
      if (!memo.own) {
        const options = standoffEnemies(s, side, pick);
        if (!slotOfHero(s, side, pick) || !options.length) return done({ fizzle: true });
        const m = { ...memo, own: pick };
        return {
          patch: d.patch,
          memo: m,
          choice: { kind: 'standoffEnemy', prompt: `Select 1 enemy Hero of Level ${cards[pick]?.level ?? 1} or lower`, button: 'Destroy Both', options },
        };
      }
      const ownSlot = slotOfHero(s, side, memo.own);
      const enemySlot = slotOfHero(s, enemy, pick);
      if (!ownSlot || !enemySlot) return done({ fizzle: true });
      d.removeHero(enemy, enemySlot, true);
      d.removeHero(side, ownSlot, true);
      return {
        patch: d.patch,
        memo: { ...memo, own: undefined },
        log: `destroyed ${cardsOf(s, enemy)[pick]?.name} and ${cards[memo.own]?.name}`,
      };
    }
    case 'sendOwnHero': {
      const slot = slotOfHero(s, side, pick);
      if (slot) d.removeHero(side, slot, false);
      else d.move(side, 'hand', step.to, [pick]);
      return { patch: d.patch, memo: { ...memo, sent: pick }, sent: { ids: [pick], to: step.to } };
    }
    case 'recoverSentLastTurn': {
      d.move(side, 'graveyard', 'hand', [pick]);
      return done();
    }
    case 'sendFromHand': {
      d.move(side, 'hand', step.to, [pick]);
      return done({ sent: { ids: [pick], to: step.to } });
    }
    case 'allyBuff': {
      if (!slotOfHero(s, side, pick) || !allyBuffOptions(s, side, step).includes(pick)) return done({ fizzle: true });
      if (step.stat) d.set(turnBuffPatch(s, side, [pick], step.stat, step.amount ?? 0));
      if (step.pierce) d.set(tagPatch(d.s, pierceTag(pick)));
      if (step.tag) d.set(tagPatch(d.s, allyBuffTag(step.tag, pick)));
      const what = step.stat ? `+${step.amount} ${step.stat.toUpperCase()}` : 'armor-piercing attacks';
      return done({ log: `gave ${cards[pick]?.name} ${what}` });
    }
    default:
      return done();
  }
}

// ---- usability ---------------------------------------------------------------

/**
 * Can `side` use this spell right now? False when its cost can't be paid, a
 * condition fails, a mandatory target is missing, or no step would do
 * anything — such a card would just be wasted, so it can't be played.
 * `spellId` (the card itself) is left out of the Hand.
 */
export function spellUsable(s: GameState, side: Side, ir: SpellIR, spellId?: CardId): boolean {
  const cards = cardsOf(s, side);
  const deck = pileOf(s, side, 'deck');
  const hand = pileOf(s, side, 'hand').filter((id) => id !== spellId);
  if (ir.cost && spellCostOptions(ir, hand, cards).length === 0) return false;
  let effect = false;
  let recoverable: CardId[] = [];
  for (const step of ir.steps) {
    switch (step.kind) {
      case 'requireAllyLostLastTurn':
        if (!lostLastTurn(s, side, step.select)) return false;
        break;
      case 'equipAlly': {
        const equip = !!step.equip && tutorPicks(deck, cards, step.equip, 1).length > 0;
        if (!equip || !equipAllyOptions(s, side, step.ally).length) return false;
        effect = true;
        break;
      }
      case 'tutor': {
        if (step.sameAllegianceAsSent) {
          const hit = sendOwnHeroOptions(s, side, spellId).some((id) => {
            const sel = tutorSelector(s, side, step, id);
            return !!sel && tutorPicks(deck, cards, sel, 1).length > 0;
          });
          if (hit) effect = true;
        } else if (tutorPicks(deck, cards, step.select, 1).length) effect = true;
        break;
      }
      case 'draw':
      case 'reveal':
        if (deck.length) effect = true;
        break;
      case 'revealHeroes':
        if (topHeroes(s, side, 1).length) effect = true;
        break;
      case 'destroyEnemyEquip':
        if (!enemyEquipOptions(s, side, step.subType).length) return false;
        effect = true;
        break;
      case 'standoff':
        if (!standoffOwnOptions(s, side).length) return false;
        effect = true;
        break;
      case 'sendOwnHero':
        if (!sendOwnHeroOptions(s, side, spellId).length) return false;
        break;
      case 'recoverSentLastTurn':
        recoverable = recoverOptions(s, side, step.select);
        if (!recoverable.length) return false;
        effect = true;
        break;
      case 'sendFromHand': {
        const inHand = handOptions(s, side, step.select, spellId).length > 0;
        if (!inHand && !recoverable.some((id) => matchesDeckSelector(cards[id], step.select))) return false;
        break;
      }
      case 'disturb':
        break;
      case 'allyBuff':
        if (!allyBuffOptions(s, side, step).length) return false;
        effect = true;
        break;
      case 'teamBuff':
        if (step.tag && taggedThisTurn(s, teamBuffTag(step.tag, side))) return false;
        if (!teamBuffTargets(s, side, step).length) return false;
        effect = true;
        break;
    }
  }
  return effect;
}
