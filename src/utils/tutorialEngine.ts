// src/utils/tutorialEngine.ts - Scripted practice match against CoachBot: 14 lessons in 4 chapters
//
// Every move goes through the real game engine. The script only decides the starting hands, the order of
// the deck and what CoachBot plays. The current lesson is read from the GameState, never stored, so the
// guide can never get out of step with the table.
import { createGame, playCard, resolveDefenseTakeHit } from '../gameEngine';
import type { Card, CardColor, CardValue, GameState, StandardColor } from '../types';

export type TutorialTargetControl =
  | 'card'
  | 'deck'
  | 'defense_shield'
  | 'defense_mirror'
  | 'catch'
  | 'call_rival'
  | 'wait_bot'
  | 'complete';

export type TutorialStepId =
  | 'match_color'
  | 'match_number'
  | 'draw_card'
  | 'play_drawn'
  | 'stack_draw2'
  | 'rival_swap'
  | 'shield_block'
  | 'catch_rival'
  | 'wild_color'
  | 'mirror_reflect'
  | 'skip_turn'
  | 'wild_draw4'
  | 'call_rival'
  | 'mute_rival'
  | 'final_card'
  | 'wait_bot'
  | 'finished';

export interface TutorialChapter {
  title: string;
  summary: string;
  /** Lesson numbers in this chapter, first and last. */
  from: number;
  to: number;
}

export const TUTORIAL_CHAPTERS: readonly TutorialChapter[] = [
  { title: 'Basics', summary: 'Match and draw', from: 1, to: 3 },
  { title: 'Battle', summary: 'Stack, swap, block', from: 4, to: 7 },
  { title: 'Power', summary: 'Wild, Mirror, +4', from: 8, to: 11 },
  { title: 'Finish', summary: 'Call RIVAL! and win', from: 12, to: 14 },
];

/** Two cards side by side that show why a move works. */
export interface TutorialDemo {
  cards: readonly [Card, Card];
  label: string;
}

export interface TutorialStepGuide {
  id: TutorialStepId;
  /** 0 while CoachBot plays. */
  stepNumber: number;
  totalSteps: number;
  title: string;
  /** What CoachBot says. Words between *stars* are highlighted. */
  instruction: string;
  targetControl: TutorialTargetControl;
  highlightedCardId?: string;
  demo?: TutorialDemo;
  /** Shown in the colour picker. */
  colorHint?: string;
  /** The only colour that keeps the lesson working; without it every colour is fine. */
  requiredColor?: StandardColor;
}

export const TUTORIAL_TOTAL_STEPS = 14;
export const TUTORIAL_PLAYER_ID = 'tutorial_player';
export const TUTORIAL_COACH_ID = 'tutorial_coach';

/** Shouted over the table when a lesson is done. */
export const TUTORIAL_PRAISE: Partial<Record<TutorialStepId, string>> = {
  match_color: 'NICE!',
  match_number: 'SMOOTH!',
  draw_card: 'LUCKY!',
  play_drawn: 'PERFECT!',
  stack_draw2: 'BOOM! +4',
  rival_swap: 'SWAPPED!',
  shield_block: 'BLOCKED!',
  catch_rival: 'CAUGHT!',
  wild_color: 'WILD!',
  mirror_reflect: 'REFLECTED!',
  skip_turn: 'GO AGAIN!',
  wild_draw4: 'MEGA HIT!',
  call_rival: 'LOUD!',
  mute_rival: 'SILENCED!',
};

/** Standard non-tutorial defense outcome banner duration (6 seconds). */
export const STANDARD_DEFENSE_BANNER_MS = 6000;

/** Extended tutorial defense explanation duration fallback (12 seconds, plus a manual "Next" button). */
export const TUTORIAL_DEFENSE_BANNER_MS = 12000;

export interface TutorialDefenseOutcomeExplanation {
  type: 'shield' | 'mirror';
  title: string;
  explanation: string;
}

/**
 * Returns defense outcome banner duration in milliseconds (12s in Tutorial, 6s in real matches).
 */
export function getDefenseBannerDurationMs(isTutorial: boolean): number {
  return isTutorial ? TUTORIAL_DEFENSE_BANNER_MS : STANDARD_DEFENSE_BANNER_MS;
}

/**
 * What CoachBot says after Shield or Mirror worked in Tutorial Mode.
 */
