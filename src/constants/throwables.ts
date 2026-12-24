// src/constants/throwables.ts - Every number you may want to tune for table throwables, in one place

/** Sounds are made in services/soundService.ts, vibrations in services/hapticsService.ts. */
export type ThrowSound =
  | 'splat'
  | 'squish'
  | 'slap'
  | 'fuse'
  | 'boom'
  | 'freeze'
  | 'whoosh'
  | 'bonk'
  | 'rustle'
  | 'clink'
  | 'pops';
export type ThrowHaptic =
  | 'light'
  | 'soft'
  | 'sharp'
  | 'double'
  | 'ticks'
  | 'thump'
  | 'flutter'
  | 'clink'
  | 'heartbeat';

/** Pranks and friendly items are counted apart, see THROW_LIMITS. */
export type ThrowGroup = 'prank' | 'friendly';
/** sway: a bouquet with falling petals. tip: a cup that clinks and steams. beat: a heart that lets small ones go. */
export type GiftMotion = 'sway' | 'tip' | 'beat';

export interface ThrowItemConfig {
  id: string;
  name: string;
  /** Size in the air. */
  size: { width: number; height: number };
  /** `height` stretches the arc: below 1 is flat, above 1 is high. */
  flight: { ms: number; spins: number; height: number };
  /**
   * What the avatar shows, including the fade at the end.
   * splat: pictures stacked on the avatar. whack: a comic burst and a shake. blast: smoke, soot and stars.
   * freeze: a frosty frame that cracks. bonk: a hammer that squashes the avatar, then stars.
   * gift: the item itself at the avatar, with small pictures that float around it.
   */
  effect:
    | { kind: 'splat' | 'whack' | 'blast' | 'freeze' | 'bonk'; ms: number }
    | { kind: 'gift'; ms: number; motion: GiftMotion };
  sound: ThrowSound;
  haptic: ThrowHaptic;
  /** A prank when left out. */
  group?: ThrowGroup;
  /** The item first waits at the avatar this long. Needs a whole number of spins, so it arrives upright. */
  fuse?: { ms: number; sound: ThrowSound };
  /** On top of THROW_LIMITS. */
  maxPerMatch?: number;
}

/**
 * Everything the tray offers, in this order. To add an item: add it here, add its pictures in
 * components/throwableArt.ts and draw them in scripts/make-throwable-art.py. Never change or reuse an id: it
 * travels between phones. Apps that do not know an item yet ignore throws of it.
 */
export const THROW_ITEMS = [
  {
    id: 'egg',
    name: 'Egg',
    size: { width: 63, height: 77 },
    flight: { ms: 550, spins: 1, height: 1 },
    effect: { kind: 'splat', ms: 2_000 },
    sound: 'splat',
    haptic: 'light',
  },
  {
    id: 'tomato',
    name: 'Tomato',
    size: { width: 70, height: 70 },
    flight: { ms: 600, spins: 2, height: 1.1 },
    effect: { kind: 'splat', ms: 2_000 },
    sound: 'squish',
    haptic: 'soft',
  },
  {
    id: 'chappal',
    name: 'Chappal',
    size: { width: 53, height: 81 },
    flight: { ms: 450, spins: 3, height: 0.5 },
    effect: { kind: 'whack', ms: 1_000 },
    sound: 'slap',
    haptic: 'sharp',
  },
  {
    id: 'bomb',
    name: 'Bomb',
    size: { width: 70, height: 81 },
    flight: { ms: 750, spins: 1, height: 1.3 },
    fuse: { ms: 600, sound: 'fuse' },
    effect: { kind: 'blast', ms: 2_000 },
    sound: 'boom',
    haptic: 'double',
    maxPerMatch: 3,
  },
  {
    id: 'ice',
    name: 'Ice Cube',
    size: { width: 70, height: 70 },
    flight: { ms: 600, spins: 1, height: 1.1 },
    effect: { kind: 'freeze', ms: 1_800 },
    sound: 'freeze',
    haptic: 'ticks',
    // So nobody looks frozen for half the match
    maxPerMatch: 3,
  },
  {
    id: 'hammer',
    name: 'Toy Hammer',
    size: { width: 58, height: 81 },
    flight: { ms: 550, spins: 2, height: 1.1 },
    // Swings back, then down
    fuse: { ms: 300, sound: 'whoosh' },
    effect: { kind: 'bonk', ms: 1_200 },
    sound: 'bonk',
    haptic: 'thump',
  },
  {
    id: 'roses',
    name: 'Roses',
    group: 'friendly',
    size: { width: 70, height: 80 },
    // Gifts do not spin
    flight: { ms: 750, spins: 0, height: 1.2 },
    effect: { kind: 'gift', ms: 2_000, motion: 'sway' },
    sound: 'rustle',
    haptic: 'flutter',
  },
  {
    id: 'chai',
    name: 'Chai',
    group: 'friendly',
    size: { width: 74, height: 70 },
    flight: { ms: 750, spins: 0, height: 1.1 },
    effect: { kind: 'gift', ms: 2_000, motion: 'tip' },
    sound: 'clink',
    haptic: 'clink',
  },
  {
    id: 'hearts',
    name: 'Hearts',
    group: 'friendly',
    size: { width: 70, height: 66 },
    flight: { ms: 700, spins: 0, height: 1.2 },
    effect: { kind: 'gift', ms: 2_000, motion: 'beat' },
    sound: 'pops',
    haptic: 'heartbeat',
  },
] as const satisfies readonly ThrowItemConfig[];

