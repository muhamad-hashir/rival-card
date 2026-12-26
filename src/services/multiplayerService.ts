// src/services/multiplayerService.ts - Online Multiplayer Realtime Service with Session Persistence & Auto-Reconnection
import { RealtimeChannel } from '@supabase/supabase-js';
import { supabase, safeStorage } from './supabase';
import {
  MATCH_DURATION_MS,
  MATCH_DURATION_SECONDS,
  computeMatchDealDurationMs,
} from '../gameEngine';
import type { GameState, Player } from '../types';
import { reclaimHumanControl } from '../utils/onlineDisconnectEngine';
import type { ThrowMessage } from '../utils/throwables';

/**
 * Ensures an online match carries an aligned `matchStartedAt` timestamp (after dealing)
 * so host and guests share the exact same 3-minute countdown clock.
 */
export function stampOnlineMatchTimer(state: GameState, nowMs: number = Date.now()): GameState {
  if (state.matchStartedAt && Number.isFinite(state.matchStartedAt)) {
    return {
      ...state,
      matchDurationSeconds: state.matchDurationSeconds ?? MATCH_DURATION_SECONDS,
      matchTimeRemainingMs: state.matchTimeRemainingMs ?? MATCH_DURATION_MS,
    };
  }
  const dealDuration = computeMatchDealDurationMs(state.players.length);
  return {
    ...state,
    matchDurationSeconds: MATCH_DURATION_SECONDS,
    matchStartedAt: nowMs + dealDuration,
    matchTimeRemainingMs: MATCH_DURATION_MS,
  };
}

export const ACTIVE_MATCH_STORAGE_KEY = '@rivalcard:active_online_match';
export const MIN_ROOM_PLAYERS = 2;
export const MAX_ROOM_PLAYERS = 4;
export const STALE_ROOM_MAX_AGE_MS = 2 * 60 * 60 * 1000; // 2 hours
export const STALE_ROOM_CLEANUP_COOLDOWN_MS = 30 * 60 * 1000; // 30 minutes
const MAX_BROADCAST_LOGS = 3;
const DEFENSE_BANNER_TTL_MS = 10_000;

let lastStaleRoomSweepAt = 0;

export function resetStaleRoomCleanupCooldown(): void {
  lastStaleRoomSweepAt = 0;
}

/**
 * Compacts a GameState snapshot prior to Supabase Realtime broadcast:
 * - Caps `logs` to the 3 most recent entries and drops nested `card` objects to avoid O(turns^2) egress bloat.
 * - Clears inactive transient fields (`drawnCard`, `pendingWildCard`, expired defense banners, non-gameover standings).
 * - Preserves deck, discardPile, player hands, timers, defense, and series state losslessly.
 */
export function compactGameStateForBroadcast(
  state: GameState,
  nowMs: number = Date.now()
): GameState {
  const compactLogs = Array.isArray(state.logs)
    ? state.logs.slice(-MAX_BROADCAST_LOGS).map(({ card: _card, ...entry }) => entry)
    : [];

  const compactPrivacyMask = state.privacyMask?.isActive
    ? state.privacyMask
    : {
        isActive: false,
        targetPlayerId: '',
        targetPlayerName: '',
        promptText: '',
      };

  const activeDefenseBanner =
    state.lastDefenseBanner && nowMs - state.lastDefenseBanner.timestamp < DEFENSE_BANNER_TTL_MS
      ? state.lastDefenseBanner
      : undefined;

  return {
    ...state,
    logs: compactLogs,
    drawnCard: state.hasDrawnThisTurn ? state.drawnCard : null,
    pendingWildCard: state.pendingColorChoice ? state.pendingWildCard : null,
    privacyMask: compactPrivacyMask,
    lastDefenseBanner: activeDefenseBanner,
    timeoutStandings: state.isGameOver ? state.timeoutStandings : undefined,
  };
}

/** Clocks of two phones this close together are treated as the same. */
const CLOCK_TOLERANCE_MS = 2_000;

/**
 * Times in a message are from the clock of the phone that sent it. If that clock is clearly different, a match would
 * end too early or a Shield could not be used. `knownStart` is when this match started on this phone.
 */
export function toLocalClock(
  state: GameState,
  sentAt: unknown,
  knownStart: number | null = null,
  nowMs: number = Date.now()
): GameState {
  if (typeof sentAt !== 'number' || !Number.isFinite(sentAt)) return state;
  const difference = nowMs - sentAt;
  if (Math.abs(difference) < CLOCK_TOLERANCE_MS) return state;
  let { matchStartedAt } = state;
  if (matchStartedAt) {
    matchStartedAt += difference;
    // Always the same start, otherwise it would move a little with every message
    if (knownStart !== null && Math.abs(matchStartedAt - knownStart) < 5_000) matchStartedAt = knownStart;
  }
  return {
    ...state,
    matchStartedAt,
    ...(state.pendingDefense
      ? { pendingDefense: { ...state.pendingDefense, expiresAt: state.pendingDefense.expiresAt + difference } }
      : {}),
  };
}

async function runWithRoomTimeout<T>(promise: PromiseLike<T>, timeoutMs: number = 1500): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.resolve(promise),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), timeoutMs);
      }),
    ]);
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Deletes a room row from Supabase `rooms` table cleanly (used when finished or empty).
 * Safe no-op when offline or when `rooms` table is absent.
 */
export async function deleteRoomRecord(roomCode: string): Promise<void> {
  const cleanCode = roomCode?.trim();
  // A Quick Match never has a row
  if (!cleanCode || isQuickMatchCode(cleanCode)) return;
  await runWithRoomTimeout(supabase.from('rooms').delete().eq('code', cleanCode));
}

/**
 * Marks/removes a completed room immediately so finished matches never bloat database storage.
 */
export async function markRoomFinished(roomCode: string): Promise<void> {
  await deleteRoomRecord(roomCode);
}

/**
 * Sweeps finished, empty, or abandoned (> 2 hours old) rooms from Supabase `rooms`.
 * Throttled by STALE_ROOM_CLEANUP_COOLDOWN_MS unless `force = true`.
 */
