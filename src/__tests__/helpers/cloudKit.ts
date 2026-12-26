// src/__tests__/helpers/cloudKit.ts - Fake server and fake phones, to play whole stories with the real app code.
// Only `fetch`, the phone storage and the Google window are replaced. The Supabase library is the real one.
import type { PlayerProfile } from '../../services/playerProfileService';

type Row = Record<string, any>;

const TIME_COLUMNS = ['updated_at'];
const ALL_COLUMNS = [
  'id', 'email', 'nickname', 'avatar_id', 'level', 'current_xp', 'xp_to_next_level', 'coins', 'gems', 'games_played',
  'wins', 'losses', 'win_streak', 'best_streak', 'rival_calls', 'unlocked_avatars', 'is_guest', 'updated_at', 'inventory',
];

const answer = (status: number, body?: unknown): Response =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

/** Postgres writes times like this, and not with a Z. */
const asPostgresTime = (value: string): string =>
  new Date(value).toISOString().replace(/\.(\d*?)0*Z$/, (_, digits) => `${digits ? `.${digits}` : ''}+00:00`);

/** jsonb does not keep the order of the keys. */
const asJsonb = (value: any): any => {
  if (Array.isArray(value)) return value.map(asJsonb);
  if (!value || typeof value !== 'object') return value;
  const keys = Object.keys(value).sort((a, b) => a.length - b.length || (a < b ? -1 : 1));
  return Object.fromEntries(keys.map((key) => [key, asJsonb(value[key])]));
};

export class FakeCloud {
  public rows = new Map<string, Row>();
  /** Accounts that exist. Deleting an account removes it here. */
  public accounts = new Set<string>();
  /** Every request to the table profiles, in order. */
  public requests: Array<{ method: string; userId: string | null; status: number; body: any; query: URLSearchParams }> = [];
  public logoutScopes: Array<string | null> = [];
  public hasInventoryColumn = true;
  public missingColumns: string[] = [];
  private refreshTokens = new Map<string, string>();
  private counter = 0;

  public get saves() {
    return this.requests.filter(({ method, status }) => method !== 'GET' && status < 300);
  }

  public newSession(userId: string, lifetimeSeconds = 3600): Row {
    this.accounts.add(userId);
    this.counter += 1;
    const refreshToken = `refresh-${this.counter}`;
    this.refreshTokens.set(refreshToken, userId);
    const expiresAt = Math.floor(Date.now() / 1000) + lifetimeSeconds;
    const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
    return {
      access_token: `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub: userId, exp: expiresAt, n: this.counter })}.c2ln`,
      refresh_token: refreshToken,
      token_type: 'bearer',
      expires_in: lifetimeSeconds,
      expires_at: expiresAt,
      user: { id: userId, email: `${userId}@example.com`, aud: 'authenticated', app_metadata: {}, user_metadata: {} },
    };
  }

  /** The login of all phones ends, for example after the refresh token was used twice. */
  public endAllLogins(): void {
    this.refreshTokens.clear();
  }

  public deleteAccount(userId: string): void {
    this.accounts.delete(userId);
    this.rows.delete(userId);
    for (const [token, owner] of this.refreshTokens) if (owner === userId) this.refreshTokens.delete(token);
  }

  /** versionCode 7 and 8: an upsert with only the columns they know, without looking at the row before. */
  public saveFromOldVersion(userId: string, values: Row): void {
    if ('inventory' in values) throw new Error('old versions do not know this column');
    this.accounts.add(userId);
    this.rows.set(userId, {
      ...(this.rows.get(userId) ?? { inventory: {} }),
      id: userId,
      is_guest: false,
      ...values,
      updated_at: values.updated_at ?? new Date().toISOString(),
    });
  }

  public async handle(url: URL, method: string, headers: Headers, body: any): Promise<Response> {
    if (url.pathname.startsWith('/auth/v1/')) return this.handleAuth(url, body);
    const userId = this.readUser(headers);
    if (url.pathname === '/rest/v1/rpc/delete_my_account') {
      if (!userId) return answer(401, { code: '42501', message: 'permission denied' });
      this.deleteAccount(userId);
      return answer(204);
    }
    if (url.pathname !== '/rest/v1/profiles') throw new Error(`Unexpected request: ${url.pathname}`);
    const response = this.handleProfiles(url.searchParams, method, headers, userId, body);
    this.requests.push({ method, userId, status: response.status, body, query: url.searchParams });
    return response;
  }

  private readUser(headers: Headers): string | null {
    const [, payload] = (headers.get('authorization') ?? '').split('.');
    if (!payload) return null;
    const { sub, exp } = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return exp * 1000 > Date.now() ? sub : null;
  }