export type ThrowItemId = (typeof THROW_ITEMS)[number]['id'];

/** How often a player may throw. Pranks and friendly items each have the full count, so a rose never costs an egg. */
export const THROW_LIMITS = {
  /** Wait between two throws, whatever they are. */
  cooldownMs: 8_000,
  maxPerMatch: 10,
  maxPerTarget: 5,
} as const;

/** How a bot that you hit throws back. Bots never start. A friendly item always gets a friendly one back. */
export const BOT_REVENGE = {
  /** 0 = never, 1 = every time. */
  chance: 0.25,
  /** How often the answer to a prank is a friendly item. */
  friendlyChance: 0.15,
  delayMinMs: 1_500,
  delayMaxMs: 3_000,
  /** Wait between two throws of the same bot. */
  cooldownMs: 30_000,
  /** Per bot. */
  maxPerMatch: 2,
} as const;

export const THROW_TIMING = {
  /** With reduce motion there is only a still picture, for this long. */
  stillMs: 2_000,
  /** The "+" button and the tray close by themselves after this. */
  menuMs: 4_000,
  /** A double tap on "+" must not throw the item that appears in its place. */
  trayGuardMs: 250,
  /** Effects are started this much early, because it takes about two frames until they show. */
  effectLeadMs: 32,
  /** A touch throws only when the tray had stopped scrolling this long before it. */
  trayStillMs: 200,
} as const;

/**
 * What every phone accepts from one other player in an online room. A little looser than THROW_LIMITS, because
 * messages can bunch up on the way, but tight enough to stop a changed app from flooding the table. Also counted
 * apart for pranks and friendly items.
 */
export const RECEIVE_LIMITS = {
  minGapMs: 4_000,
  maxPerMatch: 12,
  maxPerTarget: 6,
  /** Added to an item's own maxPerMatch. */
  extraPerItem: 1,
  /** Dropped when this much slower than the sender's fastest message of the match. */
  maxLateMs: 4_000,
  /** How many message ids are remembered to spot duplicates. */
  rememberedIds: 50,
} as const;

/** Throws in the air at the same time. Further ones by others are skipped to keep cheap phones smooth. */
export const MAX_FLIGHTS = 3;

/** The shake of a whack: avatar, name and card count of an opponent, only the avatar of the player. */
export const THROW_SHAKE = { px: 3, ms: 300 } as const;
/** The hammer presses the avatar down to this height, for a moment. */
export const THROW_SQUASH = { scale: 0.72, ms: 450 } as const;

/** Small pictures around a friendly item. Lower a number if slow phones stutter; the rest spreads out by itself. */
export const GIFT_PIECES = { petals: 5, steam: 3, hearts: 6 } as const;
/** The big heart covers the face of the avatar, so it is gone this soon, fade included. */
export const BIG_HEART_MS = 500;

/** The tray: a square of 2 by 2 slots. Further items are scrolled to. */
export const THROW_TRAY = {
  /** Easy to hit with a thumb. Never smaller: with too little height the tray gets lower and scrolls. */
  cell: 44,
  gap: 2,
  padding: 1.5,
  border: 2,
  perSide: 2,
  /** The bottom of the screen belongs to the hand, the RIVAL! button and the name badge: 76 at most. */
  keepFreeBelow: 77,
} as const;
