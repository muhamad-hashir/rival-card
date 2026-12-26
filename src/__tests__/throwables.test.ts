// src/__tests__/throwables.test.ts - Table throwables: limits, tray, bot revenge, online rooms, layout and wiring
import { afterEach, beforeEach, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  BIG_HEART_MS,
  BOT_REVENGE,
  GIFT_PIECES,
  MAX_FLIGHTS,
  RECEIVE_LIMITS,
  THROW_ITEMS,
  THROW_LIMITS,
  THROW_TIMING,
  THROW_TRAY,
  type ThrowItemId,
} from '../constants/throwables';
import { MultiplayerService } from '../services/multiplayerService';
import { DEFAULT_SETTINGS, settingsService, SETTINGS_STORAGE_KEY } from '../services/settingsService';
import { soundService } from '../services/soundService';
import { supabase } from '../services/supabase';
import type { Player } from '../types';
import { getDirectionRing } from '../utils/directionArrowLayout';
import {
  areThrowablesAllowed,
  getBotRevengeDelayMs,
  getCatchableIds,
  getFlightPath,
  getFrostBox,
  getFuseBox,
  getGiftBox,
  getGiftPieces,
  getHammerPose,
  getMsUntil,
  getPieceFrame,
  getSplatBox,
  getStarsBox,
  getThrowFrame,
  getRestBox,
  getThrowGroup,
  getThrowItem,
  getTopTrayBox,
  getTrayLayout,
  getTrayScroll,
  parseThrowMessage,
  pickBotReply,
  ThrowStore,
  TrayTapGuard,
  type Throw,
  type ThrowContext,
  type ThrowMessage,
} from '../utils/throwables';

const read = (file: string) => fs.readFileSync(path.join(process.cwd(), file), 'utf8');
const { menuMs, stillMs } = THROW_TIMING;

const flightMs = getThrowItem('egg').flight.ms;
const splatMs = getThrowItem('egg').effect.ms;

const TABLE: ThrowContext = {
  isAllowed: true,
  isOnline: false,
  showIncoming: true,
  reduceMotion: false,
  myId: 'p1',
  seats: [{ id: 'p1' }, { id: 'bot1', isBot: true }, { id: 'bot2', isBot: true }, { id: 'bot3', isBot: true }],
  catchableIds: [],
};

/** `luck` is what every dice roll gives: 0 always triggers revenge, 0.99 never does. */
function createTable(
  luck = 0.99,
  context: Partial<ThrowContext> = {},
  options: Partial<ConstructorParameters<typeof ThrowStore>[0]> = {}
) {
  const hits: Throw[] = [];
  const sent: ThrowMessage[] = [];
  let now = 0;
  const store = new ThrowStore({
    onImpact: (hit) => hits.push(hit),
    onSend: (message) => sent.push(message),
    rng: () => luck,
    now: () => now,
    ...options,
  });
  store.setContext({ ...TABLE, ...context });
  const wait = (ms: number) => {
    now += ms;
    mock.timers.tick(ms);
  };
  return { store, hits, sent, wait, now: () => now };
}

const ROOM: Partial<ThrowContext> = {
  isOnline: true,
  myId: 'me',
  seats: [{ id: 'me' }, { id: 'ali' }, { id: 'sara' }, { id: 'omar' }],
};

let messageCount = 0;
const incoming = (ts: number, changes: Record<string, unknown> = {}) => ({
  v: 1,
  id: `m${messageCount++}`,
  item: 'egg',
  from: 'ali',
  to: 'me',
  ts,
  ...changes,
});

