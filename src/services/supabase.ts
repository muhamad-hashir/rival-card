// src/services/supabase.ts - Supabase Client Configuration & Multiplayer Exports
import { createClient, SupabaseClient } from '@supabase/supabase-js';

// Standalone release APKs do not bundle .env files by default unless explicitly inlined.
// Fallback values prevent instant fatal crashes during module evaluation.
const FALLBACK_SUPABASE_URL = 'https://diprmtxrlynniqacapmz.supabase.co';
const FALLBACK_SUPABASE_ANON_KEY = 'sb_publishable_aejGXlQ3gcemdzCdVBt99Q_WBtxUoYQ';

let expoExtra: Record<string, any> = {};
try {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const Constants = require('expo-constants')?.default ?? require('expo-constants');
  expoExtra = Constants?.expoConfig?.extra || {};
} catch {
  // fallback if expo-constants is not loaded in test runner
}

const envUrl = process.env.EXPO_PUBLIC_SUPABASE_URL || expoExtra.EXPO_PUBLIC_SUPABASE_URL;
const envKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || expoExtra.EXPO_PUBLIC_SUPABASE_ANON_KEY;

if (!envUrl || !envKey) {
  console.warn(
    '[Config] Warning: Supabase environment variables are missing or undefined. Using fallback credentials.'
  );
}

const rawUrl = (envUrl || '').trim();
const rawKey = (envKey || '').trim();

const SUPABASE_URL = rawUrl && rawUrl.startsWith('http') ? rawUrl : FALLBACK_SUPABASE_URL;
const SUPABASE_ANON_KEY = rawKey && rawKey.length > 0 ? rawKey : FALLBACK_SUPABASE_ANON_KEY;

// Safe storage: works without the native module too (Expo Go, web, tests), then only until the app closes.
// The login lives here. A write that fails is tried again, and the new value stays readable until it is on disk:
// the server accepts a login key only once, so falling back to an older one would end the login.
const memoryStore = new Map<string, string>();
/** Newest values that are not on disk yet. null: removed. */
const notOnDisk = new Map<string, string | null>();

let NativeAsyncStorage: any = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const mod = require('@react-native-async-storage/async-storage');
  NativeAsyncStorage = mod?.default ?? mod;
} catch {
  // memory only
}

async function writeToDisk(key: string, value: string | null): Promise<void> {
  notOnDisk.set(key, value);
  // Stops when something newer was written in the meantime
  for (let attempt = 0; attempt < 2 && notOnDisk.get(key) === value; attempt++) {
    try {
      if (value === null) await NativeAsyncStorage.removeItem(key);
      else await NativeAsyncStorage.setItem(key, value);
      if (notOnDisk.get(key) === value) notOnDisk.delete(key);
      return;
    } catch {
      // try once more
    }
  }
}

export const safeStorage = {
  getItem: async (key: string): Promise<string | null> => {
    const newest = notOnDisk.get(key);
    if (newest !== undefined) {
      await writeToDisk(key, newest);
      return newest;
    }
    try {
      const val = await NativeAsyncStorage.getItem(key);
      if (val !== null && val !== undefined) return val;
    } catch {
      // use the memory below
    }
    return memoryStore.get(key) ?? null;
  },

  setItem: async (key: string, value: string): Promise<void> => {
    memoryStore.set(key, value);
    await writeToDisk(key, value);
  },

  removeItem: async (key: string): Promise<void> => {
    memoryStore.delete(key);
    await writeToDisk(key, null);
  },
};

const IS_HEADLESS_TEST_ENV =
  typeof process !== 'undefined' &&
  (process.env?.NODE_ENV === 'test' ||
    Boolean(process.execArgv?.some((arg) => arg.includes('test'))) ||
    Boolean(process.argv?.some((arg) => arg.includes('--test'))));

/** A phone that lost its connection notices it after two of these at the latest. A turn takes 15 seconds. */
const HEARTBEAT_MS = 10_000;

let supabaseClient: SupabaseClient;
try {
  supabaseClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: {
      storage: safeStorage,
      autoRefreshToken: !IS_HEADLESS_TEST_ENV,
      persistSession: true,
      detectSessionInUrl: false,
    },
    realtime: {
      heartbeatIntervalMs: HEARTBEAT_MS,
      params: {
        eventsPerSecond: 10,
      },
    },
  });
} catch (err) {
  console.warn('[Supabase] Failed to initialize configured client, creating fallback client:', err);
  supabaseClient = createClient(FALLBACK_SUPABASE_URL, FALLBACK_SUPABASE_ANON_KEY, {
    auth: {
      storage: safeStorage,
      autoRefreshToken: !IS_HEADLESS_TEST_ENV,
      persistSession: true,
      detectSessionInUrl: false,
    },
  });
}

export const supabase: SupabaseClient = supabaseClient;

const SIGN_OUT_TIMEOUT_MS = 5000;

/** Ends the login on this phone only. Other phones stay signed in. Also works without internet. */
export async function endLoginOnThisPhone(): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const { error } = await Promise.race([
      supabase.auth.signOut({ scope: 'local' }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('sign out timeout')), SIGN_OUT_TIMEOUT_MS);
      }),
    ]);
    if (!error) return;
  } catch {
    // the login is removed below
  } finally {
    if (timer) clearTimeout(timer);
  }
  // Without this the login would come back at the next app start
  const { storageKey } = supabase.auth as unknown as { storageKey?: string };
  if (storageKey) await safeStorage.removeItem(storageKey);
}

export * from './multiplayerService';
