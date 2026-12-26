// src/utils/cloudMerge.ts - Who wins when the phone and the online save differ. Only rules: no storage, no network
import {
  AnyAvatarKey,
  DEFAULT_AVATAR_ID,
  isAnyAvatarUnlocked,
  normalizeAllUnlockedAvatars,
  normalizeAnyAvatarKey,
  normalizeAvatarKey,
} from '../constants/avatars';

/** Things a player picks. The latest change wins. */
export const CHOICE_KEYS = ['name', 'avatar', 'card_back', 'emote', 'play'] as const;
export type ChoiceKey = (typeof CHOICE_KEYS)[number];
export type Choices = Record<ChoiceKey, string>;
export type ChoiceTimes = Record<ChoiceKey, number>;

/** Settings about how somebody plays. They follow the account. Sound, music, vibration and snow stay on the phone. */
export interface PlayOptions {
  fastBots: boolean;
  autoPass: boolean;
  throwablesEnabled: boolean;
}

export interface Stats {
  gamesPlayed: number;
  wins: number;
  losses: number;
  winStreak: number;
  bestStreak: number;
  rivalCalls: number;
}
const STAT_KEYS = ['gamesPlayed', 'wins', 'losses', 'winStreak', 'bestStreak', 'rivalCalls'] as const;

export interface BotDay {
  date: string;
  coins: number;
}

/** A coin or gem pack from Google Play that this phone added to the balance. */
export interface PaidPack {
  /** Fingerprint of the purchase token. Each one may count only once, see `inventory.paid`. */
  key: string;
  /** What is left of it, as long as the balance was never put together with an online save. */
  coins: number;
  gems: number;
  /** Only for guests: checked once more when they sign in. */
  receipt?: { data: string; signature: string };
}

/** Everything that belongs to the account, as it is on the phone. */
export interface AccountState {
  level: number;
  xp: number;
  xpToNext: number;
  coins: number;
  gems: number;
  stats: Stats;
  avatars: AnyAvatarKey[];
  /** Bought card backs and emotes. */
  owned: string[];
  choices: Choices;
  chosenAt: ChoiceTimes;
  tutorialDone: boolean;
  botDay: BotDay | null;
  /** Packs inside coins and gems that are not surely online yet. */
  packs?: PaidPack[];
}

/** The online row. A value that the server did not send is left out, and never counts as 0. */
export interface OnlineRow {
  /** With all digits of the server, because the next save compares it. */
  updatedAt: string | null;
  level?: number;
  xp?: number;
  xpToNext?: number;
  coins?: number;
  gems?: number;
  stats: Partial<Stats>;
  avatars: AnyAvatarKey[];
  owned: string[];
  choices: Partial<Choices>;
  chosenAt: Partial<ChoiceTimes>;
  tutorialDone: boolean;
  botDay: BotDay | null;
  /** The column `inventory` as it is, with fields of newer app versions. null: the column does not exist yet. */
  inventory: Record<string, any> | null;
}

/** A save without an answer. It may have arrived or not. */
export interface SentSave {
  at: string;
  coins: number;
  gems: number;
  /** The save wrote its time into inventory.saves, so the row itself tells if it arrived. */
  isMarked: boolean;
  /** How often it was sent. After one try a "no" from the server is certain. */
  tries: number;
  /** Keys of the packs inside these coins and gems. */
  packs?: string[];
}

export interface MergeContext {
  /** What was surely online the last time. The difference to the phone is what this phone earned and spent. */
  base: OnlineRow | null;
  sent: SentSave[];
  phoneId: string;
  /** Without a base: a guest who signs in, or a phone that comes from versionCode 7 or 8. */
  start: 'guest' | 'old_version';
  /** Guest: something was earned or changed since the start. */
  guestHasPlayed: boolean;
  /** Old version: it knew about a failed save (versionCode 8 only). */
  hadFailedSave: boolean;
  /** Old version: time of its last change, 0 when unknown (versionCode 7). */
  changedAt: number;
}

export const INVENTORY_VERSION = 1;
export const START_BALANCE = { coins: 250, gems: 10 } as const;
/** inventory.saves remembers this many phones. */
const MAX_PHONES = 8;
/** inventory.paid remembers this many packs, which stays far below the size limit of the column. */
const MAX_PAID_PACKS = 200;

