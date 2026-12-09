import { RoundedBox, Text } from '@react-three/drei';
import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { PlaneGeometry, type Mesh, type MeshStandardMaterial } from 'three';
import { RoundedBoxGeometry } from 'three-stdlib';
import { CARD_HEIGHT, CARD_THICKNESS, CARD_WIDTH } from '../board/boardConfig';
import type { Card } from '../state/types';
import { getCardBackTexture } from './cardBackTexture';
import { getCardFaceTexture } from './cardFaceTexture';
import { PlayableRim } from '../render/HandCardFx';

/**
 * 3D card: a gunmetal body with a single painted face texture (see
 * cardFaceTexture — frame, name banner, emblem art, rules box, stat badges) and
 * a shared painted back. Local faces: front = +Z, back = -Z. Board cards inherit
 * this hand-scale layout via the group scale in MotionCard.
 */

/** Just proud of the front face to avoid z-fighting with the body. */
const ZF = CARD_THICKNESS / 2 + 0.002;
/** One face/back quad shared by every card; the texture's transparent corners
 *  (alphaTest) match the body's rounded corners. */
const FACE_GEOMETRY = new PlaneGeometry(CARD_WIDTH, CARD_HEIGHT);

/** Teal energy that circles a board Hero's border while it projects an active
 *  passive aura. A faint static track shows the loop; a bright "comet" head with
 *  a fading tail chases clockwise around the perimeter (the "snake"). Teal so it
 *  can't be confused with the gold placement outlines, and it sits just proud of
 *  the front face so it never occludes the card art. */
const GLOW_BX = CARD_WIDTH / 2 + 0.01; // half-width of the travel rectangle
const GLOW_BY = CARD_HEIGHT / 2 + 0.01; // half-height
const GLOW_W = GLOW_BX * 2;
const GLOW_H = GLOW_BY * 2;
const GLOW_PERIM = 2 * (GLOW_W + GLOW_H);
const GLOW_Z = CARD_THICKNESS / 2 + 0.006; // above the face + text
const SNAKE_SEGMENTS = 16; // head + tail dots
const SNAKE_SPACING = 0.012; // perimeter fraction between segments
const SNAKE_SPEED = 0.42; // loops per second

/** Point on the border rectangle at perimeter fraction `t` (clockwise from the
 *  top-left corner). */
function borderPoint(t: number): [number, number] {
  let d = ((t % 1) + 1) % 1 * GLOW_PERIM;
  if (d < GLOW_W) return [-GLOW_BX + d, GLOW_BY]; // top edge, L→R
  d -= GLOW_W;
  if (d < GLOW_H) return [GLOW_BX, GLOW_BY - d]; // right edge, T→B
  d -= GLOW_H;
  if (d < GLOW_W) return [GLOW_BX - d, -GLOW_BY]; // bottom edge, R→L
  d -= GLOW_W;
  return [-GLOW_BX, -GLOW_BY + d]; // left edge, B→T
}

function AuraGlow() {
  const segs = useRef<(Mesh | null)[]>([]);
  useFrame((frameState) => {
    const head = frameState.clock.elapsedTime * SNAKE_SPEED;
    for (let i = 0; i < SNAKE_SEGMENTS; i++) {
      const m = segs.current[i];
      if (!m) continue;
      const [x, y] = borderPoint(head - i * SNAKE_SPACING);
      m.position.set(x, y, GLOW_Z);
    }
  });
  return (
    <group>
      {/* Faint static track so the loop reads even behind the comet's tail. */}
      <RoundedBox
        args={[GLOW_W, GLOW_H, CARD_THICKNESS * 0.5]}
        radius={0.03}
        smoothness={4}
        raycast={() => null}
      >
        <meshStandardMaterial color="#05201d" emissive="#2fe6c8" emissiveIntensity={0.3} toneMapped={false} />
      </RoundedBox>
      {/* The comet: segment 0 is the bright head, later segments shrink + fade. */}
      {Array.from({ length: SNAKE_SEGMENTS }).map((_, i) => {
        const f = i / SNAKE_SEGMENTS;
        const radius = 0.05 * (1 - 0.7 * f);
        const opacity = 1 - 0.9 * f;
        return (
          <mesh
            key={i}
            ref={(m) => {
              segs.current[i] = m;
            }}
            position={[GLOW_BX, GLOW_BY, GLOW_Z]}
            raycast={() => null}
          >
            <circleGeometry args={[radius, 16]} />
            <meshBasicMaterial
              color={i === 0 ? '#8effee' : '#2fe6c8'}
              transparent
              opacity={opacity}
              depthWrite={false}
              toneMapped={false}
            />
          </mesh>
        );
      })}
    </group>
  );
}

