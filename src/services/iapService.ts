// src/services/iapService.ts - RevenueCat In-App Purchase (IAP) Billing, Fulfillment & Restore Service
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { VipAvatarKey } from '../constants/avatars';
import {
  getIapProductById,
  getIapProductByShopItemId,
  IAP_PRODUCT_IDS,
  IAP_PRODUCT_LIST,
  IapAvatarReward,
  IapCurrencyReward,
  IapProductType,
  isIapAvatarReward,
} from '../constants/iapProducts';
import { playerProfileService, PlayerProfile } from './playerProfileService';
import { isExpoGoRuntime } from './googleMobileAdsLoader';
import { getPurchasesModule } from './purchasesLoader';
import type {
  CustomerInfoLike,
  PurchasesModuleLike,
  PurchasesStoreProductLike,
} from './purchasesTypes';

export const IAP_PROCESSED_TX_STORAGE_KEY = '@rivalcard:iap_processed_tx_ids';
export const IAP_UNAVAILABLE_LAUNCH_MESSAGE =
  'In-app purchases will unlock once Rival Card goes live on Google Play!';

const MAX_TRACKED_TRANSACTION_IDS = 200;

export interface IapCatalogProduct {
  productId: string;
  shopItemId: string;
  title: string;
  type: IapProductType;
  displayPrice: string;
  priceAmount: number;
  currencyCode: string;
  isLiveStorePrice: boolean;
  storeProduct: PurchasesStoreProductLike | null;
  reward: IapAvatarReward | IapCurrencyReward;
}

export interface IapPurchaseResult {
  success: boolean;
  cancelled: boolean;
  pending?: boolean;
  alreadyProcessed?: boolean;
  productId: string;
  transactionId?: string;
  unlockedAvatarId?: VipAvatarKey;
  coinsAwarded?: number;
  gemsAwarded?: number;
  profile?: PlayerProfile;
  message: string;
  error?: string;
}

export interface IapRestoreResult {
  success: boolean;
  restoredAvatarIds: VipAvatarKey[];
  restoredProductIds: string[];
  profile?: PlayerProfile;
  message: string;
  error?: string;
}

export interface IapTestOverrides {
  platformOS?: string;
  apiKey?: string | null;
  isExpoGo?: boolean;
  purchasesModule?: PurchasesModuleLike | null;
}

const memoryStorage: Record<string, string> = {};

async function storageGet(key: string): Promise<string | null> {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const val = window.localStorage.getItem(key);
      if (val !== null) return val;
    }
    const val = await AsyncStorage.getItem(key);
    if (val !== null) return val;
    return memoryStorage[key] ?? null;
  } catch {
    return memoryStorage[key] ?? null;
  }
}

async function storageSet(key: string, value: string): Promise<void> {
  memoryStorage[key] = value;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, value);
    }
    await AsyncStorage.setItem(key, value);
  } catch {
    // ignore
  }
}

async function storageRemove(key: string): Promise<void> {
  delete memoryStorage[key];
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(key);
    }
    await AsyncStorage.removeItem(key);
  } catch {
    // ignore
  }
}

function defaultPlatformOS(): string {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const rn = require('react-native');
    return rn?.Platform?.OS ?? 'node';
  } catch {
    return 'node';
  }
}

function readExpoExtraRevenueCatKey(): string {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const Constants = require('expo-constants')?.default ?? require('expo-constants');
    const extraKey = Constants?.expoConfig?.extra?.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY;
    return typeof extraKey === 'string' ? extraKey.trim() : '';
  } catch {
    return '';
  }
}

let shopServiceRef: any = null;
function getShopService(): any {
  if (!shopServiceRef) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      shopServiceRef = require('./shopService').shopService;
    } catch {
      // ignore
    }
  }
  return shopServiceRef;
}