export const DEFAULT_PLAY_OPTIONS: PlayOptions = { fastBots: false, autoPass: true, throwablesEnabled: true };
export const playOptionsToChoice = ({ fastBots, autoPass, throwablesEnabled }: PlayOptions): string =>
  JSON.stringify({ fastBots, autoPass, throwablesEnabled });
export const choiceToPlayOptions = (choice: string): PlayOptions => {
  try {
    return { ...DEFAULT_PLAY_OPTIONS, ...JSON.parse(choice) };
  } catch {
    return DEFAULT_PLAY_OPTIONS;
  }
};

const DEFAULT_CHOICES: Partial<Choices> = {
  card_back: 'card_back_classic',
  emote: '',
  play: playOptionsToChoice(DEFAULT_PLAY_OPTIONS),
};
const NO_TIMES: ChoiceTimes = { name: 0, avatar: 0, card_back: 0, emote: 0, play: 0 };

const asNumber = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
const asText = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);
const asObject = (value: unknown): Record<string, any> | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, any>) : null;
const asTexts = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : [];
const union = (...lists: string[][]): string[] => [...new Set(lists.flat())].sort();
export const timeOf = (iso: string | null | undefined): number => (iso ? Date.parse(iso) || 0 : 0);

/** Packs that are already part of the online coins and gems. */
export const readPaidKeys = (inventory: Record<string, any> | null | undefined): string[] => asTexts(inventory?.paid);
const sumPacks = (packs: PaidPack[], kind: 'coins' | 'gems'): number =>
  packs.reduce((sum, pack) => sum + pack[kind], 0);

/** After spending, a pack cannot have more left than the whole balance. Free coins are spent first. */
export function limitPacks(packs: PaidPack[], balance: { coins: number; gems: number }): PaidPack[] {
  let { coins, gems } = balance;
  return packs.map((pack) => {
    const left = { ...pack, coins: Math.min(pack.coins, coins), gems: Math.min(pack.gems, gems) };
    coins -= left.coins;
    gems -= left.gems;
    return left;
  });
}

const asBotDay = (value: unknown): BotDay | null => {
  const day = asObject(value);
  const coins = asNumber(day?.coins);
  return typeof day?.date === 'string' && coins !== undefined ? { date: day.date, coins } : null;
};

/** Reads a row of the table `profiles`. Works without the newer columns too. */
export function readOnlineRow(row: Record<string, any>): OnlineRow {
  const unlocked = row.unlocked_avatars;
  const avatar = normalizeAnyAvatarKey(row.avatar_id);
  // A paid avatar only counts when it is really unlocked
  const isUsable =
    avatar !== null &&
    (normalizeAvatarKey(avatar) !== null || (Array.isArray(unlocked) && isAnyAvatarUnlocked(unlocked, avatar)));
  const inventory = 'inventory' in row ? asObject(row.inventory) ?? {} : null;
  const equipped = asObject(inventory?.equipped);
  const play = asObject(inventory?.play);
  const times = asObject(inventory?.chosen_at);

  const choices: Partial<Choices> = {};
  const name = asText(row.nickname)?.trim();
  if (name) choices.name = name;
  if (isUsable) choices.avatar = avatar;
  if (asText(equipped?.card_back)) choices.card_back = equipped!.card_back;
  if (asText(equipped?.emote)) choices.emote = equipped!.emote;
  if (play) choices.play = playOptionsToChoice({ ...DEFAULT_PLAY_OPTIONS, ...play });
  const chosenAt: Partial<ChoiceTimes> = {};
  for (const key of CHOICE_KEYS) chosenAt[key] = asNumber(times?.[key]) ?? 0;

  const stats: Partial<Stats> = {
    gamesPlayed: asNumber(row.games_played),
    wins: asNumber(row.wins),
    losses: asNumber(row.losses),
    winStreak: asNumber(row.win_streak),
    bestStreak: asNumber(row.best_streak),
    rivalCalls: asNumber(row.rival_calls),
  };
  return {
    // The same time without a plus sign, which means a space in an address that is not encoded well
    updatedAt: asText(row.updated_at)?.replace(/\+00(:?00)?$/, 'Z') ?? null,
    level: asNumber(row.level),
    xp: asNumber(row.current_xp),
    xpToNext: asNumber(row.xp_to_next_level),
    coins: asNumber(row.coins),
    gems: asNumber(row.gems),
    stats,
    avatars: normalizeAllUnlockedAvatars(unlocked, isUsable ? avatar : undefined),
    owned: asTexts(inventory?.owned),
    choices,
    chosenAt,
    tutorialDone: inventory?.tutorial_done === true,
    botDay: asBotDay(inventory?.bot_day),
    inventory,
  };
}

