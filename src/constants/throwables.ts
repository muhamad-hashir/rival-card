// src/constants/throwables.ts - Every number you may want to tune for table throwables, in one place

/**
 * Everything the tray offers, in this order. To add an item: add it here and add its pictures in
 * components/throwableArt.ts. Apps that do not know an item yet ignore throws of it.
 */
export const THROW_ITEMS = [{ id: 'egg', name: 'Egg' }] as const;

export type ThrowItemId = (typeof THROW_ITEMS)[number]['id'];

/** How often a player may throw. */
export const THROW_LIMITS = {
  /** Wait between two throws. */
  cooldownMs: 8_000,
  maxPerMatch: 10,
  maxPerTarget: 5,
} as const;

/** How a bot that you hit throws back. */
export const BOT_REVENGE = {
  /** 0 = never, 1 = every time. */
  chance: 0.25,
  delayMinMs: 1_500,
  delayMaxMs: 3_000,
  /** Wait between two throws of the same bot. */
  cooldownMs: 30_000,
  /** Per bot. */
  maxPerMatch: 2,
} as const;

export const THROW_TIMING = {
  flightMs: 550,
  /** The splat, including its fade at the end. */
  splatMs: 2_000,
  /** The "+" button and the tray close by themselves after this. */
  menuMs: 4_000,
  /** A double tap on "+" must not throw the item that appears in its place. */
  trayGuardMs: 250,
} as const;

/**
 * What every phone accepts from one other player in an online room. A little looser than THROW_LIMITS, because
 * messages can bunch up on the way, but tight enough to stop a changed app from flooding the table.
 */
export const RECEIVE_LIMITS = {
  minGapMs: 4_000,
  maxPerMatch: 12,
  maxPerTarget: 6,
  /** Dropped when this much slower than the sender's fastest message of the match. */
  maxLateMs: 4_000,
  /** How many message ids are remembered to spot duplicates. */
  rememberedIds: 50,
} as const;

/** Throws in the air at the same time. Further ones by others are skipped to keep cheap phones smooth. */
export const MAX_FLIGHTS = 3;
/** One lazy turn on the way. */
export const SPIN_DEGREES = 360;
