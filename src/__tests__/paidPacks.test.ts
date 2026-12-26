// src/__tests__/paidPacks.test.ts - Coin and gem packs bought with real money arrive exactly once, whatever happens
import { afterEach, beforeEach, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { closeAllPhones, FakeCloud, pause, Phone } from './helpers/cloudKit';
import { FakePlay } from './helpers/fakePlay';

const ANNA = 'anna';
const BEN = 'ben';
const COINS = 'rivalcard_coins_1500';
const GEMS = 'rivalcard_gems_130';

describe('Paid coin and gem packs', () => {
  let cloud: FakeCloud;
  let play: FakePlay;

  beforeEach(() => {
    cloud = new FakeCloud();
    play = new FakePlay();
    mock.method(console, 'error', () => {});
    mock.method(console, 'warn', () => {});
  });
  afterEach(() => {
    closeAllPhones();
    mock.restoreAll();
  });

  const openPhone = () => new Phone(cloud).open();
  const balance = async (phone: Phone) => {
    const { coins, gems } = await phone.profile;
    return [coins, gems];
  };
  const online = (userId = ANNA) => [cloud.rows.get(userId)!.coins, cloud.rows.get(userId)!.gems];
  const restart = (phone: Phone) => play.restart(phone);
  const payAndCloseApp = (phone: Phone, productId: string) => play.payAndCloseApp(phone, productId);

  test('a normal purchase: stored first, then finished with Google Play, then saved online', async () => {
    const phone = await openPhone();
    await phone.signIn(ANNA);
    const { iap } = await play.connect(phone);
    let onDisk: any;
    play.onFinish = () => {
      onDisk = JSON.parse(phone.disk.get('@rivalcard:player_profile')!);
    };
    const result = await iap.purchaseIapProduct(GEMS);
    assert.deepEqual([result.success, result.gemsAwarded], [true, 130]);
    assert.equal(play.purchases[0].buyerId, ANNA);
    assert.equal(onDisk.gems, 140, 'the gems were on the disk before the purchase was finished');
    assert.equal(onDisk.pay.credited.length, 1);
    await phone.save();
    assert.deepEqual(online(), [250, 140]);
    assert.equal(cloud.rows.get(ANNA)!.inventory.paid.length, 1);
  });

  for (const isGuest of [true, false]) {
    const who = isGuest ? 'guest' : 'signed in';

    test(`the app closes in the middle: the pack arrives at the next start, once (${who})`, async () => {
      const phone = await openPhone();
      if (!isGuest) await phone.signIn(ANNA);
      await payAndCloseApp(phone, GEMS);
      await restart(phone);
      assert.deepEqual(await balance(phone), [250, 140]);
      assert.equal(play.purchases[0].state, 'consumed');
      await restart(phone);
      assert.deepEqual(await balance(phone), [250, 140], 'not again after another restart');
    });

    test(`a slow payment gives nothing until it is paid (${who})`, async () => {
      const phone = await openPhone();
      if (!isGuest) await phone.signIn(ANNA);
      play.payment = 'slow';
      const store = await play.connect(phone);
      const result = await store.iap.purchaseIapProduct(COINS);
      assert.deepEqual([result.success, result.pending], [false, true]);
      await store.iap.restoreIapPurchases();
      await restart(phone);
      assert.deepEqual(await balance(phone), [250, 10]);

      play.purchases[0].state = 'purchased';
      const { iap, send } = await restart(phone);
      // Google Play can also send it by itself, at the same time
      send(play.receiptOf(play.purchases[0]));
      send(play.receiptOf(play.purchases[0]));
      await iap.restoreIapPurchases();
      await pause(20);
      assert.deepEqual(await balance(phone), [1_750, 10]);
    });
  }

  test('a full phone storage: nothing is finished, and the pack arrives when there is space again', async () => {
    const phone = await openPhone();
    await payAndCloseApp(phone, GEMS);
    await phone.open();
    const { iap } = await play.connect(phone);
    phone.writesLeft = 0;
    assert.equal((await iap.deliverWaitingPacks())[0].success, false);
    assert.deepEqual(await balance(phone), [250, 10], 'the game does not show gems it could not store');
    await iap.deliverWaitingPacks();
    assert.equal(play.purchases[0].state, 'purchased', 'not finished, so Google Play still has it');
    phone.writesLeft = Infinity;
    await iap.deliverWaitingPacks();
    assert.deepEqual([await balance(phone), play.purchases[0].state], [[250, 140], 'consumed']);
  });

  test('Restore gives a waiting pack once, and never one that was added before', async () => {
    const phone = await openPhone();
    await payAndCloseApp(phone, GEMS);
    await phone.open();
    const { iap } = await play.connect(phone);
    assert.match((await iap.restoreIapPurchases()).message, /\+130 Gems/);
    assert.match((await iap.restoreIapPurchases()).message, /No previous/);
    assert.deepEqual(await balance(phone), [250, 140]);

    // Added, but Google Play did not take the "finished"
    play.isFinishBroken = true;
    await iap.purchaseIapProduct(COINS);
    assert.equal(play.purchases[1].state, 'purchased');
    await Promise.all([iap.restoreIapPurchases(), iap.restoreIapPurchases(), iap.deliverWaitingPacks()]);
    assert.deepEqual(await balance(phone), [1_750, 140]);
    play.isFinishBroken = false;
    assert.equal((await iap.purchaseIapProduct(COINS)).alreadyProcessed, true, 'finished now, and nothing is paid');
    assert.equal((await iap.purchaseIapProduct(COINS)).coinsAwarded, 1_500, 'then it can be bought again');
    assert.deepEqual(await balance(phone), [3_250, 140]);
  });

  test('buying again while a pack is waiting delivers it instead of "already owned"', async () => {
    const phone = await openPhone();
    await payAndCloseApp(phone, GEMS);
    await phone.open();
    const { iap } = await play.connect(phone);
    assert.equal((await iap.purchaseIapProduct(GEMS)).gemsAwarded, 130);
    assert.deepEqual([await balance(phone), play.purchases.length], [[250, 140], 1]);
  });

  test('a double tap opens one payment', async () => {
    const phone = await openPhone();
    const { iap } = await play.connect(phone);
    const results = await Promise.all([iap.purchaseIapProduct(GEMS), iap.purchaseIapProduct(GEMS), iap.purchaseIapProduct(COINS)]);
    assert.deepEqual(results.map(({ success }) => success), [true, false, false]);
    assert.deepEqual([play.windows, await balance(phone)], [1, [250, 140]]);
  });

  test('signed out, bought as a guest, signed in again: the pack is added to the account, once', async () => {
    const phone = await openPhone();
    await phone.signIn(ANNA);
    await phone.service.addCurrency(4_750, 190);
    await phone.signOut();
    const { iap } = await play.connect(phone);
    await iap.purchaseIapProduct(COINS);
    await iap.purchaseIapProduct(GEMS);
    await phone.signIn(ANNA);
    assert.deepEqual([await balance(phone), online()], [[6_500, 330], [6_500, 330]]);
    for (let round = 0; round < 3; round++) {
      await phone.signOut();
      assert.deepEqual(await balance(phone), [250, 10], 'the guest does not keep them');
      await phone.signIn(ANNA);
      assert.deepEqual(await balance(phone), [6_500, 330]);
    }
  });

  test('the free coins of a guest keep their rule, and only the rest of a pack moves', async () => {
    const phone = await openPhone();
    await phone.signIn(ANNA);
    await phone.service.addCurrency(4_750, 0);
    await phone.signOut();
    const { iap } = await play.connect(phone);
    await phone.win(300);
    await iap.purchaseIapProduct(COINS);
    // 550 free and 1,500 paid coins: 1,200 spent, 850 left. Then 100 free ones are won.
    await phone.buy('emote_thinking');
    await phone.win(100);
    await phone.signIn(ANNA);
    assert.deepEqual(await balance(phone), [5_850, 10]);
    assert.ok((await phone.items()).ownedItemIds.includes('emote_thinking'));
  });

  test('a guest pack also survives a sign-in without internet and a restart', async () => {
    const phone = await openPhone();
    await phone.signIn(ANNA);
    await phone.service.addCurrency(4_750, 0);
    await phone.signOut();
    await (await play.connect(phone)).iap.purchaseIapProduct(COINS);
    await phone.service.migrateAndLinkGuestAccount({ id: ANNA });
    assert.equal((await phone.profile).isGuest, false);
    await restart(phone);
    await phone.signIn(ANNA);
    assert.deepEqual([await balance(phone), online()], [[6_500, 10], [6_500, 10]]);
  });

  test('a guest pack without a real receipt does not move into the account', async () => {
    const phone = await openPhone();
    await phone.signIn(ANNA);
    await phone.signOut();
    await (await play.connect(phone)).iap.purchaseIapProduct(COINS);
    phone.close();
    for (const [key, value] of phone.disk) {
      // Somebody edits the saved data and makes the pack bigger, or invents one
      if (!value.includes('"packs":[{')) continue;
      const stored = JSON.parse(value);
      stored.coins += 90_000;
      stored.pay.packs.push({ key: 'made-up', coins: 90_000, gems: 0 });
      phone.disk.set(key, JSON.stringify(stored));
    }
    await phone.open();
    await play.connect(phone);
    await phone.signIn(ANNA);
    assert.deepEqual(await balance(phone), [1_750, 10]);
  });

  test('two accounts on one phone: a waiting pack goes only to the one who bought it', async () => {
    const phone = await openPhone();
    await phone.signIn(ANNA);
    await payAndCloseApp(phone, GEMS);
    await phone.open();
    await phone.signOut();
    const { iap } = await play.connect(phone);
    assert.equal((await iap.deliverWaitingPacks())[0].success, false, 'not for the guest');
    await phone.signIn(BEN);
    await iap.deliverWaitingPacks();
    await iap.restoreIapPurchases();
    assert.deepEqual(await balance(phone), [250, 10], 'not for Ben');
    assert.equal(play.purchases[0].state, 'purchased', 'and not finished, so it is not lost');
    await phone.signOut();
    await phone.signIn(ANNA);
    await pause(30);
    assert.deepEqual([await balance(phone), play.purchases[0].state], [[250, 140], 'consumed'], 'Anna gets it by signing in');
  });

  test('one receipt used again by a second account on the same phone gives nothing', async () => {
    const phone = await openPhone();
    const store = await play.connect(phone);
    await store.iap.purchaseIapProduct(GEMS);
    const receipt = play.receiptOf({ ...play.purchases[0], state: 'purchased' });
    await phone.signIn(ANNA);
    assert.deepEqual(await balance(phone), [250, 140]);
    await phone.signOut();
    phone.disk.delete('@rivalcard:iap_processed_tx_ids');
    await phone.open();
    const { iap, send } = await play.connect(phone, () => [receipt, receipt]);
    for (const userId of [null, BEN, ANNA]) {
      if (userId) await phone.signIn(userId);
      send(receipt);
      await iap.deliverWaitingPacks();
      await iap.restoreIapPurchases();
      await pause(10);
      assert.deepEqual(await balance(phone), userId === ANNA ? [250, 140] : [250, 10], `${userId ?? 'guest'}`);
      if (userId) await phone.signOut();
    }
  });

  test('two phones with one account: both find the same pack, and it counts once', async () => {
    const [first, second] = [await openPhone(), await openPhone()];
    await first.signIn(ANNA);
    await second.signIn(ANNA);
    await payAndCloseApp(first, GEMS);
    await first.open();
    const waiting = play.receiptOf(play.purchases[0]);
    const stores = [await play.connect(first, () => [waiting]), await play.connect(second, () => [waiting])];
    // The second phone has no internet, but Google Play on it still remembers the open purchase
    second.network = 'offline';
    for (const { iap } of stores) await iap.deliverWaitingPacks();
    await first.save();
    await second.service.addCurrency(7, 0);
    second.network = 'online';
    await second.refresh();
    await first.refresh();
    assert.deepEqual([await balance(first), await balance(second), online()], [[257, 140], [257, 140], [257, 140]]);
    for (const { iap } of stores) await iap.deliverWaitingPacks();
    await second.refresh();
    assert.deepEqual([await balance(second), online()], [[257, 140], [257, 140]]);

    // A new phone, or the same one after its data was cleared, learns it from the online save
    const third = await openPhone();
    await third.signIn(ANNA);
    await (await play.connect(third, () => [waiting])).iap.deliverWaitingPacks();
    assert.deepEqual(await balance(third), [257, 140]);
  });

  test('two phones as guests: only the phone that paid gets the pack', async () => {
    const [first, second] = [await openPhone(), await openPhone()];
    await payAndCloseApp(first, GEMS);
    const waiting = play.receiptOf(play.purchases[0]);
    await (await play.connect(second, () => [waiting])).iap.deliverWaitingPacks();
    assert.deepEqual(await balance(second), [250, 10]);
    await restart(first);
    assert.deepEqual(await balance(first), [250, 140]);
  });

  test('a save whose answer got lost does not add the pack twice', async () => {
    const phone = await openPhone();
    await phone.signIn(ANNA);
    phone.network = 'answers_lost';
    await (await play.connect(phone)).iap.purchaseIapProduct(COINS);
    await phone.save();
    phone.network = 'online';
    await restart(phone);
    await phone.refresh();
    assert.deepEqual([await balance(phone), online()], [[1_750, 10], [1_750, 10]]);
  });

  test('bought without internet to the online save, signed out, signed in again: still there once', async () => {
    const phone = await openPhone();
    await phone.signIn(ANNA);
    phone.network = 'offline';
    const { iap } = await play.connect(phone);
    await iap.purchaseIapProduct(COINS);
    await phone.signOut();
    await iap.purchaseIapProduct(GEMS);
    phone.network = 'online';
    await phone.signIn(ANNA);
    assert.deepEqual([await balance(phone), online()], [[1_750, 140], [1_750, 140]]);
  });

  test('fake receipts never give a pack, on every way in', async () => {
    const phone = await openPhone();
    await phone.signIn(ANNA);
    const real = { token: 'real', productId: COINS, buyerId: ANNA, state: 'purchased' as const };
    const unsigned = { ...play.receiptOf(real), dataAndroid: null, signatureAndroid: null };
    const fakes = {
      forged: play.receiptOf(real, { forged: true }),
      unsigned,
      'another product': { ...play.receiptOf(real), productId: GEMS },
      'another game': play.receiptOf(real, { changes: { packageName: 'com.other.game' } }),
      'not paid yet': play.receiptOf(real, { changes: { purchaseState: 4 } }),
      'without a token': play.receiptOf(real, { changes: { purchaseToken: undefined } }),
    };
    for (const [name, fake] of Object.entries(fakes)) {
      const { iap, send } = await play.connect(phone, () => [fake]);
      send(fake);
      await iap.deliverWaitingPacks();
      await iap.restoreIapPurchases();
      await pause(10);
      assert.deepEqual(await balance(phone), [250, 10], name);
    }
  });

  test('packs that versionCode 7 and 8 added are not added again', async () => {
    const phone = await openPhone();
    await phone.signIn(ANNA);
    const old = play.receiptOf({ token: 'old', productId: COINS, buyerId: ANNA, state: 'purchased' });
    phone.disk.set('@rivalcard:iap_processed_tx_ids', JSON.stringify(['GPA.old']));
    const { iap } = await play.connect(phone, () => [old]);
    assert.equal((await iap.deliverWaitingPacks())[0].alreadyProcessed, true);
    assert.deepEqual(await balance(phone), [250, 10]);
  });
});
