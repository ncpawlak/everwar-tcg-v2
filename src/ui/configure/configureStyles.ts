import type { CSSProperties } from 'react';
import type { RowStatus } from '../../catalog/catalog';

/** Configure-screen look, matching the gold-on-slate pre-game menus. */

export const GOLD = '#ffd66b';
export const MUTED = '#8b95a3';
export const TEXT = '#e8eaed';
export const BORDER = '#2c333d';
export const GOLD_BORDER = '#4a3d18';
export const ERROR = '#ff7a7a';

export const SCREEN_STYLE: CSSProperties = {
  position: 'absolute',
  inset: 0,
  zIndex: 40,
  display: 'flex',
  flexDirection: 'column',
  background: 'linear-gradient(180deg, #151a22 0%, #0d1015 100%)',
  color: TEXT,
  colorScheme: 'dark',
  fontFamily: 'system-ui, -apple-system, Segoe UI, sans-serif',
  fontSize: 13,
};

export const BUTTON_STYLE: CSSProperties = {
  padding: '7px 12px',
  background: 'transparent',
  borderWidth: 1,
  borderStyle: 'solid',
  borderColor: '#3a414c',
  borderRadius: 8,
  color: '#aab4c0',
  fontSize: 13,
  fontWeight: 600,
  cursor: 'pointer',
  fontFamily: 'inherit',
  whiteSpace: 'nowrap',
};

export const PRIMARY_BUTTON_STYLE: CSSProperties = {
  ...BUTTON_STYLE,
  background: 'rgba(255,176,32,0.14)',
  borderColor: '#8a6d22',
  color: GOLD,
  fontWeight: 800,
};

export const SMALL_BUTTON_STYLE: CSSProperties = {
  ...BUTTON_STYLE,
  padding: '3px 8px',
  fontSize: 12,
};

export const INPUT_STYLE: CSSProperties = {
  width: '100%',
  boxSizing: 'border-box',
  padding: '6px 8px',
  background: '#0f1318',
  borderWidth: 1,
  borderStyle: 'solid',
  borderColor: BORDER,
  borderRadius: 6,
  color: TEXT,
  fontSize: 13,
  fontFamily: 'inherit',
};

export const LABEL_STYLE: CSSProperties = {
  display: 'block',
  fontSize: 11,
  fontWeight: 700,
  letterSpacing: 0.5,
  textTransform: 'uppercase',
  color: MUTED,
  marginBottom: 4,
};

export const ERROR_TEXT_STYLE: CSSProperties = { color: ERROR, fontSize: 11, marginTop: 3 };

export const STATUS_LABEL: Record<RowStatus, string> = {
  builtin: 'In game',
  edited: 'Edited · pending',
  custom: 'Custom · not playable',
  removed: 'Removal pending',
};

const STATUS_COLOR: Record<RowStatus, string> = {
  builtin: '#6fcf97',
  edited: '#f2c94c',
  custom: '#56ccf2',
  removed: '#eb5757',
};

export function badgeStyle(status: RowStatus): CSSProperties {
  const c = STATUS_COLOR[status];
  return {
    display: 'inline-block',
    padding: '2px 7px',
    borderRadius: 999,
    border: `1px solid ${c}66`,
    background: `${c}1f`,
    color: c,
    fontSize: 11,
    fontWeight: 700,
    whiteSpace: 'nowrap',
  };
}
