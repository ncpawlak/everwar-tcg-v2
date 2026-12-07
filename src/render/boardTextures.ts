import { CanvasTexture, SRGBColorSpace } from 'three';
import { FRAME } from '../cards/cardTheme';
import {
  chamferPath,
  cornerBrackets,
  createCanvas,
  font,
  hexGrid,
  rgba,
  setSpacing,
  type Ctx,
} from '../cards/canvasKit';

/**
 * Painted board furniture: the tactical playmat and the slot "deployment pads".
 * Textures are built lazily once and shared; all return null when no 2D canvas
 * is available so callers can fall back to plain materials.
 */

export type SlotVariant = 'player' | 'highlight' | 'opponent';

const SLOT_STYLE: Record<SlotVariant, { line: string; fill: string; text: string }> = {
  player: { line: '#4fb3a3', fill: 'rgba(16,40,38,0.55)', text: '#6fa79c' },
  highlight: { line: '#ffcf3f', fill: 'rgba(90,70,14,0.7)', text: '#ffe38a' },
  opponent: { line: '#c4586a', fill: 'rgba(48,16,24,0.55)', text: '#b07a86' },
};

const SLOT_SUBTITLE: Record<string, string> = {
  A: 'HERO',
  B: 'ABILITY',
  C: 'EQUIP',
  GRAVE: 'FALLEN',
  REPLEN: 'RESERVE',
};

const SLOT_W = 256;
const SLOT_H = 372;

function paintSlot(ctx: Ctx, label: string, variant: SlotVariant): void {
  const s = SLOT_STYLE[variant];
  const pad = 10;
  chamferPath(ctx, pad, pad, SLOT_W - pad * 2, SLOT_H - pad * 2, 24);
  ctx.fillStyle = s.fill;
  ctx.fill();
  ctx.setLineDash(variant === 'highlight' ? [] : [14, 8]);
  ctx.strokeStyle = rgba(s.line, variant === 'highlight' ? 1 : 0.7);
  ctx.lineWidth = variant === 'highlight' ? 6 : 3;
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.strokeStyle = s.line;
  ctx.lineWidth = 5;
  cornerBrackets(ctx, pad + 14, pad + 14, SLOT_W - pad * 2 - 28, SLOT_H - pad * 2 - 28, 30);

  // Centre crosshair ticks.
  ctx.strokeStyle = rgba(s.line, 0.35);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(SLOT_W / 2, 60);
  ctx.lineTo(SLOT_W / 2, 90);
  ctx.moveTo(SLOT_W / 2, SLOT_H - 60);
  ctx.lineTo(SLOT_W / 2, SLOT_H - 90);
  ctx.stroke();

  const big = label.length <= 1;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = s.text;
  ctx.font = font(800, big ? 120 : 46);
  setSpacing(ctx, big ? 0 : 4);
  ctx.fillText(label, SLOT_W / 2 + (big ? 0 : 2), SLOT_H / 2 - (big ? 14 : 4));
  const sub = SLOT_SUBTITLE[label];
  if (sub && big) {
    ctx.font = font(700, 26);
    setSpacing(ctx, 6);
    ctx.fillStyle = rgba(s.text, 0.8);
    ctx.fillText(sub, SLOT_W / 2 + 3, SLOT_H / 2 + 66);
  }
  setSpacing(ctx, 0);
}

const slotCache = new Map<string, CanvasTexture | null>();

/** Cached slot pad texture for a label ("A"/"B"/"C"/"GRAVE"/"REPLEN"). */
export function getSlotTexture(label: string, variant: SlotVariant): CanvasTexture | null {
  const key = `${label}|${variant}`;
  if (slotCache.has(key)) return slotCache.get(key) ?? null;
  const made = createCanvas(SLOT_W, SLOT_H);
  let tex: CanvasTexture | null = null;
  if (made) {
    paintSlot(made.ctx, label, variant);
    tex = new CanvasTexture(made.canvas);
    tex.colorSpace = SRGBColorSpace;
    tex.anisotropy = 8;
  }
  slotCache.set(key, tex);
  return tex;
}

/** Playmat world size (x by z) — keep in sync with BoardView. */
export const PLAYMAT_SIZE: [number, number] = [11.5, 10.2];
const MAT_W = 1840;
const MAT_H = Math.round((MAT_W * PLAYMAT_SIZE[1]) / PLAYMAT_SIZE[0]);

function paintPlaymat(ctx: Ctx): void {
  const W = MAT_W;
  const H = MAT_H;
  // Base: dark gunmetal with a cool centre.
  const base = ctx.createRadialGradient(W / 2, H / 2, 60, W / 2, H / 2, W * 0.7);
  base.addColorStop(0, '#34404c');
  base.addColorStop(0.6, '#232c35');
  base.addColorStop(1, '#10151a');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, W, H);

  // Faction halves: texture top is the far (opponent) side.
  const tint = ctx.createLinearGradient(0, 0, 0, H);
  tint.addColorStop(0, 'rgba(196,72,90,0.13)');
  tint.addColorStop(0.47, 'rgba(196,72,90,0.02)');
  tint.addColorStop(0.53, 'rgba(60,180,165,0.02)');
  tint.addColorStop(1, 'rgba(60,180,165,0.14)');
  ctx.fillStyle = tint;
  ctx.fillRect(0, 0, W, H);

  hexGrid(ctx, 0, 0, W, H, 34, 'rgba(150,185,210,0.09)', 2);

  // Fine survey grid.
  ctx.strokeStyle = 'rgba(140,175,200,0.035)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 0; x < W; x += 40) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
  }
  for (let y = 0; y < H; y += 40) {
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
  }
  ctx.stroke();

  // No-man's-land: centre line with hazard ticks and a hex emblem.
  const cy = H / 2;
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fillRect(0, cy - 22, W, 44);
  ctx.strokeStyle = rgba(FRAME.hazard, 0.55);
  ctx.lineWidth = 3;
  ctx.setLineDash([36, 22]);
  ctx.beginPath();
  ctx.moveTo(0, cy);
  ctx.lineTo(W, cy);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.strokeStyle = 'rgba(160,180,200,0.18)';
  ctx.lineWidth = 2;
  for (const y of [cy - 22, cy + 22]) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = font(800, 30);
  setSpacing(ctx, 18);
  ctx.fillStyle = 'rgba(120,200,190,0.16)';
  ctx.fillText('ALLIED FRONT', W / 2, cy + 70);
  ctx.save();
  ctx.translate(W / 2, cy - 70);
  ctx.rotate(Math.PI);
  ctx.fillStyle = 'rgba(220,110,120,0.16)';
  ctx.fillText('HOSTILE FRONT', 0, 0);
  ctx.restore();
  setSpacing(ctx, 0);

  // Vignette.
  const vig = ctx.createRadialGradient(W / 2, H / 2, W * 0.3, W / 2, H / 2, W * 0.75);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(0,0,0,0.55)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, W, H);

  // Brass border inset.
  ctx.strokeStyle = rgba(FRAME.brass, 0.35);
  ctx.lineWidth = 6;
  chamferPath(ctx, 24, 24, W - 48, H - 48, 60);
  ctx.stroke();
}

let matTex: CanvasTexture | null | undefined;

export function getPlaymatTexture(): CanvasTexture | null {
  if (matTex !== undefined) return matTex;
  const made = createCanvas(MAT_W, MAT_H);
  if (!made) {
    matTex = null;
    return null;
  }
  paintPlaymat(made.ctx);
  matTex = new CanvasTexture(made.canvas);
  matTex.colorSpace = SRGBColorSpace;
  matTex.anisotropy = 8;
  return matTex;
}
