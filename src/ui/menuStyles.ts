import type { CSSProperties } from 'react';

/** Shared look for the pre-game screens (Start menu, deck/difficulty, Configure). */

export const BACKDROP_STYLE: CSSProperties = {
  position: 'absolute',
  inset: 0,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  background: 'rgba(4,6,10,0.78)',
  zIndex: 40,
};

export const PANEL_STYLE: CSSProperties = {
  width: 440,
  maxWidth: '92vw',
  padding: '26px 24px',
  background: 'linear-gradient(180deg, #1a2029 0%, #12161d 100%)',
  border: '1px solid #4a3d18',
  borderRadius: 16,
  boxShadow: '0 18px 60px rgba(0,0,0,0.6)',
  color: '#e8eaed',
  fontFamily: 'system-ui, -apple-system, Segoe UI, sans-serif',
  userSelect: 'none',
};

export const TITLE_STYLE: CSSProperties = {
  textAlign: 'center',
  fontSize: 30,
  fontWeight: 900,
  letterSpacing: 6,
  color: '#ffd66b',
  textShadow: '0 0 18px rgba(255,190,60,0.35)',
};

export const SUB_STYLE: CSSProperties = {
  textAlign: 'center',
  fontSize: 13,
  color: '#8b95a3',
  margin: '6px 0 18px',
};

export const OPTION_STYLE: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'flex-start',
  textAlign: 'left',
  padding: '12px 14px',
  background: 'rgba(255,176,32,0.05)',
  border: '1px solid #4a3d18',
  borderRadius: 10,
  cursor: 'pointer',
  fontFamily: 'inherit',
};

export const MENU_BUTTON_STYLE: CSSProperties = {
  ...OPTION_STYLE,
  alignItems: 'center',
  textAlign: 'center',
  padding: '14px 14px',
  fontSize: 18,
  fontWeight: 800,
  letterSpacing: 2,
  color: '#ffd66b',
};

export const BACK_BUTTON_STYLE: CSSProperties = {
  marginTop: 16,
  padding: '8px 14px',
  background: 'transparent',
  border: '1px solid #3a414c',
  borderRadius: 8,
  color: '#aab4c0',
  fontSize: 13,
  fontWeight: 600,
  cursor: 'pointer',
  fontFamily: 'inherit',
};
