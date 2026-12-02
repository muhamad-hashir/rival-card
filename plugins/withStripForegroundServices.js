// plugins/withStripForegroundServices.js - Strips all foreground service permissions & third-party FGS <service> declarations
const { AndroidConfig, withAndroidManifest } = require('expo/config-plugins');

const FOREGROUND_SERVICE_PERMISSIONS = [
  'android.permission.FOREGROUND_SERVICE',
  'android.permission.FOREGROUND_SERVICE_DATA_SYNC',
  'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK',
  'android.permission.FOREGROUND_SERVICE_CONNECTED_DEVICE',
  'android.permission.FOREGROUND_SERVICE_LOCATION',
  'android.permission.FOREGROUND_SERVICE_REMOTE_MESSAGING',
  'android.permission.FOREGROUND_SERVICE_SPECIAL_USE',
];

const UNUSED_FOREGROUND_SERVICES = [
  'expo.modules.audio.service.AudioControlsService',
  'expo.modules.audio.service.AudioRecordingService',
  'androidx.work.impl.foreground.SystemForegroundService',
];

/**
 * Ensures xmlns:tools is declared and removes all FOREGROUND_SERVICE* permissions
 * as well as third-party <service> tags declaring foregroundServiceType.
 */
const withStripForegroundServices = (config) =>
  withAndroidManifest(config, (mod) => {
    const manifest = mod.modResults?.manifest;
    if (!manifest) return mod;

    manifest.$ = manifest.$ || {};
    if (!manifest.$['xmlns:tools']) {
      manifest.$['xmlns:tools'] = 'http://schemas.android.com/tools';
    }

    const usesPermissions = Array.isArray(manifest['uses-permission'])
      ? manifest['uses-permission']
      : [];

    const filteredPermissions = usesPermissions.filter((entry) => {
      const name = entry?.$?.['android:name'];
      return !FOREGROUND_SERVICE_PERMISSIONS.includes(name);
    });

    for (const perm of FOREGROUND_SERVICE_PERMISSIONS) {
      filteredPermissions.push({
        $: {
          'android:name': perm,
          'tools:node': 'remove',
        },
      });
    }
    manifest['uses-permission'] = filteredPermissions;

    const application = AndroidConfig.Manifest.getMainApplicationOrThrow(mod.modResults);
    const existingServices = Array.isArray(application.service) ? application.service : [];

    // Strip any plugin-injected service declaring android:foregroundServiceType or known FGS names
    const cleanedServices = existingServices.filter((svc) => {
      const name = svc?.$?.['android:name'];
      const hasFgsType = Boolean(svc?.$?.['android:foregroundServiceType']);
      return !hasFgsType && !UNUSED_FOREGROUND_SERVICES.includes(name);
    });

    // Inject explicit tools:node="remove" markers so Gradle AAR merges (e.g., WorkManager) cannot re-add them
    for (const serviceName of UNUSED_FOREGROUND_SERVICES) {
      cleanedServices.push({
        $: {
          'android:name': serviceName,
          'tools:node': 'remove',
        },
      });
    }
    application.service = cleanedServices;

    return mod;
  });

module.exports = withStripForegroundServices;
