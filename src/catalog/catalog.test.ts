import { describe, expect, it } from 'vitest';
import {
  ABILITY_LIBRARY,
  buildCatalog,
  EQUIPMENT_LIBRARY,
  HERO_LIBRARY,
  PLAYABLE_DECKS,
} from '../state/cardData';
import {
  blankCard,
  builtinCards,
  builtinId,
  catalogRows,
  emptyStore,
  filterAndSortRows,
  filterSuggestions,
  parseCardStore,
  removeCard,
  restoreCard,
  revertCard,
  suggestionValues,
  upsertCard,
  validateCard,
  type CatalogCard,
  type EquipmentCard,
  type HeroCard,
  type RowFilter,
} from './catalog';

const ALL: RowFilter = { search: '', kind: 'all', allegiance: '', status: 'all' };
const byName = (name: string) => builtinCards().find((c) => c.name === name)!;

function hero(over: Partial<HeroCard> = {}): HeroCard {
  return { ...(blankCard('hero') as HeroCard), name: 'Test Hero', subType: 'Infantry', allegiance: 'Coalition', ...over };
}

describe('builtinCards', () => {
  it('lists every card in cardData with sheet fields', () => {
    const cards = builtinCards();
    expect(cards).toHaveLength(HERO_LIBRARY.length + EQUIPMENT_LIBRARY.length + ABILITY_LIBRARY.length);
    expect(cards).toHaveLength(99);
    expect(new Set(cards.map((c) => c.id)).size).toBe(99);
    expect(cards.filter((c) => c.kind === 'hero').every((c) => (c as HeroCard).species === 'Human')).toBe(true);
  });

  it('derives equip restrictions from the ability text like cardRules does', () => {
    expect((byName('Ballistic Armor Plate') as EquipmentCard).equipRestriction).toBe('Human');
    expect((byName('High-Ground Deployment') as EquipmentCard).equipRestriction).toBe('Human Recon');
  });
});

describe('validateCard', () => {
  it('accepts a complete hero and rejects missing/invalid fields', () => {
    expect(validateCard(hero(), [])).toEqual({});
    const errors = validateCard(hero({ name: ' ', allegiance: '', level: 5, hp: NaN, commander: true }), []);
    expect(Object.keys(errors).sort()).toEqual(['allegiance', 'commander', 'hp', 'level', 'name']);
  });

  it('requires Miss DMG in tens, at least 0 and at most DMG', () => {
    expect(hero().missDmg).toBe(20);
    expect(validateCard(hero({ dmg: 50, missDmg: 50 }), [])).toEqual({});
    expect(validateCard(hero({ missDmg: 25 }), []).missDmg).toMatch(/multiple of 10/);
    expect(validateCard(hero({ missDmg: -10 }), []).missDmg).toMatch(/multiple of 10/);
    expect(validateCard(hero({ dmg: 50, missDmg: 60 }), []).missDmg).toMatch(/more than DMG/);
  });

  it('requires a unique name (case-insensitive)', () => {
    expect(validateCard(hero({ name: 'gladiator' }), ['Gladiator']).name).toMatch(/already exists/);
  });

  it('gates weapon class on Weapon subtype', () => {
    const e = { ...(blankCard('equipment') as EquipmentCard), name: 'Gun' };
    expect(validateCard({ ...e, subType: 'Weapon' }, []).weaponClass).toBeDefined();
    expect(validateCard({ ...e, subType: 'Armor', weaponClass: 'Rifle' }, []).weaponClass).toBeDefined();
    expect(validateCard({ ...e, subType: 'Weapon', weaponClass: 'Rifle' }, [])).toEqual({});
    expect(validateCard({ ...e, subType: 'Armor', stats: { armor: -10 } }, [])['stats.armor']).toBeDefined();
  });

  it('requires ability timing and text', () => {
    expect(Object.keys(validateCard({ ...blankCard('ability'), name: 'Zap' }, [])).sort()).toEqual(['text', 'timing']);
  });
});

