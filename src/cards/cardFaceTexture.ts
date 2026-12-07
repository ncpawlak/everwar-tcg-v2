import { CanvasTexture, SRGBColorSpace } from 'three';
import type { Card } from '../state/types';
import {
  ALLEGIANCE_COLOR,
  FRAME,
  RARITY_COLOR,
  TYPE_ACCENT,
} from './cardTheme';
import {
  FACE_H,
  FACE_REGIONS,
  FACE_W,
  badgeRects,
  clampLines,
  faceCacheKey,
  rulesBlocks,
  statBadges,
  typeLine,
  wrapText,
  type Rect,
  type StatBadge,
} from './cardLayout';
import {
  brushedMetal,
  chamferPath,
  cornerBrackets,
  createCanvas,
  fitFontSize,
  font,
  hazardStripes,
  polygonPath,
  rgba,
  roundRectPath,
  seededRandom,
  setSpacing,
  starPath,
  type Ctx,
} from './canvasKit';

/**
 * Paints a full card face (military sci-fi frame) onto a 2D canvas and wraps it
 * in a cached three.js texture. One texture per card definition replaces the
 * old stack of ~15 text meshes + plates per card.
 *
 * Layout regions come from cardLayout (pure + tested); this file only draws.
 */

/** Card body corner radius in design px (matches CARD_BODY_GEOMETRY's 0.025). */
const CORNER_R = 21;
/** Texture resolution for 3D cards (design space is scaled down to this). */
export const FACE_TEX_W = 384;

// ---------------------------------------------------------------- emblems

/** NATO-style unit symbol: Coalition = rectangle (friendly), Dictate = diamond
 *  (hostile); the inner glyph encodes the Hero role. */
function heroEmblem(ctx: Ctx, card: Card, cx: number, cy: number, accent: string): void {
  const ally = ALLEGIANCE_COLOR[card.allegiance ?? ''] ?? accent;
  const diamond = card.allegiance === 'Dictate';
  const fw = 176;
  const fh = 118;
  const framePath = () => {
    if (diamond) {
      const r = 92;
      ctx.beginPath();
      ctx.moveTo(cx, cy - r);
      ctx.lineTo(cx + r, cy);
      ctx.lineTo(cx, cy + r);
      ctx.lineTo(cx - r, cy);
      ctx.closePath();
    } else {
      ctx.beginPath();
      ctx.rect(cx - fw / 2, cy - fh / 2, fw, fh);
    }
  };
  ctx.save();
  framePath();
  ctx.fillStyle = rgba(ally, 0.18);
  ctx.fill();
  ctx.clip();
  ctx.strokeStyle = ally;
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  const L = diamond ? 92 : fw / 2;
  const T = diamond ? 92 : fh / 2;
  const role = (card.subType ?? '').toLowerCase();
  ctx.beginPath();
  if (role === 'infantry') {
    ctx.moveTo(cx - L, cy - T);
    ctx.lineTo(cx + L, cy + T);
    ctx.moveTo(cx + L, cy - T);
    ctx.lineTo(cx - L, cy + T);
  } else if (role === 'recon') {
    ctx.moveTo(cx - L, cy + T);
    ctx.lineTo(cx + L, cy - T);
  } else if (role === 'heavy') {
    ctx.ellipse(cx, cy, 52, 26, 0, 0, Math.PI * 2);
  } else if (role === 'engineer') {
    ctx.moveTo(cx - 40, cy + 20);
    ctx.lineTo(cx - 40, cy - 14);
    ctx.lineTo(cx + 40, cy - 14);
    ctx.lineTo(cx + 40, cy + 20);
    ctx.moveTo(cx, cy - 14);
    ctx.lineTo(cx, cy + 20);
  } else if (role === 'medic') {
    ctx.moveTo(cx, cy - 36);
    ctx.lineTo(cx, cy + 36);
    ctx.moveTo(cx - 36, cy);
    ctx.lineTo(cx + 36, cy);
  } else {
    ctx.arc(cx, cy, 24, 0, Math.PI * 2);
  }
  ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.shadowColor = ally;
  ctx.shadowBlur = 16;
  framePath();
  ctx.strokeStyle = ally;
  ctx.lineWidth = 6;
  ctx.stroke();
  ctx.restore();

  // Echelon marker above the frame: one tick per level (NATO size indicator).
  const level = card.level ?? 0;
  const top = diamond ? cy - 92 - 18 : cy - fh / 2 - 18;
  ctx.fillStyle = ally;
  if (card.commander) {
    starPath(ctx, cx, top - 6, 18);
    ctx.fill();
  } else {
    for (let i = 0; i < level; i++) {
      const x = cx + (i - (level - 1) / 2) * 16;
      ctx.fillRect(x - 3, top - 14, 6, 20);
    }
  }
}

