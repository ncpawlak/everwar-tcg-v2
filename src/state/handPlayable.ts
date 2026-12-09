import type { CardId, GameState, SlotId } from './types';
import { SLOT_IDS } from './cardData';
import { canAffordTribute, canDropCard, requiresTribute } from '../board/slotRules';
import { equipAllowedOn, playerAbilityCardBlocked, playerCanPlayNow } from '../abilities/cardRules';
import { playerInputLocked } from './inputLock';

/**
 * Whether the player could play this hand card right now — the same gates
 * `dropCard` applies (play window, Ability Card blocks, tribute affordability,
 * an open legal slot, equip restrictions). Drives the hand's playable glow.
 */
export function handCardPlayable(s: GameState, cardId: CardId): boolean {
  const card = s.cardsById[cardId];
  if (!card || !s.hand.includes(cardId)) return false;
  if (!playerCanPlayNow(s, card)) return false;
  if (s.pendingTribute || s.pendingSummon) return false;
  if (playerInputLocked(s)) return false;
  if (card.type === 'B' && playerAbilityCardBlocked(s, card)) return false;
  if (requiresTribute(card)) return canAffordTribute(s.board, s.cardsById, card, s);
  return SLOT_IDS.some((slot) => {
    if (!canDropCard(s.board, s.cardsById, slot, card, s)) return false;
    if (card.type !== 'C' || slot[0] !== 'C') return true;
    const heroId = s.board[`A${slot[1]}` as SlotId];
    return equipAllowedOn(card, heroId ? s.cardsById[heroId] : undefined);
  });
}

/** True during the player's own Main/Battle phase — when hand cards read as
 *  playable (glow) or not (dimmed). Outside it the hand stays neutral. */
export function handPlayWindowOpen(s: GameState): boolean {
  return s.activePlayer === 'player' && (s.phase === 'main' || s.phase === 'battle') && !s.winner;
}
