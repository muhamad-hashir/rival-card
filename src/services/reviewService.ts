// src/services/reviewService.ts - Play Store Review Linker & Throttled Native In-App Review Helper
import AsyncStorage from '@react-native-async-storage/async-storage';
import type * as StoreReviewNamespace from 'expo-store-review';
import { playerProfileService } from './playerProfileService';

export const ANDROID_PACKAGE_ID = 'com.hashir.rivalcard';
export const MARKET_REVIEW_URL = `market://details?id=${ANDROID_PACKAGE_ID}`;
export const PLAY_STORE_REVIEW_URL = `https://play.google.com/store/apps/details?id=${ANDROID_PACKAGE_ID}`;

export const REVIEW_LAST_PROMPT_KEY = '@rivalcard:last_review_prompt_at';
export const REVIEW_COOLDOWN_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
export const REVIEW_MIN_WINS = 3;

export interface StoreReviewLike {
  isAvailableAsync: typeof StoreReviewNamespace.isAvailableAsync;
  hasAction: typeof StoreReviewNamespace.hasAction;
  requestReview: typeof StoreReviewNamespace.requestReview;
  storeUrl?: typeof StoreReviewNamespace.storeUrl;
}

export interface LinkingLike {
  openURL: (url: string) => Promise<unknown>;
  canOpenURL?: (url: string) => Promise<boolean>;
}

const memoryStore: Record<string, string> = {};

let testStoreReviewOverride: StoreReviewLike | null = null;
let testLinkingOverride: LinkingLike | null = null;
let testPlatformOsOverride: string | null = null;

/**
 * Allows unit tests to inject mock native Linking / StoreReview implementations.
 */
export function __setReviewDependenciesForTests(overrides: {
  storeReview?: StoreReviewLike | null;
  linking?: LinkingLike | null;
  platformOs?: string | null;
}): void {
  testStoreReviewOverride = overrides.storeReview ?? null;
  testLinkingOverride = overrides.linking ?? null;
  testPlatformOsOverride = overrides.platformOs ?? null;
}

export async function __resetReviewStorageForTests(): Promise<void> {
  delete memoryStore[REVIEW_LAST_PROMPT_KEY];
  try {
    await AsyncStorage.removeItem(REVIEW_LAST_PROMPT_KEY);
  } catch {
    // ignore storage errors in test environments
  }
}

export async function __setLastReviewPromptTimestampForTests(ts: number): Promise<void> {
  await writeLastPromptTimestamp(ts);
}

function getPlatformOS(): string {
  if (testPlatformOsOverride !== null) return testPlatformOsOverride;
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const rn = require('react-native');
    return rn?.Platform?.OS ?? 'android';
  } catch {
    return 'node';
  }
}

function getLinkingModule(): LinkingLike | null {
  if (testLinkingOverride) return testLinkingOverride;
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const rn = require('react-native');
    if (rn?.Linking && typeof rn.Linking.openURL === 'function') {
      return rn.Linking as LinkingLike;
    }
  } catch {
    // React Native unavailable (e.g., Node test runner)
  }
  return null;
}

function getStoreReviewModule(): StoreReviewLike | null {
  if (testStoreReviewOverride) return testStoreReviewOverride;
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('expo-store-review');
    if (
      mod &&
      typeof mod.hasAction === 'function' &&
      typeof mod.isAvailableAsync === 'function' &&
      typeof mod.requestReview === 'function'
    ) {
      return mod as StoreReviewLike;
    }
  } catch {
    // expo-store-review unavailable in this runtime
  }
  return null;
}

async function readLastPromptTimestamp(): Promise<number | null> {
  try {
    const raw = (await AsyncStorage.getItem(REVIEW_LAST_PROMPT_KEY)) ?? memoryStore[REVIEW_LAST_PROMPT_KEY];
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  } catch {
    const fallback = memoryStore[REVIEW_LAST_PROMPT_KEY];
    const parsed = fallback ? Number(fallback) : NaN;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }
}

async function writeLastPromptTimestamp(ts: number): Promise<void> {
  const encoded = String(ts);
  memoryStore[REVIEW_LAST_PROMPT_KEY] = encoded;
  try {
    await AsyncStorage.setItem(REVIEW_LAST_PROMPT_KEY, encoded);
  } catch {
    // ignore storage failures
  }
}

/**
 * Opens Rival Card's Google Play listing directly (`market://` deep link first),
 * seamlessly falling back to the HTTPS Play Store URL when `market://` is unavailable.
 */
export async function openStoreReviewPage(): Promise<boolean> {
  const linking = getLinkingModule();
  if (!linking) return false;

  const platformOs = getPlatformOS();
  if (platformOs !== 'web') {
    try {
      await linking.openURL(MARKET_REVIEW_URL);
      return true;
    } catch {
      // Fall back to HTTPS Play Store URL if market:// scheme cannot be opened
    }
  }

  try {
    await linking.openURL(PLAY_STORE_REVIEW_URL);
    return true;
  } catch {
    return false;
  }
}

/**
 * Requests a native in-app review if supported, configured (`hasAction`), the
 * player has at least 3 wins, and at least 30 days have elapsed since the last prompt.
 */
export async function maybeRequestInAppReview(winsCount?: number): Promise<boolean> {
  try {
    const totalWins =
      typeof winsCount === 'number'
        ? winsCount
        : (await playerProfileService.getProfile())?.stats?.wins ?? 0;

    if (totalWins < REVIEW_MIN_WINS) {
      return false;
    }

    const lastPromptAt = await readLastPromptTimestamp();
    const now = Date.now();
    if (lastPromptAt !== null && now - lastPromptAt < REVIEW_COOLDOWN_MS) {
      return false;
    }

    const storeReview = getStoreReviewModule();
    if (!storeReview) {
      return false;
    }

    const [hasAction, isAvailable] = await Promise.all([
      storeReview.hasAction(),
      storeReview.isAvailableAsync(),
    ]);

    if (!hasAction || !isAvailable) {
      return false;
    }

    await writeLastPromptTimestamp(now);
    await storeReview.requestReview();
    return true;
  } catch {
    return false;
  }
}
