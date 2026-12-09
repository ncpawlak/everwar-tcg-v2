import { Fragment, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { useScreenStore } from '../app/screenStore';
import {
  abilityLines,
  blankCard,
  catalogRows,
  equipExtras,
  filterAndSortRows,
  KIND_LABEL,
  statOf,
  suggestionValues,
  type2,
  type3,
  type4,
  type CardKind,
  type CatalogCard,
  type CatalogRow,
  type RowFilter,
  type RowStatus,
  type SortKey,
  type StatKey,
} from '../catalog/catalog';
import { CARD_STORE_FILE } from '../catalog/cardStoreServer';
import { useCatalogStore } from '../catalog/useCatalogStore';
import { CardBuilderModal } from './configure/CardBuilderModal';
import { CardPreview } from './configure/CardPreview';
import {
  badgeStyle,
  BORDER,
  BUTTON_STYLE,
  GOLD,
  INPUT_STYLE,
  MUTED,
  PRIMARY_BUTTON_STYLE,
  SCREEN_STYLE,
  SMALL_BUTTON_STYLE,
  STATUS_LABEL,
} from './configure/configureStyles';

interface Column {
  label: string;
  sort?: SortKey;
  width?: number;
  numeric?: boolean;
  render: (row: CatalogRow) => ReactNode;
}

const stat = (key: StatKey) => (row: CatalogRow) => {
  const v = statOf(row.card, key);
  if (v === null) return '';
  return row.card.kind === 'equipment' ? (v ? `+${v}` : '') : v;
};

const yesNo = (v: boolean | null) => (v === null ? '' : v ? 'Yes' : 'No');

const ability = (i: number) => (row: CatalogRow) => {
  const text = abilityLines(row.card)[i] ?? '';
  return (
    <div title={text} style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
      {text}
    </div>
  );
};

/** Sheet-style columns (" full Set Table v3"): Name, Type1–4, stats, Unique, Commander, Ability 1–3, plus code-only fields. */
const COLUMNS: Column[] = [
  { label: 'Status', sort: 'status', render: (r) => <span style={badgeStyle(r.status)}>{STATUS_LABEL[r.status]}</span> },
  { label: 'Name', sort: 'name', width: 170, render: (r) => <strong>{r.card.name}</strong> },
  { label: 'Type', sort: 'kind', render: (r) => KIND_LABEL[r.card.kind] },
  { label: 'SubType / Timing', sort: 'type2', render: (r) => type2(r.card) },
  { label: 'Allegiance / Class', sort: 'type3', render: (r) => type3(r.card) },
  { label: 'Species', sort: 'type4', render: (r) => type4(r.card) },
  { label: 'Level', sort: 'level', numeric: true, render: stat('level') },
  { label: 'HP', sort: 'hp', numeric: true, render: stat('hp') },
  { label: 'DMG', sort: 'dmg', numeric: true, render: stat('dmg') },
  { label: 'Miss DMG', sort: 'missDmg', numeric: true, render: stat('missDmg') },
  { label: 'ACC', sort: 'acc', numeric: true, render: stat('acc') },
  { label: 'Armor Bars', sort: 'armorBars', numeric: true, render: stat('armorBars') },
  { label: 'Armor', sort: 'armor', numeric: true, render: stat('armor') },
  { label: 'Unique', sort: 'unique', render: (r) => yesNo(r.card.kind === 'ability' ? null : r.card.unique) },
  { label: 'Commander', sort: 'commander', render: (r) => yesNo(r.card.kind === 'hero' ? r.card.commander : null) },
  { label: 'Ability 1', width: 260, render: ability(0) },
  { label: 'Ability 2', width: 220, render: ability(1) },
  { label: 'Ability 3', width: 200, render: ability(2) },
  { label: 'Equip restriction', sort: 'restriction', render: (r) => (r.card.kind === 'equipment' ? r.card.equipRestriction : '') },
  { label: 'Extras', render: (r) => equipExtras(r.card).join(', ') },
];

const DEFAULT_FILTER: RowFilter = { search: '', kind: 'all', allegiance: '', status: 'all' };

/** Configure screen: every card in a sortable/filterable sheet plus the card builder. */
export function ConfigureScreen() {
  const goTo = useScreenStore((s) => s.goTo);
  const { store, backend, status, saving, warning, load, save, remove, restore, revert } = useCatalogStore();
  const [filter, setFilter] = useState<RowFilter>(DEFAULT_FILTER);
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 } | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editing, setEditing] = useState<CatalogCard | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  useEffect(() => {
    if (status === 'idle') void load();
  }, [status, load]);

  const rows = useMemo(() => catalogRows(store), [store]);
  const visible = useMemo(() => filterAndSortRows(rows, filter, sort), [rows, filter, sort]);
  const suggestions = useMemo(() => suggestionValues(rows.map((r) => r.card)), [rows]);
  const selected = rows.find((r) => r.card.id === selectedId) ?? null;
  const counts = useMemo(() => {
    const c: Record<RowStatus, number> = { builtin: 0, edited: 0, custom: 0, removed: 0 };
    for (const r of rows) c[r.status] += 1;
    return c;
  }, [rows]);
  const pending = counts.edited + counts.custom + counts.removed;
  const filtered = filter !== DEFAULT_FILTER || sort !== null;

  const otherNames = useMemo(
    () => (editing ? rows.filter((r) => r.card.id !== editing.id).map((r) => r.card.name) : []),
    [rows, editing],
  );

  const toggleSort = (key: SortKey) =>
    setSort((s) => (s?.key !== key ? { key, dir: 1 } : s.dir === 1 ? { key, dir: -1 } : null));

  const handleSave = (card: CatalogCard) => {
    const before = new Set(useCatalogStore.getState().store.custom.map((c) => c.id));
    void save(card);
    // New cards get their id inside the store; select whichever custom id appeared.
    const created = useCatalogStore.getState().store.custom.find((c) => !before.has(c.id));
    setSelectedId(created?.id ?? card.id);
    setEditing(null);
  };

  return (
    <div data-ui-overlay style={SCREEN_STYLE}>
      <header style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '14px 20px', borderBottom: `1px solid ${BORDER}` }}>
        <button type="button" onClick={() => goTo('menu')} style={BUTTON_STYLE}>
          ← Back
        </button>
        <div style={{ fontSize: 24, fontWeight: 900, letterSpacing: 4, color: GOLD }}>CONFIGURE</div>
        <div style={{ color: MUTED }}>Card catalog · {rows.length} cards</div>
        <div style={{ flex: 1 }} />
        <div style={{ color: MUTED, fontSize: 12, textAlign: 'right' }} data-testid="storage-status">
          {status !== 'ready'
            ? 'Loading saved cards…'
            : saving
              ? 'Saving…'
              : backend === 'file'
                ? `Saved to ${CARD_STORE_FILE}`
                : 'Saved in this browser only (run the dev server to save to the repo)'}
          {warning && <div style={{ color: '#f2c94c' }}>{warning}</div>}
        </div>
        <button type="button" onClick={() => setEditing(blankCard('hero'))} style={PRIMARY_BUTTON_STYLE}>
          + New Card
        </button>
      </header>

      {pending > 0 && (
        <div
          role="note"
          style={{ padding: '7px 20px', background: 'rgba(242,201,76,0.08)', borderBottom: `1px solid ${BORDER}`, color: '#f2c94c', fontSize: 12 }}
        >
          {pending} pending change{pending === 1 ? '' : 's'} ({counts.custom} custom, {counts.edited} edited, {counts.removed} marked for
          removal). Only cards marked “In game” are used in matches — custom cards and edits need engine/AI support before they can be
          played.
        </div>
      )}

      <div style={{ display: 'flex', gap: 10, padding: '10px 20px', alignItems: 'center', flexWrap: 'wrap' }}>
        <input
          aria-label="Search cards"
          placeholder="Search name, type, ability text…"
          value={filter.search}
          onChange={(e) => setFilter({ ...filter, search: e.target.value })}
          style={{ ...INPUT_STYLE, width: 280 }}
        />
        <Select label="Type filter" value={filter.kind} onChange={(kind) => setFilter({ ...filter, kind: kind as CardKind | 'all' })}>
          <option value="all">All types</option>
          {(['hero', 'equipment', 'ability'] as const).map((k) => (
            <option key={k} value={k}>
              {KIND_LABEL[k]}
            </option>
          ))}
        </Select>
        <Select label="Allegiance filter" value={filter.allegiance} onChange={(allegiance) => setFilter({ ...filter, allegiance })}>
          <option value="">All allegiances</option>
          {suggestions.allegiance.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </Select>
        <Select label="Status filter" value={filter.status} onChange={(s) => setFilter({ ...filter, status: s as RowStatus | 'all' })}>
          <option value="all">All statuses</option>
          {(Object.keys(STATUS_LABEL) as RowStatus[]).map((s) => (
            <option key={s} value={s}>
              {STATUS_LABEL[s]} ({counts[s]})
            </option>
          ))}
        </Select>
        {filtered && (
          <button
            type="button"
            style={SMALL_BUTTON_STYLE}
            onClick={() => {
              setFilter(DEFAULT_FILTER);
              setSort(null);
            }}
          >
            Clear
          </button>
        )}
        <div style={{ color: MUTED, marginLeft: 'auto' }}>
          Showing {visible.length} of {rows.length}
        </div>
      </div>

      <div style={{ display: 'flex', flex: 1, minHeight: 0, gap: 14, padding: '0 20px 16px' }}>
        <div style={{ flex: 1, minWidth: 0, overflow: 'auto', border: `1px solid ${BORDER}`, borderRadius: 8 }}>
          <table style={{ borderCollapse: 'collapse', width: 'max-content', minWidth: '100%' }}>
            <thead>
              <tr>
                {COLUMNS.map((c) => (
                  <th
                    key={c.label}
                    style={{ ...TH_STYLE, ...(c.width ? { minWidth: c.width } : {}) }}
                    aria-sort={c.sort && sort?.key === c.sort ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}
                  >
                    {c.sort ? (
                      <button type="button" onClick={() => toggleSort(c.sort!)} style={SORT_BUTTON_STYLE}>
                        {c.label}
                        <span style={{ opacity: sort?.key === c.sort ? 1 : 0.3 }}>{sort?.key === c.sort && sort.dir === -1 ? ' ▼' : ' ▲'}</span>
                      </button>
                    ) : (
                      c.label
                    )}
                  </th>
                ))}
                <th style={{ ...TH_STYLE, right: 0, zIndex: 3 }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => {
                const id = row.card.id;
                const isSelected = id === selectedId;
                return (
                  <tr
                    key={id}
                    data-card-id={id}
                    onClick={() => setSelectedId(isSelected ? null : id)}
                    style={{
                      cursor: 'pointer',
                      background: isSelected ? 'rgba(255,214,107,0.10)' : undefined,
                      opacity: row.status === 'removed' ? 0.55 : 1,
                    }}
                  >
                    {COLUMNS.map((c) => (
                      <td
                        key={c.label}
                        style={{ ...TD_STYLE, ...(c.width ? { maxWidth: c.width } : {}), textAlign: c.numeric ? 'right' : 'left' }}
                      >
                        {c.render(row)}
                      </td>
                    ))}
                    <td style={{ ...TD_STYLE, position: 'sticky', right: 0, background: '#141920' }} onClick={(e) => e.stopPropagation()}>
                      <RowActions
                        row={row}
                        confirming={confirmDelete === id}
                        onEdit={() => setEditing(row.card)}
                        onAskDelete={() => setConfirmDelete(id)}
                        onCancelDelete={() => setConfirmDelete(null)}
                        onDelete={() => {
                          void remove(id);
                          setConfirmDelete(null);
                          if (row.status === 'custom' && isSelected) setSelectedId(null);
                        }}
                        onRevert={() => void revert(id)}
                        onRestore={() => void restore(id)}
                      />
                    </td>
                  </tr>
                );
              })}
              {visible.length === 0 && (
                <tr>
                  <td colSpan={COLUMNS.length + 1} style={{ ...TD_STYLE, textAlign: 'center', color: MUTED, padding: 24 }}>
                    No cards match these filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {selected && (
          <aside style={{ width: 300, flexShrink: 0, overflowY: 'auto' }} aria-label="Card preview">
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
              <span style={SIDE_LABEL_STYLE}>PREVIEW</span>
              <button type="button" style={SMALL_BUTTON_STYLE} onClick={() => setSelectedId(null)} aria-label="Close preview">
                ✕
              </button>
            </div>
            <CardPreview card={selected.card} status={selected.status} />
            {selected.status === 'edited' && selected.original && (
              <Fragment>
                <div style={{ ...SIDE_LABEL_STYLE, display: 'block', margin: '14px 0 8px' }}>LIVE IN GAME</div>
                <CardPreview card={selected.original} status="builtin" style={{ opacity: 0.8 }} />
              </Fragment>
            )}
            <button type="button" style={{ ...BUTTON_STYLE, width: '100%', marginTop: 10 }} onClick={() => setEditing(selected.card)}>
              Edit this card
            </button>
          </aside>
        )}
      </div>

      {editing && (
        <CardBuilderModal
          key={editing.id || 'new'}
          initial={editing}
          otherNames={otherNames}
          suggestions={suggestions}
          onSave={handleSave}
          onCancel={() => setEditing(null)}
        />
      )}
    </div>
  );
}

