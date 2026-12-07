import type { CSSProperties } from 'react';
import { useGameStore } from '../state/useGameStore';
import type { PileSource } from '../state/types';
import { pileActivatedAbilityFor } from '../abilities/pile';
import { FONT_STACK } from '../cards/cardTheme';
import { CardFaceTile, CloseButton, EmptyNote, HeaderReadout, TacticalPanel, TileGrid } from './tacticalUi';

/**
 * Reusable pile-search pop-up (Phase 3). A DOM overlay modal that lists every
 * card in a pile (deck / graveyard / replen) as a grid of painted card faces,
 * scrolling for the rest. Clicking a card inspects it; activatable in-pile
 * abilities get a pulsing ring and an Activate button. Marked `data-ui-overlay`
 * (via TacticalPanel) so PointerControls ignores clicks. Closes on the
 * backdrop, the ✕, or Escape (handled by the caller).
 */

export type { PileSource };

const PILE_TITLE: Record<PileSource, string> = {
  deck: 'Deck',
  graveyard: 'Graveyard',
  replen: 'Replenish',
  opponentGraveyard: "Opponent's Graveyard",
  opponentReplen: "Opponent's Replenish",
};

const PILE_ACCENT: Record<PileSource, string> = {
  deck: '#5aa9e6',
  graveyard: '#9aa4b0',
  replen: '#4cc4a8',
  opponentGraveyard: '#e0533d',
  opponentReplen: '#e0533d',
};

interface Props {
  source: PileSource;
  onClose: () => void;
}

export function PileSearchModal({ source, onClose }: Props) {
  const pile = useGameStore((s) => s[source]);
  const cardsById = useGameStore((s) => s.cardsById);
  const opponentCards = useGameStore((s) => s.opponentCards);
  const selectCard = useGameStore((s) => s.selectCard);
  const activatePileAbility = useGameStore((s) => s.activatePileAbility);
  const activePlayer = useGameStore((s) => s.activePlayer);
  const phase = useGameStore((s) => s.phase);

  // Only the player's own Graveyard / Replen support in-pile activation, and only
  // during the player's Main phase.
  const pileKind = source === 'graveyard' ? 'graveyard' : source === 'replen' ? 'replen' : null;
  const canActivate = pileKind !== null && activePlayer === 'player' && phase === 'main';

  return (
    <TacticalPanel
      kicker="Pile Search"
      title={PILE_TITLE[source]}
      accent={PILE_ACCENT[source]}
      width={680}
      zIndex={20}
      onBackdrop={onClose}
      right={
        <>
          <HeaderReadout>{pile.length}</HeaderReadout>
          <CloseButton onClick={onClose} />
        </>
      }
    >
      {pile.length === 0 ? (
        <EmptyNote>This pile is empty.</EmptyNote>
      ) : (
        <TileGrid columns={5}>
          {pile.map((id) => {
            const card = cardsById[id] ?? opponentCards[id];
            if (!card) return null;
            const activatable =
              canActivate && pileKind !== null && Boolean(pileActivatedAbilityFor(card, pileKind));
            return (
              <CardFaceTile key={id} card={card} alert={activatable} onClick={() => selectCard(id)}>
                {activatable && (
                  <button
                    type="button"
                    className="ew-btn"
                    onClick={() => activatePileAbility(id)}
                    style={ACTIVATE_STYLE}
                    title="Activate this card's in-pile ability"
                  >
                    ⚡ Activate
                  </button>
                )}
              </CardFaceTile>
            );
          })}
        </TileGrid>
      )}
    </TacticalPanel>
  );
}

const ACTIVATE_STYLE: CSSProperties = {
  position: 'absolute',
  left: '50%',
  bottom: -11,
  transform: 'translateX(-50%)',
  padding: '4px 10px',
  fontFamily: FONT_STACK,
  fontSize: 11,
  fontWeight: 700,
  letterSpacing: 1,
  textTransform: 'uppercase',
  whiteSpace: 'nowrap',
  color: '#1a1206',
  background: 'linear-gradient(180deg, #ffe08a, #e6b53f 60%, #a77d22)',
  border: 'none',
  clipPath: 'polygon(6px 0, 100% 0, 100% calc(100% - 6px), calc(100% - 6px) 100%, 0 100%, 0 6px)',
  cursor: 'pointer',
  zIndex: 1,
};
