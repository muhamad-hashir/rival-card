// src/services/__tests__/iapService.test.ts - Unit tests for Direct Google Play Billing (expo-iap) SKU catalog, fulfillment, finishTransaction & restore
import '../../__tests__/helpers/fakeDisk';
import { describe, test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createSign, generateKeyPairSync } from 'node:crypto';
import {
  IAP_PRODUCT_IDS,
  IAP_PRODUCT_LIST,
  IAP_PRODUCTS,
  getIapProductById,
  getIapProductByShopItemId,
  isIapAvatarReward,
} from '../../constants/iapProducts';
import {
  VIP_AVATAR_CATALOG,
  isAvatarUnlocked,
  isVipAvatarUnlocked,
  type VipAvatarKey,
} from '../../constants/avatars';
import { iapService, IAP_NOT_CONFIRMED_MESSAGE, IAP_UNAVAILABLE_LAUNCH_MESSAGE } from '../iapService';
import { shopService, SHOP_CATALOG } from '../shopService';
import { playerProfileService } from '../playerProfileService';
import { supabase } from '../supabase';
import type {
  ExpoIapErrorLike,
  ExpoIapModuleLike,
  ExpoIapProductLike,
  ExpoIapPurchaseLike,
} from '../expoIapTypes';

const playKeys = generateKeyPairSync('rsa', { modulusLength: 2048 });
const TEST_LICENSE_KEY = playKeys.publicKey.export({ format: 'der', type: 'spki' }).toString('base64');

/** Adds the receipt Google Play would send with this purchase. */
function signedByPlay(purchase: ExpoIapPurchaseLike, changes: Record<string, unknown> = {}): ExpoIapPurchaseLike {
  const dataAndroid = JSON.stringify({
    orderId: purchase.transactionId ?? undefined,
    packageName: 'com.hashir.rivalcard',
    productId: purchase.productId,
    purchaseState: purchase.purchaseState === 'pending' ? 4 : 0,
    purchaseToken: purchase.purchaseToken ?? undefined,
    ...changes,
  });
  const signatureAndroid = createSign('RSA-SHA1').update(dataAndroid).sign(playKeys.privateKey, 'base64');
  return { ...purchase, dataAndroid, signatureAndroid };
}

/** A purchase as the test wrote it when it has its own receipt, or else signed by Google Play. */
const withReceipt = (purchase: ExpoIapPurchaseLike) => ('dataAndroid' in purchase ? purchase : signedByPlay(purchase));

