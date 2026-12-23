// src/utils/playedCardFlight.ts - Works out, from saved game state only, which card flies to the discard pile
//
// Purely visual. The flight is derived AFTER a move is saved by comparing two game states, so it
// covers local, bot and online plays alike and can never block, delay or change a turn.
import type { Card, Player, StandardColor } from '../types';
import { getCardOverlapMargin, HAND_CARD_WIDTH } from './boardLayout';

export const PLAYED_CARD_FLIGHT_MS = 290;
/** Tiny squash and rebound of the landed card: scale and duration of each step. */
export const LANDING_BOUNCE = [
  { scale: 0.95, ms: 45 },
  { scale: 1.02, ms: 35 },
  { scale: 1, ms: 30 },
] as const;
/** Resting angle of the top card, which every flight ends on. */
export const PILE_TOP_ROTATION = -1;
/** The pile shows the real top card after this long even if the animation never reports back. */
export const PLAYED_CARD_FLIGHT_FAILSAFE_MS = PLAYED_CARD_FLIGHT_MS + 250;

const PILE_CARD_WIDTH = 78;
const HAND_CARD_HEIGHT = 90;
const VISIBLE_LAYERS = 3;
const DRAG_RELEASE_MAX_AGE_MS = 400;

export interface PileSeats {
  bottomId: string;
  leftId: string | null;
  rightId: string | null;
}

export interface PileInput {
  discardPile: Card[];
  activeColor: StandardColor;
  players: Player[];
  isDealing: boolean;
  isGameOver: boolean;
  seats: PileSeats;
}

export type FlightSeat = 'bottom' | 'left' | 'right' | 'top';

export interface PlayedCardFlight {
  /** Id of the card landing on top of the pile. */
  id: string;
  /** One card, or two for a pair play (landing card last). */
  cards: Card[];
  seat: FlightSeat;
  handIndex: number;
  handSize: number;
}

export interface PileView {
  input: PileInput;
  /** Cards drawn as the settled pile; excludes the flying card. */
  layers: Card[];
  layersColor: StandardColor;
  flight: PlayedCardFlight | null;
}

/** Where a dragged card was let go, relative to its slot in the hand. */
export interface DragRelease {
  cardId: string;
  x: number;
  y: number;
  at: number;
}

export interface FlightStart {
  x: number;
  y: number;
  scale: number;
  rotation: number;
}

const topOf = (pile: Card[]): Card | undefined => pile[pile.length - 1];

export function settledPileView(input: PileInput): PileView {
  return {
    input,
    layers: input.discardPile.slice(-VISIBLE_LAYERS),
    layersColor: input.activeColor,
    flight: null,
  };
}

function detectFlight(prev: PileInput, next: PileInput): PlayedCardFlight | null {
  const top = topOf(next.discardPile);
  // A new match can reuse card ids, so never animate across a deal or a finished game
  if (!top || prev.isDealing || next.isDealing || prev.isGameOver) return null;

  const owner = prev.players.find((p) => p.hand.some((c) => c.id === top.id));
  if (!owner) return null;

  const second = next.discardPile[next.discardPile.length - 2];
  const isPair = Boolean(second && owner.hand.some((c) => c.id === second.id));
  const { bottomId, leftId, rightId } = prev.seats;
  return {
    id: top.id,
    cards: isPair ? [second, top] : [top],
    seat:
      owner.id === bottomId
        ? 'bottom'
        : owner.id === leftId
        ? 'left'
        : owner.id === rightId
        ? 'right'
        : 'top',
    handIndex: owner.hand.findIndex((c) => c.id === top.id),
    handSize: owner.hand.length,
  };
}

/** Next pile view for a new game state. A play during a flight settles the old card at once. */
export function advancePileView(view: PileView, next: PileInput): PileView {
  const prev = view.input;
  if (topOf(prev.discardPile)?.id === topOf(next.discardPile)?.id) {
    return view.flight && !next.isDealing ? { ...view, input: next } : settledPileView(next);
  }
  const flight = detectFlight(prev, next);
  if (!flight) return settledPileView(next);
  return {
    input: next,
    layers: prev.discardPile.slice(-VISIBLE_LAYERS),
    layersColor: prev.activeColor,
    flight,
  };
}

