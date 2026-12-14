import type RAPIER_NS from '@dimforge/rapier3d-compat';
import { DICE_TRAY, type TraySide } from './diceTray';
import type { Vec3 } from '../state/types';

export type Rapier = typeof RAPIER_NS;

/**
 * Physics d20s for the dice tray. A volley is simulated headless with Rapier up
 * front and recorded; the render layer just plays the recording back. The store
 * still picks each roll — after the sim we relabel the die so whichever face
 * ended up on top carries the store's value (opposite faces keep summing to 21).
 */

let rapier: Promise<Rapier> | null = null;
/** Lazy-load Rapier (wasm); the dice tray starts this when it mounts. */
export function loadRapier(): Promise<Rapier> {
  rapier ??= import('@dimforge/rapier3d-compat').then(async (m) => {
    const R = (m.default ?? m) as Rapier;
    await R.init();
    return R;
  });
  return rapier;
}

export const SIM_HZ = 120;
/** Hard cap on a recording; dice normally sleep well before this. */
const MAX_SIM_S = 3;
const GRAVITY = -30;
/** Where dice enter: just past the screen edge, above the felt. */
const LAUNCH_X = 4.4;
const LAUNCH_H = 0.9;
/** Height of the invisible glass walls that keep dice in the tray. */
const GLASS_H = 3;
/** Fastest a die crosses the tray; longer throws lob higher instead of skimming. */
const MAX_VX = 11;
/** Least upward speed of the throw, so even short throws lob in. */
const MIN_VY = 3.5;
/** Rapier collision groups (membership << 16 | filter): dice touch the tray but
 * not each other, so each die's landing depends only on its own throw. */
const DIE_GROUPS = (0x0002 << 16) | 0x0001;
/** A die counts as on target within this distance of its column. */
export const AIM_TOLERANCE = 0.25;
const AIM_PASSES = 8;
/** Drag on a die once it reaches the felt, so its roll-out is short and predictable. */
const LANDED_DAMPING = 3;
/** Share of a die's horizontal speed kept when it first hits the felt. */
const FELT_GRIP = 0.25;

/** One recorded die: 7 floats per frame (x, y, z, qx, qy, qz, qw). */
export interface DieTrack {
  frames: Float32Array;
  count: number;
}

export interface VolleyThrow {
  id: string;
  columnX: number;
}

/** Unit-icosahedron vertices (three.js IcosahedronGeometry detail 0, non-indexed). */
export function icosaFaces(radius: number): Vec3[][] {
  const t = (1 + Math.sqrt(5)) / 2;
  const v: Vec3[] = [
    [-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0],
    [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t],
    [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1],
  ].map((p) => {
    const l = Math.hypot(p[0], p[1], p[2]);
    return [(p[0] / l) * radius, (p[1] / l) * radius, (p[2] / l) * radius] as Vec3;
  });
  const idx = [
    0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11,
    1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8,
    3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9,
    4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1,
  ];
  const faces: Vec3[][] = [];
  for (let i = 0; i < idx.length; i += 3) faces.push([v[idx[i]], v[idx[i + 1]], v[idx[i + 2]]]);
  return faces;
}

const FACES = icosaFaces(1);
/** Outward unit normal of each face (centroid direction for a regular solid). */
export const FACE_NORMALS: Vec3[] = FACES.map((f) => {
  const c: Vec3 = [(f[0][0] + f[1][0] + f[2][0]) / 3, (f[0][1] + f[1][1] + f[2][1]) / 3, (f[0][2] + f[1][2] + f[2][2]) / 3];
  const l = Math.hypot(...c);
  return [c[0] / l, c[1] / l, c[2] / l];
});
const OPPOSITE: number[] = FACE_NORMALS.map((n) => {
  let best = 0;
  let bestDot = Infinity;
  FACE_NORMALS.forEach((m, j) => {
    const d = n[0] * m[0] + n[1] * m[1] + n[2] * m[2];
    if (d < bestDot) {
      bestDot = d;
      best = j;
    }
  });
  return best;
});

/** Default numbering: opposite faces sum to 21, like a real d20. */
export function baseLabels(): number[] {
  const labels = new Array<number>(20).fill(0);
  let k = 1;
  for (let i = 0; i < 20; i++) {
    if (labels[i]) continue;
    labels[i] = k;
    labels[OPPOSITE[i]] = 21 - k;
    k++;
  }
  return labels;
}