export async function cleanupStaleRooms(
  maxAgeMs: number = STALE_ROOM_MAX_AGE_MS,
  force: boolean = false
): Promise<boolean> {
  const now = Date.now();
  if (!force && lastStaleRoomSweepAt > 0 && now - lastStaleRoomSweepAt < STALE_ROOM_CLEANUP_COOLDOWN_MS) {
    return false;
  }
  lastStaleRoomSweepAt = now;
  const cutoffIso = new Date(now - maxAgeMs).toISOString();

  await runWithRoomTimeout(
    supabase
      .from('rooms')
      .delete()
      .or(`status.eq.finished,player_count.lte.0,created_at.lt.${cutoffIso}`)
  );
  return true;
}

/**
 * Pure helper to add or update a player in a private room while enforcing MAX_ROOM_PLAYERS.
 */
export function addPlayerToRoom(
  players: RoomPlayer[],
  incomingPlayer: RoomPlayer,
  maxPlayers: number = MAX_ROOM_PLAYERS
): { players: RoomPlayer[]; accepted: boolean } {
  const existingIndex = players.findIndex((p) => p.id === incomingPlayer.id);
  if (existingIndex !== -1) {
    const updated = [...players];
    updated[existingIndex] = incomingPlayer;
    return { players: updated, accepted: true };
  }

  if (players.length >= maxPlayers) {
    return { players, accepted: false };
  }

  return { players: [...players, incomingPlayer], accepted: true };
}

/**
 * Strictly resolve the local client's perspective player in an online match by authenticated user ID.
 * Never derives the local hand from `currentTurnIndex` so opponents' turns never swap the local tray.
 */
export function resolveOnlinePerspectivePlayer(
  players: readonly Player[],
  localUserId: string | null | undefined
): Player {
  if (localUserId) {
    const matched = players.find((p) => p.id === localUserId);
    if (matched) return matched;
  }
  return players.find((p) => !p.isBot) || players[0];
}

/**
 * Checks whether the current active turn in an online match belongs strictly to the authenticated local user.
 */
export function isOnlineLocalPlayerTurn(
  state: Pick<GameState, 'players' | 'currentTurnIndex' | 'gameMode'>,
  localUserId: string | null | undefined
): boolean {
  if (state.gameMode !== 'multiplayer' || !localUserId) return false;
  const activePlayer = state.players[state.currentTurnIndex];
  return Boolean(activePlayer && activePlayer.id === localUserId && !activePlayer.isBot);
}

export interface ActiveMatchSession {
  roomId: string;
  playerId: string;
  seatIndex?: number;
  timestamp: number;
}

/**
 * Cache current active match session in persistent storage.
 */
export async function saveActiveMatchSession(
  roomId: string,
  playerId: string,
  seatIndex?: number
): Promise<void> {
  const session: ActiveMatchSession = {
    roomId,
    playerId,
    ...(typeof seatIndex === 'number' ? { seatIndex } : {}),
    timestamp: Date.now(),
  };
  await safeStorage.setItem(ACTIVE_MATCH_STORAGE_KEY, JSON.stringify(session));
}

/**
 * Read cached active match session from persistent storage.
 */
export async function getActiveMatchSession(): Promise<ActiveMatchSession | null> {
  const raw = await safeStorage.getItem(ACTIVE_MATCH_STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.roomId === 'string' && typeof parsed.playerId === 'string') {
      return parsed as ActiveMatchSession;
    }
  } catch {
    // ignore
  }
  return null;
}

/**
 * Clear cached active match session from persistent storage.
 */
export async function clearActiveMatchSession(): Promise<void> {
  await safeStorage.removeItem(ACTIVE_MATCH_STORAGE_KEY);
}

export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'error';

export interface RoomPlayer {
  id: string;
  name: string;
  isHost: boolean;
  joinedAt: number;
  avatarId?: string;
}

export interface TauntMessage {
  id: string;
  emoji: string;
  senderId: string;
  senderName: string;
  senderAvatarId?: string;
  timestamp: number;
}

export interface RivalCalloutEvent {
  playerId: string;
  playerName: string;
  timestamp: number;
}

export interface MultiplayerCallbacks {
  onConnectionChange?: (status: ConnectionStatus) => void;
  onRoomPlayersUpdate?: (players: RoomPlayer[]) => void;
  onGameStarted?: (initialState: GameState) => void;
  onGameStateUpdate?: (state: GameState, senderId: string, actionDescription: string) => void;
  onTauntReceived?: (taunt: TauntMessage) => void;
  onRivalCalled?: (event: RivalCalloutEvent) => void;
  onSeriesNextMatch?: (nextState: GameState, isNewSeries: boolean) => void;
  onPlayerLeft?: (playerId: string, playerName: string) => void;
  onPeerDisconnected?: (playerId: string) => void;
  onPeerReconnected?: (playerId: string) => void;
  onControlReclaimed?: (playerId: string) => void;
  onError?: (errorMessage: string) => void;
  onReconnecting?: (attempt: number) => void;
  onReconnected?: () => void;
  onStateSnapshotRequested?: (requesterId: string) => void;
  onStateSnapshotReceived?: (state: GameState) => void;
}

/** What only a running match listens to. */
const MATCH_CALLBACKS = [
  'onGameStateUpdate',
  'onTauntReceived',
  'onRivalCalled',
  'onSeriesNextMatch',
  'onPlayerLeft',
  'onPeerDisconnected',
  'onPeerReconnected',
  'onControlReclaimed',
  'onReconnecting',
  'onReconnected',
  'onStateSnapshotRequested',
  'onStateSnapshotReceived',
] as const satisfies ReadonlyArray<keyof MultiplayerCallbacks>;

/** A host answers a new guest at once. Asked this often while nobody else is there, there is no such room. */
const JOIN_TRIES = 3;
const JOIN_RETRY_MS = 2_000;

/**
 * Generate a random 4-digit room code between 1000 and 9999.
 */
export function generateRoomCode(): string {
  return Math.floor(1000 + Math.random() * 9000).toString();
}

const QUICK_MATCH_CODE_LENGTH = 24;
const QUICK_MATCH_CODE = new RegExp(`^qm[a-z0-9]{${QUICK_MATCH_CODE_LENGTH}}$`);

