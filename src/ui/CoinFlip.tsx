import type { CSSProperties } from 'react';
import { useGameStore } from '../state/useGameStore';

/**
 * Opening coin flip banner. The coin itself is tossed in the 3D dice tray
 * (render/DiceTray); this only reads out the question while it flips and the
 * winner once it lands, above the tray. No backdrop — the board stays visible.
 */
export function CoinFlip() {
  const flip = useGameStore((s) => s.coinFlip);
  if (!flip) return null;
  const mine = flip.winner === 'player';
  return (
    <div data-ui-overlay style={WRAP_STYLE}>
      {flip.landed ? (
        <div style={{ ...RESULT_STYLE, color: mine ? '#ffd66b' : '#ff8a7a' }}>
          {mine ? 'You go first!' : 'The CPU goes first'}
        </div>
      ) : (
        <div style={TITLE_STYLE}>Coin flip — who goes first?</div>
      )}
    </div>
  );
}

const WRAP_STYLE: CSSProperties = {
  position: 'absolute',
  left: 0,
  right: 0,
  top: '22%',
  display: 'flex',
  justifyContent: 'center',
  fontFamily: 'system-ui, -apple-system, Segoe UI, sans-serif',
  userSelect: 'none',
  zIndex: 40,
  pointerEvents: 'none',
};

const TITLE_STYLE: CSSProperties = {
  color: '#e8eaed',
  fontSize: 22,
  fontWeight: 800,
  letterSpacing: 1,
  textShadow: '0 2px 8px rgba(0,0,0,0.85)',
};

const RESULT_STYLE: CSSProperties = {
  fontSize: 30,
  fontWeight: 900,
  letterSpacing: 0.5,
  textShadow: '0 2px 10px rgba(0,0,0,0.9)',
};
