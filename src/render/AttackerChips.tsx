import { Billboard, RoundedBox, Text } from '@react-three/drei';
import { useGameStore } from '../state/useGameStore';
import { SLOT_POSITIONS } from '../board/boardConfig';
import { attackBlockReason } from '../state/combatStats';
import { attackerState } from '../state/targetLegality';
import type { SlotId } from '../state/types';

/**
 * Battle-phase status chip on each of your Heroes, so it's obvious at a glance
 * who can still attack and why not:
 *   READY (gold) · AIMING (white) · LOCKED (solid gold) · reason (grey).
 * Motion stays on the column frame / arcs; chips are static labels.
 */

const SLOTS: SlotId[] = ['A1', 'A2', 'A3', 'A4'];

const STYLE = {
  ready: { bg: '#2a1f06', fg: '#ffcf3f' },
  aiming: { bg: '#2a2a2a', fg: '#ffffff' },
  declared: { bg: '#ffcf3f', fg: '#1a1206' },
  blocked: { bg: '#15181e', fg: '#8a919e' },
} as const;

export function AttackerChips() {
  const key = useGameStore((s) =>
    s.activePlayer === 'player' && s.phase === 'battle' && !s.winner
      ? SLOTS.map((a) => {
          const st = attackerState(s, a);
          if (!st) return '';
          return st === 'blocked' ? `blocked:${attackBlockReason(s, 'player', a)}` : st;
        }).join('|')
      : '',
  );
  if (!key) return null;
  const parts = key.split('|');

  return (
    <group>
      {SLOTS.map((slot, i) => {
        const raw = parts[i];
        if (!raw) return null;
        const [state, reason] = raw.split(':') as [keyof typeof STYLE, string | undefined];
        const label = state === 'blocked' ? (reason ?? '').toUpperCase() : state === 'declared' ? 'LOCKED' : state.toUpperCase();
        const st = STYLE[state];
        const w = 0.07 + label.length * 0.052;
        const [x, y, z] = SLOT_POSITIONS[slot];
        return (
          <Billboard key={slot} position={[x, y + 0.14, z + 0.2]}>
            <RoundedBox args={[w, 0.12, 0.01]} radius={0.04} smoothness={3} renderOrder={18}>
              <meshBasicMaterial color={st.bg} depthTest={false} transparent opacity={0.92} />
            </RoundedBox>
            <Text
              position-z={0.01}
              fontSize={0.072}
              fontWeight={800}
              letterSpacing={0.08}
              color={st.fg}
              anchorX="center"
              anchorY="middle"
              renderOrder={19}
              material-depthTest={false}
            >
              {label}
            </Text>
          </Billboard>
        );
      })}
    </group>
  );
}