function abilityEmblem(ctx: Ctx, card: Card, cx: number, cy: number, accent: string): void {
  ctx.save();
  ctx.shadowColor = accent;
  ctx.shadowBlur = 20;
  polygonPath(ctx, cx, cy, 92, 6, Math.PI / 6);
  ctx.fillStyle = rgba(accent, 0.14);
  ctx.fill();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 6;
  ctx.stroke();
  ctx.fillStyle = accent;
  ctx.strokeStyle = accent;
  ctx.lineCap = 'round';
  const timing = card.continuous ? 'cont' : (card.timing ?? '').toLowerCase();
  if (timing.startsWith('battle')) {
    // Reticle.
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(cx, cy, 46, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]] as const) {
      ctx.moveTo(cx + dx * 26, cy + dy * 26);
      ctx.lineTo(cx + dx * 66, cy + dy * 66);
    }
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, 8, 0, Math.PI * 2);
    ctx.fill();
  } else if (timing.startsWith('cont')) {
    // Looping arrows.
    ctx.lineWidth = 9;
    for (const start of [0, Math.PI]) {
      ctx.beginPath();
      ctx.arc(cx, cy, 44, start + 0.35, start + Math.PI - 0.15);
      ctx.stroke();
      const a = start + Math.PI - 0.15;
      const hx = cx + Math.cos(a) * 44;
      const hy = cy + Math.sin(a) * 44;
      ctx.beginPath();
      ctx.moveTo(hx + Math.cos(a - 0.9) * 22, hy + Math.sin(a - 0.9) * 22);
      ctx.lineTo(hx, hy);
      ctx.lineTo(hx + Math.cos(a + Math.PI / 2 + 0.4) * 22, hy + Math.sin(a + Math.PI / 2 + 0.4) * 22);
      ctx.stroke();
    }
  } else {
    // Lightning bolt (Main phase).
    ctx.beginPath();
    ctx.moveTo(cx + 12, cy - 62);
    ctx.lineTo(cx - 30, cy + 8);
    ctx.lineTo(cx - 2, cy + 8);
    ctx.lineTo(cx - 14, cy + 62);
    ctx.lineTo(cx + 32, cy - 10);
    ctx.lineTo(cx + 4, cy - 10);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function equipmentEmblem(ctx: Ctx, card: Card, cx: number, cy: number, accent: string): void {
  ctx.save();
  ctx.shadowColor = accent;
  ctx.shadowBlur = 18;
  ctx.strokeStyle = accent;
  ctx.fillStyle = rgba(accent, 0.18);
  ctx.lineWidth = 6;
  ctx.lineJoin = 'round';
  const sub = (card.subType ?? '').toLowerCase();
  if (sub === 'weapon') {
    // Three rifle rounds.
    for (let i = -1; i <= 1; i++) {
      const x = cx + i * 46;
      ctx.beginPath();
      ctx.moveTo(x - 14, cy + 60);
      ctx.lineTo(x - 14, cy - 18);
      ctx.quadraticCurveTo(x - 14, cy - 60, x, cy - 74);
      ctx.quadraticCurveTo(x + 14, cy - 60, x + 14, cy - 18);
      ctx.lineTo(x + 14, cy + 60);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x - 14, cy - 14);
      ctx.lineTo(x + 14, cy - 14);
      ctx.moveTo(x - 17, cy + 48);
      ctx.lineTo(x + 17, cy + 48);
      ctx.stroke();
    }
  } else if (sub === 'armor') {
    ctx.beginPath();
    ctx.moveTo(cx, cy - 78);
    ctx.lineTo(cx + 66, cy - 52);
    ctx.lineTo(cx + 60, cy + 10);
    ctx.quadraticCurveTo(cx + 46, cy + 58, cx, cy + 82);
    ctx.quadraticCurveTo(cx - 46, cy + 58, cx - 60, cy + 10);
    ctx.lineTo(cx - 66, cy - 52);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx, cy - 56);
    ctx.lineTo(cx, cy + 60);
    ctx.moveTo(cx - 44, cy - 12);
    ctx.lineTo(cx + 44, cy - 12);
    ctx.stroke();
  } else {
    // Supply crate.
    const s = 120;
    ctx.beginPath();
    ctx.rect(cx - s / 2, cy - s / 2 + 6, s, s - 12);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - s / 2, cy - s / 2 + 6);
    ctx.lineTo(cx + s / 2, cy + s / 2 - 6);
    ctx.moveTo(cx + s / 2, cy - s / 2 + 6);
    ctx.lineTo(cx - s / 2, cy + s / 2 - 6);
    ctx.moveTo(cx - s / 2 - 8, cy - s / 2 + 6);
    ctx.lineTo(cx + s / 2 + 8, cy - s / 2 + 6);
    ctx.moveTo(cx - s / 2 - 8, cy + s / 2 - 6);
    ctx.lineTo(cx + s / 2 + 8, cy + s / 2 - 6);
    ctx.stroke();
  }
  ctx.restore();
}