/** The column `inventory` for the next save. Fields and items this app version does not know stay in it. */
export function writeInventory(
  state: AccountState,
  online: Record<string, any> | null,
  phoneId: string,
  at: string
): Record<string, any> {
  const saves = Object.entries({ ...asObject(online?.saves), [phoneId]: at })
    .sort(([, a], [, b]) => timeOf(String(b)) - timeOf(String(a)))
    .slice(0, MAX_PHONES);
  return {
    ...online,
    v: Math.max(INVENTORY_VERSION, asNumber(online?.v) ?? 0),
    owned: union(asTexts(online?.owned), state.owned),
    equipped: { ...asObject(online?.equipped), card_back: state.choices.card_back, emote: state.choices.emote },
    play: { ...asObject(online?.play), ...choiceToPlayOptions(state.choices.play) },
    chosen_at: { ...asObject(online?.chosen_at), ...state.chosenAt },
    tutorial_done: state.tutorialDone || online?.tutorial_done === true,
    bot_day: laterBotDay(state.botDay, asBotDay(online?.bot_day)),
    paid: [...new Set([...readPaidKeys(online), ...(state.packs ?? []).map(({ key }) => key)])].slice(-MAX_PAID_PACKS),
    saves: Object.fromEntries(saves),
  };
}

/** What is online after this state was saved. Without the column `inventory` only the profile is. */
export function asOnlineRow(
  { packs: _packs, ...state }: AccountState,
  updatedAt: string,
  inventory: Record<string, any> | null
): OnlineRow {
  if (inventory) return { ...state, updatedAt, inventory, owned: asTexts(inventory.owned) };
  const { name, avatar } = state.choices;
  return {
    ...state,
    updatedAt,
    inventory,
    owned: [],
    choices: { name, avatar },
    chosenAt: {},
    tutorialDone: false,
    botDay: null,
  };
}

type SaveMark = Pick<OnlineRow, 'updatedAt' | 'coins' | 'gems'>;
/** Nobody saved in between, so an earlier save of this phone that got no answer can still arrive. */
export const isSameSave = (a: SaveMark, b: SaveMark): boolean =>
  timeOf(a.updatedAt) === timeOf(b.updatedAt) && a.coins === b.coins && a.gems === b.gems;

const isLower = (a: number | undefined, b: number | undefined): boolean =>
  a !== undefined && b !== undefined && a < b;

/** Level, XP, matches, wins and avatars only grow. If one is lower, `row` does not come after `other`. */
function isBehind(
  row: Pick<OnlineRow, 'level' | 'xp' | 'stats' | 'avatars'>,
  other: Pick<OnlineRow, 'level' | 'xp' | 'stats' | 'avatars'>
): boolean {
  return (
    isLower(row.level, other.level) ||
    (row.level === other.level && isLower(row.xp, other.xp)) ||
    isLower(row.stats.gamesPlayed, other.stats.gamesPlayed) ||
    isLower(row.stats.wins, other.stats.wins) ||
    other.avatars.some((avatar) => !row.avatars.includes(avatar))
  );
}

/** A phone from versionCode 7 or 8 whose saves all arrived: the online save has everything and is the later one. */
const hasEverything = (online: OnlineRow, phone: AccountState, context: MergeContext): boolean =>
  !context.hadFailedSave &&
  context.changedAt > 0 &&
  timeOf(online.updatedAt) >= context.changedAt &&
  !isBehind(online, phone);

type Balance = { coins?: number; gems?: number; packs: string[] };

/**
 * The coins and gems of this phone that are already inside the online row. Normally exactly one answer.
 * Without the column `inventory` nobody can tell if an unanswered save arrived, so then there are several.
 */
