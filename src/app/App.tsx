import type { CSSProperties } from 'react';
import { Canvas } from '@react-three/fiber';
import { GameScene } from '../render/GameScene';
import { PointerControls } from '../input/PointerControls';
import { InspectionPanel } from '../ui/InspectionPanel';
import { PileSearchHost } from '../ui/PileSearchHost';
import { TributeModal } from '../ui/TributeModal';
import { AbilityTargetModal, OnSetChoiceModal, OpponentRevealModal, SpellChoiceModal, SpellCostModal } from '../ui/AbilityTargetModal';
import { AbilityPromptModal } from '../ui/AbilityPromptModal';
import { CounterPromptModal } from '../ui/CounterPromptModal';
import { CombatPromptModal } from '../ui/CombatPromptModal';
import { RetargetBanner } from '../ui/RetargetBanner';
import { SummonSlotPrompt } from '../ui/SummonSlotPrompt';
import { TurnHud } from '../ui/TurnHud';
import { PhaseBanner } from '../ui/PhaseBanner';
import { ScoreHud } from '../ui/ScoreHud';
import { NoticeToast } from '../ui/NoticeToast';
import { StartScreen } from '../ui/StartScreen';
import { MulliganModal } from '../ui/MulliganModal';
import { CoinFlip } from '../ui/CoinFlip';
import { CAMERA_FOV, CAMERA_POSITION, CAMERA_TARGET } from '../board/boardConfig';
import { FxQualityToggle } from '../ui/FxQualityToggle';
import { useFxSettings } from '../fx/fxSettings';

const VIGNETTE_STYLE: CSSProperties = {
  position: 'absolute',
  inset: 0,
  pointerEvents: 'none',
  background: 'radial-gradient(ellipse at center, transparent 55%, rgba(0, 0, 0, 0.5) 100%)',
};

/**
 * Phase 1 app shell. Mounts the R3F canvas with a fixed angled camera looking
 * down at the playmat (Master-Duel-style depth) and renders the game scene.
 * Pointer input is driven at the DOM level by PointerControls (R3F's own event
 * system is unreliable in some embedded runtimes); it raycasts against the live
 * camera published by ThreeBridge.
 */
export function App() {
  const quality = useFxSettings((s) => s.quality);
  const performance = quality === 'performance';
  return (
    <div style={{ position: 'relative', width: '100vw', height: '100vh' }}>
      <Canvas
        // Standard: plain PCF (softened via shadow-radius) and a lower DPR cap;
        // soft PCF at DPR 1.5 costs ~20% frame rate on integrated GPUs.
        shadows={performance ? false : quality === 'high' ? 'soft' : 'percentage'}
        dpr={performance ? 1 : quality === 'high' ? [1, 1.5] : [1, 1.25]}
        camera={{ position: CAMERA_POSITION, fov: CAMERA_FOV, near: 1, far: 60 }}
        style={{ width: '100%', height: '100%' }}
        onCreated={({ camera }) => camera.lookAt(...CAMERA_TARGET)}
      >
        <color attach="background" args={['#0d1015']} />
        <fog attach="fog" args={['#0d1015', 12, 22]} />
        <GameScene />
      </Canvas>
      {/* Vignette as a free CSS overlay instead of a post-processing pass. */}
      <div style={VIGNETTE_STYLE} />
      <FxQualityToggle />
      <PointerControls />
      <InspectionPanel />
      <PileSearchHost />
      <TurnHud />
      <PhaseBanner />
      <ScoreHud />
      <NoticeToast />
      <TributeModal />
      <AbilityTargetModal />
      <OnSetChoiceModal />
      <SpellCostModal />
      <SpellChoiceModal />
      <OpponentRevealModal />
      <AbilityPromptModal />
      <CounterPromptModal />
      <CombatPromptModal />
      <RetargetBanner />
      <SummonSlotPrompt />
      <MulliganModal />
      <CoinFlip />
      <StartScreen />
    </div>
  );
}
