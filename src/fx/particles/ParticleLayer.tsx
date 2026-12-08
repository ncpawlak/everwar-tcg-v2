import { useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { POOLS } from './burst';
import { particleVisual, stepPool } from './particleSim';
import type { ParticleLayerId } from './presets';

/**
 * Animation polish — draws one particle pool as soft, camera-facing GPU points.
 * Additive layers glow (and bloom via HDR colors); the normal layer is for matte
 * media like dust and smoke.
 */

const VERT = /* glsl */ `
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aAlpha;
  uniform float uScale;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vColor = aColor;
    vAlpha = aAlpha;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = aAlpha > 0.0 ? aSize * uScale / -mv.z : 0.0;
  }
`;

const FRAG = /* glsl */ `
  uniform float uSoft;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0;
    if (r > 1.0) discard;
    float a = pow(1.0 - r, uSoft) * vAlpha;
    gl_FragColor = vec4(vColor, a);
  }
`;

export function ParticleLayer({ layer }: { layer: ParticleLayerId }) {
  const pool = POOLS[layer];
  const { size, viewport, camera } = useThree();

  const geometry = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pool.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aColor', new THREE.BufferAttribute(pool.color, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(pool.capacity), 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(new Float32Array(pool.capacity), 1).setUsage(THREE.DynamicDrawUsage));
    return g;
  }, [pool]);

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: VERT,
        fragmentShader: FRAG,
        uniforms: { uScale: { value: 1 }, uSoft: { value: layer === 'additive' ? 1.6 : 1.1 } },
        transparent: true,
        depthWrite: false,
        blending: layer === 'additive' ? THREE.AdditiveBlending : THREE.NormalBlending,
      }),
    [layer],
  );

  const fov = (camera as THREE.PerspectiveCamera).fov ?? 50;
  material.uniforms.uScale.value = (size.height * viewport.dpr) / (2 * Math.tan((fov * Math.PI) / 360));

  useFrame((_, delta) => {
    const dt = Math.min(delta, 1 / 20);
    stepPool(pool, dt);
    const sizes = geometry.getAttribute('aSize') as THREE.BufferAttribute;
    const alphas = geometry.getAttribute('aAlpha') as THREE.BufferAttribute;
    for (let i = 0; i < pool.capacity; i++) {
      const v = particleVisual(pool, i);
      sizes.array[i] = v.size;
      alphas.array[i] = v.alpha;
    }
    sizes.needsUpdate = true;
    alphas.needsUpdate = true;
    geometry.getAttribute('position').needsUpdate = true;
    geometry.getAttribute('aColor').needsUpdate = true;
  });

  return <points geometry={geometry} material={material} frustumCulled={false} renderOrder={20} />;
}
