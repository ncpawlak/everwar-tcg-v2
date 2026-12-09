import { useEffect, useState, type CSSProperties } from 'react';
import { useGameStore } from '../state/useGameStore';
import { parseAbility } from '../abilities/parseAbility';
import { costOptions, costPick, maxTargets, needsTarget, targetOptions } from '../cards/activationEngine';
import type { AbilityIR } from '../abilities/abilityIR';
import { FRAME, TYPE_ACCENT, TYPE_LABEL } from '../cards/cardTheme';
import type { Card, CardId } from '../state/types';
import { CardFaceTile, CardThumb, EmptyNote, HeaderReadout, TacButton, TacticalPanel, TileGrid, cardLocation } from './tacticalUi';

/**
 * One- or two-step resolver for activated abilities that need player selection
 * (e.g. Quick Reload, Sunrise Ambush, By Any Means, Dictate Call-In). Opens
 * when `abilityTargeting` is set. Options and limits come from the shared
 * activation engine, so they match exactly what the CPU may pick.
 *
 *  - `cost` step: pick the Hand / Replen / field card(s) the cost moves.
 *  - `target` step: pick the Hero (or card) the effect applies to.
 *
 * Each step is select-then-confirm: click a card to inspect it, then Confirm.
 * The cost is only spent when the ability resolves, so Cancel aborts cleanly —
 * except after a reveal (Dictate Call-In), where Cancel / Escape resolves it
 * with no pick and the revealed cards go to Replen. Marked `data-ui-overlay`
 * so PointerControls ignores clicks on it.
 */
