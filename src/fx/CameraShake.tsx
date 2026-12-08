import { useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { decayTrauma, shakeOffset } from './shake';
import { shakeScale } from './fxSettings';

/**
 * Animation polish — applies trauma shake to the camera as a pure offset on top
 * of its resting transform, removing last frame's offset first so the base
 * camera pose never drifts.
 */
export function CameraShake() {
  const camera = useThree((s) => s.camera);
  const applied = useRef({ x: 0, y: 0, roll: 0 });

  useFrame(({ clock }, delta) => {
    const a = applied.current;
    camera.position.x -= a.x;
    camera.position.y -= a.y;
    camera.rotation.z -= a.roll;

    const level = decayTrauma(Math.min(delta, 0.1)) * shakeScale();
    const o = level > 0 ? shakeOffset(level, clock.elapsedTime) : { x: 0, y: 0, roll: 0 };
    camera.position.x += o.x;
    camera.position.y += o.y;
    camera.rotation.z += o.roll;
    applied.current = o;
  });

  return null;
}
