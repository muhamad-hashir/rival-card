// src/components/AvatarThrowTarget.tsx - A seat you can throw at: effects on the avatar, tap area and item tray
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Animated from 'react-native-reanimated';
import { THROW_ITEMS, THROW_TRAY } from '../constants/throwables';
import { hapticsService } from '../services/hapticsService';
import {
  getThrowGroup,
  getTopTrayBox,
  getTrayLayout,
  getTrayScroll,
  NO_TRAY_ROOM,
  TrayTapGuard,
  type SeatPlace,
  type ThrowStore,
} from '../utils/throwables';
import { AvatarIcon } from './AvatarIcon';
import type { Throwables } from './ThrowableLayer';
import { ThrowEffect, useShakeStyle, useSquashStyle } from './ThrowEffects';
import { THROWABLE_ART } from './throwableArt';
import { ArcadePressable } from './ui/ArcadePressable';

const INK_NAVY = '#0F1142';
/** Larger than the arrow you see, but every slot keeps more than half of itself for throwing. */
const ARROW_TAP_WIDTH = 52;
const ARROW_TAP_HEIGHT = 24;

function useCanThrowAt(store: ThrowStore, playerId: string): boolean {
  const getSnapshot = useCallback(() => store.canThrowAt(playerId), [store, playerId]);
  return useSyncExternalStore(store.subscribe, getSnapshot, getSnapshot);
}

/** Drop-in for AvatarIcon at the table: same size, plus what hits it and the small "ready to throw" badge. */
export const ThrowTargetAvatar: React.FC<{
  throwables: Throwables;
  playerId: string;
  avatarId?: string | null;
  size: number;
  place: SeatPlace;
  style?: ViewStyle;
}> = ({ throwables: { store, avatars }, playerId, avatarId, size, place, style }) => {
  const viewRef = useRef<React.ComponentRef<typeof View>>(null);
  const getSplats = useCallback(() => store.getSplats(playerId), [store, playerId]);
  const splats = useSyncExternalStore(store.subscribe, getSplats, getSplats);
  const isReady = useCanThrowAt(store, playerId);
  // Opponents shake together with their name, see ThrowSeatPressable
  const shakeStyle = useShakeStyle(store, place === 'me' ? playerId : '');
  const squashStyle = useSquashStyle(store, playerId);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    avatars.set(playerId, { view, place, size });
    return () => {
      if (avatars.get(playerId)?.view === view) avatars.delete(playerId);
    };
  }, [avatars, playerId, place, size]);

  return (
    <View ref={viewRef} collapsable={false} style={[{ width: size, height: size }, style]}>
      <Animated.View style={shakeStyle}>
        <Animated.View style={[{ transformOrigin: [size / 2, size, 0] }, squashStyle]}>
          <AvatarIcon avatarId={avatarId} size={size} />
        </Animated.View>
      </Animated.View>
      {isReady && (
        <View style={[styles.readyBadge, styles.aboveAvatar]} testID="throw-ready-badge">
          <Ionicons name="add" size={11} color={INK_NAVY} />
        </View>
      )}
      {splats.map((item) => (
        <ThrowEffect key={item.id} item={item} size={size} place={place} />
      ))}
    </View>
  );
};

/** The avatar and name part of an opponent's panel. A tap shows or hides the "+" button. */
export const ThrowSeatPressable: React.FC<{
  throwables: Throwables;
  playerId: string;
  /** True while the CATCH! button shows: a tap that just misses it must not open anything. */
  isBlocked: boolean;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}> = ({ throwables: { store }, playerId, isBlocked, style, children }) => {
  const isEnabled = useCanThrowAt(store, playerId) && !isBlocked;
  const shakeStyle = useShakeStyle(store, playerId);
  return (
    <Pressable
      disabled={!isEnabled}
      // Not a tap elsewhere: onPress decides whether the menu opens or closes
      onStartShouldSetResponderCapture={() => {
        if (isEnabled && store.getOpenSeatId() === playerId) store.keepMenuOpen();
        return false;
      }}
      accessible={isEnabled}
      accessibilityRole={isEnabled ? 'button' : undefined}
      accessibilityHint={isEnabled ? 'Shows the button to throw something at this player' : undefined}
      onPress={() => {
        void hapticsService.cardSelection();
        store.toggleMenu(playerId);
      }}
    >
      <Animated.View style={[style, shakeStyle]}>{children}</Animated.View>
    </Pressable>
  );
};

