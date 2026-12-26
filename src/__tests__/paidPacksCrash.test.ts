// src/__tests__/paidPacksCrash.test.ts - Android closes the app at every possible moment while a paid pack arrives
import { afterEach, beforeEach, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { closeAllPhones, FakeCloud, Phone } from './helpers/cloudKit';
import { FakePlay } from './helpers/fakePlay';

const ANNA = 'anna';
const PACKS = { rivalcard_coins_1500: [1_750, 10], rivalcard_gems_130: [250, 140] };

describe('Closing the app after any number of writes', () => {
  beforeEach(() => {
    mock.method(console, 'error', () => {});
    mock.method(console, 'warn', () => {});
  });
  afterEach(() => {
    closeAllPhones();
    mock.restoreAll();
  });

  for (const isGuest of [true, false]) {
    for (const [productId, expected] of Object.entries(PACKS)) {
      test(`never loses or doubles ${productId} (${isGuest ? 'guest' : 'signed in'})`, async () => {
        for (let writes = 0; ; writes++) {
          assert.ok(writes < 60, 'the search must end');
          const at = `closed after ${writes} writes`;
          const cloud = new FakeCloud();
          const play = new FakePlay();
          const phone = await new Phone(cloud).open();
          if (!isGuest) await phone.signIn(ANNA);
          await play.payAndCloseApp(phone, productId);

          await phone.open();
          const { iap } = await play.connect(phone);
          phone.writesLeft = writes;
          play.onFinish = () => {
            if (phone.writesLeft < 0) throw new Error('the app is closed');
          };
          await iap.deliverWaitingPacks();
          const isComplete = phone.writesLeft > 0;

          phone.writesLeft = Infinity;
          phone.network = 'online';
          await play.restart(phone);
          const { coins, gems } = await phone.profile;
          assert.deepEqual([coins, gems], expected, at);
          assert.equal(play.purchases[0].state, 'consumed', at);
          if (!isGuest) {
            await phone.save();
            const row = cloud.rows.get(ANNA)!;
            assert.deepEqual([row.coins, row.gems], expected, `online, ${at}`);
          }
          phone.close();
          if (isComplete) break;
        }
      });
    }
  }
});
