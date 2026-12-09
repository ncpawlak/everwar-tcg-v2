import { useRef, type ReactNode } from 'react';
import { a, useSpring } from '@react-spring/three';
import type { SpringConfig } from '@react-spring/three';
import { useFrame } from '@react-three/fiber';
import { AdditiveBlending, type Group, type Mesh, type MeshBasicMaterial } from 'three';
import { CARD_HEIGHT, CARD_THICKNESS, CARD_WIDTH } from '../board/boardConfig';
import { sampleCardMotion } from '../fx/cardMotion';
import { PILE_ARC_HEIGHT, PILE_ARC_MS } from './motionConfig';
import type { Pose } from '../state/types';

/**
 * Interruptible spring wrapper around a target pose. Components hand it a target
 * position/rotation derived from state; it interpolates the visual transform
 * toward that target. Changing the target mid-flight retargets smoothly — this
 * is what makes grabbing a card during a reflow feel natural.
 *
 * With an `fxKey`, transient combat motion (lunge/recoil, see fx/cardMotion)
 * is layered on top as a world-space offset plus an additive hit flash.
 */
export function MotionCard({
  pose,
  config,
  scale = 1,
  from,
  fxKey,
  arcKey = 0,
  children,
}: {
  pose: Pose;
  config: SpringConfig;
  scale?: number;
  from?: Pose;
  fxKey?: string;
  /** Bump to play a lifted arc (a card travelling into a pile). */
  arcKey?: number;
  children: ReactNode;
}) {
  const spring = useSpring({
    position: pose.position,
    rotation: pose.rotation,
    scale: [scale, scale, scale] as [number, number, number],
    config,
    // `from` seeds the spring's starting transform on first mount only, so a
    // freshly-mounted card (e.g. an opponent summon reveal) flies in from there
    // instead of popping into place. Ignored on subsequent target changes.
    ...(from
      ? { from: { position: from.position, rotation: from.rotation, scale: [scale, scale, scale] as [number, number, number] } }
      : {}),
  });

  const card = (
    <a.group
      position={spring.position as unknown as [number, number, number]}
      rotation={spring.rotation as unknown as [number, number, number]}
      scale={spring.scale as unknown as [number, number, number]}
    >
      {children}
      {fxKey ? <HitFlash fxKey={fxKey} /> : null}
    </a.group>
  );
  // Always wrapped, so the first arc doesn't remount (and reset) the spring.
  const arced = <Arc arcKey={arcKey}>{card}</Arc>;

  return fxKey ? <FxOffset fxKey={fxKey}>{arced}</FxOffset> : arced;
}

/** Lifts its child along a half-sine for PILE_ARC_MS each time `arcKey` changes. */
function Arc({ arcKey, children }: { arcKey: number; children: ReactNode }) {
  const ref = useRef<Group>(null);
  const run = useRef({ key: arcKey, start: 0, active: false });
  useFrame(() => {
    const g = ref.current;
    if (!g) return;
    const now = performance.now();
    if (run.current.key !== arcKey) run.current = { key: arcKey, start: now, active: true };
    if (!run.current.active) return;
    const t = (now - run.current.start) / PILE_ARC_MS;
    if (t >= 1) run.current.active = false;
    g.position.y = t >= 1 ? 0 : PILE_ARC_HEIGHT * Math.sin(Math.PI * t);
  });
  return <group ref={ref}>{children}</group>;
}

function FxOffset({ fxKey, children }: { fxKey: string; children: ReactNode }) {
  const ref = useRef<Group>(null);
  useFrame(() => {
    const g = ref.current;
    if (!g) return;
    const m = sampleCardMotion(fxKey);
    g.position.set(m.x, m.y, m.z);
  });
  return <group ref={ref}>{children}</group>;
}

const FLASH_Z = CARD_THICKNESS / 2 + 0.008;

/** Hot white-red wash over the card face the instant it's struck. */
function HitFlash({ fxKey }: { fxKey: string }) {
  const mesh = useRef<Mesh>(null);
  useFrame(() => {
    const m = mesh.current;
    if (!m) return;
    const { flash } = sampleCardMotion(fxKey);
    m.visible = flash > 0.01;
    (m.material as MeshBasicMaterial).opacity = flash;
  });
  return (
    <mesh ref={mesh} position={[0, 0, FLASH_Z]} visible={false} renderOrder={5}>
      <planeGeometry args={[CARD_WIDTH * 1.04, CARD_HEIGHT * 1.04]} />
      <meshBasicMaterial
        color={[1.25, 0.42, 0.32]}
        transparent
        opacity={0}
        blending={AdditiveBlending}
        depthWrite={false}
        toneMapped={false}
      />
    </mesh>
  );
}