  private handleAuth(url: URL, body: any): Response {
    if (url.pathname.endsWith('/logout')) {
      this.logoutScopes.push(url.searchParams.get('scope'));
      return answer(204);
    }
    const grant = url.searchParams.get('grant_type');
    // The fake Google window sends the account as its token
    if (grant === 'id_token') return answer(200, this.newSession(body.id_token));
    if (grant === 'refresh_token') {
      const userId = this.refreshTokens.get(body.refresh_token);
      if (!userId) {
        return answer(400, { code: 'refresh_token_not_found', message: 'Invalid Refresh Token: Refresh Token Not Found' });
      }
      this.refreshTokens.delete(body.refresh_token);
      return answer(200, this.newSession(userId));
    }
    throw new Error(`Unexpected login request: ${url}`);
  }

  private handleProfiles(query: URLSearchParams, method: string, headers: Headers, userId: string | null, body: any): Response {
    if (!userId) return answer(401, { code: '42501', message: 'permission denied for table profiles' });
    const missing = [...this.missingColumns, ...(this.hasInventoryColumn ? [] : ['inventory'])];
    const names = method === 'GET' ? query.get('select')!.split(',') : Object.keys(body);
    const unknown = names.find((name) => missing.includes(name) || !ALL_COLUMNS.includes(name));
    if (unknown) {
      return method === 'GET'
        ? answer(400, { code: '42703', message: `column profiles.${unknown} does not exist` })
        : answer(400, { code: 'PGRST204', message: `Could not find the '${unknown}' column of 'profiles' in the schema cache` });
    }

    if (method === 'GET') {
      const row = this.find(query, userId);
      return answer(200, row ? [Object.fromEntries(names.map((name) => [name, this.output(name, row[name])]))] : []);
    }
    if (body.inventory && JSON.stringify(body.inventory).length > 8192) {
      return answer(400, {
        code: '23514',
        message: 'new row for relation "profiles" violates check constraint "profiles_inventory_limit"',
        details: 'Failing row contains private data',
      });
    }
    if (method === 'PATCH') {
      const row = this.find(query, userId);
      if (!row) return answer(200, []);
      this.rows.set(row.id, { ...row, ...asJsonb(body) });
      return answer(200, [{ id: row.id }]);
    }
    if (body.id !== userId) return answer(403, { code: '42501', message: 'new row violates row-level security policy' });
    if (!this.accounts.has(userId)) {
      return answer(409, { code: '23503', message: 'violates foreign key constraint "profiles_id_fkey"' });
    }
    if (this.rows.has(userId)) return answer(409, { code: '23505', message: 'duplicate key value' });
    this.rows.set(userId, { inventory: {}, ...asJsonb(body) });
    return answer(201, [{ id: userId }]);
  }

  /** Row level security, and then all filters of the request. */
  private find(query: URLSearchParams, userId: string): Row | null {
    const row = this.rows.get(userId);
    if (!row) return null;
    for (const [column, filter] of query) {
      if (column === 'select' || column === 'columns') continue;
      const [, operator, expected] = filter.match(/^(\w+)\.(.*)$/)!;
      const value = row[column];
      if (operator === 'is') {
        if (value !== null && value !== undefined) return null;
      } else if (TIME_COLUMNS.includes(column)) {
        if (/[ +]/.test(expected)) throw new Error('a plus sign in an address can become a space');
        if (Date.parse(value) !== Date.parse(expected)) return null;
      } else if (String(value) !== expected) {
        return null;
      }
    }
    return row;
  }

  private output(name: string, value: any): any {
    if (value === undefined) return null;
    return TIME_COLUMNS.includes(name) && value ? asPostgresTime(value) : value;
  }
}

export type Network =
  | 'online'
  | 'offline'
  /** The request arrives, but the answer gets lost. */
  | 'answers_lost'
  /** The app gives up, but the request is still on its way and can arrive later. */
  | 'late';

const ASYNC_STORAGE_PATH = require.resolve('@react-native-async-storage/async-storage');
const phones: Phone[] = [];

/** One phone. Its storage stays when the app is closed. */
export class Phone {
  public disk = new Map<string, string>();
  public network: Network = 'online';
  /** After this many writes Android closes the app: nothing gets onto the disk or to the server anymore. */
  public writesLeft = Infinity;
  /** Requests that are still on their way, see `late`. */
  public delayed: Array<() => Promise<Response>> = [];
  public app!: ReturnType<Phone['load']>;

  constructor(private cloud: FakeCloud, disk: Record<string, string> = {}) {
    this.disk = new Map(Object.entries(disk));
    phones.push(this);
  }

