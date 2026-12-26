// src/constants/quickMatchBots.ts - Names that fill the empty seats of a Quick Match
import type { AvatarKey } from './avatars';

/** Every Quick Match has this many seats. */
export const QUICK_MATCH_PLAYERS = 4;

/**
 * Bots on the seats that stay empty. With `false`, a match starts with the two to four real players who are there, and
 * somebody who is alone sees "No players found". Bots that play on for a player who left a match are not meant here.
 */
export const QUICK_MATCH_BOT_FILL: boolean = true;

/** How long the search waits for real players before the empty seats are filled. */
export const QUICK_MATCH_SEARCH_TIMEOUT_SECONDS = 6;

export type QuickMatchBotRegion = 'pakistani' | 'indian' | 'anime' | 'simple';

export interface QuickMatchBotProfile {
  id: string;
  name: string;
  level: number;
  avatarId: AvatarKey;
  isUndercover: boolean;
  countsTowardCareerStats: boolean;
  region: QuickMatchBotRegion;
}

/** Natural levels, and only avatars that players have early. */
export const UNDERCOVER_QUICK_MATCH_BOTS: readonly QuickMatchBotProfile[] = [
  // Pakistani (8)
  { id: 'qm_bot_hamza', name: 'Hamza_OP', level: 9, avatarId: 'tiger', isUndercover: true, countsTowardCareerStats: true, region: 'pakistani' },
  { id: 'qm_bot_zain', name: 'ZainPlays', level: 6, avatarId: 'panda', isUndercover: true, countsTowardCareerStats: true, region: 'pakistani' },
  { id: 'qm_bot_ayesha', name: 'Ayesha_GG', level: 11, avatarId: 'fox', isUndercover: true, countsTowardCareerStats: true, region: 'pakistani' },
  { id: 'qm_bot_bilal', name: 'Bilal_King', level: 14, avatarId: 'wolf', isUndercover: true, countsTowardCareerStats: true, region: 'pakistani' },
  { id: 'qm_bot_usman', name: 'Usman_786', level: 4, avatarId: 'shield', isUndercover: true, countsTowardCareerStats: true, region: 'pakistani' },
  { id: 'qm_bot_mahnoor', name: 'Mahnoor_X', level: 8, avatarId: 'panda', isUndercover: true, countsTowardCareerStats: true, region: 'pakistani' },
  { id: 'qm_bot_saad', name: 'Saad_Clutch', level: 12, avatarId: 'wolf', isUndercover: true, countsTowardCareerStats: true, region: 'pakistani' },
  { id: 'qm_bot_daniyal', name: 'Daniyal_PK', level: 3, avatarId: 'bot', isUndercover: true, countsTowardCareerStats: true, region: 'pakistani' },

  // Indian (7)
  { id: 'qm_bot_aarav', name: 'Aarav_OP', level: 10, avatarId: 'tiger', isUndercover: true, countsTowardCareerStats: true, region: 'indian' },
  { id: 'qm_bot_rohan', name: 'RohanPlays', level: 5, avatarId: 'fox', isUndercover: true, countsTowardCareerStats: true, region: 'indian' },
  { id: 'qm_bot_priya', name: 'Priya_GG', level: 7, avatarId: 'shield', isUndercover: true, countsTowardCareerStats: true, region: 'indian' },
  { id: 'qm_bot_kabir', name: 'Kabir_X', level: 13, avatarId: 'wolf', isUndercover: true, countsTowardCareerStats: true, region: 'indian' },
  { id: 'qm_bot_ananya', name: 'Ananya_99', level: 2, avatarId: 'panda', isUndercover: true, countsTowardCareerStats: true, region: 'indian' },
  { id: 'qm_bot_vikram', name: 'Vikram_IND', level: 11, avatarId: 'shield', isUndercover: true, countsTowardCareerStats: true, region: 'indian' },
  { id: 'qm_bot_dev', name: 'Dev_Clutch', level: 8, avatarId: 'tiger', isUndercover: true, countsTowardCareerStats: true, region: 'indian' },

  // Anime / Global (5)
  { id: 'qm_bot_kaito', name: 'Kaito_99', level: 9, avatarId: 'tiger', isUndercover: true, countsTowardCareerStats: true, region: 'anime' },
  { id: 'qm_bot_hokage', name: 'ShadowHokage', level: 14, avatarId: 'wolf', isUndercover: true, countsTowardCareerStats: true, region: 'anime' },
  { id: 'qm_bot_itachi', name: 'ItachiVibes', level: 12, avatarId: 'wolf', isUndercover: true, countsTowardCareerStats: true, region: 'anime' },
  { id: 'qm_bot_gojo', name: 'Gojo_Satoru', level: 13, avatarId: 'shield', isUndercover: true, countsTowardCareerStats: true, region: 'anime' },
  { id: 'qm_bot_zoro', name: 'ZoroLostAgain', level: 6, avatarId: 'fox', isUndercover: true, countsTowardCareerStats: true, region: 'anime' },

  // Simple first names (20)
  { id: 'qm_bot_ali', name: 'Ali', level: 5, avatarId: 'fox', isUndercover: true, countsTowardCareerStats: true, region: 'simple' },
  { id: 'qm_bot_hassan', name: 'Hassan', level: 11, avatarId: 'tiger', isUndercover: true, countsTowardCareerStats: true, region: 'simple' },
  { id: 'qm_bot_fatima', name: 'Fatima', level: 7, avatarId: 'panda', isUndercover: true, countsTowardCareerStats: true, region: 'simple' },
  { id: 'qm_bot_ahmed', name: 'Ahmed', level: 9, avatarId: 'shield', isUndercover: true, countsTowardCareerStats: true, region: 'simple' },
  { id: 'qm_bot_sara', name: 'Sara', level: 4, avatarId: 'panda', isUndercover: true, countsTowardCareerStats: true, region: 'simple' },
  { id: 'qm_bot_omar', name: 'Omar', level: 13, avatarId: 'tiger', isUndercover: true, countsTowardCareerStats: true, region: 'simple' },
  { id: 'qm_bot_zara', name: 'Zara', level: 6, avatarId: 'fox', isUndercover: true, countsTowardCareerStats: true, region: 'simple' },
  { id: 'qm_bot_ibrahim', name: 'Ibrahim', level: 8, avatarId: 'shield', isUndercover: true, countsTowardCareerStats: true, region: 'simple' },
  { id: 'qm_bot_sana', name: 'Sana', level: 3, avatarId: 'fox', isUndercover: true, countsTowardCareerStats: true, region: 'simple' },
  { id: 'qm_bot_noor', name: 'Noor', level: 10, avatarId: 'panda', isUndercover: true, countsTowardCareerStats: true, region: 'simple' },
  { id: 'qm_bot_rahul', name: 'Rahul', level: 12, avatarId: 'tiger', isUndercover: true, countsTowardCareerStats: true, region: 'simple' },
  { id: 'qm_bot_neha', name: 'Neha', level: 5, avatarId: 'panda', isUndercover: true, countsTowardCareerStats: true, region: 'simple' },
  { id: 'qm_bot_arjun', name: 'Arjun', level: 9, avatarId: 'fox', isUndercover: true, countsTowardCareerStats: true, region: 'simple' },
  { id: 'qm_bot_riya', name: 'Riya', level: 7, avatarId: 'shield', isUndercover: true, countsTowardCareerStats: true, region: 'simple' },
  { id: 'qm_bot_adam', name: 'Adam', level: 4, avatarId: 'fox', isUndercover: true, countsTowardCareerStats: true, region: 'simple' },
  { id: 'qm_bot_emma', name: 'Emma', level: 8, avatarId: 'panda', isUndercover: true, countsTowardCareerStats: true, region: 'simple' },
  { id: 'qm_bot_daniel', name: 'Daniel', level: 14, avatarId: 'tiger', isUndercover: true, countsTowardCareerStats: true, region: 'simple' },
  { id: 'qm_bot_maria', name: 'Maria', level: 6, avatarId: 'panda', isUndercover: true, countsTowardCareerStats: true, region: 'simple' },
  { id: 'qm_bot_leo', name: 'Leo', level: 11, avatarId: 'shield', isUndercover: true, countsTowardCareerStats: true, region: 'simple' },
  { id: 'qm_bot_sofia', name: 'Sofia', level: 2, avatarId: 'fox', isUndercover: true, countsTowardCareerStats: true, region: 'simple' },
] as const;

