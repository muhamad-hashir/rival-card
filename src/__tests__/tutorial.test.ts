// src/__tests__/tutorial.test.ts - Unit tests for Real-Game Tutorial Progression, Reward Gating, & Stat Isolation
import { describe, test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  canPlayerCallRival,
  catchRival,
  declareRival,
  isValidMove,
  playCard,
  playerDrawCard,
  resolveDefenseWithMirror,
  resolveDefenseWithShield,
} from '../gameEngine';
import {
  STANDARD_DEFENSE_BANNER_MS,
  TUTORIAL_CARDS,
  TUTORIAL_CHAPTERS,
  TUTORIAL_COACH_ID,
  TUTORIAL_DEFENSE_BANNER_MS,
  TUTORIAL_PLAYER_ID,
  TUTORIAL_TOTAL_STEPS,
  createTutorialGameState,
  executeTutorialBotStep,
  getDefenseBannerDurationMs,
  getTutorialDefenseOutcomeExplanation,
  getTutorialStepGuide,
  isTutorialRivalCallAllowed,
} from '../constants/tutorialScenario';
import type { TutorialStepGuide, TutorialStepId } from '../constants/tutorialScenario';
import {
  TUTORIAL_REWARD_COINS,
  TUTORIAL_REWARD_GEMS,
  shouldInviteToTutorial,
  tutorialService,
} from '../services/tutorialService';
import {
  isEligibleCareerStatMatch,
  playerProfileService,
} from '../services/playerProfileService';
import { STANDARD_COLORS } from '../types';
import type { StandardColor } from '../types';