// ---------------------------------------------------------------- stat icons

function statIcon(ctx: Ctx, key: StatBadge['key'], x: number, y: number, s: number, color: string): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.beginPath();
  if (key === 'hp') {
    const t = s * 0.22;
    ctx.rect(x - t, y - s / 2, t * 2, s);
    ctx.rect(x - s / 2, y - t, s, t * 2);
    ctx.fill();
  } else if (key === 'dmg') {
    ctx.moveTo(x - s * 0.18, y + s / 2);
    ctx.lineTo(x - s * 0.18, y - s * 0.1);
    ctx.quadraticCurveTo(x - s * 0.18, y - s * 0.4, x, y - s / 2);
    ctx.quadraticCurveTo(x + s * 0.18, y - s * 0.4, x + s * 0.18, y - s * 0.1);
    ctx.lineTo(x + s * 0.18, y + s / 2);
    ctx.closePath();
    ctx.fill();
  } else if (key === 'acc') {
    ctx.arc(x, y, s * 0.36, 0, Math.PI * 2);
    ctx.moveTo(x, y - s / 2);
    ctx.lineTo(x, y + s / 2);
    ctx.moveTo(x - s / 2, y);
    ctx.lineTo(x + s / 2, y);
    ctx.stroke();
  } else {
    ctx.moveTo(x, y - s / 2);
    ctx.lineTo(x + s * 0.42, y - s * 0.32);
    ctx.lineTo(x + s * 0.36, y + s * 0.12);
    ctx.quadraticCurveTo(x + s * 0.24, y + s * 0.4, x, y + s / 2);
    ctx.quadraticCurveTo(x - s * 0.24, y + s * 0.4, x - s * 0.36, y + s * 0.12);
    ctx.lineTo(x - s * 0.42, y - s * 0.32);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

// ---------------------------------------------------------------- sections

function plate(ctx: Ctx, r: Rect, c: number, top: string, bottom: string): void {
  const g = ctx.createLinearGradient(0, r.y, 0, r.y + r.h);
  g.addColorStop(0, top);
  g.addColorStop(1, bottom);
  chamferPath(ctx, r.x, r.y, r.w, r.h, c);
  ctx.fillStyle = g;
  ctx.fill();
}

function paintFrame(ctx: Ctx, card: Card, accent: string): void {
  const rand = seededRandom(card.name);
  roundRectPath(ctx, 0, 0, FACE_W, FACE_H, CORNER_R);
  ctx.clip();
  const g = ctx.createLinearGradient(0, 0, FACE_W, FACE_H);
  g.addColorStop(0, FRAME.metalHi);
  g.addColorStop(0.45, FRAME.metal);
  g.addColorStop(1, FRAME.metalLo);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, FACE_W, FACE_H);
  brushedMetal(ctx, FACE_W, FACE_H, rand, 0.05);

  // Bevel highlight along the outer edge.
  roundRectPath(ctx, 2, 2, FACE_W - 4, FACE_H - 4, CORNER_R - 2);
  const bevel = ctx.createLinearGradient(0, 0, FACE_W, FACE_H);
  bevel.addColorStop(0, 'rgba(255,255,255,0.35)');
  bevel.addColorStop(0.5, 'rgba(255,255,255,0.05)');
  bevel.addColorStop(1, 'rgba(0,0,0,0.5)');
  ctx.strokeStyle = bevel;
  ctx.lineWidth = 3;
  ctx.stroke();

  // Rarity trim (inner chamfered border).
  const rarity = RARITY_COLOR[card.rarity];
  ctx.save();
  if (card.rarity === 'Legendary' || card.rarity === 'Epic') {
    ctx.shadowColor = rarity;
    ctx.shadowBlur = card.rarity === 'Legendary' ? 14 : 8;
  }
  chamferPath(ctx, 12, 12, FACE_W - 24, FACE_H - 24, 16);
  ctx.strokeStyle = card.rarity === 'Legendary' ? FRAME.brassHi : rarity;
  ctx.lineWidth = card.rarity === 'Common' ? 2 : 3;
  ctx.stroke();
  ctx.restore();

  // Rivets in the four frame corners.
  for (const [rx, ry] of [[22, 22], [FACE_W - 22, 22], [22, FACE_H - 22], [FACE_W - 22, FACE_H - 22]]) {
    ctx.beginPath();
    ctx.arc(rx, ry, 4, 0, Math.PI * 2);
    ctx.fillStyle = FRAME.metalLo;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(rx - 1, ry - 1, 2, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fill();
  }

  // Accent side rails.
  ctx.fillStyle = rgba(accent, 0.85);
  ctx.fillRect(4, 140, 4, 200);
  ctx.fillRect(FACE_W - 8, 140, 4, 200);
}

function paintBanner(ctx: Ctx, card: Card, accent: string): void {
  const r = FACE_REGIONS.banner;
  plate(ctx, r, 14, FRAME.plateHi, FRAME.plate);
  const sweep = ctx.createLinearGradient(r.x, 0, r.x + r.w, 0);
  sweep.addColorStop(0, rgba(accent, 0.75));
  sweep.addColorStop(0.55, rgba(accent, 0.18));
  sweep.addColorStop(1, rgba(accent, 0));
  chamferPath(ctx, r.x, r.y, r.w, r.h, 14);
  ctx.fillStyle = sweep;
  ctx.fill();
  ctx.fillStyle = accent;
  ctx.fillRect(r.x + 14, r.y + r.h - 3, r.w - 28, 3);

  // Cost gem — brass hexagon.
  const gx = r.x + 38;
  const gy = r.y + r.h / 2;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.6)';
  ctx.shadowBlur = 8;
  polygonPath(ctx, gx, gy, 36, 6, Math.PI / 6);
  const brass = ctx.createLinearGradient(gx, gy - 36, gx, gy + 36);
  brass.addColorStop(0, FRAME.brassHi);
  brass.addColorStop(0.5, FRAME.brass);
  brass.addColorStop(1, FRAME.brassLo);
  ctx.fillStyle = brass;
  ctx.fill();
  ctx.restore();
  polygonPath(ctx, gx, gy, 27, 6, Math.PI / 6);
  ctx.fillStyle = FRAME.plate;
  ctx.fill();
  ctx.fillStyle = FRAME.brassHi;
  ctx.font = font(800, 36);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(card.cost), gx, gy + 2);

  // Name.
  const name = card.name.toUpperCase();
  const left = gx + 46;
  const maxW = r.x + r.w - 18 - left;
  setSpacing(ctx, 1);
  const size = fitFontSize(ctx, name, 700, 38, 18, maxW);
  ctx.font = font(700, size);
  ctx.textAlign = 'left';
  ctx.fillStyle = FRAME.ink;
  ctx.shadowColor = 'rgba(0,0,0,0.7)';
  ctx.shadowBlur = 4;
  ctx.fillText(name, left, gy + 2);
  ctx.shadowBlur = 0;
  setSpacing(ctx, 0);
}

