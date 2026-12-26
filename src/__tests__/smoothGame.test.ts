// src/__tests__/smoothGame.test.ts - Smooth dealing, fast buttons and nothing that can hang the game
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEAL_FLIGHT_MS,
  DEAL_POOL_SIZE,
  DEAL_ROUNDS,
  DEAL_STEP_MS,
  getDealDurationMs,
  getDealFlightIndex,
  getDealFrame,
  getDealLandMs,
  getDealtCount,
  getDealTurnProgress,
  getPoolFlight,
} from '../utils/dealing';
import { createMatchClockStore } from '../utils/matchClock';
import { waitAtMost } from '../utils/uiSchedule';
import { skipWhileHidden } from '../components/ui/skipWhileHidden';
import { audioService, getBgmRetryPause } from '../services/audioService';
import { settingsService } from '../services/settingsService';

const read = (file: string) => fs.readFileSync(path.resolve(process.cwd(), file), 'utf8');
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('Dealing', () => {
  for (const players of [2, 3, 4]) {
    test(`${players} players: every card flies once and lands before the deal is over`, () => {
      const flights = players * DEAL_ROUNDS;
      const order = new Set<number>();
      for (let seat = 0; seat < players; seat++) {
        for (let card = 0; card < DEAL_ROUNDS; card++) {
          order.add(getDealFlightIndex(seat, players, card));
          const land = getDealLandMs(seat, players, card);
          assert.equal(getDealtCount(land - 1, seat, players), card);
          assert.equal(getDealtCount(land, seat, players), card + 1);
          assert.ok(land < getDealDurationMs(players));
          assert.equal(getDealTurnProgress(land, land), 0);
          assert.equal(getDealTurnProgress(getDealDurationMs(players), land), 1);
        }
      }
      assert.equal(order.size, flights);
      assert.equal(getDealtCount(1e9, 0, players), DEAL_ROUNDS);
    });

    test(`${players} players: the few card views never miss or double a flight`, () => {
      const flights = players * DEAL_ROUNDS;
      // Never exactly on the moment a card leaves the deck or lands
      for (let clock = 1; clock <= getDealDurationMs(players); clock += 5) {
        const shown: number[] = [];
        for (let view = 0; view < DEAL_POOL_SIZE; view++) {
          const inAir = getPoolFlight(view, clock, flights);
          if (inAir) shown.push(inAir.flight);
        }
        const expected: number[] = [];
        for (let flight = 0; flight < flights; flight++) {
          const since = clock - flight * DEAL_STEP_MS;
          if (since > 0 && since < DEAL_FLIGHT_MS) expected.push(flight);
        }
        assert.deepEqual(shown.sort((a, b) => a - b), expected, `at ${clock} ms`);
      }
    });
  }

  test('a card starts on the deck and ends exactly in its place', () => {
    const deal = { startX: 10, startY: 20, targetX: 300, targetY: 200, targetScale: 0.6, targetRotation: 12, isTurned: false };
    const start = getDealFrame(deal, 0);
    const end = getDealFrame(deal, 1);
    assert.deepEqual([start.translateX, start.translateY, start.scale], [10, 20, 1]);
    for (const [value, target] of [
      [end.translateX, 300],
      [end.translateY, 200],
      [end.scale, 0.6],
      [end.rotation, 12],
    ]) {
      assert.ok(Math.abs(value - target) < 1e-6);
    }
  });

  test('the deal does not start again when the phone turns, and cannot get stuck', () => {
    const screen = read('src/screens/GameScreen.tsx');
    const start = screen.indexOf('const runDealingAnimation = useCallback(');
    const body = screen.slice(start, screen.indexOf('[deal, finishDealing]', start) + 25);
    assert.ok(body.includes('[deal, finishDealing]'), 'depends on nothing that changes with the window');
    assert.ok(!/windowWidth|windowHeight|setFlyingCards/.test(body));
    assert.ok(body.includes('finishDealing(nextDealId)'), 'a timer ends the deal if the animation does not');
  });
});

