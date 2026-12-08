import { useMemo, useRef, type ReactNode } from 'react';
import { useFrame } from '@react-three/fiber';
import { RoundedBox } from '@react-three/drei';
import { AdditiveBlending, CanvasTexture, Vector3, type Group, type Mesh, type MeshBasicMaterial, type MeshStandardMaterial } from 'three';
import { CARD_HEIGHT, CARD_THICKNESS, CARD_WIDTH } from '../board/boardConfig';
import { flashValue } from '../fx/flash';
import { useFxSettings } from '../fx/fxSettings';

/**
 * Tier 4 hand polish. The hovered hand card tilts toward the cursor with a
 * soft glare that tracks it (the "holding a real card" feel), and a playable
 * card's rim flashes gold on the shared flash clock (flashing = you can act).
 */

const MAX_TILT = 0.2; // radians at the card's edge
const TILT_DAMP = 14; // 1/s — critically-damped feel, no wobble
const GLARE_Z = CARD_THICKNESS / 2 + 0.004;

// One window listener for the whole hand: client-space pointer position.
const pointer = { x: -1e4, y: -1e4 };
if (typeof window !== 'undefined') {
  window.addEventListener(
    'pointermove',
    (e) => {
      pointer.x = e.clientX;
      pointer.y = e.clientY;
    },
    { passive: true },
  );
}

let glareCanvas: HTMLCanvasElement | null = null;
function glareImage(): HTMLCanvasElement {
  if (glareCanvas) return glareCanvas;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,248,230,1)');
  grad.addColorStop(0.35, 'rgba(255,240,210,0.35)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  glareCanvas = c;
  return c;
}

const _c = new Vector3();
const _e = new Vector3();
const clamp1 = (v: number) => Math.max(-1, Math.min(1, v));

export function HandTilt({ active, children }: { active: boolean; children: ReactNode }) {
  const group = useRef<Group>(null);
  const glare = useRef<Mesh>(null);
  const tex = useMemo(() => {
    if (typeof document === 'undefined') return null;
    const t = new CanvasTexture(glareImage());
    t.repeat.set(0.5, 0.5);
    return t;
  }, []);

  useFrame((st, dt) => {
    const g = group.current;
    if (!g) return;
    let tx = 0;
    let ty = 0;
    let gx = 0;
    let gy = 0;
    const on = active && !useFxSettings.getState().reducedMotion;
    if (!on && Math.abs(g.rotation.x) + Math.abs(g.rotation.y) < 1e-4) {
      if (g.rotation.x !== 0 || g.rotation.y !== 0) g.rotation.set(0, 0, 0);
      if (glare.current) glare.current.visible = false;
      return;
    }
    if (on) {
      const rect = st.gl.domElement.getBoundingClientRect();
      const px = ((pointer.x - rect.left) / rect.width) * 2 - 1;
      const py = -((pointer.y - rect.top) / rect.height) * 2 + 1;
      // Card centre and its half-extents in NDC, measured on the untilted card.
      const rx = g.rotation.x;
      const ry = g.rotation.y;
      g.rotation.set(0, 0, 0);
      g.updateWorldMatrix(true, false);
      g.localToWorld(_c.set(0, 0, 0)).project(st.camera);
      g.localToWorld(_e.set(CARD_WIDTH / 2, CARD_HEIGHT / 2, 0)).project(st.camera);
      g.rotation.set(rx, ry, 0);
      const sx = Math.max(1e-3, Math.abs(_e.x - _c.x));
      const sy = Math.max(1e-3, Math.abs(_e.y - _c.y));
      gx = clamp1((px - _c.x) / sx);
      gy = clamp1((py - _c.y) / sy);
      // The side under the cursor presses away from the viewer.
      ty = gx * MAX_TILT;
      tx = -gy * MAX_TILT;
    }
    const k = 1 - Math.exp(-dt * TILT_DAMP);
    g.rotation.x += (tx - g.rotation.x) * k;
    g.rotation.y += (ty - g.rotation.y) * k;

    const m = glare.current;
    if (m && tex) {
      const strength = Math.min(1, (Math.abs(g.rotation.x) + Math.abs(g.rotation.y)) / (MAX_TILT * 0.6));
      m.visible = on || strength > 0.02;
      // Highlight sits under the cursor; the texture offset slides the hotspot.
      tex.offset.set(0.25 - gx * 0.25, 0.25 - gy * 0.25);
      (m.material as MeshBasicMaterial).opacity = 0.28 * (on ? 1 : strength);
    }
  });

  return (
    <group ref={group}>
      {children}
      {tex && (
        <mesh ref={glare} position={[0, 0, GLARE_Z]} visible={false} raycast={() => null} renderOrder={4}>
          <planeGeometry args={[CARD_WIDTH * 0.98, CARD_HEIGHT * 0.98]} />
          <meshBasicMaterial map={tex} transparent opacity={0} blending={AdditiveBlending} depthWrite={false} toneMapped={false} />
        </mesh>
      )}
    </group>
  );
}

/** Gold rim that flashes on the shared clock while a hand card can be played. */
const RIM = 0.045;
export function PlayableRim() {
  const mat = useRef<MeshStandardMaterial>(null);
  useFrame(() => {
    if (mat.current) mat.current.emissiveIntensity = flashValue(0.35, 2.1);
  });
  return (
    <RoundedBox
      args={[CARD_WIDTH + RIM, CARD_HEIGHT + RIM, CARD_THICKNESS * 0.9]}
      radius={0.04}
      smoothness={4}
      raycast={() => null}
    >
      <meshStandardMaterial ref={mat} color="#2e2200" emissive="#ffcf4a" emissiveIntensity={1} toneMapped={false} />
    </RoundedBox>
  );
}
