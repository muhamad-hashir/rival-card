// src/services/__tests__/reviewService.test.ts - Unit tests for Store Review linking and throttled in-app review prompts
import { describe, test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  MARKET_REVIEW_URL,
  PLAY_STORE_REVIEW_URL,
  REVIEW_COOLDOWN_MS,
  __resetReviewStorageForTests,
  __setLastReviewPromptTimestampForTests,
  __setReviewDependenciesForTests,
  maybeRequestInAppReview,
  openStoreReviewPage,
} from '../reviewService';

describe('ReviewService (Play Store Deep Link & In-App Review Throttle)', () => {
  beforeEach(async () => {
    await __resetReviewStorageForTests();
    __setReviewDependenciesForTests({});
  });

  afterEach(async () => {
    __setReviewDependenciesForTests({});
    await __resetReviewStorageForTests();
  });

  test('openStoreReviewPage opens market:// URL first on Android', async () => {
    const opened: string[] = [];
    __setReviewDependenciesForTests({
      platformOs: 'android',
      linking: {
        openURL: async (url: string) => {
          opened.push(url);
        },
      },
    });

    const result = await openStoreReviewPage();
    assert.strictEqual(result, true);
    assert.deepStrictEqual(opened, [MARKET_REVIEW_URL]);
  });

  test('openStoreReviewPage falls back to HTTPS Play Store URL when market:// fails', async () => {
    const opened: string[] = [];
    __setReviewDependenciesForTests({
      platformOs: 'android',
      linking: {
        openURL: async (url: string) => {
          opened.push(url);
          if (url.startsWith('market://')) {
            throw new Error('No Activity found to handle Intent');
          }
        },
      },
    });

    const result = await openStoreReviewPage();
    assert.strictEqual(result, true);
    assert.deepStrictEqual(opened, [MARKET_REVIEW_URL, PLAY_STORE_REVIEW_URL]);
  });

  test('maybeRequestInAppReview requires >= 3 wins and honors 30-day AsyncStorage throttle', async () => {
    let requestCount = 0;
    __setReviewDependenciesForTests({
      storeReview: {
        hasAction: async () => true,
        isAvailableAsync: async () => true,
        requestReview: async () => {
          requestCount += 1;
        },
      },
    });

    // Below threshold (< 3 wins)
    assert.strictEqual(await maybeRequestInAppReview(2), false);
    assert.strictEqual(requestCount, 0);

    // At threshold (>= 3 wins) -> triggers review and stores timestamp
    assert.strictEqual(await maybeRequestInAppReview(3), true);
    assert.strictEqual(requestCount, 1);

    // Subsequent call within 30 days is throttled
    assert.strictEqual(await maybeRequestInAppReview(5), false);
    assert.strictEqual(requestCount, 1);

    // Simulate 31 days elapsed -> allowed again
    const staleTimestamp = Date.now() - (REVIEW_COOLDOWN_MS + 60_000);
    await __setLastReviewPromptTimestampForTests(staleTimestamp);
    assert.strictEqual(await maybeRequestInAppReview(5), true);
    assert.strictEqual(requestCount, 2);
  });

  test('maybeRequestInAppReview safely returns false when unavailable or throwing', async () => {
    let requestCount = 0;
    __setReviewDependenciesForTests({
      storeReview: {
        hasAction: async () => false,
        isAvailableAsync: async () => true,
        requestReview: async () => {
          requestCount += 1;
        },
      },
    });

    assert.strictEqual(await maybeRequestInAppReview(10), false);
    assert.strictEqual(requestCount, 0);

    __setReviewDependenciesForTests({
      storeReview: {
        hasAction: async () => true,
        isAvailableAsync: async () => true,
        requestReview: async () => {
          throw new Error('Play Core unavailable');
        },
      },
    });

    assert.strictEqual(await maybeRequestInAppReview(10), false);
  });

  test('app.json playStoreUrl and SettingsModal Rate & Review button are wired cleanly', () => {
    const appJson = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'app.json'), 'utf8'));
    assert.strictEqual(appJson.expo?.android?.playStoreUrl, PLAY_STORE_REVIEW_URL);

    const settingsModal = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/SettingsModal.tsx'),
      'utf8'
    );
    assert.ok(settingsModal.includes('openStoreReviewPage'));
    assert.ok(settingsModal.includes('Rate & Review'));
    assert.ok(settingsModal.includes('rate-review-btn'));
  });
});
