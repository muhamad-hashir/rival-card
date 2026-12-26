// src/__tests__/deleteAccount.test.ts - Real online account deletion: the server first, then the phone
import { afterEach, beforeEach, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  DELETE_ACCOUNT_NOT_CONFIRMED,
  DELETE_ACCOUNT_SIGN_IN_FIRST,
  LAST_SYNCED_USER_ID_KEY,
  playerProfileService,
} from '../services/playerProfileService';
import { supabase } from '../services/supabase';

const USER_ID = '00000000-0000-4000-8000-000000000001';
const SESSION = { data: { session: { user: { id: USER_ID } } }, error: null };
const NO_SESSION = { data: { session: null }, error: null };
const OFFLINE = {
  data: { session: null },
  error: Object.assign(new Error('Network request failed'), { name: 'AuthRetryableFetchError' }),
};

describe('Delete account', () => {
  const client = supabase as any;
  const original = {
    from: client.from,
    rpc: client.rpc,
    getSession: client.auth.getSession,
    signOut: client.auth.signOut,
  };
  let calls: string[];

  /** Signs in a player with progress, without any request to the internet. */
  const signInTestPlayer = () =>
    playerProfileService.migrateAndLinkGuestAccount(
      { id: USER_ID, email: 'player@example.com' },
      {
        id: USER_ID,
        nickname: 'Tester',
        avatar_id: 'fox',
        level: 7,
        current_xp: 40,
        xp_to_next_level: 700,
        coins: 900,
        gems: 30,
        games_played: 12,
        wins: 8,
        updated_at: new Date().toISOString(),
        inventory: {},
      }
    );

  const assertNothingLost = async () => {
    const profile = await playerProfileService.getProfile(true);
    assert.strictEqual(profile.id, USER_ID);
    assert.strictEqual(profile.isGuest, false);
    assert.strictEqual(profile.level, 7);
    assert.strictEqual(profile.coins, 900);
    assert.ok(!calls.includes('signOut'), 'the player must stay signed in');
  };

  const assertCleanGuest = async () => {
    const profile = await playerProfileService.getProfile(true);
    assert.notStrictEqual(profile.id, USER_ID);
    assert.strictEqual(profile.isGuest, true);
    assert.strictEqual(profile.email, undefined);
    assert.strictEqual(profile.level, 1);
    assert.strictEqual(profile.coins, 250);
    assert.strictEqual(profile.gems, 10);
    assert.strictEqual(await AsyncStorage.getItem(LAST_SYNCED_USER_ID_KEY).catch(() => null), null);
  };

  beforeEach(async () => {
    calls = [];
    const save = () => {
      calls.push('save');
      const request: any = {
        eq: () => request,
        is: () => request,
        select: async () => ({ data: [{ id: USER_ID }], error: null }),
      };
      return request;
    };
    client.from = () => ({ update: save, insert: save });
    client.rpc = async (name: string) => {
      calls.push(name);
      return { data: null, error: null };
    };
    client.auth.getSession = async () => SESSION;
    client.auth.signOut = async () => {
      calls.push('signOut');
      return { error: null };
    };
    await playerProfileService.resetProfile();
    await signInTestPlayer();
    await playerProfileService.flushCloudSave();
    calls = [];
  });

  afterEach(() => {
    mock.timers.reset();
    client.from = original.from;
    client.rpc = original.rpc;
    client.auth.getSession = original.getSession;
    client.auth.signOut = original.signOut;
  });

  test('deletes online first, while everything is still on the phone, and then clears the phone', async () => {
    client.rpc = async (name: string) => {
      await assertNothingLost();
      calls.push(name);
      return { data: null, error: null };
    };

    const guest = await playerProfileService.deleteAccount();

    assert.deepStrictEqual(calls, ['delete_my_account', 'signOut']);
    assert.strictEqual(guest.isGuest, true);
    await assertCleanGuest();
  });

  test('keeps everything when the server answers with an error', async () => {
    client.rpc = async () => ({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } });
    await assert.rejects(playerProfileService.deleteAccount(), { message: DELETE_ACCOUNT_NOT_CONFIRMED });
    await assertNothingLost();
  });

  test('keeps everything without internet', async () => {
    client.rpc = async () => {
      throw new TypeError('Network request failed');
    };
    await assert.rejects(playerProfileService.deleteAccount(), { message: DELETE_ACCOUNT_NOT_CONFIRMED });
    await assertNothingLost();
  });

  test('does not ask for a new sign-in when only the internet is missing', async () => {
    client.auth.getSession = async () => OFFLINE;
    await assert.rejects(playerProfileService.deleteAccount(), { message: DELETE_ACCOUNT_NOT_CONFIRMED });
    assert.deepStrictEqual(calls, []);
    await assertNothingLost();
  });

  test('gives up after 10 seconds, and trying again works', async () => {
    mock.timers.enable({ apis: ['setTimeout'] });
    const answer = client.rpc;
    client.rpc = () => new Promise(() => {});

    let settled = false;
    const attempt = playerProfileService.deleteAccount();
    attempt.catch(() => {}).then(() => (settled = true));
    await new Promise(setImmediate);
    mock.timers.tick(9_999);
    await new Promise(setImmediate);
    assert.strictEqual(settled, false);
    mock.timers.tick(1);
    await assert.rejects(attempt, { message: DELETE_ACCOUNT_NOT_CONFIRMED });
    mock.timers.reset();
    await assertNothingLost();

    client.rpc = answer;
    await playerProfileService.deleteAccount();
    await assertCleanGuest();
  });

  test('never deletes later, after the player was told that it failed', async () => {
    mock.timers.enable({ apis: ['setTimeout'] });
    let finishRefresh: (value: unknown) => void = () => {};
    client.auth.getSession = () => new Promise((resolve) => (finishRefresh = resolve));

    const attempt = playerProfileService.deleteAccount();
    await new Promise(setImmediate);
    mock.timers.tick(10_000);
    await assert.rejects(attempt, { message: DELETE_ACCOUNT_NOT_CONFIRMED });

    finishRefresh(SESSION);
    await new Promise(setImmediate);
    assert.ok(!calls.includes('delete_my_account'));
    mock.timers.reset();
    await assertNothingLost();
  });

  test('asks to sign in again when the login has expired', async () => {
    client.auth.getSession = async () => NO_SESSION;
    await assert.rejects(playerProfileService.deleteAccount(), { message: DELETE_ACCOUNT_SIGN_IN_FIRST });
    assert.deepStrictEqual(calls, []);
    await assertNothingLost();
  });

  test('a guest only clears the phone and sends nothing', async () => {
    client.auth.getSession = async () => NO_SESSION;
    await playerProfileService.resetProfile();
    await playerProfileService.updateNickname('GuestName');

    const guest = await playerProfileService.deleteAccount();
    assert.ok(!calls.includes('delete_my_account'));
    assert.strictEqual(guest.nickname, 'Player');
    await assertCleanGuest();
  });

  test('does not block itself when the login is refreshed during the deletion', async () => {
    // The auth library waits for the listener in App.tsx, and that listener waits for the save queue
    client.auth.getSession = async () => {
      await playerProfileService.updateNickname('Refreshed');
      return SESSION;
    };
    const startedAt = Date.now();
    await playerProfileService.deleteAccount();
    assert.ok(Date.now() - startedAt < 5_000, 'the deletion had to wait for the time limit');
    await assertCleanGuest();
  });

  test('Settings deletes before signing out and shows the error in the box', () => {
    const source = fs.readFileSync('src/components/SettingsModal.tsx', 'utf8');
    const handler = source.slice(
      source.indexOf('const handleDeleteAccountConfirm'),
      source.indexOf('const handleClose')
    );
    const deletion = handler.indexOf('await playerProfileService.deleteAccount()');
    assert.ok(deletion > 0 && deletion < handler.indexOf('signOutNativeGoogle()'));
    assert.ok(handler.includes('setDeleteError('));
    assert.ok(source.includes('testID="delete-account-error"'));
  });

  test('the version shown in Settings has the same fallback as app.json', () => {
    const { version, android } = JSON.parse(fs.readFileSync('app.json', 'utf8')).expo;
    assert.strictEqual(version, '1.3.1');
    assert.strictEqual(android.versionCode, 10);
    assert.ok(fs.readFileSync('src/components/SettingsModal.tsx', 'utf8').includes(`return '${version}';`));
  });
});
