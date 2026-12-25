// src/__tests__/homeLayout.test.ts - The comic home screen fits every phone
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DOCK_BUTTON,
  formatBalance,
  getHomeLayout,
  HEADER_HEIGHT,
  LOGO_ASPECT,
  MODE_BUTTON,
} from '../utils/homeLayout';

const read = (file: string) => fs.readFileSync(path.join(process.cwd(), file), 'utf8');

// width, height, top inset, bottom inset
const PHONES = [
  [320, 568, 20, 0],
  [360, 592, 24, 0],
  [360, 640, 24, 0],
  [360, 640, 24, 48],
  [360, 800, 32, 24],
  [375, 667, 20, 0],
  [393, 852, 59, 34],
  [412, 915, 40, 48],
  [480, 1040, 40, 24],
  [600, 960, 24, 24],
  [800, 1280, 24, 48],
] as const;

describe('Home screen layout', () => {
  test('header, logo and all buttons fit without overlapping on every size', () => {
    for (const [w, h, top, bottom] of PHONES) {
      const l = getHomeLayout(w, h, top, bottom);
      const used =
        l.headerTop + HEADER_HEIGHT * l.header + l.logoWidth * LOGO_ASPECT + l.controlsHeight + l.bottomSpace;
      assert.ok(used <= h, `${w}x${h}: needs ${used.toFixed(0)}`);
      assert.ok(l.headerTop >= top && l.bottomSpace >= bottom, `${w}x${h} respects the safe area`);
      // Online arrows reach 44 design pixels past the buttons
      assert.ok((MODE_BUTTON.width + 88) * l.column <= w - 20, `${w}x${h} fits across`);
      assert.ok((332 + 288) * l.header + 76 * l.decor <= w, `${w}x${h} header fits across`);
    }
  });

  test('buttons stay large enough to tap, including the raised dock icon', () => {
    for (const [w, h, top, bottom] of PHONES) {
      const { column, logoWidth } = getHomeLayout(w, h, top, bottom);
      if (w >= 360) assert.ok(MODE_BUTTON.height * column >= 43, `${w}x${h} modes`);
      if (w >= 360) assert.ok((DOCK_BUTTON.height + DOCK_BUTTON.iconRise) * column >= 44, `${w}x${h} dock`);
      assert.ok(logoWidth >= 150, `${w}x${h} logo ${logoWidth.toFixed(0)}`);
    }
  });

  test('a window still in landscape after a match gives the portrait layout', () => {
    assert.deepStrictEqual(getHomeLayout(800, 360, 24, 0), getHomeLayout(360, 800, 24, 0));
  });

  test('the logo is centered in the room between the header and the buttons', () => {
    for (const [w, h, top, bottom] of PHONES) {
      const l = getHomeLayout(w, h, top, bottom);
      const half = (l.logoWidth * LOGO_ASPECT) / 2;
      const above = l.logoCenterY - half - (l.headerTop + HEADER_HEIGHT * l.header);
      const below = h - l.controlsHeight - l.bottomSpace - (l.logoCenterY + half);
      assert.ok(above >= 0 && Math.abs(above - below) < 0.01, `${w}x${h}: ${above.toFixed(1)} and ${below.toFixed(1)}`);
    }
  });

  test('balances stay short and never show more than the player has', () => {
    assert.strictEqual(formatBalance(0), '0');
    assert.strictEqual(formatBalance(738), '738');
    assert.strictEqual(formatBalance(9999), '9999');
    assert.strictEqual(formatBalance(10_000), '10K');
    assert.strictEqual(formatBalance(12_399), '12.3K');
    assert.strictEqual(formatBalance(999_999), '999K');
    assert.strictEqual(formatBalance(1_250_000), '1.2M');
  });

  test('nothing is shown for features that do not exist: no sale tag, no quests', () => {
    const home = read('src/screens/HomeScreen.tsx');
    assert.match(home, /SHOW_STORE_SALE_TAG = false;/);
    assert.doesNotMatch(home, /daily.?quests|questsRibbon|coming soon/i);
    assert.doesNotMatch(read('App.tsx'), /sale-tag|ribbon-quests|chest\.png/);
  });

  test('coin and gem buttons open the shop on their own packs, and Store opens as before', () => {
    const home = read('src/screens/HomeScreen.tsx');
    assert.match(home, /renderBalance\('coins', coins, ART\.coin, handlePressCoins\)/);
    assert.match(home, /renderBalance\('gems', gems, ART\.gem, handlePressGems\)/);
    assert.match(home, /setShopEntry\(\{ category: 'currency', packs \}\)/);
    assert.match(home, /setShopEntry\(\{ category: 'card_backs' \}\)/);
    assert.match(home, /initialCategory=\{shopEntry\.category\}\s+initialPacks=\{shopEntry\.packs\}/);
    assert.match(home, /require\('\.\.\/\.\.\/assets\/logo\.png'\)/);
  });
});
