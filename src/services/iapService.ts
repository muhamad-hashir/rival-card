// src/services/iapService.ts - Direct Client-Side Google Play Billing Service via expo-iap
import AsyncStorage from '@react-native-async-storage/async-storage';
import { isVipAvatarUnlocked } from '../constants/avatars';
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
import { PLAY_LICENSE_KEY } from '../constants/playLicenseKey';
import { isPlayLicenseKey, PlayReceipt, readPlayReceipt } from '../utils/playReceipt';
import { playerProfileService, PlayerProfile } from './playerProfileService';
import { ANDROID_PACKAGE_ID } from './reviewService';
import { isExpoGoRuntime } from './googleMobileAdsLoader';
import { getExpoIapModule } from './expoIapLoader';
import type {
  ExpoIapErrorLike,
  ExpoIapModuleLike,
  ExpoIapProductLike,
  ExpoIapPurchaseLike,
  ExpoIapSubscriptionLike,
} from './expoIapTypes';

export const IAP_PROCESSED_TX_STORAGE_KEY = '@rivalcard:iap_processed_tx_ids';
export const IAP_UNAVAILABLE_LAUNCH_MESSAGE =
  'In-app purchases will unlock once Rival Card goes live on Google Play!';

export const IAP_NOT_CONFIRMED_MESSAGE =
  'Google Play did not confirm this purchase, so nothing was added.';

const MAX_TRACKED_TRANSACTION_IDS = 200;
const PURCHASE_RESPONSE_TIMEOUT_MS = 90_000;

export interface IapCatalogProduct {
  productId: string;
  shopItemId: string;
  title: string;
  type: IapProductType;
  displayPrice: string;
  priceAmount: number;
  currencyCode: string;
  isLiveStorePrice: boolean;
  isAvailable: boolean;
  storeProduct: ExpoIapProductLike | null;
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
  isExpoGo?: boolean;
  expoIapModule?: ExpoIapModuleLike | null;
  licenseKey?: string;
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

function normalizeErrorCode(err: unknown): string {
  if (!err || typeof err !== 'object') return '';
  const raw = (err as any).code;
  return raw !== undefined && raw !== null ? String(raw).trim() : '';
}

function isCancelledBillingError(err: unknown, expoIap?: ExpoIapModuleLike | null): boolean {
  if (!err || typeof err !== 'object') return false;
  if (typeof expoIap?.isUserCancelledError === 'function' && expoIap.isUserCancelledError(err)) {
    return true;
  }
  const code = normalizeErrorCode(err);
  const cancelledEnum = expoIap?.ErrorCode?.UserCancelled ?? 'user-cancelled';
  return (
    code === cancelledEnum ||
    code === 'E_USER_CANCELLED' ||
    code === 'E_USER_CANCELED' ||
    code === 'user-cancelled' ||
    code === 'UserCancelled' ||
    (err as any).userCancelled === true
  );
}

function isAlreadyOwnedBillingError(err: unknown, expoIap?: ExpoIapModuleLike | null): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = normalizeErrorCode(err);
  const alreadyEnum = expoIap?.ErrorCode?.AlreadyOwned ?? 'already-owned';
  return (
    code === alreadyEnum ||
    code === 'E_ALREADY_OWNED' ||
    code === 'already-owned' ||
    code === 'AlreadyOwned'
  );
}

function isPendingBillingError(err: unknown, expoIap?: ExpoIapModuleLike | null): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = normalizeErrorCode(err);
  const deferredEnum = expoIap?.ErrorCode?.DeferredPayment ?? 'deferred-payment';
  return (
    code === deferredEnum ||
    code === 'deferred-payment' ||
    code === 'E_DEFERRED_PAYMENT' ||
    code === 'PAYMENT_PENDING_ERROR'
  );
}

function extractReadableErrorMessage(err: unknown, expoIap?: ExpoIapModuleLike | null): string {
  if (typeof expoIap?.getUserFriendlyErrorMessage === 'function') {
    try {
      const msg = expoIap.getUserFriendlyErrorMessage(err as any);
      if (typeof msg === 'string' && msg.trim()) {
        return msg.trim();
      }
    } catch {
      // ignore fallback to error.message
    }
  }
  if (err && typeof err === 'object' && typeof (err as any).message === 'string') {
    const raw = (err as any).message.trim();
    if (raw) return raw;
  }
  return 'Could not complete purchase. Please try again.';
}

