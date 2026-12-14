import { BOARD_Y, MIRROR_CZ } from '../board/boardConfig';
import { getPlaymatTexture, PLAYMAT_SIZE } from './boardTextures';

/** The playmat surface. Sits at the board plane and catches card shadows.
 * Centered on the board's mirror center (MIRROR_CZ) and enlarged so it spans
 * both the player's field and the mirrored opponent field. Painted as a
 * tactical gunmetal hex mat (see boardTextures). */
export function BoardView() {
  const tex = getPlaymatTexture();
  return (
    <mesh
      position={[0, BOARD_Y - 0.011, MIRROR_CZ]}
      rotation={[-Math.PI / 2, 0, 0]}
      receiveShadow
    >
      <planeGeometry args={PLAYMAT_SIZE} />
      {tex ? (
        <meshStandardMaterial map={tex} roughness={0.82} metalness={0.15} />
      ) : (
        <meshStandardMaterial color="#161c22" roughness={0.9} metalness={0.0} />
      )}
    </mesh>
  );
}
