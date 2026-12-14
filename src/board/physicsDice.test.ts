import { describe, expect, it } from 'vitest';
import { Quaternion, Vector3 } from 'three';
import { FACE_NORMALS, baseLabels, labelsForTop, loadRapier, restingTop, simulateVolley, topFace } from './physicsDice';
import { DICE_TRAY, attackerColumnX } from './diceTray';

const sumsTo21 = (labels: number[]) =>
  FACE_NORMALS.every((n, i) => {
    const j = FACE_NORMALS.findIndex((m) => n[0] * m[0] + n[1] * m[1] + n[2] * m[2] < -0.99);
    return labels[i] + labels[j] === 21;
  });

describe('physics d20 labelling', () => {
  it('numbers 1–20 once each, opposite faces summing to 21', () => {
    const labels = baseLabels();
    expect([...labels].sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    expect(sumsTo21(labels)).toBe(true);
  });

  it('relabels any top face to any value and keeps the 21 rule', () => {
    for (let top = 0; top < 20; top++) {
      for (let v = 1; v <= 20; v++) {
        const labels = labelsForTop(top, v);
        expect(labels[top]).toBe(v);
        expect(new Set(labels).size).toBe(20);
        expect(sumsTo21(labels)).toBe(true);
      }
    }
  });

  it('topFace agrees with three.js rotation', () => {
    const q = new Quaternion();
    for (let k = 0; k < 50; k++) {
      q.setFromAxisAngle(new Vector3(Math.random(), Math.random(), Math.random()).normalize(), Math.random() * 6.28);
      const ys = FACE_NORMALS.map((n) => new Vector3(...n).applyQuaternion(q).y);
      expect(topFace([q.x, q.y, q.z, q.w])).toBe(ys.indexOf(Math.max(...ys)));
    }
  });
});

describe('physics volley', () => {
  it('lands every die flat inside the tray within the time cap', async () => {
    const R = await loadRapier();
    const { center, length, depth } = DICE_TRAY;
    for (const side of ['player', 'opponent'] as const) {
      const throws = ['A1', 'A2', 'A3', 'A4'].map((s) => ({ id: s, columnX: attackerColumnX(side, (side === 'player' ? s : `O${s[1]}`) as 'A1') }));
      for (const t of simulateVolley(R, side, throws)) {
        const o = (t.count - 1) * 7;
        expect(Math.abs(t.frames[o] - center[0])).toBeLessThan(length / 2);
        expect(Math.abs(t.frames[o + 2] - center[2])).toBeLessThan(depth / 2);
        expect(restingTop(t)).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('rests every die near its attacker column, even with a full volley', async () => {
    const R = await loadRapier();
    for (let seed = 1; seed <= 6; seed++) {
      let s = seed * 9973;
      const rand = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
      for (const side of ['player', 'opponent'] as const) {
        const throws = ['1', '2', '3', '4'].map((n) => ({ id: n, columnX: attackerColumnX(side, (side === 'player' ? `A${n}` : `O${n}`) as 'A1') }));
        simulateVolley(R, side, throws, rand).forEach((t, i) => {
          expect(Math.abs(t.frames[(t.count - 1) * 7] - throws[i].columnX)).toBeLessThan(0.35);
        });
      }
    }
  });
});
