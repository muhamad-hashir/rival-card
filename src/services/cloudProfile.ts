// src/services/cloudProfile.ts - Reads and writes the player's row in the Supabase table `profiles`
import { supabase } from './supabase';

const PROFILE_COLUMNS = [
  'id',
  'email',
  'nickname',
  'avatar_id',
  'level',
  'current_xp',
  'xp_to_next_level',
  'coins',
  'gems',
  'games_played',
  'wins',
  'losses',
  'win_streak',
  'best_streak',
  'rival_calls',
  'unlocked_avatars',
  'updated_at',
  'inventory',
] as const;
export const PROFILE_SELECT_COLUMNS = PROFILE_COLUMNS.join(',');

/** Added after the first release. The app also works while the server does not have them. */
const OPTIONAL_COLUMNS = ['inventory', 'unlocked_avatars', 'losses', 'best_streak', 'rival_calls', 'updated_at'];
/** How long a missing column is left out before the app tries it again. */
export const MISSING_COLUMN_RETRY_MS = 10 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 8000;

/** offline: no answer. refused: the server said no. deleted: the login of this profile does not exist anymore. */
export type CloudFailure = 'offline' | 'refused' | 'deleted';

const missingUntil = new Map<string, number>();
const isMissing = (column: string): boolean => (missingUntil.get(column) ?? 0) > Date.now();
export const isInventoryMissing = (): boolean => isMissing('inventory');
/** The next request tries all columns again, as after an app start. */
export const forgetMissingColumns = (): void => missingUntil.clear();

const isMissingColumnError = (error: any): boolean => error?.code === '42703' || error?.code === 'PGRST204';
/** For example larger than the size limit in 08_inventory_column.sql. Coins and level must be saved anyway. */
const isInventoryRefused = (error: any): boolean =>
  error?.code === '23514' && String(error.message).includes('inventory');

/** Leaves out the column the server does not know. Returns false when that is not the problem. */
function leaveOutColumn(error: any): boolean {
  let columns: string[] = [];
  if (isInventoryRefused(error)) {
    columns = ['inventory'];
  } else if (isMissingColumnError(error)) {
    const message = String(error.message ?? '').toLowerCase();
    columns = OPTIONAL_COLUMNS.filter((column) => !isMissing(column) && message.includes(column));
    if (columns.length === 0) columns = OPTIONAL_COLUMNS.filter((column) => !isMissing(column));
  }
  columns.forEach((column) => missingUntil.set(column, Date.now() + MISSING_COLUMN_RETRY_MS));
  return columns.length > 0;
}

/** Reasons that can be read with `adb logcat`. Never the details: they can contain the whole row. */
function logFailure(action: string, error: any): void {
  const { code, message } = error ?? {};
  console.error(`[CloudSave] ${action} failed: ${code ? `${code} ` : ''}${message ?? error}`);
}

function toFailure(action: string, error: any): CloudFailure {
  logFailure(action, error);
  if (error?.code === '23503') return 'deleted';
  return error?.code ? 'refused' : 'offline';
}

async function withTimeLimit(request: PromiseLike<any>, limitMs = REQUEST_TIMEOUT_MS): Promise<{ data: any; error: any }> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      request,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('no answer in time')), limitMs);
      }),
    ]);
  } catch (error) {
    return { data: null, error };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export type FetchedRow = { row: Record<string, any> | null; failure?: undefined } | { failure: CloudFailure; row?: undefined };

/** row is null when this account has no online save yet. */
export async function fetchProfileRow(userId: string, limitMs?: number): Promise<FetchedRow> {
  for (;;) {
    const columns = PROFILE_COLUMNS.filter((column) => !isMissing(column)).join(',');
    const { data, error } = await withTimeLimit(
      supabase.from('profiles').select(columns).eq('id', userId).maybeSingle(),
      limitMs
    );
    if (!error) return { row: data ?? null };
    if (!leaveOutColumn(error)) return { failure: toFailure('Loading', error) };
  }
}

export interface RowToSave {
  userId: string;
  values: Record<string, any>;
  /** Values the online row must still have. null: there is no online row yet. */
  expected: Record<string, string | number | null | undefined> | null;
}

/**
 * changed: another phone saved in the meantime, and nothing was written.
 * inventory_missing: the server does not take the column `inventory`, and nothing was written. Try without it.
 */
export type SaveResult = 'saved' | 'changed' | 'inventory_missing' | CloudFailure;

/**
 * Writes the row only if nobody else changed it since it was read. The check and the write are one step on the
 * server, so two phones can never overwrite each other, also when an old request arrives late.
 */
export async function saveProfileRow({ userId, values, expected }: RowToSave): Promise<SaveResult> {
  for (;;) {
    const row = Object.fromEntries(Object.entries(values).filter(([column]) => !isMissing(column)));
    const table = supabase.from('profiles');
    let request: any;
    if (expected) {
      request = table.update(row).eq('id', userId);
      for (const [column, value] of Object.entries(expected)) {
        if (value === undefined || isMissing(column)) continue;
        request = value === null ? request.is(column, null) : request.eq(column, value);
      }
    } else {
      request = table.insert({ id: userId, ...row });
    }
    const { data, error } = await withTimeLimit(request.select('id'));
    if (!error) {
      return Array.isArray(data) && data.length === 0 ? 'changed' : 'saved';
    }
    // Another phone was the first to save this new account
    if (!expected && error.code === '23505') return 'changed';
    if (!leaveOutColumn(error)) return toFailure('Saving', error);
    if ('inventory' in row && isInventoryMissing()) {
      logFailure('Saving items', error);
      return 'inventory_missing';
    }
  }
}
