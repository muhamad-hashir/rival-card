// src/__tests__/pairAutoRival.test.ts - RIVAL! is declared automatically when a pair play leaves exactly 1 card
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { catchRival, createGame, declareRival, playCard, playPairCards, playerDrawCard } from '../gameEngine';
import { compactGameStateForBroadcast } from '../services/multiplayerService';
import { getPairAutoRivalPlayerId } from '../utils/pairRivalCue';
import type { Card, GameMode, GameState } from '../types';

const card = (id: string, color: Card['color'], value: Card['value']): Card => ({
  id,
  color,
  value,
  scoreValue: 0,
});

const LEFT = card('left', 'green', '2');
const RED_PAIR = [card('a', 'red', '7'), card('b', 'red', '7')];

function makeGame(
  hand: Card[],
  { rivalHand, mode = 'vs_bot', actorIsBot = false }: { rivalHand?: Card[]; mode?: GameMode; actorIsBot?: boolean } = {}
): GameState {
  const state = createGame(
    [
      { id: 'p1', name: 'P1', isBot: actorIsBot },
      { id: 'p2', name: 'P2', isBot: false },
      { id: 'p3', name: 'P3', isBot: false },
    ],
    mode
  );
  const filler = (owner: string) =>
    ['1', '3', '4', '5'].map((value) => card(`${owner}-${value}`, 'yellow', value as Card['value']));
  return {
    ...state,
    currentTurnIndex: 0,
    direction: 1,
    activeColor: 'red',
    pendingDrawCount: 0,
    pendingDefense: null,
    discardPile: [card('top', 'red', '1')],
    players: [
      { ...state.players[0], hand, hasDeclaredRival: false },
      { ...state.players[1], hand: rivalHand ?? filler('p2'), hasDeclaredRival: false },
      { ...state.players[2], hand: filler('p3'), hasDeclaredRival: false },
    ],
  };
}

describe('Pair play auto-declares RIVAL!', () => {
  const pairs: [string, Card[]][] = [
    ['number', RED_PAIR],
    ['skip', [card('a', 'red', 'skip'), card('b', 'red', 'skip')]],
    ['reverse', [card('a', 'red', 'reverse'), card('b', 'red', 'reverse')]],
    ['+2', [card('a', 'red', 'draw2'), card('b', 'red', 'draw2')]],
    ['wild', [card('a', 'wild', 'wild'), card('b', 'wild', 'wild')]],
    ['+4', [card('a', 'wild', 'wild_draw4'), card('b', 'wild', 'wild_draw4')]],
    ['mute', [card('a', 'wild', 'mute'), card('b', 'wild', 'mute')]],
  ];

  for (const [name, pair] of pairs) {
    test(`${name} pair from 3 cards to 1 cannot be caught`, () => {
      const after = playPairCards(makeGame([...pair, LEFT]), 'p1', 'a', 'b', { chosenColor: 'blue' });
      assert.equal(after.players[0].hand.length, 1);
      assert.equal(after.players[0].hasDeclaredRival, true);
      assert.equal(catchRival(after, 'p2', 'p1').players[0].hand.length, 1);
    });
  }

  test('applies to bots and through playCard with a pairCardId', () => {
    const bot = playPairCards(makeGame([...RED_PAIR, LEFT], { actorIsBot: true }), 'p1', 'a', 'b');
    assert.equal(bot.players[0].hasDeclaredRival, true);
    const viaPlayCard = playCard(makeGame([...RED_PAIR, LEFT]), 'p1', 'a', { pairCardId: 'b' });
    assert.equal(viaPlayCard.players[0].hasDeclaredRival, true);
  });

  test('a single card from 2 to 1 is still catchable for +2', () => {
    const after = playCard(makeGame([RED_PAIR[0], LEFT]), 'p1', 'a');
    assert.equal(after.players[0].hand.length, 1);
    assert.equal(after.players[0].hasDeclaredRival, false);
    assert.equal(catchRival(after, 'p2', 'p1').players[0].hand.length, 3);
  });

  test('a pair from 4 to 2 declares nothing and a pair from 2 to 0 still wins', () => {
    const toTwo = playPairCards(makeGame([...RED_PAIR, LEFT, card('left2', 'blue', '9')]), 'p1', 'a', 'b');
    assert.equal(toTwo.players[0].hand.length, 2);
    assert.equal(toTwo.players[0].hasDeclaredRival, false);
    const win = playPairCards(makeGame([...RED_PAIR]), 'p1', 'a', 'b');
    assert.equal(win.isGameOver, true);
    assert.equal(win.winner?.id, 'p1');
  });

  test('drawing afterwards clears the declaration, so the next drop to 1 card is catchable', () => {
    const after = playPairCards(makeGame([...RED_PAIR, LEFT]), 'p1', 'a', 'b');
    const drawn = playerDrawCard({ ...after, currentTurnIndex: 0 }, 'p1');
    assert.equal(drawn.players[0].hand.length, 2);
    assert.equal(drawn.players[0].hasDeclaredRival, false);
  });

  test('a Rival Swap pair keeps its own rule: only whoever ends on 1 card is declared', () => {
    const swapPair = [card('a', 'wild', 'rival_swap'), card('b', 'wild', 'rival_swap')];
    const rivalHand = [card('r1', 'blue', '1'), card('r2', 'blue', '3')];
    const after = playPairCards(makeGame([...swapPair, LEFT], { rivalHand }), 'p1', 'a', 'b', {
      chosenColor: 'blue',
    });
    assert.equal(after.players[0].hand.length, 2);
    assert.equal(after.players[0].hasDeclaredRival, false);
    assert.deepEqual(after.players[1].hand.map((c) => c.id), ['left']);
    assert.equal(after.players[1].hasDeclaredRival, true);

    const waitingForColor = playPairCards(makeGame([...swapPair, LEFT], { rivalHand }), 'p1', 'a', 'b');
    assert.equal(waitingForColor.pendingColorChoice, true);
    assert.equal(waitingForColor.players[0].hasDeclaredRival, false);
  });

  test('the declaration survives online state sync and never counts as a pressed RIVAL! call', () => {
    const after = playPairCards(makeGame([...RED_PAIR, LEFT], { mode: 'multiplayer' }), 'p1', 'a', 'b');
    const received = JSON.parse(JSON.stringify(compactGameStateForBroadcast(after))) as GameState;
    assert.equal(received.players[0].hasDeclaredRival, true);
    assert.equal(catchRival(received, 'p2', 'p1').players[0].hand.length, 1);
    assert.equal(received.lastRivalCalledBy, undefined);
  });
});