function getPurchaseSku(purchase?: ExpoIapPurchaseLike | null): string {
  if (!purchase) return '';
  if (typeof purchase.productId === 'string' && purchase.productId.trim()) {
    return purchase.productId.trim();
  }
  if (Array.isArray(purchase.ids) && typeof purchase.ids[0] === 'string') {
    return purchase.ids[0].trim();
  }
  return '';
}

function toObfuscatedAccountId(userId?: string | null): string | undefined {
  const clean = userId?.trim();
  if (!clean) return undefined;
  return clean.slice(0, 64);
}

interface PendingPurchaseResolver {
  productId: string;
  resolve: (result: IapPurchaseResult) => void;
  timer: ReturnType<typeof setTimeout>;
}

type PurchaseOutcomeListener = (result: IapPurchaseResult) => void;

class IapService {
  private testOverrides: IapTestOverrides | null = null;
  private isConnected = false;
  private connectPromise: Promise<boolean> | null = null;
  private currentUserId: string | null = null;
  private storeProductsById: Map<string, ExpoIapProductLike> = new Map();
  private processedTxIdsCache: string[] | null = null;
  private updatedSub: ExpoIapSubscriptionLike | null = null;
  private errorSub: ExpoIapSubscriptionLike | null = null;
  private activePurchase: PendingPurchaseResolver | null = null;
  private purchaseListeners: Set<PurchaseOutcomeListener> = new Set();
  private ownedAvatarProductIds: Set<string> = new Set();
  private profileUnsubscribe: (() => void) | null = null;
  private returningAvatars: Promise<void> | null = null;

  private getPlatformOS(): string {
    return this.testOverrides?.platformOS ?? defaultPlatformOS();
  }

  private getIsExpoGo(): boolean {
    if (this.testOverrides && typeof this.testOverrides.isExpoGo === 'boolean') {
      return this.testOverrides.isExpoGo;
    }
    return isExpoGoRuntime();
  }

  private resolveExpoIapModule(): ExpoIapModuleLike | null {
    if (this.testOverrides && 'expoIapModule' in this.testOverrides) {
      return this.testOverrides.expoIapModule ?? null;
    }
    return getExpoIapModule();
  }

  private getLicenseKey(): string {
    return this.testOverrides?.licenseKey ?? PLAY_LICENSE_KEY;
  }

  /**
   * The receipt of a purchase, but only when Google Play signed it for this game and this product.
   * Nothing may be given to the player without it: a patched phone can claim any purchase.
   */
  private readConfirmedReceipt(purchase: ExpoIapPurchaseLike, productId: string): PlayReceipt | null {
    const receipt = readPlayReceipt(purchase.dataAndroid, purchase.signatureAndroid, this.getLicenseKey());
    if (!receipt || receipt.isPending) return null;
    if (receipt.packageName !== ANDROID_PACKAGE_ID || !receipt.productIds.includes(productId)) return null;
    return receipt;
  }

  /**
   * Returns true on Android native builds where the `expo-iap` module is linked
   * (excluding Web, Node, and Expo Go) and receipts can be checked. Without the key the store stays closed,
   * so nobody pays for something the game would then refuse to give.
   */
  public isIapConfigured(): boolean {
    if (this.getPlatformOS() !== 'android') {
      return false;
    }
    if (this.getIsExpoGo()) {
      return false;
    }
    return Boolean(this.resolveExpoIapModule()) && isPlayLicenseKey(this.getLicenseKey());
  }

  /**
   * Keeps the signed-in Supabase user ID locally so Android Play Billing can optionally
   * attach an `obfuscatedAccountId` without needing any external third-party SDK.
   */
  public async syncUser(userId?: string | null): Promise<void> {
    this.currentUserId = userId?.trim() || null;
  }

  /**
   * Subscribe to background or foreground purchase outcomes (e.g., pending payments
   * resolving asynchronously while the Shop is open).
   */
  public subscribePurchases(listener: PurchaseOutcomeListener): () => void {
    this.purchaseListeners.add(listener);
    return () => {
      this.purchaseListeners.delete(listener);
    };
  }

  private emitPurchaseOutcome(result: IapPurchaseResult): void {
    for (const listener of this.purchaseListeners) {
      try {
        listener(result);
      } catch {
        // ignore listener errors
      }
    }
  }

  private settleActivePurchase(result: IapPurchaseResult): void {
    const pending = this.activePurchase;
    if (pending && (!result.productId || pending.productId === result.productId)) {
      clearTimeout(pending.timer);
      this.activePurchase = null;
      pending.resolve(result);
    }
    this.emitPurchaseOutcome(result);
  }