/** Start position of a flight as an offset from the centre of the pile. */
export function getFlightStart(
  flight: PlayedCardFlight,
  window: { width: number; height: number },
  pileCenter: { x: number; y: number } | null,
  release: DragRelease | null,
  nowMs: number = Date.now()
): FlightStart {
  const center = pileCenter ?? { x: window.width / 2, y: window.height * 0.48 };

  if (flight.seat === 'bottom') {
    const step = HAND_CARD_WIDTH + getCardOverlapMargin(flight.handSize, window.width);
    const slot = (flight.handIndex - (flight.handSize - 1) / 2) * step;
    const maxSlot = window.width / 2 - HAND_CARD_WIDTH;
    const isFreshRelease =
      release !== null &&
      flight.cards.some((c) => c.id === release.cardId) &&
      nowMs - release.at < DRAG_RELEASE_MAX_AGE_MS;
    return {
      x: window.width / 2 + Math.max(-maxSlot, Math.min(maxSlot, slot)) - center.x + (isFreshRelease ? release.x : 0),
      y: window.height - HAND_CARD_HEIGHT / 2 - 2 - center.y + (isFreshRelease ? release.y : 0),
      scale: HAND_CARD_WIDTH / PILE_CARD_WIDTH,
      rotation: isFreshRelease ? release.x / 12 : 0,
    };
  }

  if (flight.seat === 'top') {
    return { x: window.width / 2 - center.x, y: 65 - center.y, scale: 0.6, rotation: 14 };
  }
  const x = flight.seat === 'left' ? 65 : window.width - 65;
  return { x: x - center.x, y: 0, scale: 0.6, rotation: flight.seat === 'left' ? -18 : 18 };
}

/** Which side of the straight line a flight bulges to, and how it twists on the way. */
const SEAT_CHARACTER: Record<FlightSeat, { sideX: number; sideY: number; twist: number }> = {
  // The draw deck sits left of the pile, so vertical flights bulge right to stay in view
  bottom: { sideX: 1, sideY: 0, twist: 7 },
  top: { sideX: 1, sideY: 0, twist: -9 },
  left: { sideX: 0, sideY: -1, twist: 10 },
  right: { sideX: 0, sideY: 1, twist: -10 },
};

export interface FlightPath extends FlightStart {
  /** Offset of the arc from the straight line, at its widest point. */
  arcX: number;
  arcY: number;
  twist: number;
}

/** Adds the curve and twist that belong to the seat the card comes from. */
export function getFlightPath(seat: FlightSeat, start: FlightStart): FlightPath {
  const { sideX, sideY, twist } = SEAT_CHARACTER[seat];
  const distance = Math.max(1, Math.hypot(start.x, start.y));
  // Perpendicular to the flight, flipped if needed to point to the seat's side
  const perpX = start.y / distance;
  const perpY = -start.x / distance;
  const direction = perpX * sideX + perpY * sideY < 0 ? -1 : 1;
  const bulge = Math.min(40, distance * 0.18) * direction;
  return { ...start, arcX: perpX * bulge, arcY: perpY * bulge, twist };
}

/** Transform and shadow of a flying card at `time` (0 to 1). Ends exactly on the settled pile. */
export function getPlayedCardFrame(path: FlightPath, time: number) {
  'worklet';
  const travel = 1 - Math.pow(1 - time, 1.8);
  const remaining = 1 - travel;
  // Height above the table: 0 when leaving and landing, 1 at mid-flight
  const lift = time >= 1 ? 0 : Math.sin(travel * Math.PI);
  const size = path.scale + (1 - path.scale) * Math.min(1, travel * 1.8);
  return {
    translateX: path.x * remaining + path.arcX * lift,
    translateY: path.y * remaining + path.arcY * lift,
    rotation: path.rotation * remaining + PILE_TOP_ROTATION * travel + path.twist * lift,
    scale: size + 0.13 * lift,
    shadowOpacity: lift,
    shadowOffset: 3 + 13 * lift,
    shadowScale: 0.96 + 0.08 * lift,
  };
}
