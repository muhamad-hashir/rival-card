// src/__tests__/cloudSave.test.ts - Whole stories with one or two phones and a fake server: nothing a player owns gets lost
import { afterEach, beforeEach, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { closeAllPhones, FakeCloud, pause, Phone } from './helpers/cloudKit';

const ANNA = 'anna';
const BEN = 'ben';
const CRIMSON = 'card_back_crimson';
const CYBER = 'card_back_cyber';
const THINKING = 'emote_thinking';
const GG = 'emote_gg';

describe('Online save', () => {
  let cloud: FakeCloud;
  let errors: string[];

  beforeEach(() => {
    cloud = new FakeCloud();
    errors = [];
    mock.method(console, 'error', (...parts: unknown[]) => errors.push(parts.join(' ')));
    mock.method(console, 'warn', () => {});
  });
  afterEach(() => {
    closeAllPhones();
    mock.restoreAll();
  });

  const openPhone = (disk?: Record<string, string>) => new Phone(cloud, disk).open();
  const online = (userId = ANNA) => cloud.rows.get(userId)!;

  /** A signed-in player with money, and everything saved. */
  const openRichPhone = async (coins = 20_000, gems = 100) => {
    const phone = await openPhone();
    await phone.signIn(ANNA);
    await phone.service.addCurrency(coins - 250, gems - 10);
    await phone.save();
    assert.equal(online().coins, coins);
    return phone;
  };

  describe('two phones', () => {
    test('a bought card back and emote are there after signing in on another phone', async () => {
      const first = await openRichPhone();
      await first.buy(CRIMSON);
      await first.buy(THINKING);
      const question = await first.signOut();
      assert.equal(question.isSaved, true);
      assert.deepEqual((await first.items()).ownedItemIds, ['card_back_classic'], 'the next player starts empty');

      const second = await openPhone();
      const profile = await second.signIn(ANNA);
      const { ownedItemIds, equippedItems } = await second.items();
      assert.ok(ownedItemIds.includes(CRIMSON) && ownedItemIds.includes(THINKING));
      assert.equal(equippedItems.card_backs, CRIMSON);
      assert.equal(equippedItems.emotes, THINKING);
      assert.equal(profile.coins, 20_000 - 8_000 - 1_200);
    });

    test('both play at the same time, and every coin counts exactly once', async () => {
      const first = await openRichPhone(1_000, 20);
      const second = await openPhone();
      await second.signIn(ANNA);

      await first.service.addCurrency(100, 1);
      await second.service.addCurrency(30, 0);
      await second.service.deductCurrency(500, 5);
      await first.save();
      await second.save();
      await first.refresh();

      for (const phone of [first, second]) {
        const { coins, gems } = await phone.profile;
        assert.deepEqual({ coins, gems }, { coins: 630, gems: 16 });
      }
      assert.equal(online().coins, 630);
    });

    test('spending on one phone is not given back by the other', async () => {
      const first = await openRichPhone();
      const second = await openPhone();
      await second.signIn(ANNA);
      await first.buy(CRIMSON);
      await first.save();
      await second.win(40);
      await second.save();
      assert.equal(online().coins, 20_000 - 8_000 + 40);
      assert.ok((await second.items()).ownedItemIds.includes(CRIMSON));
    });

    test('items bought on both phones are put together', async () => {
      const first = await openRichPhone();
      const second = await openPhone();
      await second.signIn(ANNA);
      second.network = 'offline';
      await first.buy(CRIMSON);
      await second.buy(CYBER);
      await second.buy(GG);
      await first.save();
      await second.save();
      second.network = 'online';
      await second.refresh();
      await first.refresh();
      for (const phone of [first, second]) {
        const { ownedItemIds } = await phone.items();
        for (const id of [CRIMSON, CYBER, GG]) assert.ok(ownedItemIds.includes(id), id);
      }
      assert.deepEqual(online().inventory.owned, [CRIMSON, CYBER, GG].sort());
    });

    test('the latest choice wins, in both directions, and opening the app chooses nothing', async () => {
      const first = await openRichPhone();
      await first.buy(CRIMSON);
      await first.buy(CYBER);
      await first.save();
      const second = await openPhone();
      await second.signIn(ANNA);
      const { app } = second;
      await pause();
      await app.shopService.equipItem('card_backs', CRIMSON);
      await app.settingsService.updateSetting('fastBots', true);
      await second.service.updateNickname('Second');
      await second.save();
      await first.refresh();
      assert.equal((await first.items()).equippedItems.card_backs, CRIMSON);
      assert.equal((await first.app.settingsService.getSettings()).fastBots, true);
      assert.equal((await first.profile).nickname, 'Second');

      // Both change it. The first phone is later, but saves first.
      second.network = 'offline';
      await app.shopService.equipItem('card_backs', 'card_back_classic');
      await second.save();
      await pause();
      await first.app.shopService.equipItem('card_backs', CYBER);
      await first.save();
      second.network = 'online';
      await second.refresh();
      assert.equal((await second.items()).equippedItems.card_backs, CYBER);
      assert.equal(online().inventory.equipped.card_back, CYBER);
    });

    test('sound and snow stay different on every phone', async () => {
      const first = await openRichPhone();
      await first.app.settingsService.updateSettings({ sfxEnabled: false, bgmEnabled: false, autoPass: false });
      await first.save();
      const second = await openPhone();
      await second.signIn(ANNA);
      const settings = await second.app.settingsService.getSettings();
      assert.equal(settings.sfxEnabled, true);
      assert.equal(settings.bgmEnabled, true);
      assert.equal(settings.autoPass, false);
      assert.ok(!JSON.stringify(online()).includes('Enabled":false'));
    });

    test('signing out on one phone does not end the login of the other', async () => {
      const first = await openRichPhone();
      await first.signOut();
      assert.deepEqual(cloud.logoutScopes, ['local']);
    });

    test('the tutorial reward and the daily coins from bots do not start again on the second phone', async () => {
      const first = await openPhone();
      await first.app.tutorialService.completeTutorialAndClaimReward();
      await first.service.awardMatchRewards(true, { matchId: 'bot-1', isBotMatch: true } as any);
      const today = await first.service.getDailyBotEarnings();
      await first.signIn(ANNA);
      const { coins } = await first.profile;

      const second = await openPhone();
      await second.signIn(ANNA);
      assert.equal(await second.app.tutorialService.hasCompletedTutorial(), true);
      assert.equal((await second.app.tutorialService.completeTutorialAndClaimReward()).awarded, false);
      assert.deepEqual(await second.service.getDailyBotEarnings(), today);
      assert.equal((await second.profile).coins, coins);
    });
  });

  describe('the login has ended', () => {
    test('nothing is sent as a visitor, the player is asked, and signing in again saves everything', async () => {
      const phone = await openRichPhone();
      phone.loseLogin();
      cloud.endAllLogins();
      await phone.open();
      cloud.requests = [];
      for (let match = 0; match < 5; match++) await phone.win();
      await phone.buy(CRIMSON);
      await phone.save();
      assert.equal(phone.status.state, 'sign_in_needed');
      assert.equal(cloud.requests.length, 0);
      assert.ok(errors.some((line) => line.startsWith('[CloudSave]')), 'the reason is in the log');

      const before = await phone.profile;
      const after = await phone.signIn(ANNA);
      assert.equal(after.coins, before.coins);
      assert.equal(after.stats.gamesPlayed, 5);
      assert.equal(phone.status.state, 'saved');
      assert.equal(online().coins, before.coins);
      assert.equal(online().games_played, 5);
      assert.deepEqual(online().inventory.owned, [CRIMSON]);
    });

    test('signing out asks first, and "Sign out anyway" keeps everything for the next sign-in', async () => {
      const phone = await openRichPhone();
      phone.loseLogin();
      cloud.endAllLogins();
      await phone.open();
      await phone.win(75);
      await phone.buy(GG);
      const before = await phone.profile;
      const question = await phone.signOut();
      assert.deepEqual(question, { isSaved: false, isLoginNeeded: true, onlyItems: false });

      const guest = await phone.profile;
      assert.equal(guest.isGuest, true);
      assert.equal(guest.coins, 250);
      assert.ok(!(await phone.items()).ownedItemIds.includes(GG));

      // Even after the app was closed
      await phone.open();
      const after = await phone.signIn(ANNA);
      assert.equal(after.coins, before.coins);
      assert.equal(after.gems, before.gems);
      assert.equal(after.level, before.level);
      assert.equal(after.currentXp, before.currentXp);
      assert.equal(after.stats.wins, 1);
      assert.ok((await phone.items()).ownedItemIds.includes(GG));
      assert.equal(online().coins, before.coins);
      assert.equal(phone.disk.get('@rivalcard:kept_progress'), '{}');
    });

    test('progress kept on this phone is added to what another phone did in the meantime', async () => {
      const first = await openRichPhone();
      const second = await openPhone();
      await second.signIn(ANNA);
      first.network = 'offline';
      await first.service.addCurrency(500, 0);
      const { isSaved, isLoginNeeded } = await first.signOut();
      assert.deepEqual({ isSaved, isLoginNeeded }, { isSaved: false, isLoginNeeded: false });
      await second.service.deductCurrency(3_000, 0);
      await second.save();
      first.network = 'online';
      assert.equal((await first.signIn(ANNA)).coins, 20_000 + 500 - 3_000);
      assert.equal(online().coins, 17_500);
    });

    test('a login that is only old is renewed, and the reward in that moment stays', async () => {
      const phone = await openRichPhone();
      phone.ageLogin();
      await phone.win(60);
      await phone.save();
      assert.equal(phone.status.state, 'saved');
      assert.equal((await phone.profile).coins, 20_060);
      assert.equal(online().coins, 20_060);
    });
  });

  describe('bad internet', () => {
    test('a save whose answer got lost is not counted twice, also after a restart', async () => {
      const phone = await openRichPhone(1_000);
      phone.network = 'answers_lost';
      await phone.service.addCurrency(100, 0);
      await phone.save();
      assert.equal(online().coins, 1_100, 'it did arrive');
      assert.equal(phone.status.state, 'waiting');
      phone.network = 'offline';
      await phone.open();
      await phone.service.addCurrency(10, 0);
      await phone.service.deductCurrency(200, 0);
      phone.network = 'online';
      await phone.save();
      assert.equal(online().coins, 910);
      assert.equal((await phone.profile).coins, 910);
    });

    test('an old request that arrives late changes nothing', async () => {
      const phone = await openRichPhone(1_000);
      phone.network = 'late';
      await phone.service.addCurrency(5, 0);
      await phone.save();
      phone.network = 'online';
      await phone.service.addCurrency(100, 0);
      await phone.save();
      assert.equal(online().coins, 1_105);
      assert.ok(phone.delayed.length > 0);
      for (const arrive of phone.delayed) await arrive();
      assert.equal(online().coins, 1_105);
    });

    test('coins spent without internet stay spent after a restart', async () => {
      const phone = await openRichPhone(1_000);
      phone.network = 'offline';
      await phone.service.deductCurrency(900, 0);
      await phone.save();
      await phone.open();
      phone.network = 'online';
      assert.equal((await phone.refresh()).coins, 100);
      assert.equal(online().coins, 100);
    });

    test('it says "saved" only when it is true, and tries again by itself', async () => {
      const phone = await openRichPhone();
      const states: string[] = [];
      phone.service.subscribeCloudStatus(({ state }) => states.push(state));
      phone.network = 'offline';
      await phone.win();
      await phone.save();
      assert.equal(phone.status.state, 'waiting');
      assert.ok(phone.status.failures >= 1);
      assert.ok((phone.service as any).saveTimer, 'the next try is planned');
      phone.network = 'online';
      await phone.win();
      // The app does this by itself, less than half a second after a change
      await pause(550);
      assert.equal(phone.status.state, 'saved');
      assert.deepEqual([states[0], states.at(-1)], ['saved', 'saved']);
      assert.ok(states.includes('waiting'));
      assert.equal(online().games_played, 2);
    });

    test('many changes at once become few saves', async () => {
      const phone = await openRichPhone();
      cloud.requests = [];
      for (let i = 0; i < 6; i++) await phone.service.addCurrency(1, 0);
      await pause(550);
      assert.equal(cloud.saves.length, 1);
      assert.equal(online().coins, 20_006);
      cloud.requests = [];
      await phone.save();
      assert.equal(cloud.requests.length, 0, 'nothing new, so nothing is sent');
    });

    test('private data never gets into the log', async () => {
      const phone = await openRichPhone();
      cloud.missingColumns = ['nickname'];
      await phone.win();
      await phone.save();
      assert.ok(errors.length > 0);
      for (const line of errors) assert.ok(!line.includes('@example.com') && !line.includes(ANNA), line);
    });
  });

  describe('accounts and guests', () => {
    test('another account on the same phone: nothing is mixed and nothing is lost', async () => {
      const phone = await openRichPhone();
      phone.network = 'offline';
      await phone.win(90);
      await phone.buy(CRIMSON);
      await phone.save();
      const anna = await phone.profile;
      phone.network = 'online';
      cloud.endAllLogins();

      // Ben signs in directly, without a sign-out in between
      cloud.saveFromOldVersion(BEN, { nickname: 'Ben', level: 2, current_xp: 5, coins: 40, gems: 1, unlocked_avatars: ['fox', 'bot'] });
      const ben = await phone.signIn(BEN);
      assert.equal(ben.coins, 40);
      assert.equal(ben.nickname, 'Ben');
      assert.equal(ben.stats.gamesPlayed, 0);
      assert.ok(!(await phone.items()).ownedItemIds.includes(CRIMSON));
      assert.deepEqual(online(BEN).inventory.owned ?? [], []);

      const annaAgain = await phone.signIn(ANNA);
      assert.equal(annaAgain.coins, anna.coins);
      assert.equal(annaAgain.stats.gamesPlayed, 1);
      assert.ok((await phone.items()).ownedItemIds.includes(CRIMSON));
      assert.equal(online(ANNA).coins, anna.coins);
      assert.equal(online(BEN).coins, 40);
    });

    test('closing the app at any moment of a sign-in or sign-out loses nothing', async () => {
      const phone = await openRichPhone();
      phone.network = 'offline';
      await phone.buy(CRIMSON);
      await phone.win(90);
      await phone.save();
      phone.network = 'online';
      const { coins } = await phone.profile;
      const row = online();
      const start = new Map(phone.disk);

      for (const action of ['sign out', 'other account'] as const) {
        for (let writes = 1; ; writes += 3) {
          cloud.rows = new Map([[ANNA, row]]);
          const crashed = new Phone(cloud, Object.fromEntries(start));
          crashed.network = 'offline';
          await crashed.open();
          crashed.network = 'online';
          crashed.writesLeft = writes;
          const running = action === 'sign out' ? crashed.app.signOutNativeGoogle() : crashed.signIn(BEN);
          await running.catch(() => {});
          const isComplete = crashed.writesLeft > 0;
          crashed.writesLeft = Infinity;
          crashed.network = 'online';
          await crashed.open();
          const anna = await crashed.signIn(ANNA);
          assert.equal(anna.coins, coins, `${action}, closed after ${writes} writes`);
          assert.ok((await crashed.items()).ownedItemIds.includes(CRIMSON), `${action}, closed after ${writes} writes`);
          crashed.close();
          if (isComplete) break;
        }
      }
    });

    test('a guest sends nothing, and brings everything into a new account', async () => {
      const phone = await openPhone();
      await phone.service.addCurrency(9_000, 40);
      await phone.win(10);
      await phone.buy(CRIMSON);
      await phone.app.settingsService.updateSetting('autoPass', false);
      await phone.save();
      assert.equal(phone.status.state, 'guest');
      assert.equal(cloud.requests.length, 0);

      const guest = await phone.profile;
      const player = await phone.signIn(ANNA);
      assert.equal(player.coins, guest.coins);
      assert.equal(player.stats.wins, 1);
      assert.equal(online().coins, guest.coins);
      assert.deepEqual(online().inventory.owned, [CRIMSON]);
      assert.equal(online().inventory.play.autoPass, false);
    });

    test('a guest with items signs in to an account with other items: both are kept', async () => {
      const first = await openRichPhone();
      await first.buy(CYBER);
      await first.save();
      const second = await openPhone();
      await second.service.addCurrency(1_500, 0);
      await second.buy(THINKING);
      const player = await second.signIn(ANNA);
      assert.equal(player.coins, 20_000, 'the coins of the account, never the sum');
      const { ownedItemIds } = await second.items();
      assert.ok(ownedItemIds.includes(CYBER) && ownedItemIds.includes(THINKING));
      assert.deepEqual(online().inventory.owned, [CYBER, THINKING].sort());
    });

    test('signing in without an answer keeps both sides, and puts them together later', async () => {
      const first = await openRichPhone();
      await first.save();
      const second = await openPhone();
      await second.win(30);
      const realFetch = (second.app.supabase as any).rest.fetch;
      (second.app.supabase as any).rest.fetch = async () => {
        throw new TypeError('Network request failed');
      };
      const waiting = await second.signIn(ANNA);
      assert.equal(waiting.isGuest, false);
      assert.equal(waiting.coins, 280);
      assert.equal(second.status.state, 'waiting');
      assert.equal(online().coins, 20_000, 'the online save is not touched');
      (second.app.supabase as any).rest.fetch = realFetch;
      await second.open();
      assert.equal((await second.profile).coins, 20_000);
      assert.equal((await second.profile).stats.gamesPlayed, 1);
    });

    test('deleting the account removes everything, and a second phone cannot bring it back', async () => {
      const first = await openRichPhone();
      await first.buy(CRIMSON);
      await first.save();
      const second = await openPhone();
      await second.signIn(ANNA);
      await second.win();
      await first.service.deleteAccount();
      await second.win();
      await second.save();
      assert.equal(cloud.rows.has(ANNA), false);
      assert.equal(second.status.state, 'sign_in_needed');
      assert.equal((await first.profile).coins, 250);
      assert.deepEqual((await first.items()).ownedItemIds, ['card_back_classic']);
      assert.ok(!(first.disk.get('@rivalcard:kept_progress') ?? '').includes(ANNA));
      assert.equal((await first.signIn('anna-new')).coins, 250);
    });

    test('signing out without internet really ends the login on this phone', async () => {
      const phone = await openRichPhone();
      phone.network = 'offline';
      phone.ageLogin();
      await phone.signOut();
      assert.equal(phone.disk.has(phone.loginKey), false);
      phone.network = 'online';
      await phone.open();
      assert.equal((await phone.profile).isGuest, true);
    });

    test('an answer that comes after signing out does not touch the guest', async () => {
      const phone = await openRichPhone();
      await phone.win();
      const saving = phone.service.flushCloudSave();
      await phone.app.signOutNativeGoogle();
      await saving;
      await phone.save();
      const guest = await phone.profile;
      assert.equal(guest.isGuest, true);
      assert.equal(guest.coins, 250);
      assert.equal(phone.status.state, 'guest');
      assert.equal((await phone.signIn(ANNA)).stats.gamesPlayed, 1);
    });
  });

  describe('without the new column (08 is not applied)', () => {
    test('the rest is saved, items stay on the phone, and are uploaded when the column is there', async () => {
      cloud.hasInventoryColumn = false;
      const phone = await openRichPhone();
      await phone.buy(CRIMSON);
      await phone.save();
      assert.equal(online().coins, 12_000);
      assert.equal('inventory' in online() && online().inventory.owned !== undefined, false);
      assert.deepEqual({ ...phone.status, failures: 0 }, { state: 'saved', areItemsWaiting: true, failures: 0 });
      await phone.open();
      assert.ok((await phone.items()).ownedItemIds.includes(CRIMSON));

      cloud.hasInventoryColumn = true;
      cloud.rows.set(ANNA, { ...online(), inventory: {} });
      await phone.open();
      await phone.save();
      assert.deepEqual(online().inventory.owned, [CRIMSON]);
      assert.equal(phone.status.areItemsWaiting, false);
      assert.equal((await phone.profile).coins, 12_000);
    });

    test('signing out warns about the items and keeps them for the next sign-in', async () => {
      cloud.hasInventoryColumn = false;
      const phone = await openRichPhone();
      await phone.buy(CRIMSON);
      await phone.buy(GG);
      assert.deepEqual(await phone.signOut(), { isSaved: false, isLoginNeeded: false, onlyItems: true });
      assert.deepEqual((await phone.items()).ownedItemIds, ['card_back_classic']);
      const profile = await phone.signIn(ANNA);
      const { ownedItemIds, equippedItems } = await phone.items();
      assert.ok(ownedItemIds.includes(CRIMSON) && ownedItemIds.includes(GG));
      assert.equal(equippedItems.card_backs, CRIMSON);
      assert.equal(profile.coins, 20_000 - 8_000 - 3_200);
    });

    test('two phones without the column never lose coins', async () => {
      cloud.hasInventoryColumn = false;
      const first = await openRichPhone(1_000);
      const second = await openPhone();
      await second.signIn(ANNA);
      await first.service.addCurrency(100, 0);
      await second.service.deductCurrency(50, 0);
      await first.save();
      await second.save();
      await first.refresh();
      assert.equal(online().coins, 1_050);
      assert.equal((await first.profile).coins, 1_050);
    });

    test('an online value the server refuses does not stop level and coins', async () => {
      const phone = await openRichPhone();
      const updated_at = new Date(Date.now() + 5).toISOString();
      cloud.rows.set(ANNA, { ...online(), updated_at, inventory: { v: 9, future: 'x'.repeat(8_300) } });
      await phone.win(70);
      await phone.buy(GG);
      await phone.save();
      assert.equal(online().coins, 20_070 - 3_200);
      assert.equal(phone.status.state, 'saved');
      assert.equal(phone.status.areItemsWaiting, true);
      assert.ok((await phone.items()).ownedItemIds.includes(GG));
    });
  });

  describe('old and new versions together', () => {
    const INVENTORY = '@rivalcard:inventory';
    /** What versionCode 7 and 8 leave on the phone. */
    const oldDisk = (profile: object, more: Record<string, string> = {}): Record<string, string> => {
      const json = JSON.stringify({
        id: ANNA,
        nickname: 'Anna',
        avatarId: 'panda',
        unlockedAvatars: ['fox', 'bot', 'panda'],
        level: 6,
        currentXp: 120,
        xpToNextLevel: 600,
        coins: 900,
        gems: 30,
        stats: { gamesPlayed: 20, wins: 12, losses: 8, winRate: 60, winStreak: 2, bestStreak: 5, rivalCalls: 3 },
        isGuest: false,
        email: 'anna@example.com',
        ...profile,
      });
      return {
        '@rivalcard:player_profile': json,
        '@rival_card_guest_player_profile_v1': json,
        '@rival_card_profile': json,
        ...more,
      };
    };

    const ROW = {
      nickname: 'Anna', avatar_id: 'panda', unlocked_avatars: ['fox', 'bot', 'panda'], level: 6, current_xp: 120,
      xp_to_next_level: 600, coins: 900, gems: 30, games_played: 20, wins: 12, losses: 8, win_streak: 2,
      best_streak: 5, rival_calls: 3,
    };
    const ITEMS = JSON.stringify({
      ownedItemIds: ['card_back_classic', CRIMSON, GG],
      equippedItems: { card_backs: CRIMSON, emotes: GG },
    });

    /** The first start of the new version, with the login of the old one still on the phone. */
    const update = async (disk: Record<string, string>) => {
      const phone = await new Phone(cloud, disk).openWithLogin(ANNA);
      await phone.save();
      return phone;
    };

    test('from versionCode 7: progress that never reached the server is kept, and items are uploaded', async () => {
      cloud.saveFromOldVersion(ANNA, { ...ROW, level: 4, current_xp: 75, coins: 80, gems: 10, games_played: 9, wins: 5 });
      const phone = await update(oldDisk({}, { [INVENTORY]: ITEMS }));
      const profile = await phone.profile;
      assert.deepEqual([profile.level, profile.currentXp, profile.coins, profile.gems], [6, 120, 900, 30]);
      assert.equal(profile.stats.gamesPlayed, 20);
      assert.equal(online().coins, 900);
      assert.equal(online().level, 6);
      assert.deepEqual(online().inventory.owned, [CRIMSON, GG].sort());
      assert.equal((await phone.items()).equippedItems.card_backs, CRIMSON);
    });

    test('from versionCode 8: a save that failed is sent now', async () => {
      cloud.saveFromOldVersion(ANNA, { ...ROW, coins: 500, games_played: 15 });
      await update(
        oldDisk({}, {
          '@rivalcard:pending_cloud_sync': '1',
          '@rivalcard:last_synced_user_id': ANNA,
          '@rivalcard:local_profile_updated_at': String(Date.now() - 60_000),
        })
      );
      assert.equal(online().coins, 900);
      assert.equal(online().games_played, 20);
    });

    test('from versionCode 8 without open saves: coins spent on another phone stay spent', async () => {
      cloud.saveFromOldVersion(ANNA, { ...ROW, coins: 100, games_played: 22, wins: 13 });
      const phone = await update(
        oldDisk({}, {
          '@rivalcard:last_synced_user_id': ANNA,
          '@rivalcard:local_profile_updated_at': String(Date.now() - 3_600_000),
        })
      );
      assert.equal((await phone.profile).coins, 100);
      assert.equal(online().coins, 100);
    });

    test('from versionCode 8 with a login that has ended: the affected players get everything back', async () => {
      cloud.saveFromOldVersion(ANNA, { ...ROW, level: 4, current_xp: 75, coins: 80, gems: 10, games_played: 9, wins: 5 });
      const phone = await openPhone(
        oldDisk({}, {
          [INVENTORY]: ITEMS,
          '@rivalcard:pending_cloud_sync': '1',
          '@rivalcard:last_synced_user_id': ANNA,
          '@rivalcard:local_profile_updated_at': String(Date.now()),
        })
      );
      assert.equal(phone.status.state, 'sign_in_needed');
      const question = await phone.signOut();
      assert.equal(question.isSaved, false);
      const profile = await phone.signIn(ANNA);
      assert.deepEqual([profile.level, profile.currentXp, profile.coins, profile.gems], [6, 120, 900, 30]);
      assert.ok((await phone.items()).ownedItemIds.includes(CRIMSON));
      assert.equal(online().level, 6);
    });

    test('a guest of an old version stays a guest with everything', async () => {
      const phone = await openPhone(oldDisk({ id: 'guest-1', isGuest: true, email: undefined }, { [INVENTORY]: ITEMS }));
      const guest = await phone.profile;
      assert.deepEqual([guest.isGuest, guest.level, guest.coins], [true, 6, 900]);
      const player = await phone.signIn(ANNA);
      assert.deepEqual([player.level, player.coins], [6, 900]);
      assert.deepEqual(online().inventory.owned, [CRIMSON, GG].sort());
    });

    test('an old version on a second phone leaves the items alone, also when it writes an old state back', async () => {
      const phone = await openRichPhone();
      await phone.buy(CRIMSON);
      await phone.win(200);
      await phone.save();
      const { coins, stats, level, currentXp } = await phone.profile;
      const items = online().inventory;

      cloud.saveFromOldVersion(ANNA, { ...ROW, level: 1, current_xp: 0, coins: 300, games_played: 0, wins: 0 });
      assert.deepEqual(online().inventory, items);
      const after = await phone.refresh();
      assert.equal(after.coins, coins, 'an old state is not real spending');
      assert.deepEqual([after.level, after.currentXp, after.stats.gamesPlayed], [level, currentXp, stats.gamesPlayed]);
      assert.equal(online().games_played, 1);
      assert.deepEqual(online().inventory.owned, [CRIMSON]);
    });

    test('an empty online value never deletes items', async () => {
      const phone = await openRichPhone();
      await phone.buy(CRIMSON);
      await phone.save();
      cloud.rows.set(ANNA, { ...online(), inventory: {} });
      await phone.refresh();
      assert.ok((await phone.items()).ownedItemIds.includes(CRIMSON));
      assert.deepEqual(online().inventory.owned, [CRIMSON]);
      assert.equal((await phone.items()).equippedItems.card_backs, CRIMSON);
    });

    test('items and fields of a later version stay in the online save', async () => {
      const phone = await openRichPhone();
      await phone.buy(CRIMSON);
      await phone.save();
      const future = {
        ...online().inventory,
        v: 2,
        owned: [CRIMSON, 'table_theme_moon'],
        equipped: { card_back: 'card_back_future', emote: '', table: 'table_theme_moon' },
        chosen_at: { ...online().inventory.chosen_at, card_back: Date.now() + 1_000 },
        quests: { daily: 3 },
      };
      cloud.rows.set(ANNA, { ...online(), updated_at: new Date(Date.now() + 5).toISOString(), inventory: future });
      await phone.refresh();
      await phone.win();
      await phone.save();
      const { v, owned, equipped, quests } = online().inventory;
      assert.equal(v, 2);
      assert.deepEqual(owned, [CRIMSON, 'table_theme_moon']);
      assert.deepEqual(equipped, { card_back: 'card_back_future', emote: '', table: 'table_theme_moon' });
      assert.deepEqual(quests, { daily: 3 });
    });

    test('works on a server without the newer columns', async () => {
      cloud.missingColumns = ['unlocked_avatars', 'losses', 'best_streak', 'rival_calls'];
      cloud.hasInventoryColumn = false;
      const phone = await openRichPhone();
      await phone.win(5);
      await phone.save();
      assert.equal(online().coins, 20_005);
      assert.equal(phone.status.state, 'saved');
    });
  });
});
