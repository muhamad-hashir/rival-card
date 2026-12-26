import { createPublicKey } from 'crypto';
import { readFileSync } from 'fs';
import path from 'path';
import type { ConfigContext, ExpoConfig } from 'expo/config';

const DEFAULT_ADMOB_ANDROID_TEST_APP_ID = 'ca-app-pub-3940256099942544~3347511713';
const DEFAULT_ADMOB_IOS_TEST_APP_ID = 'ca-app-pub-3940256099942544~1458002511';

/** A store version without the Google Play key could not check purchases, so it must never be built. */
function assertPlayLicenseKey(projectRoot: string): void {
  const file = 'src/constants/playLicenseKey.ts';
  const key = /PLAY_LICENSE_KEY: string = '([^']*)'/.exec(readFileSync(path.join(projectRoot, file), 'utf8'))?.[1];
  try {
    createPublicKey({ key: Buffer.from(key ?? '', 'base64'), format: 'der', type: 'spki' });
  } catch {
    throw new Error(
      `The Google Play license key in ${file} is missing or wrong. Copy it from Play Console > Monetize with Play > Monetization setup > Licensing.`
    );
  }
}

export default ({ config, projectRoot }: ConfigContext): ExpoConfig => {
  if (process.env.EAS_BUILD_PROFILE === 'production') assertPlayLicenseKey(projectRoot);

  const androidAppId =
    process.env.EXPO_PUBLIC_ADMOB_ANDROID_APP_ID?.trim() || DEFAULT_ADMOB_ANDROID_TEST_APP_ID;
  const iosAppId =
    process.env.EXPO_PUBLIC_ADMOB_IOS_APP_ID?.trim() || DEFAULT_ADMOB_IOS_TEST_APP_ID;

  const existingPlugins = config.plugins ?? [];
  const updatedPlugins = existingPlugins.map((plugin) => {
    const pluginName = Array.isArray(plugin) ? plugin[0] : plugin;
    if (pluginName === 'react-native-google-mobile-ads') {
      return [
        'react-native-google-mobile-ads',
        {
          androidAppId,
          iosAppId,
        },
      ] as [string, Record<string, unknown>];
    }
    return plugin;
  });

  const hasAdMobPlugin = updatedPlugins.some((plugin) => {
    const pluginName = Array.isArray(plugin) ? plugin[0] : plugin;
    return pluginName === 'react-native-google-mobile-ads';
  });

  if (!hasAdMobPlugin) {
    updatedPlugins.push([
      'react-native-google-mobile-ads',
      {
        androidAppId,
        iosAppId,
      },
    ]);
  }

  return {
    ...config,
    name: config.name ?? 'Rival Card',
    slug: config.slug ?? 'rival-card',
    android: {
      ...config.android,
      allowBackup: false,
      blockedPermissions: Array.from(
        new Set([
          ...(config.android?.blockedPermissions ?? []),
          'android.permission.FOREGROUND_SERVICE',
          'android.permission.FOREGROUND_SERVICE_DATA_SYNC',
          'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK',
          'android.permission.FOREGROUND_SERVICE_CONNECTED_DEVICE',
          'android.permission.FOREGROUND_SERVICE_LOCATION',
          'android.permission.FOREGROUND_SERVICE_REMOTE_MESSAGING',
          'android.permission.FOREGROUND_SERVICE_SPECIAL_USE',
        ])
      ),
    },
    plugins: updatedPlugins,
    extra: {
      ...config.extra,
      EXPO_PUBLIC_ADMOB_ANDROID_APP_ID: androidAppId,
      ...(process.env.EXPO_PUBLIC_ADMOB_REWARDED_ID
        ? { EXPO_PUBLIC_ADMOB_REWARDED_ID: process.env.EXPO_PUBLIC_ADMOB_REWARDED_ID.trim() }
        : {}),
      ...(process.env.EXPO_PUBLIC_ADMOB_INTERSTITIAL_ID
        ? {
            EXPO_PUBLIC_ADMOB_INTERSTITIAL_ID:
              process.env.EXPO_PUBLIC_ADMOB_INTERSTITIAL_ID.trim(),
          }
        : {}),
    },
  };
};
