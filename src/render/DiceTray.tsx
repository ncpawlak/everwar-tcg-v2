import { useFrame } from '@react-three/fiber';
import { Billboard, Edges, Text } from '@react-three/drei';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { AdditiveBlending, BufferGeometry, Group, Mesh, MeshBasicMaterial } from 'three';
import { useGameStore } from '../state/useGameStore';
import { useCpuSpeed } from '../state/cpuSpeed';
import { useFxSettings } from '../fx/fxSettings';
import { COIN_FLIP_SPIN_MS } from '../state/gameStore';
import { registerVolleyPlanner } from '../state/dicePhysics';
import { BOARD_Y } from '../board/boardConfig';
import {
  DICE_TRAY,
  DIE_REST_Y,
  attackerColumnX,
  coinPose,
  type TraySide,
} from '../board/diceTray';
import {
  getBlobShadowTexture,
  getFeltTexture,
  getGoldCoinTexture,
  getRedCoinTexture,
  getWoodTexture,
} from './diceTrayTextures';
import type { DiceState, OppSlotId, SlotId } from '../state/types';
import { SIM_HZ, labelsForTop, loadRapier, restingTop, simulateVolley, type DieTrack, type Rapier } from '../board/physicsDice';
import { d20FaceGeometry, d20Geometry, getDieAtlas, getGlowAtlas } from './d20Mesh';

/**
 * The dice tray between the two fields (see board/diceTray.ts for geometry and
 * motion curves). Resolution dice are thrown in from the attacker's screen edge
 * and land in the attacker's column; the opening coin flip tosses here too.
 * Driven by `resolutionRolls` / `oppResolutionRolls` and `coinFlip`. The dice are
 * Rapier rigid bodies; the store waits for the simulated volley to settle.
 */
