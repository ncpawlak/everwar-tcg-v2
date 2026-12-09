import {
  BOARD_Y,
  OPP_FULL_SLOT_POSITIONS,
  OPP_PLACEHOLDER_ZONES,
  slotTypeLabel,
} from '../board/boardConfig';
import { opponentDeckPose, opponentDeckSpreadPose } from '../board/layout';
import { MotionCard } from '../animation/MotionCard';
import { SPRING } from '../animation/motionConfig';
import { CardBackMesh } from './CardBack';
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
  const spread = useGameStore((s) => !!s.opponentDeckSpread);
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
          height tracks the live opponent deck so it shrinks as cards are drawn,
          and it riffles into two piles while shuffling. */}
      {Array.from({ length: opponentDeckCount }, (_, i) => (
        <MotionCard
          key={`deck-${i}`}
          pose={spread ? opponentDeckSpreadPose(i) : opponentDeckPose(i)}
          config={spread ? SPRING.snap : SPRING.draw}
          scale={0.72}
        >
          <CardBackMesh />
        </MotionCard>
      ))}
    </group>
  );
}
