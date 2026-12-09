import { useFrame, useThree } from '@react-three/fiber';
import { Billboard, Edges, Text } from '@react-three/drei';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { Group, IcosahedronGeometry, Mesh, MeshBasicMaterial, Quaternion, Vector3 } from 'three';
import { useGameStore } from '../state/useGameStore';
import { useCpuSpeed } from '../state/cpuSpeed';
import { useFxSettings } from '../fx/fxSettings';
import { COIN_FLIP_SPIN_MS, DICE_ROLL_MS } from '../state/gameStore';
import { BOARD_Y } from '../board/boardConfig';
import {
  DICE_TRAY,
  DIE_REST_Y,
  attackerColumnX,
  coinPose,
  throwPosition,
  throwStart,
  trayLandingSpot,
  type TraySide,
} from '../board/diceTray';
import {
  getBlobShadowTexture,
  getFeltTexture,
  getGoldCoinTexture,
  getRedCoinTexture,
  getWoodTexture,
} from './diceTrayTextures';
import type { DiceState, OppSlotId, SlotId, Vec3 } from '../state/types';

/**
 * The dice tray between the two fields (see board/diceTray.ts for geometry and
 * motion curves). Resolution dice are thrown in from the attacker's screen edge
 * and land in the attacker's column; the opening coin flip tosses here too.
 * Driven by `resolutionRolls` / `oppResolutionRolls` and `coinFlip` — the store
 * timers are unchanged, the throw just fills the roll window.
 */
export function DiceTray() {
  const rolls = useGameStore((s) => s.resolutionRolls);
  const oppRolls = useGameStore((s) => s.oppResolutionRolls);
  return (
    <>
      <TrayBody />
      {(Object.keys(rolls) as SlotId[]).map((slot) => (
        <TrayDie key={slot} side="player" slot={slot} state={rolls[slot]} />
      ))}
      {(Object.keys(oppRolls) as OppSlotId[]).map((slot) => (
        <TrayDie key={`opp-${slot}`} side="opponent" slot={slot} state={oppRolls[slot]} />
      ))}
      <TrayCoin />
    </>
  );
}

const FELT_Y = BOARD_Y + 0.004;
const SHADOW_Y = BOARD_Y + 0.008;

function TrayBody() {
  const wood = getWoodTexture();
  const felt = getFeltTexture();
  const { length, depth, rim, rimHeight, center } = DICE_TRAY;
  const outerL = length + rim * 2;
  const woodMat = <meshStandardMaterial map={wood} color={wood ? '#ffffff' : '#8a5a2e'} roughness={0.55} metalness={0.05} />;
  return (
    <group position={center}>
      <pointLight position={[0, 1.6, 0.3]} intensity={2.2} distance={5} color="#ffe2b8" />
      <mesh position={[0, FELT_Y - BOARD_Y, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[length, depth]} />
        <meshStandardMaterial map={felt} color={felt ? '#ffffff' : '#24704a'} roughness={1} metalness={0} />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={`side${s}`} position={[0, rimHeight / 2, s * (depth / 2 + rim / 2)]} castShadow receiveShadow>
          <boxGeometry args={[outerL, rimHeight, rim]} />
          {woodMat}
        </mesh>
      ))}
      {[-1, 1].map((s) => (
        <mesh key={`end${s}`} position={[s * (length / 2 + rim / 2), rimHeight / 2, 0]} castShadow receiveShadow>
          <boxGeometry args={[rim, rimHeight, depth]} />
          {woodMat}
        </mesh>
      ))}
      {[-1, 1].flatMap((sx) =>
        [-1, 1].map((sz) => (
          <mesh key={`cap${sx}${sz}`} position={[sx * (length / 2 + rim / 2), rimHeight + 0.004, sz * (depth / 2 + rim / 2)]}>
            <boxGeometry args={[rim + 0.02, 0.012, rim + 0.02]} />
            <meshStandardMaterial color="#c9a24a" metalness={0.8} roughness={0.3} />
          </mesh>
        )),
      )}
    </group>
  );
}

