import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  Easing,
  Image,
  Platform,
  StyleSheet,
  Text,
  TextStyle,
  View,
  useWindowDimensions,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { ComicButton, COMIC_NAVY } from '../components/ui/ComicButton';
import { ArcadePressable } from '../components/ui/ArcadePressable';
import { deferAfterPress } from '../utils/uiSchedule';
import * as ScreenOrientation from 'expo-screen-orientation';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ModesModal } from '../components/ModesModal';
import { MultiplayerLobbyModal } from '../components/MultiplayerLobbyModal';
import { ProfileModal } from '../components/ProfileModal';
import { ResumeMatchModal } from '../components/ResumeMatchModal';
import { HowToPlayModal } from '../components/HowToPlayModal';
import { SpecialCardsModal } from '../components/SpecialCardsModal';
import { AvatarIcon } from '../components/AvatarIcon';
import { ShopModal } from '../components/ShopModal';
import { SettingsModal } from '../components/SettingsModal';
import { OnboardingAuthModal } from '../components/OnboardingAuthModal';
import { TutorialWelcomeModal } from '../components/TutorialWelcomeModal';
import { ErrorToast } from '../components/ErrorToast';
import { SnowfallOverlay } from '../components/SnowfallOverlay';
import { authService } from '../services/authService';
import { shouldInviteToTutorial, tutorialService } from '../services/tutorialService';
import type { TutorialStatus } from '../services/tutorialService';
import {
  playerProfileService,
  PlayerProfile,
} from '../services/playerProfileService';
import {
  multiplayerService,
  getActiveMatchSession,
  clearActiveMatchSession,
  ActiveMatchSession,
} from '../services/multiplayerService';
import { hapticsService } from '../services/hapticsService';
import { soundService } from '../services/soundService';
import { networkService } from '../services/networkService';
import { audioService } from '../services/audioService';
import { FONT_DISPLAY } from '../styles/typography';
import {
  DOCK_BUTTON,
  formatBalance,
  getHomeLayout,
  HEADER_HEIGHT,
  LOGO_ASPECT,
  MODE_BUTTON,
} from '../utils/homeLayout';
import type { ShopCategory } from '../services/shopService';
import type { GameState } from '../types';

const RIVAL_LOGO = require('../../assets/logo.png');
const ART = {
  background: require('../../assets/home/comic/bg-suits.png'),
  halftone: require('../../assets/home/comic/halftone-corner.png'),
  speedLines: require('../../assets/home/comic/speed-lines.png'),
  logoHalo: require('../../assets/home/comic/logo-halo.png'),
  cardsTopRight: require('../../assets/home/comic/cards-top-right.png'),
  cardsBottomLeft: require('../../assets/home/comic/cards-bottom-left.png'),
  cardsBottomRight: require('../../assets/home/comic/cards-bottom-right.png'),
  levelRibbon: require('../../assets/home/comic/ribbon-level.png'),
  specialCards: require('../../assets/home/comic/special-fan.png'),
  coin: require('../../assets/home/comic/coin.png'),
  gem: require('../../assets/home/comic/gem.png'),
  plus: require('../../assets/home/comic/plus.png'),
  bot: require('../../assets/home/comic/icon-bot.png'),
  pass: require('../../assets/home/comic/icon-pass.png'),
  globe: require('../../assets/home/comic/icon-globe.png'),
  turnArrow: require('../../assets/home/comic/turn-arrow.png'),
  book: require('../../assets/home/comic/icon-book.png'),
  cart: require('../../assets/home/comic/icon-cart.png'),
  gear: require('../../assets/home/comic/icon-gear.png'),
};
const SPARKLE_4PT = require('../../assets/home/sparkle-4pt.png');
const STAR_5PT = require('../../assets/home/star-5pt.png');

const CREAM_BG = '#FDF3DA';
const GOLD = '#FFC93C';

/** The SALE tag on the Store button. Set to true only while the shop has a real offer. */
const SHOW_STORE_SALE_TAG = false;
// Written this way so release builds leave the image out while the tag is hidden
const SALE_TAG = SHOW_STORE_SALE_TAG ? require('../../assets/home/comic/sale-tag.png') : null;

interface OutlinedTextProps {
  children: React.ReactNode;
  style: TextStyle | TextStyle[];
  strokeColor?: string;
  numberOfLines?: number;
}

/**
 * Renders a crisp comic-styled text label using a single Text node (avoiding
 * multi-node absolute stroke stacks that misalign or duplicate on Android/MIUI).
 */
