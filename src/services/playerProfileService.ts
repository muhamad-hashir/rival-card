// src/services/playerProfileService.ts - Persistent Guest Player Profile, Progression, and Economy System
import AsyncStorage from '@react-native-async-storage/async-storage';
import { endLoginOnThisPhone, supabase } from './supabase';
import {
  fetchProfileRow,
  forgetMissingColumns,
  isInventoryMissing,
  MISSING_COLUMN_RETRY_MS,
  saveProfileRow,
} from './cloudProfile';
import type { CloudFailure, RowToSave } from './cloudProfile';
import {
  addGuestProgress,
  asOnlineRow,
  findUnsaved,
  isSameSave,
  limitPacks,
  mergeAccount,
  readPaidKeys,
  readOnlineRow,
  timeOf,
  writeInventory,
} from '../utils/cloudMerge';
import type { AccountState, OnlineRow, PaidPack, SentSave, Unsaved } from '../utils/cloudMerge';
import type { GameMode, Player } from '../types';
import { doesOpponentCountTowardCareerStats } from '../constants/quickMatchBots';
import {
  AVATAR_CATALOG,
  VIP_AVATAR_CATALOG,
  AnyAvatarKey,
  AvatarKey,
  AvatarOption,
  VipAvatarKey,
  VipAvatarOption,
  DEFAULT_AVATAR_ID,
  DEFAULT_UNLOCKED_AVATARS,
  getAvatarConfig,
  getProgressionAvatarConfig,
  isAnyAvatarUnlocked,
  isAvatarUnlocked,
  isVipAvatarUnlocked,
  normalizeAllUnlockedAvatars,
  normalizeAnyAvatarKey,
  normalizeAvatarKey,
  normalizeUnlockedAvatars,
  normalizeVipAvatarKey,
} from '../constants/avatars';

export {
  AVATAR_CATALOG,
  AVATAR_CATALOG as AVATAR_OPTIONS,
  VIP_AVATAR_CATALOG,
  DEFAULT_AVATAR_ID,
  DEFAULT_UNLOCKED_AVATARS,
  getAvatarConfig,
  getProgressionAvatarConfig,
  isAnyAvatarUnlocked,
  isAvatarUnlocked,
  isVipAvatarUnlocked,
  normalizeAllUnlockedAvatars,
  normalizeAnyAvatarKey,
  normalizeAvatarKey,
  normalizeUnlockedAvatars,
  normalizeVipAvatarKey,
};
export type { AnyAvatarKey, AvatarKey, AvatarOption, VipAvatarKey, VipAvatarOption };

export interface PlayerStats {
  gamesPlayed: number;
  wins: number;
  losses?: number;
  winRate?: number;
  winStreak: number;
  bestStreak?: number;
  rivalCalls?: number;
}

export interface RecordMatchResultOptions {
  matchId?: string;
  rivalCalls?: number;
}

export interface CareerStatEligibilityInput {
  gameMode: GameMode;
  isQuickMatch: boolean;
  isPrivateSeries?: boolean;
  isTutorial?: boolean;
  countsTowardCareerStats?: boolean;
  players: ReadonlyArray<Pick<Player, 'id' | 'isBot'> & Partial<Pick<Player, 'name' | 'countsTowardCareerStats'>>>;
  localPlayerId: string;
}

export type MatchRewardType = 'online_ranked' | 'bot' | 'custom_private' | 'pass_and_play';

/**
 * Career Statistics (games_played, wins, win_streak) are tracked ONLY for matches against
 * real human players or the Quick Match bots (`countsTowardCareerStats = true`).
 * Private Rooms,
 * Tutorial matches, Solo AI, and Pass & Play leave Career Statistics untouched while still keeping Quick Match
 * Coins & XP rewards intact.
 */
export function isEligibleCareerStatMatch(input: CareerStatEligibilityInput): boolean {
  if (input.isTutorial) return false;
  if (!input.isQuickMatch) return false;
  if (input.isPrivateSeries) return false;
  if (input.gameMode === 'pass_and_play') return false;
  if (input.countsTowardCareerStats === false) return false;

  const opponents = input.players.filter((p) => p.id !== input.localPlayerId);
  if (opponents.length === 0) return false;

  return opponents.some((opp) => doesOpponentCountTowardCareerStats(opp));
}

/**
 * Resolves the XP & Coin reward tier for a completed match.
 * All Quick Matches (human or bot) earn full 'online_ranked' rewards.
 */
export function resolveMatchRewardType(input: {
  gameMode: GameMode;
  isQuickMatch: boolean;
}): MatchRewardType {
  if (input.isQuickMatch && input.gameMode !== 'pass_and_play') {
    return 'online_ranked';
  }
  if (input.gameMode === 'multiplayer') {
    return 'custom_private';
  }
  if (input.gameMode === 'pass_and_play') {
    return 'pass_and_play';
  }
  return 'bot';
}

export function normalizePlayerStats(raw: any): PlayerStats {
  const gamesPlayed =
    typeof raw?.gamesPlayed === 'number' && raw.gamesPlayed >= 0 ? raw.gamesPlayed : 0;
  const wins =
    typeof raw?.wins === 'number' && raw.wins >= 0
      ? gamesPlayed > 0
        ? Math.min(raw.wins, gamesPlayed)
        : raw.wins
      : 0;
  const rawLosses =
    typeof raw?.losses === 'number' && raw.losses >= 0
      ? raw.losses
      : Math.max(0, gamesPlayed - wins);
  const losses = gamesPlayed > 0 ? Math.max(rawLosses, gamesPlayed - wins) : rawLosses;
  const winStreak =
    typeof raw?.winStreak === 'number' && raw.winStreak >= 0 ? raw.winStreak : 0;
  const bestStreak = Math.max(
    typeof raw?.bestStreak === 'number' && raw.bestStreak >= 0 ? raw.bestStreak : 0,
    winStreak
  );
  const rivalCalls =
    typeof raw?.rivalCalls === 'number' && raw.rivalCalls >= 0 ? raw.rivalCalls : 0;
  const winRate = gamesPlayed > 0 ? Math.round((wins / gamesPlayed) * 100) : 0;

  return {
    gamesPlayed,
    wins,
    losses,
    winRate,
    winStreak,
    bestStreak,
    rivalCalls,
  };
}

export interface PlayerProfile {
  id: string; // UUID generated on first run
  nickname: string; // defaults to "Player", user-editable
  avatarId: string; // canonical AnyAvatarKey (e.g. "fox", "bot", "dragon", "robo_king")
  unlockedAvatars: AnyAvatarKey[]; // permanently unlocked avatars (defaults to ['fox', 'bot'])
  level: number; // starts at 1
  currentXp: number; // starts at 0
  xpToNextLevel: number; // formula: level * 100
  coins: number; // starts at 250 for new guests
  gems: number; // starts at 10 for new guests
  stats: PlayerStats;
  isGuest: boolean; // set to true
  email?: string; // optional linked email for authenticated accounts
}

export interface UnlockAvatarResult {
  success: boolean;
  profile: PlayerProfile;
  avatar?: AvatarOption;
  error?: string;
  reason?:
    | 'invalid_avatar'
    | 'already_unlocked'
    | 'level_too_low'
    | 'insufficient_coins'
    | 'insufficient_gems';
}

export interface AwardRewardsResult {
  leveledUp: boolean;
  newLevel: number;
  bonusCoins: number;
  bonusGems: number;
  earnedXp: number;
  earnedCoins: number;
  currentXp: number;
  xpToNextLevel: number;
}

export type AuthUserLike = {
  id: string;
  email?: string;
  user_metadata?: Record<string, any>;
};

export const STORAGE_KEY = '@rivalcard:player_profile';
export const LEGACY_STORAGE_KEY = '@rival_card_guest_player_profile_v1';
export const ALT_STORAGE_KEY = '@rival_card_profile';
export const DAILY_BOT_STORAGE_KEY = '@rivalcard:daily_bot_earnings';
export const RECORDED_MATCHES_STORAGE_KEY = '@rivalcard:recorded_career_matches';
export const RECORDED_REWARD_MATCHES_STORAGE_KEY = '@rivalcard:recorded_reward_matches';
/** Written by versionCode 8 when a save failed. Only read once, after the update. */
export const PENDING_CLOUD_SYNC_KEY = '@rivalcard:pending_cloud_sync';
export const LAST_SYNCED_USER_ID_KEY = '@rivalcard:last_synced_user_id';
export const HAS_UNSYNCED_GUEST_PROGRESS_KEY = '@rivalcard:has_unsynced_guest_progress';
export const LOCAL_PROFILE_UPDATED_AT_KEY = '@rivalcard:local_profile_updated_at';
/** Unsaved progress of accounts that signed out on this phone. It is added when they sign in here again. */
export const KEPT_PROGRESS_KEY = '@rivalcard:kept_progress';
const MAX_KEPT_ACCOUNTS = 5;
export const DAILY_BOT_COIN_CAP = 100;

