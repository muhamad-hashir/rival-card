// src/services/matchmakingService.ts - Quick Match: finds up to four players and fills the empty seats
//
// Everyone who searches is in one live channel. When four are there, or when somebody's search time is over, that
// player hosts a table: the host invites, the others answer, and the host sends the same dealt cards to everybody
// who answered. If two players host at the same time, the one with the smaller id goes on and the other one joins.
// Empty seats are played by bots, if QUICK_MATCH_BOT_FILL is on. Older app versions search in another channel, for two players.
import { supabase, multiplayerService } from './supabase';
import { compactGameStateForBroadcast, generateQuickMatchCode, stampOnlineMatchTimer, toLocalClock } from './multiplayerService';
import {
  QUICK_MATCH_BOT_FILL,
  QUICK_MATCH_PLAYERS,
  QUICK_MATCH_SEARCH_TIMEOUT_SECONDS,
  pickQuickMatchBots,
  toQuickMatchSeat,
} from '../constants/quickMatchBots';
import { adService } from './adService';
import { createGame } from '../gameEngine';
import type { GameState } from '../types';

export interface QueuedPlayer {
  id: string;
  name: string;
  avatarId: string;
}

export interface MatchFoundResult {
  initialState: GameState;
  myPlayerId: string;
  roomCode: string;
  /** Nobody else was searching: the match runs on this phone only. */
  isBotMatch: boolean;
  isRecoveryMatch: boolean;
}

export type MatchmakingStatus = 'idle' | 'searching' | 'matched';

export interface MatchmakingCallbacks {
  onStatusChange?: (status: MatchmakingStatus) => void;
  onTick?: (seconds: number) => void;
  /** Everyone who would sit at the table now, the player included. */
  onPlayersChange?: (players: QueuedPlayer[]) => void;
  onMatchFound?: (result: MatchFoundResult) => void;
  /** The time is over, nobody else is there, and bots are switched off. */
  onNobodyFound?: () => void;
  onError?: (errorMessage: string) => void;
}

export const MATCHMAKING_CHANNEL = 'matchmaking:4p';
/** How long the host waits for the answers to an invitation. */
const INVITE_WAIT_MS = 1_300;
/** How long a player who said yes waits for the cards. */
const START_WAIT_MS = 3_500;

type RoomConnection = Pick<typeof multiplayerService, 'createRoom' | 'joinRoom'>;
type Channel = ReturnType<typeof supabase.channel>;

/** The table this player invites others to. */
interface HostedTable {
  tableId: string;
  invited: QueuedPlayer[];
  accepted: Map<string, QueuedPlayer>;
}

/** The table of somebody else this player said yes to. */
interface JoinedTable {
  tableId: string;
  hostId: string;
}

function toQueuedPlayer(raw: any): QueuedPlayer | null {
  if (!raw || typeof raw.id !== 'string' || !raw.id) return null;
  return {
    id: raw.id,
    name: typeof raw.name === 'string' && raw.name ? raw.name : 'Rival',
    avatarId: typeof raw.avatarId === 'string' && raw.avatarId ? raw.avatarId : 'fox',
  };
}

