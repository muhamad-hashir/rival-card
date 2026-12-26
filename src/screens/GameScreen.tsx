// src/screens/GameScreen.tsx - Main Game Screen for Rival Card with Mobile-Native Polish & Supabase Realtime Multiplayer
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  AppState,
  Dimensions,
  Image,
  ImageBackground,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
  type LayoutRectangle,
} from 'react-native';
import * as ScreenOrientation from 'expo-screen-orientation';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { StatIcon } from '../components/ui/StatIcon';
import {
  calculateNextPlayerIndex,
  canDefendWithMirror,
  canDefendWithShield,
  canPlayerCallRival,
  catchRival,
  chooseWildColor,
  computePostDefenseTurnDurationSeconds,
  computeRemainingMsFromStart,
  createGame,
  declareRival,
  dismissPrivacyMask,
  getDominantColor,
  hasIdenticalPair,
  hasReactiveDefense,
  hasStackableCard,
  isValidMove,
  isWildCard,
  needsColorChoice,
  makeBotMove,
  MATCH_DURATION_MS,
  pickBestBotCard,
  pickSoftBotCard,
  playCard,
  playPairCards,
  playerDrawCard,
  playerPassTurn,
  resolveBotPendingDefense,
  resolveDefenseTakeHit,
  resolveDefenseWithMirror,
  resolveDefenseWithShield,
  resolveMatchTimeout,
  resolvePendingDraw,
  TURN_DURATION,
} from '../gameEngine';
import { CardView } from '../components/CardView';
import { DefenseReactionModal } from '../components/DefenseReactionModal';
import { DraggableCard } from '../components/DraggableCard';
import { ColorPickerModal } from '../components/ColorPickerModal';
import { PrivacyMaskModal as PrivacyMaskModalPopup } from '../components/PrivacyMaskModal';
import { GameOverModal as GameOverModalPopup } from '../components/GameOverModal';
import { PrivateSeriesModal as PrivateSeriesModalPopup } from '../components/PrivateSeriesModal';
import { LeaveConfirmationModal as LeaveConfirmationModalPopup } from '../components/LeaveConfirmationModal';
import { MultiplayerLobbyModal } from '../components/MultiplayerLobbyModal';
import { ErrorToast } from '../components/ErrorToast';
import { DirectionArrows } from '../components/DirectionArrows';
import { SnowfallOverlay } from '../components/SnowfallOverlay';
import { ThrowMenu, ThrowSeatPressable, ThrowTargetAvatar, TopThrowTray } from '../components/AvatarThrowTarget';
import { ThrowableLayer, useThrowables } from '../components/ThrowableLayer';
import { errorToastService } from '../services/errorToastService';
import { ModesModal as ModesModalPopup } from '../components/ModesModal';
import { SettingsModal as SettingsModalPopup } from '../components/SettingsModal';
import { HowToPlayModal as HowToPlayModalPopup } from '../components/HowToPlayModal';
import { TutorialCoach } from '../components/TutorialCoach';
import { TutorialCompleteModal as TutorialCompleteModalPopup } from '../components/TutorialCompleteModal';
import { TutorialIntro } from '../components/TutorialIntro';
import { TutorialPointer } from '../components/TutorialPointer';
import { TutorialPraise } from '../components/TutorialPraise';
import { TauntBar } from '../components/TauntBar';
import { TurnGlow } from '../components/TurnGlow';
import { TurnTimerBadge } from '../components/TurnTimerBadge';
import { FlyingCard, FlyingCardData } from '../components/FlyingCard';
import { DealingLayer, DealtCount, useDeal } from '../components/Dealing';
import { OpponentFan } from '../components/OpponentFan';
import { MatchClock, useMatchClockStore } from '../components/MatchClock';
import { skipWhileHidden } from '../components/ui/skipWhileHidden';
import { DEAL_FAILSAFE_EXTRA_MS, DEAL_LEAD_MS, getDealDurationMs, getDealLandMs, TABLE_WAIT_LIMIT_MS } from '../utils/dealing';
import { DiscardPile } from '../components/DiscardPile';
import { PulseWhileActive } from '../components/PulseWhileActive';
import type { DragRelease } from '../utils/playedCardFlight';
import { ArcadePressable } from '../components/ui/ArcadePressable';
import { deferAfterPress, waitAtMost } from '../utils/uiSchedule';
import { hapticsService } from '../services/hapticsService';
import { soundService } from '../services/soundService';
import { audioService } from '../services/audioService';
import {
  isEligibleCareerStatMatch,
  playerProfileService,
  resolveMatchRewardType,
  getAvatarConfig,
  AwardRewardsResult,
  PlayerProfile,
} from '../services/playerProfileService';
import {
  getQuickMatchBotThinkingDelayMs,
  QUICK_MATCH_BOT_FILL,
  QUICK_MATCH_PLAYERS,
  pickQuickMatchBots,
  toQuickMatchSeat,
} from '../constants/quickMatchBots';
import { getInMatchCardBackSource, shopService, ShopItem } from '../services/shopService';
import { settingsService, UserSettings, DEFAULT_SETTINGS } from '../services/settingsService';
import {
  multiplayerService,
  stampOnlineMatchTimer,
  TauntMessage,
  saveActiveMatchSession,
  clearActiveMatchSession,
  resolveOnlinePerspectivePlayer,
  isOnlineLocalPlayerTurn,
} from '../services/multiplayerService';
import { COLOR_HEX } from '../types';
import type { Card, CardValue, GameMode, GameState, Player, StandardColor } from '../types';
import { FONT_DISPLAY, FONT_LABEL, FONT_LABEL_HEAVY } from '../styles/typography';
import {
  countHandColors,
  getCardOverlapMargin,
  getHandSlotX,
  getHandSpanWidth,
  HAND_CARD_TOP,
  HAND_HORIZONTAL_PADDING,
  HAND_TRAY_HEIGHT,
} from '../utils/boardLayout';
import {
  applySeriesPlayerDeparture,
  createNextSeriesMatchState,
  recordSeriesRoundResult,
} from '../utils/seriesEngine';
import {
  activateBotTakeover,
  executeSafeBotFallbackTurn,
  playOnlineBotTurn,
  handleOnlineTurnTimeout,
  isTwoPlayerOnlineMatch,
  reclaimHumanControl,
  resetMissedTurnsOnManualMove,
  STAND_IN_STEP_MS,
  getStandInRank,
  getStandInTurnDelayMs,
} from '../utils/onlineDisconnectEngine';
import {
  BotEmoteEvent,
  classifyBotPlayedCardEmoteEvent,
  evaluateBotEmoteTrigger,
  isUndercoverEmoteEligible,
} from '../utils/botEmotes';
import {
  createTutorialGameState,
  executeTutorialBotStep,
  getDefenseBannerDurationMs,
  getTutorialDefenseOutcomeExplanation,
  getTutorialStepGuide,
  isTutorialRivalCallAllowed,
  TutorialDefenseOutcomeExplanation,
} from '../constants/tutorialScenario';
import {
  tutorialService,
  TutorialRewardResult,
} from '../services/tutorialService';
import { adService, resolveMatchAdContext } from '../services/adService';
import {
  FINAL_CARD_REVEAL_DELAY_MS,
  ROOM_SCORECARD_MIN_DISPLAY_MS,
  getDeferredTransitionWaitMs,
  getRemainingScorecardHoldMs,
  shouldDelayFinalCardReveal,
} from '../utils/matchEndPacing';
import { getPairAutoRivalPlayerId } from '../utils/pairRivalCue';
import {
  getTurnHandScale,
  getTurnTap,
  isTurnHighlighted,
  NAME_BADGE_RIGHT_FALLBACK,
} from '../utils/turnHighlight';
import { addTauntToStack } from '../utils/tauntStack';
import { areThrowablesAllowed, getCatchableIds } from '../utils/throwables';
import { SCENE_BACKGROUND } from '../constants/sceneBackground';

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');
const CARD_BACK_IMAGE = require('../../assets/store/card_backs/classic_back.png');

export type SetupPreset = 'vs_bot_2p' | 'vs_bot_3p' | 'vs_bot_4p' | 'pass_play_2p' | 'pass_play_3p';

export { TURN_DURATION };

/** After the countdown between two matches of a room, guests give the host this much time before they start it. */
const SERIES_BACKUP_STEP_MS = 4_000;

/**
 * Plays for somebody else after a while, but not while the last move of this phone is still on its way: without a
 * connection this phone would play on alone. Returns the clean-up.
 */
function startWhenConfirmed(play: () => void, delayMs: number): () => void {
  let timer = setTimeout(function attempt() {
    if (multiplayerService.hasUnconfirmedMove()) timer = setTimeout(attempt, 250);
    else play();
  }, delayMs);
  return () => clearTimeout(timer);
}

const PRESETS: Record<
  SetupPreset,
  { name: string; mode: GameMode; players: { id: string; name: string; isBot: boolean; avatarId?: string }[] }
> = {
  vs_bot_2p: {
    name: '1v1 vs Bot',
    mode: 'vs_bot',
    players: [
      { id: 'p1', name: 'You', isBot: false },
      { id: 'bot1', name: 'RivalBot', isBot: true, avatarId: 'bot' },
    ],
  },
  vs_bot_3p: {
    name: '3-Player vs Bots',
    mode: 'vs_bot',
    players: [
      { id: 'p1', name: 'You', isBot: false },
      { id: 'bot1', name: 'CyberBot', isBot: true, avatarId: 'bot' },
      { id: 'bot2', name: 'NovaBot', isBot: true, avatarId: 'bot' },
    ],
  },
  vs_bot_4p: {
    name: '4-Player vs Bots',
    mode: 'vs_bot',
    players: [
      { id: 'p1', name: 'You', isBot: false },
      { id: 'bot1', name: 'CyberBot', isBot: true, avatarId: 'bot' },
      { id: 'bot2', name: 'NovaBot', isBot: true, avatarId: 'bot' },
      { id: 'bot3', name: 'EchoBot', isBot: true, avatarId: 'bot' },
    ],
  },
  pass_play_2p: {
    name: 'Pass & Play (2P)',
    mode: 'pass_and_play',
    players: [
      { id: 'p1', name: 'Player 1', isBot: false },
      { id: 'p2', name: 'Player 2', isBot: false },
    ],
  },
  pass_play_3p: {
    name: 'Pass & Play (3P)',
    mode: 'pass_and_play',
    players: [
      { id: 'p1', name: 'Player 1', isBot: false },
      { id: 'p2', name: 'Player 2', isBot: false },
      { id: 'p3', name: 'Player 3', isBot: false },
    ],
  },
};

export function getPresetPlayers(
  presetKey: SetupPreset,
  customPlayerName?: string
): { id: string; name: string; isBot: boolean; avatarId?: string }[] {
  const base = PRESETS[presetKey];
  const cached = playerProfileService.getCachedProfile();
  const profileName =
    customPlayerName || cached?.nickname || 'Player';
  const profileAvatar = cached?.avatarId || 'avatar_1';

  return base.players.map((p) => {
    if (p.id === 'p1' && base.mode === 'vs_bot') {
      return { ...p, name: profileName, avatarId: profileAvatar };
    }
    return {
      ...p,
      avatarId: p.isBot ? 'avatar_2' : 'avatar_1',
    };
  });
}

export interface GameScreenProps {
  initialPresetKey?: SetupPreset;
  initialGameState?: GameState;
  initialOnlineRoomCode?: string | null;
  initialLocalOnlinePlayerId?: string | null;
  isQuickMatch?: boolean;
  isTutorial?: boolean;
  onGoHome?: () => void;
}

