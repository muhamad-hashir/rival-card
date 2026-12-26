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
import { copyText } from '../utils/copyText';
import { hapticsService } from '../services/hapticsService';
import { soundService } from '../services/soundService';
import { errorToastService } from '../services/errorToastService';
import { networkService } from '../services/networkService';
import {
  playerProfileService,
  PlayerProfile,
} from '../services/playerProfileService';
import { AvatarIcon } from './AvatarIcon';
import { COMIC_NAVY } from './ui/ComicButton';
import { POPUP_BORDER, POPUP_PADDING, PopupButton, PopupHeader, popupStyles } from './ui/ComicPopup';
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

const GLOBE = require('../../assets/home/comic/icon-globe.png');
const HUB_GAP = 10;
const HUB_PADDING = 12;
const HUB_BORDER = 2;
const NARROW_HUB_WIDTH = 300;
/** The copy button shows this long whether it worked. */
const COPY_RESULT_MS = 2_000;

const PRIVATE_TABS: { key: PrivateRoomTab; label: string }[] = [
  { key: 'host', label: 'Host Room' },
  { key: 'join', label: 'Join Room' },
];

/** Beside the title, only while there is something to tell. */
const CONNECTION_BADGE: Partial<Record<ConnectionStatus, { label: string; color: string }>> = {
  connected: { label: 'Online', color: '#1B9A4B' },
  connecting: { label: 'Connecting', color: '#E08A00' },
  error: { label: 'No connection', color: '#DC2626' },
};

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

  const [profile, setProfile] = useState<PlayerProfile | null>(null);
  const [joinCode, setJoinCode] = useState<string>('');
  const [roomCode, setRoomCode] = useState<string>('');
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('disconnected');
  const [roomPlayers, setRoomPlayers] = useState<RoomPlayer[]>([]);
  const [myPlayerId] = useState<string>(() => `p_${Date.now().toString(36)}`);
  const [isBusy, setIsBusy] = useState<boolean>(false);

  const [copyResult, setCopyResult] = useState<'copied' | 'failed' | null>(null);
  useEffect(() => {
    if (!copyResult) return;
    const timer = setTimeout(() => setCopyResult(null), COPY_RESULT_MS);
    return () => clearTimeout(timer);
  }, [copyResult]);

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

  const isInRoom = connectionStatus === 'connected' && roomCode !== '';
  const connection = CONNECTION_BADGE[connectionStatus];

  const cardWidth = isLandscape ? Math.min(screenWidth - 20, 740) : Math.min(screenWidth - 28, 430);
  const contentWidth = cardWidth - (POPUP_BORDER + POPUP_PADDING) * 2;
  // In landscape the two cards stand beside each other
  const hubWidth = isLandscape && !isInRoom ? (contentWidth - HUB_GAP) / 2 : contentWidth;
  const buttonWidth = hubWidth - (HUB_PADDING + HUB_BORDER) * 2;

  // Only the code: a friend can paste it right into "Join Room"
  const handleCopyCode = async () => {
    hapticsService.cardSelection();
    soundService.playCardSnap();
    setCopyResult((await copyText(roomCode)) ? 'copied' : 'failed');
  };

  const selectPrivateTab = (tab: PrivateRoomTab) => {
    hapticsService.cardSelection();
    soundService.playCardSnap();
    setPrivateTab(tab);
  };

  const renderRoomPlayers = () =>
    roomPlayers.map((p) => (
      <View key={p.id} style={styles.player}>
        <AvatarIcon avatarId={p.avatarId} size={34} showCircle />
        <Text style={styles.playerName} numberOfLines={1}>
          {p.name} {p.id === getResolvedPlayerId() ? '(You)' : ''}
        </Text>
        <View style={[styles.badge, { backgroundColor: p.isHost ? '#B45309' : '#15803D' }]}>
          <Text style={styles.badgeText}>{p.isHost ? 'Host' : 'Ready'}</Text>
        </View>
      </View>
    ));

  const quickMatch = (
    <View style={[styles.hub, styles.hubQuick, { width: hubWidth }]}>
      <View style={styles.hubHeader}>
        <View style={[styles.hubIcon, { backgroundColor: '#1B9A4B' }]}>
          <Ionicons name="flash" size={22} color="#FFFFFF" />
        </View>
        <View style={styles.hubTitles}>
          <Text style={styles.hubTitle}>Quick Match</Text>
          <Text style={styles.hubText}>Play against 3 online rivals</Text>
        </View>
        {/* A narrow phone has no room beside the text */}
        {hubWidth > NARROW_HUB_WIDTH && (
          <View style={[styles.badge, { backgroundColor: '#15803D' }]}>
            <Text style={styles.badgeText}>4 PLAYERS</Text>
          </View>
        )}
      </View>

      {isSearching || isStartingSearch ? (
        <>
          <View
            style={styles.seats}
            accessible
            accessibilityLabel={`${foundPlayers.length} of ${QUICK_MATCH_PLAYERS} players found`}
          >
            {Array.from({ length: QUICK_MATCH_PLAYERS }, (_, seat) => {
              const player = foundPlayers[seat];
              return player ? (
                <AvatarIcon key={player.id} avatarId={player.avatarId} size={48} showCircle />
              ) : (
                <View key={`free-${seat}`} style={styles.freeSeat}>
                  <ActivityIndicator size="small" color="#15803D" />
                </View>
              );
            })}
          </View>
          <Text style={styles.searchText}>Finding players... 0:{String(searchSeconds).padStart(2, '0')}</Text>
          <PopupButton
            label="Cancel Search"
            tone="white"
            width={buttonWidth}
            onPress={handleCancelSearch}
            inScrollView
            testID="cancel-search-btn"
          />
        </>
      ) : (
        <>
          {isNobodyFound && <Text style={styles.searchText}>No players found. Try again in a moment.</Text>}
          <PopupButton
            label={isNobodyFound ? 'Try Again' : 'Find Match'}
            icon="search"
            tone="green"
            width={buttonWidth}
            onPress={handleFindMatch}
            inScrollView
            testID="find-match-btn"
          />
        </>
      )}
    </View>
  );

  const hostRoom = roomCode ? (
    <>
      <Text style={styles.label}>Share this room code</Text>
      <View style={styles.codeRow} accessible accessibilityLabel={`Room code ${roomCode.split('').join(' ')}`}>
        {roomCode.split('').map((char, idx) => (
          <View key={idx} style={styles.codeDigit}>
            <Text style={styles.codeDigitText}>{char}</Text>
          </View>
        ))}
      </View>
      <PopupButton
        label={copyResult === 'copied' ? 'Copied!' : copyResult === 'failed' ? 'Copying did not work' : 'Copy Code'}
        icon={copyResult === 'copied' ? 'checkmark' : 'copy'}
        tone="white"
        width={buttonWidth}
        height={42}
        onPress={handleCopyCode}
        inScrollView
        testID="copy-room-code-btn"
      />
      <Text style={styles.label}>
        Players in room: {roomPlayers.length} of {MAX_ROOM_PLAYERS}
      </Text>
      {renderRoomPlayers()}
      {roomPlayers.length < MIN_ROOM_PLAYERS && (
        <View style={styles.waiting}>
          <ActivityIndicator size="small" color="#2472C8" />
          <Text style={styles.waitingText}>Waiting for your friends to enter the code...</Text>
        </View>
      )}
      <PopupButton
        label={
          roomPlayers.length < MIN_ROOM_PLAYERS
            ? `Need ${MIN_ROOM_PLAYERS} players to start`
            : `Start Match (${roomPlayers.length} of ${MAX_ROOM_PLAYERS})`
        }
        icon={roomPlayers.length < MIN_ROOM_PLAYERS ? undefined : 'play'}
        tone="green"
        width={buttonWidth}
        disabled={roomPlayers.length < MIN_ROOM_PLAYERS}
        isBusy={isBusy}
        onPress={handleHostStartGame}
        inScrollView
        testID="start-room-match-btn"
      />
    </>
  ) : (
    <>
      <Text style={styles.hubText}>You get a 4-digit code. Send it to your friends, and they join your match.</Text>
      <PopupButton
        label="Create Room"
        icon="add-circle"
        tone="blue"
        width={buttonWidth}
        isBusy={isBusy}
        onPress={handleHostRoom}
        inScrollView
        testID="host-room-btn"
      />
    </>
  );

  const joinRoom = (
    <>
      <TextInput
        style={styles.codeInput}
        value={joinCode}
        onChangeText={(val) => setJoinCode(val.replace(/[^0-9]/g, '').slice(0, 4))}
        placeholder="0000"
        placeholderTextColor="#A79C86"
        keyboardType="numeric"
        maxLength={4}
        accessibilityLabel="4-digit room code"
        testID="room-code-input"
      />
      <PopupButton
        label={joinCode.length === 4 ? 'Join Room' : 'Enter the 4-digit code'}
        icon={joinCode.length === 4 ? 'enter' : undefined}
        tone="blue"
        width={buttonWidth}
        disabled={joinCode.length !== 4}
        isBusy={isBusy}
        onPress={handleJoinRoom}
        inScrollView
        testID="join-room-btn"
      />
      {isInRoom && (
        <>
          <Text style={styles.label}>
            You are in room {roomCode}: {roomPlayers.length} of {MAX_ROOM_PLAYERS} players
          </Text>
          {renderRoomPlayers()}
          <View style={styles.waiting}>
            <ActivityIndicator size="small" color="#2472C8" />
            <Text style={styles.waitingText}>Waiting for the host to start the match...</Text>
          </View>
        </>
      )}
    </>
  );

  const privateRoom = (
    <View style={[styles.hub, { width: hubWidth }]}>
      <View style={styles.hubHeader}>
        <View style={[styles.hubIcon, { backgroundColor: '#2E86DE' }]}>
          <Ionicons name="people" size={22} color="#FFFFFF" />
        </View>
        <View style={styles.hubTitles}>
          <Text style={styles.hubTitle}>Private Room</Text>
          <Text style={styles.hubText}>Play with your friends</Text>
        </View>
      </View>

      <View style={styles.tabs} accessibilityRole="tablist">
        {PRIVATE_TABS.map(({ key, label }) => {
          const isActive = privateTab === key;
          return (
            <TouchableOpacity
              key={key}
              style={[styles.tab, isActive && styles.tabActive]}
              onPress={() => selectPrivateTab(key)}
              activeOpacity={0.8}
              accessibilityRole="tab"
              aria-selected={isActive}
              testID={`private-tab-${key}`}
            >
              <Text style={[styles.tabText, isActive && styles.tabTextActive]}>{label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
      {privateTab === 'host' ? hostRoom : joinRoom}
    </View>
  );

  return (
    <Modal
      transparent
      animationType="fade"
      visible={visible}
      onRequestClose={handleClose}
      statusBarTranslucent
      navigationBarTranslucent
    >
      <View style={popupStyles.backdrop}>
        <PopInView style={[popupStyles.card, { width: cardWidth, maxHeight: isLandscape ? '94%' : '90%' }]}>
          <PopupHeader title="PLAY ONLINE" art={GLOBE} onClose={handleClose} testID="lobby-close-btn">
            {connection && (
              <View style={styles.connection}>
                <View style={[styles.connectionDot, { backgroundColor: connection.color }]} />
                <Text style={styles.connectionText}>{connection.label}</Text>
              </View>
            )}
          </PopupHeader>
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={[styles.content, isLandscape && styles.contentLandscape]}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            bounces={false}
          >
            {/* Not while a room is open: it would close the room, and push "Start Match" off the screen */}
            {!isInRoom && quickMatch}
            {privateRoom}
          </ScrollView>
        </PopInView>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  scroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  content: {
    gap: HUB_GAP,
    paddingHorizontal: POPUP_PADDING,
    paddingBottom: POPUP_PADDING,
  },
  contentLandscape: {
    flexDirection: 'row',
  },
  connection: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginRight: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: '#E3D6BD',
    backgroundColor: '#FFFFFF',
  },
  connectionDot: {
    width: 9,
    height: 9,
    borderRadius: 5,
  },
  connectionText: {
    ...FONT_LABEL,
    fontSize: 12,
    lineHeight: 15,
    color: COMIC_NAVY,
  },

  // Quick Match and Private Room
  hub: {
    gap: 10,
    padding: HUB_PADDING,
    borderRadius: 18,
    borderWidth: HUB_BORDER,
    borderBottomWidth: 4.5,
    borderColor: '#E3D6BD',
    backgroundColor: '#FFFFFF',
  },
  hubQuick: {
    borderColor: '#A5D9B7',
    backgroundColor: '#EFFBF3',
  },
  hubHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  hubIcon: {
    width: 42,
    height: 42,
    borderRadius: 13,
    borderWidth: 2,
    borderColor: COMIC_NAVY,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hubTitles: {
    flex: 1,
  },
  hubTitle: {
    ...FONT_DISPLAY,
    fontSize: 18,
    lineHeight: 22,
    color: COMIC_NAVY,
  },
  hubText: {
    ...FONT_BODY,
    fontSize: 13,
    lineHeight: 17,
    color: '#3B4A6B',
  },
  badge: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 10,
  },
  badgeText: {
    ...FONT_LABEL_HEAVY,
    fontSize: 12,
    lineHeight: 15,
    color: '#FFFFFF',
  },

  // Searching
  seats: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 12,
  },
  freeSeat: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: '#5DB47C',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchText: {
    ...FONT_LABEL,
    fontSize: 14,
    lineHeight: 18,
    color: COMIC_NAVY,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },

  // Create a room, or join one
  tabs: {
    flexDirection: 'row',
    gap: 6,
  },
  tab: {
    flex: 1,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    borderWidth: 2,
    borderBottomWidth: 3.5,
    borderColor: '#D9CDB6',
    backgroundColor: '#FFF8ED',
  },
  tabActive: {
    borderColor: COMIC_NAVY,
    backgroundColor: '#8B46D6',
  },
  tabText: {
    ...FONT_DISPLAY,
    fontSize: 14,
    lineHeight: 18,
    color: COMIC_NAVY,
  },
  tabTextActive: {
    color: '#FFFFFF',
  },
  label: {
    ...FONT_LABEL,
    fontSize: 13,
    lineHeight: 17,
    color: '#3B4A6B',
    textAlign: 'center',
  },
  codeRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 8,
  },
  codeDigit: {
    width: 48,
    height: 56,
    borderRadius: 13,
    borderWidth: 2.5,
    borderBottomWidth: 5,
    borderColor: COMIC_NAVY,
    backgroundColor: '#FFC629',
    alignItems: 'center',
    justifyContent: 'center',
  },
  codeDigitText: {
    ...FONT_DISPLAY,
    fontSize: 29,
    lineHeight: 35,
    color: COMIC_NAVY,
  },
  codeInput: {
    ...FONT_DISPLAY,
    height: 56,
    paddingVertical: 0,
    borderRadius: 14,
    borderWidth: 2.5,
    borderColor: COMIC_NAVY,
    backgroundColor: '#FFFFFF',
    fontSize: 28,
    letterSpacing: 12,
    color: COMIC_NAVY,
    textAlign: 'center',
  },
  player: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 13,
    borderWidth: 2,
    borderColor: '#E3D6BD',
    backgroundColor: '#FFF8ED',
  },
  playerName: {
    ...FONT_LABEL_HEAVY,
    flex: 1,
    fontSize: 14.5,
    lineHeight: 18,
    color: COMIC_NAVY,
  },
  waiting: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  waitingText: {
    ...FONT_LABEL,
    flexShrink: 1,
    fontSize: 13,
    lineHeight: 17,
    color: '#3B4A6B',
  },
});
