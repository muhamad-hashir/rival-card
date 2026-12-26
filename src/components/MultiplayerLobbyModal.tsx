// src/components/MultiplayerLobbyModal.tsx - Unified Multiplayer Hub (Quick Match & Private Rooms)
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  ConnectionStatus,
  generateRoomCode,
  multiplayerService,
  RoomPlayer,
} from '../services/supabase';
import {
  MAX_ROOM_PLAYERS,
  MIN_ROOM_PLAYERS,
  stampOnlineMatchTimer,
} from '../services/multiplayerService';
import { matchmakingService } from '../services/matchmakingService';
import type { QueuedPlayer } from '../services/matchmakingService';
import { QUICK_MATCH_PLAYERS } from '../constants/quickMatchBots';
import { createGame } from '../gameEngine';
import {
  createInitialSeriesState,
  PRIVATE_SERIES_TOTAL_MATCHES,
} from '../utils/seriesEngine';
import { hapticsService } from '../services/hapticsService';
import { soundService } from '../services/soundService';
import { errorToastService } from '../services/errorToastService';
import { networkService } from '../services/networkService';
import {
  playerProfileService,
  PlayerProfile,
  getAvatarConfig,
} from '../services/playerProfileService';
import { AvatarIcon } from './AvatarIcon';
import { PopInView } from './ui/PopInView';
import { FONT_BODY, FONT_DISPLAY, FONT_LABEL, FONT_LABEL_HEAVY } from '../styles/typography';
import type { GameState } from '../types';

interface MultiplayerLobbyModalProps {
  visible: boolean;
  /** Opens with the search running, for "Play Again". */
  startsSearching?: boolean;
  onClose: () => void;
  onGameStart: (gameState: GameState, myPlayerId: string, roomCode: string, isQuickMatch?: boolean) => void;
}

type PrivateRoomTab = 'host' | 'join';

/** A guest without connection keeps the seat this long. */
const ABSENT_GUEST_MS = 8_000;