function isPurchaseCancelledError(err: any, purchasesMod?: PurchasesModuleLike | null): boolean {
  if (!err || typeof err !== 'object') return false;
  if (err.userCancelled === true) return true;
  const cancelledCode = purchasesMod?.PURCHASES_ERROR_CODE?.PURCHASE_CANCELLED_ERROR ?? '1';
  const codeStr = err.code !== undefined && err.code !== null ? String(err.code) : '';
  return (
    codeStr === String(cancelledCode) ||
    codeStr === 'PURCHASE_CANCELLED_ERROR' ||
    err.readableErrorCode === 'PURCHASE_CANCELLED_ERROR'
  );
}

function isPaymentPendingError(err: any, purchasesMod?: PurchasesModuleLike | null): boolean {
  if (!err || typeof err !== 'object') return false;
  const pendingCode = purchasesMod?.PURCHASES_ERROR_CODE?.PAYMENT_PENDING_ERROR ?? '20';
  const codeStr = err.code !== undefined && err.code !== null ? String(err.code) : '';
  return (
    codeStr === String(pendingCode) ||
    codeStr === 'PAYMENT_PENDING_ERROR' ||
    err.readableErrorCode === 'PAYMENT_PENDING_ERROR'
  );
}

function isAlreadyPurchasedError(err: any, purchasesMod?: PurchasesModuleLike | null): boolean {
  if (!err || typeof err !== 'object') return false;
  const alreadyCode = purchasesMod?.PURCHASES_ERROR_CODE?.PRODUCT_ALREADY_PURCHASED_ERROR ?? '6';
  const codeStr = err.code !== undefined && err.code !== null ? String(err.code) : '';
  return (
    codeStr === String(alreadyCode) ||
    codeStr === 'PRODUCT_ALREADY_PURCHASED_ERROR' ||
    err.readableErrorCode === 'PRODUCT_ALREADY_PURCHASED_ERROR'
  );
}

function extractOwnedProductIds(customerInfo?: CustomerInfoLike | null): string[] {
  if (!customerInfo) return [];
  const owned = new Set<string>();

  if (Array.isArray(customerInfo.allPurchasedProductIdentifiers)) {
    for (const id of customerInfo.allPurchasedProductIdentifiers) {
      if (typeof id === 'string' && id.trim()) {
        owned.add(id.trim());
      }
    }
  }

  if (Array.isArray(customerInfo.nonSubscriptionTransactions)) {
    for (const tx of customerInfo.nonSubscriptionTransactions) {
      if (typeof tx?.productIdentifier === 'string' && tx.productIdentifier.trim()) {
        owned.add(tx.productIdentifier.trim());
      }
    }
  }

  const activeEntitlements = customerInfo.entitlements?.active;
  if (activeEntitlements && typeof activeEntitlements === 'object') {
    for (const entitlement of Object.values(activeEntitlements)) {
      if (typeof entitlement?.productIdentifier === 'string' && entitlement.productIdentifier.trim()) {
        owned.add(entitlement.productIdentifier.trim());
      }
    }
  }

  return Array.from(owned);
}

class IapService {
  private testOverrides: IapTestOverrides | null = null;
  private initializedApiKey: string | null = null;
  private loggedInUserId: string | null = null;
  private storeProductsById: Map<string, PurchasesStoreProductLike> = new Map();
  private processedTxIdsCache: string[] | null = null;

  public getRevenueCatAndroidKey(): string {
    if (this.testOverrides && 'apiKey' in this.testOverrides) {
      return (this.testOverrides.apiKey ?? '').trim();
    }
    const envKey = process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY?.trim();
    if (envKey) return envKey;
    return readExpoExtraRevenueCatKey();
  }

  private getPlatformOS(): string {
    return this.testOverrides?.platformOS ?? defaultPlatformOS();
  }

  private getIsExpoGo(): boolean {
    if (this.testOverrides && typeof this.testOverrides.isExpoGo === 'boolean') {
      return this.testOverrides.isExpoGo;
    }
    return isExpoGoRuntime();
  }

