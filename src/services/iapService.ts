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
  IapProductDefinition,
  IapProductType,
  isIapAvatarReward,
} from '../constants/iapProducts';
import { PLAY_LICENSE_KEY } from '../constants/playLicenseKey';
import { isPlayLicenseKey, PlayReceipt, readPlayReceipt } from '../utils/playReceipt';
import { playerProfileService, PlayerProfile } from './playerProfileService';
import type { PaidPack } from '../utils/cloudMerge';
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

export const IAP_OTHER_ACCOUNT_MESSAGE =
  'This pack belongs to another account or phone. Get it there, or Google Play refunds it within 3 days.';
export const IAP_NOT_SAVED_MESSAGE =
  'Your phone could not store this pack. It is safe with Google Play, and the game tries again.';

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

const describePacks = (coins: number, gems: number): string =>
  [coins > 0 && `+${coins.toLocaleString()} Coins`, gems > 0 && `+${gems.toLocaleString()} Gems`]
    .filter(Boolean)
    .join(' & ');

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
  private storeProductsById: Map<string, ExpoIapProductLike> = new Map();
  private processedTxIdsCache: string[] | null = null;
  private updatedSub: ExpoIapSubscriptionLike | null = null;
  private errorSub: ExpoIapSubscriptionLike | null = null;
  private activePurchase: PendingPurchaseResolver | null = null;
  private purchaseListeners: Set<PurchaseOutcomeListener> = new Set();
  private ownedAvatarProductIds: Set<string> = new Set();
  private profileUnsubscribe: (() => void) | null = null;
  private returningAvatars: Promise<void> | null = null;
  /** Until Google Play is asked: a quick second tap must not start a second purchase. */
  private isStartingPurchase = false;
  private packQueue: Promise<unknown> = Promise.resolve();
  private lastProfileId: string | null = null;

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

  /** A pack that a guest bought, checked once more before it moves into an account. */
  public isPackConfirmed({ key, coins, gems, receipt }: PaidPack): boolean {
    if (!receipt) return false;
    return IAP_PRODUCT_LIST.some(({ productId, reward }) => {
      if (isIapAvatarReward(reward) || coins > reward.coins || gems > reward.gems) return false;
      const purchase = {
        productId,
        purchaseState: 'purchased' as const,
        dataAndroid: receipt.data,
        signatureAndroid: receipt.signature,
      };
      return this.readConfirmedReceipt(purchase, productId)?.purchaseKey === key;
    });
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
  public async initialize(): Promise<boolean> {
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

    if (def.type === 'consumable') {
      const isBuyingNow = this.activePurchase?.productId === def.productId;
      this.settleActivePurchase(await this.deliverPack(expoIap, purchase, isBuyingNow));
      return;
    }

    const txKey = receipt.transactionKey;

    const processed = await this.getProcessedTransactionIds();
    if (processed.includes(txKey)) {
      await this.finalizePlayTransaction(expoIap, purchase, false);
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

    if (!isIapAvatarReward(def.reward)) return;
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
  }

  /**
   * Gives one coin or gem pack to the player: checks its receipt, adds it once, and only when it is stored on the
   * phone finishes the purchase. A purchase that is not finished stays with Google Play, so the next try finds it,
   * and Google Play refunds it after three days if it never arrives.
   */
  private async deliverPack(
    expoIap: ExpoIapModuleLike,
    purchase: ExpoIapPurchaseLike,
    isBuyingNow: boolean
  ): Promise<IapPurchaseResult> {
    const def = getIapProductById(getPurchaseSku(purchase))!;
    const { coins, gems } = def.reward as IapCurrencyReward;
    const refuse = (message: string): IapPurchaseResult => ({
      success: false,
      cancelled: false,
      productId: def.productId,
      message,
      error: message,
    });

    const receipt = this.readConfirmedReceipt(purchase, def.productId);
    if (!receipt?.purchaseKey) return refuse(IAP_NOT_CONFIRMED_MESSAGE);

    // Older app versions only remembered packs in this list
    const processed = await this.getProcessedTransactionIds();
    const names = [receipt.transactionKey, purchase.transactionId, purchase.purchaseToken, purchase.id];
    const wasProcessed = names.some((name) => name && processed.includes(name));
    const pack: PaidPack = {
      key: receipt.purchaseKey,
      coins,
      gems,
      receipt: { data: purchase.dataAndroid!, signature: purchase.signatureAndroid! },
    };
    const { result, profile } = wasProcessed
      ? { result: 'already' as const, profile: await playerProfileService.getProfile() }
      : await playerProfileService.creditPaidPack(pack, { id: receipt.buyerId, isBuyingNow });
    if (result === 'other_account') return refuse(IAP_OTHER_ACCOUNT_MESSAGE);
    if (result === 'not_saved') return refuse(IAP_NOT_SAVED_MESSAGE);

    await this.markTransactionProcessed(receipt.transactionKey);
    await this.finalizePlayTransaction(expoIap, purchase, true);

    const delivered = {
      success: true,
      cancelled: false,
      productId: def.productId,
      transactionId: receipt.transactionKey,
      profile,
    };
    if (result === 'already') {
      return { ...delivered, alreadyProcessed: true, message: `${def.title} was already credited!` };
    }
    return {
      ...delivered,
      coinsAwarded: coins,
      gemsAwarded: gems,
      message: `${describePacks(coins, gems)} added to your balance!`,
    };
  }

  /**
   * Finds paid packs that never arrived, for example because the app was closed or the payment was slow.
   * Call it at the app start and when the player comes back to the app. A purchase that is still open is left to
   * its own answer from Google Play, unless that answer was "already owned".
   */
  public deliverWaitingPacks(alreadyOwnedId?: string): Promise<IapPurchaseResult[]> {
    const next = this.packQueue.then(() => this.findWaitingPacks(alreadyOwnedId));
    this.packQueue = next;
    return next;
  }

  private async findWaitingPacks(alreadyOwnedId?: string): Promise<IapPurchaseResult[]> {
    const results: IapPurchaseResult[] = [];
    const expoIap = this.resolveExpoIapModule();
    if (!(await this.initialize()) || !expoIap) return results;
    try {
      const available = await expoIap.getAvailablePurchases();
      for (const purchase of Array.isArray(available) ? available : []) {
        if (!purchase || purchase.purchaseState === 'pending') continue;
        const def = getIapProductById(getPurchaseSku(purchase));
        if (def?.type !== 'consumable') continue;
        if (def.productId === this.activePurchase?.productId && def.productId !== alreadyOwnedId) continue;
        results.push(await this.deliverPack(expoIap, purchase, false));
      }
    } catch (err) {
      console.warn('[IapService] Could not look for waiting packs:', err);
    }
    return results;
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

    // The pack was paid before but not finished: this delivers it, and then it can be bought again
    if (isAlreadyOwnedBillingError(error, expoIap) && def?.type === 'consumable') {
      const waiting = (await this.deliverWaitingPacks(def.productId)).filter(({ productId }) => productId === def.productId);
      const found = waiting.find(({ coinsAwarded, gemsAwarded }) => coinsAwarded || gemsAwarded) ?? waiting[0];
      if (found) {
        this.settleActivePurchase(found);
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

    if (this.activePurchase || this.isStartingPurchase) {
      return {
        success: false,
        cancelled: false,
        productId: def.productId,
        message: 'Another purchase is already in progress.',
        error: 'Another purchase is already in progress.',
      };
    }

    this.isStartingPurchase = true;
    try {
      return await this.startPurchase(def);
    } finally {
      this.isStartingPurchase = false;
    }
  }

  private async startPurchase(def: IapProductDefinition): Promise<IapPurchaseResult> {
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

    const buyerId = await playerProfileService.getBuyerId();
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

      expoIap
        .requestPurchase({
          request: {
            google: {
              skus: [def.productId],
              obfuscatedAccountId: buyerId,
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
   * Restores owned non-consumable VIP Avatar purchases from Google Play via `getAvailablePurchases()`,
   * and delivers paid packs that never arrived. Packs that were added before are never given again.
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

      const packs = await this.deliverWaitingPacks();
      const sum = (kind: 'coinsAwarded' | 'gemsAwarded') => packs.reduce((total, pack) => total + (pack[kind] ?? 0), 0);
      const added = describePacks(sum('coinsAwarded'), sum('gemsAwarded'));
      const messages = [
        restoredAvatarIds.length > 0 &&
          `Restored ${restoredAvatarIds.length} VIP Avatar${restoredAvatarIds.length === 1 ? '' : 's'}!`,
        added && `${added} added to your balance!`,
      ].filter(Boolean);
      const problem = packs.find(({ success }) => !success)?.message;

      return {
        success: true,
        restoredAvatarIds,
        restoredProductIds,
        profile: added || !profile ? await playerProfileService.getProfile() : profile,
        message: messages.join(' ') || problem || 'No previous VIP purchases found to restore.',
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
    this.profileUnsubscribe ??= playerProfileService.subscribe(({ id }) => {
      void this.returnMissingAvatars();
      // A pack may be waiting for the account that signed in now
      if (this.lastProfileId && this.lastProfileId !== id) void this.deliverWaitingPacks();
      this.lastProfileId = id;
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
    this.lastProfileId = null;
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
    this.isStartingPurchase = false;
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
    this.isStartingPurchase = false;
    this.storeProductsById.clear();
    this.processedTxIdsCache = null;
    this.purchaseListeners.clear();
    await storageRemove(IAP_PROCESSED_TX_STORAGE_KEY);
  }
}

export const iapService = new IapService();

export const isIapConfigured = (): boolean => iapService.isIapConfigured();
export const initializeIap = (): Promise<boolean> => iapService.initialize();
export const fetchStoreProducts = (): Promise<IapCatalogProduct[]> =>
  iapService.fetchStoreProducts();
export const purchaseIapProduct = (productId: string): Promise<IapPurchaseResult> =>
  iapService.purchaseIapProduct(productId);
export const restoreIapPurchases = (): Promise<IapRestoreResult> =>
  iapService.restoreIapPurchases();
