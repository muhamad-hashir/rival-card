// src/components/DiscardPile.tsx - Discard pile that shows each played card flying in
//
// Display only: it reads game state that is already saved and has no way to call back into the
// game. If a flight is interrupted, the pile simply shows the real top card. Landing effects (shake,
// stamp, colour pulse, vibration) start only once a saved card has landed.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { CardView } from './CardView';
import { ColorPulse, SkipStamp } from './PileEffects';
import { hapticsService } from '../services/hapticsService';
import { COLOR_HEX } from '../types';
import type { Card, Player, StandardColor } from '../types';
import { FONT_LABEL } from '../styles/typography';
import { getPileEffects, PILE_SHAKE_OFFSETS, PILE_SHAKE_STEP_MS } from '../utils/pileEffects';
import {
  advancePileView,
  getFlightPath,
  getFlightStart,
  getPlayedCardFrame,
  LANDING_BOUNCE,
  PILE_TOP_ROTATION,
  PLAYED_CARD_FLIGHT_FAILSAFE_MS,
  PLAYED_CARD_FLIGHT_MS,
  settledPileView,
} from '../utils/playedCardFlight';
import type { DragRelease, FlightStart, PileInput, PlayedCardFlight } from '../utils/playedCardFlight';

/** Pre-blurred, so the soft edge costs nothing to draw on slow phones. */
const CARD_SHADOW = require('../../assets/effects/card_shadow.png');

interface FlightProps {
  flight: PlayedCardFlight;
  activeColor: StandardColor;
  getStart: (flight: PlayedCardFlight) => FlightStart;
  onLanded: (flightId: string) => void;
}

const FlyingPlayedCard: React.FC<FlightProps> = ({ flight, activeColor, getStart, onLanded }) => {
  const [path] = useState(() => getFlightPath(flight.seat, getStart(flight)));
  const progress = useSharedValue(0);

  useEffect(() => {
    progress.value = withTiming(
      1,
      { duration: PLAYED_CARD_FLIGHT_MS, easing: Easing.linear },
      (finished) => {
        if (finished) runOnJS(onLanded)(flight.id);
      }
    );
  }, [flight.id, onLanded, progress]);

  const animatedStyle = useAnimatedStyle(() => {
    const frame = getPlayedCardFrame(path, progress.value);
    return {
      transform: [
        { translateX: frame.translateX },
        { translateY: frame.translateY },
        { rotate: `${frame.rotation}deg` },
        { scale: frame.scale },
      ],
    };
  });

  // Moves with the card and drops further below it the higher the card is
  const shadowStyle = useAnimatedStyle(() => {
    const frame = getPlayedCardFrame(path, progress.value);
    return {
      opacity: frame.shadowOpacity,
      transform: [{ translateY: frame.shadowOffset }, { scale: frame.shadowScale }],
    };
  });

  return (
    <Animated.View pointerEvents="none" style={[styles.layerCard, styles.flyingLayer, animatedStyle]}>
      <Animated.Image source={CARD_SHADOW} fadeDuration={0} style={[styles.shadow, shadowStyle]} />
      {flight.cards.map((card, index) => (
        <View
          key={card.id}
          style={[styles.layerCard, index < flight.cards.length - 1 && styles.pairUnderCard]}
        >
          <CardView card={card} size="large" disabled isPlayable={false} activeColor={activeColor} style={OPAQUE} />
        </View>
      ))}
    </Animated.View>
  );
};

export interface DiscardPileProps {
  discardPile: Card[];
  activeColor: StandardColor;
  players: Player[];
  isDealing: boolean;
  isGameOver: boolean;
  /** True while a wild card's colour is still being chosen; the colour pulse waits for it. */
  isColorPending: boolean;
  bottomPlayerId: string;
  leftPlayerId: string | null;
  rightPlayerId: string | null;
  dragReleaseRef: React.RefObject<DragRelease | null>;
}

