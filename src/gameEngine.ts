// src/gameEngine.ts - Core Game Engine & State Machine for Rival Card
import {
  COLOR_HEX,
  STANDARD_COLORS,
} from './types';
import type {
  Card,
  CardColor,
  CardValue,
  DefenseAttackType,
  DefenseBannerState,
  GameActionType,
  GameEventLog,
  GameMode,
  GameState,
  PendingDefenseState,
  Player,
  PrivacyMaskState,
  StandardColor,
  TimeoutStandingBreakdown,
  TurnDirection,
} from './types';

// ============================================================================
// 1. DECK GENERATOR (108 CARDS)
// ============================================================================

export const TURN_DURATION = 15;
export const DEFENSE_REACTION_DURATION_MS = 6000;
export const MATCH_DURATION_SECONDS = 180;
export const MATCH_DURATION_MS = MATCH_DURATION_SECONDS * 1000;

/**
 * Computes remaining seconds in the 15s turn window after a reactive Shield defense
 * so defense reaction time counts toward the defender's 15-second turn clock.
 */
export function computePostDefenseTurnDurationSeconds(
  defenseStartedAtMs: number | null,
  nowMs: number = Date.now(),
  turnDurationSeconds: number = TURN_DURATION
): number {
  if (defenseStartedAtMs === null || !Number.isFinite(defenseStartedAtMs)) {
    return turnDurationSeconds;
  }
  const elapsedSeconds = Math.max(0, Math.round((nowMs - defenseStartedAtMs) / 1000));
  return Math.max(1, turnDurationSeconds - elapsedSeconds);
}

const TIMEOUT_TIER1_VALUES: ReadonlySet<CardValue> = new Set([
  'rival_swap',
  'mute',
  'shield',
  'mirror',
  'wild_draw4',
  'wild',
]);

const TIMEOUT_TIER2_VALUES: ReadonlySet<CardValue> = new Set([
  'skip',
  'reverse',
  'draw2',
]);

/**
 * Estimates initial card-dealing animation duration so online clocks align across devices.
 */
export function computeMatchDealDurationMs(playerCount: number): number {
  return Math.max(1, playerCount) * 7 * 95 + 360;
}

/**
 * Formats remaining milliseconds as MM:SS using ceiling seconds (e.g. 180000 -> "03:00").
 */