export const GameScreen: React.FC<GameScreenProps> = ({
  initialPresetKey = 'vs_bot_2p',
  initialGameState,
  initialOnlineRoomCode = null,
  initialLocalOnlinePlayerId = null,
  isQuickMatch = false,
  isTutorial = false,
  onGoHome,
}) => {
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const [currentPresetKey, setCurrentPresetKey] = useState<SetupPreset>(initialPresetKey);
  const [tutorialRewardResult, setTutorialRewardResult] = useState<TutorialRewardResult | null>(null);
  const [isTutorialIntroOpen, setIsTutorialIntroOpen] = useState(isTutorial);
  const [tutorialDefenseNotice, setTutorialDefenseNotice] = useState<TutorialDefenseOutcomeExplanation | null>(null);
  const dismissTutorialDefenseNotice = useCallback(() => {
    setTutorialDefenseNotice(null);
  }, []);
  const [gameState, setGameState] = useState<GameState>(() => {
    if (isTutorial) {
      const cached = playerProfileService.getCachedProfile();
      return createTutorialGameState(
        cached?.nickname || 'You',
        cached?.avatarId || 'fox'
      );
    }
    return (
      initialGameState ||
      createGame(getPresetPlayers(initialPresetKey), PRESETS[initialPresetKey].mode, {
        allowStacking: true,
      })
    );
  });

  // Sound mute state
  const [isAudioMuted, setIsAudioMuted] = useState<boolean>(
    audioService.isMasterMuted() || soundService.getMuted()
  );
  const [invalidCardShake, setInvalidCardShake] = useState<{ cardId: string; nonce: number } | null>(null);

  // Wild Card pending selection
  const [selectedWildCard, setSelectedWildCard] = useState<Card | null>(null);
  const [isColorPickerOpen, setIsColorPickerOpen] = useState(false);

  // 3-second RIVAL countdown tracking
  const [rivalCountdown, setRivalCountdown] = useState<number | null>(null);
  const rivalTimerRef = useRef<NodeJS.Timeout | null>(null);
  const lastHandledRivalCallRef = useRef<{ playerId: string; timestamp: number } | null>(null);
  const matchSessionIdRef = useRef<string>(
    `${initialOnlineRoomCode || 'local'}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
  );
  const localRivalCallsInMatchRef = useRef<number>(0);
  const resetMatchTrackingIds = useCallback((roomHint?: string | null) => {
    matchSessionIdRef.current = `${roomHint || 'local'}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    localRivalCallsInMatchRef.current = 0;
  }, []);
  const [seriesNextCountdown, setSeriesNextCountdown] = useState<number | null>(null);
  const seriesNextTimerRef = useRef<NodeJS.Timeout | null>(null);
  const seriesBackupTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isGameOverRef = useRef(gameState.isGameOver);
  isGameOverRef.current = gameState.isGameOver;
  const [isGameOverOverlayReady, setIsGameOverOverlayReady] = useState<boolean>(
    Boolean(initialGameState?.isGameOver)
  );
  const isGameOverOverlayReadyRef = useRef<boolean>(isGameOverOverlayReady);
  isGameOverOverlayReadyRef.current = isGameOverOverlayReady;
  const finalCardRevealTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const gameOverDetectedAtRef = useRef<number | null>(
    initialGameState?.isGameOver ? Date.now() : null
  );
  const prevIsGameOverForRevealRef = useRef<boolean>(Boolean(initialGameState?.isGameOver));
  const roomScorecardOpenedAtRef = useRef<number | null>(null);
  const [scorecardHoldRemainingMs, setScorecardHoldRemainingMs] = useState<number>(0);
  const scorecardHoldIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const deferredRemoteNextStateRef = useRef<{
    kind: 'series_next' | 'game_update';
    nextState: GameState;
    isNewSeries?: boolean;
  } | null>(null);
  const deferredRemoteApplyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearPostMatchPacingTimers = useCallback(() => {
    if (finalCardRevealTimerRef.current) {
      clearTimeout(finalCardRevealTimerRef.current);
      finalCardRevealTimerRef.current = null;
    }
    if (scorecardHoldIntervalRef.current) {
      clearInterval(scorecardHoldIntervalRef.current);
      scorecardHoldIntervalRef.current = null;
    }
    if (deferredRemoteApplyTimerRef.current) {
      clearTimeout(deferredRemoteApplyTimerRef.current);
      deferredRemoteApplyTimerRef.current = null;
    }
    deferredRemoteNextStateRef.current = null;
    gameOverDetectedAtRef.current = null;
    roomScorecardOpenedAtRef.current = null;
    setScorecardHoldRemainingMs(0);
    setIsGameOverOverlayReady(false);
    setDepartedRoomPlayerIds([]);
  }, []);
  const lastTopDiscardIdRef = useRef<string | null>(
    gameState.discardPile[gameState.discardPile.length - 1]?.id ?? null
  );
  const lastPendingColorChoiceRef = useRef<boolean>(Boolean(gameState.pendingColorChoice));
  const lastHandledDefenseBannerIdRef = useRef<string | null>(gameState.lastDefenseBanner?.id ?? null);

  // Multiplayer Online & Modes states
  const [isLobbyModalOpen, setIsLobbyModalOpen] = useState(false);
  const [isSearchingAgain, setIsSearchingAgain] = useState(false);
  const [isModesModalOpen, setIsModesModalOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isHowToPlayOpen, setIsHowToPlayOpen] = useState(false);
  const [isLeaveModalOpen, setIsLeaveModalOpen] = useState(false);
  const [onlineRoomCode, setOnlineRoomCode] = useState<string | null>(initialOnlineRoomCode);
  const [localOnlinePlayerId, setLocalOnlinePlayerId] = useState<string | null>(initialLocalOnlinePlayerId);
  const [activeIsQuickMatch, setActiveIsQuickMatch] = useState<boolean>(isQuickMatch);
  const activeIsQuickMatchRef = useRef<boolean>(isQuickMatch);
  activeIsQuickMatchRef.current = activeIsQuickMatch;
  const [tauntQueue, setTauntQueue] = useState<TauntMessage[]>([]);
  const tauntDismissTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const enqueueTaunt = useCallback((taunt: TauntMessage) => {
    const timers = tauntDismissTimersRef.current;
    const normalizedTaunt: TauntMessage = {
      ...taunt,
      id: taunt.id || `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      emoji:
        typeof taunt.emoji === 'string' && taunt.emoji.trim().length > 0
          ? taunt.emoji.trim()
          : '💬',
      senderName:
        typeof taunt.senderName === 'string' && taunt.senderName.trim().length > 0
          ? taunt.senderName.trim()
          : 'Player',
    };
    setTauntQueue((prev) => {
      const next = addTauntToStack(prev, normalizedTaunt);
      prev.forEach((oldItem) => {
        if (next.includes(oldItem)) return;
        const existingTimer = timers.get(oldItem.id);
        if (existingTimer) {
          clearTimeout(existingTimer);
          timers.delete(oldItem.id);
        }
      });
      return next;
    });
    const prevTimer = timers.get(normalizedTaunt.id);
    if (prevTimer) {
      clearTimeout(prevTimer);
    }
    const timer = setTimeout(() => {
      timers.delete(normalizedTaunt.id);
      setTauntQueue((prev) => prev.filter((item) => item.id !== normalizedTaunt.id));
    }, 2500);
    timers.set(normalizedTaunt.id, timer);
  }, []);

  useEffect(() => {
    const timers = tauntDismissTimersRef.current;
    return () => {
      timers.forEach((timer) => clearTimeout(timer));
      timers.clear();
    };
  }, []);
  const [departedRoomPlayerIds, setDepartedRoomPlayerIds] = useState<string[]>([]);
  const [isReconnecting, setIsReconnecting] = useState(false);
  const [matchRewards, setMatchRewards] = useState<AwardRewardsResult | null>(null);


  // Equipped Card Back from Shop
  const [equippedCardBack, setEquippedCardBack] = useState<ShopItem | null>(null);
  const equippedCardBackImage =
    (equippedCardBack?.id ? getInMatchCardBackSource(equippedCardBack.id) : null) ||
    equippedCardBack?.image ||
    CARD_BACK_IMAGE;

  // User Settings (audio, haptics, fastBots, autoPass)
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);

  useEffect(() => {
    settingsService.getSettings().then((s) => {
      setSettings(s);
      setIsAudioMuted(!s.sfxEnabled && !s.bgmEnabled);
    });
    const unsub = settingsService.subscribe((s) => {
      setSettings(s);
      setIsAudioMuted(!s.sfxEnabled && !s.bgmEnabled);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    async function loadEquippedCosmetics() {
      try {
        const cardBack = await shopService.getEquippedItem('card_backs');
        setEquippedCardBack(cardBack);
      } catch {
        // Fallback to default
      }
    }
    loadEquippedCosmetics();

    const unsubscribe = shopService.subscribe(async () => {
      try {
        const cardBack = await shopService.getEquippedItem('card_backs');
        setEquippedCardBack(cardBack);
      } catch {
        // Fallback to default
      }
    });
    return () => unsubscribe();
  }, []);

  // 2.5-second "CATCH RIVAL!" Penalty Window state
  interface CatchPenaltyTarget {
    id: string;
    name: string;
  }
  const [catchPenaltyTarget, setCatchPenaltyTarget] = useState<CatchPenaltyTarget | null>(null);
  const catchTimerRef = useRef<NodeJS.Timeout | null>(null);
  const botCatchTimerRef = useRef<NodeJS.Timeout | null>(null);
  const prevHandCountsRef = useRef<Record<string, number>>({});
  const catchPulseAnim = useRef(new Animated.Value(1)).current;

  // Identical Multi-Card Play (Card Stacking / Pair Play Rule) state
  const [pendingPairPlay, setPendingPairPlay] = useState<{ card1: Card; card2: Card } | null>(null);
  const [pendingWildPair, setPendingWildPair] = useState<{ card1: Card; card2: Card } | null>(null);

  // 15-second Network Disconnection Countdown state
  const disconnectCountdownRef = useRef<NodeJS.Timeout | null>(null);

  // Quick feedback banner state (e.g., for Pass & Play turn skips)
  const [quickBannerMessage, setQuickBannerMessage] = useState<string | null>(null);
  const quickBannerTimerRef = useRef<NodeJS.Timeout | null>(null);

  const showQuickBanner = useCallback((message: string, durationMs: number = 3200) => {
    if (quickBannerTimerRef.current) {
      clearTimeout(quickBannerTimerRef.current);
    }
    setQuickBannerMessage(message);
    quickBannerTimerRef.current = setTimeout(() => {
      setQuickBannerMessage(null);
      quickBannerTimerRef.current = null;
    }, durationMs);
  }, []);

  useEffect(() => {
    return () => {
      if (quickBannerTimerRef.current) {
        clearTimeout(quickBannerTimerRef.current);
      }
    };
  }, []);

  // Active flying card animations (deals and draws)
  const [flyingCards, setFlyingCards] = useState<FlyingCardData[]>([]);

  // Dealing: the hands are on the table, and each card appears when its flight lands (see Dealing.tsx)
  const [isDealing, setIsDealing] = useState(true);
  const [dealId, setDealId] = useState(0);
  const deal = useDeal();
  const dealIdRef = useRef(0);
  const dealFailsafeRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Pending penalty cards (cards drawn due to +2 / +4 that haven't landed yet)
  const [pendingPenaltyCount, setPendingPenaltyCount] = useState<Record<string, number>>({});

  // Bot & Human action processing flags
  const [isBotProcessing, setIsBotProcessing] = useState(false);
  const [isHumanDrawing, setIsHumanDrawing] = useState(false);

  // Player Profile state for coin badge and display
  const [playerProfile, setPlayerProfile] = useState<PlayerProfile | null>(() =>
    playerProfileService.getCachedProfile()
  );

  useEffect(() => {
    playerProfileService.getProfile().then(setPlayerProfile);
    const unsubscribe = playerProfileService.subscribe(setPlayerProfile);
    return () => unsubscribe();
  }, []);

  // Browser testing hook to simulate game ending for verification
  useEffect(() => {
    if (typeof window !== 'undefined') {
      (window as any).__triggerGameOver = (winnerId?: string) => {
        setGameState((prev) => ({
          ...prev,
          isGameOver: true,
          winner: prev.players.find((p) => p.id === (winnerId || 'p1')) || prev.players[0],
          players: prev.players.map((p) =>
            p.id === (winnerId || 'p1') ? { ...p, hand: [] } : p
          ),
        }));
      };
      (window as any).__getGameState = () => gameState;
      (window as any).__setIsLeaveModalOpen = (open: boolean) => setIsLeaveModalOpen(open);
      (window as any).__showQuickBanner = (msg: string) => showQuickBanner(msg);
      (window as any).__setIsReconnecting = (val: boolean) => setIsReconnecting(val);
      (window as any).__getIsReconnecting = () => isReconnecting;
      (window as any).__getMatchRewards = () => matchRewards;
      (window as any).__getCatchPenaltyTarget = () => catchPenaltyTarget;
      (window as any).__setCatchPenaltyTarget = (target: CatchPenaltyTarget | null) => setCatchPenaltyTarget(target);
      (window as any).__getPendingPairPlay = () => pendingPairPlay;
    }
  }, [gameState, showQuickBanner, isReconnecting, matchRewards, catchPenaltyTarget, pendingPairPlay]);

  // Cleanup catch timers, post-match reveal/scorecard timers, and network countdown on unmount
  useEffect(() => {
    return () => {
      if (catchTimerRef.current) clearTimeout(catchTimerRef.current);
      if (botCatchTimerRef.current) clearTimeout(botCatchTimerRef.current);
      if (disconnectCountdownRef.current) {
        clearInterval(disconnectCountdownRef.current);
        disconnectCountdownRef.current = null;
      }
      clearPostMatchPacingTimers();
      errorToastService.hide();
    };
  }, [clearPostMatchPacingTimers]);

  // Lock orientation to landscape on mount; revert to portrait on unmount
  useEffect(() => {
    async function lockLandscape() {
      try {
        await ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE);
      } catch {
        // Fallback for web or devices that don't support locking
      }
    }
    lockLandscape();

    return () => {
      ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {});
    };
  }, []);

  useEffect(() => {
    try {
      audioService.playGameplayBgm().catch(() => {});
    } catch {
      // Audio driver fallback
    }
    return () => {
      try {
        audioService.playMenuBgm().catch(() => {});
      } catch {
        // Audio driver fallback
      }
    };
  }, []);

  // Handle returning to home screen with portrait orientation lock
  const handleExitToHome = async () => {
    clearPostMatchPacingTimers();
    try {
      if (
        resolveMatchAdContext({
          gameMode: gameStateRef.current.gameMode,
          isQuickMatch: activeIsQuickMatchRef.current,
          isTutorial,
          isGameOver: isGameOverRef.current,
          seriesState: gameStateRef.current.seriesState,
        }).canShowPendingInterstitialOnExit
      ) {
        await adService.showPendingPostMatchInterstitialIfDue().catch(() => {});
      }
      if (disconnectCountdownRef.current) {
        clearInterval(disconnectCountdownRef.current);
        disconnectCountdownRef.current = null;
      }
      errorToastService.hide();
      await clearActiveMatchSession();
      if (isOnlineMode) {
        await waitAtMost(multiplayerService.leaveRoom(), LEAVE_ROOM_WAIT_MS);
      }
      // The home screen starts its music and turns the phone upright itself, so the tap is not kept waiting for that
    } catch {
      // Fallback
    }
    onGoHome?.();
  };

  // Trigger Action SFX based on card value or color change
  const triggerCardActionSfx = useCallback((cardValue: CardValue, isColorPicked: boolean = false, isMatchWon: boolean = false) => {
    switch (cardValue) {
      case 'wild_draw4':
        audioService.playPlusFourSfx();
        break;
      case 'draw2':
        audioService.playPlusTwoSfx();
        break;
      case 'skip':
        audioService.playSkipSfx();
        break;
      case 'reverse':
        audioService.playReverseSfx();
        break;
      case 'rival_swap':
        // As the last card it wins the match, so nothing is swapped
        if (!isMatchWon) audioService.playSwapSfx();
        break;
      case 'mute':
        audioService.playMuteSfx();
        break;
      case 'wild':
        audioService.playColorChangeSfx();
        break;
      default:
        if (isColorPicked) {
          audioService.playColorChangeSfx();
        }
        break;
    }
  }, []);

  const isOnlineMode = gameState.gameMode === 'multiplayer';
  const isPrivateSeriesRoom = Boolean(
    isOnlineMode && !activeIsQuickMatch && gameState.seriesState?.isPrivateSeries
  );
  const resolvedOnlineUserId =
    localOnlinePlayerId || multiplayerService.getMyPlayer()?.id || playerProfile?.id || null;
  const currentPlayer = gameState.players[gameState.currentTurnIndex];
  const discardLen = gameState.discardPile.length;
  const topDiscardCard = gameState.discardPile[discardLen - 1];

  // Hand representation:
  // - In vs_bot mode, the human player's hand is always pinned to the bottom tray.
  // - In online multiplayer, hand cards are strictly locked to the authenticated local user's ID.
  // - In pass_and_play, hand cards represent the current player taking their turn.
  const myPlayer =
    gameState.gameMode === 'vs_bot'
      ? gameState.players.find((p) => !p.isBot) || gameState.players[0]
      : isOnlineMode
      ? resolveOnlinePerspectivePlayer(gameState.players, resolvedOnlineUserId)
      : currentPlayer;
  const myPlayerAvatar = getAvatarConfig(myPlayer.avatarId);

  // 4-Player & Circular Seating Positions:
  // Bottom (6 O'Clock): myPlayer
  // Left (9 O'Clock): Opponent 1 (3P and 4P)
  // Top (12 O'Clock): Opponent 2 (1v1 and 4P)
  // Right (3 O'Clock): Opponent 3 (3P and 4P)
  const isFourPlayer = gameState.players.length === 4;
  const isThreePlayer = gameState.players.length === 3;
  const isTwoPlayer = gameState.players.length === 2;
  const myPlayerIndex = gameState.players.findIndex((p) => p.id === myPlayer.id);

  const opponentLeft: Player | null = isFourPlayer
    ? gameState.players[(myPlayerIndex + 1) % 4]
    : isThreePlayer
    ? gameState.players[(myPlayerIndex + 1) % 3]
    : null;
  const opponentTop: Player | null = isFourPlayer
    ? gameState.players[(myPlayerIndex + 2) % 4]
    : isTwoPlayer
    ? gameState.players[(myPlayerIndex + 1) % 2]
    : null;
  const opponentRight: Player | null = isFourPlayer
    ? gameState.players[(myPlayerIndex + 3) % 4]
    : isThreePlayer
    ? gameState.players[(myPlayerIndex + 2) % 3]
    : null;

  const hostId = gameState.seriesState?.hostPlayerId ?? (isOnlineMode ? multiplayerService.getHostId() : null);
  const isMyTurn = isOnlineMode
    ? isOnlineLocalPlayerTurn(gameState, resolvedOnlineUserId)
    : currentPlayer.id === myPlayer.id;
  const isHumanTurn =
    isMyTurn &&
    !gameState.privacyMask.isActive &&
    !gameState.isGameOver &&
    !isReconnecting &&
    !gameState.pendingDefense;
  const tutorialGuide = isTutorial ? getTutorialStepGuide(gameState) : null;
  // What the tutorial points at right now; null while CoachBot plays, explains or a popup is open
  const tutorialTarget =
    tutorialGuide && !isTutorialIntroOpen && !tutorialDefenseNotice && !isDealing && !isHumanDrawing && !isColorPickerOpen
      ? tutorialGuide.targetControl
      : null;
  const isCatchOffered = !isTutorial || tutorialTarget === 'catch';

  // Visual only: hand and panel highlight on the local player's turn, plus one light tap when it starts
  const isMyTurnShown = isTurnHighlighted({
    isHumanTurn,
    isDealing,
    isDrawing: isHumanDrawing,
    isChoosingColor: isColorPickerOpen || Boolean(gameState.pendingColorChoice),
  });
  const turnKey = `${gameState.turnCount}:${gameState.currentTurnIndex}`;
  const isPrivacyScreenUp = gameState.privacyMask.isActive;
  const lastTappedTurnRef = useRef<string | null>(null);
  useEffect(() => {
    const { shouldTap, lastTurnKey } = getTurnTap({
      turnKey,
      lastTurnKey: lastTappedTurnRef.current,
      isHighlighted: isMyTurnShown,
      isPrivacyScreenUp,
    });
    lastTappedTurnRef.current = lastTurnKey;
    if (shouldTap) void hapticsService.cardSnap();
  }, [turnKey, isMyTurnShown, isPrivacyScreenUp]);
  // Visual only: items thrown between seats. Never part of the game state
  const throwables = useThrowables({
    isAllowed: areThrowablesAllowed({
      gameMode: gameState.gameMode,
      isTutorial,
      isDealing,
      isGameOver: gameState.isGameOver,
      isReconnecting: isOnlineMode && isReconnecting,
    }),
    isOnline: isOnlineMode,
    showIncoming: settings.throwablesEnabled,
    isDealing,
    myId: myPlayer.id,
    seats: gameState.players.filter((p) => !departedRoomPlayerIds.includes(p.id)),
    catchableIds: getCatchableIds(gameState.players),
  });
  // Right edge of the name badge at its widest so far, so the hand does not change size mid-turn
  const [nameBadgeRight, setNameBadgeRight] = useState(0);

  // Play audible Rival callout SFX when any opponent (remote player or AI bot) calls RIVAL!, deduplicated cleanly
  const playOpponentRivalCue = useCallback(
    (callerId: string, callerName?: string, timestamp: number = Date.now()) => {
      if (!callerId || callerId === myPlayer.id) return;
      const prev = lastHandledRivalCallRef.current;
      if (prev && prev.playerId === callerId && Math.abs(prev.timestamp - timestamp) < 1500) {
        return;
      }
      lastHandledRivalCallRef.current = { playerId: callerId, timestamp };
      soundService.playRivalCallout();
      audioService.playRivalShout();
      hapticsService.rivalCallout();
      showQuickBanner('RIVAL!', 1800);
    },
    [myPlayer.id, showQuickBanner]
  );

  // Detect Rival callouts propagated via GameState (solo bots & synced multiplayer state)
  useEffect(() => {
    const calledBy = gameState.lastRivalCalledBy;
    const calledAt = gameState.lastRivalCallTimestamp;
    if (!calledBy || !calledAt || calledBy === myPlayer.id) return;
    if (Date.now() - calledAt > 8000) return; // Ignore stale timestamps on snapshots
    playOpponentRivalCue(calledBy, gameState.lastRivalCalledName, calledAt);
  }, [
    gameState.lastRivalCallTimestamp,
    gameState.lastRivalCalledBy,
    gameState.lastRivalCalledName,
    myPlayer.id,
    playOpponentRivalCue,
  ]);

  // Visual only: flash "RIVAL!" when a pair play auto-declared it. Runs after the state is committed.
  const prevPairCueStateRef = useRef<GameState>(gameState);
  useEffect(() => {
    const prev = prevPairCueStateRef.current;
    prevPairCueStateRef.current = gameState;
    if (!isTutorial && getPairAutoRivalPlayerId(prev, gameState)) {
      showQuickBanner('RIVAL!', 1800);
    }
  }, [gameState, isTutorial, showQuickBanner]);

  // Record match result in persistent player profile (STRICTLY public human-vs-human multiplayer)
  // and award match rewards (XP, Coins, Level Up)
  const hasRecordedResultRef = useRef(false);
  const hasRecordedSeriesCompletionRef = useRef(false);
  useEffect(() => {
    const matchAdContext = resolveMatchAdContext({
      gameMode: gameState.gameMode,
      isQuickMatch: activeIsQuickMatch,
      isTutorial,
      isGameOver: gameState.isGameOver,
      isRecoveryMatch: Boolean(gameState.isRecoveryMatch),
      seriesState: gameState.seriesState,
    });

    if (gameState.isGameOver && !hasRecordedResultRef.current) {
      hasRecordedResultRef.current = true;
      const isWinner = gameState.winner ? gameState.winner.id === myPlayer.id : false;

      if (isTutorial) {
        if (isWinner) {
          tutorialService
            .completeTutorialAndClaimReward()
            .then((res) => {
              setTutorialRewardResult(res);
            })
            .catch(() => {
              setTutorialRewardResult({ awarded: false, coinsAwarded: 0, gemsAwarded: 0 });
            });
        }
        return;
      }

      // Between two matches of a room series a player whose app closes can still come back
      if (matchAdContext.isOnlineRoom && !matchAdContext.isSeriesComplete && onlineRoomCode) {
        saveActiveMatchSession(onlineRoomCode, myPlayer.id).catch(() => {});
      } else {
        clearActiveMatchSession().catch(() => {});
      }
      // Online Rooms use series-end interstitials only (no 3-match counter, no recovery bot triggers,
      // no 3-loss suppression guard); Solo & Quick Match use existing pacing & loss-streak rules.
      if (matchAdContext.isOnlineRoom) {
        hasRecordedSeriesCompletionRef.current = matchAdContext.isSeriesComplete;
        adService
          .recordCompletedMatch({
            isTutorial: false,
            isWinner,
            wasRecoveryBotMatch: false,
            isOnlineRoom: true,
            isSeriesComplete: matchAdContext.isSeriesComplete,
          })
          .catch(() => {});
      } else {
        adService
          .recordCompletedMatch({
            isTutorial: false,
            isWinner,
            wasRecoveryBotMatch: Boolean(gameState.isRecoveryMatch),
          })
          .catch(() => {});
      }
      if (isOnlineMode && !gameState.seriesState?.isPrivateSeries) {
        multiplayerService.cleanupFinishedRoom().catch(() => {});
      }
      const turns = gameState.turnCount;

      const recordStatsPromise = isEligibleCareerStatMatch({
        gameMode: gameState.gameMode,
        isQuickMatch: activeIsQuickMatch,
        isPrivateSeries: Boolean(gameState.seriesState?.isPrivateSeries),
        isTutorial: false,
        players: gameState.players,
        localPlayerId: myPlayer.id,
      })
        ? playerProfileService
            .recordMatchResult(isWinner, {
              matchId: matchSessionIdRef.current,
              rivalCalls: localRivalCallsInMatchRef.current,
            })
            .catch((err) => {
              console.warn('Failed to record match result:', err);
            })
        : Promise.resolve();

      // Rewards Balance according to game mode:
      // - Pass & Play & Custom Private Rooms: Completely disabled (0 XP, 0 Coins)
      // - Solo Bot Match (Play vs CPU): Standard bot rewards
      // - Quick Match (against real players or the bots on free seats): 100% online_ranked rewards
      const matchType = resolveMatchRewardType({
        gameMode: gameState.gameMode,
        isQuickMatch: activeIsQuickMatch,
      });

      recordStatsPromise
        .then(() =>
          playerProfileService.awardMatchRewards(isWinner, turns, matchType, {
            matchId: matchSessionIdRef.current,
          })
        )
        .then((rewards) => {
          setMatchRewards(rewards);
        })
        .catch((err) => {
          console.warn('Failed to award match rewards:', err);
        });
    } else if (
      gameState.isGameOver &&
      !isTutorial &&
      matchAdContext.isOnlineRoom &&
      matchAdContext.isSeriesComplete &&
      !hasRecordedSeriesCompletionRef.current
    ) {
      clearActiveMatchSession().catch(() => {});
      // Queue series-end interstitial if an Online Room series ended early after a round modal opened
      hasRecordedSeriesCompletionRef.current = true;
      const isWinner = gameState.winner ? gameState.winner.id === myPlayer.id : false;
      adService
        .recordCompletedMatch({
          isTutorial: false,
          isWinner,
          wasRecoveryBotMatch: false,
          isOnlineRoom: true,
          isSeriesComplete: true,
        })
        .catch(() => {});
    } else if (!gameState.isGameOver) {
      hasRecordedResultRef.current = false;
      hasRecordedSeriesCompletionRef.current = false;
      setMatchRewards(null);
    }
  }, [
    gameState.isGameOver,
    gameState.winner,
    gameState.turnCount,
    gameState.players,
    gameState.seriesState?.isPrivateSeries,
    gameState.seriesState?.currentMatchNumber,
    gameState.seriesState?.totalMatches,
    gameState.seriesState?.seriesEndedEarly,
    gameState.isRecoveryMatch,
    gameState.forfeitedByPlayerId,
    myPlayer.id,
    isOnlineMode,
    onlineRoomCode,
    activeIsQuickMatch,
    isTutorial,
    gameState.gameMode,
  ]);

  // 3-second Final Card Reveal before opening GameOverModal / PrivateSeriesModal so every player
  // can clearly inspect the winning card on top of the discard pile.
  useEffect(() => {
    const wasOver = prevIsGameOverForRevealRef.current;
    prevIsGameOverForRevealRef.current = gameState.isGameOver;

    if (!gameState.isGameOver) {
      if (finalCardRevealTimerRef.current) {
        clearTimeout(finalCardRevealTimerRef.current);
        finalCardRevealTimerRef.current = null;
      }
      gameOverDetectedAtRef.current = null;
      setIsGameOverOverlayReady(false);
      return;
    }

    if (!wasOver) {
      gameOverDetectedAtRef.current = Date.now();
      if (shouldDelayFinalCardReveal(gameState)) {
        if (finalCardRevealTimerRef.current) {
          clearTimeout(finalCardRevealTimerRef.current);
        }
        setIsGameOverOverlayReady(false);
        finalCardRevealTimerRef.current = setTimeout(() => {
          finalCardRevealTimerRef.current = null;
          setIsGameOverOverlayReady(true);
        }, FINAL_CARD_REVEAL_DELAY_MS);
      } else {
        setIsGameOverOverlayReady(true);
      }
    } else if (!shouldDelayFinalCardReveal(gameState) && !isGameOverOverlayReady) {
      if (finalCardRevealTimerRef.current) {
        clearTimeout(finalCardRevealTimerRef.current);
        finalCardRevealTimerRef.current = null;
      }
      setIsGameOverOverlayReady(true);
    }
  }, [gameState, isGameOverOverlayReady, showQuickBanner]);

  // Minimum 5.5-second Room Scorecard hold when PrivateSeriesModal opens for Online Room matches
  useEffect(() => {
    if (!isGameOverOverlayReady || !gameState.isGameOver || !isPrivateSeriesRoom) {
      if (scorecardHoldIntervalRef.current) {
        clearInterval(scorecardHoldIntervalRef.current);
        scorecardHoldIntervalRef.current = null;
      }
      roomScorecardOpenedAtRef.current = null;
      setScorecardHoldRemainingMs(0);
      return;
    }

    const openedAt = Date.now();
    roomScorecardOpenedAtRef.current = openedAt;
    setScorecardHoldRemainingMs(ROOM_SCORECARD_MIN_DISPLAY_MS);

    scorecardHoldIntervalRef.current = setInterval(() => {
      const remaining = getRemainingScorecardHoldMs(
        openedAt,
        Date.now(),
        ROOM_SCORECARD_MIN_DISPLAY_MS
      );
      setScorecardHoldRemainingMs(remaining);
      if (remaining <= 0 && scorecardHoldIntervalRef.current) {
        clearInterval(scorecardHoldIntervalRef.current);
        scorecardHoldIntervalRef.current = null;
      }
    }, 150);

    return () => {
      if (scorecardHoldIntervalRef.current) {
        clearInterval(scorecardHoldIntervalRef.current);
        scorecardHoldIntervalRef.current = null;
      }
    };
  }, [isGameOverOverlayReady, gameState.isGameOver, isPrivateSeriesRoom]);

  // =========================================================================
  // PURELY LOCAL AI BOT SITUATIONAL EMOJI REACTIONS (ZERO SUPABASE WRITES)
  // =========================================================================
  const botEmoteCooldownRef = useRef<Record<string, number>>({});
  const botEmoteCountRef = useRef<Record<string, number>>({});
  const botLastEmojiRef = useRef<Record<string, string>>({});
  const botEmoteTimersRef = useRef<NodeJS.Timeout[]>([]);
  const prevGameStateForEmotesRef = useRef<GameState>(gameState);
  const slowTurnEmoteCheckedTurnRef = useRef<number>(-1);

  const scheduleBotEmoteReaction = useCallback((botPlayer: Player | undefined, event: BotEmoteEvent) => {
    if (!botPlayer || !isUndercoverEmoteEligible(botPlayer)) return;

    const triggered = evaluateBotEmoteTrigger({
      botId: botPlayer.id,
      botName: botPlayer.name,
      botAvatarId: botPlayer.avatarId,
      isAiSeat: Boolean(botPlayer.isBot),
      countsTowardCareerStats: botPlayer.countsTowardCareerStats,
      event,
      lastEmoteAtByBot: botEmoteCooldownRef.current,
      emoteCountByBot: botEmoteCountRef.current,
      lastEmojiByBot: botLastEmojiRef.current,
    });
    if (!triggered) return;

    const timer = setTimeout(() => {
      botEmoteTimersRef.current = botEmoteTimersRef.current.filter((t) => t !== timer);
      enqueueTaunt(triggered.taunt);
    }, triggered.delayMs);
    botEmoteTimersRef.current.push(timer);
  }, [enqueueTaunt]);

  useEffect(() => {
    return () => {
      for (const timer of botEmoteTimersRef.current) {
        clearTimeout(timer);
      }
      botEmoteTimersRef.current = [];
    };
  }, []);

  useEffect(() => {
    const prev = prevGameStateForEmotesRef.current;
    prevGameStateForEmotesRef.current = gameState;
    if (prev === gameState || isDealing) return;

    if (!prev.isGameOver && gameState.isGameOver) {
      const aiOpponent = gameState.players.find(
        (p) => p.id !== myPlayer.id && (p.isBot || p.isBotControlled)
      );
      scheduleBotEmoteReaction(aiOpponent, 'match_end');
      return;
    }

    const prevTopId = prev.discardPile[prev.discardPile.length - 1]?.id;
    const currTop = gameState.discardPile[gameState.discardPile.length - 1];
    if (!currTop || currTop.id === prevTopId) return;

    const prevActor = prev.players[prev.currentTurnIndex];
    const currActor = prevActor
      ? gameState.players.find((p) => p.id === prevActor.id)
      : undefined;

    if (
      prevActor &&
      currActor &&
      (currActor.isBot || currActor.isBotControlled) &&
      currActor.hand.length < prevActor.hand.length
    ) {
      if (currActor.hand.length === 1) {
        scheduleBotEmoteReaction(currActor, 'bot_one_card');
      } else {
        const actionEvent = classifyBotPlayedCardEmoteEvent(currTop.value);
        if (actionEvent) {
          scheduleBotEmoteReaction(currActor, actionEvent);
        }
      }
      return;
    }

    if (
      prevActor &&
      prevActor.id === myPlayer.id &&
      (currTop.value === 'draw2' || currTop.value === 'wild_draw4')
    ) {
      const targetIndex = calculateNextPlayerIndex(
        prev.currentTurnIndex,
        prev.direction,
        prev.players.length,
        1
      );
      const victim = gameState.players[targetIndex];
      if (victim && victim.id !== myPlayer.id && (victim.isBot || victim.isBotControlled)) {
        scheduleBotEmoteReaction(victim, 'bot_hit_draw');
      }
    }
  }, [gameState, isDealing, myPlayer.id, scheduleBotEmoteReaction]);

  // Pulsing animation for floating "CATCH RIVAL!" button
  useEffect(() => {
    if (catchPenaltyTarget && catchPenaltyTarget.id !== myPlayer.id) {
      const pulseLoop = Animated.loop(
        Animated.sequence([
          Animated.timing(catchPulseAnim, {
            toValue: 1.08,
            duration: 350,
            useNativeDriver: true,
          }),
          Animated.timing(catchPulseAnim, {
            toValue: 1.0,
            duration: 350,
            useNativeDriver: true,
          }),
        ])
      );
      pulseLoop.start();
      return () => {
        pulseLoop.stop();
        catchPulseAnim.setValue(1);
      };
    } else {
      catchPulseAnim.setValue(1);
    }
  }, [catchPenaltyTarget, myPlayer.id, catchPulseAnim]);

  // Monitor player hand reductions to 1 card and trigger 2.5-second "CATCH RIVAL!" penalty window
  useEffect(() => {
    if (isDealing || gameState.isGameOver) return;

    for (const player of gameState.players) {
      const prevCount = prevHandCountsRef.current[player.id];
      // When a player transitions from 2+ cards down to exactly 1 card without having declared RIVAL
      if (
        prevCount !== undefined &&
        prevCount > 1 &&
        player.hand.length === 1 &&
        !player.hasDeclaredRival
      ) {
        if (catchTimerRef.current) clearTimeout(catchTimerRef.current);
        if (botCatchTimerRef.current) clearTimeout(botCatchTimerRef.current);

        setCatchPenaltyTarget({ id: player.id, name: player.name });

        // 2.5s expiration window
        catchTimerRef.current = setTimeout(() => {
          setCatchPenaltyTarget(null);
          catchTimerRef.current = null;
        }, 2500);

        // If human player dropped to 1 card without calling Rival, bots react with random delay (disabled during Tutorial and for soft recovery bots)
        if (player.id === myPlayer.id && !isTutorial) {
          const activeBots = gameState.players.filter(
            (p) => p.isBot && p.id !== player.id && p.botDifficulty !== 'soft'
          );
          if (activeBots.length > 0) {
            const reactiveBot = activeBots[Math.floor(Math.random() * activeBots.length)];
            const reactionDelay = 1200 + Math.random() * 1000; // 1.2s - 2.2s

            botCatchTimerRef.current = setTimeout(() => {
              // 80% chance for bot to catch human
              if (Math.random() < 0.8) {
                executeCatchPenalty(reactiveBot.id, player.id);
              }
            }, reactionDelay);
          }
        }
      } else if (player.hand.length !== 1 || player.hasDeclaredRival) {
        // If the targeted player is no longer at 1 card or declared Rival, dismiss
        if (catchPenaltyTarget?.id === player.id) {
          if (catchTimerRef.current) {
            clearTimeout(catchTimerRef.current);
            catchTimerRef.current = null;
          }
          if (botCatchTimerRef.current) {
            clearTimeout(botCatchTimerRef.current);
            botCatchTimerRef.current = null;
          }
          setCatchPenaltyTarget(null);
        }
      }
    }

    // Update tracked hand counts
    const newCounts: Record<string, number> = {};
    for (const p of gameState.players) {
      newCounts[p.id] = p.hand.length;
    }
    prevHandCountsRef.current = newCounts;
  }, [gameState.players, isDealing, gameState.isGameOver, myPlayer.id, catchPenaltyTarget]);

  // Cache active online session on mount / room connection
  useEffect(() => {
    if (isOnlineMode && onlineRoomCode && localOnlinePlayerId && !gameState.isGameOver) {
      saveActiveMatchSession(onlineRoomCode, localOnlinePlayerId).catch(() => {});
    }
  }, [isOnlineMode, onlineRoomCode, localOnlinePlayerId, gameState.isGameOver]);

  // Keep human player name and avatar in sync with saved profile in vs_bot mode
  useEffect(() => {
    playerProfileService.getProfile().then((profile) => {
      if (profile?.nickname) {
        setGameState((prev) => {
          if (prev.gameMode !== 'vs_bot') return prev;
          const p1 = prev.players.find((p) => p.id === 'p1');
          if (p1 && (p1.name !== profile.nickname || p1.avatarId !== profile.avatarId)) {
            return {
              ...prev,
              players: prev.players.map((p) =>
                p.id === 'p1'
                  ? { ...p, name: profile.nickname, avatarId: profile.avatarId || p.avatarId }
                  : p
              ),
            };
          }
          return prev;
        });
      }
    });
  }, []);

  // Keep audio mute state synchronized with persistent settings
  useEffect(() => {
    setIsAudioMuted(audioService.isMasterMuted() || soundService.getMuted());
    const unsubscribe = settingsService.subscribe((s) => {
      setIsAudioMuted(!s.sfxEnabled && !s.bgmEnabled);
    });
    return () => unsubscribe();
  }, []);

  // Toggle Audio (Mute / Unmute ALL SFX, voices, and BGM immediately without blocking UI)
  const handleToggleSound = useCallback(() => {
    const currentMute = audioService.isMasterMuted() || soundService.getMuted();
    const nextMute = !currentMute;
    setIsAudioMuted(nextMute);

    if (!nextMute) {
      void hapticsService.cardSnap();
    }
    void settingsService.updateSettings({
      sfxEnabled: !nextMute,
      bgmEnabled: !nextMute,
    });
    void audioService.setMasterMuted(nextMute);
  }, []);

  const handleOpenLeave = useCallback(() => {
    void hapticsService.cardSnap();
    deferAfterPress(() => setIsLeaveModalOpen(true));
  }, []);

  const handleOpenSettings = useCallback(() => {
    void hapticsService.cardSnap();
    deferAfterPress(() => setIsSettingsOpen(true));
  }, []);

  const handleSendTaunt = useCallback(
    (emoji: string) => {
      if (isOnlineMode) {
        void multiplayerService.broadcastTaunt(emoji).catch(() => {});
      }
      enqueueTaunt({
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        emoji,
        senderId: myPlayer.id,
        senderName: myPlayer.name,
        senderAvatarId: myPlayer.avatarId,
        timestamp: Date.now(),
      });
    },
    [enqueueTaunt, isOnlineMode, myPlayer.avatarId, myPlayer.id, myPlayer.name]
  );

  // Broadcast state changes in multiplayer mode (recording Private Room Series standings on round end)
  const commitGameState = useCallback(
    (
      nextState: GameState,
      actionDescription: string,
      options?: { isBotOrTimeoutAction?: boolean }
    ) => {
      const normalizedState =
        !options?.isBotOrTimeoutAction &&
        nextState.gameMode === 'multiplayer' &&
        resolvedOnlineUserId
          ? resetMissedTurnsOnManualMove(nextState, resolvedOnlineUserId)
          : nextState;

      const finalizedState =
        normalizedState.isGameOver && normalizedState.seriesState?.isPrivateSeries
          ? recordSeriesRoundResult(normalizedState)
          : normalizedState;
      lastTopDiscardIdRef.current =
        finalizedState.discardPile[finalizedState.discardPile.length - 1]?.id ?? null;
      lastPendingColorChoiceRef.current = Boolean(finalizedState.pendingColorChoice);
      setGameState(finalizedState);
      if (finalizedState.gameMode === 'multiplayer') {
        multiplayerService.broadcastGameState(finalizedState, actionDescription);
      }
    },
    [resolvedOnlineUserId]
  );

  // Keep active online session metadata persisted while match is actively playing
  useEffect(() => {
    if (
      isOnlineMode &&
      !gameState.isGameOver &&
      onlineRoomCode &&
      onlineRoomCode !== 'BOT_MATCH' &&
      resolvedOnlineUserId
    ) {
      saveActiveMatchSession(
        onlineRoomCode,
        resolvedOnlineUserId,
        myPlayerIndex >= 0 ? myPlayerIndex : 0
      ).catch(() => {});
    }
  }, [isOnlineMode, gameState.isGameOver, onlineRoomCode, resolvedOnlineUserId, myPlayerIndex]);

  // =========================================================================
  // 3-MINUTE MATCH TIMER (ALL MODES) & TIMEOUT TIE-BREAKER
  // =========================================================================
  const [initialMatchMs] = useState<number>(() => {
    if (initialGameState?.gameMode === 'multiplayer' && initialGameState.matchStartedAt) {
      return computeRemainingMsFromStart(
        initialGameState.matchStartedAt,
        Date.now(),
        (initialGameState.matchDurationSeconds ?? 180) * 1000
      );
    }
    return initialGameState?.matchTimeRemainingMs ?? MATCH_DURATION_MS;
  });
  const matchClock = useMatchClockStore(initialMatchMs);
  // The exact time: the clock store only holds the whole seconds that are shown
  const matchRemainingRef = useRef<number>(initialMatchMs);
  const hasTriggeredMatchTimeoutRef = useRef<boolean>(Boolean(initialGameState?.isGameOver));
  const lastMatchTickSecRef = useRef<number | null>(null);
  const matchLastTickAtRef = useRef<number>(Date.now());
  const gameStateRef = useRef<GameState>(gameState);
  gameStateRef.current = gameState;

  const resetMatchCountdown = useCallback((nextRemainingMs: number = MATCH_DURATION_MS) => {
    hasTriggeredMatchTimeoutRef.current = false;
    lastMatchTickSecRef.current = null;
    matchRemainingRef.current = nextRemainingMs;
    matchLastTickAtRef.current = Date.now();
    matchClock.set(nextRemainingMs);
    audioService.resetGameplayBgmIntensity();
  }, []);

  // Pause match timer cleanly when dealing, game over, tutorial, or local Pause/Settings/Rulebook/Leave modals are open
  const isMatchTimerPaused =
    isTutorial ||
    gameState.isGameOver ||
    isDealing ||
    (!isOnlineMode &&
      (isSettingsOpen ||
        isHowToPlayOpen ||
        isLeaveModalOpen ||
        isModesModalOpen ||
        isLobbyModalOpen));

  // Ensure online rooms always carry an aligned matchStartedAt anchor after initial deal
  useEffect(() => {
    if (!isOnlineMode || isDealing || gameState.isGameOver || gameState.matchStartedAt) return;
    const hostId =
      gameState.seriesState?.hostPlayerId ||
      (multiplayerService.getMyPlayer()?.isHost ? myPlayer.id : gameState.players[0]?.id);
    if (hostId === myPlayer.id) {
      const anchoredState: GameState = {
        ...gameState,
        matchStartedAt: Date.now(),
        matchTimeRemainingMs: MATCH_DURATION_MS,
      };
      commitGameState(anchoredState, 'Match timer started');
    }
  }, [
    isOnlineMode,
    isDealing,
    gameState,
    myPlayer.id,
    commitGameState,
  ]);

  // 250ms match clock ticker (wall-clock anchored in Online Rooms, pause-aware delta in Local Modes)
  useEffect(() => {
    if (gameState.isGameOver || isDealing) {
      return;
    }

    matchLastTickAtRef.current = Date.now();

    const interval = setInterval(() => {
      const latestState = gameStateRef.current;
      if (latestState.isGameOver) return;

      let nextMs: number;
      if (latestState.gameMode === 'multiplayer') {
        const durationMs = (latestState.matchDurationSeconds ?? 180) * 1000;
        nextMs = computeRemainingMsFromStart(latestState.matchStartedAt, Date.now(), durationMs);
      } else {
        if (isMatchTimerPaused) {
          matchLastTickAtRef.current = Date.now();
          return;
        }
        const now = Date.now();
        const delta = Math.max(0, Math.min(1000, now - matchLastTickAtRef.current));
        matchLastTickAtRef.current = now;
        nextMs = Math.max(0, matchRemainingRef.current - delta);
      }

      matchRemainingRef.current = nextMs;
      matchClock.set(nextMs);

      const sec = Math.ceil(nextMs / 1000);
      if (sec <= 10 && sec > 0 && sec !== lastMatchTickSecRef.current) {
        lastMatchTickSecRef.current = sec;
        soundService.playCardSnap();
      }

      if (nextMs <= 0 && !hasTriggeredMatchTimeoutRef.current) {
        if (latestState.gameMode === 'multiplayer') {
          const durationMs = (latestState.matchDurationSeconds ?? 180) * 1000;
          const startedAt = latestState.matchStartedAt ?? Date.now();
          const hostId =
            latestState.seriesState?.hostPlayerId ||
            (multiplayerService.getMyPlayer()?.isHost ? myPlayer.id : latestState.players[0]?.id);
          const overtimeMs = Date.now() - (startedAt + durationMs);
          // Host resolves immediately at 00:00; guests have a 1.5s fallback in case host dropped
          if (myPlayer.id !== hostId && overtimeMs < 1500) {
            return;
          }
        }

        hasTriggeredMatchTimeoutRef.current = true;
        const timedOutState = resolveMatchTimeout(latestState);
        soundService.playWinChime();
        hapticsService.victory();
        commitGameState(timedOutState, "Time's up! Match ended by 3-minute timer");
      }
    }, 250);

    return () => clearInterval(interval);
  }, [gameState.isGameOver, isDealing, isMatchTimerPaused, myPlayer.id, commitGameState]);

  // =========================================================================
  // 15-SECOND TURN TIMER & AFK AUTO-PLAY LOGIC
  // =========================================================================
  const [turnTimeRemaining, setTurnTimeRemaining] = useState<number>(TURN_DURATION);
  const turnTimerIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const hasExecutedTimeoutRef = useRef<boolean>(false);
  /** The seconds shown are still those of the player before: they must not end this turn. */
  const isTurnTimeOldRef = useRef<boolean>(false);
  const defenseOpenedRef = useRef<{ eventId: string; startedAt: number } | null>(null);
  const defenseCarryoverSecondsRef = useRef<number | null>(null);

  // Track when each Shield/Mirror reaction window opens so reaction time counts inside the 15s turn clock
  useEffect(() => {
    const defense = gameState.pendingDefense;
    if (!defense) {
      defenseOpenedRef.current = null;
      return;
    }
    const eventId = defense.defenseEventId || `${defense.targetIndex}:${defense.expiresAt}`;
    if (defenseOpenedRef.current?.eventId !== eventId) {
      defenseOpenedRef.current = { eventId, startedAt: Date.now() };
    }
  }, [gameState.pendingDefense]);

  // Conditions that pause the turn countdown (pendingDefense stays unpaused so Shield/Mirror time counts in 15s window)
  const isTimerPaused =
    isTutorial ||
    gameState.isGameOver ||
    isDealing ||
    isColorPickerOpen ||
    gameState.pendingColorChoice ||
    gameState.privacyMask.isActive ||
    isLeaveModalOpen ||
    isModesModalOpen ||
    isLobbyModalOpen ||
    (!isOnlineMode && (isSettingsOpen || isHowToPlayOpen)) ||
    isReconnecting;

  // Reset turn timer to 15s (or remaining seconds after Shield defense) whenever turn changes
  useEffect(() => {
    hasExecutedTimeoutRef.current = false;
    const carryover = defenseCarryoverSecondsRef.current;
    defenseCarryoverSecondsRef.current = null;
    const seconds = carryover ?? TURN_DURATION;
    isTurnTimeOldRef.current = seconds > 0;
    setTurnTimeRemaining(seconds);
  }, [gameState.currentTurnIndex, gameState.turnCount, gameState.gameMode, isDealing]);

  // Turn Countdown Interval (ticks every 1s when unpaused)
  useEffect(() => {
    if (isTimerPaused) {
      if (turnTimerIntervalRef.current) {
        clearInterval(turnTimerIntervalRef.current);
        turnTimerIntervalRef.current = null;
      }
      return;
    }

    turnTimerIntervalRef.current = setInterval(() => {
      setTurnTimeRemaining((prev) => {
        if (prev <= 1) {
          return 0;
        }

        const next = prev - 1;

        // Audio & Tactile cue: Ticking pulse on last 3 seconds (3, 2, 1) when local human turn
        if (isHumanTurn && (next === 3 || next === 2 || next === 1)) {
          soundService.playCardSnap();
          hapticsService.cardSnap();
        }

        return next;
      });
    }, 1000);

    return () => {
      if (turnTimerIntervalRef.current) {
        clearInterval(turnTimerIntervalRef.current);
        turnTimerIntervalRef.current = null;
      }
    };
  }, [isTimerPaused, isHumanTurn]);

  // AFK Timeout Fallback Action (1v1 2-Missed-Turn Forfeit, 3-4P/2v2 AI Bot Takeover, or Offline AFK Auto-Play)
  const handleTimeoutFallback = useCallback(() => {
    if (gameState.isGameOver || isDealing || gameState.privacyMask.isActive || gameState.pendingDefense) return;

    const timedOutPlayer = gameState.players[gameState.currentTurnIndex];
    if (!timedOutPlayer) return;

    if (isOnlineMode) {
      const result = handleOnlineTurnTimeout(gameState, timedOutPlayer.id);
      if (result.outcome === 'noop') return;

      if (result.outcome === 'forfeit_win') {
        soundService.playWinChime();
        hapticsService.victory();
      } else {
        soundService.playCardSnap();
        hapticsService.cardSnap();
      }

      commitGameState(result.nextState, result.actionDescription, { isBotOrTimeoutAction: true });
      return;
    }

    // Offline modes (Solo vs Bot / Pass & Play): Auto-Play or Auto-Draw & Pass
    const { nextState, actionDescription, cardPlayed } = executeSafeBotFallbackTurn(
      gameState,
      timedOutPlayer.id
    );
    if (cardPlayed) {
      soundService.playCardSnap();
      hapticsService.cardSnap();
      triggerCardActionSfx(cardPlayed.value, isWildCard(cardPlayed), nextState.isGameOver);
    } else {
      soundService.playCardDraw();
      hapticsService.cardSnap();
    }
    commitGameState(nextState, actionDescription, { isBotOrTimeoutAction: true });
  }, [
    gameState,
    isDealing,
    isOnlineMode,
    resolvedOnlineUserId,
    commitGameState,
    triggerCardActionSfx,
    showQuickBanner,
  ]);

  // Human slow-turn impatient/watchful reaction near end of 15s turn clock
  useEffect(() => {
    if (
      !isHumanTurn ||
      isDealing ||
      gameState.isGameOver ||
      turnTimeRemaining !== 4 ||
      slowTurnEmoteCheckedTurnRef.current === gameState.turnCount
    ) {
      return;
    }
    slowTurnEmoteCheckedTurnRef.current = gameState.turnCount;
    const aiOpponent = gameState.players.find(
      (p) => p.id !== myPlayer.id && (p.isBot || p.isBotControlled)
    );
    scheduleBotEmoteReaction(aiOpponent, 'human_slow_turn');
  }, [
    isHumanTurn,
    isDealing,
    gameState.isGameOver,
    gameState.turnCount,
    gameState.players,
    turnTimeRemaining,
    myPlayer.id,
    scheduleBotEmoteReaction,
  ]);

  // Watch for Turn Timeout trigger at 0s (immediate for local turn; 850ms grace for remote online turns)
  useEffect(() => {
    if (turnTimeRemaining !== 0) isTurnTimeOldRef.current = false;
    if (
      isTurnTimeOldRef.current ||
      turnTimeRemaining !== 0 ||
      hasExecutedTimeoutRef.current ||
      isTimerPaused ||
      Boolean(gameState.pendingDefense)
    ) {
      return;
    }

    const activeTurnPlayer = gameState.players[gameState.currentTurnIndex];
    const isRemoteOnlineTurn =
      isOnlineMode && Boolean(activeTurnPlayer && activeTurnPlayer.id !== resolvedOnlineUserId);

    if (isRemoteOnlineTurn) {
      const rank = getStandInRank(gameState, resolvedOnlineUserId, hostId, activeTurnPlayer.id);
      if (rank < 0) return;
      return startWhenConfirmed(() => {
        if (!hasExecutedTimeoutRef.current && !isTimerPaused) {
          hasExecutedTimeoutRef.current = true;
          handleTimeoutFallback();
        }
      }, 850 + rank * STAND_IN_STEP_MS);
    }

    hasExecutedTimeoutRef.current = true;
    handleTimeoutFallback();
  }, [
    turnTimeRemaining,
    isTimerPaused,
    gameState,
    isOnlineMode,
    hostId,
    resolvedOnlineUserId,
    handleTimeoutFallback,
  ]);

  // The turn clock stands still while a wild card waits for its color. If that player is gone, the others go on.
  useEffect(() => {
    if (!isOnlineMode || !gameState.pendingColorChoice || gameState.isGameOver || isDealing || isReconnecting) return;
    const chooser = gameState.players[gameState.currentTurnIndex];
    const rank = getStandInRank(gameState, resolvedOnlineUserId, hostId, chooser?.id);
    // The driver below plays for somebody who is known to be away
    if (!chooser || chooser.isBotControlled || (rank < 0 && chooser.id !== resolvedOnlineUserId)) return;
    return startWhenConfirmed(
      handleTimeoutFallback,
      TURN_DURATION * 1000 + (rank < 0 ? 0 : 850 + rank * STAND_IN_STEP_MS)
    );
  }, [gameState, isOnlineMode, isDealing, isReconnecting, hostId, resolvedOnlineUserId, handleTimeoutFallback]);

  // Browser testing hooks for turn timer and AFK verification
  useEffect(() => {
    if (typeof window !== 'undefined') {
      (window as any).__setTurnTimer = (secs: number) => setTurnTimeRemaining(secs);
      (window as any).__getTurnTimer = () => turnTimeRemaining;
      (window as any).__triggerTurnTimeout = () => handleTimeoutFallback();
    }
  }, [turnTimeRemaining, handleTimeoutFallback]);

  // Clean up completed flying card and execute its arrival callback
  const handleFlyingCardComplete = useCallback((id: string) => {
    setFlyingCards((prev) => {
      const card = prev.find((c) => c.id === id);
      if (card?.onArrival) {
        card.onArrival();
      }
      return prev.filter((c) => c.id !== id);
    });
  }, []);

  // Launch a flying card animation from Center Table Draw Pile to target clock position
  const triggerFlyingCard = useCallback(
    (target: 'player' | 'opponent' | string, onArrival?: () => void) => {
      const id = `fly_${Date.now()}_${Math.random()}`;
      const screenW = windowWidth || SCREEN_WIDTH;
      const screenH = windowHeight || SCREEN_HEIGHT;
      const startX = screenW * 0.5 - 65; // Draw pile in center table arena
      const startY = screenH * 0.44;

      let targetX = screenW * 0.5;
      let targetY = screenH - 65;
      let targetScale = 1.0;

      if (target === 'player' || target === myPlayer.id) {
        // 6 O'Clock (Bottom Center): User hand
        targetX = screenW * 0.5;
        targetY = screenH - 65;
        targetScale = 1.0;
      } else if ((isFourPlayer || isThreePlayer) && (target === opponentLeft?.id || target === 'left')) {
        // 9 O'Clock (Left Edge): Opponent 1
        targetX = 65;
        targetY = screenH * 0.44;
        targetScale = 0.65;
      } else if ((isFourPlayer || isThreePlayer) && (target === opponentRight?.id || target === 'right')) {
        // 3 O'Clock (Right Edge): Opponent 3
        targetX = screenW - 65;
        targetY = screenH * 0.44;
        targetScale = 0.65;
      } else {
        // 12 O'Clock (Top Center): Opponent 2 or 2P opponent
        targetX = screenW * 0.5;
        targetY = 65;
        targetScale = 0.65;
      }

      setFlyingCards((prev) => [
        ...prev,
        {
          id,
          startX,
          startY,
          targetX,
          targetY,
          duration: 320,
          targetScale,
          onArrival,
        },
      ]);
    },
    [isFourPlayer, isThreePlayer, myPlayer.id, opponentLeft?.id, opponentRight?.id, windowWidth, windowHeight]
  );

  // Ends the deal once: when the animation is over, or after a time limit if it was interrupted
  const finishDealing = useCallback((finishedDealId: number) => {
    if (finishedDealId !== dealIdRef.current) return;
    if (dealFailsafeRef.current) clearTimeout(dealFailsafeRef.current);
    dealFailsafeRef.current = null;
    setIsDealing(false);
  }, []);

  useEffect(
    () => () => {
      if (dealFailsafeRef.current) clearTimeout(dealFailsafeRef.current);
    },
    []
  );

  // Card dealing at game start: DealingLayer shows it, this only starts it
  const runDealingAnimation = useCallback(
    (initialPlayers: { id: string }[]) => {
      const nextDealId = ++dealIdRef.current;
      deal.clock.value = 0;
      setIsDealing(true);
      setDealId(nextDealId);
      setPendingPenaltyCount({});

      if (dealFailsafeRef.current) clearTimeout(dealFailsafeRef.current);
      dealFailsafeRef.current = setTimeout(
        () => finishDealing(nextDealId),
        TABLE_WAIT_LIMIT_MS + DEAL_LEAD_MS + getDealDurationMs(initialPlayers.length) + DEAL_FAILSAFE_EXTRA_MS
      );
    },
    [deal, finishDealing]
  );

  // Trigger dealing animation on initial match mount (Tutorial shows scripted starting hand immediately)
  useEffect(() => {
    if (isTutorial) {
      setIsDealing(false);
      return;
    }
    runDealingAnimation(initialGameState?.players || getPresetPlayers(initialPresetKey));
  }, [isTutorial, initialPresetKey, initialGameState, runDealingAnimation]);

  // Restart match with current or new preset
  const handleStartGame = useCallback((presetKey: SetupPreset) => {
    clearPostMatchPacingTimers();
    setCurrentPresetKey(presetKey);
    const preset = PRESETS[presetKey];
    const players = getPresetPlayers(presetKey);
    const newState = createGame(players, preset.mode, { allowStacking: true });
    lastTopDiscardIdRef.current =
      newState.discardPile[newState.discardPile.length - 1]?.id ?? null;
    lastPendingColorChoiceRef.current = Boolean(newState.pendingColorChoice);
    setGameState(newState);
    setSelectedWildCard(null);
    setIsColorPickerOpen(false);
    setPendingPairPlay(null);
    setPendingWildPair(null);
    setOnlineRoomCode(null);
    setLocalOnlinePlayerId(null);
    setActiveIsQuickMatch(false);
    setIsBotProcessing(false);
    setIsHumanDrawing(false);
    hapticsService.cardSnap();
    soundService.playCardDraw();
    if (rivalTimerRef.current) {
      clearInterval(rivalTimerRef.current);
      rivalTimerRef.current = null;
    }
    if (seriesNextTimerRef.current) {
      clearInterval(seriesNextTimerRef.current);
      seriesNextTimerRef.current = null;
    }
    lastHandledRivalCallRef.current = null;
    resetMatchTrackingIds(null);
    resetMatchCountdown(MATCH_DURATION_MS);
    setSeriesNextCountdown(null);
    setRivalCountdown(null);
    botEmoteCountRef.current = {};
    botLastEmojiRef.current = {};
    runDealingAnimation(players);
  }, [clearPostMatchPacingTimers, runDealingAnimation, resetMatchTrackingIds, resetMatchCountdown]);

  // Handle post-game "Play Again" action
  const handlePlayAgain = async () => {
    hapticsService.cardSnap();
    if (!isTutorial && gameState.isGameOver) {
      await adService.showPendingPostMatchInterstitialIfDue().catch(() => {});
    }
    if (activeIsQuickMatch && (isOnlineMode || !QUICK_MATCH_BOT_FILL)) {
      // The others may be gone already, so this looks for a new table
      await waitAtMost(multiplayerService.leaveRoom(), LEAVE_ROOM_WAIT_MS);
      setIsSearchingAgain(true);
      setIsLobbyModalOpen(true);
      return;
    }
    clearPostMatchPacingTimers();
    soundService.playCardDraw();
    if (rivalTimerRef.current) {
      clearInterval(rivalTimerRef.current);
      rivalTimerRef.current = null;
    }
    if (seriesNextTimerRef.current) {
      clearInterval(seriesNextTimerRef.current);
      seriesNextTimerRef.current = null;
    }
    lastHandledRivalCallRef.current = null;
    resetMatchTrackingIds(null);
    setSeriesNextCountdown(null);
    setRivalCountdown(null);
    setSelectedWildCard(null);
    setIsColorPickerOpen(false);
    setPendingPairPlay(null);
    setPendingWildPair(null);
    setIsBotProcessing(false);
    setIsHumanDrawing(false);

    if (isOnlineMode) {
      resetMatchTrackingIds(onlineRoomCode);
      resetMatchCountdown(MATCH_DURATION_MS);
      const playerConfigs = gameState.players.map((p) => ({
        id: p.id,
        name: p.name,
        isBot: false,
      }));
      const freshState = stampOnlineMatchTimer(
        createGame(playerConfigs, 'multiplayer', { allowStacking: true })
      );
      lastTopDiscardIdRef.current =
        freshState.discardPile[freshState.discardPile.length - 1]?.id ?? null;
      lastPendingColorChoiceRef.current = Boolean(freshState.pendingColorChoice);
      setGameState(freshState);
      try {
        await multiplayerService.broadcastGameState(freshState, 'Restarted Match');
      } catch (err) {
        console.warn('Failed to broadcast fresh match state:', err);
      }
      runDealingAnimation(playerConfigs);
    } else if (activeIsQuickMatch) {
      botEmoteCountRef.current = {};
      botLastEmojiRef.current = {};
      const isRecoveryRematch = await adService.shouldTriggerRecoveryBotMatch().catch(() => false);
      const cached = playerProfile || playerProfileService.getCachedProfile();
      const humanPlayer = gameState.players.find((p) => !p.isBot) || myPlayer;
      const rematchPlayers = [
        {
          id: humanPlayer.id,
          name: cached?.nickname || humanPlayer.name || 'Player',
          isBot: false,
          avatarId: cached?.avatarId || humanPlayer.avatarId || 'fox',
        },
        ...pickQuickMatchBots(QUICK_MATCH_PLAYERS - 1, {
          excludeIds: gameState.players.map((p) => p.id),
          excludeNames: [cached?.nickname || humanPlayer.name],
        }).map((bot) => toQuickMatchSeat(bot, isRecoveryRematch)),
      ];
      const freshState = createGame(rematchPlayers, 'vs_bot', { allowStacking: true });
      if (isRecoveryRematch) {
        freshState.isRecoveryMatch = true;
      }
      lastTopDiscardIdRef.current =
        freshState.discardPile[freshState.discardPile.length - 1]?.id ?? null;
      lastPendingColorChoiceRef.current = Boolean(freshState.pendingColorChoice);
      setGameState(freshState);
      setOnlineRoomCode('BOT_MATCH');
      setLocalOnlinePlayerId(humanPlayer.id);
      setActiveIsQuickMatch(true);
      resetMatchTrackingIds('BOT_MATCH');
      resetMatchCountdown(MATCH_DURATION_MS);
      runDealingAnimation(rematchPlayers);
    } else {
      handleStartGame(currentPresetKey);
    }
  };

  // Host advances Private Room 5-Match Series into Match X + 1 (or restarts fresh 5-match series)
  const handleAdvanceNextSeriesMatch = useCallback(
    async (resetSeries: boolean = false) => {
      if (!isPrivateSeriesRoom || !gameState.seriesState) return;
      if (
        !isGameOverOverlayReadyRef.current ||
        getRemainingScorecardHoldMs(roomScorecardOpenedAtRef.current, Date.now()) > 0
      ) {
        return;
      }
      if (resetSeries) {
        // Show the series-end interstitial to the host before launching a new 5-match series rematch
        await adService.showPendingPostMatchInterstitialIfDue().catch(() => {});
      }
      clearPostMatchPacingTimers();
      if (seriesNextTimerRef.current) {
        clearInterval(seriesNextTimerRef.current);
        seriesNextTimerRef.current = null;
      }
      setSeriesNextCountdown(null);
      if (rivalTimerRef.current) {
        clearInterval(rivalTimerRef.current);
        rivalTimerRef.current = null;
      }
      setRivalCountdown(null);
      setSelectedWildCard(null);
      setIsColorPickerOpen(false);
      setPendingPairPlay(null);
      setPendingWildPair(null);
      setIsBotProcessing(false);
      setIsHumanDrawing(false);

      const nextMatchState = createNextSeriesMatchState(gameState, resetSeries);
      lastTopDiscardIdRef.current =
        nextMatchState.discardPile[nextMatchState.discardPile.length - 1]?.id ?? null;
      lastPendingColorChoiceRef.current = Boolean(nextMatchState.pendingColorChoice);
      resetMatchCountdown(MATCH_DURATION_MS);
      setGameState(nextMatchState);

      try {
        await multiplayerService.broadcastSeriesNextMatch(nextMatchState, resetSeries);
      } catch (err) {
        console.warn('Failed to broadcast series next match:', err);
      }

      if (!nextMatchState.seriesState?.seriesEndedEarly) {
        hapticsService.cardSnap();
        soundService.playCardDraw();
        runDealingAnimation(nextMatchState.players);
      }
    },
    [
      isPrivateSeriesRoom,
      gameState,
      clearPostMatchPacingTimers,
      runDealingAnimation,
      resetMatchCountdown,
    ]
  );

  // Between-round countdown timer (12s) in Private Room Series; starts only after 3s card reveal completes
  useEffect(() => {
    const series = gameState.seriesState;
    const isBetweenRounds =
      isPrivateSeriesRoom &&
      !isReconnecting &&
      gameState.isGameOver &&
      isGameOverOverlayReady &&
      Boolean(series) &&
      !series?.seriesEndedEarly &&
      (series?.currentMatchNumber ?? 0) < (series?.totalMatches ?? 5);

    if (!isBetweenRounds || !series) {
      if (seriesNextTimerRef.current) {
        clearInterval(seriesNextTimerRef.current);
        seriesNextTimerRef.current = null;
      }
      setSeriesNextCountdown(null);
      return;
    }

    setSeriesNextCountdown(12);
    seriesNextTimerRef.current = setInterval(() => {
      setSeriesNextCountdown((prev) => {
        if (prev === null) return null;
        if (prev <= 1) {
          if (seriesNextTimerRef.current) {
            clearInterval(seriesNextTimerRef.current);
            seriesNextTimerRef.current = null;
          }
          // If the host is gone, the next phone in line starts the match
          const rank = getStandInRank(gameStateRef.current, myPlayer.id, series.hostPlayerId);
          const isHost = series.hostPlayerId === myPlayer.id;
          seriesBackupTimerRef.current = setTimeout(
            () => {
              handleAdvanceNextSeriesMatch(false);
            },
            isHost ? 0 : SERIES_BACKUP_STEP_MS * Math.max(1, rank)
          );
          return null;
        }
        return prev - 1;
      });
    }, 1000);

    return () => {
      if (seriesNextTimerRef.current) {
        clearInterval(seriesNextTimerRef.current);
        seriesNextTimerRef.current = null;
      }
      if (seriesBackupTimerRef.current) clearTimeout(seriesBackupTimerRef.current);
    };
  }, [
    isPrivateSeriesRoom,
    isReconnecting,
    gameState.isGameOver,
    isGameOverOverlayReady,
    gameState.seriesState?.currentMatchNumber,
    gameState.seriesState?.totalMatches,
    gameState.seriesState?.seriesEndedEarly,
    gameState.seriesState?.hostPlayerId,
    myPlayer.id,
    handleAdvanceNextSeriesMatch,
  ]);

  // Handle post-game or header "Quit Room" action
  const handleQuitGame = useCallback(async () => {
    hapticsService.cardSnap();
    if (
      resolveMatchAdContext({
        gameMode: gameStateRef.current.gameMode,
        isQuickMatch: activeIsQuickMatchRef.current,
        isTutorial,
        isGameOver: isGameOverRef.current,
        seriesState: gameStateRef.current.seriesState,
      }).canShowPendingInterstitialOnExit
    ) {
      await adService.showPendingPostMatchInterstitialIfDue().catch(() => {});
    }
    clearPostMatchPacingTimers();
    if (disconnectCountdownRef.current) {
      clearInterval(disconnectCountdownRef.current);
      disconnectCountdownRef.current = null;
    }
    if (seriesNextTimerRef.current) {
      clearInterval(seriesNextTimerRef.current);
      seriesNextTimerRef.current = null;
    }
    setSeriesNextCountdown(null);
    errorToastService.hide();
    await clearActiveMatchSession();
    if (rivalTimerRef.current) {
      clearInterval(rivalTimerRef.current);
      rivalTimerRef.current = null;
    }
    if (seriesNextTimerRef.current) {
      clearInterval(seriesNextTimerRef.current);
      seriesNextTimerRef.current = null;
    }
    lastHandledRivalCallRef.current = null;
    resetMatchTrackingIds(null);
    setSeriesNextCountdown(null);
    setRivalCountdown(null);
    setSelectedWildCard(null);
    setIsColorPickerOpen(false);
    setPendingPairPlay(null);
    setPendingWildPair(null);
    setIsBotProcessing(false);
    setIsHumanDrawing(false);

    if (isOnlineMode) {
      try {
        await waitAtMost(multiplayerService.leaveRoom(), LEAVE_ROOM_WAIT_MS);
      } catch (err) {
        console.warn('Error leaving room on quit:', err);
      }
      setOnlineRoomCode(null);
      setLocalOnlinePlayerId(null);
    }
    await handleExitToHome();
  }, [isOnlineMode, isTutorial, clearPostMatchPacingTimers, handleExitToHome]);

  const stopDisconnectionCountdown = useCallback(() => {
    if (disconnectCountdownRef.current) {
      clearInterval(disconnectCountdownRef.current);
      disconnectCountdownRef.current = null;
    }
    if (seriesNextTimerRef.current) {
      clearInterval(seriesNextTimerRef.current);
      seriesNextTimerRef.current = null;
    }
    setSeriesNextCountdown(null);
    errorToastService.hide();
  }, []);

  const startDisconnectionCountdown = useCallback(() => {
    if (disconnectCountdownRef.current) {
      clearInterval(disconnectCountdownRef.current);
    }
    let remaining = 15;
    errorToastService.show({
      message: `Connection lost! Attempting to reconnect... (${remaining}s)`,
      type: 'warning',
    });

    disconnectCountdownRef.current = setInterval(() => {
      remaining -= 1;
      if (remaining > 0) {
        errorToastService.show({
          message: `Connection lost! Attempting to reconnect... (${remaining}s)`,
          type: 'warning',
        });
      } else {
        if (disconnectCountdownRef.current) {
          clearInterval(disconnectCountdownRef.current);
          disconnectCountdownRef.current = null;
        }
        errorToastService.show({
          message: 'Match disconnected. Return to Main Menu',
          type: 'error',
          action: {
            label: 'Return to Menu',
            onPress: () => {
              errorToastService.hide();
              handleQuitGame();
            },
          },
        });
      }
    }, 1000);
  }, [handleQuitGame]);

  // Online Multiplayer real-time state synchronization listener
  useEffect(() => {
    if (!isOnlineMode) return;

    const applyRemoteMatchReset = (nextState: GameState) => {
      clearPostMatchPacingTimers();
      lastTopDiscardIdRef.current =
        nextState.discardPile[nextState.discardPile.length - 1]?.id ?? null;
      lastPendingColorChoiceRef.current = Boolean(nextState.pendingColorChoice);
      resetMatchTrackingIds(onlineRoomCode);
      resetMatchCountdown(
        nextState.matchStartedAt
          ? computeRemainingMsFromStart(
              nextState.matchStartedAt,
              Date.now(),
              (nextState.matchDurationSeconds ?? 180) * 1000
            )
          : MATCH_DURATION_MS
      );
      setGameState(nextState);
      setIsReconnecting(false);
      setSelectedWildCard(null);
      setIsColorPickerOpen(false);
      setPendingPairPlay(null);
      setPendingWildPair(null);
      setRivalCountdown(null);
      runDealingAnimation(nextState.players);
    };

    const applyRemoteSeriesNextMatch = (nextState: GameState, isNewSeries: boolean) => {
      stopDisconnectionCountdown();
      clearPostMatchPacingTimers();
      if (isNewSeries) {
        // Display the series-end interstitial to non-host players on new series rematch too
        void adService.showPendingPostMatchInterstitialIfDue().catch(() => {});
      }
      if (seriesNextTimerRef.current) {
        clearInterval(seriesNextTimerRef.current);
        seriesNextTimerRef.current = null;
      }
      setSeriesNextCountdown(null);
      setSelectedWildCard(null);
      setIsColorPickerOpen(false);
      setPendingPairPlay(null);
      setPendingWildPair(null);
      setRivalCountdown(null);
      lastTopDiscardIdRef.current =
        nextState.discardPile[nextState.discardPile.length - 1]?.id ?? null;
      lastPendingColorChoiceRef.current = Boolean(nextState.pendingColorChoice);
      resetMatchCountdown(
        nextState.matchStartedAt
          ? computeRemainingMsFromStart(
              nextState.matchStartedAt,
              Date.now(),
              (nextState.matchDurationSeconds ?? 180) * 1000
            )
          : MATCH_DURATION_MS
      );
      setGameState(nextState);
      setIsReconnecting(false);
      if (!nextState.seriesState?.seriesEndedEarly) {
        soundService.playCardDraw();
        hapticsService.cardSnap();
        runDealingAnimation(nextState.players);
      }
    };

    multiplayerService.setCallbacks({
      onGameStateUpdate: (remoteState, senderId) => {
        stopDisconnectionCountdown();
        if (senderId !== resolvedOnlineUserId) {
          const wasGameOver = isGameOverRef.current;
          const prevTopId = lastTopDiscardIdRef.current;
          const prevPendingColor = lastPendingColorChoiceRef.current;
          const normalizedRemote =
            remoteState.isGameOver && remoteState.seriesState?.isPrivateSeries
              ? recordSeriesRoundResult(remoteState)
              : remoteState;

          // Never let a remote NEXT_ROUND / PLAY_AGAIN state skip the 3s reveal or 5.5s scorecard hold
          if (wasGameOver && !normalizedRemote.isGameOver) {
            const waitMs = getDeferredTransitionWaitMs({
              isGameOver: wasGameOver,
              isOverlayReady: isGameOverOverlayReadyRef.current,
              gameOverDetectedAtMs: gameOverDetectedAtRef.current,
              scorecardOpenedAtMs: roomScorecardOpenedAtRef.current,
              isOnlineRoom: isOnlineMode && !activeIsQuickMatchRef.current,
              nowMs: Date.now(),
            });
            if (waitMs > 0) {
              deferredRemoteNextStateRef.current = {
                kind: 'game_update',
                nextState: normalizedRemote,
              };
              if (deferredRemoteApplyTimerRef.current) {
                clearTimeout(deferredRemoteApplyTimerRef.current);
              }
              deferredRemoteApplyTimerRef.current = setTimeout(() => {
                deferredRemoteApplyTimerRef.current = null;
                const pending = deferredRemoteNextStateRef.current;
                deferredRemoteNextStateRef.current = null;
                if (pending && pending.kind === 'game_update') {
                  applyRemoteMatchReset(pending.nextState);
                }
              }, waitMs);
              return;
            }
          }

          const topCard = normalizedRemote.discardPile[normalizedRemote.discardPile.length - 1];
          const remoteTopId = topCard?.id ?? null;
          const isNewCardPlayed = !wasGameOver && Boolean(remoteTopId && remoteTopId !== prevTopId);
          const didFinishColorChoice =
            !wasGameOver &&
            prevPendingColor &&
            !normalizedRemote.pendingColorChoice &&
            remoteTopId === prevTopId;

          lastTopDiscardIdRef.current = remoteTopId;
          lastPendingColorChoiceRef.current = Boolean(normalizedRemote.pendingColorChoice);
          if (normalizedRemote.matchStartedAt) {
            const syncedRem = computeRemainingMsFromStart(
              normalizedRemote.matchStartedAt,
              Date.now(),
              (normalizedRemote.matchDurationSeconds ?? 180) * 1000
            );
            matchRemainingRef.current = syncedRem;
            matchClock.set(syncedRem);
          }
          setGameState(normalizedRemote);
          setIsReconnecting(false);

          if (normalizedRemote.isGameOver) {
            hasTriggeredMatchTimeoutRef.current = true;
            if (normalizedRemote.endedByTimeout) {
              matchRemainingRef.current = 0;
              matchClock.set(0);
            }
            if (!wasGameOver) {
              soundService.playWinChime();
              hapticsService.victory();
            }
          } else if (wasGameOver) {
            applyRemoteMatchReset(normalizedRemote);
          } else if (isNewCardPlayed && topCard) {
            soundService.playCardSnap();
            hapticsService.cardSnap();
            const isReactiveDefenseSpend = Boolean(
              normalizedRemote.lastDefenseBanner &&
                normalizedRemote.lastDefenseBanner.id !== lastHandledDefenseBannerIdRef.current &&
                (topCard.value === 'shield' || topCard.value === 'mirror')
            );
            if (!isReactiveDefenseSpend) {
              triggerCardActionSfx(
                topCard.value,
                !normalizedRemote.pendingColorChoice && isWildCard(topCard)
              );
            }
          } else if (didFinishColorChoice) {
            audioService.playColorChangeSfx();
          } else if (normalizedRemote.hasDrawnThisTurn) {
            soundService.playCardDraw();
          }
        }
      },
      onReconnecting: (_attempt) => {
        setIsReconnecting(true);
        startDisconnectionCountdown();
      },
      onReconnected: () => {
        stopDisconnectionCountdown();
        setIsReconnecting(false);
        if (resolvedOnlineUserId) {
          setGameState((prev) => reclaimHumanControl(prev, resolvedOnlineUserId));
          multiplayerService.broadcastReclaimControl(resolvedOnlineUserId).catch(() => {});
        }
      },
      onPeerDisconnected: (peerId) => {
        setGameState((prev) => {
          if (prev.isGameOver || isTwoPlayerOnlineMatch(prev)) {
            return prev;
          }
          const target = prev.players.find((p) => p.id === peerId);
          if (!target || target.isBotControlled) return prev;
          return activateBotTakeover(prev, peerId);
        });
      },
      onPeerReconnected: (peerId) => {
        setGameState((prev) => reclaimHumanControl(prev, peerId));
      },
      onControlReclaimed: (peerId) => {
        setGameState((prev) => reclaimHumanControl(prev, peerId));
      },
      onStateSnapshotRequested: (requesterId) => {
        if (isOnlineMode && (multiplayerService.getMyPlayer()?.isHost || myPlayer.id !== requesterId)) {
          multiplayerService.broadcastStateSnapshot(gameState, requesterId);
        }
      },
      onStateSnapshotReceived: (syncedState) => {
        stopDisconnectionCountdown();
        const recoveredState =
          !syncedState.isGameOver && resolvedOnlineUserId
            ? reclaimHumanControl(syncedState, resolvedOnlineUserId)
            : syncedState;
        if (recoveredState.lastRivalCalledBy && recoveredState.lastRivalCallTimestamp) {
          lastHandledRivalCallRef.current = {
            playerId: recoveredState.lastRivalCalledBy,
            timestamp: recoveredState.lastRivalCallTimestamp,
          };
        }
        lastTopDiscardIdRef.current =
          recoveredState.discardPile[recoveredState.discardPile.length - 1]?.id ?? null;
        lastPendingColorChoiceRef.current = Boolean(recoveredState.pendingColorChoice);
        lastHandledDefenseBannerIdRef.current = recoveredState.lastDefenseBanner?.id ?? null;
        if (recoveredState.isGameOver) {
          hasTriggeredMatchTimeoutRef.current = true;
          if (recoveredState.endedByTimeout) {
            matchRemainingRef.current = 0;
            matchClock.set(0);
          }
        } else {
          clearPostMatchPacingTimers();
          if (recoveredState.matchStartedAt) {
            resetMatchCountdown(
              computeRemainingMsFromStart(
                recoveredState.matchStartedAt,
                Date.now(),
                (recoveredState.matchDurationSeconds ?? 180) * 1000
              )
            );
            if (resolvedOnlineUserId) {
              multiplayerService.broadcastReclaimControl(resolvedOnlineUserId).catch(() => {});
            }
          }
        }
        setGameState(recoveredState);
        setIsReconnecting(false);
      },
      onTauntReceived: (taunt) => {
        enqueueTaunt(taunt);
        soundService.playCardSnap();
        hapticsService.cardSelection();
      },
      onRivalCalled: (event) => {
        playOpponentRivalCue(event.playerId, event.playerName, event.timestamp);
      },
      onSeriesNextMatch: (nextState, isNewSeries) => {
        const waitMs = getDeferredTransitionWaitMs({
          isGameOver: isGameOverRef.current,
          isOverlayReady: isGameOverOverlayReadyRef.current,
          gameOverDetectedAtMs: gameOverDetectedAtRef.current,
          scorecardOpenedAtMs: roomScorecardOpenedAtRef.current,
          isOnlineRoom: isOnlineMode && !activeIsQuickMatchRef.current,
          nowMs: Date.now(),
        });
        if (waitMs > 0) {
          deferredRemoteNextStateRef.current = {
            kind: 'series_next',
            nextState,
            isNewSeries,
          };
          if (deferredRemoteApplyTimerRef.current) {
            clearTimeout(deferredRemoteApplyTimerRef.current);
          }
          deferredRemoteApplyTimerRef.current = setTimeout(() => {
            deferredRemoteApplyTimerRef.current = null;
            const pending = deferredRemoteNextStateRef.current;
            deferredRemoteNextStateRef.current = null;
            if (pending && pending.kind === 'series_next') {
              applyRemoteSeriesNextMatch(pending.nextState, Boolean(pending.isNewSeries));
            }
          }, waitMs);
          return;
        }
        applyRemoteSeriesNextMatch(nextState, isNewSeries);
      },
      onPlayerLeft: (departedId, name) => {
        setDepartedRoomPlayerIds((prev) => (prev.includes(departedId) ? prev : [...prev, departedId]));
        if (isPrivateSeriesRoom) {
          setGameState((prev) => applySeriesPlayerDeparture(prev, departedId));
        } else if (!isGameOverRef.current) {
          // A bot plays on for them
          setGameState((prev) => activateBotTakeover(prev, departedId));
          errorToastService.showWarning(`${name} has left the match.`);
        }
      },
      onError: (errMsg) => {
        errorToastService.showError(errMsg);
      },
    });
  }, [
    isOnlineMode,
    isPrivateSeriesRoom,
    resolvedOnlineUserId,
    runDealingAnimation,
    gameState,
    myPlayer.id,
    playOpponentRivalCue,
    showQuickBanner,
    enqueueTaunt,
    startDisconnectionCountdown,
    stopDisconnectionCountdown,
    clearPostMatchPacingTimers,
    onlineRoomCode,
    resetMatchCountdown,
    resetMatchTrackingIds,
  ]);

  // A closed match screen gets no more messages of the room
  useEffect(() => () => multiplayerService.clearMatchCallbacks(), []);

  // A bot plays for us after a missed turn: any touch gives the seat back
  const isMySeatPlayedByBot =
    isOnlineMode && Boolean(myPlayer.isBotControlled) && !gameState.isGameOver && !isDealing;
  const takeSeatBack = () => {
    if (isMySeatPlayedByBot && resolvedOnlineUserId) {
      setGameState((prev) => reclaimHumanControl(prev, resolvedOnlineUserId));
      multiplayerService.broadcastReclaimControl(resolvedOnlineUserId).catch(() => {});
    }
  };

  // AppState online reconnection listener (global audio lifecycle is managed in App.tsx)
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextAppState) => {
      if (nextAppState === 'active') {
        if (isOnlineMode) {
          // Other phones have played on: nothing happens here until their table has come
          setIsReconnecting(multiplayerService.resume());
        }
      }
    });

    return () => {
      subscription.remove();
    };
  }, [isOnlineMode]);


  // 3-second RIVAL! alert countdown when human player has 1 card without declaring (paused during Tutorial)
  useEffect(() => {
    if (isTutorial) {
      if (rivalTimerRef.current) {
        clearInterval(rivalTimerRef.current);
        rivalTimerRef.current = null;
      }
      setRivalCountdown(null);
      return;
    }

    if (
      isHumanTurn &&
      myPlayer.hand.length === 1 &&
      !myPlayer.hasDeclaredRival &&
      rivalCountdown === null
    ) {
      setRivalCountdown(3);
      rivalTimerRef.current = setInterval(() => {
        setRivalCountdown((prev) => {
          if (prev === null || prev <= 1) {
            if (rivalTimerRef.current) clearInterval(rivalTimerRef.current);
            return null;
          }
          return prev - 1;
        });
      }, 1000);
    } else if (myPlayer.hand.length !== 1 || myPlayer.hasDeclaredRival) {
      if (rivalTimerRef.current) {
        clearInterval(rivalTimerRef.current);
        rivalTimerRef.current = null;
      }
      setRivalCountdown(null);
    }

    return () => {
      if (rivalTimerRef.current) {
        clearInterval(rivalTimerRef.current);
      }
    };
  }, [myPlayer.hand.length, myPlayer.hasDeclaredRival, isHumanTurn, rivalCountdown]);

  // Trigger Shield / Mirror sound effects & action banner strictly once per defense event
  useEffect(() => {
    const banner = gameState.lastDefenseBanner;
    if (!banner || banner.id === lastHandledDefenseBannerIdRef.current) return;
    lastHandledDefenseBannerIdRef.current = banner.id;

    if (banner.type === 'shield') {
      audioService.playShieldBlockSfx();
      hapticsService.validPlay();
    } else {
      audioService.playMirrorReflectSfx();
      hapticsService.rivalCallout();
    }

    if (isTutorial) {
      setTutorialDefenseNotice(getTutorialDefenseOutcomeExplanation(banner.type));
      return;
    }

    showQuickBanner(
      banner.type === 'shield' ? 'SHIELD' : 'MIRROR',
      getDefenseBannerDurationMs(false)
    );
  }, [gameState.lastDefenseBanner, isTutorial, showQuickBanner]);

  // Hold tutorial Shield / Mirror explanation open for 12s (or until "Next" is tapped)
  useEffect(() => {
    if (!isTutorial || !tutorialDefenseNotice) return;
    const autoDismissTimer = setTimeout(() => {
      setTutorialDefenseNotice(null);
    }, getDefenseBannerDurationMs(true));
    return () => clearTimeout(autoDismissTimer);
  }, [isTutorial, tutorialDefenseNotice]);

  // 3-Second Reactive Shield & Mirror Defense Timer / Bot Decision Driver
  useEffect(() => {
    const defense = gameState.pendingDefense;
    if (!defense || gameState.isGameOver || isDealing || (isOnlineMode && isReconnecting)) return;

    const defenseTarget = gameState.players[defense.targetIndex];
    const defenseAttacker = gameState.players[defense.attackerIndex];
    if (!defenseTarget) return;

    // Offline Bot Defense OR Online AI Takeover Defense: resolve cleanly after a natural 650ms reaction beat
    // The phones stand in line for the bots of an online table and the seats of those who left
    const rank = isOnlineMode ? getStandInRank(gameState, resolvedOnlineUserId, hostId, defenseTarget.id) : -1;
    const isOnlineTakeoverTarget =
      rank >= 0 && !isTwoPlayerOnlineMatch(gameState) && Boolean(defenseTarget.isBotControlled);

    if ((!isOnlineMode && defenseTarget.isBot) || isOnlineTakeoverTarget) {
      return startWhenConfirmed(() => {
        try {
          // Somebody who left the match takes the hit: only a real bot decides about a Shield
          const nextState = isTutorial || !defenseTarget.isBot
            ? resolveDefenseTakeHit(gameState, defenseTarget.id)
            : resolveBotPendingDefense(gameState);
          commitGameState(nextState, `${defenseTarget.name} reacted to ${defense.attackType}`, {
            isBotOrTimeoutAction: true,
          });
        } catch (err) {
          console.error('Error during bot defense reaction:', err);
        }
      }, (settings.fastBots ? 750 : 1300) + Math.max(0, rank) * STAND_IN_STEP_MS);
    }

    const isLocalTarget = !isOnlineMode || defenseTarget.id === myPlayer.id;
    if (isLocalTarget) {
      if (isTutorial) return;
      const remainingMs = Math.max(50, defense.expiresAt - Date.now());
      const expiryTimer = setTimeout(() => {
        try {
          const nextState = resolveDefenseTakeHit(gameState, defenseTarget.id);
          commitGameState(nextState, `${defenseTarget.name} took hit`);
        } catch (err) {
          console.error('Error expiring defense window:', err);
        }
      }, remainingMs);
      return () => clearTimeout(expiryTimer);
    }

    // Online remote target fallback: if target client disconnects mid-3s, attacker resolves after +1500ms grace.
    // The attacker may be gone too, or be a bot of a phone that is gone: then the next one in line does it.
    if (rank >= 0) {
      const isMyAttack = defenseAttacker?.id === myPlayer.id;
      const place = isMyAttack ? 0 : defenseAttacker?.isBotControlled ? rank : rank + 1;
      const graceDelayMs = Math.max(1500, defense.expiresAt - Date.now() + 1500) + place * STAND_IN_STEP_MS;
      return startWhenConfirmed(() => {
        try {
          const nextState = resolveDefenseTakeHit(gameState, defenseTarget.id);
          commitGameState(nextState, `${defenseTarget.name} defense timed out`);
        } catch (err) {
          console.error('Error in remote defense fallback:', err);
        }
      }, graceDelayMs);
    }
  }, [
    gameState,
    isOnlineMode,
    isReconnecting,
    hostId,
    resolvedOnlineUserId,
    isDealing,
    myPlayer.id,
    settings.fastBots,
  ]);

  const handleDefenseUseShield = () => {
    if (!gameState.pendingDefense) return;
    try {
      defenseCarryoverSecondsRef.current = computePostDefenseTurnDurationSeconds(
        defenseOpenedRef.current?.startedAt ?? null,
        Date.now(),
        TURN_DURATION
      );
      const nextState = resolveDefenseWithShield(gameState, myPlayer.id);
      commitGameState(nextState, `${myPlayer.name} blocked with Shield`);
    } catch (err: any) {
      defenseCarryoverSecondsRef.current = null;
      hapticsService.invalidMove();
      soundService.playError();
      Alert.alert('Defense Error', err?.message || 'Unable to use Shield');
    }
  };

  const handleDefenseUseMirror = () => {
    if (!gameState.pendingDefense) return;
    try {
      const nextState = resolveDefenseWithMirror(gameState, myPlayer.id);
      commitGameState(nextState, `${myPlayer.name} reflected with Mirror`);
    } catch (err: any) {
      hapticsService.invalidMove();
      soundService.playError();
      Alert.alert('Defense Error', err?.message || 'Unable to use Mirror');
    }
  };

  const handleDefenseTakeHit = () => {
    if (!gameState.pendingDefense) return;
    try {
      const nextState = resolveDefenseTakeHit(gameState, myPlayer.id);
      soundService.playPenalty();
      commitGameState(nextState, `${myPlayer.name} took hit`);
    } catch (err: any) {
      console.error('Error taking hit:', err);
    }
  };

  // Online 3-4P / 2v2 bots and absent players: the host plays them, or the next phone in line if the host is silent
  useEffect(() => {
    if (
      !isOnlineMode ||
      gameState.isGameOver ||
      isDealing ||
      isBotProcessing ||
      isReconnecting ||
      Boolean(gameState.pendingDefense)
    ) {
      return;
    }

    const delayMs = getStandInTurnDelayMs(gameState, resolvedOnlineUserId, hostId, getQuickMatchBotThinkingDelayMs());
    if (delayMs < 0) return;

    return startWhenConfirmed(() => {
      setIsBotProcessing(true);
      try {
        const { nextState, actionDescription, cardPlayed } = currentPlayer.isBot
          ? playOnlineBotTurn(gameState)
          : executeSafeBotFallbackTurn(gameState, currentPlayer.id);
        const preservedPlayers = nextState.players.map((p) =>
          p.id === currentPlayer.id && !p.isBot
            ? { ...p, isBotControlled: true, isDisconnected: true }
            : p
        );
        const finalState = { ...nextState, players: preservedPlayers };
        if (finalState.isGameOver) {
          soundService.playWinChime();
        } else {
          soundService.playCardSnap();
        }
        if (cardPlayed) {
          triggerCardActionSfx(cardPlayed.value, isWildCard(cardPlayed), nextState.isGameOver);
        }
        commitGameState(finalState, actionDescription, { isBotOrTimeoutAction: true });
      } catch (err) {
        console.warn('Error during online AI takeover turn:', err);
      } finally {
        setIsBotProcessing(false);
      }
    }, delayMs);
  }, [
    isOnlineMode,
    isReconnecting,
    hostId,
    gameState,
    isDealing,
    isBotProcessing,
    currentPlayer,
    resolvedOnlineUserId,
    commitGameState,
    triggerCardActionSfx,
  ]);

  // Automated Bot Turn Handling with organic, casual pacing (and scripted step execution in Tutorial)
  useEffect(() => {
    if (
      isOnlineMode ||
      !currentPlayer.isBot ||
      gameState.isGameOver ||
      gameState.privacyMask.isActive ||
      Boolean(gameState.pendingDefense) ||
      Boolean(tutorialDefenseNotice) ||
      isDealing ||
      isBotProcessing
    ) {
      return;
    }

    if (isTutorial) {
      const tutorialBotTimer = setTimeout(() => {
        setIsBotProcessing(true);
        try {
          const nextState = executeTutorialBotStep(gameState);
          if (nextState !== gameState) {
            soundService.playCardSnap();
            const playedTop = nextState.discardPile[nextState.discardPile.length - 1];
            if (playedTop) {
              triggerCardActionSfx(playedTop.value, playedTop.color === 'wild');
            }
            commitGameState(nextState, `${currentPlayer.name} responded in tutorial`, {
              isBotOrTimeoutAction: true,
            });
          }
        } catch (err) {
          console.warn('Tutorial bot step error:', err);
        } finally {
          setIsBotProcessing(false);
        }
      }, 1450);
      return () => clearTimeout(tutorialBotTimer);
    }

    // Step 2: If bot has already drawn this turn, pause to deliberate before playing or passing
    const isSoftBot = currentPlayer.botDifficulty === 'soft';
    const isSoftEndgame = isSoftBot && (currentPlayer.hand.length <= 2 || myPlayer.hand.length <= 2);

    if (gameState.hasDrawnThisTurn) {
      const postDrawDelay = settings.fastBots ? 750 : 1400;
      const postDrawTimer = setTimeout(() => {
        setIsBotProcessing(true);
        try {
          const drawnCard = gameState.drawnCard;
          const softAvoidPlay =
            isSoftBot &&
            (currentPlayer.hand.length <= 1 ||
              (isSoftEndgame &&
                drawnCard &&
                ['wild_draw4', 'rival_swap', 'draw2', 'mute'].includes(drawnCard.value)));
          if (drawnCard && isValidMove(drawnCard, topDiscardCard, gameState.activeColor) && !softAvoidPlay) {
            const pair = hasIdenticalPair(currentPlayer.hand, drawnCard);
            const playAsPair = Boolean(pair) && !(isSoftBot && currentPlayer.hand.length <= 2);
            const chosenColor = isWildCard(drawnCard)
              ? getDominantColor(currentPlayer.hand.filter((c) => c.id !== drawnCard.id && (!pair || c.id !== pair.id)))
              : undefined;
            let stateToPlay = gameState;
            const remainingAfter = currentPlayer.hand.length - (playAsPair ? 2 : 1);
            if (remainingAfter === 1 && Math.random() < (isSoftBot ? 0.45 : 0.75)) {
              stateToPlay = declareRival(stateToPlay, currentPlayer.id);
            }
            let nextState: GameState;
            if (playAsPair && pair) {
              nextState = playPairCards(stateToPlay, currentPlayer.id, drawnCard.id, pair.id, { chosenColor });
            } else {
              nextState = playCard(stateToPlay, currentPlayer.id, drawnCard.id, { chosenColor });
            }
            soundService.playCardSnap();
            triggerCardActionSfx(drawnCard.value, Boolean(chosenColor));
            commitGameState(nextState, `${currentPlayer.name} played ${drawnCard.value}`);
          } else {
            const nextState = playerPassTurn(gameState, currentPlayer.id);
            soundService.playCardSnap();
            commitGameState(nextState, `${currentPlayer.name} passed turn`);
          }
        } catch (err) {
          console.error('Error during bot post-draw:', err);
        } finally {
          setIsBotProcessing(false);
        }
      }, postDrawDelay);

      return () => clearTimeout(postDrawTimer);
    }

    // Step 1: Initial "thinking" delay (relaxed human-like pacing so every bot play is easy to follow)
    const thinkingDelay = activeIsQuickMatch
      ? getQuickMatchBotThinkingDelayMs(settings.fastBots)
      : settings.fastBots
      ? 1050
      : 2400;
    const thinkingTimer = setTimeout(() => {
      setIsBotProcessing(true);
      try {
        let stateForBot = gameState;
        // 1. Opportunistic Catch: Catch any opponent who has 1 card without declaring RIVAL!
        // Soft recovery bots avoid catching at the finish line so the human isn't penalized right before winning.
        if (!isSoftEndgame) {
          for (const opponent of stateForBot.players) {
            if (opponent.id !== currentPlayer.id && opponent.hand.length === 1 && !opponent.hasDeclaredRival) {
              stateForBot = catchRival(stateForBot, currentPlayer.id, opponent.id);
              break;
            }
          }
        }

        // 2. Active Draw Penalty Stack Defense (+2 / +4 Stacking):
        if ((stateForBot.pendingDrawCount || 0) > 0) {
          const stackableCards = currentPlayer.hand.filter((c) =>
            isValidMove(c, topDiscardCard, stateForBot.activeColor, stateForBot.pendingDrawCount)
          );

          // Normal bots & mid-game soft bots stack competitively; in endgame soft bots concede the stack.
          const shouldStack = !isSoftEndgame && stackableCards.length > 0 && Math.random() < 0.88;

          if (shouldStack) {
            const cardToStack = stackableCards[0];
            const identicalPair = hasIdenticalPair(currentPlayer.hand, cardToStack);
            const playAsPair = Boolean(identicalPair);
            const pairCard = identicalPair;

            const remainingAfterPlay = currentPlayer.hand.length - (playAsPair ? 2 : 1);
            if (remainingAfterPlay === 1 && Math.random() < 0.75) {
              stateForBot = declareRival(stateForBot, currentPlayer.id);
            }

            const chosenColor = isWildCard(cardToStack)
              ? getDominantColor(currentPlayer.hand.filter((c) => c.id !== cardToStack.id && (!pairCard || c.id !== pairCard.id)))
              : undefined;

            let nextState: GameState;
            if (playAsPair && pairCard) {
              nextState = playPairCards(stateForBot, currentPlayer.id, cardToStack.id, pairCard.id, { chosenColor });
            } else {
              nextState = playCard(stateForBot, currentPlayer.id, cardToStack.id, { chosenColor });
            }

            // If next player cannot stack, deliver detonated penalty cards
            const targetIndex = nextState.currentTurnIndex;
            const victim = nextState.players[targetIndex];
            if (nextState.pendingDrawCount === 0 && victim) {
              const addedPenalty = playAsPair ? (cardToStack.value === 'draw2' ? 4 : 8) : (cardToStack.value === 'draw2' ? 2 : 4);
              const totalDrawn = (stateForBot.pendingDrawCount || 0) + addedPenalty;
              setPendingPenaltyCount((prev) => ({ ...prev, [victim.id]: totalDrawn }));
              for (let i = 0; i < totalDrawn; i++) {
                setTimeout(() => {
                  triggerFlyingCard(victim.id, () => {
                    soundService.playCardSnap();
                    setPendingPenaltyCount((prev) => ({
                      ...prev,
                      [victim.id]: Math.max(0, (prev[victim.id] || 1) - 1),
                    }));
                  });
                }, i * 110);
              }
            }

            soundService.playCardSnap();
            soundService.playRivalCallout();
            triggerCardActionSfx(cardToStack.value, Boolean(chosenColor));

            const logMsg = playAsPair && pairCard
              ? `${currentPlayer.name} stacked pair of ${cardToStack.value}!`
              : `${currentPlayer.name} stacked ${cardToStack.value}!`;
            commitGameState(nextState, logMsg);
            setIsBotProcessing(false);
            return;
          } else {
            // Bot cannot stack or voluntarily accepts penalty
            const count = stateForBot.pendingDrawCount || 1;
            setPendingPenaltyCount((prev) => ({ ...prev, [currentPlayer.id]: count }));
            for (let i = 0; i < count; i++) {
              setTimeout(() => {
                triggerFlyingCard(currentPlayer.id, () => {
                  soundService.playCardSnap();
                  setPendingPenaltyCount((prev) => ({
                    ...prev,
                    [currentPlayer.id]: Math.max(0, (prev[currentPlayer.id] || 1) - 1),
                  }));
                });
              }, i * 110);
            }

            setTimeout(() => {
              try {
                const nextState = resolvePendingDraw(stateForBot, currentPlayer.id);
                soundService.playPenalty();
                commitGameState(nextState, `${currentPlayer.name} took +${count} cards from stack`);
              } catch (err) {
                console.error('Error during bot resolve draw:', err);
              } finally {
                setIsBotProcessing(false);
              }
            }, Math.min(count * 110 + 60, 600));
            return;
          }
        }

        const playableCards = currentPlayer.hand.filter((c) =>
          isValidMove(c, topDiscardCard, stateForBot.activeColor, stateForBot.pendingDrawCount || 0)
        );
        const cardsInPool =
          stateForBot.deck.length + Math.max(0, stateForBot.discardPile.length - 1);
        const softMustDrawToAvoidWinning =
          isSoftBot && currentPlayer.hand.length <= 1 && cardsInPool > 0;

        if (playableCards.length > 0 && !softMustDrawToAvoidWinning) {
          const chosenCard = isSoftEndgame
            ? pickSoftBotCard(playableCards)
            : pickBestBotCard(playableCards, stateForBot, currentPlayer);
          const identicalPair = hasIdenticalPair(currentPlayer.hand, chosenCard);
          // Soft bots never pair-play when holding <= 2 cards so they don't accidentally win on a pair
          const playAsPair = Boolean(identicalPair) && !(isSoftBot && currentPlayer.hand.length <= 2);
          const pairCard = playAsPair ? identicalPair : undefined;

          // Pre-declare RIVAL if playing will leave bot with 1 card (soft bots forget more often in endgame)
          const remainingAfterPlay = currentPlayer.hand.length - (playAsPair ? 2 : 1);
          if (remainingAfterPlay === 1) {
            const botRemembers = Math.random() < (isSoftBot ? 0.45 : 0.75);
            if (botRemembers) {
              stateForBot = declareRival(stateForBot, currentPlayer.id);
            }
          }

          const chosenColor = isWildCard(chosenCard)
            ? getDominantColor(currentPlayer.hand.filter((c) => c.id !== chosenCard.id && (!pairCard || c.id !== pairCard.id)))
            : undefined;

          // If action card causes draw on victim (+2, +4)
          const targetIndex = calculateNextPlayerIndex(
            stateForBot.currentTurnIndex,
            stateForBot.direction,
            stateForBot.players.length,
            1
          );
          const victim = stateForBot.players[targetIndex];
          const isDrawAction = chosenCard.value === 'draw2' || chosenCard.value === 'wild_draw4';
          const canVictimStack = victim && victim.hand.some((c) => c.value === chosenCard.value);
          const canVictimDefend =
            victim &&
            hasReactiveDefense(
              victim.hand,
              chosenCard.value === 'draw2' ? 'draw2' : 'wild_draw4',
              0
            );

          // Deliver flying cards immediately ONLY if victim cannot stack and cannot Shield/Mirror
          if (isDrawAction && victim && !canVictimStack && !canVictimDefend) {
            let penaltyCards = 0;
            if (chosenCard.value === 'draw2') {
              penaltyCards = playAsPair ? 4 : 2;
            } else if (chosenCard.value === 'wild_draw4') {
              penaltyCards = playAsPair ? 8 : 4;
            }

            if (penaltyCards > 0) {
              setPendingPenaltyCount((prev) => ({ ...prev, [victim.id]: penaltyCards }));
              for (let i = 0; i < penaltyCards; i++) {
                setTimeout(() => {
                  triggerFlyingCard(victim.id, () => {
                    soundService.playCardSnap();
                    setPendingPenaltyCount((prev) => ({
                      ...prev,
                      [victim.id]: Math.max(0, (prev[victim.id] || 1) - 1),
                    }));
                  });
                }, i * 110);
              }
            }
          }

          let nextState: GameState;
          if (playAsPair && pairCard) {
            nextState = playPairCards(stateForBot, currentPlayer.id, chosenCard.id, pairCard.id, { chosenColor });
          } else {
            nextState = playCard(stateForBot, currentPlayer.id, chosenCard.id, { chosenColor });
          }

          if (nextState.isGameOver) {
            soundService.playWinChime();
          } else {
            soundService.playCardSnap();
          }
          triggerCardActionSfx(chosenCard.value, Boolean(chosenColor), nextState.isGameOver);
          const logMsg = playAsPair && pairCard
            ? `${currentPlayer.name} played pair of ${chosenCard.color} ${chosenCard.value}`
            : `${currentPlayer.name} played ${chosenCard.color} ${chosenCard.value}`;
          commitGameState(nextState, logMsg);
          setIsBotProcessing(false);
        } else {
          // No playable cards: Bot draws from deck!
          // Flying card animates to bot hand, card is committed only upon arrival
          triggerFlyingCard(currentPlayer.id, () => {
            try {
              const nextState = playerDrawCard(stateForBot, currentPlayer.id);
              soundService.playCardSnap();
              commitGameState(nextState, `${currentPlayer.name} drew a card`);
            } catch (err) {
              console.error('Error during bot draw:', err);
            } finally {
              setIsBotProcessing(false);
            }
          });
        }
      } catch (err) {
        console.error('Error during bot move:', err);
        setIsBotProcessing(false);
      }
    }, thinkingDelay);

    return () => clearTimeout(thinkingTimer);
  }, [
    isOnlineMode,
    currentPlayer,
    gameState,
    topDiscardCard,
    isDealing,
    isBotProcessing,
    triggerFlyingCard,
    settings.fastBots,
    activeIsQuickMatch,
  ]);

  // Execute Single Card Play
  const executeSinglePlay = (card: Card) => {
    if (!isHumanTurn) return;

    if (needsColorChoice(card, myPlayer.hand.length)) {
      hapticsService.cardSnap();
      setSelectedWildCard(card);
      setIsColorPickerOpen(true);
      return;
    }

    // Play standard card, or a wild card that wins the match
    try {
      if (card.value === 'draw2') {
        const targetIndex = calculateNextPlayerIndex(
          gameState.currentTurnIndex,
          gameState.direction,
          gameState.players.length,
          1
        );
        const victim = gameState.players[targetIndex];
        const isEscalation = (gameState.pendingDrawCount || 0) > 0;
        const totalPenalty = (gameState.pendingDrawCount || 0) + 2;
        const canVictimStack = victim && victim.hand.some((c) => c.value === 'draw2');
        const canVictimDefend = victim && hasReactiveDefense(victim.hand, 'draw2', 0);

        if (victim && !canVictimStack && !canVictimDefend) {
          setPendingPenaltyCount((prev) => ({ ...prev, [victim.id]: totalPenalty }));
          for (let i = 0; i < totalPenalty; i++) {
            setTimeout(() => {
              triggerFlyingCard(victim.id, () => {
                soundService.playCardSnap();
                setPendingPenaltyCount((prev) => ({
                  ...prev,
                  [victim.id]: Math.max(0, (prev[victim.id] || 1) - 1),
                }));
              });
            }, i * 110);
          }
        }
        if (isEscalation) {
          soundService.playRivalCallout();
          hapticsService.rivalCallout();
        }
      }

      const nextState = playCard(gameState, myPlayer.id, card.id);
      hapticsService.validPlay();

      // In 1v1 Pass & Play mode: If an action card keeps the turn with the player (e.g. Skip, Reverse, Draw 2, Mute),
      // keep their hand active and display a quick feedback banner.
      if (
        gameState.gameMode === 'pass_and_play' &&
        gameState.players.length === 2 &&
        nextState.currentTurnIndex === gameState.currentTurnIndex &&
        !nextState.isGameOver
      ) {
        showQuickBanner('SKIP', 1600);
      }

      if (nextState.isGameOver) {
        hapticsService.victory();
        soundService.playWinChime();
      } else if (card.value === 'draw2' || card.value === 'mute') {
        soundService.playPenalty();
      } else {
        soundService.playCardSnap();
      }
      triggerCardActionSfx(card.value, false, nextState.isGameOver);

      commitGameState(nextState, `${myPlayer.name} played ${card.color} ${card.value}`);
      setPendingPairPlay(null);
    } catch (err: any) {
      hapticsService.invalidMove();
      soundService.playError();
      Alert.alert('Move Error', err?.message || 'Unable to play card');
    }
  };

  // Execute Pair Play (2 Identical Cards Stacking)
  const executePairPlay = (card1: Card, card2: Card) => {
    if (!isHumanTurn) return;

    if (needsColorChoice(card1, myPlayer.hand.length, 2)) {
      hapticsService.cardSnap();
      setPendingWildPair({ card1, card2 });
      setIsColorPickerOpen(true);
      return;
    }

    try {
      if (card1.value === 'draw2') {
        const targetIndex = calculateNextPlayerIndex(
          gameState.currentTurnIndex,
          gameState.direction,
          gameState.players.length,
          1
        );
        const victim = gameState.players[targetIndex];
        const isEscalation = (gameState.pendingDrawCount || 0) > 0;
        const totalPenalty = (gameState.pendingDrawCount || 0) + 4;
        const canVictimStack = victim && victim.hand.some((c) => c.value === 'draw2');
        const canVictimDefend = victim && hasReactiveDefense(victim.hand, 'draw2', 0);

        if (victim && !canVictimStack && !canVictimDefend) {
          setPendingPenaltyCount((prev) => ({ ...prev, [victim.id]: totalPenalty }));
          for (let i = 0; i < totalPenalty; i++) {
            setTimeout(() => {
              triggerFlyingCard(victim.id, () => {
                soundService.playCardSnap();
                setPendingPenaltyCount((prev) => ({
                  ...prev,
                  [victim.id]: Math.max(0, (prev[victim.id] || 1) - 1),
                }));
              });
            }, i * 110);
          }
        }
        if (isEscalation) {
          soundService.playRivalCallout();
          hapticsService.rivalCallout();
        }
      }

      const nextState = playPairCards(gameState, myPlayer.id, card1.id, card2.id);
      hapticsService.validPlay();

      if (
        gameState.gameMode === 'pass_and_play' &&
        gameState.players.length === 2 &&
        nextState.currentTurnIndex === gameState.currentTurnIndex &&
        !nextState.isGameOver
      ) {
        showQuickBanner('SKIP', 1600);
      }

      if (nextState.isGameOver) {
        hapticsService.victory();
        soundService.playWinChime();
      } else if (card1.value === 'draw2' || card1.value === 'mute') {
        soundService.playPenalty();
      } else {
        soundService.playCardSnap();
      }
      triggerCardActionSfx(card1.value, false, nextState.isGameOver);

      commitGameState(nextState, `${myPlayer.name} played pair of ${card1.color} ${card1.value}`);
      setPendingPairPlay(null);
    } catch (err: any) {
      hapticsService.invalidMove();
      soundService.playError();
      Alert.alert('Pair Move Error', err?.message || 'Unable to play pair');
    }
  };

  // Card Play Handler (invoked via tap or drag-and-drop)
  const handleCardPress = (card: Card) => {
    if (!isHumanTurn) return;

    if (isTutorial && tutorialGuide) {
      if (tutorialDefenseNotice) {
        return;
      }
      if (tutorialGuide.targetControl !== 'card' || tutorialGuide.highlightedCardId !== card.id) {
        hapticsService.cardSelection();
        return;
      }
      setPendingPairPlay(null);
      executeSinglePlay(card);
      return;
    }

    if (!isValidMove(card, topDiscardCard, gameState.activeColor, gameState.pendingDrawCount || 0)) {
      hapticsService.invalidMove();
      soundService.playError();
      setInvalidCardShake((prev) => ({
        cardId: card.id,
        nonce: (prev?.nonce ?? 0) + 1,
      }));
      return;
    }

    const pair = hasIdenticalPair(myPlayer.hand, card);
    if (pair) {
      if (pendingPairPlay && (pendingPairPlay.card1.id === card.id || pendingPairPlay.card2.id === card.id)) {
        // Tapping currently selected pair card again confirms pair play
        executePairPlay(pendingPairPlay.card1, pendingPairPlay.card2);
        return;
      }
      hapticsService.cardSelection();
      soundService.playCardSnap();
      setPendingPairPlay({ card1: card, card2: pair });
      return;
    }

    setPendingPairPlay(null);
    executeSinglePlay(card);
  };

  const handleCardPressRef = useRef(handleCardPress);
  handleCardPressRef.current = handleCardPress;
  // Visual only: where a dragged card was let go, so its flight to the pile starts there
  const dragReleaseRef = useRef<DragRelease | null>(null);
  const stableOnPlayCard = useCallback((card: Card, release?: { x: number; y: number }) => {
    dragReleaseRef.current = release ? { cardId: card.id, ...release, at: Date.now() } : null;
    handleCardPressRef.current(card);
  }, []);

  // Color Selection for Wild Cards
  const handleSelectWildColor = (color: StandardColor) => {
    if (!isHumanTurn) {
      setIsColorPickerOpen(false);
      return;
    }
    setIsColorPickerOpen(false);

    if (pendingWildPair) {
      const pair = pendingWildPair;
      setPendingWildPair(null);
      setPendingPairPlay(null);
      try {
        if (pair.card1.value === 'wild_draw4') {
          const targetIndex = calculateNextPlayerIndex(
          gameState.currentTurnIndex,
          gameState.direction,
          gameState.players.length,
          1
        );
          const victim = gameState.players[targetIndex];
          if (victim) {
            setPendingPenaltyCount((prev) => ({ ...prev, [victim.id]: 8 }));
            for (let i = 0; i < 8; i++) {
              setTimeout(() => {
                triggerFlyingCard(victim.id, () => {
                  soundService.playCardSnap();
                  setPendingPenaltyCount((prev) => ({
                    ...prev,
                    [victim.id]: Math.max(0, (prev[victim.id] || 1) - 1),
                  }));
                });
              }, i * 110);
            }
          }
        }

        const nextState = playPairCards(gameState, myPlayer.id, pair.card1.id, pair.card2.id, {
          chosenColor: color,
        });
        hapticsService.validPlay();

        if (
          gameState.gameMode === 'pass_and_play' &&
          gameState.players.length === 2 &&
          nextState.currentTurnIndex === gameState.currentTurnIndex &&
          !nextState.isGameOver
        ) {
          showQuickBanner('SKIP', 1600);
        }

        if (nextState.isGameOver) {
          hapticsService.victory();
          soundService.playWinChime();
        } else if (pair.card1.value === 'wild_draw4' || pair.card1.value === 'mute') {
          soundService.playPenalty();
        } else {
          soundService.playCardSnap();
        }
        triggerCardActionSfx(pair.card1.value, true);

        commitGameState(nextState, `${myPlayer.name} played pair of ${pair.card1.value} (${color})`);
      } catch (err: any) {
        hapticsService.invalidMove();
        soundService.playError();
        Alert.alert('Move Error', err?.message || 'Unable to play wild pair');
      }
      return;
    }

    if (gameState.pendingColorChoice) {
      const nextState = chooseWildColor(gameState, myPlayer.id, color);
      hapticsService.validPlay();
      soundService.playCardSnap();
      audioService.playColorChangeSfx();

      if (
        gameState.gameMode === 'pass_and_play' &&
        gameState.players.length === 2 &&
        nextState.currentTurnIndex === gameState.currentTurnIndex &&
        !nextState.isGameOver
      ) {
        showQuickBanner('SKIP', 1600);
      }

      commitGameState(nextState, `${myPlayer.name} picked ${color}`);
      setSelectedWildCard(null);
      return;
    }

    if (selectedWildCard) {
      try {
        if (selectedWildCard.value === 'wild_draw4') {
          const targetIndex = calculateNextPlayerIndex(
          gameState.currentTurnIndex,
          gameState.direction,
          gameState.players.length,
          1
        );
          const victim = gameState.players[targetIndex];
          const isEscalation = (gameState.pendingDrawCount || 0) > 0;
          const totalPenalty = (gameState.pendingDrawCount || 0) + 4;
          const canVictimStack = victim && victim.hand.some((c) => c.value === 'wild_draw4');
          const canVictimDefend = victim && hasReactiveDefense(victim.hand, 'wild_draw4', 0);

          if (victim && !canVictimStack && !canVictimDefend) {
            setPendingPenaltyCount((prev) => ({ ...prev, [victim.id]: totalPenalty }));
            for (let i = 0; i < totalPenalty; i++) {
              setTimeout(() => {
                triggerFlyingCard(victim.id, () => {
                  soundService.playCardSnap();
                  setPendingPenaltyCount((prev) => ({
                    ...prev,
                    [victim.id]: Math.max(0, (prev[victim.id] || 1) - 1),
                  }));
                });
              }, i * 110);
            }
          }
          if (isEscalation) {
            soundService.playRivalCallout();
            hapticsService.rivalCallout();
          }
        }

        const nextState = playCard(gameState, myPlayer.id, selectedWildCard.id, {
          chosenColor: color,
        });
        hapticsService.validPlay();

        if (
          gameState.gameMode === 'pass_and_play' &&
          gameState.players.length === 2 &&
          nextState.currentTurnIndex === gameState.currentTurnIndex &&
          !nextState.isGameOver
        ) {
          showQuickBanner('SKIP', 1600);
        }

        if (nextState.isGameOver) {
          hapticsService.victory();
          soundService.playWinChime();
        } else if (selectedWildCard.value === 'wild_draw4' || selectedWildCard.value === 'mute') {
          soundService.playPenalty();
        } else {
          soundService.playCardSnap();
        }
        triggerCardActionSfx(selectedWildCard.value, true);

        commitGameState(nextState, `${myPlayer.name} played ${selectedWildCard.value} (${color})`);
      } catch (err: any) {
        hapticsService.invalidMove();
        soundService.playError();
        Alert.alert('Move Error', err?.message || 'Unable to play wild card');
      } finally {
        setSelectedWildCard(null);
      }
    }
  };

  // Take Active Draw Penalty Stack (Voluntary or Forced Draw)
  const handleTakePenaltyStack = () => {
    if (!isHumanTurn || isHumanDrawing || isDealing) return;
    const count = gameState.pendingDrawCount || 0;
    if (count <= 0) return;

    setPendingPairPlay(null);
    setPendingWildPair(null);
    setIsHumanDrawing(true);
    hapticsService.rivalCallout();

    setPendingPenaltyCount((prev) => ({ ...prev, [myPlayer.id]: count }));
    for (let i = 0; i < count; i++) {
      setTimeout(() => {
        triggerFlyingCard(myPlayer.id, () => {
          soundService.playCardSnap();
          setPendingPenaltyCount((prev) => ({
            ...prev,
            [myPlayer.id]: Math.max(0, (prev[myPlayer.id] || 1) - 1),
          }));
        });
      }, i * 110);
    }

    setTimeout(() => {
      try {
        const nextState = resolvePendingDraw(gameState, myPlayer.id);
        soundService.playPenalty();
        commitGameState(nextState, `${myPlayer.name} took +${count} cards from stack`);
      } catch (err: any) {
        Alert.alert('Draw Error', err?.message || 'Unable to draw stack penalty');
      } finally {
        setIsHumanDrawing(false);
      }
    }, Math.min(count * 110 + 60, 600));
  };

  // Draw Card from Deck: Spawn flying card and commit to state only upon landing
  const handleDrawCard = () => {
    if (!isHumanTurn || isHumanDrawing || isDealing) return;
    setPendingPairPlay(null);
    setPendingWildPair(null);

    // If facing active draw penalty stack (+2 or +4), voluntarily draw full stack
    if ((gameState.pendingDrawCount || 0) > 0) {
      handleTakePenaltyStack();
      return;
    }

    if (gameState.hasDrawnThisTurn) {
      hapticsService.invalidMove();
      soundService.playError();
      Alert.alert('Already Drawn', 'You have already drawn a card. Play a card or pass your turn.');
      return;
    }

    setIsHumanDrawing(true);
    hapticsService.cardSnap();
    triggerFlyingCard('player', () => {
      try {
        const nextState = playerDrawCard(gameState, myPlayer.id);
        soundService.playCardSnap();

        const drawnCard = nextState.drawnCard;
        const canPlayDrawn =
          drawnCard && isValidMove(drawnCard, topDiscardCard, nextState.activeColor);

        if (settings.autoPass && !canPlayDrawn) {
          // If autoPass is enabled and the drawn card cannot be played, auto-pass after brief delay
          commitGameState(nextState, `${myPlayer.name} drew a card`);
          setTimeout(() => {
            try {
              const passedState = playerPassTurn(nextState, myPlayer.id);
              soundService.playCardSnap();
              commitGameState(passedState, `${myPlayer.name} passed turn`);
            } catch {
              // ignore if state changed or game over
            }
          }, 450);
        } else {
          commitGameState(nextState, `${myPlayer.name} drew a card`);
        }
      } catch (err: any) {
        Alert.alert('Draw Error', err?.message || 'Unable to draw card');
      } finally {
        setIsHumanDrawing(false);
      }
    });
  };

  // Pass Turn
  const handlePassTurn = () => {
    if (!isHumanTurn) return;
    setPendingPairPlay(null);
    setPendingWildPair(null);

    try {
      const nextState = playerPassTurn(gameState, myPlayer.id);
      hapticsService.cardSnap();
      commitGameState(nextState, `${myPlayer.name} passed turn`);
    } catch (err: any) {
      hapticsService.invalidMove();
      soundService.playError();
      Alert.alert('Pass Error', err?.message || 'Cannot pass turn right now');
    }
  };

  const handleDrawCardRef = useRef(handleDrawCard);
  handleDrawCardRef.current = handleDrawCard;
  const stableOnDrawCard = useCallback(() => {
    handleDrawCardRef.current();
  }, []);

  const handlePassTurnRef = useRef(handlePassTurn);
  handlePassTurnRef.current = handlePassTurn;
  const stableOnPassTurn = useCallback(() => {
    handlePassTurnRef.current();
  }, []);

  // Execute Catch Rival penalty (+2 cards draw on careless player)
  const executeCatchPenalty = (accuserPlayerId: string, accusedPlayerId: string) => {
    if (catchTimerRef.current) {
      clearTimeout(catchTimerRef.current);
      catchTimerRef.current = null;
    }
    if (botCatchTimerRef.current) {
      clearTimeout(botCatchTimerRef.current);
      botCatchTimerRef.current = null;
    }
    setCatchPenaltyTarget(null);

    setGameState((current) => {
      const accused = current.players.find((p) => p.id === accusedPlayerId);
      const accuser = current.players.find((p) => p.id === accuserPlayerId);
      if (!accused || accused.hand.length !== 1 || accused.hasDeclaredRival) {
        return current;
      }

      const nextState = catchRival(current, accuserPlayerId, accusedPlayerId);
      hapticsService.rivalCatch();
      soundService.playPenalty();

      // Trigger visual flying penalty cards
      setPendingPenaltyCount((prev) => ({ ...prev, [accusedPlayerId]: 2 }));
      for (let i = 0; i < 2; i++) {
        setTimeout(() => {
          triggerFlyingCard(accusedPlayerId, () => {
            soundService.playCardSnap();
            setPendingPenaltyCount((prev) => ({
              ...prev,
              [accusedPlayerId]: Math.max(0, (prev[accusedPlayerId] || 1) - 1),
            }));
          });
        }, i * 120);
      }

      const accuserName = accuser ? accuser.name : 'Opponent';
      const accusedName = accused ? accused.name : 'Player';
      const toastMsg = `${accuserName} caught ${accusedName} (+2)`;
      showQuickBanner('+2', 1600);
      commitGameState(nextState, toastMsg);
      return nextState;
    });
  };

  // Declare RIVAL! (Strictly restricted to 2 cards left, also in the Tutorial)
  const handleDeclareRival = () => {
    if (!myPlayer || myPlayer.isBot) return;
    const isAllowed = isTutorial
      ? isTutorialRivalCallAllowed(
          myPlayer.hand.length,
          myPlayer.hasDeclaredRival,
          isHumanTurn,
          isDealing,
          gameState.isGameOver
        )
      : canPlayerCallRival(
          myPlayer.hand.length,
          myPlayer.hasDeclaredRival,
          isHumanTurn,
          isDealing,
          gameState.isGameOver
        );
    if (!isAllowed) {
      return;
    }
    const nextState = declareRival(gameState, myPlayer.id);
    localRivalCallsInMatchRef.current += 1;
    hapticsService.rivalCallout();
    soundService.playRivalCallout();
    audioService.playRivalShout();
    if (isOnlineMode) {
      multiplayerService.broadcastRivalCallout(myPlayer.id, myPlayer.name);
    }
    commitGameState(nextState, `${myPlayer.name} declared RIVAL!`);

    if (catchTimerRef.current) {
      clearTimeout(catchTimerRef.current);
      catchTimerRef.current = null;
    }
    if (botCatchTimerRef.current) {
      clearTimeout(botCatchTimerRef.current);
      botCatchTimerRef.current = null;
    }
    setCatchPenaltyTarget(null);

    if (rivalTimerRef.current) {
      clearInterval(rivalTimerRef.current);
      rivalTimerRef.current = null;
    }
    setRivalCountdown(null);
  };

  // Catch Opponent who forgot to declare RIVAL!
  const handleCatchRival = (accusedPlayer: Player) => {
    executeCatchPenalty(myPlayer.id, accusedPlayer.id);
  };

  // Opponents list (all players except local player)
  const opponents = gameState.players.filter((p) => p.id !== myPlayer.id);

  // Helper to render an opponent in horizontal layout (Top Center) or diagonal fan (Left / Right)
  const renderOpponentBox = (opp: Player, layout: 'top' | 'diagonal-left' | 'diagonal-right') => {
    const isOppTurn = gameState.players[gameState.currentTurnIndex].id === opp.id;
    const isCatchable = opp.hand.length === 1 && !opp.hasDeclaredRival;
    const oppSeat = gameState.players.findIndex((p) => p.id === opp.id);
    const oppVisibleCount = !isDealing && pendingPenaltyCount[opp.id]
      ? Math.max(0, opp.hand.length - pendingPenaltyCount[opp.id])
      : opp.hand.length;

    const isSide = layout === 'diagonal-left' || layout === 'diagonal-right';

    if (isSide) {
      const isLeft = layout === 'diagonal-left';
      return (
        <View
          key={opp.id}
          style={[
            styles.sideOpponentCard,
            isOppTurn && styles.opponentCardActive,
          ]}
        >
          {/* Side Opponent Header (Avatar, Name, Count Badge, Muted, Rival) */}
          <ThrowSeatPressable
            throwables={throwables}
            playerId={opp.id}
            isBlocked={isCatchable}
            style={styles.sideOpponentInfo}
          >
            <ThrowTargetAvatar
              throwables={throwables}
              playerId={opp.id}
              avatarId={opp.avatarId}
              size={32}
              place="side"
              style={{ marginBottom: 2 }}
            />
            <Text style={styles.sideOpponentName} numberOfLines={1}>
              {opp.name}
            </Text>
            {opp.isBotControlled && !opp.isBot && (
              <View style={styles.botTakeoverBadge}>
                <Text style={styles.botTakeoverText}>BOT</Text>
              </View>
            )}
            {isOppTurn && !gameState.isGameOver && !isDealing && (
              <TurnTimerBadge seconds={turnTimeRemaining} size="compact" />
            )}
            <View
              style={[
                styles.opponentCountBadge,
                oppVisibleCount === 1 && styles.opponentCountBadgeRival,
              ]}
            >
              <DealtCount
                deal={deal}
                isDealing={isDealing}
                seat={oppSeat}
                playerCount={gameState.players.length}
                count={oppVisibleCount}
                style={styles.opponentCountBadgeText}
              />
            </View>
            {opp.isMuted && (
              <View style={styles.mutedBadge}>
                <Ionicons name="volume-mute" size={11} color="#FFFFFF" />
              </View>
            )}
            {opp.hasDeclaredRival && (
              <View style={[styles.rivalDeclaredBadge, { flexDirection: 'row', alignItems: 'center', gap: 2 }]}>
                <StatIcon name="energy" size={10} framed={false} color="#B45309" />
                <Text style={styles.rivalDeclaredText}>RIVAL!</Text>
              </View>
            )}
          </ThrowSeatPressable>

          {/* Cards fanned along diagonal */}
          <View style={styles.sideOpponentFanContainer}>
            <OpponentFan
              deal={deal}
              playerId={opp.id}
              place={isLeft ? 'left' : 'right'}
              cardCount={oppVisibleCount}
              isActive={isOppTurn}
              isDealing={isDealing}
              seat={oppSeat}
              playerCount={gameState.players.length}
              cardBackImage={equippedCardBackImage}
              cardBackStyle={equippedCardBack?.previewStyle}
            />
            <ThrowMenu
              throwables={throwables}
              playerId={opp.id}
              playerName={opp.name}
              place="side"
              isBlocked={isCatchable}
            />
          </View>

          {/* Catch Rival Button */}
          {isCatchable && !gameState.privacyMask.isActive && !gameState.isGameOver && !isDealing && (
            <TouchableOpacity
              activeOpacity={0.7}
              onPress={() => handleCatchRival(opp)}
              style={styles.catchRivalBtn}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
                <Ionicons name="alert-circle" size={11} color="#FFFFFF" />
                <Text style={styles.catchRivalText}>CATCH!</Text>
              </View>
            </TouchableOpacity>
          )}
        </View>
      );
    }

    // Horizontal Layout for 12 O'Clock (Top Center)
    return (
      <View
        key={opp.id}
        style={[
          styles.opponentCard,
          isOppTurn && styles.opponentCardActive,
          styles.opponentCardSingle,
        ]}
      >
        {/* Opponent Top Row (Avatar, Name, Count Badge, Muted, Rival) */}
        <ThrowSeatPressable
          throwables={throwables}
          playerId={opp.id}
          isBlocked={isCatchable}
          style={styles.opponentTopRow}
        >
          <ThrowTargetAvatar
            throwables={throwables}
            playerId={opp.id}
            avatarId={opp.avatarId}
            size={34}
            place="top"
            style={{ marginRight: 5 }}
          />
          <Text style={styles.opponentName} numberOfLines={1}>
            {opp.name}
          </Text>
          {opp.isBotControlled && !opp.isBot && (
            <View style={styles.botTakeoverBadge}>
              <Text style={styles.botTakeoverText}>BOT</Text>
            </View>
          )}
          {isOppTurn && !gameState.isGameOver && !isDealing && (
            <TurnTimerBadge seconds={turnTimeRemaining} size="compact" />
          )}
          <View
            style={[
              styles.opponentCountBadge,
              oppVisibleCount === 1 && styles.opponentCountBadgeRival,
            ]}
          >
            <DealtCount
                deal={deal}
                isDealing={isDealing}
                seat={oppSeat}
                playerCount={gameState.players.length}
                count={oppVisibleCount}
                style={styles.opponentCountBadgeText}
              />
          </View>
          {opp.isMuted && (
            <View style={styles.mutedBadge}>
              <Ionicons name="volume-mute" size={11} color="#FFFFFF" />
            </View>
          )}
          {opp.hasDeclaredRival && (
            <View style={[styles.rivalDeclaredBadge, { flexDirection: 'row', alignItems: 'center', gap: 2 }]}>
              <StatIcon name="energy" size={10} framed={false} color="#B45309" />
              <Text style={styles.rivalDeclaredText}>RIVAL!</Text>
            </View>
          )}
        </ThrowSeatPressable>

        {/* Physical Face-Down Cards Fan Horizontal */}
        <View style={styles.opponentFanContainer}>
          <OpponentFan
            deal={deal}
            playerId={opp.id}
            place="top"
            cardCount={oppVisibleCount}
            isActive={isOppTurn}
            isDealing={isDealing}
            seat={oppSeat}
            playerCount={gameState.players.length}
            cardBackImage={equippedCardBackImage}
            cardBackStyle={equippedCardBack?.previewStyle}
          />
          <ThrowMenu
            throwables={throwables}
            playerId={opp.id}
            playerName={opp.name}
            place="top"
            isBlocked={isCatchable}
          />
        </View>

        {/* Catch Rival Button */}
        {isCatchable && isCatchOffered && !gameState.privacyMask.isActive && !gameState.isGameOver && !isDealing && (
          <TouchableOpacity
            activeOpacity={0.7}
            onPress={() => handleCatchRival(opp)}
            style={styles.catchRivalBtn}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
              <Ionicons name="alert-circle" size={11} color="#FFFFFF" />
              <Text style={styles.catchRivalText}>CATCH!</Text>
            </View>
          </TouchableOpacity>
        )}
      </View>
    );
  };

  // Latest game event
  const latestLog = gameState.logs[gameState.logs.length - 1];

  return (
    <SafeAreaView style={styles.safeArea}>
      <ImageBackground
        source={SCENE_BACKGROUND}
        style={styles.scenicBackground}
        resizeMode="cover"
      >
        <View
          style={styles.scenicOverlay}
          onStartShouldSetResponderCapture={() => {
            // Only listens, so a tap anywhere closes the throw menu and still does its own job
            takeSeatBack();
            throwables.store.handleTouch();
            return false;
          }}
        >
          <DirectionArrows
            direction={gameState.direction}
            hasSideSeats={!isTwoPlayer}
            isTutorial={isTutorial}
            paused={gameState.isGameOver}
          />
          <SnowfallOverlay scene="game" paused={gameState.isGameOver} />
          {isMySeatPlayedByBot && (
            <View style={styles.seatTakenNotice} pointerEvents="none" accessibilityLiveRegion="polite">
              <Text style={styles.seatTakenText}>A bot is playing for you. Tap anywhere to play again.</Text>
            </View>
          )}
          <View style={styles.container}>
            {/* ================================================================= */}
            {/* 1. TOP HEADER & STATUS BAR */}
            {/* ================================================================= */}
            <View style={styles.header} pointerEvents="box-none">
              <View style={styles.headerLeft}>
                <View
                  style={styles.headerLeftTopRow}
                  onLayout={({ nativeEvent: { layout } }) =>
                    throwables.store.setTopTrayRoom({ headerRow: getHeaderEdge(layout) })
                  }
                >
                  {Boolean(onGoHome) && !isTutorial && (
                    <ArcadePressable
                      pressScale={0.93}
                      onPress={handleOpenLeave}
                      style={styles.leaveHeaderBtn}
                    >
                      <Ionicons name="home" size={14} color="#FFFFFF" style={{ marginRight: 4 }} />
                      <Text style={styles.leaveHeaderText}>Leave</Text>
                    </ArcadePressable>
                  )}

                  {/* Compact Game Logo tucked cleanly on the far left side */}
                  <Image
                    source={require('../../assets/logo.png')}
                    resizeMode="contain"
                    style={styles.headerLogo}
                  />
                </View>

                {(isOnlineMode && onlineRoomCode) || (isPrivateSeriesRoom && gameState.seriesState) ? (
                  <View
                    style={styles.headerLeftMetaRow}
                    onLayout={({ nativeEvent: { layout } }) =>
                      throwables.store.setTopTrayRoom({ headerBadges: getHeaderEdge(layout) })
                    }
                  >
                    {isOnlineMode && onlineRoomCode && (
                      <View style={styles.onlineRoomBadge}>
                        <View style={styles.liveDot} />
                        <Text style={styles.onlineRoomText}>{activeIsQuickMatch ? 'Online' : `#${onlineRoomCode}`}</Text>
                      </View>
                    )}

                    {isPrivateSeriesRoom && gameState.seriesState && (
                      <View style={styles.seriesRoundBadge}>
                        <Text style={styles.seriesRoundBadgeText}>
                          Match {gameState.seriesState.currentMatchNumber}/{gameState.seriesState.totalMatches}
                        </Text>
                      </View>
                    )}
                  </View>
                ) : null}
              </View>

              <View style={styles.headerRight}>
                {isTutorial ? (
                  <ArcadePressable
                    pressScale={0.94}
                    onPress={() => {
                      void hapticsService.cardSnap();
                      deferAfterPress(handleExitToHome);
                    }}
                    style={styles.exitTutorialBtn}
                    accessibilityRole="button"
                    accessibilityLabel="Exit Tutorial"
                    testID="exit-tutorial-btn"
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                      <Ionicons name="close" size={13} color="#FFFFFF" />
                      <Text style={styles.exitTutorialBtnText}>Exit</Text>
                    </View>
                  </ArcadePressable>
                ) : (
                  <>
                    {/* 3-Minute Match Countdown Pill */}
                    <MatchClock
                      store={matchClock}
                      isPaused={isMatchTimerPaused}
                      isActive={!gameState.isGameOver && !isDealing && !isMatchTimerPaused}
                    />

                    {/* Real-time Quick Taunt Bar Button */}
                    <TauntBar
                      taunts={tauntQueue}
                      players={gameState.players}
                      onSendTaunt={handleSendTaunt}
                    />
                  </>
                )}

                {/* Audio Toggle */}
                <ArcadePressable
                  pressScale={0.9}
                  onPress={handleToggleSound}
                  style={styles.iconBtn}
                  accessibilityRole="button"
                  accessibilityLabel="Toggle Audio"
                >
                  <Ionicons
                    name={isAudioMuted ? 'volume-mute' : 'volume-high'}
                    size={16}
                    color="#FFFFFF"
                  />
                </ArcadePressable>

                {/* In-Game Settings Button */}
                <ArcadePressable
                  pressScale={0.9}
                  onPress={handleOpenSettings}
                  style={styles.iconBtn}
                  accessibilityRole="button"
                  accessibilityLabel="Settings"
                >
                  <Ionicons name="settings-sharp" size={16} color="#FFFFFF" />
                </ArcadePressable>
              </View>
            </View>

        {/* Tutorial: CoachBot on the left flank, clear of the table centre; praise beside the pile */}
        {isTutorial && tutorialGuide && !gameState.isGameOver && !isDealing && !isTutorialIntroOpen && (
          <TutorialCoach step={tutorialGuide} notice={tutorialDefenseNotice} onNext={dismissTutorialDefenseNotice} />
        )}
        {tutorialGuide && <TutorialPraise stepId={tutorialGuide.id} />}
        {isTutorialIntroOpen && <TutorialIntro onStart={() => setIsTutorialIntroOpen(false)} />}

        {/* ================================================================= */}
        {/* 2. TOP OPPONENT (12 O'CLOCK POSITION) */}
        {/* ================================================================= */}
        {opponentTop && (
          <View style={styles.opponentsSection} pointerEvents="box-none">
            <View
              style={styles.topOpponentContainer}
              onLayout={({ nativeEvent: { layout } }) => throwables.store.setTopTrayRoom({ panelLeft: layout.x })}
            >
              {renderOpponentBox(opponentTop, 'top')}
            </View>
          </View>
        )}
        {opponentTop && (
          <TopThrowTray
            throwables={throwables}
            playerId={opponentTop.id}
            playerName={opponentTop.name}
            hasSideSeats={!isTwoPlayer}
            isBlocked={opponentTop.hand.length === 1 && !opponentTop.hasDeclaredRival}
          />
        )}

        {/* ================================================================= */}
        {/* 3. PLAY ARENA (Left Opponent, Center Table Arena, Right Opponent) */}
        {/* ================================================================= */}
        <View style={styles.arenaSection} pointerEvents="box-none">
          {/* Opponent 1 (Left Edge, Diagonal Fan) */}
          {opponentLeft && (
            <View style={styles.clockPositionLeft}>
              {renderOpponentBox(opponentLeft, 'diagonal-left')}
            </View>
          )}

          {/* Center Table Arena: Discard Pile dead center, Draw Deck top-left */}
          <View style={[styles.centerTableArena, styles.tableFeltMat]}>
            {/* Floating Cartoon Stack Indicator Badge (+2 / +4 Stacking Rule) */}
            {(gameState.pendingDrawCount || 0) > 0 && (
              <View style={styles.floatingStackBadgeContainer} pointerEvents="none">
                <View style={styles.floatingStackBadge}>
                  <StatIcon name="energy" size={14} framed={false} color="#FEF08A" />
                  <Text style={styles.floatingStackText}>
                    STACK: +{gameState.pendingDrawCount}
                  </Text>
                </View>
              </View>
            )}

            {/* Draw Deck: Positioned top-left of discard pile with counter badge */}
            <View ref={deal.deckRef} collapsable={false} style={styles.drawDeckAbsoluteAnchor}>
              <ArcadePressable
                pressScale={0.94}
                onPress={stableOnDrawCard}
                disabled={!isHumanTurn || gameState.hasDrawnThisTurn || (isTutorial && tutorialTarget !== 'deck')}
                style={[
                  styles.deckTouchArea,
                  (!isHumanTurn || gameState.hasDrawnThisTurn || (isTutorial && tutorialTarget !== 'deck')) &&
                    styles.drawDeckDisabled,
                ]}
                accessibilityRole="button"
                accessibilityLabel="Draw Card"
              >
                {/* 3D Physical Stack Layer 2 */}
                {gameState.deck.length > 2 && (
                  <View
                    style={[
                      styles.deckLayerCard,
                      styles.deckLayer2,
                      equippedCardBack?.previewStyle?.primaryColor
                        ? { backgroundColor: equippedCardBack.previewStyle.primaryColor }
                        : null,
                      equippedCardBack?.previewStyle?.borderColor
                        ? { borderColor: equippedCardBack.previewStyle.borderColor }
                        : null,
                    ]}
                  >
                    <Image
                      source={equippedCardBackImage}
                      style={styles.drawDeckBackImage}
                      resizeMode="cover"
                    />
                  </View>
                )}

                {/* Top Draw Card */}
                <View
                  style={[
                    styles.drawDeckCard,
                    equippedCardBack?.previewStyle?.primaryColor
                      ? { backgroundColor: equippedCardBack.previewStyle.primaryColor }
                      : null,
                    equippedCardBack?.previewStyle?.borderColor
                      ? { borderColor: equippedCardBack.previewStyle.borderColor }
                      : null,
                  ]}
                >
                  <Image
                    source={equippedCardBackImage}
                    style={styles.drawDeckBackImage}
                    resizeMode="cover"
                  />
                  <View style={styles.drawDeckBadge}>
                    <Text style={styles.drawDeckCount}>{gameState.deck.length}</Text>
                  </View>
                </View>
              </ArcadePressable>
              {tutorialTarget === 'deck' && <TutorialPointer style={styles.tutorialDeckPointer} />}
            </View>

            {/* Discard Pile: Dead center with clean border/elevation */}
            <DiscardPile
              discardPile={gameState.discardPile}
              activeColor={gameState.activeColor}
              players={gameState.players}
              isDealing={isDealing}
              isGameOver={gameState.isGameOver}
              isColorPending={gameState.pendingColorChoice}
              bottomPlayerId={myPlayer.id}
              leftPlayerId={opponentLeft?.id ?? null}
              rightPlayerId={opponentRight?.id ?? null}
              dragReleaseRef={dragReleaseRef}
            />
          </View>

          {/* Thrown items in flight: above the pile, below the seats, hand, top bar and popups */}
          <ThrowableLayer throwables={throwables} />

          {/* Opponent 3 (Right Edge, Diagonal Fan) */}
          {opponentRight && (
            <View style={styles.clockPositionRight}>
              {renderOpponentBox(opponentRight, 'diagonal-right')}
            </View>
          )}
        </View>

        {/* ================================================================= */}
        {/* 4. PLAYER HAND & ACTION CONTROLS */}
        {/* ================================================================= */}
        {(() => {
          const visiblePlayerHand = !isDealing && pendingPenaltyCount[myPlayer.id]
            ? myPlayer.hand.slice(0, Math.max(0, myPlayer.hand.length - pendingPenaltyCount[myPlayer.id]))
            : myPlayer.hand;
          const canCallRival = isTutorial
            ? isTutorialRivalCallAllowed(
                visiblePlayerHand.length,
                myPlayer.hasDeclaredRival,
                isHumanTurn,
                isDealing,
                gameState.isGameOver
              )
            : canPlayerCallRival(
                visiblePlayerHand.length,
                myPlayer.hasDeclaredRival,
                isHumanTurn,
                isDealing,
                gameState.isGameOver
              );
          const myPlayerSeat = gameState.players.findIndex((p) => p.id === myPlayer.id);
          const handOverlapMargin = !isTutorial
            ? getCardOverlapMargin(visiblePlayerHand.length, windowWidth)
            : visiblePlayerHand.length <= 5
            ? -8
            : -20;
          const turnHandScale = getTurnHandScale(
            windowWidth,
            windowHeight,
            getHandSpanWidth(visiblePlayerHand.length, handOverlapMargin),
            nameBadgeRight || NAME_BADGE_RIGHT_FALLBACK
          );
          const isTutorialRivalHighlight = tutorialTarget === 'call_rival' && canCallRival;
          const tutorialCardIndex =
            tutorialTarget === 'card'
              ? visiblePlayerHand.findIndex((c) => c.id === tutorialGuide?.highlightedCardId)
              : -1;

          return (
            <View style={styles.playerSection}>
              {/* Player Avatar, Name & Coins pinned to bottom-left */}
              <View
                style={[
                  styles.playerBottomLeftBadge,
                  isMyTurn && !gameState.isGameOver && !isDealing && styles.playerBottomLeftBadgeActive,
                ]}
                onLayout={(event) => {
                  const { x, width } = event.nativeEvent.layout;
                  setNameBadgeRight((right) => Math.max(right, Math.ceil(x + width)));
                }}
              >
                <TurnGlow active={isMyTurnShown} parentBorder={2.5} parentRadius={18} />
                <ThrowTargetAvatar
                  throwables={throwables}
                  playerId={myPlayer.id}
                  avatarId={myPlayer.avatarId}
                  size={42}
                  place="me"
                />
                <View style={styles.playerInfoColumn}>
                  <View style={styles.playerNameCoinsRow}>
                    <Text style={styles.playerBottomName} numberOfLines={1}>
                      {myPlayer.name === 'You' ? 'You' : myPlayer.name}
                    </Text>
                    <View style={styles.playerCoinBadge}>
                      <Text style={styles.playerCoinIcon}>🪙</Text>
                      <Text style={styles.playerCoinText}>
                        {playerProfile?.coins !== undefined ? playerProfile.coins.toLocaleString() : '0'}
                      </Text>
                    </View>
                  </View>
                  <View style={styles.playerCardCountRow}>
                    <DealtCount
                      deal={deal}
                      isDealing={isDealing}
                      seat={myPlayerSeat}
                      playerCount={gameState.players.length}
                      count={visiblePlayerHand.length}
                      format={formatCardCount}
                      style={styles.playerCardCountText}
                    />
                    {isMyTurn && !isTutorial && !gameState.isGameOver && !isDealing && !gameState.privacyMask.isActive && (
                      <TurnTimerBadge seconds={turnTimeRemaining} size="compact" />
                    )}
                  </View>
                </View>
              </View>

              {/* Dedicated Arcade Action Button: TAKE +X CARDS (Voluntary Draw Option) */}
              {isHumanTurn && !isTutorial && !isDealing && !gameState.isGameOver && (gameState.pendingDrawCount || 0) > 0 && !pendingPairPlay && (
                <View style={styles.takePenaltyContainer}>
                  <ArcadePressable
                    pressScale={0.94}
                    style={styles.takePenaltyBtn}
                    onPress={handleTakePenaltyStack}
                    accessibilityRole="button"
                    accessibilityLabel={`Take ${gameState.pendingDrawCount} cards`}
                  >
                    <Ionicons name="warning" size={15} color="#FEF08A" style={{ marginRight: 6 }} />
                    <Text style={styles.takePenaltyText}>
                      TAKE +{gameState.pendingDrawCount} CARDS
                    </Text>
                  </ArcadePressable>
                </View>
              )}

              {/* Floating Pair Play Quick-Action Pill */}
              {pendingPairPlay && isHumanTurn && !isDealing && !gameState.isGameOver && (
                <View style={styles.pairPlayPillContainer}>
                  <TouchableOpacity
                    activeOpacity={0.85}
                    style={styles.pairPlayConfirmBtn}
                    onPress={() => executePairPlay(pendingPairPlay.card1, pendingPairPlay.card2)}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                      <StatIcon name="energy" size={14} framed={false} color="#FFFFFF" />
                      <Text style={styles.pairPlayConfirmText}>Play Pair (x2)</Text>
                    </View>
                  </TouchableOpacity>
                  <TouchableOpacity
                    activeOpacity={0.85}
                    style={styles.pairPlaySingleBtn}
                    onPress={() => {
                      const c = pendingPairPlay.card1;
                      setPendingPairPlay(null);
                      executeSinglePlay(c);
                    }}
                  >
                    <Text style={styles.pairPlaySingleText}>Play Single</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    activeOpacity={0.7}
                    style={styles.pairPlayDismissBtn}
                    onPress={() => setPendingPairPlay(null)}
                  >
                    <Ionicons name="close" size={15} color="#94A3B8" />
                  </TouchableOpacity>
                </View>
              )}

              {/* Hand anchored strictly centered in bottom slot regardless of card count */}
              {/* Out of sight until the next Pass & Play player has the phone, also while the cover fades in */}
              <View
                ref={deal.handRef}
                collapsable={false}
                style={[styles.handTrayWrapper, gameState.privacyMask.isActive && styles.handHidden]}
                pointerEvents="box-none"
              >
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={styles.handScrollView}
                  contentContainerStyle={[
                    styles.handScrollList,
                    visiblePlayerHand.length > 0 && {
                      minHeight: HAND_TRAY_HEIGHT,
                      minWidth:
                        getHandSpanWidth(visiblePlayerHand.length, handOverlapMargin) +
                        HAND_HORIZONTAL_PADDING * 2,
                    },
                  ]}
                >
                  {visiblePlayerHand.map((item, index) => {
                    const isTutorialCardHighlighted = Boolean(
                      isTutorial &&
                        !tutorialDefenseNotice &&
                        tutorialGuide?.targetControl === 'card' &&
                        tutorialGuide.highlightedCardId === item.id
                    );
                    const isTutorialBlocked = Boolean(
                      isTutorial &&
                        (Boolean(tutorialDefenseNotice) ||
                          !isTutorialCardHighlighted ||
                          tutorialGuide?.targetControl !== 'card')
                    );
                    const playable =
                      isHumanTurn &&
                      !isDealing &&
                      !isTutorialBlocked &&
                      isValidMove(item, topDiscardCard, gameState.activeColor, gameState.pendingDrawCount || 0);
                    const isPairSelected = Boolean(
                      pendingPairPlay &&
                        (item.id === pendingPairPlay.card1.id || item.id === pendingPairPlay.card2.id)
                    );

                    return (
                      <DraggableCard
                        key={item.id}
                        card={item}
                        isPlayable={playable}
                        disabled={!isHumanTurn || isDealing || isTutorialBlocked}
                        isSelected={isPairSelected}
                        isTutorialHighlighted={isTutorialCardHighlighted}
                        invalidShakeNonce={invalidCardShake?.cardId === item.id ? invalidCardShake.nonce : 0}
                        zIndex={index + 1}
                        slotX={getHandSlotX(index, visiblePlayerHand.length, handOverlapMargin)}
                        handSize={myPlayer.hand.length}
                        isMyTurn={isMyTurnShown}
                        turnScale={turnHandScale}
                        dealClock={deal.clock}
                        dealtAtMs={isDealing ? getDealLandMs(myPlayerSeat, gameState.players.length, index) : null}
                        onPlay={stableOnPlayCard}
                      />
                    );
                  })}
                </ScrollView>
                {tutorialCardIndex >= 0 && (
                  <View pointerEvents="none" style={styles.tutorialCardPointerRow}>
                    <View
                      style={{
                        transform: [
                          { translateX: getHandSlotX(tutorialCardIndex, visiblePlayerHand.length, handOverlapMargin) },
                        ],
                      }}
                    >
                      <TutorialPointer />
                    </View>
                  </View>
                )}
              </View>

              {/* CALL RIVAL! Buzzer button & Pass Turn pinned to bottom-right strictly above hand tray */}
              <View style={styles.playerBottomRightControls} pointerEvents="box-none">
                {/* Pass Turn Button (Available after drawing a card) */}
                {isHumanTurn && !isTutorial && gameState.hasDrawnThisTurn && !isDealing && (
                  <ArcadePressable
                    pressScale={0.93}
                    onPress={stableOnPassTurn}
                    style={styles.passTurnBtn}
                    accessibilityRole="button"
                    accessibilityLabel="Pass Turn"
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
                      <Text style={styles.passTurnBtnText}>Pass</Text>
                      <Ionicons name="arrow-forward" size={11} color="#FFFFFF" />
                    </View>
                  </ArcadePressable>
                )}

                {/* Large 3D Circular CALL RIVAL! Buzzer Button */}
                <PulseWhileActive active={canCallRival}>
                  <ArcadePressable
                    pressScale={0.92}
                    onPress={handleDeclareRival}
                    disabled={!canCallRival}
                    testID="rival-call-button"
                    style={[
                      styles.rivalBuzzerBtn,
                      canCallRival && styles.rivalBuzzerActive,
                      isTutorialRivalHighlight && styles.rivalBuzzerTutorialHighlight,
                      !canCallRival && styles.rivalBuzzerDisabled,
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel="Call Rival"
                    accessibilityState={{ disabled: !canCallRival }}
                  >
                    <View style={styles.rivalBuzzerInner}>
                      <StatIcon name="energy" size={18} framed={false} color="#FFFFFF" />
                      <Text style={styles.rivalBuzzerText}>
                        {rivalCountdown !== null ? `${rivalCountdown}s` : 'RIVAL!'}
                      </Text>
                    </View>
                  </ArcadePressable>
                </PulseWhileActive>
                {isTutorialRivalHighlight && <TutorialPointer style={styles.tutorialRivalPointer} />}
              </View>
            </View>
          );
        })()}

        {/* Tutorial: the same CATCH RIVAL! button as in a match, but it waits for the player */}
        {tutorialTarget === 'catch' && opponentTop && (
          <View style={styles.catchRivalFloatingContainer} pointerEvents="box-none">
            <TutorialPointer style={styles.tutorialCatchPointer} />
            <PulseWhileActive active>
              <ArcadePressable
                onPress={() => handleCatchRival(opponentTop)}
                style={styles.catchRivalFloatingBtn}
                accessibilityRole="button"
                accessibilityLabel="Catch Rival"
                testID="tutorial-catch-btn"
              >
                <Text style={styles.catchRivalFloatingBtnText}>CATCH RIVAL!</Text>
              </ArcadePressable>
            </PulseWhileActive>
          </View>
        )}

        {/* Prominent Pulsing Floating "CATCH RIVAL!" Button (2.5s penalty window) */}
        {catchPenaltyTarget &&
          !isTutorial &&
          catchPenaltyTarget.id !== myPlayer.id &&
          !gameState.privacyMask.isActive &&
          !gameState.isGameOver &&
          !isDealing && (
            <Animated.View
              style={[
                styles.catchRivalFloatingContainer,
                { transform: [{ scale: catchPulseAnim }] },
              ]}
              pointerEvents="box-none"
            >
              <Pressable
                onPress={() => executeCatchPenalty(myPlayer.id, catchPenaltyTarget.id)}
                style={({ pressed }) => [
                  styles.catchRivalFloatingBtn,
                  pressed && styles.catchRivalFloatingBtnPressed,
                ]}
              >
                <Text style={styles.catchRivalFloatingBtnText}>
                  CATCH RIVAL!
                </Text>
              </Pressable>
            </Animated.View>
          )}

        {/* ================================================================= */}
        {/* 5. MODALS */}
        {/* ================================================================= */}
        {/* Color Picker for Wild Cards (compact floating upper-middle panel above hand) */}
        <ColorPickerModal
          visible={isColorPickerOpen || gameState.pendingColorChoice}
          cardName={selectedWildCard?.value || gameState.pendingWildCard?.value || 'Wild Card'}
          handColorCounts={countHandColors(myPlayer.hand, [
            ...(selectedWildCard ? [selectedWildCard.id] : []),
            ...(pendingWildPair ? [pendingWildPair.card1.id, pendingWildPair.card2.id] : []),
          ])}
          hint={tutorialGuide?.colorHint}
          onlyColor={tutorialGuide?.requiredColor}
          onSelectColor={handleSelectWildColor}
        />

        {/* Pass and Play Privacy Shield */}
        <PrivacyMaskModal
          visible={gameState.privacyMask.isActive}
          targetPlayerName={gameState.privacyMask.targetPlayerName}
          onDismiss={() => {
            hapticsService.cardSnap();
            setGameState((prev) => dismissPrivacyMask(prev));
          }}
        />

        {/* Multiplayer Lobby Modal */}
        <MultiplayerLobbyModal
          visible={isLobbyModalOpen}
          startsSearching={isSearchingAgain}
          onClose={() => {
            setIsLobbyModalOpen(false);
            setIsSearchingAgain(false);
          }}
          onGameStart={(initialState, playerId, roomCode, isQuick) => {
            clearPostMatchPacingTimers();
            resetMatchTrackingIds(roomCode);
            setGameState(initialState);
            setLocalOnlinePlayerId(playerId);
            setOnlineRoomCode(roomCode);
            setActiveIsQuickMatch(Boolean(isQuick));
            setIsLobbyModalOpen(false);
            setIsSearchingAgain(false);
            // What was left open in the match before
            setSelectedWildCard(null);
            setIsColorPickerOpen(false);
            setPendingPairPlay(null);
            setPendingWildPair(null);
            setPendingPenaltyCount({});
            setIsBotProcessing(false);
            setIsHumanDrawing(false);
            setRivalCountdown(null);
            setIsReconnecting(false);
            lastHandledRivalCallRef.current = null;
            lastHandledDefenseBannerIdRef.current = null;
            lastTopDiscardIdRef.current =
              initialState.discardPile[initialState.discardPile.length - 1]?.id ?? null;
            lastPendingColorChoiceRef.current = Boolean(initialState.pendingColorChoice);
            botEmoteCountRef.current = {};
            botLastEmojiRef.current = {};
            resetMatchCountdown(
              initialState.matchStartedAt
                ? computeRemainingMsFromStart(initialState.matchStartedAt, Date.now(), MATCH_DURATION_MS)
                : MATCH_DURATION_MS
            );
            runDealingAnimation(initialState.players);
          }}
        />

        {/* Modes Selection Modal */}
        <ModesModal
          visible={isModesModalOpen}
          onClose={() => setIsModesModalOpen(false)}
          onSelectPreset={(preset) => handleStartGame(preset)}
          onOpenMultiplayer={() => setIsLobbyModalOpen(true)}
          onGoHome={handleExitToHome}
        />

        {/* Game Over Victory Screen (Solo / Pass & Play / Quick Match / Non-Series Room) */}
        <GameOverModal
          visible={
            gameState.isGameOver &&
            isGameOverOverlayReady &&
            !isPrivateSeriesRoom &&
            !isTutorial &&
            !isLobbyModalOpen
          }
          winner={gameState.winner}
          turnCount={gameState.turnCount}
          players={gameState.players}
          localPlayerId={myPlayer.id}
          mode={isOnlineMode || activeIsQuickMatch ? 'online' : gameState.gameMode === 'vs_bot' ? 'bot' : 'pass_and_play'}
          gameMode={gameState.gameMode}
          isOnlineMode={isOnlineMode}
          isOnlineRoom={isOnlineMode && !activeIsQuickMatch}
          isQuickMatch={activeIsQuickMatch}
          seriesState={gameState.seriesState}
          departedPlayerIds={departedRoomPlayerIds}
          matchRewards={matchRewards}
          onDoubleRewardsClaimed={(bonusCoins, bonusXp) => {
            showQuickBanner(
              bonusXp > 0
                ? `2x Rewards! +${bonusCoins} Coins & +${bonusXp} XP added!`
                : `2x Rewards! +${bonusCoins} Coins added!`,
              3200
            );
          }}
          endedByTimeout={gameState.endedByTimeout}
          timeoutUsedTieBreaker={gameState.timeoutUsedTieBreaker}
          timeoutStandings={gameState.timeoutStandings}
          onPlayAgain={handlePlayAgain}
          onQuitRoom={handleQuitGame}
          onPlayWithMoreBots={async () => {
            if (!isTutorial && gameState.isGameOver) {
              await adService.showPendingPostMatchInterstitialIfDue().catch(() => {});
            }
            handleStartGame('vs_bot_4p');
          }}
          onPlay1v1={async () => {
            if (!isTutorial && gameState.isGameOver) {
              await adService.showPendingPostMatchInterstitialIfDue().catch(() => {});
            }
            handleStartGame('vs_bot_2p');
          }}
          onSelectPreset={async (preset) => {
            if (!isTutorial && gameState.isGameOver) {
              await adService.showPendingPostMatchInterstitialIfDue().catch(() => {});
            }
            handleStartGame(preset);
          }}
          onMainMenu={handleExitToHome}
        />

        {/* Celebratory Tutorial Completion Modal (+100 Coins & +3 Gems on first completion) */}
        <TutorialCompleteModal
          visible={Boolean(isTutorial && gameState.isGameOver && isGameOverOverlayReady)}
          rewardResult={tutorialRewardResult}
          onContinueHome={handleExitToHome}
        />

        {/* Private Room 5-Match Series Modal (Between-Round & Final Scorecard) */}
        <PrivateSeriesModal
          visible={gameState.isGameOver && isGameOverOverlayReady && isPrivateSeriesRoom}
          seriesState={gameState.seriesState}
          roundWinner={gameState.winner}
          localPlayerId={myPlayer.id}
          nextMatchCountdown={seriesNextCountdown}
          scorecardHoldRemainingMs={scorecardHoldRemainingMs}
          endedByTimeout={gameState.endedByTimeout}
          timeoutUsedTieBreaker={gameState.timeoutUsedTieBreaker}
          onNextMatch={() => handleAdvanceNextSeriesMatch(false)}
          onPlayNewSeries={() => handleAdvanceNextSeriesMatch(true)}
          onLeaveRoom={handleQuitGame}
        />

        {/* Styled In-Game Leave Confirmation Modal */}
        <LeaveConfirmationModal
          visible={isLeaveModalOpen}
          isOnlineMode={isOnlineMode}
          onCancel={() => {
            hapticsService.cardSnap();
            setIsLeaveModalOpen(false);
          }}
          onConfirmLeave={async () => {
            setIsLeaveModalOpen(false);
            await handleQuitGame();
          }}
        />

        {/* In-Game Settings Modal */}
        <SettingsModal
          visible={isSettingsOpen}
          onClose={() => setIsSettingsOpen(false)}
          onOpenRulebook={() => {
            setIsSettingsOpen(false);
            setIsHowToPlayOpen(true);
          }}
        />

        {/* In-Game Rulebook Modal (pauses local match clock while open) */}
        <HowToPlayModal
          visible={isHowToPlayOpen}
          onClose={() => setIsHowToPlayOpen(false)}
        />

        {/* Reactive 3-Second Defense Modal (shown only to defending human player) */}
        {(() => {
          const defense = gameState.pendingDefense;
          if (!defense || gameState.isGameOver || isDealing) return null;
          const defenseTarget = gameState.players[defense.targetIndex];
          const defenseAttacker = gameState.players[defense.attackerIndex];
          const isMyDefense =
            defenseTarget &&
            defenseTarget.id === myPlayer.id &&
            !defenseTarget.isBot &&
            !gameState.privacyMask.isActive;

          if (isMyDefense) {
            return (
              <DefenseReactionModal
                visible={true}
                pendingDefense={defense}
                attackerName={defenseAttacker?.name || 'Opponent'}
                canUseShield={canDefendWithShield(
                  myPlayer.hand,
                  defense.attackType,
                  defense.mirrorBounceCount
                )}
                canUseMirror={canDefendWithMirror(
                  myPlayer.hand,
                  defense.attackType,
                  defense.mirrorBounceCount
                )}
                tutorialAllowedAction={
                  isTutorial
                    ? tutorialGuide?.targetControl === 'defense_shield'
                      ? 'shield'
                      : tutorialGuide?.targetControl === 'defense_mirror'
                      ? 'mirror'
                      : null
                    : null
                }
                onUseShield={handleDefenseUseShield}
                onUseMirror={handleDefenseUseMirror}
                onTakeHit={handleDefenseTakeHit}
              />
            );
          }

          if (defenseTarget) {
            return (
              <View style={styles.defenseWaitOverlay} pointerEvents="none">
                <View style={[styles.defenseWaitPill, { flexDirection: 'row', alignItems: 'center', gap: 6 }]}>
                  <StatIcon
                    name={defense.mirrorBounceCount === 1 ? 'mirror' : 'shield'}
                    size={14}
                    framed={false}
                    color="#FEF3C7"
                  />
                  <Text style={styles.defenseWaitText}>
                    {`Waiting for ${defenseTarget.name} to react...`}
                  </Text>
                </View>
              </View>
            );
          }

          return null;
        })()}

        {/* Network Reconnecting Alert Banner */}
        {isReconnecting && isOnlineMode && (
          <View style={styles.reconnectingBannerOverlay} pointerEvents="none">
            <View style={styles.reconnectingBannerBadge}>
              <ActivityIndicator size="small" color="#B45309" />
              <Text style={styles.reconnectingBannerText}>Connection lost — Reconnecting...</Text>
            </View>
          </View>
        )}

        {/* Quick Feedback Banner Overlay */}
        {Boolean(quickBannerMessage) && (
          <View style={styles.quickBannerOverlay} pointerEvents="none">
            <View style={styles.quickBannerBadge}>
              <Text style={styles.quickBannerText}>{quickBannerMessage}</Text>
            </View>
          </View>
        )}

        {isDealing && dealId > 0 && (
          <DealingLayer
            deal={deal}
            dealId={dealId}
            players={gameState.players}
            myPlayerId={myPlayer.id}
            handSlots={myPlayer.hand.map((_, index) =>
              getHandSlotX(index, myPlayer.hand.length, getCardOverlapMargin(myPlayer.hand.length, windowWidth))
            )}
            cardBackImage={equippedCardBackImage}
            windowWidth={windowWidth}
            windowHeight={windowHeight}
            onCardLanded={playCardLanding}
            onDone={finishDealing}
          />
        )}

        {/* Active Flying Cards Overlay */}
        {flyingCards.map((card) => (
          <FlyingCard
            key={card.id}
            {...card}
            cardBackImage={equippedCardBackImage}
            onComplete={handleFlyingCardComplete}
          />
        ))}

        {/* Global Error & Network Toast Notification Banner */}
        <ErrorToast />
          </View>
        </View>
      </ImageBackground>
    </SafeAreaView>
  );
};

