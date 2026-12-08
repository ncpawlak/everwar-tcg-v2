import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useGameStore } from '../state/useGameStore';
import { PHASE_LABEL } from '../state/types';
import { useFxSettings } from '../fx/fxSettings';
import { useCpuSpeed } from '../state/cpuSpeed';

/**
 * Phase 4 phase-transition banner (DOM overlay). Whenever the phase changes
 * (tracked by `phaseAnnounce`), the phase name slides in from the right, holds
 * briefly over the battlefield, then slides out to the left. Purely cosmetic.
 *
 * When the announce also flips the active player it plays the bigger turn
 * sweep instead: a light streak crosses the screen and "YOUR TURN" (gold) or
 * "ENEMY TURN" (crimson) lands with the turn number. Same duration, so store
 * timings that wait on the banner are unchanged. Reduced motion fades instead.
 *
 * The banner element is keyed by `phaseAnnounce` so React remounts it on every
 * phase entry, restarting the CSS animation, then it unmounts once done.
 */

const ANIM_MS = 1700;

type Shown = { key: number; turnChange: boolean; ms: number };

export function PhaseBanner() {
  const phase = useGameStore((s) => s.phase);
  const phaseAnnounce = useGameStore((s) => s.phaseAnnounce);
  const activePlayer = useGameStore((s) => s.activePlayer);
  const turn = useGameStore((s) => s.turn);
  const reduced = useFxSettings((s) => s.reducedMotion);
  const cpuSpeed = useCpuSpeed((s) => s.speed);
  const [shown, setShown] = useState<Shown | null>(null);
  const lastSide = useRef<string | null>(null);

  useEffect(() => {
    if (phaseAnnounce === 0) return;
    const turnChange = lastSide.current !== activePlayer;
    lastSide.current = activePlayer;
    // CPU speed-up: the CPU's phases step faster, so its banners play faster too.
    const ms = activePlayer === 'opponent' ? ANIM_MS / cpuSpeed : ANIM_MS;
    setShown({ key: phaseAnnounce, turnChange, ms });
    const t = window.setTimeout(() => setShown(null), ms);
    return () => window.clearTimeout(t);
    // activePlayer is read at announce time only.
  }, [phaseAnnounce]);

  if (!shown) return null;

  if (shown.turnChange) {
    const mine = activePlayer === 'player';
    const accent = mine ? '201, 162, 75' : '214, 64, 52';
    return (
      <div data-ui-overlay style={WRAP_STYLE}>
        <style>{KEYFRAMES}</style>
        <div key={shown.key} style={{ ...SWEEP_WRAP, animation: anim(reduced ? 'fade' : 'turn', shown.ms) }}>
          {!reduced && <div style={{ ...STREAK_STYLE, background: streak(accent), animation: `everwar-banner-streak ${shown.ms}ms cubic-bezier(0.45, 0, 0.2, 1) both` }} />}
          <div style={{ ...SWEEP_BAND, borderColor: `rgba(${accent}, 0.7)`, boxShadow: `0 0 28px rgba(${accent}, 0.25)` }}>
            <span style={{ ...TURN_LABEL, textShadow: `0 0 22px rgba(${accent}, 0.85)` }}>
              {mine ? 'Your Turn' : 'Enemy Turn'}
            </span>
            <span style={{ ...SUB_STYLE, color: `rgb(${accent})` }}>Turn {turn}</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div data-ui-overlay style={WRAP_STYLE}>
      <style>{KEYFRAMES}</style>
      <div key={shown.key} style={{ ...BANNER_STYLE, animation: anim(reduced ? 'fade' : 'slide', shown.ms) }}>
        <span style={LABEL_STYLE}>{PHASE_LABEL[phase]}</span>
        <span style={SUB_STYLE}>Phase</span>
      </div>
    </div>
  );
}

const anim = (name: 'slide' | 'turn' | 'fade', ms: number) =>
  `everwar-banner-${name} ${ms}ms cubic-bezier(0.22, 1, 0.36, 1) both`;

const streak = (rgb: string) =>
  `linear-gradient(100deg, rgba(${rgb},0) 0%, rgba(${rgb},0.35) 40%, rgba(255,255,255,0.9) 50%, rgba(${rgb},0.35) 60%, rgba(${rgb},0) 100%)`;

const KEYFRAMES = `
@keyframes everwar-banner-slide {
  0%   { transform: translateX(70vw); opacity: 0; }
  18%  { transform: translateX(0);    opacity: 1; }
  70%  { transform: translateX(0);    opacity: 1; }
  100% { transform: translateX(-70vw); opacity: 0; }
}
@keyframes everwar-banner-turn {
  0%   { transform: scale(1.35); opacity: 0; letter-spacing: 0; }
  16%  { transform: scale(1);    opacity: 1; }
  74%  { transform: scale(1);    opacity: 1; }
  100% { transform: scale(0.96); opacity: 0; }
}
@keyframes everwar-banner-fade {
  0%   { opacity: 0; }
  15%  { opacity: 1; }
  75%  { opacity: 1; }
  100% { opacity: 0; }
}
@keyframes everwar-banner-streak {
  0%   { transform: translateX(-120%) skewX(-18deg); opacity: 0; }
  10%  { opacity: 1; }
  45%  { transform: translateX(120%) skewX(-18deg); opacity: 1; }
  46%, 100% { transform: translateX(120%) skewX(-18deg); opacity: 0; }
}`;

const WRAP_STYLE: CSSProperties = {
  position: 'absolute',
  top: '42%',
  left: 0,
  right: 0,
  display: 'flex',
  justifyContent: 'center',
  pointerEvents: 'none',
  zIndex: 9,
  overflow: 'hidden',
};

const BANNER_STYLE: CSSProperties = {
  display: 'flex',
  alignItems: 'baseline',
  gap: 14,
  padding: '10px 42px',
  background:
    'linear-gradient(90deg, rgba(13,16,21,0) 0%, rgba(13,16,21,0.82) 18%, rgba(13,16,21,0.82) 82%, rgba(13,16,21,0) 100%)',
  borderTop: '1px solid rgba(201, 162, 75, 0.55)',
  borderBottom: '1px solid rgba(201, 162, 75, 0.55)',
  whiteSpace: 'nowrap',
};

const SWEEP_WRAP: CSSProperties = {
  position: 'relative',
  width: '100%',
  display: 'flex',
  justifyContent: 'center',
};

const STREAK_STYLE: CSSProperties = {
  position: 'absolute',
  top: -40,
  bottom: -40,
  left: 0,
  width: '45%',
  mixBlendMode: 'screen',
  pointerEvents: 'none',
};

const SWEEP_BAND: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: 2,
  width: '100%',
  padding: '14px 0 12px',
  background:
    'linear-gradient(90deg, rgba(13,16,21,0) 0%, rgba(13,16,21,0.88) 22%, rgba(13,16,21,0.88) 78%, rgba(13,16,21,0) 100%)',
  borderTop: '1px solid',
  borderBottom: '1px solid',
  whiteSpace: 'nowrap',
};

const TURN_LABEL: CSSProperties = {
  color: '#ffffff',
  fontSize: 58,
  fontWeight: 900,
  letterSpacing: 8,
  textTransform: 'uppercase',
  lineHeight: 1,
};

const LABEL_STYLE: CSSProperties = {
  color: '#ffffff',
  fontSize: 46,
  fontWeight: 800,
  letterSpacing: 3,
  textTransform: 'uppercase',
  textShadow: '0 0 18px rgba(201,162,75,0.6)',
};

const SUB_STYLE: CSSProperties = {
  color: '#c9a24b',
  fontSize: 22,
  fontWeight: 600,
  letterSpacing: 6,
  textTransform: 'uppercase',
};
