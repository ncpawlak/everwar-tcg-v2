import { RoundedBox } from '@react-three/drei';
import { CARD_WIDTH, CARD_HEIGHT, CARD_THICKNESS } from '../board/boardConfig';
import { PlaneGeometry } from 'three';
import type { Vec3 } from '../state/types';
import { getCardBackTexture } from '../cards/cardBackTexture';

/**
 * The card-back mesh at the local origin: gunmetal body with the shared painted
 * back (see cardBackTexture) on BOTH broad faces, so it reads as a "back"
 * whether we see its -Z (lying face-down in the deck) or its +Z (held in the
 * opponent's hand facing the camera). No transform of its own — callers place it
 * via a parent group (static CardBack) or a MotionCard (animated hand).
 * Non-pickable, purely decorative.
 */
const BACK_GEOMETRY = new PlaneGeometry(CARD_WIDTH, CARD_HEIGHT);
const ZB = CARD_THICKNESS / 2 + 0.002;

export function CardBackMesh() {
  const tex = getCardBackTexture();
  const material = tex ? (
    <meshStandardMaterial map={tex} roughness={0.45} metalness={0.3} alphaTest={0.5} />
  ) : (
    <meshStandardMaterial color="#1a2a3e" roughness={0.45} metalness={0.3} />
  );
  return (
    <>
      <RoundedBox
        args={[CARD_WIDTH, CARD_HEIGHT, CARD_THICKNESS]}
        radius={0.025}
        smoothness={4}
        castShadow
        raycast={() => null}
      >
        <meshStandardMaterial color="#2a2f36" roughness={0.45} metalness={0.35} />
      </RoundedBox>
      <mesh geometry={BACK_GEOMETRY} position={[0, 0, -ZB]} rotation={[0, Math.PI, 0]} raycast={() => null}>
        {material}
      </mesh>
      <mesh geometry={BACK_GEOMETRY} position={[0, 0, ZB]} raycast={() => null}>
        {material}
      </mesh>
    </>
  );
}
/** A statically-placed face-down card (used for the opponent deck stack). */
export function CardBack({
  position,
  rotation,
  scale = 1,
}: {
  position: Vec3;
  rotation: Vec3;
  scale?: number;
}) {
  return (
    <group position={position} rotation={rotation} scale={scale}>
      <CardBackMesh />
    </group>
  );
}