const UNDERCOVER_BOT_ID_SET = new Set(UNDERCOVER_QUICK_MATCH_BOTS.map((b) => b.id));
const UNDERCOVER_BOT_NAME_SET = new Set(UNDERCOVER_QUICK_MATCH_BOTS.map((b) => b.name.toLowerCase()));

/**
 * Determines whether a single Quick Match opponent counts toward competitive Career Stats
 * (`games_played`, `wins`, `win_streak`):
 * - Real human players: true
 * - Quick Match bots: true
 * - Bots of the offline modes: false
 */
export function doesOpponentCountTowardCareerStats(opponent: {
  id?: string;
  name?: string;
  isBot?: boolean;
  countsTowardCareerStats?: boolean;
}): boolean {
  if (typeof opponent.countsTowardCareerStats === 'boolean') {
    return opponent.countsTowardCareerStats;
  }
  if (!opponent.isBot) {
    return true;
  }
  if (opponent.id && UNDERCOVER_BOT_ID_SET.has(opponent.id)) {
    return true;
  }
  if (opponent.name && UNDERCOVER_BOT_NAME_SET.has(opponent.name.trim().toLowerCase())) {
    return true;
  }
  return false;
}

/** Different bots for one table. Nobody meets a namesake, or the bots of the match before. */
export function pickQuickMatchBots(
  count: number,
  options: { excludeIds?: readonly string[]; excludeNames?: readonly string[]; rng?: () => number } = {}
): QuickMatchBotProfile[] {
  const { excludeIds = [], excludeNames = [], rng = Math.random } = options;
  const takenNames = new Set(excludeNames.map((name) => name.trim().toLowerCase()));
  const pool = UNDERCOVER_QUICK_MATCH_BOTS.filter(
    (bot) => !excludeIds.includes(bot.id) && !takenNames.has(bot.name.toLowerCase())
  );
  const picked: QuickMatchBotProfile[] = [];
  while (picked.length < count && pool.length > 0) {
    const index = Math.min(pool.length - 1, Math.floor(rng() * pool.length));
    picked.push(...pool.splice(index, 1));
  }
  return picked;
}

/** The seat of a bot, for createGame. A soft bot plays gently, for a player who lost several times. */
export function toQuickMatchSeat(bot: QuickMatchBotProfile, isSoft: boolean = false) {
  return {
    id: bot.id,
    name: bot.name,
    isBot: true,
    avatarId: bot.avatarId,
    level: bot.level,
    countsTowardCareerStats: bot.countsTowardCareerStats,
    ...(isSoft ? { botDifficulty: 'soft' as const } : {}),
  };
}

/**
 * Natural human-like thinking delay (~2.2s to 3.6s) for Quick Match bot opponents
 * so human players have comfortable time to read each play.
 */
export function getQuickMatchBotThinkingDelayMs(
  fastBots: boolean = false,
  rng: () => number = Math.random
): number {
  const normalizedRng = Math.min(0.999999, Math.max(0, rng()));
  if (fastBots) {
    return 1000 + Math.floor(normalizedRng * 501);
  }
  return 2200 + Math.floor(normalizedRng * 1401);
}