/** Soft contact shadow under a die / the coin; fades and spreads with height. */
function BlobShadow({ size, shadowRef }: { size: number; shadowRef: RefObject<Mesh> }) {
  const tex = getBlobShadowTexture();
  return (
    <mesh ref={shadowRef} rotation={[-Math.PI / 2, 0, 0]} renderOrder={1}>
      <planeGeometry args={[size, size]} />
      <meshBasicMaterial map={tex} color={tex ? '#ffffff' : '#000000'} transparent opacity={0.6} depthWrite={false} />
    </mesh>
  );
}

function placeShadow(m: Mesh | null, x: number, z: number, height: number, baseOpacity = 0.6) {
  if (!m) return;
  m.position.set(x, SHADOW_Y, z);
  const s = 1 + height * 0.5;
  m.scale.set(s, s, 1);
  (m.material as MeshBasicMaterial).opacity = baseOpacity * (1 - Math.min(height / 1.6, 0.75));
}

const DIE_GEOMETRY = new IcosahedronGeometry(DICE_TRAY.dieRadius, 0);
const DIE_COLORS: Record<TraySide, string> = { player: '#7a2230', opponent: '#22405a' };
const UP = new Vector3(0, 1, 0);

/** Rotation that turns the face nearest `dir` (from `q`) to point along `dir`. */
function faceToward(q: Quaternion, dir: Vector3): Quaternion {
  const pos = DIE_GEOMETRY.attributes.position;
  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  const n = new Vector3();
  const best = new Vector3();
  let bestDot = -Infinity;
  for (let i = 0; i < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i);
    b.fromBufferAttribute(pos, i + 1);
    c.fromBufferAttribute(pos, i + 2);
    n.crossVectors(b.sub(a), c.sub(a)).normalize().applyQuaternion(q);
    const d = n.dot(dir);
    if (d > bestDot) {
      bestDot = d;
      best.copy(n);
    }
  }
  return new Quaternion().setFromUnitVectors(best, dir).multiply(q.clone());
}

interface Throw {
  start: Vec3;
  end: Vec3;
  t0: number;
  durationMs: number;
}

function TrayDie({ side, slot, state }: { side: TraySide; slot: SlotId | OppSlotId; state: DiceState }) {
  const groupRef = useRef<Group>(null);
  const meshRef = useRef<Mesh>(null);
  const shadowRef = useRef<Mesh>(null);
  const throwRef = useRef<Throw | null>(null);
  const settleRef = useRef<Quaternion | null>(null);
  const wasRolling = useRef(false);
  const { camera } = useThree();
  const reduced = useFxSettings((s) => s.reducedMotion);
  const rolling = state.rolling;
  // The die whose attack is striking right now glows so the volley reads in order.
  const active = useGameStore((s) => s.activeAttacker === slot) && !rolling;
  const [display, setDisplay] = useState<number | null>(rolling ? null : state.value);

  // Every new roll (rising edge of `rolling`) gets a fresh landing spot + throw.
  if ((rolling && !wasRolling.current) || !throwRef.current) {
    const end = trayLandingSpot(attackerColumnX(side, slot));
    const pace = side === 'opponent' ? Math.max(1, useCpuSpeed.getState().speed) : 1;
    throwRef.current = { start: throwStart(side, end), end, t0: performance.now(), durationMs: DICE_ROLL_MS / pace };
    settleRef.current = null;
  }
  wasRolling.current = rolling;

  // Cycle the shown number while in the air (blank under Reduced Motion);
  // lock to the real value once it lands.
  useEffect(() => {
    if (!rolling) {
      setDisplay(state.value);
      return;
    }
    if (reduced) {
      setDisplay(null);
      return;
    }
    const id = window.setInterval(() => setDisplay(1 + Math.floor(Math.random() * 20)), 70);
    return () => window.clearInterval(id);
  }, [rolling, reduced, state.value]);

  useFrame((_, delta) => {
    const g = groupRef.current;
    const m = meshRef.current;
    const th = throwRef.current;
    if (!g || !m || !th) return;
    const t = !rolling || reduced ? 1 : (performance.now() - th.t0) / th.durationMs;
    const [x, y, z] = throwPosition(t, th.start, th.end);
    g.position.set(x, y, z);
    placeShadow(shadowRef.current, x, z, y - DIE_REST_Y);
    if (t < 1) {
      const spin = 1 - Math.min(t, 1) * 0.7;
      m.rotation.x += 9 * spin * delta;
      m.rotation.y += 12 * spin * delta;
      m.rotation.z += 6.5 * spin * delta;
      return;
    }
    if (!settleRef.current) {
      // Rest on a face, tipped a little toward the camera so the number reads.
      const dir = camera.position.clone().sub(g.position).normalize().lerp(UP, 0.45).normalize();
      settleRef.current = faceToward(m.quaternion, dir);
      if (reduced) m.quaternion.copy(settleRef.current);
    }
    m.quaternion.slerp(settleRef.current, 1 - Math.pow(0.0002, delta));
  });

  const end = throwRef.current.end;
  return (
    <>
      <group ref={groupRef} position={reduced || !rolling ? end : throwRef.current.start}>
        <mesh ref={meshRef} geometry={DIE_GEOMETRY} castShadow>
          <meshStandardMaterial
            color={DIE_COLORS[side]}
            emissive={active ? '#e7b84a' : '#000000'}
            emissiveIntensity={active ? 0.55 : 0}
            flatShading
            metalness={0.35}
            roughness={0.45}
          />
          <Edges threshold={12} color="#e7c874" />
        </mesh>
        {display !== null ? (
          <Billboard>
            <Text
              position={[0, 0, DICE_TRAY.dieRadius + 0.06]}
              fontSize={DICE_TRAY.dieRadius * 0.95}
              color={rolling ? '#f5e6c8' : active ? '#ffe9a8' : '#ffffff'}
              anchorX="center"
              anchorY="middle"
              outlineWidth={0.02}
              outlineColor="#05080b"
            >
              {String(display)}
            </Text>
          </Billboard>
        ) : null}
      </group>
      <BlobShadow size={DICE_TRAY.dieRadius * 2.4} shadowRef={shadowRef} />
    </>
  );
}

