import type { Card } from '../state/types';
import { equipmentLabel } from '../state/abilities';
import { baseMissDmg } from '../state/diceRules';
import { STAT_COLOR, TYPE_LABEL } from './cardTheme';

/**
 * Pure layout/content decisions for the painted card face. No canvas, no
 * three.js — the painter (cardFaceTexture) consumes these so the "what goes
 * where" logic is unit-testable without a browser.
 *
 * All rectangles are in the 512×744 design space of the face texture.
 */

export const FACE_W = 512;
export const FACE_H = 744;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Fixed regions of the face, top-to-bottom, guaranteed not to overlap. */
export const FACE_REGIONS = {
  banner: { x: 26, y: 24, w: 460, h: 66 },
  art: { x: 26, y: 98, w: 460, h: 284 },
  typeLine: { x: 26, y: 388, w: 460, h: 38 },
  rules: { x: 26, y: 432, w: 460, h: 196 },
  footer: { x: 26, y: 636, w: 460, h: 84 },
} as const satisfies Record<string, Rect>;

export interface StatBadge {
  key: 'hp' | 'dmg' | 'acc' | 'armor';
  label: string;
  value: string;
  color: string;
}

/**
 * Footer stat badges. Heroes show HP / DMG / ACC (+ ARM when armored); Equipment
 * shows its positive bonuses with a "+" sign; Ability cards show none.
 */
export function statBadges(card: Card): StatBadge[] {
  if (card.type === 'A') {
    const out: StatBadge[] = [
      { key: 'hp', label: 'HP', value: String(card.hp ?? 0), color: STAT_COLOR.hp },
      { key: 'dmg', label: 'DMG', value: `${card.dmg ?? 0}/${baseMissDmg(card)}`, color: STAT_COLOR.dmg },
      { key: 'acc', label: 'ACC', value: String(card.acc ?? 0), color: STAT_COLOR.acc },
    ];
    if ((card.armor ?? 0) > 0) {
      out.push({ key: 'armor', label: 'ARM', value: String(card.armor), color: STAT_COLOR.armor });
    }
    return out;
  }
  if (card.type === 'C') {
    const e = card.equipStats;
    if (!e) return [];
    const out: StatBadge[] = [];
    if (e.hp) out.push({ key: 'hp', label: 'HP', value: `+${e.hp}`, color: STAT_COLOR.hp });
    if (e.dmg) out.push({ key: 'dmg', label: 'DMG', value: `+${e.dmg}`, color: STAT_COLOR.dmg });
    if (e.acc) out.push({ key: 'acc', label: 'ACC', value: `+${e.acc}`, color: STAT_COLOR.acc });
    if (e.armor) out.push({ key: 'armor', label: 'ARM', value: `+${e.armor}`, color: STAT_COLOR.armor });
    return out;
  }
  return [];
}

/** Evenly split a region horizontally into `n` badge slots with a fixed gap. */
export function badgeRects(region: Rect, n: number, gap = 10): Rect[] {
  if (n <= 0) return [];
  const w = (region.w - gap * (n - 1)) / n;
  return Array.from({ length: n }, (_, i) => ({ x: region.x + i * (w + gap), y: region.y, w, h: region.h }));
}

/** e.g. "HERO // RECON", "ABILITY // BATTLE", "EQUIPMENT // WEAPON · ASSAULT". */
export function typeLine(card: Card): string {
  const family = TYPE_LABEL[card.type].toUpperCase();
  const sub =
    card.type === 'A'
      ? card.subType
      : card.type === 'B'
        ? card.continuous
          ? 'Continuous'
          : card.timing
        : equipmentLabel(card);
  return sub ? `${family} // ${sub.toUpperCase()}` : family;
}

export interface RulesBlock {
  title?: string;
  body: string;
}

/**
 * Rules-box content. Hero abilities ("Name: text") split into a bold title and
 * body; other cards use their effect text. Placeholder effects ("No special
 * ability.") are dropped so the box can show flavor instead.
 */
export function rulesBlocks(card: Card): RulesBlock[] {
  const lines = card.abilities && card.abilities.length > 0 ? card.abilities : null;
  if (lines) {
    return lines.map((text) => {
      const colon = text.indexOf(':');
      // Only treat a short leading phrase as a title (C-card text has no titles).
      if (colon > 0 && colon <= 32) {
        return { title: text.slice(0, colon).trim(), body: text.slice(colon + 1).trim() };
      }
      return { body: text };
    });
  }
  if (!card.effect || /^No special (ability|effect)\.?$/i.test(card.effect)) return [];
  return [{ body: card.effect }];
}

/**
 * Greedy word wrap. `measure` returns the rendered width of a string (canvas
 * `measureText` in the painter; a char-count stub in tests). A single word
 * wider than `maxWidth` is placed on its own line rather than split.
 */
export function wrapText(text: string, maxWidth: number, measure: (s: string) => number): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      out.push('');
      continue;
    }
    let line = words[0];
    for (let i = 1; i < words.length; i++) {
      const next = `${line} ${words[i]}`;
      if (measure(next) <= maxWidth) {
        line = next;
      } else {
        out.push(line);
        line = words[i];
      }
    }
    out.push(line);
  }
  return out;
}

/**
 * Clamp wrapped lines to `maxLines`, ending the last kept line with an ellipsis
 * when anything was cut. The ellipsis is fitted within `maxWidth`.
 */
export function clampLines(
  lines: string[],
  maxLines: number,
  maxWidth: number,
  measure: (s: string) => number,
): string[] {
  if (lines.length <= maxLines) return lines;
  if (maxLines <= 0) return [];
  const kept = lines.slice(0, maxLines);
  let last = kept[maxLines - 1].trimEnd();
  while (last.length > 0 && measure(`${last}…`) > maxWidth) {
    last = last.slice(0, -1).trimEnd();
  }
  kept[maxLines - 1] = `${last}…`;
  return kept;
}

/**
 * Cache key for a painted face. Everything printed on the face comes from the
 * card definition, so cards sharing a definition (deck duplicates, mirrored
 * catalogs) share one texture; live armor bars are the only per-instance input.
 */
export function faceCacheKey(card: Card, armorBars: number): string {
  return `${card.type}|${card.name}|${armorBars}`;
}