/** Relabel so face `top` shows `value`, swapping pairs to keep the 21 rule. */
export function labelsForTop(top: number, value: number): number[] {
  const labels = baseLabels();
  const from = labels.indexOf(value);
  if (from === top) return labels;
  const swap = (a: number, b: number) => ([labels[a], labels[b]] = [labels[b], labels[a]]);
  swap(from, top);
  if (OPPOSITE[from] !== top) swap(OPPOSITE[from], OPPOSITE[top]);
  return labels;
}

/** Index of the face pointing most nearly up for rotation quaternion q. */
export function topFace(q: [number, number, number, number]): number {
  const [x, y, z, w] = q;
  let best = 0;
  let bestY = -Infinity;
  FACE_NORMALS.forEach(([nx, ny, nz], i) => {
    // y of n rotated by q: v + w·t + q×t, with t = 2(q×v)
    const tx = 2 * (y * nz - z * ny);
    const tz = 2 * (x * ny - y * nx);
    const ty = 2 * (z * nx - x * nz);
    const ry = ny + w * ty + (z * tx - x * tz);
    if (ry > bestY) {
      bestY = ry;
      best = i;
    }
  });
  return best;
}

/**
 * Simulate one side's volley: every die is launched together from that side's
 * screen edge toward its attacker's column, bounces off the felt and the glass
 * walls (dice pass through each other), and the run ends once all of them
 * sleep. Each die is re-thrown with a corrected aim until it rests within
 * {@link AIM_TOLERANCE} of its column, keeping its closest run.
 */
export function simulateVolley(R: Rapier, side: TraySide, throws: VolleyThrow[], rand: () => number = Math.random): DieTrack[] {
  const { center, length, dieRadius } = DICE_TRAY;
  const [cx] = center;
  const dir = side === 'player' ? 1 : -1;
  // Draw the randomness once so aim-correction reruns are the same throw.
  const r = throws.map(() => ({ z: rand() * 2 - 1, spin: [rand() * 2 - 1, rand() * 2 - 1, rand()], aim: rand() * 0.3 }));
  const minX = cx - length / 2 + dieRadius * 1.5;
  const maxX = cx + length / 2 - dieRadius * 1.5;
  const clampX = (x: number) => Math.min(maxX, Math.max(minX, x));
  // First contact a little short of the column (on the thrower's side), so it rolls on into place.
  let aims = throws.map((t, i) => clampX(t.columnX + dir * (0.25 + r[i].aim)));
  const restX = (t: DieTrack) => t.frames[(t.count - 1) * 7];
  const best = runVolley(R, dir, aims, r);
  // Signed miss (rest − column); a die rests further +x the further +x it's aimed.
  let err = best.map((t, i) => restX(t) - throws[i].columnX);
  const lo: (number | null)[] = err.map((e, i) => (e < 0 ? aims[i] : null));
  const hi: (number | null)[] = err.map((e, i) => (e > 0 ? aims[i] : null));
  const bestErr = [...err];
  // Rapier is deterministic and the dice don't interact, so each die's aim is
  // searched on its own: step by the miss until it's bracketed, then bisect.
  for (let pass = 0; pass < AIM_PASSES; pass++) {
    if (bestErr.every((e) => Math.abs(e) < AIM_TOLERANCE)) break;
    aims = aims.map((a, i) => {
      if (Math.abs(bestErr[i]) < AIM_TOLERANCE) return a;
      const l = lo[i];
      const h = hi[i];
      return l !== null && h !== null ? (l + h) / 2 : clampX(a - Math.max(-1.5, Math.min(1.5, err[i])));
    });
    const run = runVolley(R, dir, aims, r);
    err = run.map((t, i) => restX(t) - throws[i].columnX);
    run.forEach((t, i) => {
      if (err[i] < 0) lo[i] = aims[i];
      else hi[i] = aims[i];
      if (Math.abs(err[i]) < Math.abs(bestErr[i])) {
        best[i] = t;
        bestErr[i] = err[i];
      }
    });
  }
  return best;
}

interface ThrowRand {
  z: number;
  spin: number[];
}

