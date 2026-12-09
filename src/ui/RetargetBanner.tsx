import type { CSSProperties } from 'react';
import { useGameStore } from '../state/useGameStore';

/**
 * Mid-Resolution banner shown while `retargetPrompt` is set: the next attacker's
 * declared target was already destroyed, so the player clicks a new opponent
 * Hero (handled by PointerControls) or Stands down, spending the attack.
 * Non-blocking so the board stays clickable.
 */
export function RetargetBanner() {
  const prompt = useGameStore((s) => s.retargetPrompt);
  const name = useGameStore((s) => {
    const id = s.retargetPrompt ? s.board[s.retargetPrompt.sourceSlot] : null;
    return id ? s.cardsById[id]?.name : undefined;
  });
  const standDown = useGameStore((s) => s.standDown);
  if (!prompt) return null;
  return (
    <div data-ui-overlay style={BANNER_STYLE}>
      <span>
        <b style={{ color: '#ffb020' }}>{name ?? prompt.sourceSlot}</b>'s target is gone — click a new opponent Hero
      </span>
      <button type="button" onClick={standDown} style={BUTTON_STYLE}>
        Stand down
      </button>
    </div>
  );
}

const BANNER_STYLE: CSSProperties = {
  position: 'absolute',
  top: 72,
  left: '50%',
  transform: 'translateX(-50%)',
  display: 'flex',
  alignItems: 'center',
  gap: 14,
  padding: '10px 14px 10px 18px',
  background: 'rgba(18,22,29,0.92)',
  border: '1px solid #4a3d18',
  borderRadius: 12,
  boxShadow: '0 10px 30px rgba(0,0,0,0.5)',
  color: '#e8eaed',
  fontFamily: 'system-ui, -apple-system, Segoe UI, sans-serif',
  fontSize: 14,
  zIndex: 24,
  userSelect: 'none',
};

const BUTTON_STYLE: CSSProperties = {
  padding: '6px 14px',
  color: '#c9d2dc',
  background: 'transparent',
  border: '1px solid #3a4552',
  borderRadius: 8,
  cursor: 'pointer',
  fontWeight: 600,
};