describe('store mutations', () => {
  it('adds new cards as custom with a generated id and normalized fields', () => {
    const s = upsertCard(emptyStore(), hero({ name: '  New Guy ', abilities: ['Punch: hits', '  '] }));
    expect(s.custom).toHaveLength(1);
    expect(s.custom[0].id).toMatch(/^custom:hero:new-guy-/);
    expect(s.custom[0].name).toBe('New Guy');
    expect((s.custom[0] as HeroCard).abilities).toEqual(['Punch: hits']);
    const rows = catalogRows(s);
    expect(rows.at(-1)!.status).toBe('custom');

    const edited = upsertCard(s, { ...s.custom[0], name: 'Renamed' } as CatalogCard);
    expect(edited.custom.map((c) => c.name)).toEqual(['Renamed']);
    expect(removeCard(edited, edited.custom[0].id).custom).toEqual([]);
  });

  it('stores built-in edits as pending overrides that can be reverted', () => {
    const glad = byName('Gladiator') as HeroCard;
    const s = upsertCard(emptyStore(), { ...glad, hp: 999 });
    expect(Object.keys(s.overrides)).toEqual([glad.id]);
    const row = catalogRows(s).find((r) => r.card.id === glad.id)!;
    expect(row.status).toBe('edited');
    expect((row.card as HeroCard).hp).toBe(999);
    expect((row.original as HeroCard).hp).toBe(glad.hp);
    expect(revertCard(s, glad.id).overrides).toEqual({});
    // Saving back to the live values clears the override too.
    expect(upsertCard(s, glad).overrides).toEqual({});
  });

  it('marks built-ins as pending removal and restores them', () => {
    const id = builtinId('hero', 'Gladiator');
    const s = removeCard(emptyStore(), id);
    expect(s.removed).toEqual([id]);
    expect(catalogRows(s).find((r) => r.card.id === id)!.status).toBe('removed');
    expect(restoreCard(s, id).removed).toEqual([]);
  });

  it('never changes gameplay data', () => {
    const before = JSON.stringify({ catalog: buildCatalog((w, n) => `${w}${n}`), decks: PLAYABLE_DECKS, heroes: HERO_LIBRARY });
    let s = upsertCard(emptyStore(), { ...byName('Gladiator'), name: 'Changed' } as CatalogCard);
    s = removeCard(s, builtinId('hero', 'Snow Viper'));
    s = upsertCard(s, hero({ name: 'Brand New' }));
    expect(catalogRows(s)).toHaveLength(100);
    expect(JSON.stringify({ catalog: buildCatalog((w, n) => `${w}${n}`), decks: PLAYABLE_DECKS, heroes: HERO_LIBRARY })).toBe(before);
  });
});

describe('parseCardStore', () => {
  it('keeps valid entries and drops malformed or misplaced ones', () => {
    const good = upsertCard(emptyStore(), hero({ name: 'Keeper' })).custom[0];
    const glad = { ...byName('Gladiator'), hp: 1 };
    const parsed = parseCardStore({
      version: 1,
      custom: [good, { id: 'x', kind: 'hero', name: 'Broken' }, { ...good, id: 'builtin:hero:sneaky' }],
      overrides: { [glad.id]: glad, 'builtin:hero:mismatch': glad, 'custom:x': glad },
      removed: ['builtin:hero:gladiator', 'custom:nope', 5],
    });
    expect(parsed.custom).toEqual([good]);
    expect(Object.keys(parsed.overrides)).toEqual([glad.id]);
    expect(parsed.removed).toEqual(['builtin:hero:gladiator']);
  });

  it('gives older saved Heroes without Miss DMG the rounded default', () => {
    const stored = { ...upsertCard(emptyStore(), hero({ name: 'Old', dmg: 90 })).custom[0], missDmg: undefined };
    const parsed = parseCardStore({ version: 1, custom: [stored], overrides: {}, removed: [] });
    expect((parsed.custom[0] as HeroCard).missDmg).toBe(40);
  });

  it('rejects non-stores', () => {
    expect(() => parseCardStore([])).toThrow();
    expect(() => parseCardStore({ version: 2 })).toThrow(/version/);
  });
});

describe('suggestions', () => {
  it('collects existing values per field, seeded with sheet defaults', () => {
    const s = suggestionValues(builtinCards());
    expect(s.allegiance).toEqual(expect.arrayContaining(['Coalition', 'Dictate']));
    expect(s.species).toEqual(['Human']);
    expect(s.equipSubType).toEqual(expect.arrayContaining(['Weapon', 'Armor', 'Loadout']));
    expect(s.timing).toEqual(expect.arrayContaining(['Main', 'Battle']));
    expect(s.heroSubType).toContain('Recon');
  });

  it('filters with prefix matches first', () => {
    expect(filterSuggestions(['Recon', 'Heavy', 'Engineer', 'Ranger'], 'ne')).toEqual(['Engineer']);
    expect(filterSuggestions(['Coalition', 'Echo', 'Dictate'], 'c')).toEqual(['Coalition', 'Echo', 'Dictate']);
    expect(filterSuggestions(['A', 'B'], '')).toEqual(['A', 'B']);
  });
});

describe('filterAndSortRows', () => {
  const rows = catalogRows(emptyStore());

  it('filters by type, allegiance and search text', () => {
    expect(filterAndSortRows(rows, { ...ALL, kind: 'equipment' }, null)).toHaveLength(EQUIPMENT_LIBRARY.length);
    const dictate = filterAndSortRows(rows, { ...ALL, allegiance: 'Dictate' }, null);
    expect(dictate.length).toBeGreaterThan(0);
    expect(dictate.every((r) => r.card.kind === 'hero' && r.card.allegiance === 'Dictate')).toBe(true);
    expect(filterAndSortRows(rows, { ...ALL, search: 'domination' }, null).map((r) => r.card.name)).toContain('Gladiator');
  });

  it('sorts by a stat in both directions', () => {
    const heroes = { ...ALL, kind: 'hero' as const };
    const asc = filterAndSortRows(rows, heroes, { key: 'hp', dir: 1 }).map((r) => (r.card as HeroCard).hp);
    expect(asc).toEqual([...asc].sort((a, b) => a - b));
    const desc = filterAndSortRows(rows, heroes, { key: 'hp', dir: -1 }).map((r) => (r.card as HeroCard).hp);
    expect(desc).toEqual([...asc].reverse());
  });
});
