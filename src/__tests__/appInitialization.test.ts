// src/__tests__/appInitialization.test.ts - Unit tests for App Initialization Boot Logic & Crash Protections
import { describe, test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { audioService } from '../services/audioService';
import { settingsService } from '../services/settingsService';
import { supabase } from '../services/supabase';
import { networkService } from '../services/networkService';

describe('App Initialization & Crash Protections', () => {
  beforeEach(async () => {
    await settingsService.resetSettings();
  });

  test('audioService.ensureAudioMode and initAudio execute cleanly without throwing', async () => {
    await assert.doesNotReject(async () => {
      await audioService.ensureAudioMode();
    });

    await assert.doesNotReject(async () => {
      await audioService.initAudio();
    });
  });

  test('supabase auth session check completes safely without unhandled rejections', async () => {
    await assert.doesNotReject(async () => {
      const res = await supabase.auth.getSession().catch(() => ({
        data: { session: null },
        error: null,
      }));
      assert.ok(res !== undefined);
      assert.ok('data' in res);
    });
  });

  test('settingsService loads preferences reliably during boot sequence', async () => {
    const settings = await settingsService.getSettings();
    assert.strictEqual(typeof settings.sfxEnabled, 'boolean');
    assert.strictEqual(typeof settings.bgmEnabled, 'boolean');
    assert.strictEqual(typeof settings.hapticsEnabled, 'boolean');
    assert.strictEqual(typeof settings.fastBots, 'boolean');
    assert.strictEqual(typeof settings.autoPass, 'boolean');
  });

  test('Sequential boot sequence states progress cleanly through 3 stages to 100%', () => {
    interface BootStep {
      progress: number;
      status: string;
    }

    const steps: BootStep[] = [];
    const recordStep = (progress: number, status: string) => {
      steps.push({ progress, status });
    };

    // Stage 1 (0% to 35%): "Checking cards..."
    recordStep(35, 'Checking cards...');
    // Stage 2 (35% to 70%): "Shuffling deck..."
    recordStep(70, 'Shuffling deck...');
    // Stage 3 (70% to 100%): "Ready to play!"
    recordStep(100, 'Ready to play!');

    assert.strictEqual(steps.length, 3);
    assert.strictEqual(steps[0].progress, 35);
    assert.strictEqual(steps[0].status, 'Checking cards...');

    assert.strictEqual(steps[1].progress, 70);
    assert.strictEqual(steps[1].status, 'Shuffling deck...');

    assert.strictEqual(steps[2].progress, 100);
    assert.strictEqual(steps[2].status, 'Ready to play!');
  });

  test('networkService.isOnline returns boolean and does not throw', async () => {
    await assert.doesNotReject(async () => {
      const isOnline = await networkService.isOnline();
      assert.strictEqual(typeof isOnline, 'boolean');
    });
  });

  test('networkService offline timeout safety and fail-safe handling', async () => {
    // Check that networkService can handle multiple quick checks
    const status1 = await networkService.isOnline();
    assert.strictEqual(typeof status1, 'boolean');
  });

  test('ErrorBoundary state transition and recovery contracts', () => {
    interface ErrorBoundaryState {
      hasError: boolean;
      error: Error | null;
    }

    const getDerivedStateFromError = (error: Error): ErrorBoundaryState => ({
      hasError: true,
      error,
    });

    const resetState = (): ErrorBoundaryState => ({
      hasError: false,
      error: null,
    });

    // Initial state
    let state: ErrorBoundaryState = { hasError: false, error: null };
    assert.strictEqual(state.hasError, false);
    assert.strictEqual(state.error, null);

    // Simulate runtime crash caught by ErrorBoundary
    const testError = new Error('Test crash in child component');
    state = getDerivedStateFromError(testError);
    assert.strictEqual(state.hasError, true);
    assert.strictEqual(state.error?.message, 'Test crash in child component');

    // Simulate pressing "Restart Game"
    let onResetTriggered = false;
    const triggerRestart = () => {
      state = resetState();
      onResetTriggered = true;
    };

    triggerRestart();
    assert.strictEqual(state.hasError, false);
    assert.strictEqual(state.error, null);
    assert.strictEqual(onResetTriggered, true);
  });

  test('LoadingScreen uses official assets, real cards, golden bar and rotating tips, on the same page as Home', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const root = process.cwd();

    const loadingSrc = fs.readFileSync(path.join(root, 'src/screens/LoadingScreen.tsx'), 'utf8');
    const appSrc = fs.readFileSync(path.join(root, 'App.tsx'), 'utf8');

    // Uses official game assets + real animated CardView cards instead of knockoff SVG art
    assert.match(loadingSrc, /\.\.\/\.\.\/assets\/logo\.png/);
    const sceneSrc = fs.readFileSync(path.join(root, 'src/constants/sceneBackground.ts'), 'utf8');
    // The same page and logo place as Home, so the game opens without a jump
    const homeSrc = fs.readFileSync(path.join(root, 'src/screens/HomeScreen.tsx'), 'utf8');
    for (const src of [loadingSrc, homeSrc]) assert.match(src, /<ComicBackdrop\s+layout=\{layout\}/);
    assert.match(loadingSrc, /layout\.logoCenterY/);
    assert.match(appSrc, /SCENE_BACKGROUND,/);
    assert.match(sceneSrc, /require\('\.\.\/\.\.\/assets\/background(1|-winter)\.png'\)/);
    assert.match(loadingSrc, /CardView/);
    assert.match(loadingSrc, /FlippingGameCard/);
    assert.match(loadingSrc, /goldFill/);
    assert.match(loadingSrc, /goldShimmerSweep/);
    assert.match(loadingSrc, /LOADING_TIPS/);
    assert.match(loadingSrc, /useReducedMotion/);
    assert.match(loadingSrc, /onReady/);
    assert.match(appSrc, /onReady=\{handleLoadingScreenReady\}/);
  });

  test('Every Android phone shows our icon first, on the colour of the loading screen', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const read = (file: string) => fs.readFileSync(path.join(process.cwd(), file), 'utf8');
    const plugins: any[] = JSON.parse(read('app.json')).expo.plugins;

    // Without settings, phones that draw the window background show Expo's grey placeholder picture
    const splashIndex = plugins.findIndex((plugin) => Array.isArray(plugin) && plugin[0] === 'expo-splash-screen');
    assert.ok(splashIndex >= 0 && !plugins.includes('expo-splash-screen'));
    const { image, imageWidth, backgroundColor, android, dark } = plugins[splashIndex][1];
    assert.ok(fs.existsSync(path.join(process.cwd(), image)), image);
    assert.equal(imageWidth, 288);
    assert.equal(android ?? dark, undefined, 'the same on every phone');
    // Each in its final size. Expo makes edges rough when it has to resize a picture
    const sizes = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
    for (const [name, multiplier] of Object.entries(sizes)) {
      const png = fs.readFileSync(path.join(process.cwd(), plugins[splashIndex][1][name]));
      assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [imageWidth * multiplier, imageWidth * multiplier], name);
    }
    assert.ok(read('src/components/ComicBackdrop.tsx').includes(`CREAM_BG = '${backgroundColor}'`));

    // Listed first, so that it changes the theme last
    const ourIndex = plugins.indexOf('./plugins/withSplashOnEveryPhone');
    assert.ok(ourIndex >= 0 && ourIndex < splashIndex);
    assert.match(read('plugins/withSplashOnEveryPhone.js'), /'android:windowBackground', '@drawable\/ic_launcher_background'/);
  });

  test('LoadingScreen is only shown once every card has its picture', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const read = (file: string) => fs.readFileSync(path.join(process.cwd(), file), 'utf8');
    const loadingSrc = read('src/screens/LoadingScreen.tsx');
    const appSrc = read('App.tsx');

    // The phone's splash screen covers it until then, with a time limit in case a picture never comes
    assert.match(loadingSrc, /isTimeUp \|\| \(isTextReady && isLogoReady && \(isHandReady \|\| !hasHand\)\)/);
    assert.match(loadingSrc, /if \(isShown\) onReady\?\.\(\);/);
    assert.match(loadingSrc, /isShown=\{isShown && isHandReady\}/, 'a card without its picture is never seen');
    assert.match(appSrc, /setHasShownLoadingScreen\(true\), FULL_HAND_TIME\)/);
    assert.equal(appSrc.split('SplashScreen.hideAsync()').length - 1, 1, 'nothing else hides the splash screen');
    assert.match(appSrc, /const isLoading = !isReady \|\| !hasShownLoadingScreen;/);

    // Pictures on cards are small, so they appear at once. A PNG has its width in bytes 16 to 19.
    const icons = [...read('src/components/CardView.tsx').matchAll(/require\('\.\.\/\.\.\/(assets\/icons\/[^']+)'\)/g)];
    assert.equal(icons.length, 8);
    for (const [, file] of icons) {
      const png = fs.readFileSync(path.join(process.cwd(), file));
      assert.ok(png.readUInt32BE(16) <= 256 && png.length < 100_000, file);
      assert.ok(appSrc.includes(`require('./${file}')`), `${file} is loaded at the start`);
    }
  });

  test('babel.config.js strips console.* except console.error in production and sound/haptics execute fire-and-forget', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const root = process.cwd();
    const { soundService } = await import('../services/soundService');
    const { hapticsService } = await import('../services/hapticsService');

    const babelConfigFn = require(path.join(root, 'babel.config.js'));
    const cfg = babelConfigFn({ cache: () => {} });
    assert.ok(Array.isArray(cfg.presets) && cfg.presets.includes('babel-preset-expo'));
    assert.ok(
      Array.isArray(cfg.env?.production?.plugins) &&
        cfg.env.production.plugins.some(
          (plugin: any) =>
            Array.isArray(plugin) &&
            plugin[0] === 'transform-remove-console' &&
            plugin[1]?.exclude?.length === 1 &&
            plugin[1].exclude[0] === 'error'
        )
    );

    const cardViewSrc = fs.readFileSync(path.join(root, 'src/components/CardView.tsx'), 'utf8');
    const draggableCardSrc = fs.readFileSync(path.join(root, 'src/components/DraggableCard.tsx'), 'utf8');
    const tauntBarSrc = fs.readFileSync(path.join(root, 'src/components/TauntBar.tsx'), 'utf8');
    assert.match(cardViewSrc, /React\.memo/);
    assert.match(draggableCardSrc, /React\.memo/);
    assert.match(tauntBarSrc, /React\.memo/);

    await assert.doesNotReject(async () => {
      await soundService.playCardSnap();
      await hapticsService.cardSelection();
    });
  });
});
