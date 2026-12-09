import { useGameStore } from '../state/useGameStore';
import { BoardView } from './BoardView';
import { SlotView } from './SlotView';
import { CardEntity } from './CardEntity';
import { AZoneStats } from './AZoneStats';
import { SummonFx } from '../fx/SummonFx';
import { ResolutionDice } from './ResolutionDice';
import { OutcomePopups } from './OutcomePopups';
import { DamagePopups } from './DamagePopups';
import { CounterBadges } from './CounterBadges';
import { DestructionFx } from './DestructionFx';
import { OpponentBoard } from './OpponentBoard';
import { OpponentField } from './OpponentField';
import { OpponentHand } from './OpponentHand';
import { TargetingArrows } from './TargetingArrows';
import { AttackReadyFrames } from './AttackReadyFrames';
import { AttackerChips } from './AttackerChips';
import { FieldTurnHighlight } from './FieldTurnHighlight';
import { ThreeBridge } from './ThreeBridge';
import { DeckCounts } from './DeckCounts';
import { ParticleLayer } from '../fx/particles/ParticleLayer';
import { CameraShake } from '../fx/CameraShake';
import { PostFx } from '../fx/PostFx';
import { GroundFx } from '../fx/GroundFx';
import { LandingFx } from '../fx/LandingFx';
import { CombatFx } from '../fx/CombatFx';
import { useFxSettings } from '../fx/fxSettings';

/**
 * Phase 1 scene composition. Lights + playmat + slots + one CardEntity per card
 * + the opening-deal controller. Pointer input is handled at the DOM level by
 * PointerControls (see App), not by in-scene R3F handlers.
 * The scene only subscribes to state and renders; it never mutates state except
 * through the input/action layer.
 */
export function GameScene() {
  const cardsById = useGameStore((s) => s.cardsById);
  const cardIds = Object.keys(cardsById);
  const highQuality = useFxSettings((s) => s.quality === 'high');
  // Performance tier: no shadow pass, so lift the fill a little to keep the
  // field as bright as the shadowed look.
  const shadows = useFxSettings((s) => s.quality !== 'performance');

  return (
    <>
      <ThreeBridge />
      <hemisphereLight args={['#c8dcff', '#2a2014', shadows ? 0.7 : 0.85]} />
      <ambientLight intensity={shadows ? 0.25 : 0.4} />
      {/* Warm key light (casts the card shadows on Standard/High). */}
      <directionalLight
        key={highQuality ? 'key-hi' : 'key-std'}
        position={[3.5, 8, 5]}
        intensity={shadows ? 1.35 : 1.5}
        color="#fff1de"
        castShadow={shadows}
        shadow-mapSize={highQuality ? [2048, 2048] : [1024, 1024]}
        shadow-radius={3}
        shadow-camera-left={-8}
        shadow-camera-right={8}
        shadow-camera-top={8}
        shadow-camera-bottom={-8}
        shadow-bias={-0.0004}
      />
      {/* Cool rim from the far side so card edges and metal frames catch light. */}
      <directionalLight position={[-4, 5, -7]} intensity={0.55} color="#7fb4ff" />
      <BoardView />
      <FieldTurnHighlight />
      <AttackReadyFrames />
      <AttackerChips />
      <SlotView />
      <OpponentField />
      <OpponentHand />
      <OpponentBoard />
      {cardIds.map((id) => (
        <CardEntity key={id} cardId={id} />
      ))}
      <AZoneStats />
      <SummonFx />
      <TargetingArrows />
      <ResolutionDice />
      <OutcomePopups />
      <DamagePopups />
      <CounterBadges />
      <DeckCounts />
      <DestructionFx />
      <GroundFx />
      <LandingFx />
      <CombatFx />
      <ParticleLayer layer="normal" />
      <ParticleLayer layer="additive" />
      <CameraShake />
      {highQuality && !location.search.includes('nofx') ? <PostFx /> : null}
    </>
  );
}
