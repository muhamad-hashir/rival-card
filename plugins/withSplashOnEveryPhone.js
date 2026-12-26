// plugins/withSplashOnEveryPhone.js - Shows the splash icon on every Android phone
//
// Android 12+ draws the icon from the splash theme. Older phones, and some makers' own launchers, draw the
// window background of that theme instead, so it must hold the same icon on the same colour.
// List it BEFORE expo-splash-screen in app.json: the plugin listed first changes the theme last.
const { withAndroidStyles } = require('expo/config-plugins');

const SPLASH_THEME = 'Theme.App.SplashScreen';
const APP_THEME = 'AppTheme';

function setItem(style, name, value, attributes = {}) {
  style.item = (style.item ?? []).filter((item) => item.$.name !== name);
  style.item.push({ $: { name, ...attributes }, _: value });
}

const withSplashOnEveryPhone = (config) =>
  withAndroidStyles(config, (mod) => {
    const { resources } = mod.modResults;
    const styles = resources.style ?? [];
    const splashTheme = styles.find((style) => style.$.name === SPLASH_THEME);
    const appTheme = styles.find((style) => style.$.name === APP_THEME);
    const hasIcon = splashTheme?.item?.some((item) => item.$.name === 'windowSplashScreenAnimatedIcon');
    // Without the icon, phones would show Expo's grey placeholder picture, so such a build must fail
    if (!hasIcon || !appTheme) {
      throw new Error('withSplashOnEveryPhone: list it before "expo-splash-screen", which needs an image, in app.json.');
    }

    // ic_launcher_background is written by expo-splash-screen: the splash colour with the icon in the middle, not stretched
    setItem(splashTheme, 'android:windowBackground', '@drawable/ic_launcher_background');
    // Phones with a forced dark mode must not change the colours
    resources.$ = { ...resources.$, 'xmlns:tools': 'http://schemas.android.com/tools' };
    setItem(splashTheme, 'android:forceDarkAllowed', 'false', { 'tools:targetApi': '29' });
    // Seen for a moment between the splash and the loading screen, for example when the app is opened again
    setItem(appTheme, 'android:windowBackground', '@color/splashscreen_background');
    return mod;
  });

module.exports = withSplashOnEveryPhone;
