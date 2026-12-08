import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { flashValue } from './flash';

/**
 * Animation polish — glow materials that follow the UI rule.
 *
 * - {@link useFlashMaterial}: "you can act here" — opacity beats on the shared
 *   flash clock, so every actionable affordance pulses in unison.
 * - {@link useSolidGlowMaterial}: "this is on" — constant, no motion.
 *
 * Both are unlit, additive-friendly and HDR (`intensity` > 1 blooms).
 */

function makeGlow(color: string, intensity: number, opacity: number, additive: boolean) {
  const m = new THREE.MeshBasicMaterial({
    transparent: true,
    opacity,
    toneMapped: false,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
  m.color.set(color).multiplyScalar(intensity);
  return m;
}

export function useFlashMaterial(
  color: string,
  { min = 0.25, max = 1, intensity = 1.6, additive = false } = {},
): THREE.MeshBasicMaterial {
  const material = useMemo(() => makeGlow(color, intensity, max, additive), [color, intensity, max, additive]);
  useEffect(() => () => material.dispose(), [material]);
  useFrame(() => {
    material.opacity = flashValue(min, max);
  });
  return material;
}

export function useSolidGlowMaterial(
  color: string,
  { opacity = 0.85, intensity = 1.2, additive = false } = {},
): THREE.MeshBasicMaterial {
  const material = useMemo(() => makeGlow(color, intensity, opacity, additive), [color, intensity, opacity, additive]);
  useEffect(() => () => material.dispose(), [material]);
  return material;
}
