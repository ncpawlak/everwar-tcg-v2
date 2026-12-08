import { useEffect } from 'react';
import { gameStore } from '../state/useGameStore';
import type { CardId, GameState, OppSlotId, RollOutcome, SlotId } from '../state/types';
import { landingPoint } from './LandingFx';
import { burst } from './particles/burst';
import { shockwave } from './shockwaves';
import { addTrauma } from './shake';
import { kick, LUNGE_STRIKE_MS, opponentFxKey, playerFxKey } from './cardMotion';

/**
 * Animation polish — combat choreography. When a hit lands (a new/raised entry
 * in `damagePopups` / `oppDamagePopups`) every attacker aimed at that target
 * lunges at it; at the strike frame the target recoils with a hot flash,
 * impact sparks spray, a ring snaps across the mat and the camera jolts
 * (harder on crits). When a card is flagged in `destroying` it then bursts
 * into embers and smoke with a heavy crimson shockwave.
 */

export interface HitInfo {
  /** Attacker slots + card fx keys aimed at the struck slot (hits only). */
  attackers: { slot: string; fxKey: string }[];
  crit: boolean;
}

/** Attackers that actually connected with `target` this Resolution. */
export function hitInfo(s: GameState, struck: 'opponent' | 'player', target: string): HitInfo {
  const attackers: HitInfo['attackers'] = [];
  let crit = false;
  const consider = (slot: string, id: CardId | null | undefined, outcome: RollOutcome | undefined, key: (i: string) => string) => {
    // A miss still chips damage, so it connects; only a fumble whiffs.
    if (!id || !outcome || outcome === 'fumble') return;
    attackers.push({ slot, fxKey: key(id) });
    if (outcome === 'crit') crit = true;
  };
  if (struck === 'opponent') {
    for (const [src, tgt] of Object.entries(s.attackTargets)) {
      if (tgt !== target) continue;
      consider(src, s.board[src as SlotId], s.resolutionResults[src]?.outcome, playerFxKey);
    }
  } else {
    for (const [src, tgt] of Object.entries(s.oppAttackTargets)) {
      if (tgt !== target) continue;
      consider(src, s.opponentBoard[src as OppSlotId], s.oppResolutionResults[src]?.outcome, opponentFxKey);
    }
  }
  return { attackers, crit };
}

const HIT_RING = '#ffb070';
const CRIT_RING = '#ffd36b';
const DOOM_RING = '#ff3a2e';

/** Several attackers on one target land as separate store writes in the same
 *  tick — lunge each attacker once per volley. */
const lungedAt = new Map<string, number>();
const LUNGE_DEDUPE_MS = 600;

function playHit(s: GameState, struck: 'opponent' | 'player', slot: string, amount: number, schedule: (fn: () => void, ms: number) => void) {
  const now = performance.now();
  const p = landingPoint(slot);
  if (!p) return;
  const { attackers, crit } = hitInfo(s, struck, slot);
  const targetId = struck === 'opponent' ? s.opponentBoard[slot as OppSlotId] : s.board[slot as SlotId];
  const targetKey = targetId ? (struck === 'opponent' ? opponentFxKey(targetId) : playerFxKey(targetId)) : null;

  let dir: [number, number] = struck === 'opponent' ? [0, -1] : [0, 1];
  for (const a of attackers) {
    const from = landingPoint(a.slot);
    if (!from) continue;
    const d: [number, number] = [p[0] - from[0], p[2] - from[2]];
    dir = d;
    if (now - (lungedAt.get(a.fxKey) ?? -Infinity) < LUNGE_DEDUPE_MS) continue;
    lungedAt.set(a.fxKey, now);
    kick(a.fxKey, 'lunge', d, { amp: crit ? 0.6 : 0.45, now });
  }
  const delay = attackers.length ? LUNGE_STRIKE_MS : 0;
  const weight = Math.min(1, amount / 80);
  schedule(() => {
    if (targetKey) kick(targetKey, 'recoil', dir, { amp: 0.12 + 0.12 * weight + (crit ? 0.08 : 0), flash: crit ? 0.7 : 0.5 });
    burst('impact', p, { scale: (0.8 + 0.6 * weight) * (crit ? 1.5 : 1) });
    shockwave(p, { radius: 0.6 + 0.35 * weight + (crit ? 0.3 : 0), color: crit ? CRIT_RING : HIT_RING, duration: 0.35, hdr: crit ? 2.6 : 2 });
    addTrauma(0.14 + 0.18 * weight + (crit ? 0.18 : 0));
  }, delay);
}

/** Lands just after the slash X finishes drawing. */
export const DESTROY_DELAY_MS = 380;

function playDestroy(slot: string) {
  const p = landingPoint(slot);
  if (!p) return;
  burst('embers', p, { scale: 1.4 });
  burst('smoke', p, { scale: 1.2 });
  burst('impact', p, { scale: 0.9 });
  shockwave(p, { radius: 1.9, color: DOOM_RING, duration: 0.6, hdr: 3 });
  addTrauma(0.4);
}

/** Slots whose value is new or larger than before (a fresh hit landed). */
export function freshHits(next: Partial<Record<string, number>>, prev: Partial<Record<string, number>>): [string, number][] {
  const out: [string, number][] = [];
  for (const [slot, n] of Object.entries(next)) {
    const before = prev[slot] ?? 0;
    if (n !== undefined && n > before) out.push([slot, n - before]);
  }
  return out;
}

export function CombatFx() {
  useEffect(() => {
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const schedule = (fn: () => void, ms: number) => {
      if (ms <= 0) return fn();
      const t = setTimeout(() => {
        timers.delete(t);
        fn();
      }, ms);
      timers.add(t);
    };
    const unsub = gameStore.subscribe((s, prev) => {
      if (s.damagePopups !== prev.damagePopups) {
        for (const [slot, n] of freshHits(s.damagePopups, prev.damagePopups)) playHit(s, 'opponent', slot, n, schedule);
      }
      if (s.oppDamagePopups !== prev.oppDamagePopups) {
        for (const [slot, n] of freshHits(s.oppDamagePopups, prev.oppDamagePopups)) playHit(s, 'player', slot, n, schedule);
      }
      if (s.destroying !== prev.destroying) {
        for (const slot of s.destroying) if (!prev.destroying.includes(slot)) schedule(() => playDestroy(slot), DESTROY_DELAY_MS);
      }
      if (s.oppDestroying !== prev.oppDestroying) {
        for (const slot of s.oppDestroying) if (!prev.oppDestroying.includes(slot)) schedule(() => playDestroy(slot), DESTROY_DELAY_MS);
      }
    });
    return () => {
      unsub();
      timers.forEach(clearTimeout);
    };
  }, []);
  return null;
}