export const DiscardPile: React.FC<DiscardPileProps> = React.memo(({
  discardPile,
  activeColor,
  players,
  isDealing,
  isGameOver,
  isColorPending,
  bottomPlayerId,
  leftPlayerId,
  rightPlayerId,
  dragReleaseRef,
}) => {
  const { width, height } = useWindowDimensions();
  const pileRef = useRef<React.ComponentRef<typeof View>>(null);
  const pileCenterRef = useRef<{ x: number; y: number } | null>(null);

  const input: PileInput = {
    discardPile,
    activeColor,
    players,
    isDealing,
    isGameOver,
    seats: { bottomId: bottomPlayerId, leftId: leftPlayerId, rightId: rightPlayerId },
  };
  const [storedView, setView] = useState(() => settledPileView(input));
  let view = storedView;
  const shown = storedView.input;
  // Derived during render so a new top card never flashes on the pile before its flight begins
  if (
    shown.discardPile !== discardPile ||
    shown.players !== players ||
    shown.activeColor !== activeColor ||
    shown.isDealing !== isDealing ||
    shown.isGameOver !== isGameOver ||
    shown.seats.bottomId !== bottomPlayerId ||
    shown.seats.leftId !== leftPlayerId ||
    shown.seats.rightId !== rightPlayerId
  ) {
    view = advancePileView(storedView, input);
    setView(view);
  }

  // The last card that landed from a flight. `count` restarts effects for every landing.
  const [landing, setLanding] = useState<{ card: Card; count: number } | null>(null);
  const airborneRef = useRef<PlayedCardFlight | null>(null);

  const handleLanded = useCallback((flightId: string) => {
    const landed = airborneRef.current;
    if (landed?.id !== flightId) return;
    airborneRef.current = null;
    void hapticsService.cardSnap();
    setLanding((previous) => ({
      card: landed.cards[landed.cards.length - 1],
      count: (previous?.count ?? 0) + 1,
    }));
    setView((current) =>
      current.flight?.id === flightId ? settledPileView(current.input) : current
    );
  }, []);

  const flight = view.flight;
  const flightId = flight?.id ?? null;
  useEffect(() => {
    airborneRef.current = flight;
    if (!flightId) return;
    const failsafe = setTimeout(() => handleLanded(flightId), PLAYED_CARD_FLIGHT_FAILSAFE_MS);
    return () => clearTimeout(failsafe);
    // Keyed by id: a flight never changes once it has started
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flightId, handleLanded]);

  const shakeX = useSharedValue(0);
  useEffect(() => {
    if (!landing || !getPileEffects(landing.card).shake) return;
    const step = (x: number) => withTiming(x, { duration: PILE_SHAKE_STEP_MS });
    const [first, ...rest] = PILE_SHAKE_OFFSETS;
    shakeX.value = withSequence(step(first), ...rest.map(step));
    return () => {
      shakeX.value = 0;
    };
  }, [landing, shakeX]);
  const shakeStyle = useAnimatedStyle(() => ({ transform: [{ translateX: shakeX.value }] }));

  const landingScale = useSharedValue(1);
  useEffect(() => {
    if (!landing) return;
    const [first, ...rest] = LANDING_BOUNCE.map((step) =>
      withTiming(step.scale, { duration: step.ms, easing: Easing.out(Easing.quad) })
    );
    landingScale.value = withSequence(first, ...rest);
    return () => {
      landingScale.value = 1;
    };
  }, [landing, landingScale]);
  const topCardStyle = useAnimatedStyle(() => ({ transform: [{ scale: landingScale.value }] }));

  const topId = discardPile[discardPile.length - 1]?.id;
  useEffect(() => {
    pileRef.current?.measureInWindow((x, y, w, h) => {
      const center = { x: x + w / 2, y: y + h / 2 };
      const isOnScreen = w > 0 && center.x > 0 && center.x < width && center.y > 0 && center.y < height;
      pileCenterRef.current = isOnScreen ? center : null;
    });
  }, [topId, isDealing, width, height]);

  const getStart = useCallback(
    (flight: PlayedCardFlight) =>
      getFlightStart(flight, { width, height }, pileCenterRef.current, dragReleaseRef.current),
    [width, height, dragReleaseRef]
  );

  const layerCount = view.layers.length;
  if (layerCount === 0 && !view.flight) {
    return (
      <View style={styles.pileAnchor}>
        <View style={styles.emptyDiscard}>
          <Text style={styles.emptyDiscardText}>Empty</Text>
        </View>
      </View>
    );
  }

  // Effects belong to the card on top; the next play clears them straight away
  const activeEffects =
    landing && !flight && !isDealing && landing.card.id === topId ? getPileEffects(landing.card) : null;

  const flyingCard = view.flight && (
    <FlyingPlayedCard
      key={`flight_${view.flight.id}`}
      flight={view.flight}
      activeColor={activeColor}
      getStart={getStart}
      onLanded={handleLanded}
    />
  );
  // The draw deck covers the pile's left edge; a card arriving over it must not slide underneath
  const isAboveDeck = view.flight?.seat === 'left';

  return (
    <>
      <View style={styles.pileAnchor}>
        <View ref={pileRef} collapsable={false} style={styles.stackContainer}>
          {activeEffects?.colorPulse && !isColorPending && (
            <ColorPulse key={`pulse_${landing?.count}`} color={COLOR_HEX[activeColor]} />
          )}
          <Animated.View style={[styles.layerCard, styles.settledLayers, shakeStyle]}>
            {view.layers.map((card, index) => {
              const depth = layerCount - 1 - index;
              return (
                <View
                  key={card.id}
                  style={[
                    styles.layerCard,
                    depth === 0 ? styles.layerTop : depth === 1 ? styles.layerMinus1 : styles.layerMinus2,
                  ]}
                >
                  <Animated.View style={depth === 0 ? topCardStyle : undefined}>
                    <CardView
                      card={card}
                      size="large"
                      disabled
                      isPlayable={false}
                      activeColor={depth === 0 ? view.layersColor : undefined}
                      style={OPAQUE}
                    />
                  </Animated.View>
                </View>
              );
            })}
          </Animated.View>
          {activeEffects?.skipStamp && <SkipStamp key={`skip_${landing?.count}`} />}
          {!isAboveDeck && flyingCard}
        </View>
      </View>
      {isAboveDeck && (
        <View pointerEvents="none" style={styles.aboveDeckAnchor}>
          {flyingCard}
        </View>
      )}
    </>
  );
});