  private attachListeners(expoIap: ExpoIapModuleLike): void {
    if (!this.updatedSub) {
      this.updatedSub = expoIap.purchaseUpdatedListener((purchase) => {
        void this.handlePurchaseUpdate(purchase, expoIap);
      });
    }
    if (!this.errorSub) {
      this.errorSub = expoIap.purchaseErrorListener((error) => {
        void this.handlePurchaseError(error, expoIap);
      });
    }
  }

  private detachListeners(): void {
    try {
      this.updatedSub?.remove?.();
    } catch {
      // ignore
    }
    try {
      this.errorSub?.remove?.();
    } catch {
      // ignore
    }
    this.updatedSub = null;
    this.errorSub = null;
  }

  /**
   * Initializes Google Play Billing connection once on startup or Shop open,
   * registering purchase update/error listeners cleanly.
   */
  public async initialize(userId?: string | null): Promise<boolean> {
    if (userId !== undefined) {
      this.currentUserId = userId?.trim() || null;
    }

    if (!this.isIapConfigured()) {
      return false;
    }

    const expoIap = this.resolveExpoIapModule();
    if (!expoIap) {
      return false;
    }

    if (this.isConnected) {
      this.attachListeners(expoIap);
      return true;
    }

    if (this.connectPromise) {
      return this.connectPromise;
    }

    this.connectPromise = (async () => {
      try {
        this.attachListeners(expoIap);
        const connected = await expoIap.initConnection();
        this.isConnected = Boolean(connected);
        if (!this.isConnected) {
          this.detachListeners();
        }
        return this.isConnected;
      } catch (err) {
        console.warn('[IapService] Google Play Billing initConnection warning:', err);
        this.isConnected = false;
        this.detachListeners();
        return false;
      } finally {
        this.connectPromise = null;
      }
    })();

    return this.connectPromise;
  }

  /**
   * Closes the Google Play Billing connection and unregisters active listeners.
   */
  public async disconnect(): Promise<void> {
    if (this.activePurchase) {
      clearTimeout(this.activePurchase.timer);
      const pending = this.activePurchase;
      this.activePurchase = null;
      pending.resolve({
        success: false,
        cancelled: true,
        productId: pending.productId,
        message: 'Store connection closed.',
      });
    }

    this.detachListeners();
    const wasConnected = this.isConnected;
    this.isConnected = false;
    this.connectPromise = null;

    if (!wasConnected) return;
    const expoIap = this.resolveExpoIapModule();
    if (!expoIap) return;

    try {
      await expoIap.endConnection();
    } catch {
      // ignore cleanup failures
    }
  }

  private buildUnavailableCatalog(displayLabel: string, useFallbackPrices: boolean): IapCatalogProduct[] {
    return IAP_PRODUCT_LIST.map((def) => ({
      productId: def.productId,
      shopItemId: def.shopItemId,
      title: def.title,
      type: def.type,
      displayPrice: useFallbackPrices ? def.fallbackDisplayPrice : displayLabel,
      priceAmount: def.fallbackAmountUsd,
      currencyCode: 'USD',
      isLiveStorePrice: false,
      isAvailable: false,
      storeProduct: this.storeProductsById.get(def.productId) ?? null,
      reward: def.reward,
    }));
  }

