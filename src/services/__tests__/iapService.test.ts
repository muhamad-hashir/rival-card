// src/services/__tests__/iapService.test.ts - Unit tests for RevenueCat IAP SKU catalog, purchase fulfillment, deduplication & restore
import { describe, test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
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
} from '../../constants/avatars';
import { iapService, IAP_UNAVAILABLE_LAUNCH_MESSAGE } from '../iapService';
import { shopService, SHOP_CATALOG } from '../shopService';
import { playerProfileService } from '../playerProfileService';
import { supabase } from '../supabase';
import type {
  CustomerInfoLike,
  PurchasesModuleLike,
  PurchasesStoreProductLike,
} from '../purchasesTypes';

function createMockPurchasesSdk(options?: {
  livePrices?: Record<string, { price: number; priceString: string; currencyCode?: string }>;
  onPurchase?: (product: PurchasesStoreProductLike) => Promise<any>;
  onRestore?: () => Promise<CustomerInfoLike>;
}) {
  const configureCalls: Array<{ apiKey: string; appUserID?: string | null }> = [];
  const logInCalls: string[] = [];
  let logOutCalls = 0;
  const getProductsCalls: Array<{ ids: string[]; type?: string }> = [];
  const purchasedProducts: PurchasesStoreProductLike[] = [];

  const mockStoreProducts: PurchasesStoreProductLike[] = IAP_PRODUCT_LIST.map((def) => {
    const custom = options?.livePrices?.[def.productId];
    return {
      identifier: def.productId,
      title: def.title,
      description: def.title,
      price: custom?.price ?? def.fallbackAmountUsd,
      priceString: custom?.priceString ?? def.fallbackDisplayPrice,
      currencyCode: custom?.currencyCode ?? 'USD',
    };
  });

  const sdk: PurchasesModuleLike = {
    PURCHASES_ERROR_CODE: {
      PURCHASE_CANCELLED_ERROR: '1',
      PRODUCT_ALREADY_PURCHASED_ERROR: '6',
      PAYMENT_PENDING_ERROR: '20',
    },
    PRODUCT_CATEGORY: {
      NON_SUBSCRIPTION: 'NON_SUBSCRIPTION',
      SUBSCRIPTION: 'SUBSCRIPTION',
    },
    configure: (cfg) => {
      configureCalls.push(cfg);
    },
    logIn: async (appUserID: string) => {
      logInCalls.push(appUserID);
      return {
        created: false,
        customerInfo: {
          originalAppUserId: appUserID,
          allPurchasedProductIdentifiers: [],
        },
      };
    },
    logOut: async () => {
      logOutCalls += 1;
      return {
        originalAppUserId: '$RCAnonymousID:mock',
        allPurchasedProductIdentifiers: [],
      };
    },
    getProducts: async (ids: string[], type?: string) => {
      getProductsCalls.push({ ids, type });
      return mockStoreProducts.filter((p) => ids.includes(p.identifier));
    },
    purchaseStoreProduct: async (product: PurchasesStoreProductLike) => {
      purchasedProducts.push(product);
      if (options?.onPurchase) {
        return options.onPurchase(product);
      }
      return {
        productIdentifier: product.identifier,
        customerInfo: {
          allPurchasedProductIdentifiers: [product.identifier],
        },
        transaction: {
          transactionIdentifier: `GPA.MOCK-${product.identifier}-1`,
          productIdentifier: product.identifier,
          purchaseDate: new Date().toISOString(),
        },
      };
    },
    restorePurchases: async () => {
      if (options?.onRestore) {
        return options.onRestore();
      }
      return {
        allPurchasedProductIdentifiers: [],
        nonSubscriptionTransactions: [],
        entitlements: { active: {} },
      };
    },
  };

  return {
    sdk,
    configureCalls,
    logInCalls,
    getLogOutCalls: () => logOutCalls,
    getProductsCalls,
    purchasedProducts,
  };
}

