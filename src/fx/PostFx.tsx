import { Bloom, EffectComposer, ToneMapping } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';

/**
 * Animation polish — "High" graphics post stack. Bloom only catches pixels
 * brighter than 1.0, so ordinary cards and the mat (tone-mapped, ≤ 1) stay crisp
 * while FX authored with HDR colors (`toneMapped={false}`, intensity > 1) glow.
 *
 * EffectComposer disables the renderer's own tone mapping while it runs, so the
 * ACES pass at the end restores the scene's original look. Light MSAA keeps card
 * text sharp; bloom runs at half resolution since it is a blur anyway. The
 * composer roughly halves frame rate, so it is opt-in (see fxSettings.quality).
 */
export function PostFx() {
  return (
    <EffectComposer multisampling={2}>
      <Bloom
        mipmapBlur
        luminanceThreshold={1}
        luminanceSmoothing={0.2}
        intensity={0.9}
        radius={0.7}
        resolutionScale={0.5}
      />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
    </EffectComposer>
  );
}