import { CanvasTexture, SRGBColorSpace } from 'three';
import { FRAME } from './cardTheme';
import { FACE_H, FACE_W } from './cardLayout';
import {
  brushedMetal,
  chamferPath,
  createCanvas,
  font,
  hexGrid,
  polygonPath,
  rgba,
  roundRectPath,
  seededRandom,
  setSpacing,
  starPath,
  type Ctx,
} from './canvasKit';

/** Shared card-back artwork: gunmetal hex-armor plate, brass chamfered border
 *  and a central EVERWAR sigil. One texture for every face-down card. */

const NAVY = '#1a2a3e';

export function paintCardBack(ctx: Ctx): void {
  const W = FACE_W;
  const H = FACE_H;
  ctx.save();
  roundRectPath(ctx, 0, 0, W, H, 21);
  ctx.clip();
  const bg = ctx.createRadialGradient(W / 2, H / 2, 40, W / 2, H / 2, H * 0.7);
  bg.addColorStop(0, '#24384f');
  bg.addColorStop(0.6, NAVY);
  bg.addColorStop(1, '#0b121b');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  brushedMetal(ctx, W, H, seededRandom('everwar-back'), 0.04);
  hexGrid(ctx, 0, 0, W, H, 22, 'rgba(120,170,220,0.13)', 1.5);

  // Brass outer border + inner hairline.
  const brass = ctx.createLinearGradient(0, 0, W, H);
  brass.addColorStop(0, FRAME.brassHi);
  brass.addColorStop(0.5, FRAME.brass);
  brass.addColorStop(1, FRAME.brassLo);
  chamferPath(ctx, 16, 16, W - 32, H - 32, 26);
  ctx.strokeStyle = brass;
  ctx.lineWidth = 8;
  ctx.stroke();
  chamferPath(ctx, 34, 34, W - 68, H - 68, 18);
  ctx.strokeStyle = rgba(FRAME.brass, 0.5);
  ctx.lineWidth = 2;
  ctx.stroke();

  // Sigil: brass hex ring with a star and crossed chevrons.
  const cx = W / 2;
  const cy = H / 2 - 20;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.7)';
  ctx.shadowBlur = 18;
  polygonPath(ctx, cx, cy, 128, 6, Math.PI / 6);
  ctx.fillStyle = 'rgba(8,14,22,0.85)';
  ctx.fill();
  ctx.restore();
  polygonPath(ctx, cx, cy, 128, 6, Math.PI / 6);
  ctx.strokeStyle = brass;
  ctx.lineWidth = 10;
  ctx.stroke();
  polygonPath(ctx, cx, cy, 104, 6, Math.PI / 6);
  ctx.strokeStyle = rgba(FRAME.brassHi, 0.55);
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.strokeStyle = FRAME.brass;
  ctx.lineWidth = 12;
  ctx.lineJoin = 'miter';
  for (const dy of [44, 70]) {
    ctx.beginPath();
    ctx.moveTo(cx - 64, cy + dy - 30);
    ctx.lineTo(cx, cy + dy);
    ctx.lineTo(cx + 64, cy + dy - 30);
    ctx.stroke();
  }
  starPath(ctx, cx, cy - 22, 50, 0.42);
  ctx.fillStyle = brass;
  ctx.fill();

  // Wordmark.
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = font(800, 54);
  setSpacing(ctx, 12);
  ctx.fillStyle = FRAME.brassHi;
  ctx.shadowColor = 'rgba(0,0,0,0.8)';
  ctx.shadowBlur = 8;
  ctx.fillText('EVERWAR', cx + 6, cy + 190);
  ctx.shadowBlur = 0;
  ctx.font = font(600, 16);
  setSpacing(ctx, 6);
  ctx.fillStyle = rgba(FRAME.inkDim, 0.8);
  ctx.fillText('TACTICAL CARD COMMAND', cx + 3, cy + 232);
  setSpacing(ctx, 0);

  // Corner hex studs.
  for (const [sx, sy] of [[60, 60], [W - 60, 60], [60, H - 60], [W - 60, H - 60]]) {
    polygonPath(ctx, sx, sy, 12, 6);
    ctx.fillStyle = FRAME.brass;
    ctx.fill();
  }
  ctx.restore();
}

let backTex: CanvasTexture | null | undefined;

/** Shared card-back texture (null when no 2D canvas is available). */
export function getCardBackTexture(): CanvasTexture | null {
  if (backTex !== undefined) return backTex;
  const scale = 384 / FACE_W;
  const made = createCanvas(Math.round(FACE_W * scale), Math.round(FACE_H * scale));
  if (!made) {
    backTex = null;
    return null;
  }
  made.ctx.scale(scale, scale);
  paintCardBack(made.ctx);
  backTex = new CanvasTexture(made.canvas);
  backTex.colorSpace = SRGBColorSpace;
  backTex.anisotropy = 8;
  return backTex;
}
