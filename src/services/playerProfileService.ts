// src/services/playerProfileService.ts - Persistent Guest Player Profile, Progression, and Economy System
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from './supabase';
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
 * real human players or the 20 human-named undercover Quick Match bots (`countsTowardCareerStats = true`).
 * Matches against the 3 named signature bots (NovaBot, CyberBot, EchoBot), Private Rooms,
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
 * All Quick Matches (human, undercover bot, and signature bot) earn full 'online_ranked' rewards.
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
export const PENDING_CLOUD_SYNC_KEY = '@rivalcard:pending_cloud_sync';
export const LAST_SYNCED_USER_ID_KEY = '@rivalcard:last_synced_user_id';
export const HAS_UNSYNCED_GUEST_PROGRESS_KEY = '@rivalcard:has_unsynced_guest_progress';
export const LOCAL_PROFILE_UPDATED_AT_KEY = '@rivalcard:local_profile_updated_at';
export const DAILY_BOT_COIN_CAP = 100;

export const CLOUD_REFRESH_TTL_MS = 45_000;
export const LEADERBOARD_TTL_MS = 45_000;

export const PROFILE_STATS_SELECT_COLUMNS =
  'id,games_played,wins,losses,win_streak,best_streak,rival_calls,updated_at';
export const PROFILE_STATS_SELECT_COLUMNS_FALLBACK = 'id,games_played,wins,win_streak';
export const PROFILE_LINK_SELECT_COLUMNS =
  'id,email,nickname,avatar_id,level,current_xp,xp_to_next_level,coins,gems,games_played,wins,losses,win_streak,best_streak,rival_calls,unlocked_avatars,updated_at';
export const PROFILE_LINK_SELECT_COLUMNS_FALLBACK =
  'id,email,nickname,avatar_id,level,current_xp,xp_to_next_level,coins,gems,games_played,wins,win_streak';
export const LEADERBOARD_SELECT_COLUMNS = 'id,nickname,avatar_id,level,coins,wins,win_streak';

const OPTIONAL_PROFILE_SCHEMA_COLUMNS = [
  'unlocked_avatars',
  'losses',
  'best_streak',
  'rival_calls',
  'updated_at',
] as const;

function isMissingSchemaColumnError(err: any): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const message = String(err.message || err.details || err.hint || '').toLowerCase();
  if (code === '42703' || code === 'PGRST204') return true;
  return OPTIONAL_PROFILE_SCHEMA_COLUMNS.some((col) => message.includes(col));
}