describe('Table throwables', () => {
  beforeEach(() => mock.timers.enable({ apis: ['setTimeout'] }));
  afterEach(() => mock.timers.reset());

  test('are allowed only while cards are being played, in bot matches and online rooms', () => {
    const table = { isTutorial: false, isDealing: false, isGameOver: false, isReconnecting: false };
    assert.equal(areThrowablesAllowed({ ...table, gameMode: 'vs_bot' }), true);
    assert.equal(areThrowablesAllowed({ ...table, gameMode: 'multiplayer' }), true);
    assert.equal(areThrowablesAllowed({ ...table, gameMode: 'pass_and_play' }), false);
    for (const key of ['isTutorial', 'isDealing', 'isGameOver', 'isReconnecting'] as const) {
      assert.equal(areThrowablesAllowed({ ...table, gameMode: 'multiplayer', [key]: true }), false, key);
    }
  });

  test('one throw flies, lands once, leaves a splat and cleans up after itself', () => {
    const { store, hits, wait } = createTable();
    assert.equal(store.throwAt('bot1', 'egg'), true);
    assert.equal(store.getFlights().length, 1);
    wait(flightMs - 1);
    assert.equal(hits.length, 0);
    wait(1);
    assert.deepEqual(hits.map(({ from, to }) => [from, to]), [['p1', 'bot1']]);
    assert.equal(store.getFlights().length, 0);
    assert.equal(store.getSplats('bot1').length, 1);
    assert.equal(store.getSplats('bot2').length, 0);
    wait(splatMs);
    assert.equal(store.getSplats('bot1').length, 0);
    assert.equal(hits.length, 1);
  });

  test('enforces the cooldown, the limit per target and the limit per match', () => {
    const { store, wait } = createTable();
    assert.equal(store.throwAt('bot1', 'egg'), true);
    assert.equal(store.throwAt('bot2', 'egg'), false);
    wait(THROW_LIMITS.cooldownMs - 1);
    assert.equal(store.canThrowAt('bot2'), false);
    wait(1);
    assert.equal(store.canThrowAt('bot2'), true);

    for (let i = 1; i < THROW_LIMITS.maxPerTarget; i++) {
      assert.equal(store.throwAt('bot1', 'egg'), true);
      wait(THROW_LIMITS.cooldownMs);
    }
    assert.equal(store.throwAt('bot1', 'egg'), false);
    for (let i = THROW_LIMITS.maxPerTarget; i < THROW_LIMITS.maxPerMatch; i++) {
      assert.equal(store.throwAt('bot2', 'egg'), true);
      wait(THROW_LIMITS.cooldownMs);
    }
    assert.equal(store.throwAt('bot3', 'egg'), false);

    store.resetMatch();
    assert.equal(store.canThrowAt('bot1'), true);
  });

  test('uses the agreed limits', () => {
    assert.deepEqual({ ...THROW_LIMITS }, { cooldownMs: 8000, maxPerMatch: 10, maxPerTarget: 5 });
    assert.equal(BOT_REVENGE.chance, 0.25);
    assert.deepEqual([BOT_REVENGE.maxPerMatch, BOT_REVENGE.cooldownMs], [2, 30_000]);
  });

  test('nobody throws at themselves or at a player who is not at the table', () => {
    const { store } = createTable();
    assert.equal(store.throwAt('p1', 'egg'), false);
    assert.equal(store.throwAt('stranger', 'egg'), false);
  });

  test('a tap shows "+", "+" opens the tray, and a throw closes both', () => {
    const { store } = createTable();
    store.openTray();
    assert.equal(store.getIsTrayOpen(), false, 'no tray without a seat');
    store.toggleMenu('bot1');
    assert.deepEqual([store.getOpenSeatId(), store.getIsTrayOpen()], ['bot1', false]);
    store.openTray();
    assert.equal(store.getIsTrayOpen(), true);
    store.toggleMenu('bot2');
    assert.deepEqual([store.getOpenSeatId(), store.getIsTrayOpen()], ['bot2', false]);
    store.openTray();
    store.throwAt('bot2', 'egg');
    assert.deepEqual([store.getOpenSeatId(), store.getIsTrayOpen()], [null, false]);
    store.toggleMenu('bot1');
    assert.equal(store.getOpenSeatId(), null, 'stays closed during the cooldown');
  });

  test('the menu closes by itself, on a second tap and on a tap elsewhere, but not while it is used', () => {
    const { store, wait } = createTable();
    store.toggleMenu('bot1');
    wait(menuMs - 1);
    store.openTray();
    wait(menuMs - 1);
    assert.equal(store.getIsTrayOpen(), true, 'opening the tray starts the wait again');
    wait(1);
    assert.equal(store.getOpenSeatId(), null);

    store.toggleMenu('bot1');
    store.toggleMenu('bot1');
    assert.equal(store.getOpenSeatId(), null);

    store.toggleMenu('bot1');
    store.handleTouch();
    store.keepMenuOpen();
    wait(1);
    assert.equal(store.getOpenSeatId(), 'bot1', 'a touch on the menu itself keeps it');
    store.handleTouch();
    wait(1);
    assert.equal(store.getOpenSeatId(), null);
  });

  test('the menu closes when its player leaves or throwing stops being allowed', () => {
    const { store } = createTable();
    store.toggleMenu('bot1');
    store.openTray();
    store.setContext({ ...TABLE, seats: TABLE.seats.slice(0, 1) });
    assert.deepEqual([store.getOpenSeatId(), store.getIsTrayOpen()], [null, false]);
    store.setContext(TABLE);
    store.toggleMenu('bot1');
    store.openTray();
    store.setContext({ ...TABLE, isAllowed: false });
    assert.deepEqual([store.getOpenSeatId(), store.getIsTrayOpen()], [null, false]);
  });

  test('an open tray closes when CATCH! appears at that seat, and cannot be opened while it shows', () => {
    const { store } = createTable();
    const players = TABLE.seats.map(({ id }) => ({ id, hand: [{}, {}] as Player['hand'], hasDeclaredRival: false }));
    const update = () => store.setContext({ ...TABLE, catchableIds: getCatchableIds(players) });
    update();
    store.toggleMenu('bot1');
    store.openTray();
    assert.deepEqual([store.getOpenSeatId(), store.getIsTrayOpen()], ['bot1', true]);

    // Someone else can be caught: this tray stays
    players[2].hand = players[2].hand.slice(1);
    update();
    assert.deepEqual([store.getOpenSeatId(), store.getIsTrayOpen()], ['bot1', true]);

    // The player with the open tray plays down to one card and forgets to call RIVAL!
    players[1].hand = players[1].hand.slice(1);
    let closed = 0;
    const unsubscribe = store.subscribe(() => closed++);
    update();
    assert.deepEqual([store.getOpenSeatId(), store.getIsTrayOpen()], [null, false]);
    assert.ok(closed > 0, 'the screen hears about it');
    unsubscribe();
    store.toggleMenu('bot1');
    assert.equal(store.getOpenSeatId(), null, 'blocked while CATCH! shows');

    // One card with RIVAL! called is not catchable
    players[1].hasDeclaredRival = true;
    update();
    store.toggleMenu('bot1');
    store.openTray();
    assert.equal(store.getIsTrayOpen(), true);

    // The screen uses the same rule for the button, and tells the store who can be caught
    const game = read('src/screens/GameScreen.tsx');
    assert.match(game, /const isCatchable = opp\.hand\.length === 1 && !opp\.hasDeclaredRival;/);
    assert.match(game, /catchableIds: getCatchableIds\(gameState\.players\)/);
    assert.match(read('src/components/AvatarThrowTarget.tsx'), /if \(!isOpen \|\| isBlocked\) return null;/);
  });

  test('bot revenge follows its chance, wait and limits', () => {
    const never = () => BOT_REVENGE.chance;
    const always = () => 0;
    assert.equal(getBotRevengeDelayMs(undefined, 0, never), null);
    assert.equal(getBotRevengeDelayMs(undefined, 0, always), BOT_REVENGE.delayMinMs);
    const once = { count: 1, lastAtMs: 1000 };
    assert.equal(getBotRevengeDelayMs(once, 1000 + BOT_REVENGE.cooldownMs - 1, always), null);
    assert.notEqual(getBotRevengeDelayMs(once, 1000 + BOT_REVENGE.cooldownMs, always), null);
    const spent = { count: BOT_REVENGE.maxPerMatch, lastAtMs: 0 };
    assert.equal(getBotRevengeDelayMs(spent, 1e9, always), null);

    let rolls = 0;
    const dice = () => [BOT_REVENGE.chance - 0.01, 0.999][rolls++];
    const delay = getBotRevengeDelayMs(undefined, 0, dice) as number;
    assert.ok(delay > BOT_REVENGE.delayMinMs && delay <= BOT_REVENGE.delayMaxMs);
  });

  test('only the bot that was hit throws back, once, and its throw does not start a fight', () => {
    const { store, hits, wait } = createTable(0);
    store.throwAt('bot2', 'egg');
    wait(flightMs);
    wait(BOT_REVENGE.delayMinMs);
    // The lowest roll also makes it a friendly answer
    wait(getThrowItem('roses').flight.ms);
    assert.deepEqual(hits.map(({ from, to }) => [from, to]), [['p1', 'bot2'], ['bot2', 'p1']]);
    wait(60_000);
    assert.equal(hits.length, 2);
  });

  test('a person who is hit never throws back by themselves', () => {
    const { store, hits, wait } = createTable(0, { seats: [{ id: 'p1' }, { id: 'p2' }] });
    store.throwAt('p2', 'egg');
    wait(60_000);
    assert.equal(hits.length, 1);
  });

  test('with Show Throwables off you can still throw, but nothing comes back', () => {
    const hidden = createTable(0, { showIncoming: false });
    assert.equal(hidden.store.throwAt('bot1', 'egg'), true);
    hidden.wait(60_000);
    assert.equal(hidden.hits.length, 1);

    const switchedOff = createTable(0);
    switchedOff.store.throwAt('bot1', 'egg');
    switchedOff.wait(flightMs);
    switchedOff.store.setContext({ ...TABLE, showIncoming: false });
    switchedOff.wait(60_000);
    assert.equal(switchedOff.hits.length, 1);
  });

  test('game over, a new deal or leaving removes everything, including a planned revenge', () => {
    for (const end of ['notAllowed', 'reset'] as const) {
      const { store, hits, wait } = createTable(0);
      store.throwAt('bot1', 'egg');
      wait(flightMs);
      if (end === 'reset') store.resetMatch();
      else store.setContext({ ...TABLE, isAllowed: false });
      assert.equal(store.getSplats('bot1').length, 0);
      wait(60_000);
      assert.equal(hits.length, 1, end);
      assert.equal(store.getFlights().length, 0);
    }
  });

  test('an egg in the air disappears quietly when its target leaves the table', () => {
    const { store, hits, wait } = createTable();
    store.throwAt('bot1', 'egg');
    store.setContext({ ...TABLE, seats: TABLE.seats.filter((seat) => seat.id !== 'bot1') });
    assert.equal(store.getFlights().length, 0);
    wait(60_000);
    assert.equal(hits.length, 0);
  });

  test('reduce motion skips the flight and shows the splat at once', () => {
    const { store, hits, wait } = createTable(0.99, { reduceMotion: true });
    store.throwAt('bot1', 'egg');
    assert.equal(store.getFlights().length, 0);
    assert.equal(store.getSplats('bot1').length, 1);
    wait(0);
    assert.equal(hits.length, 1);
    wait(stillMs);
    assert.equal(store.getSplats('bot1').length, 0);
  });

  test('snapshots keep their identity until something changes, so nothing redraws for free', () => {
    const { store } = createTable();
    assert.equal(store.getSplats('bot1'), store.getSplats('bot1'));
    store.throwAt('bot1', 'egg');
    assert.equal(store.getFlights(), store.getFlights());
    assert.equal(store.getSplats('bot1'), store.getSplats('bot1'));
    assert.ok(MAX_FLIGHTS >= 1);
  });

  test('an item goes from seat to seat, stays on screen and is visible beside the side panels', () => {
    const screens = [[592, 360], [640, 360], [800, 360], [915, 412], [1024, 600], [1280, 800]];
    for (const [width, height] of screens) {
      const me = { x: 38, y: height - 29 };
      const seats = {
        left: { x: 57, y: height / 2 - 30 },
        right: { x: width - 57, y: height / 2 - 30 },
        top: { x: width / 2 - 45, y: 26 },
      };
      const { left, right, top } = seats;
      // Online, others throw at each other too
      const routes = [[me, left], [me, right], [me, top], [left, right], [left, top], [top, right]];
      for (const [a, b] of routes) {
        for (const [from, to] of [[a, b], [b, a]]) {
          for (const { id, flight } of THROW_ITEMS) {
            const route = getFlightPath(from, to, width / 2, flight.height);
            const first = getThrowFrame(route, 0);
            const last = getThrowFrame(route, 1);
            assert.deepEqual([first.x, first.y], [from.x, from.y]);
            assert.deepEqual([last.x, last.y, last.opacity], [to.x, to.y, 0]);
            for (let step = 0; step < 20; step++) {
              const item = getThrowFrame(route, step / 20);
              const isInside = item.x > 20 && item.x < width - 20 && item.y > 0 && item.y < height - 20;
              assert.ok(isInside, `${id} ${width}x${height} ${JSON.stringify(item)}`);
              assert.equal(item.opacity, 1);
            }
          }
        }
      }
      // The left panel ends 100 from the edge
      for (const { flight } of THROW_ITEMS) {
        assert.ok(getThrowFrame(getFlightPath(me, left, width / 2, flight.height), 0.5).x > 100 + 32);
      }
    }
  });

  test('the splat is much larger than the avatar but leaves name, card count and timer free', () => {
    for (const [place, size, gapRight, gapBottom] of [
      ['side', 32, 27, 2],
      ['top', 34, 5, 3],
      ['me', 42, 6, 4],
    ] as const) {
      const box = getSplatBox(place, size);
      assert.ok(box.width * box.height > size * size * 1.7, place);
      assert.ok(box.left + box.width <= size + gapRight - 1, `${place} right`);
      assert.ok(box.top + box.height <= size + gapBottom - 1, `${place} bottom`);
      assert.ok(box.left >= -27, `${place} left`);
    }
    // Fuse and stars never reach further than the splat
    const { size: bomb } = getThrowItem('bomb');
    for (const [place, size] of [['side', 32], ['top', 34], ['me', 42]] as const) {
      const splat = getSplatBox(place, size);
      const boxes = [getFuseBox(size, bomb), getStarsBox(place, size), { left: 0, top: 0, width: size, height: size - 1 }];
      for (const box of boxes) {
        assert.ok(box.left >= splat.left && box.top >= Math.min(0, splat.top), place);
        assert.ok(box.left + box.width <= splat.left + splat.width, place);
        assert.ok(box.top + box.height <= splat.top + splat.height + 0.01, place);
      }
    }
    // The frost ends above the name and leaves the timer beside the avatar free
    for (const [size, gapRight] of [[32, 27], [34, 5], [42, 6]]) {
      const frost = getFrostBox(size);
      assert.ok(frost.left + frost.width <= size + gapRight - 1 && frost.top + frost.height <= size - 1, `${size}`);
      assert.ok(frost.top >= -8 && frost.left >= -8 && frost.width > size && frost.height > size, `${size}`);
    }
    // The hammer turns around its handle and never reaches the name on the right or below
    const hammer = getThrowItem('hammer');
    for (const [place, size, gapRight] of [['side', 32, 27], ['top', 34, 5], ['me', 42, 6]] as const) {
      const { box: rest, pivot, back, hit } = getHammerPose(place, size, hammer.size);
      assert.deepEqual(getRestBox(hammer, place, size), rest);
      for (let degrees = back; degrees <= hit; degrees++) {
        const a = (degrees * Math.PI) / 180;
        for (const [x, y] of [[0, 0], [rest.width, 0], [rest.width, rest.height * 0.45], [0, rest.height * 0.45], [pivot.x, rest.height]]) {
          const right = rest.left + pivot.x + (x - pivot.x) * Math.cos(a) - (y - pivot.y) * Math.sin(a);
          const bottom = rest.top + pivot.y + (x - pivot.x) * Math.sin(a) + (y - pivot.y) * Math.cos(a);
          assert.ok(right <= size + gapRight - 1 && bottom <= size - 1, `${place} ${degrees} ${right} ${bottom}`);
        }
      }
    }
    assert.deepEqual(getRestBox(getThrowItem('bomb'), 'top', 34), getFuseBox(34, bomb));
    // The top avatar is 8 below the top of the screen
    assert.ok(getSplatBox('top', 34).top >= -8);
  });

  test('the setting is on by default, also for players who saved their settings before it existed', async () => {
    assert.equal(DEFAULT_SETTINGS.throwablesEnabled, true);
    const { throwablesEnabled: _new, ...old } = DEFAULT_SETTINGS;
    const storage = (await import('@react-native-async-storage/async-storage')).default;
    await settingsService.resetSettings();
    await storage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({ ...old, fastBots: true })).catch(() => {});
    assert.equal((await settingsService.getSettings(true)).throwablesEnabled, true);
    await settingsService.updateSetting('throwablesEnabled', false);
    assert.equal((await settingsService.getSettings(true)).throwablesEnabled, false);
    await settingsService.resetSettings();
  });

  test('every item is complete: sounds that do not clip, a haptic, pictures and fair limits', () => {
    assert.deepEqual(THROW_ITEMS.map(({ id }) => id), [
      'egg', 'tomato', 'chappal', 'bomb', 'ice', 'hammer', 'roses', 'chai', 'hearts',
    ]);
    const art = read('src/components/throwableArt.ts');
    const script = read('scripts/make-throwable-art.py');
    for (const { id } of THROW_ITEMS) {
      const item = getThrowItem(id);
      assert.ok(art.includes(`assets/effects/${id}.png`) && script.includes(`"${id}": draw_`), id);
      assert.ok(item.flight.ms >= 400 && item.flight.ms <= 800, id);
      assert.ok(item.effect.ms <= 2000, id);
      assert.ok((item.fuse?.ms ?? 0) <= 700, id);
      // Lands upright, because it rests on the avatar next
      if (item.fuse) assert.ok(Number.isInteger(item.flight.spins), id);
      assert.ok((item.maxPerMatch ?? 1) <= THROW_LIMITS.maxPerMatch, id);
      for (const sound of [item.sound, ...(item.fuse ? [item.fuse.sound] : [])]) {
        soundService.prepareThrowSounds([sound]);
        const uri: string = (soundService as any).soundCache.get(sound);
        assert.ok(uri.startsWith('data:audio/wav;base64,'), sound);
        const wav = Buffer.from(uri.split(',')[1], 'base64');
        assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
        let peak = 0;
        for (let i = 44; i < wav.length; i += 2) peak = Math.max(peak, Math.abs(wav.readInt16LE(i)));
        assert.ok(peak > 8000 && peak < 32767, `${sound} peak ${peak}`);
        assert.ok((wav.length - 44) / 2 / 22050 <= 0.61, sound);
        // Ends in silence, so it does not click
        assert.ok(Math.abs(wav.readInt16LE(wav.length - 2)) < 500, sound);
      }
    }
    assert.equal(new Set(THROW_ITEMS.map(({ sound }) => sound)).size, THROW_ITEMS.length);
    assert.equal(new Set(THROW_ITEMS.map(({ haptic }) => haptic)).size, THROW_ITEMS.length);
    // Making them at app start would slow it down
    assert.doesNotMatch(read('src/services/soundService.ts'), /soundCache\.set\('(squish|slap|fuse|boom|freeze|whoosh|bonk|rustle|clink|pops)'/);
  });

  test('muted sounds are neither made nor played', () => {
    const before = (soundService as any).soundCache.size;
    const wasMuted = (soundService as any).isMuted;
    (soundService as any).isMuted = true;
    (soundService as any).soundCache.delete('boom');
    soundService.prepareThrowSounds(['boom']);
    void soundService.playThrowSound('boom');
    assert.equal((soundService as any).soundCache.has('boom'), false);
    (soundService as any).isMuted = wasMuted;
    assert.ok(before > 0);
  });

  test('a bomb lands, burns its fuse, then goes off, and everything is gone in time', () => {
    const { flight, fuse, effect } = getThrowItem('bomb');
    const launched: string[] = [];
    const fuses: string[] = [];
    const { store, hits, wait } = createTable(0.99, {}, {
      onLaunch: ({ item }) => launched.push(item),
      onFuse: ({ item }) => fuses.push(item),
    });
    store.throwAt('bot1', 'bomb');
    assert.deepEqual([launched, fuses], [['bomb'], []]);
    wait(flight.ms);
    assert.equal(store.getFlights().length, 0);
    assert.deepEqual([fuses.length, hits.length, store.getSplats('bot1').length], [1, 0, 1]);
    wait(fuse!.ms);
    assert.equal(hits.length, 1);
    wait(effect.ms);
    assert.equal(store.getSplats('bot1').length, 0);
  });

  test('ice and hammer clear by themselves within 2 seconds and touch nothing but the avatar', () => {
    for (const id of ['ice', 'hammer'] as const) {
      const { store, hits, wait } = createTable();
      const { flight, fuse, effect } = getThrowItem(id);
      store.throwAt('bot1', id);
      wait(flight.ms);
      wait(fuse?.ms ?? 0);
      assert.deepEqual([hits.length, store.getFlights().length, store.getSplats('bot1').length], [1, 0, 1], id);
      assert.ok(effect.ms <= 2000, id);
      wait(effect.ms);
      assert.equal(store.getSplats('bot1').length, 0, `${id} is gone`);
    }
    // Drawn on the avatar only: nothing about it is written, dimmed or locked at the seat
    const seat = read('src/components/AvatarThrowTarget.tsx');
    assert.doesNotMatch(seat + read('src/screens/GameScreen.tsx'), /freeze|frozen|'ice'|'hammer'/i);
    assert.doesNotMatch(read('src/components/ThrowEffects.tsx'), /<Text|lock-closed|disabled/);
  });

  test('ice runs out after 3 throws, the hammer only with the shared limits', () => {
    assert.equal(getThrowItem('ice').maxPerMatch, 3);
    assert.equal(getThrowItem('hammer').maxPerMatch, undefined);
    const { store, wait } = createTable();
    const throwOne = (id: 'ice' | 'hammer', seat: string) => {
      wait(THROW_LIMITS.cooldownMs);
      return store.throwAt(seat, id);
    };
    assert.deepEqual(['bot1', 'bot2', 'bot3', 'bot1'].map((seat) => throwOne('ice', seat)), [true, true, true, false]);
    assert.equal(store.hasItemLeft('ice', 'bot3'), false);
    assert.deepEqual(Array.from({ length: 5 }, () => throwOne('hammer', 'bot2')), [true, true, true, true, false]);
  });

  test('a fuse goes out quietly when the target leaves or the match ends', () => {
    for (const change of [{ seats: TABLE.seats.slice(0, 1) }, { isAllowed: false }]) {
      const { store, hits, wait } = createTable();
      store.throwAt('bot1', 'bomb');
      wait(getThrowItem('bomb').flight.ms + 100);
      store.setContext({ ...TABLE, ...change });
      wait(60_000);
      assert.deepEqual([hits.length, store.getSplats('bot1').length], [0, 0]);
    }
  });

  test('the newest hit replaces the older one, whatever left first', () => {
    const { store, hits, wait, now } = createTable(0, ROOM);
    store.receive(incoming(now(), { item: 'bomb' }));
    wait(100);
    store.receive(incoming(now(), { from: 'sara', item: 'egg' }));
    wait(flightMs);
    assert.deepEqual(hits.map(({ item }) => item), ['egg']);
    assert.equal(store.getSplats('me').length, 2, 'the bomb is still on its fuse');
    wait(800);
    assert.deepEqual(hits.map(({ item }) => item), ['egg', 'bomb']);
    assert.deepEqual(store.getSplats('me').map(({ item }) => item), ['bomb']);
    wait(60_000);
    assert.equal(store.getSplats('me').length, 0);
  });

  test('all pranks share one limit, and bombs have their own limit on top', () => {
    const { store, wait } = createTable();
    const seats = ['bot1', 'bot2', 'bot3'];
    for (const seat of seats) {
      assert.equal(store.throwAt(seat, 'bomb'), true);
      assert.equal(store.throwAt(seat, 'egg'), false, 'one cooldown for all');
      wait(THROW_LIMITS.cooldownMs);
    }
    assert.equal(store.hasItemLeft('bomb', 'bot3'), false);
    assert.equal(store.throwAt('bot1', 'bomb'), false);
    for (let i = 3; i < THROW_LIMITS.maxPerMatch; i++) {
      const item = (['egg', 'tomato', 'chappal'] as const)[i % 3];
      assert.equal(store.throwAt(seats[i % 3], item), true, `${i}`);
      wait(THROW_LIMITS.cooldownMs);
    }
    for (const { id } of THROW_ITEMS) {
      const isPrank = getThrowGroup(id) === 'prank';
      assert.equal(store.hasItemLeft(id, 'bot3'), !isPrank, id);
      if (isPrank) assert.equal(store.throwAt('bot3', id), false);
    }
    store.resetMatch();
    assert.equal(store.throwAt('bot1', 'bomb'), true, 'a new match starts fresh');
  });

  test('used-up slots look grey: not by the opacity of the slot, which its press animation overrides', () => {
    assert.match(read('src/components/ui/ArcadePressable.tsx'), /style=\{\[style, animatedStyle\]\}/);
    const tray = read('src/components/AvatarThrowTarget.tsx');
    assert.match(tray, /!isLeft && styles\.cellUsedUp/);
    assert.match(tray, /!isLeft && styles\.itemUsedUp/);
    assert.match(tray, /\n  cellUsedUp: \{\n    backgroundColor: '#\w{6}',\n    borderColor: '#\w{6}',\n  \}/);
  });

  test('friendly items have their own 10 per match and 5 per player, but share the cooldown', () => {
    const { store, wait } = createTable();
    const send = (seat: string, item: ThrowItemId) => {
      const isThrown = store.throwAt(seat, item);
      if (isThrown) {
        for (const other of ['egg', 'roses'] as const) assert.equal(store.throwAt('bot3', other), false, 'one cooldown');
        wait(THROW_LIMITS.cooldownMs);
      }
      return isThrown;
    };
    const gifts = ['roses', 'chai', 'hearts'] as const;
    for (let i = 0; i < 5; i++) assert.equal(send('bot1', gifts[i % 3]), true);
    for (const id of gifts) assert.deepEqual([store.hasItemLeft(id, 'bot1'), send('bot1', id)], [false, false]);
    // Pranks at the same player are untouched, so the "+" stays
    assert.equal(store.canThrowAt('bot1'), true);
    for (let i = 0; i < 5; i++) assert.equal(send('bot1', 'egg'), true);
    assert.equal(store.canThrowAt('bot1'), false, 'both groups are used up here');
    assert.equal(store.canThrowAt('bot2'), true);

    for (let i = 0; i < 5; i++) assert.equal(send('bot2', gifts[i % 3]), true);
    for (const id of gifts) assert.equal(send('bot3', id), false, '10 in this match');
    assert.equal(send('bot3', 'tomato'), true);
    store.resetMatch();
    assert.equal(send('bot1', 'roses'), true);
  });

  test('a bot answers a gift with a gift, and a prank mostly with a prank', () => {
    const items = THROW_ITEMS.map(({ id }) => id);
    const friendly = items.filter((id) => getThrowGroup(id) === 'friendly');
    const pranks = items.filter((id) => getThrowGroup(id) === 'prank');
    assert.deepEqual([friendly, pranks.length], [['roses', 'chai', 'hearts'], 6]);
    const answers = (hit: ThrowItemId, kind: number, count: number) =>
      Array.from({ length: count }, (_, i) => {
        const pick = (i + 0.5) / count;
        const rolls = getThrowGroup(hit) === 'friendly' ? [pick] : [kind, pick];
        return pickBotReply(hit, () => rolls.shift()!);
      });
    for (const hit of friendly) assert.deepEqual(answers(hit, 0, 3), friendly);
    assert.deepEqual(answers('egg', BOT_REVENGE.friendlyChance - 0.01, 3), friendly);
    assert.deepEqual(answers('egg', BOT_REVENGE.friendlyChance, 6), pranks);
    assert.ok(BOT_REVENGE.friendlyChance > 0 && BOT_REVENGE.friendlyChance <= 0.2, 'rarely');

    // On the table: same chance and limits as before, and the answer starts nothing new
    const { store, hits, wait } = createTable(0);
    store.throwAt('bot1', 'hearts');
    wait(getThrowItem('hearts').flight.ms);
    wait(BOT_REVENGE.delayMinMs);
    wait(getThrowItem('roses').flight.ms);
    wait(60_000);
    assert.deepEqual(hits.map(({ from, item }) => [from, item]), [['p1', 'hearts'], ['bot1', 'roses']]);
    const quiet = createTable(BOT_REVENGE.chance);
    quiet.store.throwAt('bot1', 'hearts');
    quiet.wait(60_000);
    assert.equal(quiet.hits.length, 1);
  });

  test('flight and effect make up for a slow start, so nothing vanishes in between', () => {
    const { store, wait, now } = createTable();
    wait(5000);
    store.throwAt('bot1', 'roses');
    const [item] = store.getFlights();
    const landsAt = item.startedAtMs + item.flightMs;
    assert.equal(item.startedAtMs, now());
    for (const late of [0, 40, 200]) assert.equal(now() + late + getMsUntil(item, item.flightMs, now() + late), landsAt);
    assert.equal(getMsUntil(item, item.flightMs, landsAt + 50), 0, 'too late: at once');
    assert.equal(getMsUntil(item, item.flightMs, now() - 9999), item.flightMs, 'a clock that was set back');
  });

  test('bots never throw first', () => {
    const { hits, wait } = createTable(0);
    wait(600_000);
    assert.equal(hits.length, 0);
  });

  test('gifts clear by themselves in 2 seconds, and the big heart leaves the face within half a second', () => {
    for (const id of ['roses', 'chai', 'hearts'] as const) {
      for (const reduceMotion of [false, true]) {
        const { store, hits, wait } = createTable(0.99, { reduceMotion });
        const { flight, effect } = getThrowItem(id);
        store.throwAt('bot1', id);
        assert.equal(store.getFlights().length, reduceMotion ? 0 : 1);
        wait(reduceMotion ? 0 : flight.ms);
        assert.deepEqual([hits.length, store.getSplats('bot1').length], [1, 1], id);
        assert.ok(effect.ms <= 2000 && stillMs <= 2000);
        wait(2000);
        assert.equal(store.getSplats('bot1').length, 0, `${id} is gone`);
      }
    }
    assert.ok(BIG_HEART_MS <= 500);
    const effects = read('src/components/ThrowEffects.tsx');
    assert.match(effects, /const heartEnd = BIG_HEART_MS \/ item\.effectMs;/);
    assert.match(effects, /const own = Math\.min\(1, p \/ heartEnd\);\s+return \{\s+opacity: interpolate\(own, \[[^\]]*, 1\], \[0, 1, 1, 0\]\)/);
    // The still picture lasts longer, so there the heart sits on the edge like the others
    const { size } = getThrowItem('hearts');
    for (const avatar of [32, 34, 42]) {
      const still = getGiftBox('beat', avatar, size, true);
      assert.ok(still.left < 0 && still.left + still.width < avatar / 2, `${avatar}`);
    }
  });

  test('gifts and everything floating around them stay clear of name, card count and timer', () => {
    for (const { effect, size: itemSize, id } of THROW_ITEMS.map((item) => getThrowItem(item.id))) {
      if (effect.kind !== 'gift') continue;
      for (const [place, size] of [['side', 32], ['top', 34], ['me', 42]] as const) {
        const room = getSplatBox(place, size);
        for (const isStill of [false, true]) {
          const rest = getGiftBox(effect.motion, size, itemSize, isStill);
          assert.ok(rest.left >= room.left && rest.left + rest.width <= size, `${id} ${place}`);
          assert.ok(rest.top + rest.height <= size - 1, `${id} ${place}`);
          for (const piece of getGiftPieces(effect.motion, place, size, itemSize, isStill)) {
            assert.ok(piece.startAt >= 0 && piece.startAt + piece.lasts <= 1, `${id} ends in time`);
            for (let step = 0; step <= 50; step++) {
              const { x, y, opacity } = getPieceFrame(piece, step / 50);
              const where = `${id} ${place} ${step}`;
              assert.ok(x - piece.width / 2 >= room.left && x + piece.width / 2 <= room.left + room.width, where);
              assert.ok(y - piece.height / 2 >= room.top && y + piece.height / 2 <= size - 1, where);
              assert.ok(opacity >= 0 && opacity <= 1, where);
            }
            assert.deepEqual([getPieceFrame(piece, 0).opacity, getPieceFrame(piece, 1).opacity], [0, 0]);
          }
        }
      }
    }
    const count = (motion: 'sway' | 'tip' | 'beat') => getGiftPieces(motion, 'side', 32, { width: 70, height: 70 }).length;
    assert.deepEqual([count('sway'), count('tip'), count('beat')], [GIFT_PIECES.petals, GIFT_PIECES.steam, GIFT_PIECES.hearts]);
  });

  test('scrolling the tray never throws: the tray has to be still before the finger goes down', () => {
    const { trayStillMs, trayGuardMs } = THROW_TIMING;
    assert.equal(trayStillMs, 200);
    const tap = (guard: TrayTapGuard, down: number, up: number) => {
      guard.touched(down);
      return guard.mayThrow(up);
    };
    const guard = new TrayTapGuard(0);
    assert.equal(tap(guard, 50, trayGuardMs - 1), false, 'second half of a double tap on "+"');
    assert.equal(tap(guard, 1000, 1050), true);

    // Still gliding when the finger stops it. Holding on longer does not make it a throw
    guard.scrolled(2000);
    assert.equal(tap(guard, 2010, 2060), false);
    guard.scrolled(3000);
    assert.equal(tap(guard, 3010, 3900), false);
    guard.scrolled(4000);
    assert.equal(tap(guard, 4000 + trayStillMs - 1, 4300), false);
    assert.equal(tap(guard, 4000 + trayStillMs, 4300), true);

    // The touch itself moved the tray
    guard.touched(6000);
    guard.scrolled(6050);
    assert.equal(guard.mayThrow(6400), false);
    // A screen reader presses without a touch
    assert.equal(guard.mayThrow(6500), true);
    guard.scrolled(7000);
    assert.equal(guard.mayThrow(7100), false);

    const tray = read('src/components/AvatarThrowTarget.tsx');
    assert.match(tray, /if \(guard\.mayThrow\(Date\.now\(\)\)\) store\.throwAt/);
    assert.equal(tray.match(/store\.throwAt\(/g)?.length, 1, 'no way around it');
    assert.match(tray, /canScroll && !isAtStart &&[\s\S]*?chevron-up[\s\S]*?canScroll && !isAtEnd &&[\s\S]*?chevron-down/);
  });

  test('a tap on an arrow shows the next items, and every item can be reached that way', () => {
    const full = getTrayScroll(8, 97);
    assert.equal(full.end, 92);
    assert.equal(full.next(0, 'down'), 92, 'two new rows');
    assert.equal(full.next(92, 'up'), 0);
    // A quick second tap goes on from where the first one is heading
    const long = getTrayScroll(12, 97);
    assert.equal(long.next(long.next(0, 'down'), 'down'), 184);

    for (const count of [5, 6, THROW_ITEMS.length, 13]) {
      for (const height of [51, 60, 75, 97]) {
        const { end, next } = getTrayScroll(count, height);
        const rows = Math.ceil(count / 2);
        const seen = new Set<number>();
        let y = 0;
        for (let taps = 0; taps <= rows; taps++) {
          for (let row = 0; row < rows; row++) {
            if (row * 46 >= y - 0.5 && row * 46 + 44 <= y + height - 7 + 0.5) seen.add(row);
          }
          y = next(y, 'down');
        }
        assert.equal(y, end, 'ends at the last row');
        assert.equal(seen.size, rows, `${count} items, ${height} high`);
        for (let taps = 0; taps <= rows; taps++) y = next(y, 'up');
        assert.equal(y, 0);
      }
    }
    const tray = read('src/components/AvatarThrowTarget.tsx');
    // Inside the scrolling part, so that a finger that starts on an arrow can still scroll
    assert.match(tray, /renderArrowTapArea\('up'\)\}[\s\S]*?renderArrowTapArea\('down'\)\}\s+<\/ScrollView>/);
  });

  test('tray slots are always 44 large; with too little height the tray gets lower and scrolls', () => {
    assert.deepEqual(getTrayLayout(), { cell: 44, width: 97, height: 97 });
    for (const room of [200, 97, 90, 70, 51, 10]) {
      const { cell, width, height } = getTrayLayout(room);
      assert.deepEqual([cell, width], [44, 97]);
      // Always one whole row
      assert.ok(height >= 51 && height <= Math.max(51, room), `${room}`);
    }
    // At a side seat it is wider than the panel, but ends before the arrows
    const panelMiddle = 14 + 86 / 2;
    assert.ok(panelMiddle - 97 / 2 >= 8 && panelMiddle + 97 / 2 < 108);
    const { padding, border, gap } = THROW_TRAY;
    assert.equal(97 - (padding + border) * 2, 2 * 44 + gap, 'two slots fit side by side');
  });

  test('the top tray covers no top bar, taunt, arrow, draw deck, pile, side seat or hand, at any size', () => {
    const headerRow = { right: 161, bottom: 31 };
    const headers = {
      offline: { right: 0, bottom: 0 },
      'room code': { right: 72, bottom: 53 },
      'room code and match number': { right: 165, bottom: 53 },
    };
    for (const [width, height] of [[592, 360], [640, 360], [800, 360], [915, 412], [1024, 600], [1280, 800]]) {
      for (const hasSideSeats of [true, false]) {
        const { boxes } = getDirectionRing({ width, height, hasSideSeats, isTutorial: false });
        for (const [name, headerBadges] of Object.entries(headers)) {
          for (const panelWidth of [141, 180, 230, 300]) {
            const panelLeft = (width - panelWidth) / 2;
            const tray = getTopTrayBox({ width, height, hasSideSeats }, { panelLeft, headerRow, headerBadges });
            const { left, top } = tray;
            const label = `${name} ${width}x${height} panel ${panelWidth}: ${JSON.stringify(tray)}`;
            const isClearOf = (box: { left: number; top: number; right: number; bottom: number }) =>
              left >= box.right || left + tray.width <= box.left || top >= box.bottom || top + tray.height <= box.top;
            assert.ok(left >= 0 && top >= 0 && tray.cell === 44 && tray.height >= 51, label);
            // Avatar, name, card count and timer of the top player. Their own face-down cards are below
            assert.ok(isClearOf({ left: panelLeft, top: 0, right: width - panelLeft, bottom: 46 }), `${label} name`);
            if (panelWidth <= 180 && width >= 640) {
              assert.ok(isClearOf({ left: panelLeft, top: 0, right: width - panelLeft, bottom: 100 }), `${label} panel`);
              // Square unless the match number is in the way
              if (name !== 'room code and match number' || width > 640) assert.equal(tray.height, 97, label);
            }
            // The logo ends 3 above the end of its row
            assert.ok(isClearOf({ left: 0, top: 0, right: 161, bottom: 28 }), `${label} top bar`);
            assert.ok(isClearOf({ left: 0, top: 35, ...headerBadges }), `${label} badges`);
            assert.ok(isClearOf({ left: width / 2 - 100, top: height / 2 - 58, right: width / 2 + 100, bottom: height }), `${label} deck and pile`);
            assert.ok(!hasSideSeats || isClearOf({ left: 0, top: 60, right: 100, bottom: height }), `${label} side seat`);
            assert.ok(isClearOf({ left: 0, top: height - 112, right: width, bottom: height }), `${label} hand`);
            for (const box of Object.values(boxes)) {
              if (!box) continue;
              assert.ok(isClearOf({ ...box, right: box.left + box.width, bottom: box.top + box.height }), `${label} arrow`);
            }
          }
        }
      }
    }
  });

  test('the ready badge is a "+", never one of the items', () => {
    const target = read('src/components/AvatarThrowTarget.tsx');
    const avatar = target.slice(target.indexOf('ThrowTargetAvatar'), target.indexOf('ThrowSeatPressable: React.FC'));
    assert.match(avatar, /testID="throw-ready-badge">\s+<Ionicons name="add"/);
    assert.doesNotMatch(avatar, /THROWABLE_ART|THROW_ITEMS/);
  });

  test('throws are above the pile and the arrows but below seats, hand, top bar and popups', () => {
    const game = read('src/screens/GameScreen.tsx');
    const zIndexOf = (style: string) =>
      Number(new RegExp(`\\n  ${style}: \\{(?:(?!\\n  \\})[\\s\\S])*?\\n    zIndex: (\\d+)`).exec(game)?.[1]);
    const layer = Number(/\n  layer: \{[^}]*zIndex: (\d+)/.exec(read('src/components/ThrowableLayer.tsx'))?.[1]);
    assert.ok(layer > zIndexOf('centerTableArena'));
    assert.ok(layer < zIndexOf('clockPositionLeft') && layer < zIndexOf('clockPositionRight'));
    // The layer cannot leave its section, so the section's place counts against the rest of the screen
    const arena = zIndexOf('arenaSection');
    for (const style of ['opponentsSection', 'playerSection', 'header', 'catchRivalFloatingContainer']) {
      assert.ok(arena < zIndexOf(style), style);
    }
    const layerAt = game.indexOf('<ThrowableLayer');
    assert.ok(layerAt > game.indexOf('style={styles.arenaSection}'));
    assert.ok(layerAt < game.indexOf('4. PLAYER HAND & ACTION CONTROLS'));
    assert.ok(game.indexOf('<DirectionArrows') < game.indexOf('style={styles.arenaSection}'));
  });

  test('taps reach the top seat through the empty part of the top bar', () => {
    assert.match(read('src/screens/GameScreen.tsx'), /style=\{styles\.header\} pointerEvents="box-none"/);
  });

  test('stays out of game logic, ignores touches in flight and animates transform and opacity only', () => {
    const layer = read('src/components/ThrowableLayer.tsx');
    const target = read('src/components/AvatarThrowTarget.tsx');
    const effects = read('src/components/ThrowEffects.tsx');
    const rules = read('src/utils/throwables.ts');
    for (const source of [layer, target, effects, rules]) {
      assert.doesNotMatch(source, /adService|supabase|gameEngine|commitGameState|setGameState|playerProfileService/i);
    }
    assert.match(layer, /pointerEvents="none"/);
    assert.match(effects, /<View pointerEvents="none"/);
    // The tap listener on the whole screen must never take a touch away from the game
    assert.match(read('src/screens/GameScreen.tsx'), /store\.handleTouch\(\);\s+return false;/);
    for (const source of [layer, effects]) {
      assert.match(source, /useReducedMotion\(\)/);
      assert.match(source, /cancelAnimation\(progress\)/);
      const animated = [...source.matchAll(/useAnimatedStyle\(\(\) =>([\s\S]*?)\n  \}\)/g)];
      assert.ok(animated.length > 0);
      for (const [, body] of animated) {
        assert.doesNotMatch(body, /\b(width|height|left|top|margin\w*|padding\w*):/);
      }
    }
  });

  test('every sprite exists in all four sizes', () => {
    const names = [...read('src/components/throwableArt.ts').matchAll(/assets\/effects\/(\w+)\.png/g)].map((m) => m[1]);
    assert.ok(new Set(names).size >= 20);
    for (const name of names) {
      for (const size of ['', '@2x', '@3x', '@4x']) {
        assert.ok(fs.statSync(path.join(process.cwd(), `assets/effects/${name}${size}.png`))
          .size < 30_000);
      }
    }
  });
});

