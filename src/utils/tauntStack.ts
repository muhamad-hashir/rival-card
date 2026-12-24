// src/utils/tauntStack.ts - Emotes shown at the same time, one floor each, oldest on top

/** One floor for every player of a full table. */
export const MAX_VISIBLE_TAUNTS = 4;

interface StackedTaunt {
  id: string;
  senderId: string;
}

/**
 * Adds an emote below the others. When all floors are taken, a player with several emotes loses
 * their oldest one first, so nobody's only emote is pushed out by someone sending many.
 */
export function addTauntToStack<T extends StackedTaunt>(stack: readonly T[], taunt: T): T[] {
  const next = [...stack.filter((item) => item.id !== taunt.id), taunt];
  while (next.length > MAX_VISIBLE_TAUNTS) {
    const repeated = next.findIndex((item, i) =>
      next.some((other, j) => j > i && other.senderId === item.senderId)
    );
    next.splice(Math.max(0, repeated), 1);
  }
  return next;
}

export interface TauntRowSize {
  /** Distance from the top of the Taunts button. */
  top: number;
  gap: number;
  /** null keeps the full-size bubble. */
  height: number | null;
  avatar: number;
  nameSize: number;
  emojiSize: number;
}

/** Full-size bubble, as drawn for one or two emotes. */
export const FULL_TAUNT_ROW_HEIGHT = 38;

/** The space down to the arrow ring is fixed, so floors get slimmer instead of the stack taller. */
export function getTauntRowSize(count: number): TauntRowSize {
  if (count <= 2) return { top: 38, gap: 5, height: null, avatar: 24, nameSize: 13, emojiSize: 16 };
  if (count === 3) return { top: 33, gap: 2.5, height: 27, avatar: 20, nameSize: 12, emojiSize: 15 };
  return { top: 33, gap: 2, height: 20, avatar: 15, nameSize: 11, emojiSize: 13 };
}
