import { useEffect, useState, type CSSProperties } from 'react';
import { useGameStore } from '../state/useGameStore';
import { parseAbility } from '../abilities/parseAbility';
import { abilityMaxTargets, abilityNeedsTarget, abilityTargetOptions, abilityZones, costPickZone } from '../abilities/activated';
import type { AbilityIR } from '../abilities/abilityIR';
import { FRAME, TYPE_ACCENT, TYPE_LABEL } from '../cards/cardTheme';
import type { Card, CardId } from '../state/types';
import { CardFaceTile, CardThumb, EmptyNote, HeaderReadout, TacButton, TacticalPanel, TileGrid } from './tacticalUi';

/**
 * One- or two-step resolver for activated abilities that need player selection
 * (e.g. Quick Reload, First Aid Kit, Jackal Reinforcement). Opens when
 * `abilityTargeting` is set.
 *
 *  - `cost` step: pick the Hand / Replen card the ability's cost moves.
 *  - `target` step: pick the Hero (or Graveyard card) the effect applies to.
 *
 * Each step is select-then-confirm: click a card to inspect it (name, stats and
 * full ability text) so the player can read effects that trigger on the move,
 * then Confirm. The cost is only spent when the target is confirmed, so Cancel /
 * backdrop / Escape at either step aborts cleanly. Marked `data-ui-overlay` so
 * PointerControls ignores clicks on it.
 */