  private resolvePurchasesModule(): PurchasesModuleLike | null {
    if (this.testOverrides && 'purchasesModule' in this.testOverrides) {
      return this.testOverrides.purchasesModule ?? null;
    }
    return getPurchasesModule();
  }

  /**
   * Returns true only on Android native builds when EXPO_PUBLIC_REVENUECAT_ANDROID_KEY is set.
   * Web, Expo Go, and pre-launch builds without the key safely return false.
   */
  public isIapConfigured(): boolean {
    if (this.getPlatformOS() !== 'android') {
      return false;
    }
    if (this.getIsExpoGo()) {
      return false;
    }
    return Boolean(this.getRevenueCatAndroidKey());
  }

  /**
   * Configures RevenueCat once on startup when Android native IAP is enabled,
   * and links the authenticated Supabase user ID if available.
   */
  public async initialize(userId?: string | null): Promise<boolean> {
    if (!this.isIapConfigured()) {
      return false;
    }

    const apiKey = this.getRevenueCatAndroidKey();
    const purchases = this.resolvePurchasesModule();
    if (!apiKey || !purchases) {
      return false;
    }

    try {
      if (this.initializedApiKey !== apiKey) {
        purchases.configure({
          apiKey,
          appUserID: userId?.trim() || undefined,
        });
        this.initializedApiKey = apiKey;
        if (userId?.trim()) {
          this.loggedInUserId = userId.trim();
        }
      } else if (userId?.trim()) {
        await this.syncUser(userId);
      }
      return true;
    } catch (err) {
      console.warn('[IapService] RevenueCat configure warning:', err);
      return false;
    }
  }

  /**
   * Links a signed-in Supabase user ID with RevenueCat, or resets to anonymous on sign-out.
   */
  public async syncUser(userId?: string | null): Promise<void> {
    if (!this.isIapConfigured()) return;
    const purchases = this.resolvePurchasesModule();
    if (!purchases) return;

    const cleanId = userId?.trim() || null;
    if (!this.initializedApiKey) {
      if (cleanId) {
        await this.initialize(cleanId);
      }
      return;
    }

    try {
      if (cleanId) {
        if (this.loggedInUserId !== cleanId) {
          await purchases.logIn(cleanId);
          this.loggedInUserId = cleanId;
        }
      } else if (this.loggedInUserId !== null) {
        await purchases.logOut();
        this.loggedInUserId = null;
      }
    } catch (err) {
      console.warn('[IapService] RevenueCat user sync warning:', err);
    }
  }

  private buildFallbackCatalog(): IapCatalogProduct[] {
    return IAP_PRODUCT_LIST.map((def) => ({
      productId: def.productId,
      shopItemId: def.shopItemId,
      title: def.title,
      type: def.type,
      displayPrice: def.fallbackDisplayPrice,
      priceAmount: def.fallbackAmountUsd,
      currencyCode: 'USD',
      isLiveStorePrice: false,
      storeProduct: this.storeProductsById.get(def.productId) ?? null,
      reward: def.reward,
    }));
  }

  /**
   * Fetches localized Google Play prices via RevenueCat when configured,
   * falling back cleanly to our USD display prices otherwise.
   */
  public async fetchStoreProducts(): Promise<IapCatalogProduct[]> {
    if (!this.isIapConfigured()) {
      return this.buildFallbackCatalog();
    }

    const initialized = await this.initialize();
    const purchases = this.resolvePurchasesModule();
    if (!initialized || !purchases) {
      return this.buildFallbackCatalog();
    }

    try {
      const category = purchases.PRODUCT_CATEGORY?.NON_SUBSCRIPTION ?? 'NON_SUBSCRIPTION';
      const liveProducts = await purchases.getProducts([...IAP_PRODUCT_IDS], category);
      if (Array.isArray(liveProducts)) {
        for (const prod of liveProducts) {
          if (prod?.identifier) {
            this.storeProductsById.set(prod.identifier, prod);
          }
        }
      }
    } catch (err) {
      console.warn('[IapService] Failed to fetch Google Play products:', err);
    }

    return IAP_PRODUCT_LIST.map((def) => {
      const live = this.storeProductsById.get(def.productId) ?? null;
      return {
        productId: def.productId,
        shopItemId: def.shopItemId,
        title: live?.title || def.title,
        type: def.type,
        displayPrice: live?.priceString || def.fallbackDisplayPrice,
        priceAmount: typeof live?.price === 'number' ? live.price : def.fallbackAmountUsd,
        currencyCode: live?.currencyCode || 'USD',
        isLiveStorePrice: Boolean(live?.priceString),
        storeProduct: live,
        reward: def.reward,
      };
    });
  }

