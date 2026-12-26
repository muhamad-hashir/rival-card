// src/__tests__/cloudSaveUi.test.ts - Messages, screens and files around the online save
import { afterEach, beforeEach, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { showCloudSaveNotices } from '../services/cloudSaveNotice';
import { errorToastService } from '../services/errorToastService';
import { playerProfileService } from '../services/playerProfileService';
import type { CloudSaveStatus } from '../services/playerProfileService';
import { safeStorage } from '../services/supabase';

const read = (file: string) => fs.readFileSync(file, 'utf8');

describe('Messages about the online save', () => {
  const setStatus = (state: CloudSaveStatus['state'], failures = 0) =>
    (playerProfileService as any).setCloudStatus({ state, areItemsWaiting: false, failures });
  const message = () => errorToastService.getCurrentToast()?.message;

  beforeEach(() => {
    setStatus('saved');
    showCloudSaveNotices()();
    errorToastService.hide();
  });
  afterEach(() => {
    setStatus('guest');
    errorToastService.hide();
  });

  test('a login that has ended is shown once, with a button', () => {
    const stop = showCloudSaveNotices();
    assert.equal(message(), undefined);
    setStatus('sign_in_needed', 1);
    assert.match(message()!, /Sign in again to save your progress/);
    assert.equal(errorToastService.getCurrentToast()?.action?.label, 'Sign in');
    errorToastService.hide();
    setStatus('sign_in_needed', 2);
    assert.equal(message(), undefined, 'not again and again');
    stop();
  });

  test('a short break in the internet is not shown, a long one is', () => {
    const stop = showCloudSaveNotices();
    setStatus('waiting', 1);
    setStatus('waiting', 2);
    assert.equal(message(), undefined);
    setStatus('waiting', 3);
    assert.match(message()!, /not saved online yet/);
    stop();
  });

  test('never during a match', () => {
    const stop = showCloudSaveNotices();
    setStatus('waiting', 3);
    stop();
    assert.equal(message(), undefined, 'leaving the home screen takes it away');
    setStatus('sign_in_needed', 4);
    assert.equal(message(), undefined);
    showCloudSaveNotices()();
    const stopAgain = showCloudSaveNotices();
    assert.match(message()!, /Sign in again/, 'a message that was taken away comes again after the match');
    stopAgain();
    const app = read('App.tsx');
    assert.match(app, /if \(isLoading \|\| currentScreen !== 'home'\) return;\s+return showCloudSaveNotices\(\);/);
  });
});

describe('Login storage', () => {
  afterEach(() => mock.restoreAll());

  test('a failed write is tried again, and the newest value is never replaced by an older one', async () => {
    const disk = new Map<string, string>([['login', 'old']]);
    let failures = 1;
    const write = (action: () => void) => async () => {
      if (failures > 0) {
        failures -= 1;
        throw new Error('disk is busy');
      }
      action();
    };
    mock.method(AsyncStorage, 'getItem', async (key: string) => disk.get(key) ?? null);
    mock.method(AsyncStorage, 'setItem', (key: string, value: string) => write(() => disk.set(key, value))());
    mock.method(AsyncStorage, 'removeItem', (key: string) => write(() => disk.delete(key))());

    await safeStorage.setItem('login', 'new');
    assert.equal(disk.get('login'), 'new', 'one error is not the end');

    failures = 2;
    await safeStorage.setItem('login', 'newer');
    assert.equal(disk.get('login'), 'new');
    assert.equal(await safeStorage.getItem('login'), 'newer');
    assert.equal(disk.get('login'), 'newer', 'written later');

    failures = 2;
    await safeStorage.removeItem('login');
    assert.equal(await safeStorage.getItem('login'), null, 'a removed login does not come back');
    assert.equal(disk.has('login'), false);
  });
});

describe('Files', () => {
  test('a message that comes while the last one disappears stays', () => {
    assert.match(read('src/components/ErrorToast.tsx'), /start\(\(\{ finished \}\) => \{[^}]*if \(finished\) setToast\(null\);/);
  });

  test('both screens sign out through the question, and a guest has no sign-out button', () => {
    for (const file of ['src/components/SettingsModal.tsx', 'src/components/ProfileModal.tsx']) {
      const source = read(file);
      assert.match(source, /<SignOutQuestion signOut=\{safeSignOut\} \/>/, file);
      assert.match(source, /safeSignOut\.start\(\)/, file);
    }
    const settings = read('src/components/SettingsModal.tsx');
    // The only direct one comes after the account was deleted
    assert.equal(settings.split('await signOutNativeGoogle()').length - 1, 1);
    assert.ok(!read('src/components/ProfileModal.tsx').includes('signOutNativeGoogle'));
    assert.match(settings, /\{isConnected && \(\s+<TouchableOpacity\s+onPress=\{\(\) => setPendingConfirmation\('sign_out'\)\}/);
  });

  test('the login library never has to wait for a save', () => {
    const app = read('App.tsx');
    const listener = app.slice(app.indexOf('supabase.auth.onAuthStateChange('), app.indexOf('authListener?.subscription'));
    assert.match(listener, /setTimeout\(\(\) => void handleAuthChange\(event, session\?\.user\), 0\)/);
    assert.ok(!listener.includes('async'));
  });

  test('the SQL for the new column can be practised, tested and taken back', () => {
    const file = (name: string) => read(`supabase/security/${name}`);
    const commands = (sql: string) => sql.slice(sql.indexOf('\nbegin;')).trim();
    const real = commands(file('08_inventory_column.sql'));
    assert.equal(commands(file('08_dry_run.sql')), real.replace(/commit;$/, 'rollback;'));
    assert.match(real, /add column inventory jsonb not null default '\{\}'::jsonb;/);
    assert.match(real, /octet_length\(inventory::text\) <= 8192/);
    assert.match(file('08_undo.sql'), /alter table public\.profiles drop column inventory;/);
    assert.ok(file('08_test.sql').includes('\nrollback;'));
    assert.ok(!file('08_test.sql').includes('\ncommit;'));
  });
});
