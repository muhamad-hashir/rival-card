// src/components/Dealing.tsx - Cards dealt from the deck to every seat, drawn on the UI thread
//
// The hands are on the table from the start, but each card stays invisible until its flight has landed.
// Nothing here changes the match: when the deal is over, `onDone` tells the screen.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import type { ImageSourcePropType, StyleProp, TextStyle, ViewStyle } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  ReduceMotion,
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import type { SharedValue } from 'react-native-reanimated';
import { HAND_CARD_TOP } from '../utils/boardLayout';
import {
  DEAL_CARD_HEIGHT,
  DEAL_CARD_WIDTH,
  DEAL_LEAD_MS,
  DEAL_POOL_SIZE,
  DEAL_ROUNDS,
  DEAL_STEP_MS,
  DEAL_FLIGHT_MS,
  TABLE_WAIT_LIMIT_MS,
  getDealDurationMs,
  getDealFrame,
  getDealtCount,
  getPoolFlight,
} from '../utils/dealing';
import type { DealPath } from '../utils/dealing';

const HAND_CARD_SCALE = 62 / DEAL_CARD_WIDTH;
const SMALL_CARD_SCALE = 34 / DEAL_CARD_WIDTH;
/** From the top of a hand card to its middle. */
const HAND_CARD_MIDDLE = 2 + 45;
const MEASURE_LIMIT_MS = 150;

type ViewNode = React.ComponentRef<typeof View>;

