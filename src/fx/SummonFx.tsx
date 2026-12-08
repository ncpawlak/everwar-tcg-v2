import { useEffect, useMemo, useRef } from 'react';
import { Billboard } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { AdditiveBlending, Color, ShaderMaterial, type Group } from 'three';
import { useGameStore } from '../state/useGameStore';
import { SUMMON_SHOWCASE_POSITION } from '../board/layout';
import { CAMERA_POSITION } from '../board/boardConfig';
import { burst } from './particles/burst';
import { easeOutExpo, clamp01 } from './easing';

/**
 * Animation polish — summon reveal backdrop (replaces the flat gold ripple).
 * While a card is showcased, a slowly turning burst of god-rays and a warm
 * backlight bloom behind it, motes drift up around it, and a bright flash
 * punctuates the instant it appears. Player summons are gold; opponent
 * reveals are crimson so ownership reads at a glance. Fades out (rather than
 * cutting) when the card leaves for its slot.
 */

const PLAYER_COLOR = new Color('#ffcf5a');
const OPP_COLOR = new Color('#ff5a48');

const FADE_IN_S = 0.18;
const FADE_OUT_S = 0.3;

const vert = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv * 2.0 - 1.0;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const frag = /* glsl */ `
  uniform vec3 uColor;
  uniform float uTime;
  uniform float uIntensity;
  uniform float uFlash;
  varying vec2 vUv;
  void main() {
    float r = length(vUv);
    float a = atan(vUv.y, vUv.x);
    // Two counter-rotating ray sets with irregular widths read as volumetric.
    float r1 = pow(0.5 + 0.5 * sin(a * 9.0 + uTime * 0.45 + sin(a * 3.0) * 1.6), 7.0);
    float r2 = pow(0.5 + 0.5 * sin(a * 14.0 - uTime * 0.3 + 1.7), 12.0);
    float rays = (r1 * 0.8 + r2 * 0.5) * pow(smoothstep(1.0, 0.15, r), 1.6) * smoothstep(0.05, 0.3, r);
    float glow = exp(-r * r * 7.0);
    float flash = exp(-r * r * 3.0) * uFlash;
    vec3 col = uColor * (rays * 0.42 + glow * 0.9) * uIntensity + vec3(1.0, 0.95, 0.85) * flash;
    gl_FragColor = vec4(col, 1.0);
  }
`;

/** Rays sit just behind the showcased card (further from the camera). */
const RAYS_POSITION = (() => {
  const d = SUMMON_SHOWCASE_POSITION.map((v, i) => v - CAMERA_POSITION[i]);
  const len = Math.hypot(d[0], d[1], d[2]);
  return SUMMON_SHOWCASE_POSITION.map((v, i) => v + (d[i] / len) * 0.6) as [number, number, number];
})();

interface Reveal {
  start: number;
  end: number | null;
}

export function SummonFx() {
  const summonId = useGameStore((s) => s.summon?.cardId ?? null);
  const oppId = useGameStore((s) => s.oppSummon?.cardId ?? null);
  const activeId = summonId ?? oppId;
  const isOpp = !summonId && !!oppId;

  const group = useRef<Group>(null);
  const reveal = useRef<Reveal | null>(null);
  const clock = useRef(0);

  const material = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: vert,
        fragmentShader: frag,
        uniforms: {
          uColor: { value: PLAYER_COLOR.clone().multiplyScalar(1.15) },
          uTime: { value: 0 },
          uIntensity: { value: 0 },
          uFlash: { value: 0 },
        },
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        toneMapped: false,
      }),
    [],
  );

  useEffect(() => {
    if (activeId) {
      reveal.current = { start: clock.current, end: null };
      (material.uniforms.uColor.value as Color).copy(isOpp ? OPP_COLOR : PLAYER_COLOR).multiplyScalar(1.15);
      burst('summonMotes', SUMMON_SHOWCASE_POSITION);
    } else if (reveal.current && reveal.current.end === null) {
      reveal.current.end = clock.current;
    }
  }, [activeId, isOpp, material]);

  useFrame((_, dt) => {
    clock.current += Math.min(dt, 0.05);
    const now = clock.current;
    const r = reveal.current;
    const g = group.current;
    if (!g) return;
    if (!r || (r.end !== null && now - r.end > FADE_OUT_S)) {
      g.visible = false;
      return;
    }
    g.visible = true;
    const age = now - r.start;
    const fadeIn = easeOutExpo(clamp01(age / FADE_IN_S));
    const fadeOut = r.end === null ? 1 : 1 - clamp01((now - r.end) / FADE_OUT_S);
    material.uniforms.uTime.value = now;
    material.uniforms.uIntensity.value = fadeIn * fadeOut;
    material.uniforms.uFlash.value = 1.6 * Math.exp(-age * 9);
    const s = 0.85 + 0.15 * fadeIn;
    g.scale.set(s, s, s);
  });

  return (
    <Billboard position={RAYS_POSITION}>
      <group ref={group} visible={false}>
        <mesh material={material} renderOrder={1} frustumCulled={false}>
          <planeGeometry args={[5.6, 5.6]} />
        </mesh>
      </group>
    </Billboard>
  );
}