/** Amber border ring that pulses while a board Hero has an activated ability the
 *  player can trigger right now. Rendered as a rounded frame slightly larger than
 *  the card and centered on it, so the opaque card face occludes the middle and
 *  only the amber rim shows around the border. Amber so it can't be confused with
 *  the teal aura or the gold placement outlines, and so both can glow at once. */
const RING_MARGIN = 0.05; // how far the ring extends past each edge
function ActivatableGlow() {
  const mat = useRef<MeshStandardMaterial | null>(null);
  useFrame((frameState) => {
    if (!mat.current) return;
    // Gentle breathing pulse, ~0.6 Hz.
    const pulse = 0.5 + 0.5 * Math.sin(frameState.clock.elapsedTime * 4);
    mat.current.emissiveIntensity = 0.5 + 1.1 * pulse;
  });
  return (
    <RoundedBox
      args={[CARD_WIDTH + RING_MARGIN, CARD_HEIGHT + RING_MARGIN, CARD_THICKNESS * 0.9]}
      radius={0.04}
      smoothness={4}
      raycast={() => null}
    >
      <meshStandardMaterial ref={mat} color="#3a2400" emissive="#ffb020" emissiveIntensity={0.7} toneMapped={false} />
    </RoundedBox>
  );
}

/** Red ring that pulses fast while an enemy effect has just picked this Hand
 *  card (e.g. Supply Disruption), before it leaves for its pile. Drawn even on a
 *  face-down card so a hidden CPU Hand card still reads as "this one". */
export function TargetedGlow() {
  const mat = useRef<MeshStandardMaterial | null>(null);
  useFrame((frameState) => {
    if (!mat.current) return;
    const pulse = 0.5 + 0.5 * Math.sin(frameState.clock.elapsedTime * 11);
    mat.current.emissiveIntensity = 0.6 + 2.2 * pulse;
  });
  return (
    <RoundedBox
      args={[CARD_WIDTH + RING_MARGIN * 1.6, CARD_HEIGHT + RING_MARGIN * 1.6, CARD_THICKNESS * 0.9]}
      radius={0.05}
      smoothness={4}
      raycast={() => null}
    >
      <meshStandardMaterial ref={mat} color="#3a0600" emissive="#ff3b2f" emissiveIntensity={1} toneMapped={false} />
    </RoundedBox>
  );
}

/** Expanding amber ripple that plays once when an activated ability fires. Three
 *  concentric rings, phase-offset, each grows outward from the card and fades —
 *  a distinct "pulse out" look versus the summon reveal and the steady amber ring.
 *  Rendered flat in the card's face plane, just proud of the front, facing +Z. */
const RIPPLE_Z = CARD_THICKNESS / 2 + 0.02;
const RIPPLE_BASE = Math.max(CARD_WIDTH, CARD_HEIGHT) * 0.55;
const RIPPLE_PERIOD = 0.62; // seconds per ring cycle
function AbilityRipple() {
  const rings = useRef<(Mesh | null)[]>([]);
  useFrame((frameState) => {
    const t = frameState.clock.elapsedTime;
    for (let i = 0; i < 3; i++) {
      const m = rings.current[i];
      if (!m) continue;
      // Each ring runs the same cycle, offset by a third of the period.
      const phase = ((t + (i * RIPPLE_PERIOD) / 3) % RIPPLE_PERIOD) / RIPPLE_PERIOD;
      const scale = 1 + phase * 1.7;
      m.scale.set(scale, scale, 1);
      const mat = m.material as { opacity: number };
      mat.opacity = 0.85 * (1 - phase);
    }
  });
  return (
    <group position={[0, 0, RIPPLE_Z]} raycast={() => null}>
      {[0, 1, 2].map((i) => (
        <mesh key={i} ref={(el) => (rings.current[i] = el)} raycast={() => null}>
          <ringGeometry args={[RIPPLE_BASE, RIPPLE_BASE + 0.04, 48]} />
          <meshBasicMaterial color="#ffb020" transparent opacity={0.85} toneMapped={false} depthWrite={false} />
        </mesh>
      ))}
    </group>
  );
}

