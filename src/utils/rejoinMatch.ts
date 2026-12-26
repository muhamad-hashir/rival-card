// src/utils/rejoinMatch.ts - Waits for the table of a running match after the app was closed
import type { MultiplayerService } from '../services/multiplayerService';
import type { GameState } from '../types';

/** `ended`: nobody else is there. `unreachable`: the line is too slow, or the others are cut off themselves. */
export type RejoinFailure = 'ended' | 'unreachable';

export const REJOIN_TIMES = {
  /** The question or its answer can get lost, so it is asked again. */
  askAgainMs: 3_000,
  /** Connected for this long without seeing anybody: the match is over. */
  nobodyThereMs: 8_000,
  /** A slow line needs several seconds just to connect. */
  giveUpMs: 30_000,
};

/** Every player at the table answers: only the first answer opens the match. */
export function waitForRunningMatch(
  service: MultiplayerService,
  playerId: string,
  onTable: (state: GameState) => void,
  onFailed: (reason: RejoinFailure) => void,
  times = REJOIN_TIMES
): void {
  const startedAt = Date.now();
  let aloneSince: number | null = null;
  let lastAskedAt = startedAt;
  let isDone = false;

  const finish = () => {
    isDone = true;
    clearInterval(timer);
  };
  const open = (state: GameState) => {
    if (isDone) return;
    finish();
    onTable(state);
  };
  const timer = setInterval(() => {
    const now = Date.now();
    const isConnected = service.getConnectionStatus() === 'connected';
    const isAlone = isConnected && !service.getOnlinePresenceIds().some((id) => id !== playerId);
    aloneSince = isAlone ? (aloneSince ?? now) : null;

    if (aloneSince !== null && now - aloneSince >= times.nobodyThereMs) {
      finish();
      onFailed('ended');
    } else if (now - startedAt >= times.giveUpMs) {
      finish();
      onFailed('unreachable');
    } else if (isConnected && now - lastAskedAt >= times.askAgainMs) {
      lastAskedAt = now;
      void service.requestStateSnapshot();
    }
  }, Math.min(500, times.askAgainMs));

  service.setCallbacks({
    onGameStarted: open,
    onGameStateUpdate: open,
    onStateSnapshotReceived: open,
    // The next match of the series starts just now
    onSeriesNextMatch: open,
  });
}
