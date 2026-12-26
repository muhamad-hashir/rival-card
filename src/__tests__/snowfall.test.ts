// src/__tests__/snowfall.test.ts - Festive snowfall season, flake layout, saved setting and wiring
import { describe, test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  CLUSTER_SIZE,
  createClusters,
  FLAKE_COUNTS,
  FLAKES_PER_CLUSTER,
  isLowEndDevice,
  isSnowSeason,
} from '../utils/snowfall';
import { settingsService } from '../services/settingsService';

const read = (file: string) => fs.readFileSync(path.join(process.cwd(), file), 'utf8');

describe('Festive snowfall', () => {
  beforeEach(async () => {
    await settingsService.resetSettings();
  });

  test('season runs 15 Dec to 30 Jan, both days included, across the new year', () => {
    const on = [
      new Date(2026, 11, 15, 0, 0),
      new Date(2026, 11, 31, 23, 59),
      new Date(2027, 0, 1, 0, 0),
      new Date(2027, 0, 30, 23, 59),
    ];
    const off = [
      new Date(2026, 11, 14, 23, 59),
      new Date(2027, 0, 31, 0, 0),
      new Date(2027, 1, 15),
      new Date(2027, 6, 1),
      new Date(2026, 10, 30),
    ];
    for (const d of on) assert.strictEqual(isSnowSeason(d), true, d.toString());
    for (const d of off) assert.strictEqual(isSnowSeason(d), false, d.toString());
  });

  test('matches use fewer flakes than home, and cheaper phones fewer still', () => {
    const { home, game } = FLAKE_COUNTS;
    assert.ok(home.standard >= 70 && home.standard <= 80);
    assert.ok(game.standard < home.standard);
    assert.strictEqual(home.lowEnd, home.standard / 2);
    assert.strictEqual(game.lowEnd, game.standard / 2);
    for (const count of [home.standard, home.lowEnd, game.standard, game.lowEnd]) {
      assert.strictEqual(count % FLAKES_PER_CLUSTER, 0);
    }

    assert.strictEqual(isLowEndDevice('android', 28, 3), true);
    assert.strictEqual(isLowEndDevice('android', 34, 2), true);
    assert.strictEqual(isLowEndDevice('android', 34, 2.75), false);
    assert.strictEqual(isLowEndDevice('ios', 18, 2), false);
  });

  test('snow is mostly snowflakes with a few dots, varied and spread over the whole screen', () => {
    for (const { standard, lowEnd } of Object.values(FLAKE_COUNTS)) {
      for (const count of [standard, lowEnd]) {
        const clusters = createClusters(count);
        const flakes = clusters.flatMap((c) => c.flakes);
        assert.strictEqual(flakes.length, count);
        assert.strictEqual(clusters.length, count / FLAKES_PER_CLUSTER);

        const dots = flakes.filter((f) => f.shape === 'dot').length;
        assert.ok(dots > 0 && dots <= count / 3);
        assert.ok(new Set(flakes.map((f) => f.size)).size >= 8);
        assert.ok(new Set(clusters.map((c) => c.speed)).size >= 3);
        assert.ok(clusters.some((c) => c.spin > 0) && clusters.some((c) => c.spin < 0));

        for (const f of flakes) {
          assert.ok(f.opacity >= 0.8 && f.opacity <= 1);
          // Stays inside the turning circle at any angle, so it never pops in or out of view
          const half = f.size / 2;
          const fromCentre = Math.hypot(
            f.left + half - CLUSTER_SIZE / 2,
            f.top + half - CLUSTER_SIZE / 2
          );
          assert.ok(fromCentre + half * Math.SQRT2 <= CLUSTER_SIZE / 2 + 0.01);
        }
        for (const key of ['x', 'phase'] as const) {
          const thirds = new Set(clusters.map((c) => Math.floor(c[key] * 3)));
          assert.strictEqual(thirds.size, 3, `${key} covers the screen with ${count} flakes`);
        }
      }
    }
  });

  test('the number of clusters on screen stays steady instead of coming in waves', () => {
    for (const [height, count] of [
      [844, FLAKE_COUNTS.home.standard],
      [390, FLAKE_COUNTS.game.standard],
      [390, FLAKE_COUNTS.game.lowEnd],
    ]) {
      const clusters = createClusters(count);
      const travel = height + CLUSTER_SIZE;
      for (let t = 0; t < 600; t += 0.5) {
        const visible = clusters.filter((c) => {
          const centre = ((c.phase * travel + t * c.speed) % travel) - CLUSTER_SIZE / 2;
          return centre > 0 && centre < height;
        }).length;
        assert.ok(visible >= clusters.length * 0.6, `${visible} of ${clusters.length} at ${t}s`);
      }
    }
  });

  test('an uneven flake count still gives exactly that many flakes', () => {
    const total = createClusters(10).reduce((sum, c) => sum + c.flakes.length, 0);
    assert.strictEqual(total, 10);
  });

  test('settings saved before this feature keep their values and get snowfall on', async () => {
    // JSON drops undefined keys, so this stores exactly what an older version would have saved
    await settingsService.updateSettings({ fastBots: true, snowfallEnabled: undefined });
    const loaded = await settingsService.getSettings(true);
    assert.strictEqual(loaded.snowfallEnabled, true);
    assert.strictEqual(loaded.fastBots, true);
  });

  test('turning snowfall off is saved', async () => {
    await settingsService.updateSetting('snowfallEnabled', false);
    const reloaded = await settingsService.getSettings(true);
    assert.strictEqual(reloaded.snowfallEnabled, false);
  });

  test('overlay ignores touches, stays out of game logic and sits behind the screen content', () => {
    const overlay = read('src/components/SnowfallOverlay.tsx');
    assert.match(overlay, /pointerEvents="none"/);
    assert.doesNotMatch(overlay, /setTimeout|setInterval|zIndex|elevation/);
    assert.doesNotMatch(overlay, /adService|supabase|gameEngine|playerProfileService/i);

    const game = read('src/screens/GameScreen.tsx');
    const snowAt = game.indexOf('<SnowfallOverlay scene="game" paused={gameState.isGameOver} />');
    assert.ok(snowAt > game.indexOf('style={styles.scenicOverlay}'));
    assert.ok(snowAt < game.indexOf('<View style={styles.container}>'));

    const home = read('src/screens/HomeScreen.tsx');
    const homeSnowAt = home.indexOf('<SnowfallOverlay scene="home" paused={isShopOpen} />');
    assert.ok(homeSnowAt > home.indexOf('<ComicBackdrop layout={layout}>'));
    assert.ok(homeSnowAt < home.indexOf('</ComicBackdrop>'));
    assert.ok(homeSnowAt < home.indexOf('styles.topHeaderContainer'));

    const settings = read('src/components/SettingsModal.tsx');
    assert.match(settings, /isSnowSeason\(new Date\(\)\)/);
    assert.match(settings, /showSnowfallToggle &&\s+renderToggle\(\s*'snowfallEnabled'/);
  });
});
