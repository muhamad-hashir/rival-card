// src/utils/throwables.ts - Rules and timing of table throwables (no drawing and no game state in here)
import {
  BOT_REVENGE,
  GIFT_PIECES,
  MAX_FLIGHTS,
  RECEIVE_LIMITS,
  THROW_ITEMS,
  THROW_LIMITS,
  THROW_TIMING,
  THROW_TRAY,
  type GiftMotion,
  type ThrowGroup,
  type ThrowItemConfig,
  type ThrowItemId,
} from '../constants/throwables';
import type { GameMode, Player } from '../types';
import { MAT_HALF_WIDTH, SIDE_SEAT_EDGE, TAUNTS_BOTTOM } from './directionArrowLayout';

export interface Throw {
  id: string;
  item: ThrowItemId;
  from: string;
  to: string;
  startedAtMs: number;
  /** 0 when reduce motion is on: the splat shows at once. */
  flightMs: number;
  /** After landing, before the effect. 0 for most items. */
  fuseMs: number;
  effectMs: number;
}

export interface ThrowSeat {
  id: string;
  isBot?: boolean;
}

export interface ThrowContext {
  isAllowed: boolean;
  /** An online room: throws are sent to the others, and nobody but a player's own phone throws for them. */
  isOnline: boolean;
  /** The Settings toggle. Off hides throws made by anyone else. */
  showIncoming: boolean;
  reduceMotion: boolean;
  myId: string;
  /** Everyone still at the table. */
  seats: readonly ThrowSeat[];
  /** The CATCH! button shows at these seats, so no menu may be open there. */
  catchableIds: readonly string[];
}

/** What travels between phones in an online room. */
export interface ThrowMessage {
  /** Changes only if a future message means something else. A new item is not a reason. */
  v: 1;
  id: string;
  item: ThrowItemId;
  from: string;
  to: string;
  /** The sender's clock, which can be minutes away from ours. */
  ts: number;
}

export function getThrowItem(id: ThrowItemId): ThrowItemConfig {
  return THROW_ITEMS.find((item) => item.id === id)!;
}

/**
 * How long until a moment of a throw, counted from its start. Animations begin a little late, when they have been
 * drawn. This makes up for it, so an item does not vanish between its flight and its effect.
 */
export const getMsUntil = ({ startedAtMs }: Throw, momentMs: number, nowMs = Date.now()): number =>
  Math.min(momentMs, Math.max(0, startedAtMs + momentMs - nowMs));

export const getThrowGroup = (id: ThrowItemId): ThrowGroup => getThrowItem(id).group ?? 'prank';

const isShortText = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= 100;

/** Returns null for anything this app version cannot show, such as an item added later. */
export function parseThrowMessage(payload: unknown): ThrowMessage | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const { v, id, item, from, to, ts } = payload as Record<string, unknown>;
  const known = THROW_ITEMS.find((candidate) => candidate.id === item);
  if (v !== 1 || !known || !isShortText(id) || !isShortText(from) || !isShortText(to)) return null;
  if (from === to || typeof ts !== 'number' || !Number.isFinite(ts)) return null;
  return { v, id, item: known.id, from, to, ts };
}

/** Throws of this match for each group, by the player they went to. */
type ThrowCounts = Record<ThrowGroup, Record<string, number>>;

function isUsedUp(
  perTarget: Record<string, number>,
  playerId: string,
  limits: { maxPerMatch: number; maxPerTarget: number }
): boolean {
  const total = Object.values(perTarget).reduce((sum, count) => sum + count, 0);
  return total >= limits.maxPerMatch || (perTarget[playerId] ?? 0) >= limits.maxPerTarget;
}

/** Checks incoming throws per sender: no duplicates, nothing late, no flooding. */
export class ThrowReceiver {
  private seenIds: string[] = [];
  private senders = new Map<
    string,
    {
      fastestMs: number;
      lastAtMs: number;
      perGroup: ThrowCounts;
      perItem: Record<string, number>;
    }
  >();