function findIncluded(online: OnlineRow, { base, sent, phoneId }: MergeContext): Balance[] {
  const arrived = sent.find((save) =>
    save.isMarked && online.inventory
      ? save.at === online.inventory.saves?.[phoneId]
      : // The time alone is not enough: another phone can save in the same millisecond
        isSameSave({ ...save, updatedAt: save.at }, online)
  );
  const asBalance = ({ coins, gems, packs = [] }: SentSave): Balance => ({ coins, gems, packs });
  if (arrived) return [asBalance(arrived)];
  if (!base) return [];
  const before: Balance = { coins: base.coins, gems: base.gems, packs: readPaidKeys(base.inventory) };
  if (isSameSave(base, online)) return [before];
  return [before, ...sent.filter((save) => !save.isMarked || !online.inventory).map(asBalance)];
}

/**
 * Coins and gems: the online amount plus what this phone earned minus what it spent since its last save.
 * If that is not known, the higher amount wins, so nobody loses coins. Paid packs are always added, each one once.
 */
function mergeBalance(kind: 'coins' | 'gems', phone: AccountState, online: OnlineRow, context: MergeContext): number {
  const mine = phone[kind];
  const theirs = online[kind];
  if (theirs === undefined) return mine;

  const packs = phone.packs ?? [];
  const paidOnline = readPaidKeys(online.inventory);
  const included = findIncluded(online, context);
  if (included.length > 0) {
    // An old app version on another phone writes its whole old state back. Lower progress gives it away.
    const isOldState = context.base !== null && isBehind(online, context.base);
    return Math.max(
      0,
      ...included.map((balance) => {
        const before = balance[kind] ?? theirs;
        // Another phone of this account was faster and added the same packs
        const twice = packs.filter(({ key }) => paidOnline.includes(key) && !balance.packs.includes(key));
        return (isOldState ? Math.max(theirs, before) : theirs) + mine - before - sumPacks(twice, kind);
      })
    );
  }
  const free = Math.max(0, mine - sumPacks(packs, kind));
  const paid = sumPacks(packs.filter(({ key }) => !paidOnline.includes(key)), kind);
  if (context.start === 'guest') {
    // The 250 coins and 10 gems of a new guest are not earned
    return (context.guestHasPlayed && free > START_BALANCE[kind] ? Math.max(theirs, free) : theirs) + paid;
  }
  return (hasEverything(online, phone, context) ? theirs : Math.max(theirs, free)) + paid;
}

function mergeStats(phone: Stats, online: Partial<Stats>): Stats {
  const highest = (key: keyof Stats) => Math.max(phone[key], online[key] ?? 0);
  const gamesPlayed = highest('gamesPlayed');
  const wins = highest('wins');
  const onlineGames = online.gamesPlayed ?? 0;
  const winStreak =
    onlineGames > phone.gamesPlayed
      ? online.winStreak ?? 0
      : onlineGames < phone.gamesPlayed
        ? phone.winStreak
        : highest('winStreak');
  return {
    gamesPlayed,
    wins,
    losses: Math.max(highest('losses'), gamesPlayed - wins),
    winStreak,
    bestStreak: Math.max(highest('bestStreak'), winStreak),
    rivalCalls: highest('rivalCalls'),
  };
}

function laterBotDay(a: BotDay | null, b: BotDay | null): BotDay | null {
  if (!a || !b) return a ?? b;
  if (a.date !== b.date) return a.date > b.date ? a : b;
  return a.coins >= b.coins ? a : b;
}

function isPhoneChoice(key: ChoiceKey, phone: AccountState, online: OnlineRow, context: MergeContext): boolean {
  const mine = phone.choices[key];
  const theirs = online.choices[key];
  if (theirs === undefined) return true;
  if (theirs === mine) return phone.chosenAt[key] >= (online.chosenAt[key] ?? 0);

  let theirTime = online.chosenAt[key] ?? 0;
  const { base } = context;
  if (base) {
    const before = base.choices[key] ?? DEFAULT_CHOICES[key];
    if (mine === before) return false;
    if (theirs === before) return true;
    // Both changed it. An old app version does not write the time of its change.
    if (theirTime === (base.chosenAt[key] ?? 0)) theirTime = timeOf(online.updatedAt);
  } else if (key === 'name' || key === 'avatar') {
    return context.start === 'old_version' && !hasEverything(online, phone, context);
  }
  return phone.chosenAt[key] > theirTime;
}

