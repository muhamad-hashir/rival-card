// src/__tests__/helpers/fakePlay.ts - Google Play for one Google account that can be used on several fake phones
import { createSign, generateKeyPairSync } from 'node:crypto';
import type { ExpoIapModuleLike, ExpoIapPurchaseLike } from '../../services/expoIapTypes';
import { pause } from './cloudKit';
import type { Phone } from './cloudKit';

const google = generateKeyPairSync('rsa', { modulusLength: 2048 });
const attacker = generateKeyPairSync('rsa', { modulusLength: 2048 });
const LICENSE_KEY = google.publicKey.export({ format: 'der', type: 'spki' }).toString('base64');

export interface Bought {
  token: string;
  productId: string;
  buyerId?: string;
  state: 'pending' | 'purchased' | 'consumed';
}

export class FakePlay {
  public purchases: Bought[] = [];
  /** How often a payment window was opened. */
  public windows = 0;
  /** Called at the moment a purchase is finished, to look at what is already stored. */
  public onFinish: (bought: Bought) => void = () => {};
  /** The next payments: paid at once, slow, or paid while the app gets no answer. */
  public payment: 'fast' | 'slow' | 'no_answer' = 'fast';
  public isFinishBroken = false;

  /** What the app gets. `forged`: signed by somebody else. */
  public receiptOf(bought: Bought, { forged = false, changes = {} as Record<string, unknown> } = {}): ExpoIapPurchaseLike {
    const { token, productId, buyerId, state } = bought;
    const dataAndroid = JSON.stringify({
      orderId: `GPA.${token}`,
      packageName: 'com.hashir.rivalcard',
      productId,
      purchaseTime: 1_766_600_000_000,
      purchaseState: state === 'pending' ? 4 : 0,
      purchaseToken: token,
      obfuscatedAccountId: buyerId,
      ...changes,
    });
    return {
      id: `GPA.${token}`,
      transactionId: `GPA.${token}`,
      productId,
      purchaseToken: token,
      purchaseState: state === 'pending' ? 'pending' : 'purchased',
      isAcknowledgedAndroid: false,
      dataAndroid,
      signatureAndroid: createSign('RSA-SHA1')
        .update(dataAndroid)
        .sign(forged ? attacker.privateKey : google.privateKey, 'base64'),
    };
  }

  /** The player pays, but the app is closed before it hears about it. */
  public async payAndCloseApp(phone: Phone, productId: string): Promise<void> {
    this.payment = 'no_answer';
    const { iap } = await this.connect(phone);
    const before = this.purchases.length;
    const purchase = iap.purchaseIapProduct(productId);
    while (this.purchases.length === before) await pause(1);
    this.payment = 'fast';
    await iap.disconnect();
    await purchase;
    phone.close();
  }

  /** The app is closed and opened again. */
  public async restart(phone: Phone) {
    await phone.open();
    const store = await this.connect(phone);
    await store.iap.deliverWaitingPacks();
    return store;
  }

  /** Connects the app on this phone with the store, as at every app start. `answer` replaces the list of purchases. */
  public async connect(phone: Phone, answer?: () => ExpoIapPurchaseLike[]) {
    let onPurchase: (purchase: ExpoIapPurchaseLike) => void = () => {};
    let onError: (error: { code: string; productId: string; message: string }) => void = () => {};
    const sdk: ExpoIapModuleLike = {
      initConnection: async () => true,
      endConnection: async () => true,
      fetchProducts: async ({ skus }) => skus.map((id) => ({ id, displayPrice: '$1', price: 1 })),
      purchaseUpdatedListener: (listener) => {
        onPurchase = listener;
        return { remove: () => {} };
      },
      purchaseErrorListener: (listener) => {
        onError = listener as typeof onError;
        return { remove: () => {} };
      },
      requestPurchase: async ({ request }) => {
        this.windows += 1;
        const { skus, obfuscatedAccountId } = request.google!;
        if (this.purchases.some(({ productId, state }) => productId === skus[0] && state === 'purchased')) {
          onError({ code: 'already-owned', productId: skus[0], message: 'You already own this item.' });
          return;
        }
        const bought: Bought = {
          token: `token-${this.purchases.length + 1}-${'x'.repeat(130)}`,
          productId: skus[0],
          buyerId: obfuscatedAccountId,
          state: this.payment === 'slow' ? 'pending' : 'purchased',
        };
        this.purchases.push(bought);
        if (this.payment !== 'no_answer') onPurchase(this.receiptOf(bought));
      },
      finishTransaction: async ({ purchase }) => {
        const bought = this.purchases.find(({ token }) => token === purchase.purchaseToken);
        if (this.isFinishBroken || !bought || bought.state !== 'purchased') throw new Error('Item not owned');
        this.onFinish(bought);
        bought.state = 'consumed';
      },
      getAvailablePurchases: async () =>
        answer ? answer() : this.purchases.filter(({ state }) => state !== 'consumed').map((bought) => this.receiptOf(bought)),
    };
    const { iapService } = phone.app;
    iapService.__setTestOverrides({ platformOS: 'android', isExpoGo: false, expoIapModule: sdk, licenseKey: LICENSE_KEY });
    await iapService.initialize();
    await iapService.keepOwnedAvatars();
    return {
      iap: iapService,
      /** Google Play sends a purchase by itself, for example when a slow payment is complete. */
      send: (purchase: ExpoIapPurchaseLike) => onPurchase(purchase),
    };
  }
}
