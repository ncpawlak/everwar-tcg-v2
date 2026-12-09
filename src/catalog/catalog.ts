import { ABILITY_LIBRARY, EQUIPMENT_LIBRARY, HERO_LIBRARY } from '../state/cardData';
import { defaultMissDmg } from '../state/diceRules';
import type { EquipStats } from '../state/types';

/**
 * Card catalog model for the Configure screen. Mirrors the " full Set Table v3"
 * sheet: Name · Type1 (kind) · Type2 (SubType / timing) · Type3 (Allegiance /
 * Weapon class) · Type4 (Species) · stats · Unique · Commander · Ability 1–3.
 *
 * The built-in rows come from `cardData.ts` (the gameplay source of truth) and
 * are never mutated. Custom cards, edits and removals live in a separate
 * {@link CardStore} that gameplay never reads — the engine and AI only know the
 * cards in `cardData.ts`, so anything authored here is "pending" until a coder
 * wires it in.
 */

export type CardKind = 'hero' | 'equipment' | 'ability';

export const KIND_LABEL: Record<CardKind, string> = { hero: 'Hero', equipment: 'Equipment', ability: 'Ability' };

export interface HeroCard {
  id: string;
  kind: 'hero';
  name: string;
  subType: string;
  allegiance: string;
  species: string;
  level: number;
  hp: number;
  dmg: number;
  /** Damage on a miss (multiple of 10, 0..DMG). */
  missDmg: number;
  acc: number;
  armorBars: number;
  armor: number;
  unique: boolean;
  commander: boolean;
  abilities: string[];
}

export interface EquipmentCard {
  id: string;
  kind: 'equipment';
  name: string;
  subType: string;
  weaponClass: string;
  unique: boolean;
  stats: EquipStats;
  /** "Can only be equipped to … Heroes" words, e.g. "Human Recon"; '' = any Hero. */
  equipRestriction: string;
  abilities: string[];
}

export interface AbilityCard {
  id: string;
  kind: 'ability';
  name: string;
  timing: string;
  text: string;
}

export type CatalogCard = HeroCard | EquipmentCard | AbilityCard;

/** Persisted authoring layer. Gameplay never reads this. */
export interface CardStore {
  version: 1;
  /** Brand-new cards (never playable until the engine supports them). */
  custom: CatalogCard[];
  /** Pending edits to built-in cards, keyed by built-in id. */
  overrides: Record<string, CatalogCard>;
  /** Built-in ids marked for removal (pending; games still use them). */
  removed: string[];
}

export type RowStatus = 'builtin' | 'edited' | 'custom' | 'removed';

export interface CatalogRow {
  card: CatalogCard;
  status: RowStatus;
  /** The untouched built-in card (absent for custom cards). */
  original?: CatalogCard;
}

export const SPECIES_DEFAULT = 'Human';
export const HERO_ABILITY_MAX = 3;

export function emptyStore(): CardStore {
  return { version: 1, custom: [], overrides: {}, removed: [] };
}

export function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
}

export function builtinId(kind: CardKind, name: string): string {
  return `builtin:${kind}:${slugify(name)}`;
}

export function isBuiltinId(id: string): boolean {
  return id.startsWith('builtin:');
}

/** Mirrors `equipRestriction` in cardRules.ts so the table shows what the engine enforces. */
export function restrictionFromText(abilities: readonly string[]): string {
  for (const a of abilities) {
    const m = /Can only be equipped to ([\w\s-]+?) Heroes/i.exec(a);
    if (m) return m[1].trim().split(/\s+/).join(' ');
  }
  return '';
}

let builtinCache: CatalogCard[] | null = null;