function paintArt(ctx: Ctx, card: Card, accent: string, armorBars: number): void {
  const r = FACE_REGIONS.art;
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2 + 6;
  ctx.save();
  chamferPath(ctx, r.x, r.y, r.w, r.h, 18);
  ctx.clip();
  const bg = ctx.createRadialGradient(cx, cy, 10, cx, cy, r.w * 0.7);
  bg.addColorStop(0, rgba(accent, 0.38));
  bg.addColorStop(0.55, '#10161c');
  bg.addColorStop(1, '#070a0d');
  ctx.fillStyle = bg;
  ctx.fillRect(r.x, r.y, r.w, r.h);

  // Tactical grid + radar rings + scanlines.
  ctx.strokeStyle = rgba(accent, 0.1);
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = r.x + 10; x < r.x + r.w; x += 24) {
    ctx.moveTo(x, r.y);
    ctx.lineTo(x, r.y + r.h);
  }
  for (let y = r.y + 10; y < r.y + r.h; y += 24) {
    ctx.moveTo(r.x, y);
    ctx.lineTo(r.x + r.w, y);
  }
  ctx.stroke();
  ctx.strokeStyle = rgba(accent, 0.22);
  ctx.lineWidth = 1.5;
  for (const rad of [70, 112, 160]) {
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  for (let y = r.y; y < r.y + r.h; y += 4) ctx.fillRect(r.x, y, r.w, 1);

  if (card.type === 'A') heroEmblem(ctx, card, cx, cy, accent);
  else if (card.type === 'B') abilityEmblem(ctx, card, cx, cy, accent);
  else equipmentEmblem(ctx, card, cx, cy, accent);

  // Commander hazard band.
  if (card.commander) {
    hazardStripes(ctx, r.x, r.y + r.h - 30, r.w, 30, FRAME.hazard, 14);
    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    ctx.fillRect(cx - 104, r.y + r.h - 28, 208, 26);
    ctx.fillStyle = FRAME.hazard;
    ctx.font = font(800, 20);
    setSpacing(ctx, 4);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('COMMANDER', cx + 2, r.y + r.h - 14);
    setSpacing(ctx, 0);
  }
  ctx.restore();

  // HUD furniture over the window.
  ctx.strokeStyle = rgba(accent, 0.55);
  ctx.lineWidth = 2;
  chamferPath(ctx, r.x, r.y, r.w, r.h, 18);
  ctx.stroke();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 4;
  cornerBrackets(ctx, r.x + 10, r.y + 10, r.w - 20, r.h - 20, 26);

  ctx.textBaseline = 'top';
  ctx.font = font(700, 18);
  setSpacing(ctx, 3);
  if (card.type === 'A' && card.allegiance) {
    ctx.textAlign = 'left';
    ctx.fillStyle = ALLEGIANCE_COLOR[card.allegiance] ?? FRAME.inkDim;
    ctx.fillText(card.allegiance.toUpperCase(), r.x + 24, r.y + 22);
  }
  // Top-right: Hero level as rank chevrons; B timing; C weapon class.
  if (card.type === 'A' && card.level) {
    ctx.fillStyle = FRAME.brassHi;
    ctx.textAlign = 'right';
    ctx.fillText(`LV ${card.level}`, r.x + r.w - 24, r.y + 22);
    ctx.strokeStyle = FRAME.brass;
    ctx.lineWidth = 5;
    ctx.lineJoin = 'miter';
    for (let i = 0; i < card.level; i++) {
      const y = r.y + 50 + i * 11;
      const x = r.x + r.w - 46;
      ctx.beginPath();
      ctx.moveTo(x - 16, y + 8);
      ctx.lineTo(x, y);
      ctx.lineTo(x + 16, y + 8);
      ctx.stroke();
    }
  } else if (card.type === 'C' && card.weaponClass) {
    ctx.fillStyle = FRAME.inkDim;
    ctx.textAlign = 'right';
    ctx.fillText(card.weaponClass.toUpperCase(), r.x + r.w - 24, r.y + 22);
  }
  if (card.unique) {
    ctx.fillStyle = FRAME.brassHi;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText('◆ UNIQUE', r.x + 24, r.y + r.h - (card.commander ? 38 : 16));
  }
  setSpacing(ctx, 0);

  // Live armor bars as segmented cells, bottom-right.
  if (armorBars > 0) {
    const cellW = 22;
    const right = r.x + r.w - 24;
    const y = r.y + r.h - (card.commander ? 62 : 40);
    for (let i = 0; i < armorBars; i++) {
      const x = right - (i + 1) * (cellW + 6);
      ctx.fillStyle = '#a99cf0';
      ctx.fillRect(x, y, cellW, 16);
      ctx.strokeStyle = 'rgba(0,0,0,0.6)';
      ctx.lineWidth = 2;
      ctx.strokeRect(x, y, cellW, 16);
    }
    ctx.fillStyle = '#a99cf0';
    ctx.font = font(700, 14);
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText('BARS', right, y - 4);
  }
}

