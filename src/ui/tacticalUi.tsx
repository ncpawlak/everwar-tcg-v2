import { useMemo, type CSSProperties, type ReactNode } from 'react';
import type { Card, CardId } from '../state/types';
import { baseMissDmg } from '../state/diceRules';
import { cardFaceDataUrl } from '../cards/cardFaceTexture';
import { FONT_STACK, FRAME, RARITY_COLOR, TYPE_ACCENT, TYPE_LABEL } from '../cards/cardTheme';
import { FLASH_CSS_KEY_PEAK, FLASH_PERIOD_MS, flashCssDelay } from '../fx/flash';

/**
 * Shared military sci-fi chrome for the card-selection sub-menus (pile search,
 * Replen / Commit Set, ability cost / target pickers). Card tiles show the same
 * painted face as the 3D cards; without a 2D canvas (jsdom) they fall back to a
 * compact text tile.
 */

const CHAMFER = 14;
const chamfer = (c: number) =>
  `polygon(${c}px 0, 100% 0, 100% calc(100% - ${c}px), calc(100% - ${c}px) 100%, 0 100%, 0 ${c}px)`;

// Hover lift / scrollbar styling can't be expressed with inline styles.
const KIT_CSS = `
.ew-tile { transition: transform 120ms ease, filter 120ms ease; filter: drop-shadow(0 4px 6px rgba(0,0,0,0.55)); }
.ew-tile:hover { transform: translateY(-3px); filter: brightness(1.08) drop-shadow(0 6px 10px rgba(0,0,0,0.6)); }
.ew-tile:focus-visible { outline: 2px solid ${FRAME.brassHi}; outline-offset: 3px; }
.ew-btn { transition: filter 120ms ease; }
.ew-btn:not(:disabled):hover { filter: brightness(1.15); }
.ew-scroll::-webkit-scrollbar { width: 8px; }
.ew-scroll::-webkit-scrollbar-track { background: ${FRAME.metalLo}; }
.ew-scroll::-webkit-scrollbar-thumb { background: ${FRAME.brassLo}; border-radius: 4px; }
.ew-scroll { scrollbar-color: ${FRAME.brassLo} ${FRAME.metalLo}; scrollbar-width: thin; }
@keyframes ew-pulse { 0%,100% { box-shadow: 0 0 4px 0 rgba(255,176,32,0.3); } ${FLASH_CSS_KEY_PEAK} { box-shadow: 0 0 18px 5px rgba(255,176,32,0.9); } }
`;

interface PanelProps {
  /** Small uppercase label above the title, e.g. "PILE SEARCH". */
  kicker: string;
  title: ReactNode;
  /** Accent color for the kicker bar / title. */
  accent?: string;
  /** Right side of the header (counter, step, close button). */
  right?: ReactNode;
  subtitle?: ReactNode;
  footer?: ReactNode;
  width?: number;
  zIndex?: number;
  onBackdrop?: () => void;
  children: ReactNode;
}