/** Every card in `cardData.ts` as a catalog card (99 cards). */
export function builtinCards(): CatalogCard[] {
  if (builtinCache) return builtinCache;
  const heroes: HeroCard[] = HERO_LIBRARY.map((h) => ({
    id: builtinId('hero', h.name),
    kind: 'hero',
    name: h.name,
    subType: h.subType,
    allegiance: h.allegiance,
    // Every Hero in the set is Human (sheet Type4; see cardRules.equipAllowedOn).
    species: SPECIES_DEFAULT,
    level: h.level,
    hp: h.hp,
    dmg: h.dmg,
    missDmg: h.missDmg ?? defaultMissDmg(h.dmg),
    acc: h.acc,
    armorBars: h.armorBars,
    armor: h.armor,
    unique: h.unique,
    commander: h.commander,
    abilities: [...h.abilities],
  }));
  const equipment: EquipmentCard[] = EQUIPMENT_LIBRARY.map((e) => ({
    id: builtinId('equipment', e.name),
    kind: 'equipment',
    name: e.name,
    subType: e.subType,
    weaponClass: e.weaponClass,
    unique: e.unique,
    stats: { ...(e.stats ?? {}) },
    equipRestriction: restrictionFromText(e.abilities),
    abilities: [...e.abilities],
  }));
  const abilities: AbilityCard[] = ABILITY_LIBRARY.map((a) => ({
    id: builtinId('ability', a.name),
    kind: 'ability',
    name: a.name,
    timing: a.timing,
    text: a.text,
  }));
  builtinCache = [...heroes, ...equipment, ...abilities];
  return builtinCache;
}

/** Built-ins (with pending edits/removals flagged) followed by custom cards. */
export function catalogRows(store: CardStore, builtins: readonly CatalogCard[] = builtinCards()): CatalogRow[] {
  const removed = new Set(store.removed);
  const rows: CatalogRow[] = builtins.map((b) => {
    const o = store.overrides[b.id];
    if (removed.has(b.id)) return { card: o ?? b, status: 'removed', original: b };
    return o ? { card: o, status: 'edited', original: b } : { card: b, status: 'builtin', original: b };
  });
  for (const c of store.custom) rows.push({ card: c, status: 'custom' });
  return rows;
}

// ---------------------------------------------------------------------------
// Blank cards for the builder
// ---------------------------------------------------------------------------

export function blankCard(kind: CardKind): CatalogCard {
  switch (kind) {
    case 'hero':
      return {
        id: '', kind, name: '', subType: '', allegiance: '', species: SPECIES_DEFAULT, level: 1,
        hp: 100, dmg: 50, missDmg: defaultMissDmg(50), acc: 70, armorBars: 0, armor: 0, unique: false, commander: false, abilities: [],
      };
    case 'equipment':
      return { id: '', kind, name: '', subType: '', weaponClass: '', unique: false, stats: {}, equipRestriction: '', abilities: [] };
    case 'ability':
      return { id: '', kind, name: '', timing: '', text: '' };
  }
}

/** Switch a draft to another kind, keeping the name. */
export function changeKind(card: CatalogCard, kind: CardKind): CatalogCard {
  if (card.kind === kind) return card;
  return { ...blankCard(kind), id: card.id, name: card.name } as CatalogCard;
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

export type ValidationErrors = Partial<Record<string, string>>;

const isInt = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n);

function nonNegInt(errors: ValidationErrors, key: string, v: unknown, label: string) {
  if (!isInt(v) || v < 0) errors[key] = `${label} must be a whole number ≥ 0`;
}

/**
 * Field-level errors for a draft card (empty object = valid). `otherNames` are
 * the names of every other card in the catalog; names must be unique
 * (case-insensitive) because decklists reference cards by name.
 */
