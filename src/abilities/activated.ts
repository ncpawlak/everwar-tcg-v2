/**
 * UI views of a player Hero's activated abilities. Every rule (cost, target,
 * condition, once-per-turn, feasibility) comes from the shared activation
 * engine (`src/cards/activationEngine.ts`), so the player's "Activate" buttons
 * and on-card glow agree exactly with what the CPU is allowed to do.
 */

import type { Card, CardId, GameState } from '../state/types';
import type { AbilityIR } from './abilityIR';
import { parseAbilities } from './parseAbility';
import { abilityUsed, activationUsable } from '../cards/activationEngine';
import { scavengeActivatable } from '../cards/continuousCards';

/** One ability line as the UI should present it. */
export interface ActivatedAbilityView {
  /** Index into the card's `abilities` array. */
  index: number;
  name: string;
  /** Full rules text. */
  text: string;
  ir: AbilityIR;
  /** This line is an activated (player-triggered) ability. */
  isActivated: boolean;
  /** A once-per-turn ability already spent this turn. */
  used: boolean;
  /** Can be clicked to trigger right now. */
  activatable: boolean;
}

/** Player Main phase with no other ability mid-resolution. */
const playerMain = (s: GameState) => s.activePlayer === 'player' && s.phase === 'main' && !s.abilityTargeting;

/** The per-ability views for `card` in state `s`. */
export function activatedAbilityViews(s: GameState, card: Card): ActivatedAbilityView[] {
  const mine = !!s.cardsById[card.id];
  return parseAbilities(card.abilities).map((ir, index) => {
    const isActivated = ir.trigger === 'activated';
    const used = isActivated && mine && abilityUsed(s, card.id, ir);
    const activatable = isActivated && mine && playerMain(s) && activationUsable(s, 'player', card.id, ir);
    return { index, name: ir.name, text: ir.raw, ir, isActivated, used, activatable };
  });
}

/** True when the card has at least one ability the player can trigger now
 *  (drives the on-card "activatable" glow). */
export function hasAvailableActivated(s: GameState, card: Card): boolean {
  return activatedAbilityViews(s, card).some((v) => v.activatable);
}

/** Player's own turn (before End), nothing mid-resolution. */
const playerWindow = (s: GameState) =>
  s.activePlayer === 'player' && ['main', 'battle', 'resolution'].includes(s.phase) && !s.abilityTargeting;

/** Can the player activate this face-up Continuous Ability Card right now
 *  (e.g. Battlefield Scavenge)? Drives its ACTIVATE button and flash. */
export function continuousActivatableNow(s: GameState, cardId: CardId): boolean {
  return playerWindow(s) && scavengeActivatable(s, 'player', cardId);
}