const DELETE_ACCOUNT_TIMEOUT_MS = 10_000;
export const DELETE_ACCOUNT_NOT_CONFIRMED =
  'We could not confirm the deletion. Check your internet and try again.';
export const DELETE_ACCOUNT_SIGN_IN_FIRST = 'Sign in again first, then delete your account.';

export const CLOUD_REFRESH_TTL_MS = 45_000;
export const LEADERBOARD_TTL_MS = 45_000;

export const LEADERBOARD_SELECT_COLUMNS = 'id,nickname,avatar_id,level,coins,wins,win_streak';

/** Changes right after each other, such as match stats and rewards, become one save. */
const SAVE_DELAY_MS = 400;
const RETRY_DELAYS_MS = [5_000, 15_000, 60_000, 300_000];
const MAX_SAVE_ROUNDS = 6;
/** More unanswered saves than this only happen without internet, where none of them arrived. */
const MAX_SENT_SAVES = 40;
const LOGIN_CHECK_TIMEOUT_MS = 5_000;
const LINK_TIMEOUT_MS = 5_000;
const SAVE_BEFORE_SIGN_OUT_MS = 10_000;

/** waiting: the last try failed, and the app tries again. sign_in_needed: the login on this phone has ended. */
export type CloudSaveState = 'guest' | 'saved' | 'saving' | 'waiting' | 'sign_in_needed';
export interface CloudSaveStatus {
  state: CloudSaveState;
  /** The profile is saved, but card backs, emotes or choices are not yet. */
  areItemsWaiting: boolean;
  /** Failed tries in a row. */
  failures: number;
}

/** What this phone knows about the online save of the signed-in account. */
interface CloudBook {
  userId: string;
  phoneId: string;
  /** The last state that is surely online. */
  base: OnlineRow | null;
  sent: SentSave[];
  start: 'guest' | 'old_version';
}
/** What this phone knows about coin and gem packs from Google Play. */
interface PayBook {
  /** Names this phone as the buyer when a guest pays, so no other phone can add the same pack. */
  phoneId: string;
  /** Packs this phone has added, no matter for which account. They are never added again. */
  credited: string[];
  /** Packs inside the current balance that are not surely online yet. */
  packs: PaidPack[];
}
const MAX_CREDITED_PACKS = 500;
/** Google Play takes at most this many characters. */
const MAX_BUYER_ID_LENGTH = 64;

/**
 * already: this purchase was added before. other_account: it belongs to somebody else.
 * not_saved: the phone could not store it, so nothing was added.
 */
export type PackCredit = 'credited' | 'already' | 'other_account' | 'not_saved';

interface KeptProgress {
  state: AccountState;
  book: CloudBook;
  keptAt: number;
}

export interface LeaderboardEntry {
  id: string;
  nickname: string;
  avatarId: string;
  level: number;
  coins: number;
  wins: number;
  winStreak: number;
}

export interface DailyBotEarnings {
  date: string; // YYYY-MM-DD
  coinsEarned: number;
}

// In-memory fallback for test environments or SSR where window/native storage is inaccessible
const memoryStorage: Record<string, string> = {};

async function storageGet(key: string): Promise<string | null> {
  // 1. Try AsyncStorage
  try {
    const val = await AsyncStorage.getItem(key);
    if (val !== null && val !== undefined) {
      return val;
    }
  } catch {
    // ignore
  }

  // 2. Fallback to window.localStorage on web preview / browser
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const val = window.localStorage.getItem(key);
      if (val !== null && val !== undefined) {
        return val;
      }
    } catch {
      // ignore
    }
  }

  // 3. Fallback to in-memory dictionary
  return memoryStorage[key] ?? null;
}

async function storageSet(key: string, value: string): Promise<void> {
  memoryStorage[key] = value;

  // Mirror to AsyncStorage
  try {
    await AsyncStorage.setItem(key, value);
  } catch {
    // ignore
  }

  // Mirror to window.localStorage on web preview / browser
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // ignore
    }
  }
}

async function storageRemove(key: string): Promise<void> {
  delete memoryStorage[key];
  try {
    await AsyncStorage.removeItem(key);
  } catch {
    // ignore
  }
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // ignore
    }
  }
}

/** Stored inside the profile, in the same write, so the two always belong together after a crash. */
let cloudBook: CloudBook | null = null;

function createBook(userId: string, start: CloudBook['start']): CloudBook {
  return { userId, phoneId: Math.random().toString(36).slice(2, 10), base: null, sent: [], start };
}

/** Also inside the profile: a pack and the note that it was added must never be separated by a crash. */
let payBook: PayBook = createPayBook();

function createPayBook(): PayBook {
  return { phoneId: `phone-${generateUUID()}`.slice(0, MAX_BUYER_ID_LENGTH), credited: [], packs: [] };
}

function readPayBook(stored: any): PayBook {
  if (typeof stored?.phoneId !== 'string' || !Array.isArray(stored.credited) || !Array.isArray(stored.packs)) {
    return createPayBook();
  }
  return stored;
}

const PROFILE_KEYS = [STORAGE_KEY, LEGACY_STORAGE_KEY, ALT_STORAGE_KEY];

/** Returns the text that was written. */
async function writeProfile(profile: PlayerProfile): Promise<string> {
  const cloud = cloudBook?.userId === profile.id ? cloudBook : undefined;
  if (!cloud?.base) payBook = { ...payBook, packs: limitPacks(payBook.packs, profile) };
  const json = JSON.stringify({ ...profile, cloud, pay: payBook });
  for (const key of PROFILE_KEYS) await storageSet(key, json);
  return json;
}

async function persistProfile(profile: PlayerProfile, updatedAtMs: number = Date.now()): Promise<string> {
  const json = await writeProfile(profile);
  await storageSet(LOCAL_PROFILE_UPDATED_AT_KEY, String(updatedAtMs));
  return json;
}

/** storageSet hides a full or broken disk. Paid packs need to know. */
async function isProfileOnDisk(json: string): Promise<boolean> {
  try {
    const stored = await Promise.all(PROFILE_KEYS.map((key) => AsyncStorage.getItem(key)));
    return stored.every((value) => value === json);
  } catch {
    return false;
  }
}

async function markGuestUnsyncedIfApplicable(profile: PlayerProfile): Promise<void> {
  if (!profile.isGuest) return;
  const lastSynced = await storageGet(LAST_SYNCED_USER_ID_KEY);
  if (!lastSynced || lastSynced === 'guest') {
    await storageSet(HAS_UNSYNCED_GUEST_PROGRESS_KEY, '1');
  }
}

function generateUUID(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    try {
      return crypto.randomUUID();
    } catch {
      // fallback
    }
  }
  return 'guest_' + Date.now().toString(36) + '_' + Math.random().toString(36).substring(2, 9);
}

let accountItems: typeof import('./accountItems') | null = null;

/** Loaded when it is needed, because the shop itself uses this service. */
function getAccountItems(): typeof import('./accountItems') {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  accountItems ??= require('./accountItems') as typeof import('./accountItems');
  return accountItems;
}

function createGuestProfile(): PlayerProfile {
  return {
    id: generateUUID(),
    nickname: 'Player',
    avatarId: DEFAULT_AVATAR_ID,
    unlockedAvatars: [...DEFAULT_UNLOCKED_AVATARS],
    level: 1,
    currentXp: 0,
    xpToNextLevel: 100,
    coins: 250,
    gems: 10,
    stats: normalizePlayerStats(null),
    isGuest: true,
  };
}

function applyXpAndCurrencyDelta(
  current: PlayerProfile,
  earnedCoins: number,
  earnedXp: number
): { updated: PlayerProfile; rewardResult: AwardRewardsResult } {
  let currentXp = current.currentXp + earnedXp;
  let level = current.level;
  let xpToNextLevel = current.xpToNextLevel || level * 100;

  let leveledUp = false;
  let bonusCoins = 0;
  let bonusGems = 0;

  while (currentXp >= xpToNextLevel) {
    leveledUp = true;
    currentXp -= xpToNextLevel;
    level += 1;
    xpToNextLevel = level * 100;
    bonusCoins += 100;
    bonusGems += 5;
  }

  const totalCoins = current.coins + earnedCoins + bonusCoins;
  const totalGems = current.gems + bonusGems;

  const updated: PlayerProfile = {
    ...current,
    level,
    currentXp,
    xpToNextLevel,
    coins: totalCoins,
    gems: totalGems,
  };

  return {
    updated,
    rewardResult: {
      leveledUp,
      newLevel: level,
      bonusCoins,
      bonusGems,
      earnedXp,
      earnedCoins,
      currentXp,
      xpToNextLevel,
    },
  };
}

