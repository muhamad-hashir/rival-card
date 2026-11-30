// src/services/purchasesTypes.ts - Platform-safe structural types for react-native-purchases

export interface PurchasesStoreProductLike {
  identifier: string;
  title?: string;
  description?: string;
  price: number;
  priceString: string;
  currencyCode?: string;
}

export interface PurchasesTransactionLike {
  transactionIdentifier?: string;
  productIdentifier?: string;
  purchaseDate?: string;
  purchaseToken?: string | null;
}

export interface PurchasesEntitlementInfoLike {
  identifier?: string;
  isActive?: boolean;
  productIdentifier?: string;
}

export interface CustomerInfoLike {
  originalAppUserId?: string;
  allPurchasedProductIdentifiers?: string[];
  nonSubscriptionTransactions?: PurchasesTransactionLike[];
  entitlements?: {
    active?: Record<string, PurchasesEntitlementInfoLike>;
    all?: Record<string, PurchasesEntitlementInfoLike>;
  };
}

export interface MakePurchaseResultLike {
  productIdentifier: string;
  customerInfo: CustomerInfoLike;
  transaction?: PurchasesTransactionLike;
}

export interface PurchasesLogInResultLike {
  customerInfo: CustomerInfoLike;
  created?: boolean;
}

export interface PurchasesModuleLike {
  configure: (config: { apiKey: string; appUserID?: string | null }) => void;
  getProducts: (
    productIdentifiers: string[],
    type?: string
  ) => Promise<PurchasesStoreProductLike[]>;
  purchaseStoreProduct: (product: PurchasesStoreProductLike) => Promise<MakePurchaseResultLike>;
  restorePurchases: () => Promise<CustomerInfoLike>;
  logIn: (appUserID: string) => Promise<PurchasesLogInResultLike>;
  logOut: () => Promise<CustomerInfoLike>;
  setLogLevel?: (level: string) => Promise<void>;
  PURCHASES_ERROR_CODE?: Record<string, string>;
  PRODUCT_CATEGORY?: {
    NON_SUBSCRIPTION?: string;
    SUBSCRIPTION?: string;
  };
}