/**
 * A square of 2 by 2 slots. Arrows show where there is more: scroll there, or tap the arrow.
 *
 * What you see of an arrow stays in place and takes no touches. Its tap area lies in the scrolling part, because
 * a finger that starts there may also want to scroll. It covers the slots below, so a tap on an arrow never throws.
 */
const ItemTray: React.FC<{
  store: ThrowStore;
  playerId: string;
  playerName: string;
  cell: number;
  width: number;
  height: number;
}> = ({ store, playerId, playerName, cell, width, height }) => {
  const [guard] = useState(() => new TrayTapGuard(Date.now()));
  const [isAtStart, setIsAtStart] = useState(true);
  const [isAtEnd, setIsAtEnd] = useState(false);
  const canScroll = THROW_ITEMS.length > THROW_TRAY.perSide ** 2 || height < width;
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const offsetRef = useRef(0);
  /** Where a tap on an arrow is taking the tray. A second quick tap goes on from there. */
  const targetRef = useRef<number | null>(null);
  const [row, setRow] = useState(0);
  const [pressedArrow, setPressedArrow] = useState<'up' | 'down' | null>(null);
  const scroll = getTrayScroll(THROW_ITEMS.length, height);
  // The tray stops at whole rows, or at its end
  const restingAt = Math.min(row * (cell + THROW_TRAY.gap), scroll.end);
  const shownHeight = height - (THROW_TRAY.padding + THROW_TRAY.border) * 2;
  // In a low tray both arrows lie on the same row
  const arrowHeight = Math.min(ARROW_TAP_HEIGHT, shownHeight * 0.4);

  const renderArrowTapArea = (direction: 'up' | 'down') => (
    <Pressable
      onPressIn={() => setPressedArrow(direction)}
      onPressOut={() => setPressedArrow(null)}
      onPress={() => {
        void hapticsService.cardSelection();
        store.keepMenuOpen();
        const y = scroll.next(targetRef.current ?? offsetRef.current, direction);
        targetRef.current = y;
        scrollRef.current?.scrollTo({ y, animated: true });
      }}
      style={[
        styles.arrowTapArea,
        { height: arrowHeight, top: direction === 'up' ? restingAt : restingAt + shownHeight - arrowHeight },
      ]}
      accessibilityRole="button"
      accessibilityLabel={direction === 'up' ? 'Show the items before' : 'Show more items'}
      testID={`throw-scroll-${direction}`}
    />
  );
  return (
    <View
      style={[styles.tray, { width, height }]}
      testID="throw-tray"
      // Only listens, before the slots and the scrolling hear of the touch
      onStartShouldSetResponderCapture={() => {
        guard.touched(Date.now());
        return false;
      }}
    >
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={styles.trayItems}
        showsVerticalScrollIndicator={false}
        scrollEnabled={canScroll}
        // Stops at whole rows
        snapToInterval={cell + THROW_TRAY.gap}
        onScroll={({ nativeEvent: { contentOffset, contentSize, layoutMeasurement } }) => {
          guard.scrolled(Date.now());
          store.keepMenuOpen();
          offsetRef.current = contentOffset.y;
          setRow(Math.round(contentOffset.y / (cell + THROW_TRAY.gap)));
          setIsAtStart(contentOffset.y < cell / 2);
          setIsAtEnd(contentOffset.y + layoutMeasurement.height >= contentSize.height - cell / 2);
        }}
        scrollEventThrottle={50}
        // A finger takes over from an arrow
        onScrollBeginDrag={() => {
          targetRef.current = null;
        }}
        // The very end of a glide, which the throttle may swallow
        onMomentumScrollEnd={({ nativeEvent: { contentOffset } }) => {
          guard.scrolled(Date.now());
          targetRef.current = null;
          offsetRef.current = contentOffset.y;
        }}
      >
        {THROW_ITEMS.map(({ id, name }) => {
          const isLeft = store.hasItemLeft(id, playerId);
          const isFriendly = getThrowGroup(id) === 'friendly';
          return (
            <ArcadePressable
              key={id}
              inScrollView
              pressScale={0.9}
              disabled={!isLeft}
              onPress={() => {
                if (guard.mayThrow(Date.now())) store.throwAt(playerId, id);
              }}
              style={[
                styles.cell,
                isFriendly && styles.cellFriendly,
                { width: cell, height: cell },
                !isLeft && styles.cellUsedUp,
              ]}
              accessibilityRole="button"
              accessibilityLabel={isFriendly ? `Send ${name} to ${playerName}` : `Throw ${name} at ${playerName}`}
              testID={`throw-item-${id}`}
            >
              <Image
                source={THROWABLE_ART[id].item}
                fadeDuration={0}
                resizeMode="contain"
                style={[{ width: cell - 11, height: cell - 8 }, !isLeft && styles.itemUsedUp]}
              />
            </ArcadePressable>
          );
        })}
        {canScroll && !isAtStart && renderArrowTapArea('up')}
        {canScroll && !isAtEnd && renderArrowTapArea('down')}
      </ScrollView>
      {canScroll && !isAtStart && (
        <View
          pointerEvents="none"
          style={[styles.scrollHint, styles.scrollHintTop, pressedArrow === 'up' && styles.scrollHintPressed]}
        >
          <Ionicons name="chevron-up" size={14} color={pressedArrow === 'up' ? INK_NAVY : '#FACC15'} />
        </View>
      )}
      {canScroll && !isAtEnd && (
        <View
          pointerEvents="none"
          style={[styles.scrollHint, styles.scrollHintBottom, pressedArrow === 'down' && styles.scrollHintPressed]}
        >
          <Ionicons name="chevron-down" size={14} color={pressedArrow === 'down' ? INK_NAVY : '#FACC15'} />
        </View>
      )}
    </View>
  );
};