  accept({ id, item, from, to, ts }: ThrowMessage, nowMs: number): boolean {
    if (this.seenIds.includes(id)) return false;
    this.seenIds = [...this.seenIds, id].slice(-RECEIVE_LIMITS.rememberedIds);

    // The clocks of two phones differ, so only the change in travel time says that a message is late
    const travelMs = nowMs - ts;
    const sender = this.senders.get(from) ?? {
      fastestMs: travelMs,
      lastAtMs: -Infinity,
      perGroup: { prank: {}, friendly: {} },
      perItem: {},
    };
    this.senders.set(from, sender);
    sender.fastestMs = Math.min(sender.fastestMs, travelMs);
    if (travelMs - sender.fastestMs > RECEIVE_LIMITS.maxLateMs) return false;

    const perTarget = sender.perGroup[getThrowGroup(item)];
    if (nowMs - sender.lastAtMs < RECEIVE_LIMITS.minGapMs) return false;
    if (isUsedUp(perTarget, to, RECEIVE_LIMITS)) return false;
    const ofItem = sender.perItem[item] ?? 0;
    if (ofItem >= (getThrowItem(item).maxPerMatch ?? Infinity) + RECEIVE_LIMITS.extraPerItem) return false;
    sender.lastAtMs = nowMs;
    perTarget[to] = (perTarget[to] ?? 0) + 1;
    sender.perItem[item] = ofItem + 1;
    return true;
  }

  /** Remembered ids stay: a copy may still arrive after the next deal. */
  resetMatch(): void {
    this.senders.clear();
  }
}

export function areThrowablesAllowed(table: {
  gameMode: GameMode;
  isTutorial: boolean;
  isDealing: boolean;
  isGameOver: boolean;
  isReconnecting: boolean;
}): boolean {
  if (table.gameMode !== 'vs_bot' && table.gameMode !== 'multiplayer') return false;
  return !table.isTutorial && !table.isDealing && !table.isGameOver && !table.isReconnecting;
}

export interface BotRevengeRecord {
  count: number;
  lastAtMs: number;
}

/** Wait before a bot throws back, or null when it lets it go. */
export function getBotRevengeDelayMs(
  record: BotRevengeRecord | undefined,
  nowMs: number,
  rng: () => number
): number | null {
  if (record && record.count >= BOT_REVENGE.maxPerMatch) return null;
  if (record && nowMs - record.lastAtMs < BOT_REVENGE.cooldownMs) return null;
  if (rng() >= BOT_REVENGE.chance) return null;
  return BOT_REVENGE.delayMinMs + rng() * (BOT_REVENGE.delayMaxMs - BOT_REVENGE.delayMinMs);
}

/** What a bot throws back: something friendly for something friendly, and now and then for a prank too. */
export function pickBotReply(hit: ThrowItemId, rng: () => number): ThrowItemId {
  const isFriendly = getThrowGroup(hit) === 'friendly' || rng() < BOT_REVENGE.friendlyChance;
  const choices = THROW_ITEMS.filter(({ id }) => (getThrowGroup(id) === 'friendly') === isFriendly);
  return choices[Math.floor(rng() * choices.length)].id;
}

/** Tells a real tap in the tray from a touch that stops or starts scrolling. One for each time the tray opens. */
export class TrayTapGuard {
  private movedAtMs = -Infinity;
  private touchedAtMs: number | null = null;

  constructor(private readonly openedAtMs: number) {}

  scrolled(nowMs: number): void {
    this.movedAtMs = nowMs;
  }

  /** A finger goes down. What counts is whether the tray was still at that moment, not when the finger lifts. */
  touched(nowMs: number): void {
    this.touchedAtMs = nowMs;
  }

  /** Asked when a slot is pressed. Screen readers press without a touch. */
  mayThrow(nowMs: number): boolean {
    const touchedAtMs = this.touchedAtMs ?? nowMs;
    this.touchedAtMs = null;
    if (nowMs - this.openedAtMs < THROW_TIMING.trayGuardMs) return false;
    return touchedAtMs - this.movedAtMs >= THROW_TIMING.trayStillMs;
  }
}

type Timer = ReturnType<typeof setTimeout>;

const NO_THROWS: readonly Throw[] = [];
export const NO_TRAY_ROOM: TopTrayRoom = {
  panelLeft: 0,
  headerRow: { right: 0, bottom: 0 },
  headerBadges: { right: 0, bottom: 0 },
};