describe('Table throwables in online rooms', () => {
  beforeEach(() => mock.timers.enable({ apis: ['setTimeout'] }));
  afterEach(() => mock.timers.reset());

  test('my throw shows on my phone at once and is sent once, with everything the others need', () => {
    const { store, sent, hits, wait, now } = createTable(0, ROOM);
    wait(5000);
    assert.equal(store.throwAt('ali', 'egg'), true);
    assert.equal(store.getFlights().length, 1);
    assert.equal(sent.length, 1);
    const { id, ...rest } = sent[0];
    assert.deepEqual(rest, { v: 1, item: 'egg', from: 'me', to: 'ali', ts: now() });
    assert.deepEqual(parseThrowMessage(JSON.parse(JSON.stringify(sent[0]))), sent[0]);
    wait(flightMs);
    assert.equal(hits.length, 1);
    // Refused by the cooldown, so not sent either
    store.throwAt('sara', 'egg');
    assert.equal(sent.length, 1);
    wait(THROW_LIMITS.cooldownMs);
    store.throwAt('sara', 'egg');
    assert.notEqual(sent[1].id, id);
  });

  test('bot matches send nothing and listen to nothing', () => {
    const { store, sent, hits, wait } = createTable();
    store.throwAt('bot1', 'egg');
    store.receive(incoming(0, { from: 'bot1', to: 'p1' }));
    wait(60_000);
    assert.equal(sent.length, 0);
    assert.equal(hits.length, 1);
  });

  test('a throw by someone else shows for the target and for everyone watching, and is not sent on', () => {
    for (const to of ['me', 'sara']) {
      const { store, hits, sent, wait, now } = createTable(0, ROOM);
      store.receive(incoming(now(), { to }));
      wait(flightMs);
      assert.deepEqual(hits.map((hit) => [hit.from, hit.to, hit.item]), [['ali', to, 'egg']]);
      wait(60_000);
      assert.deepEqual([hits.length, sent.length], [1, 0]);
    }
  });

  test('broken messages, other versions and items added later are ignored without an error', () => {
    const good = incoming(0);
    assert.ok(parseThrowMessage(good));
    // Extra fields of a later version do no harm
    assert.ok(parseThrowMessage({ ...good, power: 9 }));
    const bad = [
      undefined, null, 'egg', 7, [], {},
      { ...good, item: 'item_of_2030' }, { ...good, item: 'toString' }, { ...good, item: undefined },
      { ...good, v: 2 }, { ...good, v: undefined },
      { ...good, id: '' }, { ...good, id: 5 }, { ...good, id: 'x'.repeat(101) },
      { ...good, from: 'me' }, { ...good, from: null }, { ...good, to: {} },
      { ...good, ts: 'now' }, { ...good, ts: NaN }, { ...good, ts: undefined },
    ];
    const { store, hits, wait } = createTable(0, ROOM);
    for (const payload of bad) {
      assert.equal(parseThrowMessage(payload), null, JSON.stringify(payload));
      store.receive(payload);
    }
    wait(60_000);
    assert.equal(hits.length, 0);
    assert.ok(THROW_ITEMS.some(({ id }) => id === 'egg'));
  });

  test('duplicates show once, also when the copy arrives after the next deal', () => {
    const { store, hits, wait, now } = createTable(0, ROOM);
    const message = incoming(now());
    store.receive(message);
    store.receive({ ...message });
    wait(10_000);
    store.receive({ ...message });
    store.resetMatch();
    store.receive({ ...message });
    wait(10_000);
    assert.equal(hits.length, 1);
  });

  test('late messages are dropped, whatever the clocks of the two phones say', () => {
    for (const clockGap of [0, 3_600_000, -3_600_000]) {
      const { store, hits, wait, now } = createTable(0, ROOM);
      wait(100_000);
      store.receive(incoming(now() + clockGap - 200));
      wait(20_000);
      store.receive(incoming(now() + clockGap - 200 - RECEIVE_LIMITS.maxLateMs - 1));
      wait(20_000);
      assert.equal(hits.length, 1, `late, clock gap ${clockGap}`);
      store.receive(incoming(now() + clockGap - 1500));
      wait(20_000);
      assert.equal(hits.length, 2, `a bit slow is fine, clock gap ${clockGap}`);
    }
  });

  test('throws from or at players who left, strangers and copies of myself are ignored', () => {
    const { store, hits, wait, now } = createTable(0, ROOM);
    store.setContext({ ...TABLE, ...ROOM, seats: [{ id: 'me' }, { id: 'sara' }, { id: 'omar' }] });
    store.receive(incoming(now(), { from: 'ali' }));
    store.receive(incoming(now(), { from: 'sara', to: 'ali' }));
    store.receive(incoming(now(), { from: 'stranger' }));
    store.receive(incoming(now(), { from: 'me', to: 'sara' }));
    wait(60_000);
    assert.equal(hits.length, 0);
    assert.equal(store.throwAt('ali', 'egg'), false);
  });

  test('a throw in the air vanishes when the thrower leaves', () => {
    const { store, hits, wait, now } = createTable(0, ROOM);
    store.receive(incoming(now()));
    store.setContext({ ...TABLE, ...ROOM, seats: [{ id: 'me' }, { id: 'sara' }] });
    assert.equal(store.getFlights().length, 0);
    wait(60_000);
    assert.equal(hits.length, 0);
  });

  test('a flood from one player is cut off without silencing the others', () => {
    const { store, hits, wait, now } = createTable(0, ROOM);
    for (let i = 0; i < 50; i++) store.receive(incoming(now()));
    store.receive(incoming(now(), { from: 'sara' }));
    wait(10_000);
    assert.deepEqual(hits.map(({ from }) => from), ['ali', 'sara']);

    for (let i = 0; i < 30; i++) {
      store.receive(incoming(now(), { to: ['me', 'sara', 'omar'][i % 3] }));
      wait(RECEIVE_LIMITS.minGapMs);
    }
    assert.equal(hits.filter(({ from }) => from === 'ali').length, RECEIVE_LIMITS.maxPerMatch);

    store.resetMatch();
    const before = hits.length;
    for (let i = 0; i < 20; i++) {
      store.receive(incoming(now()));
      wait(RECEIVE_LIMITS.minGapMs);
    }
    assert.equal(hits.length - before, RECEIVE_LIMITS.maxPerTarget);
  });

  test('a phone that sends too many bombs is cut off, its other items are not', () => {
    const { store, hits, wait, now } = createTable(0, ROOM);
    const allowed = getThrowItem('bomb').maxPerMatch! + RECEIVE_LIMITS.extraPerItem;
    for (let i = 0; i < 6; i++) {
      store.receive(incoming(now(), { item: 'bomb', to: ['me', 'sara', 'omar'][i % 3] }));
      wait(RECEIVE_LIMITS.minGapMs);
    }
    assert.equal(hits.length, allowed);
    store.receive(incoming(now(), { item: 'chappal' }));
    wait(5000);
    assert.equal(hits.length, allowed + 1);
  });

  test('gifts from others are counted apart from their pranks', () => {
    const { store, hits, wait, now } = createTable(0, ROOM);
    for (const item of ['egg', 'roses']) {
      for (let i = 0; i < 20; i++) {
        store.receive(incoming(now(), { item, to: ['me', 'sara', 'omar'][i % 3] }));
        wait(RECEIVE_LIMITS.minGapMs);
      }
      assert.equal(hits.filter((hit) => hit.item === item).length, RECEIVE_LIMITS.maxPerMatch, item);
    }
  });

  test('receiving limits never cut off a player who follows the normal rules', () => {
    assert.ok(RECEIVE_LIMITS.minGapMs < THROW_LIMITS.cooldownMs);
    assert.ok(RECEIVE_LIMITS.maxPerMatch >= THROW_LIMITS.maxPerMatch);
    assert.ok(RECEIVE_LIMITS.maxPerTarget >= THROW_LIMITS.maxPerTarget);
  });

  test('Show Throwables off hides other players, tells nobody, and my own throws still work', () => {
    const { store, hits, sent, wait, now } = createTable(0, { ...ROOM, showIncoming: false });
    store.receive(incoming(now()));
    store.receive(incoming(now(), { from: 'sara', to: 'omar' }));
    wait(10_000);
    assert.deepEqual([hits.length, sent.length], [0, 0]);
    store.throwAt('ali', 'egg');
    wait(flightMs);
    assert.deepEqual([hits.length, sent.length], [1, 1]);
  });

  test('switching the toggle off removes what others threw, but not my own throw', () => {
    const { store, wait, now } = createTable(0, ROOM);
    store.throwAt('sara', 'egg');
    store.receive(incoming(now()));
    wait(100);
    store.setContext({ ...TABLE, ...ROOM, showIncoming: false });
    assert.deepEqual(store.getFlights().map(({ from }) => from), ['me']);
  });

  test('nothing is shown while dealing, reconnecting or after the match', () => {
    const { store, hits, wait, now } = createTable(0, { ...ROOM, isAllowed: false });
    store.receive(incoming(now()));
    wait(60_000);
    assert.equal(hits.length, 0);
  });

  test('a taken-over seat can be hit but never throws back', () => {
    const seats = [{ id: 'me' }, { id: 'ali', isBot: true }];
    const { store, hits, sent, wait } = createTable(0, { ...ROOM, seats });
    store.throwAt('ali', 'egg');
    wait(60_000);
    assert.deepEqual([hits.length, sent.length], [1, 1]);
  });

  test('my throw always shows, even when the air is full', () => {
    const seats = [{ id: 'me' }, ...['a', 'b', 'c', 'd'].map((id) => ({ id }))];
    const { store, now } = createTable(0, { ...ROOM, seats });
    for (const from of ['a', 'b', 'c', 'd']) store.receive(incoming(now(), { from }));
    assert.equal(store.getFlights().length, MAX_FLIGHTS);
    assert.equal(store.throwAt('a', 'egg'), true);
    assert.equal(store.getFlights().length, MAX_FLIGHTS + 1);
  });
});