function createMockExpoIapSdk(options?: {
  livePrices?: Record<string, { price: number; displayPrice: string; currency?: string }>;
  omitSkus?: string[];
  availablePurchases?: ExpoIapPurchaseLike[];
  onRequestPurchase?: (
    sku: string,
    emitPurchase: (p: ExpoIapPurchaseLike) => void,
    emitError: (e: ExpoIapErrorLike) => void
  ) => Promise<void> | void;
}) {
  let initCalls = 0;
  let endCalls = 0;
  const fetchCalls: Array<{ skus: string[]; type?: string }> = [];
  const requestCalls: Array<{
    skus: string[];
    obfuscatedAccountId?: string;
    type: string;
  }> = [];
  const finishCalls: Array<{ purchase: ExpoIapPurchaseLike; isConsumable?: boolean }> = [];
  const updatedListeners = new Set<(p: ExpoIapPurchaseLike) => void>();
  const errorListeners = new Set<(e: ExpoIapErrorLike) => void>();

  const omitted = new Set(options?.omitSkus ?? []);
  const mockStoreProducts: ExpoIapProductLike[] = IAP_PRODUCT_LIST.filter(
    (def) => !omitted.has(def.productId)
  ).map((def) => {
    const custom = options?.livePrices?.[def.productId];
    return {
      id: def.productId,
      title: def.title,
      description: def.title,
      price: custom?.price ?? def.fallbackAmountUsd,
      displayPrice: custom?.displayPrice ?? def.fallbackDisplayPrice,
      currency: custom?.currency ?? 'USD',
    };
  });

  const emitPurchase = (p: ExpoIapPurchaseLike) => {
    for (const cb of updatedListeners) cb(withReceipt(p));
  };
  const emitError = (e: ExpoIapErrorLike) => {
    for (const cb of errorListeners) cb(e);
  };

  const sdk: ExpoIapModuleLike = {
    ErrorCode: {
      UserCancelled: 'user-cancelled',
      AlreadyOwned: 'already-owned',
      DeferredPayment: 'deferred-payment',
    },
    isUserCancelledError: (err: unknown) =>
      Boolean(
        err &&
          typeof err === 'object' &&
          ((err as any).code === 'user-cancelled' || (err as any).code === 'E_USER_CANCELLED')
      ),
    getUserFriendlyErrorMessage: (err: unknown) =>
      (err as any)?.message || 'Play Billing error.',
    initConnection: async () => {
      initCalls += 1;
      return true;
    },
    endConnection: async () => {
      endCalls += 1;
      return true;
    },
    fetchProducts: async (req) => {
      fetchCalls.push({ skus: req.skus, type: req.type });
      return mockStoreProducts.filter((p) => req.skus.includes(p.id));
    },
    purchaseUpdatedListener: (cb) => {
      updatedListeners.add(cb);
      return {
        remove: () => {
          updatedListeners.delete(cb);
        },
      };
    },
    purchaseErrorListener: (cb) => {
      errorListeners.add(cb);
      return {
        remove: () => {
          errorListeners.delete(cb);
        },
      };
    },
    requestPurchase: async (args) => {
      const skus = args.request.google?.skus ?? [];
      const sku = skus[0] ?? '';
      requestCalls.push({
        skus,
        obfuscatedAccountId: args.request.google?.obfuscatedAccountId,
        type: args.type,
      });

      if (options?.onRequestPurchase) {
        await options.onRequestPurchase(sku, emitPurchase, emitError);
        return;
      }

      emitPurchase({
        id: `GPA.MOCK-${sku}-1`,
        productId: sku,
        transactionId: `GPA.MOCK-${sku}-1`,
        purchaseToken: `token-${sku}-1`,
        purchaseState: 'purchased',
        isAcknowledgedAndroid: false,
      });
    },
    finishTransaction: async (args) => {
      finishCalls.push(args);
    },
    getAvailablePurchases: async () => (options?.availablePurchases ?? []).map(withReceipt),
  };

  return {
    sdk,
    getInitCalls: () => initCalls,
    getEndCalls: () => endCalls,
    fetchCalls,
    requestCalls,
    finishCalls,
    emitPurchase,
    emitError,
  };
}