const COIN_RADIUS = 0.34;
const COIN_THICKNESS = 0.04;
const COIN_REST_Y = FELT_Y + COIN_THICKNESS / 2;

/** Opening coin: rests in the tray, tosses with several flips, lands on the
 *  winner's face (gold = player, red = CPU), and is gone once turn 1 starts. */
function TrayCoin() {
  const flip = useGameStore((s) => s.coinFlip);
  const reduced = useFxSettings((s) => s.reducedMotion);
  const groupRef = useRef<Group>(null);
  const shadowRef = useRef<Mesh>(null);
  const t0 = useRef(0);
  const flipRef = useRef<typeof flip>(null);
  if (flip && !flipRef.current) t0.current = performance.now();
  flipRef.current = flip;

  useFrame(() => {
    const g = groupRef.current;
    if (!g || !flip) return;
    const [cx, , cz] = DICE_TRAY.center;
    let height = 0;
    let angle = 0;
    if (reduced) {
      // No toss: the coin just shows the winner's face once it has "landed".
      angle = flip.landed && flip.winner === 'opponent' ? Math.PI : 0;
    } else {
      const t = flip.landed ? 1 : (performance.now() - t0.current) / COIN_FLIP_SPIN_MS;
      ({ height, angle } = coinPose(t, flip.winner));
    }
    g.position.set(cx, COIN_REST_Y + height, cz);
    g.rotation.set(angle, 0, 0);
    placeShadow(shadowRef.current, cx, cz, height, 0.7);
  });

  if (!flip) return null;
  const gold = getGoldCoinTexture();
  const red = getRedCoinTexture();
  return (
    <>
      <group ref={groupRef} position={[DICE_TRAY.center[0], COIN_REST_Y, DICE_TRAY.center[2]]}>
        <mesh castShadow>
          <cylinderGeometry args={[COIN_RADIUS, COIN_RADIUS, COIN_THICKNESS, 48]} />
          <meshStandardMaterial attach="material-0" color="#b08a3a" metalness={0.85} roughness={0.3} />
          <meshStandardMaterial attach="material-1" map={gold} color={gold ? '#ffffff' : '#d9a63a'} metalness={0.55} roughness={0.35} />
          <meshStandardMaterial attach="material-2" map={red} color={red ? '#ffffff' : '#b8483c'} metalness={0.55} roughness={0.35} />
        </mesh>
      </group>
      <BlobShadow size={COIN_RADIUS * 2.6} shadowRef={shadowRef} />
    </>
  );
}
