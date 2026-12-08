import { useMemo } from 'react';
import { Edges } from '@react-three/drei';
import { SlotPad } from './SlotPad';
import { makeFrameGeometry } from './FieldTurnHighlight';
import { useFlashMaterial } from '../fx/glowMaterials';
import {
  BOARD_CARD_HEIGHT,
  BOARD_CARD_WIDTH,
  BOARD_Y,
  PLACEHOLDER_ZONES,
  SLOT_POSITIONS,
  slotTypeLabel,
} from '../board/boardConfig';
import { SLOT_IDS } from '../state/cardData';
import { useGameStore } from '../state/useGameStore';
import { slotType } from '../state/types';
import type { SlotId } from '../state/types';
import { slotHighlightedForCard } from '../board/slotRules';
import { pileHasActivatable } from '../abilities/pile';
import { playerAbilityCardBlocked, playerCanPlayNow } from '../abilities/cardRules';

/**
 * The 12 typed placement slots plus the labeled graveyard/replen placeholders.
 *
 * During a drag, the placeable target lights up gold. For A/C cards the whole
 * linked column (both the A and C zone) highlights, since either can be dropped
 * on; for B cards only the placeable slot itself. Highlighting is state/layout
 * driven — no animation decisions here.
 *
 * Animation polish UI rule: slots you can drop on / pick (drag + summon pick)
 * also get a flashing rim; a declared/aiming attack column stays solid.
 */
export function SlotView() {
  const board = useGameStore((s) => s.board);
  const cardsById = useGameStore((s) => s.cardsById);
  const dragCard = useGameStore((s) =>
    s.dragging ? (s.cardsById[s.dragging.cardId] ?? null) : null,
  );
  // An Ability Card that can't be played right now lights no slot, and no card
  // lights a slot outside its play window.
  const dragBlocked = useGameStore((s) => {
    const c = s.dragging ? s.cardsById[s.dragging.cardId] : undefined;
    if (!c) return false;
    return !playerCanPlayNow(s, c) || (c.type === 'B' && !!playerAbilityCardBlocked(s, c));
  });
  // Heroes Set this turn can't be tribute materials.
  const heroSetTurn = useGameStore((s) => s.heroSetTurn);
  const turn = useGameStore((s) => s.turn);
  const attackTargets = useGameStore((s) => s.attackTargets);
  const targeting = useGameStore((s) => s.targeting);
  const phase = useGameStore((s) => s.phase);
  const pendingSummon = useGameStore((s) => s.pendingSummon);
  const graveyard = useGameStore((s) => s.graveyard);
  const replen = useGameStore((s) => s.replen);
  const activePlayer = useGameStore((s) => s.activePlayer);

  // A pile glows amber when it holds a card with an in-pile activated ability the
  // player could trigger right now (their Main phase).
  const canActivatePile = activePlayer === 'player' && phase === 'main';
  const graveActivatable = canActivatePile && pileHasActivatable(graveyard, 'graveyard', cardsById);
  const replenActivatable = canActivatePile && pileHasActivatable(replen, 'replen', cardsById);

  const rimGeom = useMemo(
    () => makeFrameGeometry(BOARD_CARD_WIDTH * 1.22, BOARD_CARD_HEIGHT * 1.22, 0.08, 0.035),
    [],
  );
  const rimMat = useFlashMaterial('#ffd868', { min: 0.15, max: 1, intensity: 2 });

  return (
    <group>
      {SLOT_IDS.map((slotId) => {
        const [x, y, z] = SLOT_POSITIONS[slotId];
        // During the summon slot-pick step only the open A slots (summonHighlight)
        // should glow, so the drag highlight is suppressed then.
        const dragHighlight =
          pendingSummon === null &&
          dragCard !== null &&
          !dragBlocked &&
          slotHighlightedForCard(board, cardsById, slotId, dragCard, { heroSetTurn, turn });
        // A declared attacker (or the column currently being aimed) lights up its
        // whole linked column (A + C zone) through Battle/Resolution.
        const col = `A${slotId[1]}` as SlotId;
        const isAC = slotType(slotId) === 'A' || slotType(slotId) === 'C';
        const attackHighlight =
          (phase === 'battle' || phase === 'resolution') &&
          isAC &&
          (col in attackTargets || targeting === col);
        // Awaiting a level-3+ summon slot: open A slots light up to be picked.
        const summonHighlight =
          pendingSummon !== null && slotType(slotId) === 'A' && board[slotId] === null;
        const highlight = dragHighlight || attackHighlight || summonHighlight;
        const actionable = dragHighlight || summonHighlight;
        return (
          <group key={slotId} position={[x, y - 0.009, z]}>
            <SlotPad label={slotTypeLabel(slotId)} variant={highlight ? 'highlight' : 'player'} />
            {actionable && (
              <mesh geometry={rimGeom} material={rimMat} position={[0, 0.003, 0]} rotation={[-Math.PI / 2, 0, 0]} />
            )}
          </group>
        );
      })}

      {PLACEHOLDER_ZONES.map(({ label, anchor }) => {
        const [x, , z] = anchor;
        const active = label === 'GRAVE' ? graveActivatable : label === 'REPLEN' ? replenActivatable : false;
        return (
          <group key={label} position={[x, BOARD_Y - 0.009, z]}>
            {active && <AmberPileFrame />}
            <SlotPad label={label} variant="player" />
          </group>
        );
      })}
    </group>
  );
}

/**
 * Flashing amber halo + outline drawn under a pile placeholder when that pile
 * holds a card with an in-pile activated ability (interaction available, so it
 * flashes on the shared clock). The larger amber plane sits just below the
 * (translucent) placeholder plane so only its rim shows as a glowing border.
 * Reuses the `#ffb020` amber that marks activatable abilities elsewhere.
 */
function AmberPileFrame() {
  const haloMat = useFlashMaterial('#ffb020', { min: 0.12, max: 0.55, intensity: 1.4 });
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.002, 0]} material={haloMat}>
        <planeGeometry args={[BOARD_CARD_WIDTH * 1.34, BOARD_CARD_HEIGHT * 1.34]} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.001, 0]}>
        <planeGeometry args={[BOARD_CARD_WIDTH * 1.2, BOARD_CARD_HEIGHT * 1.2]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        <Edges scale={1} threshold={15} color="#ffcf5c" />
      </mesh>
    </group>
  );
}
