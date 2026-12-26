// src/components/MatchClock.tsx - The 3-minute match clock
//
// The game screen sets the time four times a second. Only this small part listens, so the table and the cards are
// not drawn again for a clock.
import React, { useEffect, useRef, useSyncExternalStore } from 'react';
import { MatchTimerBadge } from './MatchTimerBadge';
import { audioService } from '../services/audioService';
import { createMatchClockStore } from '../utils/matchClock';
import type { MatchClockStore } from '../utils/matchClock';

export function useMatchClockStore(initialMs: number): MatchClockStore {
  const ref = useRef<MatchClockStore | null>(null);
  if (!ref.current) ref.current = createMatchClockStore(initialMs);
  return ref.current;
}

interface MatchClockProps {
  store: MatchClockStore;
  isPaused: boolean;
  /** The match is being played, so the music may speed up in the last seconds. */
  isActive: boolean;
}

/** Hidden in the tutorial by the screen; the music follows the clock everywhere else. */
export const MatchClock: React.FC<MatchClockProps> = React.memo(({ store, isPaused, isActive }) => {
  const remainingMs = useSyncExternalStore(store.subscribe, store.get, store.get);

  // Seamlessly escalate gameplay BGM tempo & energy in the final 20 seconds of an active match
  useEffect(() => {
    audioService.updateGameplayBgmIntensity(Math.ceil(remainingMs / 1000), isActive);
  }, [remainingMs, isActive]);

  return <MatchTimerBadge remainingMs={remainingMs} isPaused={isPaused} />;
});
