// src/services/expoIapTypes.ts - Structural interfaces matching expo-iap@6.7.1 for platform-safe billing & testing

export type ExpoIapPurchaseState = 'pending' | 'purchased' | 'unknown';

export interface ExpoIapProductLike {
  id: string;
  title?: string;
  displayName?: string | null;
  nameAndroid?: string;
  description?: string;
  displayPrice: string;
  localizedPrice?: string;
  price?: number | null;
  currency?: string;
}

export interface ExpoIapPurchaseLike {
  id?: string;
  productId: string;
  ids?: string[] | null;
  transactionId?: string | null;
  purchaseToken?: string | null;
  purchaseState: ExpoIapPurchaseState;
  isAcknowledgedAndroid?: boolean | null;
  transactionDate?: number;
  /** The receipt exactly as Google Play signed it, and that signature. */
  dataAndroid?: string | null;
  signatureAndroid?: string | null;
}

export interface ExpoIapErrorLike {
  code?: string;
  message?: string;
  debugMessage?: string | null;
  productId?: string | null;
}

export interface ExpoIapSubscriptionLike {
  remove: () => void;
}

export interface ExpoIapModuleLike {
  initConnection: () => Promise<boolean>;
  endConnection: () => Promise<boolean>;
  fetchProducts: (request: {
    skus: string[];
    type?: 'in-app' | 'subs' | 'all';
  }) => Promise<ExpoIapProductLike[]>;
  requestPurchase: (args: {
    request: {
      apple?: { sku: string };
      google?: {
        skus: string[];
        obfuscatedAccountId?: string;
      };
    };
    type: 'in-app' | 'subs';
  }) => Promise<unknown>;
  finishTransaction: (args: {
    purchase: ExpoIapPurchaseLike;
    isConsumable?: boolean;
  }) => Promise<void>;
  getAvailablePurchases: () => Promise<ExpoIapPurchaseLike[]>;
  purchaseUpdatedListener: (
    listener: (purchase: ExpoIapPurchaseLike) => void
  ) => ExpoIapSubscriptionLike;
  purchaseErrorListener: (
    listener: (error: ExpoIapErrorLike) => void
  ) => ExpoIapSubscriptionLike;
  isUserCancelledError?: (error: unknown) => boolean;
  getUserFriendlyErrorMessage?: (error: unknown) => string;
  ErrorCode?: Record<string, string>;
}