class PlayerProfileService {
  private cachedProfile: PlayerProfile | null = null;
  private listeners: Set<(profile: PlayerProfile) => void> = new Set();
  private lastCloudRefreshAt: number = 0;
  private cloudRefreshInFlight: Promise<PlayerProfile> | null = null;
  private mutationQueue: Promise<any> = Promise.resolve();
  /** Requests to the online save, one at a time. Never wait for it inside the mutation queue. */
  private onlineQueue: Promise<any> = Promise.resolve();
  /** Goes up when the account on this phone changes, so a late answer cannot touch the next account. */
  private accountEpoch = 0;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private saveDueAt = 0;
  private saveInFlight: Promise<void> | null = null;
  private nextSave: Promise<void> | null = null;
  private stopWatchingItems: (() => void) | null = null;
  private cloudStatus: CloudSaveStatus = { state: 'guest', areItemsWaiting: false, failures: 0 };
  private cloudStatusListeners: Set<(status: CloudSaveStatus) => void> = new Set();
  private leaderboardCache: Map<string, { entries: LeaderboardEntry[]; fetchedAt: number }> =
    new Map();

  /**
   * Serializes read-modify-write profile operations so concurrent match-end updates
   * (e.g., recordMatchResult + awardMatchRewards) never overwrite each other's state.
   */
  private runSerializedMutation<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.mutationQueue.then(fn, fn);
    this.mutationQueue = next.catch(() => {});
    return next;
  }

  private runOnline<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.onlineQueue.then(fn, fn);
    this.onlineQueue = next.catch(() => {});
    return next;
  }

  /**
   * Subscribe to profile updates. Returns an unsubscribe function.
   */
  public subscribe(listener: (profile: PlayerProfile) => void): () => void {
    this.listeners.add(listener);
    if (this.cachedProfile) {
      listener(this.cachedProfile);
    }
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    if (this.cachedProfile) {
      for (const listener of this.listeners) {
        try {
          listener(this.cachedProfile);
        } catch (err) {
          console.warn('Error in player profile subscriber listener:', err);
        }
      }
    }
  }

  /**
   * Reads the profile from persistent storage. If none exists, creates and saves default.
   */
  public async getProfile(forceRefresh = false): Promise<PlayerProfile> {
    // Reading again in the middle of a change would bring back the state before it
    if (forceRefresh) return this.runSerializedMutation(() => this.loadProfileUnsafe(true));
    return this.loadProfileUnsafe();
  }

  private async loadProfileUnsafe(forceRefresh = false): Promise<PlayerProfile> {
    if (this.cachedProfile && !forceRefresh) {
      return this.cachedProfile;
    }

    // 1. Check all storage keys, prioritizing ALT_STORAGE_KEY (@rival_card_profile)
    const [rawAlt, rawMain, rawLegacy] = await Promise.all([
      storageGet(ALT_STORAGE_KEY),
      storageGet(STORAGE_KEY),
      storageGet(LEGACY_STORAGE_KEY),
    ]);

    const candidates: any[] = [];
    for (const item of [rawAlt, rawMain, rawLegacy]) {
      if (item) {
        try {
          const parsed = JSON.parse(item);
          if (parsed && typeof parsed === 'object') {
            candidates.push(parsed);
          }
        } catch {
          // ignore
        }
      }
    }

    if (candidates.length > 0) {
      // Pick the candidate with the highest progression score
      // Score = (level * 10000) + currentXp + coins + (wins * 100)
      const best = candidates.reduce((prev, curr) => {
        const prevScore =
          ((prev.level || 1) * 10000) +
          (prev.currentXp || 0) +
          (prev.coins || 0) +
          ((prev.stats?.wins || 0) * 100);
        const currScore =
          ((curr.level || 1) * 10000) +
          (curr.currentXp || 0) +
          (curr.coins || 0) +
          ((curr.stats?.wins || 0) * 100);
        return currScore > prevScore ? curr : prev;
      }, candidates[0]);

      try {
        const level = typeof best.level === 'number' && best.level >= 1 ? best.level : 1;
        const currentXp = typeof best.currentXp === 'number' && best.currentXp >= 0 ? best.currentXp : 0;
        const xpToNextLevel =
          typeof best.xpToNextLevel === 'number' && best.xpToNextLevel > 0
            ? best.xpToNextLevel
            : level * 100;
        const coins = typeof best.coins === 'number' && best.coins >= 0 ? best.coins : 250;
        const gems = typeof best.gems === 'number' && best.gems >= 0 ? best.gems : 10;
        const isGuest = typeof best.isGuest === 'boolean' ? best.isGuest : true;
        const email = typeof best.email === 'string' && best.email ? best.email : undefined;
        const unlockedAvatars = normalizeAllUnlockedAvatars(
          best.unlockedAvatars ?? best.unlocked_avatars,
          best.avatarId
        );
        const candidateAvatarId = normalizeAnyAvatarKey(best.avatarId);
        const normalizedAvatarId =
          candidateAvatarId && isAnyAvatarUnlocked(unlockedAvatars, candidateAvatarId)
            ? candidateAvatarId
            : DEFAULT_AVATAR_ID;

        this.cachedProfile = {
          id: typeof best.id === 'string' && best.id ? best.id : generateUUID(),
          nickname:
            typeof best.nickname === 'string' && best.nickname.trim()
              ? best.nickname.trim().slice(0, 16)
              : 'Player',
          avatarId: normalizedAvatarId,
          unlockedAvatars,
          level,
          currentXp,
          xpToNextLevel,
          coins,
          gems,
          stats: normalizePlayerStats(best.stats),
          isGuest,
          email,
        };
        payBook = readPayBook(best.pay);
        await this.loadBook(best.cloud);
        this.notify();
        return this.cachedProfile;
      } catch (err) {
        console.warn('Failed to parse stored player profile:', err);
      }
    }

    // Initialize brand new default profile
    const defaultProfile = createGuestProfile();

    cloudBook = null;
    payBook = createPayBook();
    this.cachedProfile = defaultProfile;
    await persistProfile(defaultProfile);
    this.notify();
    return defaultProfile;
  }

  private async loadBook(stored: any): Promise<void> {
    const { id, isGuest } = this.cachedProfile!;
    if (isGuest) {
      cloudBook = null;
    } else if (stored?.userId === id && typeof stored.phoneId === 'string' && Array.isArray(stored.sent)) {
      cloudBook = stored;
    } else {
      // The first start after versionCode 7 or 8. Version 8 may have signed in without reaching the online save.
      const [hadFailedSave, lastSyncedId] = await Promise.all([
        storageGet(PENDING_CLOUD_SYNC_KEY),
        storageGet(LAST_SYNCED_USER_ID_KEY),
      ]);
      cloudBook = createBook(id, hadFailedSave === '1' && lastSyncedId !== id ? 'guest' : 'old_version');
    }
  }

  /**
   * Updates and persists the player nickname (max 16 characters).
   */
  public async updateNickname(name: string): Promise<PlayerProfile> {
    return this.runSerializedMutation(async () => {
      const current = await this.loadProfileUnsafe();
      const cleanName = name.trim().slice(0, 16) || 'Player';
      const updated: PlayerProfile = {
        ...current,
        nickname: cleanName,
      };
      this.cachedProfile = updated;
      await persistProfile(updated);
      await markGuestUnsyncedIfApplicable(updated);
      this.notify();
      if (!updated.isGuest) {
        this.performSyncProfileToCloud(updated, true).catch(() => {});
      }
      return updated;
    });
  }

  /**
   * Updates and persists the selected avatar ID (only if unlocked; invalid IDs fall back to 'fox').
   */
  public async updateAvatar(avatarId: string): Promise<PlayerProfile> {
    return this.runSerializedMutation(async () => {
      const current = await this.loadProfileUnsafe();
      const normalizedKey = normalizeAnyAvatarKey(avatarId);

      if (!normalizedKey) {
        const updated: PlayerProfile = {
          ...current,
          avatarId: DEFAULT_AVATAR_ID,
        };
        this.cachedProfile = updated;
        await persistProfile(updated);
        await markGuestUnsyncedIfApplicable(updated);
        this.notify();
        if (!updated.isGuest) {
          this.performSyncProfileToCloud(updated, true).catch(() => {});
        }
        return updated;
      }

      // Guard against equipping locked progression or unpurchased VIP avatars
      if (!isAnyAvatarUnlocked(current.unlockedAvatars, normalizedKey)) {
        return current;
      }

      const updated: PlayerProfile = {
        ...current,
        avatarId: normalizedKey,
      };
      this.cachedProfile = updated;
      await persistProfile(updated);
      await markGuestUnsyncedIfApplicable(updated);
      this.notify();
      if (!updated.isGuest) {
        this.performSyncProfileToCloud(updated, true).catch(() => {});
      }
      return updated;
    });
  }

  /**
   * Grants a real-money IAP VIP Store Exclusive avatar unlock onto the player's profile
   * (and optionally equips it immediately), persisting locally and syncing to Supabase.
   * Distinct from `unlockAvatar`, which strictly enforces the Level + Coin/Gem progression ladder.
   */
  public async grantVipAvatarUnlock(
    vipAvatarId: string,
    options?: { equip?: boolean; isReturned?: boolean }
  ): Promise<{
    success: boolean;
    newlyUnlocked: boolean;
    profile: PlayerProfile;
    error?: string;
  }> {
    return this.runSerializedMutation(async () => {
      const current = await this.loadProfileUnsafe();
      const vipKey = normalizeVipAvatarKey(vipAvatarId);

      if (!vipKey) {
        return {
          success: false,
          newlyUnlocked: false,
          profile: current,
          error: 'Unknown VIP avatar.',
        };
      }

      const wasAlreadyUnlocked = isVipAvatarUnlocked(current.unlockedAvatars, vipKey);
      const shouldEquip = options?.equip ?? true;
      const nextAvatarId = shouldEquip ? vipKey : current.avatarId;
      const updatedUnlocked = normalizeAllUnlockedAvatars(
        [...current.unlockedAvatars, vipKey],
        nextAvatarId
      );

      const updated: PlayerProfile = {
        ...current,
        unlockedAvatars: updatedUnlocked,
        avatarId: nextAvatarId,
      };

      this.cachedProfile = updated;
      await persistProfile(updated);
      // An avatar given back by Google Play is not new progress, so an online save still wins at sign-in
      if (!options?.isReturned) await markGuestUnsyncedIfApplicable(updated);
      this.notify();
      if (!updated.isGuest) {
        this.performSyncProfileToCloud(updated, true).catch(() => {});
      }

      return {
        success: true,
        newlyUnlocked: !wasAlreadyUnlocked,
        profile: updated,
      };
    });
  }

  /**
   * Unlocks an avatar permanently if the player meets its requiredLevel, coinCost, and gemCost,
   * deducts both currencies atomically, equips it immediately, saves locally, and syncs to Supabase.
   */
  public async unlockAvatar(avatarId: string): Promise<UnlockAvatarResult> {
    return this.runSerializedMutation(async () => {
      const current = await this.loadProfileUnsafe();
      const key = normalizeAvatarKey(avatarId);

      if (!key) {
        return {
          success: false,
          profile: current,
          reason: 'invalid_avatar',
          error: 'Unknown avatar.',
        };
      }

      const avatar = getProgressionAvatarConfig(key);
      const gemCost = avatar.gemCost ?? 0;

      if (isAvatarUnlocked(current.unlockedAvatars, key)) {
        return {
          success: false,
          profile: current,
          avatar,
          reason: 'already_unlocked',
          error: `${avatar.label} is already unlocked.`,
        };
      }

      if (current.level < avatar.requiredLevel) {
        return {
          success: false,
          profile: current,
          avatar,
          reason: 'level_too_low',
          error: `Reach Level ${avatar.requiredLevel} to unlock!`,
        };
      }

      if (current.coins < avatar.coinCost) {
        return {
          success: false,
          profile: current,
          avatar,
          reason: 'insufficient_coins',
          error:
            gemCost > 0 && current.gems < gemCost
              ? `Need ${avatar.coinCost.toLocaleString()} coins and ${gemCost} gems.`
              : `Not enough coins! Need ${avatar.coinCost.toLocaleString()} coins.`,
        };
      }

      if (gemCost > 0 && current.gems < gemCost) {
        return {
          success: false,
          profile: current,
          avatar,
          reason: 'insufficient_gems',
          error: `Not enough gems! Need ${gemCost.toLocaleString()} gems.`,
        };
      }

      const updatedUnlocked = normalizeAllUnlockedAvatars([...current.unlockedAvatars, key], key);
      const updated: PlayerProfile = {
        ...current,
        coins: current.coins - avatar.coinCost,
        gems: current.gems - gemCost,
        unlockedAvatars: updatedUnlocked,
        avatarId: key,
      };

      this.cachedProfile = updated;
      await persistProfile(updated);
      await markGuestUnsyncedIfApplicable(updated);
      this.notify();
      if (!updated.isGuest) {
        this.performSyncProfileToCloud(updated, true).catch(() => {});
      }

      return {
        success: true,
        profile: updated,
        avatar,
      };
    });
  }

  private async getRecordedIdsForKey(storageKey: string): Promise<string[]> {
    try {
      const raw = await storageGet(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed.filter((id): id is string => typeof id === 'string');
        }
      }
    } catch {
      // ignore
    }
    return [];
  }

  private async markIdRecordedForKey(storageKey: string, matchId: string): Promise<void> {
    const existing = await this.getRecordedIdsForKey(storageKey);
    if (existing.includes(matchId)) return;
    const updated = [...existing, matchId].slice(-100);
    await storageSet(storageKey, JSON.stringify(updated));
  }

  private async getRecordedMatchIds(): Promise<string[]> {
    return this.getRecordedIdsForKey(RECORDED_MATCHES_STORAGE_KEY);
  }

  private async markMatchIdRecorded(matchId: string): Promise<void> {
    await this.markIdRecordedForKey(RECORDED_MATCHES_STORAGE_KEY, matchId);
  }

  /** Called after every change. It only starts the save, which always sends the newest state. */
  private async performSyncProfileToCloud(profile: PlayerProfile, _always?: boolean): Promise<void> {
    if (!profile.isGuest) this.requestCloudSave();
  }

  /** Call once at the app start: loads and saves what is new, and from then on also saves items and choices. */
  public async startCloudSync(): Promise<void> {
    this.stopWatchingItems ??= getAccountItems().watchAccountItems(() => {
      void this.runSerializedMutation(async () => {
        const profile = await this.loadProfileUnsafe();
        // Also for guests: remembers when a choice was made
        await this.readAccount(profile);
        if (!profile.isGuest) this.requestCloudSave();
      });
    });
    await this.runSerializedMutation(async () => this.readAccount(await this.loadProfileUnsafe()));
    await this.refreshFromCloudIfAuthenticated(true);
    await this.flushCloudSave();
  }

  public getCloudStatus(): CloudSaveStatus {
    return this.cloudStatus;
  }

  public subscribeCloudStatus(listener: (status: CloudSaveStatus) => void): () => void {
    this.cloudStatusListeners.add(listener);
    listener(this.cloudStatus);
    return () => {
      this.cloudStatusListeners.delete(listener);
    };
  }

  private setCloudStatus(status: CloudSaveStatus): void {
    const { state, areItemsWaiting, failures } = this.cloudStatus;
    if (status.state === state && status.areItemsWaiting === areItemsWaiting && status.failures === failures) return;
    this.cloudStatus = status;
    this.cloudStatusListeners.forEach((listener) => listener(status));
  }

  /** Saves soon, or later after a failed try. An earlier plan stays. */
  private requestCloudSave(delayMs: number = SAVE_DELAY_MS): void {
    const dueAt = Date.now() + delayMs;
    if (this.saveTimer && this.saveDueAt <= dueAt) return;
    this.cancelPlannedSave();
    this.saveDueAt = dueAt;
    this.saveTimer = setTimeout(() => void this.flushCloudSave(), delayMs);
    // Lets the test runner finish. On a phone the timer is only a number.
    (this.saveTimer as { unref?: () => void }).unref?.();
  }

  private cancelPlannedSave(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
  }

  /** Saves now everything that is not online yet. Never throws. The result is in getCloudStatus(). */
  public flushCloudSave(): Promise<void> {
    this.cancelPlannedSave();
    if (!this.saveInFlight) {
      this.saveInFlight = this.runCloudSave()
        .catch((err) => console.error('[CloudSave] Saving failed:', err?.message || err))
        .finally(() => {
          this.saveInFlight = null;
        });
      return this.saveInFlight;
    }
    // The running one may already be past the newest change, or belong to the account before
    this.nextSave ??= this.saveInFlight.then(() => {
      this.nextSave = null;
      return this.flushCloudSave();
    });
    return this.nextSave;
  }

  private async runCloudSave(): Promise<void> {
    if ((await this.getProfile()).isGuest) {
      this.setCloudStatus({ state: 'guest', areItemsWaiting: false, failures: 0 });
      return;
    }
    const epoch = this.accountEpoch;
    const failure = await this.runOnline(() => this.saveNewestState(epoch)).catch((err): CloudFailure => {
      console.error('[CloudSave] Saving failed:', err?.message || err);
      return 'refused';
    });
    const unsaved = await this.readUnsaved();
    if (epoch !== this.accountEpoch) return;
    this.finishCloudSave(failure, unsaved);
  }

  private finishCloudSave(failure: CloudFailure | 'sign_in_needed' | null, unsaved: Unsaved): void {
    const areItemsWaiting = unsaved.items;
    if (failure === 'sign_in_needed' || failure === 'deleted') {
      // Trying again is useless until the player signs in
      this.setCloudStatus({ state: 'sign_in_needed', areItemsWaiting, failures: this.cloudStatus.failures + 1 });
      return;
    }
    // Without internet, but there was nothing to save
    if (failure && (unsaved.progress || unsaved.items)) {
      const failures = this.cloudStatus.failures + 1;
      this.setCloudStatus({ state: 'waiting', areItemsWaiting, failures });
      this.requestCloudSave(RETRY_DELAYS_MS[Math.min(failures, RETRY_DELAYS_MS.length) - 1]);
      return;
    }
    this.setCloudStatus({ state: unsaved.progress ? 'saving' : 'saved', areItemsWaiting, failures: 0 });
    if (unsaved.progress) this.requestCloudSave(RETRY_DELAYS_MS[0]);
    else if (areItemsWaiting) this.requestCloudSave(isInventoryMissing() ? MISSING_COLUMN_RETRY_MS : RETRY_DELAYS_MS[0]);
  }

  private async readUnsaved(): Promise<Unsaved> {
    return this.runSerializedMutation(async () => {
      const profile = await this.loadProfileUnsafe();
      if (profile.isGuest) return { progress: false, items: false, boughtItems: false };
      return findUnsaved(await this.readAccount(profile), cloudBook?.base ?? null);
    });
  }

  /** Without a login the server would refuse every save, so the player must know. */
  private async readLogin(userId: string): Promise<'ok' | 'offline' | 'sign_in_needed'> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const { data, error } = await Promise.race([
        supabase.auth.getSession(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('login check timeout')), LOGIN_CHECK_TIMEOUT_MS);
        }),
      ]);
      if (data?.session?.user?.id === userId) return 'ok';
      if (error?.name === 'AuthRetryableFetchError') return 'offline';
      console.error('[CloudSave] The login on this phone has ended:', error?.message || 'no login found');
      return 'sign_in_needed';
    } catch {
      return 'offline';
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /** Runs until nothing is unsaved. Returns why it stopped before that. */
  private async saveNewestState(epoch: number): Promise<CloudFailure | 'sign_in_needed' | null> {
    let isNewRow = false;
    let isSaved = false;
    for (let round = 0; round < MAX_SAVE_ROUNDS; round++) {
      if (epoch !== this.accountEpoch || !cloudBook) return null;
      const { userId, base } = cloudBook;
      const login = await this.readLogin(userId);
      if (login !== 'ok') return login;

      // Never write over something this phone has not seen
      const isBaseComplete = base !== null && (base.inventory !== null || isInventoryMissing());
      if (!isNewRow && !isBaseComplete) {
        const pulled = await this.pullOnlineSave(userId, epoch);
        if (pulled !== 'merged' && pulled !== 'no_row') return pulled;
        isNewRow = pulled === 'no_row';
        continue;
      }

      const save = await this.runSerializedMutation(() => this.prepareSave(epoch, isNewRow));
      if (!save) return null;
      if (this.cloudStatus.state !== 'waiting') this.setCloudStatus({ ...this.cloudStatus, state: 'saving' });
      const result = await saveProfileRow(save.row);
      isSaved = result === 'saved';
      if (isSaved) {
        const saved = asOnlineRow(save.state, save.at, save.row.values.inventory ?? null);
        await this.runSerializedMutation(() => this.confirmSave(epoch, saved));
        isNewRow = false;
        continue;
      }
      if (result !== 'offline') await this.runSerializedMutation(() => this.forgetRefusedSave(epoch, save.at));
      if (result === 'changed') {
        const pulled = await this.pullOnlineSave(userId, epoch);
        if (pulled !== 'merged' && pulled !== 'no_row') return pulled;
        isNewRow = pulled === 'no_row';
      } else if (result !== 'inventory_missing') {
        return result as CloudFailure;
      }
    }
    // Something changed after every save. The next try follows soon.
    return isSaved ? null : 'refused';
  }

  private async prepareSave(
    epoch: number,
    isNewRow: boolean
  ): Promise<{ row: RowToSave; state: AccountState; at: string } | null> {
    if (epoch !== this.accountEpoch || !cloudBook) return null;
    const profile = await this.loadProfileUnsafe();
    const state = await this.readAccount(profile);
    const base = isNewRow ? null : cloudBook.base;
    const unsaved = findUnsaved(state, base);
    const canSaveItems = !isInventoryMissing() && (base === null || base.inventory !== null);
    if (!unsaved.progress && !(unsaved.items && canSaveItems)) return null;

    // Remembered before sending: if the answer gets lost, the next save must not count the same coins twice
    const { sent } = cloudBook;
    const packs = (state.packs ?? []).map(({ key }) => key);
    const last = sent.at(-1);
    let save: SentSave;
    if (last && last.coins === state.coins && last.gems === state.gems) {
      save = { ...last, isMarked: last.isMarked && canSaveItems, tries: last.tries + 1, packs };
      cloudBook = { ...cloudBook, sent: [...sent.slice(0, -1), save] };
    } else {
      const after = Math.max(timeOf(cloudBook.base?.updatedAt), timeOf(last?.at));
      const at = new Date(Math.max(Date.now(), after + 1)).toISOString();
      save = { at, coins: state.coins, gems: state.gems, isMarked: canSaveItems, tries: 1, packs };
      cloudBook = { ...cloudBook, sent: [...sent, save].slice(-MAX_SENT_SAVES) };
    }
    await writeProfile(profile);

    const { at } = save;
    const { stats, choices } = state;
    const values: Record<string, any> = {
      email: profile.email || '',
      nickname: choices.name,
      avatar_id: choices.avatar,
      unlocked_avatars: state.avatars,
      level: state.level,
      current_xp: state.xp,
      xp_to_next_level: state.xpToNext,
      coins: state.coins,
      gems: state.gems,
      games_played: stats.gamesPlayed,
      wins: stats.wins,
      losses: stats.losses,
      win_streak: stats.winStreak,
      best_streak: stats.bestStreak,
      rival_calls: stats.rivalCalls,
      is_guest: false,
      updated_at: at,
    };
    if (canSaveItems) values.inventory = writeInventory(state, base?.inventory ?? null, cloudBook.phoneId, at);
    const expected = base && {
      updated_at: base.updatedAt,
      coins: base.coins,
      gems: base.gems,
      level: base.level,
      current_xp: base.xp,
    };
    return { row: { userId: profile.id, values, expected }, state, at };
  }

  /** The server said no to the only try of this save, so its coins are surely not online. */
  private async forgetRefusedSave(epoch: number, at: string): Promise<void> {
    if (epoch !== this.accountEpoch || !cloudBook) return;
    const sent = cloudBook.sent.filter((save) => save.at !== at || save.tries > 1);
    if (sent.length === cloudBook.sent.length) return;
    cloudBook = { ...cloudBook, sent };
    await writeProfile(await this.loadProfileUnsafe());
  }

  private async confirmSave(epoch: number, base: OnlineRow): Promise<void> {
    if (epoch !== this.accountEpoch || !cloudBook) return;
    cloudBook = { ...cloudBook, base, sent: [] };
    const paidOnline = readPaidKeys(base.inventory);
    payBook = { ...payBook, packs: payBook.packs.filter(({ key }) => !paidOnline.includes(key)) };
    await writeProfile(await this.loadProfileUnsafe());
    await this.forgetOldSyncNotes(cloudBook.userId);
  }

  /** From here on the book knows more than the notes of versionCode 8. */
  private async forgetOldSyncNotes(userId: string): Promise<void> {
    await storageRemove(PENDING_CLOUD_SYNC_KEY);
    await storageRemove(HAS_UNSYNCED_GUEST_PROGRESS_KEY);
    await storageSet(LAST_SYNCED_USER_ID_KEY, userId);
  }

  private async pullOnlineSave(userId: string, epoch: number): Promise<'merged' | 'no_row' | CloudFailure> {
    const fetched = await fetchProfileRow(userId);
    if (fetched.failure) return fetched.failure;
    const { row } = fetched;
    if (!row) return 'no_row';
    await this.runSerializedMutation(async () => {
      if (epoch !== this.accountEpoch || !cloudBook) return;
      const profile = await this.loadProfileUnsafe();
      const { state, book } = await this.mergeOnlineRow(await this.readAccount(profile), cloudBook, row);
      await this.writeAccount(profile, state, book);
      await this.forgetOldSyncNotes(userId);
    });
    this.lastCloudRefreshAt = Date.now();
    return 'merged';
  }

  private async mergeOnlineRow(
    phone: AccountState,
    book: CloudBook,
    row: Record<string, any>
  ): Promise<{ state: AccountState; book: CloudBook }> {
    const online = readOnlineRow(row);
    const [hasPlayed, hadFailedSave, changedAt] = await Promise.all([
      storageGet(HAS_UNSYNCED_GUEST_PROGRESS_KEY),
      storageGet(PENDING_CLOUD_SYNC_KEY),
      storageGet(LOCAL_PROFILE_UPDATED_AT_KEY),
    ]);
    const state = mergeAccount(phone, online, {
      ...book,
      guestHasPlayed: hasPlayed === '1',
      hadFailedSave: hadFailedSave === '1',
      changedAt: Number(changedAt) || 0,
    });
    const sent = book.base && isSameSave(book.base, online) ? book.sent : [];
    return { state, book: { ...book, base: online, sent } };
  }

  /** Everything on this phone that belongs to the account. Call it inside the mutation queue. */
  private async readAccount(profile: PlayerProfile): Promise<AccountState> {
    const stats = normalizePlayerStats(profile.stats);
    const { date, coinsEarned } = await this.getDailyBotEarnings();
    return {
      level: profile.level,
      xp: profile.currentXp,
      xpToNext: profile.xpToNextLevel || profile.level * 100,
      coins: profile.coins,
      gems: profile.gems,
      stats: {
        gamesPlayed: stats.gamesPlayed,
        wins: stats.wins,
        losses: stats.losses ?? 0,
        winStreak: stats.winStreak,
        bestStreak: stats.bestStreak ?? 0,
        rivalCalls: stats.rivalCalls ?? 0,
      },
      avatars: normalizeAllUnlockedAvatars(profile.unlockedAvatars, profile.avatarId),
      ...(await getAccountItems().readAccountItems(profile.id, profile.nickname, profile.avatarId)),
      botDay: coinsEarned > 0 ? { date, coins: coinsEarned } : null,
      packs: payBook.packs,
    };
  }

  private async writeAccount(
    account: { id: string; email?: string },
    state: AccountState,
    book: CloudBook
  ): Promise<PlayerProfile> {
    const profile: PlayerProfile = {
      id: account.id,
      nickname: state.choices.name,
      avatarId: state.choices.avatar,
      unlockedAvatars: state.avatars,
      level: state.level,
      currentXp: state.xp,
      xpToNextLevel: state.xpToNext,
      coins: state.coins,
      gems: state.gems,
      stats: normalizePlayerStats(state.stats),
      isGuest: false,
      email: account.email,
    };
    // The items first: if the app is closed in between, the book must not know items that this phone does not have
    if (state.botDay) {
      const { date, coins } = state.botDay;
      await storageSet(DAILY_BOT_STORAGE_KEY, JSON.stringify({ date, coinsEarned: coins }));
    }
    await getAccountItems().applyAccountItems(account.id, state);
    cloudBook = book;
    payBook = { ...payBook, packs: state.packs ?? [] };
    this.cachedProfile = profile;
    await persistProfile(profile);
    this.notify();
    return profile;
  }

  /**
   * Brings changes from other phones to this one, and saves what is waiting here.
   * Uses a 45s TTL cache & in-flight deduplication to minimize egress on repeated opens.
   */
  public async refreshFromCloudIfAuthenticated(forceRefresh: boolean = false): Promise<PlayerProfile> {
    const local = await this.getProfile();
    if (local.isGuest) return local;
    const isFresh = this.lastCloudRefreshAt > 0 && Date.now() - this.lastCloudRefreshAt < CLOUD_REFRESH_TTL_MS;
    if (isFresh && !forceRefresh) {
      this.requestCloudSave(0);
      return local;
    }

    this.cloudRefreshInFlight ??= this.pullAndSave(local.id).finally(() => {
      this.cloudRefreshInFlight = null;
    });
    return this.cloudRefreshInFlight;
  }

  private async pullAndSave(userId: string): Promise<PlayerProfile> {
    const epoch = this.accountEpoch;
    await this.runOnline(async () => {
      if (epoch === this.accountEpoch && (await this.readLogin(userId)) === 'ok') {
        await this.pullOnlineSave(userId, epoch);
      }
    }).catch((err) => console.error('[CloudSave] Loading failed:', err?.message || err));
    // Also finds out if the login has ended
    this.requestCloudSave(0);
    return this.getProfile();
  }

  /**
   * Fetch indexed leaderboard entries using explicit column projection and a 45s TTL cache.
   */
  public async fetchLeaderboardTopPlayers(
    sortBy: 'coins' | 'wins' = 'coins',
    limit: number = 25,
    forceRefresh: boolean = false
  ): Promise<LeaderboardEntry[]> {
    const safeLimit = Math.max(1, Math.min(50, limit));
    const cacheKey = `${sortBy}:${safeLimit}`;
    const cached = this.leaderboardCache.get(cacheKey);
    const now = Date.now();

    if (!forceRefresh && cached && now - cached.fetchedAt < LEADERBOARD_TTL_MS) {
      return cached.entries;
    }

    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const { data, error } = await Promise.race([
        supabase
          .from('profiles')
          .select(LEADERBOARD_SELECT_COLUMNS)
          .eq('is_guest', false)
          .order(sortBy, { ascending: false })
          .limit(safeLimit),
        new Promise<any>((_, reject) => {
          timer = setTimeout(() => reject(new Error('leaderboard timeout')), 2500);
        }),
      ]).finally(() => {
        if (timer) clearTimeout(timer);
      });

      if (error || !Array.isArray(data)) {
        return cached?.entries ?? [];
      }

      const entries: LeaderboardEntry[] = data.map((row: any) => ({
        id: String(row.id || ''),
        nickname: String(row.nickname || 'Player'),
        avatarId: String(row.avatar_id || 'avatar_1'),
        level: typeof row.level === 'number' ? row.level : 1,
        coins: typeof row.coins === 'number' ? row.coins : 0,
        wins: typeof row.wins === 'number' ? row.wins : 0,
        winStreak: typeof row.win_streak === 'number' ? row.win_streak : 0,
      }));

      this.leaderboardCache.set(cacheKey, { entries, fetchedAt: Date.now() });
      return entries;
    } catch {
      return cached?.entries ?? [];
    }
  }

  /**
   * Records a qualifying public human-vs-human multiplayer match result,
   * updating gamesPlayed, wins, losses, winRate, winStreak, bestStreak, and rivalCalls.
   * Supports matchId idempotency to prevent double-counting on re-renders or remounts.
   */
  public async recordMatchResult(
    isWinner: boolean,
    options?: RecordMatchResultOptions
  ): Promise<PlayerProfile> {
    return this.runSerializedMutation(async () => {
      const current = await this.loadProfileUnsafe();
      const matchId = options?.matchId?.trim();
      if (matchId) {
        const recordedIds = await this.getRecordedMatchIds();
        if (recordedIds.includes(matchId)) {
          return current;
        }
      }

      const baseStats = normalizePlayerStats(current.stats);
      const nextGamesPlayed = baseStats.gamesPlayed + 1;
      const nextWins = isWinner ? baseStats.wins + 1 : baseStats.wins;
      const nextLosses = isWinner ? (baseStats.losses ?? 0) : (baseStats.losses ?? 0) + 1;
      const nextWinStreak = isWinner ? baseStats.winStreak + 1 : 0;
      const nextBestStreak = Math.max(baseStats.bestStreak ?? 0, nextWinStreak);
      const nextRivalCalls = (baseStats.rivalCalls ?? 0) + Math.max(0, options?.rivalCalls ?? 0);

      const updated: PlayerProfile = {
        ...current,
        stats: normalizePlayerStats({
          gamesPlayed: nextGamesPlayed,
          wins: nextWins,
          losses: nextLosses,
          winStreak: nextWinStreak,
          bestStreak: nextBestStreak,
          rivalCalls: nextRivalCalls,
        }),
      };

      this.cachedProfile = updated;
      await persistProfile(updated);
      if (matchId) {
        await this.markMatchIdRecorded(matchId);
      }
      await markGuestUnsyncedIfApplicable(updated);
      this.notify();

      if (!updated.isGuest) {
        await this.performSyncProfileToCloud(updated, true);
      }
      return updated;
    });
  }

  /**
   * Awards match rewards (XP and Coins) with Level-Up threshold detection.
   * Supports matchId idempotency so replaying the same matchId never double-grants rewards.
   */
  public async awardMatchRewards(
    isWinner: boolean,
    turnsPlayed: number = 0,
    matchType: 'online_ranked' | 'bot' | 'custom_private' | 'pass_and_play' = 'online_ranked',
    options?: { matchId?: string }
  ): Promise<AwardRewardsResult> {
    return this.runSerializedMutation(async () => {
      const current = await this.loadProfileUnsafe();
      const matchId = options?.matchId?.trim();
      if (matchId) {
        const recordedRewardIds = await this.getRecordedIdsForKey(RECORDED_REWARD_MATCHES_STORAGE_KEY);
        if (recordedRewardIds.includes(matchId)) {
          return {
            leveledUp: false,
            newLevel: current.level,
            bonusCoins: 0,
            bonusGems: 0,
            earnedXp: 0,
            earnedCoins: 0,
            currentXp: current.currentXp,
            xpToNextLevel: current.xpToNextLevel || current.level * 100,
          };
        }
      }

      let earnedXp = 0;
      let earnedCoins = 0;

      if (matchType === 'online_ranked') {
        earnedXp = isWinner ? 100 : 25;
        earnedCoins = isWinner ? 50 : 10;
      } else if (matchType === 'bot') {
        earnedXp = isWinner ? 20 : 5;
        const rawCoins = isWinner ? 10 : 2;

        // Soft cap: max 100 coins/day from bot matches
        const today = new Date().toISOString().slice(0, 10);
        const dailyRecord = await this.getDailyBotEarnings();
        const currentDayCoins = (dailyRecord.date === today) ? (dailyRecord.coinsEarned || 0) : 0;

        const remainingAllowance = Math.max(0, DAILY_BOT_COIN_CAP - currentDayCoins);
        earnedCoins = Math.min(rawCoins, remainingAllowance);

        // Persist updated daily bot coin earnings
        await storageSet(
          DAILY_BOT_STORAGE_KEY,
          JSON.stringify({
            date: today,
            coinsEarned: currentDayCoins + earnedCoins,
          })
        );
      } else {
        // 'pass_and_play' or 'custom_private': completely disabled
        earnedXp = 0;
        earnedCoins = 0;
      }

      // 3. Apply XP, coins & level-up progression via shared helper
      const { updated, rewardResult } = applyXpAndCurrencyDelta(current, earnedCoins, earnedXp);

      this.cachedProfile = updated;
      await persistProfile(updated);
      if (matchId) {
        await this.markIdRecordedForKey(RECORDED_REWARD_MATCHES_STORAGE_KEY, matchId);
      }
      await markGuestUnsyncedIfApplicable(updated);
      this.notify();
      if (!updated.isGuest && (earnedXp > 0 || earnedCoins > 0 || rewardResult.leveledUp)) {
        this.performSyncProfileToCloud(updated, true).catch(() => {});
      }

      return rewardResult;
    });
  }

  /**
   * Grants bonus coins and XP (e.g. from winning a match and watching the 2x Rewards ad),
   * applying the standard level-up progression loop and persisting/syncing the profile.
   */
  public async grantBonusRewards(
    bonusCoinsToAdd: number,
    bonusXpToAdd: number
  ): Promise<{ profile: PlayerProfile; rewardResult: AwardRewardsResult }> {
    return this.runSerializedMutation(async () => {
      const current = await this.loadProfileUnsafe();
      const safeCoins = Math.max(0, Math.floor(bonusCoinsToAdd));
      const safeXp = Math.max(0, Math.floor(bonusXpToAdd));

      const { updated, rewardResult } = applyXpAndCurrencyDelta(current, safeCoins, safeXp);

      this.cachedProfile = updated;
      await persistProfile(updated);
      await markGuestUnsyncedIfApplicable(updated);
      this.notify();
      if (!updated.isGuest && (safeXp > 0 || safeCoins > 0 || rewardResult.leveledUp)) {
        this.performSyncProfileToCloud(updated, true).catch(() => {});
      }

      return { profile: updated, rewardResult };
    });
  }

  /**
   * Retrieves the current daily bot earnings record.
   */
  public async getDailyBotEarnings(): Promise<DailyBotEarnings> {
    const today = new Date().toISOString().slice(0, 10);
    try {
      const raw = await storageGet(DAILY_BOT_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed.coinsEarned === 'number' && parsed.date === today) {
          return parsed;
        }
      }
    } catch {
      // ignore
    }
    return { date: today, coinsEarned: 0 };
  }

  /**
   * Resets the daily bot earnings record (useful for testing or day rollover).
   */
  public async resetDailyBotEarnings(): Promise<void> {
    await storageRemove(DAILY_BOT_STORAGE_KEY);
  }

  /**
   * Adds coins and/or gems to the player profile.
   */
  public async addCurrency(coins: number, gems: number): Promise<PlayerProfile> {
    return this.runSerializedMutation(async () => {
      const current = await this.loadProfileUnsafe();
      const updated: PlayerProfile = {
        ...current,
        coins: current.coins + Math.max(0, coins),
        gems: current.gems + Math.max(0, gems),
      };
      this.cachedProfile = updated;
      await persistProfile(updated);
      await markGuestUnsyncedIfApplicable(updated);
      this.notify();
      if (!updated.isGuest) {
        this.performSyncProfileToCloud(updated, true).catch(() => {});
      }
      return updated;
    });
  }

  /** Tells Google Play who is buying. It comes back inside the signed receipt, see creditPaidPack. */
  public async getBuyerId(): Promise<string> {
    return this.runSerializedMutation(async () => {
      const profile = await this.loadProfileUnsafe();
      if (!profile.isGuest) return profile.id.slice(0, MAX_BUYER_ID_LENGTH);
      // On the disk before the payment starts: a slow payment may arrive after a restart
      await writeProfile(profile);
      return payBook.phoneId;
    });
  }

  /**
   * Adds a coin or gem pack from Google Play. The caller has checked the signature of its receipt.
   * Every purchase counts once: the balance and the note about the pack are one write, and the online save carries
   * the note to the other phones of the account. Finish the purchase with Google Play only after 'credited' or
   * 'already', because only then it is really on the disk.
   */
  public async creditPaidPack(
    pack: PaidPack,
    buyer: { id: string | null; isBuyingNow: boolean }
  ): Promise<{ result: PackCredit; profile: PlayerProfile }> {
    return this.runSerializedMutation(async () => {
      const current = await this.loadProfileUnsafe();
      if (payBook.credited.includes(pack.key) || readPaidKeys(cloudBook?.base?.inventory).includes(pack.key)) {
        // It is finished with Google Play next, so the note about it must be on the disk in every copy
        const isStored = await isProfileOnDisk(await writeProfile(current));
        return { result: isStored ? 'already' : 'not_saved', profile: current };
      }
      // Without a name another phone could add the same purchase, so it only counts where it is being bought
      const isMine =
        buyer.id === null
          ? buyer.isBuyingNow
          : buyer.id === payBook.phoneId ||
            (!current.isGuest && buyer.id === current.id.slice(0, MAX_BUYER_ID_LENGTH));
      if (!isMine) return { result: 'other_account', profile: current };

      const bookBefore = payBook;
      payBook = {
        ...payBook,
        credited: [...payBook.credited, pack.key].slice(-MAX_CREDITED_PACKS),
        packs: [...payBook.packs, current.isGuest ? pack : { ...pack, receipt: undefined }],
      };
      const updated: PlayerProfile = {
        ...current,
        coins: current.coins + pack.coins,
        gems: current.gems + pack.gems,
      };
      if (!(await isProfileOnDisk(await persistProfile(updated)))) {
        payBook = bookBefore;
        await writeProfile(current);
        return { result: 'not_saved', profile: current };
      }
      this.cachedProfile = updated;
      this.notify();
      if (!updated.isGuest) this.requestCloudSave();
      return { result: 'credited', profile: updated };
    });
  }

  /**
   * Deducts coins and/or gems from the player profile if sufficient funds exist.
   * Returns true if successful, or false if insufficient balance.
   */
  public async deductCurrency(coins: number, gems: number): Promise<boolean> {
    return this.runSerializedMutation(async () => {
      const current = await this.loadProfileUnsafe();
      const cleanCoins = Math.max(0, coins);
      const cleanGems = Math.max(0, gems);
      if (current.coins < cleanCoins || current.gems < cleanGems) {
        return false;
      }
      const updated: PlayerProfile = {
        ...current,
        coins: current.coins - cleanCoins,
        gems: current.gems - cleanGems,
      };
      this.cachedProfile = updated;
      await persistProfile(updated);
      await markGuestUnsyncedIfApplicable(updated);
      this.notify();
      if (!updated.isGuest) {
        this.performSyncProfileToCloud(updated, true).catch(() => {});
      }
      return true;
    });
  }

  /**
   * Synchronous getter for current cached profile or null.
   */
  public getCachedProfile(): PlayerProfile | null {
    return this.cachedProfile;
  }

  /** Ends everything that is still running for the account on this phone. */
  private leaveAccount(): void {
    this.accountEpoch += 1;
    this.cancelPlannedSave();
    this.lastCloudRefreshAt = 0;
    this.cloudRefreshInFlight = null;
    this.leaderboardCache.clear();
    this.setCloudStatus({ state: 'guest', areItemsWaiting: false, failures: 0 });
  }

  private async startAsNewGuest(): Promise<PlayerProfile> {
    const guest = createGuestProfile();
    const previousId = this.cachedProfile?.id ?? '';
    cloudBook = null;
    // Which packs were added stays known for the next account on this phone
    payBook = { ...payBook, packs: [] };
    this.cachedProfile = guest;
    await persistProfile(guest);
    await this.removeAccountData(previousId);
    this.notify();
    return guest;
  }

  private async removeAccountData(accountId: string): Promise<void> {
    await storageRemove('@rivalcard:active_online_match');
    await storageRemove(RECORDED_MATCHES_STORAGE_KEY);
    await storageRemove(RECORDED_REWARD_MATCHES_STORAGE_KEY);
    await storageRemove(PENDING_CLOUD_SYNC_KEY);
    await storageRemove(LAST_SYNCED_USER_ID_KEY);
    await storageRemove(HAS_UNSYNCED_GUEST_PROGRESS_KEY);
    await storageRemove(LOCAL_PROFILE_UPDATED_AT_KEY);
    await storageRemove(DAILY_BOT_STORAGE_KEY);
    await getAccountItems().removeAccountItems(accountId);
  }

  /**
   * Reset profile (clears storage & cache for testing).
   */
  public async resetProfile(): Promise<PlayerProfile> {
    return this.runSerializedMutation(async () => {
      this.leaveAccount();
      await storageRemove(KEPT_PROGRESS_KEY);
      payBook = createPayBook();
      return this.startAsNewGuest();
    });
  }

  private async readKeptProgress(): Promise<Record<string, KeptProgress>> {
    try {
      return JSON.parse((await storageGet(KEPT_PROGRESS_KEY)) ?? '{}');
    } catch {
      return {};
    }
  }

  private async removeKeptProgress(accountId: string): Promise<void> {
    const { [accountId]: removed, ...others } = await this.readKeptProgress();
    if (removed) await storageSet(KEPT_PROGRESS_KEY, JSON.stringify(others));
  }

  /** Before another player uses this phone: progress and items that are not online stay here for this account. */
  private async keepUnsavedProgress(profile: PlayerProfile): Promise<void> {
    const book = cloudBook ?? createBook(profile.id, 'old_version');
    const state = await this.readAccount(profile);
    const unsaved = findUnsaved(state, book.base);
    if (!unsaved.progress && !unsaved.items) return;
    const kept = { ...(await this.readKeptProgress()), [profile.id]: { state, book, keptAt: Date.now() } };
    const newest = Object.entries(kept).sort(([, a], [, b]) => b.keptAt - a.keptAt);
    await storageSet(KEPT_PROGRESS_KEY, JSON.stringify(Object.fromEntries(newest.slice(0, MAX_KEPT_ACCOUNTS))));
  }

  /**
   * Connects the phone with a Google account and puts both together, see utils/cloudMerge.ts:
   * - A guest without an online save brings all progress into the new account.
   * - The same account again (also after its login ended) keeps the progress of this phone.
   * - Another account starts with its own progress. The one before is kept if it was not saved.
   */
  public async migrateAndLinkGuestAccount(
    authUser: AuthUserLike,
    remoteProfileOverride?: any
  ): Promise<PlayerProfile> {
    if (!authUser?.id) return this.getProfile();
    const epoch = this.accountEpoch;
    const profile = await this.runOnline(async () => {
      let row: Record<string, any> | null | undefined = remoteProfileOverride;
      if (row === undefined && (await this.readLogin(authUser.id)) === 'ok') {
        row = (await fetchProfileRow(authUser.id, LINK_TIMEOUT_MS)).row;
      }
      return this.runSerializedMutation(() =>
        // The player signed out or deleted the account while this was waiting
        epoch === this.accountEpoch ? this.linkAccount(authUser, row) : this.loadProfileUnsafe()
      );
    });
    this.requestCloudSave(0);
    return profile;
  }

  /** Packs a guest bought move into the account only with a receipt that Google Play signed. */
  private checkGuestPacks(state: AccountState): AccountState {
    const packs = state.packs ?? [];
    if (packs.length === 0) return state;
    // Loaded when it is needed, because the store itself uses this service
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { iapService } = require('./iapService') as typeof import('./iapService');
    const valid = packs.filter((pack) => iapService.isPackConfirmed(pack));
    const refused = packs.filter((pack) => !valid.includes(pack));
    return {
      ...state,
      coins: refused.reduce((coins, pack) => Math.max(0, coins - pack.coins), state.coins),
      gems: refused.reduce((gems, pack) => Math.max(0, gems - pack.gems), state.gems),
      packs: valid.map(({ key, coins, gems }) => ({ key, coins, gems })),
    };
  }

  /** row: null when the account has no online save, undefined when that could not be found out. */
  private async linkAccount(
    authUser: AuthUserLike,
    row: Record<string, any> | null | undefined
  ): Promise<PlayerProfile> {
    let current = await this.loadProfileUnsafe();
    if (!current.isGuest && current.id !== authUser.id) {
      // Another player takes over this phone
      await this.keepUnsavedProgress(current);
      this.leaveAccount();
      current = await this.startAsNewGuest();
    }
    let state = await this.readAccount(current);
    let book: CloudBook;
    if (!current.isGuest) {
      book = cloudBook ?? createBook(authUser.id, 'old_version');
    } else {
      state = this.checkGuestPacks(state);
      book = createBook(authUser.id, 'guest');
      const kept = (await this.readKeptProgress())[authUser.id];
      if (kept) {
        const hasPlayed = (await storageGet(HAS_UNSYNCED_GUEST_PROGRESS_KEY)) === '1';
        state = addGuestProgress(kept.state, state, hasPlayed);
        book = kept.book;
      }
    }
    if (row) ({ state, book } = await this.mergeOnlineRow(state, book, row));

    const email = authUser.email?.trim().toLowerCase() || current.email;
    if (state.choices.name === 'Player') {
      const { full_name, name, user_name } = authUser.user_metadata ?? {};
      const displayName = full_name || name || user_name || email?.split('@')[0];
      state.choices.name = String(displayName || 'Player').slice(0, 16);
    }
    const profile = await this.writeAccount({ id: authUser.id, email }, state, book);
    // Without an answer the notes about guest progress are still needed later
    if (row) await this.forgetOldSyncNotes(authUser.id);
    else if (row === null) await storageSet(LAST_SYNCED_USER_ID_KEY, authUser.id);
    await this.removeKeptProgress(authUser.id);
    this.lastCloudRefreshAt = 0;
    this.leaderboardCache.clear();
    return profile;
  }

  /**
   * Links an authenticated Supabase user to the player profile (delegates to migrateAndLinkGuestAccount).
   */
  public async linkAuthAccount(details: {
    email?: string;
    userId?: string;
    displayName?: string;
  }): Promise<PlayerProfile> {
    return this.migrateAndLinkGuestAccount(
      {
        id: details.userId || this.cachedProfile?.id || generateUUID(),
        email: details.email,
        user_metadata: details.displayName ? { full_name: details.displayName } : undefined,
      },
      details.userId ? undefined : null
    );
  }

  /**
   * Initializes or retrieves default guest profile.
   */
  public async initGuestProfile(): Promise<PlayerProfile> {
    return this.getProfile();
  }

  /** Call this before signing out, and ask the player when something is not saved. */
  public async saveBeforeSignOut(): Promise<{ isSaved: boolean; isLoginNeeded: boolean; onlyItems: boolean }> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    // The server may have the column for items by now, and the next tries start with short pauses again
    forgetMissingColumns();
    this.setCloudStatus({ ...this.cloudStatus, failures: 0 });
    await Promise.race([
      this.flushCloudSave(),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, SAVE_BEFORE_SIGN_OUT_MS);
      }),
    ]);
    if (timer) clearTimeout(timer);
    const { progress, boughtItems } = await this.readUnsaved();
    return {
      isSaved: !progress && !boughtItems,
      isLoginNeeded: this.cloudStatus.state === 'sign_in_needed',
      onlyItems: !progress,
    };
  }

  /**
   * Signs out on this phone and starts a clean guest. Everything that is not saved online stays on this phone
   * for the next sign-in with the same account.
   */
  public async signOut(): Promise<PlayerProfile> {
    return this.runSerializedMutation(async () => {
      const current = await this.loadProfileUnsafe();
      if (!current.isGuest) await this.keepUnsavedProgress(current);
      this.leaveAccount();
      await endLoginOnThisPhone();
      return this.startAsNewGuest();
    });
  }

  /**
   * Deletes the online profile and login (supabase/security/07_delete_account.sql). Throws a message for the
   * player if the server did not confirm it. Guests have nothing online, so nothing is sent for them.
   */
  private async deleteOnlineAccount(): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let timedOut = false;

    const requestDeletion = async (): Promise<boolean> => {
      const { data, error: sessionError } = await supabase.auth.getSession();
      if (sessionError?.name === 'AuthRetryableFetchError') throw sessionError;
      if (!data?.session) return false;
      // The player already saw "could not confirm", so a slow login refresh must not delete the account later
      if (timedOut) return false;
      const { error } = await supabase.rpc('delete_my_account');
      if (error) throw error;
      return true;
    };

    let deleted: boolean;
    try {
      deleted = await Promise.race([
        requestDeletion(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            timedOut = true;
            reject(new Error('delete account timeout'));
          }, DELETE_ACCOUNT_TIMEOUT_MS);
        }),
      ]);
    } catch (err: any) {
      console.warn('[PlayerProfileService] Account deletion failed:', err?.message || err);
      throw new Error(DELETE_ACCOUNT_NOT_CONFIRMED);
    } finally {
      if (timer) clearTimeout(timer);
    }

    if (!deleted && !(await this.getProfile()).isGuest) {
      throw new Error(DELETE_ACCOUNT_SIGN_IN_FIRST);
    }
  }

  /**
   * Deletes the online account first and then clears all local storage keys:
   * @rivalcard:player_profile, @rivalcard:inventory, @rivalcard:settings, @rivalcard:active_online_match.
   * Resets the app state cleanly to a brand new guest user.
   * If the online account could not be deleted, it throws and nothing on the phone changes.
   */
  public async deleteAccount(): Promise<PlayerProfile> {
    // Not inside the queue: the call can refresh the login, and the listener in App.tsx then waits for the queue
    await this.deleteOnlineAccount();

    return this.runSerializedMutation(async () => {
      const { id } = await this.loadProfileUnsafe();
      this.leaveAccount();
      await endLoginOnThisPhone();
      await this.removeKeptProgress(id);
      await storageRemove('@rivalcard:settings');
      await storageRemove('@rivalcard:onboarding_completed');
      return this.startAsNewGuest();
    });
  }
}

export const playerProfileService = new PlayerProfileService();
