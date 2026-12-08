import type { CSSProperties } from 'react';
import { useFxSettings } from '../fx/fxSettings';

/**
 * Animation polish — FX settings pills (top-left). "Graphics" toggles the HDR
 * bloom post stack; "Motion" toggles reduced motion (no shake, tilt or sweeps).
 */
export function FxQualityToggle() {
  const quality = useFxSettings((s) => s.quality);
  const setQuality = useFxSettings((s) => s.setQuality);
  const reduced = useFxSettings((s) => s.reducedMotion);
  const setReduced = useFxSettings((s) => s.setReducedMotion);
  const high = quality === 'high';
  return (
    <div style={ROW}>
      <button
        type="button"
        style={{ ...PILL, color: high ? ON : OFF }}
        title={high ? 'Bloom on — may lower frame rate' : 'Bloom off — best performance'}
        onClick={() => setQuality(high ? 'standard' : 'high')}
      >
        Graphics: {high ? 'High' : 'Standard'}
      </button>
      <button
        type="button"
        style={{ ...PILL, color: reduced ? OFF : ON }}
        title={reduced ? 'Reduced motion — no shake, tilt or sweeps' : 'Full motion'}
        onClick={() => setReduced(!reduced)}
      >
        Motion: {reduced ? 'Reduced' : 'Full'}
      </button>
    </div>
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