export interface ThrowStoreOptions {
  /** Called when the splat appears, for sound and vibration. */
  /** Just thrown: time to get its sounds ready. */
  onLaunch?: (item: Throw) => void;
  /** Landed with a burning fuse. */
  onFuse?: (item: Throw) => void;
  onImpact: (hit: Throw) => void;
  /** Sends the local player's throw to the others in an online room. */
  onSend?: (message: ThrowMessage) => void;
  rng?: () => number;
  now?: () => number;
}

/**
 * Holds the throws of one table. It lives outside React state, so a throw redraws the item and the avatar it
 * hits, never the whole game screen.
 */
export class ThrowStore {
  private context: ThrowContext = {
    isAllowed: false,
    isOnline: false,
    showIncoming: false,
    reduceMotion: false,
    myId: '',
    seats: [],
    catchableIds: [],
  };
  private flights = NO_THROWS;
  private splats: Record<string, readonly Throw[]> = {};
  /** Those whose effect has started. The others are in the air or on a fuse. */
  private impacted = new WeakSet<Throw>();
  private openSeatId: string | null = null;
  private isTrayOpen = false;
  private topTrayRoom: TopTrayRoom | null = null;
  private outsideTapTimer: Timer | undefined;
  private receiver = new ThrowReceiver();
  private isCoolingDown = false;
  private thrownAt: ThrowCounts = { prank: {}, friendly: {} };
  private thrownItems: Partial<Record<ThrowItemId, number>> = {};
  private revenge: Record<string, BotRevengeRecord> = {};
  private nextId = 1;
  private listeners = new Set<() => void>();
  /** Everything on the table or about to be. Cleared when throwables stop being allowed. */
  private timers = new Set<Timer>();
  private menuTimer: Timer | undefined;
  private cooldownTimer: Timer | undefined;
  private readonly rng: () => number;
  private readonly now: () => number;