export function validateCard(card: CatalogCard, otherNames: Iterable<string>): ValidationErrors {
  const errors: ValidationErrors = {};
  const name = card.name.trim();
  if (!name) errors.name = 'Name is required';
  else {
    const lower = name.toLowerCase();
    for (const n of otherNames) {
      if (n.trim().toLowerCase() === lower) {
        errors.name = `A card named "${n}" already exists`;
        break;
      }
    }
  }
  if (card.kind === 'hero') {
    if (!card.subType.trim()) errors.subType = 'SubType is required';
    if (!card.allegiance.trim()) errors.allegiance = 'Allegiance is required';
    if (!card.species.trim()) errors.species = 'Species is required';
    if (!isInt(card.level) || card.level < 1 || card.level > 4) errors.level = 'Level must be 1–4';
    if (!isInt(card.hp) || card.hp < 1) errors.hp = 'HP must be a whole number ≥ 1';
    nonNegInt(errors, 'dmg', card.dmg, 'DMG');
    if (!isInt(card.missDmg) || card.missDmg < 0 || card.missDmg % 10 !== 0) errors.missDmg = 'Miss DMG must be a multiple of 10 ≥ 0';
    else if (isInt(card.dmg) && card.missDmg > card.dmg) errors.missDmg = 'Miss DMG can’t be more than DMG';
    nonNegInt(errors, 'acc', card.acc, 'ACC');
    nonNegInt(errors, 'armorBars', card.armorBars, 'Armor Bars');
    nonNegInt(errors, 'armor', card.armor, 'Armor');
    if (card.commander && card.level !== 4) errors.commander = 'Commanders are Level 4';
    if (card.abilities.filter((a) => a.trim()).length > HERO_ABILITY_MAX) errors.abilities = `At most ${HERO_ABILITY_MAX} abilities`;
  } else if (card.kind === 'equipment') {
    if (!card.subType.trim()) errors.subType = 'SubType is required';
    const isWeapon = card.subType.trim().toLowerCase() === 'weapon';
    if (isWeapon && !card.weaponClass.trim()) errors.weaponClass = 'Weapons need a weapon class';
    if (!isWeapon && card.weaponClass.trim()) errors.weaponClass = 'Only Weapons have a weapon class';
    for (const k of ['hp', 'dmg', 'acc', 'armor', 'armorBars', 'medicHp', 'unarmedReduction'] as const) {
      const v = card.stats[k];
      if (v !== undefined) nonNegInt(errors, `stats.${k}`, v, k);
    }
    if (card.abilities.filter((a) => a.trim()).length > HERO_ABILITY_MAX) errors.abilities = `At most ${HERO_ABILITY_MAX} abilities`;
  } else {
    if (!card.timing.trim()) errors.timing = 'Timing is required';
    if (!card.text.trim()) errors.text = 'Ability text is required';
  }
  return errors;
}

/** Trim strings, drop blank ability lines and zero/empty stats before saving. */
export function normalizeCard(card: CatalogCard): CatalogCard {
  const name = card.name.trim();
  if (card.kind === 'hero') {
    return {
      ...card, name, subType: card.subType.trim(), allegiance: card.allegiance.trim(), species: card.species.trim(),
      abilities: card.abilities.map((a) => a.trim()).filter(Boolean),
    };
  }
  if (card.kind === 'equipment') {
    const stats: Record<string, number | boolean> = {};
    for (const [k, v] of Object.entries(card.stats)) {
      if ((typeof v === 'number' && v !== 0) || v === true) stats[k] = v;
    }
    return {
      ...card, name, subType: card.subType.trim(), weaponClass: card.weaponClass.trim(), stats: stats as EquipStats,
      equipRestriction: card.equipRestriction.trim().split(/\s+/).filter(Boolean).join(' '),
      abilities: card.abilities.map((a) => a.trim()).filter(Boolean),
    };
  }
  return { ...card, name, timing: card.timing.trim(), text: card.text.trim() };
}

// ---------------------------------------------------------------------------
// Store mutations (pure)
// ---------------------------------------------------------------------------

let idCounter = 0;
export function newCustomId(card: CatalogCard): string {
  idCounter += 1;
  return `custom:${card.kind}:${slugify(card.name) || 'card'}-${Date.now().toString(36)}${idCounter}`;
}