describe('Direct Google Play Billing (expo-iap) Service & SKU Catalog', () => {
  const originalGetSession = supabase.auth.getSession;

  beforeEach(async () => {
    (supabase.auth as any).getSession = async () => ({ data: { session: null }, error: null });
    await iapService.__resetForTests();
    await shopService.resetInventory();
    await playerProfileService.resetProfile();
  });

  afterEach(async () => {
    (supabase.auth as any).getSession = originalGetSession;
    await iapService.__resetForTests();
  });

  test('Unconfigured / Web / Expo Go returns isIapConfigured() === false and blocks purchases cleanly', async () => {
    iapService.__setTestOverrides({ platformOS: 'web', expoIapModule: null });
    assert.strictEqual(iapService.isIapConfigured(), false);

    iapService.__setTestOverrides({
      platformOS: 'android',
      isExpoGo: true,
      expoIapModule: createMockExpoIapSdk().sdk,
    });
    assert.strictEqual(iapService.isIapConfigured(), false);

    iapService.__setTestOverrides({ platformOS: 'android', isExpoGo: false, expoIapModule: null });
    assert.strictEqual(iapService.isIapConfigured(), false);

    const products = await iapService.fetchStoreProducts();
    assert.strictEqual(products.length, 10);
    assert.ok(products.every((p) => p.isLiveStorePrice === false && p.isAvailable === false));

    const buyAttempt = await iapService.purchaseIapProduct('rivalcard_coins_1500');
    assert.strictEqual(buyAttempt.success, false);
    assert.strictEqual(buyAttempt.message, IAP_UNAVAILABLE_LAUNCH_MESSAGE);

    const restoreAttempt = await iapService.restoreIapPurchases();
    assert.strictEqual(restoreAttempt.success, false);
    assert.strictEqual(restoreAttempt.message, IAP_UNAVAILABLE_LAUNCH_MESSAGE);
  });

  test('Standardized SKU mapping covers all 4 VIP Avatars (non-consumable) and 6 Coin/Gem packs (consumable)', () => {
    assert.strictEqual(IAP_PRODUCT_IDS.length, 10);
    assert.strictEqual(VIP_AVATAR_CATALOG.length, 4);

    for (const vip of VIP_AVATAR_CATALOG) {
      const expectedSku = `rivalcard_avatar_${vip.id}`;
      const def = getIapProductById(expectedSku);
      assert.ok(def, `Missing IAP SKU definition for ${expectedSku}`);
      assert.strictEqual(def.type, 'non_consumable');
      assert.ok(isIapAvatarReward(def.reward));
      assert.strictEqual(def.reward.avatarId, vip.id);

      const shopItem = SHOP_CATALOG.find((item) => item.googlePlayProductId === expectedSku);
      assert.ok(shopItem, `Missing SHOP_CATALOG item mapped to ${expectedSku}`);
      assert.strictEqual(getIapProductByShopItemId(shopItem.id)?.productId, expectedSku);
    }

    const currencyPacks = SHOP_CATALOG.filter((item) => item.category === 'currency');
    assert.strictEqual(currencyPacks.length, 6);

    for (const pack of currencyPacks) {
      assert.ok(pack.googlePlayProductId, `Currency pack ${pack.id} must define googlePlayProductId`);
      const def = IAP_PRODUCTS[pack.googlePlayProductId];
      assert.ok(def, `Missing IAP_PRODUCTS entry for ${pack.googlePlayProductId}`);
      assert.strictEqual(def.type, 'consumable');
      assert.strictEqual(def.shopItemId, pack.id);
    }
  });

  test('Connects once via initConnection, fetches live prices, marks missing SKUs Coming Soon, and cleans up endConnection', async () => {
    const mock = createMockExpoIapSdk({
      livePrices: {
        rivalcard_coins_1500: { price: 280, displayPrice: 'Rs 280', currency: 'PKR' },
        rivalcard_avatar_cyber_samurai: { price: 850, displayPrice: 'Rs 850', currency: 'PKR' },
      },
      omitSkus: ['rivalcard_gems_130'],
    });

    iapService.__setTestOverrides({
      platformOS: 'android',
      isExpoGo: false,
      expoIapModule: mock.sdk,
      licenseKey: TEST_LICENSE_KEY,
    });

    assert.strictEqual(iapService.isIapConfigured(), true);
    assert.strictEqual(await iapService.initialize(), true);
    assert.strictEqual(await iapService.initialize(), true);
    assert.strictEqual(mock.getInitCalls(), 1, 'initConnection should only run once while connected');

    const liveCatalog = await iapService.fetchStoreProducts();
    assert.strictEqual(mock.fetchCalls.length, 1);
    assert.strictEqual(mock.fetchCalls[0].type, 'in-app');

    const starter = liveCatalog.find((p) => p.productId === 'rivalcard_coins_1500');
    assert.strictEqual(starter?.displayPrice, 'Rs 280');
    assert.strictEqual(starter?.isLiveStorePrice, true);
    assert.strictEqual(starter?.isAvailable, true);

    const omittedPack = liveCatalog.find((p) => p.productId === 'rivalcard_gems_130');
    assert.strictEqual(omittedPack?.displayPrice, 'Coming Soon');
    assert.strictEqual(omittedPack?.isLiveStorePrice, false);
    assert.strictEqual(omittedPack?.isAvailable, false);

    await iapService.disconnect();
    assert.strictEqual(mock.getEndCalls(), 1);
  });

  test('Consumable purchase credits balance idempotently and calls finishTransaction(isConsumable: true)', async () => {
    const mock = createMockExpoIapSdk();
    iapService.__setTestOverrides({
      platformOS: 'android',
      isExpoGo: false,
      expoIapModule: mock.sdk,
      licenseKey: TEST_LICENSE_KEY,
    });
    await iapService.initialize();

    const coinRes = await iapService.purchaseIapProduct('rivalcard_coins_3500');
    assert.strictEqual(coinRes.success, true);
    assert.strictEqual(coinRes.coinsAwarded, 3500);
    assert.strictEqual((await playerProfileService.getProfile()).coins, 3750);
    assert.match(mock.requestCalls[0].obfuscatedAccountId!, /^phone-/, 'a guest buys in the name of this phone');
    assert.strictEqual(mock.finishCalls.length, 1);
    assert.strictEqual(mock.finishCalls[0].isConsumable, true);

    // Duplicate transaction replay does not double-credit, still finishes safely
    const dupRes = await iapService.purchaseIapProduct('rivalcard_coins_3500');
    assert.strictEqual(dupRes.success, true);
    assert.strictEqual(dupRes.alreadyProcessed, true);
    assert.strictEqual((await playerProfileService.getProfile()).coins, 3750);
    assert.strictEqual(mock.finishCalls.length, 2);
  });

  test('Non-consumable VIP purchase acknowledges permanently and getAvailablePurchases restores only VIP avatars', async () => {
    const mock = createMockExpoIapSdk({
      availablePurchases: [
        {
          id: 'GPA.RESTORE-1',
          productId: 'rivalcard_avatar_golden_phoenix',
          transactionId: 'GPA.RESTORE-1',
          purchaseToken: 'tok-phoenix',
          purchaseState: 'purchased',
          isAcknowledgedAndroid: false,
        },
        {
          id: 'GPA.RESTORE-COIN',
          productId: 'rivalcard_coins_6000',
          transactionId: 'GPA.RESTORE-COIN',
          purchaseToken: 'tok-coin',
          purchaseState: 'purchased',
          isAcknowledgedAndroid: true,
        },
      ],
    });

    iapService.__setTestOverrides({
      platformOS: 'android',
      isExpoGo: false,
      expoIapModule: mock.sdk,
      licenseKey: TEST_LICENSE_KEY,
    });

    const vipBuy = await iapService.purchaseIapProduct('rivalcard_avatar_robo_king');
    assert.strictEqual(vipBuy.success, true);
    assert.strictEqual(vipBuy.unlockedAvatarId, 'robo_king');
    assert.strictEqual(mock.finishCalls[0].isConsumable, false);

    let profile = await playerProfileService.getProfile();
    assert.strictEqual(profile.avatarId, 'robo_king');
    assert.strictEqual(isVipAvatarUnlocked(profile.unlockedAvatars, 'robo_king'), true);
    assert.strictEqual(isAvatarUnlocked(profile.unlockedAvatars, 'golden_phoenix'), false);

    // Simulate clean device reset, then restore via getAvailablePurchases()
    await playerProfileService.resetProfile();
    await shopService.resetInventory();

    const restoreRes = await iapService.restoreIapPurchases();
    assert.strictEqual(restoreRes.success, true);
    assert.deepStrictEqual(restoreRes.restoredAvatarIds, ['golden_phoenix']);
    // Must acknowledge unacknowledged restored non-consumable
    assert.ok(
      mock.finishCalls.some(
        (c) => c.purchase.productId === 'rivalcard_avatar_golden_phoenix' && c.isConsumable === false
      )
    );

    profile = await playerProfileService.getProfile();
    assert.strictEqual(isVipAvatarUnlocked(profile.unlockedAvatars, 'golden_phoenix'), true);
    assert.strictEqual(profile.coins, 250, 'Consumable packs must never be restored');
  });

  test('Paid avatars come back by themselves after a reinstall, a sign-out or another account', async () => {
    const phoenix = 'GPA.OWNED-PHOENIX';
    const mock = createMockExpoIapSdk({
      availablePurchases: [
        {
          id: phoenix,
          productId: 'rivalcard_avatar_golden_phoenix',
          transactionId: phoenix,
          purchaseToken: 'tok-phoenix',
          purchaseState: 'purchased',
          isAcknowledgedAndroid: false,
        },
        {
          id: 'GPA.PENDING',
          productId: 'rivalcard_avatar_robo_king',
          purchaseState: 'pending',
        },
        {
          id: 'GPA.COINS',
          productId: 'rivalcard_coins_6000',
          purchaseToken: 'tok-coin',
          purchaseState: 'purchased',
          isAcknowledgedAndroid: true,
        },
      ],
    });
    iapService.__setTestOverrides({ platformOS: 'android', isExpoGo: false, expoIapModule: mock.sdk, licenseKey: TEST_LICENSE_KEY });

    // A new install: the profile knows nothing, Google Play knows the purchase
    await iapService.initialize();
    await iapService.keepOwnedAvatars();
    const afterInstall = await playerProfileService.getProfile();
    assert.deepStrictEqual(afterInstall.unlockedAvatars, ['fox', 'bot', 'golden_phoenix']);
    assert.strictEqual(afterInstall.avatarId, 'fox', 'the avatar in use is not changed');
    assert.strictEqual(afterInstall.coins, 250, 'coin packs are never given twice');
    assert.ok(mock.finishCalls.some((c) => c.purchase.id === phoenix && c.isConsumable === false));

    const comesBack = async (avatarId: VipAvatarKey) => {
      for (let i = 0; i < 50; i++) {
        const profile = await playerProfileService.getProfile();
        if (isVipAvatarUnlocked(profile.unlockedAvatars, avatarId)) return profile;
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      return assert.fail(`${avatarId} did not come back`);
    };

    // Signing out starts a clean guest profile
    await playerProfileService.signOut();
    await comesBack('golden_phoenix');

    // Signing in takes the online save, which may have lost the avatar. It keeps its own coins and gems.
    const client = supabase as any;
    const original = { from: client.from, getSession: client.auth.getSession };
    const saved: any[] = [];
    client.auth.getSession = async () => ({ data: { session: { user: { id: 'user-with-online-save' } } } });
    client.from = () => ({
      update: (row: any) => {
        const request = {
          eq: () => request,
          select: async () => {
            saved.push(row);
            return { data: [{ id: 'user-with-online-save' }], error: null };
          },
        };
        return request;
      },
    });
    try {
      await playerProfileService.migrateAndLinkGuestAccount(
        { id: 'user-with-online-save', email: 'player@example.com' },
        {
          nickname: 'Online',
          coins: 40,
          gems: 3,
          level: 5,
          unlocked_avatars: ['fox', 'bot', 'panda'],
          updated_at: new Date().toISOString(),
          inventory: {},
        }
      );
      const signedIn = await comesBack('golden_phoenix');
      assert.strictEqual(signedIn.isGuest, false);
      assert.strictEqual(signedIn.coins, 40);
      assert.strictEqual(signedIn.gems, 3);
      assert.ok(isAvatarUnlocked(signedIn.unlockedAvatars, 'panda'));
      await playerProfileService.flushCloudSave();
      assert.ok(saved.at(-1)?.unlocked_avatars.includes('golden_phoenix'), 'the online save is repaired too');
    } finally {
      client.from = original.from;
      client.auth.getSession = original.getSession;
    }

    // An avatar bought while playing is protected from then on
    await playerProfileService.resetProfile();
    assert.strictEqual((await iapService.purchaseIapProduct('rivalcard_avatar_robo_king')).success, true);
    await playerProfileService.resetProfile();
    await comesBack('robo_king');
    await comesBack('golden_phoenix');
  });

  test('Purchases that Google Play did not sign give nothing, like the ones Lucky Patcher makes up', async () => {
    const buy = (sku: string): ExpoIapPurchaseLike => ({
      id: 'GPA.FAKE',
      productId: sku,
      transactionId: 'GPA.FAKE',
      purchaseToken: 'fake-token',
      purchaseState: 'purchased',
      isAcknowledgedAndroid: true,
    });
    const real = signedByPlay(buy('rivalcard_coins_1500'));
    const fakes: [string, (sku: string) => ExpoIapPurchaseLike][] = [
      ['no receipt', (sku) => ({ ...buy(sku), dataAndroid: null, signatureAndroid: null })],
      ['made up signature', (sku) => ({ ...signedByPlay(buy(sku)), signatureAndroid: 'A'.repeat(342) + '==' })],
      ['receipt of a cheaper product', (sku) => ({ ...real, productId: sku })],
      ['receipt of another app', (sku) => signedByPlay(buy(sku), { packageName: 'com.other.game' })],
      ['not paid yet', (sku) => signedByPlay(buy(sku), { purchaseState: 4 })],
    ];
    for (const [name, fake] of fakes) {
      const mock = createMockExpoIapSdk({
        availablePurchases: [fake('rivalcard_avatar_robo_king'), fake('rivalcard_avatar_golden_phoenix')],
        onRequestPurchase: (sku, emitPurchase) => emitPurchase(fake(sku)),
      });
      iapService.__setTestOverrides({
        platformOS: 'android',
        isExpoGo: false,
        expoIapModule: mock.sdk,
        licenseKey: TEST_LICENSE_KEY,
      });
      for (const sku of ['rivalcard_avatar_robo_king', 'rivalcard_gems_130', 'rivalcard_coins_6000']) {
        const result = await iapService.purchaseIapProduct(sku);
        assert.strictEqual(result.success, false, `${name}: ${sku}`);
        assert.strictEqual(result.message, IAP_NOT_CONFIRMED_MESSAGE, name);
      }
      await iapService.keepOwnedAvatars();
      assert.deepStrictEqual((await iapService.restoreIapPurchases()).restoredAvatarIds, [], name);

      const profile = await playerProfileService.getProfile();
      assert.deepStrictEqual(profile.unlockedAvatars, ['fox', 'bot'], name);
      assert.deepStrictEqual([profile.coins, profile.gems], [250, 10], name);
      assert.strictEqual(mock.finishCalls.length, 0, `${name}: a refused purchase is not finished`);
    }
  });

  test('One real receipt pays once, also when a patched phone gives it a new order number', async () => {
    const real = signedByPlay({
      productId: 'rivalcard_gems_30',
      transactionId: 'GPA.REAL',
      purchaseToken: 'real-token',
      purchaseState: 'purchased',
    });
    let count = 0;
    const mock = createMockExpoIapSdk({
      onRequestPurchase: (_sku, emitPurchase) =>
        emitPurchase({ ...real, id: `copy-${++count}`, transactionId: `copy-${count}`, purchaseToken: `copy-${count}` }),
    });
    iapService.__setTestOverrides({
      platformOS: 'android',
      isExpoGo: false,
      expoIapModule: mock.sdk,
      licenseKey: TEST_LICENSE_KEY,
    });
    assert.strictEqual((await iapService.purchaseIapProduct('rivalcard_gems_30')).gemsAwarded, 30);
    assert.strictEqual((await iapService.purchaseIapProduct('rivalcard_gems_30')).alreadyProcessed, true);
    assert.strictEqual((await playerProfileService.getProfile()).gems, 40);
  });

  test('Without the Google Play key the store stays closed, and a store version cannot be built', async () => {
    const mock = createMockExpoIapSdk();
    iapService.__setTestOverrides({ platformOS: 'android', isExpoGo: false, expoIapModule: mock.sdk, licenseKey: '' });
    assert.strictEqual(iapService.isIapConfigured(), false);
    assert.strictEqual((await iapService.purchaseIapProduct('rivalcard_gems_30')).success, false);
    assert.strictEqual(mock.requestCalls.length, 0, 'nobody is asked to pay');

    const appConfig = fs.readFileSync(path.resolve(process.cwd(), 'app.config.ts'), 'utf8');
    assert.match(appConfig, /EAS_BUILD_PROFILE === 'production'\) assertPlayLicenseKey\(projectRoot\)/);
    const keyFile = fs.readFileSync(path.resolve(process.cwd(), 'src/constants/playLicenseKey.ts'), 'utf8');
    assert.match(keyFile, /PLAY_LICENSE_KEY: string = '[^']*'/, 'the build check reads this line');
  });

  test('Without Google Play nothing is given, and the game asks for owned avatars at every start', async () => {
    iapService.__setTestOverrides({ platformOS: 'android', isExpoGo: true, expoIapModule: null });
    await iapService.keepOwnedAvatars();
    assert.deepStrictEqual((await playerProfileService.getProfile()).unlockedAvatars, ['fox', 'bot']);
    const appTsx = fs.readFileSync(path.resolve(process.cwd(), 'App.tsx'), 'utf8');
    assert.match(
      appTsx,
      /iapService\s*\.initialize\(\)\s*\.then\(\(\) => iapService\.keepOwnedAvatars\(\)\)\s*\.then\(\(\) => iapService\.deliverWaitingPacks\(\)\)/
    );
    assert.match(appTsx, /nextState === 'active'[\s\S]{0,400}iapService\.deliverWaitingPacks\(\)/, 'and when the player comes back');
  });

  test('Handles E_USER_CANCELLED / user-cancelled silently and pending payment without crediting or finishing', async () => {
    let mode: 'cancel' | 'pending' = 'cancel';
    const mock = createMockExpoIapSdk({
      onRequestPurchase: async (sku, emitPurchase, emitError) => {
        if (mode === 'cancel') {
          emitError({
            code: 'E_USER_CANCELLED',
            message: 'User cancelled billing sheet.',
            productId: sku,
          });
          return;
        }
        emitPurchase({
          productId: sku,
          purchaseState: 'pending',
        });
      },
    });

    iapService.__setTestOverrides({
      platformOS: 'android',
      isExpoGo: false,
      expoIapModule: mock.sdk,
      licenseKey: TEST_LICENSE_KEY,
    });

    const cancelRes = await iapService.purchaseIapProduct('rivalcard_gems_75');
    assert.strictEqual(cancelRes.success, false);
    assert.strictEqual(cancelRes.cancelled, true);
    assert.strictEqual((await playerProfileService.getProfile()).gems, 10);
    assert.strictEqual(mock.finishCalls.length, 0);

    mode = 'pending';
    const pendingRes = await iapService.purchaseIapProduct('rivalcard_coins_6000');
    assert.strictEqual(pendingRes.success, false);
    assert.strictEqual(pendingRes.pending, true);
    assert.strictEqual((await playerProfileService.getProfile()).coins, 250);
    assert.strictEqual(mock.finishCalls.length, 0);
  });

  test('App config, env, App.tsx, and ShopModal.tsx wire expo-iap cleanly with zero legacy billing leftovers', () => {
    const legacyKey = 'EXPO_PUBLIC_' + 'REVENUE' + 'CAT_ANDROID_KEY';
    const appJson = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), 'app.json'), 'utf8')
    );
    const plugins: string[] = (appJson.expo?.plugins || []).map((p: any) =>
      Array.isArray(p) ? p[0] : p
    );
    assert.ok(plugins.includes('expo-iap'), 'expo-iap must be registered in app.json plugins');
    assert.ok(
      (appJson.expo?.android?.permissions || []).includes('com.android.vending.BILLING'),
      'com.android.vending.BILLING must remain in app.json android permissions'
    );
    assert.strictEqual(appJson.expo?.android?.versionCode, 10);

    const envExample = fs.readFileSync(path.resolve(process.cwd(), '.env.example'), 'utf8');
    assert.strictEqual(envExample.includes(legacyKey), false);

    const appConfig = fs.readFileSync(path.resolve(process.cwd(), 'app.config.ts'), 'utf8');
    assert.strictEqual(appConfig.includes(legacyKey), false);

    const appTsx = fs.readFileSync(path.resolve(process.cwd(), 'App.tsx'), 'utf8');
    assert.ok(appTsx.includes('iapService.initialize'));
    assert.ok(appTsx.includes('iapService.disconnect'));

    const shopModal = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/ShopModal.tsx'),
      'utf8'
    );
    assert.ok(shopModal.includes('iapService.isIapConfigured()'));
    assert.ok(shopModal.includes('.fetchStoreProducts()'));
    assert.ok(shopModal.includes('Coming Soon'));
  });
});
