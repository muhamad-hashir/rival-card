// src/services/adService.ts - Non-intrusive Google AdMob Rewarded & Interstitial Ad Manager
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { GameMode, SeriesState } from '../types';
import {
  AwardRewardsResult,
  playerProfileService,
  PlayerProfile,
} from './playerProfileService';
import { getGoogleMobileAdsModule, isExpoGoRuntime } from './googleMobileAdsLoader';
import type { AdInstanceLike, MobileAdsModuleLike } from './googleMobileAdsTypes';

export type { AdInstanceLike, MobileAdsModuleLike };
export { getGoogleMobileAdsModule, isExpoGoRuntime };

function getPlatformOS(): string {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const rn = require('react-native');
    return rn?.Platform?.OS ?? 'node';
  } catch {
    return 'node';
  }
}

export const ADMOB_TEST_ANDROID_APP_ID = 'ca-app-pub-3940256099942544~3347511713';
export const ADMOB_TEST_REWARDED_ID = 'ca-app-pub-3940256099942544/5224354917';
export const ADMOB_TEST_INTERSTITIAL_ID = 'ca-app-pub-3940256099942544/1033173712';

/**
 * Feature flag disabling interstitial ads for initial launch while keeping all
 * interstitial pacing, loss-streak, and room-series code intact to re-enable later.
 */
export const ENABLE_INTERSTITIAL_ADS = false;

export const REWARDED_AD_COIN_PAYOUT = 100;
export const POST_MATCH_REWARDED_FALLBACK_MIN_COINS = 25;
export const REWARDED_WAIT_TIMEOUT_MS = 4000;
export const REWARDED_RETRY_BACKOFF_MS = [3000, 8000, 20000] as const;
export const MAX_REWARDED_LOAD_RETRIES = 3;
export const MAX_SHOP_REWARDED_ADS_PER_DAY = 5;
export const MAX_POST_MATCH_REWARDED_ADS_PER_DAY = 6;
export const MAX_REWARDED_ADS_PER_DAY = MAX_SHOP_REWARDED_ADS_PER_DAY;
export const MAX_TOTAL_REWARDED_ADS_PER_DAY =
  MAX_SHOP_REWARDED_ADS_PER_DAY + MAX_POST_MATCH_REWARDED_ADS_PER_DAY;
export const REWARDED_COOLDOWN_WINDOW_MS = 24 * 60 * 60 * 1000;
export const INTERSTITIAL_MATCH_INTERVAL = 3;

export function getMaxRewardedAdsPerDay(placement: RewardedAdPlacement = 'shop'): number {
  return placement === 'post_match'
    ? MAX_POST_MATCH_REWARDED_ADS_PER_DAY
    : MAX_SHOP_REWARDED_ADS_PER_DAY;
}

export const REWARDED_SHOP_TIMESTAMPS_STORAGE_KEY = '@rivalcard:rewarded_ad_timestamps_shop';
export const REWARDED_POST_MATCH_TIMESTAMPS_STORAGE_KEY =
  '@rivalcard:rewarded_ad_timestamps_post_match';
export const REWARDED_TIMESTAMPS_STORAGE_KEY = REWARDED_SHOP_TIMESTAMPS_STORAGE_KEY;
export const COMPLETED_MATCHES_AD_STORAGE_KEY = '@rivalcard:completed_matches_for_ads';
export const CONSECUTIVE_LOSSES_AD_STORAGE_KEY = '@rivalcard:consecutive_losses_for_ads';
export const LOSS_STREAK_RECOVERY_THRESHOLD = 2;
export const LOSS_STREAK_AD_SUPPRESS_THRESHOLD = 3;

export type RewardedAdPlacement = 'shop' | 'post_match';

const FALLBACK_AD_EVENT_TYPES = {
  LOADED: 'loaded',
  ERROR: 'error',
  OPENED: 'opened',
  CLOSED: 'closed',
} as const;

const FALLBACK_REWARDED_EVENT_TYPES = {
  LOADED: 'rewarded_loaded',
  EARNED_REWARD: 'rewarded_earned_reward',
} as const;

export interface RewardedAdCooldownStatus {
  placement: RewardedAdPlacement;
  canWatch: boolean;
  watchedToday: number;
  remainingWatches: number;
  maxPerDay: number;
  nextAvailableInMs: number;
}

export interface RewardedAdResult {
  shown: boolean;
  rewarded: boolean;
  coinsAwarded: number;
  xpAwarded?: number;
  profile?: PlayerProfile;
  bonusAwardResult?: AwardRewardsResult;
  cooldownStatus: RewardedAdCooldownStatus;
  reason?: 'rewarded' | 'cooldown' | 'unavailable' | 'dismissed_early' | 'not_winner' | 'error';
  message: string;
}

export interface DoubleMatchRewardInput {
  baseCoins?: number;
  baseXp?: number;
}

export interface DoubleMatchRewardBonus {
  bonusCoins: number;
  bonusXp: number;
  usedFallbackMinimum: boolean;
}

/**
 * Computes the 2x Match Rewards bonus (matching duplicate Coins & XP earned in the match,
 * with a clean fallback minimum coin reward if the mode awarded 0 base coins).
 */
export function computeDoubleMatchRewardBonus(
  input?: DoubleMatchRewardInput
): DoubleMatchRewardBonus {
  const safeBaseCoins =
    typeof input?.baseCoins === 'number' && Number.isFinite(input.baseCoins)
      ? Math.max(0, Math.floor(input.baseCoins))
      : 0;
  const safeBaseXp =
    typeof input?.baseXp === 'number' && Number.isFinite(input.baseXp)
      ? Math.max(0, Math.floor(input.baseXp))
      : 0;

  const usedFallbackMinimum = safeBaseCoins <= 0;
  const bonusCoins = usedFallbackMinimum
    ? POST_MATCH_REWARDED_FALLBACK_MIN_COINS
    : safeBaseCoins;

  return {
    bonusCoins,
    bonusXp: safeBaseXp,
    usedFallbackMinimum,
  };
}

/**
 * Post-match "Watch Ad for 2x Rewards" is strictly shown when the local player won
 * the match and hidden completely on losses or ties.
 */
