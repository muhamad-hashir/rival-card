// src/utils/turnHighlight.ts - How the hand and the player's panel look while it is their turn
//
// Display only: reads the turn, never changes it.
import { HAND_CARD_TOP } from './boardLayout';

/** Strong pink: the only bright colour that no card, no arrow and no scenery uses. */
export const TURN_GLOW_COLOR = '#FF1EC8';
export const TURN_SCALE = 1.08;
/** Fade and growth when a turn starts or ends. */
export const TURN_FADE_MS = 200;

/** Blurred margin of turn_glow.png around the 62x90 card. */
export const TURN_GLOW_MARGIN = 10;
/** How far the glow still shows clearly. */
const GLOW_REACH = 6;

/** Hand card view: 2 above the card, then the card itself. */
export const HAND_CARD_VIEW_HEIGHT = 92;
const HAND_CARD_WIDTH_HALF = 31;
/** Playable cards sit this much higher than the rest (see CardView). */
export const PLAYABLE_RAISE = 6;
const PRESS_LIFT = 16;
const SELECTED_LIFT = 14;

/** RIVAL! button with its pulse, and the Pass button above it, from the right edge. */
export const RIVAL_BUTTON_REACH = 88;
/** Name badge with a long name and many coins; used until the real one is measured. */
export const NAME_BADGE_RIGHT_FALLBACK = 215;

export interface TurnHighlightInput {
  isHumanTurn: boolean;
  isDealing: boolean;
  isDrawing: boolean;
  isChoosingColor: boolean;
}

/** `isHumanTurn` is already false while defending, reconnecting, behind the privacy screen and after the game. */
export function isTurnHighlighted(input: TurnHighlightInput): boolean {
  return input.isHumanTurn && !input.isDealing && !input.isDrawing && !input.isChoosingColor;
}

/** On lower screens than this the pile's mat already reaches into the hand area. */
export const MIN_HEIGHT_TO_GROW = 346;

/** Hands with no room to grow keep their size: long ones beside the name badge or RIVAL!, and very low screens. */
export function getTurnHandScale(
  tableWidth: number,
  tableHeight: number,
  handSpan: number,
  nameBadgeRight: number
): number {
  if (tableHeight < MIN_HEIGHT_TO_GROW) return 1;
  const reach = handSpan / 2 + HAND_CARD_WIDTH_HALF * (TURN_SCALE - 1) + GLOW_REACH * TURN_SCALE;
  const isClearOfBadge = tableWidth / 2 - reach > nameBadgeRight;
  const isClearOfRival = tableWidth / 2 + reach < tableWidth - RIVAL_BUTTON_REACH;
  return isClearOfBadge && isClearOfRival ? TURN_SCALE : 1;
}

/** Scaling happens around the card's middle; this moves it back so its bottom edge stays put. */
export function getBottomAnchorOffset(scale: number): number {
  'worklet';
  return (-(scale - 1) * HAND_CARD_VIEW_HEIGHT) / 2;
}

/** Lifts of pressed and selected cards. On my turn they are cut so a card never leaves the hand area. */
export function getHandLifts(isMyTurn: boolean, handScale: number): { press: number; selected: number } {
  if (!isMyTurn) return { press: PRESS_LIFT, selected: SELECTED_LIFT };
  const topOfPlayableCard =
    HAND_CARD_TOP + HAND_CARD_VIEW_HEIGHT - (HAND_CARD_VIEW_HEIGHT - 2 + PLAYABLE_RAISE) * handScale;
  const room = Math.floor(topOfPlayableCard);
  return { press: Math.min(PRESS_LIFT, room), selected: Math.min(SELECTED_LIFT, room) };
}

export function getHandCardOpacity(input: {
  isMyTurn: boolean;
  isPlayable: boolean;
  isDisabled: boolean;
  isSelected: boolean;
}): number {
  const { isMyTurn, isPlayable, isDisabled, isSelected } = input;
  if (isSelected || (isPlayable && !isDisabled)) return 1;
  // Same as CardView's own dimming outside my turn
  return isMyTurn && !isDisabled ? 0.8 : 0.72;
}

export interface TurnTapInput {
  turnKey: string;
  lastTurnKey: string | null;
  isHighlighted: boolean;
  /** Closing the Pass & Play privacy screen already gives a tap. */
  isPrivacyScreenUp: boolean;
}

/** One tap per turn, also when a colour choice, a draw or a reconnect interrupts it. */
export function getTurnTap(input: TurnTapInput): { shouldTap: boolean; lastTurnKey: string | null } {
  const { turnKey, lastTurnKey, isHighlighted, isPrivacyScreenUp } = input;
  if (isPrivacyScreenUp) return { shouldTap: false, lastTurnKey: turnKey };
  if (!isHighlighted || turnKey === lastTurnKey) return { shouldTap: false, lastTurnKey };
  return { shouldTap: true, lastTurnKey: turnKey };
}
