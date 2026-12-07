import { Edges, Text } from '@react-three/drei';
import { BOARD_CARD_HEIGHT, BOARD_CARD_WIDTH } from '../board/boardConfig';
import { getSlotTexture, type SlotVariant } from './boardTextures';

const FALLBACK: Record<SlotVariant, { fill: string; edge: string; text: string }> = {
  player: { fill: '#0e211d', edge: '#3a5148', text: '#5f7a70' },
  highlight: { fill: '#5a4a12', edge: '#ffcf3f', text: '#ffe38a' },
  opponent: { fill: '#211018', edge: '#5a3a48', text: '#7a5f6b' },
};

/** One flat, upright-labelled deployment pad lying on the board plane. Uses the
 *  painted slot texture, or plain outline + text when canvas is unavailable. */
export function SlotPad({ label, variant }: { label: string; variant: SlotVariant }) {
  const tex = getSlotTexture(label, variant);
  const size: [number, number] = [BOARD_CARD_WIDTH * 1.12, BOARD_CARD_HEIGHT * 1.12];
  if (tex) {
    return (
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={size} />
        <meshBasicMaterial
          map={tex}
          transparent
          depthWrite={false}
          toneMapped={variant !== 'highlight'}
        />
      </mesh>
    );
  }
  const f = FALLBACK[variant];
  return (
    <>
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={size} />
        <meshStandardMaterial color={f.fill} transparent opacity={variant === 'highlight' ? 0.55 : 0.28} />
        <Edges scale={1} threshold={15} color={f.edge} />
      </mesh>
      <Text
        position={[0, 0.002, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        fontSize={label.length <= 1 ? 0.16 : 0.12}
        color={f.text}
        anchorX="center"
        anchorY="middle"
      >
        {label}
      </Text>
    </>
  );
}
