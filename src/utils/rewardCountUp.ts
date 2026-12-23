// src/utils/rewardCountUp.ts - Display-only maths for the match rewards count-up and level bar
//
// Works backwards from rewards that are already awarded and saved. Never awards or stores anything.

export const REWARD_COUNT_UP_MS = 1000;
export const LEVEL_UP_POP_MS = 320;
/** After this long the popup shows its plain final values, even if an animation never ran. */
export const REWARD_COUNT_UP_DONE_MS = REWARD_COUNT_UP_MS + LEVEL_UP_POP_MS + 200;

export interface LevelResult {
  earnedXp: number;
  newLevel: number;
  currentXp: number;
  xpToNextLevel: number;
}

export interface LevelFrame {
  level: number;
  currentXp: number;
  xpToNextLevel: number;
  /** 0 to 100, unrounded. */
  pct: number;
}

/** Level and XP the player had before this match's reward. */
export function getLevelBeforeReward(result: LevelResult): { level: number; currentXp: number } {
  let level = result.newLevel;
  let currentXp = result.currentXp - result.earnedXp;
  while (currentXp < 0 && level > 1) {
    level -= 1;
    currentXp += level * 100;
  }
  return { level, currentXp: Math.max(0, currentXp) };
}

/** What the level card shows at `progress` (0 to 1). Always ends on the saved result. */
export function getLevelFrame(
  before: { level: number; currentXp: number },
  result: LevelResult,
  progress: number
): LevelFrame {
  'worklet';
  let level = before.level;
  let xp = before.currentXp + result.earnedXp * progress;
  while (level < result.newLevel && xp >= level * 100) {
    xp -= level * 100;
    level += 1;
  }
  if (progress >= 1) {
    level = result.newLevel;
    xp = result.currentXp;
  }
  const xpToNextLevel = level === result.newLevel ? result.xpToNextLevel || 100 : level * 100;
  return {
    level,
    currentXp: Math.floor(xp),
    xpToNextLevel,
    pct: Math.min(100, Math.max(0, (xp / xpToNextLevel) * 100)),
  };
}

/** Progress at which the bar first reaches the saved level, or 1 when no level was gained. */
export function getLevelUpProgress(result: LevelResult): number {
  if (result.earnedXp <= 0) return 1;
  return Math.min(1, Math.max(0, (result.earnedXp - result.currentXp) / result.earnedXp));
}
