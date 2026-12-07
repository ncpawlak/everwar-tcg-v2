import { FONT_STACK } from './cardTheme';

/**
 * Low-level 2D canvas drawing helpers shared by the card face, card back, slot
 * and playmat painters. Browser-only: callers must handle `createCanvas`
 * returning null (jsdom / SSR) by skipping the painted texture.
 */

export type Ctx = CanvasRenderingContext2D;

export function createCanvas(w: number, h: number): { canvas: HTMLCanvasElement; ctx: Ctx } | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  let ctx: Ctx | null = null;
  try {
    ctx = canvas.getContext('2d');
  } catch {
    ctx = null;
  }
  return ctx ? { canvas, ctx } : null;
}

export function font(weight: number | string, size: number, style = ''): string {
  return `${style ? style + ' ' : ''}${weight} ${size}px ${FONT_STACK}`;
}

export function setSpacing(ctx: Ctx, px: number): void {
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${px}px`;
}

/** Rectangle with 45° cut corners — the core "military hardware" shape. */
export function chamferPath(ctx: Ctx, x: number, y: number, w: number, h: number, c: number): void {
  ctx.beginPath();
  ctx.moveTo(x + c, y);
  ctx.lineTo(x + w - c, y);
  ctx.lineTo(x + w, y + c);
  ctx.lineTo(x + w, y + h - c);
  ctx.lineTo(x + w - c, y + h);
  ctx.lineTo(x + c, y + h);
  ctx.lineTo(x, y + h - c);
  ctx.lineTo(x, y + c);
  ctx.closePath();
}

export function roundRectPath(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Regular polygon path (hexagon for cost gems, etc.), flat-top when rot=0. */
export function polygonPath(ctx: Ctx, cx: number, cy: number, r: number, sides: number, rot = 0): void {
  ctx.beginPath();
  for (let i = 0; i < sides; i++) {
    const a = rot + (i / sides) * Math.PI * 2;
    const px = cx + Math.cos(a) * r;
    const py = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

export function starPath(ctx: Ctx, cx: number, cy: number, r: number, inner = 0.45): void {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i / 10) * Math.PI * 2;
    const rr = i % 2 === 0 ? r : r * inner;
    const px = cx + Math.cos(a) * rr;
    const py = cy + Math.sin(a) * rr;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

/** HUD corner brackets around a rect. */
export function cornerBrackets(ctx: Ctx, x: number, y: number, w: number, h: number, len: number): void {
  ctx.beginPath();
  ctx.moveTo(x, y + len);
  ctx.lineTo(x, y);
  ctx.lineTo(x + len, y);
  ctx.moveTo(x + w - len, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, y + len);
  ctx.moveTo(x + w, y + h - len);
  ctx.lineTo(x + w, y + h);
  ctx.lineTo(x + w - len, y + h);
  ctx.moveTo(x + len, y + h);
  ctx.lineTo(x, y + h);
  ctx.lineTo(x, y + h - len);
  ctx.stroke();
}

/** Diagonal yellow/black hazard stripes filling a rect. */
export function hazardStripes(ctx: Ctx, x: number, y: number, w: number, h: number, color: string, band = 14): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.fillStyle = '#111';
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = color;
  for (let i = -h; i < w + h; i += band * 2) {
    ctx.beginPath();
    ctx.moveTo(x + i, y + h);
    ctx.lineTo(x + i + h, y);
    ctx.lineTo(x + i + h + band, y);
    ctx.lineTo(x + i + band, y + h);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

/** Hex-mesh line pattern over a rect (playmat, card back). */
export function hexGrid(ctx: Ctx, x: number, y: number, w: number, h: number, r: number, stroke: string, lineWidth = 1): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = lineWidth;
  const dx = r * 1.5;
  const dy = r * Math.sqrt(3);
  for (let col = -1, cx = x; cx < x + w + r; col++, cx += dx) {
    const off = col % 2 === 0 ? 0 : dy / 2;
    for (let cy = y - dy + off; cy < y + h + dy; cy += dy) {
      polygonPath(ctx, cx, cy, r, 6);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** Deterministic PRNG (mulberry32) seeded from a string, so a card always
 *  paints the same "random" wear/noise. */
export function seededRandom(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Thin horizontal streaks for a brushed-metal feel. */
export function brushedMetal(ctx: Ctx, w: number, h: number, rand: () => number, strength = 0.05): void {
  for (let y = 0; y < h; y += 2) {
    const a = rand() * strength;
    ctx.fillStyle = rand() > 0.5 ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a * 1.4})`;
    ctx.fillRect(0, y, w, 1);
  }
}

/** Hex color → rgba() string with the given alpha. */
export function rgba(hex: string, alpha: number): string {
  const v = hex.replace('#', '');
  const n = parseInt(v.length === 3 ? v.replace(/(.)/g, '$1$1') : v, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

/** Largest font size (stepping down) at which `text` fits `maxWidth`. */
export function fitFontSize(
  ctx: Ctx,
  text: string,
  weight: number | string,
  maxSize: number,
  minSize: number,
  maxWidth: number,
): number {
  for (let s = maxSize; s > minSize; s -= 1) {
    ctx.font = font(weight, s);
    if (ctx.measureText(text).width <= maxWidth) return s;
  }
  return minSize;
}
