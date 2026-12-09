import { create } from 'zustand';

/**
 * Animation polish — player-facing FX preferences. Kept out of the game store:
 * these never affect rules, only presentation.
 */

/**
 * performance = no shadows, DPR 1, brighter fill to make up for the missing
 * shadow contrast; standard = shadow-casting key light, DPR up to 1.5 (no post
 * stack); high = standard + HDR bloom composer, which roughly halves frame rate
 * on integrated GPUs.
 */
export type FxQuality = 'performance' | 'standard' | 'high';

export const FX_QUALITY_ORDER: readonly FxQuality[] = ['performance', 'standard', 'high'];

export interface FxSettings {
  /** Cut camera shake, hit-stop and large particle bursts. */
  reducedMotion: boolean;
  /** Camera-shake multiplier (0 = off). */
  shake: number;
  quality: FxQuality;
  setReducedMotion: (on: boolean) => void;
  setQuality: (q: FxQuality) => void;
}

const STORAGE_KEY = 'everwar.fx';

interface Saved {
  reducedMotion?: boolean;
  quality?: FxQuality;
}

function loadSaved(): Saved {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) return JSON.parse(saved) as Saved;
  } catch {
    /* storage unavailable */
  }
  return {};
}

function save(patch: Saved): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...loadSaved(), ...patch }));
  } catch {
    /* storage unavailable */
  }
}

function initialReducedMotion(saved: Saved): boolean {
  if (saved.reducedMotion !== undefined) return !!saved.reducedMotion;
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

const saved = loadSaved();

export const useFxSettings = create<FxSettings>((set) => ({
  reducedMotion: initialReducedMotion(saved),
  shake: 1,
  quality: saved.quality && FX_QUALITY_ORDER.includes(saved.quality) ? saved.quality : 'standard',
  setReducedMotion: (on) => {
    save({ reducedMotion: on });
    set({ reducedMotion: on });
  },
  setQuality: (quality) => {
    save({ quality });
    set({ quality });
  },
}));

/** Effective shake scale right now (0 when reduced motion is on). */
export function shakeScale(): number {
  const s = useFxSettings.getState();
  return s.reducedMotion ? 0 : s.shake;
}