function shuffle<T>(items: T[]): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export class MatchmakingService {
  private status: MatchmakingStatus = 'idle';
  private channel: Channel | null = null;
  private isConnected = false;
  private searchTimer: ReturnType<typeof setTimeout> | null = null;
  private tableTimer: ReturnType<typeof setTimeout> | null = null;
  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private elapsedSeconds = 0;
  private callbacks: MatchmakingCallbacks = {};
  private activePlayer: QueuedPlayer | null = null;
  /** Goes up with every search and cancel, so an answer that comes too late does nothing. */
  private searchEpoch = 0;
  private isTimeOver = false;
  /** Everyone else who searches, longest waiting first. */
  private queue: QueuedPlayer[] = [];
  private hosted: HostedTable | null = null;
  private joined: JoinedTable | null = null;
  private lastBotIds: string[] = [];

  constructor(
    private readonly rooms: RoomConnection = multiplayerService,
    private readonly isBotFillOn: boolean = QUICK_MATCH_BOT_FILL
  ) {}

  public getStatus(): MatchmakingStatus {
    return this.status;
  }

  public getElapsedSeconds(): number {
    return this.elapsedSeconds;
  }

  public getActivePlayer(): QueuedPlayer | null {
    return this.activePlayer;
  }

  public async startMatchmaking(
    player: QueuedPlayer,
    callbacks: MatchmakingCallbacks,
    timeoutSeconds: number = QUICK_MATCH_SEARCH_TIMEOUT_SECONDS
  ): Promise<void> {
    const epoch = ++this.searchEpoch;
    this.callbacks = {};
    await this.stopSearching();
    if (this.searchEpoch !== epoch) return;

    this.activePlayer = player;
    this.callbacks = callbacks;
    this.status = 'searching';
    this.elapsedSeconds = 0;
    this.isTimeOver = false;
    callbacks.onStatusChange?.('searching');
    callbacks.onTick?.(0);
    callbacks.onPlayersChange?.([player]);

    this.tickTimer = setInterval(() => {
      this.elapsedSeconds += 1;
      this.callbacks.onTick?.(this.elapsedSeconds);
    }, 1000);
    this.searchTimer = setTimeout(() => {
      this.isTimeOver = true;
      this.hostTable();
    }, Math.max(0.05, timeoutSeconds) * 1000);

    try {
      this.connect(player, epoch);
    } catch (err: any) {
      // Without a connection the search ends with bots
      console.warn('Matchmaking channel setup warning:', err?.message || err);
    }
  }

  public async cancelMatchmaking(): Promise<void> {
    this.searchEpoch += 1;
    const { callbacks } = this;
    this.callbacks = {};
    this.status = 'idle';
    this.activePlayer = null;
    this.elapsedSeconds = 0;
    await this.stopSearching();
    callbacks.onStatusChange?.('idle');
  }

  private isSearching(epoch: number = this.searchEpoch): boolean {
    return this.searchEpoch === epoch && this.status === 'searching' && this.activePlayer !== null;
  }

  // ===========================================================================
  // The channel of everyone who searches
  // ===========================================================================

  private connect(player: QueuedPlayer, epoch: number): void {
    const channel = supabase.channel(MATCHMAKING_CHANNEL, {
      config: { presence: { key: player.id }, broadcast: { self: false } },
    });
    this.channel = channel;

    const listen = (event: string, handler: (payload: any) => void) => {
      channel.on('broadcast', { event }, ({ payload }: any) => {
        if (this.isSearching(epoch) && payload) handler(payload);
      });
    };
    listen('table_invite', (payload) => this.handleInvite(payload));
    listen('table_accept', (payload) => this.handleAccept(payload));
    listen('table_leave', (payload) => this.handleLeave(payload));
    listen('table_cancel', (payload) => this.handleCancel(payload));
    listen('table_start', (payload) => void this.handleStart(payload, epoch));

    channel.on('presence', { event: 'sync' }, () => {
      if (this.isSearching(epoch)) this.updateQueue();
    });

    channel.subscribe((status) => {
      if (this.channel !== channel) return;
      this.isConnected = status === 'SUBSCRIBED';
      if (!this.isConnected) return;
      Promise.resolve(channel.track({ ...player, queuedAt: Date.now() })).catch(() => {});
    });
  }

  private send(event: string, payload: Record<string, unknown>): Promise<unknown> {
    if (!this.channel || !this.isConnected) return Promise.resolve();
    return Promise.resolve(this.channel.send({ type: 'broadcast', event, payload })).catch(() => {});
  }

  private updateQueue(): void {
    const me = this.activePlayer!;
    const waiting: Array<{ player: QueuedPlayer; queuedAt: number }> = [];
    for (const entries of Object.values(this.channel?.presenceState() ?? {}) as any[][]) {
      const player = toQueuedPlayer(entries?.[0]);
      if (player && player.id !== me.id) {
        waiting.push({ player, queuedAt: Number(entries[0].queuedAt) || 0 });
      }
    }
    waiting.sort((a, b) => a.queuedAt - b.queuedAt || (a.player.id < b.player.id ? -1 : 1));
    this.queue = waiting.map(({ player }) => player);
    this.callbacks.onPlayersChange?.([me, ...this.queue.slice(0, QUICK_MATCH_PLAYERS - 1)]);

    // A full table does not have to wait. Only one of them invites.
    const isTableFull = this.queue.length >= QUICK_MATCH_PLAYERS - 1;
    if (isTableFull && this.queue.every(({ id }) => me.id < id)) this.hostTable();
  }

  // ===========================================================================
  // Hosting a table
  // ===========================================================================

  private hostTable(): void {
    if (!this.isSearching() || this.hosted || this.joined) return;
    const invited = this.isConnected ? this.queue.slice(0, QUICK_MATCH_PLAYERS - 1) : [];
    if (invited.length === 0) {
      if (this.isTimeOver) void this.endSearchAlone();
      return;
    }
    const me = this.activePlayer!;
    this.hosted = { tableId: `${me.id}_${Date.now()}`, invited, accepted: new Map() };
    void this.send('table_invite', {
      tableId: this.hosted.tableId,
      hostId: me.id,
      invitedIds: invited.map(({ id }) => id),
    });
    this.startTableTimer(() => void this.closeTable(), INVITE_WAIT_MS);
  }

  private handleAccept(payload: any): void {
    const table = this.hosted;
    const player = toQueuedPlayer(payload.player);
    if (!table || payload.tableId !== table.tableId || !player) return;
    if (!table.invited.some(({ id }) => id === player.id)) return;
    table.accepted.set(player.id, player);
    if (table.accepted.size === table.invited.length) void this.closeTable();
  }

  private handleLeave(payload: any): void {
    if (this.hosted?.tableId === payload.tableId) this.hosted?.accepted.delete(payload.playerId);
  }

  /** Everyone has answered, or the time for it is over. */
  private async closeTable(): Promise<void> {
    const table = this.hosted;
    if (!this.isSearching() || !table) return;
    this.stopTableTimer();
    this.hosted = null;
    if (table.accepted.size === 0) {
      if (this.isTimeOver) await this.endSearchAlone();
      return;
    }

    const epoch = this.searchEpoch;
    const me = this.activePlayer!;
    const { onStatusChange, onMatchFound } = this.callbacks;
    this.status = 'matched';
    onStatusChange?.('matched');

    const humans = [me, ...table.accepted.values()];
    const bots = this.pickBots(QUICK_MATCH_PLAYERS - humans.length, humans);
    const roomCode = generateQuickMatchCode();
    const dealt = createGame(
      shuffle([
        ...humans.map((human) => ({ ...human, isBot: false, countsTowardCareerStats: true })),
        ...bots.map((bot) => toQuickMatchSeat(bot)),
      ]),
      'multiplayer',
      { allowStacking: true }
    );
    // The bots of an online table are played by the phone of the host, see GameScreen
    dealt.players = dealt.players.map((seat) => (seat.isBot ? { ...seat, isBotControlled: true } : seat));
    const initialState = stampOnlineMatchTimer(dealt);

    await this.send('table_start', {
      tableId: table.tableId,
      roomCode,
      sentAt: Date.now(),
      initialState: compactGameStateForBroadcast(initialState),
    });
    await this.stopSearching();
    await this.rooms.createRoom(me, roomCode).catch(() => {});
    if (this.searchEpoch !== epoch) return;
    onMatchFound?.({ initialState, myPlayerId: me.id, roomCode, isBotMatch: false, isRecoveryMatch: false });
  }

  // ===========================================================================
  // Joining the table of somebody else
  // ===========================================================================

  private handleInvite(payload: any): void {
    const me = this.activePlayer!;
    const { tableId, hostId, invitedIds } = payload;
    if (typeof tableId !== 'string' || typeof hostId !== 'string') return;
    if (!Array.isArray(invitedIds) || !invitedIds.includes(me.id)) return;

    // Two hosts at the same time: the smaller id goes on
    const currentHostId = this.joined?.hostId ?? (this.hosted ? me.id : null);
    if (currentHostId !== null && currentHostId < hostId) return;
    if (this.hosted) void this.send('table_cancel', { tableId: this.hosted.tableId });
    if (this.joined) void this.send('table_leave', { tableId: this.joined.tableId, playerId: me.id });
    this.hosted = null;
    this.joined = { tableId, hostId };
    void this.send('table_accept', { tableId, player: me });
    this.startTableTimer(() => this.leaveTable(), START_WAIT_MS);
  }

  private handleCancel(payload: any): void {
    if (this.joined?.tableId === payload.tableId) this.leaveTable();
  }

  /** The table did not come about: search on, or host one if the time is over. */
  private leaveTable(): void {
    this.stopTableTimer();
    this.joined = null;
    if (this.isTimeOver) this.hostTable();
  }

  private async handleStart(payload: any, epoch: number): Promise<void> {
    const me = this.activePlayer!;
    const { tableId, roomCode, initialState, sentAt } = payload;
    if (!this.joined || this.joined.tableId !== tableId || typeof roomCode !== 'string') return;
    if (!initialState?.players?.some((seat: any) => seat?.id === me.id)) {
      this.leaveTable();
      return;
    }
    const { hostId } = this.joined;
    const { onStatusChange, onMatchFound } = this.callbacks;
    this.status = 'matched';
    onStatusChange?.('matched');
    await this.stopSearching();
    await this.rooms.joinRoom(roomCode, me, { isMatchRunning: true, hostId }).catch(() => {});
    if (this.searchEpoch !== epoch) return;
    onMatchFound?.({
      initialState: toLocalClock(initialState as GameState, sentAt),
      myPlayerId: me.id,
      roomCode,
      isBotMatch: false,
      isRecoveryMatch: false,
    });
  }

  // ===========================================================================
  // Bots
  // ===========================================================================

  private pickBots(count: number, humans: QueuedPlayer[]) {
    if (!this.isBotFillOn) return [];
    const bots = pickQuickMatchBots(count, {
      excludeIds: this.lastBotIds,
      excludeNames: humans.map(({ name }) => name),
    });
    this.lastBotIds = bots.map(({ id }) => id);
    return bots;
  }

  private async endSearchAlone(): Promise<void> {
    if (this.isBotFillOn) return this.startBotMatch();
    const { onNobodyFound } = this.callbacks;
    await this.cancelMatchmaking();
    onNobodyFound?.();
  }

  /** Nobody else is searching. After two lost matches in a row the bots play gently. */
  private async startBotMatch(): Promise<void> {
    const epoch = this.searchEpoch;
    const me = this.activePlayer!;
    const { onStatusChange, onMatchFound } = this.callbacks;
    this.status = 'matched';
    onStatusChange?.('matched');
    void this.stopSearching();

    const isRecoveryMatch = await adService.shouldTriggerRecoveryBotMatch().catch(() => false);
    if (this.searchEpoch !== epoch) return;
    const initialState = createGame(
      [
        { ...me, isBot: false },
        ...this.pickBots(QUICK_MATCH_PLAYERS - 1, [me]).map((bot) => toQuickMatchSeat(bot, isRecoveryMatch)),
      ],
      'vs_bot',
      { allowStacking: true }
    );
    if (isRecoveryMatch) initialState.isRecoveryMatch = true;
    onMatchFound?.({ initialState, myPlayerId: me.id, roomCode: 'BOT_MATCH', isBotMatch: true, isRecoveryMatch });
  }

  // ===========================================================================
  // Clean-up
  // ===========================================================================

  private startTableTimer(onEnd: () => void, ms: number): void {
    this.stopTableTimer();
    this.tableTimer = setTimeout(onEnd, ms);
  }

  private stopTableTimer(): void {
    if (this.tableTimer) clearTimeout(this.tableTimer);
    this.tableTimer = null;
  }

  private async stopSearching(): Promise<void> {
    if (this.searchTimer) clearTimeout(this.searchTimer);
    if (this.tickTimer) clearInterval(this.tickTimer);
    this.searchTimer = null;
    this.tickTimer = null;
    this.stopTableTimer();
    this.queue = [];
    this.hosted = null;
    this.joined = null;
    this.isConnected = false;

    const { channel } = this;
    this.channel = null;
    if (!channel) return;
    // A slow connection must not hold up the match
    await Promise.race([
      Promise.allSettled([
        Promise.resolve().then(() => channel.untrack()),
        Promise.resolve().then(() => supabase.removeChannel(channel)),
      ]),
      new Promise<void>((resolve) => setTimeout(resolve, 400)),
    ]);
  }
}

export const matchmakingService = new MatchmakingService();
