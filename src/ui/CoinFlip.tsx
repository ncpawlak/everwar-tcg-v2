import type { CSSProperties } from 'react';
import { useGameStore } from '../state/useGameStore';
import { COIN_FLIP_SPIN_MS } from '../state/gameStore';

/**
 * Opening coin flip for the first turn: the coin is tossed and spins, lands on
 * the winner's face (YOU / CPU), then the result reads out until turn 1 starts.
 */
export function CoinFlip() {
  const flip = useGameStore((s) => s.coinFlip);
  if (!flip) return null;
  const mine = flip.winner === 'player';
  // Whole turns plus a half turn when the CPU face should end up showing.
  const endDeg = 360 * 6 + (mine ? 0 : 180);
  return (
    <div data-ui-overlay style={BACKDROP_STYLE}>
      <style>{keyframes(endDeg)}</style>
      <div style={TITLE_STYLE}>Coin flip — who goes first?</div>
      <div style={{ perspective: 800, height: 170, display: 'flex', alignItems: 'center' }}>
        <div style={{ ...TOSS_STYLE, animation: `ew-coin-toss ${COIN_FLIP_SPIN_MS}ms cubic-bezier(.3,.7,.4,1) forwards` }}>
          <div style={{ ...COIN_STYLE, animation: `ew-coin-spin ${COIN_FLIP_SPIN_MS}ms cubic-bezier(.2,.6,.3,1) forwards` }}>
            <div style={{ ...FACE_STYLE, ...YOU_FACE }}>YOU</div>
            <div style={{ ...FACE_STYLE, ...CPU_FACE, transform: 'rotateY(180deg)' }}>CPU</div>
          </div>
        </div>
      </div>
      <div style={{ ...RESULT_STYLE, opacity: flip.landed ? 1 : 0, color: mine ? '#ffd66b' : '#ff8a7a' }}>
        {mine ? 'You go first!' : 'The CPU goes first'}
      </div>
    </div>
  );
}

const keyframes = (endDeg: number) => `
@keyframes ew-coin-spin { from { transform: rotateY(0deg); } to { transform: rotateY(${endDeg}deg); } }
@keyframes ew-coin-toss { 0% { transform: translateY(0) scale(1); } 40% { transform: translateY(-70px) scale(1.15); } 100% { transform: translateY(0) scale(1); } }
`;

const BACKDROP_STYLE: CSSProperties = {
  position: 'absolute',
  inset: 0,
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 14,
  background: 'rgba(6, 8, 12, 0.45)',
  fontFamily: 'system-ui, -apple-system, Segoe UI, sans-serif',
  userSelect: 'none',
  zIndex: 40,
  pointerEvents: 'none',
};

const TITLE_STYLE: CSSProperties = {
  color: '#e8eaed',
  fontSize: 18,
  fontWeight: 800,
  letterSpacing: 1,
  textShadow: '0 2px 8px rgba(0,0,0,0.7)',
};

const TOSS_STYLE: CSSProperties = { transformStyle: 'preserve-3d' };

const COIN_STYLE: CSSProperties = {
  position: 'relative',
  width: 120,
  height: 120,
  transformStyle: 'preserve-3d',
};

const FACE_STYLE: CSSProperties = {
  position: 'absolute',
  inset: 0,
  borderRadius: '50%',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  fontSize: 30,
  fontWeight: 900,
  letterSpacing: 2,
  backfaceVisibility: 'hidden',
  boxShadow: '0 8px 24px rgba(0,0,0,0.6), inset 0 0 0 6px rgba(255,255,255,0.18)',
};

const YOU_FACE: CSSProperties = {
  color: '#3a2a06',
  background: 'radial-gradient(circle at 35% 30%, #fff1b8 0%, #e6b53f 55%, #9a7420 100%)',
  border: '3px solid #f0dca0',
};

const CPU_FACE: CSSProperties = {
  color: '#2a0d0a',
  background: 'radial-gradient(circle at 35% 30%, #ffd2c8 0%, #c8574a 55%, #7a2a22 100%)',
  border: '3px solid #f0b0a0',
};

const RESULT_STYLE: CSSProperties = {
  fontSize: 24,
  fontWeight: 900,
  letterSpacing: 0.5,
  textShadow: '0 2px 10px rgba(0,0,0,0.8)',
  transition: 'opacity 250ms ease-out',
  minHeight: 32,
};