export function getTutorialDefenseOutcomeExplanation(
  defenseType: 'shield' | 'mirror' | 'counter_mirror'
): TutorialDefenseOutcomeExplanation {
  if (defenseType === 'shield') {
    return {
      type: 'shield',
      title: 'Blocked!',
      explanation: 'You drew *0 cards* and it is your turn again. Shield works on *+2* and *+4*.',
    };
  }
  return {
    type: 'mirror',
    title: 'Right back at me!',
    explanation: 'Ouch! I had to draw *4 cards* instead of you. Mirror works on *+2* and *+4*.',
  };
}

/**
 * Tutorial RIVAL! callout eligibility: matches official match rules by requiring
 * calling RIVAL! right before playing the second-to-last card (handLength === 2).
 */
export function isTutorialRivalCallAllowed(
  handLength: number,
  hasDeclaredRival: boolean,
  isPlayerTurn: boolean,
  isDealing: boolean,
  isGameOver: boolean
): boolean {
  if (isGameOver || isDealing || !isPlayerTurn || hasDeclaredRival) {
    return false;
  }
  return handLength === 2;
}

function makeCard(id: string, color: CardColor, value: CardValue, scoreValue: number): Card {
  return { id: `tut_${id}`, color, value, scoreValue };
}

export const TUTORIAL_CARDS = {
  startRed3: makeCard('start_red_3', 'red', '3', 3),
  // Player's starting hand. The last two are what CoachBot gets from Rival Swap.
  pRed7: makeCard('p_red_7', 'red', '7', 7),
  pBlue7: makeCard('p_blue_7', 'blue', '7', 7),
  pRedDraw2: makeCard('p_red_draw2', 'red', 'draw2', 20),
  pSwap: makeCard('p_swap', 'wild', 'rival_swap', 50),
  pYellowDraw2: makeCard('p_yellow_draw2', 'yellow', 'draw2', 20),
  pYellow4: makeCard('p_yellow_4', 'yellow', '4', 4),
  // CoachBot's starting hand. The last three are what the player gets from Rival Swap.
  cYellow7: makeCard('c_yellow_7', 'yellow', '7', 7),
  cGreen7: makeCard('c_green_7', 'green', '7', 7),
  cGreenDraw2: makeCard('c_green_draw2', 'green', 'draw2', 20),
  cBlueSkip: makeCard('c_blue_skip', 'blue', 'skip', 20),
  cWild: makeCard('c_wild', 'wild', 'wild', 50),
  cRed9: makeCard('c_red_9', 'red', '9', 9),
  // From the deck: the player's draw, the four cards CoachBot takes from the stack, the catch penalty
  dGreen2: makeCard('d_green_2', 'green', '2', 2),
  dShield: makeCard('d_shield', 'wild', 'shield', 50),
  dMirror: makeCard('d_mirror', 'wild', 'mirror', 50),
  dWildDraw4: makeCard('d_wild_draw4', 'wild', 'wild_draw4', 50),
  dMute: makeCard('d_mute', 'wild', 'mute', 50),
  dCoachDraw4: makeCard('d_coach_draw4', 'wild', 'wild_draw4', 50),
} as const;

/** Matches the player's Skip, so the lesson after Mirror always works. */
const COACH_DRAW4_COLOR: StandardColor = 'blue';

function makeDeckFillerCards(): Card[] {
  const colors: StandardColor[] = ['red', 'blue', 'green', 'yellow'];
  return Array.from({ length: 24 }, (_, i) => {
    const value = (i % 9) + 1;
    return makeCard(`deck_${i}`, colors[i % 4], String(value) as CardValue, value);
  });
}

/** Cards are drawn from the end of the deck. */
function makeTutorialDeck(): Card[] {
  const C = TUTORIAL_CARDS;
  const drawOrder = [C.dGreen2, C.dShield, C.dMirror, C.dWildDraw4, C.dMute, C.dCoachDraw4];
  return [...makeDeckFillerCards(), ...drawOrder.reverse()];
}

/**
 * Builds a deterministic real GameState tailored to teach every Rival Card mechanic sequentially.
 */
export function createTutorialGameState(
  playerName: string = 'You',
  playerAvatarId: string = 'fox'
): GameState {
  const C = TUTORIAL_CARDS;
  const base = createGame(
    [
      { id: TUTORIAL_PLAYER_ID, name: playerName, isBot: false, avatarId: playerAvatarId },
      { id: TUTORIAL_COACH_ID, name: 'CoachBot', isBot: true, avatarId: 'bot' },
    ],
    'vs_bot',
    { allowStacking: true }
  );

  return {
    ...base,
    players: [
      {
        ...base.players[0],
        hand: [C.pRed7, C.pBlue7, C.pRedDraw2, C.pSwap, C.pYellowDraw2, C.pYellow4],
      },
      {
        ...base.players[1],
        hand: [C.cYellow7, C.cGreen7, C.cGreenDraw2, C.cBlueSkip, C.cWild, C.cRed9],
      },
    ],
    discardPile: [C.startRed3],
    deck: makeTutorialDeck(),
    activeColor: 'red',
    currentTurnIndex: 0,
    direction: 1,
    pendingDrawCount: 0,
    pendingColorChoice: false,
    pendingWildCard: null,
    pendingDefense: null,
    winner: null,
    isGameOver: false,
    turnCount: 1,
  };
}