function paintTypeLine(ctx: Ctx, card: Card, accent: string): void {
  const r = FACE_REGIONS.typeLine;
  plate(ctx, r, 8, '#0b0f13', '#151b22');
  ctx.fillStyle = accent;
  ctx.fillRect(r.x + 8, r.y + 8, 6, r.h - 16);
  const rarity = RARITY_COLOR[card.rarity];
  ctx.textBaseline = 'middle';
  ctx.font = font(700, 16);
  setSpacing(ctx, 2);
  const rarityText = card.rarity.toUpperCase();
  ctx.textAlign = 'right';
  ctx.fillStyle = rarity;
  const rw = ctx.measureText(rarityText).width;
  ctx.fillText(rarityText, r.x + r.w - 16, r.y + r.h / 2 + 1);
  // Rarity diamond.
  const dx = r.x + r.w - 30 - rw;
  ctx.save();
  ctx.translate(dx, r.y + r.h / 2);
  ctx.rotate(Math.PI / 4);
  ctx.fillRect(-6, -6, 12, 12);
  ctx.restore();

  const text = typeLine(card);
  const maxW = dx - 16 - (r.x + 24);
  setSpacing(ctx, 2);
  const size = fitFontSize(ctx, text, 700, 21, 13, maxW);
  ctx.font = font(700, size);
  ctx.textAlign = 'left';
  ctx.fillStyle = FRAME.ink;
  ctx.fillText(text, r.x + 24, r.y + r.h / 2 + 1);
  setSpacing(ctx, 0);
}

