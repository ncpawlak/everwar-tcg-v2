import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { useGameStore } from '../state/useGameStore';
import { boardMaterials, setPermissions, tributeSetKind } from '../board/slotRules';
import { FONT_STACK, FRAME, TYPE_ACCENT } from '../cards/cardTheme';
import type { SlotId } from '../state/types';
import { CardFaceTile, CardThumb, EmptyNote, HeaderReadout, TacButton, TacticalPanel, TileGrid } from './tacticalUi';

/**
 * Level-3+ set-material picker (Replen Set / Commit Set). Opens when
 * `pendingTribute` is set (the player dropped a level-3+ Hero onto a legal
 * column). Lists the Heroes currently on the player's board as selectable tiles
 * — reusing the pile-search modal's look — with a running "sum / needed" level
 * counter. Confirm is enabled only when the selected materials' levels reach
 * the pending Hero's level with no spare material. Confirming sends the materials (and their
 * linked C-cards) to the replen pile (Replen Set) or the graveyard (Commit Set,
 * for Commander Heroes) and sets the card. Up to 1 of the selected materials'
 * Equipment may be kept; it moves onto the new Hero once its slot is picked. Cancel / backdrop / Escape aborts and
 * leaves the card in hand.
 *
 * Marked `data-ui-overlay` so PointerControls ignores clicks on it.
 */