describe('RevenueCat In-App Purchase (IAP) Service & Product Catalog', () => {
  const originalWindow = (globalThis as any).window;
  const originalFrom = supabase.from;
  let mockStore: Record<string, string> = {};

  beforeEach(async () => {
    mockStore = {};
    (globalThis as any).window = {
      localStorage: {
        getItem: (k: string) => mockStore[k] ?? null,
        setItem: (k: string, v: string) => {
          mockStore[k] = v;
        },
        removeItem: (k: string) => {
          delete mockStore[k];
        },
      },
    };
    await iapService.__resetForTests();
    await shopService.resetInventory();
    await playerProfileService.resetProfile();
  });

  afterEach(async () => {
    await iapService.__resetForTests();
    (supabase as any).from = originalFrom;
    (globalThis as any).window = originalWindow;
  });

  test('Unconfigured fallback mode returns isIapConfigured() === false, fallback USD prices, and blocks purchases safely', async () => {
    // Explicit Android without API key
    iapService.__setTestOverrides({ platformOS: 'android', apiKey: '', isExpoGo: false });
    assert.strictEqual(iapService.isIapConfigured(), false);
    assert.strictEqual(await iapService.initialize('user_123'), false);

    // Web / iOS / Expo Go remain disabled even when an API key is provided
    iapService.__setTestOverrides({ platformOS: 'web', apiKey: 'goog_live_key' });
    assert.strictEqual(iapService.isIapConfigured(), false);

    iapService.__setTestOverrides({ platformOS: 'android', apiKey: 'goog_live_key', isExpoGo: true });
    assert.strictEqual(iapService.isIapConfigured(), false);

    // Reset back to unconfigured Android fallback
    iapService.__setTestOverrides({ platformOS: 'android', apiKey: null, isExpoGo: false });
    const products = await iapService.fetchStoreProducts();
    assert.strictEqual(products.length, 10);
    assert.strictEqual(
      products.every((p) => !p.isLiveStorePrice && p.displayPrice.startsWith('$') && p.storeProduct === null),
      true
    );

    const buyAttempt = await iapService.purchaseIapProduct('rivalcard_coins_1500');
    assert.strictEqual(buyAttempt.success, false);
    assert.strictEqual(buyAttempt.cancelled, false);
    assert.strictEqual(buyAttempt.message, IAP_UNAVAILABLE_LAUNCH_MESSAGE);

    const restoreAttempt = await iapService.restoreIapPurchases();
    assert.strictEqual(restoreAttempt.success, false);
    assert.deepStrictEqual(restoreAttempt.restoredAvatarIds, []);
    assert.strictEqual(restoreAttempt.message, IAP_UNAVAILABLE_LAUNCH_MESSAGE);

    const profileAfter = await playerProfileService.getProfile();
    assert.strictEqual(profileAfter.coins, 250);
    assert.strictEqual(profileAfter.gems, 10);
    assert.deepStrictEqual(profileAfter.unlockedAvatars, ['fox', 'bot']);
  });

  test('Standardized SKU mapping covers all 4 VIP Avatars (non-consumable) and 6 Coin/Gem packs (consumable)', () => {
    assert.strictEqual(IAP_PRODUCT_LIST.length, 10);
    assert.strictEqual(IAP_PRODUCT_IDS.length, 10);

    // 4 VIP Avatars mapped 1-to-1
    assert.strictEqual(VIP_AVATAR_CATALOG.length, 4);
    for (const vip of VIP_AVATAR_CATALOG) {
      const expectedSku = `rivalcard_avatar_${vip.id}`;
      const def = IAP_PRODUCTS[expectedSku];
      assert.ok(def, `Missing IAP product definition for ${expectedSku}`);
      assert.strictEqual(def.type, 'non_consumable');
      assert.strictEqual(def.shopItemId, vip.shopId);
      assert.ok(isIapAvatarReward(def.reward));
      assert.strictEqual(def.reward.avatarId, vip.id);

      const shopItem = SHOP_CATALOG.find((s) => s.id === vip.shopId);
      assert.ok(shopItem, `Missing ShopItem ${vip.shopId}`);
      assert.strictEqual(shopItem.googlePlayProductId, expectedSku);
      assert.strictEqual(getIapProductByShopItemId(vip.shopId)?.productId, expectedSku);
    }

    // 6 Consumable Coin & Gem Packs mapped 1-to-1
    const expectedConsumables: Array<{
      productId: string;
      shopItemId: string;
      coins: number;
      gems: number;
      fallbackDisplayPrice: string;
    }> = [
      { productId: 'rivalcard_coins_1500', shopItemId: 'pack_coins_starter', coins: 1500, gems: 0, fallbackDisplayPrice: '$0.99' },
      { productId: 'rivalcard_coins_3500', shopItemId: 'pack_coins_stash', coins: 3500, gems: 0, fallbackDisplayPrice: '$1.99' },
      { productId: 'rivalcard_coins_6000', shopItemId: 'pack_coins_vault', coins: 6000, gems: 0, fallbackDisplayPrice: '$2.99' },
      { productId: 'rivalcard_gems_30', shopItemId: 'pack_gems_handful', coins: 0, gems: 30, fallbackDisplayPrice: '$0.99' },
      { productId: 'rivalcard_gems_75', shopItemId: 'pack_gems_satchel', coins: 0, gems: 75, fallbackDisplayPrice: '$1.99' },
      { productId: 'rivalcard_gems_130', shopItemId: 'pack_gems_chest', coins: 0, gems: 130, fallbackDisplayPrice: '$2.99' },
    ];

    for (const exp of expectedConsumables) {
      const def = getIapProductById(exp.productId);
      assert.ok(def, `Missing consumable ${exp.productId}`);
      assert.strictEqual(def.type, 'consumable');
      assert.strictEqual(def.shopItemId, exp.shopItemId);
      assert.strictEqual(def.fallbackDisplayPrice, exp.fallbackDisplayPrice);
      assert.strictEqual(isIapAvatarReward(def.reward), false);
      if (!isIapAvatarReward(def.reward)) {
        assert.strictEqual(def.reward.coins, exp.coins);
        assert.strictEqual(def.reward.gems, exp.gems);
      }

      const shopItem = SHOP_CATALOG.find((s) => s.id === exp.shopItemId);
      assert.ok(shopItem, `Missing ShopItem ${exp.shopItemId}`);
      assert.strictEqual(shopItem.googlePlayProductId, exp.productId);
      assert.strictEqual(getIapProductByShopItemId(exp.shopItemId)?.productId, exp.productId);
    }
  });

  test('Configures RevenueCat once, syncs Supabase user ID, and fetches localized Google Play prices', async () => {
    const mock = createMockPurchasesSdk({
      livePrices: {
        rivalcard_coins_1500: { price: 0.99, priceString: '€0.99', currencyCode: 'EUR' },
        rivalcard_avatar_cyber_samurai: { price: 2.99, priceString: '€3.49', currencyCode: 'EUR' },
      },
    });

    iapService.__setTestOverrides({
      platformOS: 'android',
      apiKey: 'goog_test_rc_key',
      isExpoGo: false,
      purchasesModule: mock.sdk,
    });

    assert.strictEqual(iapService.isIapConfigured(), true);
    assert.strictEqual(await iapService.initialize('supa_user_1'), true);
    // Repeated initialize with same key must not call configure() twice
    assert.strictEqual(await iapService.initialize('supa_user_1'), true);
    assert.strictEqual(mock.configureCalls.length, 1);
    assert.deepStrictEqual(mock.configureCalls[0], {
      apiKey: 'goog_test_rc_key',
      appUserID: 'supa_user_1',
    });

    // Account switch & sign-out sync cleanly
    await iapService.syncUser('supa_user_2');
    assert.deepStrictEqual(mock.logInCalls, ['supa_user_2']);
    await iapService.syncUser(null);
    assert.strictEqual(mock.getLogOutCalls(), 1);

    // Fetch live Google Play prices using NON_SUBSCRIPTION product category
    const liveCatalog = await iapService.fetchStoreProducts();
    assert.strictEqual(mock.getProductsCalls.length, 1);
    assert.strictEqual(mock.getProductsCalls[0].type, 'NON_SUBSCRIPTION');
    assert.strictEqual(mock.getProductsCalls[0].ids.length, 10);

    const starter = liveCatalog.find((p) => p.productId === 'rivalcard_coins_1500');
    assert.strictEqual(starter?.displayPrice, '€0.99');
    assert.strictEqual(starter?.isLiveStorePrice, true);

    const samurai = liveCatalog.find((p) => p.productId === 'rivalcard_avatar_cyber_samurai');
    assert.strictEqual(samurai?.displayPrice, '€3.49');
  });

  test('Successful consumable Coin & Gem purchases credit player balance, sync cloud, and prevent duplicate tx crediting', async () => {
    const syncedPayloads: any[] = [];
    (supabase as any).from = () => ({
      upsert: async (row: any) => {
        syncedPayloads.push(row);
        return { error: null };
      },
    });

    let txSeq = 0;
    const mock = createMockPurchasesSdk({
      onPurchase: async (product) => {
        txSeq += 1;
        return {
          productIdentifier: product.identifier,
          customerInfo: { allPurchasedProductIdentifiers: [] },
          transaction: {
            // 1st and 2nd purchases intentionally reuse the first tx ID to test deduplication
            transactionIdentifier: txSeq <= 2 ? 'GPA.DUP-TX-001' : `GPA.UNIQUE-TX-${txSeq}`,
            productIdentifier: product.identifier,
          },
        };
      },
    });

    iapService.__setTestOverrides({
      platformOS: 'android',
      apiKey: 'goog_live_test',
      isExpoGo: false,
      purchasesModule: mock.sdk,
    });

    // 1. Buy 3,500 Coins pack
    const coinRes = await iapService.purchaseIapProduct('rivalcard_coins_3500');
    assert.strictEqual(coinRes.success, true);
    assert.strictEqual(coinRes.cancelled, false);
    assert.strictEqual(coinRes.coinsAwarded, 3500);
    assert.strictEqual(coinRes.gemsAwarded, 0);
    assert.strictEqual(coinRes.profile?.coins, 3750); // 250 + 3500

    // 2. Duplicate delivery with identical transactionIdentifier must NOT double-credit
    const dupRes = await iapService.purchaseIapProduct('rivalcard_coins_3500');
    assert.strictEqual(dupRes.success, true);
    assert.strictEqual(dupRes.alreadyProcessed, true);
    assert.strictEqual(dupRes.profile?.coins, 3750);

    // 3. Buy 130 Gems pack via shopService delegation when configured (new tx ID)
    const gemShopRes = await shopService.buyItem('pack_gems_chest');
    assert.strictEqual(gemShopRes.success, true);
    const profileAfter = await playerProfileService.getProfile();
    assert.strictEqual(profileAfter.coins, 3750);
    assert.strictEqual(profileAfter.gems, 140); // 10 + 130
  });

  test('Non-consumable VIP Avatar purchase unlocks, equips, persists, and restoreIapPurchases restores only VIP non-consumables', async () => {
    const mock = createMockPurchasesSdk({
      onRestore: async () => ({
        allPurchasedProductIdentifiers: [
          'rivalcard_avatar_robo_king',
          'rivalcard_avatar_cyber_samurai',
          'rivalcard_coins_6000', // Consumables MUST NOT be re-credited on restore
        ],
        nonSubscriptionTransactions: [],
        entitlements: { active: {} },
      }),
    });

    iapService.__setTestOverrides({
      platformOS: 'android',
      apiKey: 'goog_live_test',
      isExpoGo: false,
      purchasesModule: mock.sdk,
    });

    // Purchase Robo King VIP Avatar
    const vipBuy = await iapService.purchaseIapProduct('rivalcard_avatar_robo_king');
    assert.strictEqual(vipBuy.success, true);
    assert.strictEqual(vipBuy.unlockedAvatarId, 'robo_king');
    assert.strictEqual(vipBuy.profile?.avatarId, 'robo_king');
    assert.strictEqual(isVipAvatarUnlocked(vipBuy.profile?.unlockedAvatars, 'robo_king'), true);

    const invAfterBuy = await shopService.getInventory();
    assert.ok(invAfterBuy.ownedItemIds.includes('avatar_robo_king'));

    // Reload from persistent storage -> VIP unlock & equipped state persist
    const reloaded = await playerProfileService.getProfile(true);
    assert.strictEqual(reloaded.avatarId, 'robo_king');
    assert.strictEqual(isVipAvatarUnlocked(reloaded.unlockedAvatars, 'robo_king'), true);

    // Progression coin unlockAvatar must STILL reject VIP keys even after purchase system exists
    const illegalCoinUnlock = await playerProfileService.unlockAvatar('golden_phoenix');
    assert.strictEqual(illegalCoinUnlock.success, false);
    assert.strictEqual(illegalCoinUnlock.reason, 'invalid_avatar');

    // Simulate switching to another avatar, then switching back to owned VIP avatar
    await playerProfileService.updateAvatar('fox');
    assert.strictEqual((await playerProfileService.getProfile()).avatarId, 'fox');
    await playerProfileService.updateAvatar('robo_king');
    assert.strictEqual((await playerProfileService.getProfile()).avatarId, 'robo_king');
    // Unowned VIP avatar cannot be equipped manually
    await playerProfileService.updateAvatar('golden_phoenix');
    assert.strictEqual((await playerProfileService.getProfile()).avatarId, 'robo_king');

    // Simulate clean device switch / reinstall and restore purchases
    await playerProfileService.resetProfile();
    await shopService.resetInventory();
    assert.strictEqual(
      isAvatarUnlocked((await playerProfileService.getProfile()).unlockedAvatars, 'robo_king'),
      false
    );

    const restoreRes = await iapService.restoreIapPurchases();
    assert.strictEqual(restoreRes.success, true);
    assert.deepStrictEqual(restoreRes.restoredAvatarIds, ['robo_king', 'cyber_samurai']);
    assert.strictEqual(restoreRes.profile?.coins, 250, 'Restore must never re-credit consumable coin packs');
    assert.strictEqual(isVipAvatarUnlocked(restoreRes.profile?.unlockedAvatars, 'robo_king'), true);
    assert.strictEqual(isVipAvatarUnlocked(restoreRes.profile?.unlockedAvatars, 'cyber_samurai'), true);
    assert.strictEqual(isVipAvatarUnlocked(restoreRes.profile?.unlockedAvatars, 'golden_phoenix'), false);

    const restoredInv = await shopService.getInventory();
    assert.ok(restoredInv.ownedItemIds.includes('avatar_robo_king'));
    assert.ok(restoredInv.ownedItemIds.includes('avatar_cyber_samurai'));
  });

  test('Handles user purchase cancellation silently and payment pending without errors or balance side effects', async () => {
    let mode: 'cancel' | 'pending' = 'cancel';
    const mock = createMockPurchasesSdk({
      onPurchase: async () => {
        if (mode === 'cancel') {
          const err: any = new Error('User cancelled the purchase flow');
          err.code = '1';
          err.userCancelled = true;
          throw err;
        }
        const err: any = new Error('Payment is pending');
        err.code = '20';
        throw err;
      },
    });

    iapService.__setTestOverrides({
      platformOS: 'android',
      apiKey: 'goog_live_test',
      isExpoGo: false,
      purchasesModule: mock.sdk,
    });

    // Cancellation
    const cancelRes = await iapService.purchaseIapProduct('rivalcard_gems_75');
    assert.strictEqual(cancelRes.success, false);
    assert.strictEqual(cancelRes.cancelled, true);
    assert.strictEqual(cancelRes.error, undefined);
    assert.strictEqual((await playerProfileService.getProfile()).gems, 10);

    // Pending payment
    mode = 'pending';
    const pendingRes = await iapService.purchaseIapProduct('rivalcard_coins_6000');
    assert.strictEqual(pendingRes.success, false);
    assert.strictEqual(pendingRes.cancelled, false);
    assert.strictEqual(pendingRes.pending, true);
    assert.strictEqual((await playerProfileService.getProfile()).coins, 250);
  });

  test('App.tsx, app.json, .env.example, and ShopModal.tsx wire RevenueCat safely without config plugin mistakes', () => {
    const appJson = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), 'app.json'), 'utf8')
    );
    const plugins: string[] = (appJson.expo?.plugins || []).map((p: any) =>
      Array.isArray(p) ? p[0] : p
    );
    assert.strictEqual(
      plugins.includes('react-native-purchases'),
      false,
      'react-native-purchases must NOT be added to app.json plugins'
    );

    const envExample = fs.readFileSync(path.resolve(process.cwd(), '.env.example'), 'utf8');
    assert.ok(envExample.includes('EXPO_PUBLIC_REVENUECAT_ANDROID_KEY='));

    const appTsx = fs.readFileSync(path.resolve(process.cwd(), 'App.tsx'), 'utf8');
    assert.ok(appTsx.includes('iapService.initialize'));
    assert.ok(appTsx.includes('iapService.syncUser'));

    const shopModal = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/ShopModal.tsx'),
      'utf8'
    );
    assert.ok(shopModal.includes('iapService.isIapConfigured()'));
    assert.ok(shopModal.includes('.fetchStoreProducts()'));
    assert.ok(shopModal.includes('Restore Purchases'));
    assert.ok(shopModal.includes('shop-purchase-celebration'));
  });
});