/** Nobody types the code of a Quick Match, so it is long enough that two matches never get the same one. */
export function generateQuickMatchCode(): string {
  let code = 'qm';
  for (let i = 0; i < QUICK_MATCH_CODE_LENGTH; i++) code += Math.floor(Math.random() * 36).toString(36);
  return code;
}

export function isQuickMatchCode(code: string): boolean {
  return QUICK_MATCH_CODE.test(code);
}

/** The server confirms every message. Without a receipt after this time, this phone is cut off. */
const RECEIPT_WAIT_MS = 4_000;
/** How long a phone that was cut off waits for the table of the others. */
const ANSWER_WAIT_MS = 3_000;
/** A move sent just before a player came back still says that the player is away. For this long, that is ignored. */
const SEAT_KEEP_MS = 3_000;
/** Leaving and reconnecting do not wait longer than this for a dead connection. */
const CLOSE_WAIT_MS = 800;

function waitAtMostMs(promise: PromiseLike<unknown>, ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    const end = () => {
      clearTimeout(timer);
      resolve();
    };
    Promise.resolve(promise).then(end, end);
  });
}

/**
 * Service managing Supabase Realtime channel subscriptions, room lobbies,
 * turns, card synchronization, auto-reconnection, and live quick taunts.
 */
export class MultiplayerService {
  private channel: RealtimeChannel | null = null;
  private currentRoomCode: string | null = null;
  private myPlayer: RoomPlayer | null = null;
  private roomPlayers: RoomPlayer[] = [];
  private callbacks: MultiplayerCallbacks = {};
  private connectionStatus: ConnectionStatus = 'disconnected';

  // Auto-Reconnection & Backoff State
  private isReconnecting: boolean = false;
  private reconnectAttempts: number = 0;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private isExplicitlyLeaving: boolean = false;
  private onlinePresenceIds: Set<string> = new Set();
  private throwListeners: Set<(payload: unknown) => void> = new Set();

  // Every move has a number, and every phone keeps the highest one. If two players act at the same moment, both
  // moves have the same number and the larger player id counts, so all phones show the same table.
  private revision: number = 0;
  private revisionAuthor: string = '';
  private latestState: GameState | null = null;
  private matchStart: number | null = null;
  /** A move made without connection. It is sent when the connection is back. */
  private unsentMove: Record<string, unknown> | null = null;
  private isSnapshotWanted: boolean = false;
  private joinTimer: ReturnType<typeof setTimeout> | null = null;

  // A phone without internet does not notice it at once, and could play on alone. So it counts which moves have
  // reached the others. When it is back, it asks for their table first: what they did counts, not what it did alone.
  private confirmedRevision: number = 0;
  private matchCount: number = 0;
  private isSyncing: boolean = false;
  private syncTimer: ReturnType<typeof setTimeout> | null = null;
  private hostId: string | null = null;
  private receiptWaitMs = RECEIPT_WAIT_MS;
  private answerWaitMs = ANSWER_WAIT_MS;
  private seatKeepMs = SEAT_KEEP_MS;
  private keepsSeatUntil = 0;

  public getOnlinePresenceIds(): string[] {
    return Array.from(this.onlinePresenceIds);
  }

  /**
   * Checks Supabase `rooms` to confirm whether an active session's room is still playing.
   * Fail-open for Realtime-only private rooms where a row might not exist, fail-closed on explicit `'finished'`.
   */
  public async isRoomStillPlaying(
    roomCode: string
  ): Promise<{ isPlaying: boolean; reason?: 'finished' | 'missing' | 'unknown' }> {
    const cleanCode = roomCode?.trim();
    if (!cleanCode) return { isPlaying: false, reason: 'missing' };
    if (isQuickMatchCode(cleanCode)) return { isPlaying: true, reason: 'unknown' };

    const res: any = await runWithRoomTimeout(
      supabase
        .from('rooms')
        .select('code, status, players')
        .eq('code', cleanCode)
        .maybeSingle(),
      1200
    );

    if (!res || res.error) {
      return { isPlaying: true, reason: 'unknown' };
    }
    if (!res.data) {
      return { isPlaying: true, reason: 'unknown' };
    }
    if (res.data.status === 'finished') {
      return { isPlaying: false, reason: 'finished' };
    }
    return { isPlaying: true };
  }

  public getRoomCode(): string | null {
    return this.currentRoomCode;
  }

  public getMyPlayer(): RoomPlayer | null {
    return this.myPlayer;
  }

  public getRoomPlayers(): RoomPlayer[] {
    return [...this.roomPlayers];
  }

  public getConnectionStatus(): ConnectionStatus {
    return this.connectionStatus;
  }

  public getIsReconnecting(): boolean {
    return this.isReconnecting;
  }

  public getReconnectAttempts(): number {
    return this.reconnectAttempts;
  }

  public setCallbacks(callbacks: MultiplayerCallbacks): void {
    this.callbacks = { ...this.callbacks, ...callbacks };
  }

  /** The match screen has closed: nothing may reach it any more. */
  public clearMatchCallbacks(): void {
    for (const name of MATCH_CALLBACKS) delete this.callbacks[name];
  }

  // Moves in the right order

  private isNewer(revision: number, author: string): boolean {
    return revision > this.revision || (revision === this.revision && author > this.revisionAuthor);
  }

  /** Remembers a table from another phone and returns it with the times of this phone. */
  private takeState(state: GameState, payload: any): GameState {
    const localState = this.keepSeat(toLocalClock(state, payload?.sentAt, this.matchStart));
    if (typeof payload?.revision === 'number') {
      this.revision = payload.revision;
      this.revisionAuthor = String(payload.revisionAuthor ?? payload.senderId ?? '');
    }
    this.confirmedRevision = this.revision;
    this.latestState = localState;
    this.matchStart = localState.matchStartedAt ?? null;
    return localState;
  }

  /** This player is back, but the sender did not know it yet: tells everybody again. */
  private keepSeat(state: GameState): GameState {
    const id = this.myPlayer?.id;
    if (!id || Date.now() >= this.keepsSeatUntil || state.isGameOver) return state;
    if (!state.players.some((p) => p.id === id && p.isBotControlled)) return state;
    void this.sendReclaim(id);
    return reclaimHumanControl(state, id);
  }