export function TributeModal() {
  const pending = useGameStore((s) => s.pendingTribute);
  const board = useGameStore((s) => s.board);
  const cardsById = useGameStore((s) => s.cardsById);
  const heroSetTurn = useGameStore((s) => s.heroSetTurn);
  const turn = useGameStore((s) => s.turn);
  const confirmTributeSummon = useGameStore((s) => s.confirmTributeSummon);
  const cancelTributeSummon = useGameStore((s) => s.cancelTributeSummon);

  const [selected, setSelected] = useState<SlotId[]>([]);
  // C slot of the one material Equipment to keep on the new Hero (optional).
  const [keepSlot, setKeepSlot] = useState<SlotId | null>(null);
  // Step 2 (only when a material carries Equipment): pick 1 to keep, or Skip.
  const [step, setStep] = useState<'materials' | 'equip'>('materials');

  // Reset the selection whenever a new tribute prompt opens.
  const pendingCardId = pending?.cardId ?? null;
  useEffect(() => {
    setSelected([]);
    setKeepSlot(null);
    setStep('materials');
  }, [pendingCardId]);

  useEffect(() => {
    if (!pending) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') cancelTributeSummon();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pending, cancelTributeSummon]);

  const materials = useMemo(
    () => (pending ? boardMaterials(board, cardsById, { heroSetTurn, turn }) : []),
    [pending, board, cardsById, heroSetTurn, turn],
  );

  if (!pending) return null;
  const card = cardsById[pending.cardId];
  if (!card) return null;
  const need = card.level ?? 0;
  // Commander Heroes Commit Set (materials → graveyard); other level-3+ Heroes
  // Replen Set (materials → replen pile).
  const setMethod = card.commander ? 'Commit Set' : 'Replen Set';
  const destination = card.commander ? 'graveyard' : 'replen pile';

  const sum = selected.reduce((acc, slot) => {
    const id = board[slot];
    return acc + (id ? (cardsById[id]?.level ?? 1) : 0);
  }, 0);
  const selectedCards = selected.flatMap((slot) => {
    const id = board[slot];
    const c = id ? cardsById[id] : undefined;
    return c ? [c] : [];
  });
  const ready = tributeSetKind(card, selectedCards) !== null;
  const altRules = setPermissions(card)
    .filter((p) => p.materials && p.setKind !== 'normal')
    .map((p) => `${p.materials!.count} ${p.materials!.subType ?? ''} Hero${p.materials!.count > 1 ? 'es' : ''}`.replace(/\s+/g, ' '));

  const toggle = (slot: SlotId) => {
    if (selected.includes(slot) && keepSlot === `C${slot[1]}`) setKeepSlot(null);
    setSelected((prev) =>
      prev.includes(slot) ? prev.filter((s) => s !== slot) : [...prev, slot],
    );
  };
  // Equipment linked to the selected materials: up to 1 may be kept.
  const keepable = selected.flatMap((a) => {
    const c = `C${a[1]}` as SlotId;
    const id = board[c];
    const eq = id ? cardsById[id] : undefined;
    return eq ? [{ slot: c, card: eq }] : [];
  });

  if (step === 'equip' && keepable.length > 0) {
    return (
      <TacticalPanel
        kicker={`${setMethod} · Keep Equipment`}
        title={
          <>
            {card.name}
            <span style={{ color: FRAME.inkMute }}> · Lv {need}</span>
          </>
        }
        accent={card.commander ? FRAME.hazard : TYPE_ACCENT.A}
        onBackdrop={() => cancelTributeSummon()}
        right={<CardThumb card={card} height={46} />}
        subtitle={
          <>
            Your materials carry Equipment. Keep up to <b style={{ color: FRAME.ink }}>1</b> on {card.name}, or skip —
            the rest go to the {destination} with their Hero.
          </>
        }
        footer={
          <>
            <TacButton variant="ghost" onClick={() => setStep('materials')}>
              Back
            </TacButton>
            <TacButton variant="ghost" onClick={() => confirmTributeSummon(selected, null)}>
              Skip
            </TacButton>
            <TacButton disabled={!keepSlot} onClick={() => keepSlot && confirmTributeSummon(selected, keepSlot)}>
              Keep &amp; {setMethod}
            </TacButton>
          </>
        }
      >
        <TileGrid columns={4}>
          {keepable.map(({ slot, card: eq }) => (
            <CardFaceTile
              key={slot}
              card={eq}
              selected={keepSlot === slot}
              onClick={() => setKeepSlot(keepSlot === slot ? null : slot)}
              title={eq.name}
              location="field"
            />
          ))}
        </TileGrid>
      </TacticalPanel>
    );
  }

  return (
    <TacticalPanel
      kicker={card.commander ? 'Commit Set · Commander' : 'Replen Set'}
      title={
        <>
          {card.name}
          <span style={{ color: FRAME.inkMute }}> · Lv {need}</span>
        </>
      }
      accent={card.commander ? FRAME.hazard : TYPE_ACCENT.A}
      onBackdrop={() => cancelTributeSummon()}
      right={
        <>
          <CardThumb card={card} height={46} />
          <HeaderReadout lit={ready}>
            {sum}/{need}
          </HeaderReadout>
        </>
      }
      subtitle={
        <>
          Select Hero materials whose levels add up to at least <b style={{ color: FRAME.ink }}>{need}</b> (no spare Heroes)
          {altRules.length > 0 ? `, or exactly ${altRules.join(' / ')}` : ''}. They are sent to the{' '}
          {destination}.
        </>
      }
      footer={
        <>
          <TacButton variant="ghost" onClick={() => cancelTributeSummon()}>
            Cancel
          </TacButton>
          <TacButton
            disabled={!ready}
            onClick={() => ready && (keepable.length > 0 ? setStep('equip') : confirmTributeSummon(selected, null))}
          >
            {keepable.length > 0 ? 'Next' : setMethod}
          </TacButton>
        </>
      }
    >
      <LevelMeter sum={sum} need={need} ready={ready} />

      {materials.length === 0 ? (
        <EmptyNote>No Heroes on the board to use as materials.</EmptyNote>
      ) : (
        <TileGrid columns={4}>
          {materials.map((m) => {
            const mc = cardsById[m.cardId];
            if (!mc) return null;
            return (
              <CardFaceTile
                key={m.slotId}
                card={mc}
                selected={selected.includes(m.slotId)}
                onClick={() => toggle(m.slotId)}
                title={`${mc.name} — Level ${m.level}`}
                location="field"
              >
                <span style={LEVEL_TAG_STYLE}>LV {m.level}</span>
              </CardFaceTile>
            );
          })}
        </TileGrid>
      )}
    </TacticalPanel>
  );
}

/** Segmented level gauge: one cell per needed level, lit as materials are picked. */
function LevelMeter({ sum, need, ready }: { sum: number; need: number; ready: boolean }) {
  const cells = Math.max(need, sum);
  const over = sum > need && !ready;
  return (
    <div style={METER_WRAP_STYLE}>
      <span style={METER_LABEL_STYLE}>Level</span>
      <div style={{ display: 'flex', gap: 4, flex: 1 }}>
        {Array.from({ length: cells }, (_, i) => {
          const lit = i < sum;
          const color = over ? '#e0533d' : ready ? FRAME.brassHi : TYPE_ACCENT.A;
          return (
            <span
              key={i}
              style={{
                ...METER_CELL_STYLE,
                background: lit ? color : FRAME.metalLo,
                boxShadow: lit ? `0 0 6px ${color}aa` : 'none',
                outline: i === need - 1 ? `1px solid ${FRAME.brass}` : 'none',
              }}
            />
          );
        })}
      </div>
    </div>
  );
}

const LEVEL_TAG_STYLE: CSSProperties = {
  position: 'absolute',
  left: '50%',
  bottom: -15,
  transform: 'translateX(-50%)',
  padding: '2px 9px',
  fontFamily: FONT_STACK,
  fontSize: 11,
  fontWeight: 700,
  letterSpacing: 1,
  color: FRAME.brassHi,
  background: FRAME.metalLo,
  border: `1px solid ${FRAME.brass}`,
  pointerEvents: 'none',
};

const METER_WRAP_STYLE: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  padding: '10px 22px 0',
};

const METER_LABEL_STYLE: CSSProperties = {
  fontSize: 10.5,
  letterSpacing: 2,
  textTransform: 'uppercase',
  color: FRAME.inkMute,
};

const METER_CELL_STYLE: CSSProperties = {
  flex: 1,
  height: 8,
  transform: 'skewX(-20deg)',
  border: `1px solid ${FRAME.metalHi}`,
};
