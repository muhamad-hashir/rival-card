import 'react-native-gesture-handler';
import React, { useState, useEffect, useCallback } from 'react';
import {
  AppState,
  AppStateStatus,
  Dimensions,
  Linking,
  Platform,
  StyleSheet,
} from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { StatusBar } from 'expo-status-bar';
import * as NavigationBar from 'expo-navigation-bar';
import { scheduleImmersiveNavigationBar } from './src/utils/immersiveMode';
import * as SplashScreen from 'expo-splash-screen';
import * as Font from 'expo-font';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { HomeScreen, SetupPreset } from './src/screens/HomeScreen';
import { GameScreen } from './src/screens/GameScreen';
import { FULL_HAND_TIME, LoadingScreen } from './src/screens/LoadingScreen';
import { FONT_ASSETS } from './src/styles/typography';
import { useScreenCurtain } from './src/components/ScreenCurtain';
import { ErrorBoundary } from './src/components/ErrorBoundary';
import { supabase } from './src/services/supabase';
import { authService } from './src/services/authService';
import { settingsService } from './src/services/settingsService';
import { Asset } from 'expo-asset';
import { audioService } from './src/services/audioService';
import { soundService } from './src/services/soundService';
import { adService } from './src/services/adService';
import { iapService } from './src/services/iapService';
import { showCloudSaveNotices } from './src/services/cloudSaveNotice';
import { SafeAreaProvider } from 'react-native-safe-area-context';

let ExpoAudio: typeof import('expo-audio') | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const expoAudio = require('expo-audio');
  if (expoAudio) {
    ExpoAudio = expoAudio;
  }
} catch {
  ExpoAudio = null;
}
import { playerProfileService } from './src/services/playerProfileService';
import { AVATAR_ASSET_LIST } from './src/constants/avatars';
import { SCENE_BACKGROUND } from './src/constants/sceneBackground';
import type { GameState } from './src/types';

// Prevent splash screen auto-hiding until assets and fonts are ready
try {
  SplashScreen.preventAutoHideAsync().catch(() => {});
} catch {
  // Gracefully ignore if splash screen is unsupported or unavailable
}

