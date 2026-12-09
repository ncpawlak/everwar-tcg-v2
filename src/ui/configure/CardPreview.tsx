import type { CSSProperties } from 'react';
import { abilityLines, equipExtras, KIND_LABEL, statOf, type2, type3, type4, type CatalogCard, type RowStatus } from '../../catalog/catalog';
import { badgeStyle, GOLD, GOLD_BORDER, MUTED, STATUS_LABEL } from './configureStyles';

const STAT_LABELS = [
  ['level', 'LVL'],
  ['hp', 'HP'],
  ['dmg', 'DMG'],
  ['missDmg', 'MISS'],
  ['acc', 'ACC'],
  ['armorBars', 'BARS'],
  ['armor', 'ARMOR'],
] as const;

const KIND_ACCENT: Record<CatalogCard['kind'], string> = {
  hero: '#c9a227',
  equipment: '#5aa9e6',
  ability: '#b07ae8',
};

/** Card-shaped summary of every field on a catalog card. */
export function CardPreview({ card, status, style }: { card: CatalogCard; status?: RowStatus; style?: CSSProperties }) {
  const accent = KIND_ACCENT[card.kind];
  const typeLine = [KIND_LABEL[card.kind], type2(card), type3(card), type4(card)].filter(Boolean).join(' · ');
  const stats = STAT_LABELS.map(([k, l]) => [l, statOf(card, k)] as const).filter(([, v]) => v !== null);
  const flags = [
    card.kind !== 'ability' && card.unique ? 'Unique' : null,
    card.kind === 'hero' && card.commander ? 'Commander' : null,
    card.kind === 'equipment' && card.equipRestriction ? `Equip: ${card.equipRestriction} Heroes only` : null,
    ...equipExtras(card),
  ].filter(Boolean) as string[];

  return (
    <div
      data-testid="card-preview"
      style={{
        border: `1px solid ${GOLD_BORDER}`,
        borderTop: `4px solid ${accent}`,
        borderRadius: 12,
        padding: 14,
        background: 'linear-gradient(180deg, #1c222c 0%, #12161d 100%)',
        ...style,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'flex-start' }}>
        <div style={{ fontSize: 17, fontWeight: 800, color: GOLD, wordBreak: 'break-word' }}>
          {card.name || <span style={{ color: MUTED }}>Unnamed card</span>}
        </div>
        {status && <span style={badgeStyle(status)}>{STATUS_LABEL[status]}</span>}
      </div>
      <div style={{ color: MUTED, fontSize: 12, marginTop: 3 }}>{typeLine}</div>
      {card.kind !== 'ability' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6, marginTop: 12 }}>
          {stats.map(([l, v]) => (
            <div key={l} style={{ background: 'rgba(255,255,255,0.04)', borderRadius: 6, padding: '5px 6px', textAlign: 'center' }}>
              <div style={{ fontSize: 10, color: MUTED, fontWeight: 700 }}>{l}</div>
              <div style={{ fontSize: 15, fontWeight: 800 }}>
                {card.kind === 'equipment' && v ? `+${v}` : Number.isFinite(v) ? v : '—'}
              </div>
            </div>
          ))}
        </div>
      )}
      {flags.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 10 }}>
          {flags.map((f) => (
            <span key={f} style={{ fontSize: 11, padding: '2px 7px', borderRadius: 999, border: `1px solid ${accent}66`, color: accent }}>
              {f}
            </span>
          ))}
        </div>
      )}
      <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
        {abilityLines(card).filter((a) => a.trim()).length === 0 ? (
          <div style={{ color: MUTED, fontStyle: 'italic' }}>No special ability.</div>
        ) : (
          abilityLines(card)
            .filter((a) => a.trim())
            .map((a, i) => <AbilityText key={i} text={a} />)
        )}
      </div>
    </div>
  );
}

/** "Name: effect" → bold name + effect. */
function AbilityText({ text }: { text: string }) {
  const m = /^([^:]{2,40}):\s*([\s\S]*)$/.exec(text);
  return (
    <div style={{ lineHeight: 1.4 }}>
      {m ? (
        <>
          <strong style={{ color: '#f0dca0' }}>{m[1]}:</strong> {m[2]}
        </>
      ) : (
        text
      )}
    </div>
  );
}