const holds = (hand: readonly Card[], card: Card) => hand.some((c) => c.id === card.id);

type Lesson = Omit<TutorialStepGuide, 'totalSteps'>;

function getCoachTurn(coachHand: readonly Card[]): Lesson {
  const C = TUTORIAL_CARDS;
  let instruction = 'Good move! Now watch what I do...';
  if (holds(coachHand, C.cYellow7)) instruction = 'I can match your *7*. Watch!';
  else if (holds(coachHand, C.cGreen7)) instruction = 'I still have a *7* too!';
  else if (holds(coachHand, C.cGreenDraw2)) instruction = 'Enough basics. Time to *attack*!';
  else if (holds(coachHand, C.pYellowDraw2)) instruction = 'Hey, my cards! You will pay for that...';
  else if (holds(coachHand, C.dCoachDraw4)) instruction = 'Here comes my *biggest* attack...';
  return { id: 'wait_bot', stepNumber: 0, title: 'My turn!', instruction, targetControl: 'wait_bot' };
}

function getPlayerLesson(state: GameState): Lesson {
  const C = TUTORIAL_CARDS;
  const [human, coach] = state.players;
  const has = (card: Card) => holds(human.hand, card);
  const playCardLesson = (card: Card, lesson: Omit<Lesson, 'targetControl' | 'highlightedCardId'>): Lesson => ({
    ...lesson,
    targetControl: 'card',
    highlightedCardId: card.id,
  });

  if (has(C.pRed7)) {
    return playCardLesson(C.pRed7, {
      id: 'match_color',
      stepNumber: 1,
      title: 'Match the color',
      instruction: 'There is a *Red 3* on the pile. Play your *Red 7* on it!',
      demo: { cards: [C.startRed3, C.pRed7], label: 'Same color' },
    });
  }

  if (has(C.pBlue7)) {
    return playCardLesson(C.pBlue7, {
      id: 'match_number',
      stepNumber: 2,
      title: 'Match the number',
      instruction: 'The color can be different if the *number* is the same. Play your *Blue 7*!',
      demo: { cards: [C.cYellow7, C.pBlue7], label: 'Same number' },
    });
  }

  if (has(C.pRedDraw2)) {
    if ((state.pendingDrawCount || 0) > 0) {
      return playCardLesson(C.pRedDraw2, {
        id: 'stack_draw2',
        stepNumber: 4,
        title: 'Stack a +2',
        instruction: 'I hit you with *+2*! Put your own *+2* on top and I must draw *4*!',
        demo: { cards: [C.cGreenDraw2, C.pRedDraw2], label: 'I draw 4!' },
      });
    }
    if (has(C.dGreen2)) {
      return playCardLesson(C.dGreen2, {
        id: 'play_drawn',
        stepNumber: 3,
        title: 'It matches!',
        instruction: 'You drew a *Green 2*. If a drawn card fits, you can play it right away!',
        demo: { cards: [C.cGreen7, C.dGreen2], label: 'Same color' },
      });
    }
    return {
      id: 'draw_card',
      stepNumber: 3,
      title: 'No match? Draw!',
      instruction: 'You have no *green* and no *7*. Save your Rival Swap and *tap the deck*!',
      targetControl: 'deck',
    };
  }

  if (has(C.pSwap)) {
    return playCardLesson(C.pSwap, {
      id: 'rival_swap',
      stepNumber: 5,
      title: 'Rival Swap',
      instruction: 'Uh-oh, now I hold the *best cards*. Play Rival Swap and take my whole hand!',
      colorHint: 'Swap also changes the color. Pick any one!',
    });
  }

  if (coach.hand.length === 1 && !coach.hasDeclaredRival) {
    return {
      id: 'catch_rival',
      stepNumber: 7,
      title: 'Catch your rival!',
      instruction: 'Oops! I have *1 card* left and forgot to call RIVAL! *Catch me* and I draw 2.',
      targetControl: 'catch',
    };
  }

  if (has(C.cWild)) {
    return playCardLesson(C.cWild, {
      id: 'wild_color',
      stepNumber: 8,
      title: 'Go wild!',
      instruction: 'Color Change fits on *any card*. Play it and pick the color *you* want!',
      colorHint: 'Your choice! Pick any color.',
    });
  }

  if (has(C.cBlueSkip)) {
    return playCardLesson(C.cBlueSkip, {
      id: 'skip_turn',
      stepNumber: 10,
      title: 'Skip my turn',
      instruction: 'Play *Skip*. I miss my turn and *you go again*!',
    });
  }

  if (has(C.dWildDraw4)) {
    return playCardLesson(C.dWildDraw4, {
      id: 'wild_draw4',
      stepNumber: 11,
      title: 'Attack with +4',
      instruction: 'The strongest hit in the game! I draw *4 cards* and miss my turn.',
      colorHint: '+4 also changes the color. Pick any one!',
    });
  }

  if (human.hand.length === 2 && !human.hasDeclaredRival) {
    return {
      id: 'call_rival',
      stepNumber: 12,
      title: 'Call RIVAL!',
      instruction: 'Only *2 cards* left! Tap *RIVAL!* before you play, or you can get caught too.',
      targetControl: 'call_rival',
    };
  }

  if (has(C.dMute)) {
    return playCardLesson(C.dMute, {
      id: 'mute_rival',
      stepNumber: 13,
      title: 'Mute me',
      instruction: 'Mute makes me *miss my turn*. Play it, then pick *Red* for your last card!',
      colorHint: 'Pick RED. Your last card is red!',
      requiredColor: 'red',
    });
  }

  return playCardLesson(C.cRed9, {
    id: 'final_card',
    stepNumber: 14,
    title: 'Win the match!',
    instruction: 'This is it! Play your *last card* and beat me!',
  });
}