/** At a side seat the tray hangs over the face-down cards. */
const SideTray: React.FC<{ store: ThrowStore; playerId: string; playerName: string }> = (props) => {
  const viewRef = useRef<React.ComponentRef<typeof View>>(null);
  const windowHeight = useWindowDimensions().height;
  const [top, setTop] = useState(0);
  // After every redraw: the panel grows and shrinks with its cards, badges and timer
  useLayoutEffect(() => viewRef.current?.measureInWindow((_x, y) => setTop(y)));
  return (
    <View ref={viewRef} collapsable={false}>
      <ItemTray {...props} {...getTrayLayout(windowHeight - THROW_TRAY.keepFreeBelow - top)} />
    </View>
  );
};

/**
 * The "+" button and, at the side seats, the tray it opens. Both sit over the opponent's face-down cards, inside
 * that player's own panel, so they cover nothing else on the table. For the top seat see TopThrowTray.
 */
export const ThrowMenu: React.FC<{
  throwables: Throwables;
  playerId: string;
  playerName: string;
  place: 'side' | 'top';
  isBlocked: boolean;
}> = ({ throwables: { store }, playerId, playerName, place, isBlocked }) => {
  const getIsOpen = useCallback(() => store.getOpenSeatId() === playerId, [store, playerId]);
  const isOpen = useSyncExternalStore(store.subscribe, getIsOpen, getIsOpen);
  const isTrayOpen = useSyncExternalStore(store.subscribe, store.getIsTrayOpen, store.getIsTrayOpen);

  // The store closes it for good when CATCH! appears. This hides it in the very same frame
  if (!isOpen || isBlocked) return null;
  return (
    <View
      pointerEvents="box-none"
      // At a side seat the tray hangs from the top: with few cards the panel is shorter than the tray
      style={[styles.fill, styles.menuAnchor, isTrayOpen && place === 'side' && styles.menuAnchorTop]}
      onStartShouldSetResponderCapture={() => {
        store.keepMenuOpen();
        return false;
      }}
    >
      {isTrayOpen ? (
        place === 'side' && <SideTray store={store} playerId={playerId} playerName={playerName} />
      ) : (
        <ArcadePressable
          pressScale={0.9}
          onPress={() => {
            void hapticsService.cardSelection();
            store.openTray();
          }}
          hitSlop={4}
          style={styles.plusButton}
          accessibilityRole="button"
          accessibilityLabel={`Choose something to throw at ${playerName}`}
          testID="throw-plus-button"
        >
          <Ionicons name="add" size={28} color={INK_NAVY} />
        </ArcadePressable>
      )}
    </View>
  );
};

