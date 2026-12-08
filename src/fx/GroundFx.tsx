import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { AdditiveBlending, Color, ShaderMaterial, type Mesh } from 'three';
import { MAX_SHOCKWAVES, shockwaves, stepShockwaves } from './shockwaves';
import { easeOutCubic } from './easing';

/**
 * Draws the shockwave pool as flat additive rings lying on the mat: a bright
 * core flash at the instant of impact, then a thin crisp ring racing outward
 * and thinning as it fades — reads as weight hitting the table.
 */

const vert = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv * 2.0 - 1.0;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const frag = /* glsl */ `
  uniform vec3 uColor;
  uniform float uT;
  varying vec2 vUv;
  void main() {
    float r = length(vUv);
    float grow = 1.0 - pow(1.0 - uT, 3.0);
    float ringR = mix(0.12, 0.96, grow);
    float width = mix(0.06, 0.02, uT);
    float ring = exp(-pow((r - ringR) / width, 2.0));
    float fade = pow(1.0 - uT, 1.6);
    float core = exp(-r * r * 14.0) * pow(max(0.0, 1.0 - uT * 3.5), 2.0);
    float inner = smoothstep(ringR, 0.0, r) * 0.18 * fade;
    gl_FragColor = vec4(uColor * (ring * fade + core * 1.1 + inner), 1.0);
  }
`;

export function GroundFx() {
  const meshes = useRef<(Mesh | null)[]>([]);
  const materials = useMemo(
    () =>
      Array.from(
        { length: MAX_SHOCKWAVES },
        () =>
          new ShaderMaterial({
            vertexShader: vert,
            fragmentShader: frag,
            uniforms: { uColor: { value: new Color() }, uT: { value: 0 } },
            transparent: true,
            depthWrite: false,
            blending: AdditiveBlending,
            toneMapped: false,
          }),
      ),
    [],
  );

  useFrame((_, dt) => {
    stepShockwaves(Math.min(dt, 0.05));
    for (let i = 0; i < MAX_SHOCKWAVES; i++) {
      const mesh = meshes.current[i];
      if (!mesh) continue;
      const w = shockwaves[i];
      mesh.visible = !!w;
      if (!w) continue;
      const t = w.age / w.duration;
      const s = w.radius * (0.85 + 0.15 * easeOutCubic(t));
      // Just above the mat but under the landed card, so it rims the card.
      mesh.position.set(w.x, 0.004, w.z);
      mesh.scale.set(s, s, 1);
      const u = materials[i].uniforms;
      (u.uColor.value as Color).setRGB(w.color[0], w.color[1], w.color[2]);
      u.uT.value = t;
    }
  });

  return (
    <>
      {materials.map((m, i) => (
        <mesh
          key={i}
          ref={(el) => {
            meshes.current[i] = el;
          }}
          rotation={[-Math.PI / 2, 0, 0]}
          material={m}
          visible={false}
          renderOrder={15}
          frustumCulled={false}
        >
          <planeGeometry args={[2, 2]} />
        </mesh>
      ))}
    </>
  );
}