function sameCard(a: CatalogCard, b: CatalogCard): boolean {
  return JSON.stringify(normalizeCard(a)) === JSON.stringify(normalizeCard(b));
}

/** Save a draft: new card → custom; custom → replace; built-in → pending override. */
export function upsertCard(store: CardStore, draft: CatalogCard): CardStore {
  const card = normalizeCard(draft);
  if (card.id && isBuiltinId(card.id)) {
    const original = builtinCards().find((b) => b.id === card.id);
    const overrides = { ...store.overrides };
    // Saving a built-in back to its live values clears the pending edit.
    if (original && sameCard(original, card)) delete overrides[card.id];
    else overrides[card.id] = card;
    return { ...store, overrides };
  }
  if (card.id && store.custom.some((c) => c.id === card.id)) {
    return { ...store, custom: store.custom.map((c) => (c.id === card.id ? card : c)) };
  }
  return { ...store, custom: [...store.custom, { ...card, id: newCustomId(card) }] };
}

/** Delete a custom card outright, or mark a built-in as pending removal. */
export function removeCard(store: CardStore, id: string): CardStore {
  if (isBuiltinId(id)) return store.removed.includes(id) ? store : { ...store, removed: [...store.removed, id] };
  return { ...store, custom: store.custom.filter((c) => c.id !== id) };
}

/** Undo a pending removal of a built-in. */
export function restoreCard(store: CardStore, id: string): CardStore {
  return { ...store, removed: store.removed.filter((r) => r !== id) };
}

/** Drop a pending edit so the built-in shows its live values again. */
export function revertCard(store: CardStore, id: string): CardStore {
  if (!(id in store.overrides)) return store;
  const overrides = { ...store.overrides };
  delete overrides[id];
  return { ...store, overrides };
}

// ---------------------------------------------------------------------------
// Parsing persisted data
// ---------------------------------------------------------------------------

const str = (v: unknown): v is string => typeof v === 'string';
const bool = (v: unknown): v is boolean => typeof v === 'boolean';
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const strArr = (v: unknown): v is string[] => Array.isArray(v) && v.every(str);
const NUM_STATS = ['hp', 'dmg', 'acc', 'armor', 'armorBars', 'medicHp', 'unarmedReduction'];

/** Shape-check one persisted card; returns null when it isn't a usable card. */
export function parseCard(raw: unknown): CatalogCard | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const { id, name } = r;
  if (!str(id) || !str(name)) return null;
  if (r.kind === 'hero') {
    const { subType, allegiance, species, level, hp, dmg, acc, armorBars, armor, unique, commander, abilities } = r;
    if (!str(subType) || !str(allegiance) || !str(species)) return null;
    if (!num(level) || !num(hp) || !num(dmg) || !num(acc) || !num(armorBars) || !num(armor)) return null;
    if (!bool(unique) || !bool(commander) || !strArr(abilities)) return null;
    // Cards saved before Miss DMG existed get the default.
    const missDmg = num(r.missDmg) ? r.missDmg : defaultMissDmg(dmg);
    return { id, kind: 'hero', name, subType, allegiance, species, level, hp, dmg, missDmg, acc, armorBars, armor, unique, commander, abilities };
  }
  if (r.kind === 'equipment') {
    const { subType, weaponClass, unique, abilities, stats: rawStats, equipRestriction } = r;
    if (!str(subType) || !str(weaponClass) || !bool(unique) || !strArr(abilities)) return null;
    if (!rawStats || typeof rawStats !== 'object' || Array.isArray(rawStats)) return null;
    const stats: Record<string, number | boolean> = {};
    for (const [k, v] of Object.entries(rawStats as Record<string, unknown>)) {
      if (NUM_STATS.includes(k) && num(v)) stats[k] = v;
      else if (k === 'destroyOnBarLoss' && bool(v)) stats[k] = v;
    }
    return {
      id, kind: 'equipment', name, subType, weaponClass, unique, stats: stats as EquipStats,
      equipRestriction: str(equipRestriction) ? equipRestriction : '', abilities,
    };
  }
  if (r.kind === 'ability') {
    const { timing, text } = r;
    if (!str(timing) || !str(text)) return null;
    return { id, kind: 'ability', name, timing, text };
  }
  return null;
}