/**
 * The tray of the top player, to the left of their panel. It covers the whole table without catching touches,
 * because Android can lose touches on something that sticks out of its parent.
 */
export const TopThrowTray: React.FC<{
  throwables: Throwables;
  playerId: string;
  playerName: string;
  hasSideSeats: boolean;
  isBlocked: boolean;
}> = ({ throwables: { store }, playerId, playerName, hasSideSeats, isBlocked }) => {
  const [table, setTable] = useState({ width: 0, height: 0 });
  const getIsOpen = useCallback(() => store.getOpenSeatId() === playerId && store.getIsTrayOpen(), [store, playerId]);
  const isOpen = useSyncExternalStore(store.subscribe, getIsOpen, getIsOpen);
  const room = useSyncExternalStore(store.subscribe, store.getTopTrayRoom, store.getTopTrayRoom);
  const isShown = isOpen && !isBlocked && room !== null && table.width > 0;
  const { left, top, ...layout } = getTopTrayBox({ ...table, hasSideSeats }, room ?? NO_TRAY_ROOM);
  return (
    <View
      pointerEvents="box-none"
      style={[styles.fill, styles.topTrayLayer]}
      onLayout={({ nativeEvent: { layout } }) => setTable({ width: layout.width, height: layout.height })}
    >
      {isShown && (
        <View
          style={[styles.topTray, { left, top }]}
          onStartShouldSetResponderCapture={() => {
            store.keepMenuOpen();
            return false;
          }}
        >
          <ItemTray store={store} playerId={playerId} playerName={playerName} {...layout} />
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  fill: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  // Avatars have an elevation of up to 6, which Android would otherwise draw over the badge
  aboveAvatar: {
    zIndex: 2,
    elevation: 8,
  },
  readyBadge: {
    position: 'absolute',
    top: -3,
    right: -4,
    width: 16,
    height: 16,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FACC15',
    borderWidth: 1.5,
    borderColor: INK_NAVY,
  },
  menuAnchor: {
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 50,
    elevation: 12,
  },
  menuAnchorTop: {
    justifyContent: 'flex-start',
  },
  plusButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FACC15',
    borderWidth: 2.5,
    borderColor: INK_NAVY,
  },
  tray: {
    padding: THROW_TRAY.padding,
    backgroundColor: '#FEF6E9',
    borderWidth: THROW_TRAY.border,
    borderColor: INK_NAVY,
    borderRadius: 13,
  },
  // Same layer as the top seat: above the table, below the top bar and all popups
  topTrayLayer: {
    zIndex: 22,
  },
  topTray: {
    position: 'absolute',
  },
  trayItems: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: THROW_TRAY.gap,
  },
  scrollHint: {
    position: 'absolute',
    alignSelf: 'center',
    width: 30,
    height: 15,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: INK_NAVY,
  },
  scrollHintPressed: {
    backgroundColor: '#FACC15',
  },
  arrowTapArea: {
    position: 'absolute',
    left: (THROW_TRAY.cell * THROW_TRAY.perSide + THROW_TRAY.gap - ARROW_TAP_WIDTH) / 2,
    width: ARROW_TAP_WIDTH,
  },
  scrollHintTop: {
    top: 1,
  },
  scrollHintBottom: {
    bottom: 1,
  },
  cell: {
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FDE68A',
    borderWidth: 1.5,
    borderColor: '#F59E0B',
  },
  cellFriendly: {
    backgroundColor: '#FCE0EC',
    borderColor: '#F472A8',
  },
  // ArcadePressable sets the opacity of the slot itself, so only colors work here
  cellUsedUp: {
    backgroundColor: '#E2E4EA',
    borderColor: '#C3C7D1',
  },
  itemUsedUp: {
    opacity: 0.35,
  },
});