  /** The same for a table this phone made. Returns what goes along with it. */
  private stampState(state: GameState): Record<string, unknown> {
    this.revision += 1;
    this.revisionAuthor = this.myPlayer?.id || '';
    this.latestState = state;
    this.matchStart = state.matchStartedAt ?? null;
    return { revision: this.revision, revisionAuthor: this.revisionAuthor, sentAt: Date.now() };
  }

  /** True when this phone was cut off and the others have played on: then their table replaces ours. */
  private hasMissed(revision: unknown): boolean {
    return this.isSyncing && typeof revision === 'number' && revision > this.confirmedRevision;
  }

  /** The last move of this phone has not reached the others yet. Until then it plays for nobody else. */
  public hasUnconfirmedMove(): boolean {
    return this.revision > this.confirmedRevision;
  }

  /** The player whose phone plays the bots, if known. */
  public getHostId(): string | null {
    return this.hostId;
  }

  private async sendMove(payload: Record<string, unknown>): Promise<void> {
    const { channel, matchCount } = this;
    if (!channel) return;
    const isSent = await this.sendWithReceipt('game_state_action', payload);
    if (isSent && this.channel === channel && this.matchCount === matchCount) {
      this.confirmedRevision = Math.max(this.confirmedRevision, Number(payload.revision) || 0);
    }
  }

  /** False: the message did not get through, and this phone connects again. */
  private async sendWithReceipt(event: string, payload: Record<string, unknown>): Promise<boolean> {
    const { channel } = this;
    if (!channel) return false;
    let result: unknown;
    try {
      result = await channel.send({ type: 'broadcast', event, payload }, { timeout: this.receiptWaitMs });
    } catch (err: any) {
      console.warn(`Failed to send ${event}:`, err?.message || err);
      result = 'error';
    }
    if (result !== 'timed out' && result !== 'error') return true;
    if (this.channel === channel) this.handleCutOff();
    return false;
  }

  private handleCutOff(): void {
    if (!this.currentRoomCode || this.isExplicitlyLeaving || this.reconnectTimer) return;
    this.isReconnecting = true;
    this.callbacks.onReconnecting?.(this.reconnectAttempts + 1);
    void this.reconnect();
  }

  // Back in the match

  private stopSync(): void {
    if (this.syncTimer) clearTimeout(this.syncTimer);
    this.syncTimer = null;
    this.isSyncing = false;
  }

  private isAlone(): boolean {
    const present = this.channel?.presenceState?.() ?? {};
    return !Object.keys(present).some((id) => id && id !== this.myPlayer?.id);
  }

  /** Asks the others for their table. The match waits for it on this phone. */
  private startSync(wasConnected: boolean = false): void {
    this.stopSync();
    this.isSyncing = true;
    this.syncTimer = setTimeout(() => {
      // Nobody there after a lost connection: alone this phone would only win against empty seats
      if (!wasConnected && this.isAlone()) this.startSync();
      else this.finishSync();
    }, this.answerWaitMs);
    void this.requestStateSnapshot();
  }

  private finishSync(): void {
    if (!this.isSyncing) return;
    this.stopSync();
    this.isReconnecting = false;
    if (this.hasUnconfirmedMove()) this.sendLatestMove();
    this.callbacks.onReconnected?.();
  }

  /** The others have not played on, so the last move of this phone still counts. */
  private sendLatestMove(): void {
    if (!this.latestState) return;
    void this.sendMove({
      state: compactGameStateForBroadcast(this.latestState),
      senderId: this.revisionAuthor,
      actionDescription: 'Move sent again',
      revision: this.revision,
      revisionAuthor: this.revisionAuthor,
      sentAt: Date.now(),
    });
  }

  /**
   * The app is in front again. Moves may be missing, so the match waits until the others have answered.
   * False: there is no room to go back to.
   */
  public resume(): boolean {
    if (!this.currentRoomCode || !this.myPlayer) return false;
    if (this.isReconnecting) return true;
    this.isReconnecting = true;
    if (this.channel && this.connectionStatus === 'connected') this.startSync(true);
    else void this.reconnect();
    return true;
  }

  private resetMatch(): void {
    this.stopSync();
    // A match can start while this phone still asks for the table, for example just after the host was in another
    // app to share the code. Nothing would end the reconnecting then, and no move would ever be sent.
    this.isReconnecting = false;
    this.matchCount += 1;
    this.confirmedRevision = 0;
    this.keepsSeatUntil = 0;
    this.revision = 0;
    this.revisionAuthor = '';
    this.latestState = null;
    this.matchStart = null;
    this.unsentMove = null;
    this.isSnapshotWanted = false;
    this.stopJoinTimer();
  }

  // Joining a room

  private stopJoinTimer(): void {
    if (this.joinTimer) clearTimeout(this.joinTimer);
    this.joinTimer = null;
  }

  /** Tells the host we are here, until the host answers with the list of players. */
  private announceArrival(triesLeft: number = JOIN_TRIES): void {
    this.stopJoinTimer();
    if (!this.channel || !this.myPlayer || this.connectionStatus !== 'connected') return;
    if (triesLeft === 0) {
      void this.leaveRoom().then(() =>
        this.callbacks.onError?.('Room not found. Check the code, and ask your friend to keep the room open.')
      );
      return;
    }
    Promise.resolve(
      this.channel.send({ type: 'broadcast', event: 'player_joined', payload: { player: this.myPlayer } })
    ).catch(() => {});
    this.joinTimer = setTimeout(() => {
      // Somebody is there: the host may just be in another app, sharing the code
      const isAlone = ![...this.onlinePresenceIds].some((id) => id !== this.myPlayer?.id);
      this.announceArrival(isAlone ? triesLeft - 1 : JOIN_TRIES);
    }, JOIN_RETRY_MS);
  }

