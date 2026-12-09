/**
 * A presentation queue for ability effects. Game state still changes at once;
 * only the visuals (showcases, Hand-card flashes, cards leaving the field) wait
 * their turn so they play one beat at a time. Beats enqueued together form a
 * group and play simultaneously (e.g. two cards destroyed by one effect).
 */
export interface FxBeat {
  /** How long the beat holds the queue. */
  ms: number;
  start?: () => void;
  end?: () => void;
  /** Hold the queue until `release()` (e.g. a popup the player must close). */
  gate?: boolean;
}

export interface FxQueue {
  /** Queue a group of beats that play together after everything queued before. */
  enqueue: (...group: FxBeat[]) => void;
  /** Run `fn` once nothing is playing or queued (immediately when idle). */
  whenIdle: (fn: () => void) => void;
  /** True while a beat plays or waits. */
  busy: () => boolean;
  /** Run state changes whose field removals should be held for their own beat. */
  capture: <T>(fn: () => T) => T;
  capturing: () => boolean;
  /** Speed multiplier (≥ 1) read when each beat starts. */
  setPace: (pace: () => number) => void;
  /** Drop everything queued (game reset). */
  clear: () => void;
  /** End the gate beat currently holding the queue, if any. */
  release: () => void;
  /** Called whenever `busy()` flips. */
  onBusyChange: (fn: (busy: boolean) => void) => void;
}

export function createFxQueue(): FxQueue {
  const groups: FxBeat[][] = [];
  const deferred: FxBeat[][] = [];
  const idle: (() => void)[] = [];
  let playing = false;
  let depth = 0;
  let epoch = 0;
  let pace = () => 1;
  let gateEnd: (() => void) | null = null;
  const listeners: ((busy: boolean) => void)[] = [];
  let lastBusy = false;
  const notify = () => {
    const now = playing || groups.length > 0;
    if (now === lastBusy) return;
    lastBusy = now;
    for (const fn of listeners) fn(now);
  };

  const drainIdle = () => {
    while (!playing && !groups.length && idle.length) idle.shift()!();
  };

  const pump = () => {
    if (playing) return;
    const group = groups.shift();
    if (!group) {
      drainIdle();
      notify();
      return;
    }
    playing = true;
    notify();
    const mine = epoch;
    for (const b of group) b.start?.();
    const finish = () => {
      if (mine !== epoch) return;
      for (const b of group) b.end?.();
      playing = false;
      pump();
    };
    if (group.some((b) => b.gate)) {
      gateEnd = () => {
        gateEnd = null;
        finish();
      };
      return;
    }
    const ms = Math.max(0, ...group.map((b) => b.ms)) / Math.max(1, pace());
    setTimeout(finish, ms);
  };

  return {
    enqueue: (...group) => {
      if (!group.length) return;
      (depth > 0 ? deferred : groups).push(group);
      pump();
    },
    whenIdle: (fn) => {
      idle.push(fn);
      if (!playing && !groups.length) drainIdle();
    },
    busy: () => playing || groups.length > 0,
    capture: (fn) => {
      depth++;
      try {
        return fn();
      } finally {
        depth--;
        if (depth === 0 && deferred.length) {
          groups.push(...deferred.splice(0));
          pump();
        }
      }
    },
    capturing: () => depth > 0,
    setPace: (p) => {
      pace = p;
    },
    clear: () => {
      epoch++;
      groups.length = 0;
      deferred.length = 0;
      idle.length = 0;
      playing = false;
      gateEnd = null;
      notify();
    },
    release: () => gateEnd?.(),
    onBusyChange: (fn) => {
      listeners.push(fn);
    },
  };
}
