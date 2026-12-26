// src/__tests__/cloudSaveRandom.test.ts - Two phones, random moves, paid packs, bad internet and restarts: no coin is lost or doubled
import { afterEach, beforeEach, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { closeAllPhones, FakeCloud, Phone } from './helpers/cloudKit';
import type { Network } from './helpers/cloudKit';

const ANNA = 'anna';
const NETWORKS: Network[] = ['online', 'online', 'offline', 'answers_lost', 'late'];
/** For a longer search: STORIES=100 FIRST_SEED=1000 */
const STORIES = Number(process.env.STORIES ?? 4);
const FIRST_SEED = Number(process.env.FIRST_SEED ?? 1);
const MOVES = 24;

describe('Online save with random moves', () => {
  beforeEach(() => {
    mock.method(console, 'error', () => {});
  });
  afterEach(() => {
    closeAllPhones();
    mock.restoreAll();
  });

  const play = async (firstSeed: number, hasInventoryColumn: boolean) => {
    let seed = firstSeed;
    const random = (max: number) => {
      seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31;
      return Math.floor((seed / 2 ** 31) * max);
    };
    const cloud = new FakeCloud();
    cloud.hasInventoryColumn = hasInventoryColumn;
    const phones = [await new Phone(cloud).open(), await new Phone(cloud).open()];
    await phones[0].signIn(ANNA);
    await phones[0].service.addCurrency(4_750, 40);
    await phones[0].save();
    await phones[1].signIn(ANNA);

    const expected = { coins: 5_000, gems: 50 };
    let packs = 0;
    for (let move = 0; move < MOVES; move++) {
      const phone = phones[random(2)];
      const amount = 1 + random(60);
      switch (random(9)) {
        case 0:
        case 1:
          await phone.service.addCurrency(amount, amount % 3);
          expected.coins += amount;
          expected.gems += amount % 3;
          break;
        case 2:
        case 3:
          await phone.service.deductCurrency(amount, 1);
          expected.coins -= amount;
          expected.gems -= 1;
          break;
        case 4:
          phone.network = NETWORKS[random(NETWORKS.length)];
          break;
        case 5:
          await phone.open();
          break;
        case 6:
          await phone.refresh();
          break;
        case 7: {
          // Google Play can show one paid pack to both phones. It counts once.
          packs += 1;
          const pack = { key: `pack-${packs}`, coins: 500, gems: 5 };
          for (const buyer of random(2) ? phones : [phone]) {
            await buyer.service.creditPaidPack(pack, { id: ANNA, isBuyingNow: false });
          }
          expected.coins += pack.coins;
          expected.gems += pack.gems;
          break;
        }
        default:
          for (const arrive of phone.delayed.splice(0)) await arrive();
      }
      await phone.save();
    }

    for (const phone of phones) {
      for (const arrive of phone.delayed.splice(0)) await arrive();
      phone.network = 'online';
    }
    for (const phone of [...phones, phones[0]]) await phone.refresh();
    const [first, second] = await Promise.all(phones.map((phone) => phone.profile));
    assert.deepEqual([first.coins, first.gems], [second.coins, second.gems], 'both phones show the same');
    assert.deepEqual(phones.map((phone) => phone.status.state), ['saved', 'saved']);
    assert.equal(cloud.rows.get(ANNA)!.coins, first.coins);
    return { coins: first.coins, gems: first.gems, expected };
  };

  test('the sum is always exact', async () => {
    for (let seed = FIRST_SEED; seed < FIRST_SEED + STORIES; seed++) {
      const { coins, gems, expected } = await play(seed, true);
      assert.deepEqual([coins, gems], [expected.coins, expected.gems], `seed ${seed}`);
      closeAllPhones();
    }
  });

  test('without the column inventory it is never less', async () => {
    for (let seed = FIRST_SEED; seed < FIRST_SEED + STORIES; seed++) {
      const { coins, gems, expected } = await play(seed, false);
      assert.ok(coins >= expected.coins && gems >= expected.gems, `seed ${seed}: ${coins} of ${expected.coins}`);
      closeAllPhones();
    }
  });
});
