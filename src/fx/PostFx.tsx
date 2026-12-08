import { Bloom, EffectComposer, ToneMapping, Vignette } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';

/**
 * Animation polish — post stack. Bloom only catches pixels brighter than 1.0,
 * so ordinary cards and the mat (tone-mapped, ≤ 1) stay crisp while FX authored
 * with HDR colors (`toneMapped={false}`, intensity > 1) glow.
 *
 * EffectComposer disables the renderer's own tone mapping while it runs, so the
 * ACES pass at the end restores the scene's original look. MSAA (not SMAA) keeps
 * card text sharp. Append `?nofx` to the URL to compare against the raw render.
 */
export function PostFx() {
  return (
    <EffectComposer multisampling={4}>
      <Bloom mipmapBlur luminanceThreshold={1} luminanceSmoothing={0.2} intensity={0.9} radius={0.7} />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      <Vignette offset={0.32} darkness={0.55} />
    </EffectComposer>
  );
}
