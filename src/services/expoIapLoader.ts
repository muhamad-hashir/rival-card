// src/services/expoIapLoader.ts - Lazy platform-safe loader for expo-iap (Android native dev/release builds only)
import type { ExpoIapModuleLike } from './expoIapTypes';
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

function hasLinkedExpoIapNativeModule(): boolean {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const expoModulesCore = require('expo-modules-core');
    if (typeof expoModulesCore?.requireOptionalNativeModule === 'function') {
      return Boolean(expoModulesCore.requireOptionalNativeModule('ExpoIap'));
    }
  } catch {
    // ignore and check React Native legacy NativeModules fallback
  }

  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const rn = require('react-native');
    return Boolean(rn?.NativeModules?.ExpoIap);
  } catch {
    return false;
  }
}

/**
 * Lazily requires `expo-iap` only on native builds where the `ExpoIap` Expo module is linked.
 * Returns `null` on Web, in Expo Go, in headless Node test runners, or if unavailable.
 */
export function getExpoIapModule(): ExpoIapModuleLike | null {
  const os = getPlatformOS();
  if (os === 'web' || os === 'node' || isExpoGoRuntime()) {
    return null;
  }

  if (!hasLinkedExpoIapNativeModule()) {
    return null;
  }

  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('expo-iap');
    if (!mod || typeof mod.initConnection !== 'function' || typeof mod.fetchProducts !== 'function') {
      return null;
    }
    return mod as ExpoIapModuleLike;
  } catch {
    return null;
  }
}