interface RulesLine {
  text: string;
  bold: boolean;
}

function paintRules(ctx: Ctx, card: Card, accent: string): void {
  const r = FACE_REGIONS.rules;
  plate(ctx, r, 12, '#1a2027', '#11161c');
  ctx.fillStyle = 'rgba(255,255,255,0.018)';
  for (let y = r.y; y < r.y + r.h; y += 3) ctx.fillRect(r.x, y, r.w, 1);
  ctx.strokeStyle = rgba(accent, 0.35);
  ctx.lineWidth = 1.5;
  chamferPath(ctx, r.x, r.y, r.w, r.h, 12);
  ctx.stroke();

  const blocks = rulesBlocks(card);
  const padX = 18;
  const maxW = r.w - padX * 2;
  const lineH = 26;
  const size = 22;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';

  if (blocks.length === 0) {
    ctx.font = font(600, 18, 'italic');
    ctx.fillStyle = FRAME.inkMute;
    ctx.textAlign = 'center';
    setSpacing(ctx, 3);
    ctx.fillText('— STANDARD ISSUE —', r.x + r.w / 2, r.y + r.h / 2 - 9);
    setSpacing(ctx, 0);
    return;
  }

  const measureBold = (s: string) => {
    ctx.font = font(700, size);
    return ctx.measureText(s).width;
  };
  const measureBody = (s: string) => {
    ctx.font = font(400, size);
    return ctx.measureText(s).width;
  };
  const lines: RulesLine[] = [];
  const gaps: number[] = []; // indices where a new block starts (extra spacing)
  blocks.forEach((b, i) => {
    if (i > 0) gaps.push(lines.length);
    // Title runs inline: "Title: body…" — wrap as bold title line(s) then body.
    if (b.title) {
      for (const t of wrapText(`${b.title.toUpperCase()}`, maxW, measureBold)) lines.push({ text: t, bold: true });
    }
    for (const t of wrapText(b.body, maxW, measureBody)) lines.push({ text: t, bold: false });
  });
  const maxLines = Math.floor((r.h - 20 - gaps.length * 6) / lineH);
  let shown = lines;
  if (lines.length > maxLines) {
    shown = lines.slice(0, maxLines);
    const last = shown[maxLines - 1];
    const fit = clampLines([last.text, '…'], 1, maxW, last.bold ? measureBold : measureBody);
    shown[maxLines - 1] = { ...last, text: fit[0] };
  }
  let y = r.y + 12;
  shown.forEach((l, i) => {
    if (gaps.includes(i)) y += 6;
    ctx.font = font(l.bold ? 700 : 400, size);
    ctx.fillStyle = l.bold ? (card.type === 'A' ? FRAME.brassHi : accent) : '#d3dae1';
    ctx.fillText(l.text, r.x + padX, y);
    y += lineH;
  });
}

