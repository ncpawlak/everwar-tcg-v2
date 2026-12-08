import { useEffect } from 'react';
import { gameStore } from '../state/useGameStore';
import type { CardId, GameState, SlotId } from '../state/types';
import { cardOf } from '../cards/combatHooks';
import { mirrorPose, slotCardPose } from '../board/layout';
import { burst } from './particles/burst';
import { shockwave } from './shockwaves';
import { addTrauma } from './shake';

/**
 * Animation polish — the "thud" when a summoned card hits its slot. The summon
 * showcase ends by clearing `summon`/`oppSummon`; the card then springs down
 * and, as it arrives, dust skirts out along the mat, sparks kick up, a
 * shockwave ring races across the slot and the camera takes a small jolt.
 * Heavier (higher-level) Heroes land harder; Arcane/Bulwark cards land soft.
 */

/** Roughly when the snap spring delivers the card from showcase to slot. */
export const LAND_DELAY_MS = 230;

const PLAYER_RING = '#ffd36b';
const OPP_RING = '#ff6a50';

/** World position of a player (`A1`…`C4`) or opponent (`O1`, `OB1`, `OC1`…) slot. */
export function landingPoint(slotId: string): [number, number, number] | null {
  const m = /^(O)?([ABC])?(\d)$/.exec(slotId);
  if (!m) return null;
  const [, opp, row, idx] = m;
  if (!opp) return [...slotCardPose(`${row}${idx}` as SlotId).position];
  return [...mirrorPose(slotCardPose(`${row ?? 'A'}${idx}` as SlotId)).position];
}

/** 0 for soft (non-Hero) landings, otherwise the Hero's level (1–3). */
export function landingWeight(card: { type?: string; level?: number } | undefined): number {
  if (!card || card.type !== 'A') return 0;
  return Math.max(1, Math.min(3, card.level ?? 1));
}

function land(slotId: string, weight: number, opp: boolean) {
  const p = landingPoint(slotId);
  if (!p) return;
  const k = weight === 0 ? 0.55 : 0.75 + 0.2 * weight;
  burst('dust', p, { scale: k });
  if (weight > 0) burst('landSparks', p, { scale: k });
  shockwave(p, { radius: 0.95 + 0.3 * weight, color: opp ? OPP_RING : PLAYER_RING, duration: 0.45 + 0.05 * weight });
  addTrauma(weight === 0 ? 0.08 : 0.1 + 0.09 * weight);
}

function onBoard(s: GameState, id: CardId): boolean {
  return (
    Object.values(s.board).includes(id) ||
    Object.values(s.opponentBoard).includes(id) ||
    Object.values(s.opponentBBoard).includes(id) ||
    Object.values(s.opponentCBoard).includes(id)
  );
}

export function LandingFx() {
  useEffect(() => {
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const schedule = (id: CardId, slotId: string, opp: boolean) => {
      const t = setTimeout(() => {
        timers.delete(t);
        const s = gameStore.getState();
        if (!onBoard(s, id)) return;
        land(slotId, landingWeight(cardOf(s, opp ? 'opponent' : 'player', id)), opp);
      }, LAND_DELAY_MS);
      timers.add(t);
    };
    const unsub = gameStore.subscribe((s, prev) => {
      if (prev.summon && s.summon?.cardId !== prev.summon.cardId) {
        schedule(prev.summon.cardId, prev.summon.slotId, false);
      }
      if (prev.oppSummon && s.oppSummon?.cardId !== prev.oppSummon.cardId) {
        schedule(prev.oppSummon.cardId, prev.oppSummon.slotId, true);
      }
    });
    return () => {
      unsub();
      timers.forEach(clearTimeout);
    };
  }, []);
  return null;
}
