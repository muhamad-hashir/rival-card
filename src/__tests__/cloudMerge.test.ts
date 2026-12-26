// src/__tests__/cloudMerge.test.ts - The rules for coins, items and choices when phone and online save differ
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  asOnlineRow,
  createChoiceTimes,
  DEFAULT_PLAY_OPTIONS,
  findUnsaved,
  mergeAccount,
  playOptionsToChoice,
  readOnlineRow,
  writeInventory,
} from '../utils/cloudMerge';
import type { AccountState, MergeContext, OnlineRow, SentSave } from '../utils/cloudMerge';

const T1 = '2026-12-01T10:00:00.000Z';
const T2 = '2026-12-01T11:00:00.000Z';
const T3 = '2026-12-01T12:00:00.000Z';

const phone = (changes: Partial<AccountState> = {}): AccountState => ({
  level: 3,
  xp: 50,
  xpToNext: 300,
  coins: 1_000,
  gems: 20,
  stats: { gamesPlayed: 10, wins: 6, losses: 4, winStreak: 1, bestStreak: 3, rivalCalls: 2 },
  avatars: ['fox', 'bot'],
  owned: [],
  choices: {
    name: 'Anna',
    avatar: 'fox',
    card_back: 'card_back_classic',
    emote: '',
    play: playOptionsToChoice(DEFAULT_PLAY_OPTIONS),
  },
  chosenAt: createChoiceTimes(),
  tutorialDone: false,
  botDay: null,
  ...changes,
});
const saved = (updatedAt: string, changes: Partial<AccountState> = {}, saves: Record<string, string> = {}): OnlineRow => {
  const state = phone(changes);
  return asOnlineRow(state, updatedAt, { ...writeInventory(state, null, 'other', updatedAt), saves });
};
const context = (changes: Partial<MergeContext> = {}): MergeContext => ({
  base: null,
  sent: [],
  phoneId: 'me',
  start: 'old_version',
  guestHasPlayed: false,
  hadFailedSave: false,
  changedAt: 0,
  ...changes,
});
const sent = (at: string, coins: number, isMarked = true): SentSave => ({ at, coins, gems: 20, isMarked, tries: 1 });

describe('Coins and gems', () => {
  const coins = (mine: number, online: OnlineRow, more: Partial<MergeContext>) =>
    mergeAccount(phone({ coins: mine }), online, context(more)).coins;

  test('the online amount plus what this phone earned and minus what it spent', () => {
    const base = saved(T1);
    assert.equal(coins(1_100, saved(T2, { coins: 700 }), { base }), 800);
    assert.equal(coins(400, saved(T2, { coins: 1_500 }), { base }), 900);
    assert.equal(coins(1_000, saved(T2, { coins: 0 }), { base }), 0);
    assert.equal(coins(100, saved(T2, { coins: 300 }), { base }), 0, 'never less than nothing');
  });

  test('a save that arrived without an answer is not counted again', () => {
    const base = saved(T1);
    const unanswered = [sent(T2, 1_100)];
    assert.equal(coins(1_110, saved(T2, { coins: 1_100 }, { me: T2 }), { base, sent: unanswered }), 1_110);
    // Another phone spent 600 after it
    assert.equal(coins(1_110, saved(T3, { coins: 500 }, { me: T2 }), { base, sent: unanswered }), 510);
    // It never arrived
    assert.equal(coins(1_110, saved(T3, { coins: 500 }, { me: T1 }), { base, sent: unanswered }), 610);
  });

  test('two phones that save in the same millisecond are not mixed up', () => {
    const base = saved(T1);
    assert.equal(coins(1_050, saved(T2, { coins: 700 }), { base, sent: [sent(T2, 1_050)] }), 750);
    assert.equal(coins(950, { ...saved(T2, { coins: 700 }), inventory: null }, { base, sent: [sent(T2, 990, false)] }), 660);
  });

  test('without the new column an unclear save never costs coins', () => {
    const base = { ...saved(T1), inventory: null };
    const online = { ...saved(T3, { coins: 500 }), inventory: null };
    assert.equal(coins(900, online, { base, sent: [sent(T2, 900, false)] }), 500);
    assert.equal(coins(1_100, online, { base, sent: [sent(T2, 1_100, false)] }), 600);
  });

  test('an old version that writes an old state back does not cost coins', () => {
    const base = saved(T1);
    const old = saved(T2, { coins: 300, level: 2, stats: { ...phone().stats, gamesPlayed: 4, wins: 2 } });
    const merged = mergeAccount(phone({ coins: 1_020 }), old, context({ base }));
    assert.equal(merged.coins, 1_020);
    assert.equal(merged.level, 3);
    assert.equal(merged.stats.gamesPlayed, 10);
  });

  test('a guest never gets the sum of both', () => {
    const online = saved(T1, { coins: 600, gems: 5 });
    assert.equal(coins(250, online, { start: 'guest', guestHasPlayed: true }), 600);
    assert.equal(coins(900, online, { start: 'guest', guestHasPlayed: true }), 900);
    assert.equal(coins(900, online, { start: 'guest' }), 600);
    assert.equal(coins(250, saved(T1, { coins: 40 }), { start: 'guest', guestHasPlayed: true }), 40);
  });

  test('after the update from an old version nothing is lost, and known spending stays spent', () => {
    const online = saved(T2, { coins: 100 });
    assert.equal(coins(1_000, online, { changedAt: Date.parse(T1) }), 100, 'the online save came after the phone');
    assert.equal(coins(1_000, online, { changedAt: Date.parse(T3) }), 1_000);
    assert.equal(coins(1_000, online, { changedAt: Date.parse(T1), hadFailedSave: true }), 1_000);
    assert.equal(coins(1_000, online, { changedAt: 0 }), 1_000, 'versionCode 7 does not know the time');
    assert.equal(coins(50, online, { changedAt: 0 }), 100);
  });

  test('a value the server did not send does not count as 0', () => {
    const merged = mergeAccount(phone(), readOnlineRow({ id: 'x', updated_at: T2, coins: null }), context({ base: saved(T1) }));
    assert.deepEqual([merged.coins, merged.gems, merged.level], [1_000, 20, 3]);
  });
});