  /** Host only: a guest whose app was closed, and who did not come back, gives the seat free. */
  public removeAbsentPlayer(playerId: string): void {
    if (!this.myPlayer?.isHost || playerId === this.myPlayer.id || this.onlinePresenceIds.has(playerId)) return;
    if (!this.roomPlayers.some((p) => p.id === playerId)) return;
    this.roomPlayers = this.roomPlayers.filter((p) => p.id !== playerId);
    this.callbacks.onRoomPlayersUpdate?.(this.roomPlayers);
    this.broadcastRoomPlayers().catch(() => {});
  }

  private setStatus(status: ConnectionStatus): void {
    this.connectionStatus = status;
    this.callbacks.onConnectionChange?.(status);
  }

  /**
   * Host a new multiplayer room with a 4-digit room code.
   */
  public async createRoom(
    playerInfo: { id: string; name: string; avatarId?: string },
    preferredCode?: string
  ): Promise<string> {
    await this.leaveRoom();

    const code = preferredCode || generateRoomCode();
    this.currentRoomCode = code;
    this.hostId = playerInfo.id;
    this.myPlayer = {
      id: playerInfo.id,
      name: playerInfo.name,
      isHost: true,
      joinedAt: Date.now(),
      avatarId: playerInfo.avatarId,
    };
    this.roomPlayers = [this.myPlayer];
    this.isExplicitlyLeaving = false;

    // Cache active session
    await saveActiveMatchSession(code, playerInfo.id, 0);

    // Opportunistic throttled sweep of stale/finished rooms (>2h old) without blocking lobby start
    cleanupStaleRooms().catch(() => {});

    this.setStatus('connecting');
    this.setupChannel(code, true);

    return code;
  }

  /**
   * Join an existing multiplayer room using its 4-digit room code.
   */
  public async joinRoom(
    roomCode: string,
    playerInfo: { id: string; name: string; avatarId?: string },
    { isMatchRunning = false, hostId = null }: { isMatchRunning?: boolean; hostId?: string | null } = {}
  ): Promise<boolean> {
    await this.leaveRoom();

    const cleanCode = roomCode.trim();
    if (!/^\d{4}$/.test(cleanCode) && !isQuickMatchCode(cleanCode)) {
      this.callbacks.onError?.('Room code must be a 4-digit number.');
      return false;
    }

    this.currentRoomCode = cleanCode;
    this.hostId = hostId;
    this.myPlayer = {
      id: playerInfo.id,
      name: playerInfo.name,
      isHost: false,
      joinedAt: Date.now(),
      avatarId: playerInfo.avatarId,
    };
    this.roomPlayers = [this.myPlayer];
    this.isExplicitlyLeaving = false;

    // Cache active session
    await saveActiveMatchSession(cleanCode, playerInfo.id);
    // No waiting for the host in a running match, but moves may have been made before we were connected
    this.isSnapshotWanted = isMatchRunning;

    this.setStatus('connecting');
    this.setupChannel(cleanCode, false);

    return true;
  }

