import { BufferGeometry, CanvasTexture, Float32BufferAttribute, SRGBColorSpace } from 'three';
import { icosaFaces } from '../board/physicsDice';
import type { TraySide } from '../board/diceTray';

/**
 * A real numbered d20 for the physics dice: icosahedron geometry whose 20 faces
 * each map (via UVs) to one cell of a numbers atlas. Relabelling a die is just
 * a new UV layout, so the face that lands on top can show the store's roll.
 */

const COLS = 5;
const ROWS = 4;
/** Face triangle inside an atlas cell (UV, v up): apex, bottom-left, bottom-right. */
const TRI: [number, number][] = [
  [0.5, 0.94],
  [0.04, 0.1],
  [0.96, 0.1],
];
const CENTROID_V = (TRI[0][1] + TRI[1][1] + TRI[2][1]) / 3;

const FACE_COLORS: Record<TraySide, { bg: string; ink: string }> = {
  player: { bg: '#7a2230', ink: '#f6e7c4' },
  opponent: { bg: '#22405a', ink: '#e8eef6' },
};

const atlases: Partial<Record<TraySide, CanvasTexture | null>> = {};

/** Numbers atlas for one side's dice (null where canvas is unavailable, e.g. tests). */
export function getDieAtlas(side: TraySide): CanvasTexture | null {
  if (side in atlases) return atlases[side]!;
  if (typeof document === 'undefined') return (atlases[side] = null);
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return (atlases[side] = null);
  const { bg, ink } = FACE_COLORS[side];
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);
  const cw = size / COLS;
  const ch = size / ROWS;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let n = 1; n <= 20; n++) {
    const col = (n - 1) % COLS;
    const row = Math.floor((n - 1) / COLS);
    const x = (col + 0.5) * cw;
    // Canvas y runs down; the texture is flipped so v = 1 is the top row.
    const y = size - (row + CENTROID_V) * ch;
    ctx.font = `bold ${Math.round(ch * (n >= 10 ? 0.4 : 0.5))}px Georgia, 'Times New Roman', serif`;
    ctx.lineWidth = ch * 0.025;
    ctx.strokeStyle = '#0b0d10';
    ctx.strokeText(String(n), x, y);
    ctx.fillStyle = n === 20 || n === 1 ? '#f2c45a' : ink;
    ctx.fillText(String(n), x, y);
    if (n === 6 || n === 9) ctx.fillRect(x - cw * 0.07, y + ch * 0.2, cw * 0.14, ch * 0.025);
  }
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 8;
  return (atlases[side] = tex);
}

/** d20 geometry with face i showing number `labels[i]`. */
export function d20Geometry(radius: number, labels: number[]): BufferGeometry {
  const faces = icosaFaces(radius);
  const pos: number[] = [];
  const uv: number[] = [];
  faces.forEach((f, i) => {
    let [a, b, c] = f;
    // Wind counter-clockwise seen from outside, so the number isn't mirrored.
    const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [ab[1] * ac[2] - ab[2] * ac[1], ab[2] * ac[0] - ab[0] * ac[2], ab[0] * ac[1] - ab[1] * ac[0]];
    if (n[0] * (a[0] + b[0] + c[0]) + n[1] * (a[1] + b[1] + c[1]) + n[2] * (a[2] + b[2] + c[2]) < 0) [b, c] = [c, b];
    pos.push(...a, ...b, ...c);
    const cell = labels[i] - 1;
    const u0 = (cell % COLS) / COLS;
    const v0 = Math.floor(cell / COLS) / ROWS;
    for (const [u, v] of TRI) uv.push(u0 + u / COLS, v0 + v / ROWS);
  });
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

let glowAtlas: CanvasTexture | null | undefined;

/** Glowing-number overlay atlas (transparent; same layout as the numbers atlas). */
export function getGlowAtlas(): CanvasTexture | null {
  if (glowAtlas !== undefined) return glowAtlas;
  if (typeof document === 'undefined') return (glowAtlas = null);
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return (glowAtlas = null);
  const cw = size / COLS;
  const ch = size / ROWS;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let n = 1; n <= 20; n++) {
    const x = (((n - 1) % COLS) + 0.5) * cw;
    const y = size - (Math.floor((n - 1) / COLS) + CENTROID_V) * ch;
    // Faint gold wash over the whole face, then the number with a stacked halo.
    const left = ((n - 1) % COLS) * cw;
    const top = size - (Math.floor((n - 1) / COLS) + 1) * ch;
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(255, 196, 80, 0.16)';
    ctx.beginPath();
    TRI.forEach(([u, v], k) => (k ? ctx.lineTo : ctx.moveTo).call(ctx, left + u * cw, top + (1 - v) * ch));
    ctx.fill();
    ctx.font = `bold ${Math.round(ch * (n >= 10 ? 0.4 : 0.5))}px Georgia, 'Times New Roman', serif`;
    ctx.shadowColor = '#ffc23a';
    ctx.shadowBlur = ch * 0.18;
    ctx.fillStyle = '#fff1c2';
    // Stack a few passes so the halo is bright enough to bloom.
    for (let k = 0; k < 5; k++) ctx.fillText(String(n), x, y);
    if (n === 6 || n === 9) ctx.fillRect(x - cw * 0.07, y + ch * 0.2, cw * 0.14, ch * 0.025);
  }
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  return (glowAtlas = tex);
}

/** Just face `face` of a d20 geometry, nudged out along its normal (for the landed glow). */
export function d20FaceGeometry(die: BufferGeometry, face: number, lift = 0.004): BufferGeometry {
  const p = die.attributes.position.array;
  const t = die.attributes.uv.array;
  const pos = Array.from(p.slice(face * 9, face * 9 + 9));
  const uv = Array.from(t.slice(face * 6, face * 6 + 6));
  const ab = [pos[3] - pos[0], pos[4] - pos[1], pos[5] - pos[2]];
  const ac = [pos[6] - pos[0], pos[7] - pos[1], pos[8] - pos[2]];
  const n = [ab[1] * ac[2] - ab[2] * ac[1], ab[2] * ac[0] - ab[0] * ac[2], ab[0] * ac[1] - ab[1] * ac[0]];
  const len = Math.hypot(n[0], n[1], n[2]) || 1;
  for (let i = 0; i < 9; i++) pos[i] += (n[i % 3] / len) * lift;
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  return g;
}