// src/utils/pairRivalCue.ts - Spots a pair play that declared RIVAL! automatically (visual cue only)
import type { GameState } from '../types';

/**
 * Returns the id of the player whose pair play just took them from 3 cards to 1 and auto-declared
 * RIVAL!, or null. Comparing two states works the same for the local player, bots and online opponents.
 *
 * The remaining card must come from the player's own previous hand, so a Rival Swap never matches.
 * A RIVAL! that was really called (e.g. by a bot just before its pair) already has its own cue.
 */
export function getPairAutoRivalPlayerId(prev: GameState, next: GameState): string | null {
  if (prev === next || prev.isGameOver || next.isGameOver) return null;

  const before = prev.players[prev.currentTurnIndex];
  const after = next.players.find((p) => p.id === before?.id);
  if (!before || !after) return null;

  if (before.hand.length !== 3 || after.hand.length !== 1) return null;
  if (before.hasDeclaredRival || !after.hasDeclaredRival) return null;
  if (!before.hand.some((c) => c.id === after.hand[0].id)) return null;

  const wasReallyCalled =
    next.lastRivalCalledBy === after.id && next.lastRivalCallTimestamp !== prev.lastRivalCallTimestamp;
  return wasReallyCalled ? null : after.id;
}