  /**
   * Sets up Supabase Realtime channel listeners and subscriptions.
   */
  private setupChannel(roomCode: string, isHost: boolean): void {
    const channelName = `rival_room_${roomCode}`;
    const isMatchRunning = this.isSnapshotWanted || this.latestState !== null;

    const channel = supabase.channel(channelName, {
      config: {
        presence: { key: this.myPlayer?.id || `anon_${Date.now()}` },
        broadcast: { self: false, ack: true },
      },
    });
    this.channel = channel;

    // 1. New Player Joined Lobby
    this.channel.on('broadcast', { event: 'player_joined' }, ({ payload }) => {
      const incomingPlayer = payload?.player as RoomPlayer;
      if (!incomingPlayer) return;

      const { players: nextPlayers, accepted } = addPlayerToRoom(
        this.roomPlayers,
        incomingPlayer,
        MAX_ROOM_PLAYERS
      );

      if (!accepted) {
        if (this.myPlayer?.isHost && this.channel) {
          this.channel
            .send({
              type: 'broadcast',
              event: 'room_full',
              payload: {
                targetId: incomingPlayer.id,
                message: `Room is full (maximum ${MAX_ROOM_PLAYERS} players).`,
              },
            })
            .catch(() => {});
          this.broadcastRoomPlayers();
        }
        return;
      }

      if (nextPlayers !== this.roomPlayers) {
        this.roomPlayers = nextPlayers;
        this.callbacks.onRoomPlayersUpdate?.(this.roomPlayers);
      }

      // If host, broadcast authoritative list
      if (this.myPlayer?.isHost) {
        this.broadcastRoomPlayers();
      }
    });

    // 1b. Room Capacity Rejection
    this.channel.on('broadcast', { event: 'room_full' }, async ({ payload }) => {
      const targetId = payload?.targetId as string | undefined;
      if (targetId && this.myPlayer?.id && targetId !== this.myPlayer.id) {
        return;
      }
      const message =
        (payload?.message as string | undefined) ||
        `Room is full (maximum ${MAX_ROOM_PLAYERS} players).`;
      await this.leaveRoom();
      this.callbacks.onError?.(message);
    });

    // 2. Authoritative Room Players List (from Host)
    this.channel.on('broadcast', { event: 'room_players_sync' }, ({ payload }) => {
      const players = payload?.players as RoomPlayer[];
      if (Array.isArray(players)) {
        this.stopJoinTimer();
        this.roomPlayers = players.slice(0, MAX_ROOM_PLAYERS);
        this.hostId = players.find((p) => p?.isHost)?.id ?? this.hostId;
        this.callbacks.onRoomPlayersUpdate?.(this.roomPlayers);
      }
    });

    // 3. Game Started by Host
    this.channel.on('broadcast', { event: 'game_start' }, ({ payload }) => {
      const initialState = payload?.initialState as GameState;
      // On a connection that is being replaced: the new one asks for the table
      if (initialState && this.channel === channel) {
        this.resetMatch();
        this.callbacks.onGameStarted?.(this.takeState(initialState, payload));
      }
    });

    // 4. In-Game State Action Sync (Card played, drawn, passed, color chosen, rival declared)
    this.channel.on('broadcast', { event: 'game_state_action' }, ({ payload }) => {
      const state = payload?.state as GameState;
      const senderId = payload?.senderId as string;
      const actionDescription = (payload?.actionDescription as string) || 'Opponent made a move';

      if (!state) return;
      // App versions 7 and 8 send no number: their moves always count, as before
      const revision = payload?.revision;
      const author = String(payload?.revisionAuthor ?? senderId);
      if (typeof revision === 'number' && !this.isNewer(revision, author) && !this.hasMissed(revision)) {
        // The sender has missed something
        if (revision < this.revision) this.callbacks.onStateSnapshotRequested?.(senderId);
        return;
      }
      this.callbacks.onGameStateUpdate?.(this.takeState(state, payload), senderId, actionDescription);
    });

    // 5. State Snapshot Request (sent by reconnecting player)
    this.channel.on('broadcast', { event: 'request_state_snapshot' }, ({ payload }) => {
      const requesterId = payload?.requesterId as string;
      if (requesterId && requesterId !== this.myPlayer?.id) {
        this.callbacks.onStateSnapshotRequested?.(requesterId);
      }
    });

    // 6. Authoritative State Snapshot (received by reconnecting player)
    this.channel.on('broadcast', { event: 'state_snapshot' }, ({ payload }) => {
      const targetId = payload?.targetId as string;
      if (!payload?.state || (targetId && targetId !== this.myPlayer?.id)) return;
      const revision = payload?.revision;
      const author = String(payload?.revisionAuthor ?? '');
      const isOutdated =
        typeof revision === 'number' &&
        !this.isNewer(revision, author) &&
        !this.hasMissed(revision) &&
        !(revision === this.revision && author === this.revisionAuthor);

      if (typeof payload.hostId === 'string') this.hostId = payload.hostId;
      if (!isOutdated) {
        const state = this.takeState(payload.state as GameState, payload);
        // Only one of the two: the second one would undo that the screen gave the seat back to this player
        if (this.callbacks.onStateSnapshotReceived) this.callbacks.onStateSnapshotReceived(state);
        else this.callbacks.onGameStateUpdate?.(state, 'host', 'Authoritative state recovered');
      }
      this.finishSync();
    });

    // 7. Live Taunt Emote
    this.channel.on('broadcast', { event: 'player_taunt' }, ({ payload }) => {
      const taunt = payload as TauntMessage;
      if (taunt && taunt.emoji) {
        this.callbacks.onTauntReceived?.(taunt);
      }
    });

    // 7a. Table Throwables: visual only, never part of the game state. Listeners check the content.
    // App versions before this event have no listener for it, so for them it does nothing.
    this.channel.on('broadcast', { event: 'player_throw' }, ({ payload }) => {
      this.throwListeners.forEach((listener) => listener(payload));
    });

    // 7b. Opponent RIVAL! Callout Audio Cue Event
    this.channel.on('broadcast', { event: 'rival_called' }, ({ payload }) => {
      const playerId = payload?.playerId as string;
      const playerName = (payload?.playerName as string) || 'Opponent';
      const timestamp = typeof payload?.timestamp === 'number' ? payload.timestamp : Date.now();
      if (playerId) {
        this.callbacks.onRivalCalled?.({ playerId, playerName, timestamp });
      }
    });

    // 7c. Private Room Series: Host Advances to Next Match (or New 5-Match Series)
    this.channel.on('broadcast', { event: 'series_next_match' }, ({ payload }) => {
      const nextState = payload?.nextState as GameState;
      const isNewSeries = Boolean(payload?.isNewSeries);
      if (nextState) {
        // Two phones may start the next match when the host is away
        const revision = payload?.revision;
        const author = String(payload?.revisionAuthor ?? '');
        if (typeof revision === 'number' && !this.isNewer(revision, author)) return;
        this.matchStart = null;
        this.callbacks.onSeriesNextMatch?.(this.takeState(nextState, payload), isNewSeries);
      }
    });

    // 8. Player Left Room
    this.channel.on('broadcast', { event: 'player_left' }, ({ payload }) => {
      const playerId = payload?.playerId as string;
      const playerName = payload?.playerName as string;
      if (playerId) {
        this.roomPlayers = this.roomPlayers.filter((p) => p.id !== playerId);
        this.onlinePresenceIds.delete(playerId);
        this.callbacks.onRoomPlayersUpdate?.(this.roomPlayers);
        this.callbacks.onPlayerLeft?.(playerId, playerName);
      }
    });

    // 8b. Returning Player Reclaimed Manual Control from AI Bot Takeover
    this.channel.on('broadcast', { event: 'reclaim_control' }, ({ payload }) => {
      const playerId = payload?.playerId as string;
      if (playerId) {
        this.onlinePresenceIds.add(playerId);
        this.callbacks.onControlReclaimed?.(playerId);
      }
    });

    // 8c. Realtime Presence Sync / Leave / Join monitoring for disconnected peer detection
    this.channel.on('presence', { event: 'sync' }, () => {
      if (this.channel !== channel || typeof this.channel.presenceState !== 'function') return;
      const state = this.channel.presenceState() || {};
      const nextOnline = new Set<string>(Object.keys(state).filter(Boolean));
      for (const id of nextOnline) {
        if (!this.onlinePresenceIds.has(id) && id !== this.myPlayer?.id) {
          this.callbacks.onPeerReconnected?.(id);
        }
      }
      this.onlinePresenceIds = nextOnline;
    });

    this.channel.on('presence', { event: 'leave' }, ({ key, currentPresences }: any) => {
      // The server gives up an old connection up to a minute later. The player may be back with a new one.
      if (currentPresences?.length > 0) return;
      if (this.channel === channel && key && key !== this.myPlayer?.id && !this.isExplicitlyLeaving) {
        this.onlinePresenceIds.delete(key);
        this.callbacks.onPeerDisconnected?.(key);
      }
    });

    // Subscribe to channel with connection monitoring
    this.channel.subscribe((status) => {
      // The end of an earlier connection is no news for this one
      if (this.channel !== channel) return;
      if (status === 'SUBSCRIBED') {
        this.setStatus('connected');
        const wasReconnecting = this.isReconnecting;
        this.reconnectAttempts = 0;
        if (this.reconnectTimer) {
          clearTimeout(this.reconnectTimer);
          this.reconnectTimer = null;
        }
        this.callbacks.onRoomPlayersUpdate?.(this.roomPlayers);

        if (this.myPlayer) {
          this.onlinePresenceIds.add(this.myPlayer.id);
          try {
            Promise.resolve(
              this.channel?.track({
                id: this.myPlayer.id,
                name: this.myPlayer.name,
                onlineAt: Date.now(),
              })
            ).catch(() => {});
          } catch {
            // ignore track errors in test environment
          }
        }

        // If guest just joined, announce arrival to host
        if (!isHost && !isMatchRunning) this.announceArrival();

        const { unsentMove } = this;
        this.unsentMove = null;
        // After a lost connection the table of the others comes first
        if (wasReconnecting) {
          this.startSync();
          return;
        }
        if (unsentMove) void this.sendMove({ ...unsentMove, sentAt: Date.now() });
        if (this.isSnapshotWanted) {
          this.requestStateSnapshot();
        }
      } else if (status === 'CLOSED') {
        this.setStatus('disconnected');
        if (!this.isExplicitlyLeaving && this.currentRoomCode) {
          this.triggerReconnect(true);
        }
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        this.setStatus('error');
        if (!this.isExplicitlyLeaving && this.currentRoomCode) {
          this.triggerReconnect(true);
        }
      }
    });
  }

