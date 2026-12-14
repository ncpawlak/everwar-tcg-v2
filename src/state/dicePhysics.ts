import type { TraySide } from '../board/diceTray';

/**
 * Bridge between the store and the physics dice renderer. When a Resolution
 * volley is thrown, the store asks the registered planner to simulate it; the
 * planner returns how long (ms, at 1× speed) the dice take to come to rest, so
 * the first attack strikes only once every die has settled. With no planner
 * (headless tests, physics not loaded yet) the store falls back to its fixed
 * roll time.
 */
export type VolleyPlanner = (side: TraySide, values: Record<string, number>) => number | null;

let planner: VolleyPlanner | null = null;

export function registerVolleyPlanner(fn: VolleyPlanner | null): void {
  planner = fn;
}

export function planVolley(side: TraySide, values: Record<string, number>): number | null {
  return planner ? planner(side, values) : null;
}