const OPAQUE = { opacity: 1 };

const styles = StyleSheet.create({
  pileAnchor: {
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
    overflow: 'visible',
  },
  // Exactly over the pile, but above the draw deck (zIndex 15). Without insets the table centres it
  // like the pile itself; percentages would be off by the table's padding on native.
  aboveDeckAnchor: {
    position: 'absolute',
    width: 78,
    height: 114,
    zIndex: 16,
  },
  stackContainer: {
    width: 78,
    height: 114,
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.45,
    shadowRadius: 7,
    elevation: 8,
  },
  layerCard: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 78,
    height: 114,
  },
  layerMinus2: {
    zIndex: 1,
    opacity: 0.88,
    transform: [{ rotate: '-7deg' }, { translateX: -5 }, { translateY: 2 }],
  },
  layerMinus1: {
    zIndex: 2,
    opacity: 0.95,
    transform: [{ rotate: '5deg' }, { translateX: 5 }, { translateY: -3 }],
  },
  layerTop: {
    zIndex: 3,
    transform: [{ rotate: `${PILE_TOP_ROTATION}deg` }],
  },
  emptyDiscard: {
    width: 78,
    height: 114,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: 'rgba(255, 255, 255, 0.25)',
    borderStyle: 'dashed',
    justifyContent: 'center',
    alignItems: 'center',
  },
  emptyDiscardText: {
    ...FONT_LABEL,
    color: '#94A3B8',
    fontSize: 11,
    lineHeight: 13.5,
  },
  settledLayers: {
    zIndex: 1,
  },
  flyingLayer: {
    zIndex: 10,
  },
  // Same place as `layerMinus1` once the flight ends, so the lower card of a pair does not jump
  pairUnderCard: {
    transform: [{ rotate: `${5 - PILE_TOP_ROTATION}deg` }, { translateX: 5 }, { translateY: -3 }],
  },
  // The image is the card's outline with an 18px blurred margin on every side
  shadow: {
    position: 'absolute',
    top: -18,
    left: -18,
    width: 78 + 36,
    height: 114 + 36,
  },
});
