import type { GameState } from './types';

/**
 * Engine-wide input lock: while any ability/summon showcase or queued effect
 * animation is playing, the player can't start a new action (Set a card,
 * activate an ability, attack, advance the phase). Prompts the running effect
 * itself asks for (choices, reveal popups) stay answerable.
 */
export function playerInputLocked(s: Pick<GameState, 'fxBusy' | 'summon' | 'abilityShowcase'>): boolean {
  return !!s.fxBusy || !!s.summon || !!s.abilityShowcase;
}