function paintFooter(ctx: Ctx, card: Card, accent: string): void {
  const r = FACE_REGIONS.footer;
  const badges = statBadges(card);
  if (badges.length > 0) {
    const rects = badgeRects(r, badges.length, 8);
    badges.forEach((b, i) => {
      const br = rects[i];
      plate(ctx, br, 10, '#1c232b', '#0c1014');
      ctx.fillStyle = b.color;
      ctx.fillRect(br.x + 10, br.y, br.w - 20, 4);
      ctx.strokeStyle = rgba(b.color, 0.45);
      ctx.lineWidth = 1.5;
      chamferPath(ctx, br.x, br.y, br.w, br.h, 10);
      ctx.stroke();
      // Label row with icon.
      ctx.font = font(700, 17);
      setSpacing(ctx, 2);
      const lw = ctx.measureText(b.label).width;
      const rowW = lw + 26;
      const lx = br.x + (br.w - rowW) / 2;
      statIcon(ctx, b.key, lx + 8, br.y + 22, 16, b.color);
      ctx.fillStyle = b.color;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(b.label, lx + 22, br.y + 23);
      setSpacing(ctx, 0);
      // Value.
      const vs = fitFontSize(ctx, b.value, 800, 42, 22, br.w - 12);
      ctx.font = font(800, vs);
      ctx.fillStyle = FRAME.ink;
      ctx.textAlign = 'center';
      ctx.fillText(b.value, br.x + br.w / 2, br.y + 58);
    });
    return;
  }
  // No stats: a single wide plate (Ability timing, or a Loadout's label).
  plate(ctx, r, 12, '#1c232b', '#0c1014');
  ctx.strokeStyle = rgba(accent, 0.6);
  ctx.lineWidth = 2;
  chamferPath(ctx, r.x, r.y, r.w, r.h, 12);
  ctx.stroke();
  let text: string;
  if (card.type === 'B') {
    text = card.continuous ? 'CONTINUOUS' : `${(card.timing ?? 'Main').toUpperCase()} PHASE`;
  } else {
    text = (card.subType ?? 'Equipment').toUpperCase();
  }
  if (card.continuous) hazardStripes(ctx, r.x + 14, r.y + r.h - 12, r.w - 28, 6, accent, 8);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  setSpacing(ctx, 5);
  const size = fitFontSize(ctx, text, 800, 34, 18, r.w - 40);
  ctx.font = font(800, size);
  ctx.fillStyle = accent;
  ctx.shadowColor = accent;
  ctx.shadowBlur = 10;
  ctx.fillText(text, r.x + r.w / 2, r.y + r.h / 2 - (card.continuous ? 4 : 0));
  ctx.shadowBlur = 0;
  setSpacing(ctx, 0);
}