describe('Progress, items and choices', () => {
  test('the time of the server keeps all digits and has no plus sign', () => {
    const read = (updated_at: unknown) => readOnlineRow({ id: 'x', updated_at }).updatedAt;
    assert.equal(read('2026-12-09T10:00:00.123456+00:00'), '2026-12-09T10:00:00.123456Z');
    assert.equal(read('2026-12-09T10:00:00Z'), '2026-12-09T10:00:00Z');
    assert.equal(read(null), null);
  });

  test('higher progress wins, and avatars are put together', () => {
    const online = saved(T2, {
      level: 4,
      xp: 10,
      xpToNext: 400,
      avatars: ['fox', 'bot', 'golden_phoenix'],
      stats: { gamesPlayed: 12, wins: 6, losses: 6, winStreak: 0, bestStreak: 2, rivalCalls: 5 },
    });
    const merged = mergeAccount(phone({ avatars: ['fox', 'bot', 'panda'] }), online, context({ base: saved(T1) }));
    assert.deepEqual([merged.level, merged.xp, merged.xpToNext], [4, 10, 400]);
    assert.deepEqual([...merged.avatars].sort(), ['bot', 'fox', 'golden_phoenix', 'panda']);
    assert.deepEqual(merged.stats, { gamesPlayed: 12, wins: 6, losses: 6, winStreak: 0, bestStreak: 3, rivalCalls: 5 });
  });

  test('owned items are only ever added', () => {
    const mine = phone({ owned: ['card_back_cyber'], tutorialDone: true, botDay: { date: '2026-12-02', coins: 30 } });
    for (const inventory of [null, {}, { owned: null }, { owned: 'x', equipped: [], play: 3 }, []]) {
      const online = readOnlineRow({ id: 'x', updated_at: T2, inventory });
      const merged = mergeAccount(mine, online, context({ base: saved(T1, { owned: ['card_back_cyber'] }) }));
      assert.deepEqual(merged.owned, ['card_back_cyber']);
      assert.equal(merged.tutorialDone, true);
      assert.deepEqual(merged.botDay, { date: '2026-12-02', coins: 30 });
    }
  });

  test('the later choice wins, and a phone that changed nothing never wins', () => {
    const choose = (card_back: string, at: number): Partial<AccountState> => ({
      choices: { ...phone().choices, card_back },
      chosenAt: { ...createChoiceTimes(), card_back: at },
      owned: ['card_back_crimson', 'card_back_cyber'],
    });
    const base = saved(T1);
    const pick = (mine: Partial<AccountState>, theirs: Partial<AccountState>) =>
      mergeAccount(phone(mine), saved(T2, theirs), context({ base })).choices.card_back;
    assert.equal(pick(choose('card_back_crimson', 5), choose('card_back_cyber', 9)), 'card_back_cyber');
    assert.equal(pick(choose('card_back_crimson', 9), choose('card_back_cyber', 5)), 'card_back_crimson');
    assert.equal(pick({}, choose('card_back_cyber', 5)), 'card_back_cyber');
    assert.equal(pick(choose('card_back_crimson', 5), {}), 'card_back_crimson');
  });

  test('an avatar that is not unlocked is never worn', () => {
    const online = readOnlineRow({ id: 'x', updated_at: T2, avatar_id: 'golden_phoenix', unlocked_avatars: ['fox', 'bot'] });
    assert.equal(mergeAccount(phone(), online, context()).choices.avatar, 'fox');
  });

  test('it knows what is not saved yet', () => {
    const base = saved(T1);
    assert.deepEqual(findUnsaved(phone(), base), { progress: false, items: false, boughtItems: false });
    assert.equal(findUnsaved(phone({ coins: 999 }), base).progress, true);
    assert.equal(findUnsaved(phone({ avatars: ['fox', 'bot', 'panda'] }), base).progress, true);
    assert.deepEqual(findUnsaved(phone({ owned: ['emote_gg'] }), base), { progress: false, items: true, boughtItems: true });
    assert.equal(findUnsaved(phone(), null).progress, true);
  });

  test('the online value stays small, also with every item and many phones', () => {
    let inventory: Record<string, any> = {};
    const owned = Array.from({ length: 40 }, (_, i) => `card_back_with_a_long_name_${i}`);
    for (let i = 0; i < 30; i++) {
      inventory = writeInventory(phone({ owned }), inventory, `phone${i}`, new Date(Date.parse(T1) + i).toISOString());
    }
    assert.deepEqual(Object.keys(inventory.saves).sort(), ['phone22', 'phone23', 'phone24', 'phone25', 'phone26', 'phone27', 'phone28', 'phone29']);
    assert.ok(JSON.stringify(inventory).length < 3_000);
  });
});
