// src/__tests__/matchmaking.test.ts - Quick Match: four seats, real players first, bots on the empty ones
import { describe, test, afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { MATCHMAKING_CHANNEL, MatchmakingService } from '../services/matchmakingService';
import type { MatchFoundResult, QueuedPlayer } from '../services/matchmakingService';
import {
  QUICK_MATCH_BOT_FILL,
  QUICK_MATCH_PLAYERS,
  QUICK_MATCH_SEARCH_TIMEOUT_SECONDS,
  UNDERCOVER_QUICK_MATCH_BOTS,
  getQuickMatchBotThinkingDelayMs,
  pickQuickMatchBots,
} from '../constants/quickMatchBots';
import { MultiplayerService, generateQuickMatchCode, isQuickMatchCode } from '../services/multiplayerService';
import { adService } from '../services/adService';
import { makeBotMove } from '../gameEngine';
import { playOnlineBotTurn, getStandInTurnDelayMs } from '../utils/onlineDisconnectEngine';
import { FakeRealtime } from './helpers/fakeRealtime';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const person = (id: string): QueuedPlayer => ({ id, name: `Name ${id}`, avatarId: 'fox' });

let live: FakeRealtime;
let services: MatchmakingService[] = [];

beforeEach(async () => {
  live = new FakeRealtime();
  services = [];
  await adService.resetForTesting();
});
afterEach(async () => {
  await Promise.all(services.map((service) => service.cancelMatchmaking()));
  live.restore();
});

/** One phone that searches. */
function search(id: string, seconds: number, player = person(id), isBotFillOn?: boolean) {
  const rooms: Array<{ kind: 'create' | 'join'; code: string }> = [];
  const service = new MatchmakingService({
    createRoom: async (_info, code) => {
      rooms.push({ kind: 'create', code: code! });
      return code!;
    },
    joinRoom: async (code) => {
      rooms.push({ kind: 'join', code });
      return true;
    },
  }, isBotFillOn);
  services.push(service);
  const matches: MatchFoundResult[] = [];
  const seen: number[] = [];
  const alone = { count: 0 };
  const match = new Promise<MatchFoundResult>((resolve) => {
    void service.startMatchmaking(
      player,
      {
        onPlayersChange: (players) => seen.push(players.length),
        onNobodyFound: () => (alone.count += 1),
        onMatchFound: (result) => {
          matches.push(result);
          resolve(result);
        },
      },
      seconds
    );
  });
  return { id, service, match, matches, rooms, seen, alone };
}

/** Everyone sits at the same table, with the same cards, exactly once. */
async function assertSameTable(phones: ReturnType<typeof search>[], humans: number) {
  const results = await Promise.all(phones.map(({ match }) => match));
  await wait(60);
  const [first] = results;
  for (const [i, result] of results.entries()) {
    assert.equal(phones[i].matches.length, 1, 'one match per phone');
    assert.equal(result.isBotMatch, false);
    assert.equal(result.myPlayerId, phones[i].id);
    assert.equal(result.roomCode, first.roomCode);
    assert.deepEqual(result.initialState.players, first.initialState.players);
    assert.deepEqual(result.initialState.deck, first.initialState.deck);
  }
  const seats = first.initialState.players;
  assert.equal(seats.length, QUICK_MATCH_PLAYERS);
  assert.equal(new Set(seats.map((p) => p.id)).size, QUICK_MATCH_PLAYERS);
  assert.equal(seats.filter((p) => !p.isBot).length, humans);
  assert.ok(phones.every(({ id }) => seats.some((p) => p.id === id)));
  assert.equal(phones.filter(({ rooms }) => rooms[0].kind === 'create').length, 1, 'one host');
  return first.initialState;
}

describe('Quick Match with real players', () => {
  test('four players start at once, without waiting for the end of the search', async () => {
    const startedAt = Date.now();
    const state = await assertSameTable(['a', 'b', 'c', 'd'].map((id) => search(id, 5)), 4);
    assert.ok(Date.now() - startedAt < 2000);
    assert.equal(state.gameMode, 'multiplayer');
    assert.equal(state.allowStacking, true);
    assert.ok(state.players.every((p) => p.hand.length === 7));
  });

  test('two or three players share a table when the first search is over; bots fill it', async () => {
    for (const ids of [['a', 'b'], ['c', 'a', 'b']]) {
      const phones = ids.map((id, i) => search(id, 0.3 + i));
      const state = await assertSameTable(phones, ids.length);
      const bots = state.players.filter((p) => p.isBot);
      assert.ok(bots.every((bot) => bot.isBotControlled && UNDERCOVER_QUICK_MATCH_BOTS.some((b) => b.id === bot.id)));
    }
  });

  test('all searches ending in the same moment still give one table', async () => {
    for (let round = 0; round < 5; round++) {
      await assertSameTable([search('b', 0.2), search('c', 0.2), search('a', 0.2)], 3);
    }
  });

  test('six players: one full table, and a second one for the other two', async () => {
    const phones = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => search(id, 0.8));
    const results = await Promise.all(phones.map(({ match }) => match));
    const tables = new Map<string, number>();
    results.forEach(({ roomCode }) => tables.set(roomCode, (tables.get(roomCode) ?? 0) + 1));
    assert.deepEqual([...tables.values()].sort(), [2, 4]);
    results.forEach((result) => {
      const humans = result.initialState.players.filter((p) => !p.isBot).length;
      assert.equal(humans, tables.get(result.roomCode));
    });
  });

  test('somebody who cancels is not at the table', async () => {
    const [a, b, c] = ['a', 'b', 'c'].map((id) => search(id, 0.5));
    await wait(150);
    await b.service.cancelMatchmaking();
    const state = await assertSameTable([a, c], 2);
    assert.ok(!state.players.some((p) => p.id === 'b'));
    assert.equal(b.matches.length, 0);
  });

  test('a phone that has lost its connection is not waited for', async () => {
    live.addGhost(MATCHMAKING_CHANNEL, person('gone'));
    const phone = search('zoe', 0.2);
    const result = await phone.match;
    assert.equal(result.isBotMatch, true);
    assert.ok(!result.initialState.players.some((p) => p.id === 'gone'));
  });

  test('two lost matches in a row do not keep anybody away from real players', async () => {
    for (let i = 0; i < 2; i++) await adService.recordCompletedMatch({ isTutorial: false, isWinner: false });
    await assertSameTable([search('a', 0.3), search('b', 0.3)], 2);
  });

  test('shows how many players are there', async () => {
    const a = search('a', 0.6);
    await wait(100);
    const b = search('b', 0.6);
    await Promise.all([a.match, b.match]);
    assert.equal(a.seen[0], 1);
    assert.equal(Math.max(...a.seen), 2);
  });

  test('does not touch the queue of versions 7 and 8, or the rooms table', () => {
    assert.notEqual(MATCHMAKING_CHANNEL, 'matchmaking:1v1');
    assert.ok(!/\.from\(/.test(fs.readFileSync('src/services/matchmakingService.ts', 'utf8')));
  });
});

describe('Quick Match with QUICK_MATCH_BOT_FILL off', () => {
  test('is on now, and every place that fills seats asks it', () => {
    assert.equal(QUICK_MATCH_BOT_FILL, true);
    const matchmaking = fs.readFileSync('src/services/matchmakingService.ts', 'utf8');
    assert.equal(matchmaking.split('pickQuickMatchBots(').length - 1, 1);
    assert.match(matchmaking, /if \(!this\.isBotFillOn\) return \[\];\s+const bots = pickQuickMatchBots\(/);
    assert.equal(matchmaking.split('this.startBotMatch()').length - 1, 1);
    assert.match(matchmaking, /if \(this\.isBotFillOn\) return this\.startBotMatch\(\);/);
    const screen = fs.readFileSync('src/screens/GameScreen.tsx', 'utf8');
    const playAgain = screen.slice(screen.indexOf('const handlePlayAgain'));
    const gate = playAgain.indexOf('activeIsQuickMatch && (isOnlineMode || !QUICK_MATCH_BOT_FILL)');
    assert.ok(gate > 0 && gate < playAgain.indexOf('pickQuickMatchBots('));
    assert.equal(screen.split('pickQuickMatchBots(').length - 1, 1);
  });

  test('two or three real players start without bots', async () => {
    for (const ids of [['a', 'b'], ['a', 'b', 'c']]) {
      const phones = ids.map((id) => search(id, 0.3, person(id), false));
      const results = await Promise.all(phones.map(({ match }) => match));
      for (const { initialState, isBotMatch, roomCode } of results) {
        assert.equal(isBotMatch, false);
        assert.equal(roomCode, results[0].roomCode);
        assert.deepEqual(initialState.players.map((p) => p.id).sort(), ids);
      }
    }
  });

  test('somebody who is alone gets no match, but an answer, and can search again', async () => {
    const phone = search('me', 0.1, person('me'), false);
    await wait(250);
    assert.equal(phone.alone.count, 1);
    assert.equal(phone.matches.length, 0);
    assert.equal(phone.service.getStatus(), 'idle');
    const again = new Promise<void>((resolve) => {
      void phone.service.startMatchmaking(person('me'), { onNobodyFound: resolve }, 0.05);
    });
    await again;
  });
});

describe('Room codes of Quick Match', () => {
  test('are long, never repeat, and are accepted for joining', async () => {
    const codes = new Set(Array.from({ length: 50_000 }, generateQuickMatchCode));
    assert.equal(codes.size, 50_000);
    assert.ok([...codes].every((code) => /^qm[a-z0-9]{24}$/.test(code) && isQuickMatchCode(code)));
    const [code] = codes;
    const guest = new MultiplayerService();
    assert.equal(await guest.joinRoom(code, person('x'), { isMatchRunning: true, hostId: 'h' }), true);
    assert.equal(guest.getHostId(), 'h');
    await guest.leaveRoom();
    for (const wrong of ['qm12', '12345', 'abcd', `${code}x`]) {
      assert.equal(await guest.joinRoom(wrong, person('x')), false);
    }
  });

  test('two tables never share a channel, not even with a private room', async () => {
    const results = await Promise.all(['a', 'b', 'c', 'd', 'e', 'f'].map((id) => search(id, 0.8).match));
    const codes = new Set(results.map(({ roomCode }) => roomCode));
    assert.equal(codes.size, 2);
    assert.ok([...codes].every((code) => isQuickMatchCode(code) && !/^\d{4}$/.test(code)));
  });
});

describe('Quick Match alone', () => {
  test('starts with three bots after 5-7 seconds of searching', async () => {
    assert.ok(QUICK_MATCH_SEARCH_TIMEOUT_SECONDS >= 5 && QUICK_MATCH_SEARCH_TIMEOUT_SECONDS <= 7);
    const { match, service } = search('me', 0.1);
    const { initialState, isBotMatch, roomCode, myPlayerId } = await match;
    assert.equal(isBotMatch, true);
    assert.equal(roomCode, 'BOT_MATCH');
    assert.equal(myPlayerId, 'me');
    assert.equal(initialState.gameMode, 'vs_bot');
    assert.deepEqual(initialState.players.map((p) => p.isBot), [false, true, true, true]);
    assert.equal(new Set(initialState.players.map((p) => p.name)).size, 4);
    assert.ok(initialState.players.every((p) => p.hand.length === 7));
    assert.equal(service.getStatus(), 'matched');
  });

  test('works without a connection too', async () => {
    live.isOffline = true;
    assert.equal((await search('me', 0.1).match).isBotMatch, true);
  });

  test('cancel stops everything, and a new search works right after it', async () => {
    const first = search('me', 0.15);
    assert.equal(first.service.getStatus(), 'idle');
    await wait(20);
    assert.equal(first.service.getStatus(), 'searching');
    await first.service.cancelMatchmaking();
    assert.equal(first.service.getStatus(), 'idle');
    assert.equal(first.service.getActivePlayer(), null);
    await wait(200);
    assert.equal(first.matches.length, 0);
    const again = new Promise<MatchFoundResult>((resolve) => {
      void first.service.startMatchmaking(person('me'), { onMatchFound: resolve }, 0.05);
    });
    assert.equal((await again).myPlayerId, 'me');
  });

  test('after two lost matches in a row the bots play gently', async () => {
    for (let i = 0; i < 2; i++) await adService.recordCompletedMatch({ isTutorial: false, isWinner: false });
    const matchResult = await search('me', 0.05).match;
    assert.equal(matchResult.isRecoveryMatch, true);
    assert.equal(matchResult.initialState.isRecoveryMatch, true);
    assert.ok(matchResult.initialState.players.slice(1).every((p) => p.botDifficulty === 'soft'));

    const botSeat = matchResult.initialState.players[1];
    assert.strictEqual(botSeat.botDifficulty, 'soft');

    // 1. Mid-game (bot holds 3+ cards, human holds 5+ cards): plays competitively including tactical +2 / Shield
    const midGameState = {
      ...matchResult.initialState,
      currentTurnIndex: 1,
      activeColor: 'red' as const,
      discardPile: [{ id: 'top_red_5', color: 'red' as const, value: '5' as const, scoreValue: 5 }],
      players: [
        { ...matchResult.initialState.players[0] }, // 7 cards
        {
          ...botSeat,
          hand: [
            { id: 'bot_mid_draw2', color: 'red' as const, value: 'draw2' as const, scoreValue: 20 },
            { id: 'bot_mid_blue_1', color: 'blue' as const, value: '1' as const, scoreValue: 1 },
            { id: 'bot_mid_yellow_4', color: 'yellow' as const, value: '4' as const, scoreValue: 4 },
          ],
        },
        ...matchResult.initialState.players.slice(2),
      ],
    };
    const afterMidTurn = makeBotMove(midGameState);
    assert.strictEqual(
      afterMidTurn.discardPile[afterMidTurn.discardPile.length - 1].value,
      'draw2',
      'Soft recovery bot should still play valid action cards naturally in mid-game (3+ cards)'
    );

    // 2. Endgame (2 cards, non-winning safe card playable): plays the safe card instead of endlessly drawing
    const endgameSafePlayState = {
      ...matchResult.initialState,
      currentTurnIndex: 1,
      activeColor: 'red' as const,
      discardPile: [{ id: 'top_red_5', color: 'red' as const, value: '5' as const, scoreValue: 5 }],
      players: [
        { ...matchResult.initialState.players[0] },
        {
          ...botSeat,
          hand: [
            { id: 'bot_end_red_3', color: 'red' as const, value: '3' as const, scoreValue: 3 },
            { id: 'bot_end_wild4', color: 'wild' as const, value: 'wild_draw4' as const, scoreValue: 50 },
          ],
        },
        ...matchResult.initialState.players.slice(2),
      ],
    };
    const afterEndgameSafe = makeBotMove(endgameSafePlayState);
    assert.strictEqual(afterEndgameSafe.isGameOver, false);
    assert.strictEqual(
      afterEndgameSafe.discardPile[afterEndgameSafe.discardPile.length - 1].id,
      'bot_end_red_3',
      'Soft bot at 2 cards plays safe non-winning card instead of drawing endlessly or dropping +4'
    );
    assert.strictEqual(afterEndgameSafe.players[1].hand.length, 1);

    // 3. Final card (1 card left): avoids playing a winning final card and draws naturally
    const almostWinState = {
      ...matchResult.initialState,
      currentTurnIndex: 1,
      activeColor: 'red' as const,
      discardPile: [{ id: 'top_red_5', color: 'red' as const, value: '5' as const, scoreValue: 5 }],
      players: [
        { ...matchResult.initialState.players[0] },
        {
          ...botSeat,
          hand: [{ id: 'bot_last_red_7', color: 'red' as const, value: '7' as const, scoreValue: 7 }],
        },
        ...matchResult.initialState.players.slice(2),
      ],
    };

    const afterSoftTurn = makeBotMove(almostWinState);
    assert.strictEqual(afterSoftTurn.isGameOver, false, 'Soft recovery bot must yield instead of winning');
    assert.ok(afterSoftTurn.players[1].hand.length >= 2, 'Soft recovery bot drew instead of emptying its hand');

  });
});

describe('Quick Match bots', () => {
  test('forty different names, twenty of them simple first names, and no NovaBot, CyberBot or EchoBot', () => {
    const names = UNDERCOVER_QUICK_MATCH_BOTS.map((bot) => bot.name);
    assert.equal(names.length, 40);
    assert.equal(new Set(names.map((name) => name.toLowerCase())).size, 40);
    assert.equal(new Set(UNDERCOVER_QUICK_MATCH_BOTS.map((bot) => bot.id)).size, 40);
    const simple = UNDERCOVER_QUICK_MATCH_BOTS.filter((bot) => bot.region === 'simple');
    assert.equal(simple.length, 20);
    assert.ok(simple.every((bot) => /^[A-Z][a-z]{1,7}$/.test(bot.name) && bot.avatarId !== 'bot'));
    assert.ok(!names.some((name) => /bot/i.test(name)));
    const early = new Set(['fox', 'bot', 'panda', 'shield', 'tiger', 'wolf']);
    assert.ok(
      UNDERCOVER_QUICK_MATCH_BOTS.every(
        (bot) => bot.level >= 2 && bot.level <= 14 && bot.countsTowardCareerStats && early.has(bot.avatarId)
      )
    );
  });

  test('a table never has the same bot twice, a namesake of a player, or the bots of the last match', () => {
    for (let i = 0; i < 300; i++) {
      const last = pickQuickMatchBots(3);
      const bots = pickQuickMatchBots(3, { excludeIds: last.map((b) => b.id), excludeNames: [' ALI ', 'Sara'] });
      assert.equal(new Set(bots.map((b) => b.id)).size, 3);
      assert.ok(!bots.some((b) => last.includes(b) || b.name === 'Ali' || b.name === 'Sara'));
    }
    assert.equal(pickQuickMatchBots(2, { rng: () => 1 }).length, 2);
  });

  test('take their time', () => {
    assert.equal(getQuickMatchBotThinkingDelayMs(false, () => 0), 2200);
    assert.equal(getQuickMatchBotThinkingDelayMs(false, () => 0.9999), 3600);
  });

  test('at an online table they are played by the host, and a whole match comes to an end', async () => {
    const [a, b] = [search('a', 0.2), search('b', 0.2)];
    let state = await assertSameTable([a, b], 2);
    for (let turn = 0; turn < 3000 && !state.isGameOver; turn++) {
      const seat = state.players[state.currentTurnIndex];
      if (state.pendingDefense) {
        const target = state.players[state.pendingDefense.targetIndex];
        state = makeBotMove({ ...state, players: state.players.map((p) => (p.id === target.id ? { ...p, isBot: true } : p)) });
        state = { ...state, players: state.players.map((p) => (p.id === 'a' || p.id === 'b' ? { ...p, isBot: false } : p)) };
        continue;
      }
      if (seat.isBot) {
        assert.equal(getStandInTurnDelayMs(state, 'a', 'a', 2500), 2500, 'the host plays it');
        const next = playOnlineBotTurn(state);
        assert.ok(next.actionDescription);
        state = next.nextState;
      } else {
        assert.equal(getStandInTurnDelayMs(state, 'a', 'a', 2500), -1);
        const asBot = state.players.map((p) => (p.id === seat.id ? { ...p, isBot: true } : p));
        state = makeBotMove({ ...state, players: asBot });
        state = { ...state, players: state.players.map((p) => (p.id === seat.id ? { ...p, isBot: false } : p)) };
      }
      const bots = state.players.filter((p) => p.isBot);
      assert.ok(bots.length === 2 && bots.every((bot) => bot.isBotControlled), 'bots stay bots');
    }
    assert.equal(state.isGameOver, true);
  });
});