  private async getProcessedTransactionIds(): Promise<string[]> {
    if (this.processedTxIdsCache) {
      return this.processedTxIdsCache;
    }
    try {
      const raw = await storageGet(IAP_PROCESSED_TX_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          this.processedTxIdsCache = parsed.filter((id): id is string => typeof id === 'string');
          return this.processedTxIdsCache;
        }
      }
    } catch {
      // ignore
    }
    this.processedTxIdsCache = [];
    return this.processedTxIdsCache;
  }

  private async markTransactionProcessed(txId: string): Promise<void> {
    if (!txId) return;
    const existing = await this.getProcessedTransactionIds();
    if (existing.includes(txId)) return;
    const updated = [...existing, txId].slice(-MAX_TRACKED_TRANSACTION_IDS);
    this.processedTxIdsCache = updated;
    await storageSet(IAP_PROCESSED_TX_STORAGE_KEY, JSON.stringify(updated));
  }

  private async fulfillOwnedVipAvatars(
    productIds: string[],
    options: { equipFirst?: boolean } = {}
  ): Promise<{ restoredAvatarIds: VipAvatarKey[]; restoredProductIds: string[]; profile?: PlayerProfile }> {
    const restoredAvatarIds: VipAvatarKey[] = [];
    const restoredProductIds: string[] = [];
    const shopIdsToMerge: string[] = [];
    let latestProfile: PlayerProfile | undefined;

    for (const productId of productIds) {
      const def = getIapProductById(productId);
      if (!def || def.type !== 'non_consumable' || !isIapAvatarReward(def.reward)) {
        continue;
      }
      const grantRes = await playerProfileService.grantVipAvatarUnlock(def.reward.avatarId, {
        equip: Boolean(options.equipFirst && restoredAvatarIds.length === 0),
      });
      if (grantRes.success) {
        restoredAvatarIds.push(def.reward.avatarId);
        restoredProductIds.push(def.productId);
        shopIdsToMerge.push(def.shopItemId);
        latestProfile = grantRes.profile;
      }
    }

    if (shopIdsToMerge.length > 0) {
      const shop = getShopService();
      if (shop && typeof shop.mergeInventory === 'function') {
        await shop.mergeInventory(shopIdsToMerge).catch(() => {});
      }
    }

    return { restoredAvatarIds, restoredProductIds, profile: latestProfile };
  }

  /**
   * Executes a Google Play Store purchase via RevenueCat, prevents duplicate transaction
   * crediting, handles user cancellations silently, and immediately fulfills rewards.
   */
  public async purchaseIapProduct(productIdOrShopItemId: string): Promise<IapPurchaseResult> {
    const def =
      getIapProductById(productIdOrShopItemId) ??
      getIapProductByShopItemId(productIdOrShopItemId);

    if (!def) {
      return {
        success: false,
        cancelled: false,
        productId: productIdOrShopItemId,
        message: 'Product not found in store catalog.',
        error: 'Product not found in store catalog.',
      };
    }

    if (!this.isIapConfigured()) {
      return {
        success: false,
        cancelled: false,
        productId: def.productId,
        message: IAP_UNAVAILABLE_LAUNCH_MESSAGE,
        error: IAP_UNAVAILABLE_LAUNCH_MESSAGE,
      };
    }

    const initialized = await this.initialize();
    const purchases = this.resolvePurchasesModule();
    if (!initialized || !purchases) {
      return {
        success: false,
        cancelled: false,
        productId: def.productId,
        message: IAP_UNAVAILABLE_LAUNCH_MESSAGE,
        error: IAP_UNAVAILABLE_LAUNCH_MESSAGE,
      };
    }

    let storeProduct = this.storeProductsById.get(def.productId) ?? null;
    if (!storeProduct) {
      await this.fetchStoreProducts();
      storeProduct = this.storeProductsById.get(def.productId) ?? null;
    }

    if (!storeProduct) {
      return {
        success: false,
        cancelled: false,
        productId: def.productId,
        message: `${def.title} is not available on Google Play yet.`,
        error: 'Store product unavailable.',
      };
    }

    try {
      const purchaseRes = await purchases.purchaseStoreProduct(storeProduct);
      const txId =
        purchaseRes?.transaction?.transactionIdentifier?.trim() ||
        purchaseRes?.transaction?.purchaseToken?.trim() ||
        '';

      if (txId) {
        const processed = await this.getProcessedTransactionIds();
        if (processed.includes(txId)) {
          return {
            success: true,
            cancelled: false,
            alreadyProcessed: true,
            productId: def.productId,
            transactionId: txId,
            profile: await playerProfileService.getProfile(),
            message: `${def.title} was already credited!`,
          };
        }
      }

      if (def.type === 'non_consumable' && isIapAvatarReward(def.reward)) {
        const grantRes = await playerProfileService.grantVipAvatarUnlock(def.reward.avatarId, {
          equip: true,
        });
        if (!grantRes.success) {
          return {
            success: false,
            cancelled: false,
            productId: def.productId,
            transactionId: txId || undefined,
            message: grantRes.error || 'Could not unlock VIP avatar.',
            error: grantRes.error || 'Could not unlock VIP avatar.',
          };
        }

        const shop = getShopService();
        if (shop && typeof shop.mergeInventory === 'function') {
          await shop.mergeInventory([def.shopItemId]).catch(() => {});
        }
        if (txId) {
          await this.markTransactionProcessed(txId);
        }

        return {
          success: true,
          cancelled: false,
          productId: def.productId,
          transactionId: txId || undefined,
          unlockedAvatarId: def.reward.avatarId,
          profile: grantRes.profile,
          message: `Unlocked & Equipped ${def.title}!`,
        };
      }

      // Consumable currency pack fulfillment
      const currencyReward = def.reward as IapCurrencyReward;
      const updatedProfile = await playerProfileService.addCurrency(
        currencyReward.coins,
        currencyReward.gems
      );
      if (txId) {
        await this.markTransactionProcessed(txId);
      }

      const rewardParts: string[] = [];
      if (currencyReward.coins > 0) {
        rewardParts.push(`+${currencyReward.coins.toLocaleString()} Coins`);
      }
      if (currencyReward.gems > 0) {
        rewardParts.push(`+${currencyReward.gems.toLocaleString()} Gems`);
      }

      return {
        success: true,
        cancelled: false,
        productId: def.productId,
        transactionId: txId || undefined,
        coinsAwarded: currencyReward.coins,
        gemsAwarded: currencyReward.gems,
        profile: updatedProfile,
        message: `${rewardParts.join(' & ')} added to your balance!`,
      };
    } catch (err: any) {
      if (isPurchaseCancelledError(err, purchases)) {
        return {
          success: false,
          cancelled: true,
          productId: def.productId,
          message: 'Purchase cancelled.',
        };
      }

      if (isPaymentPendingError(err, purchases)) {
        return {
          success: false,
          cancelled: false,
          pending: true,
          productId: def.productId,
          message: 'Payment is pending Google Play confirmation.',
        };
      }

      if (isAlreadyPurchasedError(err, purchases) && def.type === 'non_consumable') {
        const fulfilled = await this.fulfillOwnedVipAvatars([def.productId], { equipFirst: true });
        if (fulfilled.restoredAvatarIds.length > 0) {
          return {
            success: true,
            cancelled: false,
            alreadyProcessed: true,
            productId: def.productId,
            unlockedAvatarId: fulfilled.restoredAvatarIds[0],
            profile: fulfilled.profile,
            message: `${def.title} restored & equipped!`,
          };
        }
      }

      const errorMessage =
        typeof err?.message === 'string' && err.message.trim()
          ? err.message.trim()
          : 'Could not complete purchase. Please try again.';

      return {
        success: false,
        cancelled: false,
        productId: def.productId,
        message: errorMessage,
        error: errorMessage,
      };
    }
  }

  /**
   * Restores previous non-consumable VIP Avatar purchases from Google Play / RevenueCat.
   * Consumable packs are intentionally excluded per Google Play & RevenueCat policy.
   */
  public async restoreIapPurchases(): Promise<IapRestoreResult> {
    if (!this.isIapConfigured()) {
      return {
        success: false,
        restoredAvatarIds: [],
        restoredProductIds: [],
        message: IAP_UNAVAILABLE_LAUNCH_MESSAGE,
        error: IAP_UNAVAILABLE_LAUNCH_MESSAGE,
      };
    }

    const initialized = await this.initialize();
    const purchases = this.resolvePurchasesModule();
    if (!initialized || !purchases) {
      return {
        success: false,
        restoredAvatarIds: [],
        restoredProductIds: [],
        message: IAP_UNAVAILABLE_LAUNCH_MESSAGE,
        error: IAP_UNAVAILABLE_LAUNCH_MESSAGE,
      };
    }

    try {
      const customerInfo = await purchases.restorePurchases();
      const ownedProductIds = extractOwnedProductIds(customerInfo);
      const { restoredAvatarIds, restoredProductIds, profile } =
        await this.fulfillOwnedVipAvatars(ownedProductIds, { equipFirst: false });

      if (restoredAvatarIds.length === 0) {
        return {
          success: true,
          restoredAvatarIds: [],
          restoredProductIds: [],
          profile: await playerProfileService.getProfile(),
          message: 'No previous VIP purchases found to restore.',
        };
      }

      return {
        success: true,
        restoredAvatarIds,
        restoredProductIds,
        profile,
        message: `Restored ${restoredAvatarIds.length} VIP Avatar${restoredAvatarIds.length === 1 ? '' : 's'}!`,
      };
    } catch (err: any) {
      const errorMessage =
        typeof err?.message === 'string' && err.message.trim()
          ? err.message.trim()
          : 'Could not restore purchases. Please try again.';
      return {
        success: false,
        restoredAvatarIds: [],
        restoredProductIds: [],
        message: errorMessage,
        error: errorMessage,
      };
    }
  }

  /**
   * Test-only helper to inject mock RevenueCat SDK, platform OS, and API keys cleanly.
   */
  public __setTestOverrides(overrides: IapTestOverrides | null): void {
    this.testOverrides = overrides;
    this.initializedApiKey = null;
    this.loggedInUserId = null;
    this.storeProductsById.clear();
  }

  public async __resetForTests(): Promise<void> {
    this.testOverrides = null;
    this.initializedApiKey = null;
    this.loggedInUserId = null;
    this.storeProductsById.clear();
    this.processedTxIdsCache = null;
    await storageRemove(IAP_PROCESSED_TX_STORAGE_KEY);
  }
}

export const iapService = new IapService();

export const isIapConfigured = (): boolean => iapService.isIapConfigured();
export const initializeIap = (userId?: string | null): Promise<boolean> =>
  iapService.initialize(userId);
export const fetchStoreProducts = (): Promise<IapCatalogProduct[]> =>
  iapService.fetchStoreProducts();
export const purchaseIapProduct = (productId: string): Promise<IapPurchaseResult> =>
  iapService.purchaseIapProduct(productId);
export const restoreIapPurchases = (): Promise<IapRestoreResult> =>
  iapService.restoreIapPurchases();
