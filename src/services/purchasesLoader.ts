// src/services/purchasesLoader.ts - Lazy platform-safe loader for react-native-purchases (Android native only)
import type { PurchasesModuleLike } from './purchasesTypes';
import { isExpoGoRuntime } from './googleMobileAdsLoader';

function getPlatformOS(): string {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const rn = require('react-native');
    return rn?.Platform?.OS ?? 'node';
  } catch {
    return 'node';
  }
}

/**
 * Lazily requires `react-native-purchases` only on native builds where RNPurchases is linked.
 * Returns `null` on Web, in Expo Go, in headless Node test runners, or if unavailable.
 */
export function getPurchasesModule(): PurchasesModuleLike | null {
  if (getPlatformOS() === 'web' || getPlatformOS() === 'node' || isExpoGoRuntime()) {
    return null;
  }

  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const rn = require('react-native');
    const hasTurbo =
      typeof rn?.TurboModuleRegistry?.get === 'function'
        ? Boolean(rn.TurboModuleRegistry.get('RNPurchases'))
        : undefined;
    const hasLegacy =
      rn?.NativeModules && typeof rn.NativeModules === 'object'
        ? Boolean(rn.NativeModules.RNPurchases)
        : undefined;

    if (hasTurbo === false && hasLegacy === false) {
      return null;
    }
    if (hasTurbo === undefined && !hasLegacy) {
      return null;
    }

    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const rawMod = require('react-native-purchases');
    const purchasesClass = rawMod?.default ?? rawMod;
    if (!purchasesClass || typeof purchasesClass.configure !== 'function') {
      return null;
    }

    // Attach top-level enum constants if not already present on the default export
    if (!purchasesClass.PURCHASES_ERROR_CODE && rawMod?.PURCHASES_ERROR_CODE) {
      purchasesClass.PURCHASES_ERROR_CODE = rawMod.PURCHASES_ERROR_CODE;
    }
    if (!purchasesClass.PRODUCT_CATEGORY && rawMod?.PRODUCT_CATEGORY) {
      purchasesClass.PRODUCT_CATEGORY = rawMod.PRODUCT_CATEGORY;
    }

    return purchasesClass as PurchasesModuleLike;
  } catch {
    return null;
  }
}
