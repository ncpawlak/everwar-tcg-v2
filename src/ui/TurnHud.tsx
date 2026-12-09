import type { CSSProperties } from 'react';
import { useGameStore } from '../state/useGameStore';
import { PHASE_ORDER, PHASE_LABEL } from '../state/types';
import { battleReadiness } from '../state/targetLegality';
import { playerInputLocked } from '../state/inputLock';
import { FLASH_CSS_KEY_PEAK, FLASH_PERIOD_MS, flashCssDelay } from '../fx/flash';

/**
 * Phase 4 turn HUD (DOM overlay). Sits under the hand at the bottom of the
 * screen: a progressive phase indicator (current phase white, others greyed)
 * with the turn number, plus a "Next Phase" button on the field to advance.
 * Marked `data-ui-overlay` so PointerControls ignores clicks here.
 *
 * The Draw phase auto-advances to Main, so the button is disabled during Draw.
 */
export function TurnHud() {
  const turn = useGameStore((s) => s.turn);
  const phase = useGameStore((s) => s.phase);
  const phaseAnnounce = useGameStore((s) => s.phaseAnnounce);
  const activePlayer = useGameStore((s) => s.activePlayer);
  const advancePhase = useGameStore((s) => s.advancePhase);
  const locked = useGameStore(playerInputLocked);
  // Battle readiness: "declared / able" for your Heroes this Battle phase.
  const readinessKey = useGameStore((s) => {
    if (s.activePlayer !== 'player' || s.phase !== 'battle') return '';
    const r = battleReadiness(s);
    return `${r.declared}/${r.total}`;
  });
  const [declared, total] = readinessKey ? readinessKey.split('/').map(Number) : [0, 0];
  // Every Hero that can attack is locked in: ending Battle is the next action.
  const allSet = total > 0 && declared === total;

  // Hide until the first turn has actually begun (opening deal still running).
  if (phaseAnnounce === 0) return null;

  const opponentTurn = activePlayer === 'opponent';
  // The button is inert during auto-advancing phases (Draw, Resolution, End)
  // and the whole opponent turn — only Main and Battle need a manual click.
  const autoAdvance =
    opponentTurn || phase === 'draw' || phase === 'resolution' || phase === 'end' || locked;

  return (
    <div data-ui-overlay style={WRAP_STYLE}>
      <div style={INDICATOR_STYLE}>
        <span style={TURN_STYLE}>Turn {turn}</span>
        <span style={DIVIDER_STYLE} />
        {PHASE_ORDER.map((p, i) => {
          const active = p === phase;
          // No attacks on turn 1: Battle and Resolution are skipped.
          const skipped = turn === 1 && (p === 'battle' || p === 'resolution');
          return (
            <span key={p} style={{ display: 'flex', alignItems: 'center' }}>
              {i > 0 && <span style={ARROW_STYLE}>›</span>}
              <span
                style={active ? PHASE_ACTIVE_STYLE : skipped ? PHASE_SKIPPED_STYLE : PHASE_DIM_STYLE}
                title={skipped ? 'No attacks on the first turn' : undefined}
              >
                {PHASE_LABEL[p]}
              </span>
            </span>
          );
        })}
      </div>
      {readinessKey && total > 0 && (
        <div style={READY_STYLE} title="Heroes with an attack declared / Heroes able to attack">
          <span style={{ color: allSet ? '#ffcf3f' : '#ffffff', fontWeight: 800 }}>
            {declared}/{total}
          </span>
          <span style={{ color: 'rgba(201,162,75,0.85)', fontSize: 11, letterSpacing: 1 }}>ATTACKS SET</span>
        </div>
      )}
      <style>{HUD_KEYFRAMES}</style>
      <button
        type="button"
        onClick={() => advancePhase()}
        disabled={autoAdvance}
        style={{
          ...NEXT_BUTTON_STYLE,
          ...(autoAdvance ? NEXT_DISABLED_STYLE : null),
          ...(allSet
            ? { animation: `ew-hud-pulse ${FLASH_PERIOD_MS}ms ease-out infinite`, animationDelay: flashCssDelay() }
            : null),
        }}
      >
        {opponentTurn
          ? 'Opponent…'
          : phase === 'end'
            ? 'Ending…'
            : phase === 'battle'
              ? 'End Battle ▸'
              : 'Next Phase ▸'}
      </button>
    </div>
  );
}

const WRAP_STYLE: CSSProperties = {
  position: 'absolute',
  bottom: 14,
  left: '50%',
  transform: 'translateX(-50%)',
  display: 'flex',
  alignItems: 'center',
  gap: 14,
  zIndex: 10,
  pointerEvents: 'none',
};

const INDICATOR_STYLE: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '8px 16px',
  borderRadius: 999,
  background: 'rgba(10, 13, 18, 0.72)',
  border: '1px solid rgba(201, 162, 75, 0.4)',
  boxShadow: '0 2px 10px rgba(0,0,0,0.45)',
  fontSize: 14,
  letterSpacing: 0.4,
};

const TURN_STYLE: CSSProperties = {
  color: '#c9a24b',
  fontWeight: 700,
  textTransform: 'uppercase',
  fontSize: 12,
};

const DIVIDER_STYLE: CSSProperties = {
  width: 1,
  height: 16,
  background: 'rgba(201, 162, 75, 0.4)',
};

const PHASE_ACTIVE_STYLE: CSSProperties = {
  color: '#ffffff',
  fontWeight: 700,
  textShadow: '0 0 8px rgba(255,255,255,0.5)',
};

const PHASE_DIM_STYLE: CSSProperties = {
  color: 'rgba(180, 186, 196, 0.4)',
  fontWeight: 500,
};

const PHASE_SKIPPED_STYLE: CSSProperties = {
  color: 'rgba(180, 186, 196, 0.2)',
  fontWeight: 500,
  textDecoration: 'line-through',
};

const ARROW_STYLE: CSSProperties = {
  color: 'rgba(180, 186, 196, 0.35)',
  margin: '0 6px',
};

const READY_STYLE: CSSProperties = {
  display: 'flex',
  alignItems: 'baseline',
  gap: 6,
  padding: '7px 14px',
  borderRadius: 999,
  background: 'rgba(10, 13, 18, 0.72)',
  border: '1px solid rgba(201, 162, 75, 0.4)',
  boxShadow: '0 2px 10px rgba(0,0,0,0.45)',
  fontSize: 15,
};

const HUD_KEYFRAMES = `@keyframes ew-hud-pulse { 0%,100% { box-shadow: 0 2px 8px rgba(0,0,0,0.5), 0 0 0 0 rgba(255,207,63,0); } ${FLASH_CSS_KEY_PEAK} { box-shadow: 0 2px 8px rgba(0,0,0,0.5), 0 0 22px 6px rgba(255,207,63,0.85); } }`;

const NEXT_BUTTON_STYLE: CSSProperties = {
  pointerEvents: 'auto',
  padding: '9px 18px',
  fontSize: 13,
  fontWeight: 700,
  letterSpacing: 0.4,
  color: '#0d1015',
  background: 'linear-gradient(180deg, #e7c874 0%, #c9a24b 100%)',
  border: '1px solid #f0dca0',
  borderRadius: 999,
  cursor: 'pointer',
  boxShadow: '0 2px 8px rgba(0,0,0,0.5)',
};

const NEXT_DISABLED_STYLE: CSSProperties = {
  opacity: 0.4,
  cursor: 'default',
  filter: 'grayscale(0.6)',
};