function MainAppContent() {
  const [isReady, setIsReady] = useState(false);
  const [hasShownLoadingScreen, setHasShownLoadingScreen] = useState(false);
  const isLoading = !isReady || !hasShownLoadingScreen;
  const [loadProgress, setLoadProgress] = useState(15);
  const [statusText, setStatusText] = useState('Checking cards...');

  const [currentScreen, setCurrentScreen] = useState<'home' | 'game'>('home');
  const [activePreset, setActivePreset] = useState<SetupPreset>('vs_bot_2p');
  const { changeScreen, changeScreenNow, curtain } = useScreenCurtain();
  const [isTutorialSession, setIsTutorialSession] = useState(false);
  const [activeOnlineMatch, setActiveOnlineMatch] = useState<{
    initialState: GameState;
    playerId: string;
    roomCode: string;
    isQuickMatch?: boolean;
  } | null>(null);

  // 1. Fullscreen Immersive Mode on Android (handles Huawei EMUI & orientation/splash/modal resets)
  useEffect(() => {
    if (Platform.OS !== 'android') return;

    let cancelScheduled = scheduleImmersiveNavigationBar([0, 300, 1000]);
    let rehideTimer: ReturnType<typeof setTimeout> | null = null;

    const triggerImmersiveSticky = (delays: readonly number[] = [0, 180, 650]) => {
      cancelScheduled();
      cancelScheduled = scheduleImmersiveNavigationBar(delays);
    };

    const appStateSub = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (nextState === 'active') {
        triggerImmersiveSticky();
      }
    });

    const dimensionsSub = Dimensions.addEventListener('change', () => {
      triggerImmersiveSticky([100, 400]);
    });

    const navVisibilitySub =
      typeof NavigationBar.addVisibilityListener === 'function'
        ? NavigationBar.addVisibilityListener(({ visibility }) => {
            if (visibility === 'visible') {
              if (rehideTimer) clearTimeout(rehideTimer);
              rehideTimer = setTimeout(() => {
                triggerImmersiveSticky([0, 300]);
              }, 1200);
            } else if (rehideTimer) {
              clearTimeout(rehideTimer);
              rehideTimer = null;
            }
          })
        : null;

    return () => {
      cancelScheduled();
      if (rehideTimer) clearTimeout(rehideTimer);
      appStateSub.remove();
      dimensionsSub.remove();
      navVisibilitySub?.remove?.();
    };
  }, []);

  // 1b. Pause BGM & SFX on background/inactive and safely resume only if enabled & unmuted
  useEffect(() => {
    const audioAppStateSub = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      audioService.handleAppStateChange(nextState).catch(() => {});
    });
    return () => {
      audioAppStateSub.remove();
    };
  }, []);

  // 1c. Online save: the login is only refreshed while the app is open, and leaving the app is a good moment to save
  useEffect(() => {
    const cloudAppStateSub = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (nextState === 'active') {
        supabase.auth.startAutoRefresh().catch(() => {});
        playerProfileService.refreshFromCloudIfAuthenticated().catch(() => {});
      } else if (nextState === 'background') {
        supabase.auth.stopAutoRefresh().catch(() => {});
        playerProfileService.flushCloudSave().catch(() => {});
      }
    });
    return () => {
      cloudAppStateSub.remove();
    };
  }, []);

  // 1d. Tells the player when progress is not saved online, but never during a match
  useEffect(() => {
    if (isLoading || currentScreen !== 'home') return;
    return showCloudSaveNotices();
  }, [isLoading, currentScreen]);

  // Re-assert immersive navigation bar after SplashScreen dismissal and Portrait <-> Landscape screen switches
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    return scheduleImmersiveNavigationBar([0, 200, 600]);
  }, [isLoading, currentScreen]);

  // 2. Cold Start & In-App Deep Link Listener (Auth Callback / Magic Link)
  useEffect(() => {
    const handleAuthUrl = async (url: string) => {
      if (!url) return;
      try {
        if (
          url.includes('code=') ||
          url.includes('access_token=') ||
          url.includes('token_hash=') ||
          url.includes('refresh_token=')
        ) {
          await authService.handleAuthDeepLink(url);
        }
        const { data } = await supabase.auth.getSession();
        if (data?.session?.user) {
          await playerProfileService.migrateAndLinkGuestAccount(data.session.user);
          await playerProfileService.getProfile(true);
          iapService.syncUser(data.session.user.id).catch(() => {});
        }

        // Re-enforce sticky fullscreen immersive mode after returning to the app from external email / browser intent
        if (Platform.OS === 'android') {
          scheduleImmersiveNavigationBar([150, 450]);
        }
      } catch (err) {
        console.warn('[RivalCard DeepLink] Error handling auth redirect url:', err);
      }
    };

    // Cold-start launch via deep link (external intent)
    Linking.getInitialURL()
      .then((url) => {
        if (url) {
          handleAuthUrl(url);
        }
      })
      .catch((err) => {
        console.warn('[RivalCard DeepLink] getInitialURL warning:', err);
      });

    // In-app warm resume via deep link
    const linkingSub = Linking.addEventListener('url', (event) => {
      if (event.url) {
        handleAuthUrl(event.url);
      }
    });

    return () => {
      linkingSub.remove();
    };
  }, []);

  // 2. Supabase Auth State Change listener to sync profile and set isGuest: false
  useEffect(() => {
    const handleAuthChange = async (event: string, user?: { id: string; email?: string }) => {
      try {
        if ((event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') && user) {
          // The player may have signed out since then
          const { data } = await supabase.auth.getSession();
          if (data.session?.user.id !== user.id) return;
          await playerProfileService.migrateAndLinkGuestAccount(user);
          iapService.syncUser(user.id).catch(() => {});
        } else if (event === 'SIGNED_OUT') {
          // Also comes when the login has expired: this finds out, and the player is asked to sign in again
          await playerProfileService.flushCloudSave();
          iapService.syncUser(null).catch(() => {});
        }
      } catch (e) {
        console.warn('[App] onAuthStateChange error:', e);
      }
    };
    const { data: authListener } = supabase.auth.onAuthStateChange((event, session) => {
      // Later and not awaited: the login library waits for this function, and saving waits for the login library
      setTimeout(() => void handleAuthChange(event, session?.user), 0);
    });

    return () => {
      authListener?.subscription?.unsubscribe?.();
    };
  }, []);

  useEffect(() => {
    let isMounted = true;

    async function loadAppResources() {
      try {
        // Step 0: Ensure Audio Mode is initialized and preload common SFX on root mount
        try {
          const modeConfig = {
            playsInSilentMode: true,
            playsInSilentModeIOS: true,
            shouldDuckAndroid: true,
            interruptionMode: 'duckOthers',
            allowsRecording: false,
            shouldPlayInBackground: false,
            shouldRouteThroughEarpiece: false,
          };
          if (ExpoAudio && typeof ExpoAudio.setAudioModeAsync === 'function') {
            await ExpoAudio.setAudioModeAsync(modeConfig as any);
          } else if (ExpoAudio && (ExpoAudio as any).AudioModule && typeof (ExpoAudio as any).AudioModule.setAudioModeAsync === 'function') {
            await (ExpoAudio as any).AudioModule.setAudioModeAsync(modeConfig);
          }
          await audioService.ensureAudioMode();
          await soundService.ensureAudioMode();
          await soundService.preloadSounds();
          await audioService.preloadSfx();
        } catch (audioInitErr) {
          console.warn('[RivalCard Boot] Root audio mode setup warning:', audioInitErr);
        }

        // Step 1: Custom Typography (Safe Font Loading) & Asset Prefetching
        if (isMounted) {
          setLoadProgress(35);
          setStatusText('Getting the cards ready...');
        }
        try {
          await Promise.allSettled([
            Font.loadAsync({
              ...FONT_ASSETS,
              ...Ionicons.font,
              ...MaterialCommunityIcons.font,
            }),
            Asset.loadAsync([
              SCENE_BACKGROUND,
              require('./assets/home/comic/bg-suits.png'),
              require('./assets/home/comic/cards-bottom-left.png'),
              require('./assets/home/comic/cards-bottom-right.png'),
              require('./assets/home/comic/cards-top-right.png'),
              require('./assets/home/comic/coin.png'),
              require('./assets/home/comic/gem.png'),
              require('./assets/home/comic/halftone-corner.png'),
              require('./assets/home/comic/icon-book.png'),
              require('./assets/home/comic/icon-bot.png'),
              require('./assets/home/comic/icon-cart.png'),
              require('./assets/home/comic/icon-gear.png'),
              require('./assets/home/comic/icon-globe.png'),
              require('./assets/home/comic/icon-pass.png'),
              require('./assets/home/comic/logo-halo.png'),
              require('./assets/home/comic/plus.png'),
              require('./assets/home/comic/ribbon-level.png'),
              require('./assets/home/comic/special-fan.png'),
              require('./assets/home/comic/speed-lines.png'),
              require('./assets/home/comic/turn-arrow.png'),
              require('./assets/home/sparkle-4pt.png'),
              require('./assets/home/star-5pt.png'),
              require('./assets/logo.png'),
              require('./card-previews/card-swap.png'),
              require('./card-previews/card-mute.png'),
              require('./card-previews/card-shield.png'),
              require('./card-previews/card-mirror.png'),
              require('./assets/store/card_backs/classic_back.png'),
              require('./assets/store/card_backs/crimson_flame.png'),
              require('./assets/store/card_backs/golden_rim.png'),
              require('./assets/store/card_backs/cyber_neon.png'),
              require('./assets/store/card_backs/in_match/crimson_flame.png'),
              require('./assets/store/card_backs/in_match/golden_rim.png'),
              require('./assets/store/card_backs/in_match/cyber_neon.png'),
              require('./assets/icons/card/icon_skip.png'),
              require('./assets/icons/card/icon_draw2.png'),
              require('./assets/icons/card/icon_wild_color_change.png'),
              require('./assets/icons/card/icon_wild_4.png'),
              require('./assets/icons/card/icon_mute.png'),
              require('./assets/icons/card/icon_swap.png'),
              require('./assets/icons/card/icon_shield.png'),
              require('./assets/icons/card/icon_mirror.png'),
              require('./assets/sounds/background.mp3'),
              require('./assets/sounds/match-background.mp3'),
              ...AVATAR_ASSET_LIST,
            ]),
          ]);
        } catch (fontErr) {
          console.warn('[RivalCard Boot] Font/Asset loading warning (fallback fonts active):', fontErr);
        }

        // Step 2: Supabase Client & Auth State Validation with offline timeout guard
        if (isMounted) {
          setLoadProgress(70);
          setStatusText('Shuffling deck...');
        }
        let bootUserId: string | null = null;
        try {
          const authRes = await Promise.race([
            supabase.auth.getSession().catch((authErr) => {
              console.warn('[RivalCard Boot] Supabase auth check warning:', authErr);
              return { data: { session: null }, error: null };
            }),
            new Promise<any>((res) => setTimeout(() => res({ data: { session: null }, error: null }), 1500)),
          ]);
          if (authRes?.data?.session?.user) {
            bootUserId = authRes.data.session.user.id;
            await authService.syncAuthSessionToProfile(authRes.data.session.user);
          }
        } catch (supabaseErr) {
          console.warn('[RivalCard Boot] Supabase client warning:', supabaseErr);
        }

        // Step 3: Settings, Guest Profile & Audio Engine Persistence
        try {
          const loadedSettings = await settingsService.getSettings();
          audioService.syncWithSettings(loadedSettings);
        } catch (settingsErr) {
          console.warn('[RivalCard Boot] Settings load warning:', settingsErr);
        }

        try {
          // Immediately load Guest profile from AsyncStorage
          await playerProfileService.getProfile();
        } catch (profileErr) {
          console.warn('[RivalCard Boot] Profile load warning:', profileErr);
        }

        try {
          await audioService.ensureAudioMode();
        } catch (audioErr) {
          console.warn('[RivalCard Boot] Audio engine initialization warning:', audioErr);
        }

        // Save what is still waiting from the last time, also when the login has ended in the meantime
        playerProfileService.startCloudSync().catch(() => {});

        // Preload Google AdMob SDK & initialize Google Play Billing (expo-iap) silently in background
        adService.initialize().catch(() => {});
        // then give back any paid avatar this profile is missing
        iapService.initialize(bootUserId).then(() => iapService.keepOwnedAvatars()).catch(() => {});

        // Step 4: Finalize & Ready Transition (Instantaneous once real resources resolve)
        if (isMounted) {
          setLoadProgress(100);
          setStatusText('Ready to play!');
        }

        // Brief 60ms tick so 100% renders cleanly before screen hand-off
        await new Promise((resolve) => setTimeout(resolve, 60));
      } catch (bootErr) {
        console.warn('[RivalCard Boot] Unhandled resource loading warning:', bootErr);
      } finally {
        // The splash screen goes when the loading screen is complete, see handleLoadingScreenReady
        if (isMounted) {
          setIsReady(true);
        }
      }
    }

    loadAppResources();

    return () => {
      isMounted = false;
      iapService.disconnect().catch(() => {});
    };
  }, []);

  const handleStartOfflineGame = useCallback(
    (preset: SetupPreset) => {
      changeScreen('landscape', () => {
        setIsTutorialSession(false);
        setActivePreset(preset);
        setActiveOnlineMatch(null);
        setCurrentScreen('game');
      });
    },
    [changeScreen]
  );

  const handleStartTutorialGame = useCallback(() => {
    changeScreen('landscape', () => {
      setIsTutorialSession(true);
      setActivePreset('vs_bot_2p');
      setActiveOnlineMatch(null);
      setCurrentScreen('game');
    });
  }, [changeScreen]);

  // Without closing first: messages of an online match must never arrive before its screen exists
  const handleStartOnlineGame = useCallback(
    (initialState: GameState, playerId: string, roomCode: string, isQuickMatch: boolean = false) => {
      changeScreenNow('landscape', () => {
        setIsTutorialSession(false);
        setActiveOnlineMatch({ initialState, playerId, roomCode, isQuickMatch });
        setCurrentScreen('game');
      });
    },
    [changeScreenNow]
  );

  const handleGoHome = useCallback(() => {
    changeScreen('portrait', () => {
      setIsTutorialSession(false);
      setActiveOnlineMatch(null);
      setCurrentScreen('home');
    });
  }, [changeScreen]);

  // Every picture of the loading screen is drawn. It stays until all cards have been shown, so a fast start does
  // not cut it off halfway. The game keeps loading in that time, so a slower start does not take longer.
  const handleLoadingScreenReady = useCallback(() => {
    SplashScreen.hideAsync().catch(() => {});
    setTimeout(() => setHasShownLoadingScreen(true), FULL_HAND_TIME);
  }, []);

  // Guard condition: Show LoadingScreen with animated progress and status until ready
  if (isLoading) {
    return (
      <GestureHandlerRootView style={styles.root}>
        <StatusBar hidden={true} />
        {Platform.OS === 'android' && <NavigationBar.NavigationBar hidden style="light" />}
        <LoadingScreen
          progress={loadProgress}
          status={statusText}
          onReady={handleLoadingScreenReady}
        />
      </GestureHandlerRootView>
    );
  }

  return (
    <GestureHandlerRootView style={styles.root}>
      <StatusBar hidden={true} />
      {Platform.OS === 'android' && <NavigationBar.NavigationBar hidden style="light" />}
      {currentScreen === 'home' ? (
        <HomeScreen
          onStartOfflineGame={handleStartOfflineGame}
          onStartOnlineGame={handleStartOnlineGame}
          onStartTutorialGame={handleStartTutorialGame}
        />
      ) : (
        <GameScreen
          initialPresetKey={activePreset}
          initialGameState={activeOnlineMatch?.initialState}
          initialLocalOnlinePlayerId={activeOnlineMatch?.playerId}
          initialOnlineRoomCode={activeOnlineMatch?.roomCode}
          isQuickMatch={activeOnlineMatch?.isQuickMatch}
          isTutorial={isTutorialSession}
          onGoHome={handleGoHome}
        />
      )}
      {curtain}
    </GestureHandlerRootView>
  );
}

export default function App() {
  const [remountKey, setRemountKey] = useState(0);

  const handleAppRestart = useCallback(() => {
    setRemountKey((k) => k + 1);
  }, []);

  return (
    <SafeAreaProvider>
      <ErrorBoundary key={remountKey} onReset={handleAppRestart}>
        <MainAppContent />
      </ErrorBoundary>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#0F172A',
  },
});