export function DiceTray() {
  useVolleyPlanner();
  const rolls = useGameStore((s) => s.resolutionRolls);
  const oppRolls = useGameStore((s) => s.oppResolutionRolls);
  return (
    <>
      <TrayBody />
      <PhysicsVolley side="player" rolls={rolls} />
      <PhysicsVolley side="opponent" rolls={oppRolls} />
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

const DIE_COLORS: Record<TraySide, string> = { player: '#7a2230', opponent: '#22405a' };
/** How long (ms) the landed top face's number takes to glow up. */
const GLOW_FADE_MS = 260;
/** Pop-in time (ms) of the rolled number above a landed die, and its height above the die. */
const LABEL_POP_MS = 320;
const LABEL_LIFT = DICE_TRAY.dieRadius + 0.38;
/** Ease-out with a little overshoot, for the number pop. */
const popEase = (t: number) => 1 + 2.2 * Math.pow(t - 1, 3) + 1.2 * Math.pow(t - 1, 2);

interface PlayedDie {
  slot: string;
  track: DieTrack;
  geometry: BufferGeometry;
  /** The resting top face alone, for the landed number glow. */
  glow: BufferGeometry;
  /** The rolled value, popped up as text above the landed die. */
  value: number;
}

interface Volley {
  dice: PlayedDie[];
  /** Real time (ms at 1× speed) until every die has come to rest. */
  durationMs: number;
}

let rapier: Rapier | null = null;
/** Volleys simulated by the store's planner, waiting for their render to pick them up. */
const pendingVolleys: Partial<Record<TraySide, Volley>> = {};

/**
 * Simulate one side's whole volley headless (board/physicsDice.ts) and relabel
 * each die so its resting top face shows the store's value.
 */
function buildVolley(R: Rapier, side: TraySide, values: Record<string, number>): Volley {
  const slots = Object.keys(values);
  const tracks = simulateVolley(
    R,
    side,
    slots.map((s) => ({ id: s, columnX: attackerColumnX(side, s as SlotId | OppSlotId) })),
  );
  const dice = slots.map((slot, i) => {
    const top = restingTop(tracks[i]);
    const geometry = d20Geometry(DICE_TRAY.dieRadius, labelsForTop(top, values[slot]));
    return { slot, track: tracks[i], geometry, glow: d20FaceGeometry(geometry, top), value: values[slot] };
  });
  const frames = Math.max(1, ...tracks.map((t) => t.count));
  return { dice, durationMs: (frames / SIM_HZ) * 1000 };
}

function disposeVolley(v: Volley | null | undefined) {
  v?.dice.forEach((d) => {
    d.geometry.dispose();
    d.glow.dispose();
  });
}

/**
 * Hand the store a planner: when it throws a volley it gets back the real
 * settle time, so the first strike waits until every die is at rest.
 */
function useVolleyPlanner() {
  useEffect(() => {
    let alive = true;
    void loadRapier().then((R) => {
      if (alive) rapier = R;
    });
    registerVolleyPlanner((side, values) => {
      if (!rapier) return null;
      disposeVolley(pendingVolleys[side]);
      const v = buildVolley(rapier, side, values);
      pendingVolleys[side] = v;
      return v.durationMs;
    });
    return () => {
      alive = false;
      registerVolleyPlanner(null);
    };
  }, []);
}

/**
 * One side's physics volley. On the rising edge of `rolling` it plays back the
 * volley the planner simulated (or, if physics wasn't ready yet, simulates one
 * now once Rapier has loaded).
 */
function PhysicsVolley({ side, rolls }: { side: TraySide; rolls: Record<string, DiceState> }) {
  const anyRolling = Object.values(rolls).some((r) => r.rolling);
  const empty = Object.keys(rolls).length === 0;
  const [volley, setVolley] = useState<{ v: Volley; t0: number } | null>(null);
  const was = useRef(false);
  const rollsRef = useRef(rolls);
  rollsRef.current = rolls;

  useEffect(() => {
    const rising = anyRolling && !was.current;
    was.current = anyRolling;
    if (!rising) return;
    const values = Object.fromEntries(Object.entries(rollsRef.current).map(([k, r]) => [k, r.value]));
    const planned = pendingVolleys[side];
    delete pendingVolleys[side];
    if (planned && planned.dice.every((d) => values[d.slot] !== undefined) && planned.dice.length === Object.keys(values).length) {
      setVolley({ v: planned, t0: performance.now() });
      return;
    }
    disposeVolley(planned);
    let cancelled = false;
    void loadRapier().then((R) => {
      if (!cancelled) setVolley({ v: buildVolley(R, side, values), t0: performance.now() });
    });
    return () => {
      cancelled = true;
    };
  }, [anyRolling, side]);

  useEffect(() => {
    if (empty) setVolley(null);
  }, [empty]);
  useEffect(() => () => disposeVolley(volley?.v), [volley]);

  if (!volley || empty) return null;
  return (
    <>
      {volley.v.dice.map((d) => (
        <PhysicsDie key={d.slot} side={side} die={d} t0={volley.t0} />
      ))}
    </>
  );
}

function PhysicsDie({ side, die, t0 }: { side: TraySide; die: PlayedDie; t0: number }) {
  const meshRef = useRef<Mesh>(null);
  const shadowRef = useRef<Mesh>(null);
  const glowRef = useRef<Mesh>(null);
  const labelRef = useRef<Group>(null);
  const landedAt = useRef<number | null>(null);
  const reduced = useFxSettings((s) => s.reducedMotion);
  const active = useGameStore((s) => s.activeAttacker === die.slot);
  const atlas = getDieAtlas(side);
  const glowMap = getGlowAtlas();

  useFrame(() => {
    const m = meshRef.current;
    if (!m) return;
    const { frames, count } = die.track;
    const now = performance.now();
    const pace = side === 'opponent' ? Math.max(1, useCpuSpeed.getState().speed) : 1;
    const i = reduced ? count - 1 : Math.min(count - 1, Math.floor(((now - t0) / 1000) * SIM_HZ * pace));
    const o = i * 7;
    m.position.set(frames[o], frames[o + 1], frames[o + 2]);
    m.quaternion.set(frames[o + 3], frames[o + 4], frames[o + 5], frames[o + 6]);
    placeShadow(shadowRef.current, frames[o], frames[o + 2], frames[o + 1] - DIE_REST_Y);
    // Once the die is at rest its number pops up above it and its top face glows
    // (both instantly under Reduced Motion).
    const g = glowRef.current;
    const label = labelRef.current;
    if (i < count - 1) {
      landedAt.current = null;
      if (g) g.visible = false;
      if (label) label.visible = false;
      return;
    }
    landedAt.current ??= now;
    const since = now - landedAt.current;
    if (g) {
      const k = reduced ? 1 : Math.min(1, since / (GLOW_FADE_MS / pace));
      g.visible = true;
      (g.material as MeshBasicMaterial).opacity = k * (active ? 1 : 0.85);
    }
    if (label) {
      const p = reduced ? 1 : Math.min(1, since / (LABEL_POP_MS / pace));
      label.visible = true;
      label.position.set(frames[o], frames[o + 1] + LABEL_LIFT, frames[o + 2]);
      label.scale.setScalar(Math.max(0.001, popEase(p)) * (active ? 1.15 : 1));
    }
  });

  return (
    <>
      <mesh ref={meshRef} geometry={die.geometry} castShadow>
        <meshStandardMaterial
          map={atlas}
          color={atlas ? '#ffffff' : DIE_COLORS[side]}
          emissive={active ? '#e7b84a' : '#000000'}
          emissiveIntensity={active ? 0.07 : 0}
          flatShading
          metalness={0.25}
          roughness={0.4}
        />
        <Edges threshold={12} color={active ? '#ffe9a8' : '#c9a24a'} />
        {glowMap ? (
          <mesh ref={glowRef} geometry={die.glow} visible={false} renderOrder={2}>
            <meshBasicMaterial
              map={glowMap}
              transparent
              opacity={0}
              blending={AdditiveBlending}
              depthWrite={false}
              toneMapped={false}
            />
          </mesh>
        ) : null}
      </mesh>
      <group ref={labelRef} visible={false}>
        <Billboard>
          <Text
            fontSize={0.36}
            color={active ? '#ffe9a8' : die.value === 20 || die.value === 1 ? '#f2c45a' : '#ffffff'}
            anchorX="center"
            anchorY="middle"
            outlineWidth={0.035}
            outlineColor="#05080b"
            fontWeight="bold"
          >
            {String(die.value)}
          </Text>
        </Billboard>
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
