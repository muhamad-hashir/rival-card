// src/utils/playedCardFlight.ts - Works out, from saved game state only, which card flies to the discard pile
//
// Purely visual. The flight is derived AFTER a move is saved by comparing two game states, so it
// covers local, bot and online plays alike and can never block, delay or change a turn.
import type { Card, Player, StandardColor } from '../types';
import { getCardOverlapMargin, HAND_CARD_WIDTH } from './boardLayout';

export const PLAYED_CARD_FLIGHT_MS = 300;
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
