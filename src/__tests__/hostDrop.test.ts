// src/__tests__/hostDrop.test.ts - Somebody loses the internet in the middle of an online match, and comes back
import { afterEach, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { MultiplayerService } from '../services/multiplayerService';
import { getQuickMatchBotThinkingDelayMs } from '../constants/quickMatchBots';
import { createGame, playerDrawCard, playerPassTurn } from '../gameEngine';
import {
  STAND_IN_STEP_MS,
  activateBotTakeover,
  executeSafeBotFallbackTurn,
  getStandInRank,
  getStandInTurnDelayMs,
  handleOnlineTurnTimeout,
  playOnlineBotTurn,
  reclaimHumanControl,
  resetMissedTurnsOnManualMove,
} from '../utils/onlineDisconnectEngine';
import type { Card, GameState } from '../types';
import { FakeRealtime } from './helpers/fakeRealtime';

/** The clock of these matches: 25 seconds of a real match are one second here. */
const SPEED = 25;
const TURN_MS = 15_000;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const waitGame = (seconds: number) => wait((seconds * 1000) / SPEED);
const CODE = '1234';
const TOPIC = `rival_room_${CODE}`;

let live: FakeRealtime;
let phones: Phone[] = [];

/** Number cards only, and many of them, so a match does not end or stop for a Shield. */
function deal(humans: string[], bots: string[] = []): GameState {
  const state = createGame(
    [
      ...humans.map((id) => ({ id, name: id, isBot: false })),
      ...bots.map((id) => ({ id, name: id, isBot: true })),
    ],
    'multiplayer'
  );
  let count = 0;
  const cards = (n: number): Card[] =>
    Array.from({ length: n }, () => {
      count += 1;
      const value = String(count % 10);
      return { id: `c${count}`, color: ['red', 'blue', 'green', 'yellow'][count % 4], value, scoreValue: 1 } as Card;
    });
  return {
    ...state,
    currentTurnIndex: 0,
    direction: 1,
    pendingDrawCount: 0,
    pendingColorChoice: false,
    deck: cards(400),
    discardPile: cards(1),
    activeColor: 'blue',
    players: state.players.map((p) => ({ ...p, hand: cards(40), ...(p.isBot ? { isBotControlled: true } : {}) })),
  };
}

/** One phone, with the rules of GameScreen: who plays when, and what a message changes. */
class Phone {
  service = new MultiplayerService();
  table: GameState | null = null;
  isPaused = false;
  /** Every table this phone has shown, with the time in seconds of the match. */
  shown: Array<{ at: number; turn: number; seat: string }> = [];
  timer: ReturnType<typeof setTimeout> | null = null;

  constructor(readonly id: string, readonly isPlaying = true) {
    phones.push(this);
    Object.assign(this.service, { receiptWaitMs: 4000 / SPEED, answerWaitMs: 3000 / SPEED, seatKeepMs: 3000 / SPEED });
    this.service.setCallbacks({
      onGameStarted: (state) => this.show(state),
      onGameStateUpdate: (state) => this.show(state),
      onStateSnapshotReceived: (state) => {
        this.show(reclaimHumanControl(state, id));
        void this.service.broadcastReclaimControl(id);
      },
      onStateSnapshotRequested: (who) => this.table && void this.service.broadcastStateSnapshot(this.table, who),
      onReconnecting: () => this.pause(true),
      onReconnected: () => {
        this.pause(false);
        if (this.table) this.show(reclaimHumanControl(this.table, id));
        void this.service.broadcastReclaimControl(id);
      },
      onPeerDisconnected: (who) => this.table && this.show(activateBotTakeover(this.table, who)),
      onPeerReconnected: (who) => this.table && this.show(reclaimHumanControl(this.table, who)),
      onControlReclaimed: (who) => this.table && this.show(reclaimHumanControl(this.table, who)),
    });
  }

  pause(isPaused: boolean) {
    this.isPaused = isPaused;
    this.plan();
  }

  show(state: GameState) {
    this.table = state;
    const last = this.shown[this.shown.length - 1];
    const seat = state.players[state.currentTurnIndex].id;
    if (!last || last.turn !== state.turnCount || last.seat !== seat) {
      this.shown.push({ at: (Date.now() * SPEED) / 1000, turn: state.turnCount, seat });
    }
    this.plan();
  }

  commit(state: GameState) {
    this.show(state);
    void this.service.broadcastGameState(state, 'move');
  }

  isAway(id: string) {
    return Boolean(this.table!.players.find((p) => p.id === id)!.isBotControlled);
  }

  private at(ms: number, play: () => void, isForOthers = true) {
    this.timer = setTimeout(() => {
      if (isForOthers && this.service.hasUnconfirmedMove()) this.at(250, play);
      else play();
    }, ms / SPEED);
  }

  private plan() {
    if (this.timer) clearTimeout(this.timer);
    const state = this.table;
    if (!state || state.isGameOver || this.isPaused) return;
    const seat = state.players[state.currentTurnIndex];
    const hostId = this.service.getHostId();
    const standInMs = getStandInTurnDelayMs(state, this.id, hostId, getQuickMatchBotThinkingDelayMs());
    if (standInMs >= 0) {
      this.at(standInMs, () => {
        const { nextState } = seat.isBot ? playOnlineBotTurn(state) : executeSafeBotFallbackTurn(state, seat.id);
        this.commit({
          ...nextState,
          players: nextState.players.map((p) => (p.id === seat.id ? { ...p, isBotControlled: true } : p)),
        });
      });
    } else if (seat.id === this.id && this.isPlaying) {
      const play = () => {
        const drawn = playerDrawCard(state, this.id);
        const next = drawn.currentTurnIndex === state.currentTurnIndex ? playerPassTurn(drawn, this.id) : drawn;
        this.commit(resetMissedTurnsOnManualMove(next, this.id));
      };
      this.at(1500, play, false);
    } else {
      const rank = getStandInRank(state, this.id, hostId, seat.id);
      const isMine = seat.id === this.id;
      if (!isMine && rank < 0) return;
      const ms = TURN_MS + (isMine ? 0 : 850 + rank * STAND_IN_STEP_MS);
      this.at(ms, () => this.commit(handleOnlineTurnTimeout(state, seat.id).nextState), !isMine);
    }
  }

  /** The longest time without a new turn, since then. */
  longestWait(since: number) {
    const times = this.shown.filter(({ at }) => at >= since).map(({ at }) => at);
    times.unshift(since);
    times.push((Date.now() * SPEED) / 1000);
    return Math.max(...times.slice(1).map((at, i) => at - times[i]));
  }
}

const now = () => (Date.now() * SPEED) / 1000;
const seats = (phone: Phone) => phone.table!.players.map((p) => [p.id, p.hand.length, Boolean(p.isBotControlled)]);
const sameTable = (list: Phone[]) => {
  const tables = list.map((p) => JSON.stringify([p.table!.turnCount, p.table!.currentTurnIndex, seats(p)]));
  return new Set(tables).size === 1;
};
async function until(check: () => boolean, seconds: number, what: string) {
  const end = now() + seconds;
  while (!check()) {
    assert.ok(now() < end, `not within ${seconds}s of the match: ${what}`);
    await wait(3);
  }
}

/** The host sits on the first seat: that is the case in which nobody else took over before. */
async function startMatch(humans: string[], bots: string[] = []) {
  const all = humans.map((id) => new Phone(id));
  await all[0].service.createRoom({ id: humans[0], name: humans[0] }, CODE);
  await wait(15);
  for (const guest of all.slice(1)) {
    await guest.service.joinRoom(CODE, { id: guest.id, name: guest.id });
    await wait(25);
  }
  const table = deal(humans, bots);
  assert.equal(await all[0].service.startGame(table), true);
  all[0].show(table);
  await until(() => all.every((p) => p.table), 5, 'cards for everybody');
  return all;
}

beforeEach(() => {
  live = new FakeRealtime();
  phones = [];
});
afterEach(async () => {
  phones.forEach((phone) => {
    if (phone.timer) clearTimeout(phone.timer);
    phone.show = () => {};
    live.internetIsBack(phone.id);
  });
  await Promise.all(phones.map(({ service }) => service.leaveRoom()));
  live.restore();
});

/** Nobody waits longer than one turn, plus the time for the next two in line. */
const LONGEST_WAIT_S = (TURN_MS + 850 + 2 * STAND_IN_STEP_MS) / 1000 + 2.5;

for (const [name, humans, bots] of [
  ['3 players and a bot', ['h', 'b', 'c'], ['bot']],
  ['3 players', ['h', 'b', 'c'], []],
  ['4 players', ['h', 'b', 'c', 'd'], []],
] as Array<[string, string[], string[]]>) {
  describe(`The host loses the internet: ${name}`, () => {
    test('the others play on, although the server still shows the host as online', async () => {
      const [host, ...others] = await startMatch(humans, bots);
      await waitGame(8);
      live.loseInternet('h');
      const since = now();
      await waitGame(75);
      for (const phone of others) {
        assert.ok(phone.longestWait(since) <= LONGEST_WAIT_S, `${phone.id} waited ${phone.longestWait(since)}s`);
        assert.equal(phone.isAway('h'), true, 'a bot plays for the host');
      }
      const turns = others[0].shown.filter(({ at }) => at >= since);
      assert.ok(turns.length > 12, `only ${turns.length} turns`);
      // After the first missed turn, nobody waits for the host any more
      const missed = turns.findIndex(({ seat }) => seat === 'h');
      assert.ok(others[0].longestWait(turns[missed + 1].at) < 8);
      await until(() => sameTable(others), 10, 'the same table');
      assert.equal(host.isPaused, true, 'the phone of the host has noticed it and does not play on alone');
    });

    test('the host comes back: the match of the others counts, and bots go on', async () => {
      const [host, ...others] = await startMatch(humans, bots);
      await waitGame(8);
      live.loseInternet('h');
      await waitGame(50);
      const turnBefore = Math.max(...others.map((p) => p.table!.turnCount));
      const shownBefore = others.map((p) => p.shown.length);
      live.internetIsBack('h');
      const since = now();
      await until(() => !host.isPaused, 20, 'the host is back');
      assert.ok(host.table!.turnCount >= turnBefore, 'the host shows the current table');
      await until(() => others.every((p) => !p.isAway('h')) && !host.isAway('h'), 25, 'the host plays again');

      // Now the server gives up the old connection of the host, who has been back for a while
      live.serverNotices(TOPIC, 'h');
      await waitGame(3);
      assert.ok([host, ...others].every((p) => !p.isAway('h')), 'the host is not taken for gone');

      await waitGame(30);
      others.forEach((phone, i) => {
        const turns = phone.shown.slice(shownBefore[i]).map(({ turn }) => turn);
        assert.deepEqual(turns, [...turns].sort((x, y) => x - y), 'the table never goes back');
        assert.ok(phone.longestWait(since) < 12, `${phone.id} waited ${phone.longestWait(since)}s`);
      });
      for (const bot of bots) {
        assert.ok(others[0].shown.filter(({ at, seat }) => at > since && seat === bot).length >= 2, 'bots play');
      }
      await until(() => sameTable([host, ...others]), 20, 'the same table on all phones');
    });
  });
}

describe('Moves of a phone without internet', () => {
  test('a move nobody got counts, if the others have not played on', async () => {
    const [h, b] = await startMatch(['h', 'b', 'c']);
    phones.forEach((p) => p.timer && clearTimeout(p.timer));
    phones.forEach((p) => ((p as any).plan = () => {}));
    live.loseInternet('h');
    h.commit({ ...h.table!, turnCount: 1, currentTurnIndex: 1 });
    assert.equal(h.service.hasUnconfirmedMove(), true);
    await until(() => h.isPaused, 10, 'no receipt');
    live.internetIsBack('h');
    await until(() => !h.isPaused && b.table!.turnCount === 1, 20, 'the move has arrived');
    assert.equal(h.table!.turnCount, 1);
    await until(() => !h.service.hasUnconfirmedMove(), 5, 'receipt');
  });

  test('a longer match played alone does not replace the shorter one of the others', async () => {
    const [h, b, c] = await startMatch(['h', 'b', 'c']);
    phones.forEach((p) => p.timer && clearTimeout(p.timer));
    phones.forEach((p) => ((p as any).plan = () => {}));
    live.loseInternet('h');
    for (let turn = 101; turn < 106; turn++) h.commit({ ...h.table!, turnCount: turn });
    b.commit({ ...b.table!, turnCount: 1, currentTurnIndex: 1 });
    await until(() => h.isPaused, 10, 'no receipt');
    live.internetIsBack('h');
    await until(() => !h.isPaused, 20, 'back');
    await waitGame(3);
    assert.deepEqual([h, b, c].map((p) => p.table!.turnCount), [1, 1, 1]);
  });

  test('the table of the others is shown once, so the seat that was given back stays given back', async () => {
    const [h, b] = await startMatch(['h', 'b', 'c']);
    phones.forEach((p) => p.timer && clearTimeout(p.timer));
    phones.forEach((p) => ((p as any).plan = () => {}));
    const calls: string[] = [];
    h.service.setCallbacks({
      onStateSnapshotReceived: () => calls.push('table'),
      onGameStateUpdate: () => calls.push('move'),
      onReconnected: () => calls.push('back'),
    });
    b.commit({ ...activateBotTakeover(b.table!, 'h'), turnCount: 1 });
    await waitGame(2);
    calls.length = 0;
    await h.service.requestStateSnapshot();
    await waitGame(3);
    assert.deepEqual(calls, ['table', 'table'], 'one answer from each of the other two');
  });

  test('the end of an old connection says nothing about a player who is back', async () => {
    const [h, b] = await startMatch(['h', 'b', 'c']);
    phones.forEach((p) => p.timer && clearTimeout(p.timer));
    phones.forEach((p) => ((p as any).plan = () => {}));
    const gone: string[] = [];
    b.service.setCallbacks({ onPeerDisconnected: (who) => gone.push(who) });
    live.loseInternet('h');
    h.commit({ ...h.table!, turnCount: 1 });
    await until(() => h.isPaused, 10, 'noticed');
    live.internetIsBack('h');
    await until(() => !h.isPaused, 20, 'back');
    live.serverNotices(TOPIC, 'h');
    await waitGame(2);
    assert.deepEqual(gone, []);
    live.loseInternet('h');
    live.serverNotices(TOPIC, 'h');
    await waitGame(2);
    assert.deepEqual(gone, ['h'], 'a player who is really gone is noticed');
  });

  test('a move sent before the player was back does not take the seat away again', async () => {
    const all = await startMatch(['h', 'b', 'c']);
    const [h, b] = all;
    phones.forEach((p) => p.timer && clearTimeout(p.timer));
    phones.forEach((p) => ((p as any).plan = () => {}));
    // Both at the same moment: b does not know yet that h is back
    void h.service.broadcastReclaimControl('h');
    b.commit({ ...activateBotTakeover(b.table!, 'h'), turnCount: 1 });
    await waitGame(2.5);
    assert.deepEqual(all.map((p) => [p.table!.turnCount, p.isAway('h')]), [[1, false], [1, false], [1, false]]);
    // Later on, a missed turn counts as always
    await waitGame(3);
    b.commit({ ...activateBotTakeover(b.table!, 'h'), turnCount: 2 });
    await waitGame(2);
    assert.deepEqual(all.map((p) => p.isAway('h')), [true, true, true]);
  });

  test('the app in front again: the match waits for the table of the others', async () => {
    const [h, b] = await startMatch(['h', 'b', 'c']);
    phones.forEach((p) => p.timer && clearTimeout(p.timer));
    phones.forEach((p) => ((p as any).plan = () => {}));
    assert.equal(h.service.resume(), true);
    assert.equal(h.service.getIsReconnecting(), true);
    await until(() => !h.service.getIsReconnecting(), 5, 'answered');
    await b.service.leaveRoom();
    assert.equal(b.service.resume(), false);
  });
});

describe('Two players', () => {
  test('one is away for a short time: the match goes on for both', async () => {
    const [h, b] = await startMatch(['h', 'b']);
    await waitGame(4);
    live.loseInternet('b');
    await waitGame(14);
    assert.equal(h.table!.isGameOver, false);
    live.internetIsBack('b');
    await until(() => !b.isPaused && sameTable([h, b]), 25, 'the same table');
    const { turnCount } = h.table!;
    await waitGame(20);
    assert.equal(h.table!.isGameOver, false);
    assert.ok(h.table!.turnCount > turnCount + 4, 'both play');
  });

  for (const gone of ['h', 'b']) {
    test(`${gone === 'h' ? 'the host' : 'the guest'} stays away: two missed turns lose the match, on both phones`, async () => {
      const all = await startMatch(['h', 'b']);
      const [away, stays] = gone === 'h' ? all : [...all].reverse();
      await waitGame(4);
      live.loseInternet(gone);
      await until(() => stays.table!.isGameOver, 2 * LONGEST_WAIT_S + 5, 'the end of the match');
      assert.equal(stays.table!.winner!.id, stays.id);
      assert.equal(stays.table!.forfeitedByPlayerId, gone);
      assert.equal(away.table!.isGameOver, false, 'nobody wins alone without internet');
      live.internetIsBack(gone);
      await until(() => away.table!.isGameOver, 20, 'the result');
      assert.equal(away.table!.winner!.id, stays.id);
    });
  }

  test('back at an empty table, nobody wins alone', async () => {
    const [h, b] = await startMatch(['h', 'b']);
    await waitGame(4);
    live.loseInternet('b');
    await until(() => b.isPaused, 40, 'noticed');
    await h.service.leaveRoom();
    live.internetIsBack('b');
    await waitGame(45);
    assert.equal(b.table!.isGameOver, false);
    assert.equal(b.isPaused, true);
  });
});

describe('The match screen', () => {
  const screen = fs.readFileSync('src/screens/GameScreen.tsx', 'utf8');
  test('uses the same line of phones for turns, bots, colors, Shields and the next match of a room', () => {
    assert.equal(screen.split('getStandInRank(').length - 1, 4);
    assert.equal(screen.split('getStandInTurnDelayMs(').length - 1, 1);
    assert.equal(screen.split('startWhenConfirmed(').length - 1, 6, 'one definition, five uses');
  });
  test('waits for the table of the others when the app is in front again', () => {
    assert.ok(screen.includes('setIsReconnecting(multiplayerService.resume())'));
  });
  test('a player who goes after a wild card does not stop the match', () => {
    const table = deal(['h', 'b', 'c']);
    const wild = { id: 'w', color: 'wild', value: 'wild', scoreValue: 50 } as unknown as Card;
    const waiting: GameState = { ...table, pendingColorChoice: true, pendingWildCard: wild };
    const { nextState } = handleOnlineTurnTimeout(waiting, 'h');
    assert.equal(nextState.pendingColorChoice, false);
    assert.notEqual(nextState.currentTurnIndex, 0);
  });
});