describe('Interactive Tutorial Progression, One-Time Reward & Stat Isolation', () => {
  beforeEach(async () => {
    await playerProfileService.resetProfile();
    await tutorialService.resetTutorialProgress();
  });

  /** Does what each lesson asks for until the match is over, and lists the lessons in order. */
  function playTutorial(pick: Partial<Record<TutorialStepId, StandardColor>> = {}, stopAt?: TutorialStepId) {
    let state = createTutorialGameState('Tester', 'fox');
    const lessons: TutorialStepGuide[] = [];
    for (let i = 0; i < 40; i++) {
      const guide = getTutorialStepGuide(state);
      if (guide.stepNumber > 0) lessons.push(guide);
      if (state.isGameOver || guide.id === stopAt) return { state, lessons };
      const before = state;
      const color = guide.requiredColor ?? pick[guide.id] ?? 'green';
      switch (guide.targetControl) {
        case 'card':
          state = playCard(state, TUTORIAL_PLAYER_ID, guide.highlightedCardId!, { chosenColor: color });
          break;
        case 'deck':
          state = playerDrawCard(state, TUTORIAL_PLAYER_ID);
          break;
        case 'defense_shield':
          state = resolveDefenseWithShield(state, TUTORIAL_PLAYER_ID);
          break;
        case 'defense_mirror':
          state = resolveDefenseWithMirror(state, TUTORIAL_PLAYER_ID);
          break;
        case 'catch':
          state = catchRival(state, TUTORIAL_PLAYER_ID, TUTORIAL_COACH_ID);
          break;
        case 'call_rival':
          state = declareRival(state, TUTORIAL_PLAYER_ID);
          break;
        case 'wait_bot':
          state = executeTutorialBotStep(state);
          break;
      }
      assert.notStrictEqual(state, before, `the match does not move on at ${guide.id}`);
    }
    throw new Error('The tutorial never ends');
  }

  test('teaches 14 lessons in order, in 4 chapters, and ends with a win', () => {
    const { state, lessons } = playTutorial();
    assert.deepStrictEqual(
      lessons.map((lesson) => `${lesson.stepNumber} ${lesson.id}`),
      [
        '1 match_color',
        '2 match_number',
        '3 draw_card',
        '3 play_drawn',
        '4 stack_draw2',
        '5 rival_swap',
        '6 shield_block',
        '7 catch_rival',
        '8 wild_color',
        '9 mirror_reflect',
        '10 skip_turn',
        '11 wild_draw4',
        '12 call_rival',
        '13 mute_rival',
        '14 final_card',
        '14 finished',
      ]
    );
    assert.strictEqual(state.winner?.id, TUTORIAL_PLAYER_ID);
    assert.ok(lessons.every((lesson) => lesson.totalSteps === TUTORIAL_TOTAL_STEPS));

    let next = 1;
    for (const { from, to } of TUTORIAL_CHAPTERS) {
      assert.strictEqual(from, next);
      next = to + 1;
    }
    assert.strictEqual(next, TUTORIAL_TOTAL_STEPS + 1);
  });

  test('can be finished with every colour the player is free to pick', () => {
    for (const rival_swap of STANDARD_COLORS) {
      for (const wild_color of STANDARD_COLORS) {
        for (const wild_draw4 of STANDARD_COLORS) {
          const { state } = playTutorial({ rival_swap, wild_color, wild_draw4 });
          assert.strictEqual(state.winner?.id, TUTORIAL_PLAYER_ID, `${rival_swap} ${wild_color} ${wild_draw4}`);
        }
      }
    }
  });

  test('what CoachBot says is true on the table', () => {
    const draw = playTutorial({}, 'draw_card').state;
    const top = draw.discardPile[draw.discardPile.length - 1];
    const matches = draw.players[0].hand.filter((c) => isValidMove(c, top, draw.activeColor));
    assert.deepStrictEqual(matches.map((c) => c.value), ['rival_swap'], 'only the Swap could be played');

    const stack = playTutorial({}, 'stack_draw2').state;
    assert.strictEqual(stack.pendingDrawCount, 2);
    const coachBefore = stack.players[1].hand.length;
    const stacked = playCard(stack, TUTORIAL_PLAYER_ID, TUTORIAL_CARDS.pRedDraw2.id);
    assert.strictEqual(stacked.players[1].hand.length, coachBefore + 4);
    assert.strictEqual(stacked.currentTurnIndex, 0);

    const shield = playTutorial({}, 'shield_block').state;
    assert.strictEqual(shield.pendingDefense?.drawPenalty, 2);

    const caught = playTutorial({}, 'catch_rival').state;
    assert.strictEqual(caught.players[1].hand.length, 1);
    assert.strictEqual(caught.players[1].hasDeclaredRival, false);

    const mirror = playTutorial({}, 'mirror_reflect').state;
    assert.strictEqual(mirror.pendingDefense?.attackType, 'wild_draw4');
    const reflected = resolveDefenseWithMirror(mirror, TUTORIAL_PLAYER_ID);
    assert.strictEqual(reflected.players[1].hand.length, mirror.players[1].hand.length + 4);
  });

  test('invites only players who are really new', () => {
    const status = { hasSeenPrompt: false, hasCompleted: false };
    const fresh = { level: 1, currentXp: 0, stats: { gamesPlayed: 0 } };
    assert.strictEqual(shouldInviteToTutorial(status, fresh), true);
    assert.strictEqual(shouldInviteToTutorial({ ...status, hasSeenPrompt: true }, fresh), false);
    assert.strictEqual(shouldInviteToTutorial({ ...status, hasCompleted: true }, fresh), false);
    assert.strictEqual(shouldInviteToTutorial(status, { ...fresh, level: 2 }), false);
    assert.strictEqual(shouldInviteToTutorial(status, { ...fresh, currentXp: 10 }), false);
    assert.strictEqual(shouldInviteToTutorial(status, { ...fresh, stats: { gamesPlayed: 1 } }), false);
  });

  test('grants +100 Coins & +3 Gems strictly once on first completion and 0 on subsequent replays', async () => {
    const startStatus = await tutorialService.getTutorialStatus();
    assert.strictEqual(startStatus.hasSeenPrompt, false);
    assert.strictEqual(startStatus.hasCompleted, false);

    // Dismissing prompt persists hasSeenPrompt without completing tutorial
    await tutorialService.markTutorialPromptSeen();
    assert.strictEqual(await tutorialService.hasSeenTutorialPrompt(), true);
    assert.strictEqual(await tutorialService.hasCompletedTutorial(), false);

    const beforeProfile = await playerProfileService.getProfile();
    assert.strictEqual(beforeProfile.coins, 250);
    assert.strictEqual(beforeProfile.gems, 10);

    // First tutorial completion -> +100 Coins & +3 Gems
    const firstReward = await tutorialService.completeTutorialAndClaimReward();
    assert.strictEqual(firstReward.awarded, true);
    assert.strictEqual(firstReward.coinsAwarded, TUTORIAL_REWARD_COINS);
    assert.strictEqual(firstReward.gemsAwarded, TUTORIAL_REWARD_GEMS);

    let afterProfile = await playerProfileService.getProfile();
    assert.strictEqual(afterProfile.coins, 350);
    assert.strictEqual(afterProfile.gems, 13);
    assert.strictEqual(await tutorialService.hasCompletedTutorial(), true);

    // Replay completion -> 0 duplicate rewards
    const replayReward = await tutorialService.completeTutorialAndClaimReward();
    assert.strictEqual(replayReward.awarded, false);
    assert.strictEqual(replayReward.coinsAwarded, 0);
    assert.strictEqual(replayReward.gemsAwarded, 0);

    afterProfile = await playerProfileService.getProfile();
    assert.strictEqual(afterProfile.coins, 350);
    assert.strictEqual(afterProfile.gems, 13);
  });

  test('tutorial completion leaves online Career Stats (games_played, wins, win_streak) completely unchanged', async () => {
    assert.strictEqual(
      isEligibleCareerStatMatch({
        gameMode: 'vs_bot',
        isQuickMatch: false,
        isPrivateSeries: false,
        isTutorial: true,
        localPlayerId: TUTORIAL_PLAYER_ID,
        players: [
          { id: TUTORIAL_PLAYER_ID, isBot: false },
          { id: 'tutorial_coach', isBot: true },
        ],
      }),
      false
    );

    await tutorialService.completeTutorialAndClaimReward();
    const profile = await playerProfileService.getProfile();
    assert.strictEqual(profile.stats.gamesPlayed, 0);
    assert.strictEqual(profile.stats.wins, 0);
    assert.strictEqual(profile.stats.winStreak, 0);
  });

  test('enforces calling RIVAL before the second-to-last card (handLength === 2) in tutorial matching real matches', () => {
    // Both normal matches and Tutorial strictly require handLength === 2
    assert.strictEqual(canPlayerCallRival(1, false, true, false, false), false);
    assert.strictEqual(canPlayerCallRival(2, false, true, false, false), true);
    assert.strictEqual(isTutorialRivalCallAllowed(1, false, true, false, false), false);
    assert.strictEqual(isTutorialRivalCallAllowed(2, false, true, false, false), true);
    assert.strictEqual(isTutorialRivalCallAllowed(2, true, true, false, false), false);
    assert.strictEqual(isTutorialRivalCallAllowed(2, false, false, false, false), false);

    // With 2 cards left RIVAL! comes first; only then Mute, and then the last card
    let { state } = playTutorial({}, 'call_rival');
    assert.strictEqual(state.players[0].hand.length, 2);
    assert.strictEqual(state.players[0].hasDeclaredRival, false);

    state = declareRival(state, TUTORIAL_PLAYER_ID);
    const mute = getTutorialStepGuide(state);
    assert.strictEqual(mute.id, 'mute_rival');
    assert.strictEqual(mute.requiredColor, 'red');

    state = playCard(state, TUTORIAL_PLAYER_ID, TUTORIAL_CARDS.dMute.id, { chosenColor: 'red' });
    assert.strictEqual(state.players[0].hasDeclaredRival, true);
    const last = getTutorialStepGuide(state);
    assert.strictEqual(last.id, 'final_card');
    assert.strictEqual(last.highlightedCardId, TUTORIAL_CARDS.cRed9.id);
  });

  test('uses extended readable timing & explanations for Shield and Mirror in tutorial while keeping normal matches at 6s', () => {
    assert.strictEqual(STANDARD_DEFENSE_BANNER_MS, 6000);
    assert.strictEqual(TUTORIAL_DEFENSE_BANNER_MS, 12000);
    assert.strictEqual(getDefenseBannerDurationMs(false), 6000);
    assert.strictEqual(getDefenseBannerDurationMs(true), 12000);

    const shieldInfo = getTutorialDefenseOutcomeExplanation('shield');
    assert.strictEqual(shieldInfo.type, 'shield');
    assert.ok(shieldInfo.explanation.includes('0 cards'));

    const mirrorInfo = getTutorialDefenseOutcomeExplanation('mirror');
    assert.strictEqual(mirrorInfo.type, 'mirror');
    assert.ok(mirrorInfo.explanation.includes('4 cards'));
  });
});
