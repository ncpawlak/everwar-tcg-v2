import { useMemo, useRef } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { CardId, GameState, Pose } from '../state/types';
import { perSnapshot, useGameStore } from '../state/useGameStore';
import { playerField } from '../state/combatStats';
import { selectCardVisual } from '../animation/poseSelectors';
import { MotionCard } from '../animation/MotionCard';
import { CardView } from '../cards/CardView';
import { playerFxKey } from '../fx/cardMotion';
import { projectingAuraCardIds } from '../abilities/auras';
import { continuousActivatableNow, hasAvailableActivated } from '../abilities/activated';
import { handCardPlayable, handPlayWindowOpen } from '../state/handPlayable';
import { HandTilt } from './HandCardFx';

// Shared across every CardEntity: computed once per store update, not per card.
const auraIdsOf = perSnapshot((s) => projectingAuraCardIds(playerField(s)));
const boardIdsOf = perSnapshot((s) => new Set(Object.values(s.board)));

/** Below the top two of a face-up pile stack: covered, so skip its face. (Two,
 *  so the card under one that's still flying in doesn't blank early.) */
export function buriedInPile(pile: readonly CardId[], cardId: CardId): boolean {
  const i = pile.indexOf(cardId);
  return i >= 0 && i < pile.length - 2;
}

/**
 * Renders one card. Its target pose/face/feel come entirely from state via
 * `selectCardVisual`, so moving between deck/hand/board animates automatically.
 * Pointer picking is handled at the DOM level (PointerControls), so this
 * component is purely presentational.
 *
 * The selector flattens everything this card needs into primitives so the card
 * only re-renders when ITS pose or flags change (not on every pointer move).
 */
export function CardEntity({ cardId }: { cardId: CardId }) {
  // Once a card has been in one of the player's zones it stays mounted, so a
  // card an ability takes out of the Deck (held for its beat, or revealed in a
  // popup) still flies from the Deck instead of popping into place.
  const placed = useRef(false);
  const v = useGameStore(
    useShallow((state) => {
      const visual = selectCardVisual(state, cardId, state.hoveredCardId);
      const card = state.cardsById[cardId];
      const [px, py, pz] = visual.pose.position;
      const [rx, ry, rz] = visual.pose.rotation;
      // The Hero glows amber while it holds an activated ability the player can
      // trigger this moment (its own Main phase, on the player's board, unused).
      // Suppressed while this card is mid-summon-showcase so the ring only
      // appears once the card has settled onto the field.
      const onPlayerBoard = boardIdsOf(state).has(cardId);
      const activatable =
        (card?.type === 'A' &&
          onPlayerBoard &&
          state.summon?.cardId !== cardId &&
          hasAvailableActivated(state, card)) ||
        (card?.type === 'B' && onPlayerBoard && continuousActivatableNow(state, cardId));
      return {
        px, py, pz, rx, ry, rz,
        config: visual.config,
        scale: visual.scale,
        zone: visual.zone,
        card,
        // A board Hero glows while it is projecting an active passive aura.
        auraActive: auraIdsOf(state).has(cardId),
        activatable,
        showcasing: state.abilityShowcase?.cardId === cardId,
        armorBars: state.currentArmorBars[cardId],
        faceHidden: !visual.faceUp || buriedInPile(state.graveyard, cardId) || buriedInPile(state.replen, cardId),
        targeted: !!state.handTargets?.some((t) => t.cardId === cardId && t.side === 'player' && t.phase === 'flash'),
        // Catalog-only cards (cardsById holds the whole catalog for lookups) sit
        // in no zone; drawing them under the deck was pure wasted GPU work.
        loose:
          visual.zone === 'deck' &&
          !state.deck.includes(cardId) &&
          !state.deckHolds?.some((h) => h.cardId === cardId && h.side === 'player'),
        ...handFlags(state, cardId),
      };
    }),
  );

  const pose = useMemo<Pose>(
    () => ({ position: [v.px, v.py, v.pz], rotation: [v.rx, v.ry, v.rz] }),
    [v.px, v.py, v.pz, v.rx, v.ry, v.rz],
  );

  // Engine-wide: any card that lands in a Graveyard / Replen pile from another
  // zone (Deck, Hand, field, limbo) arcs there; a face-down Deck card flips
  // over on the way since the pile pose is face-up.
  const arc = useRef({ zone: v.zone, key: 0 });
  if (arc.current.zone !== v.zone) {
    if ((v.zone === 'graveyard' || v.zone === 'replen') && placed.current) arc.current.key++;
    arc.current.zone = v.zone;
  }

  if (!v.loose) placed.current = true;
  if (v.loose && !placed.current) return null;
  return (
    <MotionCard pose={pose} config={v.config} scale={v.scale} fxKey={playerFxKey(cardId)} arcKey={arc.current.key}>
      <HandTilt active={v.tilt}>
        <CardView
          card={v.card}
          auraActive={v.auraActive}
          activatable={v.activatable}
          showcasing={v.showcasing}
          armorBars={v.armorBars}
          faceHidden={v.faceHidden}
          playable={v.playable}
          dimmed={v.dimmed}
          targeted={v.targeted}
        />
      </HandTilt>
    </MotionCard>
  );
}

/** Hand-only presentation: playable glow, unplayable dim, hover tilt. */
function handFlags(state: GameState, cardId: CardId) {
  const inHand = state.hand.includes(cardId) && state.dragging?.cardId !== cardId;
  if (!inHand) return { playable: false, dimmed: false, tilt: false };
  const open = handPlayWindowOpen(state);
  const playable = open && handCardPlayable(state, cardId);
  return { playable, dimmed: open && !playable, tilt: state.hoveredCardId === cardId };
}