// Popups that are closed are not drawn again with every change of the screen
const PrivacyMaskModal = skipWhileHidden(PrivacyMaskModalPopup);
const GameOverModal = skipWhileHidden(GameOverModalPopup);
const PrivateSeriesModal = skipWhileHidden(PrivateSeriesModalPopup);
const LeaveConfirmationModal = skipWhileHidden(LeaveConfirmationModalPopup);
const ModesModal = skipWhileHidden(ModesModalPopup);
const SettingsModal = skipWhileHidden(SettingsModalPopup);
const HowToPlayModal = skipWhileHidden(HowToPlayModalPopup);
const TutorialCompleteModal = skipWhileHidden(TutorialCompleteModalPopup);

const HEADER_PADDING = { x: 12, y: 4 };
/** Leaving goes on in the background after this, so a bad connection never holds the player in a match. */
const LEAVE_ROOM_WAIT_MS = 800;

const formatCardCount = (count: number) => `${count} card${count === 1 ? '' : 's'}`;
const playCardLanding = () => soundService.playCardSnap();

/** From a layout inside the left part of the top bar to a position on the screen. */
function getHeaderEdge({ x, y, width, height }: LayoutRectangle) {
  return { right: HEADER_PADDING.x + x + width, bottom: HEADER_PADDING.y + y + height };
}