function runVolley(R: Rapier, dir: number, aims: number[], r: ThrowRand[]): DieTrack[] {
  const { center, length, depth, dieRadius, rimHeight } = DICE_TRAY;
  const [cx, cy, cz] = center;
  const world = new R.World({ x: 0, y: GRAVITY, z: 0 });
  world.timestep = 1 / SIM_HZ;

  const fixed = (hx: number, hy: number, hz: number, x: number, y: number, z: number, friction = 0.5) =>
    world.createCollider(R.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z).setFriction(friction).setRestitution(0.3));
  const wall = 0.1;
  // Glass is thick so fast dice can't tunnel through it.
  const glass = 0.5;
  // Felt floor; it runs a little past the entry end so a short throw still lands.
  fixed(length / 2 + 1.5, wall, depth / 2 + 1, cx + dir * 1.5, cy - wall, cz, 1.0);
  for (const s of [-1, 1]) fixed(length / 2 + 2, GLASS_H, glass, cx, cy + GLASS_H, cz + s * (depth / 2 + glass), 0);
  // Far end is glass; the entry end is only rim-height so the dice fly in over it.
  fixed(glass, GLASS_H, depth / 2 + 1, cx - dir * (length / 2 + glass), cy + GLASS_H, cz);
  fixed(wall, rimHeight / 2, depth / 2 + 1, cx + dir * (length / 2 + wall), cy + rimHeight / 2, cz);

  const hull = new Float32Array(FACES.flat().flatMap((p) => p.map((c) => c * dieRadius)));
  const bodies = aims.map((landX, i) => {
    // Start clear of the side glass (the tray is barely two dice deep).
    const z = cz + r[i].z * (depth / 2 - dieRadius) * 0.6;
    const y = cy + LAUNCH_H + i * dieRadius * 0.5;
    const x = cx + dir * (LAUNCH_X + i * dieRadius * 0.6);
    // Lob onto landX: cap the horizontal speed and lob higher for longer throws.
    const drop = y - cy - dieRadius;
    const minAir = (MIN_VY + Math.sqrt(MIN_VY * MIN_VY + 2 * -GRAVITY * drop)) / -GRAVITY;
    const air = Math.max(minAir, Math.abs(landX - x) / MAX_VX);
    const vy = (0.5 * -GRAVITY * air * air - drop) / air;
    const body = world.createRigidBody(
      R.RigidBodyDesc.dynamic()
        .setTranslation(x, y, z)
        .setLinvel((landX - x) / air, vy, (cz - z) * 0.5)
        .setAngvel({ x: r[i].spin[0] * 25, y: r[i].spin[1] * 25, z: dir * (15 + r[i].spin[2] * 15) })
        .setLinearDamping(0)
        .setAngularDamping(1.2)
        .setCanSleep(true)
        .setCcdEnabled(true),
    );
    world.createCollider(
      R.ColliderDesc.convexHull(hull)!.setDensity(1.5).setFriction(0.8).setRestitution(0.3).setCollisionGroups(DIE_GROUPS),
      body,
    );
    return body;
  });

  const max = MAX_SIM_S * SIM_HZ;
  const buf = aims.map(() => new Float32Array(max * 7));
  const still = (b: (typeof bodies)[number]) => {
    const v = b.linvel();
    const w = b.angvel();
    return b.isSleeping() || (v.x * v.x + v.y * v.y + v.z * v.z < 1e-4 && w.x * w.x + w.y * w.y + w.z * w.z < 1e-3);
  };
  let n = 0;
  const landed = bodies.map(() => false);
  while (n < max) {
    world.step();
    bodies.forEach((b, i) => {
      const p = b.translation();
      const q = b.rotation();
      buf[i].set([p.x, p.y, p.z, q.x, q.y, q.z, q.w], n * 7);
      // Once it reaches the felt, the felt soaks up most of its speed and drags
      // it, so it tumbles to a stop near where it landed.
      if (!landed[i] && p.y < cy + dieRadius * 1.2) {
        landed[i] = true;
        const v = b.linvel();
        b.setLinvel({ x: v.x * FELT_GRIP, y: v.y, z: v.z * FELT_GRIP }, true);
        b.setLinearDamping(LANDED_DAMPING);
        b.setAngularDamping(LANDED_DAMPING);
      }
    });
    n++;
    if (n > SIM_HZ * 0.3 && bodies.every(still)) break;
  }
  world.free();
  return buf.map((frames) => ({ frames: frames.subarray(0, n * 7), count: n }));
}
/** The final pose's top face for a recorded die. */
export function restingTop(track: DieTrack): number {
  const o = (track.count - 1) * 7;
  const f = track.frames;
  return topFace([f[o + 3], f[o + 4], f[o + 5], f[o + 6]]);
}
