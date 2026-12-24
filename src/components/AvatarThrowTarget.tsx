// src/components/AvatarThrowTarget.tsx - A seat you can throw at: splat on the avatar, tap area and item tray
import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Animated, {
  cancelAnimation,
  Easing,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import { THROW_ITEMS, THROW_TIMING } from '../constants/throwables';
import { hapticsService } from '../services/hapticsService';
import { getSplatBox, type SeatPlace, type Throw, type ThrowStore } from '../utils/throwables';
import { AvatarIcon } from './AvatarIcon';
import type { Throwables } from './ThrowableLayer';
import { THROWABLE_ART } from './throwableArt';
import { ArcadePressable } from './ui/ArcadePressable';

const INK_NAVY = '#0F1142';
/** Where the drip hangs from, as a share of the picture height: behind the middle of the yolk. */
const DRIP_ORIGIN = 15.5 / 36;
/** The drip starts this long, just showing below the yolk, and stretches to its full length. */
const DRIP_START = 0.55;

const Splat: React.FC<{ item: Throw; size: number; place: SeatPlace }> = ({ item, size, place }) => {
  const reduceMotion = useReducedMotion();
  const progress = useSharedValue(0);

  useEffect(() => {
    if (reduceMotion) return;
    // Waits for the item on the UI thread, so a busy phone cannot separate the two
    progress.value = withDelay(
      item.flightMs,
      withTiming(1, { duration: THROW_TIMING.splatMs, easing: Easing.linear })
    );
    return () => cancelAnimation(progress);
  }, [item, progress, reduceMotion]);

  // The scale never goes above 1, so the splat stays inside its box while it wobbles
  const splatStyle = useAnimatedStyle(() => ({
    opacity: reduceMotion ? 1 : interpolate(progress.value, [0, 0.001, 0.8, 1], [0, 1, 1, 0]),
    transform: [
      { scale: reduceMotion ? 1 : interpolate(progress.value, [0, 0.05, 0.09, 0.13, 1], [0.3, 1, 0.9, 1, 1]) },
    ],
  }));
  const dripStyle = useAnimatedStyle(() => ({
    transform: [
      { scaleY: reduceMotion ? 1 : interpolate(progress.value, [0, 0.08, 0.6, 1], [DRIP_START, DRIP_START, 0.96, 1]) },
    ],
  }));

  const art = THROWABLE_ART[item.item];
  const box = getSplatBox(place, size);
  const picture = { width: box.width, height: box.height };
  return (
    <Animated.View pointerEvents="none" style={[styles.splat, styles.aboveAvatar, box, splatStyle]}>
      <Image source={art.splat} fadeDuration={0} style={[styles.layer, picture]} />
      <Animated.View
        style={[styles.layer, picture, { transformOrigin: [box.width / 2, box.height * DRIP_ORIGIN, 0] }, dripStyle]}
      >
        <Image source={art.drip} fadeDuration={0} style={picture} />
      </Animated.View>
      <Image source={art.top} fadeDuration={0} style={[styles.layer, picture]} />
    </Animated.View>
  );
};

function useCanThrowAt(store: ThrowStore, playerId: string): boolean {
  const getSnapshot = useCallback(() => store.canThrowAt(playerId), [store, playerId]);
  return useSyncExternalStore(store.subscribe, getSnapshot, getSnapshot);
}

/** Drop-in for AvatarIcon at the table: same size, plus the splat and the small "ready to throw" badge. */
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

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    avatars.set(playerId, view);
    return () => {
      if (avatars.get(playerId) === view) avatars.delete(playerId);
    };
  }, [avatars, playerId]);

  return (
    <View ref={viewRef} collapsable={false} style={[{ width: size, height: size }, style]}>
      <AvatarIcon avatarId={avatarId} size={size} />
      {isReady && (
        <Image
          source={THROWABLE_ART[THROW_ITEMS[0].id].item}
          fadeDuration={0}
          style={[styles.readyBadge, styles.aboveAvatar]}
        />
      )}
      {splats.map((item) => (
        <Splat key={item.id} item={item} size={size} place={place} />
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
  return (
    <Pressable
      style={style}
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
      {children}
    </Pressable>
  );
};

// Two columns just fit the 86 wide side panel
const CELL_SIZE = 36;
const CELL_GAP = 3;
const TRAY_PADDING = 3;
const TRAY_BORDER = 2;
const getTrayWidth = (columns: number) =>
  columns * CELL_SIZE + (columns - 1) * CELL_GAP + (TRAY_PADDING + TRAY_BORDER) * 2;

const ItemTray: React.FC<{
  store: ThrowStore;
  playerId: string;
  playerName: string;
  place: 'side' | 'top';
}> = ({ store, playerId, playerName, place }) => {
  const [openedAtMs] = useState(() => Date.now());
  // Side panels are narrow and tall, the top panel is wide and low. More items than fit can be scrolled to
  const isRow = place === 'top';
  const columns = Math.min(THROW_ITEMS.length, isRow ? 3 : 2);
  return (
    <View style={[styles.tray, { width: getTrayWidth(columns) }]} testID="throw-tray">
      <ScrollView
        horizontal={isRow}
        style={styles.trayScroll}
        contentContainerStyle={[styles.trayItems, !isRow && styles.trayGrid]}
        showsHorizontalScrollIndicator={false}
        showsVerticalScrollIndicator={false}
        onScroll={store.keepMenuOpen}
        scrollEventThrottle={200}
      >
        {THROW_ITEMS.map(({ id, name }) => (
          <ArcadePressable
            key={id}
            inScrollView
            pressScale={0.9}
            onPress={() => {
              if (Date.now() - openedAtMs >= THROW_TIMING.trayGuardMs) store.throwAt(playerId, id);
            }}
            style={styles.cell}
            accessibilityRole="button"
            accessibilityLabel={`Throw ${name} at ${playerName}`}
            testID={`throw-item-${id}`}
          >
            <Image source={THROWABLE_ART[id].item} fadeDuration={0} resizeMode="contain" style={styles.cellImage} />
          </ArcadePressable>
        ))}
      </ScrollView>
    </View>
  );
};

/**
 * The "+" button and the tray it opens. Both sit over the opponent's face-down cards, inside that player's own
 * panel, so they cover nothing else on the table.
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

  useEffect(() => {
    if (isOpen && isBlocked) store.closeMenu();
  }, [isOpen, isBlocked, store]);

  if (!isOpen || isBlocked) return null;
  return (
    <View
      pointerEvents="box-none"
      style={[styles.fill, styles.menuAnchor]}
      onStartShouldSetResponderCapture={() => {
        store.keepMenuOpen();
        return false;
      }}
    >
      {isTrayOpen ? (
        <ItemTray store={store} playerId={playerId} playerName={playerName} place={place} />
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

const styles = StyleSheet.create({
  fill: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  // Avatars have an elevation of up to 6, which Android would otherwise draw over the splat
  aboveAvatar: {
    zIndex: 2,
    elevation: 8,
  },
  splat: {
    position: 'absolute',
  },
  layer: {
    position: 'absolute',
    top: 0,
    left: 0,
  },
  readyBadge: {
    position: 'absolute',
    top: -3,
    right: -4,
    width: 13,
    height: 16,
  },
  menuAnchor: {
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 50,
    elevation: 12,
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
    maxHeight: '100%',
    padding: TRAY_PADDING,
    backgroundColor: '#FEF6E9',
    borderWidth: TRAY_BORDER,
    borderColor: INK_NAVY,
    borderRadius: 13,
  },
  trayScroll: {
    flexGrow: 0,
  },
  trayItems: {
    gap: CELL_GAP,
  },
  trayGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  cell: {
    width: CELL_SIZE,
    height: CELL_SIZE,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FDE68A',
    borderWidth: 1.5,
    borderColor: '#F59E0B',
  },
  cellImage: {
    width: 26,
    height: 30,
  },
});