/** Paint a full face into `ctx` in the 512×744 design space. */
export function paintCardFace(ctx: Ctx, card: Card, armorBars: number): void {
  const accent = TYPE_ACCENT[card.type];
  ctx.save();
  paintFrame(ctx, card, accent);
  paintBanner(ctx, card, accent);
  paintArt(ctx, card, accent, armorBars);
  paintTypeLine(ctx, card, accent);
  paintRules(ctx, card, accent);
  paintFooter(ctx, card, accent);
  // Soft top gloss.
  const gloss = ctx.createLinearGradient(0, 0, FACE_W * 0.6, FACE_H * 0.6);
  gloss.addColorStop(0, 'rgba(255,255,255,0.08)');
  gloss.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gloss;
  ctx.fillRect(0, 0, FACE_W, FACE_H);
  ctx.restore();
}

/** Render a face to a new canvas `width` px wide (height keeps the card ratio). */
export function renderCardFaceCanvas(card: Card, armorBars: number, width: number): HTMLCanvasElement | null {
  const scale = width / FACE_W;
  const made = createCanvas(Math.round(FACE_W * scale), Math.round(FACE_H * scale));
  if (!made) return null;
  made.ctx.scale(scale, scale);
  paintCardFace(made.ctx, card, armorBars);
  return made.canvas;
}

const textureCache = new Map<string, CanvasTexture | null>();

/** Cached face texture for a card (null when no 2D canvas is available). */
export function getCardFaceTexture(card: Card, armorBars: number): CanvasTexture | null {
  const key = faceCacheKey(card, armorBars);
  if (textureCache.has(key)) return textureCache.get(key) ?? null;
  const canvas = renderCardFaceCanvas(card, armorBars, FACE_TEX_W);
  let tex: CanvasTexture | null = null;
  if (canvas) {
    tex = new CanvasTexture(canvas);
    tex.colorSpace = SRGBColorSpace;
    tex.anisotropy = 8;
  }
  textureCache.set(key, tex);
  return tex;
}

const urlCache = new Map<string, string | null>();

/** Cached PNG data URL of a card face for DOM panels (higher resolution). */
export function cardFaceDataUrl(card: Card, armorBars = card.armorBars ?? 0): string | null {
  const key = faceCacheKey(card, armorBars);
  if (urlCache.has(key)) return urlCache.get(key) ?? null;
  const canvas = renderCardFaceCanvas(card, armorBars, FACE_W);
  let url: string | null = null;
  try {
    url = canvas ? canvas.toDataURL('image/png') : null;
  } catch {
    url = null;
  }
  urlCache.set(key, url);
  return url;
}
