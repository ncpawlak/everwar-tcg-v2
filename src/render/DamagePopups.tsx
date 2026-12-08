import { Billboard, Text } from '@react-three/drei';
import { a, useSpring } from '@react-spring/three';
import { useGameStore } from '../state/useGameStore';
import { OPP_SLOT_POSITIONS, SLOT_POSITIONS } from '../board/boardConfig';
import { hitInfo } from '../fx/CombatFx';
import { LUNGE_STRIKE_MS } from '../fx/cardMotion';
import type { OppSlotId, SlotId, Vec3 } from '../state/types';

/**
 * Incoming-damage pop-up over each card that took a hit this Resolution.
 * Timed to the attacker's strike frame: the `-{n}` punches in oversized, snaps
 * back, then drifts up while it lingers with the HP-bar drain. Crits read as a
 * bigger gold number with a "CRITICAL" tag. Self-clears with the dice (driven
 * by `damagePopups` / `oppDamagePopups`).
 */

const DAMAGE_COLOR = '#ff5a40';
const CRIT_COLOR = '#ffd447';
/** Above the opponent's stat plate (plate floats +0.9, ~0.34 half-height). */
const Y_OFFSET = 1.38;
const Z_OFFSET = 0.14;

export function DamagePopups() {
  const damagePopups = useGameStore((s) => s.damagePopups);
  const oppDamagePopups = useGameStore((s) => s.oppDamagePopups);
  const crits = useGameStore((s) => {
    let mask = '';
    for (const slot of Object.keys(s.damagePopups)) if (hitInfo(s, 'opponent', slot).crit) mask += `${slot},`;
    for (const slot of Object.keys(s.oppDamagePopups)) if (hitInfo(s, 'player', slot).crit) mask += `p-${slot},`;
    return mask;
  });
  const slots = Object.keys(damagePopups) as OppSlotId[];
  const playerSlots = Object.keys(oppDamagePopups) as SlotId[];
  if (slots.length === 0 && playerSlots.length === 0) return null;

  return (
    <>
      {slots.map((slot) => {
        const [x, y, z] = OPP_SLOT_POSITIONS[slot];
        const position: Vec3 = [x, y + Y_OFFSET, z + Z_OFFSET];
        return <DamagePopup key={slot} position={position} amount={damagePopups[slot] ?? 0} crit={crits.includes(`${slot},`)} />;
      })}
      {playerSlots.map((slot) => {
        const [x, y, z] = SLOT_POSITIONS[slot];
        const position: Vec3 = [x, y + Y_OFFSET, z + Z_OFFSET];
        return (
          <DamagePopup key={`p-${slot}`} position={position} amount={oppDamagePopups[slot] ?? 0} crit={crits.includes(`p-${slot},`)} />
        );
      })}
    </>
  );
}

function DamagePopup({ position, amount, crit }: { position: Vec3; amount: number; crit: boolean }) {
  const peak = crit ? 1.75 : 1.4;
  const spring = useSpring({
    from: { scale: 0, rise: -0.05 },
    to: async (next) => {
      await next({ scale: peak, rise: 0.06, config: { tension: 900, friction: 22 } });
      await next({ scale: 1, config: { tension: 420, friction: 14 } });
      await next({ rise: 0.32, config: { duration: 1100 } });
    },
    delay: LUNGE_STRIKE_MS,
  });
  const color = crit ? CRIT_COLOR : DAMAGE_COLOR;

  return (
    <Billboard position={position}>
      <a.group position-y={spring.rise} scale={spring.scale.to((s) => [s, s, s]) as unknown as [number, number, number]}>
        <Text
          fontSize={crit ? 0.26 : 0.2}
          color={color}
          anchorX="center"
          anchorY="middle"
          outlineWidth={0.024}
          outlineColor="#05080b"
          fontWeight={800}
        >
          {`-${amount}`}
        </Text>
        {crit ? (
          <Text
            position={[0, -0.2, 0]}
            fontSize={0.075}
            letterSpacing={0.18}
            color={color}
            anchorX="center"
            anchorY="middle"
            outlineWidth={0.012}
            outlineColor="#05080b"
          >
            CRITICAL
          </Text>
        ) : null}
      </a.group>
    </Billboard>
  );
}
