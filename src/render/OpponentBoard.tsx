import { useRef } from 'react';
import { buriedInPile } from './CardEntity';
import { useColdGameState } from '../state/useGameStore';
import {
  OPP_SLOT_IDS,
  OPP_SLOT_POSITIONS,
} from '../board/boardConfig';
import { MotionCard } from '../animation/MotionCard';
import { TargetMarkers } from './TargetMarkers';
import { selectOpponentCardVisual } from '../animation/poseSelectors';
import { CardView } from '../cards/CardView';
import { opponentFxKey } from '../fx/cardMotion';
import { opponentDeckPose, opponentHandPoses, opponentSummonFromPose } from '../board/layout';
import { heroBars, heroMaxBars, heroArmor, opponentEffectiveStats, opponentField } from '../state/combatStats';
import { projectingAuraCardIds } from '../abilities/auras';
import {
  HpOverlay,
  DmgAccOverlay,
  HP_Y_OFFSET,
  HP_Z_OFFSET,
  DA_Y_OFFSET,
  DA_Z_OFFSET,
} from './StatOverlay';
import type { OppSlotId, Vec3 } from '../state/types';

/**
 * The opponent's Vanguard row across the far side of the field. Each seeded
 * opponent A-card is rendered by a MotionCard driven purely by state via
 * `selectOpponentCardVisual`, so it lies upside-down in its slot while alive and
 * springs into the mirrored opponent graveyard when destroyed (instead of
 * vanishing). Its HP number/bar sits just above the card and its DMG/ACC line
 * just below — the same screen-space split as the player, kept upright by the
 * billboard. While you're aiming an attack (`targeting` set) every occupied
 * opponent card lights up with a gold outline. Picking is via PointerControls.
 */

/** Overlay position for an opponent A card: offset from the card in screen space
 * (up-screen is -z for both boards) so HP sits above the card and DMG/ACC below,
 * exactly like the player's. */
function oppOverlayPos(oppSlot: OppSlotId, yOff: number, zOff: number): Vec3 {
  const [x, y, z] = OPP_SLOT_POSITIONS[oppSlot];
  return [x, y + yOff, z + zOff];
}

export function OpponentBoard() {
  const state = useColdGameState();
  const { opponentBoard, opponentCards } = state;

  // Opponent Heroes projecting an active passive aura glow, same as the player.
  const oppAuraIds = projectingAuraCardIds(opponentField(state));

  // Pile travel (engine-wide, mirrors the player's CardEntity): a CPU card that
  // lands in its GY / Replen arcs there; one that was hidden in the CPU Deck or
  // Hand first appears there and flies (flipping) from it, never popping in.
  const track = useRef({ zones: new Map<string, string>(), keys: new Map<string, number>(), deck: new Set<string>(), hand: [] as string[] });
  const tr = track.current;
  const prevDeck = tr.deck;
  const prevHand = tr.hand;
  const deckTop = opponentDeckPose(state.opponentDeck.length);
  const handPoses = opponentHandPoses(Math.max(1, prevHand.length));

  const rendered = Object.keys(opponentCards).map((id) => {
    const visual = selectOpponentCardVisual(state, id);
    const was = tr.zones.get(id);
    const now = visual?.zone;
    if (now === 'graveyard' && was !== 'graveyard') tr.keys.set(id, (tr.keys.get(id) ?? 0) + 1);
    let from = visual?.zone === 'summon' ? opponentSummonFromPose() : undefined;
    if (now === 'graveyard' && was === undefined) {
      const hi = prevHand.indexOf(id);
      if (hi >= 0) from = handPoses[hi];
      else if (prevDeck.has(id)) from = deckTop;
    }
    if (now) tr.zones.set(id, now);
    else tr.zones.delete(id);
    return { id, visual, from, arcKey: tr.keys.get(id) ?? 0 };
  });
  // Cards held on the Deck for their beat still count as leaving from it.
  tr.deck = new Set([...state.opponentDeck, ...(state.deckHolds ?? []).filter((h) => h.side === 'opponent').map((h) => h.cardId)]);
  tr.hand = [...state.opponentHand];

  return (
    <>
      {/* Every opponent card (on-board or traveling to the grave) is a MotionCard
          so zone changes animate. Keyed by card id, not slot, so a card removed
          from its slot keeps its identity and springs to the graveyard. */}
      {rendered.map(({ id, visual, from, arcKey }) => {
        if (!visual) return null;
        const card = opponentCards[id];
        return (
          <MotionCard
            key={id}
            pose={visual.pose}
            config={visual.config}
            scale={visual.scale}
            fxKey={opponentFxKey(id)}
            arcKey={arcKey}
            from={from}
          >
            <CardView
              card={card}
              pickable={false}
              auraActive={oppAuraIds.has(id)}
              armorBars={state.currentArmorBars[id]}
              faceHidden={buriedInPile(state.opponentGraveyard, id) || buriedInPile(state.opponentReplen, id)}
            />
          </MotionCard>
        );
      })}

      {/* Targeting outline + HP plate for each still-on-board slot (upright). */}
      {OPP_SLOT_IDS.map((slot) => {
        const id = opponentBoard[slot as OppSlotId];
        if (!id) return null;
        const card = opponentCards[id];
        if (!card) return null;
        return (
          <group key={slot}>
            <HpOverlay
              stats={opponentEffectiveStats(state, slot as OppSlotId)}
              position={oppOverlayPos(slot as OppSlotId, HP_Y_OFFSET, HP_Z_OFFSET)}
              currentHp={state.currentHp[id]}
              bars={heroBars(state, 'opponent', slot as OppSlotId)}
              maxBars={heroMaxBars(state, 'opponent', slot as OppSlotId)}
              armor={heroArmor(state, 'opponent', slot as OppSlotId)}
            />
            <DmgAccOverlay
              stats={opponentEffectiveStats(state, slot as OppSlotId)}
              position={oppOverlayPos(slot as OppSlotId, DA_Y_OFFSET, DA_Z_OFFSET)}
            />
          </group>
        );
      })}
      <TargetMarkers />
    </>
  );
}
