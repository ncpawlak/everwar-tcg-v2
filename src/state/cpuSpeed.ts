import { create } from 'zustand';

/**
 * CPU turn speed-up — a player preference (saved locally) that divides every
 * pacing delay of the opponent's auto-turn. Presentation only: the CPU makes
 * the same decisions at any speed. The game store reads it through the getter
 * passed to `createGameStore`, so tests stay isolated from this global.
 */
export const CPU_SPEEDS = [1, 2, 3] as const;
export type CpuSpeed = (typeof CPU_SPEEDS)[number];

/** The speed after `s` in the button's cycle (1× → 2× → 3× → 1×). */
export function nextCpuSpeed(s: CpuSpeed): CpuSpeed {
  return CPU_SPEEDS[(CPU_SPEEDS.indexOf(s) + 1) % CPU_SPEEDS.length];
}

interface CpuSpeedState {
  speed: CpuSpeed;
  setSpeed: (s: CpuSpeed) => void;
  cycle: () => void;
}

const STORAGE_KEY = 'everwar.cpuSpeed';

function loadSpeed(): CpuSpeed {
  try {
    const n = Number(localStorage.getItem(STORAGE_KEY));
    if ((CPU_SPEEDS as readonly number[]).includes(n)) return n as CpuSpeed;
  } catch {
    /* storage unavailable */
  }
  return 1;
}

export const useCpuSpeed = create<CpuSpeedState>((set, get) => ({
  speed: loadSpeed(),
  setSpeed: (speed) => {
    try {
      localStorage.setItem(STORAGE_KEY, String(speed));
    } catch {
      /* storage unavailable */
    }
    set({ speed });
  },
  cycle: () => get().setSpeed(nextCpuSpeed(get().speed)),
}));