export const MultiplayerLobbyModal: React.FC<MultiplayerLobbyModalProps> = ({
  visible,
  startsSearching = false,
  onClose,
  onGameStart,
}) => {
  const [privateTab, setPrivateTab] = useState<PrivateRoomTab>('host');
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const isLandscape = screenWidth > screenHeight;
  const lobbyCardWidth = isLandscape ? Math.min(screenWidth - 36, 760) : 440;

  const [profile, setProfile] = useState<PlayerProfile | null>(null);
  const [joinCode, setJoinCode] = useState<string>('');
  const [roomCode, setRoomCode] = useState<string>('');
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('disconnected');
  const [roomPlayers, setRoomPlayers] = useState<RoomPlayer[]>([]);
  const [myPlayerId] = useState<string>(() => `p_${Date.now().toString(36)}`);
  const [isBusy, setIsBusy] = useState<boolean>(false);

  // Matchmaking State
  const [isSearching, setIsSearching] = useState<boolean>(false);
  const [isStartingSearch, setIsStartingSearch] = useState<boolean>(false);
  const [searchSeconds, setSearchSeconds] = useState<number>(0);
  const [foundPlayers, setFoundPlayers] = useState<QueuedPlayer[]>([]);
  const [isNobodyFound, setIsNobodyFound] = useState<boolean>(false);

  const getResolvedPlayerId = useCallback(
    (loadedProfile?: PlayerProfile | null) =>
      loadedProfile?.id || profile?.id || multiplayerService.getMyPlayer()?.id || myPlayerId,
    [profile?.id, myPlayerId]
  );

  const hasHostRef = useRef(false);
  /** Goes up with every search and cancel: a search that was cancelled early must not start later. */
  const searchIdRef = useRef(0);

  // Ensure matchmaking state & locks are cleaned up when modal closes or unmounts
  useEffect(() => {
    if (!visible) {
      searchIdRef.current += 1;
      setIsNobodyFound(false);
      setIsSearching(false);
      setIsStartingSearch(false);
      setSearchSeconds(0);
      setIsBusy(false);
      matchmakingService.cancelMatchmaking().catch(() => {});
    }

    return () => {
      matchmakingService.cancelMatchmaking().catch(() => {});
    };
  }, [visible]);

  // Preload player profile and wire multiplayer callbacks
  useEffect(() => {
    if (!visible) return;

    playerProfileService.getProfile().then((p) => {
      setProfile(p);
    });

    const startRoomMatch = (initialState: GameState) => {
      soundService.playCardDraw();
      hapticsService.validPlay();
      const code = multiplayerService.getRoomCode() || roomCode;
      onGameStart(initialState, getResolvedPlayerId(), code, false);
    };

    multiplayerService.setCallbacks({
      onConnectionChange: (status) => {
        setConnectionStatus(status);
        if (status === 'disconnected') {
          hasHostRef.current = false;
          setRoomPlayers([]);
        }
      },
      onRoomPlayersUpdate: (players) => {
        const me = multiplayerService.getMyPlayer();
        const isHostGone = hasHostRef.current && !players.some((p) => p.isHost);
        hasHostRef.current = players.some((p) => p.isHost);
        setRoomPlayers(players);
        if (me && !me.isHost && isHostGone) {
          void multiplayerService.leaveRoom();
          setRoomCode('');
          errorToastService.showWarning('The host has closed this room.');
        }
      },
      onPeerDisconnected: (playerId) => {
        // Back within a moment, or the seat is free again
        setTimeout(() => multiplayerService.removeAbsentPlayer(playerId), ABSENT_GUEST_MS);
      },
      // The match began while this phone had no connection
      onStateSnapshotReceived: startRoomMatch,
      onGameStarted: startRoomMatch,
      onError: (errMsg) => {
        setIsBusy(false);
        hapticsService.invalidMove();
        soundService.playError();
        errorToastService.showError(errMsg);
        Alert.alert('Multiplayer Notice', errMsg);
      },
    });

    return () => {
      // Don't auto-leave room on unmount if game is in progress
    };
  }, [visible, roomCode, onGameStart, getResolvedPlayerId]);

  // Handle Quick Match "Find Match"
  const handleFindMatch = async () => {
    if (isStartingSearch || isSearching) return;

    // The search shows at once; the internet check can take seconds
    const searchId = ++searchIdRef.current;
    setIsStartingSearch(true);
    setSearchSeconds(0);
    setFoundPlayers([]);
    setIsNobodyFound(false);
    hapticsService.cardSelection();
    soundService.playCardSnap();
    const canProceed = await networkService.ensureOnline('Quick Match');
    if (searchId !== searchIdRef.current) return;
    if (!canProceed) {
      setIsStartingSearch(false);
      return;
    }

    try {
      const userProfile = profile || (await playerProfileService.getProfile());
      if (searchId !== searchIdRef.current) return;
      const resolvedId = getResolvedPlayerId(userProfile);
      setIsSearching(true);

      await matchmakingService.startMatchmaking(
        {
          id: resolvedId,
          name: userProfile.nickname || 'Player',
          avatarId: userProfile.avatarId || 'avatar_1',
        },
        {
          onStatusChange: (status) => {
            if (status === 'searching') {
              setIsSearching(true);
            } else if (status === 'idle') {
              setIsSearching(false);
              setIsStartingSearch(false);
            }
          },
          onTick: (secs) => {
            setSearchSeconds(secs);
          },
          onPlayersChange: setFoundPlayers,
          onNobodyFound: () => setIsNobodyFound(true),
          onMatchFound: (result) => {
            setIsSearching(false);
            setIsStartingSearch(false);
            soundService.playCardDraw();
            hapticsService.validPlay();
            onClose();
            onGameStart(result.initialState, result.myPlayerId, result.roomCode, true);
          },
          onError: (errMsg) => {
            setIsSearching(false);
            setIsStartingSearch(false);
            soundService.playError();
            hapticsService.invalidMove();
            errorToastService.showError(errMsg);
            Alert.alert('Matchmaking Notice', errMsg);
          },
        }
      );
    } catch (err: any) {
      setIsSearching(false);
      Alert.alert('Matchmaking Error', err?.message || 'Could not start matchmaking');
    } finally {
      if (searchId === searchIdRef.current) setIsStartingSearch(false);
    }
  };

  // "Play Again" comes here with the search already started
  const findMatchRef = useRef(handleFindMatch);
  useEffect(() => {
    findMatchRef.current = handleFindMatch;
  });
  useEffect(() => {
    if (visible && startsSearching) void findMatchRef.current();
  }, [visible, startsSearching]);

  // Handle Quick Match "Cancel Search"
  const handleCancelSearch = async () => {
    hapticsService.cardSnap();
    soundService.playCardSnap();
    searchIdRef.current += 1;
    setIsStartingSearch(false);
    setIsSearching(false);
    setSearchSeconds(0);
    await matchmakingService.cancelMatchmaking();
  };

  // Private Room: Host creates 4-digit code room
  const handleHostRoom = async () => {
    const canProceed = await networkService.ensureOnline('Create Room');
    if (!canProceed) return;

    try {
      setIsBusy(true);
      hapticsService.cardSelection();
      soundService.playCardSnap();

      const userProfile = profile || (await playerProfileService.getProfile());
      const code = generateRoomCode();
      setRoomCode(code);

      await multiplayerService.createRoom(
        {
          id: userProfile.id || myPlayerId,
          name: userProfile.nickname || 'Player',
          avatarId: userProfile.avatarId || 'avatar_1',
        },
        code
      );
      setIsBusy(false);
    } catch (err: any) {
      setIsBusy(false);
      Alert.alert('Error', err?.message || 'Failed to create room');
    }
  };

  // Private Room: Join existing 4-digit room
  const handleJoinRoom = async () => {
    const clean = joinCode.trim();
    if (clean.length !== 4) {
      hapticsService.invalidMove();
      soundService.playError();
      Alert.alert('Invalid Code', 'Please enter a 4-digit room code.');
      return;
    }

    const canProceed = await networkService.ensureOnline('Join Room');
    if (!canProceed) return;

    try {
      setIsBusy(true);
      hapticsService.cardSelection();
      soundService.playCardSnap();

      const userProfile = profile || (await playerProfileService.getProfile());
      setRoomCode(clean);

      const success = await multiplayerService.joinRoom(clean, {
        id: userProfile.id || myPlayerId,
        name: userProfile.nickname || 'Player',
        avatarId: userProfile.avatarId || 'avatar_1',
      });

      setIsBusy(false);
      if (!success) {
        soundService.playError();
      }
    } catch (err: any) {
      setIsBusy(false);
      Alert.alert('Join Error', err?.message || 'Failed to join room');
    }
  };

  // Host starts the match for private room
  const handleHostStartGame = async () => {
    if (roomPlayers.length < MIN_ROOM_PLAYERS) {
      Alert.alert(
        'Waiting for Players',
        `At least ${MIN_ROOM_PLAYERS} players are needed to begin the match.`
      );
      return;
    }

    try {
      setIsBusy(true);
      hapticsService.validPlay();
      soundService.playCardDraw();

      const activeRoomPlayers = roomPlayers.slice(0, MAX_ROOM_PLAYERS);
      const playerConfigs = activeRoomPlayers.map((p) => ({
        id: p.id,
        name: p.name,
        isBot: false,
        avatarId: p.avatarId || 'avatar_1',
      }));

      const resolvedHostId = getResolvedPlayerId();
      const rawState = createGame(playerConfigs, 'multiplayer', { allowStacking: true });
      rawState.seriesState = createInitialSeriesState(
        playerConfigs,
        resolvedHostId,
        PRIVATE_SERIES_TOTAL_MATCHES
      );
      const initialState = stampOnlineMatchTimer(rawState);

      const isStarted = await multiplayerService.startGame(initialState);
      setIsBusy(false);
      if (!isStarted) {
        Alert.alert('No Connection', 'The match could not start. Check your internet and try again.');
        return;
      }
      onGameStart(initialState, resolvedHostId, roomCode, false);
    } catch (err: any) {
      setIsBusy(false);
      Alert.alert('Start Error', err?.message || 'Could not start match');
    }
  };

  // Close Hub Modal
  const handleClose = async () => {
    hapticsService.cardSnap();
    searchIdRef.current += 1;
    setIsStartingSearch(false);
    setIsSearching(false);
    setSearchSeconds(0);
    setIsBusy(false);
    await matchmakingService.cancelMatchmaking();
    await multiplayerService.leaveRoom();
    setConnectionStatus('disconnected');
    setRoomPlayers([]);
    setRoomCode('');
    setJoinCode('');
    onClose();
  };

  const avatarConfig = getAvatarConfig(profile?.avatarId);
  const isInRoom = connectionStatus === 'connected' && roomCode !== '';

  return (
    <Modal
      transparent
      animationType="fade"
      visible={visible}
      onRequestClose={handleClose}
      statusBarTranslucent
      navigationBarTranslucent
    >
      <View style={[styles.backdrop, isLandscape && { padding: 8 }]}>
        <PopInView
          style={[
            styles.card,
            {
              maxWidth: lobbyCardWidth,
              maxHeight: isLandscape ? '94%' : '90%',
              padding: isLandscape ? 12 : 20,
            },
          ]}
        >
          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={[
              styles.scrollContent,
              isLandscape && { paddingBottom: 2 },
            ]}
            bounces={false}
          >
            {/* Header Row */}
            <View style={[styles.headerRow, isLandscape && { marginBottom: 7 }]}>
              <View style={styles.headerTitles}>
                <Text style={[styles.title, isLandscape && { fontSize: 18, lineHeight: 22 }]}>MULTIPLAYER HUB</Text>
                {!isLandscape && (
                  <Text style={styles.subtitle}>Quick Match & Private Rooms</Text>
                )}
              </View>
              {isLandscape && (
                <View style={[styles.profileChip, { marginBottom: 0, paddingVertical: 4, paddingHorizontal: 8, marginRight: 8 }]}>
                  <AvatarIcon avatarId={profile?.avatarId} size={28} style={{ marginRight: 6 }} />
                  <View>
                    <Text style={[styles.profileChipName, { fontSize: 12 }]} numberOfLines={1}>
                      {profile?.nickname || 'Player'}
                    </Text>
                  </View>
                  <View style={[styles.connectionBadge, { marginLeft: 8, paddingVertical: 2, paddingHorizontal: 6 }]}>
                    <View
                      style={[
                        styles.statusDot,
                        connectionStatus === 'connected' && styles.statusConnected,
                        connectionStatus === 'connecting' && styles.statusConnecting,
                        connectionStatus === 'error' && styles.statusError,
                      ]}
                    />
                    <Text style={styles.connectionText}>
                      {connectionStatus === 'connected'
                        ? 'Online'
                        : connectionStatus === 'connecting'
                        ? 'Connecting'
                        : 'Realtime'}
                    </Text>
                  </View>
                </View>
              )}
              <TouchableOpacity onPress={handleClose} style={styles.closeBtn} activeOpacity={0.75}>
                <Ionicons name="close" size={18} color="#0F172A" />
              </TouchableOpacity>
            </View>

            {/* Profile Status Chip (Portrait only — tucked in header in landscape) */}
            {!isLandscape && (
              <View style={styles.profileChip}>
                <AvatarIcon
                  avatarId={profile?.avatarId}
                  size={44}
                  style={{ marginRight: 10 }}
                />
                <View style={styles.profileChipInfo}>
                  <Text style={styles.profileChipLabel}>Playing as</Text>
                  <Text style={styles.profileChipName} numberOfLines={1}>
                    {profile?.nickname || 'Player'}
                  </Text>
                </View>
                <View style={styles.connectionBadge}>
                  <View
                    style={[
                      styles.statusDot,
                      connectionStatus === 'connected' && styles.statusConnected,
                      connectionStatus === 'connecting' && styles.statusConnecting,
                      connectionStatus === 'error' && styles.statusError,
                    ]}
                  />
                  <Text style={styles.connectionText}>
                    {connectionStatus === 'connected'
                      ? 'Online'
                      : connectionStatus === 'connecting'
                      ? 'Connecting'
                      : 'Realtime'}
                  </Text>
                </View>
              </View>
            )}

            <View style={isLandscape ? styles.landscapeHubRow : undefined}>
              {/* ================================================================= */}
              {/* CARD 1: QUICK MATCH (4 players) */}
              {/* ================================================================= */}
              {/* Not while a room is open: it would close the room, and push "Start Match" off the screen */}
              {!isInRoom && (
              <View style={[styles.hubCard, isLandscape && styles.hubCardLandscape]}>
              <View style={styles.cardHeaderRow}>
                <View style={styles.cardHeaderLeft}>
                  <Text style={styles.cardTitle}>Quick Match</Text>
                  <Text style={styles.cardSub}>Play against 3 online rivals</Text>
                </View>
                <View style={styles.cardBadgeGreen}>
                  <Text style={styles.cardBadgeGreenText}>4 PLAYERS</Text>
                </View>
              </View>

              {isSearching || isStartingSearch ? (
                /* Searching Overlay on Card 1 */
                <View style={styles.searchingOverlay}>
                  <View
                    style={styles.seats}
                    accessible
                    accessibilityLabel={`${foundPlayers.length} of ${QUICK_MATCH_PLAYERS} players found`}
                  >
                    {Array.from({ length: QUICK_MATCH_PLAYERS }, (_, seat) => {
                      const player = foundPlayers[seat];
                      return player ? (
                        <AvatarIcon key={player.id} avatarId={player.avatarId} size={42} showCircle />
                      ) : (
                        <View key={`free-${seat}`} style={styles.freeSeat}>
                          <ActivityIndicator size="small" color="#10B981" />
                        </View>
                      );
                    })}
                  </View>
                  <Text style={styles.searchingTimerText}>
                    Finding players... 0:{String(searchSeconds).padStart(2, '0')}
                  </Text>
                  <TouchableOpacity
                    style={styles.cancelSearchBtn}
                    onPress={handleCancelSearch}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.cancelSearchBtnText}>Cancel Search</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                /* Normal Quick Match Action */
                <>
                  {isNobodyFound && (
                    <Text style={styles.searchingTimerText}>No players found. Try again in a moment.</Text>
                  )}
                  <TouchableOpacity
                    style={styles.primaryBtn}
                    onPress={handleFindMatch}
                    activeOpacity={0.85}
                  >
                    <Text style={styles.primaryBtnText}>{isNobodyFound ? 'Try Again' : 'Find Match'}</Text>
                  </TouchableOpacity>
                </>
              )}
            </View>
              )}

            {/* ================================================================= */}
            {/* CARD 2: PRIVATE ROOM (Play with Friends) */}
            {/* ================================================================= */}
            <View style={[styles.hubCard, isLandscape && styles.hubCardLandscape]}>
              <View style={styles.cardHeaderRow}>
                <View>
                  <Text style={styles.cardTitle}>Private Room</Text>
                  <Text style={styles.cardSub}>Play with friends via 4-digit code</Text>
                </View>
                <View style={styles.cardBadgeBlue}>
                  <Text style={styles.cardBadgeBlueText}>WITH FRIENDS</Text>
                </View>
              </View>

              {/* Segmented Pill Switch: Host Room vs Join Room */}
              <View style={styles.segmentedBar}>
                <TouchableOpacity
                  style={[styles.segmentBtn, privateTab === 'host' && styles.segmentBtnActive]}
                  onPress={() => {
                    hapticsService.cardSelection();
                    soundService.playCardSnap();
                    setPrivateTab('host');
                  }}
                  activeOpacity={0.8}
                >
                  <Text
                    style={[
                      styles.segmentBtnText,
                      privateTab === 'host' && styles.segmentBtnTextActive,
                    ]}
                  >
                    Host Room
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.segmentBtn, privateTab === 'join' && styles.segmentBtnActive]}
                  onPress={() => {
                    hapticsService.cardSelection();
                    soundService.playCardSnap();
                    setPrivateTab('join');
                  }}
                  activeOpacity={0.8}
                >
                  <Text
                    style={[
                      styles.segmentBtnText,
                      privateTab === 'join' && styles.segmentBtnTextActive,
                    ]}
                  >
                    Join Room
                  </Text>
                </TouchableOpacity>
              </View>

              {/* Private Room Tab Content */}
              {privateTab === 'host' ? (
                <View style={styles.privateTabContent}>
                  {roomCode ? (
                    <>
                      <Text style={styles.codeLabel}>SHARE THIS 4-DIGIT ROOM CODE</Text>
                      <View style={styles.codeBoxContainer}>
                        {roomCode.split('').map((char, idx) => (
                          <View key={idx} style={styles.codeDigitBox}>
                            <Text style={styles.codeDigitText}>{char}</Text>
                          </View>
                        ))}
                      </View>

                      {/* Joined Players List */}
                      <View style={styles.playersListCard}>
                        <Text style={styles.playersListTitle}>
                          PLAYERS IN ROOM ({roomPlayers.length}/{MAX_ROOM_PLAYERS})
                        </Text>
                        {roomPlayers.map((p) => {
                          const pAvatar = getAvatarConfig(p.avatarId);
                          return (
                            <View key={p.id} style={styles.playerItemRow}>
                              <View style={styles.playerItemLeft}>
                                <AvatarIcon avatarId={p.avatarId} size={34} showCircle />
                                <Text style={styles.playerItemName}>
                                  {p.name} {p.id === getResolvedPlayerId() ? '(You)' : ''}
                                </Text>
                              </View>
                              <View
                                style={[
                                  styles.playerItemBadge,
                                  p.isHost ? styles.playerHostBadge : styles.playerReadyBadge,
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.playerItemBadgeText,
                                    p.isHost
                                      ? styles.playerHostBadgeText
                                      : styles.playerReadyBadgeText,
                                  ]}
                                >
                                  {p.isHost ? 'Host' : 'Ready'}
                                </Text>
                              </View>
                            </View>
                          );
                        })}

                        {roomPlayers.length < MIN_ROOM_PLAYERS && (
                          <View style={styles.waitingNotice}>
                            <ActivityIndicator size="small" color="#2B8EEA" />
                            <Text style={styles.waitingNoticeText}>
                              Waiting for players to enter code ({MIN_ROOM_PLAYERS}–{MAX_ROOM_PLAYERS} players)...
                            </Text>
                          </View>
                        )}
                      </View>

                      {/* Host Start Match Button (Primary Action) */}
                      <TouchableOpacity
                        style={[
                          styles.primaryBtn,
                          roomPlayers.length < MIN_ROOM_PLAYERS && styles.btnDisabled,
                        ]}
                        disabled={roomPlayers.length < MIN_ROOM_PLAYERS || isBusy}
                        onPress={handleHostStartGame}
                        activeOpacity={0.8}
                      >
                        {isBusy ? (
                          <ActivityIndicator color="#FFFFFF" />
                        ) : (
                          <Text style={styles.primaryBtnText}>
                            {roomPlayers.length < MIN_ROOM_PLAYERS
                              ? `Need ${MIN_ROOM_PLAYERS}+ Players to Start`
                              : `Start Match (${roomPlayers.length}/${MAX_ROOM_PLAYERS})`}
                          </Text>
                        )}
                      </TouchableOpacity>
                    </>
                  ) : (
                    <View style={styles.privateIntroContainer}>
                      <Text style={styles.tabIntroText}>
                        Create a room with a 4-digit code and invite friends to join your match.
                      </Text>
                      <TouchableOpacity
                        style={styles.primaryBtn}
                        onPress={handleHostRoom}
                        disabled={isBusy}
                        activeOpacity={0.85}
                      >
                        {isBusy ? (
                          <ActivityIndicator color="#FFFFFF" />
                        ) : (
                          <Text style={styles.primaryBtnText}>Host Room</Text>
                        )}
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              ) : (
                <View style={styles.privateTabContent}>
                  <Text style={styles.codeLabel}>ENTER 4-DIGIT ROOM CODE</Text>
                  <TextInput
                    style={styles.codeEntryInput}
                    value={joinCode}
                    onChangeText={(val) => setJoinCode(val.replace(/[^0-9]/g, '').slice(0, 4))}
                    placeholder="0000"
                    placeholderTextColor="#94A3B8"
                    keyboardType="numeric"
                    maxLength={4}
                  />

                  {/* Secondary Action: Cobalt Blue Pill Button */}
                  <TouchableOpacity
                    style={[
                      styles.secondaryBtn,
                      joinCode.length !== 4 && styles.btnDisabled,
                    ]}
                    disabled={joinCode.length !== 4 || isBusy}
                    onPress={handleJoinRoom}
                    activeOpacity={0.85}
                  >
                    {isBusy ? (
                      <ActivityIndicator color="#FFFFFF" />
                    ) : (
                      <Text style={styles.secondaryBtnText}>Join Room</Text>
                    )}
                  </TouchableOpacity>

                  {connectionStatus === 'connected' && roomCode && (
                    <View style={styles.joinedNotice}>
                      <Text style={styles.joinedNoticeTitle}>
                        Connected to Room #{roomCode} ({roomPlayers.length}/{MAX_ROOM_PLAYERS})
                      </Text>
                      {roomPlayers.length > 0 && (
                        <View style={[styles.playersListCard, { width: '100%', marginTop: 8 }]}>
                          {roomPlayers.map((p) => {
                            const pAvatar = getAvatarConfig(p.avatarId);
                            return (
                              <View key={p.id} style={styles.playerItemRow}>
                                <View style={styles.playerItemLeft}>
                                  <AvatarIcon avatarId={p.avatarId} size={34} showCircle />
                                  <Text style={styles.playerItemName}>
                                    {p.name} {p.id === getResolvedPlayerId() ? '(You)' : ''}
                                  </Text>
                                </View>
                                <View
                                  style={[
                                    styles.playerItemBadge,
                                    p.isHost ? styles.playerHostBadge : styles.playerReadyBadge,
                                  ]}
                                >
                                  <Text
                                    style={[
                                      styles.playerItemBadgeText,
                                      p.isHost
                                        ? styles.playerHostBadgeText
                                        : styles.playerReadyBadgeText,
                                    ]}
                                  >
                                    {p.isHost ? 'Host' : 'Ready'}
                                  </Text>
                                </View>
                              </View>
                            );
                          })}
                        </View>
                      )}
                      <Text style={styles.joinedNoticeSub}>
                        Waiting for host to start the match...
                      </Text>
                      <ActivityIndicator size="small" color="#16A34A" style={{ marginTop: 6 }} />
                    </View>
                  )}
                </View>
              )}
            </View>
            </View>
          </ScrollView>
        </PopInView>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.75)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  card: {
    backgroundColor: '#FEF6E9', // Warm cream container surface
    borderRadius: 24,
    padding: 20,
    width: '100%',
    maxWidth: 440,
    maxHeight: '90%',
    borderWidth: 3,
    borderColor: '#E2D9C8',
    shadowColor: '#1E293B',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.35,
    shadowRadius: 18,
    elevation: 8,
  },
  scrollContent: {
    paddingBottom: 8,
  },
  landscapeHubRow: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'stretch',
  },
  hubCardLandscape: {
    flex: 1,
    marginBottom: 0,
    padding: 11,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  headerTitles: {
    flex: 1,
  },
  title: {
    ...FONT_DISPLAY,
    fontSize: 22,
    lineHeight: 26.5,
    color: '#0F172A',
    letterSpacing: 0.5,
  },
  subtitle: {
    ...FONT_BODY,
    fontSize: 13,
    lineHeight: 15.5,
    color: '#475569',
    marginTop: 2,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 999,
    backgroundColor: '#E2E8F0',
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: 12,
  },
  closeBtnText: {
    ...FONT_DISPLAY,
    color: '#0F172A',
    fontSize: 15,
    lineHeight: 18,
  },

  /* Profile Chip */
  profileChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFDF7',
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 2,
    borderColor: '#E2D9C8',
    marginBottom: 14,
  },
  profileAvatarCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
    borderWidth: 1.5,
    borderColor: '#E2D9C8',
  },
  profileAvatarEmoji: {
    fontSize: 18,
  },
  profileChipInfo: {
    flex: 1,
  },
  profileChipLabel: {
    ...FONT_BODY,
    fontSize: 10,
    lineHeight: 12,
    color: '#64748B',
  },
  profileChipName: {
    ...FONT_LABEL_HEAVY,
    fontSize: 14,
    lineHeight: 17,
    color: '#0F172A',
  },
  connectionBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#94A3B8',
    marginRight: 5,
  },
  statusConnected: {
    backgroundColor: '#10B981',
  },
  statusConnecting: {
    backgroundColor: '#F59E0B',
  },
  statusError: {
    backgroundColor: '#EF4444',
  },
  connectionText: {
    ...FONT_LABEL,
    color: '#475569',
    fontSize: 11,
    lineHeight: 13.5,
  },

  /* Hub Cards */
  hubCard: {
    backgroundColor: '#FFFDF7', // Warm off-white
    borderRadius: 20,
    borderWidth: 2,
    borderColor: '#E2D9C8',
    padding: 16,
    marginBottom: 14,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  cardHeaderLeft: {
    flex: 1,
    paddingRight: 8,
  },
  cardTitle: {
    ...FONT_DISPLAY,
    fontSize: 18,
    lineHeight: 22,
    color: '#0F172A',
  },
  cardSub: {
    ...FONT_BODY,
    fontSize: 12,
    lineHeight: 14.5,
    color: '#475569',
    marginTop: 2,
  },
  cardBadgeGreen: {
    backgroundColor: '#DCFCE7',
    borderColor: '#BBF7D0',
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  cardBadgeGreenText: {
    ...FONT_LABEL,
    fontSize: 10,
    lineHeight: 12,
    color: '#15803D',
  },
  cardBadgeBlue: {
    backgroundColor: '#DBEAFE',
    borderColor: '#BFDBFE',
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  cardBadgeBlueText: {
    ...FONT_LABEL,
    fontSize: 10,
    lineHeight: 12,
    color: '#1D4ED8',
  },

  /* Buttons */
  primaryBtn: {
    backgroundColor: '#10B981', // Modern vibrant emerald green
    borderBottomWidth: 4,
    borderColor: '#059669',
    borderRadius: 14,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
    shadowColor: '#059669',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 3,
  },
  primaryBtnText: {
    ...FONT_DISPLAY,
    color: '#FFFFFF',
    fontSize: 16,
    lineHeight: 19.5,
    letterSpacing: 0.5,
  },
  secondaryBtn: {
    backgroundColor: '#2B8EEA',
    borderBottomWidth: 4,
    borderColor: '#1D4ED8',
    borderRadius: 14,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
  },
  secondaryBtnText: {
    ...FONT_DISPLAY,
    color: '#FFFFFF',
    fontSize: 15,
    lineHeight: 18,
    letterSpacing: 0.5,
  },
  cancelSearchBtn: {
    backgroundColor: '#FEE2E2',
    borderColor: '#FCA5A5',
    borderWidth: 2,
    borderRadius: 999,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
  },
  cancelSearchBtnText: {
    ...FONT_DISPLAY,
    color: '#DC2626',
    fontSize: 14,
    lineHeight: 17,
  },
  btnDisabled: {
    backgroundColor: '#94A3B8',
    borderColor: '#64748B',
    opacity: 0.7,
  },

  /* Searching Overlay */
  searchingOverlay: {
    alignItems: 'center',
    paddingVertical: 10,
  },
  seats: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 8,
  },
  freeSeat: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: '#A7D9C3',
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchingTimerText: {
    ...FONT_DISPLAY,
    fontSize: 15,
    lineHeight: 18,
    color: '#0F172A',
    marginTop: 8,
    marginBottom: 8,
    textAlign: 'center',
  },

  /* Segmented Pill Switch */
  segmentedBar: {
    flexDirection: 'row',
    backgroundColor: '#0F172A',
    borderRadius: 999,
    padding: 4,
    marginBottom: 14,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 999,
  },
  segmentBtnActive: {
    backgroundColor: '#2B8EEA',
  },
  segmentBtnText: {
    ...FONT_DISPLAY,
    fontSize: 13,
    lineHeight: 15.5,
    color: '#94A3B8',
  },
  segmentBtnTextActive: {
    ...FONT_LABEL_HEAVY,
    color: '#FFFFFF',
  },

  /* Private Room Content */
  privateTabContent: {
    paddingTop: 4,
  },
  privateIntroContainer: {
    alignItems: 'center',
    paddingVertical: 4,
  },
  tabIntroText: {
    ...FONT_BODY,
    fontSize: 13,
    color: '#475569',
    textAlign: 'center',
    lineHeight: 18,
    marginBottom: 14,
  },
  codeLabel: {
    ...FONT_LABEL,
    fontSize: 11,
    lineHeight: 13.5,
    color: '#475569',
    textAlign: 'center',
    marginBottom: 10,
    letterSpacing: 0.8,
  },
  codeBoxContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 8,
    marginBottom: 14,
  },
  codeDigitBox: {
    width: 48,
    height: 54,
    borderRadius: 12,
    backgroundColor: '#0F172A',
    borderWidth: 2,
    borderColor: '#2B8EEA',
    justifyContent: 'center',
    alignItems: 'center',
  },
  codeDigitText: {
    ...FONT_DISPLAY,
    fontSize: 26,
    lineHeight: 31.5,
    color: '#38BDF8',
  },
  codeEntryInput: {
    ...FONT_DISPLAY,
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 2,
    borderColor: '#2B8EEA',
    paddingVertical: 10,
    paddingHorizontal: 16,
    fontSize: 24,
    color: '#0F172A',
    textAlign: 'center',
    letterSpacing: 8,
    marginBottom: 14,
  },
  playersListCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 10,
    marginBottom: 14,
    borderWidth: 1.5,
    borderColor: '#E2D9C8',
  },
  playersListTitle: {
    ...FONT_LABEL,
    fontSize: 11,
    lineHeight: 13.5,
    color: '#475569',
    marginBottom: 6,
    letterSpacing: 0.6,
  },
  playerItemRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  playerItemLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  playerItemEmoji: {
    fontSize: 16,
    marginRight: 6,
  },
  playerItemName: {
    ...FONT_LABEL_HEAVY,
    fontSize: 13,
    lineHeight: 15.5,
    color: '#0F172A',
  },
  playerItemBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
  },
  playerHostBadge: {
    backgroundColor: '#FEF3C7',
    borderColor: '#FDE68A',
  },
  playerReadyBadge: {
    backgroundColor: '#DCFCE7',
    borderColor: '#BBF7D0',
  },
  playerItemBadgeText: {
    ...FONT_LABEL,
    fontSize: 10,
    lineHeight: 12,
  },
  playerHostBadgeText: {
    color: '#B45309',
  },
  playerReadyBadgeText: {
    color: '#15803D',
  },
  waitingNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 8,
  },
  waitingNoticeText: {
    ...FONT_BODY,
    color: '#64748B',
    fontSize: 12,
    lineHeight: 14.5,
  },
  joinedNotice: {
    backgroundColor: '#DCFCE7',
    borderRadius: 12,
    padding: 12,
    marginTop: 12,
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: '#86EFAC',
  },
  joinedNoticeTitle: {
    ...FONT_LABEL,
    color: '#15803D',
    fontSize: 13,
    lineHeight: 15.5,
  },
  joinedNoticeSub: {
    ...FONT_BODY,
    color: '#166534',
    fontSize: 11,
    lineHeight: 13.5,
    marginTop: 2,
  },
});
