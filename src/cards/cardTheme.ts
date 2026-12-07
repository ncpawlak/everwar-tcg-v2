import type { CardType, Rarity } from '../state/types';

/**
 * Shared card visual theme — used by both the 3D card face (CardView) and the
 * DOM inspection panel so a card looks the same up close and on the board.
 * Hex strings work as CSS colors and as three.js material/Text colors.
 *
 * Art direction: military sci-fi — gunmetal frames, brass trims, tactical HUD.
 */

export const TYPE_ACCENT: Record<CardType, string> = {
  A: '#d9573b', // Hero — signal red-orange
  B: '#3aa6dc', // Ability — tactical blue
  C: '#7fae3e', // Equipment — olive drab
};

export const TYPE_LABEL: Record<CardType, string> = {
  A: 'Hero',
  B: 'Ability',
  C: 'Equipment',
};

export const RARITY_COLOR: Record<Rarity, string> = {
  Common: '#9aa4b0',
  Rare: '#3d9be0',
  Epic: '#a35bd6',
  Legendary: '#e0a92e',
};

/** Gunmetal / brass frame palette for painted card faces, backs and the board. */
export const FRAME = {
  metalHi: '#58616c',
  metal: '#2c323a',
  metalLo: '#14181d',
  plate: '#0f1419',
  plateHi: '#1b222a',
  ink: '#eef2f5',
  inkDim: '#a3afbb',
  inkMute: '#6b7783',
  brass: '#c9a24b',
  brassHi: '#f0d27a',
  brassLo: '#6e5520',
  hazard: '#e8b923',
} as const;

/** Stat badge colors (shared by the 3D face and DOM panels). */
export const STAT_COLOR = {
  hp: '#4cc46a',
  dmg: '#ff6a3d',
  acc: '#4aa8ff',
  armor: '#a99cf0',
} as const;

/** Faction tint for Hero allegiance markings. */
export const ALLEGIANCE_COLOR: Record<string, string> = {
  Coalition: '#5aa9e6',
  Dictate: '#e0533d',
};

/** Condensed, stencil-ish UI font stack (Bahnschrift ships with Windows). */
export const FONT_STACK =
  "Bahnschrift, 'DIN Alternate', 'Roboto Condensed', 'Arial Narrow', 'Segoe UI', system-ui, sans-serif";
