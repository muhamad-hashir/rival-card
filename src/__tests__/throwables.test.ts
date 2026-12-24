// src/__tests__/throwables.test.ts - Table throwables: limits, tray, bot revenge, online rooms, layout and wiring
import { afterEach, beforeEach, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  BOT_REVENGE,
  MAX_FLIGHTS,
  RECEIVE_LIMITS,
  THROW_ITEMS,
  THROW_LIMITS,
  THROW_TIMING,
  THROW_TRAY,
} from '../constants/throwables';
import { MultiplayerService } from '../services/multiplayerService';
import { DEFAULT_SETTINGS, settingsService, SETTINGS_STORAGE_KEY } from '../services/settingsService';
import { soundService } from '../services/soundService';
import { supabase } from '../services/supabase';
import {
  areThrowablesAllowed,
  getBotRevengeDelayMs,
  getFlightPath,
  getFuseBox,
  getSplatBox,
  getStarsBox,
  getThrowFrame,
  getThrowItem,
  getTrayLayout,
  parseThrowMessage,
  ThrowStore,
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

  test('only the bot that was hit throws back, once, and its egg does not start a fight', () => {
    const { store, hits, wait } = createTable(0);
    store.throwAt('bot2', 'egg');
    wait(flightMs);
    wait(BOT_REVENGE.delayMinMs);
    wait(flightMs);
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
    assert.deepEqual(THROW_ITEMS.map(({ id }) => id), ['egg', 'tomato', 'chappal', 'bomb']);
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
    assert.doesNotMatch(read('src/services/soundService.ts'), /soundCache\.set\('(squish|slap|fuse|boom)'/);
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

  test('all items share cooldown and limits, and bombs have their own limit on top', () => {
    const { store, wait } = createTable();
    const seats = ['bot1', 'bot2', 'bot3'];
    for (const seat of seats) {
      assert.equal(store.throwAt(seat, 'bomb'), true);
      assert.equal(store.throwAt(seat, 'egg'), false, 'one cooldown for all');
      wait(THROW_LIMITS.cooldownMs);
    }
    assert.equal(store.hasItemLeft('bomb'), false);
    assert.equal(store.throwAt('bot1', 'bomb'), false);
    for (let i = 3; i < THROW_LIMITS.maxPerMatch; i++) {
      const item = (['egg', 'tomato', 'chappal'] as const)[i % 3];
      assert.equal(store.throwAt(seats[i % 3], item), true, `${i}`);
      wait(THROW_LIMITS.cooldownMs);
    }
    for (const { id } of THROW_ITEMS) assert.equal(store.throwAt('bot2', id), false);
    store.resetMatch();
    assert.equal(store.throwAt('bot1', 'bomb'), true, 'a new match starts fresh');
  });

  test('a bot throws back any item', () => {
    THROW_ITEMS.forEach(({ id }, index) => {
      const rolls = [0, 0, (index + 0.5) / THROW_ITEMS.length];
      const { store, hits, wait } = createTable(0, {}, { rng: () => rolls.shift() ?? 0.99 });
      store.throwAt('bot1', 'egg');
      for (const ms of [flightMs, BOT_REVENGE.delayMaxMs, 5000]) wait(ms);
      assert.deepEqual(hits.map(({ from, item }) => [from, item]), [['p1', 'egg'], ['bot1', id]]);
    });
  });

  test('the tray stays inside the seat panels and shows that there is more', () => {
    // The side panel is 86 wide, the top panel at least 132
    const side = getTrayLayout('side', THROW_ITEMS.length);
    assert.deepEqual([side.width <= 86, side.height], [true, 85]);
    const top = getTrayLayout('top', THROW_ITEMS.length);
    assert.ok(top.width <= 132);
    const { gap, padding, border } = THROW_TRAY;
    const edgeOfNext = top.width - (padding + border) * 2 - 3 * (top.cell + gap);
    assert.ok(edgeOfNext >= top.cell * 0.4 && edgeOfNext < top.cell, `${edgeOfNext}`);
    // Shorter when the hand and RIVAL! are near, but always one row
    assert.equal(getTrayLayout('side', 4, 70).height, 70);
    assert.equal(getTrayLayout('side', 4, 10).height, 46);
    for (const count of [1, 2, 5, 12]) {
      assert.ok(getTrayLayout('side', count).width <= 86 && getTrayLayout('side', count).height <= 85);
      assert.ok(getTrayLayout('top', count).width <= 132);
    }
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
    assert.ok(names.length >= 14);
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
