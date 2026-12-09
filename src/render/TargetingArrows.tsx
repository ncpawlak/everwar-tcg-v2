import { useEffect, useMemo, useRef, type ReactElement } from 'react';
import { useFrame } from '@react-three/fiber';
import { Billboard, Text } from '@react-three/drei';
import * as THREE from 'three';
import { useGameStore } from '../state/useGameStore';
import { SLOT_POSITIONS, OPP_SLOT_POSITIONS, OPP_FULL_SLOT_POSITIONS, BOARD_Y } from '../board/boardConfig';
import { oppCardAtPoint, oppSlotAtPoint } from '../input/hitTest';
import { targetLegality } from '../state/targetLegality';
import { canStrikeWeapon } from '../state/gameStore';
import type { OppCSlotId, OppSlotId, SlotId, Vec3 } from '../state/types';

/**
 * Attack arcs for Battle and Resolution.
 *
 * Each declaration is a glowing curved ribbon that arcs over the mat from the
 * attacker to its target, with chevrons flowing toward the target and a head
 * that rides the arc as it draws in. Declared arcs are calm; the live aim arc
 * flows faster and snaps onto a legal target under the pointer, or turns red
 * (no chevrons) over an illegal one. The opponent's attacks draw in crimson one
 * after another so each is telegraphed before Resolution. Several attackers on
 * one target show a "×N" stack badge.
 */

const END_Y = BOARD_Y + 0.08;
const GOLD = '#ffcf3f';
const CYAN = '#5fe4ff';
const RED = '#ff3b3b';
const CRIMSON = '#ff4a2e';
const HEAD_INSET = 0.3;
const SEGMENTS = 40;
const RADIAL = 6;
const GROW_MS = 300;
const OPP_STAGGER_MS = 320;

type Mode = 'declared' | 'aim' | 'aimBad' | 'opp';

const FLOW_SPEED: Record<Mode, number> = { declared: 0.32, aim: 0.9, aimBad: 0, opp: 0.5 };
const CHEVRONS = 4;

export function TargetingArrows() {
  const attackTargets = useGameStore((s) => s.attackTargets);
  const weaponStrikes = useGameStore((s) => s.weaponStrikes);
  const oppAttackTargets = useGameStore((s) => s.oppAttackTargets);
  const targeting = useGameStore((s) => s.targeting);
  const opponentBoard = useGameStore((s) => s.opponentBoard);
  const board = useGameStore((s) => s.board);
  const phase = useGameStore((s) => s.phase);
  const activeAttacker = useGameStore((s) => s.activeAttacker);
  // The live aim tip: snapped onto a legal target / strikable Weapon, else the
  // raw pointer with a legality flag. Serialised so pointer jitter inside one
  // target doesn't rebuild the arc.
  const aim = useGameStore((s) => {
    if (!s.targeting || !s.aimPoint) return '';
    const p = s.aimPoint;
    const slot = oppSlotAtPoint(p);
    if (slot && s.opponentBoard[slot]) {
      const ocId = s.opponentCBoard[`OC${slot[1]}` as OppCSlotId];
      if (ocId && oppCardAtPoint(p, s) === ocId && canStrikeWeapon(s, s.targeting, slot)) {
        const [x, , z] = OPP_FULL_SLOT_POSITIONS[`C${slot[1]}` as SlotId];
        return `w|${x}|${z}`;
      }
      const v = targetLegality(s, s.targeting, slot);
      const [x, , z] = OPP_SLOT_POSITIONS[slot];
      return v.ok ? `ok|${x}|${z}` : `bad|${x}|${z}`;
    }
    return `free|${p[0].toFixed(2)}|${p[2].toFixed(2)}`;
  });

  if (phase !== 'battle' && phase !== 'resolution') return null;
  const entries = Object.entries(attackTargets) as [SlotId, OppSlotId][];
  // Key order = attack order (declaration order; the CPU sorts its own).
  const oppEntries = Object.entries(oppAttackTargets) as [OppSlotId, SlotId][];

  // ×N badges where several of your attackers converge on one target.
  const stacks = new Map<OppSlotId, number>();
  for (const [src, tgt] of entries) if (!weaponStrikes[src] && opponentBoard[tgt]) stacks.set(tgt, (stacks.get(tgt) ?? 0) + 1);

  let aimArc: ReactElement | null = null;
  if (targeting && aim) {
    const [kind, xs, zs] = aim.split('|');
    const [sx, , sz] = SLOT_POSITIONS[targeting];
    const mode: Mode = kind === 'bad' ? 'aimBad' : 'aim';
    const color = kind === 'bad' ? RED : kind === 'w' ? CYAN : GOLD;
    aimArc = (
      <AttackArc
        key="aim"
        from={[sx, END_Y, sz]}
        to={[Number(xs), END_Y, Number(zs)]}
        color={color}
        mode={mode}
        inset={kind === 'free' || kind === 'bad' ? 0 : HEAD_INSET}
        grow={false}
      />
    );
  }

  return (
    <>
      {entries.map(([src, tgt]) => {
        // A destroyed target (mid-Resolution) drops its arc; the badge stays.
        if (!opponentBoard[tgt] || targeting === src) return null;
        const [sx, , sz] = SLOT_POSITIONS[src];
        // Disruptive Precision arcs land on the column's Weapon (C zone).
        const strike = !!weaponStrikes[src];
        const [tx, , tz] = strike ? OPP_FULL_SLOT_POSITIONS[`C${tgt[1]}` as SlotId] : OPP_SLOT_POSITIONS[tgt];
        return (
          <AttackArc
            key={`${src}-${tgt}-${strike}`}
            from={[sx, END_Y, sz]}
            to={[tx, END_Y, tz]}
            color={strike ? CYAN : GOLD}
            mode="declared"
          />
        );
      })}
      {oppEntries.map(([src, tgt], i) => {
        if (!board[tgt]) return null;
        const [sx, , sz] = OPP_SLOT_POSITIONS[src];
        const [tx, , tz] = SLOT_POSITIONS[tgt];
        return (
          <AttackArc
            key={`opp-${src}-${tgt}`}
            from={[sx, END_Y, sz]}
            to={[tx, END_Y, tz]}
            color={CRIMSON}
            mode="opp"
            delayMs={i * OPP_STAGGER_MS}
          />
        );
      })}
      {[...stacks].map(([tgt, n]) =>
        n > 1 ? <StackBadge key={`stack-${tgt}`} at={OPP_SLOT_POSITIONS[tgt]} n={n} /> : null,
      )}
      {entries.length > 1 &&
        entries.map(([src], i) => (
          <OrderBadge key={`ord-${src}`} at={SLOT_POSITIONS[src]} n={i + 1} color={GOLD} active={activeAttacker === src} />
        ))}
      {oppEntries.length > 1 &&
        oppEntries.map(([src], i) => (
          <OrderBadge key={`oord-${src}`} at={OPP_SLOT_POSITIONS[src]} n={i + 1} color={CRIMSON} active={activeAttacker === src} />
        ))}
      {aimArc}
    </>
  );
}