/** Parse a persisted store, dropping malformed entries. Throws if it isn't a store at all. */
export function parseCardStore(raw: unknown): CardStore {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Card store must be a JSON object');
  const r = raw as Record<string, unknown>;
  if (r.version !== 1) throw new Error(`Unsupported card store version: ${String(r.version)}`);
  const custom = Array.isArray(r.custom)
    ? r.custom.map(parseCard).filter((c): c is CatalogCard => !!c && !isBuiltinId(c.id))
    : [];
  const overrides: Record<string, CatalogCard> = {};
  if (r.overrides && typeof r.overrides === 'object' && !Array.isArray(r.overrides)) {
    for (const [id, v] of Object.entries(r.overrides as Record<string, unknown>)) {
      const c = parseCard(v);
      if (c && c.id === id && isBuiltinId(id)) overrides[id] = c;
    }
  }
  const removed = Array.isArray(r.removed) ? [...new Set(r.removed.filter(str).filter(isBuiltinId))] : [];
  return { version: 1, custom, overrides, removed };
}

// ---------------------------------------------------------------------------
// Auto-fill suggestions
// ---------------------------------------------------------------------------

export type SuggestField =
  | 'heroSubType' | 'allegiance' | 'species' | 'equipSubType' | 'weaponClass' | 'timing' | 'equipRestriction';

const SEED: Record<SuggestField, string[]> = {
  heroSubType: [],
  allegiance: [],
  species: [SPECIES_DEFAULT],
  equipSubType: ['Weapon', 'Armor', 'Loadout'],
  weaponClass: [],
  timing: ['Main', 'Battle', 'Cont.'],
  equipRestriction: [],
};

/** Distinct existing values per auto-fill field, most common first. */
export function suggestionValues(cards: readonly CatalogCard[]): Record<SuggestField, string[]> {
  const fields = Object.keys(SEED) as SuggestField[];
  const counts = Object.fromEntries(fields.map((f) => [f, new Map<string, number>()])) as Record<SuggestField, Map<string, number>>;
  const add = (f: SuggestField, v: string) => {
    const t = v.trim();
    if (t) counts[f].set(t, (counts[f].get(t) ?? 0) + 1);
  };
  for (const f of fields) for (const v of SEED[f]) add(f, v);
  for (const c of cards) {
    if (c.kind === 'hero') {
      add('heroSubType', c.subType);
      add('allegiance', c.allegiance);
      add('species', c.species);
    } else if (c.kind === 'equipment') {
      add('equipSubType', c.subType);
      add('weaponClass', c.weaponClass);
      add('equipRestriction', c.equipRestriction);
    } else add('timing', c.timing);
  }
  const out = {} as Record<SuggestField, string[]>;
  for (const f of fields) {
    out[f] = [...counts[f].entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([v]) => v);
  }
  return out;
}

/** Options matching `query`: prefix matches first, then substring matches. */
export function filterSuggestions(options: readonly string[], query: string): string[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...options];
  const starts = options.filter((o) => o.toLowerCase().startsWith(q));
  const contains = options.filter((o) => !o.toLowerCase().startsWith(q) && o.toLowerCase().includes(q));
  return [...starts, ...contains];
}

// ---------------------------------------------------------------------------
// Table helpers (sheet-style columns)
// ---------------------------------------------------------------------------

/** Sheet Type2: Hero/Equipment SubType, Ability timing. */
export function type2(c: CatalogCard): string {
  return c.kind === 'ability' ? c.timing : c.subType;
}