/** Backdrop + chamfered gunmetal panel with a brass rim and hazard stripe. */
export function TacticalPanel({
  kicker,
  title,
  accent = FRAME.brass,
  right,
  subtitle,
  footer,
  width = 600,
  zIndex = 25,
  onBackdrop,
  children,
}: PanelProps) {
  return (
    <div data-ui-overlay onClick={onBackdrop} style={{ ...BACKDROP_STYLE, zIndex }}>
      <style>{KIT_CSS}</style>
      <div
        style={{ width, maxWidth: '94vw', filter: 'drop-shadow(0 18px 40px rgba(0,0,0,0.7))' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={RIM_STYLE}>
          <div style={PANEL_STYLE}>
            <div style={HEADER_STYLE}>
              <div style={{ display: 'flex', alignItems: 'stretch', gap: 10, minWidth: 0 }}>
                <div style={{ width: 4, background: accent, boxShadow: `0 0 8px ${accent}` }} />
                <div style={{ minWidth: 0 }}>
                  <div style={{ ...KICKER_STYLE, color: accent }}>{kicker}</div>
                  <div style={TITLE_STYLE}>{title}</div>
                </div>
              </div>
              {right && <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>{right}</div>}
            </div>
            <div style={HAZARD_STYLE} />
            {subtitle && <div style={SUBTITLE_STYLE}>{subtitle}</div>}
            {children}
            {footer && <div style={FOOTER_STYLE}>{footer}</div>}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Scrolling card grid inside a TacticalPanel. */
export function TileGrid({ columns, children }: { columns: number; children: ReactNode }) {
  return (
    <div className="ew-scroll" style={GRID_SCROLL_STYLE}>
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${columns}, 1fr)`, gap: 14 }}>
        {children}
      </div>
    </div>
  );
}

export function EmptyNote({ children }: { children: ReactNode }) {
  return <div style={EMPTY_STYLE}>{children}</div>;
}

/** Square readout for counters / step indicators in the panel header. */
export function HeaderReadout({ children, lit = false }: { children: ReactNode; lit?: boolean }) {
  return (
    <span
      style={{
        ...READOUT_STYLE,
        color: lit ? FRAME.brassHi : FRAME.inkDim,
        borderColor: lit ? FRAME.brass : FRAME.metalHi,
        boxShadow: lit ? `0 0 10px ${FRAME.brass}88` : 'none',
      }}
    >
      {children}
    </span>
  );
}

export function CloseButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="ew-btn" onClick={onClick} style={CLOSE_STYLE} aria-label="Close">
      ✕
    </button>
  );
}

export function TacButton({
  variant = 'primary',
  disabled = false,
  onClick,
  children,
}: {
  variant?: 'primary' | 'ghost';
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className="ew-btn"
      disabled={disabled}
      onClick={onClick}
      style={{
        ...(variant === 'primary' ? PRIMARY_BTN_STYLE : GHOST_BTN_STYLE),
        opacity: disabled ? 0.4 : 1,
        cursor: disabled ? 'not-allowed' : 'pointer',
      }}
    >
      {children}
    </button>
  );
}

/** Memoized painted-face data URL (null without a 2D canvas). */
export function useCardFace(card: Card | undefined | null): string | null {
  return useMemo(() => (card ? cardFaceDataUrl(card) : null), [card]);
}

interface TileProps {
  card: Card;
  selected?: boolean;
  /** Pulsing amber ring (e.g. in-pile ability is activatable). */
  alert?: boolean;
  onClick: () => void;
  title?: string;
  /** Where the card currently is; shown as a corner badge. */
  location?: CardLocation | null;
  /** Extra overlays (badges, action buttons) rendered over the tile. */
  children?: ReactNode;
}

export type CardLocation = 'hand' | 'field' | 'enemyField' | 'deck' | 'replen' | 'graveyard';

const LOCATION_BADGE: Record<CardLocation, { icon: string; label: string; color: string }> = {
  hand: { icon: '✋', label: 'Hand', color: '#5ab4ff' },
  field: { icon: '⛨', label: 'Field', color: '#7ddc6a' },
  enemyField: { icon: '⛨', label: 'Enemy', color: '#ff6a5a' },
  deck: { icon: '▤', label: 'Deck', color: '#c9b37a' },
  replen: { icon: '↻', label: 'Replen', color: '#c9b37a' },
  graveyard: { icon: '✝', label: 'GY', color: '#a0a0a0' },
};

/** Which pile / zone a card id sits in, from either player's view. */
export function cardLocation(
  s: {
    hand: CardId[];
    deck: CardId[];
    replen: CardId[];
    graveyard: CardId[];
    board: Record<string, CardId | null>;
    opponentBoard: Record<string, CardId | null>;
    opponentBBoard: Record<string, CardId | null>;
    opponentCBoard: Record<string, CardId | null>;
  },
  id: CardId,
): CardLocation | null {
  const on = (b?: Record<string, CardId | null>) => !!b && Object.values(b).includes(id);
  if (s.hand.includes(id)) return 'hand';
  if (on(s.board)) return 'field';
  if (on(s.opponentBoard) || on(s.opponentBBoard) || on(s.opponentCBoard)) return 'enemyField';
  if (s.replen.includes(id)) return 'replen';
  if (s.graveyard.includes(id)) return 'graveyard';
  if (s.deck.includes(id)) return 'deck';
  return null;
}

/** A selectable card rendered with its painted face. */
export function CardFaceTile({ card, selected = false, alert = false, onClick, title, location, children }: TileProps) {
  const badge = location ? LOCATION_BADGE[location] : null;
  const url = useCardFace(card);
  const ring = selected ? FRAME.brassHi : alert ? '#ffb020' : null;
  return (
    <div style={{ position: 'relative' }}>
      <button
        type="button"
        className="ew-tile"
        onClick={onClick}
        title={title ?? `${card.name} — ${TYPE_LABEL[card.type]}`}
        aria-pressed={selected}
        style={TILE_BUTTON_STYLE}
      >
        {url ? (
          <img src={url} alt={card.name} draggable={false} style={TILE_IMG_STYLE} />
        ) : (
          <FallbackFace card={card} />
        )}
        {ring && (
          <span
            style={{
              ...RING_STYLE,
              borderColor: ring,
              boxShadow: selected ? `0 0 14px 2px ${FRAME.brassHi}aa` : undefined,
              animation: !selected && alert ? `ew-pulse ${FLASH_PERIOD_MS}ms ease-out infinite` : undefined,
              animationDelay: !selected && alert ? flashCssDelay() : undefined,
            }}
          />
        )}
        {selected && <span style={CHECK_STYLE}>✓</span>}
        {badge && (
          <span
            title={`In ${badge.label}`}
            style={{ ...LOCATION_STYLE, color: badge.color, borderColor: `${badge.color}aa` }}
          >
            <span aria-hidden>{badge.icon}</span> {badge.label}
          </span>
        )}
      </button>
      {children}
    </div>
  );
}

/** Small inline face thumbnail (chips, detail strips). */
export function CardThumb({ card, height = 36 }: { card: Card; height?: number }) {
  const url = useCardFace(card);
  const width = Math.round((height * 512) / 744);
  if (!url) {
    return (
      <span
        style={{
          display: 'inline-block',
          width,
          height,
          borderRadius: 3,
          background: `linear-gradient(180deg, ${TYPE_ACCENT[card.type]}, ${FRAME.metalLo})`,
          flex: 'none',
        }}
      />
    );
  }
  return (
    <img src={url} alt="" draggable={false} style={{ width, height, display: 'block', flex: 'none' }} />
  );
}

/** Text-only tile for environments without canvas. */
function FallbackFace({ card }: { card: Card }) {
  const accent = TYPE_ACCENT[card.type];
  return (
    <span style={{ ...FALLBACK_STYLE, borderColor: RARITY_COLOR[card.rarity] }}>
      <span style={{ ...FALLBACK_HEAD_STYLE, background: accent }}>
        <span>{card.type}</span>
        <span>{card.level != null ? `Lv ${card.level}` : card.cost}</span>
      </span>
      <span style={FALLBACK_NAME_STYLE}>{card.name}</span>
      {card.type === 'A' && (
        <span style={FALLBACK_FOOT_STYLE}>
          <span>{`${card.dmg ?? 0}/${baseMissDmg(card)}`}</span>
          <span>{card.acc}</span>
        </span>
      )}
    </span>
  );
}

const BACKDROP_STYLE: CSSProperties = {
  position: 'absolute',
  inset: 0,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  background: 'radial-gradient(ellipse at center, rgba(8,12,18,0.55) 0%, rgba(2,3,6,0.78) 100%)',
};

const RIM_STYLE: CSSProperties = {
  padding: 1.5,
  clipPath: chamfer(CHAMFER),
  background: `linear-gradient(160deg, ${FRAME.brassHi} 0%, ${FRAME.brassLo} 35%, ${FRAME.metalHi} 65%, ${FRAME.brass} 100%)`,
};

const PANEL_STYLE: CSSProperties = {
  clipPath: chamfer(CHAMFER - 1),
  background: [
    'repeating-linear-gradient(0deg, rgba(255,255,255,0.018) 0 1px, transparent 1px 3px)',
    `linear-gradient(180deg, ${FRAME.metal} 0%, ${FRAME.plate} 55%, ${FRAME.metalLo} 100%)`,
  ].join(', '),
  color: FRAME.ink,
  fontFamily: FONT_STACK,
  userSelect: 'none',
};

const HEADER_STYLE: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 12,
  padding: '12px 18px 10px 22px',
  background: `linear-gradient(180deg, ${FRAME.metalHi}55, transparent)`,
};

const KICKER_STYLE: CSSProperties = {
  fontSize: 10.5,
  fontWeight: 700,
  letterSpacing: 2.2,
  textTransform: 'uppercase',
};

const TITLE_STYLE: CSSProperties = {
  fontSize: 18,
  fontWeight: 700,
  letterSpacing: 0.6,
  textTransform: 'uppercase',
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
};

const HAZARD_STYLE: CSSProperties = {
  height: 4,
  background: `repeating-linear-gradient(135deg, ${FRAME.hazard} 0 8px, #15181c 8px 16px)`,
  opacity: 0.75,
};

const SUBTITLE_STYLE: CSSProperties = {
  padding: '10px 22px 0',
  fontSize: 13,
  lineHeight: 1.4,
  color: FRAME.inkDim,
};

const GRID_SCROLL_STYLE: CSSProperties = {
  maxHeight: 'min(440px, 58vh)',
  overflowY: 'auto',
  padding: '14px 20px 18px',
  background: 'radial-gradient(ellipse at 50% 0%, rgba(90,169,230,0.06), transparent 70%)',
};

const EMPTY_STYLE: CSSProperties = {
  margin: '18px 20px',
  padding: '36px 16px',
  textAlign: 'center',
  color: FRAME.inkMute,
  fontSize: 14,
  letterSpacing: 1.5,
  textTransform: 'uppercase',
  border: `1px dashed ${FRAME.metalHi}`,
};

const FOOTER_STYLE: CSSProperties = {
  display: 'flex',
  justifyContent: 'flex-end',
  alignItems: 'center',
  gap: 10,
  padding: '12px 20px 14px',
  borderTop: `1px solid ${FRAME.metalHi}66`,
  background: `linear-gradient(0deg, ${FRAME.metalLo}, transparent)`,
};

const READOUT_STYLE: CSSProperties = {
  padding: '3px 10px',
  fontVariantNumeric: 'tabular-nums',
  fontWeight: 700,
  fontSize: 15,
  letterSpacing: 1,
  border: '1px solid',
  background: FRAME.metalLo,
  clipPath: chamfer(5),
};

const CLOSE_STYLE: CSSProperties = {
  width: 28,
  height: 28,
  padding: 0,
  color: FRAME.inkDim,
  background: FRAME.metalLo,
  border: `1px solid ${FRAME.metalHi}`,
  clipPath: chamfer(6),
  cursor: 'pointer',
  fontSize: 13,
};

const BTN_BASE: CSSProperties = {
  padding: '9px 20px',
  fontFamily: FONT_STACK,
  fontSize: 13,
  fontWeight: 700,
  letterSpacing: 1.4,
  textTransform: 'uppercase',
  clipPath: chamfer(8),
  border: 'none',
};

const PRIMARY_BTN_STYLE: CSSProperties = {
  ...BTN_BASE,
  color: '#1a1206',
  background: `linear-gradient(180deg, ${FRAME.brassHi}, ${FRAME.brass} 55%, ${FRAME.brassLo})`,
};

const GHOST_BTN_STYLE: CSSProperties = {
  ...BTN_BASE,
  color: FRAME.inkDim,
  background: `linear-gradient(180deg, ${FRAME.metalHi}, ${FRAME.metal})`,
};

const TILE_BUTTON_STYLE: CSSProperties = {
  position: 'relative',
  display: 'block',
  width: '100%',
  aspectRatio: '512 / 744',
  padding: 0,
  margin: 0,
  border: 'none',
  background: 'transparent',
  cursor: 'pointer',
};

const TILE_IMG_STYLE: CSSProperties = {
  display: 'block',
  width: '100%',
  height: '100%',
};

const RING_STYLE: CSSProperties = {
  position: 'absolute',
  inset: -3,
  border: '2px solid',
  borderRadius: 9,
  pointerEvents: 'none',
};

const LOCATION_STYLE: CSSProperties = {
  position: 'absolute',
  left: 4,
  bottom: 4,
  padding: '1px 6px',
  fontSize: 10.5,
  fontWeight: 700,
  letterSpacing: 0.6,
  textTransform: 'uppercase',
  background: 'rgba(8,10,12,0.85)',
  border: '1px solid',
  borderRadius: 3,
  pointerEvents: 'none',
};

const CHECK_STYLE: CSSProperties = {
  position: 'absolute',
  top: -7,
  right: -7,
  width: 22,
  height: 22,
  lineHeight: '22px',
  textAlign: 'center',
  borderRadius: '50%',
  background: `radial-gradient(circle at 35% 30%, ${FRAME.brassHi}, ${FRAME.brass} 60%, ${FRAME.brassLo})`,
  border: `1px solid ${FRAME.metalLo}`,
  color: '#1a1206',
  fontWeight: 900,
  fontSize: 13,
  pointerEvents: 'none',
};

const FALLBACK_STYLE: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  width: '100%',
  height: '100%',
  overflow: 'hidden',
  borderRadius: 7,
  border: '1px solid',
  background: FRAME.plate,
  color: FRAME.ink,
  fontFamily: FONT_STACK,
};

const FALLBACK_HEAD_STYLE: CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  padding: '3px 6px',
  fontSize: 12,
  fontWeight: 700,
};

const FALLBACK_NAME_STYLE: CSSProperties = {
  flex: 1,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  textAlign: 'center',
  padding: 4,
  fontSize: 11,
};

const FALLBACK_FOOT_STYLE: CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  padding: '3px 6px',
  fontSize: 11,
  fontWeight: 700,
};