const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);

function glowMaterial(color: string, intensity: number, opacity: number) {
  const m = new THREE.MeshBasicMaterial({
    transparent: true,
    opacity,
    toneMapped: false,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  m.color.set(color).multiplyScalar(intensity);
  return m;
}

const CHEVRON_GEOM = new THREE.ConeGeometry(0.045, 0.11, 10);
const HEAD_GEOM = new THREE.ConeGeometry(0.085, 0.24, 14);
const RING_GEOM = new THREE.RingGeometry(0.2, 0.235, 48).rotateX(-Math.PI / 2);
const UP = new THREE.Vector3(0, 1, 0);

function AttackArc({
  from,
  to,
  color,
  mode,
  inset = HEAD_INSET,
  grow = true,
  delayMs = 0,
}: {
  from: Vec3;
  to: Vec3;
  color: string;
  mode: Mode;
  inset?: number;
  grow?: boolean;
  delayMs?: number;
}) {
  const fromKey = from.join(',');
  const toKey = to.join(',');
  const built = useMemo(() => {
    const a = new THREE.Vector3(...from);
    const b = new THREE.Vector3(...to);
    const flat = a.distanceTo(b);
    if (flat < 0.08) return null;
    // Pull the end back so the head sits at the card's edge, not its center.
    const dir = new THREE.Vector3().subVectors(b, a).normalize();
    const end = b.clone().addScaledVector(dir, -Math.min(inset, flat * 0.4));
    const ctrl = a.clone().lerp(end, 0.5);
    ctrl.y += 0.35 + flat * 0.16;
    const curve = new THREE.QuadraticBezierCurve3(a, ctrl, end);
    return {
      curve,
      core: new THREE.TubeGeometry(curve, SEGMENTS, 0.016, RADIAL, false),
      halo: new THREE.TubeGeometry(curve, SEGMENTS, 0.05, RADIAL, false),
      ringAt: b,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fromKey, toKey, inset]);
  useEffect(
    () => () => {
      built?.core.dispose();
      built?.halo.dispose();
    },
    [built],
  );

  const bad = mode === 'aimBad';
  const calm = mode === 'declared';
  const mats = useMemo(
    () => ({
      core: glowMaterial(color, bad ? 1.2 : 2.2, bad ? 0.55 : calm ? 0.75 : 0.95),
      halo: glowMaterial(color, 1, bad ? 0.1 : calm ? 0.14 : 0.22),
      head: glowMaterial(color, bad ? 1.2 : 2.4, bad ? 0.6 : 1),
      chev: glowMaterial('#ffffff', 1.6, 0.9),
      ring: glowMaterial(color, 2, calm ? 0.7 : 0.9),
    }),
    [color, bad, calm],
  );
  useEffect(() => () => Object.values(mats).forEach((m) => m.dispose()), [mats]);

  const mountedAt = useRef(performance.now());
  const head = useRef<THREE.Mesh>(null);
  const ring = useRef<THREE.Mesh>(null);
  const chevrons = useRef<(THREE.Mesh | null)[]>([]);
  const tmpP = useMemo(() => new THREE.Vector3(), []);
  const tmpT = useMemo(() => new THREE.Vector3(), []);

  useFrame(() => {
    if (!built) return;
    const now = performance.now();
    const t = grow ? Math.max(0, Math.min(1, (now - mountedAt.current - delayMs) / GROW_MS)) : 1;
    const p = easeOut(t);
    const idx = built.core.index!.count;
    const drawn = Math.floor((idx / (RADIAL * 6)) * p) * RADIAL * 6;
    built.core.setDrawRange(0, drawn);
    built.halo.setDrawRange(0, drawn);

    if (head.current) {
      head.current.visible = p > 0.02;
      built.curve.getPointAt(Math.max(0.001, p), tmpP);
      built.curve.getTangentAt(Math.max(0.001, p), tmpT);
      head.current.position.copy(tmpP);
      head.current.quaternion.setFromUnitVectors(UP, tmpT);
    }
    if (ring.current) {
      ring.current.visible = t >= 1 && !bad;
      // A short pulse when the arc lands, then steady.
      const since = now - mountedAt.current - delayMs - GROW_MS;
      const s = since < 250 ? 1.5 - 0.5 * easeOut(Math.max(0, since) / 250) : 1;
      ring.current.scale.setScalar(s);
    }
    const speed = FLOW_SPEED[mode];
    chevrons.current.forEach((c, i) => {
      if (!c) return;
      if (!speed || t < 1) {
        c.visible = false;
        return;
      }
      const u = ((now / 1000) * speed + i / CHEVRONS) % 1;
      c.visible = u < 0.94;
      built.curve.getPointAt(u, tmpP);
      built.curve.getTangentAt(u, tmpT);
      c.position.copy(tmpP);
      c.quaternion.setFromUnitVectors(UP, tmpT);
      // Fade in/out at the ends so chevrons don't pop.
      const edge = Math.min(u / 0.12, (0.94 - u) / 0.12, 1);
      c.scale.setScalar(Math.max(0.01, edge));
    });
  });

  if (!built) return null;
  return (
    <group>
      <mesh geometry={built.halo} material={mats.halo} renderOrder={8} />
      <mesh geometry={built.core} material={mats.core} renderOrder={9} />
      {Array.from({ length: CHEVRONS }, (_, i) => (
        <mesh
          key={i}
          ref={(m) => void (chevrons.current[i] = m)}
          geometry={CHEVRON_GEOM}
          material={mats.chev}
          renderOrder={10}
          visible={false}
        />
      ))}
      <mesh ref={head} geometry={HEAD_GEOM} material={mats.head} renderOrder={10} visible={false} />
      {inset > 0 && (
        <mesh
          ref={ring}
          geometry={RING_GEOM}
          material={mats.ring}
          position={[built.ringAt.x, BOARD_Y + 0.05, built.ringAt.z]}
          renderOrder={9}
          visible={false}
        />
      )}
    </group>
  );
}

function StackBadge({ at, n }: { at: Vec3; n: number }) {
  const [x, , z] = at;
  return (
    <Billboard position={[x + 0.3, BOARD_Y + 0.35, z]}>
      <mesh renderOrder={20}>
        <circleGeometry args={[0.12, 32]} />
        <meshBasicMaterial color="#1a1206" depthTest={false} transparent />
      </mesh>
      <mesh renderOrder={21} position-z={0.001}>
        <ringGeometry args={[0.095, 0.12, 32]} />
        <meshBasicMaterial color={GOLD} depthTest={false} transparent />
      </mesh>
      <Text
        renderOrder={22}
        position-z={0.002}
        fontSize={0.12}
        fontWeight={800}
        color={GOLD}
        anchorX="center"
        anchorY="middle"
        material-depthTest={false}
      >
        {`×${n}`}
      </Text>
    </Billboard>
  );
}

/** "#N" attack-order chip on an attacker; the one currently resolving glows. */
function OrderBadge({ at, n, color, active }: { at: Vec3; n: number; color: string; active: boolean }) {
  const [x, , z] = at;
  const s = active ? 1.35 : 1;
  return (
    <Billboard position={[x - 0.32, BOARD_Y + 0.35, z]} scale={s}>
      <mesh renderOrder={20}>
        <circleGeometry args={[0.11, 32]} />
        <meshBasicMaterial color={active ? color : '#1a1206'} depthTest={false} transparent />
      </mesh>
      <mesh renderOrder={21} position-z={0.001}>
        <ringGeometry args={[0.088, 0.11, 32]} />
        <meshBasicMaterial color={color} depthTest={false} transparent />
      </mesh>
      <Text
        renderOrder={22}
        position-z={0.002}
        fontSize={0.11}
        fontWeight={800}
        color={active ? '#1a1206' : color}
        anchorX="center"
        anchorY="middle"
        material-depthTest={false}
      >
        {`#${n}`}
      </Text>
    </Billboard>
  );
}