export function formatMatchTimer(remainingMs: number): string {
  const clampedMs = Math.max(0, remainingMs);
  const totalSeconds = Math.ceil(clampedMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

/**
 * Computes remaining match milliseconds for an anchored online start timestamp.
 */
export function computeRemainingMsFromStart(
  matchStartedAt: number | undefined,
  nowMs: number = Date.now(),
  durationMs: number = MATCH_DURATION_MS
): number {
  if (!matchStartedAt || !Number.isFinite(matchStartedAt)) {
    return durationMs;
  }
  const elapsed = Math.max(0, nowMs - matchStartedAt);
  return Math.max(0, durationMs - elapsed);
}

/**
 * Returns the timeout tie-breaker tier & priority points for a card:
 * - Tier 1 (10 pts): Rival Swap, Mute, Shield, Mirror, Wild Draw 4, Wild Color Change
 * - Tier 2 (5 pts): Skip, Reverse, Draw Two (+2)
 * - Tier 3 (1 pt): Number cards (0-9)
 */
export function getCardTimeoutPriorityTier(card: Card): { tier: 1 | 2 | 3; points: number } {
  if (TIMEOUT_TIER1_VALUES.has(card.value)) {
    return { tier: 1, points: 10 };
  }
  if (TIMEOUT_TIER2_VALUES.has(card.value)) {
    return { tier: 2, points: 5 };
  }
  return { tier: 3, points: 1 };
}

/**
 * Summarizes a player's remaining hand for 3-minute timeout winner resolution.
 */
export function evaluatePlayerTimeoutHand(player: Player): TimeoutStandingBreakdown {
  let tier1Count = 0;
  let tier2Count = 0;
  let tier3Count = 0;
  let priorityScore = 0;

  for (const card of player.hand) {
    const { tier, points } = getCardTimeoutPriorityTier(card);
    priorityScore += points;
    if (tier === 1) tier1Count += 1;
    else if (tier === 2) tier2Count += 1;
    else tier3Count += 1;
  }

  const highestTier: 0 | 1 | 2 | 3 =
    tier1Count > 0 ? 3 : tier2Count > 0 ? 2 : tier3Count > 0 ? 1 : 0;

  return {
    playerId: player.id,
    cardCount: player.hand.length,
    priorityScore,
    tier1Count,
    tier2Count,
    tier3Count,
    highestTier,
  };
}

/**
 * Ranks players deterministically when the 3-minute match timer expires:
 * 1. Fewest cards remaining in hand.
 * 2. Highest card-priority score (Tier 1 specials/wilds = 10, Tier 2 actions = 5, Tier 3 numbers = 1).
 * 3. Highest single card tier held.
 * 4. Higher total card scoreValue.
 * 5. Earliest seat order in `players`.
 */
export function rankPlayersForTimeout(players: readonly Player[]): {
  orderedPlayers: Player[];
  breakdowns: TimeoutStandingBreakdown[];
  usedTieBreaker: boolean;
} {
  if (players.length === 0) {
    return { orderedPlayers: [], breakdowns: [], usedTieBreaker: false };
  }

  const entries = players.map((player, seatIndex) => ({
    player,
    seatIndex,
    breakdown: evaluatePlayerTimeoutHand(player),
    totalScoreValue: player.hand.reduce((sum, c) => sum + c.scoreValue, 0),
  }));

  const minCards = Math.min(...entries.map((e) => e.breakdown.cardCount));
  const tiedAtMinCards = entries.filter((e) => e.breakdown.cardCount === minCards).length;
  const usedTieBreaker = tiedAtMinCards > 1;

  entries.sort((a, b) => {
    if (a.breakdown.cardCount !== b.breakdown.cardCount) {
      return a.breakdown.cardCount - b.breakdown.cardCount;
    }
    if (a.breakdown.priorityScore !== b.breakdown.priorityScore) {
      return b.breakdown.priorityScore - a.breakdown.priorityScore;
    }
    if (a.breakdown.highestTier !== b.breakdown.highestTier) {
      return b.breakdown.highestTier - a.breakdown.highestTier;
    }
    if (a.totalScoreValue !== b.totalScoreValue) {
      return b.totalScoreValue - a.totalScoreValue;
    }
    return a.seatIndex - b.seatIndex;
  });

  return {
    orderedPlayers: entries.map((e) => e.player),
    breakdowns: entries.map((e) => e.breakdown),
    usedTieBreaker,
  };
}

/**
 * Ends an active match on 3-minute timeout and determines the winner deterministically.
 * Idempotent if the match is already over.
 */
export function resolveMatchTimeout(state: GameState): GameState {
  if (state.isGameOver || state.players.length === 0) {
    return state;
  }

  const { orderedPlayers, breakdowns, usedTieBreaker } = rankPlayersForTimeout(state.players);
  const winner = orderedPlayers[0];
  const winnerBreakdown = breakdowns[0];
  const cardLabel = winner.hand.length === 1 ? 'card' : 'cards';
  const reasonSuffix = usedTieBreaker
    ? ` (tie-breaker priority ${winnerBreakdown.priorityScore} pts)`
    : '';
  const logMsg = `Time's up! ${winner.name} wins with ${winner.hand.length} ${cardLabel}${reasonSuffix}!`;

  return {
    ...state,
    winner,
    isGameOver: true,
    endedByTimeout: true,
    timeoutUsedTieBreaker: usedTieBreaker,
    timeoutStandings: breakdowns,
    matchTimeRemainingMs: 0,
    pendingColorChoice: false,
    pendingWildCard: null,
    pendingDefense: null,
    privacyMask: {
      ...state.privacyMask,
      isActive: false,
    },
    lastActionTimestamp: Date.now(),
    logs: [...state.logs, createLogEntry('MATCH_TIMEOUT', logMsg, winner)],
  };
}

/**
 * Returns a concise, plain-English tie-breaker subtitle only when a tie-breaker
 * actually decided a player's rank ahead of a tied opponent. Returns `null` when
 * card count alone determined the player's placement.
 */
export function getTimeoutTieBreakerNote(
  playerId: string,
  standings: readonly TimeoutStandingBreakdown[] | undefined
): string | null {
  if (!standings || standings.length === 0) return null;

  const entryIndex = standings.findIndex((s) => s.playerId === playerId);
  if (entryIndex === -1) return null;

  const entry = standings[entryIndex];
  const tiedWithLowerRanks = standings
    .slice(entryIndex + 1)
    .filter((s) => s.cardCount === entry.cardCount);

  if (tiedWithLowerRanks.length === 0) {
    return null;
  }

  const lowerWithStrictlySmallerScore = tiedWithLowerRanks.filter(
    (s) => s.priorityScore < entry.priorityScore
  );

  if (lowerWithStrictlySmallerScore.length > 0) {
    if (
      entry.tier1Count > 0 &&
      lowerWithStrictlySmallerScore.some((s) => entry.tier1Count > s.tier1Count)
    ) {
      return 'Tie-breaker: Special/Wild card';
    }
    if (
      entry.tier2Count > 0 &&
      lowerWithStrictlySmallerScore.some((s) => entry.tier2Count > s.tier2Count)
    ) {
      return 'Tie-breaker: Action card';
    }
  }

  return 'Tie-breaker: Higher card priority';
}

/**
 * Generates the full 108-card deck for Rival Card:
 * - 4 Suits/Colors: Red (#EF4444), Blue (#3B82F6), Green (#10B981), Yellow (#F59E0B)
 * - 76 Number cards:
 *   - '0': 1 per color (4 cards)
 *   - '1'-'9': 2 per color (72 cards)
 * - 24 Standard Action cards:
 *   - 'skip': 2 per color (8 cards)
 *   - 'reverse': 2 per color (8 cards)
 *   - 'draw2': 2 per color (8 cards)
 * - 12 Wild & Rival Action cards (Black Suit #1E293B):
 *   - 'wild': 2 cards
 *   - 'wild_draw4': 2 cards
 *   - 'mute': 2 cards
 *   - 'rival_swap': 2 cards
 *   - 'shield': 2 cards
 *   - 'mirror': 2 cards
 */
export function generateDeck(): Card[] {
  const deck: Card[] = [];
  let cardCounter = 0;

  for (const color of STANDARD_COLORS) {
    // 1x '0' card per color
    deck.push({
      id: `${color}-0-${cardCounter++}`,
      color,
      value: '0',
      scoreValue: 0,
    });

    // 2x '1' through '9' cards per color
    for (let num = 1; num <= 9; num++) {
      const val = String(num) as CardValue;
      deck.push({
        id: `${color}-${val}-a-${cardCounter++}`,
        color,
        value: val,
        scoreValue: num,
      });
      deck.push({
        id: `${color}-${val}-b-${cardCounter++}`,
        color,
        value: val,
        scoreValue: num,
      });
    }

    // 2x Standard action cards per color
    const actionTypes: ('skip' | 'reverse' | 'draw2')[] = ['skip', 'reverse', 'draw2'];
    for (const action of actionTypes) {
      deck.push({
        id: `${color}-${action}-a-${cardCounter++}`,
        color,
        value: action,
        scoreValue: 20,
      });
      deck.push({
        id: `${color}-${action}-b-${cardCounter++}`,
        color,
        value: action,
        scoreValue: 20,
      });
    }
  }

  // 12 Wild & Rival cards (2 of each)
  const wildTypes: ('wild' | 'wild_draw4' | 'mute' | 'rival_swap' | 'shield' | 'mirror')[] = [
    'wild',
    'wild_draw4',
    'mute',
    'rival_swap',
    'shield',
    'mirror',
  ];

  for (const wildAction of wildTypes) {
    deck.push({
      id: `wild-${wildAction}-a-${cardCounter++}`,
      color: 'wild',
      value: wildAction,
      scoreValue: 50,
    });
    deck.push({
      id: `wild-${wildAction}-b-${cardCounter++}`,
      color: 'wild',
      value: wildAction,
      scoreValue: 50,
    });
  }

  return deck;
}

// ============================================================================
// 2. SHUFFLE ALGORITHM (FISHER-YATES)
// ============================================================================

/**
 * Shuffles an array using the Fisher-Yates (Knuth) algorithm.
 * Pure function: does not mutate original array, returns a new shuffled array.
 */
export function shuffleDeck<T>(items: readonly T[]): T[] {
  const array = [...items];
  for (let i = array.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const temp = array[i];
    array[i] = array[j];
    array[j] = temp;
  }
  return array;
}

// ============================================================================
// 3. MOVE VALIDATION
// ============================================================================

/**
 * Checks whether a card is a Wild or Rival action card.
 */
export function isWildCard(card: Card): boolean {
  return (
    card.color === 'wild' ||
    card.value === 'wild' ||
    card.value === 'wild_draw4' ||
    card.value === 'mute' ||
    card.value === 'rival_swap' ||
    card.value === 'shield' ||
    card.value === 'mirror'
  );
}

const NUMBER_CARD_VALUES = new Set<string>([
  '0',
  '1',
  '2',
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
]);

/**
 * Checks whether a card is strictly a standard numbered card (0-9) with a standard color.
 */
export function isNumberCard(card: Card): boolean {
  return card.color !== 'wild' && NUMBER_CARD_VALUES.has(String(card.value));
}

/**
 * Validates whether a card can be legally played onto the discard pile:
 * - If pendingDrawCount > 0 (active draw penalty stack):
 *   - Only matching Draw Two ('draw2' on 'draw2') or Wild Draw 4 ('wild_draw4' on 'wild_draw4') can be stacked.
 *   - All other cards are invalid until penalty is resolved.
 * - Otherwise:
 *   - Any Wild or Rival card can be played on any card.
 *   - The card's color must match `activeColor`, OR
 *   - The card's value must match `topCard.value`.
 */
export function isValidMove(
  card: Card,
  topCard: Card,
  activeColor: StandardColor,
  pendingDrawCount: number = 0
): boolean {
  if (pendingDrawCount > 0) {
    if (topCard.value === 'draw2') {
      return card.value === 'draw2';
    }
    if (topCard.value === 'wild_draw4') {
      return card.value === 'wild_draw4';
    }
    return false;
  }

  if (isWildCard(card)) {
    return true;
  }
  if (card.color === activeColor) {
    return true;
  }
  if (card.value === topCard.value) {
    return true;
  }
  return false;
}

/**
 * Checks whether a player's hand holds a card that can stack on top of an active penalty card.
 */
export function hasStackableCard(hand: readonly Card[], topCard: Card): boolean {
  if (topCard.value === 'draw2') {
    return hand.some((c) => c.value === 'draw2');
  }
  if (topCard.value === 'wild_draw4') {
    return hand.some((c) => c.value === 'wild_draw4');
  }
  return false;
}

// ============================================================================
// 4. DRAW DECK & RESHUFFLE LOGIC
// ============================================================================

/**
 * Draws `count` cards from the deck.
 * If the deck does not have enough cards, reshuffles all cards from `discardPile`
 * EXCEPT the top card (which remains on the discard pile) using Fisher-Yates.
 */
export function drawFromDeck(
  deck: readonly Card[],
  discardPile: readonly Card[],
  count: number
): { drawnCards: Card[]; remainingDeck: Card[]; remainingDiscard: Card[]; didReshuffle: boolean } {
  let currentDeck = [...deck];
  let currentDiscard = [...discardPile];
  let didReshuffle = false;
  const drawnCards: Card[] = [];

  for (let i = 0; i < count; i++) {
    if (currentDeck.length === 0) {
      if (currentDiscard.length > 1) {
        // Keep top card on discard pile
        const topCard = currentDiscard[currentDiscard.length - 1];
        const cardsToReshuffle = currentDiscard.slice(0, -1);
        currentDeck = shuffleDeck(cardsToReshuffle);
        currentDiscard = [topCard];
        didReshuffle = true;
      } else {
        // No cards left to draw anywhere
        break;
      }
    }

    const card = currentDeck.pop();
    if (card) {
      drawnCards.push(card);
    }
  }

  // If the draw pile just became empty after drawing, automatically replenish
  // from buried discard cards (keeping top active card) so draw pile never stalls.
  if (currentDeck.length === 0 && currentDiscard.length > 1) {
    const topCard = currentDiscard[currentDiscard.length - 1];
    const cardsToReshuffle = currentDiscard.slice(0, -1);
    currentDeck = shuffleDeck(cardsToReshuffle);
    currentDiscard = [topCard];
    didReshuffle = true;
  }

  return {
    drawnCards,
    remainingDeck: currentDeck,
    remainingDiscard: currentDiscard,
    didReshuffle,
  };
}

// ============================================================================
// 5. TURN ROTATION HELPER
// ============================================================================

/**
 * Calculates the next player's index using modulo arithmetic,
 * correctly handling negative directions and skips.
 */
export function calculateNextPlayerIndex(
  currentIndex: number,
  direction: TurnDirection,
  playerCount: number,
  steps: number = 1
): number {
  if (playerCount <= 0) return 0;
  const rawIndex = (currentIndex + direction * steps) % playerCount;
  return (rawIndex + playerCount) % playerCount;
}

const SWAP_CARD_STRENGTH: Partial<Record<CardValue, number>> = {
  wild_draw4: 50,
  shield: 45,
  mirror: 45,
  wild: 40,
  rival_swap: 40,
  mute: 40,
  draw2: 20,
  skip: 20,
  reverse: 20,
};

/**
 * Scores a single card's strength for Rival Swap tie-breaking:
 * - Wild Draw Four (+4): 50 pts
 * - Wild / Swap / Mute: 40 pts
 * - Action cards (+2, Skip, Reverse): 20 pts
 * - Number cards (0-9): face value
 */
export function getCardSwapStrength(card: Card): number {
  const mappedStrength = SWAP_CARD_STRENGTH[card.value];
  if (mappedStrength !== undefined) {
    return mappedStrength;
  }
  const numericValue = Number(card.value);
  return Number.isFinite(numericValue) ? numericValue : 0;
}

/**
 * Selects the swap target opponent index using a 3-tier strategy:
 * 1. Fewest cards in hand among opponents.
 * 2. Highest total card strength among opponents tied for fewest cards.
 * 3. Earliest opponent in active turn order from `currentTurnIndex` in `direction`.
 */
export function selectSwapTargetIndex(
  players: readonly Player[],
  currentTurnIndex: number,
  direction: TurnDirection
): number {
  if (players.length <= 1) return -1;

  // Traverse opponents strictly in active turn order so Tier 3 tie-breaking is inherent.
  const orderedOpponentIndices: number[] = [];
  for (let step = 1; step < players.length; step++) {
    const idx = calculateNextPlayerIndex(currentTurnIndex, direction, players.length, step);
    if (idx !== currentTurnIndex) {
      orderedOpponentIndices.push(idx);
    }
  }

  if (orderedOpponentIndices.length === 0) return -1;

  // Tier 1: Fewest cards
  let minHandCount = Infinity;
  for (const idx of orderedOpponentIndices) {
    const count = players[idx].hand.length;
    if (count < minHandCount) {
      minHandCount = count;
    }
  }

  const fewestCandidates = orderedOpponentIndices.filter(
    (idx) => players[idx].hand.length === minHandCount
  );

  if (fewestCandidates.length === 1) {
    return fewestCandidates[0];
  }

  // Tier 2 & Tier 3: Highest hand strength; strict '>' preserves earliest turn-order on equal score.
  let bestIndex = fewestCandidates[0];
  let bestStrength = -1;

  for (const idx of fewestCandidates) {
    const handStrength = players[idx].hand.reduce(
      (sum, card) => sum + getCardSwapStrength(card),
      0
    );
    if (handStrength > bestStrength) {
      bestStrength = handStrength;
      bestIndex = idx;
    }
  }

  return bestIndex;
}

function applyRivalSwapWithTarget(
  players: Player[],
  attackerIndex: number,
  targetPlayerIndex: number,
  logs: GameEventLog[]
): Player[] {
  if (targetPlayerIndex === -1 || targetPlayerIndex === attackerIndex) {
    return players;
  }

  const currentPlayer = players[attackerIndex];
  const targetPlayer = players[targetPlayerIndex];
  const playerHandBeforeSwap = [...currentPlayer.hand];
  const targetHandBeforeSwap = [...targetPlayer.hand];

  const swappedPlayers = players.map((p, idx) => {
    if (idx === attackerIndex) {
      return {
        ...p,
        hand: targetHandBeforeSwap,
        // Automatically declare RIVAL! when a swap hands this player 1 card so opponents cannot catch them before they could tap RIVAL!
        hasDeclaredRival: targetHandBeforeSwap.length === 1,
      };
    }
    if (idx === targetPlayerIndex) {
      return {
        ...p,
        hand: playerHandBeforeSwap,
        // Automatically declare RIVAL! if the swap leaves the target holding 1 card
        hasDeclaredRival: playerHandBeforeSwap.length === 1,
      };
    }
    return p;
  });

  logs.push(
    createLogEntry(
      'SWAP_HANDS',
      `🔄 RIVAL SWAP! ${currentPlayer.name} (${playerHandBeforeSwap.length} cards) swapped hands with ${targetPlayer.name} (${targetHandBeforeSwap.length} cards)!`,
      {
        playerId: currentPlayer.id,
        playerName: currentPlayer.name,
        targetPlayerId: targetPlayer.id,
        targetPlayerName: targetPlayer.name,
      }
    )
  );

  return swappedPlayers;
}

function applyRivalSwap(
  players: Player[],
  currentTurnIndex: number,
  direction: TurnDirection,
  _currentPlayer: Player,
  updatedCurrentPlayerHand: readonly Card[],
  logs: GameEventLog[]
): Player[] {
  const targetPlayerIndex = selectSwapTargetIndex(players, currentTurnIndex, direction);
  if (targetPlayerIndex === -1) {
    return players;
  }
  const playersWithUpdatedHand = players.map((p, idx) =>
    idx === currentTurnIndex ? { ...p, hand: [...updatedCurrentPlayerHand] } : p
  );
  return applyRivalSwapWithTarget(playersWithUpdatedHand, currentTurnIndex, targetPlayerIndex, logs);
}

// ============================================================================
// 5B. REACTIVE SHIELD & MIRROR DEFENSE HELPERS
// ============================================================================

export function canDefendWithShield(
  hand: readonly Card[],
  attackType: DefenseAttackType,
  mirrorBounceCount: number = 0
): boolean {
  return (
    mirrorBounceCount === 0 &&
    (attackType === 'draw2' || attackType === 'wild_draw4') &&
    hand.some((c) => c.value === 'shield')
  );
}

export function canDefendWithMirror(
  hand: readonly Card[],
  mirrorBounceCount: number = 0
): boolean {
  return mirrorBounceCount < 2 && hand.some((c) => c.value === 'mirror');
}

export function hasReactiveDefense(
  hand: readonly Card[],
  attackType: DefenseAttackType,
  mirrorBounceCount: number = 0
): boolean {
  if (mirrorBounceCount >= 2) return false;
  if (mirrorBounceCount === 1) {
    return canDefendWithMirror(hand, mirrorBounceCount);
  }
  return (
    canDefendWithShield(hand, attackType, mirrorBounceCount) ||
    canDefendWithMirror(hand, mirrorBounceCount)
  );
}

function formatAttackLabel(attackType: DefenseAttackType, drawPenalty: number): string {
  if (drawPenalty > 0) return `+${drawPenalty}`;
  switch (attackType) {
    case 'skip':
      return 'Skip';
    case 'mute':
      return 'Mute';
    case 'rival_swap':
      return 'Swap';
    case 'draw2':
      return '+2';
    case 'wild_draw4':
      return '+4';
  }
}

interface AttackResolutionParams {
  attackerIndex: number;
  targetIndex: number;
  attackType: DefenseAttackType;
  drawPenalty: number;
  pairCount: number;
  forcePendingDraw?: boolean;
  allowStacking?: boolean;
}

function applyIncomingAttackOutcome(
  baseState: GameState,
  params: AttackResolutionParams,
  recipientIndex: number,
  isReflectedOntoAttacker: boolean
): GameState {
  let updatedPlayers = baseState.players;
  let currentDeck = baseState.deck;
  let currentDiscard = baseState.discardPile;
  const newLogs = [...baseState.logs];
  let nextSteps = 1;
  let newPendingDrawCount = 0;

  const attacker = updatedPlayers[params.attackerIndex];
  const recipient = updatedPlayers[recipientIndex];
  const isPair = params.pairCount === 2;

  switch (params.attackType) {
    case 'skip': {
      if (isReflectedOntoAttacker) {
        nextSteps = 1; // Attacker was skipped by Mirror reflection, so turn advances past attacker
        newLogs.push(
          createLogEntry('PLAY_CARD', `🪞 ${recipient.name} was skipped by Mirror reflection!`, {
            targetPlayerId: recipient.id,
            targetPlayerName: recipient.name,
          })
        );
      } else if (isPair) {
        nextSteps = updatedPlayers.length === 2 ? 2 : 3;
        newLogs.push(
          createLogEntry('PLAY_CARD', `Double Skip! Next two players lost their turns.`)
        );
      } else {
        nextSteps = 2;
        const skippedMsg =
          recipient.name === 'You' ? 'You were skipped!' : `${recipient.name} was skipped!`;
        newLogs.push(
          createLogEntry('PLAY_CARD', skippedMsg, {
            targetPlayerId: recipient.id,
            targetPlayerName: recipient.name,
          })
        );
      }
      break;
    }

    case 'draw2':
    case 'wild_draw4': {
      const penalty = params.drawPenalty;
      const stackValue = params.attackType;
      const isStackingAllowed = params.allowStacking ?? (baseState.allowStacking ?? false);
      const canTargetStack =
        !isReflectedOntoAttacker &&
        Boolean(
          params.forcePendingDraw ||
            (isStackingAllowed && recipient.hand.some((c) => c.value === stackValue))
        );

      if (canTargetStack) {
        nextSteps = 1;
        newPendingDrawCount = penalty;
        const label = stackValue === 'draw2' ? '+2' : '+4';
        const prefix =
          stackValue === 'wild_draw4'
            ? isPair
              ? '⚡ DOUBLE WILD STACK ESCALATED!'
              : '⚡ WILD STACK ESCALATED!'
            : isPair
            ? '⚡ DOUBLE STACK ESCALATED!'
            : '⚡ STACK ESCALATED!';
        newLogs.push(
          createLogEntry(
            'PLAY_CARD',
            `${prefix} ${attacker.name} stacked ${label} (Total: +${penalty}) onto ${recipient.name}!`,
            {
              playerId: attacker.id,
              playerName: attacker.name,
              targetPlayerId: recipient.id,
              targetPlayerName: recipient.name,
            }
          )
        );
      } else {
        nextSteps = isReflectedOntoAttacker ? 1 : 2;
        newPendingDrawCount = 0;
        const drawResult = drawFromDeck(currentDeck, currentDiscard, penalty);
        currentDeck = drawResult.remainingDeck;
        currentDiscard = drawResult.remainingDiscard;

        if (drawResult.didReshuffle) {
          newLogs.push(
            createLogEntry(
              'RESHUFFLE_DECK',
              `Deck was reshuffled during ${stackValue === 'draw2' ? 'Draw 2' : 'Wild Draw 4'}.`
            )
          );
        }

        updatedPlayers = updatedPlayers.map((p, idx) =>
          idx === recipientIndex
            ? { ...p, hand: [...p.hand, ...drawResult.drawnCards], hasDeclaredRival: false }
            : p
        );

        const defaultSingleCount = stackValue === 'draw2' ? 2 : 4;
        newLogs.push(
          createLogEntry(
            'DRAW_CARD',
            isReflectedOntoAttacker
              ? `🪞 ${recipient.name} took +${penalty} reflected cards!`
              : penalty > defaultSingleCount
              ? `💥 STACK DETONATION! ${recipient.name} could not stack and drew ${penalty} cards!`
              : `${recipient.name} drew ${penalty} cards and lost their turn!`,
            {
              targetPlayerId: recipient.id,
              targetPlayerName: recipient.name,
            }
          )
        );
      }
      break;
    }

    case 'mute': {
      const rounds = isPair ? 2 : 1;
      updatedPlayers = updatedPlayers.map((p, idx) =>
        idx === recipientIndex ? { ...p, isMuted: true, mutedRoundsRemaining: rounds } : p
      );

      if (isReflectedOntoAttacker) {
        nextSteps = 1;
      } else {
        const immediateNext = calculateNextPlayerIndex(
          baseState.currentTurnIndex,
          baseState.direction,
          updatedPlayers.length,
          1
        );
        nextSteps = recipientIndex === immediateNext ? 2 : 1;
      }

      const muteMsg = isReflectedOntoAttacker
        ? `🪞 ${recipient.name} was MUTED by Mirror reflection for ${rounds} round${rounds > 1 ? 's' : ''}!`
        : isPair
        ? `🔇 DOUBLE MUTE! ${recipient.name} is muted for 2 rounds and skipped!`
        : recipient.name === 'You'
        ? '🔇 You were MUTED for 1 round! Turn skipped.'
        : `🔇 ${recipient.name} was MUTED for 1 round! Turn skipped.`;

      newLogs.push(
        createLogEntry('MUTE_PLAYER', muteMsg, {
          targetPlayerId: recipient.id,
          targetPlayerName: recipient.name,
        })
      );
      break;
    }

    case 'rival_swap': {
      if (isReflectedOntoAttacker) {
        newLogs.push(
          createLogEntry(
            'MIRROR_REFLECT',
            `🪞 RIVAL SWAP DEFLECTED! ${recipient.name}'s swap was mirrored back!`,
            {
              playerId: recipient.id,
              playerName: recipient.name,
            }
          )
        );
      } else {
        updatedPlayers = applyRivalSwapWithTarget(
          updatedPlayers,
          params.attackerIndex,
          recipientIndex,
          newLogs
        );
      }
      nextSteps = 1;
      break;
    }
  }

  const intermediateState: GameState = {
    ...baseState,
    deck: currentDeck,
    discardPile: currentDiscard,
    players: updatedPlayers,
    pendingDrawCount: newPendingDrawCount,
    hasDrawnThisTurn: false,
    drawnCard: null,
    pendingColorChoice: false,
    pendingWildCard: null,
    pendingDefense: null,
    logs: newLogs,
  };

  return advanceToNextTurn(intermediateState, nextSteps);
}

function triggerOrApplyAttack(baseState: GameState, params: AttackResolutionParams): GameState {
  if (params.targetIndex < 0 || params.targetIndex >= baseState.players.length) {
    return advanceToNextTurn({ ...baseState, pendingDefense: null }, 1);
  }

  const targetPlayer = baseState.players[params.targetIndex];
  if (
    targetPlayer &&
    params.targetIndex !== params.attackerIndex &&
    hasReactiveDefense(targetPlayer.hand, params.attackType, 0)
  ) {
    const pendingDefense: PendingDefenseState = {
      attackerIndex: params.attackerIndex,
      targetIndex: params.targetIndex,
      attackType: params.attackType,
      drawPenalty: params.drawPenalty,
      mirrorBounceCount: 0,
      expiresAt: Date.now() + DEFENSE_REACTION_DURATION_MS,
      originalTargetIndex: params.targetIndex,
      pairCount: params.pairCount,
      defenseEventId: `def-${Date.now()}-${logCounter++}`,
    };
    return {
      ...baseState,
      pendingDrawCount: 0,
      hasDrawnThisTurn: false,
      drawnCard: null,
      pendingColorChoice: false,
      pendingWildCard: null,
      pendingDefense,
      lastActionTimestamp: Date.now(),
    };
  }

  return applyIncomingAttackOutcome(baseState, params, params.targetIndex, false);
}

/**
 * Consumes 1 Shield card from the defending player's hand to block a draw penalty (+2 / +4 / stack).
 * Keeps the current activeColor intact without opening a color picker.
 */
export function resolveDefenseWithShield(state: GameState, playerId: string): GameState {
  const defense = state.pendingDefense;
  if (!defense || state.isGameOver) {
    throw new Error('No active defense window.');
  }
  const defender = state.players[defense.targetIndex];
  if (!defender || defender.id !== playerId) {
    throw new Error(`It is not ${playerId}'s defense reaction.`);
  }
  if (!canDefendWithShield(defender.hand, defense.attackType, defense.mirrorBounceCount)) {
    throw new Error('Shield cannot block this action or is unavailable.');
  }

  const shieldIdx = defender.hand.findIndex((c) => c.value === 'shield');
  const shieldCard = defender.hand[shieldIdx];
  const newDefenderHand = defender.hand.filter((_, idx) => idx !== shieldIdx);
  const updatedDiscard = [...state.discardPile, shieldCard];
  const updatedDefender: Player = {
    ...defender,
    hand: newDefenderHand,
    hasDeclaredRival: newDefenderHand.length === 1 ? defender.hasDeclaredRival : false,
  };
  const updatedPlayers = state.players.map((p, idx) =>
    idx === defense.targetIndex ? updatedDefender : p
  );

  const bannerMsg = `🛡️ ${defender.name} blocked +${defense.drawPenalty} with Shield!`;
  const banner: DefenseBannerState = {
    id: `def-banner-${Date.now()}-${logCounter++}`,
    type: 'shield',
    message: bannerMsg,
    timestamp: Date.now(),
  };

  const newLogs = [
    ...state.logs,
    createLogEntry('SHIELD_BLOCK', bannerMsg, {
      playerId: defender.id,
      playerName: defender.name,
      card: shieldCard,
    }),
  ];

  if (newDefenderHand.length === 0) {
    newLogs.push(
      createLogEntry('PLAY_CARD', `🎉 ${defender.name} played their last card (Shield) and WON!`, {
        playerId: defender.id,
        playerName: defender.name,
      })
    );
    return {
      ...state,
      players: updatedPlayers,
      discardPile: updatedDiscard,
      pendingDefense: null,
      pendingDrawCount: 0,
      lastDefenseBanner: banner,
      winner: updatedDefender,
      isGameOver: true,
      logs: newLogs,
      lastActionTimestamp: Date.now(),
    };
  }

  const intermediateState: GameState = {
    ...state,
    players: updatedPlayers,
    discardPile: updatedDiscard,
    pendingDefense: null,
    pendingDrawCount: 0,
    hasDrawnThisTurn: false,
    drawnCard: null,
    lastDefenseBanner: banner,
    logs: newLogs,
  };

  return advanceToNextTurn(intermediateState, 1);
}

/**
 * Consumes 1 Mirror card from the reacting player's hand to reflect an attack back onto the attacker
 * (or Counter-Mirror if mirrorBounceCount === 1, cancelling reflection onto originalTargetIndex).
 * Keeps the current activeColor intact without opening a color picker.
 */
export function resolveDefenseWithMirror(state: GameState, playerId: string): GameState {
  const defense = state.pendingDefense;
  if (!defense || state.isGameOver) {
    throw new Error('No active defense window.');
  }
  const reactor = state.players[defense.targetIndex];
  if (!reactor || reactor.id !== playerId) {
    throw new Error(`It is not ${playerId}'s defense reaction.`);
  }
  if (!canDefendWithMirror(reactor.hand, defense.mirrorBounceCount)) {
    throw new Error('Mirror cannot be used right now.');
  }

  const mirrorIdx = reactor.hand.findIndex((c) => c.value === 'mirror');
  const mirrorCard = reactor.hand[mirrorIdx];
  const newReactorHand = reactor.hand.filter((_, idx) => idx !== mirrorIdx);
  const updatedDiscard = [...state.discardPile, mirrorCard];
  const updatedReactor: Player = {
    ...reactor,
    hand: newReactorHand,
    hasDeclaredRival: newReactorHand.length === 1 ? reactor.hasDeclaredRival : false,
  };
  const updatedPlayers = state.players.map((p, idx) =>
    idx === defense.targetIndex ? updatedReactor : p
  );

  const attackLabel = formatAttackLabel(defense.attackType, defense.drawPenalty);

  // If reactor emptied their hand with Mirror, reactor wins immediately
  if (newReactorHand.length === 0) {
    const winBannerMsg = `🪞 ${reactor.name} mirrored ${attackLabel} with their final card!`;
    const winLogs = [
      ...state.logs,
      createLogEntry('MIRROR_REFLECT', winBannerMsg, {
        playerId: reactor.id,
        playerName: reactor.name,
        card: mirrorCard,
      }),
      createLogEntry('PLAY_CARD', `🎉 ${reactor.name} played all their cards and WON the game!`, {
        playerId: reactor.id,
        playerName: reactor.name,
      }),
    ];
    return {
      ...state,
      players: updatedPlayers,
      discardPile: updatedDiscard,
      pendingDefense: null,
      pendingDrawCount: 0,
      lastDefenseBanner: {
        id: `def-banner-${Date.now()}-${logCounter++}`,
        type: defense.mirrorBounceCount === 1 ? 'counter_mirror' : 'mirror',
        message: winBannerMsg,
        timestamp: Date.now(),
      },
      winner: updatedReactor,
      isGameOver: true,
      logs: winLogs,
      lastActionTimestamp: Date.now(),
    };
  }

  const attackParams: AttackResolutionParams = {
    attackerIndex: defense.attackerIndex,
    targetIndex: defense.targetIndex,
    attackType: defense.attackType,
    drawPenalty: defense.drawPenalty,
    pairCount: defense.pairCount ?? 1,
    allowStacking: state.allowStacking,
  };

  if (defense.mirrorBounceCount === 0) {
    const originalAttacker = updatedPlayers[defense.attackerIndex];
    const bannerMsg = `🪞 ${reactor.name} mirrored ${attackLabel} back to ${originalAttacker.name}!`;
    const banner: DefenseBannerState = {
      id: `def-banner-${Date.now()}-${logCounter++}`,
      type: 'mirror',
      message: bannerMsg,
      timestamp: Date.now(),
    };
    const nextLogs = [
      ...state.logs,
      createLogEntry('MIRROR_REFLECT', bannerMsg, {
        playerId: reactor.id,
        playerName: reactor.name,
        targetPlayerId: originalAttacker.id,
        targetPlayerName: originalAttacker.name,
        card: mirrorCard,
      }),
    ];

    // Check Counter-Mirror: if original attacker also holds a Mirror card, allow 1 Counter-Mirror window
    if (canDefendWithMirror(originalAttacker.hand, 1)) {
      return {
        ...state,
        players: updatedPlayers,
        discardPile: updatedDiscard,
        pendingDefense: {
          attackerIndex: defense.targetIndex,
          targetIndex: defense.attackerIndex,
          attackType: defense.attackType,
          drawPenalty: defense.drawPenalty,
          mirrorBounceCount: 1,
          expiresAt: Date.now() + DEFENSE_REACTION_DURATION_MS,
          originalTargetIndex: defense.originalTargetIndex ?? defense.targetIndex,
          pairCount: defense.pairCount ?? 1,
          defenseEventId: `def-${Date.now()}-${logCounter++}`,
        },
        lastDefenseBanner: banner,
        logs: nextLogs,
        lastActionTimestamp: Date.now(),
      };
    }

    // Attacker has no Mirror: resolve reflected attack directly onto original attacker
    const baseAfterMirror: GameState = {
      ...state,
      players: updatedPlayers,
      discardPile: updatedDiscard,
      pendingDefense: null,
      lastDefenseBanner: banner,
      logs: nextLogs,
    };
    return applyIncomingAttackOutcome(baseAfterMirror, attackParams, defense.attackerIndex, true);
  }

  // Counter-Mirror (mirrorBounceCount === 1): both Mirrors spent, no further bounces allowed!
  const counterMsg = `🪞 ${reactor.name} Counter-Mirrored!`;
  const counterBanner: DefenseBannerState = {
    id: `def-banner-${Date.now()}-${logCounter++}`,
    type: 'counter_mirror',
    message: counterMsg,
    timestamp: Date.now(),
  };
  const originalTargetIdx = defense.originalTargetIndex ?? defense.attackerIndex;
  const originalTargetPlayer = updatedPlayers[originalTargetIdx];
  const counterLogs = [
    ...state.logs,
    createLogEntry('MIRROR_REFLECT', counterMsg, {
      playerId: reactor.id,
      playerName: reactor.name,
      targetPlayerId: originalTargetPlayer?.id,
      targetPlayerName: originalTargetPlayer?.name,
      card: mirrorCard,
    }),
  ];

  const baseAfterCounter: GameState = {
    ...state,
    players: updatedPlayers,
    discardPile: updatedDiscard,
    pendingDefense: null,
    lastDefenseBanner: counterBanner,
    logs: counterLogs,
  };

  return applyIncomingAttackOutcome(
    baseAfterCounter,
    { ...attackParams, attackerIndex: defense.targetIndex, targetIndex: originalTargetIdx },
    originalTargetIdx,
    false
  );
}

/**
 * Applies the pending attack onto the target player when they tap "Take Hit" or the 3s timer expires.
 * Does NOT consume any Shield or Mirror cards.
 */
export function resolveDefenseTakeHit(state: GameState, playerId?: string): GameState {
  const defense = state.pendingDefense;
  if (!defense || state.isGameOver) return state;

  const targetPlayer = state.players[defense.targetIndex];
  if (playerId && targetPlayer && targetPlayer.id !== playerId) {
    throw new Error(`It is not ${playerId}'s defense reaction.`);
  }

  const isReflected = defense.mirrorBounceCount === 1;
  const baseState: GameState = {
    ...state,
    pendingDefense: null,
  };

  return applyIncomingAttackOutcome(
    baseState,
    {
      attackerIndex: isReflected ? defense.attackerIndex : state.currentTurnIndex,
      targetIndex: defense.targetIndex,
      attackType: defense.attackType,
      drawPenalty: defense.drawPenalty,
      pairCount: defense.pairCount ?? 1,
      allowStacking: state.allowStacking,
    },
    defense.targetIndex,
    isReflected
  );
}

/**
 * Automated Bot AI decision for an active 3-second reactive defense window.
 */
export function resolveBotPendingDefense(state: GameState): GameState {
  const defense = state.pendingDefense;
  if (!defense || state.isGameOver) return state;

  const bot = state.players[defense.targetIndex];
  if (!bot || !bot.isBot) return state;

  if (bot.botDifficulty === 'soft') {
    const humanOpponents = state.players.filter((p) => !p.isBot && p.id !== bot.id);
    const maxHumanHand = humanOpponents.reduce((max, p) => Math.max(max, p.hand.length), 0);
    // In mid-game (3+ cards), soft bots defend naturally; in endgame they let attacks land
    if (bot.hand.length <= 2 || maxHumanHand <= 2) {
      return resolveDefenseTakeHit(state, bot.id);
    }
  }

  if (defense.mirrorBounceCount === 1) {
    if (canDefendWithMirror(bot.hand, 1)) {
      return resolveDefenseWithMirror(state, bot.id);
    }
    return resolveDefenseTakeHit(state, bot.id);
  }

  if (defense.drawPenalty > 0 && canDefendWithShield(bot.hand, defense.attackType, 0)) {
    return resolveDefenseWithShield(state, bot.id);
  }

  if (canDefendWithMirror(bot.hand, 0)) {
    return resolveDefenseWithMirror(state, bot.id);
  }

  return resolveDefenseTakeHit(state, bot.id);
}

// ============================================================================
// 6. EVENT LOGGING HELPER
// ============================================================================

let logCounter = 0;
function createLogEntry(
  actionType: GameActionType,
  message: string,
  extra: Partial<GameEventLog> = {}
): GameEventLog {
  return {
    id: `log-${Date.now()}-${logCounter++}`,
    timestamp: Date.now(),
    actionType,
    message,
    ...extra,
  };
}

// ============================================================================
// 7. INITIAL GAME CREATION
// ============================================================================

export interface PlayerConfig {
  id: string;
  name: string;
  isBot?: boolean;
  avatarId?: string;
  level?: number;
  countsTowardCareerStats?: boolean;
  botDifficulty?: 'normal' | 'soft';
}

export interface CreateGameOptions {
  allowStacking?: boolean;
}

/**
 * Creates and initializes a new Rival Card game:
 * - Deals 7 cards to each player.
 * - Draws initial top card for discard pile (strictly a standard numbered card 0-9).
 * - Sets activeColor and initial turn index.
 * - Sets privacy mask if pass-and-play mode and first player is human.
 */
export function createGame(
  playerConfigs: PlayerConfig[],
  gameMode: GameMode = 'vs_bot',
  options?: CreateGameOptions
): GameState {
  if (playerConfigs.length < 2 || playerConfigs.length > 4) {
    throw new Error('Rival Card requires between 2 and 4 players.');
  }

  const rawDeck = generateDeck();
  let shuffledDeck = shuffleDeck(rawDeck);

  // Deal 7 cards per player
  const players: Player[] = playerConfigs.map((config) => {
    const hand = shuffledDeck.splice(0, 7);
    return {
      id: config.id,
      name: config.name,
      isBot: Boolean(config.isBot),
      hand,
      isMuted: false,
      mutedRoundsRemaining: 0,
      hasDeclaredRival: false,
      avatarId: config.avatarId || (config.isBot ? 'avatar_2' : 'avatar_1'),
      ...(typeof config.level === 'number' ? { level: config.level } : {}),
      ...(typeof config.countsTowardCareerStats === 'boolean'
        ? { countsTowardCareerStats: config.countsTowardCareerStats }
        : {}),
      ...(config.botDifficulty ? { botDifficulty: config.botDifficulty } : {}),
    };
  });

  // Pick top card from deck for discard pile.
  // Strict rule: first face-up discard card must be a standard numbered card (0-9).
  // If an action or wild card is drawn, return it to the deck, reshuffle, and draw again.
  let initialTopCard: Card | undefined;
  const maxReshuffleAttempts = Math.max(shuffledDeck.length * 3, 120);

  for (let attempt = 0; attempt < maxReshuffleAttempts && shuffledDeck.length > 0; attempt++) {
    const candidate = shuffledDeck.pop()!;
    if (isNumberCard(candidate)) {
      initialTopCard = candidate;
      break;
    }
    shuffledDeck.unshift(candidate);
    shuffledDeck = shuffleDeck(shuffledDeck);
  }

  if (!initialTopCard) {
    // Deterministic fallback search if random reshuffles didn't surface one in time
    const numberIdx = shuffledDeck.findIndex((c) => isNumberCard(c));
    if (numberIdx !== -1) {
      [initialTopCard] = shuffledDeck.splice(numberIdx, 1);
    } else {
      initialTopCard = shuffledDeck.pop()!;
    }
  }

  const discardPile: Card[] = [initialTopCard];

  const initialActiveColor: StandardColor =
    initialTopCard.color === 'wild' ? 'red' : (initialTopCard.color as StandardColor);

  const currentTurnIndex = 0;
  const direction: TurnDirection = 1;
  const initialLogs: GameEventLog[] = [
    createLogEntry('PLAY_CARD', `Game started! Top card is ${initialTopCard.color.toUpperCase()} ${initialTopCard.value}.`),
  ];

  const startingPlayer = players[currentTurnIndex];
  const isPrivacyMaskActive = gameMode === 'pass_and_play' && !startingPlayer.isBot;

  const privacyMask: PrivacyMaskState = {
    isActive: isPrivacyMaskActive,
    targetPlayerId: startingPlayer.id,
    targetPlayerName: startingPlayer.name,
    promptText: `Pass device to ${startingPlayer.name}`,
  };

  return {
    deck: shuffledDeck,
    discardPile,
    players,
    currentTurnIndex,
    direction,
    activeColor: initialActiveColor,
    winner: null,
    isGameOver: false,
    gameMode,
    hasDrawnThisTurn: false,
    drawnCard: null,
    pendingColorChoice: false,
    pendingWildCard: null,
    privacyMask,
    logs: initialLogs,
    turnCount: 1,
    lastActionTimestamp: Date.now(),
    pendingDrawCount: 0,
    allowStacking: options?.allowStacking ?? false,
    pendingDefense: null,
    lastDefenseBanner: null,
    matchDurationSeconds: MATCH_DURATION_SECONDS,
    matchStartedAt: undefined,
    matchTimeRemainingMs: MATCH_DURATION_MS,
    endedByTimeout: false,
    timeoutUsedTieBreaker: false,
    timeoutStandings: undefined,
  };
}

// ============================================================================
// 8. PASS-AND-PLAY SCREEN MASKING
// ============================================================================

/**
 * Dismisses the privacy mask so the active player can interact with their hand.
 */
export function dismissPrivacyMask(state: GameState): GameState {
  if (!state.privacyMask.isActive) {
    return state;
  }
  return {
    ...state,
    privacyMask: {
      ...state.privacyMask,
      isActive: false,
    },
    logs: [
      ...state.logs,
      createLogEntry('DISMISS_PRIVACY_MASK', `${state.privacyMask.targetPlayerName} is ready.`),
    ],
  };
}

// ============================================================================
// 9. DRAW CARD ACTION
// ============================================================================

/**
 * Resolves an active draw penalty stack (+2 or +4):
 * The player draws the entire accumulated amount, resets pendingDrawCount to 0,
 * and immediately ends their turn (advancing to the next player).
 */
export function resolvePendingDraw(state: GameState, playerId: string): GameState {
  if (state.isGameOver) return state;

  const currentPlayer = state.players[state.currentTurnIndex];
  if (currentPlayer.id !== playerId) {
    throw new Error(`It is not ${playerId}'s turn.`);
  }

  const penaltyCount = (state.pendingDrawCount && state.pendingDrawCount > 0) ? state.pendingDrawCount : 1;
  const { drawnCards, remainingDeck, remainingDiscard, didReshuffle } = drawFromDeck(
    state.deck,
    state.discardPile,
    penaltyCount
  );

  const updatedPlayers = state.players.map((p) =>
    p.id === playerId
      ? { ...p, hand: [...p.hand, ...drawnCards], hasDeclaredRival: false }
      : p
  );

  const newLogs = [...state.logs];
  if (didReshuffle) {
    newLogs.push(createLogEntry('RESHUFFLE_DECK', 'Draw deck was empty. Discard pile reshuffled!'));
  }
  newLogs.push(
    createLogEntry(
      'DRAW_CARD',
      `${currentPlayer.name} drew ${drawnCards.length} penalty card${drawnCards.length > 1 ? 's' : ''} from stack!`,
      {
        playerId,
        playerName: currentPlayer.name,
      }
    )
  );

  const intermediateState: GameState = {
    ...state,
    deck: remainingDeck,
    discardPile: remainingDiscard,
    players: updatedPlayers,
    pendingDrawCount: 0,
    hasDrawnThisTurn: false,
    drawnCard: null,
    logs: newLogs,
    lastActionTimestamp: Date.now(),
  };

  return advanceToNextTurn(intermediateState, 1);
}

/**
 * Executes a player drawing a card from the deck.
 * If the deck is empty, reshuffles the discard pile (except top card).
 * If facing an active draw stack, draws all pending cards and ends turn.
 * Otherwise sets hasDrawnThisTurn = true so player can either play the drawn card or pass.
 */
export function playerDrawCard(state: GameState, playerId: string): GameState {
  if (state.isGameOver) return state;
  if (state.pendingDefense) {
    throw new Error('Cannot draw cards while a defense reaction is active.');
  }

  const currentPlayer = state.players[state.currentTurnIndex];
  if (currentPlayer.id !== playerId) {
    throw new Error(`It is not ${playerId}'s turn.`);
  }

  // If facing a pending draw stack (+2 or +4 penalty), resolve it immediately
  if ((state.pendingDrawCount || 0) > 0) {
    return resolvePendingDraw(state, playerId);
  }

  if (state.hasDrawnThisTurn) {
    throw new Error('Player has already drawn a card this turn. Must play or pass.');
  }

  const { drawnCards, remainingDeck, remainingDiscard, didReshuffle } = drawFromDeck(
    state.deck,
    state.discardPile,
    1
  );

  if (drawnCards.length === 0) {
    // No cards available even after reshuffle — mark turn as having attempted draw so player can pass without deadlocking
    const noCardLogs = [
      ...state.logs,
      createLogEntry('DRAW_CARD', `${currentPlayer.name} attempted to draw, but no cards remain in deck or discard pile.`, {
        playerId,
        playerName: currentPlayer.name,
      }),
    ];
    return {
      ...state,
      deck: remainingDeck,
      discardPile: remainingDiscard,
      hasDrawnThisTurn: true,
      drawnCard: null,
      logs: noCardLogs,
    };
  }

  const drawnCard = drawnCards[0];
  const updatedPlayers = state.players.map((p) =>
    p.id === playerId ? { ...p, hand: [...p.hand, drawnCard], hasDeclaredRival: false } : p
  );

  const newLogs = [...state.logs];
  if (didReshuffle) {
    newLogs.push(createLogEntry('RESHUFFLE_DECK', 'Draw deck was empty. Discard pile reshuffled!'));
  }
  newLogs.push(
    createLogEntry('DRAW_CARD', `${currentPlayer.name} drew a card.`, {
      playerId,
      playerName: currentPlayer.name,
      card: drawnCard,
    })
  );

  return {
    ...state,
    deck: remainingDeck,
    discardPile: remainingDiscard,
    players: updatedPlayers,
    hasDrawnThisTurn: true,
    drawnCard,
    logs: newLogs,
    lastActionTimestamp: Date.now(),
  };
}

// ============================================================================
// 10. PASS TURN ACTION
// ============================================================================

/**
 * Passes turn to the next player. Only allowed if the player has already drawn a card.
 */
export function playerPassTurn(state: GameState, playerId: string): GameState {
  if (state.isGameOver) return state;
  if (state.pendingDefense) {
    throw new Error('Cannot pass turn while a defense reaction is active.');
  }

  const currentPlayer = state.players[state.currentTurnIndex];
  if (currentPlayer.id !== playerId) {
    throw new Error(`It is not ${playerId}'s turn.`);
  }

  if (!state.hasDrawnThisTurn) {
    throw new Error('Must draw a card before passing turn.');
  }

  return advanceToNextTurn(
    {
      ...state,
      hasDrawnThisTurn: false,
      drawnCard: null,
      logs: [
        ...state.logs,
        createLogEntry('PASS_TURN', `${currentPlayer.name} passed their turn.`, {
          playerId,
          playerName: currentPlayer.name,
        }),
      ],
    },
    1
  );
}

// ============================================================================
// 11. PLAY CARD ACTION
// ============================================================================

export interface PlayCardOptions {
  chosenColor?: StandardColor; // Required for wild cards played by human
  targetPlayerId?: string; // Optional target for Mute
  pairCardId?: string; // Optional identical card to play as a pair (Card Stacking rule)
  forcePendingDraw?: boolean; // Force penalty to remain pending (e.g. for testing stacking mechanics)
  allowStacking?: boolean; // Explicit toggle for Draw Card Stacking
}

/**
 * Plays a card from the current player's hand onto the discard pile.
 * Enforces all game rules:
 * - Move validity
 * - Win condition check
 * - Action card effects: Skip, Reverse, Draw2, Wild, WildDraw4, Mute, RivalSwap
 * - RIVAL! callout tracking
 * - Privacy mask generation for pass-and-play
 */
export function playCard(
  state: GameState,
  playerId: string,
  cardId: string,
  options?: PlayCardOptions
): GameState {
  if (state.isGameOver) return state;
  if (state.pendingDefense) {
    throw new Error('Cannot play cards while a defense reaction is active.');
  }

  if (options?.pairCardId) {
    return playPairCards(state, playerId, cardId, options.pairCardId, options);
  }

  const currentPlayer = state.players[state.currentTurnIndex];
  if (currentPlayer.id !== playerId) {
    throw new Error(`It is not ${playerId}'s turn.`);
  }

  const cardIndex = currentPlayer.hand.findIndex((c) => c.id === cardId);
  if (cardIndex === -1) {
    throw new Error(`Card ${cardId} is not in ${currentPlayer.name}'s hand.`);
  }

  const cardToPlay = currentPlayer.hand[cardIndex];
  const topCard = state.discardPile[state.discardPile.length - 1];
  const currentPending = state.pendingDrawCount || 0;

  if (!isValidMove(cardToPlay, topCard, state.activeColor, currentPending)) {
    throw new Error(`Card ${cardToPlay.color} ${cardToPlay.value} cannot be played on ${topCard.color} ${topCard.value} (active color: ${state.activeColor}).`);
  }

  // Remove card from hand
  const newHand = currentPlayer.hand.filter((c) => c.id !== cardId);

  // Check RIVAL! declaration status:
  // If player is now at 1 card and has not declared RIVAL, flag that they are vulnerable
  let hasDeclaredRival = currentPlayer.hasDeclaredRival;
  if (newHand.length !== 1) {
    hasDeclaredRival = false; // Reset if hand count is not 1
  }

  const updatedCurrentPlayer: Player = {
    ...currentPlayer,
    hand: newHand,
    hasDeclaredRival,
  };

  let updatedPlayers = state.players.map((p) =>
    p.id === playerId ? updatedCurrentPlayer : p
  );

  const updatedDiscardPile = [...state.discardPile, cardToPlay];
  const newLogs = [
    ...state.logs,
    createLogEntry(
      'PLAY_CARD',
      `${currentPlayer.name} played ${cardToPlay.color === 'wild' ? 'WILD' : cardToPlay.color.toUpperCase()} ${cardToPlay.value.toUpperCase()}.`,
      {
        playerId,
        playerName: currentPlayer.name,
        card: cardToPlay,
      }
    ),
  ];

  // 1. Check Win Condition
  if (newHand.length === 0) {
    newLogs.push(
      createLogEntry('PLAY_CARD', `🎉 ${currentPlayer.name} has played all their cards and WON the game!`, {
        playerId,
        playerName: currentPlayer.name,
      })
    );
    return {
      ...state,
      players: updatedPlayers,
      discardPile: updatedDiscardPile,
      winner: updatedCurrentPlayer,
      isGameOver: true,
      hasDrawnThisTurn: false,
      drawnCard: null,
      logs: newLogs,
    };
  }

  // 2. Handle Wild Cards with pending color choice
  const isWild = isWildCard(cardToPlay);
  if (isWild && !options?.chosenColor && !currentPlayer.isBot) {
    // Wait for player to choose color via UI modal
    return {
      ...state,
      players: updatedPlayers,
      discardPile: updatedDiscardPile,
      pendingColorChoice: true,
      pendingWildCard: cardToPlay,
      hasDrawnThisTurn: false,
      drawnCard: null,
      logs: newLogs,
    };
  }

  // If wild with chosenColor provided or bot playing:
  let newActiveColor: StandardColor = state.activeColor;
  if (isWild) {
    newActiveColor = options?.chosenColor || 'red';
    newLogs.push(
      createLogEntry('CHOOSE_COLOR', `${currentPlayer.name} selected ${newActiveColor.toUpperCase()} as the active color.`, {
        playerId,
        playerName: currentPlayer.name,
        chosenColor: newActiveColor,
      })
    );
  } else {
    newActiveColor = cardToPlay.color as StandardColor;
  }

  // 3. Process Card Action Effects (delegating reactive attacks through triggerOrApplyAttack)
  const basePlayState: GameState = {
    ...state,
    discardPile: updatedDiscardPile,
    players: updatedPlayers,
    activeColor: newActiveColor,
    pendingDrawCount: 0,
    hasDrawnThisTurn: false,
    drawnCard: null,
    pendingColorChoice: false,
    pendingWildCard: null,
    pendingDefense: null,
    lastDefenseBanner: null,
    logs: newLogs,
  };

  switch (cardToPlay.value) {
    case 'skip': {
      const targetIndex = calculateNextPlayerIndex(state.currentTurnIndex, state.direction, updatedPlayers.length, 1);
      return triggerOrApplyAttack(basePlayState, {
        attackerIndex: state.currentTurnIndex,
        targetIndex,
        attackType: 'skip',
        drawPenalty: 0,
        pairCount: 1,
      });
    }

    case 'reverse': {
      const newDirection = (state.direction * -1) as TurnDirection;
      let nextSteps = 1;
      if (updatedPlayers.length === 2) {
        nextSteps = 2;
        const skippedIndex = calculateNextPlayerIndex(state.currentTurnIndex, newDirection, updatedPlayers.length, 1);
        const skippedPlayer = updatedPlayers[skippedIndex];
        const reverseSkipMsg =
          skippedPlayer.name === 'You'
            ? 'Reverse card skipped you!'
            : `Reverse card skipped ${skippedPlayer.name}!`;
        newLogs.push(
          createLogEntry('PLAY_CARD', reverseSkipMsg, {
            targetPlayerId: skippedPlayer.id,
            targetPlayerName: skippedPlayer.name,
          })
        );
      } else {
        newLogs.push(
          createLogEntry('PLAY_CARD', `Turn order reversed! Now moving ${newDirection === 1 ? 'clockwise' : 'counter-clockwise'}.`)
        );
      }
      return advanceToNextTurn({ ...basePlayState, direction: newDirection, logs: newLogs }, nextSteps);
    }

    case 'draw2': {
      const targetIndex = calculateNextPlayerIndex(state.currentTurnIndex, state.direction, updatedPlayers.length, 1);
      return triggerOrApplyAttack(basePlayState, {
        attackerIndex: state.currentTurnIndex,
        targetIndex,
        attackType: 'draw2',
        drawPenalty: currentPending + 2,
        pairCount: 1,
        forcePendingDraw: options?.forcePendingDraw,
        allowStacking: options?.allowStacking,
      });
    }

    case 'wild_draw4': {
      const targetIndex = calculateNextPlayerIndex(state.currentTurnIndex, state.direction, updatedPlayers.length, 1);
      return triggerOrApplyAttack(basePlayState, {
        attackerIndex: state.currentTurnIndex,
        targetIndex,
        attackType: 'wild_draw4',
        drawPenalty: currentPending + 4,
        pairCount: 1,
        forcePendingDraw: options?.forcePendingDraw,
        allowStacking: options?.allowStacking,
      });
    }

    case 'mute': {
      let targetIndex: number;
      if (options?.targetPlayerId) {
        targetIndex = updatedPlayers.findIndex((p) => p.id === options.targetPlayerId);
        if (targetIndex === -1) {
          targetIndex = calculateNextPlayerIndex(state.currentTurnIndex, state.direction, updatedPlayers.length, 1);
        }
      } else {
        targetIndex = calculateNextPlayerIndex(state.currentTurnIndex, state.direction, updatedPlayers.length, 1);
      }
      return triggerOrApplyAttack(basePlayState, {
        attackerIndex: state.currentTurnIndex,
        targetIndex,
        attackType: 'mute',
        drawPenalty: 0,
        pairCount: 1,
      });
    }

    case 'rival_swap': {
      const targetIndex = selectSwapTargetIndex(updatedPlayers, state.currentTurnIndex, state.direction);
      return triggerOrApplyAttack(basePlayState, {
        attackerIndex: state.currentTurnIndex,
        targetIndex,
        attackType: 'rival_swap',
        drawPenalty: 0,
        pairCount: 1,
      });
    }

    default:
      // Standard number card, regular Wild, Shield, or Mirror played actively on own turn
      return advanceToNextTurn(basePlayState, 1);
  }
}

/**
 * Checks if a player's hand contains an identical duplicate of a card
 * (same color and value). Returns the duplicate card if found, or null.
 */
export function hasIdenticalPair(hand: readonly Card[], card: Card): Card | null {
  return hand.find((c) => c.id !== card.id && c.color === card.color && c.value === card.value) || null;
}

/**
 * Identical Multi-Card Play (Card Stacking / Pair Play Rule):
 * If a player holds two identical cards (same color and value) and it is their turn:
 * Playing one allows playing both identical cards together in a single turn.
 */
export function playPairCards(
  state: GameState,
  playerId: string,
  cardId1: string,
  cardId2: string,
  options?: PlayCardOptions
): GameState {
  if (state.isGameOver) return state;
  if (state.pendingDefense) {
    throw new Error('Cannot play cards while a defense reaction is active.');
  }

  const currentPlayer = state.players[state.currentTurnIndex];
  if (currentPlayer.id !== playerId) {
    throw new Error(`It is not ${playerId}'s turn.`);
  }

  const card1 = currentPlayer.hand.find((c) => c.id === cardId1);
  const card2 = currentPlayer.hand.find((c) => c.id === cardId2);

  if (!card1 || !card2) {
    throw new Error('Both cards must be in player hand to play a pair.');
  }

  if (card1.id === card2.id) {
    throw new Error('Cannot play the same card twice.');
  }

  if (card1.color !== card2.color || card1.value !== card2.value) {
    throw new Error('Cards must have identical color and value to be played as a pair.');
  }

  const topCard = state.discardPile[state.discardPile.length - 1];
  const currentPending = state.pendingDrawCount || 0;
  if (!isValidMove(card1, topCard, state.activeColor, currentPending)) {
    throw new Error(`Card ${card1.color} ${card1.value} cannot be played on ${topCard.color} ${topCard.value}.`);
  }

  // Remove both cards from hand
  const newHand = currentPlayer.hand.filter((c) => c.id !== cardId1 && c.id !== cardId2);

  // RIVAL! declaration check
  let hasDeclaredRival = currentPlayer.hasDeclaredRival;
  if (newHand.length !== 1) {
    hasDeclaredRival = false;
  }

  const updatedCurrentPlayer: Player = {
    ...currentPlayer,
    hand: newHand,
    hasDeclaredRival,
  };

  let updatedPlayers = state.players.map((p) =>
    p.id === playerId ? updatedCurrentPlayer : p
  );

  const updatedDiscardPile = [...state.discardPile, card1, card2];
  const newLogs = [
    ...state.logs,
    createLogEntry(
      'PLAY_CARD',
      `⚡ PAIR PLAY! ${currentPlayer.name} played TWO ${card1.color === 'wild' ? 'WILD' : card1.color.toUpperCase()} ${card1.value.toUpperCase()} cards!`,
      {
        playerId,
        playerName: currentPlayer.name,
        card: card2,
      }
    ),
  ];

  // Win condition check
  if (newHand.length === 0) {
    newLogs.push(
      createLogEntry('PLAY_CARD', `🎉 ${currentPlayer.name} has played all their cards and WON the game!`, {
        playerId,
        playerName: currentPlayer.name,
      })
    );
    return {
      ...state,
      players: updatedPlayers,
      discardPile: updatedDiscardPile,
      winner: updatedCurrentPlayer,
      isGameOver: true,
      hasDrawnThisTurn: false,
      drawnCard: null,
      logs: newLogs,
    };
  }

  // Handle Wild pair with pending color choice
  const isWild = isWildCard(card1);
  if (isWild && !options?.chosenColor && !currentPlayer.isBot) {
    return {
      ...state,
      players: updatedPlayers,
      discardPile: updatedDiscardPile,
      pendingColorChoice: true,
      pendingWildCard: card2,
      hasDrawnThisTurn: false,
      drawnCard: null,
      logs: newLogs,
    };
  }

  let newActiveColor: StandardColor = state.activeColor;
  if (isWild) {
    newActiveColor = options?.chosenColor || 'red';
    newLogs.push(
      createLogEntry('CHOOSE_COLOR', `${currentPlayer.name} selected ${newActiveColor.toUpperCase()} as the active color.`, {
        playerId,
        playerName: currentPlayer.name,
        chosenColor: newActiveColor,
      })
    );
  } else {
    newActiveColor = card1.color as StandardColor;
  }

  // Process Stacked Action Effects
  const basePairState: GameState = {
    ...state,
    discardPile: updatedDiscardPile,
    players: updatedPlayers,
    activeColor: newActiveColor,
    pendingDrawCount: 0,
    hasDrawnThisTurn: false,
    drawnCard: null,
    pendingColorChoice: false,
    pendingWildCard: null,
    pendingDefense: null,
    lastDefenseBanner: null,
    logs: newLogs,
  };

  switch (card1.value) {
    case 'skip': {
      const targetIndex = calculateNextPlayerIndex(state.currentTurnIndex, state.direction, updatedPlayers.length, 1);
      return triggerOrApplyAttack(basePairState, {
        attackerIndex: state.currentTurnIndex,
        targetIndex,
        attackType: 'skip',
        drawPenalty: 0,
        pairCount: 2,
      });
    }

    case 'reverse': {
      let nextSteps = 1;
      if (updatedPlayers.length === 2) {
        nextSteps = 2;
        newLogs.push(createLogEntry('PLAY_CARD', `Double Reverse skipped opponent!`));
      } else {
        nextSteps = 1;
        newLogs.push(createLogEntry('PLAY_CARD', `Double Reverse! Direction flipped twice (net zero).`));
      }
      return advanceToNextTurn({ ...basePairState, logs: newLogs }, nextSteps);
    }

    case 'draw2': {
      const targetIndex = calculateNextPlayerIndex(state.currentTurnIndex, state.direction, updatedPlayers.length, 1);
      return triggerOrApplyAttack(basePairState, {
        attackerIndex: state.currentTurnIndex,
        targetIndex,
        attackType: 'draw2',
        drawPenalty: currentPending + 4,
        pairCount: 2,
        forcePendingDraw: options?.forcePendingDraw,
        allowStacking: options?.allowStacking,
      });
    }

    case 'wild_draw4': {
      const targetIndex = calculateNextPlayerIndex(state.currentTurnIndex, state.direction, updatedPlayers.length, 1);
      return triggerOrApplyAttack(basePairState, {
        attackerIndex: state.currentTurnIndex,
        targetIndex,
        attackType: 'wild_draw4',
        drawPenalty: currentPending + 8,
        pairCount: 2,
        forcePendingDraw: options?.forcePendingDraw,
        allowStacking: options?.allowStacking,
      });
    }

    case 'mute': {
      const targetIndex = calculateNextPlayerIndex(state.currentTurnIndex, state.direction, updatedPlayers.length, 1);
      return triggerOrApplyAttack(basePairState, {
        attackerIndex: state.currentTurnIndex,
        targetIndex,
        attackType: 'mute',
        drawPenalty: 0,
        pairCount: 2,
      });
    }

    case 'rival_swap': {
      const targetIndex = selectSwapTargetIndex(updatedPlayers, state.currentTurnIndex, state.direction);
      return triggerOrApplyAttack(basePairState, {
        attackerIndex: state.currentTurnIndex,
        targetIndex,
        attackType: 'rival_swap',
        drawPenalty: 0,
        pairCount: 2,
      });
    }

    default:
      return advanceToNextTurn(basePairState, 1);
  }
}

// ============================================================================
// 12. CHOOSE WILD COLOR (When pendingColorChoice is true)
// ============================================================================

/**
 * Completes a pending wild card play when the player selects their desired color.
 */
export function chooseWildColor(
  state: GameState,
  playerId: string,
  chosenColor: StandardColor
): GameState {
  if (!state.pendingColorChoice || !state.pendingWildCard) {
    throw new Error('No pending wild card awaiting color selection.');
  }

  const currentPlayer = state.players[state.currentTurnIndex];
  if (currentPlayer.id !== playerId) {
    throw new Error(`It is not ${playerId}'s turn.`);
  }

  const wildCard = state.pendingWildCard;
  const newLogs = [
    ...state.logs,
    createLogEntry('CHOOSE_COLOR', `${currentPlayer.name} selected ${chosenColor.toUpperCase()} as active color.`, {
      playerId,
      playerName: currentPlayer.name,
      chosenColor,
    }),
  ];

  const baseWildState: GameState = {
    ...state,
    activeColor: chosenColor,
    pendingColorChoice: false,
    pendingWildCard: null,
    pendingDrawCount: 0,
    pendingDefense: null,
    lastDefenseBanner: null,
    logs: newLogs,
  };

  if (wildCard.value === 'wild_draw4') {
    const targetIndex = calculateNextPlayerIndex(state.currentTurnIndex, state.direction, state.players.length, 1);
    return triggerOrApplyAttack(baseWildState, {
      attackerIndex: state.currentTurnIndex,
      targetIndex,
      attackType: 'wild_draw4',
      drawPenalty: (state.pendingDrawCount || 0) + 4,
      pairCount: 1,
    });
  }
  if (wildCard.value === 'mute') {
    const targetIndex = calculateNextPlayerIndex(state.currentTurnIndex, state.direction, state.players.length, 1);
    return triggerOrApplyAttack(baseWildState, {
      attackerIndex: state.currentTurnIndex,
      targetIndex,
      attackType: 'mute',
      drawPenalty: 0,
      pairCount: 1,
    });
  }
  if (wildCard.value === 'rival_swap') {
    const targetIndex = selectSwapTargetIndex(state.players, state.currentTurnIndex, state.direction);
    return triggerOrApplyAttack(baseWildState, {
      attackerIndex: state.currentTurnIndex,
      targetIndex,
      attackType: 'rival_swap',
      drawPenalty: 0,
      pairCount: 1,
    });
  }

  return advanceToNextTurn(baseWildState, 1);
}

// ============================================================================
// 13. ADVANCE TO NEXT TURN & PRIVACY MASKING
// ============================================================================

/**
 * Advances the turn pointer by `steps`, decrements mute timers,
 * and activates the privacy mask if the next player is human in pass-and-play mode.
 */
export function advanceToNextTurn(state: GameState, steps: number = 1): GameState {
  if (state.isGameOver) return state;

  const nextIndex = calculateNextPlayerIndex(
    state.currentTurnIndex,
    state.direction,
    state.players.length,
    steps
  );

  // Update muted states and reset stale RIVAL! declarations whenever a player does not hold 1 card
  const updatedPlayers = state.players.map((p, idx) => {
    const basePlayer =
      p.hand.length !== 1 && p.hasDeclaredRival ? { ...p, hasDeclaredRival: false } : p;
    if (idx === nextIndex && basePlayer.isMuted) {
      const remaining = basePlayer.mutedRoundsRemaining - 1;
      return {
        ...basePlayer,
        mutedRoundsRemaining: Math.max(0, remaining),
        isMuted: remaining > 0,
      };
    }
    return basePlayer;
  });

  const nextPlayer = updatedPlayers[nextIndex];
  // In Pass & Play, only mask the screen when the turn actually switches to a DIFFERENT human player.
  // In 1v1 or consecutive turns (e.g. Skip, Reverse in 1v1, Draw 2, Wild Draw 4), the active player
  // keeps their turn, so their hand stays visible without triggering the privacy mask.
  const isDifferentPlayer = nextIndex !== state.currentTurnIndex;
  const shouldMask = state.gameMode === 'pass_and_play' && !nextPlayer.isBot && isDifferentPlayer;

  const privacyMask: PrivacyMaskState = {
    isActive: shouldMask,
    targetPlayerId: nextPlayer.id,
    targetPlayerName: nextPlayer.name,
    promptText: `Pass device to ${nextPlayer.name}`,
  };

  return {
    ...state,
    players: updatedPlayers,
    currentTurnIndex: nextIndex,
    hasDrawnThisTurn: false,
    drawnCard: null,
    privacyMask,
    turnCount: state.turnCount + 1,
    lastActionTimestamp: Date.now(),
  };
}

// ============================================================================
// 14. RIVAL! CALLOUT & CATCH MECHANIC
// ============================================================================

/**
 * Determines whether the local player can activate the RIVAL! callout button.
 * Strictly restricted to holding exactly 2 cards on an active turn before declaring.
 */
export function canPlayerCallRival(
  handLength: number,
  hasDeclaredRival: boolean,
  isPlayerTurn: boolean,
  isDealing = false,
  isGameOver = false
): boolean {
  return !isGameOver && !isDealing && isPlayerTurn && handLength === 2 && !hasDeclaredRival;
}

/**
 * Player declares "RIVAL!" when down to 1 card.
 */
export function declareRival(state: GameState, playerId: string): GameState {
  const player = state.players.find((p) => p.id === playerId);
  if (!player) return state;

  const now = Date.now();
  const updatedPlayers = state.players.map((p) =>
    p.id === playerId ? { ...p, hasDeclaredRival: true } : p
  );

  return {
    ...state,
    players: updatedPlayers,
    logs: [
      ...state.logs,
      createLogEntry('DECLARE_RIVAL', `⚡ ${player.name} shouted RIVAL!`, {
        playerId,
        playerName: player.name,
      }),
    ],
    lastActionTimestamp: now,
    lastRivalCalledBy: playerId,
    lastRivalCalledName: player.name,
    lastRivalCallTimestamp: now,
  };
}

/**
 * An opponent catches a player who has 1 card but forgot to declare RIVAL!
 * Penalty: Caught player must draw 2 cards.
 */
export function catchRival(
  state: GameState,
  accuserPlayerId: string,
  accusedPlayerId: string
): GameState {
  const accuser = state.players.find((p) => p.id === accuserPlayerId);
  const accused = state.players.find((p) => p.id === accusedPlayerId);

  if (!accused || !accuser) return state;

  if (accused.hand.length === 1 && !accused.hasDeclaredRival) {
    const { drawnCards, remainingDeck, remainingDiscard, didReshuffle } = drawFromDeck(
      state.deck,
      state.discardPile,
      2
    );

    const updatedPlayers = state.players.map((p) =>
      p.id === accusedPlayerId
        ? { ...p, hand: [...p.hand, ...drawnCards], hasDeclaredRival: false }
        : p
    );

    const newLogs = [...state.logs];
    if (didReshuffle) {
      newLogs.push(createLogEntry('RESHUFFLE_DECK', 'Deck reshuffled during Rival penalty draw.'));
    }
    newLogs.push(
      createLogEntry(
        'CATCH_RIVAL',
        `🚨 ${accuser.name} CAUGHT ${accused.name} for not declaring RIVAL! ${accused.name} drew 2 penalty cards.`,
        {
          playerId: accuser.id,
          playerName: accuser.name,
          targetPlayerId: accused.id,
          targetPlayerName: accused.name,
        }
      )
    );

    return {
      ...state,
      deck: remainingDeck,
      discardPile: remainingDiscard,
      players: updatedPlayers,
      logs: newLogs,
      lastActionTimestamp: Date.now(),
    };
  }

  return state;
}

// ============================================================================
// 15. BOT AI ENGINE (`makeBotMove`)
// ============================================================================

/**
 * Heuristic to find the dominant color in a bot's hand.
 */
export function getDominantColor(hand: readonly Card[]): StandardColor {
  const counts: Record<StandardColor, number> = {
    red: 0,
    blue: 0,
    green: 0,
    yellow: 0,
  };

  for (const card of hand) {
    if (card.color !== 'wild' && card.color in counts) {
      counts[card.color as StandardColor]++;
    }
  }

  let bestColor: StandardColor = 'red';
  let maxCount = -1;
  for (const color of STANDARD_COLORS) {
    if (counts[color] > maxCount) {
      maxCount = counts[color];
      bestColor = color;
    }
  }
  return bestColor;
}

/**
 * Evaluates bot moves and executes the best action:
 * 1. Checks if any opponent forgot to call RIVAL! and catches them.
 * 2. If bot has 2 cards and is about to play 1, bot automatically calls RIVAL!
 * 3. Finds all playable cards from hand.
 * 4. Selects optimal card based on game state:
 *    - Offense against opponents with 1-2 cards (Draw4, Draw2, Mute, Skip).
 *    - RivalSwap if opponent has significantly fewer cards.
 *    - Action cards.
 *    - High-value number cards matching active color or matching value.
 *    - Standard Wild.
 * 5. If no playable cards: draws 1 card from deck.
 *    - If drawn card is playable, bot immediately plays it.
 *    - Otherwise, bot passes turn.
 */
export function makeBotMove(state: GameState): GameState {
  if (state.isGameOver) return state;

  if (state.pendingDefense) {
    const defenseTarget = state.players[state.pendingDefense.targetIndex];
    if (defenseTarget?.isBot) {
      return resolveBotPendingDefense(state);
    }
    return state;
  }

  const botPlayer = state.players[state.currentTurnIndex];
  if (!botPlayer.isBot) {
    throw new Error(`Current player ${botPlayer.name} is not a bot.`);
  }

  let currentState = state;
  const isSoftBot = botPlayer.botDifficulty === 'soft';
  const humanOpponents = currentState.players.filter((p) => !p.isBot && p.id !== botPlayer.id);
  const minHumanHand =
    humanOpponents.length > 0
      ? humanOpponents.reduce((min, p) => Math.min(min, p.hand.length), Infinity)
      : Infinity;
  const isSoftEndgame = isSoftBot && (botPlayer.hand.length <= 2 || minHumanHand <= 2);

  // 1. Opportunistic Catch: Catch any opponent who has 1 card without declaring RIVAL!
  // Soft recovery bots refrain from catching in endgame so the human isn't punished at the finish line.
  if (!isSoftEndgame) {
    for (const opponent of currentState.players) {
      if (opponent.id !== botPlayer.id && opponent.hand.length === 1 && !opponent.hasDeclaredRival) {
        currentState = catchRival(currentState, botPlayer.id, opponent.id);
        break;
      }
    }
  }

  const topCard = currentState.discardPile[currentState.discardPile.length - 1];

  // Draw Card Stacking Defense:
  // If bot faces an active draw penalty stack (+2 or +4):
  if ((currentState.pendingDrawCount || 0) > 0) {
    const stackableCards = botPlayer.hand.filter((c) =>
      isValidMove(c, topCard, currentState.activeColor, currentState.pendingDrawCount)
    );

    // Normal bots & mid-game soft bots stack competitively; in endgame soft bots concede the stack.
    const shouldStack = !isSoftEndgame && stackableCards.length > 0 && Math.random() < 0.88;

    if (shouldStack) {
      const cardToStack = stackableCards[0];
      const identicalPair = hasIdenticalPair(botPlayer.hand, cardToStack);

      if (botPlayer.hand.length === (identicalPair ? 3 : 2)) {
        currentState = declareRival(currentState, botPlayer.id);
      }

      const chosenColor = isWildCard(cardToStack)
        ? getDominantColor(botPlayer.hand.filter((c) => c.id !== cardToStack.id))
        : undefined;

      if (identicalPair) {
        return playPairCards(currentState, botPlayer.id, cardToStack.id, identicalPair.id, { chosenColor });
      }
      return playCard(currentState, botPlayer.id, cardToStack.id, { chosenColor });
    }

    // Otherwise (no matching stackable card or voluntarily takes cards): draw the accumulated stack!
    return resolvePendingDraw(currentState, botPlayer.id);
  }

  const activeColor = currentState.activeColor;
  const playableCards = botPlayer.hand.filter((c) => isValidMove(c, topCard, activeColor));
  const cardsAvailableToDraw =
    currentState.deck.length + Math.max(0, currentState.discardPile.length - 1);

  // Soft bots play normally while holding 3+ cards. Only when down to their final 1 card
  // (where any play would immediately win) do they draw instead so they don't beat the human.
  const softMustDrawToAvoidWinning =
    isSoftBot && botPlayer.hand.length <= 1 && cardsAvailableToDraw > 0;

  if (playableCards.length > 0 && !softMustDrawToAvoidWinning) {
    // If bot has 2 cards and will play 1, declare RIVAL! ahead of time (soft bots sometimes forget in endgame)
    if (botPlayer.hand.length === 2 && (!isSoftBot || Math.random() < 0.5)) {
      currentState = declareRival(currentState, botPlayer.id);
    }

    const chosenCard = isSoftEndgame
      ? pickSoftBotCard(playableCards)
      : pickBestBotCard(playableCards, currentState, botPlayer);
    const chosenColor = isWildCard(chosenCard)
      ? getDominantColor(botPlayer.hand.filter((c) => c.id !== chosenCard.id))
      : undefined;

    return playCard(currentState, botPlayer.id, chosenCard.id, { chosenColor });
  }

  // No playable cards in hand (or soft bot holding back on its final winning card): Draw from deck
  const drawnState = playerDrawCard(currentState, botPlayer.id);
  const drawnCard = drawnState.drawnCard;
  const drawnBotHandLen = drawnState.players[drawnState.currentTurnIndex]?.hand.length ?? 0;

  if (
    drawnCard &&
    !softMustDrawToAvoidWinning &&
    isValidMove(drawnCard, topCard, drawnState.activeColor) &&
    !(isSoftBot && drawnBotHandLen <= 1) &&
    !(isSoftEndgame && SOFT_ENDGAME_BRUTAL_VALUES.has(drawnCard.value))
  ) {
    // If the freshly drawn card is playable (and won't win/crush in soft endgame), play it immediately!
    const chosenColor = isWildCard(drawnCard)
      ? getDominantColor(drawnState.players[drawnState.currentTurnIndex].hand.filter((c) => c.id !== drawnCard.id))
      : undefined;

    return playCard(drawnState, botPlayer.id, drawnCard.id, { chosenColor });
  }

  // Drawn card not playable (or held back in soft endgame): pass turn
  return playerPassTurn(drawnState, botPlayer.id);
}

const SOFT_ENDGAME_BRUTAL_VALUES: ReadonlySet<CardValue> = new Set([
  'wild_draw4',
  'rival_swap',
  'draw2',
  'mute',
]);

/**
 * Endgame gentle card selection for recovery bots (used when bot or human has <= 2 cards):
 * avoids brutal +4 / Rival Swap / +2 / Mute combos when any non-brutal card is playable.
 */
export function pickSoftBotCard(playableCards: readonly Card[]): Card {
  const nonDisruptiveNumbers = playableCards.filter(
    (c) => isNumberCard(c) && !SOFT_ENDGAME_BRUTAL_VALUES.has(c.value)
  );
  if (nonDisruptiveNumbers.length > 0) {
    return nonDisruptiveNumbers[0];
  }

  const gentleNonAttacks = playableCards.filter((c) => !SOFT_ENDGAME_BRUTAL_VALUES.has(c.value));
  if (gentleNonAttacks.length > 0) {
    return gentleNonAttacks[0];
  }

  return playableCards[0];
}

/**
 * Heuristic to score and pick the best playable card for the bot.
 */
export function pickBestBotCard(
  playableCards: readonly Card[],
  state: GameState,
  botPlayer: Player
): Card {
  // Check if any opponent is close to winning (1 or 2 cards)
  const dangerOpponents = state.players.filter(
    (p) => p.id !== botPlayer.id && p.hand.length <= 2
  );
  const isOpponentNearWin = dangerOpponents.length > 0;

  // Find opponent with lowest hand count
  let minOpponentCards = Infinity;
  for (const p of state.players) {
    if (p.id !== botPlayer.id && p.hand.length < minOpponentCards) {
      minOpponentCards = p.hand.length;
    }
  }

  // 1. If opponent is close to winning, play aggressive attack cards
  if (isOpponentNearWin) {
    const attackCards = playableCards.filter((c) =>
      ['wild_draw4', 'draw2', 'mute', 'skip'].includes(c.value)
    );
    if (attackCards.length > 0) {
      return attackCards[0];
    }
  }

  // 2. If bot has 4+ cards and an opponent has <= 2 cards, use RivalSwap!
  if (botPlayer.hand.length >= 4 && minOpponentCards <= 2) {
    const rivalSwapCard = playableCards.find((c) => c.value === 'rival_swap');
    if (rivalSwapCard) {
      return rivalSwapCard;
    }
  }

  // 3. Play action cards matching color (Draw2, Skip, Reverse)
  const matchingActions = playableCards.filter(
    (c) => c.color === state.activeColor && ['draw2', 'skip', 'reverse'].includes(c.value)
  );
  if (matchingActions.length > 0) {
    return matchingActions[0];
  }

  // 4. Play number cards matching active color (prefer highest number to reduce points)
  const matchingColorNumbers = playableCards
    .filter((c) => c.color === state.activeColor && !isNaN(Number(c.value)))
    .sort((a, b) => Number(b.value) - Number(a.value));
  if (matchingColorNumbers.length > 0) {
    return matchingColorNumbers[0];
  }

  // 5. Play number cards matching value with a different color
  const matchingValueNumbers = playableCards.filter(
    (c) => c.color !== 'wild' && c.value === state.discardPile[state.discardPile.length - 1].value
  );
  if (matchingValueNumbers.length > 0) {
    return matchingValueNumbers[0];
  }

  // 6. Play regular Wild card
  const regularWild = playableCards.find((c) => c.value === 'wild');
  if (regularWild) {
    return regularWild;
  }

  // 7. Save Shield & Mirror for reactive defense unless bot has <= 2 cards or no other card is playable
  if (botPlayer.hand.length > 2) {
    const nonReactive = playableCards.find((c) => c.value !== 'shield' && c.value !== 'mirror');
    if (nonReactive) {
      return nonReactive;
    }
  }

  // 8. Fallback: return first available playable card
  return playableCards[0];
}