const styles = StyleSheet.create({
  scenicBackground: {
    flex: 1,
    width: '100%',
    height: '100%',
  },
  scenicOverlay: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  safeArea: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  container: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    paddingHorizontal: HEADER_PADDING.x,
    paddingVertical: HEADER_PADDING.y,
    backgroundColor: 'transparent',
    borderBottomWidth: 0,
    zIndex: 60,
    overflow: 'visible',
  },
  headerLeft: {
    flexDirection: 'column',
    alignItems: 'flex-start',
    gap: 4,
    maxWidth: '34%',
  },
  headerLeftTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  headerLeftMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  leaveHeaderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.68)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.22)',
    gap: 4,
  },
  leaveHeaderIcon: {
    fontSize: 13,
  },
  leaveHeaderText: {
    ...FONT_DISPLAY,
    color: '#F8FAFC',
    fontSize: 12,
    lineHeight: 14.5,
    letterSpacing: 0.4,
  },
  exitTutorialBtn: {
    justifyContent: 'center',
    height: 32,
    paddingHorizontal: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.22)',
    backgroundColor: 'rgba(15, 23, 42, 0.68)',
  },
  exitTutorialBtnText: {
    ...FONT_DISPLAY,
    color: '#FFFFFF',
    fontSize: 12.5,
    lineHeight: 15.5,
    letterSpacing: 0.3,
  },
  tutorialCardPointerRow: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: HAND_TRAY_HEIGHT - 9,
    alignItems: 'center',
    zIndex: 1000,
  },
  tutorialDeckPointer: {
    position: 'absolute',
    top: -38,
    alignSelf: 'center',
  },
  tutorialRivalPointer: {
    position: 'absolute',
    top: -44,
    alignSelf: 'center',
  },
  tutorialCatchPointer: {
    position: 'absolute',
    top: -40,
    alignSelf: 'center',
  },
  reconnectingBannerOverlay: {
    position: 'absolute',
    top: 50,
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 1000,
  },
  reconnectingBannerBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FEF3C7',
    borderColor: '#F59E0B',
    borderWidth: 2,
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 7,
    shadowColor: '#1E293B',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 8,
  },
  reconnectingBannerText: {
    ...FONT_LABEL,
    color: '#92400E',
    fontSize: 13,
    lineHeight: 15.5,
    letterSpacing: 0.3,
  },
  quickBannerOverlay: {
    position: 'absolute',
    top: 50,
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 999,
  },
  quickBannerBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#0F172A',
    borderColor: '#38BDF8',
    borderWidth: 2,
    borderRadius: 999,
    paddingHorizontal: 18,
    paddingVertical: 9,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 8,
    elevation: 8,
  },
  quickBannerIcon: {
    fontSize: 16,
    color: '#38BDF8',
  },
  quickBannerText: {
    ...FONT_DISPLAY,
    color: '#FFFFFF',
    fontSize: 14,
    lineHeight: 17,
    letterSpacing: 0.4,
  },
  defenseWaitOverlay: {
    position: 'absolute',
    top: 48,
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 910,
  },
  defenseWaitPill: {
    backgroundColor: 'rgba(15, 23, 42, 0.86)',
    borderWidth: 1.5,
    borderColor: '#F59E0B',
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 5,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.3,
    shadowRadius: 6,
    elevation: 6,
  },
  defenseWaitText: {
    ...FONT_LABEL,
    fontSize: 12,
    lineHeight: 14.5,
    color: '#FEF3C7',
    letterSpacing: 0.3,
  },
  homeIconBtn: {
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    width: 30,
    height: 30,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 8,
  },
  homeIconBtnText: {
    fontSize: 15,
  },
  headerLogo: {
    width: 68,
    height: 22,
  },
  onlineRoomBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(16, 185, 129, 0.2)',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#34D399',
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#34D399',
    marginRight: 5,
  },
  onlineRoomText: {
    ...FONT_LABEL,
    fontSize: 10,
    lineHeight: 12,
    color: '#A7F3D0',
  },
  seriesRoundBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF6E9',
    paddingHorizontal: 9,
    paddingVertical: 2,
    borderRadius: 9,
    borderWidth: 1.5,
    borderBottomWidth: 2.5,
    borderColor: '#E2D9C8',
  },
  seriesRoundBadgeText: {
    ...FONT_LABEL_HEAVY,
    fontSize: 10,
    lineHeight: 12,
    color: '#92400E',
    letterSpacing: 0.4,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    zIndex: 60,
    overflow: 'visible',
  },
  iconBtn: {
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.15)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  iconBtnText: {
    fontSize: 13,
  },
  turnStatusBar: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 5,
    backgroundColor: 'rgba(15, 23, 42, 0.6)',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.08)',
    zIndex: 15,
  },
  turnIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  turnDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 7,
  },
  turnText: {
    ...FONT_LABEL,
    fontSize: 12,
    lineHeight: 14.5,
    color: '#F8FAFC',
  },
  activeColorContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  activeColorLabel: {
    ...FONT_LABEL,
    fontSize: 9,
    lineHeight: 11,
    color: '#94A3B8',
    marginRight: 6,
    letterSpacing: 0.5,
  },
  activeColorBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.25,
    shadowRadius: 2,
    elevation: 2,
  },
  activeColorText: {
    ...FONT_LABEL_HEAVY,
    color: '#FFFFFF',
    fontSize: 10,
    lineHeight: 12,
    letterSpacing: 0.8,
  },
  seatTakenNotice: {
    position: 'absolute',
    top: '66%',
    alignSelf: 'center',
    zIndex: 70,
    backgroundColor: 'rgba(15, 23, 42, 0.92)',
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: '#FBBF24',
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  seatTakenText: {
    ...FONT_LABEL_HEAVY,
    fontSize: 13,
    lineHeight: 17,
    color: '#FFFFFF',
  },
  opponentsSection: {
    position: 'absolute',
    top: 4,
    left: 0,
    right: 0,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 22,
    backgroundColor: 'transparent',
  },
  topOpponentContainer: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  opponentsScroll: {
    paddingHorizontal: 16,
    gap: 8,
    alignItems: 'center',
  },
  opponentsScrollCentered: {
    minWidth: '100%',
    justifyContent: 'center',
  },
  opponentCard: {
    backgroundColor: 'rgba(15, 23, 42, 0.75)',
    borderRadius: 10,
    padding: 3,
    minWidth: 100,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.15)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 3,
    elevation: 2,
    alignItems: 'center',
  },
  opponentCardSingle: {
    minWidth: 132,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  opponentCardActive: {
    borderColor: '#10B981',
    borderWidth: 2.5,
    backgroundColor: 'rgba(6, 95, 70, 0.55)',
    shadowColor: '#10B981',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.65,
    shadowRadius: 8,
    elevation: 6,
  },
  opponentTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 1,
    justifyContent: 'center',
  },
  opponentAvatarBadge: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 2,
    borderWidth: 1,
    borderColor: '#FFFFFF',
  },
  opponentAvatarEmoji: {
    fontSize: 11,
  },
  opponentName: {
    ...FONT_LABEL_HEAVY,
    fontSize: 11,
    lineHeight: 13.5,
    color: '#F8FAFC',
    maxWidth: 92,
  },
  opponentCountBadge: {
    backgroundColor: 'rgba(255, 255, 255, 0.15)',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.25)',
  },
  opponentCountBadgeRival: {
    backgroundColor: '#EF4444',
    borderColor: '#F87171',
  },
  opponentCountBadgeText: {
    ...FONT_LABEL_HEAVY,
    fontSize: 9,
    lineHeight: 11,
    color: '#F8FAFC',
  },
  mutedBadge: {
    backgroundColor: '#EF4444',
    paddingHorizontal: 3,
    paddingVertical: 1,
    borderRadius: 4,
  },
  mutedBadgeText: {
    fontSize: 9,
  },
  opponentFanContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 0,
    minHeight: 38,
    marginTop: -3,
  },
  rivalDeclaredBadge: {
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderRadius: 4,
  },
  rivalDeclaredText: {
    ...FONT_LABEL_HEAVY,
    fontSize: 8,
    lineHeight: 9.5,
    color: '#B45309',
  },
  catchRivalBtn: {
    marginTop: 4,
    backgroundColor: '#EF4444',
    paddingVertical: 3,
    paddingHorizontal: 10,
    borderRadius: 6,
    alignItems: 'center',
  },
  catchRivalText: {
    ...FONT_DISPLAY,
    color: '#FFFFFF',
    fontSize: 9,
    lineHeight: 11,
    letterSpacing: 0.5,
  },
  arenaSection: {
    flex: 1,
    position: 'relative',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 0,
    marginTop: 36,
    zIndex: 10,
  },
  arenaSectionCentered: {
    justifyContent: 'center',
  },
  clockPositionLeft: {
    position: 'absolute',
    left: 14,
    alignSelf: 'center',
    justifyContent: 'center',
    alignItems: 'flex-start',
    zIndex: 15,
  },
  clockPositionRight: {
    position: 'absolute',
    right: 14,
    alignSelf: 'center',
    justifyContent: 'center',
    alignItems: 'flex-end',
    zIndex: 15,
  },
  sideOpponentCard: {
    backgroundColor: 'rgba(15, 23, 42, 0.75)',
    borderRadius: 12,
    padding: 5,
    width: 86,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.15)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 3,
    elevation: 3,
    alignItems: 'center',
    zIndex: 15,
  },
  sideOpponentInfo: {
    alignItems: 'center',
    gap: 2,
    marginBottom: 2,
  },
  sideOpponentName: {
    ...FONT_LABEL_HEAVY,
    fontSize: 10,
    lineHeight: 12,
    color: '#F8FAFC',
    maxWidth: 78,
    textAlign: 'center',
  },
  sideOpponentFanContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 1,
    minHeight: 50,
  },
  centerTableArena: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    width: 220,
    height: 154,
    transform: [{ translateX: -110 }, { translateY: -69 }],
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
    overflow: 'visible',
  },
  tableFeltMat: {
    borderRadius: 28,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.15)',
    backgroundColor: 'rgba(15, 23, 42, 0.35)',
    overflow: 'visible',
  },
  drawDeckAbsoluteAnchor: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    marginLeft: -98,
    marginTop: -46,
    transform: [{ rotate: '-4deg' }],
    zIndex: 15,
  },
  deckTouchArea: {
    position: 'relative',
    width: 63,
    height: 92,
  },
  deckLayerCard: {
    position: 'absolute',
    width: 63,
    height: 92,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.22)',
    overflow: 'hidden',
    backgroundColor: '#0F172A',
  },
  deckLayer2: {
    top: -2.5,
    left: -2.5,
    zIndex: 2,
    opacity: 0.9,
  },
  drawDeckCard: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 63,
    height: 92,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: 'rgba(255, 255, 255, 0.45)',
    overflow: 'hidden',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 3,
    backgroundColor: '#0F172A',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.4,
    shadowRadius: 5,
    elevation: 5,
  },
  drawDeckDisabled: {
    opacity: 0.7,
  },
  drawDeckBackImage: {
    width: '100%',
    height: '100%',
  },
  drawDeckBadge: {
    position: 'absolute',
    bottom: 3,
    backgroundColor: 'rgba(15, 23, 42, 0.92)',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.3)',
  },
  drawDeckCount: {
    ...FONT_LABEL_HEAVY,
    color: '#F8FAFC',
    fontSize: 9,
    lineHeight: 11,
  },
  playerSection: {
    backgroundColor: 'transparent',
    borderTopWidth: 0,
    paddingTop: 0,
    paddingBottom: 0,
    marginBottom: 0,
    zIndex: 20,
    position: 'relative',
    minHeight: 94,
    justifyContent: 'flex-end',
  },
  playerBottomLeftBadge: {
    position: 'absolute',
    bottom: 2,
    left: 8,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.20)',
    borderRadius: 18,
    paddingVertical: 4,
    paddingHorizontal: 7,
    gap: 6,
    zIndex: 35,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.35,
    shadowRadius: 4,
    elevation: 5,
  },
  playerBottomLeftBadgeActive: {
    borderColor: '#10B981',
    borderWidth: 2.5,
    backgroundColor: 'rgba(6, 95, 70, 0.75)',
    shadowColor: '#10B981',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.7,
    shadowRadius: 8,
    elevation: 8,
  },
  miniTurnBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(16, 185, 129, 0.25)',
    borderWidth: 1,
    borderColor: '#10B981',
    borderRadius: 8,
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    gap: 3,
  },
  miniTurnDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: '#10B981',
  },
  miniTurnText: {
    ...FONT_LABEL_HEAVY,
    fontSize: 8.5,
    lineHeight: 10.5,
    color: '#34D399',
    letterSpacing: 0.4,
  },
  botTakeoverBadge: {
    backgroundColor: 'rgba(245, 158, 11, 0.25)',
    borderWidth: 1,
    borderColor: '#F59E0B',
    borderRadius: 6,
    paddingHorizontal: 5,
    paddingVertical: 1,
    marginLeft: 2,
  },
  botTakeoverText: {
    ...FONT_LABEL_HEAVY,
    fontSize: 8.5,
    lineHeight: 10.5,
    color: '#FCD34D',
    letterSpacing: 0.5,
  },
  playerAvatarCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  playerAvatarEmoji: {
    fontSize: 14,
  },
  playerInfoColumn: {
    justifyContent: 'center',
  },
  playerNameCoinsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  playerBottomName: {
    ...FONT_LABEL_HEAVY,
    fontSize: 12,
    lineHeight: 14.5,
    color: '#FFFFFF',
    maxWidth: 80,
  },
  playerCoinBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 999,
    paddingHorizontal: 5,
    paddingVertical: 1,
    gap: 2,
  },
  playerCoinIcon: {
    fontSize: 9,
  },
  playerCoinText: {
    ...FONT_LABEL_HEAVY,
    fontSize: 9.5,
    lineHeight: 11.5,
    color: '#92400E',
  },
  playerCardCountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  playerCardCountText: {
    ...FONT_LABEL,
    fontSize: 10,
    lineHeight: 12,
    color: '#94A3B8',
  },
  playerBottomRightControls: {
    position: 'absolute',
    bottom: 2,
    right: 8,
    alignItems: 'center',
    gap: 5,
    zIndex: 60,
    elevation: 18,
  },
  rivalBuzzerBtn: {
    width: 74,
    height: 74,
    borderRadius: 37,
    backgroundColor: '#EF4444',
    borderWidth: 3,
    borderBottomWidth: 5,
    borderColor: '#B91C1C',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#B91C1C',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.5,
    shadowRadius: 5,
    elevation: 8,
  },
  rivalBuzzerActive: {
    backgroundColor: '#F59E0B',
    borderColor: '#B45309',
    shadowColor: '#F59E0B',
    transform: [{ scale: 1.05 }],
  },
  rivalBuzzerTutorialHighlight: {
    backgroundColor: '#F59E0B',
    borderColor: '#FEF08A',
    borderWidth: 3.5,
    shadowColor: '#FACC15',
    shadowOpacity: 0.95,
    shadowRadius: 12,
    elevation: 14,
    transform: [{ scale: 1.14 }],
  },
  rivalBuzzerDisabled: {
    opacity: 0.45,
  },
  rivalBuzzerInner: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  rivalBuzzerIcon: {
    fontSize: 18,
    lineHeight: 20,
  },
  rivalBuzzerText: {
    ...FONT_DISPLAY,
    fontSize: 12,
    lineHeight: 14.5,
    color: '#FFFFFF',
    letterSpacing: 0.6,
  },
  passTurnBtn: {
    backgroundColor: '#2563EB',
    borderWidth: 1.5,
    borderBottomWidth: 2.5,
    borderColor: '#1D4ED8',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 3,
    elevation: 4,
  },
  passTurnBtnText: {
    ...FONT_DISPLAY,
    fontSize: 10,
    lineHeight: 12,
    color: '#FFFFFF',
  },
  handHidden: {
    opacity: 0,
  },
  handTrayWrapper: {
    width: '100%',
    alignSelf: 'center',
    justifyContent: 'center',
    overflow: 'visible',
    zIndex: 36,
  },
  handScrollView: {
    width: '100%',
  },
  handScrollList: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: HAND_HORIZONTAL_PADDING,
    paddingTop: HAND_CARD_TOP,
    paddingBottom: 2,
  },
  catchRivalFloatingContainer: {
    position: 'absolute',
    bottom: 78,
    alignSelf: 'center',
    zIndex: 99,
  },
  catchRivalFloatingBtn: {
    backgroundColor: '#EF4444',
    borderWidth: 2,
    borderColor: '#B91C1C',
    borderBottomWidth: 4,
    borderRadius: 999,
    paddingHorizontal: 24,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#1E293B',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 8,
  },
  catchRivalFloatingBtnPressed: {
    transform: [{ scale: 0.95 }],
    borderBottomWidth: 1,
    marginTop: 3,
  },
  catchRivalFloatingBtnText: {
    ...FONT_DISPLAY,
    color: '#FFFFFF',
    fontSize: 16,
    lineHeight: 19.5,
    letterSpacing: 1,
  },
  pairPlayPillContainer: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFFDF7',
    borderWidth: 2.5,
    borderColor: '#E2D9C8',
    borderRadius: 20,
    paddingHorizontal: 9,
    paddingVertical: 4,
    marginBottom: 4,
    shadowColor: '#1E293B',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 8,
    zIndex: 100,
  },
  pairPlayConfirmBtn: {
    backgroundColor: '#F59E0B',
    borderBottomWidth: 3,
    borderBottomColor: '#D97706',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  pairPlayConfirmText: {
    ...FONT_DISPLAY,
    fontSize: 13,
    lineHeight: 15.5,
    color: '#FFFFFF',
  },
  pairPlaySingleBtn: {
    backgroundColor: '#F1F5F9',
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    borderBottomWidth: 3,
    borderBottomColor: '#94A3B8',
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  pairPlaySingleText: {
    ...FONT_DISPLAY,
    fontSize: 12,
    lineHeight: 14.5,
    color: '#334155',
  },
  pairPlayDismissBtn: {
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  pairPlayDismissText: {
    ...FONT_DISPLAY,
    fontSize: 14,
    lineHeight: 17,
    color: '#94A3B8',
  },
  floatingStackBadgeContainer: {
    position: 'absolute',
    top: -24,
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 25,
  },
  floatingStackBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#DC2626',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 16,
    borderWidth: 2.5,
    borderColor: '#FEF08A',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.6,
    shadowRadius: 5,
    elevation: 9,
  },
  floatingStackIcon: {
    fontSize: 14,
    marginRight: 4,
  },
  floatingStackText: {
    ...FONT_DISPLAY,
    fontSize: 13,
    lineHeight: 15.5,
    color: '#FFFFFF',
    letterSpacing: 0.8,
    textShadowColor: '#7F1D1D',
    textShadowOffset: { width: 0, height: 1.5 },
    textShadowRadius: 3,
  },
  takePenaltyContainer: {
    position: 'absolute',
    top: -46,
    alignSelf: 'center',
    zIndex: 55,
  },
  takePenaltyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#DC2626',
    paddingHorizontal: 18,
    paddingVertical: 8,
    borderRadius: 18,
    borderWidth: 2.5,
    borderColor: '#FEF08A',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.55,
    shadowRadius: 6,
    elevation: 10,
  },
  takePenaltyIcon: {
    fontSize: 15,
    marginRight: 6,
  },
  takePenaltyText: {
    ...FONT_DISPLAY,
    fontSize: 13,
    lineHeight: 15.5,
    color: '#FFFFFF',
    letterSpacing: 0.8,
    textShadowColor: '#7F1D1D',
    textShadowOffset: { width: 0, height: 1.5 },
    textShadowRadius: 3,
  },
});
