import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import {
  changeKind,
  HERO_ABILITY_MAX,
  isBuiltinId,
  KIND_LABEL,
  validateCard,
  type CardKind,
  type CatalogCard,
  type SuggestField,
} from '../../catalog/catalog';
import type { EquipStats } from '../../state/types';
import { defaultMissDmg } from '../../state/diceRules';
import { CardPreview } from './CardPreview';
import { ComboField } from './ComboField';
import {
  BUTTON_STYLE,
  ERROR_TEXT_STYLE,
  GOLD,
  GOLD_BORDER,
  INPUT_STYLE,
  LABEL_STYLE,
  MUTED,
  PRIMARY_BUTTON_STYLE,
  SMALL_BUTTON_STYLE,
  TEXT,
} from './configureStyles';

export interface CardBuilderModalProps {
  /** Blank card for "new", or the current card (custom or built-in) for "edit". */
  initial: CatalogCard;
  /** Names of every other card in the catalog (for the uniqueness check). */
  otherNames: readonly string[];
  suggestions: Record<SuggestField, string[]>;
  onSave: (card: CatalogCard) => void;
  onCancel: () => void;
}

const KINDS: CardKind[] = ['hero', 'equipment', 'ability'];

/** Pop-up card builder used for both creating and editing cards. */
export function CardBuilderModal({ initial, otherNames, suggestions, onSave, onCancel }: CardBuilderModalProps) {
  const [card, setCard] = useState<CatalogCard>(initial);
  const [submitted, setSubmitted] = useState(false);
  const isNew = !initial.id;
  const isBuiltin = isBuiltinId(initial.id);
  const errors = useMemo(() => validateCard(card, otherNames), [card, otherNames]);
  const shown = (key: string) => (submitted || (key === 'name' && card.name.trim()) ? errors[key] : undefined);
  const errorCount = Object.keys(errors).length;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  const patch = (p: Partial<CatalogCard>) => setCard((c) => ({ ...c, ...p }) as CatalogCard);

  const submit = () => {
    setSubmitted(true);
    if (errorCount === 0) onSave(card);
  };

  return (
    <div
      data-ui-overlay
      role="dialog"
      aria-modal="true"
      aria-label={isNew ? 'New card' : `Edit ${initial.name}`}
      style={{
        position: 'absolute',
        inset: 0,
        zIndex: 60,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'rgba(4,6,10,0.75)',
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        style={{
          width: 980,
          maxWidth: '96vw',
          maxHeight: '94vh',
          display: 'flex',
          flexDirection: 'column',
          background: 'linear-gradient(180deg, #1a2029 0%, #12161d 100%)',
          border: `1px solid ${GOLD_BORDER}`,
          borderRadius: 14,
          boxShadow: '0 18px 60px rgba(0,0,0,0.6)',
          color: TEXT,
        }}
      >
        <div style={{ padding: '16px 20px 10px', borderBottom: '1px solid #262c35' }}>
          <div style={{ fontSize: 20, fontWeight: 900, letterSpacing: 2, color: GOLD }}>
            {isNew ? 'CARD BUILDER — NEW CARD' : `EDIT — ${initial.name}`}
          </div>
          <div style={{ color: MUTED, fontSize: 12, marginTop: 4 }}>
            {isBuiltin
              ? 'Edits to built-in cards are saved as pending changes. They are NOT applied to games until the engine is updated.'
              : 'Custom cards are saved to the catalog but are NOT playable — the game engine and AI need code support for new cards and abilities first.'}
          </div>
        </div>

        <div style={{ display: 'flex', gap: 20, padding: 20, overflowY: 'auto', flex: 1, minHeight: 0 }}>
          <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <Field label="Card type">
              <div style={{ display: 'flex', gap: 6 }}>
                {KINDS.map((k) => (
                  <button
                    key={k}
                    type="button"
                    disabled={!isNew}
                    aria-pressed={card.kind === k}
                    onClick={() => setCard((c) => changeKind(c, k))}
                    style={{
                      ...BUTTON_STYLE,
                      flex: 1,
                      ...(card.kind === k ? { borderColor: '#8a6d22', color: GOLD, background: 'rgba(255,176,32,0.12)' } : {}),
                      ...(!isNew && card.kind !== k ? { opacity: 0.35, cursor: 'default' } : {}),
                    }}
                  >
                    {KIND_LABEL[k]}
                  </button>
                ))}
              </div>
            </Field>

            <TextField label="Name" value={card.name} onChange={(name) => patch({ name })} error={shown('name')} autoFocus />

            {card.kind === 'hero' && (
              <>
                <Row>
                  <ComboField label="SubType" value={card.subType} onChange={(subType) => patch({ subType })} options={suggestions.heroSubType} error={shown('subType')} placeholder="e.g. Infantry" />
                  <ComboField label="Allegiance" value={card.allegiance} onChange={(allegiance) => patch({ allegiance })} options={suggestions.allegiance} error={shown('allegiance')} placeholder="e.g. Coalition" />
                  <ComboField label="Species" value={card.species} onChange={(species) => patch({ species })} options={suggestions.species} error={shown('species')} placeholder="e.g. Human" />
                </Row>
                <Row>
                  <NumberField label="Level" value={card.level} onChange={(level) => patch({ level })} error={shown('level')} min={1} max={4} />
                  <NumberField label="HP" value={card.hp} onChange={(hp) => patch({ hp })} error={shown('hp')} step={10} />
                  <NumberField
                    label="DMG"
                    value={card.dmg}
                    // A Miss DMG still at its default follows DMG; a custom one stays put.
                    onChange={(dmg) => patch(card.missDmg === defaultMissDmg(card.dmg) ? { dmg, missDmg: defaultMissDmg(dmg) } : { dmg })}
                    error={shown('dmg')}
                    step={10}
                  />
                  <NumberField label="Miss DMG" value={card.missDmg} onChange={(missDmg) => patch({ missDmg })} error={shown('missDmg')} step={10} />
                  <NumberField label="ACC" value={card.acc} onChange={(acc) => patch({ acc })} error={shown('acc')} step={10} />
                  <NumberField label="Armor Bars" value={card.armorBars} onChange={(armorBars) => patch({ armorBars })} error={shown('armorBars')} />
                  <NumberField label="Armor" value={card.armor} onChange={(armor) => patch({ armor })} error={shown('armor')} step={10} />
                </Row>
                <Row>
                  <CheckField label="Unique" checked={card.unique} onChange={(unique) => patch({ unique })} />
                  <CheckField
                    label="Commander"
                    checked={card.commander}
                    // Commanders are always Level 4 Unique Heroes in the set.
                    onChange={(commander) => patch(commander ? { commander, level: 4, unique: true } : { commander })}
                    error={shown('commander')}
                  />
                </Row>
                <AbilityList lines={card.abilities} onChange={(abilities) => patch({ abilities })} error={shown('abilities')} />
              </>
            )}

            {card.kind === 'equipment' && (
              <>
                <Row>
                  <ComboField
                    label="SubType"
                    value={card.subType}
                    onChange={(subType) =>
                      patch(subType.trim().toLowerCase() === 'weapon' ? { subType } : { subType, weaponClass: '' })
                    }
                    options={suggestions.equipSubType}
                    error={shown('subType')}
                    placeholder="Weapon / Armor / Loadout"
                  />
                  <ComboField
                    label="Weapon class"
                    value={card.weaponClass}
                    onChange={(weaponClass) => patch({ weaponClass })}
                    options={suggestions.weaponClass}
                    error={shown('weaponClass')}
                    disabled={card.subType.trim().toLowerCase() !== 'weapon'}
                    placeholder="Weapons only"
                  />
                </Row>
                <div style={LABEL_STYLE}>Bonuses to the equipped Hero</div>
                <Row>
                  {(['hp', 'dmg', 'acc', 'armorBars', 'armor'] as const).map((k) => (
                    <NumberField
                      key={k}
                      label={STAT_LABEL[k]}
                      value={card.stats[k] ?? 0}
                      onChange={(v) => patch({ stats: setStat(card.stats, k, v) })}
                      error={shown(`stats.${k}`)}
                      step={k === 'armorBars' ? 1 : 10}
                    />
                  ))}
                </Row>
                <Row>
                  <NumberField label="Medic HP bonus" value={card.stats.medicHp ?? 0} onChange={(v) => patch({ stats: setStat(card.stats, 'medicHp', v) })} error={shown('stats.medicHp')} step={10} />
                  <NumberField label="Unarmed dmg reduction" value={card.stats.unarmedReduction ?? 0} onChange={(v) => patch({ stats: setStat(card.stats, 'unarmedReduction', v) })} error={shown('stats.unarmedReduction')} step={10} />
                  <CheckField label="Destroyed on bar loss" checked={!!card.stats.destroyOnBarLoss} onChange={(v) => patch({ stats: { ...card.stats, destroyOnBarLoss: v || undefined } })} />
                </Row>
                <Row>
                  <ComboField label="Equip restriction (Heroes)" value={card.equipRestriction} onChange={(equipRestriction) => patch({ equipRestriction })} options={suggestions.equipRestriction} placeholder="Any Hero" />
                  <CheckField label="Unique" checked={card.unique} onChange={(unique) => patch({ unique })} />
                </Row>
                <AbilityList lines={card.abilities} onChange={(abilities) => patch({ abilities })} error={shown('abilities')} />
              </>
            )}

            {card.kind === 'ability' && (
              <>
                <Row>
                  <ComboField label="Timing" value={card.timing} onChange={(timing) => patch({ timing })} options={suggestions.timing} error={shown('timing')} placeholder="Main / Battle / Cont." />
                </Row>
                <Field label="Ability text" error={shown('text')}>
                  <textarea
                    aria-label="Ability text"
                    value={card.text}
                    onChange={(e) => patch({ text: e.target.value })}
                    rows={5}
                    style={{ ...INPUT_STYLE, resize: 'vertical' }}
                  />
                </Field>
              </>
            )}
          </div>

          <div style={{ width: 300, flexShrink: 0 }}>
            <div style={LABEL_STYLE}>Preview</div>
            <CardPreview card={card} status={isBuiltin ? 'edited' : 'custom'} />
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 20px', borderTop: '1px solid #262c35' }}>
          {submitted && errorCount > 0 && (
            <div style={{ ...ERROR_TEXT_STYLE, marginTop: 0, fontSize: 12 }}>
              Fix {errorCount} field{errorCount === 1 ? '' : 's'} before saving.
            </div>
          )}
          <div style={{ flex: 1 }} />
          <button type="button" onClick={onCancel} style={BUTTON_STYLE}>
            Cancel
          </button>
          <button type="submit" style={PRIMARY_BUTTON_STYLE}>
            {isNew ? 'Create card' : 'Save changes'}
          </button>
        </div>
      </form>
    </div>
  );
}

const STAT_LABEL = { hp: 'HP', dmg: 'DMG', acc: 'ACC', armorBars: 'Armor Bars', armor: 'Armor' } as const;

function setStat(stats: EquipStats, key: keyof EquipStats, v: number): EquipStats {
  const next = { ...stats } as Record<string, unknown>;
  if (Number.isNaN(v) || v === 0) delete next[key];
  else next[key] = v;
  return next as EquipStats;
}

function Row({ children }: { children: ReactNode }) {
  const cells = Array.isArray(children) ? children : [children];
  return (
    <div style={{ display: 'grid', gridTemplateColumns: `repeat(${cells.length}, minmax(0, 1fr))`, gap: 10, alignItems: 'start' }}>
      {cells.map((c, i) => (
        <div key={i} style={{ minWidth: 0 }}>
          {c}
        </div>
      ))}
    </div>
  );
}

function Field({ label, error, children }: { label: string; error?: string; children: ReactNode }) {
  return (
    <div>
      <div style={LABEL_STYLE}>{label}</div>
      {children}
      {error && <div style={ERROR_TEXT_STYLE}>{error}</div>}
    </div>
  );
}

function TextField(props: { label: string; value: string; onChange: (v: string) => void; error?: string; autoFocus?: boolean }) {
  return (
    <label style={{ display: 'block' }}>
      <span style={LABEL_STYLE}>{props.label}</span>
      <input
        value={props.value}
        autoFocus={props.autoFocus}
        aria-invalid={!!props.error}
        onChange={(e) => props.onChange(e.target.value)}
        style={{ ...INPUT_STYLE, ...(props.error ? { borderColor: '#a33' } : {}) }}
      />
      {props.error && <div style={ERROR_TEXT_STYLE}>{props.error}</div>}
    </label>
  );
}

function NumberField(props: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  error?: string;
  min?: number;
  max?: number;
  step?: number;
}) {
  return (
    <label style={{ display: 'block' }}>
      <span style={LABEL_STYLE}>{props.label}</span>
      <input
        type="number"
        value={Number.isFinite(props.value) ? props.value : ''}
        min={props.min ?? 0}
        max={props.max}
        step={props.step ?? 1}
        aria-invalid={!!props.error}
        onChange={(e) => props.onChange(e.target.value === '' ? NaN : Number(e.target.value))}
        style={{ ...INPUT_STYLE, ...(props.error ? { borderColor: '#a33' } : {}) }}
      />
      {props.error && <div style={ERROR_TEXT_STYLE}>{props.error}</div>}
    </label>
  );
}

function CheckField(props: { label: string; checked: boolean; onChange: (v: boolean) => void; error?: string }) {
  const style: CSSProperties = { display: 'flex', alignItems: 'center', gap: 6, paddingTop: 20, cursor: 'pointer' };
  return (
    <div>
      <label style={style}>
        <input type="checkbox" checked={props.checked} onChange={(e) => props.onChange(e.target.checked)} />
        {props.label}
      </label>
      {props.error && <div style={ERROR_TEXT_STYLE}>{props.error}</div>}
    </div>
  );
}

function AbilityList({ lines, onChange, error }: { lines: string[]; onChange: (lines: string[]) => void; error?: string }) {
  return (
    <Field label={`Abilities (up to ${HERO_ABILITY_MAX}) — "Name: effect text"`} error={error}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {lines.map((line, i) => (
          <div key={i} style={{ display: 'flex', gap: 6, alignItems: 'flex-start' }}>
            <textarea
              aria-label={`Ability ${i + 1}`}
              value={line}
              rows={2}
              onChange={(e) => onChange(lines.map((l, j) => (j === i ? e.target.value : l)))}
              style={{ ...INPUT_STYLE, resize: 'vertical' }}
            />
            <button type="button" onClick={() => onChange(lines.filter((_, j) => j !== i))} style={SMALL_BUTTON_STYLE} aria-label={`Remove ability ${i + 1}`}>
              ✕
            </button>
          </div>
        ))}
        {lines.length < HERO_ABILITY_MAX && (
          <button type="button" onClick={() => onChange([...lines, ''])} style={{ ...SMALL_BUTTON_STYLE, alignSelf: 'flex-start' }}>
            + Add ability
          </button>
        )}
      </div>
    </Field>
  );
}