function RowActions(props: {
  row: CatalogRow;
  confirming: boolean;
  onEdit: () => void;
  onAskDelete: () => void;
  onCancelDelete: () => void;
  onDelete: () => void;
  onRevert: () => void;
  onRestore: () => void;
}) {
  const { row } = props;
  const name = row.card.name;
  if (props.confirming) {
    return (
      <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
        <span style={{ color: '#eb5757' }}>{row.status === 'custom' ? 'Delete?' : 'Mark removed?'}</span>
        <button type="button" style={{ ...SMALL_BUTTON_STYLE, color: '#eb5757', borderColor: '#eb575766' }} onClick={props.onDelete}>
          Yes
        </button>
        <button type="button" style={SMALL_BUTTON_STYLE} onClick={props.onCancelDelete}>
          No
        </button>
      </div>
    );
  }
  return (
    <div style={{ display: 'flex', gap: 4 }}>
      <button type="button" style={SMALL_BUTTON_STYLE} aria-label={`Edit ${name}`} onClick={props.onEdit}>
        Edit
      </button>
      {row.status === 'edited' && (
        <button type="button" style={SMALL_BUTTON_STYLE} aria-label={`Revert ${name}`} onClick={props.onRevert}>
          Revert
        </button>
      )}
      {row.status === 'removed' ? (
        <button type="button" style={SMALL_BUTTON_STYLE} aria-label={`Restore ${name}`} onClick={props.onRestore}>
          Restore
        </button>
      ) : (
        <button type="button" style={SMALL_BUTTON_STYLE} aria-label={`Delete ${name}`} onClick={props.onAskDelete}>
          Delete
        </button>
      )}
    </div>
  );
}