export function AbilityTargetModal() {
  const s = useGameStore((st) => st);
  const at = s.abilityTargeting;
  const chooseAbilityCost = s.chooseAbilityCost;
  const chooseAbilityTargets = s.chooseAbilityTargets;
  const cancel = s.cancelAbilityTargeting;

  const [picks, setPicks] = useState<CardId[]>([]);
  const [revealSeen, setRevealSeen] = useState(false);

  // Reset the pick whenever the step (or the whole flow) changes.
  const step = at?.step ?? null;
  useEffect(() => {
    setPicks([]);
    setRevealSeen(false);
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
  const source = s.cardsById[at.sourceCardId];
  if (!source || !source.abilities) return null;
  const ir = parseAbility(source.abilities[at.abilityIndex]);
  const lookup = (id: CardId): Card | undefined => s.cardsById[id] ?? s.opponentCards[id];

  const isCost = at.step === 'cost';
  const cost = costPick(ir);
  const reveal = !isCost && ir.effect.kind === 'revealSetFromDeck';
  const totalSteps = (cost ? 1 : 0) + (needsTarget(ir) ? 1 : 0);
  const stepNo = isCost || !cost ? 1 : 2;
  const copy = isCost ? costCopy(ir) : targetCopy(ir);
  const maxPicks = isCost ? cost?.max ?? 1 : maxTargets(ir);
  const minPicks = isCost ? cost?.min ?? 1 : 1;
  const optionIds = isCost ? costOptions(s, 'player', at.sourceCardId, ir) : targetOptions(s, 'player', at.sourceCardId, ir);
  const tiles = optionIds.map(lookup).filter((c): c is Card => Boolean(c));

  let subtitle =
    maxPicks > 1
      ? `Select ${minPicks < maxPicks ? `${minPicks === 0 ? 'up to' : `${minPicks}–`}${maxPicks}` : maxPicks} cards, then Confirm to ${copy.verb}.`
      : `Click a card to inspect it, then Confirm to ${copy.verb}.`;
  if (reveal && ir.effect.kind === 'revealSetFromDeck') {
    const revealed = s.deck.slice(Math.max(0, s.deck.length - ir.effect.count));
    if (!revealSeen) {
      const cards = [...revealed].reverse().map(lookup).filter((c): c is Card => Boolean(c));
      return (
        <RevealStep
          kicker="Activated Ability · Reveal"
          title={at.abilityName}
          accent="#ffb020"
          cards={cards}
          pickable={optionIds}
          note={tiles.length ? 'Pulsing cards can be Normal Set next; the rest go to Replen.' : 'None can be Set; they all go to Replen.'}
          onContinue={() => setRevealSeen(true)}
        />
      );
    }
    const others = revealed.filter((id) => !optionIds.includes(id)).map((id) => lookup(id)?.name);
    subtitle = `Revealed the top ${revealed.length} cards. ${tiles.length ? 'Pick 1 to Normal Set; the rest go to Replen.' : 'Nothing can be Set; they all go to Replen.'}${others.length ? ` Also revealed: ${others.join(', ')}.` : ''}`;
  }

  const selected = picks[picks.length - 1] ?? null;
  const selectedCard = selected ? lookup(selected) ?? null : null;
  const pick = (id: CardId) =>
    setPicks((cur) =>
      maxPicks <= 1
        ? [id]
        : cur.includes(id)
          ? cur.filter((x) => x !== id)
          : [...cur, id].slice(-maxPicks),
    );
  const confirm = () => {
    if (picks.length < Math.max(1, minPicks)) return;
    if (isCost) chooseAbilityCost(picks);
    else chooseAbilityTargets(picks);
  };

  return (
    <TacticalPanel
      kicker={`Activated Ability · ${isCost ? 'Pay Cost' : reveal ? 'Reveal' : 'Select Target'}`}
      title={at.abilityName}
      accent="#ffb020"
      onBackdrop={() => cancel()}
      right={<HeaderReadout>{`${stepNo}/${totalSteps}`}</HeaderReadout>}
      subtitle={subtitle}
      footer={
        <>
          <TacButton variant="ghost" onClick={() => cancel()}>
            {reveal ? 'Send All to Replen' : 'Cancel'}
          </TacButton>
          <TacButton disabled={picks.length < Math.max(1, minPicks)} onClick={confirm}>
            {copy.button}
          </TacButton>
        </>
      }
    >
      {tiles.length === 0 ? (
        <EmptyNote>{isCost ? 'No cards to pay the cost.' : reveal ? 'No Hero can be Set.' : 'No legal targets.'}</EmptyNote>
      ) : (
        <TileGrid columns={4}>
          {tiles.map((c) => (
            <CardFaceTile key={c.id} card={c} location={cardLocation(s, c.id)} selected={picks.includes(c.id)} onClick={() => pick(c.id)} />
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
  const where = useWhere();
  const [selected, setSelected] = useState<CardId | null>(null);

  useEffect(() => {
    setSelected(null);
  }, [ch?.sourceCardId, ch?.abilityIndex, ch?.options]);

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
  const reorder = ir.effect.kind === 'peekDeckTop';
  const lookup = (id: CardId) => cardsById[id] ?? opponentCards[id];
  const tiles = ch.options.map(lookup).filter((c): c is Card => Boolean(c));
  const selectedCard = selected ? lookup(selected) ?? null : null;
  const placed = (ch.ordered ?? []).length;
  const verb = reorder
    ? `place it as draw #${placed + 1} (Skip keeps the rest in their current order)`
    : enemy
      ? "send it from your opponent's field to Replen"
      : 'add it to your Hand';
  const button = reorder ? 'Place Next' : enemy ? 'Send to Replen' : 'Add to Hand';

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
          <CardFaceTile key={c.id} card={c} location={where(c.id)} selected={selected === c.id} onClick={() => setSelected(c.id)} />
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
  const where = useWhere();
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
          <CardFaceTile key={c.id} card={c} location={where(c.id)} selected={selected === c.id} onClick={() => setSelected(c.id)} />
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
  const where = useWhere();
  const [selected, setSelected] = useState<CardId | null>(null);
  const [revealSeen, setRevealSeen] = useState(false);

  useEffect(() => {
    setSelected(null);
    setRevealSeen(false);
  }, [sc?.sourceCardId, sc?.stepIndex, sc?.kind]);

  if (!sc) return null;
  const lookup = (id: CardId): Card | undefined => cardsById[id] ?? opponentCards[id];
  const source = cardsById[sc.sourceCardId];
  const tiles = sc.options.map(lookup).filter((c): c is Card => Boolean(c));
  const selectedCard = selected ? lookup(selected) ?? null : null;
  const isReveal = sc.kind === 'reveal' || sc.kind === 'revealHeroes';
  if (isReveal && !revealSeen) {
    const cards = (sc.revealed ?? sc.options).map(lookup).filter((c): c is Card => Boolean(c));
    return (
      <RevealStep
        kicker="Reveal"
        title={source?.name ?? 'Ability'}
        accent={TYPE_ACCENT.B}
        cards={cards}
        pickable={sc.options}
        note={sc.options.length ? 'Pulsing cards can be picked next.' : 'None can be picked.'}
        onContinue={() => setRevealSeen(true)}
      />
    );
  }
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
          <CardFaceTile key={c.id} card={c} location={where(c.id)} selected={selected === c.id} onClick={() => setSelected(c.id)} />
        ))}
      </TileGrid>
      {selectedCard && <CardDetail card={selectedCard} />}
    </TacticalPanel>
  );
}

/**
 * A CPU effect revealed cards off its Deck: show them all, the ones it took
 * pulsing. The CPU's turn waits until the player closes this.
 */
export function OpponentRevealModal() {
  const rv = useGameStore((s) => s.opponentReveal);
  const opponentCards = useGameStore((s) => s.opponentCards);
  const close = useGameStore((s) => s.closeOpponentReveal);
  if (!rv) return null;
  const cards = rv.cards.map((id) => opponentCards[id]).filter((c): c is Card => Boolean(c));
  const names = rv.picked.map((id) => opponentCards[id]?.name).filter(Boolean);
  const note = names.length
    ? `CPU took ${names.join(', ')} (pulsing) to ${rv.pickedTo}; the rest go to ${rv.rest}.`
    : `CPU took nothing; they all go to ${rv.rest}.`;
  return (
    <RevealStep
      kicker="CPU Reveal"
      title={`${opponentCards[rv.sourceCardId]?.name ?? 'CPU'} — ${rv.abilityName}`}
      accent={TYPE_ACCENT.B}
      cards={cards}
      pickable={rv.picked}
      note={note}
      onContinue={close}
    />
  );
}

/** Zone lookup for the Hand / Field badge on each pick tile. */
function useWhere() {
  const s = useGameStore((st) => st);
  return (id: CardId) => cardLocation(s, id);
}

/**
 * Step 1 of a "reveal the top X" effect: every revealed card, face-up, with the
 * ones that can be picked next pulsing. Click a card to read it; Continue opens
 * the pick window (step 2).
 */
function RevealStep({
  title,
  kicker,
  accent,
  cards,
  pickable,
  note,
  onContinue,
}: {
  title: string;
  kicker: string;
  accent: string;
  cards: Card[];
  pickable: CardId[];
  note: string;
  onContinue: () => void;
}) {
  const [inspect, setInspect] = useState<CardId | null>(null);
  const shown = cards.find((c) => c.id === inspect) ?? null;
  return (
    <TacticalPanel
      kicker={kicker}
      title={title}
      accent={accent}
      subtitle={`Revealed ${cards.length} card${cards.length === 1 ? '' : 's'}. ${note}`}
      footer={<TacButton onClick={onContinue}>Continue</TacButton>}
    >
      <TileGrid columns={4}>
        {cards.map((c) => (
          <CardFaceTile
            key={c.id}
            card={c}
            alert={pickable.includes(c.id)}
            selected={inspect === c.id}
            onClick={() => setInspect(c.id)}
          />
        ))}
      </TileGrid>
      {shown && <CardDetail card={shown} />}
    </TacticalPanel>
  );
}

/** Prompt + button copy for the cost step. */
function costCopy(ir: AbilityIR): { verb: string; button: string } {
  switch (ir.cost?.kind) {
    case 'discardHand':
      return { verb: 'discard from your Hand', button: 'Discard' };
    case 'destroyOtherAlly':
      return { verb: 'destroy that Hero', button: 'Destroy' };
    case 'sendAllyToReplen':
      return { verb: 'send that Hero to Replen', button: 'Send to Replen' };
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
    case 'revealSetFromDeck':
      return { verb: 'Normal Set it', button: 'Set Hero' };
    case 'enemyStatDebuff':
      return {
        verb: `give them ${ir.effect.amount} ${ir.effect.stat.toUpperCase()} during your opponent's next turn`,
        button: 'Apply Debuff',
      };
    case 'markEnemy':
      return { verb: `mark it — your Heroes gain +${ir.effect.amount} ACC attacking it this turn`, button: 'Mark Target' };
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