export function AbilityTargetModal() {
  const at = useGameStore((s) => s.abilityTargeting);
  const cardsById = useGameStore((s) => s.cardsById);
  const board = useGameStore((s) => s.board);
  const hand = useGameStore((s) => s.hand);
  const replen = useGameStore((s) => s.replen);
  const deck = useGameStore((s) => s.deck);
  const graveyard = useGameStore((s) => s.graveyard);
  const opponentBoard = useGameStore((s) => s.opponentBoard);
  const opponentCards = useGameStore((s) => s.opponentCards);
  const chooseAbilityCost = useGameStore((s) => s.chooseAbilityCost);
  const chooseAbilityTargets = useGameStore((s) => s.chooseAbilityTargets);
  const cancel = useGameStore((s) => s.cancelAbilityTargeting);

  const [picks, setPicks] = useState<CardId[]>([]);

  // Reset the pick whenever the step (or the whole flow) changes.
  const step = at?.step ?? null;
  useEffect(() => {
    setPicks([]);
  }, [step, at?.sourceCardId]);

  useEffect(() => {
    if (!at) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') cancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [at, cancel]);

  if (!at) return null;
  const source = cardsById[at.sourceCardId];
  if (!source || !source.abilities) return null;
  const ir = parseAbility(source.abilities[at.abilityIndex]);

  const zones = abilityZones({ board, cardsById, hand, replen, deck, graveyard, opponentBoard, opponentCards });
  const isCost = at.step === 'cost';
  const costZone = costPickZone(ir);
  const totalSteps = (costZone ? 1 : 0) + (abilityNeedsTarget(ir) ? 1 : 0);
  const stepNo = isCost || !costZone ? 1 : 2;
  const title = at.abilityName;
  const copy = isCost ? costCopy(ir) : targetCopy(ir);
  const maxPicks = isCost ? 1 : abilityMaxTargets(ir);
  const subtitle =
    maxPicks > 1
      ? `Select up to ${maxPicks} cards, then Confirm to ${copy.verb}.`
      : `Click a card to inspect it, then Confirm to ${copy.verb}.`;

  const tiles: Card[] = isCost
    ? (costZone === 'replen' ? replen : hand).map((id) => cardsById[id]).filter((c): c is Card => Boolean(c))
    : abilityTargetOptions(ir, zones, at.sourceCardId);

  const selected = picks[picks.length - 1] ?? null;
  const selectedCard = selected ? cardsById[selected] ?? opponentCards[selected] ?? null : null;
  const pick = (id: CardId) =>
    setPicks((cur) =>
      maxPicks <= 1
        ? [id]
        : cur.includes(id)
          ? cur.filter((x) => x !== id)
          : [...cur, id].slice(-maxPicks),
    );
  const confirm = () => {
    if (!picks.length) return;
    if (isCost) chooseAbilityCost(picks[0]);
    else chooseAbilityTargets(picks);
  };

  return (
    <TacticalPanel
      kicker={`Activated Ability · ${isCost ? 'Pay Cost' : 'Select Target'}`}
      title={title}
      accent="#ffb020"
      onBackdrop={() => cancel()}
      right={<HeaderReadout>{`${stepNo}/${totalSteps}`}</HeaderReadout>}
      subtitle={subtitle}
      footer={
        <>
          <TacButton variant="ghost" onClick={() => cancel()}>
            Cancel
          </TacButton>
          <TacButton disabled={!selected} onClick={confirm}>
            {copy.button}
          </TacButton>
        </>
      }
    >
      {tiles.length === 0 ? (
        <EmptyNote>{isCost ? 'No cards to pay the cost.' : 'No legal targets.'}</EmptyNote>
      ) : (
        <TileGrid columns={4}>
          {tiles.map((c) => (
            <CardFaceTile key={c.id} card={c} selected={picks.includes(c.id)} onClick={() => pick(c.id)} />
          ))}
        </TileGrid>
      )}
      {selectedCard && <CardDetail card={selectedCard} />}
    </TacticalPanel>
  );
}

/**
 * Pick-one resolver for optional On-Set abilities (Field Disruption: an enemy
 * Equipment; Reclaim Ops: an Ability Card in your GY). Opens when `onSetChoice`
 * is set. Skip / backdrop / Escape declines the ability.
 */
export function OnSetChoiceModal() {
  const ch = useGameStore((s) => s.onSetChoice);
  const cardsById = useGameStore((s) => s.cardsById);
  const opponentCards = useGameStore((s) => s.opponentCards);
  const resolve = useGameStore((s) => s.resolveOnSetChoice);
  const [selected, setSelected] = useState<CardId | null>(null);

  useEffect(() => {
    setSelected(null);
  }, [ch?.sourceCardId, ch?.abilityIndex]);

  useEffect(() => {
    if (!ch) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') resolve(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ch, resolve]);

  if (!ch) return null;
  const source = cardsById[ch.sourceCardId];
  const ir = parseAbility(source?.abilities?.[ch.abilityIndex] ?? '');
  const enemy = ir.effect.kind === 'opponentEquipmentToReplen';
  const lookup = (id: CardId) => cardsById[id] ?? opponentCards[id];
  const tiles = ch.options.map(lookup).filter((c): c is Card => Boolean(c));
  const selectedCard = selected ? lookup(selected) ?? null : null;
  const verb = enemy ? "send it from your opponent's field to Replen" : 'add it to your Hand';
  const button = enemy ? 'Send to Replen' : 'Add to Hand';

  return (
    <TacticalPanel
      kicker="On-Set Ability"
      title={ch.abilityName}
      accent="#ffb020"
      onBackdrop={() => resolve(null)}
      subtitle={`Click a card to inspect it, then Confirm to ${verb}.`}
      footer={
        <>
          <TacButton variant="ghost" onClick={() => resolve(null)}>
            Skip
          </TacButton>
          <TacButton disabled={!selected} onClick={() => selected && resolve(selected)}>
            {button}
          </TacButton>
        </>
      }
    >
      <TileGrid columns={4}>
        {tiles.map((c) => (
          <CardFaceTile key={c.id} card={c} selected={selected === c.id} onClick={() => setSelected(c.id)} />
        ))}
      </TileGrid>
      {selectedCard && <CardDetail card={selectedCard} />}
    </TacticalPanel>
  );
}

/**
 * Mandatory Hand-cost pick for an Ability (B) card spell (e.g. Convoy Incoming:
 * "Send 1 card from your Hand to the GY"). Opens when `spellCost` is set. The
 * card is already on the field, so there is no Skip — the rest of the spell
 * resolves once a card is confirmed.
 */
export function SpellCostModal() {
  const sc = useGameStore((s) => s.spellCost);
  const cardsById = useGameStore((s) => s.cardsById);
  const resolve = useGameStore((s) => s.resolveSpellCost);
  const [selected, setSelected] = useState<CardId | null>(null);

  useEffect(() => {
    setSelected(null);
  }, [sc?.sourceCardId]);

  if (!sc) return null;
  const source = cardsById[sc.sourceCardId];
  const tiles = sc.options.map((id) => cardsById[id]).filter((c): c is Card => Boolean(c));
  const selectedCard = selected ? cardsById[selected] ?? null : null;
  const dest = sc.to === 'graveyard' ? 'the GY' : 'Replen';

  return (
    <TacticalPanel
      kicker="Ability Cost"
      title={source?.name ?? 'Ability'}
      accent={TYPE_ACCENT.B}
      subtitle={`Select 1 card from your Hand to send to ${dest}, then Confirm.`}
      footer={
        <TacButton disabled={!selected} onClick={() => selected && resolve(selected)}>
          {sc.to === 'graveyard' ? 'Send to GY' : 'Send to Replen'}
        </TacButton>
      }
    >
      <TileGrid columns={4}>
        {tiles.map((c) => (
          <CardFaceTile key={c.id} card={c} selected={selected === c.id} onClick={() => setSelected(c.id)} />
        ))}
      </TileGrid>
      {selectedCard && <CardDetail card={selectedCard} />}
    </TacticalPanel>
  );
}

/**
 * Pick for a paused B-card spell step (`spellChoice`), e.g. Snowmobile
 * Transport's revealed Hero, Big Weapon Drop's ally, Disarm's enemy Weapon or
 * Unfortunate Standoff's two Heroes. Optional steps can be declined.
 */
export function SpellChoiceModal() {
  const sc = useGameStore((s) => s.spellChoice);
  const cardsById = useGameStore((s) => s.cardsById);
  const opponentCards = useGameStore((s) => s.opponentCards);
  const resolve = useGameStore((s) => s.resolveSpellChoice);
  const [selected, setSelected] = useState<CardId | null>(null);

  useEffect(() => {
    setSelected(null);
  }, [sc?.sourceCardId, sc?.stepIndex, sc?.kind]);

  if (!sc) return null;
  const lookup = (id: CardId): Card | undefined => cardsById[id] ?? opponentCards[id];
  const source = cardsById[sc.sourceCardId];
  const tiles = sc.options.map(lookup).filter((c): c is Card => Boolean(c));
  const selectedCard = selected ? lookup(selected) ?? null : null;
  const isReveal = sc.kind === 'reveal' || sc.kind === 'revealHeroes';
  const others = (sc.revealed ?? []).filter((id) => !sc.options.includes(id)).map((id) => lookup(id)?.name);
  const subtitle = `${sc.prompt}.${others.length ? ` Also revealed: ${others.join(', ')}.` : ''}`;

  return (
    <TacticalPanel
      kicker={isReveal ? 'Reveal' : 'Ability Choice'}
      title={source?.name ?? 'Ability'}
      accent={TYPE_ACCENT.B}
      subtitle={subtitle}
      footer={
        <>
          {sc.optional && (
            <TacButton variant="ghost" onClick={() => resolve(null)}>
              Decline
            </TacButton>
          )}
          <TacButton disabled={!selected} onClick={() => selected && resolve(selected)}>
            {sc.button}
          </TacButton>
        </>
      }
    >
      <TileGrid columns={4}>
        {tiles.map((c) => (
          <CardFaceTile key={c.id} card={c} selected={selected === c.id} onClick={() => setSelected(c.id)} />
        ))}
      </TileGrid>
      {selectedCard && <CardDetail card={selectedCard} />}
    </TacticalPanel>
  );
}

/** Prompt + button copy for the cost step. */
function costCopy(ir: AbilityIR): { verb: string; button: string } {
  switch (ir.cost?.kind) {
    case 'discardHand':
      return { verb: 'discard it from your Hand', button: 'Discard' };
    case 'sendReplenToGraveyard':
      return { verb: 'send it from your Replen to the GY', button: 'Send to GY' };
    default:
      return { verb: 'send it from your Hand to Replen', button: 'Send to Replen' };
  }
}

/** Prompt + button copy for the target step. */
function targetCopy(ir: AbilityIR): { verb: string; button: string } {
  switch (ir.effect.kind) {
    case 'healTarget':
      return { verb: `restore ${ir.effect.amount} HP to it`, button: 'Recover HP' };
    case 'recoverFromGraveyard':
      return { verb: 'send it from your GY to Replen', button: 'Send to Replen' };
    case 'enemyStatDebuff':
      return {
        verb: `give them ${ir.effect.amount} ${ir.effect.stat.toUpperCase()} during your opponent's next turn`,
        button: 'Apply Debuff',
      };
    default:
      return { verb: 'apply the buff', button: 'Apply Buff' };
  }
}

/** Inline readout of the currently-selected card so the player can read its
 *  stats and full ability text before committing. */
function CardDetail({ card }: { card: Card }) {
  const accent = TYPE_ACCENT[card.type];
  return (
    <div style={{ ...DETAIL_STYLE, borderLeftColor: accent }}>
      <CardThumb card={card} height={72} />
      <div style={{ minWidth: 0, flex: 1 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 6, flexWrap: 'wrap' }}>
          <span style={{ fontWeight: 700, fontSize: 14, color: accent, textTransform: 'uppercase', letterSpacing: 0.6 }}>
            {card.name}
          </span>
          <span style={{ fontSize: 11, color: FRAME.inkMute, letterSpacing: 1, textTransform: 'uppercase' }}>
            {TYPE_LABEL[card.type]}
            {card.subType ? ` · ${card.subType}` : ''}
            {card.level != null ? ` · Lv ${card.level}` : ''}
          </span>
        </div>
        {card.type === 'A' && card.abilities && card.abilities.length > 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {card.abilities.map((text, i) => {
              const colon = text.indexOf(':');
              const name = colon > 0 ? text.slice(0, colon) : `Ability ${i + 1}`;
              const body = colon > 0 ? text.slice(colon + 1).trim() : text;
              return (
                <div key={i} style={DETAIL_ABILITY_STYLE}>
                  <span style={{ fontWeight: 700, color: FRAME.brassHi }}>{name}: </span>
                  <span style={{ color: FRAME.inkDim }}>{body}</span>
                </div>
              );
            })}
          </div>
        ) : (
          <div style={DETAIL_ABILITY_STYLE}>
            <span style={{ color: FRAME.inkDim }}>{card.effect ? card.effect : 'No ability text.'}</span>
          </div>
        )}
      </div>
    </div>
  );
}

const DETAIL_STYLE: CSSProperties = {
  display: 'flex',
  gap: 12,
  margin: '0 20px 14px',
  padding: '10px 12px',
  maxHeight: 150,
  overflowY: 'auto',
  background: `${FRAME.metalLo}cc`,
  border: `1px solid ${FRAME.metalHi}66`,
  borderLeft: '3px solid',
};

const DETAIL_ABILITY_STYLE: CSSProperties = {
  fontSize: 12.5,
  lineHeight: 1.4,
};