function Select(props: { label: string; value: string; onChange: (v: string) => void; children: ReactNode }) {
  return (
    <select
      aria-label={props.label}
      value={props.value}
      onChange={(e) => props.onChange(e.target.value)}
      style={{ ...INPUT_STYLE, width: 'auto' }}
    >
      {props.children}
    </select>
  );
}

const SIDE_LABEL_STYLE: CSSProperties = { color: MUTED, fontWeight: 700, fontSize: 11, letterSpacing: 0.5 };

const TH_STYLE: CSSProperties = {
  position: 'sticky',
  top: 0,
  zIndex: 2,
  background: '#1a2029',
  borderBottom: `1px solid ${BORDER}`,
  padding: '7px 8px',
  textAlign: 'left',
  fontSize: 11,
  color: MUTED,
  textTransform: 'uppercase',
  letterSpacing: 0.4,
  whiteSpace: 'nowrap',
};

const TD_STYLE: CSSProperties = {
  borderBottom: '1px solid #20262e',
  padding: '6px 8px',
  verticalAlign: 'top',
  fontSize: 12,
  lineHeight: 1.35,
};

const SORT_BUTTON_STYLE: CSSProperties = {
  background: 'none',
  border: 'none',
  padding: 0,
  color: 'inherit',
  font: 'inherit',
  textTransform: 'inherit',
  letterSpacing: 'inherit',
  cursor: 'pointer',
};
