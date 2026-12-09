import { describe, expect, it } from 'vitest';
import type { Card } from '../state/types';
import {
  FACE_H,
  FACE_REGIONS,
  FACE_W,
  badgeRects,
  clampLines,
  faceCacheKey,
  rulesBlocks,
  statBadges,
  typeLine,
  wrapText,
} from './cardLayout';

const measure = (s: string) => s.length;

function card(over: Partial<Card>): Card {
  return {
    id: 'x',
    type: 'A',
    name: 'Test',
    cost: 1,
    rarity: 'Common',
    effect: '',
    flavor: '',
    ...over,
  } as Card;
}

describe('FACE_REGIONS', () => {
  it('stack top-to-bottom inside the face without overlapping', () => {
    const order = [FACE_REGIONS.banner, FACE_REGIONS.art, FACE_REGIONS.typeLine, FACE_REGIONS.rules, FACE_REGIONS.footer];
    for (let i = 1; i < order.length; i++) {
      expect(order[i].y).toBeGreaterThanOrEqual(order[i - 1].y + order[i - 1].h);
    }
    for (const r of order) {
      expect(r.x + r.w).toBeLessThanOrEqual(FACE_W);
      expect(r.y + r.h).toBeLessThanOrEqual(FACE_H);
    }
  });
});

describe('statBadges', () => {
  it('shows HP/DMG/ACC for heroes and adds ARM only when armored', () => {
    expect(statBadges(card({ hp: 30, dmg: 10, acc: 70 })).map((b) => b.label)).toEqual(['HP', 'DMG', 'ACC']);
    expect(statBadges(card({ hp: 30, dmg: 10, acc: 70, armor: 2 })).map((b) => `${b.label}${b.value}`)).toEqual([
      'HP30',
      'DMG10/0',
      'ACC70',
      'ARM2',
    ]);
  });

  it('shows DMG as hit/miss, using the card Miss DMG or the rounded-to-tens default', () => {
    const dmgBadge = (c: Card) => statBadges(c).find((b) => b.label === 'DMG')!.value;
    expect(dmgBadge(card({ hp: 30, dmg: 90, acc: 70 }))).toBe('90/40');
    expect(dmgBadge(card({ hp: 30, dmg: 50, acc: 70, missDmg: 50 }))).toBe('50/50');
  });

  it('shows signed equipment bonuses and nothing for abilities', () => {
    expect(statBadges(card({ type: 'C', equipStats: { dmg: 5, acc: 10 } })).map((b) => b.value)).toEqual(['+5', '+10']);
    expect(statBadges(card({ type: 'C' }))).toEqual([]);
    expect(statBadges(card({ type: 'B' }))).toEqual([]);
  });
});

describe('badgeRects', () => {
  it('splits the region evenly and fills its width exactly', () => {
    const rects = badgeRects({ x: 10, y: 0, w: 100, h: 20 }, 3, 5);
    expect(rects).toHaveLength(3);
    expect(rects[0].x).toBe(10);
    expect(rects[2].x + rects[2].w).toBeCloseTo(110);
    expect(badgeRects({ x: 0, y: 0, w: 10, h: 10 }, 0)).toEqual([]);
  });
});

describe('typeLine', () => {
  it('joins family and subtype', () => {
    expect(typeLine(card({ subType: 'Recon' }))).toBe('HERO // RECON');
    expect(typeLine(card({ type: 'B', timing: 'Battle' }))).toMatch(/\/\/ BATTLE$/);
    expect(typeLine(card({ type: 'B', timing: 'Main', continuous: true }))).toMatch(/\/\/ CONTINUOUS$/);
  });
});

describe('rulesBlocks', () => {
  it('splits short "Title: body" hero abilities', () => {
    expect(rulesBlocks(card({ abilities: ['Overwatch: Deal 5 damage.'] }))).toEqual([
      { title: 'Overwatch', body: 'Deal 5 damage.' },
    ]);
  });

  it('keeps long leading phrases as plain body text', () => {
    const text = 'When this card is equipped to a hero of any kind: gain 5.';
    expect(rulesBlocks(card({ abilities: [text] }))).toEqual([{ body: text }]);
  });

  it('drops placeholder effect text', () => {
    expect(rulesBlocks(card({ effect: 'No special ability.' }))).toEqual([]);
    expect(rulesBlocks(card({ type: 'B', effect: 'Draw a card.' }))).toEqual([{ body: 'Draw a card.' }]);
  });
});

describe('wrapText / clampLines', () => {
  it('wraps greedily and keeps over-long words whole', () => {
    expect(wrapText('aa bb cc', 5, measure)).toEqual(['aa bb', 'cc']);
    expect(wrapText('abcdefgh ij', 5, measure)).toEqual(['abcdefgh', 'ij']);
  });

  it('ellipsizes the last kept line within the width', () => {
    expect(clampLines(['aaaaa', 'bbbbb', 'ccc'], 2, 5, measure)).toEqual(['aaaaa', 'bbbb…']);
    expect(clampLines(['a', 'b'], 2, 5, measure)).toEqual(['a', 'b']);
  });
});

describe('faceCacheKey', () => {
  it('varies with armor bars but not instance id', () => {
    const a = card({ id: '1' });
    const b = card({ id: '2' });
    expect(faceCacheKey(a, 0)).toBe(faceCacheKey(b, 0));
    expect(faceCacheKey(a, 0)).not.toBe(faceCacheKey(a, 1));
  });
});
