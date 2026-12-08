import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Billboard, Text } from '@react-three/drei';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { useGameStore } from '../state/useGameStore';
import { BOARD_CARD_HEIGHT, BOARD_CARD_WIDTH, OPP_FULL_SLOT_POSITIONS, OPP_SLOT_IDS, OPP_SLOT_POSITIONS } from '../board/boardConfig';
import { TARGET_BLOCK_LABEL, targetLegality, type TargetVerdict } from '../state/targetLegality';
import { canStrikeWeapon } from '../state/gameStore';
import { oppSlotAtPoint } from '../input/hitTest';
import { useFlashMaterial, useSolidGlowMaterial } from '../fx/glowMaterials';
import { makeFrameGeometry } from './FieldTurnHighlight';
import type { OppSlotId, SlotId } from '../state/types';

/**
 * Battle-phase target preview while you aim an attack:
 *  - legal targets get a flashing, slowly turning reticle (you can act here);
 *    the one under the pointer locks on solid and swells,
 *  - illegal targets dim with a short reason ("CAN'T TARGET", "NEEDS WEAPON"),
 *  - a forced target (taunt / Moonrise pin) is tagged "MUST",
 *  - Disruptive Precision Weapon strikes get a cyan frame on the Weapon.
 */

const GOLD = '#ffcf3f';
const CYAN = '#5fe4ff';
const MARK_Y = 0.045;
const R_OUT = 0.43;
const R_IN = 0.405;

function makeReticle(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [new THREE.RingGeometry(R_IN, R_OUT, 64)];
  for (let i = 0; i < 4; i++) {
    const tick = new THREE.PlaneGeometry(0.035, 0.13);
    tick.translate(0, R_IN - 0.05, 0);
    tick.rotateZ((i * Math.PI) / 2);
    parts.push(tick);
  }
  // Inner corner brackets at the diagonals give it a "lock-on" read.
  for (let i = 0; i < 4; i++) {
    const arc = new THREE.RingGeometry(0.3, 0.32, 16, 1, -0.3, 0.6);
    arc.rotateZ(Math.PI / 4 + (i * Math.PI) / 2);
    parts.push(arc);
  }
  const merged = mergeGeometries(parts.map((g) => g.toNonIndexed()))!;
  parts.forEach((g) => g.dispose());
  return merged;
}

export function TargetMarkers() {
  const targeting = useGameStore((s) => s.targeting);
  const opponentBoard = useGameStore((s) => s.opponentBoard);
  // Recompute verdicts only when the inputs that matter change.
  const verdicts = useGameStore((s) => {
    if (!s.targeting || s.phase !== 'battle') return '';
    return OPP_SLOT_IDS.map((o) => {
      const v = targetLegality(s, s.targeting!, o);
      const strike = canStrikeWeapon(s, s.targeting!, o) ? 'w' : '';
      return v.ok ? `ok${v.forced ? 'f' : ''}${strike}` : `${v.code}${strike}`;
    }).join('|');
  });
  const hovered = useGameStore((s) => (s.targeting && s.aimPoint ? oppSlotAtPoint(s.aimPoint) : null));

  const reticle = useMemo(makeReticle, []);
  const weaponFrame = useMemo(
    () => makeFrameGeometry(BOARD_CARD_WIDTH * 1.2, BOARD_CARD_HEIGHT * 1.2, 0.06, 0.03),
    [],
  );
  const flashGold = useFlashMaterial(GOLD, { min: 0.3, max: 1, intensity: 2 });
  const solidGold = useSolidGlowMaterial(GOLD, { opacity: 1, intensity: 2.6 });
  const flashCyan = useFlashMaterial(CYAN, { min: 0.25, max: 1, intensity: 2 });
  const dimMat = useMemo(
    () => new THREE.MeshBasicMaterial({ color: '#04060a', transparent: true, opacity: 0.62, depthWrite: false }),
    [],
  );

  const spin = useRef<(THREE.Object3D | null)[]>([]);
  useFrame((_, dt) => {
    for (const o of spin.current) if (o) o.rotation.z += dt * 0.6;
  });

  if (!targeting || !verdicts) return null;
  const parsed = verdicts.split('|');

  return (
    <group>
      {OPP_SLOT_IDS.map((slot, i) => {
        if (!opponentBoard[slot]) return null;
        const raw = parsed[i];
        const strike = raw.endsWith('w');
        const ok = raw.startsWith('ok');
        const forced = ok && raw.startsWith('okf');
        const code = (ok ? null : raw.replace(/w$/, '')) as Exclude<TargetVerdict, { ok: true }>['code'] | null;
        const [x, y, z] = OPP_SLOT_POSITIONS[slot as OppSlotId];
        const [wx, wy, wz] = OPP_FULL_SLOT_POSITIONS[`C${slot[1]}` as SlotId];
        const lock = ok && hovered === slot;
        return (
          <group key={slot}>
            {ok ? (
              <group position={[x, y + MARK_Y, z]} rotation={[-Math.PI / 2, 0, 0]} scale={lock ? 1.12 : 1}>
                <mesh
                  ref={(m) => void (spin.current[i] = m)}
                  geometry={reticle}
                  material={lock ? solidGold : flashGold}
                  renderOrder={5}
                />
              </group>
            ) : (
              <mesh position={[x, y + MARK_Y, z]} rotation={[-Math.PI / 2, 0, 0]} material={dimMat} renderOrder={5}>
                <planeGeometry args={[BOARD_CARD_WIDTH * 1.04, BOARD_CARD_HEIGHT * 1.04]} />
              </mesh>
            )}
            {(forced || (code && TARGET_BLOCK_LABEL[code])) && (
              <Billboard position={[x, y + 0.1, z]}>
                <Text
                  fontSize={0.085}
                  fontWeight={800}
                  color={forced ? GOLD : '#c9ced8'}
                  outlineWidth={0.01}
                  outlineColor="#05080b"
                  anchorX="center"
                  anchorY="middle"
                  letterSpacing={0.06}
                  renderOrder={24}
                  material-depthTest={false}
                >
                  {forced ? 'MUST' : TARGET_BLOCK_LABEL[code!]}
                </Text>
              </Billboard>
            )}
            {strike && (
              <mesh
                geometry={weaponFrame}
                material={flashCyan}
                position={[wx, wy + MARK_Y, wz]}
                rotation={[-Math.PI / 2, 0, 0]}
                renderOrder={5}
              />
            )}
          </group>
        );
      })}
    </group>
  );
}