/** Puts the phone and the online save together. */
export function mergeAccount(phone: AccountState, online: OnlineRow, context: MergeContext): AccountState {
  const onlineLevel = online.level ?? 1;
  const isOnlineAhead =
    onlineLevel > phone.level || (onlineLevel === phone.level && (online.xp ?? 0) > phone.xp);
  const level = isOnlineAhead ? onlineLevel : phone.level;

  const choices = { ...phone.choices };
  const chosenAt = { ...phone.chosenAt };
  for (const key of CHOICE_KEYS) {
    if (isPhoneChoice(key, phone, online, context)) continue;
    choices[key] = online.choices[key]!;
    chosenAt[key] = online.chosenAt[key] ?? 0;
  }
  const avatars = normalizeAllUnlockedAvatars([...phone.avatars, ...online.avatars]);
  if (!isAnyAvatarUnlocked(avatars, choices.avatar)) choices.avatar = DEFAULT_AVATAR_ID;

  return {
    level,
    xp: isOnlineAhead ? online.xp ?? 0 : phone.xp,
    xpToNext: (isOnlineAhead ? online.xpToNext : phone.xpToNext) || level * 100,
    coins: mergeBalance('coins', phone, online, context),
    gems: mergeBalance('gems', phone, online, context),
    stats: mergeStats(phone.stats, online.stats),
    avatars,
    owned: union(phone.owned, online.owned),
    choices,
    chosenAt,
    tutorialDone: phone.tutorialDone || online.tutorialDone,
    botDay: laterBotDay(phone.botDay, online.botDay),
    packs: phone.packs?.filter(({ key }) => !readPaidKeys(online.inventory).includes(key)),
  };
}

/** A guest who signs in where this phone still has unsaved progress of the same account. */
export function addGuestProgress(kept: AccountState, guest: AccountState, guestHasPlayed: boolean): AccountState {
  const context: MergeContext = {
    base: null,
    sent: [],
    phoneId: '',
    start: 'guest',
    guestHasPlayed,
    hadFailedSave: false,
    changedAt: 0,
  };
  const both = mergeAccount(guest, asOnlineRow(kept, '', { owned: kept.owned }), context);
  return { ...both, packs: [...(kept.packs ?? []), ...(both.packs ?? [])] };
}

export interface Unsaved {
  /** Level, XP, coins, gems, stats, avatars, name. */
  progress: boolean;
  /** Anything in the column `inventory`. */
  items: boolean;
  /** Card backs or emotes the player paid for. */
  boughtItems: boolean;
}

/** What is on the phone but not surely online. */
export function findUnsaved(phone: AccountState, base: OnlineRow | null): Unsaved {
  const isDifferent = (mine: unknown, theirs: unknown) => theirs !== undefined && mine !== theirs;
  const progress =
    base === null ||
    isDifferent(phone.level, base.level) ||
    isDifferent(phone.xp, base.xp) ||
    isDifferent(phone.coins, base.coins) ||
    isDifferent(phone.gems, base.gems) ||
    STAT_KEYS.some((key) => isDifferent(phone.stats[key], base.stats[key])) ||
    phone.avatars.some((avatar) => !base.avatars.includes(avatar)) ||
    phone.choices.name !== base.choices.name ||
    phone.choices.avatar !== base.choices.avatar;

  const paidOnline = readPaidKeys(base?.inventory);
  const boughtItems = phone.owned.some((id) => !base?.owned.includes(id));
  const items =
    boughtItems ||
    (['card_back', 'emote', 'play'] as const).some(
      (key) => phone.choices[key] !== (base?.choices[key] ?? DEFAULT_CHOICES[key])
    ) ||
    (phone.tutorialDone && !base?.tutorialDone) ||
    (phone.packs ?? []).some(({ key }) => !paidOnline.includes(key)) ||
    (phone.botDay !== null &&
      phone.botDay.coins > 0 &&
      laterBotDay(base?.botDay ?? null, phone.botDay) !== (base?.botDay ?? null));
  return { progress, items, boughtItems };
}

export const createChoiceTimes = (): ChoiceTimes => ({ ...NO_TIMES });