describe('Background music can never freeze the game', () => {
  test('waits longer after each refused try', () => {
    assert.deepEqual([0, 1, 2, 3, 4, 5, 50].map(getBgmRetryPause), [0, 1000, 2000, 4000, 8000, 8000, 8000]);
  });

  test('a phone that refuses to play is asked again only now and then', async () => {
    await settingsService.resetSettings();
    await wait(50); // the music service reacts to changed settings on its own
    let plays = 0;
    let report: (status: object) => void = () => {};
    const player = {
      addListener: (_: string, listener: typeof report) => {
        report = listener;
        return { remove: () => {} };
      },
      play: () => {
        plays++;
        // Before the fix this went round without end
        if (plays < 500) report({ isLoaded: true, playing: false });
      },
    };
    const service = audioService as any;
    const before = [service.currentBgmPlayer, service.currentBgmType, service.isBgmPaused, service.masterMuted];
    try {
      Object.assign(service, { currentBgmPlayer: player, currentBgmType: 'menu', isBgmPaused: false, masterMuted: false });
      service.attachBgmLoopSafety(player, 'menu');
      for (let i = 0; i < 20; i++) {
        report({ isLoaded: true, playing: false });
        await wait(10);
      }
      assert.equal(plays, 1);
      await wait(1100);
      assert.equal(plays, 2, 'and it does try again');
    } finally {
      [service.currentBgmPlayer, service.currentBgmType, service.isBgmPaused, service.masterMuted] = before;
    }
  });
});

describe('Buttons answer at once', () => {
  test('leaving waits for the network only for a moment', async () => {
    const startedAt = Date.now();
    await waitAtMost(new Promise(() => {}), 60);
    assert.ok(Date.now() - startedAt < 1000);
    await waitAtMost(Promise.resolve(), 60_000);
    await assert.rejects(waitAtMost(Promise.reject(new Error('no')), 60));
    const screen = read('src/screens/GameScreen.tsx');
    assert.equal(screen.split('waitAtMost(multiplayerService.leaveRoom(), LEAVE_ROOM_WAIT_MS)').length - 1, 3);
  });

  test('Play Online opens before the internet check', () => {
    const home = read('src/screens/HomeScreen.tsx');
    const press = home.slice(home.indexOf('const handlePressOnlineMultiplayer'), home.indexOf('const handlePressHowToPlay'));
    assert.ok(press.indexOf('setIsLobbyModalOpen(true)') < press.indexOf('ensureOnline('));
    assert.ok(press.includes('if (!canProceed) setIsLobbyModalOpen(false)'));
  });

  test('a closed popup is not drawn again, an open or closing one is', () => {
    const popup = skipWhileHidden((_: { visible: boolean }) => null) as any;
    assert.equal(popup.compare({ visible: false }, { visible: false }), true);
    assert.equal(popup.compare({ visible: false }, { visible: true }), false);
    assert.equal(popup.compare({ visible: true }, { visible: true }), false);
    assert.equal(popup.compare({ visible: true }, { visible: false }), false);
  });

  test('the online lobby is never skipped: it keeps listening while it is closed', () => {
    for (const file of ['src/screens/HomeScreen.tsx', 'src/screens/GameScreen.tsx']) {
      assert.ok(!read(file).includes('skipWhileHidden(MultiplayerLobbyModal'), file);
    }
  });

  test('store buttons run the newest handler, because equal cards are not drawn again', () => {
    const shop = read('src/components/ShopModal.tsx');
    assert.ok(!/onPress: \(\) => handle/.test(shop));
    for (const name of ['handleBuyItem', 'handleEquipItem', 'handleEquipProgressionAvatar']) {
      assert.ok(shop.includes(`latest.current.${name}(item)`), name);
    }
  });
});

describe('Match clock', () => {
  test('tells the screen only when the shown second changes', () => {
    const clock = createMatchClockStore(180_000);
    let told = 0;
    const stop = clock.subscribe(() => told++);
    for (let ms = 180_000; ms >= 170_000; ms -= 250) clock.set(ms);
    assert.equal(told, 10);
    assert.equal(clock.get(), 170_000);
    clock.set(0);
    assert.equal(clock.get(), 0);
    stop();
    clock.set(5000);
    assert.equal(told, 11);
  });
});

test('the match itself counts with the exact time, not the shown seconds', () => {
  const screen = read('src/screens/GameScreen.tsx');
  assert.ok(screen.includes('matchRemainingRef = useRef<number>(initialMatchMs)'));
  assert.ok(!screen.includes('matchClock.get()'));
});

describe('Change between home and match', () => {
  test('the curtain never blocks touches and always opens again', () => {
    const curtain = read('src/components/ScreenCurtain.tsx');
    assert.ok(curtain.includes('pointerEvents="none"'));
    assert.equal(curtain.split('finally {').length - 1, 2);
    assert.ok(read('App.tsx').includes('{curtain}'));
  });
});