export function shouldShowPostMatchDoubleRewardButton(input: {
  isWinner: boolean;
  winnerId?: string | null;
  isTie?: boolean;
}): boolean {
  return Boolean(input.isWinner && !input.isTie && input.winnerId);
}

export interface InterstitialCheckResult {
  shown: boolean;
  completedMatchesCount: number;
  shouldShow: boolean;
  reason?: 'interstitials_disabled';
  skippedReason?:
    | 'tutorial'
    | 'interval'
    | 'room_series_in_progress'
    | 'loss_streak_guard'
    | 'interstitials_disabled'
    | 'not_loaded'
    | 'unavailable'
    | 'error';
}

export interface RecordCompletedMatchOptions {
  isTutorial?: boolean;
  isWinner?: boolean;
  wasRecoveryBotMatch?: boolean;
  /**
   * True for Online Room matches (multiplayer room series with 2-4 players, non-Quick-Match).
   * Room matches do not increment the 3-match counter, do not update consecutive losses or
   * recovery bot triggers, and are never blocked by the 3-loss suppression guard.
   */
  isOnlineRoom?: boolean;
  /**
   * For `isOnlineRoom` matches: true only when the entire room series finishes (final match
   * completed, series ended early, or single-game room concluded). When false, no interstitial
   * is queued between individual room games.
   */
  isSeriesComplete?: boolean;
}

export interface MatchAdContextInput {
  gameMode: GameMode;
  isQuickMatch: boolean;
  isTutorial?: boolean;
  isGameOver: boolean;
  isRecoveryMatch?: boolean;
  seriesState?: Pick<
    SeriesState,
    | 'isPrivateSeries'
    | 'currentMatchNumber'
    | 'totalMatches'
    | 'seriesCompleted'
    | 'seriesEndedEarly'
  > | null;
}

export interface MatchAdContext {
  isOnlineRoom: boolean;
  isSeriesComplete: boolean;
  canShowPendingInterstitialOnExit: boolean;
}

/**
 * Classifies whether a match belongs to an Online Room series (2-4 players) vs Solo/Quick Match,
 * whether the entire room series has finished, and whether an exit/rematch transition is eligible
 * to display a queued post-match interstitial.
 */
export function resolveMatchAdContext(input: MatchAdContextInput): MatchAdContext {
  if (input.isTutorial) {
    return {
      isOnlineRoom: false,
      isSeriesComplete: false,
      canShowPendingInterstitialOnExit: false,
    };
  }

  const isOnlineRoom = input.gameMode === 'multiplayer' && !input.isQuickMatch;
  if (!isOnlineRoom) {
    return {
      isOnlineRoom: false,
      isSeriesComplete: false,
      canShowPendingInterstitialOnExit: input.isGameOver,
    };
  }

  const series = input.seriesState;
  const isSeriesComplete = !series?.isPrivateSeries
    ? true
    : Boolean(series.seriesEndedEarly) ||
      Boolean(series.seriesCompleted) ||
      series.currentMatchNumber >= series.totalMatches;

  return {
    isOnlineRoom: true,
    isSeriesComplete,
    canShowPendingInterstitialOnExit: input.isGameOver && isSeriesComplete,
  };
}

const memoryStorage: Record<string, string> = {};

async function storageGet(key: string): Promise<string | null> {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const val = window.localStorage.getItem(key);
      if (val !== null) return val;
    }
    const val = await AsyncStorage.getItem(key);
    if (val !== null) return val;
    return memoryStorage[key] ?? null;
  } catch {
    return memoryStorage[key] ?? null;
  }
}

async function storageSet(key: string, value: string): Promise<void> {
  memoryStorage[key] = value;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, value);
    }
    await AsyncStorage.setItem(key, value);
  } catch {
    // Fail silently if native storage is unavailable
  }
}

async function storageRemove(key: string): Promise<void> {
  delete memoryStorage[key];
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(key);
    }
    await AsyncStorage.removeItem(key);
  } catch {
    // Ignore
  }
}

function getExpoExtra(): Record<string, any> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const Constants = require('expo-constants')?.default ?? require('expo-constants');
    return Constants?.expoConfig?.extra ?? {};
  } catch {
    return {};
  }
}

export function isDevRuntime(): boolean {
  return typeof __DEV__ !== 'undefined' && Boolean(__DEV__);
}

/**
 * Resolves the active Ad Unit ID with automatic Google Test Unit ID fallbacks
 * whenever `__DEV__` is true or the corresponding `EXPO_PUBLIC_ADMOB_*` env var is empty.
 */
export function resolveAdUnitId(
  kind: 'rewarded' | 'interstitial',
  options?: { isDev?: boolean; envValue?: string; testIdOverride?: string }
): string {
  const isDev = options?.isDev ?? isDevRuntime();
  const defaultTestId =
    kind === 'rewarded' ? ADMOB_TEST_REWARDED_ID : ADMOB_TEST_INTERSTITIAL_ID;
  const testId = options?.testIdOverride?.trim() || defaultTestId;
  if (isDev) {
    return testId;
  }

  const extra = getExpoExtra();
  const rawValue =
    options?.envValue !== undefined
      ? options.envValue
      : kind === 'rewarded'
      ? process.env.EXPO_PUBLIC_ADMOB_REWARDED_ID || extra.EXPO_PUBLIC_ADMOB_REWARDED_ID
      : process.env.EXPO_PUBLIC_ADMOB_INTERSTITIAL_ID || extra.EXPO_PUBLIC_ADMOB_INTERSTITIAL_ID;

  const trimmed = typeof rawValue === 'string' ? rawValue.trim() : '';
  return trimmed.length > 0 ? trimmed : defaultTestId;
}

export interface AdErrorInfo {
  code: string;
  message: string;
}

