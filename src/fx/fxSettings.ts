import { create } from 'zustand';

/**
 * Animation polish — player-facing FX preferences. Kept out of the game store:
 * these never affect rules, only presentation.
 */

export interface FxSettings {
  /** Cut camera shake, hit-stop and large particle bursts. */
  reducedMotion: boolean;
  /** Camera-shake multiplier (0 = off). */
  shake: number;
  setReducedMotion: (on: boolean) => void;
}

const STORAGE_KEY = 'everwar.fx';

function initialReducedMotion(): boolean {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) return !!JSON.parse(saved).reducedMotion;
  } catch {
    /* storage unavailable */
  }
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export const useFxSettings = create<FxSettings>((set) => ({
  reducedMotion: initialReducedMotion(),
  shake: 1,
  setReducedMotion: (on) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ reducedMotion: on }));
    } catch {
      /* storage unavailable */
    }
    set({ reducedMotion: on });
  },
}));

/** Effective shake scale right now (0 when reduced motion is on). */
export function shakeScale(): number {
  const s = useFxSettings.getState();
  return s.reducedMotion ? 0 : s.shake;
}