  constructor(private readonly options: ThrowStoreOptions) {
    this.rng = options.rng ?? Math.random;
    this.now = options.now ?? Date.now;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getFlights = (): readonly Throw[] => this.flights;
  /** Includes throws still in the air, so their effect can be timed on the UI thread. */
  getSplats = (playerId: string): readonly Throw[] => this.splats[playerId] ?? NO_THROWS;
  getOpenSeatId = (): string | null => this.openSeatId;
  getIsTrayOpen = (): boolean => this.isTrayOpen;
  /** null until the screen has been laid out. */
  getTopTrayRoom = (): TopTrayRoom | null => this.topTrayRoom;

  canThrowAt = (playerId: string): boolean => {
    const { isAllowed, myId, seats } = this.context;
    if (!isAllowed || this.isCoolingDown || playerId === myId) return false;
    if (!seats.some((seat) => seat.id === playerId)) return false;
    return Object.values(this.thrownAt).some((perTarget) => !isUsedUp(perTarget, playerId, THROW_LIMITS));
  };

  /** False when this item, or its whole group, is used up for this match or this player. */
  hasItemLeft = (item: ThrowItemId, playerId: string): boolean =>
    (this.thrownItems[item] ?? 0) < (getThrowItem(item).maxPerMatch ?? Infinity) &&
    !isUsedUp(this.thrownAt[getThrowGroup(item)], playerId, THROW_LIMITS);

  setContext(context: ThrowContext): void {
    this.context = context;
    if (!context.isAllowed) {
      this.clearTable();
    } else {
      const isSeated = (id: string) => context.seats.some((seat) => seat.id === id);
      const isHidden = (item: Throw) => !context.showIncoming && item.from !== context.myId;
      const isGone = (item: Throw) => !isSeated(item.from) || !isSeated(item.to) || isHidden(item);
      [...this.flights, ...Object.values(this.splats).flat()].filter(isGone).forEach((item) => this.remove(item));
      const isCatchable = this.openSeatId !== null && context.catchableIds.includes(this.openSeatId);
      if (this.openSeatId && (!isSeated(this.openSeatId) || isCatchable)) this.closeMenu();
    }
    this.emit();
  }

  /** Shows the "+" button at a seat, or closes it. */
  toggleMenu(playerId: string): void {
    const isCatchable = this.context.catchableIds.includes(playerId);
    const isOpening = this.openSeatId !== playerId && this.canThrowAt(playerId) && !isCatchable;
    this.closeMenu();
    if (!isOpening) return;
    this.openSeatId = playerId;
    this.keepMenuOpen();
    this.emit();
  }

  /** Called on layout. Kept here, so a wider panel moves an open tray without redrawing the game screen. */
  setTopTrayRoom(change: Partial<TopTrayRoom>): void {
    this.topTrayRoom = { ...NO_TRAY_ROOM, ...this.topTrayRoom, ...change };
    this.emit();
  }

  openTray(): void {
    if (!this.openSeatId) return;
    this.isTrayOpen = true;
    this.keepMenuOpen();
    this.emit();
  }

  /**
   * Called at the start of every touch on the game screen, before the touched button hears of it. Touches on
   * the menu itself call keepMenuOpen right after, which takes the closing back.
   */
  handleTouch = (): void => {
    if (!this.openSeatId) return;
    clearTimeout(this.outsideTapTimer);
    this.outsideTapTimer = setTimeout(() => this.closeMenu(), 0);
  };

  keepMenuOpen = (): void => {
    clearTimeout(this.outsideTapTimer);
    clearTimeout(this.menuTimer);
    this.menuTimer = setTimeout(() => this.closeMenu(), THROW_TIMING.menuMs);
  };

  closeMenu(): void {
    clearTimeout(this.menuTimer);
    clearTimeout(this.outsideTapTimer);
    if (!this.openSeatId) return;
    this.openSeatId = null;
    this.isTrayOpen = false;
    this.emit();
  }

  /** The local player throws. Returns false when a limit says no. */
  throwAt(playerId: string, item: ThrowItemId): boolean {
    if (!this.canThrowAt(playerId) || !this.hasItemLeft(item, playerId)) return false;
    this.closeMenu();
    const { myId, isOnline } = this.context;
    this.start(myId, playerId, item);
    const perTarget = this.thrownAt[getThrowGroup(item)];
    perTarget[playerId] = (perTarget[playerId] ?? 0) + 1;
    this.thrownItems[item] = (this.thrownItems[item] ?? 0) + 1;
    this.isCoolingDown = true;
    this.cooldownTimer = setTimeout(() => {
      this.isCoolingDown = false;
      this.emit();
    }, THROW_LIMITS.cooldownMs);
    this.emit();
    if (isOnline) {
      const nowMs = this.now();
      const id = `${nowMs.toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
      this.options.onSend?.({ v: 1, id, item, from: myId, to: playerId, ts: nowMs });
    }
    return true;
  }

  /** A throw by someone else in an online room. Anything wrong with it is dropped without a word. */
  receive(payload: unknown): void {
    const { isAllowed, isOnline, showIncoming, myId, seats } = this.context;
    const message = parseThrowMessage(payload);
    if (!message || !isAllowed || !isOnline || message.from === myId) return;
    const isSeated = (id: string) => seats.some((seat) => seat.id === id);
    if (!isSeated(message.from) || !isSeated(message.to)) return;
    if (!this.receiver.accept(message, this.now()) || !showIncoming) return;
    if (this.flights.length < MAX_FLIGHTS) this.start(message.from, message.to, message.item);
  }

  /** A new match: everything off the table and all limits back to zero. */
  resetMatch(): void {
    this.clearTable();
    clearTimeout(this.cooldownTimer);
    this.isCoolingDown = false;
    this.thrownAt = { prank: {}, friendly: {} };
    this.thrownItems = {};
    this.revenge = {};
    this.receiver.resetMatch();
    this.emit();
  }

  private start(from: string, to: string, itemId: ThrowItemId): void {
    const { reduceMotion } = this.context;
    const { flight, fuse, effect } = getThrowItem(itemId);
    const item: Throw = {
      id: `${from}_${this.nextId++}`,
      item: itemId,
      from,
      to,
      startedAtMs: this.now(),
      flightMs: reduceMotion ? 0 : flight.ms,
      fuseMs: reduceMotion ? 0 : (fuse?.ms ?? 0),
      effectMs: reduceMotion ? THROW_TIMING.stillMs : effect.ms,
    };
    if (!reduceMotion) this.flights = [...this.flights, item];
    this.splats = { ...this.splats, [to]: [...this.getSplats(to), item] };
    // All counted from the throw, like the animations, so a busy phone cannot pull sound and picture apart
    this.after(item.flightMs, () => this.land(item));
    if (item.fuseMs > 0) this.after(item.flightMs + item.fuseMs, () => this.impact(item));
    this.after(item.flightMs + item.fuseMs + item.effectMs, () => this.remove(item));
    this.emit();
    this.options.onLaunch?.(item);
  }

  private land(item: Throw): void {
    // Removed early, because its seat left the table
    if (!this.getSplats(item.to).includes(item)) return;
    this.flights = this.flights.filter((other) => other !== item);
    if (item.fuseMs === 0) return this.impact(item);
    this.emit();
    this.options.onFuse?.(item);
  }

  private impact(item: Throw): void {
    const splats = this.getSplats(item.to);
    if (!splats.includes(item)) return;
    // One effect per avatar: the newest replaces the older one
    this.splats = { ...this.splats, [item.to]: splats.filter((other) => !this.impacted.has(other)) };
    this.impacted.add(item);
    this.emit();
    this.options.onImpact(item);
    this.planRevenge(item);
  }

  private planRevenge(hit: Throw): void {
    const bot = this.context.seats.find((seat) => seat.id === hit.to && seat.isBot);
    // Online, every phone would roll its own dice and see something else
    if (!bot || this.context.isOnline) return;
    if (hit.from !== this.context.myId || !this.context.showIncoming) return;
    const nowMs = this.now();
    const delayMs = getBotRevengeDelayMs(this.revenge[bot.id], nowMs, this.rng);
    if (delayMs === null) return;
    this.revenge[bot.id] = { count: (this.revenge[bot.id]?.count ?? 0) + 1, lastAtMs: nowMs };
    this.after(delayMs, () => {
      // The toggle may have been switched off, or the bot may have left, during the wait
      const isSeated = this.context.seats.some((seat) => seat.id === bot.id);
      const hasRoom = this.flights.length < MAX_FLIGHTS;
      if (!this.context.showIncoming || !isSeated || !hasRoom) return;
      this.start(bot.id, hit.from, pickBotReply(hit.item, this.rng));
    });
  }

  private remove(item: Throw): void {
    this.flights = this.flights.filter((other) => other !== item);
    const splats = this.getSplats(item.to);
    if (!splats.includes(item)) return;
    this.splats = { ...this.splats, [item.to]: splats.filter((other) => other !== item) };
    this.emit();
  }

  private clearTable(): void {
    this.timers.forEach((timer) => clearTimeout(timer));
    this.timers.clear();
    clearTimeout(this.menuTimer);
    clearTimeout(this.outsideTapTimer);
    this.flights = NO_THROWS;
    this.splats = {};
    this.openSeatId = null;
    this.isTrayOpen = false;
  }

  private after(ms: number, run: () => void): void {
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      run();
    }, ms);
    this.timers.add(timer);
  }

  private emit(): void {
    this.listeners.forEach((listener) => listener());
  }
}

export interface Point {
  x: number;
  y: number;
}

/** A curve from seat to seat. `bend` is the point it is pulled towards. */
export interface FlightPath {
  start: Point;
  bend: Point;
  end: Point;
}

/**
 * Throws across the table arc upwards. Throws to a seat almost straight above or below bow towards the
 * middle of the table instead, or the item would hide behind the side player's panel most of the way. Throws
 * high on the screen, between the top and a side player, dip down over the table.
 *
 * Takes screen positions, with 0 at the top edge. `height` stretches the arcs, not the sideways bow.
 */
export function getFlightPath(start: Point, end: Point, tableCenterX: number, height = 1): FlightPath {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = Math.hypot(dx, dy) || 1;
  const middle = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
  const isSteep = Math.abs(dx) < Math.abs(dy) * 0.6;
  const bow = isSteep ? 105 : Math.min(90, Math.max(40, length * 0.22)) * height;
  const goesDown = middle.y < bow + 40;
  let normal = { x: -dy / length, y: dx / length };
  const isWrongSide = isSteep ? normal.x * (tableCenterX - middle.x) < 0 : normal.y > 0 !== goesDown;
  if (isWrongSide) normal = { x: -normal.x, y: -normal.y };
  // The curve gets half as far from the straight line as the point that pulls it
  return { start, bend: { x: middle.x + normal.x * bow * 2, y: middle.y + normal.y * bow * 2 }, end };
}

/** `endScale` is the size it lands with, compared to its full size. */
export function getThrowFrame(path: FlightPath, progress: number, spins = 1, endScale = 0.75) {
  'worklet';
  const { start, bend, end } = path;
  const rest = 1 - progress;
  const spin = (end.x < start.x ? -360 : 360) * spins;
  return {
    x: rest * rest * start.x + 2 * rest * progress * bend.x + progress * progress * end.x,
    y: rest * rest * start.y + 2 * rest * progress * bend.y + progress * progress * end.y,
    // Closest to the viewer at the top of the arc, smaller as it reaches the avatar
    scale: 0.85 + 0.35 * Math.sin(progress * Math.PI) + (endScale - 0.85) * progress,
    rotation: spin * progress,
    // Gone the moment it lands: the avatar takes over
    opacity: progress < 1 ? 1 : 0,
  };
}

/** Where an avatar sits decides how much room there is around it. */
export type SeatPlace = 'side' | 'top' | 'me';

/** How far the splat reaches past the avatar. The bottom may be negative: it then ends inside the avatar. */
const SPLAT_REACH: Record<SeatPlace, { left: number; right: number; bottom: number }> = {
  // Name and card count are right below, 2 away
  side: { left: 20, right: 20, bottom: -1 },
  // The name is on the right, 5 away. The player's own face-down cards are below
  top: { left: 20, right: 4, bottom: 2 },
  // Name, coins and timer are on the right, 6 away
  me: { left: 20, right: 5, bottom: -1 },
};
/** Height by width of the splat pictures. */
export const SPLAT_ASPECT = 36 / 48;

export function getSplatBox(place: SeatPlace, avatarSize: number) {
  const reach = SPLAT_REACH[place];
  const width = avatarSize + reach.left + reach.right;
  const height = width * SPLAT_ASPECT;
  return { left: -reach.left, top: avatarSize + reach.bottom - height, width, height };
}

/** An item on a fuse sits on the left edge of the avatar, inside the room every splat box has. */
export function getFuseBox(avatarSize: number, size: ThrowItemConfig['size']) {
  const width = 30;
  const height = (width * size.height) / size.width;
  return { left: -16, top: avatarSize - 1 - height, width, height };
}

/**
 * The hammer at the avatar. It turns around the end of its handle: upright on arrival, `back` to swing back and
 * `hit` when its head is on the avatar. There is hardly any screen above the top seat, so there it comes in from
 * the left.
 */
export function getHammerPose(place: SeatPlace, avatarSize: number, size: ThrowItemConfig['size']) {
  const width = 28;
  const height = (width * size.height) / size.width;
  const pivot = { x: width / 2, y: height * 0.95 };
  const at = {
    side: { x: avatarSize / 2 - 28, y: -2, hit: 80 },
    top: { x: -19, y: 23, hit: 50 },
    // Close to the left edge of the screen
    me: { x: 0, y: -1, hit: 80 },
  }[place];
  return { box: { left: at.x - pivot.x, top: at.y - pivot.y, width, height }, pivot, back: -8, hit: at.hit };
}

/**
 * Where a friendly item sits. The heart is right on the avatar, but only for a moment. The others stay, so they
 * sit on its left edge, and so does the still picture of the heart.
 */
export function getGiftBox(motion: GiftMotion, avatarSize: number, size: ThrowItemConfig['size'], isStill = false) {
  if (motion !== 'beat' || isStill) {
    const box = getFuseBox(avatarSize, size);
    // Room to tip over
    return { ...box, top: box.top - 1 };
  }
  const width = avatarSize * 0.84;
  const height = (width * size.height) / size.width;
  return { left: (avatarSize - width) / 2, top: (avatarSize - height) / 2 - 0.5, width, height };
}

/** Where an item that does not vanish into the avatar comes to rest. */
export function getRestBox({ effect, fuse, size }: ThrowItemConfig, place: SeatPlace, avatarSize: number) {
  if (effect.kind === 'bonk') return getHammerPose(place, avatarSize, size).box;
  if (effect.kind === 'gift') return getGiftBox(effect.motion, avatarSize, size);
  return fuse ? getFuseBox(avatarSize, size) : null;
}

/** One small picture that floats around a friendly item. All positions are middles, from the avatar's corner. */
export interface GiftPiece {
  width: number;
  height: number;
  /** Starts here and drifts to `x` early on its way. */
  fromX: number;
  x: number;
  fromY: number;
  toY: number;
  sway: number;
  minX: number;
  maxX: number;
  /** Shares of the whole effect. */
  startAt: number;
  lasts: number;
  turn: number;
  spin: number;
  /** Where it stops in the still picture for reduce motion. */
  stillAt: number;
}

/** Side to side as shares of the room, both edges first. With fewer pieces the front of the list is used. */
const PIECE_SPOTS = [0.1, 0.88, 0.32, 0.68, 0.14, 0.84];
const PETAL_TURNS = [40, -30, 70, 15, -60];
const HEART_SIZES = [12, 13, 10, 12, 11, 10];
/** The still picture needs no more to be understood. */
const MAX_STILL_PIECES = 4;

/** The pieces stay inside the splat box, so they never reach the name, the card count or the timer. */
export function getGiftPieces(
  motion: GiftMotion,
  place: SeatPlace,
  avatarSize: number,
  size: ThrowItemConfig['size'],
  isStill = false
): GiftPiece[] {
  const room = getSplatBox(place, avatarSize);
  const wanted = { sway: GIFT_PIECES.petals, tip: GIFT_PIECES.steam, beat: GIFT_PIECES.hearts }[motion];
  // Steam that does not move looks like a mistake
  const count = !isStill ? wanted : motion === 'tip' ? 0 : Math.min(wanted, MAX_STILL_PIECES);
  const bottom = avatarSize - 1;
  return Array.from({ length: count }, (_, i): GiftPiece => {
    const order = count > 1 ? i / (count - 1) : 0;
    const width = { sway: 9, tip: 9, beat: HEART_SIZES[i % HEART_SIZES.length] }[motion];
    const height = motion === 'tip' ? 15 : width;
    const minX = room.left + 1 + width / 2;
    const maxX = room.left + room.width - 1 - width / 2;
    const top = room.top + 1 + height / 2;
    const x = minX + PIECE_SPOTS[i % PIECE_SPOTS.length] * (maxX - minX);
    const shared = { width, height, minX, maxX, stillAt: 0.25 + 0.5 * order };
    if (motion === 'sway') {
      const turn = PETAL_TURNS[i % PETAL_TURNS.length];
      const fall = { fromY: top, toY: bottom - 2 - height / 2, startAt: 0.32 * order, lasts: 0.58 };
      return { ...shared, ...fall, fromX: x, x, sway: 2.2, turn, spin: 150 };
    }
    if (motion === 'tip') {
      const cup = getGiftBox(motion, avatarSize, size);
      const above = cup.left + cup.width / 2 + [-2, 5, 0][i % 3];
      const rise = { fromY: cup.top + 3, toY: top, startAt: 0.18 + 0.4 * order, lasts: 0.36 };
      return { ...shared, ...rise, fromX: above, x: above, sway: 1.2, turn: 0, spin: 0 };
    }
    const rise = { fromY: bottom - 3 - height / 2, toY: top, startAt: 0.06 + 0.44 * order, lasts: 0.46 };
    return { ...shared, ...rise, fromX: avatarSize / 2 + (x - avatarSize / 2) * 0.35, x, sway: 1.2, turn: 0, spin: 0 };
  });
}

/** `progress` runs from 0 to 1 for the piece itself. */
export function getPieceFrame(piece: GiftPiece, progress: number) {
  'worklet';
  const x = piece.fromX + (piece.x - piece.fromX) * Math.min(1, progress / 0.35);
  const swayed = x + piece.sway * Math.sin(progress * Math.PI * 2);
  return {
    x: Math.min(piece.maxX, Math.max(piece.minX, swayed)),
    y: piece.fromY + (piece.toY - piece.fromY) * progress,
    rotation: piece.turn + piece.spin * progress,
    // In quickly, out slowly, and nothing to see before and after
    opacity: Math.max(0, Math.min(1, progress / 0.12, (1 - progress) / 0.3)),
  };
}

/** The frosty frame: a little larger than the avatar, but never lower, because the name is right below. */
export function getFrostBox(avatarSize: number) {
  return { left: -4, top: -5, width: avatarSize + 8, height: avatarSize + 4 };
}

/** Height by width of the dizzy stars. */
const STARS_ASPECT = 18 / 48;
/** The stars circle just above the head, but never higher than the splat box. */
export function getStarsBox(place: SeatPlace, avatarSize: number) {
  const width = avatarSize;
  const height = width * STARS_ASPECT;
  return { left: 0, top: Math.max(-height * 0.62, getSplatBox(place, avatarSize).top), width, height };
}

/** A square, or lower with a scrolling second row when `room` is less than that. The slots never shrink. */
export function getTrayLayout(room = Infinity) {
  const { cell, gap, padding, border, perSide } = THROW_TRAY;
  const frame = (padding + border) * 2;
  const width = perSide * cell + (perSide - 1) * gap + frame;
  return { cell, width, height: Math.max(cell + frame, Math.min(width, room)) };
}

/** How far the tray can scroll, and where a tap on one of its arrows goes: to the next rows that were hidden. */
export function getTrayScroll(itemCount: number, height: number) {
  const { cell, gap, padding, border, perSide } = THROW_TRAY;
  const row = cell + gap;
  const shown = height - (padding + border) * 2;
  const end = Math.max(0, Math.ceil(itemCount / perSide) * row - gap - shown);
  const page = Math.max(1, Math.floor((shown + gap) / row)) * row;
  return {
    end,
    /** `from` is where the tray is, or where an earlier tap is still taking it. */
    next: (from: number, direction: 'up' | 'down') =>
      direction === 'down'
        ? Math.min(end, Math.floor(from / row + 0.01) * row + page)
        : Math.max(0, Math.ceil(from / row - 0.01) * row - page),
  };
}

/** Right and bottom edge of something in the top left corner of the screen. */
export interface HeaderEdge {
  right: number;
  bottom: number;
}

/** What the top player's tray has to stay clear of. Measured on screen, because names and badges differ. */
export interface TopTrayRoom {
  /** Left edge of the top player's panel. */
  panelLeft: number;
  /** The Leave button and the logo. */
  headerRow: HeaderEdge;
  /** Room code and match number, only in online rooms. */
  headerBadges: HeaderEdge;
}

/**
 * The top panel is too low for the tray, so it opens to the left of it: between the top left corner, the side
 * seat, the arrows and the table.
 */
export function getTopTrayBox(
  table: { width: number; height: number; hasSideSeats: boolean },
  { panelLeft, headerRow, headerBadges }: TopTrayRoom
) {
  const full = getTrayLayout();
  const matLeft = table.width / 2 - MAT_HALF_WIDTH;
  const left = Math.max(
    Math.min(panelLeft - 5, matLeft - 4) - full.width,
    table.hasSideSeats ? SIDE_SEAT_EDGE + 4 : 12
  );
  const right = left + full.width;
  const isBelow = (edge: HeaderEdge) => left < edge.right + 4;
  let top = 5;
  if (isBelow(headerRow)) top = Math.max(top, headerRow.bottom);
  if (isBelow(headerBadges)) top = Math.max(top, headerBadges.bottom + 3);
  // Beside a very wide panel there is no room left. Then it covers a corner of that player's face-down cards
  if (right > panelLeft - 4) top = Math.max(top, 47);
  // The arrows start here. On narrow screens the tray reaches over the mat and has to end above the draw deck
  let bottom = TAUNTS_BOTTOM + 1;
  if (right > matLeft) bottom = Math.min(bottom, table.height / 2 - 60);
  const missing = full.height - (bottom - top);
  // The logo has some empty space around it
  if (missing > 0 && missing <= 3) top -= missing;
  return { ...getTrayLayout(bottom - top), left, top };
}

/** Players who can be caught: the CATCH! button shows at their seat. */
export const getCatchableIds = (players: readonly Pick<Player, 'id' | 'hand' | 'hasDeclaredRival'>[]): string[] =>
  players.filter(({ hand, hasDeclaredRival }) => hand.length === 1 && !hasDeclaredRival).map(({ id }) => id);
