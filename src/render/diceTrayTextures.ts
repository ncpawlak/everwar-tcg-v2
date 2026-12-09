import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from 'three';
import { createCanvas, seededRandom, type Ctx } from '../cards/canvasKit';
import { paintCardBack } from '../cards/cardBackTexture';
import { FACE_H, FACE_W } from '../cards/cardLayout';

/** Procedural textures for the dice tray (wood rim, felt floor, coin faces,
 *  soft contact shadow). Each is painted once and cached; null without a 2D
 *  canvas (tests / SSR), where the meshes fall back to flat colors. */

function toTexture(canvas: HTMLCanvasElement, repeat = false): CanvasTexture {
  const t = new CanvasTexture(canvas);
  t.colorSpace = SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

function cached(make: () => CanvasTexture | null): () => CanvasTexture | null {
  let tex: CanvasTexture | null | undefined;
  return () => (tex === undefined ? (tex = make()) : tex);
}

/** Warm oak plank with wavy grain lines and a few highlights. */
export const getWoodTexture = cached(() => {
  const made = createCanvas(1024, 128);
  if (!made) return null;
  const g = made.ctx;
  const rand = seededRandom('tray-wood');
  g.fillStyle = '#9a6634';
  g.fillRect(0, 0, 1024, 128);
  for (let i = 0; i < 70; i++) {
    const y = rand() * 128;
    g.strokeStyle = `rgba(40,20,8,${0.15 + rand() * 0.35})`;
    g.lineWidth = 0.6 + rand() * 2.4;
    g.beginPath();
    g.moveTo(0, y);
    for (let x = 0; x <= 1024; x += 32) g.lineTo(x, y + Math.sin(x / (60 + i)) * 3 + (rand() - 0.5));
    g.stroke();
  }
  for (let i = 0; i < 40; i++) {
    g.strokeStyle = `rgba(255,210,150,${rand() * 0.08})`;
    g.lineWidth = 1;
    const y = rand() * 128;
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(1024, y + (rand() - 0.5) * 6);
    g.stroke();
  }
  return toTexture(made.canvas, true);
});

/** Green baize with fine noise and a darker edge toward the walls. */
export const getFeltTexture = cached(() => {
  const made = createCanvas(512, 128);
  if (!made) return null;
  const g = made.ctx;
  const rand = seededRandom('tray-felt');
  g.fillStyle = '#24704a';
  g.fillRect(0, 0, 512, 128);
  const img = g.getImageData(0, 0, 512, 128);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (rand() - 0.5) * 22;
    img.data[i] += n;
    img.data[i + 1] += n;
    img.data[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
  const edge = g.createRadialGradient(256, 64, 20, 256, 64, 300);
  edge.addColorStop(0, 'rgba(0,0,0,0)');
  edge.addColorStop(1, 'rgba(0,0,0,0.35)');
  g.fillStyle = edge;
  g.fillRect(0, 0, 512, 128);
  return toTexture(made.canvas);
});

function paintCoinFace(g: Ctx, red: boolean): void {
  const bg = g.createRadialGradient(190, 170, 20, 256, 256, 280);
  bg.addColorStop(0, red ? '#ffb0a0' : '#fff1b8');
  bg.addColorStop(0.5, red ? '#b8483c' : '#d9a63a');
  bg.addColorStop(1, red ? '#5a1a14' : '#7a5618');
  g.fillStyle = bg;
  g.fillRect(0, 0, 512, 512);
  g.strokeStyle = red ? '#ffd0c4' : '#fff0c0';
  g.lineWidth = 14;
  g.beginPath();
  g.arc(256, 256, 236, 0, Math.PI * 2);
  g.stroke();
  g.lineWidth = 4;
  g.beginPath();
  g.arc(256, 256, 206, 0, Math.PI * 2);
  g.stroke();
  // The EVERWAR sigil, cropped from the card back's center.
  const back = createCanvas(FACE_W, FACE_H);
  if (back) {
    paintCardBack(back.ctx);
    g.save();
    g.beginPath();
    g.arc(256, 236, 150, 0, Math.PI * 2);
    g.clip();
    g.globalCompositeOperation = red ? 'multiply' : 'source-over';
    g.globalAlpha = 0.9;
    g.drawImage(back.canvas, FACE_W / 2 - 150, 332 - 150, 300, 300, 106, 86, 300, 300);
    g.restore();
  }
  g.fillStyle = red ? '#2a0806' : '#3a2606';
  g.font = '800 40px system-ui, sans-serif';
  g.textAlign = 'center';
  g.fillText('EVERWAR', 256, 440);
}

function coinFace(red: boolean): CanvasTexture | null {
  const made = createCanvas(512, 512);
  if (!made) return null;
  paintCoinFace(made.ctx, red);
  return toTexture(made.canvas);
}

/** Player face: gold Everwar emblem. */
export const getGoldCoinTexture = cached(() => coinFace(false));
/** CPU face: red Everwar emblem. */
export const getRedCoinTexture = cached(() => coinFace(true));

/** Soft round contact shadow (black, alpha falls off to the edge). */
export const getBlobShadowTexture = cached(() => {
  const made = createCanvas(128, 128);
  if (!made) return null;
  const g = made.ctx;
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(0,0,0,0.75)');
  grd.addColorStop(0.5, 'rgba(0,0,0,0.4)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  return toTexture(made.canvas);
});
