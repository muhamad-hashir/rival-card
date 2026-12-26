// src/utils/dealing.ts - Timing and path of the cards that are dealt at the start of a match
//
// One clock runs from 0 to the end of the deal. Everything that moves or appears is worked out from that clock
// on the UI thread, so dealing stays smooth while the rest of the app is busy.

export const DEAL_ROUNDS = 7;
/** Time between two cards leaving the deck. */
export const DEAL_STEP_MS = 95;
export const DEAL_FLIGHT_MS = 340;
/** Time a card of the player takes to turn its face up after landing. */
export const DEAL_TURN_MS = 140;
/** The screen has just opened: the table is seen for a moment before the first card. */
export const DEAL_LEAD_MS = 180;
/** Longest wait for the phone to finish turning to landscape. */
export const TABLE_WAIT_LIMIT_MS = 1200;
/** Extra time before the match starts without the animation reporting its end. */
export const DEAL_FAILSAFE_EXTRA_MS = 900;

/** Size of a card on the deck, where every flight starts. */
export const DEAL_CARD_WIDTH = 63;
export const DEAL_CARD_HEIGHT = 92;

/** Cards in the air at the same time. The same few views are used for every flight. */
export const DEAL_POOL_SIZE = Math.ceil(DEAL_FLIGHT_MS / DEAL_STEP_MS) + 1;

export interface DealPath {
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  targetScale: number;
  targetRotation: number;
  /** The player's own cards close halfway through turning; the card in the hand opens from there. */
  isTurned: boolean;
}

/** Cards are dealt in rounds, one to every player. */
export function getDealFlightIndex(seat: number, playerCount: number, handIndex: number): number {
  return Math.min(handIndex, DEAL_ROUNDS - 1) * playerCount + seat;
}

export function getDealLandMs(seat: number, playerCount: number, handIndex: number): number {
  return getDealFlightIndex(seat, playerCount, handIndex) * DEAL_STEP_MS + DEAL_FLIGHT_MS;
}

export function getDealDurationMs(playerCount: number): number {
  return (DEAL_ROUNDS * playerCount - 1) * DEAL_STEP_MS + DEAL_FLIGHT_MS + DEAL_TURN_MS;
}

/** Cards that have landed for one seat. */
export function getDealtCount(clock: number, seat: number, playerCount: number): number {
  'worklet';
  const sinceFirst = clock - DEAL_FLIGHT_MS - seat * DEAL_STEP_MS;
  if (sinceFirst < 0) return 0;
  return Math.min(DEAL_ROUNDS, Math.floor(sinceFirst / (playerCount * DEAL_STEP_MS)) + 1);
}

/** 0 before the card lands, 1 when it is completely turned. */
export function getDealTurnProgress(clock: number, landMs: number): number {
  'worklet';
  const progress = Math.min(1, Math.max(0, (clock - landMs) / DEAL_TURN_MS));
  return 1 - (1 - progress) * (1 - progress);
}

/** Which flight a view of the pool shows now, and how far it is. Null: nothing in the air. */
export function getPoolFlight(
  view: number,
  clock: number,
  flightCount: number
): { flight: number; progress: number } | null {
  'worklet';
  const sinceFirst = clock - view * DEAL_STEP_MS;
  if (sinceFirst <= 0) return null;
  const flight = view + DEAL_POOL_SIZE * Math.floor(sinceFirst / (DEAL_POOL_SIZE * DEAL_STEP_MS));
  const progress = (clock - flight * DEAL_STEP_MS) / DEAL_FLIGHT_MS;
  if (flight >= flightCount || progress >= 1) return null;
  return { flight, progress };
}

export function getDealFrame(path: DealPath, progress: number) {
  'worklet';
  const travel = 1 - (1 - progress) * (1 - progress) * (1 - progress);
  const lift = Math.sin(travel * Math.PI);
  return {
    translateX: path.startX + (path.targetX - path.startX) * travel,
    translateY: path.startY + (path.targetY - path.startY) * travel - 22 * lift,
    scale: 1 + (path.targetScale - 1) * travel + 0.06 * lift,
    // Starts at the angle of the deck
    rotation: -4 + (path.targetRotation + 4) * travel,
    // Ease-out: the last stretch is slow, so the card starts closing only when it is nearly there
    scaleX: path.isTurned ? Math.min(1, (1 - progress) / 0.18) : 1,
  };
}
