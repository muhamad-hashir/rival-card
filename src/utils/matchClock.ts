// src/utils/matchClock.ts - Remaining match time, for the one small part of the screen that shows it

export interface MatchClockStore {
  get: () => number;
  set: (remainingMs: number) => void;
  subscribe: (listener: () => void) => () => void;
}

/** Holds what the badge shows: whole seconds. */
export function createMatchClockStore(initialMs: number): MatchClockStore {
  const toShown = (ms: number) => Math.ceil(ms / 1000) * 1000;
  let shownMs = toShown(initialMs);
  const listeners = new Set<() => void>();
  return {
    get: () => shownMs,
    set: (remainingMs) => {
      const next = toShown(remainingMs);
      if (next === shownMs) return;
      shownMs = next;
      listeners.forEach((listener) => listener());
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
