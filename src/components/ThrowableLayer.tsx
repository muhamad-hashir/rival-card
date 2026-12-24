// src/components/ThrowableLayer.tsx - Items flying between seats
//
// Display only: it never receives touches and never touches the game state. It belongs inside the arena
// section, above the pile and below the side seats. The top seat, the hand, the top bar and all popups
// are drawn after that whole section, so the item always stays below them.
import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { hapticsService } from '../services/hapticsService';
import { multiplayerService } from '../services/multiplayerService';
import { soundService } from '../services/soundService';
import {
  getFlightPath,
  getMsUntil,
  getRestBox,
  getThrowFrame,
  getThrowItem,
  ThrowStore,
  type FlightPath,
  type Point,
  type SeatPlace,
  type Throw,
  type ThrowContext,
} from '../utils/throwables';
import { THROWABLE_ART } from './throwableArt';

type ViewRef = React.ComponentRef<typeof View>;

export interface SeatAvatar {
  view: ViewRef;
  place: SeatPlace;
  size: number;
}

export interface Throwables {
  store: ThrowStore;
  /** Avatars by player id, to find where a throw starts and lands. */
  avatars: Map<string, SeatAvatar>;
}

/** One per game screen. Follows the match and cleans up after itself when the screen closes. */
export function useThrowables({
  isDealing,
  isAllowed,
  isOnline,
  showIncoming,
  myId,
  seats,
  catchableIds,
}: Omit<ThrowContext, 'reduceMotion'> & { isDealing: boolean }): Throwables {
  const reduceMotion = useReducedMotion();
  const myIdRef = useRef(myId);
  myIdRef.current = myId;
  const [throwables] = useState<Throwables>(() => ({
    avatars: new Map(),
    store: new ThrowStore({
      onLaunch: (item) => {
        const { sound, fuse } = getThrowItem(item.item);
        // After the flight has started, because making a sound for the first time takes a moment
        setTimeout(() => soundService.prepareThrowSounds(fuse ? [fuse.sound, sound] : [sound]), 50);
      },
      onFuse: (item) => {
        const { fuse } = getThrowItem(item.item);
        if (fuse) void soundService.playThrowSound(fuse.sound);
      },
      onImpact: (hit) => {
        const { sound, haptic } = getThrowItem(hit.item);
        void soundService.playThrowSound(sound);
        if (hit.from === myIdRef.current || hit.to === myIdRef.current) void hapticsService.throwImpact(haptic);
      },
      onSend: (message) => void multiplayerService.broadcastThrow(message),
    }),
  }));
  const { store } = throwables;

  // The players array is new after every move; only who sits where matters here
  const catchableKey = catchableIds.join();
  const seatsKey = JSON.stringify(seats.map(({ id, isBot }) => ({ id, isBot: Boolean(isBot) })));
  useEffect(() => {
    store.setContext({
      isAllowed,
      isOnline,
      showIncoming,
      reduceMotion,
      myId,
      seats: JSON.parse(seatsKey),
      catchableIds: catchableKey.split(','),
    });
  }, [store, isAllowed, isOnline, showIncoming, reduceMotion, myId, seatsKey, catchableKey]);

  // Every match starts with a deal
  useEffect(() => {
    if (isDealing) store.resetMatch();
  }, [store, isDealing]);

  useEffect(() => {
    if (!isOnline) return;
    return multiplayerService.subscribeToThrows((payload) => store.receive(payload));
  }, [store, isOnline]);

  useEffect(() => () => store.resetMatch(), [store]);

  return throwables;
}

function measureCenter(view: ViewRef | null | undefined): Promise<Point & { left: number; top: number }> {
  return new Promise((resolve, reject) => {
    if (!view) return reject(new Error('Seat is not on screen'));
    view.measureInWindow((left, top, width, height) =>
      resolve({ left, top, x: left + width / 2, y: top + height / 2 })
    );
  });
}

const FlyingItem: React.FC<{
  item: Throw;
  avatars: Map<string, SeatAvatar>;
  layerRef: React.RefObject<ViewRef | null>;
}> = ({ item, avatars, layerRef }) => {
  const config = getThrowItem(item.item);
  const { size, flight } = config;
  const { width, height } = size;
  const { spins } = flight;
  const progress = useSharedValue(0);
  const path = useSharedValue<FlightPath | null>(null);
  const endScale = useSharedValue<number | undefined>(undefined);

  useEffect(() => {
    let isMounted = true;
    // One step later, when seats drawn after this layer have reported their avatars too
    Promise.resolve()
      .then(() =>
        Promise.all([
          measureCenter(layerRef.current),
          measureCenter(avatars.get(item.from)?.view),
          measureCenter(avatars.get(item.to)?.view),
        ])
      )
      .then(([layer, from, to]) => {
        if (!isMounted) return;
        const target = { x: to.x, y: to.y };
        const seat = avatars.get(item.to);
        // Some items do not vanish into the avatar, but come to rest beside it or on it
        const rest = seat && getRestBox(config, seat.place, seat.size);
        if (rest) {
          endScale.value = rest.width / width;
          target.x = to.left + rest.left + rest.width / 2;
          target.y = to.top + rest.top + rest.height / 2;
        }
        const { start, bend, end } = getFlightPath(from, target, layer.x, flight.height);
        const toLayer = ({ x, y }: Point): Point => ({ x: x - layer.left, y: y - layer.top });
        path.value = { start: toLayer(start), bend: toLayer(bend), end: toLayer(end) };
        progress.value = withTiming(1, { duration: getMsUntil(item, item.flightMs), easing: Easing.linear });
      })
      // Without both seats there is nothing to fly between; the splat still shows
      .catch(() => {});
    return () => {
      isMounted = false;
      cancelAnimation(progress);
    };
  }, [avatars, item, layerRef, path, progress, endScale, config, flight, width]);

  const flightStyle = useAnimatedStyle(() => {
    if (!path.value) return { opacity: 0, transform: [] };
    const frame = getThrowFrame(path.value, progress.value, spins, endScale.value);
    return {
      opacity: frame.opacity,
      transform: [
        { translateX: frame.x - width / 2 },
        { translateY: frame.y - height / 2 },
        { scale: frame.scale },
        { rotate: `${frame.rotation}deg` },
      ],
    };
  });

  return (
    <Animated.View style={[styles.item, flightStyle]}>
      <Image source={THROWABLE_ART[item.item].item} style={{ width, height }} fadeDuration={0} />
    </Animated.View>
  );
};

export const ThrowableLayer: React.FC<{ throwables: Throwables }> = React.memo(function ThrowableLayer({
  throwables: { store, avatars },
}) {
  const flights = useSyncExternalStore(store.subscribe, store.getFlights, store.getFlights);
  const layerRef = useRef<ViewRef>(null);
  return (
    <View
      ref={layerRef}
      collapsable={false}
      pointerEvents="none"
      style={styles.layer}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID="throwable-layer"
    >
      {flights.map((item) => (
        <FlyingItem key={item.id} item={item} avatars={avatars} layerRef={layerRef} />
      ))}
    </View>
  );
});

const styles = StyleSheet.create({
  layer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    // The pile's table is 10 and the side seats are 15
    zIndex: 12,
  },
  item: {
    position: 'absolute',
    top: 0,
    left: 0,
  },
});