function getLesson(state: GameState): Lesson {
  if (state.isGameOver) {
    return {
      id: 'finished',
      stepNumber: TUTORIAL_TOTAL_STEPS,
      title: 'You beat me!',
      instruction: 'You are ready for real rivals!',
      targetControl: 'complete',
    };
  }

  const defense = state.pendingDefense;
  if (defense?.targetIndex === 0) {
    return defense.attackType === 'draw2'
      ? {
          id: 'shield_block',
          stepNumber: 6,
          title: 'Block with Shield',
          instruction: `A *+${defense.drawPenalty}* is coming! Use your *Shield* and you draw nothing.`,
          targetControl: 'defense_shield',
        }
      : {
          id: 'mirror_reflect',
          stepNumber: 9,
          title: 'Reflect with Mirror',
          instruction: `Take this *+${defense.drawPenalty}*! Unless... you use *Mirror* to send it back to me.`,
          targetControl: 'defense_mirror',
        };
  }

  const isPlayerTurn = state.players[state.currentTurnIndex]?.id === TUTORIAL_PLAYER_ID;
  return isPlayerTurn && !defense ? getPlayerLesson(state) : getCoachTurn(state.players[1].hand);
}

/**
 * Computes the active lesson and highlighted UI target directly from the current live GameState.
 */
export function getTutorialStepGuide(state: GameState): TutorialStepGuide {
  return { ...getLesson(state), totalSteps: TUTORIAL_TOTAL_STEPS };
}

/**
 * Resolves CoachBot's deterministic response in Tutorial mode so every lesson lands cleanly.
 */
export function executeTutorialBotStep(state: GameState): GameState {
  if (state.isGameOver) return state;

  // If a pending defense window is active on CoachBot, CoachBot takes the hit cleanly
  if (state.pendingDefense?.targetIndex === 1) {
    return resolveDefenseTakeHit(state, TUTORIAL_COACH_ID);
  }
  if (state.currentTurnIndex !== 1) return state;

  const C = TUTORIAL_CARDS;
  const script = [C.cYellow7, C.cGreen7, C.cGreenDraw2, C.pYellowDraw2, C.dCoachDraw4];
  const next = script.find((card) => holds(state.players[1].hand, card));
  if (!next) return state;

  // The player picks any colour with Rival Swap. CoachBot's +2 takes on that colour, because a card that
  // does not fit would leave CoachBot without a move and freeze the tutorial.
  const ready: GameState =
    next.id === C.pYellowDraw2.id
      ? {
          ...state,
          players: state.players.map((p, i) =>
            i === 1
              ? { ...p, hand: p.hand.map((c) => (c.id === next.id ? { ...c, color: state.activeColor } : c)) }
              : p
          ),
        }
      : state;
  return playCard(ready, TUTORIAL_COACH_ID, next.id, {
    chosenColor: next.color === 'wild' ? COACH_DRAW4_COLOR : undefined,
  });
}