  private load() {
    const storage = {
      getItem: async (key: string) => this.disk.get(key) ?? null,
      setItem: async (key: string, value: string) => void (this.canWrite() && this.disk.set(key, value)),
      removeItem: async (key: string) => void (this.canWrite() && this.disk.delete(key)),
    };
    for (const file of Object.keys(require.cache)) {
      if (file.includes('/src/') && !file.includes('__tests__')) delete require.cache[file];
    }
    require.cache[ASYNC_STORAGE_PATH] = { exports: { __esModule: true, default: storage } } as any;
    const modules = {
      ...(require('../../services/supabase') as typeof import('../../services/supabase')),
      ...(require('../../services/playerProfileService') as typeof import('../../services/playerProfileService')),
      ...(require('../../services/shopService') as typeof import('../../services/shopService')),
      ...(require('../../services/settingsService') as typeof import('../../services/settingsService')),
      ...(require('../../services/tutorialService') as typeof import('../../services/tutorialService')),
      ...(require('../../services/authService') as typeof import('../../services/authService')),
      ...(require('../../services/iapService') as typeof import('../../services/iapService')),
    };
    globalThis.fetch = async (input) => {
      throw new Error(`A test must never use the internet: ${input}`);
    };
    // Every phone has its own way to the server
    const client = modules.supabase as any;
    const send = (input: any, init?: any) => this.send(input, init);
    client.auth.fetch = send;
    client.auth.admin.fetch = send;
    client.fetch = async (input: any, init: any = {}) => {
      const { data } = await client.auth.getSession();
      const headers = new Headers(init.headers);
      headers.set('Authorization', `Bearer ${data.session?.access_token ?? 'visitor'}`);
      return send(input, { ...init, headers });
    };
    client.rest.fetch = client.fetch;
    // The library's own waiting between two tries only makes the tests slow
    client.rest.retry = false;
    return modules;
  }

  private canWrite(): boolean {
    this.writesLeft -= 1;
    if (this.writesLeft < 0) this.network = 'offline';
    return this.writesLeft >= 0;
  }

  private async send(input: any, init: any = {}): Promise<Response> {
    if (this.network === 'offline') throw new TypeError('Network request failed');
    const run = () =>
      this.cloud.handle(
        new URL(String(input)),
        init.method ?? 'GET',
        new Headers(init.headers),
        init.body ? JSON.parse(init.body) : null
      );
    if (this.network === 'late') {
      this.delayed.push(run);
      throw new TypeError('Network request failed');
    }
    if (this.network === 'answers_lost') {
      await run();
      throw new TypeError('Network request failed');
    }
    return run();
  }

  /** Opens the app, also again after it was closed. */
  public async open(): Promise<this> {
    this.close();
    this.app = this.load();
    await this.app.playerProfileService.startCloudSync();
    return this;
  }

  /** After an update from Google Play: the login of the old version is still on the phone. */
  public async openWithLogin(userId: string): Promise<this> {
    this.app = this.load();
    this.disk.set(this.loginKey, JSON.stringify(this.cloud.newSession(userId)));
    return this.open();
  }

  public get loginKey(): string {
    return (this.app.supabase.auth as any).storageKey;
  }

  /** Android ends the app: nothing that was planned happens anymore. */
  public close(): void {
    if (!this.app) return;
    const service = this.app.playerProfileService as any;
    service.accountEpoch += 1;
    service.cancelPlannedSave();
    service.requestCloudSave = () => {};
    service.stopWatchingItems?.();
  }

  public get service() {
    return this.app.playerProfileService;
  }

  public get profile(): Promise<PlayerProfile> {
    return this.service.getProfile();
  }

  public get status() {
    return this.service.getCloudStatus();
  }

  /** The real sign-in of the app, with an account chosen in the Google window. */
  public async signIn(userId: string): Promise<PlayerProfile> {
    (this.app.GoogleSignin as any).signIn = async () => ({ data: { idToken: userId } });
    await this.app.signInWithGoogleNative();
    await this.save();
    return this.profile;
  }

  /** Saves everything that is waiting, without the short pause of the app. */
  public async save(): Promise<void> {
    await this.service.flushCloudSave();
  }

  /** What happens when the player comes back to the app. */
  public async refresh(): Promise<PlayerProfile> {
    await this.service.refreshFromCloudIfAuthenticated(true);
    await this.save();
    return this.profile;
  }

  public async signOut() {
    const question = await this.service.saveBeforeSignOut();
    await this.app.signOutNativeGoogle();
    return question;
  }

  public async win(coins = 50, matchId = `match-${Math.random()}`): Promise<void> {
    await this.service.recordMatchResult(true, { matchId });
    await this.service.addCurrency(coins, 0);
  }

  public async buy(itemId: string): Promise<void> {
    const { success, error } = await this.app.shopService.buyItem(itemId);
    if (!success) throw new Error(`${itemId}: ${error}`);
  }

  public async items() {
    return this.app.shopService.getInventory();
  }

  /** The login is still on the phone, but it is over and the server does not renew it. */
  public loseLogin(): void {
    const session = JSON.parse(this.disk.get(this.loginKey)!);
    this.disk.set(this.loginKey, JSON.stringify({ ...session, expires_at: 1, refresh_token: 'used' }));
  }

  /** More than one hour later: the login is renewed at the next request. */
  public ageLogin(): void {
    this.disk.set(this.loginKey, JSON.stringify({ ...JSON.parse(this.disk.get(this.loginKey)!), expires_at: 1 }));
  }
}

export function closeAllPhones(): void {
  phones.splice(0).forEach((phone) => phone.close());
}

export const pause = (ms = 3) => new Promise((resolve) => setTimeout(resolve, ms));