  /**
   * Triggers automatic reconnection with exponential backoff (1s, 2s, 4s).
   * Pass `forceRetry = true` when a previous reconnect attempt's channel failed so backoff continues.
   */
  public triggerReconnect(forceRetry: boolean = false): void {
    if (!this.currentRoomCode || this.isExplicitlyLeaving) return;
    if (this.isReconnecting && !forceRetry) return;
    if (forceRetry && this.reconnectTimer) return;

    this.isReconnecting = true;
    this.callbacks.onReconnecting?.(this.reconnectAttempts + 1);

    const backoffDelays = [1000, 2000, 4000];
    const delay = backoffDelays[Math.min(this.reconnectAttempts, backoffDelays.length - 1)];

    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
    }

    this.reconnectTimer = setTimeout(async () => {
      this.reconnectTimer = null;
      this.reconnectAttempts += 1;
      await this.reconnect();
    }, delay);
  }

  /**
   * Reconnects to the active room channel.
   */
  public async reconnect(): Promise<void> {
    if (!this.currentRoomCode || !this.myPlayer) return;

    try {
      const oldChannel = this.channel;
      const { matchCount } = this;
      this.channel = null;
      this.stopSync();
      this.isReconnecting = true;
      this.setStatus('connecting');
      // A dead connection can look open for a long time, so this always makes a new one
      await waitAtMostMs(supabase.realtime.disconnect(), this.receiptWaitMs);
      if (oldChannel) await waitAtMostMs(supabase.removeChannel(oldChannel), CLOSE_WAIT_MS);
      // Left, or connected again, in the meantime
      if (!this.currentRoomCode || !this.myPlayer || this.channel || this.matchCount !== matchCount) return;

      this.setupChannel(this.currentRoomCode, this.myPlayer.isHost);
    } catch (err) {
      console.warn('Reconnection attempt failed:', err);
      this.triggerReconnect(true);
    }
  }

  /**
   * Request latest authoritative state snapshot from the room host.
   */
  public async requestStateSnapshot(): Promise<void> {
    // Asked too early, it is sent as soon as we are connected
    this.isSnapshotWanted = true;
    if (!this.channel || this.connectionStatus !== 'connected' || !this.myPlayer) return;
    this.isSnapshotWanted = false;
    await this.sendWithReceipt('request_state_snapshot', { requesterId: this.myPlayer.id });
  }

  /**
   * Broadcast authoritative state snapshot (invoked by host when peer reconnects).
   */
  public async broadcastStateSnapshot(state: GameState, targetPlayerId?: string): Promise<void> {
    if (!this.channel || this.connectionStatus !== 'connected') return;
    // This phone was cut off itself and does not know the current table
    if (this.isReconnecting) return;

    try {
      await this.channel.send({
        type: 'broadcast',
        event: 'state_snapshot',
        payload: {
          // The table that belongs to the number
          state: compactGameStateForBroadcast(this.latestState ?? state),
          targetId: targetPlayerId,
          senderId: this.myPlayer?.id,
          revision: this.revision,
          revisionAuthor: this.revisionAuthor,
          hostId: this.hostId,
          sentAt: Date.now(),
        },
      });
    } catch (err: any) {
      console.warn('Failed to broadcast state snapshot:', err?.message || err);
    }
  }

  /**
   * Broadcast updated room players list (invoked by Host).
   */
  public async broadcastRoomPlayers(): Promise<void> {
    if (!this.channel || this.connectionStatus !== 'connected') return;

    try {
      await this.channel.send({
        type: 'broadcast',
        event: 'room_players_sync',
        payload: { players: this.roomPlayers },
      });
    } catch (err: any) {
      console.warn('Failed to broadcast room players:', err?.message || err);
    }
  }

  /**
   * Start the multiplayer match and broadcast initial game state (Host only).
   * False: there is no connection, so the others did not get their cards.
   */
  public async startGame(initialState: GameState): Promise<boolean> {
    if (!this.channel || this.connectionStatus !== 'connected') return false;

    const syncedState = compactGameStateForBroadcast(stampOnlineMatchTimer(initialState));
    this.resetMatch();
    this.latestState = syncedState;
    this.matchStart = syncedState.matchStartedAt ?? null;
    try {
      const result = await this.channel.send(
        { type: 'broadcast', event: 'game_start', payload: { initialState: syncedState, sentAt: Date.now() } },
        { timeout: this.receiptWaitMs }
      );
      return result !== 'timed out' && result !== 'error';
    } catch (err: any) {
      console.warn('Failed to broadcast game start:', err?.message || err);
      return false;
    }
  }

  /**
   * Broadcast updated game state after a card play, draw, pass, color choice, or rival action.
   */
  public async broadcastGameState(
    state: GameState,
    actionDescription: string = 'Move completed'
  ): Promise<void> {
    if (!this.currentRoomCode) return;
    const payload = {
      state: compactGameStateForBroadcast(state),
      senderId: this.myPlayer?.id || '',
      actionDescription,
      ...this.stampState(state),
    };
    // finishSync decides about it, when the table of the others is known
    if (this.isReconnecting) return;
    if (!this.channel || this.connectionStatus !== 'connected') {
      this.unsentMove = payload;
      return;
    }

    if (state.isGameOver && !state.seriesState?.isPrivateSeries && this.currentRoomCode) {
      markRoomFinished(this.currentRoomCode).catch(() => {});
    }

    await this.sendMove(payload);
  }

  /**
   * Broadcast a live taunt emote to all players in the room.
   */
  public async broadcastTaunt(emoji: string): Promise<TauntMessage | null> {
    if (!this.channel || this.connectionStatus !== 'connected' || !this.myPlayer) {
      return null;
    }

    const taunt: TauntMessage = {
      id: `${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      emoji,
      senderId: this.myPlayer.id,
      senderName: this.myPlayer.name,
      senderAvatarId: this.myPlayer.avatarId,
      timestamp: Date.now(),
    };

    try {
      await this.channel.send({
        type: 'broadcast',
        event: 'player_taunt',
        payload: taunt,
      });
      return taunt;
    } catch (err: any) {
      console.warn('Failed to broadcast taunt:', err?.message || err);
      return null;
    }
  }

  /**
   * Send a table throw to everyone else in the room. Fire and forget: a lost one is never sent again.
   */
  public async broadcastThrow(message: ThrowMessage): Promise<void> {
    if (!this.channel || this.connectionStatus !== 'connected') return;

    try {
      await this.channel.send({
        type: 'broadcast',
        event: 'player_throw',
        payload: message,
      });
    } catch (err: any) {
      console.warn('Failed to broadcast throw:', err?.message || err);
    }
  }

  /**
   * Listen for table throws by others. The payload is unchecked. Returns the unsubscribe function.
   */
  public subscribeToThrows(listener: (payload: unknown) => void): () => void {
    this.throwListeners.add(listener);
    return () => {
      this.throwListeners.delete(listener);
    };
  }

  /**
   * Broadcast a RIVAL! callout cue so all connected opponents hear the callout SFX.
   */
  public async broadcastRivalCallout(playerId: string, playerName: string): Promise<void> {
    if (!this.channel || this.connectionStatus !== 'connected') return;

    try {
      await this.channel.send({
        type: 'broadcast',
        event: 'rival_called',
        payload: {
          playerId,
          playerName,
          timestamp: Date.now(),
        },
      });
    } catch (err: any) {
      console.warn('Failed to broadcast rival callout:', err?.message || err);
    }
  }

  /**
   * Broadcast next match state for a Private Room 5-Match Series (or fresh 5-Match Series restart).
   */
  public async broadcastSeriesNextMatch(
    nextState: GameState,
    isNewSeries: boolean = false
  ): Promise<void> {
    if (!this.channel || this.connectionStatus !== 'connected') return;

    const syncedState = compactGameStateForBroadcast(stampOnlineMatchTimer(nextState));
    const stamp = this.stampState(syncedState);
    const isSent = await this.sendWithReceipt('series_next_match', { nextState: syncedState, isNewSeries, ...stamp });
    if (isSent) this.confirmedRevision = Math.max(this.confirmedRevision, Number(stamp.revision));
  }

  /**
   * Broadcasts that a previously disconnected player has reconnected and reclaimed manual control.
   */
  public async broadcastReclaimControl(playerId: string): Promise<void> {
    if (playerId === this.myPlayer?.id) this.keepsSeatUntil = Date.now() + this.seatKeepMs;
    await this.sendReclaim(playerId);
  }

  private async sendReclaim(playerId: string): Promise<void> {
    if (!this.channel || this.connectionStatus !== 'connected' || !playerId) return;

    try {
      await this.channel.send({
        type: 'broadcast',
        event: 'reclaim_control',
        payload: { playerId, timestamp: Date.now() },
      });
    } catch (err: any) {
      console.warn('Failed to broadcast reclaim_control:', err?.message || err);
    }
  }

  /**
   * Cleans up the current room record once a match concludes.
   */
  public async cleanupFinishedRoom(): Promise<void> {
    if (!this.currentRoomCode) return;
    await markRoomFinished(this.currentRoomCode);
  }

  /**
   * Leave the current room, clear cached session, and unsubscribe channel.
   * `isComingBack`: a try to rejoin did not work. The others play on, and the player can try again.
   */
  public async leaveRoom({ isComingBack = false }: { isComingBack?: boolean } = {}): Promise<void> {
    this.isExplicitlyLeaving = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.reconnectAttempts = 0;
    this.isReconnecting = false;
    this.resetMatch();
    this.onlinePresenceIds.clear();
    this.setStatus('disconnected');

    const activeChannel = this.channel;
    const departingPlayer = this.myPlayer;
    const leavingRoomCode = this.currentRoomCode;
    const remainingCountAfterLeave = this.roomPlayers.filter(
      (p) => p.id !== departingPlayer?.id
    ).length;

    this.channel = null;
    this.currentRoomCode = null;
    this.hostId = null;
    this.myPlayer = null;
    this.roomPlayers = [];

    if (!isComingBack) clearActiveMatchSession().catch(() => {});

    if (!isComingBack && leavingRoomCode && (remainingCountAfterLeave === 0 || departingPlayer?.isHost)) {
      deleteRoomRecord(leavingRoomCode).catch(() => {});
    }

    if (activeChannel) {
      if (departingPlayer && !isComingBack) {
        try {
          await activeChannel.send(
            {
              type: 'broadcast',
              event: 'player_left',
              payload: {
                playerId: departingPlayer.id,
                playerName: departingPlayer.name,
              },
            },
            { timeout: CLOSE_WAIT_MS }
          );
        } catch {
          // Ignore during cleanup
        }
      }

      await waitAtMostMs(supabase.removeChannel(activeChannel), CLOSE_WAIT_MS);
    }

    this.isExplicitlyLeaving = false;
  }
}

export const multiplayerService = new MultiplayerService();