/** Sheet Type3: Hero allegiance, Weapon class. */
export function type3(c: CatalogCard): string {
  return c.kind === 'hero' ? c.allegiance : c.kind === 'equipment' ? c.weaponClass : '';
}

/** Sheet Type4: species (Heroes only). */
export function type4(c: CatalogCard): string {
  return c.kind === 'hero' ? c.species : '';
}

/** Ability lines (Ability 1–3 columns). */
export function abilityLines(c: CatalogCard): string[] {
  return c.kind === 'ability' ? [c.text] : c.abilities;
}

export type StatKey = 'level' | 'hp' | 'dmg' | 'missDmg' | 'acc' | 'armorBars' | 'armor';

/** Numeric stat as the sheet shows it; Equipment shows its bonus, Ability blank. */
export function statOf(c: CatalogCard, key: StatKey): number | null {
  if (c.kind === 'hero') return c[key];
  // Equipment DMG bonuses apply to both DMG and Miss DMG, so there's no separate Miss column value.
  if (c.kind === 'equipment') return key === 'level' || key === 'missDmg' ? null : c.stats[key] ?? 0;
  return null;
}

/** Code-only Equipment extras (no sheet column), e.g. "Medic +40 HP". */
export function equipExtras(c: CatalogCard): string[] {
  if (c.kind !== 'equipment') return [];
  const out: string[] = [];
  if (c.stats.medicHp) out.push(`Medic +${c.stats.medicHp} HP`);
  if (c.stats.unarmedReduction) out.push(`−${c.stats.unarmedReduction} from unarmed`);
  if (c.stats.destroyOnBarLoss) out.push('Destroyed on bar loss');
  return out;
}

export type SortKey =
  | 'status' | 'name' | 'kind' | 'type2' | 'type3' | 'type4' | StatKey | 'unique' | 'commander' | 'restriction';

function sortValue(row: CatalogRow, key: SortKey): string | number {
  const c = row.card;
  switch (key) {
    case 'status': return row.status;
    case 'name': return c.name.toLowerCase();
    case 'kind': return ['hero', 'equipment', 'ability'].indexOf(c.kind);
    case 'type2': return type2(c).toLowerCase();
    case 'type3': return type3(c).toLowerCase();
    case 'type4': return type4(c).toLowerCase();
    case 'unique': return c.kind === 'ability' ? -1 : c.unique ? 1 : 0;
    case 'commander': return c.kind === 'hero' && c.commander ? 1 : 0;
    case 'restriction': return c.kind === 'equipment' ? c.equipRestriction.toLowerCase() : '';
    default: return statOf(c, key) ?? -1;
  }
}

export interface RowFilter {
  search: string;
  kind: CardKind | 'all';
  allegiance: string;
  status: RowStatus | 'all';
}

export function filterAndSortRows(
  rows: readonly CatalogRow[],
  f: RowFilter,
  sort: { key: SortKey; dir: 1 | -1 } | null,
): CatalogRow[] {
  const q = f.search.trim().toLowerCase();
  const out = rows.filter((r) => {
    const c = r.card;
    if (f.kind !== 'all' && c.kind !== f.kind) return false;
    if (f.status !== 'all' && r.status !== f.status) return false;
    if (f.allegiance && !(c.kind === 'hero' && c.allegiance === f.allegiance)) return false;
    if (!q) return true;
    const hay = [c.name, KIND_LABEL[c.kind], type2(c), type3(c), type4(c), ...abilityLines(c)].join('\n').toLowerCase();
    return hay.includes(q);
  });
  if (!sort) return out;
  return out
    .map((r, i) => ({ r, i }))
    .sort((a, b) => {
      const av = sortValue(a.r, sort.key);
      const bv = sortValue(b.r, sort.key);
      if (av < bv) return -sort.dir;
      if (av > bv) return sort.dir;
      return a.i - b.i;
    })
    .map((x) => x.r);
}
