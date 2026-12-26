// src/__tests__/onlineRooms.test.ts - Private rooms with several phones: joining, moves, lost connections, rejoining
import { afterEach, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { MultiplayerService, toLocalClock } from '../services/multiplayerService';
import type { MultiplayerCallbacks } from '../services/multiplayerService';
import { createGame } from '../gameEngine';
import type { GameState } from '../types';
import {
  activateBotTakeover,
  reclaimHumanControl,
  STAND_IN_STEP_MS,
  getStandInRank,
} from '../utils/onlineDisconnectEngine';
import { FakeRealtime } from './helpers/fakeRealtime';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const info = (id: string) => ({ id, name: `Name ${id}`, avatarId: 'fox' });
const deal = (ids: string[]) => createGame(ids.map((id) => ({ ...info(id), isBot: false })), 'multiplayer');

let live: FakeRealtime;
let phones: Phone[] = [];

/** One phone: the room service, and what its screen shows. */
class Phone {
  service = new MultiplayerService();
  table: GameState | null = null;
  errors: string[] = [];
  left: string[] = [];
  constructor(readonly id: string) {
    phones.push(this);
    this.listen({
      onError: (message) => this.errors.push(message),
      onGameStarted: (state) => (this.table = state),
      onGameStateUpdate: (state) => (this.table = state),
      onStateSnapshotReceived: (state) => (this.table = state),
      onStateSnapshotRequested: (who) => this.table && void this.service.broadcastStateSnapshot(this.table, who),
      onPlayerLeft: (who) => this.left.push(who),
    });
  }
  listen(callbacks: MultiplayerCallbacks) {
    this.service.setCallbacks(callbacks);
  }
  async play(turnCount: number, extra: Partial<GameState> = {}) {
    this.table = { ...this.table!, turnCount, ...extra };
    await this.service.broadcastGameState(this.table, 'move');
  }
  get seats() {
    return this.service.getRoomPlayers().map((p) => p.id);
  }
}

async function openRoom(ids: string[]) {
  const [host, ...guests] = ids.map((id) => new Phone(id));
  await host.service.createRoom(info(host.id), '1234');
  await wait(15);
  for (const guest of guests) {
    assert.equal(await guest.service.joinRoom('1234', info(guest.id)), true);
    await wait(25);
  }
  return [host, ...guests];
}

async function startMatch(ids: string[]) {
  const all = await openRoom(ids);
  all[0].table = deal(ids);
  assert.equal(await all[0].service.startGame(all[0].table), true);
  await wait(20);
  return all;
}

beforeEach(() => {
  live = new FakeRealtime();
  phones = [];
});
afterEach(async () => {
  await Promise.all(phones.map(({ service }) => service.leaveRoom()));
  live.restore();
});

describe('Private room', () => {
  test('four friends see the same list and get the same cards; a fifth is told that the room is full', async () => {
    const all = await openRoom(['h', 'b', 'c', 'd']);
    all.forEach((phone) => assert.deepEqual(phone.seats, ['h', 'b', 'c', 'd']));
    const fifth = new Phone('e');
    await fifth.service.joinRoom('1234', info('e'));
    await wait(40);
    assert.match(fifth.errors[0], /full/);
    assert.deepEqual(all[0].seats, ['h', 'b', 'c', 'd']);

    all[0].table = deal(['h', 'b', 'c', 'd']);
    await all[0].service.startGame(all[0].table);
    await wait(20);
    all.slice(1).forEach((phone) => assert.deepEqual(phone.table!.players, all[0].table!.players));
  });

  test('a wrong code says so, instead of waiting for ever', async () => {
    const guest = new Phone('b');
    await guest.service.joinRoom('9999', info('b'));
    await wait(6300);
    assert.match(guest.errors[0], /Room not found/);
    assert.equal(guest.service.getRoomCode(), null);
  });

  test('a guest waits for a host who is in another app, and joins when the host is back', async () => {
    live.addGhost('rival_room_1234', { id: 'h' });
    const guest = new Phone('b');
    await guest.service.joinRoom('1234', info('b'));
    await wait(6500);
    assert.deepEqual(guest.errors, []);
    const host = new Phone('h');
    await host.service.createRoom(info('h'), '1234');
    await wait(2100);
    assert.deepEqual(host.seats, ['h', 'b']);
    assert.deepEqual(guest.seats, ['h', 'b']);
  });

  test('a guest whose app was closed gives the seat free; one who is back keeps it', async () => {
    const [host, b, c] = await openRoom(['h', 'b', 'c']);
    host.service.removeAbsentPlayer('b');
    assert.deepEqual(host.seats, ['h', 'b', 'c'], 'still online');
    const channel = (b.service as any).channel;
    live.channels = live.channels.filter((x) => x !== channel);
    channel.leave();
    await wait(20);
    c.service.removeAbsentPlayer('b');
    assert.deepEqual(c.seats, ['h', 'b', 'c'], 'only the host decides');
    host.service.removeAbsentPlayer('b');
    await wait(20);
    assert.deepEqual(host.seats, ['h', 'c']);
    assert.deepEqual(c.seats, ['h', 'c']);
  });

  test('a match does not start without a connection', async () => {
    live.isOffline = true;
    const host = new Phone('h');
    await host.service.createRoom(info('h'), '1234');
    assert.equal(await host.service.startGame(deal(['h', 'b'])), false);
  });
});

describe('Moves of an online match', () => {
  test('two moves at the same moment end with the same table on all phones', async () => {
    const all = await startMatch(['h', 'b', 'c', 'd']);
    for (let round = 1; round <= 20; round++) {
      const [x, y] = [all[round % 4], all[(round + 1) % 4]];
      await Promise.all([x.play(round * 10), y.play(round * 10 + 1)]);
      await wait(15);
      const turns = all.map((phone) => phone.table!.turnCount);
      assert.equal(new Set(turns).size, 1, `round ${round}: ${turns}`);
      const winner = x.id > y.id ? round * 10 : round * 10 + 1;
      assert.equal(turns[0], winner);
    }
  });

  test('a phone that missed moves is brought up to date, and its old move changes nothing', async () => {
    const [h, b, c] = await startMatch(['h', 'b', 'c']);
    const channel = (c.service as any).channel;
    channel.isOpen = false; // its connection hangs for a moment
    await h.play(1);
    await b.play(2);
    await wait(15);
    await h.play(3);
    await wait(15);
    channel.isOpen = true;
    await c.play(1);
    await wait(40);
    assert.deepEqual([h, b, c].map((phone) => phone.table!.turnCount), [3, 3, 3]);
  });

  test('a move made without connection is sent when the connection is back', async () => {
    const [h, b] = await startMatch(['h', 'b']);
    (b.service as any).channel.close('CHANNEL_ERROR');
    assert.equal(b.service.getConnectionStatus(), 'error');
    await b.play(7);
    await wait(10);
    assert.equal(h.table!.turnCount, 1);
    await wait(1300);
    assert.equal(b.service.getConnectionStatus(), 'connected');
    assert.equal(h.table!.turnCount, 7);
    assert.equal(b.table!.turnCount, 7);
  });

  test('a new connection does not end because the old one closes', async () => {
    const [, b] = await startMatch(['h', 'b']);
    await b.service.reconnect();
    await wait(30);
    assert.equal(b.service.getConnectionStatus(), 'connected');
    assert.equal(b.service.getIsReconnecting(), false);
    await wait(1200);
    assert.equal(live.channels.filter((x) => x.key === 'b').length, 1);
  });

  test('rejoining after the app was closed brings the running match back', async () => {
    const [h, b, c] = await startMatch(['h', 'b', 'c']);
    await h.play(5);
    await wait(15);
    const channel = (b.service as any).channel;
    live.channels = live.channels.filter((x) => x !== channel);
    channel.leave();
    const again = new Phone('b');
    await again.service.joinRoom('1234', info('b'), { isMatchRunning: true });
    await wait(40);
    assert.equal(again.table!.turnCount, 5);
    await again.play(6);
    await wait(15);
    assert.deepEqual([h, c].map((phone) => phone.table!.turnCount), [6, 6], 'and its moves count');
  });

  test('moves of versions 7 and 8, which have no number, still count', async () => {
    const [h, b] = await startMatch(['h', 'b']);
    await h.play(3);
    await wait(15);
    const old = { state: { ...h.table!, turnCount: 4 }, senderId: 'b', actionDescription: 'move' };
    await (b.service as any).channel.send({ type: 'broadcast', event: 'game_state_action', payload: old });
    await wait(15);
    assert.equal(h.table!.turnCount, 4);
  });

  test('a closed match screen gets no more messages, the lobby does', async () => {
    const [h, b] = await startMatch(['h', 'b']);
    b.service.clearMatchCallbacks();
    await h.play(9);
    await h.service.leaveRoom();
    await wait(20);
    assert.equal(b.table!.turnCount, 1);
    assert.deepEqual(b.left, []);
    assert.deepEqual(b.seats, ['b']);
  });
});

describe('Phones with a wrong clock', () => {
  const now = 1_000_000;
  const state = {
    ...deal(['a', 'b']),
    matchStartedAt: now - 60_000,
    pendingDefense: { expiresAt: now + 3000 } as any,
  };
  test('see the same match time and have the full time for a Shield', () => {
    const late = toLocalClock(state, now, null, now + 90_000);
    assert.equal(late.matchStartedAt, now + 30_000);
    assert.equal(late.pendingDefense!.expiresAt, now + 93_000);
  });
  test('the start of a match does not move with every message', () => {
    assert.equal(toLocalClock(state, now, now + 29_900, now + 90_000).matchStartedAt, now + 29_900);
  });
  test('nothing changes for normal clocks, a slow line, or an older version', () => {
    assert.equal(toLocalClock(state, now, null, now + 1500), state);
    assert.equal(toLocalClock(state, undefined, null, now + 90_000), state);
  });
});

describe('A player who misses a turn', () => {
  const table = { ...deal(['h', 'b', 'c', 'd']), currentTurnIndex: 1 };
  const away = (state: GameState, ...ids: string[]) => ids.reduce(activateBotTakeover, state);

  test('everybody stands in line for the bots: the host first, players who are away last', () => {
    const line = (state: GameState, absent?: string) =>
      ['h', 'b', 'c', 'd'].map((id) => getStandInRank(state, id, 'c', absent));
    assert.deepEqual(line(table), [1, 2, 0, 3]);
    assert.deepEqual(line(away(table, 'c')), [0, 1, 3, 2]);
    assert.deepEqual(line(away(table, 'h', 'b', 'c', 'd')), [1, 2, 0, 3], 'also when everybody looks away');
    assert.deepEqual(line(table, 'c'), [0, 1, -1, 2], 'nobody stands in for their own seat');
    assert.equal(getStandInRank(table, 'stranger', 'c'), -1);
    assert.ok(STAND_IN_STEP_MS <= 2000);
  });

  test('does not take the next player down too, and gets the seat back with one tap', () => {
    const screen = fs.readFileSync('src/screens/GameScreen.tsx', 'utf8');
    const watch = screen.slice(screen.indexOf('// Watch for Turn Timeout trigger'));
    assert.ok(watch.indexOf('isTurnTimeOldRef.current ||') < watch.indexOf('handleTimeoutFallback();'));
    assert.match(screen, /takeSeatBack\(\);\s+throwables\.store\.handleTouch\(\);\s+return false;/);
    assert.equal(reclaimHumanControl(away(table, 'b'), 'b').players[1].isBotControlled, false);
  });
});

describe('Online screens', () => {
  const read = (file: string) => fs.readFileSync(file, 'utf8');
  test('Quick Match shows four seats and has no info button any more', () => {
    const lobby = read('src/components/MultiplayerLobbyModal.tsx');
    assert.ok(lobby.includes('4 PLAYERS') && lobby.includes('foundPlayers'));
    assert.ok(!/quick-match-info|1v1|1V1/.test(lobby));
  });
  test('seats filled by bots carry no badge; seats of players who left do', () => {
    const screen = read('src/screens/GameScreen.tsx');
    assert.equal(screen.split('{opp.isBotControlled && !opp.isBot && (').length - 1, 2);
  });
  test('an attack on somebody who left is always settled', () => {
    assert.ok(read('src/screens/GameScreen.tsx').includes('isTutorial || !defenseTarget.isBot'));
  });
});
