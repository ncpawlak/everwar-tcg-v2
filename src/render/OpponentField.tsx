import {
  BOARD_Y,
  OPP_FULL_SLOT_POSITIONS,
  OPP_PLACEHOLDER_ZONES,
  slotTypeLabel,
} from '../board/boardConfig';
import { opponentDeckPose } from '../board/layout';
import { CardBack } from './CardBack';
import { SlotPad } from './SlotPad';
import { useGameStore } from '../state/useGameStore';
import type { SlotId } from '../state/types';

/**
 * The opponent's field furniture — a purely visual 180° mirror of the player's
 * board (Phase 6). Renders the mirrored zone outlines for all 12 slots, the
 * grave/replen placeholders, and a face-down deck stack (top-left of the
 * screen) whose height tracks the live opponent deck. The opponent's hand is
 * rendered/animated separately by OpponentHand, and the live A-row cards +
 * targeting live in OpponentBoard. Zone labels are kept upright so they stay
 * readable even though the field is mirrored.
 */

export function OpponentField() {
  // The face-down deck stack shrinks as the opponent draws, mirroring the
  // player's deck (which is drawn from the live `deck` array).
  const opponentDeckCount = useGameStore((s) => s.opponentDeck.length);
  return (
    <group>
      {/* Mirrored zone outlines for all 12 slots. */}
      {(Object.keys(OPP_FULL_SLOT_POSITIONS) as SlotId[]).map((slotId) => {
        const [x, y, z] = OPP_FULL_SLOT_POSITIONS[slotId];
        return (
          <group key={slotId} position={[x, y - 0.009, z]}>
            <SlotPad label={slotTypeLabel(slotId)} variant="opponent" />
          </group>
        );
      })}

      {/* Mirrored grave / replen placeholders. */}
      {OPP_PLACEHOLDER_ZONES.map(({ label, anchor }) => {
        const [x, , z] = anchor;
        return (
          <group key={label} position={[x, BOARD_Y - 0.009, z]}>
            <SlotPad label={label} variant="opponent" />
          </group>
        );
      })}

      {/* Face-down deck stack (mirrors the player's, so it sits top-left). Its
          height tracks the live opponent deck so it shrinks as cards are drawn. */}
      {Array.from({ length: opponentDeckCount }, (_, i) => {
        const pose = opponentDeckPose(i);
        return (
          <CardBack
            key={`deck-${i}`}
            position={pose.position}
            rotation={pose.rotation}
            scale={0.72}
          />
        );
      })}
    </group>
  );
}