describe('Pair auto-RIVAL visual cue', () => {
  const swapPair = [card('a', 'wild', 'rival_swap'), card('b', 'wild', 'rival_swap')];

  test('shows for a pair that leaves 1 card, including after online sync', () => {
    const before = makeGame([...RED_PAIR, LEFT], { mode: 'multiplayer' });
    const after = playPairCards(before, 'p1', 'a', 'b');
    assert.equal(getPairAutoRivalPlayerId(before, after), 'p1');
    const received = JSON.parse(JSON.stringify(compactGameStateForBroadcast(after))) as GameState;
    assert.equal(getPairAutoRivalPlayerId(before, received), 'p1');
    assert.equal(getPairAutoRivalPlayerId(after, after), null, 'must not repeat');
  });

  test('never shows for a Rival Swap pair, whatever the opponent was holding', () => {
    const rivalHands = [
      [card('r1', 'blue', '1')],
      [card('r1', 'blue', '1'), card('r2', 'blue', '3')],
      [card('r1', 'blue', '1'), card('r2', 'blue', '3'), card('r3', 'blue', '4')],
    ];
    for (const rivalHand of rivalHands) {
      const before = makeGame([...swapPair, LEFT], { rivalHand });
      const after = playPairCards(before, 'p1', 'a', 'b', { chosenColor: 'blue' });
      assert.equal(after.players[0].hand.length, rivalHand.length);
      assert.equal(getPairAutoRivalPlayerId(before, after), null);
      const waitingForColor = playPairCards(before, 'p1', 'a', 'b');
      assert.equal(getPairAutoRivalPlayerId(before, waitingForColor), null);
    }
  });

  test('does not show for single cards, winning pairs, or a RIVAL! that was really called', () => {
    const single = makeGame([RED_PAIR[0], LEFT]);
    assert.equal(getPairAutoRivalPlayerId(single, playCard(single, 'p1', 'a')), null);
    const winning = makeGame([...RED_PAIR]);
    assert.equal(getPairAutoRivalPlayerId(winning, playPairCards(winning, 'p1', 'a', 'b')), null);
    const bot = makeGame([...RED_PAIR, LEFT], { actorIsBot: true });
    const called = playPairCards(declareRival(bot, 'p1'), 'p1', 'a', 'b');
    assert.equal(getPairAutoRivalPlayerId(bot, called), null);
  });

  test('GameScreen only shows a banner: no commit, sound, haptic, broadcast or stat', () => {
    const screen = fs.readFileSync(path.resolve(process.cwd(), 'src/screens/GameScreen.tsx'), 'utf8');
    const start = screen.indexOf('const prevPairCueStateRef');
    const effect = screen.slice(start, screen.indexOf('// Record match result', start));
    assert.ok(start > 0);
    assert.ok(effect.includes("showQuickBanner('RIVAL!', 1800)"));
    assert.ok(!/commitGameState|setGameState|Service|localRivalCalls|setTimeout|await/.test(effect));
  });
});