  /**
   * Queries Google Play Billing via `fetchProducts({ skus, type: 'in-app' })`
   * and maps localized prices to the catalog. Active SKUs show live Play pricing;
   * inactive/unreturned SKUs cleanly fall back to `'Coming Soon'` (`isAvailable: false`).
   */
  public async fetchStoreProducts(): Promise<IapCatalogProduct[]> {
    if (!this.isIapConfigured()) {
      return this.buildUnavailableCatalog('Coming Soon', true);
    }

    const connected = await this.initialize();
    const expoIap = this.resolveExpoIapModule();
    if (!connected || !expoIap) {
      return this.buildUnavailableCatalog('Coming Soon', false);
    }

    this.storeProductsById.clear();

    try {
      const liveProducts = await expoIap.fetchProducts({
        skus: [...IAP_PRODUCT_IDS],
        type: 'in-app',
      });
      if (Array.isArray(liveProducts)) {
        for (const prod of liveProducts) {
          const id = prod?.id?.trim();
          if (id) {
            this.storeProductsById.set(id, prod);
          }
        }
      }
    } catch (err) {
      console.warn('[IapService] Failed to fetch Google Play products:', err);
    }

    return IAP_PRODUCT_LIST.map((def) => {
      const live = this.storeProductsById.get(def.productId) ?? null;
      const livePrice =
        live?.displayPrice?.trim() ||
        live?.localizedPrice?.trim() ||
        '';
      const isLive = Boolean(live && livePrice);

      return {
        productId: def.productId,
        shopItemId: def.shopItemId,
        title: live?.title || live?.displayName || live?.nameAndroid || def.title,
        type: def.type,
        displayPrice: isLive ? livePrice : 'Coming Soon',
        priceAmount: typeof live?.price === 'number' ? live.price : def.fallbackAmountUsd,
        currencyCode: live?.currency || 'USD',
        isLiveStorePrice: isLive,
        isAvailable: isLive,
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
    options: { equipFirst?: boolean; isReturned?: boolean } = {}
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
        isReturned: options.isReturned,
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

  private async finalizePlayTransaction(
    expoIap: ExpoIapModuleLike,
    purchase: ExpoIapPurchaseLike,
    isConsumable: boolean
  ): Promise<void> {
    if (!isConsumable && purchase.isAcknowledgedAndroid === true) {
      return;
    }
    try {
      await expoIap.finishTransaction({ purchase, isConsumable });
    } catch (err) {
      console.warn('[IapService] finishTransaction warning:', err);
    }
  }

  private async handlePurchaseUpdate(
    purchase: ExpoIapPurchaseLike,
    expoIap: ExpoIapModuleLike
  ): Promise<void> {
    const sku = getPurchaseSku(purchase);
    const def = getIapProductById(sku);
    if (!def) {
      if (this.activePurchase) {
        this.settleActivePurchase({
          success: false,
          cancelled: false,
          productId: sku,
          message: 'Unknown product returned by Google Play.',
          error: 'Unknown product returned by Google Play.',
        });
      }
      return;
    }

    if (purchase.purchaseState === 'pending') {
      this.settleActivePurchase({
        success: false,
        cancelled: false,
        pending: true,
        productId: def.productId,
        message: 'Payment is pending Google Play confirmation.',
      });
      return;
    }

    // Not finished on purpose: Google Play refunds a real payment by itself when a purchase is never finished
    const receipt = this.readConfirmedReceipt(purchase, def.productId);
    if (!receipt) {
      console.error('[IapService] Purchase without a valid Google Play signature:', def.productId);
      this.settleActivePurchase({
        success: false,
        cancelled: false,
        productId: def.productId,
        message: IAP_NOT_CONFIRMED_MESSAGE,
        error: IAP_NOT_CONFIRMED_MESSAGE,
      });
      return;
    }

    const isConsumable = def.type === 'consumable';
    const txKey = receipt.transactionKey;

    const processed = await this.getProcessedTransactionIds();
    if (processed.includes(txKey)) {
      await this.finalizePlayTransaction(expoIap, purchase, isConsumable);
      this.settleActivePurchase({
        success: true,
        cancelled: false,
        alreadyProcessed: true,
        productId: def.productId,
        transactionId: txKey,
        profile: await playerProfileService.getProfile(),
        message: `${def.title} was already credited!`,
      });
      return;
    }

    if (def.type === 'non_consumable' && isIapAvatarReward(def.reward)) {
      const grantRes = await playerProfileService.grantVipAvatarUnlock(def.reward.avatarId, {
        equip: true,
      });
      if (!grantRes.success) {
        this.settleActivePurchase({
          success: false,
          cancelled: false,
          productId: def.productId,
          transactionId: txKey,
          message: grantRes.error || 'Could not unlock VIP avatar.',
          error: grantRes.error || 'Could not unlock VIP avatar.',
        });
        return;
      }

      this.ownedAvatarProductIds.add(def.productId);
      const shop = getShopService();
      if (shop && typeof shop.mergeInventory === 'function') {
        await shop.mergeInventory([def.shopItemId]).catch(() => {});
      }

      await this.markTransactionProcessed(txKey);
      await this.finalizePlayTransaction(expoIap, purchase, false);

      this.settleActivePurchase({
        success: true,
        cancelled: false,
        productId: def.productId,
        transactionId: txKey,
        unlockedAvatarId: def.reward.avatarId,
        profile: grantRes.profile,
        message: `Unlocked & Equipped ${def.title}!`,
      });
      return;
    }

    // Consumable currency pack fulfillment
    const currencyReward = def.reward as IapCurrencyReward;
    const updatedProfile = await playerProfileService.addCurrency(
      currencyReward.coins,
      currencyReward.gems
    );

    await this.markTransactionProcessed(txKey);
    await this.finalizePlayTransaction(expoIap, purchase, true);

    const rewardParts: string[] = [];
    if (currencyReward.coins > 0) {
      rewardParts.push(`+${currencyReward.coins.toLocaleString()} Coins`);
    }
    if (currencyReward.gems > 0) {
      rewardParts.push(`+${currencyReward.gems.toLocaleString()} Gems`);
    }

    this.settleActivePurchase({
      success: true,
      cancelled: false,
      productId: def.productId,
      transactionId: txKey,
      coinsAwarded: currencyReward.coins,
      gemsAwarded: currencyReward.gems,
      profile: updatedProfile,
      message: `${rewardParts.join(' & ')} added to your balance!`,
    });
  }

  private async handlePurchaseError(
    error: ExpoIapErrorLike,
    expoIap: ExpoIapModuleLike
  ): Promise<void> {
    const sku = error?.productId?.trim() || this.activePurchase?.productId || '';
    const def = getIapProductById(sku);

    if (isCancelledBillingError(error, expoIap)) {
      this.settleActivePurchase({
        success: false,
        cancelled: true,
        productId: def?.productId ?? sku,
        message: 'Purchase cancelled.',
      });
      return;
    }

    if (isPendingBillingError(error, expoIap)) {
      this.settleActivePurchase({
        success: false,
        cancelled: false,
        pending: true,
        productId: def?.productId ?? sku,
        message: 'Payment is pending Google Play confirmation.',
      });
      return;
    }

    if (isAlreadyOwnedBillingError(error, expoIap) && def?.type === 'non_consumable') {
      const restored = await this.restoreIapPurchases();
      if (restored.restoredProductIds.includes(def.productId)) {
        this.settleActivePurchase({
          success: true,
          cancelled: false,
          alreadyProcessed: true,
          productId: def.productId,
          unlockedAvatarId: isIapAvatarReward(def.reward) ? def.reward.avatarId : undefined,
          profile: restored.profile,
          message: `${def.title} restored & equipped!`,
        });
        return;
      }
    }

    const msg = extractReadableErrorMessage(error, expoIap);
    this.settleActivePurchase({
      success: false,
      cancelled: false,
      productId: def?.productId ?? sku,
      message: msg,
      error: msg,
    });
  }

  /**
   * Triggers a direct Google Play Billing purchase via `requestPurchase`
   * and resolves once `purchaseUpdatedListener` or `purchaseErrorListener` settles.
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

    if (this.activePurchase) {
      return {
        success: false,
        cancelled: false,
        productId: def.productId,
        message: 'Another purchase is already in progress.',
        error: 'Another purchase is already in progress.',
      };
    }

    const connected = await this.initialize();
    const expoIap = this.resolveExpoIapModule();
    if (!connected || !expoIap) {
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
        message: `${def.title} is coming soon on Google Play.`,
        error: 'Store product unavailable.',
      };
    }

    return new Promise<IapPurchaseResult>((resolve) => {
      const timer = setTimeout(() => {
        if (this.activePurchase?.productId === def.productId) {
          this.activePurchase = null;
          resolve({
            success: false,
            cancelled: false,
            productId: def.productId,
            message: 'Google Play Billing timed out. Please try again.',
            error: 'Purchase request timed out.',
          });
        }
      }, PURCHASE_RESPONSE_TIMEOUT_MS);

      this.activePurchase = {
        productId: def.productId,
        resolve,
        timer,
      };

      const obfuscatedAccountId = toObfuscatedAccountId(this.currentUserId);
      expoIap
        .requestPurchase({
          request: {
            google: {
              skus: [def.productId],
              ...(obfuscatedAccountId ? { obfuscatedAccountId } : {}),
            },
          },
          type: 'in-app',
        })
        .catch((err) => {
          void this.handlePurchaseError(
            {
              ...(err && typeof err === 'object' ? err : {}),
              productId: def.productId,
              message: err?.message,
              code: err?.code,
            },
            expoIap
          );
        });
    });
  }

  /**
   * Restores owned non-consumable VIP Avatar purchases from Google Play via `getAvailablePurchases()`.
   * Consumable packs are intentionally excluded per Google Play policy.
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

    const connected = await this.initialize();
    const expoIap = this.resolveExpoIapModule();
    if (!connected || !expoIap) {
      return {
        success: false,
        restoredAvatarIds: [],
        restoredProductIds: [],
        message: IAP_UNAVAILABLE_LAUNCH_MESSAGE,
        error: IAP_UNAVAILABLE_LAUNCH_MESSAGE,
      };
    }

    try {
      const ownedNonConsumableIds = await this.fetchOwnedAvatarProductIds(expoIap);

      const { restoredAvatarIds, restoredProductIds, profile } =
        await this.fulfillOwnedVipAvatars(ownedNonConsumableIds, {
          equipFirst: false,
        });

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
      const errorMessage = extractReadableErrorMessage(err, expoIap);
      return {
        success: false,
        restoredAvatarIds: [],
        restoredProductIds: [],
        message: errorMessage,
        error: errorMessage,
      };
    }
  }

  /** Paid avatars that belong to the Google Play account on this phone. Also confirms them, or Google refunds them. */
  private async fetchOwnedAvatarProductIds(expoIap: ExpoIapModuleLike): Promise<string[]> {
    const available = await expoIap.getAvailablePurchases();
    const owned = new Set<string>();
    for (const purchase of Array.isArray(available) ? available : []) {
      if (!purchase || purchase.purchaseState === 'pending') continue;
      const def = getIapProductById(getPurchaseSku(purchase));
      if (def?.type !== 'non_consumable') continue;
      if (!this.readConfirmedReceipt(purchase, def.productId)) continue;
      owned.add(def.productId);
      await this.finalizePlayTransaction(expoIap, purchase, false);
    }
    return [...owned];
  }

  /**
   * Makes sure a player never loses an avatar they paid for. Asks Google Play what they own, gives back what
   * the profile is missing, and does so again whenever the profile is replaced (sign-out, sign-in).
   */
  public async keepOwnedAvatars(): Promise<void> {
    const expoIap = this.resolveExpoIapModule();
    if (!(await this.initialize()) || !expoIap) return;
    try {
      const owned = await this.fetchOwnedAvatarProductIds(expoIap);
      owned.forEach((productId) => this.ownedAvatarProductIds.add(productId));
    } catch (err) {
      console.warn('[IapService] Could not read owned avatars:', err);
    }
    this.profileUnsubscribe ??= playerProfileService.subscribe(() => {
      void this.returnMissingAvatars();
    });
    await this.returnMissingAvatars();
  }

  private returnMissingAvatars(): Promise<void> {
    if (this.ownedAvatarProductIds.size === 0) return Promise.resolve();
    this.returningAvatars ??= this.grantMissingAvatars().finally(() => {
      this.returningAvatars = null;
    });
    return this.returningAvatars;
  }

  private async grantMissingAvatars(): Promise<void> {
    try {
      // The profile can be replaced once more while an avatar is being given back
      for (let attempt = 0; attempt < 3; attempt++) {
        const { unlockedAvatars } = await playerProfileService.getProfile();
        const missing = [...this.ownedAvatarProductIds].filter((productId) => {
          const reward = getIapProductById(productId)?.reward;
          return reward && isIapAvatarReward(reward) && !isVipAvatarUnlocked(unlockedAvatars, reward.avatarId);
        });
        if (missing.length === 0) return;
        await this.fulfillOwnedVipAvatars(missing, { isReturned: true });
      }
    } catch (err) {
      console.warn('[IapService] Could not give back an owned avatar:', err);
    }
  }

  private forgetOwnedAvatars(): void {
    this.profileUnsubscribe?.();
    this.profileUnsubscribe = null;
    this.ownedAvatarProductIds.clear();
  }

  /**
   * Test-only helper to inject mock expo-iap module & platform OS cleanly.
   */
  public __setTestOverrides(overrides: IapTestOverrides | null): void {
    if (this.activePurchase) {
      clearTimeout(this.activePurchase.timer);
      this.activePurchase = null;
    }
    this.detachListeners();
    this.forgetOwnedAvatars();
    this.testOverrides = overrides;
    this.isConnected = false;
    this.connectPromise = null;
    this.currentUserId = null;
    this.storeProductsById.clear();
  }

  public async __resetForTests(): Promise<void> {
    if (this.activePurchase) {
      clearTimeout(this.activePurchase.timer);
      this.activePurchase = null;
    }
    this.detachListeners();
    this.forgetOwnedAvatars();
    this.testOverrides = null;
    this.isConnected = false;
    this.connectPromise = null;
    this.currentUserId = null;
    this.storeProductsById.clear();
    this.processedTxIdsCache = null;
    this.purchaseListeners.clear();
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
