import { Billboard } from '@react-three/drei';
import { a, useSpring } from '@react-spring/three';
import { useGameStore } from '../state/useGameStore';
import { OPP_SLOT_POSITIONS, SLOT_POSITIONS, BOARD_CARD_HEIGHT } from '../board/boardConfig';
import type { Vec3 } from '../state/types';
import { LUNGE_STRIKE_MS } from '../fx/cardMotion';

/**
 * Destruction FX: a red X-slash gash drawn over each opponent card that hit 0 HP
 * during Resolution. Two crossing red streaks quickly "cut" across the doomed
 * card, hold, then fade — timed inside the damage dwell so the player sees the
 * card get slashed before it vanishes from the field. Driven by `destroying`;
 * the slots self-clear when the cards are removed.
 */

/** HDR (>1) so the bloom pass gives the cut a hot glow. */
const SLASH_HDR: [number, number, number] = [3.2, 0.35, 0.4];
/** Lift the slash just above the flat card face so it never z-fights. */
const Y_OFFSET = 0.07;
/** Slash length (a touch longer than the card) + thickness. */
const LEN = BOARD_CARD_HEIGHT * 1.25;
const THICK = 0.055;

export function DestructionFx() {
  const destroying = useGameStore((s) => s.destroying);
  const oppDestroying = useGameStore((s) => s.oppDestroying);
  if (destroying.length === 0 && oppDestroying.length === 0) return null;

  return (
    <>
      {destroying.map((slot) => {
        const [x, y, z] = OPP_SLOT_POSITIONS[slot];
        const position: Vec3 = [x, y + Y_OFFSET, z];
        return <Gash key={slot} position={position} />;
      })}
      {oppDestroying.map((slot) => {
        const [x, y, z] = SLOT_POSITIONS[slot];
        const position: Vec3 = [x, y + Y_OFFSET, z];
        return <Gash key={`p-${slot}`} position={position} />;
      })}
    </>
  );
}

function Gash({ position }: { position: Vec3 }) {
  return (
    <Billboard position={position}>
      <Slash angle={-0.62} delay={LUNGE_STRIKE_MS} />
      <Slash angle={0.62} delay={LUNGE_STRIKE_MS + 90} />
    </Billboard>
  );
}

function Slash({ angle, delay }: { angle: number; delay: number }) {
  // Draw fast (scale out from the center), hold bright, then fade away.
  const spring = useSpring({
    from: { len: 0, opacity: 0, thick: 1 },
    to: async (next) => {
      await next({ len: 1, opacity: 1, config: { tension: 1100, friction: 26 } });
      await next({ opacity: 1, config: { duration: 650 } });
      await next({ opacity: 0, thick: 0, config: { duration: 380 } });
    },
    delay,
  });

  return (
    <a.mesh rotation={[0, 0, angle]} scale-x={spring.len} scale-y={spring.thick}>
      <planeGeometry args={[LEN, THICK]} />
      <a.meshBasicMaterial
        color={SLASH_HDR}
        transparent
        opacity={spring.opacity}
        depthTest={false}
        toneMapped={false}
      />
    </a.mesh>
  );
}