describe('The player_throw event', () => {
  afterEach(() => mock.restoreAll());

  /** The real service on a room channel that only records what happens. */
  function joinRoom(send: (args: any) => Promise<string> = async () => 'ok') {
    const handlers: Record<string, (args: any) => void> = {};
    const sent: any[] = [];
    const channel: any = {
      on: (type: string, { event }: { event: string }, handler: (args: any) => void) => {
        handlers[`${type}:${event}`] = handler;
        return channel;
      },
      subscribe: () => channel,
      send: (args: any) => {
        sent.push(args);
        return send(args);
      },
    };
    mock.method(supabase, 'channel', () => channel);
    const service = new MultiplayerService();
    (service as any).setupChannel('1234', false);
    (service as any).connectionStatus = 'connected';
    return { service, handlers, sent };
  }
  const message: ThrowMessage = { v: 1, id: 'a', item: 'egg', from: 'me', to: 'ali', ts: 1 };

  test('is a message of its own that carries no game state', async () => {
    const { service, sent } = joinRoom();
    await service.broadcastThrow(message);
    assert.deepEqual(sent, [{ type: 'broadcast', event: 'player_throw', payload: message }]);
  });

  test('is not sent without a connection, and a failed send is swallowed', async () => {
    mock.method(console, 'warn', () => {});
    const offline = joinRoom();
    (offline.service as any).connectionStatus = 'error';
    await offline.service.broadcastThrow(message);
    assert.equal(offline.sent.length, 0);
    await new MultiplayerService().broadcastThrow(message);
    const failing = joinRoom(async () => {
      throw new Error('network');
    });
    await assert.doesNotReject(failing.service.broadcastThrow(message));
  });

  test('reaches listeners only, until they unsubscribe, and never the game callbacks', () => {
    const { service, handlers } = joinRoom();
    const onGameStateUpdate = mock.fn();
    const onTauntReceived = mock.fn();
    service.setCallbacks({ onGameStateUpdate, onTauntReceived });
    const received: unknown[] = [];
    const unsubscribe = service.subscribeToThrows((payload) => received.push(payload));
    handlers['broadcast:player_throw']({ payload: message });
    handlers['broadcast:player_throw']({ payload: undefined });
    unsubscribe();
    handlers['broadcast:player_throw']({ payload: message });
    assert.deepEqual(received, [message, undefined]);
    assert.equal(onGameStateUpdate.mock.callCount() + onTauntReceived.mock.callCount(), 0);
  });

  test('the protected game code does not know about throwables', () => {
    const game = read('src/screens/GameScreen.tsx');
    const start = game.indexOf('const commitGameState = useCallback(');
    const commit = game.slice(start, game.indexOf('[resolvedOnlineUserId]', start));
    assert.ok(commit.length > 200);
    assert.doesNotMatch(commit, /throw(able|n|At|s)/i);
    assert.doesNotMatch(read('src/gameEngine.ts') + read('src/types.ts'), /throwable|player_throw/i);
  });
});