function stripMissingSchemaColumns(payload: Record<string, any>, err: any): Record<string, any> | null {
  const message = String(err?.message || err?.details || err?.hint || '').toLowerCase();
  const next = { ...payload };
  let removedAny = false;

  for (const col of OPTIONAL_PROFILE_SCHEMA_COLUMNS) {
    if (col in next && message.includes(col)) {
      delete next[col];
      removedAny = true;
    }
  }

  if (!removedAny) {
    for (const col of OPTIONAL_PROFILE_SCHEMA_COLUMNS) {
      if (col in next) {
        delete next[col];
        removedAny = true;
      }
    }
  }

  return removedAny ? next : null;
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

async function persistProfile(profile: PlayerProfile, updatedAtMs: number = Date.now()): Promise<void> {
  const json = JSON.stringify(profile);
  await storageSet(STORAGE_KEY, json);
  await storageSet(LEGACY_STORAGE_KEY, json);
  await storageSet(ALT_STORAGE_KEY, json);
  await storageSet(LOCAL_PROFILE_UPDATED_AT_KEY, String(updatedAtMs));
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

let shopServiceRef: any = null;
function getShopService(): any {
  if (!shopServiceRef) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      shopServiceRef = require('./shopService').shopService;
    } catch {
      // ignore
    }
  }
  return shopServiceRef;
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
    return this.loadProfileUnsafe(forceRefresh);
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
        this.notify();
        return this.cachedProfile;
      } catch (err) {
        console.warn('Failed to parse stored player profile:', err);
      }
    }

    // Initialize brand new default profile
    const defaultProfile: PlayerProfile = {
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

    this.cachedProfile = defaultProfile;
    await persistProfile(defaultProfile);
    this.notify();
    return defaultProfile;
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

  private async upsertProfileToSupabase(payload: Record<string, any>): Promise<boolean> {
    const runUpsert = async (row: Record<string, any>) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const tableApi = supabase.from('profiles') as any;
        if (!tableApi || typeof tableApi.upsert !== 'function') {
          return { data: null, error: new Error('upsert unavailable') };
        }
        return await Promise.race([
          tableApi.upsert(row),
          new Promise<any>((_, reject) => {
            timer = setTimeout(() => reject(new Error('cloud sync timeout')), 4000);
          }),
        ]);
      } finally {
        if (timer) clearTimeout(timer);
      }
    };

    try {
      let currentPayload: Record<string, any> = payload;
      for (let attempt = 0; attempt < 3; attempt++) {
        const res: any = await runUpsert(currentPayload);
        if (!res?.error) {
          return true;
        }
        if (isMissingSchemaColumnError(res.error)) {
          const stripped = stripMissingSchemaColumns(currentPayload, res.error);
          if (stripped) {
            currentPayload = stripped;
            continue;
          }
        }
        console.warn('[PlayerProfileService] Cloud profile upsert error:', res.error?.message || res.error);
        return false;
      }
      return false;
    } catch (err: any) {
      console.warn('[PlayerProfileService] Cloud profile upsert failed:', err?.message || err);
      return false;
    }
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

  /**
   * Sync local career stats and progression to Supabase `profiles` table for signed-in users.
   */
  public async syncProfileToCloud(profile: PlayerProfile): Promise<void> {
    await this.performSyncProfileToCloud(profile, true);
  }

  private async performSyncProfileToCloud(
    profile: PlayerProfile,
    markDirtyOnFail: boolean = true
  ): Promise<boolean> {
    if (!profile || profile.isGuest || !profile.id) return false;
    const normalizedStats = normalizePlayerStats(profile.stats);
    try {
      const ok = await this.upsertProfileToSupabase({
        id: profile.id,
        email: profile.email || '',
        nickname: profile.nickname,
        avatar_id: profile.avatarId,
        unlocked_avatars: normalizeAllUnlockedAvatars(profile.unlockedAvatars, profile.avatarId),
        level: profile.level,
        current_xp: profile.currentXp,
        xp_to_next_level: profile.xpToNextLevel,
        coins: profile.coins,
        gems: profile.gems,
        games_played: normalizedStats.gamesPlayed,
        wins: normalizedStats.wins,
        losses: normalizedStats.losses ?? Math.max(0, normalizedStats.gamesPlayed - normalizedStats.wins),
        win_streak: normalizedStats.winStreak,
        best_streak: Math.max(normalizedStats.bestStreak ?? 0, normalizedStats.winStreak),
        rival_calls: normalizedStats.rivalCalls ?? 0,
        is_guest: false,
        updated_at: new Date().toISOString(),
      });
      if (ok) {
        await storageRemove(PENDING_CLOUD_SYNC_KEY);
        await storageRemove(HAS_UNSYNCED_GUEST_PROGRESS_KEY);
        await storageSet(LAST_SYNCED_USER_ID_KEY, profile.id);
      } else if (markDirtyOnFail) {
        await storageSet(PENDING_CLOUD_SYNC_KEY, '1');
      }
      return ok;
    } catch (err) {
      if (markDirtyOnFail) {
        await storageSet(PENDING_CLOUD_SYNC_KEY, '1');
      }
      console.warn('[PlayerProfileService] Cloud stat sync skipped/warning:', err);
      return false;
    }
  }

  /**
   * Refresh Career Statistics and progression from Supabase for authenticated sessions.
   * Uses a 45s TTL cache & in-flight deduplication to minimize egress on repeated opens.
   * Merges monotonically so offline local increments are preserved and never reset to 0.
   */
  public async refreshFromCloudIfAuthenticated(
    forceRefresh: boolean = false
  ): Promise<PlayerProfile> {
    const localCheck = await this.loadProfileUnsafe(true);
    if (localCheck.isGuest) {
      return localCheck;
    }

    const now = Date.now();
    if (!forceRefresh && this.lastCloudRefreshAt > 0 && now - this.lastCloudRefreshAt < CLOUD_REFRESH_TTL_MS) {
      return localCheck;
    }

    if (this.cloudRefreshInFlight) {
      return this.cloudRefreshInFlight;
    }

    const runRefresh = this.runSerializedMutation(async (): Promise<PlayerProfile> => {
      const local = await this.loadProfileUnsafe(true);
      if (local.isGuest) {
        return local;
      }

      let sessionTimer: ReturnType<typeof setTimeout> | undefined;
      try {
        const { data: sessionData } = await Promise.race([
          supabase.auth.getSession(),
          new Promise<any>((_, reject) => {
            sessionTimer = setTimeout(() => reject(new Error('session timeout')), 3000);
          }),
        ]).finally(() => {
          if (sessionTimer) clearTimeout(sessionTimer);
        });

        const userId = sessionData?.session?.user?.id;
        if (!userId) return local;

        const fetchStatsWithCols = async (cols: string) => {
          let fetchTimer: ReturnType<typeof setTimeout> | undefined;
          try {
            return await Promise.race([
              supabase
                .from('profiles')
                .select(cols)
                .eq('id', userId)
                .maybeSingle(),
              new Promise<any>((_, reject) => {
                fetchTimer = setTimeout(() => reject(new Error('profile fetch timeout')), 4500);
              }),
            ]);
          } finally {
            if (fetchTimer) clearTimeout(fetchTimer);
          }
        };

        let { data: remoteProfile, error: remoteError } = await fetchStatsWithCols(
          PROFILE_STATS_SELECT_COLUMNS
        );
        if (remoteError && isMissingSchemaColumnError(remoteError)) {
          ({ data: remoteProfile, error: remoteError } = await fetchStatsWithCols(
            PROFILE_STATS_SELECT_COLUMNS_FALLBACK
          ));
        }

        if (remoteError) {
          return local;
        }

        this.lastCloudRefreshAt = Date.now();

        const hasPendingSync = (await storageGet(PENDING_CLOUD_SYNC_KEY)) === '1';
        if (!remoteProfile) {
          if (hasPendingSync || local.stats.gamesPlayed > 0 || local.level > 1 || local.coins > 250) {
            await this.performSyncProfileToCloud(local, false);
          }
          return local;
        }

        const remoteUpdatedAtMs = remoteProfile.updated_at ? Date.parse(remoteProfile.updated_at) : NaN;
        const localUpdatedAtMs = Number(await storageGet(LOCAL_PROFILE_UPDATED_AT_KEY)) || 0;
        const remoteIsAuthoritativelyNewer =
          !hasPendingSync &&
          !Number.isNaN(remoteUpdatedAtMs) &&
          remoteUpdatedAtMs > localUpdatedAtMs;

        const remoteGamesPlayed =
          typeof (remoteProfile.games_played ?? remoteProfile.stats?.gamesPlayed) === 'number'
            ? (remoteProfile.games_played ?? remoteProfile.stats?.gamesPlayed)
            : 0;
        const remoteWins =
          typeof (remoteProfile.wins ?? remoteProfile.stats?.wins) === 'number'
            ? (remoteProfile.wins ?? remoteProfile.stats?.wins)
            : 0;
        const remoteLossesRaw =
          typeof (remoteProfile.losses ?? remoteProfile.stats?.losses) === 'number'
            ? (remoteProfile.losses ?? remoteProfile.stats?.losses)
            : Math.max(0, remoteGamesPlayed - remoteWins);
        const remoteWinStreak =
          typeof (remoteProfile.win_streak ?? remoteProfile.stats?.winStreak) === 'number'
            ? (remoteProfile.win_streak ?? remoteProfile.stats?.winStreak)
            : 0;
        const remoteBestStreak = Math.max(
          typeof (remoteProfile.best_streak ?? remoteProfile.stats?.bestStreak) === 'number'
            ? (remoteProfile.best_streak ?? remoteProfile.stats?.bestStreak)
            : 0,
          remoteWinStreak
        );
        const remoteRivalCalls =
          typeof (remoteProfile.rival_calls ?? remoteProfile.stats?.rivalCalls) === 'number'
            ? (remoteProfile.rival_calls ?? remoteProfile.stats?.rivalCalls)
            : 0;

        const gamesPlayed = remoteIsAuthoritativelyNewer
          ? remoteGamesPlayed
          : Math.max(local.stats.gamesPlayed, remoteGamesPlayed);
        const wins = remoteIsAuthoritativelyNewer
          ? remoteWins
          : Math.max(local.stats.wins, remoteWins);
        const losses = remoteIsAuthoritativelyNewer
          ? Math.max(remoteLossesRaw, Math.max(0, gamesPlayed - wins))
          : Math.max(local.stats.losses ?? 0, remoteLossesRaw, Math.max(0, gamesPlayed - wins));
        const winStreak = remoteIsAuthoritativelyNewer
          ? remoteWinStreak
          : (remoteGamesPlayed > local.stats.gamesPlayed ? remoteWinStreak : local.stats.winStreak);
        const bestStreak = remoteIsAuthoritativelyNewer
          ? Math.max(remoteBestStreak, winStreak)
          : Math.max(local.stats.bestStreak ?? 0, remoteBestStreak, remoteWinStreak, winStreak);
        const rivalCalls = remoteIsAuthoritativelyNewer
          ? remoteRivalCalls
          : Math.max(local.stats.rivalCalls ?? 0, remoteRivalCalls);

        const merged: PlayerProfile = {
          ...local,
          stats: normalizePlayerStats({
            gamesPlayed,
            wins,
            losses,
            winStreak,
            bestStreak,
            rivalCalls,
          }),
        };

        this.cachedProfile = merged;
        await persistProfile(
          merged,
          !Number.isNaN(remoteUpdatedAtMs) ? Math.max(localUpdatedAtMs, remoteUpdatedAtMs) : Date.now()
        );
        await storageSet(LAST_SYNCED_USER_ID_KEY, userId);
        this.notify();

        const localAhead =
          !remoteIsAuthoritativelyNewer &&
          (local.stats.gamesPlayed > remoteGamesPlayed ||
            local.stats.wins > remoteWins ||
            (local.stats.losses ?? 0) > remoteLossesRaw ||
            (local.stats.bestStreak ?? 0) > remoteBestStreak ||
            (local.stats.rivalCalls ?? 0) > remoteRivalCalls);

        if (hasPendingSync || localAhead) {
          await this.performSyncProfileToCloud(merged, hasPendingSync);
        }

        return merged;
      } catch {
        return local;
      } finally {
        this.cloudRefreshInFlight = null;
      }
    });

    this.cloudRefreshInFlight = runRefresh;
    return this.cloudRefreshInFlight;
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

  /**
   * Reset profile (clears storage & cache for testing).
   */
  public async resetProfile(): Promise<PlayerProfile> {
    return this.runSerializedMutation(async () => {
      await storageRemove(STORAGE_KEY);
      await storageRemove(LEGACY_STORAGE_KEY);
      await storageRemove(ALT_STORAGE_KEY);
      await storageRemove(DAILY_BOT_STORAGE_KEY);
      await storageRemove(RECORDED_MATCHES_STORAGE_KEY);
      await storageRemove(RECORDED_REWARD_MATCHES_STORAGE_KEY);
      await storageRemove(PENDING_CLOUD_SYNC_KEY);
      await storageRemove(LAST_SYNCED_USER_ID_KEY);
      await storageRemove(HAS_UNSYNCED_GUEST_PROGRESS_KEY);
      await storageRemove(LOCAL_PROFILE_UPDATED_AT_KEY);
      try {
        const shop = getShopService();
        if (shop && typeof shop.resetInventory === 'function') {
          await shop.resetInventory();
        }
      } catch {
        // ignore
      }
      this.cachedProfile = null;
      this.lastCloudRefreshAt = 0;
      this.cloudRefreshInFlight = null;
      this.leaderboardCache.clear();
      return this.loadProfileUnsafe(true);
    });
  }

  /**
   * Preserves guest player progression and intelligently merges with Supabase cloud account.
   * - Case A (First-time sign-up): Upserts existing guest stats, coins, and progress so nothing resets to 0.
   * - Case B (Returning account): Compares local guest stats with remote cloud stats, taking higher/delta values.
   * Writes merged profile back to local AsyncStorage and notifies all subscribers/stores.
   */
  public async migrateAndLinkGuestAccount(
    authUser: AuthUserLike,
    remoteProfileOverride?: any
  ): Promise<PlayerProfile> {
    if (!authUser || !authUser.id) {
      return this.getProfile();
    }

    return this.runSerializedMutation(async () => {
      // 1. Grab existing local guest stats FIRST before doing any database write
      const [rawAlt, rawMain, rawLegacy] = await Promise.all([
        storageGet(ALT_STORAGE_KEY),
        storageGet(STORAGE_KEY),
        storageGet(LEGACY_STORAGE_KEY),
      ]);

      const candidates: any[] = [];
      if (this.cachedProfile) candidates.push(this.cachedProfile);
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

      let currentGuest: PlayerProfile;
      if (candidates.length > 0) {
        currentGuest = candidates.reduce((prev, curr) => {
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
      } else {
        currentGuest = await this.loadProfileUnsafe();
      }

      const guestCoins = currentGuest.coins ?? 250;
      const guestGems = currentGuest.gems ?? 10;
      const guestLevel = currentGuest.level ?? 1;
      const guestXP = currentGuest.currentXp ?? 0;
      const guestXpToNextLevel = currentGuest.xpToNextLevel || (guestLevel * 100);
      const guestGamesPlayed = currentGuest.stats?.gamesPlayed || 0;
      const guestWins = currentGuest.stats?.wins || 0;
      const guestLosses = currentGuest.stats?.losses ?? Math.max(0, guestGamesPlayed - guestWins);
      const guestWinStreak = currentGuest.stats?.winStreak || 0;
      const guestBestStreak = Math.max(currentGuest.stats?.bestStreak ?? 0, guestWinStreak);
      const guestRivalCalls = currentGuest.stats?.rivalCalls ?? 0;
      const guestNickname = currentGuest.nickname;
      const guestUnlockedAvatars = normalizeAllUnlockedAvatars(
        (currentGuest as any).unlockedAvatars ?? (currentGuest as any).unlocked_avatars,
        currentGuest.avatarId
      );
      const guestCandidateAvatar = normalizeAnyAvatarKey(currentGuest.avatarId);
      const guestAvatarId =
        guestCandidateAvatar && isAnyAvatarUnlocked(guestUnlockedAvatars, guestCandidateAvatar)
          ? guestCandidateAvatar
          : DEFAULT_AVATAR_ID;

      const isAlreadySameCloudUser =
        currentGuest.isGuest === false && currentGuest.id === authUser.id;

      const authEmail = authUser.email?.trim().toLowerCase() || currentGuest.email;
      const authDisplayName =
        authUser.user_metadata?.full_name ||
        authUser.user_metadata?.name ||
        authUser.user_metadata?.user_name ||
        (authEmail ? authEmail.split('@')[0] : undefined);

      // 2. Check Supabase `profiles` table for authUser.id with safety timeout & column fallback
      let remoteProfile: any = null;
      let remoteFetchSucceeded = false;
      if (remoteProfileOverride !== undefined) {
        remoteProfile = remoteProfileOverride;
        remoteFetchSucceeded = true;
      } else {
        try {
          const fetchWithCols = async (cols: string) => {
            let timer: ReturnType<typeof setTimeout> | undefined;
            try {
              return await Promise.race([
                supabase
                  .from('profiles')
                  .select(cols)
                  .eq('id', authUser.id)
                  .maybeSingle(),
                new Promise<any>((_, reject) => {
                  timer = setTimeout(() => reject(new Error('timeout')), 5000);
                }),
              ]);
            } finally {
              if (timer) clearTimeout(timer);
            }
          };

          let { data, error } = await fetchWithCols(PROFILE_LINK_SELECT_COLUMNS);
          if (error && isMissingSchemaColumnError(error)) {
            ({ data, error } = await fetchWithCols(PROFILE_LINK_SELECT_COLUMNS_FALLBACK));
          }
          if (!error) {
            remoteFetchSucceeded = true;
            if (data) {
              remoteProfile = data;
            }
          }
        } catch (fetchErr) {
          console.warn('[PlayerProfileService] Could not fetch remote cloud profile (offline/timeout):', fetchErr);
        }
      }

      const remoteCoins = typeof remoteProfile?.coins === 'number' ? remoteProfile.coins : null;
      const remoteGems = typeof remoteProfile?.gems === 'number' ? remoteProfile.gems : null;
      const remoteLevel = typeof remoteProfile?.level === 'number' ? remoteProfile.level : null;
      const remoteCurrentXp =
        typeof (remoteProfile?.current_xp ?? remoteProfile?.currentXp ?? remoteProfile?.xp) === 'number'
          ? (remoteProfile.current_xp ?? remoteProfile.currentXp ?? remoteProfile.xp)
          : null;
      const remoteGamesPlayed =
        typeof (remoteProfile?.games_played ?? remoteProfile?.stats?.gamesPlayed) === 'number'
          ? (remoteProfile.games_played ?? remoteProfile.stats?.gamesPlayed)
          : 0;
      const remoteWins =
        typeof (remoteProfile?.wins ?? remoteProfile?.stats?.wins) === 'number'
          ? (remoteProfile.wins ?? remoteProfile.stats?.wins)
          : 0;
      const remoteLosses =
        typeof (remoteProfile?.losses ?? remoteProfile?.stats?.losses) === 'number'
          ? (remoteProfile.losses ?? remoteProfile.stats?.losses)
          : Math.max(0, remoteGamesPlayed - remoteWins);
      const remoteWinStreak =
        typeof (remoteProfile?.win_streak ?? remoteProfile?.stats?.winStreak) === 'number'
          ? (remoteProfile.win_streak ?? remoteProfile.stats?.winStreak)
          : 0;
      const remoteBestStreak = Math.max(
        typeof (remoteProfile?.best_streak ?? remoteProfile?.stats?.bestStreak) === 'number'
          ? (remoteProfile.best_streak ?? remoteProfile.stats?.bestStreak)
          : 0,
        remoteWinStreak
      );
      const remoteRivalCalls =
        typeof (remoteProfile?.rival_calls ?? remoteProfile?.stats?.rivalCalls) === 'number'
          ? (remoteProfile.rival_calls ?? remoteProfile.stats?.rivalCalls)
          : 0;
      const remoteNickname = remoteProfile?.nickname?.trim();
      const remoteUnlockedRaw = remoteProfile?.unlocked_avatars ?? remoteProfile?.unlockedAvatars;
      const remoteCandidateAvatar = normalizeAnyAvatarKey(
        remoteProfile?.avatar_id || remoteProfile?.avatarId
      );
      const remoteAvatarId =
        remoteCandidateAvatar &&
        (normalizeAvatarKey(remoteCandidateAvatar) !== null ||
          (Array.isArray(remoteUnlockedRaw) &&
            isAnyAvatarUnlocked(remoteUnlockedRaw, remoteCandidateAvatar)))
          ? remoteCandidateAvatar
          : null;

      const storedLastSyncedUserId = await storageGet(LAST_SYNCED_USER_ID_KEY);
      const storedUnsyncedGuest = (await storageGet(HAS_UNSYNCED_GUEST_PROGRESS_KEY)) === '1';
      const hasPendingSync = (await storageGet(PENDING_CLOUD_SYNC_KEY)) === '1';
      const localUpdatedAtMs = Number(await storageGet(LOCAL_PROFILE_UPDATED_AT_KEY)) || 0;
      const remoteUpdatedAtMs = remoteProfile?.updated_at ? Date.parse(remoteProfile.updated_at) : NaN;

      const isGuestOrigin =
        currentGuest.isGuest === true &&
        (!storedLastSyncedUserId || storedLastSyncedUserId === 'guest');
      const shouldMergeLocalGuest = storedUnsyncedGuest && isGuestOrigin;
      const isSameAccountOfflineDelta =
        storedLastSyncedUserId === authUser.id && hasPendingSync;

      const hasRemoteRow = Boolean(remoteProfile);
      const guestDeltaCoins = Math.max(0, guestCoins - 250);
      const guestDeltaGems = Math.max(0, guestGems - 10);
      const hasLocalGuestProgress =
        guestLevel > 1 || guestXP > 0 || guestDeltaCoins > 0 || guestDeltaGems > 0 || guestGamesPlayed > 0;

      let merged: PlayerProfile;

      if (!remoteFetchSucceeded) {
        // Offline / timeout guard: NEVER overwrite remote Supabase data with local/guest state
        // when we couldn't verify whether remote cloud data exists.
        const nickname =
          guestNickname && guestNickname !== 'Player'
            ? guestNickname
            : (authDisplayName ? authDisplayName.slice(0, 16) : (guestNickname || 'Player'));

        merged = {
          ...currentGuest,
          id: authUser.id,
          email: authEmail,
          nickname,
          avatarId: guestAvatarId,
          unlockedAvatars: guestUnlockedAvatars,
          level: guestLevel,
          currentXp: guestXP,
          xpToNextLevel: guestXpToNextLevel,
          coins: guestCoins,
          gems: guestGems,
          stats: normalizePlayerStats(currentGuest.stats),
          isGuest: false,
        };
        if ((shouldMergeLocalGuest || hasLocalGuestProgress) && remoteProfileOverride === undefined) {
          await storageSet(PENDING_CLOUD_SYNC_KEY, '1');
        }
      } else if (!hasRemoteRow) {
        // CASE 2: BRAND NEW USER (no cloud row exists yet for authUser.id)
        // Only carry local guest progress forward if hasUnsyncedGuestProgress === true AND
        // lastSyncedUserId was null/guest; otherwise start a clean profile so a prior user's
        // cached values can never bleed into a brand-new Account B.
        const canCarryGuest =
          shouldMergeLocalGuest || (isGuestOrigin && hasLocalGuestProgress);
        const nickname = canCarryGuest && guestNickname && guestNickname !== 'Player'
          ? guestNickname
          : (authDisplayName ? authDisplayName.slice(0, 16) : 'Player');

        const mergedUnlocked = canCarryGuest
          ? normalizeAllUnlockedAvatars(
              [...guestUnlockedAvatars, ...(Array.isArray(remoteUnlockedRaw) ? remoteUnlockedRaw : [])],
              guestAvatarId
            )
          : [...DEFAULT_UNLOCKED_AVATARS];

        merged = {
          id: authUser.id,
          email: authEmail,
          nickname,
          avatarId: canCarryGuest ? guestAvatarId : DEFAULT_AVATAR_ID,
          unlockedAvatars: mergedUnlocked,
          level: canCarryGuest ? guestLevel : 1,
          currentXp: canCarryGuest ? guestXP : 0,
          xpToNextLevel: canCarryGuest ? guestXpToNextLevel : 100,
          coins: canCarryGuest ? guestCoins : 250,
          gems: canCarryGuest ? guestGems : 10,
          stats: normalizePlayerStats(canCarryGuest ? currentGuest.stats : null),
          isGuest: false,
        };

        await this.performSyncProfileToCloud(merged, canCarryGuest && remoteProfileOverride === undefined);
      } else {
        // CASE 1: EXISTING CLOUD ROW FOR authUser.id
        const safeRemoteLevel = remoteLevel ?? 1;
        const safeRemoteXp = remoteCurrentXp ?? 0;
        const safeRemoteCoins = remoteCoins ?? 250;
        const safeRemoteGems = remoteGems ?? 10;
        const safeRemoteXpToNextLevel =
          typeof (remoteProfile.xp_to_next_level ?? remoteProfile.xpToNextLevel) === 'number'
            ? (remoteProfile.xp_to_next_level ?? remoteProfile.xpToNextLevel)
            : safeRemoteLevel * 100;

        const remoteIsAuthoritativelyNewer =
          !shouldMergeLocalGuest &&
          !isSameAccountOfflineDelta &&
          !Number.isNaN(remoteUpdatedAtMs) &&
          remoteUpdatedAtMs >= localUpdatedAtMs;

        // Authoritative cloud restore whenever:
        // - not merging unsynced guest progress AND not flushing an offline delta for this same user
        // - OR remote updated_at is newer and no offline delta exists
        const allowReconcileLocal =
          !remoteIsAuthoritativelyNewer &&
          (shouldMergeLocalGuest || isSameAccountOfflineDelta);

        if (!allowReconcileLocal) {
          // Treat Supabase as the authoritative source of truth on sign-in / account switch.
          let mergedNickname = remoteNickname || authDisplayName;
          if (!mergedNickname || mergedNickname === 'Player') {
            mergedNickname = authDisplayName || 'Player';
          }

          const resolvedAvatarId = remoteAvatarId || DEFAULT_AVATAR_ID;
          const resolvedUnlocked = normalizeAllUnlockedAvatars(remoteUnlockedRaw, resolvedAvatarId);

          merged = {
            id: authUser.id,
            email: remoteProfile.email || authEmail,
            nickname: mergedNickname.slice(0, 16),
            avatarId: resolvedAvatarId,
            unlockedAvatars: resolvedUnlocked,
            level: safeRemoteLevel,
            currentXp: safeRemoteXp,
            xpToNextLevel: safeRemoteXpToNextLevel,
            coins: safeRemoteCoins,
            gems: safeRemoteGems,
            stats: normalizePlayerStats({
              gamesPlayed: remoteGamesPlayed,
              wins: remoteWins,
              losses: remoteLosses,
              winStreak: remoteWinStreak,
              bestStreak: remoteBestStreak,
              rivalCalls: remoteRivalCalls,
            }),
            isGuest: false,
          };
        } else {
          // Deterministic non-doubling reconciliation (NEVER sums local + remote!)
          const mergedCoins = Math.max(safeRemoteCoins, guestCoins);
          const mergedGems = Math.max(safeRemoteGems, guestGems);

          let mergedLevel = Math.max(safeRemoteLevel, guestLevel);
          let mergedCurrentXp: number;
          let mergedXpToNextLevel: number;

          if (guestLevel > safeRemoteLevel) {
            mergedLevel = guestLevel;
            mergedCurrentXp = guestXP;
            mergedXpToNextLevel = guestXpToNextLevel;
          } else if (safeRemoteLevel > guestLevel) {
            mergedLevel = safeRemoteLevel;
            mergedCurrentXp = Math.max(safeRemoteXp, 0);
            mergedXpToNextLevel = safeRemoteXpToNextLevel;
          } else {
            mergedLevel = safeRemoteLevel;
            mergedCurrentXp = Math.max(safeRemoteXp, guestXP);
            mergedXpToNextLevel = safeRemoteXpToNextLevel;
          }

          const mergedGamesPlayed = Math.max(remoteGamesPlayed, guestGamesPlayed);
          const mergedWins = Math.max(remoteWins, guestWins);
          const mergedLosses = Math.max(
            remoteLosses,
            guestLosses,
            Math.max(0, mergedGamesPlayed - mergedWins)
          );
          const mergedWinStreak =
            remoteGamesPlayed > guestGamesPlayed
              ? remoteWinStreak
              : guestGamesPlayed > remoteGamesPlayed
                ? guestWinStreak
                : Math.max(remoteWinStreak, guestWinStreak);

          let mergedNickname = remoteNickname || authDisplayName;
          if (!mergedNickname || mergedNickname === 'Player') {
            mergedNickname = (guestNickname && guestNickname !== 'Player') ? guestNickname : (authDisplayName || 'Player');
          }

          const mergedAvatarId = remoteAvatarId || guestAvatarId || DEFAULT_AVATAR_ID;
          const mergedUnlocked = normalizeAllUnlockedAvatars(
            [...guestUnlockedAvatars, ...(Array.isArray(remoteUnlockedRaw) ? remoteUnlockedRaw : [])],
            mergedAvatarId
          );

          merged = {
            id: authUser.id,
            email: authEmail || remoteProfile.email,
            nickname: mergedNickname.slice(0, 16),
            avatarId: mergedAvatarId,
            unlockedAvatars: mergedUnlocked,
            level: mergedLevel,
            currentXp: mergedCurrentXp,
            xpToNextLevel: mergedXpToNextLevel,
            coins: mergedCoins,
            gems: mergedGems,
            stats: normalizePlayerStats({
              gamesPlayed: mergedGamesPlayed,
              wins: mergedWins,
              losses: mergedLosses,
              winStreak: mergedWinStreak,
              bestStreak: Math.max(guestBestStreak, remoteBestStreak, mergedWinStreak),
              rivalCalls: Math.max(guestRivalCalls, remoteRivalCalls),
            }),
            isGuest: false,
          };

          const shouldPushToCloud =
            mergedGamesPlayed > remoteGamesPlayed ||
            mergedWins > remoteWins ||
            mergedLosses > remoteLosses ||
            mergedLevel > safeRemoteLevel ||
            (mergedLevel === safeRemoteLevel && mergedCurrentXp > safeRemoteXp) ||
            mergedCoins > safeRemoteCoins ||
            mergedGems > safeRemoteGems ||
            Math.max(guestBestStreak, remoteBestStreak, mergedWinStreak) > remoteBestStreak ||
            mergedUnlocked.length > (Array.isArray(remoteUnlockedRaw) ? remoteUnlockedRaw.length : 0);

          if (shouldPushToCloud) {
            await this.performSyncProfileToCloud(merged, remoteProfileOverride === undefined);
          }
        }
      }

      // Sync or replace unlocked items/cosmetics cleanly from remote without leaking across accounts
      if (remoteProfile && (remoteProfile.unlocked_items || remoteProfile.owned_item_ids)) {
        const remoteItems = remoteProfile.unlocked_items || remoteProfile.owned_item_ids;
        if (Array.isArray(remoteItems)) {
          try {
            const shop = getShopService();
            if (shop) {
              if (!shouldMergeLocalGuest && typeof shop.resetInventory === 'function') {
                await shop.resetInventory();
              }
              if (remoteItems.length > 0 && typeof shop.mergeInventory === 'function') {
                await shop.mergeInventory(remoteItems);
              }
            }
          } catch (itemErr) {
            console.warn('[PlayerProfileService] Inventory merge warning:', itemErr);
          }
        }
      }

      // 3. Write merged profile back to local AsyncStorage and record sync ownership
      this.cachedProfile = merged;
      this.lastCloudRefreshAt = 0;
      this.leaderboardCache.clear();
      if (remoteFetchSucceeded) {
        await storageSet(LAST_SYNCED_USER_ID_KEY, authUser.id);
        await storageRemove(HAS_UNSYNCED_GUEST_PROGRESS_KEY);
      }
      await persistProfile(
        merged,
        !Number.isNaN(remoteUpdatedAtMs) ? Math.max(localUpdatedAtMs, remoteUpdatedAtMs) : Date.now()
      );
      this.notify();

      return merged;
    });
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

  /**
   * Signs out from Supabase Auth and reverts local session to a clean guest state.
   */
  public async signOut(): Promise<PlayerProfile> {
    return this.runSerializedMutation(async () => {
      try {
        await supabase.auth.signOut().catch(() => {});
      } catch {
        // ignore
      }

      const cleanGuest: PlayerProfile = {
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
      this.cachedProfile = cleanGuest;
      this.lastCloudRefreshAt = 0;
      this.cloudRefreshInFlight = null;
      this.leaderboardCache.clear();
      await persistProfile(cleanGuest);
      await storageRemove('@rivalcard:active_online_match');
      await storageRemove(RECORDED_MATCHES_STORAGE_KEY);
      await storageRemove(RECORDED_REWARD_MATCHES_STORAGE_KEY);
      await storageRemove(PENDING_CLOUD_SYNC_KEY);
      await storageRemove(LAST_SYNCED_USER_ID_KEY);
      await storageRemove(HAS_UNSYNCED_GUEST_PROGRESS_KEY);
      await storageRemove(LOCAL_PROFILE_UPDATED_AT_KEY);
      await storageRemove(DAILY_BOT_STORAGE_KEY);
      try {
        const shop = getShopService();
        if (shop && typeof shop.resetInventory === 'function') {
          await shop.resetInventory();
        }
      } catch {
        // ignore
      }
      this.notify();
      return cleanGuest;
    });
  }

  /**
   * Deletes user account, invokes auth wipe, and clears all local storage keys:
   * @rivalcard:player_profile, @rivalcard:inventory, @rivalcard:settings, @rivalcard:active_online_match.
   * Resets the app state cleanly to a brand new guest user.
   */
  public async deleteAccount(): Promise<PlayerProfile> {
    return this.runSerializedMutation(async () => {
      try {
        await supabase.auth.signOut().catch(() => {});
      } catch {
        // ignore
      }

      // Wipe all player keys
      await storageRemove(STORAGE_KEY);
      await storageRemove(LEGACY_STORAGE_KEY);
      await storageRemove(ALT_STORAGE_KEY);
      await storageRemove('@rivalcard:inventory');
      await storageRemove('@rivalcard:settings');
      await storageRemove('@rivalcard:active_online_match');
      await storageRemove('@rivalcard:onboarding_completed');
      await storageRemove(RECORDED_MATCHES_STORAGE_KEY);
      await storageRemove(RECORDED_REWARD_MATCHES_STORAGE_KEY);
      await storageRemove(PENDING_CLOUD_SYNC_KEY);
      await storageRemove(LAST_SYNCED_USER_ID_KEY);
      await storageRemove(HAS_UNSYNCED_GUEST_PROGRESS_KEY);
      await storageRemove(LOCAL_PROFILE_UPDATED_AT_KEY);
      await storageRemove(DAILY_BOT_STORAGE_KEY);
      try {
        const shop = getShopService();
        if (shop && typeof shop.resetInventory === 'function') {
          await shop.resetInventory();
        }
      } catch {
        // ignore
      }

      const freshGuest: PlayerProfile = {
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
      this.cachedProfile = freshGuest;
      this.lastCloudRefreshAt = 0;
      this.cloudRefreshInFlight = null;
      this.leaderboardCache.clear();
      await persistProfile(freshGuest);
      this.notify();
      return freshGuest;
    });
  }
}

export const playerProfileService = new PlayerProfileService();
