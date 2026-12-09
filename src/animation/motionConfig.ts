import type { SpringConfig } from '@react-spring/three';

/**
 * Phase 1 motion tuning. Phase-tagged so feel changes are tracked here without
 * touching business logic. All springs are interruptible by construction.
 */

export const SPRING: Record<string, SpringConfig> = {
  /** Hand reflow / general settle. */
  hand: { mass: 1, tension: 190, friction: 24 },
  /** Draw pop-off from the deck — a touch looser for weight. */
  draw: { mass: 1, tension: 130, friction: 18 },
  /** Card following the pointer — snappy. */
  drag: { mass: 0.6, tension: 420, friction: 30 },
  /** Snap into a slot / return to hand. */
  snap: { mass: 1, tension: 320, friction: 26 },
  /** Summon showcase pop — a bouncy overshoot as the card leaps up to present. */
  summon: { mass: 1, tension: 240, friction: 16 },
  /** Travel into a Graveyard / Replen pile — slow enough to read the flight. */
  pile: { mass: 1, tension: 110, friction: 20 },
};

/** Peak height of the arc a card makes on its way into a pile. */
export const PILE_ARC_HEIGHT = 0.9;
/** Duration of that arc (≈ the pile spring's settle). */
export const PILE_ARC_MS = 650;

/** Height a dragged card floats above the board. */
export const DRAG_LIFT = 0.55;

/** Delay between each of the opening 5 auto-dealt cards. */
export const OPENING_DEAL_STAGGER_MS = 260;

/** When an effect draws several cards at once, the next card leaves the deck
 *  only after the previous is past the midpoint of its flight to the hand.
 *  Tuned to ~half the draw spring's settle time. */
export const MULTI_DRAW_STAGGER_MS = 200;
