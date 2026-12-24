// src/__tests__/turnHighlight.test.ts - "It's my turn" look: states, safe sizes, one tap per turn, wiring
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  getBottomAnchorOffset,
  getHandCardOpacity,
  getHandLifts,
  getTurnHandScale,
  getTurnTap,
  HAND_CARD_VIEW_HEIGHT,
  isTurnHighlighted,
  PLAYABLE_RAISE,
  RIVAL_BUTTON_REACH,
  TURN_SCALE,
} from '../utils/turnHighlight';
import {
  getCardOverlapMargin,
  getHandSpanWidth,
  HAND_CARD_TOP,
  HAND_TRAY_HEIGHT,
} from '../utils/boardLayout';
import { createGame, dismissPrivacyMask, isValidMove, playerPassTurn } from '../gameEngine';
import type { Card, GameState } from '../types';

const read = (file: string) => fs.readFileSync(path.resolve(process.cwd(), file), 'utf8');
const TURN = { isHumanTurn: true, isDealing: false, isDrawing: false, isChoosingColor: false };

describe('My turn highlight', () => {
  test('shows only while the player can really act', () => {
    assert.strictEqual(isTurnHighlighted(TURN), true);
    for (const off of [{ isHumanTurn: false }, { isDealing: true }, { isDrawing: true }, { isChoosingColor: true }]) {
      assert.strictEqual(isTurnHighlighted({ ...TURN, ...off }), false, JSON.stringify(off));
    }
  });

  test('playable cards are brightest, the rest slightly dimmed, and other turns look as before', () => {
    const base = { isMyTurn: true, isPlayable: true, isDisabled: false, isSelected: false };
    const playable = getHandCardOpacity(base);
    const notPlayable = getHandCardOpacity({ ...base, isPlayable: false });
    const otherTurn = getHandCardOpacity({ ...base, isMyTurn: false, isPlayable: false, isDisabled: true });
    assert.strictEqual(playable, 1);
    assert.ok(notPlayable < playable && notPlayable > otherTurn);
    assert.strictEqual(otherTurn, 0.72);
    assert.match(read('src/components/CardView.tsx'), /unplayableCard: \{\s+opacity: 0\.72,/);
    assert.strictEqual(getHandCardOpacity({ ...base, isPlayable: false, isSelected: true }), 1);
  });

  test('with a +2 or +4 waiting, only cards that stack count as playable', () => {
    const card = (value: string, color: string) => ({ id: value + color, value, color, scoreValue: 0 }) as Card;
    const hand = [card('draw2', 'blue'), card('5', 'red'), card('wild', 'wild'), card('shield', 'wild'), card('wild_draw4', 'wild')];
    const playable = (top: Card, pending: number) =>
      hand.filter((c) => isValidMove(c, top, 'red', pending)).map((c) => c.value);
    assert.deepStrictEqual(playable(card('draw2', 'red'), 2), ['draw2']);
    assert.deepStrictEqual(playable(card('wild_draw4', 'wild'), 4), ['wild_draw4']);
    assert.deepStrictEqual(playable(card('9', 'red'), 0), ['5', 'wild', 'shield', 'wild_draw4']);
  });

  test('grows from the bottom edge and stays inside the hand area, also when pressed or selected', () => {
    assert.ok(TURN_SCALE >= 1.08 && TURN_SCALE <= 1.1);
    for (const scale of [1, TURN_SCALE]) {
      const middle = HAND_CARD_TOP + HAND_CARD_VIEW_HEIGHT / 2 + getBottomAnchorOffset(scale);
      const bottom = middle + (HAND_CARD_VIEW_HEIGHT / 2) * scale;
      assert.ok(Math.abs(bottom - (HAND_CARD_TOP + HAND_CARD_VIEW_HEIGHT)) < 1e-9);
      assert.ok(bottom <= HAND_TRAY_HEIGHT);
      const top = bottom - (HAND_CARD_VIEW_HEIGHT - 2 + PLAYABLE_RAISE) * scale;
      const { press, selected } = getHandLifts(true, scale);
      assert.ok(top - Math.max(press, selected) >= 0, `scale ${scale}`);
      assert.ok(press >= 6, 'a press must still be visible');
    }
    assert.deepStrictEqual(getHandLifts(false, 1), { press: 16, selected: 14 });
  });

  test('long hands do not grow into the name badge or the RIVAL! button', () => {
    for (const width of [568, 640, 732, 800, 844, 915, 1024, 1280]) {
      for (const badgeRight of [140, 160, 215]) {
        for (let count = 1; count <= 20; count++) {
          const span = getHandSpanWidth(count, getCardOverlapMargin(count, width));
          const scale = getTurnHandScale(width, 360, span, badgeRight);
          if (scale === 1) continue;
          const half = span / 2 + 31 * (scale - 1);
          assert.ok(width / 2 - half > badgeRight, `${count} cards at ${width}`);
          assert.ok(width / 2 + half < width - RIVAL_BUTTON_REACH, `${count} cards at ${width}`);
        }
      }
    }
    const scaleOf = (count: number, width: number) =>
      getTurnHandScale(width, 360, getHandSpanWidth(count, getCardOverlapMargin(count, width)), 160);
    assert.strictEqual(scaleOf(7, 640), TURN_SCALE);
    assert.strictEqual(scaleOf(15, 800), TURN_SCALE);
    assert.strictEqual(scaleOf(15, 640), 1);
    assert.strictEqual(getTurnHandScale(568, 320, 62, 160), 1, 'very low screens');
  });

  test('one tap per turn, even when a colour choice, a draw or a reconnect interrupts it', () => {
    let last: string | null = null;
    let taps = 0;
    const step = (turnKey: string, isHighlighted: boolean, isPrivacyScreenUp = false) => {
      const result = getTurnTap({ turnKey, lastTurnKey: last, isHighlighted, isPrivacyScreenUp });
      last = result.lastTurnKey;
      if (result.shouldTap) taps++;
    };
    step('1:0', false); // dealing
    step('1:0', true);
    step('1:0', false); // drawing or choosing a colour
    step('1:0', true);
    assert.strictEqual(taps, 1);
    step('2:1', false); // someone else
    step('3:0', true);
    step('4:0', true); // my turn again after a Skip
    assert.strictEqual(taps, 3);
    step('5:1', false, true); // Pass & Play: closing the privacy screen taps by itself
    step('5:1', true);
    assert.strictEqual(taps, 3);
  });

  test('each turn of a real 2, 3 and 4 player game gives a new turn key, in every mode', () => {
    for (const mode of ['vs_bot', 'pass_and_play', 'multiplayer'] as const) {
      for (const count of [2, 3, 4]) {
        const players = Array.from({ length: count }, (_, i) => ({
          id: `p${i}`,
          name: `P${i}`,
          isBot: mode === 'vs_bot' && i > 0,
        }));
        let state: GameState = createGame(players as any, mode as any);
        const keys = new Set<string>();
        for (let turn = 0; turn < 6; turn++) {
          keys.add(`${state.turnCount}:${state.currentTurnIndex}`);
          state = dismissPrivacyMask(playerPassTurn({ ...state, hasDrawnThisTurn: true }, state.players[state.currentTurnIndex].id));
        }
        assert.strictEqual(keys.size, 6, `${mode} with ${count}`);
      }
    }
  });

  test('is look only: transform and opacity, reduce motion respected, no game logic', () => {
    const glow = read('src/components/TurnGlow.tsx');
    const card = read('src/components/DraggableCard.tsx');
    const rules = read('src/utils/turnHighlight.ts');
    for (const source of [glow, card]) assert.match(source, /useReducedMotion\(\)/);
    assert.match(glow, /pointerEvents="none"/);
    for (const source of [glow, card, rules]) {
      assert.doesNotMatch(source, /commitGameState|setGameState|adService|supabase|playerProfileService/i);
      assert.doesNotMatch(source, /LayoutAnimation|setTimeout|setInterval/);
    }
    for (const [, body] of glow.matchAll(/useAnimatedStyle\(\(\) => \(\{([^}]*)\}/g)) assert.match(body, /^ opacity: [^,]*$/);
    // A dragged card must not be scaled by both the turn growth and the drag zoom
    assert.ok(card.includes('Math.max(growth.value, scale.value * tutorialPulse.value)'));
    assert.match(card, /event\.translationY < -48/);
  });
});