interface Place {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface CardSpot {
  node: ViewNode;
  rotation: number;
}

export interface Deal {
  clock: SharedValue<number>;
  deckRef: React.RefObject<ViewNode | null>;
  handRef: React.RefObject<ViewNode | null>;
  /** Face-down cards on the table, by player and position. */
  spots: Map<string, CardSpot>;
}

export function useDeal(): Deal {
  const clock = useSharedValue(0);
  const deckRef = useRef<ViewNode | null>(null);
  const handRef = useRef<ViewNode | null>(null);
  return useMemo(() => ({ clock, deckRef, handRef, spots: new Map() }), [clock]);
}

function measure(node: ViewNode | null | undefined): Promise<Place | null> {
  return new Promise((resolve) => {
    if (!node) return resolve(null);
    const limit = setTimeout(() => resolve(null), MEASURE_LIMIT_MS);
    node.measureInWindow((x, y, width, height) => {
      clearTimeout(limit);
      resolve(Number.isFinite(x) && Number.isFinite(y) && width > 0 ? { x, y, width, height } : null);
    });
  });
}

interface DealtCardProps {
  deal: Deal;
  playerId: string;
  index: number;
  rotation: number;
  /** Moment on the clock at which the card lands. Null: not dealing, the card is simply there. */
  landMs: number | null;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}

/** A face-down card on the table that appears when its flight has landed. */
export const DealtCard: React.FC<DealtCardProps> = ({ deal, playerId, index, rotation, landMs, style, children }) => {
  const { clock, spots } = deal;
  const ref = useRef<ViewNode | null>(null);
  useEffect(() => {
    const key = `${playerId}:${index}`;
    if (ref.current) spots.set(key, { node: ref.current, rotation });
    return () => {
      spots.delete(key);
    };
  }, [spots, playerId, index, rotation]);

  const appear = useAnimatedStyle(() => ({ opacity: landMs === null || clock.value >= landMs ? 1 : 0 }));
  return (
    <Animated.View ref={ref as any} style={[style, appear]}>
      {children}
    </Animated.View>
  );
};

interface DealtCountProps {
  deal: Deal;
  isDealing: boolean;
  seat: number;
  playerCount: number;
  /** Shown when the deal is over. */
  count: number;
  format?: (count: number) => string;
  style?: StyleProp<TextStyle>;
}

/** Number of cards in a hand. Counts along with the deal without drawing anything else again. */
export const DealtCount: React.FC<DealtCountProps> = ({ deal, isDealing, seat, playerCount, count, format, style }) => {
  const { clock } = deal;
  const [dealt, setDealt] = useState(0);
  useAnimatedReaction(
    () => (isDealing ? getDealtCount(clock.value, seat, playerCount) : -1),
    (now, before) => {
      if (now !== before && now >= 0) runOnJS(setDealt)(now);
    },
    [isDealing, seat, playerCount]
  );
  const shown = isDealing ? Math.min(dealt, count) : count;
  return <Text style={style}>{format ? format(shown) : shown}</Text>;
};

interface DealingLayerProps {
  deal: Deal;
  /** A new number starts a new deal. */
  dealId: number;
  players: { id: string }[];
  myPlayerId: string;
  /** Offset of each of the player's cards from the middle of the hand. */
  handSlots: number[];
  cardBackImage: ImageSourcePropType;
  windowWidth: number;
  windowHeight: number;
  onCardLanded: () => void;
  onDone: (dealId: number) => void;
}

/** Mounted only while dealing. */
export const DealingLayer: React.FC<DealingLayerProps> = (props) => {
  const { deal, dealId, players, cardBackImage } = props;
  const { clock } = deal;
  const paths = useSharedValue<DealPath[]>([]);
  const layerRef = useRef<ViewNode | null>(null);
  const isStill = useReducedMotion();
  const playerCount = players.length;

  const latest = useRef(props);
  latest.current = props;

  useEffect(() => {
    let isActive = true;
    const done = () => latest.current.onDone(dealId);

    const start = async () => {
      // A match opens while the phone turns to landscape. The table must be in its final place first:
      // its cards are where the flights end.
      const startedAt = Date.now();
      let size = '';
      let steadySince = startedAt;
      while (isActive && Date.now() - startedAt < TABLE_WAIT_LIMIT_MS) {
        await new Promise((resolve) => setTimeout(resolve, 40));
        const { windowWidth: width, windowHeight: height } = latest.current;
        if (size !== `${width}x${height}`) {
          size = `${width}x${height}`;
          steadySince = Date.now();
        }
        const isLandscape = width > height;
        if (Date.now() - steadySince >= (isLandscape ? 80 : 600)) break;
      }
      if (!isActive) return;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const { players: seats, myPlayerId, handSlots, windowWidth, windowHeight } = latest.current;
      const spotKeys = [...deal.spots.keys()];
      const [layer, deck, hand, ...spotPlaces] = await Promise.all([
        measure(layerRef.current),
        measure(deal.deckRef.current),
        measure(deal.handRef.current),
        ...spotKeys.map((key) => measure(deal.spots.get(key)?.node)),
      ]);
      if (!isActive) return;

      const left = layer?.x ?? 0;
      const top = layer?.y ?? 0;
      const from = deck
        ? { x: deck.x + deck.width / 2 - left, y: deck.y + deck.height / 2 - top }
        : { x: windowWidth / 2 - 65, y: windowHeight * 0.44 };
      const handMiddle = hand
        ? { x: hand.x + hand.width / 2 - left, y: hand.y + HAND_CARD_TOP + HAND_CARD_MIDDLE - top }
        : { x: windowWidth / 2, y: windowHeight - 47 };

      const next: DealPath[] = [];
      for (let round = 0; round < DEAL_ROUNDS; round++) {
        for (const seat of seats) {
          const path = { startX: from.x, startY: from.y };
          if (seat.id === myPlayerId) {
            const slot = handSlots[Math.min(round, handSlots.length - 1)] ?? 0;
            next.push({
              ...path,
              targetX: handMiddle.x + slot,
              targetY: handMiddle.y,
              targetScale: HAND_CARD_SCALE,
              targetRotation: 0,
              isTurned: true,
            });
            continue;
          }
          // A small fan shows fewer cards than are dealt: the others land on its last card
          let index = round;
          while (index > 0 && !deal.spots.has(`${seat.id}:${index}`)) index--;
          const key = `${seat.id}:${index}`;
          const place = spotPlaces[spotKeys.indexOf(key)];
          next.push({
            ...path,
            targetX: place ? place.x + place.width / 2 - left : windowWidth / 2,
            targetY: place ? place.y + place.height / 2 - top : 65,
            targetScale: SMALL_CARD_SCALE,
            targetRotation: deal.spots.get(key)?.rotation ?? 0,
            isTurned: false,
          });
        }
      }
      paths.value = next;

      const duration = getDealDurationMs(seats.length);
      clock.value = 0;
      // Also with reduced motion: every phone in an online match needs the same time
      clock.value = withDelay(
        DEAL_LEAD_MS,
        withTiming(
          duration,
          { duration, easing: Easing.linear, reduceMotion: ReduceMotion.Never },
          (finished) => {
            if (finished) runOnJS(done)();
          }
        ),
        ReduceMotion.Never
      );
    };
    void start();

    return () => {
      isActive = false;
      cancelAnimation(clock);
    };
  }, [deal, dealId, clock, paths]);

  const playLanding = () => latest.current.onCardLanded();
  useAnimatedReaction(
    () => Math.floor((clock.value - DEAL_FLIGHT_MS) / DEAL_STEP_MS),
    (landed, before) => {
      if (before !== null && landed > before && landed >= 0 && landed < DEAL_ROUNDS * playerCount) {
        runOnJS(playLanding)();
      }
    },
    [playerCount]
  );

  return (
    <View ref={layerRef} style={styles.layer} pointerEvents="none" collapsable={false}>
      {!isStill &&
        Array.from({ length: DEAL_POOL_SIZE }, (_, view) => (
          <DealtFlight key={view} view={view} clock={clock} paths={paths} image={cardBackImage} />
        ))}
    </View>
  );
};

interface DealtFlightProps {
  view: number;
  clock: SharedValue<number>;
  paths: SharedValue<DealPath[]>;
  image: ImageSourcePropType;
}

const DealtFlight: React.FC<DealtFlightProps> = React.memo(({ view, clock, paths, image }) => {
  // Transform and opacity only, and no shadow: cheap phones draw this without layout work
  const flight = useAnimatedStyle(() => {
    const now = getPoolFlight(view, clock.value, paths.value.length);
    if (!now) {
      return {
        opacity: 0,
        transform: [{ translateX: 0 }, { translateY: 0 }, { rotateZ: '0deg' }, { scale: 1 }, { scaleX: 1 }],
      };
    }
    const frame = getDealFrame(paths.value[now.flight], now.progress);
    return {
      opacity: 1,
      transform: [
        { translateX: frame.translateX },
        { translateY: frame.translateY },
        { rotateZ: `${frame.rotation}deg` },
        { scale: frame.scale },
        { scaleX: frame.scaleX },
      ],
    };
  });
  return (
    <Animated.View style={[styles.card, flight]}>
      <Image source={image} style={styles.cardBack} resizeMode="cover" fadeDuration={0} />
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  layer: {
    ...StyleSheet.absoluteFill,
    zIndex: 9999,
  },
  card: {
    position: 'absolute',
    left: -DEAL_CARD_WIDTH / 2,
    top: -DEAL_CARD_HEIGHT / 2,
    width: DEAL_CARD_WIDTH,
    height: DEAL_CARD_HEIGHT,
    borderRadius: 9,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.7)',
    overflow: 'hidden',
    backgroundColor: '#0F172A',
  },
  cardBack: {
    width: '100%',
    height: '100%',
  },
});