/** Reads the ads library's error, e.g. `no-fill` or `network-error`, or a plain thrown Error. */
export function describeAdError(error: any): AdErrorInfo {
  const rawCode = error?.reason || error?.code;
  const code =
    typeof rawCode === 'string' && rawCode.trim().length > 0
      ? rawCode.trim().replace(/^googleMobileAds\//, '').replace(/^error-code-/, '')
      : 'unknown';
  const message = typeof error?.message === 'string' ? error.message : String(error ?? '');
  return { code, message };
}

/** Player-facing text. Only a real network error blames the player's connection. */
export function getAdUnavailableMessage(code: string): string {
  if (code === 'network-error') {
    return 'Check your connection and try again! (network-error)';
  }
  if (code === 'timeout') {
    return 'Ad is still loading. Try again in a moment! (timeout)';
  }
  return `Ad not available (${code}). Please try again later.`;
}

export function formatCooldownRemaining(ms: number): string {
  const clamped = Math.max(0, ms);
  const totalMinutes = Math.ceil(clamped / 60000);
  if (totalMinutes <= 1) return '1 min';
  if (totalMinutes < 60) return `${totalMinutes} mins`;
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return mins === 0 ? `${hours}h` : `${hours}h ${mins}m`;
}

class AdService {
  private moduleOverride: MobileAdsModuleLike | null = null;
  private nativeModuleLoaded = false;
  private nativeModule: MobileAdsModuleLike | null = null;
  private initialized = false;

  private rewardedAd: AdInstanceLike | null = null;
  private isRewardedLoaded = false;
  private rewardedLoading = false;
  private rewardedShowing = false;
  private rewardedRetryCount = 0;
  private rewardedRetryTimer: ReturnType<typeof setTimeout> | null = null;
  private rewardedUnsubs: Array<() => void> = [];
  private rewardedLoadWaiters: Set<(loaded: boolean) => void> = new Set();
  private onActiveRewardedEarned: (() => void) | null = null;
  private onActiveRewardedFinish: ((status: 'closed' | 'error') => void) | null = null;
  private activeRewardedPromise: Promise<RewardedAdResult> | null = null;
  private lastRewardedError: AdErrorInfo | null = null;

  private interstitialAd: AdInstanceLike | null = null;
  private interstitialLoaded = false;
  private interstitialLoading = false;
  private interstitialUnsubs: Array<() => void> = [];
  private pendingPostMatchInterstitial = false;
  private pendingInterstitialBypassLossGuard = false;
  private isShowingInterstitial = false;
  private interstitialEnabledOverride: boolean | null = null;

  public isInterstitialAdsEnabled(): boolean {
    return this.interstitialEnabledOverride ?? ENABLE_INTERSTITIAL_ADS;
  }

  /**
   * Overrides `ENABLE_INTERSTITIAL_ADS` strictly for automated unit tests so both
   * disabled-by-default launch behavior and preserved interstitial flows stay verified.
   */
  public setInterstitialAdsEnabledForTesting(enabled: boolean | null): void {
    this.interstitialEnabledOverride = enabled;
  }

  private getMobileAdsModule(): MobileAdsModuleLike | null {
    if (this.moduleOverride) {
      return this.moduleOverride;
    }

    if (!this.nativeModuleLoaded) {
      this.nativeModuleLoaded = true;
      this.nativeModule = getGoogleMobileAdsModule();
    }

    return this.nativeModule;
  }

  /**
   * Injects a mock `react-native-google-mobile-ads` module for automated unit tests.
   */
  public setMobileAdsModuleForTesting(mod: MobileAdsModuleLike | null): void {
    this.clearRewardedRetryTimer();
    this.resolveRewardedLoadWaiters(false);
    this.clearRewardedListeners();
    this.clearInterstitialListeners();
    this.rewardedAd = null;
    this.isRewardedLoaded = false;
    this.rewardedLoading = false;
    this.rewardedShowing = false;
    this.rewardedRetryCount = 0;
    this.onActiveRewardedEarned = null;
    this.onActiveRewardedFinish = null;
    this.interstitialAd = null;
    this.interstitialLoaded = false;
    this.interstitialLoading = false;
    this.initialized = false;
    this.pendingPostMatchInterstitial = false;
    this.pendingInterstitialBypassLossGuard = false;
    this.isShowingInterstitial = false;
    this.activeRewardedPromise = null;
    this.lastRewardedError = null;
    this.moduleOverride = mod;
  }

  private clearRewardedRetryTimer(): void {
    if (this.rewardedRetryTimer !== null) {
      clearTimeout(this.rewardedRetryTimer);
      this.rewardedRetryTimer = null;
    }
  }

  private resolveRewardedLoadWaiters(loaded: boolean): void {
    if (this.rewardedLoadWaiters.size === 0) return;
    const waiters = Array.from(this.rewardedLoadWaiters);
    this.rewardedLoadWaiters.clear();
    for (const resolve of waiters) {
      try {
        resolve(loaded);
      } catch {
        // ignore
      }
    }
  }

  /** console.error is the one console call kept in release builds, so this shows in `adb logcat`. */
  private recordRewardedError(step: 'load' | 'show', error: unknown): void {
    this.lastRewardedError = describeAdError(error);
    console.error(
      `[Ads] Rewarded ${step} failed: ${this.lastRewardedError.code} - ${this.lastRewardedError.message}`
    );
  }

  private scheduleRewardedRetry(): void {
    if (this.rewardedRetryTimer !== null) return;
    if (this.rewardedRetryCount >= MAX_REWARDED_LOAD_RETRIES) return;
    if (!this.getMobileAdsModule()) return;

    const delayMs =
      REWARDED_RETRY_BACKOFF_MS[this.rewardedRetryCount] ??
      REWARDED_RETRY_BACKOFF_MS[REWARDED_RETRY_BACKOFF_MS.length - 1];
    this.rewardedRetryCount += 1;

    this.rewardedRetryTimer = setTimeout(() => {
      this.rewardedRetryTimer = null;
      if (this.isRewardedLoaded || this.rewardedLoading || this.rewardedShowing) {
        return;
      }
      this.loadRewardedAd();
    }, delayMs);
    (this.rewardedRetryTimer as any)?.unref?.();
  }

  private clearRewardedListeners(): void {
    for (const unsub of this.rewardedUnsubs) {
      try {
        unsub();
      } catch {
        // ignore
      }
    }
    this.rewardedUnsubs = [];
  }

  private clearInterstitialListeners(): void {
    for (const unsub of this.interstitialUnsubs) {
      try {
        unsub();
      } catch {
        // ignore
      }
    }
    this.interstitialUnsubs = [];
  }

  private restoreImmersiveModeIfAndroid(): void {
    if (getPlatformOS() === 'android') {
      try {
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const immersive = require('../utils/immersiveMode');
        immersive?.scheduleImmersiveNavigationBar?.([150, 450]);
      } catch {
        // ignore
      }
    }
  }

  /**
   * Alias for `initialize()` to safely initialize Google AdMob on native builds
   * and no-op cleanly on Web or Expo Go.
   */
  public async initializeAdMob(): Promise<void> {
    return this.initialize();
  }

  /**
   * Safely initializes Google Mobile Ads SDK and preloads Rewarded & Interstitial ads
   * in the background. Never throws or blocks app boot when offline.
   */
  public async initialize(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;

    const adsMod = this.getMobileAdsModule();
    if (!adsMod) return;

    try {
      const mobileAdsFactory = adsMod.default;
      if (typeof mobileAdsFactory === 'function') {
        const sdk = mobileAdsFactory();
        if (sdk && typeof sdk.initialize === 'function') {
          await sdk.initialize();
        }
      }
    } catch (error) {
      // Never blocks the game; loading an ad below reports its own error
      const { code, message } = describeAdError(error);
      console.error(`[Ads] SDK initialize failed: ${code} - ${message}`);
    }

    this.preloadRewardedAd();
    if (this.isInterstitialAdsEnabled()) {
      this.preloadInterstitialAd();
    }
  }

  /**
   * Creates the singleton RewardedAd instance (if none is loaded/loading) and starts loading immediately.
   * Tracks `isRewardedLoaded` across `LOADED`, `CLOSED` (with instant next-ad reload),
   * and `ERROR` (with bounded exponential backoff retries).
   */
  private loadRewardedAd(): void {
    if (this.isRewardedLoaded || this.rewardedLoading || this.rewardedShowing) return;
    const adsMod = this.getMobileAdsModule();
    if (!adsMod) return;

    try {
      this.clearRewardedRetryTimer();
      this.clearRewardedListeners();
      this.rewardedLoading = true;
      this.isRewardedLoaded = false;

      const unitId = resolveAdUnitId('rewarded', {
        testIdOverride: adsMod.TestIds?.REWARDED,
      });
      const ad = adsMod.RewardedAd.createForAdRequest(unitId, {
        requestNonPersonalizedAdsOnly: false,
      });
      this.rewardedAd = ad;

      const rewardedEvents = adsMod.RewardedAdEventType || FALLBACK_REWARDED_EVENT_TYPES;
      const adEvents = adsMod.AdEventType || FALLBACK_AD_EVENT_TYPES;

      const handleLoaded = () => {
        if (this.rewardedAd !== ad) return;
        this.isRewardedLoaded = true;
        this.rewardedLoading = false;
        this.rewardedRetryCount = 0;
        this.lastRewardedError = null;
        this.clearRewardedRetryTimer();
        this.resolveRewardedLoadWaiters(true);
      };

      // Rewarded ads must not listen for the generic AdEventType.LOADED: the library throws, and the
      // ad request below is then never sent.
      const unsubRewardedLoaded = ad.addAdEventListener(rewardedEvents.LOADED, handleLoaded);
      this.rewardedUnsubs.push(unsubRewardedLoaded);

      const unsubEarnedReward = ad.addAdEventListener(rewardedEvents.EARNED_REWARD, () => {
        if (this.rewardedAd !== ad) return;
        this.onActiveRewardedEarned?.();
      });

      const unsubClosed = ad.addAdEventListener(adEvents.CLOSED, () => {
        if (this.rewardedAd !== ad) return;
        this.isRewardedLoaded = false;
        this.rewardedLoading = false;
        this.rewardedShowing = false;
        this.rewardedRetryCount = 0;
        this.clearRewardedRetryTimer();
        this.clearRewardedListeners();
        this.rewardedAd = null;

        const finishShow = this.onActiveRewardedFinish;
        this.onActiveRewardedFinish = null;
        this.onActiveRewardedEarned = null;

        // Immediately buffer the next rewarded ad upon close so the next watch is ready
        this.loadRewardedAd();
        finishShow?.('closed');
      });

      const unsubError = ad.addAdEventListener(adEvents.ERROR, (error) => {
        if (this.rewardedAd !== ad) return;
        this.recordRewardedError(this.rewardedShowing ? 'show' : 'load', error);
        this.isRewardedLoaded = false;
        this.rewardedLoading = false;
        this.rewardedShowing = false;
        this.clearRewardedListeners();
        this.rewardedAd = null;

        const finishShow = this.onActiveRewardedFinish;
        this.onActiveRewardedFinish = null;
        this.onActiveRewardedEarned = null;

        this.resolveRewardedLoadWaiters(false);
        this.scheduleRewardedRetry();
        finishShow?.('error');
      });

      this.rewardedUnsubs.push(unsubEarnedReward, unsubClosed, unsubError);
      ad.load();

      if (ad.loaded && this.rewardedAd === ad && !this.isRewardedLoaded) {
        handleLoaded();
      }
    } catch (error) {
      this.recordRewardedError('load', error);
      this.isRewardedLoaded = false;
      this.rewardedLoading = false;
      this.rewardedAd = null;
      this.resolveRewardedLoadWaiters(false);
      this.scheduleRewardedRetry();
    }
  }

  /**
   * Preloads the next Rewarded Ad silently in the background unless an ad is
   * already loaded, loading, showing, or waiting on backoff retry.
   */
  public preloadRewardedAd(): void {
    if (
      this.isRewardedLoaded ||
      this.rewardedLoading ||
      this.rewardedShowing ||
      this.rewardedRetryTimer !== null
    ) {
      return;
    }
    this.loadRewardedAd();
  }

  /**
   * Preloads the next Interstitial Ad silently in the background.
   */
  public preloadInterstitialAd(): void {
    if (!this.isInterstitialAdsEnabled()) return;
    if (this.interstitialLoaded || this.interstitialLoading) return;
    const adsMod = this.getMobileAdsModule();
    if (!adsMod) return;

    try {
      this.clearInterstitialListeners();
      this.interstitialLoading = true;
      this.interstitialLoaded = false;

      const unitId = resolveAdUnitId('interstitial');
      const ad = adsMod.InterstitialAd.createForAdRequest(unitId, {
        requestNonPersonalizedAdsOnly: false,
      });
      this.interstitialAd = ad;

      const adEvents = adsMod.AdEventType || FALLBACK_AD_EVENT_TYPES;

      const unsubLoaded = ad.addAdEventListener(adEvents.LOADED, () => {
        this.interstitialLoaded = true;
        this.interstitialLoading = false;
      });
      const unsubError = ad.addAdEventListener(adEvents.ERROR, () => {
        this.interstitialLoaded = false;
        this.interstitialLoading = false;
      });

      this.interstitialUnsubs.push(unsubLoaded, unsubError);
      ad.load();
    } catch {
      this.interstitialLoaded = false;
      this.interstitialLoading = false;
    }
  }

  public isRewardedAdReady(): boolean {
    if (!this.rewardedAd) return false;
    if (this.rewardedAd.loaded && !this.isRewardedLoaded) {
      this.isRewardedLoaded = true;
      this.rewardedLoading = false;
    }
    return this.isRewardedLoaded;
  }

  public isRewardedAdLoading(): boolean {
    return this.rewardedLoading;
  }

  public getRewardedRetryCount(): number {
    return this.rewardedRetryCount;
  }

  public isInterstitialAdReady(): boolean {
    return Boolean(this.interstitialAd && this.interstitialLoaded);
  }

  private getRewardedStorageKey(placement: RewardedAdPlacement): string {
    return placement === 'post_match'
      ? REWARDED_POST_MATCH_TIMESTAMPS_STORAGE_KEY
      : REWARDED_SHOP_TIMESTAMPS_STORAGE_KEY;
  }

  private async getRewardedClaimTimestamps(
    placement: RewardedAdPlacement = 'shop',
    nowMs: number = Date.now()
  ): Promise<number[]> {
    try {
      const raw = await storageGet(this.getRewardedStorageKey(placement));
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      const cutoff = nowMs - REWARDED_COOLDOWN_WINDOW_MS;
      return parsed
        .filter((ts) => typeof ts === 'number' && Number.isFinite(ts) && ts > cutoff)
        .sort((a, b) => a - b);
    } catch {
      return [];
    }
  }

  private async recordRewardedClaimTimestamp(
    placement: RewardedAdPlacement = 'shop',
    nowMs: number = Date.now()
  ): Promise<number[]> {
    const recent = await this.getRewardedClaimTimestamps(placement, nowMs);
    const maxPerDay = getMaxRewardedAdsPerDay(placement);
    const updated = [...recent, nowMs].slice(-maxPerDay);
    await storageSet(this.getRewardedStorageKey(placement), JSON.stringify(updated));
    return updated;
  }

  /**
   * Returns current 24-hour daily cooldown quota for a placement ('shop' or 'post_match').
   * Shop allows 5 rewarded ads/day (+100 Coins each); post-match allows 6 rewarded ads/day (2x rewards).
   */
  public async getRewardedAdCooldownStatus(
    placement: RewardedAdPlacement = 'shop',
    nowMs: number = Date.now()
  ): Promise<RewardedAdCooldownStatus> {
    const recent = await this.getRewardedClaimTimestamps(placement, nowMs);
    const maxPerDay = getMaxRewardedAdsPerDay(placement);
    const watchedToday = recent.length;
    const remainingWatches = Math.max(0, maxPerDay - watchedToday);
    const canWatch = remainingWatches > 0;
    const nextAvailableInMs =
      canWatch || recent.length === 0
        ? 0
        : Math.max(0, recent[0] + REWARDED_COOLDOWN_WINDOW_MS - nowMs);

    return {
      placement,
      canWatch,
      watchedToday,
      remainingWatches,
      maxPerDay,
      nextAvailableInMs,
    };
  }

  private waitForRewardedLoad(timeoutMs: number = REWARDED_WAIT_TIMEOUT_MS): Promise<boolean> {
    if (this.isRewardedAdReady()) {
      return Promise.resolve(true);
    }

    const adsMod = this.getMobileAdsModule();
    if (!adsMod) return Promise.resolve(false);

    if (!this.rewardedLoading && !this.rewardedShowing) {
      this.clearRewardedRetryTimer();
      this.rewardedRetryCount = 0;
      this.loadRewardedAd();
    }

    if (this.isRewardedAdReady()) {
      return Promise.resolve(true);
    }

    if (!this.rewardedAd && !this.rewardedLoading) {
      return Promise.resolve(false);
    }

    return new Promise<boolean>((resolve) => {
      let settled = false;
      const onWaitResult = (loaded: boolean) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.rewardedLoadWaiters.delete(onWaitResult);
        resolve(loaded || this.isRewardedAdReady());
      };

      const timer = setTimeout(() => {
        onWaitResult(this.isRewardedAdReady());
      }, timeoutMs);

      this.rewardedLoadWaiters.add(onWaitResult);
    });
  }

  /**
   * Displays a Rewarded Ad for the given placement ('shop' or 'post_match').
   * - In `'shop'`: grants `+100 Coins` strictly AFTER `EARNED_REWARD` fires.
   * - In `'post_match'` with `doubleMatchRewards`: grants a 2x match bonus (duplicate Coins & XP).
   * Each placement enforces 5 rewarded ads per rolling 24-hour day.
   * Watching a post-match rewarded ad suppresses any due post-match interstitial on exit.
   */
  public async showRewardedAdForCoins(
    placement: RewardedAdPlacement = 'shop',
    nowMs: number = Date.now(),
    options?: { doubleMatchRewards?: DoubleMatchRewardInput }
  ): Promise<RewardedAdResult> {
    if (this.activeRewardedPromise) {
      return this.activeRewardedPromise;
    }

    const doubleMode = placement === 'post_match' ? options?.doubleMatchRewards : undefined;

    const run = async (): Promise<RewardedAdResult> => {
      const cooldownStatus = await this.getRewardedAdCooldownStatus(placement, nowMs);
      if (!cooldownStatus.canWatch) {
        return {
          shown: false,
          rewarded: false,
          coinsAwarded: 0,
          xpAwarded: 0,
          cooldownStatus,
          reason: 'cooldown',
          message: 'No more ads available for today.',
        };
      }

      const adsMod = this.getMobileAdsModule();
      if (!adsMod) {
        return {
          shown: false,
          rewarded: false,
          coinsAwarded: 0,
          xpAwarded: 0,
          cooldownStatus,
          reason: 'unavailable',
          message: getAdUnavailableMessage('no-ads-module'),
        };
      }

      const isReady = await this.waitForRewardedLoad(REWARDED_WAIT_TIMEOUT_MS);
      const ad = this.rewardedAd;
      if (!isReady || !ad) {
        const failureCode = this.rewardedLoading
          ? 'timeout'
          : this.lastRewardedError?.code ?? 'unknown';
        if (!this.rewardedLoading && !this.rewardedRetryTimer) {
          this.preloadRewardedAd();
        }
        return {
          shown: false,
          rewarded: false,
          coinsAwarded: 0,
          xpAwarded: 0,
          cooldownStatus,
          reason: 'unavailable',
          message: getAdUnavailableMessage(failureCode),
        };
      }

      let earnedReward = false;
      let showErrorCode = 'unknown';

      const outcome = await new Promise<'closed' | 'error'>((resolve) => {
        let settled = false;
        const finish = (status: 'closed' | 'error') => {
          if (settled) return;
          settled = true;
          if (status === 'error') showErrorCode = this.lastRewardedError?.code ?? 'unknown';
          this.rewardedShowing = false;
          this.onActiveRewardedEarned = null;
          this.onActiveRewardedFinish = null;
          resolve(status);
        };

        this.rewardedShowing = true;
        this.onActiveRewardedEarned = () => {
          earnedReward = true;
        };
        this.onActiveRewardedFinish = finish;

        try {
          Promise.resolve(ad.show()).catch((error) => {
            this.recordRewardedError('show', error);
            if (this.rewardedAd === ad) {
              this.isRewardedLoaded = false;
              this.rewardedLoading = false;
              this.clearRewardedListeners();
              this.rewardedAd = null;
              this.loadRewardedAd();
            }
            finish('error');
          });
        } catch (error) {
          this.recordRewardedError('show', error);
          if (this.rewardedAd === ad) {
            this.isRewardedLoaded = false;
            this.rewardedLoading = false;
            this.clearRewardedListeners();
            this.rewardedAd = null;
            this.loadRewardedAd();
          }
          finish('error');
        }
      });

      this.restoreImmersiveModeIfAndroid();
      // Guarantee next rewarded ad is buffered even if a custom mock didn't emit CLOSED
      if (!this.isRewardedLoaded && !this.rewardedLoading && !this.rewardedRetryTimer) {
        this.loadRewardedAd();
      }

      if (earnedReward) {
        if (placement === 'post_match') {
          // Do not double-serve an interstitial right after the player watched a post-match rewarded ad
          this.pendingPostMatchInterstitial = false;
          this.pendingInterstitialBypassLossGuard = false;
        }

        if (doubleMode) {
          const { bonusCoins, bonusXp } = computeDoubleMatchRewardBonus(doubleMode);
          const { profile: updatedProfile, rewardResult } =
            await playerProfileService.grantBonusRewards(bonusCoins, bonusXp);
          await this.recordRewardedClaimTimestamp(placement, nowMs);
          const updatedCooldown = await this.getRewardedAdCooldownStatus(placement, nowMs);
          return {
            shown: true,
            rewarded: true,
            coinsAwarded: bonusCoins,
            xpAwarded: bonusXp,
            profile: updatedProfile,
            bonusAwardResult: rewardResult,
            cooldownStatus: updatedCooldown,
            reason: 'rewarded',
            message:
              bonusXp > 0
                ? `2x Rewards! +${bonusCoins} Coins & +${bonusXp} XP added!`
                : `2x Rewards! +${bonusCoins} Coins added!`,
          };
        }

        const updatedProfile = await playerProfileService.addCurrency(REWARDED_AD_COIN_PAYOUT, 0);
        await this.recordRewardedClaimTimestamp(placement, nowMs);
        const updatedCooldown = await this.getRewardedAdCooldownStatus(placement, nowMs);
        return {
          shown: true,
          rewarded: true,
          coinsAwarded: REWARDED_AD_COIN_PAYOUT,
          xpAwarded: 0,
          profile: updatedProfile,
          cooldownStatus: updatedCooldown,
          reason: 'rewarded',
          message: `+${REWARDED_AD_COIN_PAYOUT} Coins added to your balance!`,
        };
      }

      if (outcome === 'error') {
        return {
          shown: false,
          rewarded: false,
          coinsAwarded: 0,
          xpAwarded: 0,
          cooldownStatus,
          reason: 'error',
          message: getAdUnavailableMessage(showErrorCode),
        };
      }

      return {
        shown: true,
        rewarded: false,
        coinsAwarded: 0,
        xpAwarded: 0,
        cooldownStatus,
        reason: 'dismissed_early',
        message: doubleMode
          ? 'Watch the full ad to claim 2x Match Rewards!'
          : `Watch the full ad to earn +${REWARDED_AD_COIN_PAYOUT} Coins!`,
      };
    };

    this.activeRewardedPromise = run().finally(() => {
      this.activeRewardedPromise = null;
    });

    return this.activeRewardedPromise;
  }

  /**
   * Winners-only post-match rewarded ad that grants a 2x Match Rewards bonus
   * (doubling the match's earned Coins & XP using `EXPO_PUBLIC_ADMOB_REWARDED_ID`).
   */
  public async showPostMatchDoubleRewardsAd(options: {
    isWinner: boolean;
    baseCoins?: number;
    baseXp?: number;
    isTie?: boolean;
    nowMs?: number;
  }): Promise<RewardedAdResult> {
    const nowMs = options.nowMs ?? Date.now();
    if (!options.isWinner || options.isTie) {
      const cooldownStatus = await this.getRewardedAdCooldownStatus('post_match', nowMs);
      return {
        shown: false,
        rewarded: false,
        coinsAwarded: 0,
        xpAwarded: 0,
        cooldownStatus,
        reason: 'not_winner',
        message: '2x Match Rewards are only available when you win a match.',
      };
    }

    return this.showRewardedAdForCoins('post_match', nowMs, {
      doubleMatchRewards: {
        baseCoins: options.baseCoins,
        baseXp: options.baseXp,
      },
    });
  }

  public async getCompletedMatchesCount(): Promise<number> {
    try {
      const raw = await storageGet(COMPLETED_MATCHES_AD_STORAGE_KEY);
      if (!raw) return 0;
      const parsed = Number(raw);
      return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : 0;
    } catch {
      return 0;
    }
  }

  public async getConsecutiveLosses(): Promise<number> {
    try {
      const raw = await storageGet(CONSECUTIVE_LOSSES_AD_STORAGE_KEY);
      if (!raw) return 0;
      const parsed = Number(raw);
      return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : 0;
    } catch {
      return 0;
    }
  }

  /**
   * Returns true when the player has lost 2 or more consecutive matches so matchmaking
   * discreetly pairs them with a friendly human-named undercover bot to restore momentum.
   */
  public async shouldTriggerRecoveryBotMatch(): Promise<boolean> {
    const losses = await this.getConsecutiveLosses();
    return losses >= LOSS_STREAK_RECOVERY_THRESHOLD;
  }

  /**
   * Records a completed match for engagement & ad pacing:
   * - Tutorial matches are never counted and never trigger interstitials.
   * - Online Room matches (multiplayer room series with 2-4 players) never increment the
   *   3-match counter, never update consecutive losses / recovery bot triggers, never show
   *   interstitials between individual rounds, and queue an interstitial for all players on
   *   final series completion regardless of win/loss or 3-loss suppression.
   * - Solo vs AI & Quick Match:
   *   - Tracks consecutive losses: resets to 0 on win, increments on loss.
   *   - Frustration Guard: if consecutiveLosses >= 3, NEVER show an interstitial ad.
   *   - Recovery Win Direct Ad: if the player wins a 2-loss recovery match, queue an interstitial directly.
   *   - Otherwise, shows an interstitial strictly on every 3rd completed non-tutorial match.
   */
  public async recordCompletedMatch(
    options: RecordCompletedMatchOptions = {}
  ): Promise<{
    completedMatchesCount: number;
    consecutiveLosses: number;
    shouldShowInterstitial: boolean;
    suppressedByLossStreak: boolean;
  }> {
    const current = await this.getCompletedMatchesCount();
    const prevLosses = await this.getConsecutiveLosses();
    if (options.isTutorial) {
      return {
        completedMatchesCount: current,
        consecutiveLosses: prevLosses,
        shouldShowInterstitial: false,
        suppressedByLossStreak: false,
      };
    }

    if (options.isOnlineRoom) {
      const seriesDone = options.isSeriesComplete === true;
      const enabled = this.isInterstitialAdsEnabled();
      this.pendingPostMatchInterstitial = enabled && seriesDone;
      this.pendingInterstitialBypassLossGuard = enabled && seriesDone;
      if (enabled) {
        this.preloadInterstitialAd();
      }
      return {
        completedMatchesCount: current,
        consecutiveLosses: prevLosses,
        shouldShowInterstitial: enabled && seriesDone,
        suppressedByLossStreak: false,
      };
    }

    const nextCount = current + 1;
    await storageSet(COMPLETED_MATCHES_AD_STORAGE_KEY, String(nextCount));

    let nextLosses = prevLosses;
    if (options.isWinner === true) {
      nextLosses = 0;
    } else if (options.isWinner === false) {
      nextLosses = prevLosses + 1;
    }
    await storageSet(CONSECUTIVE_LOSSES_AD_STORAGE_KEY, String(nextLosses));

    // Never frustrate a player who has lost 3+ matches in a row with an interstitial ad
    if (nextLosses >= LOSS_STREAK_AD_SUPPRESS_THRESHOLD) {
      this.pendingPostMatchInterstitial = false;
      this.pendingInterstitialBypassLossGuard = false;
      this.preloadInterstitialAd();
      return {
        completedMatchesCount: nextCount,
        consecutiveLosses: nextLosses,
        shouldShowInterstitial: false,
        suppressedByLossStreak: true,
      };
    }

    const isRecoveryWin = Boolean(options.isWinner === true && options.wasRecoveryBotMatch);
    const isIntervalMatch = nextCount > 0 && nextCount % INTERSTITIAL_MATCH_INTERVAL === 0;
    const enabled = this.isInterstitialAdsEnabled();
    const shouldShowInterstitial = enabled && (isRecoveryWin || isIntervalMatch);

    if (shouldShowInterstitial) {
      this.pendingPostMatchInterstitial = true;
      this.pendingInterstitialBypassLossGuard = false;
    } else if (!enabled) {
      this.pendingPostMatchInterstitial = false;
      this.pendingInterstitialBypassLossGuard = false;
    }

    // Keep next interstitial warmed up silently in the background (no-op when disabled)
    this.preloadInterstitialAd();

    return {
      completedMatchesCount: nextCount,
      consecutiveLosses: nextLosses,
      shouldShowInterstitial,
      suppressedByLossStreak: false,
    };
  }

  public hasPendingPostMatchInterstitial(): boolean {
    return this.pendingPostMatchInterstitial;
  }

  /**
   * Shows the queued post-match interstitial (respecting the 3+ consecutive losses guard for
   * Solo/Quick Match, and bypassing it for Online Room series completion) when transitioning away
   * from the Victory/Game Over/Series Complete modal. Never blocks or throws.
   */
  public async showPendingPostMatchInterstitialIfDue(): Promise<InterstitialCheckResult> {
    const count = await this.getCompletedMatchesCount();

    if (!this.isInterstitialAdsEnabled()) {
      this.pendingPostMatchInterstitial = false;
      this.pendingInterstitialBypassLossGuard = false;
      return {
        shown: false,
        completedMatchesCount: count,
        shouldShow: false,
        reason: 'interstitials_disabled',
        skippedReason: 'interstitials_disabled',
      };
    }

    const losses = await this.getConsecutiveLosses();

    if (!this.pendingPostMatchInterstitial) {
      this.pendingInterstitialBypassLossGuard = false;
      return {
        shown: false,
        completedMatchesCount: count,
        shouldShow: false,
        skippedReason: 'interval',
      };
    }

    if (!this.pendingInterstitialBypassLossGuard && losses >= LOSS_STREAK_AD_SUPPRESS_THRESHOLD) {
      this.pendingPostMatchInterstitial = false;
      this.pendingInterstitialBypassLossGuard = false;
      return {
        shown: false,
        completedMatchesCount: count,
        shouldShow: false,
        skippedReason: 'loss_streak_guard',
      };
    }

    this.pendingPostMatchInterstitial = false;
    this.pendingInterstitialBypassLossGuard = false;
    return this.showPreloadedInterstitial(count);
  }

  /**
   * Convenience method combining match completion tracking and showing the interstitial
   * strictly on every 3rd completed non-tutorial Solo/Quick Match (or recovery win),
   * or on final completion of an Online Room series, while respecting the 3-loss frustration
   * guard for Solo/Quick Match only.
   */
  public async recordCompletedMatchAndMaybeShowInterstitial(
    options: RecordCompletedMatchOptions = {}
  ): Promise<InterstitialCheckResult> {
    if (options.isTutorial) {
      const count = await this.getCompletedMatchesCount();
      return {
        shown: false,
        completedMatchesCount: count,
        shouldShow: false,
        skippedReason: 'tutorial',
      };
    }

    const { completedMatchesCount, shouldShowInterstitial, suppressedByLossStreak } =
      await this.recordCompletedMatch({
        isTutorial: false,
        isWinner: options.isWinner,
        wasRecoveryBotMatch: options.wasRecoveryBotMatch,
        isOnlineRoom: options.isOnlineRoom,
        isSeriesComplete: options.isSeriesComplete,
      });

    if (!this.isInterstitialAdsEnabled()) {
      this.pendingPostMatchInterstitial = false;
      this.pendingInterstitialBypassLossGuard = false;
      return {
        shown: false,
        completedMatchesCount,
        shouldShow: false,
        reason: 'interstitials_disabled',
        skippedReason: 'interstitials_disabled',
      };
    }

    if (suppressedByLossStreak) {
      return {
        shown: false,
        completedMatchesCount,
        shouldShow: false,
        skippedReason: 'loss_streak_guard',
      };
    }

    if (!shouldShowInterstitial) {
      return {
        shown: false,
        completedMatchesCount,
        shouldShow: false,
        skippedReason: options.isOnlineRoom ? 'room_series_in_progress' : 'interval',
      };
    }

    this.pendingPostMatchInterstitial = false;
    this.pendingInterstitialBypassLossGuard = false;
    return this.showPreloadedInterstitial(completedMatchesCount);
  }

  private async showPreloadedInterstitial(
    completedMatchesCount: number
  ): Promise<InterstitialCheckResult> {
    if (!this.isInterstitialAdsEnabled()) {
      return {
        shown: false,
        completedMatchesCount,
        shouldShow: false,
        reason: 'interstitials_disabled',
        skippedReason: 'interstitials_disabled',
      };
    }
    if (this.isShowingInterstitial) {
      return {
        shown: false,
        completedMatchesCount,
        shouldShow: true,
        skippedReason: 'unavailable',
      };
    }

    const adsMod = this.getMobileAdsModule();
    if (!adsMod) {
      return {
        shown: false,
        completedMatchesCount,
        shouldShow: true,
        skippedReason: 'unavailable',
      };
    }

    const ad = this.interstitialAd;
    if (!ad || !this.interstitialLoaded) {
      this.preloadInterstitialAd();
      return {
        shown: false,
        completedMatchesCount,
        shouldShow: true,
        skippedReason: 'not_loaded',
      };
    }

    const adEvents = adsMod.AdEventType || FALLBACK_AD_EVENT_TYPES;
    this.isShowingInterstitial = true;

    const shownOk = await new Promise<boolean>((resolve) => {
      let settled = false;
      let unsubClosed: (() => void) | null = null;
      let unsubError: (() => void) | null = null;

      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        try {
          unsubClosed?.();
          unsubError?.();
        } catch {
          // ignore
        }
        resolve(ok);
      };

      try {
        unsubClosed = ad.addAdEventListener(adEvents.CLOSED, () => finish(true));
        unsubError = ad.addAdEventListener(adEvents.ERROR, () => finish(false));

        this.interstitialLoaded = false;
        this.interstitialAd = null;
        this.clearInterstitialListeners();

        Promise.resolve(ad.show()).catch(() => finish(false));
      } catch {
        finish(false);
      }
    });

    this.isShowingInterstitial = false;
    this.restoreImmersiveModeIfAndroid();
    this.preloadInterstitialAd();

    return {
      shown: shownOk,
      completedMatchesCount,
      shouldShow: true,
      ...(shownOk ? {} : { skippedReason: 'error' as const }),
    };
  }

  /**
   * Clears persisted ad counters & cooldowns (for tests).
   */
  public async resetForTesting(): Promise<void> {
    await storageRemove(REWARDED_SHOP_TIMESTAMPS_STORAGE_KEY);
    await storageRemove(REWARDED_POST_MATCH_TIMESTAMPS_STORAGE_KEY);
    await storageRemove(COMPLETED_MATCHES_AD_STORAGE_KEY);
    await storageRemove(CONSECUTIVE_LOSSES_AD_STORAGE_KEY);
    this.clearRewardedRetryTimer();
    this.resolveRewardedLoadWaiters(false);
    this.clearRewardedListeners();
    this.clearInterstitialListeners();
    this.rewardedAd = null;
    this.isRewardedLoaded = false;
    this.rewardedLoading = false;
    this.rewardedShowing = false;
    this.rewardedRetryCount = 0;
    this.onActiveRewardedEarned = null;
    this.onActiveRewardedFinish = null;
    this.interstitialAd = null;
    this.interstitialLoaded = false;
    this.interstitialLoading = false;
    this.pendingPostMatchInterstitial = false;
    this.pendingInterstitialBypassLossGuard = false;
    this.isShowingInterstitial = false;
    this.interstitialEnabledOverride = null;
    this.activeRewardedPromise = null;
    this.initialized = false;
  }
}

export const adService = new AdService();

export function initializeAdMob(): Promise<void> {
  return adService.initialize();
}