/** One card-body geometry shared by every card (was one per card). */
const CARD_BODY_GEOMETRY = new RoundedBoxGeometry(CARD_WIDTH, CARD_HEIGHT, CARD_THICKNESS, 3, 0.025);

export function CardView({
  card,
  pickable = true,
  auraActive = false,
  activatable = false,
  showcasing = false,
  armorBars,
  faceHidden = false,
  playable = false,
  dimmed = false,
  targeted = false,
}: {
  card: Card;
  /** Enemy effect just picked this Hand card — fast red pulse. */
  targeted?: boolean;
  /** Hand card the player can play right now — flashing gold rim. */
  playable?: boolean;
  /** Hand card that can't be played in the current window — darkened face. */
  dimmed?: boolean;
  /** Skip the face artwork (deck cards, buried pile cards): nobody can see it,
   *  so its texture is never painted. */
  faceHidden?: boolean;
  pickable?: boolean;
  auraActive?: boolean;
  /** True when this board Hero has an activated ability the player can trigger
   * now — shows the pulsing amber ring. */
  activatable?: boolean;
  /** True while this card is playing its activated-ability showcase — forces the
   * amber ring on and plays the expanding ripple. */
  showcasing?: boolean;
  /** Live Armor Bars remaining (from combat state). Falls back to the card's
   * base `armorBars` stat when omitted (e.g. in hand). */
  armorBars?: number;
}) {
  const shownBars = armorBars ?? card.armorBars ?? 0;
  const faceTex = useMemo(
    () => (faceHidden ? null : getCardFaceTexture(card, shownBars)),
    [faceHidden, card, shownBars],
  );
  const backTex = getCardBackTexture();

  return (
    <group>
      {!faceHidden && auraActive && <AuraGlow />}
      {!faceHidden && (activatable || showcasing) && <ActivatableGlow />}
      {!faceHidden && showcasing && <AbilityRipple />}
      {!faceHidden && playable && <PlayableRim />}
      {targeted && <TargetedGlow />}
      <mesh geometry={CARD_BODY_GEOMETRY} castShadow receiveShadow raycast={pickable ? undefined : () => null}>
        <meshStandardMaterial color="#2a2f36" roughness={0.45} metalness={0.35} />
      </mesh>

      {!faceHidden &&
        (faceTex ? (
          <mesh geometry={FACE_GEOMETRY} position={[0, 0, ZF]} raycast={() => null}>
            <meshStandardMaterial
              map={faceTex}
              color={dimmed ? '#62666e' : '#ffffff'}
              emissiveMap={faceTex}
              emissive="#ffffff"
              emissiveIntensity={dimmed ? 0.06 : 0.32}
              roughness={0.5}
              metalness={0.15}
              alphaTest={0.5}
            />
          </mesh>
        ) : (
          <Text position={[0, 0, ZF]} fontSize={0.05} maxWidth={CARD_WIDTH * 0.86} color="#eef2f5" anchorX="center" anchorY="middle" textAlign="center">
            {card.name}
          </Text>
        ))}

      {/* Back face (shown when face-down, e.g. in the deck). */}
      <mesh geometry={FACE_GEOMETRY} position={[0, 0, -ZF]} rotation={[0, Math.PI, Math.PI]} raycast={() => null}>
        {backTex ? (
          <meshStandardMaterial map={backTex} roughness={0.45} metalness={0.3} alphaTest={0.5} />
        ) : (
          <meshStandardMaterial color="#1a2a3e" roughness={0.45} metalness={0.3} />
        )}
      </mesh>
    </group>
  );
}