const OutlinedText: React.FC<OutlinedTextProps> = ({
  children,
  style,
  strokeColor = COMIC_NAVY,
  numberOfLines = 1,
}) => (
  <Text
    numberOfLines={numberOfLines}
    adjustsFontSizeToFit
    minimumFontScale={0.72}
    allowFontScaling={false}
    style={[
      style,
      {
        includeFontPadding: false,
        textShadowColor: strokeColor,
        textShadowOffset: { width: 0, height: 1.5 },
        textShadowRadius: 2,
      },
    ]}
  >
    {children}
  </Text>
);

export type SetupPreset = 'vs_bot_2p' | 'vs_bot_3p' | 'vs_bot_4p' | 'pass_play_2p' | 'pass_play_3p';

interface HomeScreenProps {
  onStartOfflineGame: (presetKey: SetupPreset) => void;
  onStartOnlineGame: (
    initialState: GameState,
    myPlayerId: string,
    roomCode: string,
    isQuickMatch?: boolean
  ) => void;
  onStartTutorialGame?: () => void;
}

export const HomeScreen: React.FC<HomeScreenProps> = ({
  onStartOfflineGame,
  onStartOnlineGame,
  onStartTutorialGame,
}) => {
  const insets = useSafeAreaInsets();
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const [isModesModalOpen, setIsModesModalOpen] = useState(false);
  const [isLobbyModalOpen, setIsLobbyModalOpen] = useState(false);
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [isHowToPlayOpen, setIsHowToPlayOpen] = useState(false);
  const [isSpecialCardsOpen, setIsSpecialCardsOpen] = useState(false);
  const [isShopOpen, setIsShopOpen] = useState(false);
  const [shopEntry, setShopEntry] = useState<{ category: ShopCategory; packs?: 'coins' | 'gems' }>({
    category: 'card_backs',
  });
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isOnboardingOpen, setIsOnboardingOpen] = useState(false);
  // Null until it is read from storage, and again once the invite is answered
  const [tutorialStatus, setTutorialStatus] = useState<TutorialStatus | null>(null);
  const [profile, setProfile] = useState<PlayerProfile | null>(null);
  const [pendingResumeSession, setPendingResumeSession] = useState<ActiveMatchSession | null>(null);
  const [isRejoiningSession, setIsRejoiningSession] = useState(false);

  // Subtle idle float on the centerpiece hero logo
  const logoFloatAnim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const floatLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(logoFloatAnim, {
          toValue: -4,
          duration: 1800,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(logoFloatAnim, {
          toValue: 0,
          duration: 1800,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ])
    );
    floatLoop.start();
    return () => floatLoop.stop();
  }, [logoFloatAnim]);

  // Check for unexpired active online match session on initial launch (< 10 minutes old)
  useEffect(() => {
    try {
      audioService.playMenuBgm().catch((err) => {
        console.warn('[Audio] Failed to play menu BGM:', err);
      });
    } catch (err) {
      console.warn('[Audio] Synchronous error starting menu BGM:', err);
    }

    async function checkOnboardingAndSession() {
      try {
        const completed = await authService.isOnboardingCompleted();
        if (!completed) {
          setIsOnboardingOpen(true);
        }
      } catch {
        // ignore
      }

      try {
        const session = await getActiveMatchSession();
        const TEN_MINUTES_MS = 10 * 60 * 1000;
        if (session && Date.now() - session.timestamp < TEN_MINUTES_MS) {
          const roomCheck = await multiplayerService.isRoomStillPlaying(session.roomId);
          if (!roomCheck.isPlaying && roomCheck.reason === 'finished') {
            await clearActiveMatchSession();
          } else {
            setPendingResumeSession(session);
          }
        } else if (session) {
          await clearActiveMatchSession();
        }
      } catch {
        // ignore storage errors
      }
      try {
        setTutorialStatus(await tutorialService.getTutorialStatus());
      } catch {
        // ignore storage errors
      }
    }
    checkOnboardingAndSession();
  }, []);

  const handleRejoinSession = async () => {
    if (!pendingResumeSession || isRejoiningSession) return;
    const canProceed = await networkService.ensureOnline('Rejoining Match');
    if (!canProceed) return;

    try {
      setIsRejoiningSession(true);
      hapticsService.cardSelection();
      soundService.playCardSnap();

      const userProfile = profile || (await playerProfileService.getProfile());
      const { roomId, playerId } = pendingResumeSession;

      const joined = await multiplayerService.joinRoom(roomId, {
        id: playerId,
        name: userProfile.nickname || 'Player',
        avatarId: userProfile.avatarId || 'avatar_1',
      });

      if (!joined) {
        setIsRejoiningSession(false);
        await clearActiveMatchSession();
        setPendingResumeSession(null);
        Alert.alert('Notice', 'Could not rejoin room. The match may have ended.');
        return;
      }

      let snapshotReceived = false;
      const timeoutTimer = setTimeout(async () => {
        if (!snapshotReceived) {
          setIsRejoiningSession(false);
          await clearActiveMatchSession();
          setPendingResumeSession(null);
          Alert.alert('Notice', 'Match session expired or host disconnected.');
        }
      }, 4000);

      multiplayerService.setCallbacks({
        onGameStarted: (initialState) => {
          snapshotReceived = true;
          clearTimeout(timeoutTimer);
          setIsRejoiningSession(false);
          setPendingResumeSession(null);
          onStartOnlineGame(initialState, playerId, roomId);
        },
        onGameStateUpdate: (state) => {
          snapshotReceived = true;
          clearTimeout(timeoutTimer);
          setIsRejoiningSession(false);
          setPendingResumeSession(null);
          onStartOnlineGame(state, playerId, roomId);
        },
        onStateSnapshotReceived: (state) => {
          snapshotReceived = true;
          clearTimeout(timeoutTimer);
          setIsRejoiningSession(false);
          setPendingResumeSession(null);
          onStartOnlineGame(state, playerId, roomId);
        },
      });

      await multiplayerService.requestStateSnapshot();
    } catch (err: any) {
      setIsRejoiningSession(false);
      await clearActiveMatchSession();
      setPendingResumeSession(null);
      Alert.alert('Rejoin Error', err?.message || 'Could not rejoin match');
    }
  };

  const handleAbandonSession = async () => {
    hapticsService.cardSnap();
    soundService.playCardSnap();
    await clearActiveMatchSession();
    setPendingResumeSession(null);
  };

  // Load and subscribe to persistent guest profile updates
  useEffect(() => {
    playerProfileService.getProfile().then(setProfile);
    const unsubscribe = playerProfileService.subscribe(setProfile);
    return () => unsubscribe();
  }, []);

  // Lock orientation to portrait when mounting Home Screen
  useEffect(() => {
    async function lockPortrait() {
      try {
        await ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP);
      } catch {
        // Fallback for web or unsupported orientation devices
      }
    }
    lockPortrait();
  }, []);

  const handlePressVsBot = useCallback(() => {
    void hapticsService.cardSelection();
    void soundService.playCardSnap();
    deferAfterPress(() => setIsModesModalOpen(true));
  }, []);

  const handlePressPassAndPlay = useCallback(() => {
    void hapticsService.cardSelection();
    void soundService.playCardSnap();
    deferAfterPress(() => onStartOfflineGame('pass_play_2p'));
  }, [onStartOfflineGame]);

  const handlePressOnlineMultiplayer = useCallback(async () => {
    void hapticsService.cardSelection();
    void soundService.playCardSnap();
    const canProceed = await networkService.ensureOnline('Online Multiplayer');
    if (!canProceed) return;
    deferAfterPress(() => setIsLobbyModalOpen(true));
  }, []);

  const handlePressHowToPlay = useCallback(() => {
    void hapticsService.cardSelection();
    void soundService.playCardSnap();
    deferAfterPress(() => setIsHowToPlayOpen(true));
  }, []);

  const handlePressSpecialCards = useCallback(() => {
    void hapticsService.cardSelection();
    void soundService.playCardSnap();
    deferAfterPress(() => setIsSpecialCardsOpen(true));
  }, []);

  const handlePressShop = useCallback(() => {
    void hapticsService.cardSelection();
    void soundService.playCardSnap();
    deferAfterPress(() => {
      setShopEntry({ category: 'card_backs' });
      setIsShopOpen(true);
    });
  }, []);

  const openCurrencyShop = useCallback((packs: 'coins' | 'gems') => {
    void hapticsService.cardSelection();
    void soundService.playCardSnap();
    deferAfterPress(() => {
      setShopEntry({ category: 'currency', packs });
      setIsShopOpen(true);
    });
  }, []);
  const handlePressCoins = useCallback(() => openCurrencyShop('coins'), [openCurrencyShop]);
  const handlePressGems = useCallback(() => openCurrencyShop('gems'), [openCurrencyShop]);

  const handlePressSettings = useCallback(() => {
    void hapticsService.cardSelection();
    void soundService.playCardSnap();
    deferAfterPress(() => setIsSettingsOpen(true));
  }, []);

  const handlePressProfile = useCallback(() => {
    void hapticsService.cardSelection();
    void soundService.playCardSnap();
    deferAfterPress(() => {
      setIsProfileModalOpen(true);
      playerProfileService.refreshFromCloudIfAuthenticated().then(setProfile).catch(() => {});
    });
  }, []);

  const handleSaveProfile = useCallback(async (newNickname: string, newAvatarId: string) => {
    await playerProfileService.updateNickname(newNickname);
    await playerProfileService.updateAvatar(newAvatarId);
    const updated = await playerProfileService.getProfile(true);
    setProfile(updated);
  }, []);

  const handleCloseProfileModal = useCallback(async () => {
    setIsProfileModalOpen(false);
    const updated = await playerProfileService.getProfile(true);
    setProfile(updated);
  }, []);

  const layout = getHomeLayout(screenWidth, screenHeight, insets.top, insets.bottom);
  const { column: c, header: h, decor: d, logoWidth } = layout;
  const coins = profile?.coins ?? 250;
  const gems = profile?.gems ?? 10;
  const level = profile?.level ?? 1;
  const xpPercent = Math.min(
    100,
    Math.max(0, Math.round(((profile?.currentXp ?? 0) / (profile?.xpToNextLevel || 100)) * 100))
  );

  const primaryModes = useMemo(
    () =>
      [
        {
          key: 'vs_cpu',
          label: 'PLAY WITH BOT',
          accessibilityLabel: 'Play with Bot',
          icon: ART.bot,
          faceColor: '#EF4450',
          lipColor: '#B9202F',
          onPress: handlePressVsBot,
        },
        {
          key: 'pass_play',
          label: 'PASS & PLAY',
          accessibilityLabel: 'Pass and Play, 2 players',
          icon: ART.pass,
          faceColor: '#2E97EC',
          lipColor: '#1763AE',
          onPress: handlePressPassAndPlay,
        },
        {
          key: 'online',
          label: 'PLAY ONLINE',
          accessibilityLabel: 'Play Online',
          icon: ART.globe,
          faceColor: '#37B455',
          lipColor: '#1C7D37',
          onPress: handlePressOnlineMultiplayer,
        },
      ] as const,
    [handlePressVsBot, handlePressPassAndPlay, handlePressOnlineMultiplayer]
  );

  const utilityButtons = useMemo(
    () =>
      [
        {
          key: 'howtoplay',
          testID: 'how-to-play-trigger',
          accessibilityLabel: 'How to Play',
          label: 'HOW TO PLAY',
          icon: ART.book,
          faceColor: '#FFB52E',
          lipColor: '#D17A12',
          onPress: handlePressHowToPlay,
        },
        {
          key: 'store',
          testID: 'store-trigger',
          accessibilityLabel: 'Store',
          label: 'STORE',
          icon: ART.cart,
          faceColor: '#F9746F',
          lipColor: '#C43F4C',
          onPress: handlePressShop,
        },
        {
          key: 'settings',
          testID: 'settings-trigger',
          accessibilityLabel: 'Settings',
          label: 'SETTINGS',
          icon: ART.gear,
          faceColor: '#6C67DB',
          lipColor: '#423FA3',
          onPress: handlePressSettings,
        },
      ] as const,
    [handlePressHowToPlay, handlePressShop, handlePressSettings]
  );

  const modeWidth = MODE_BUTTON.width * c;
  const modeHeight = MODE_BUTTON.height * c;
  const dockWidth = (modeWidth - DOCK_BUTTON.gap * c * 2) / 3;
  const dockHeight = DOCK_BUTTON.height * c;

  const renderBalance = (
    kind: 'coins' | 'gems',
    amount: number,
    icon: number,
    onPress: () => void
  ) => (
    <ArcadePressable
      key={kind}
      hitSlop={{ top: 6, bottom: 10, left: 4, right: 4 }}
      pressScale={0.95}
      accessibilityRole="button"
      accessibilityLabel={`${amount} ${kind}, get more`}
      testID={`${kind}-shop-trigger`}
      onPress={onPress}
      style={[styles.balancePill, { height: 36 * h, borderRadius: 18 * h, marginLeft: 12 * h }]}
    >
      <Image
        source={icon}
        style={{ width: 46 * h, height: 44 * h, marginLeft: -16 * h }}
        resizeMode="contain"
      />
      <Text
        style={[styles.balanceText, { fontSize: 24 * h }]}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.6}
        allowFontScaling={false}
      >
        {formatBalance(amount)}
      </Text>
      <Image
        source={ART.plus}
        style={{ width: 36 * h, height: 36 * h, marginRight: -3 * h }}
        resizeMode="contain"
      />
    </ArcadePressable>
  );

  const renderTurnArrows = (headsOnly: boolean) =>
    (['left', 'right'] as const).map((side) => (
      <View
        key={side}
        pointerEvents="none"
        style={[
          styles.decorBox,
          { [side]: -36 * c, top: 20 * c, width: 62 * c, height: 69 * c },
          side === 'right' && styles.halfTurn,
        ]}
      >
        <View style={{ height: (headsOnly ? 39 : 69) * c, overflow: 'hidden' }}>
          <Image source={ART.turnArrow} style={{ width: 62 * c, height: 69 * c }} />
        </View>
      </View>
    ));

  return (
    <View style={styles.container}>
      <Image source={ART.background} style={styles.bgPattern} resizeMode="cover" />

      {/* Decoration and snow, all behind the buttons */}
      <View style={styles.decorLayer} pointerEvents="none">
        {(['topLeft', 'topRight', 'bottomLeft', 'bottomRight'] as const).map((corner) => (
          <Image
            key={corner}
            source={ART.halftone}
            style={[styles.halftone, styles[corner], { width: 250 * d, height: 250 * d }]}
          />
        ))}
        <View style={styles.frameBorder} />

        {(['Left', 'Right'] as const).map((side) => {
          const edge = side === 'Left' ? { left: 9 } : { right: 9 };
          const flip = side === 'Left' ? 1 : -1;
          const size = { width: 72 * d, height: 84 * d };
          return (
            <React.Fragment key={side}>
              <Image
                source={ART.speedLines}
                style={[
                  styles.decor,
                  edge,
                  size,
                  { top: layout.headerTop + 184 * h, transform: [{ scaleX: flip }] },
                ]}
              />
              <Image
                source={ART.speedLines}
                style={[
                  styles.decor,
                  edge,
                  size,
                  { bottom: 146 * d, transform: [{ scaleX: flip }, { scaleY: -1 }] },
                ]}
              />
            </React.Fragment>
          );
        })}

        <Image
          source={ART.cardsTopRight}
          style={[styles.decor, { top: 0, right: 0, width: 90 * d, height: 80 * d }]}
        />
        <Image
          source={ART.cardsBottomLeft}
          style={[styles.decor, { bottom: 0, left: 0, width: 246 * d, height: 136 * d }]}
        />
        <Image
          source={ART.cardsBottomRight}
          style={[styles.decor, { bottom: 0, right: 0, width: 246 * d, height: 136 * d }]}
        />

        <Image
          source={STAR_5PT}
          style={[styles.decor, { top: 12 * d, right: 156 * d, width: 36 * d, height: 36 * d }]}
        />
        <Image
          source={STAR_5PT}
          style={[
            styles.decor,
            { top: layout.headerTop + 222 * h, right: 28 * d, width: 42 * d, height: 42 * d },
          ]}
        />
        <Image
          source={SPARKLE_4PT}
          style={[
            styles.decor,
            { top: layout.headerTop + 176 * h, right: 66 * d, width: 36 * d, height: 36 * d },
          ]}
        />
        <Image
          source={SPARKLE_4PT}
          style={[styles.decor, { bottom: 184 * d, left: 92 * d, width: 32 * d, height: 32 * d }]}
        />
        <Image
          source={SPARKLE_4PT}
          style={[styles.decor, { bottom: 192 * d, right: 98 * d, width: 36 * d, height: 36 * d }]}
        />
        <Image
          source={SPARKLE_4PT}
          style={[styles.decor, { bottom: 32 * d, right: 222 * d, width: 32 * d, height: 32 * d }]}
        />
        <SnowfallOverlay scene="home" paused={isShopOpen} />
      </View>

      {/* Header: profile on the left, special cards and balances on the right */}
      <View
        style={[
          styles.topHeaderContainer,
          { marginTop: layout.headerTop, height: HEADER_HEIGHT * h, paddingHorizontal: 38 * d },
        ]}
        pointerEvents="box-none"
      >
        <ArcadePressable
          hitSlop={4}
          pressScale={0.96}
          accessibilityRole="button"
          accessibilityLabel={`Profile, ${profile?.nickname || 'Player'}, level ${level}`}
          testID="profile-trigger"
          onPress={handlePressProfile}
          style={{ width: 332 * h, height: HEADER_HEIGHT * h }}
        >
          <View
            style={[
              styles.profilePanel,
              {
                top: 18 * h,
                left: 58 * h,
                height: 84 * h,
                borderRadius: 14 * h,
                paddingLeft: 74 * h,
                paddingRight: 14 * h,
              },
            ]}
          >
            <View style={styles.profilePanelShine} />
            <OutlinedText style={[styles.profileNickname, { fontSize: 25 * h }]}>
              {profile?.nickname || 'Player'}
            </OutlinedText>
            <View style={[styles.xpRow, { marginTop: 5 * h, gap: 6 * h }]}>
              <Text style={[styles.xpLabel, { fontSize: 23 * h }]} allowFontScaling={false}>
                XP
              </Text>
              <View style={[styles.xpTrack, { height: 22 * h }]}>
                <View style={[styles.xpFill, { width: `${xpPercent}%` }]}>
                  <View style={styles.xpShine} />
                </View>
              </View>
            </View>
          </View>

          <View
            style={[
              styles.avatarRing,
              { width: 120 * h, height: 120 * h, borderRadius: 60 * h, padding: 7 * h },
            ]}
          >
            <AvatarIcon
              avatarId={profile?.avatarId}
              size={120 * h - 14 * h - 4}
              borderColor={COMIC_NAVY}
              borderWidth={1.5}
            />
          </View>

          <View style={[styles.levelRibbon, { width: 124 * h, height: 46 * h, left: -2 * h }]}>
            <Image source={ART.levelRibbon} style={styles.fill} resizeMode="contain" />
            <Text
              style={[styles.levelText, { fontSize: 20 * h, marginBottom: 8 * h, maxWidth: 54 * h }]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.6}
              allowFontScaling={false}
            >
              Lv. {level}
            </Text>
          </View>
        </ArcadePressable>

        <View style={{ width: 288 * h, marginTop: 14 * h }} pointerEvents="box-none">
          <ComicButton
            width={288 * h}
            height={66 * h}
            radius={14 * h}
            faceColor="#8C46DE"
            lipColor="#5A25A0"
            outline={2}
            hitSlop={4}
            accessibilityLabel="Special Cards"
            testID="special-cards-trigger"
            onPress={handlePressSpecialCards}
          >
            <Image
              source={ART.specialCards}
              style={[
                styles.decor,
                { left: 4 * h, top: -16 * h, width: 100 * h, height: 81 * h },
              ]}
            />
            <View style={[styles.specialLabel, { paddingLeft: 98 * h, paddingRight: 10 * h }]}>
              <OutlinedText style={[styles.buttonText, { fontSize: 23.5 * h }]}>
                SPECIAL CARDS
              </OutlinedText>
            </View>
          </ComicButton>

          <View style={[styles.balanceRow, { marginTop: 20 * h, gap: 10 * h }]}>
            {renderBalance('coins', coins, ART.coin, handlePressCoins)}
            {renderBalance('gems', gems, ART.gem, handlePressGems)}
          </View>
        </View>
      </View>

      <View style={[styles.mainContent, { paddingBottom: layout.bottomSpace }]}>
        <View style={styles.heroSlot}>
          <Image
            source={ART.logoHalo}
            style={[styles.logoHalo, { width: logoWidth * 1.15, height: logoWidth * 1.15 }]}
          />
          <Animated.View
            style={{
              width: logoWidth,
              transform: [{ translateY: logoFloatAnim }],
            }}
          >
            <Image
              source={RIVAL_LOGO}
              fadeDuration={0}
              resizeMethod="scale"
              style={{ width: logoWidth, height: logoWidth * LOGO_ASPECT }}
              resizeMode="contain"
              accessibilityLabel="Rival Card Logo"
            />
          </Animated.View>
        </View>

        {/* Game modes */}
        <View style={{ width: modeWidth, gap: MODE_BUTTON.gap * c }}>
          {primaryModes.map((mode) => (
            <View key={mode.key}>
              {mode.key === 'online' && renderTurnArrows(false)}
              <ComicButton
                width={modeWidth}
                height={modeHeight}
                radius={18 * c}
                faceColor={mode.faceColor}
                lipColor={mode.lipColor}
                glowing={mode.key === 'online'}
                pressScale={0.96}
                accessibilityLabel={mode.accessibilityLabel}
                onPress={mode.onPress}
              >
                <View style={[styles.modeRow, { paddingLeft: 22 * c, paddingRight: 24 * c }]}>
                  <Image
                    source={mode.icon}
                    style={{ width: 100 * c, height: 82 * c, marginRight: 12 * c }}
                    resizeMode="contain"
                  />
                  <View style={styles.modeLabel}>
                    <OutlinedText style={[styles.buttonText, { fontSize: 41 * c }]}>
                      {mode.label}
                    </OutlinedText>
                  </View>
                </View>
                {mode.key === 'pass_play' && (
                  <View style={[styles.badge, styles.playersBadge, { height: 28 * c, borderRadius: 9 * c }]}>
                    <Text style={[styles.badgeText, { fontSize: 18 * c }]} allowFontScaling={false}>
                      2 PLAYERS
                    </Text>
                  </View>
                )}
                {mode.key === 'online' && (
                  <>
                    <View style={[styles.badge, styles.liveBadge, { height: 28 * c, borderRadius: 9 * c }]}>
                      <MaterialCommunityIcons name="crown" size={17 * c} color={GOLD} />
                      <Text style={[styles.badgeText, { fontSize: 18 * c }]} allowFontScaling={false}>
                        LIVE
                      </Text>
                    </View>
                    <Image
                      source={SPARKLE_4PT}
                      style={[styles.decor, { right: 54 * c, top: 32 * c, width: 20 * c, height: 20 * c }]}
                    />
                    <Image
                      source={SPARKLE_4PT}
                      style={[styles.decor, { left: 14 * c, top: 12 * c, width: 18 * c, height: 18 * c }]}
                    />
                  </>
                )}
              </ComicButton>
              {mode.key === 'online' && (
                <View style={StyleSheet.absoluteFill} pointerEvents="none">
                  {/* Only the arrowheads, so the tails stay behind the button */}
                  {renderTurnArrows(true)}
                  <Image
                    source={SPARKLE_4PT}
                    style={[styles.decor, { left: -44 * c, top: -8 * c, width: 28 * c, height: 28 * c }]}
                  />
                  <Image
                    source={SPARKLE_4PT}
                    style={[styles.decor, { right: -42 * c, top: 88 * c, width: 26 * c, height: 26 * c }]}
                  />
                </View>
              )}
            </View>
          ))}
        </View>

        {/* Dock */}
        <View
          style={[
            styles.dockRow,
            { width: modeWidth, marginTop: (DOCK_BUTTON.marginTop + DOCK_BUTTON.iconRise) * c },
          ]}
        >
          {utilityButtons.map((btn) => (
            <ComicButton
              key={btn.key}
              width={dockWidth}
              height={dockHeight}
              radius={16 * c}
              faceColor={btn.faceColor}
              lipColor={btn.lipColor}
              accessibilityLabel={btn.accessibilityLabel}
              testID={btn.testID}
              hitSlop={{ top: DOCK_BUTTON.iconRise * c, bottom: 6 }}
              onPress={btn.onPress}
            >
              <View style={styles.dockContent}>
                <Image
                  source={btn.icon}
                  style={{ width: 76 * c, height: 66 * c, marginTop: -DOCK_BUTTON.iconRise * c }}
                  resizeMode="contain"
                />
                <View style={{ width: dockWidth - 10 * c }}>
                  <OutlinedText style={[styles.buttonText, styles.smallLabel, { fontSize: 19.5 * c }]}>
                    {btn.label}
                  </OutlinedText>
                </View>
              </View>
              {btn.key === 'store' && SALE_TAG && (
                <Image
                  source={SALE_TAG}
                  style={[styles.decor, { right: -8 * c, top: -16 * c, width: 54 * c, height: 39 * c }]}
                />
              )}
            </ComicButton>
          ))}
        </View>
      </View>

      {/* Online Multiplayer Hosting & Joining Modal */}
      <MultiplayerLobbyModal
        visible={isLobbyModalOpen}
        onClose={() => setIsLobbyModalOpen(false)}
        onGameStart={(initialState, myPlayerId, roomCode, isQuickMatch) => {
          setIsLobbyModalOpen(false);
          onStartOnlineGame(initialState, myPlayerId, roomCode, isQuickMatch);
        }}
      />

      {/* Profile Editor & Career Stats Modal */}
      {profile && (
        <ProfileModal
          visible={isProfileModalOpen}
          profile={profile}
          onClose={handleCloseProfileModal}
          onSave={handleSaveProfile}
        />
      )}

      {/* Unexpired Active Match Session Recovery Modal */}
      <ResumeMatchModal
        visible={Boolean(pendingResumeSession)}
        session={pendingResumeSession}
        isRejoining={isRejoiningSession}
        onRejoin={handleRejoinSession}
        onAbandon={handleAbandonSession}
      />

      {/* Interactive Book-Style Rulebook Modal */}
      <HowToPlayModal
        visible={isHowToPlayOpen}
        onClose={() => setIsHowToPlayOpen(false)}
        onStartTutorial={onStartTutorialGame}
      />

      {/* First-Launch "New to Rival Card?" Interactive Tutorial Invite */}
      <TutorialWelcomeModal
        visible={
          Boolean(tutorialStatus && profile && shouldInviteToTutorial(tutorialStatus, profile)) &&
          !isOnboardingOpen &&
          !pendingResumeSession
        }
        onDismiss={async () => {
          setTutorialStatus(null);
          await tutorialService.markTutorialPromptSeen();
        }}
        onPlayTutorial={async () => {
          setTutorialStatus(null);
          await tutorialService.markTutorialPromptSeen();
          onStartTutorialGame?.();
        }}
      />

      {/* Interactive 4-Portion Special Cards Catalogue Modal */}
      <SpecialCardsModal
        visible={isSpecialCardsOpen}
        onClose={() => setIsSpecialCardsOpen(false)}
      />

      {/* Interactive Cosmetics & Currency Shop Modal */}
      <ShopModal
        visible={isShopOpen}
        initialCategory={shopEntry.category}
        initialPacks={shopEntry.packs}
        onClose={() => setIsShopOpen(false)}
      />

      {/* Interactive Settings Modal */}
      <SettingsModal
        visible={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
      />

      {/* First-Launch Onboarding & Auth Modal */}
      <OnboardingAuthModal
        visible={isOnboardingOpen}
        onSuccess={async () => {
          setIsOnboardingOpen(false);
          const p = await playerProfileService.getProfile(true);
          setProfile(p);
        }}
      />

      {/* Game Mode Selector Modal (1v1 vs Bot, 4-Player vs Bots, etc.) */}
      <ModesModal
        visible={isModesModalOpen}
        onClose={() => setIsModesModalOpen(false)}
        onSelectPreset={(preset) => {
          setIsModesModalOpen(false);
          onStartOfflineGame(preset);
        }}
        onOpenMultiplayer={() => {
          setIsModesModalOpen(false);
          setIsLobbyModalOpen(true);
        }}
      />

      {/* Global Error & Disconnection Toast */}
      <ErrorToast />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: CREAM_BG,
  },
  fill: {
    position: 'absolute',
    width: '100%',
    height: '100%',
  },
  bgPattern: {
    position: 'absolute',
    width: '100%',
    height: '100%',
  },
  decorLayer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    overflow: 'hidden',
    zIndex: 2,
  },
  decor: {
    position: 'absolute',
    resizeMode: 'contain',
  },
  decorBox: {
    position: 'absolute',
  },
  frameBorder: {
    position: 'absolute',
    top: 7,
    bottom: 7,
    left: 7,
    right: 7,
    borderRadius: 3,
    borderWidth: 2.5,
    borderColor: COMIC_NAVY,
  },
  halftone: {
    position: 'absolute',
  },
  topLeft: { top: 9, left: 9 },
  topRight: { top: 9, right: 9, transform: [{ scaleX: -1 }] },
  bottomLeft: { bottom: 9, left: 9, transform: [{ scaleY: -1 }] },
  bottomRight: { bottom: 9, right: 9, transform: [{ scaleX: -1 }, { scaleY: -1 }] },
  halfTurn: { transform: [{ rotate: '180deg' }] },

  // Header
  topHeaderContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    zIndex: 10,
  },
  profilePanel: {
    position: 'absolute',
    right: 0,
    backgroundColor: '#2D5288',
    borderWidth: 2,
    borderBottomWidth: 4,
    borderColor: COMIC_NAVY,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  profilePanelShine: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: '50%',
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
  },
  profileNickname: {
    ...FONT_DISPLAY,
    color: '#FFFFFF',
    letterSpacing: 0.3,
  },
  xpRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  xpLabel: {
    ...FONT_DISPLAY,
    color: GOLD,
    textShadowColor: COMIC_NAVY,
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 1.5,
  },
  xpTrack: {
    flex: 1,
    backgroundColor: '#1B3157',
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: COMIC_NAVY,
    overflow: 'hidden',
  },
  xpFill: {
    height: '100%',
    backgroundColor: '#FFB627',
    borderRadius: 999,
  },
  xpShine: {
    height: '42%',
    marginHorizontal: 3,
    marginTop: 1,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.45)',
  },
  avatarRing: {
    position: 'absolute',
    top: 0,
    left: 0,
    backgroundColor: '#F2B233',
    borderWidth: 2,
    borderColor: COMIC_NAVY,
    alignItems: 'center',
    justifyContent: 'center',
  },
  levelRibbon: {
    position: 'absolute',
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  levelText: {
    ...FONT_DISPLAY,
    color: '#5B3207',
    textAlign: 'center',
  },
  specialLabel: {
    flex: 1,
    justifyContent: 'center',
  },
  balanceRow: {
    flexDirection: 'row',
  },
  balancePill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#2D4F82',
    borderWidth: 2,
    borderColor: COMIC_NAVY,
  },
  balanceText: {
    ...FONT_DISPLAY,
    flex: 1,
    color: '#FFFFFF',
    textAlign: 'center',
    textShadowColor: COMIC_NAVY,
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 1.5,
  },

  // Main column
  mainContent: {
    flex: 1,
    alignItems: 'center',
    zIndex: 5,
  },
  heroSlot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoHalo: {
    position: 'absolute',
  },
  buttonText: {
    ...FONT_DISPLAY,
    color: '#FFFFFF',
    letterSpacing: 0.4,
    textAlign: 'center',
  },
  smallLabel: {
    letterSpacing: 0,
  },
  modeRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  modeLabel: {
    flex: 1,
    alignItems: 'flex-start',
  },
  badge: {
    position: 'absolute',
    top: -4,
    right: -3,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    borderWidth: 1.5,
    borderColor: COMIC_NAVY,
  },
  playersBadge: {
    backgroundColor: '#1F6FC0',
  },
  liveBadge: {
    backgroundColor: '#DE2F3B',
  },
  badgeText: {
    ...FONT_DISPLAY,
    color: '#FFFFFF',
    letterSpacing: 0.3,
  },
  dockRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  dockContent: {
    flex: 1,
    alignItems: 'center',
  },
});
