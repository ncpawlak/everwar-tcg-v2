import type { CSSProperties } from 'react';
import { FX_QUALITY_ORDER, useFxSettings, type FxQuality } from '../fx/fxSettings';
import { useCpuSpeed } from '../state/cpuSpeed';

const QUALITY_LABEL: Record<FxQuality, string> = { performance: 'Performance', standard: 'Standard', high: 'High' };
const QUALITY_HINT: Record<FxQuality, string> = {
  performance: 'No shadows, lower resolution — best frame rate',
  standard: 'Card shadows on (lighter shadow filtering)',
  high: 'Shadows + bloom — may lower frame rate',
};

/**
 * Animation polish — settings pills (top-left). "Graphics" cycles Performance
 * (no shadows, DPR 1) → Standard (shadows) → High (shadows + HDR bloom);
 * "Motion" toggles reduced motion (no shake, tilt or sweeps); the ▶▶ "CPU" pill
 * speeds up the opponent's turn.
 */
export function FxQualityToggle() {
  const quality = useFxSettings((s) => s.quality);
  const setQuality = useFxSettings((s) => s.setQuality);
  const reduced = useFxSettings((s) => s.reducedMotion);
  const setReduced = useFxSettings((s) => s.setReducedMotion);
  const next = FX_QUALITY_ORDER[(FX_QUALITY_ORDER.indexOf(quality) + 1) % FX_QUALITY_ORDER.length];
  return (
    <div style={ROW}>
      <button
        type="button"
        style={{ ...PILL, color: quality === 'performance' ? OFF : ON }}
        title={`${QUALITY_HINT[quality]} — click for ${QUALITY_LABEL[next]}`}
        onClick={() => setQuality(next)}
      >
        Graphics: {QUALITY_LABEL[quality]}
      </button>
      <button
        type="button"
        style={{ ...PILL, color: reduced ? OFF : ON }}
        title={reduced ? 'Reduced motion — no shake, tilt or sweeps' : 'Full motion'}
        onClick={() => setReduced(!reduced)}
      >
        Motion: {reduced ? 'Reduced' : 'Full'}
      </button>
      <CpuSpeedButton />
    </div>
  );
}

/** CPU speed-up: fast-forward arrows cycle the CPU's turn pacing 1×/2×/3×. */
export function CpuSpeedButton() {
  const speed = useCpuSpeed((s) => s.speed);
  const cycle = useCpuSpeed((s) => s.cycle);
  const fast = speed > 1;
  return (
    <button
      type="button"
      style={{ ...PILL, color: fast ? ON : OFF, display: 'flex', alignItems: 'center', gap: 6 }}
      title={`CPU turn speed ${speed}× — click to change`}
      aria-label={`CPU speed ${speed}x`}
      onClick={cycle}
    >
      <svg width="16" height="10" viewBox="0 0 16 10" aria-hidden="true" fill="currentColor">
        <path d="M0 0 L7 5 L0 10 Z M8 0 L15 5 L8 10 Z" />
      </svg>
      CPU {speed}×
    </button>
  );
}

const ON = '#f1d27a';
const OFF = 'rgba(200, 206, 216, 0.75)';

const ROW: CSSProperties = {
  position: 'absolute',
  top: 12,
  left: 12,
  zIndex: 10,
  display: 'flex',
  flexWrap: 'wrap',
  // Wrap before reaching the centered score HUD on narrow windows.
  maxWidth: 'calc(50vw - 170px)',
  gap: 8,
};

const PILL: CSSProperties = {
  padding: '5px 12px',
  borderRadius: 999,
  background: 'rgba(10, 13, 18, 0.72)',
  border: '1px solid rgba(201, 162, 75, 0.4)',
  fontSize: 11,
  fontWeight: 700,
  letterSpacing: 0.8,
  textTransform: 'uppercase',
  cursor: 'pointer',
};