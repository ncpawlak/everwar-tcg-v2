import type { CSSProperties } from 'react';
import { useFxSettings } from '../fx/fxSettings';

/**
 * Animation polish — graphics quality toggle. "High" enables the HDR bloom post
 * stack; "Standard" renders directly for a much higher frame rate.
 */
export function FxQualityToggle() {
  const quality = useFxSettings((s) => s.quality);
  const setQuality = useFxSettings((s) => s.setQuality);
  const high = quality === 'high';
  return (
    <button
      type="button"
      style={{ ...STYLE, color: high ? '#f1d27a' : 'rgba(200, 206, 216, 0.75)' }}
      title={high ? 'Bloom on — may lower frame rate' : 'Bloom off — best performance'}
      onClick={() => setQuality(high ? 'standard' : 'high')}
    >
      Graphics: {high ? 'High' : 'Standard'}
    </button>
  );
}

const STYLE: CSSProperties = {
  position: 'absolute',
  top: 12,
  left: 12,
  zIndex: 10,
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