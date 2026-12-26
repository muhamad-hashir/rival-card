// src/components/DraggableCard.tsx - Gesture-enabled Draggable Card with UNO Mobile Lift & Overlap
import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { Image, StyleSheet } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  Easing,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import type { SharedValue } from 'react-native-reanimated';
import { CardView } from './CardView';
import { hapticsService } from '../services/hapticsService';
import { HAND_CARD_TOP, HAND_CARD_WIDTH } from '../utils/boardLayout';
import { getDealTurnProgress } from '../utils/dealing';
import {
  getBottomAnchorOffset,
  getHandCardOpacity,
  getHandLifts,
  PLAYABLE_RAISE,
  TURN_FADE_MS,
  TURN_GLOW_MARGIN,
} from '../utils/turnHighlight';
import type { Card } from '../types';

const TURN_GLOW_IMAGE = require('../../assets/effects/turn_glow.png');
const CLOSE_GAP_MS = 240;

interface DraggableCardProps {
  card: Card;
  isPlayable: boolean;
  disabled?: boolean;
  isSelected?: boolean;
  isTutorialHighlighted?: boolean;
  invalidShakeNonce?: number;
  zIndex?: number;
  /** Offset of this card's slot from the centre of the hand. */
  slotX: number;
  /** Cards really in the hand. When it drops, a card was played and the rest close the gap. */
  handSize: number;
  /** Look only: my turn, so this card grows from its bottom edge, and glows when it can be played. */
  isMyTurn?: boolean;
  /** Size of the hand cards on my turn; 1 when a long hand has no room to grow. */
  turnScale?: number;
  /** While dealing: the card is invisible until this moment on the clock, then it turns its face up. */
  dealClock?: SharedValue<number>;
  dealtAtMs?: number | null;
  /** `release` is set for drags: the offset from the hand slot where the card was let go. */
  onPlay: (card: Card, release?: { x: number; y: number }) => void;
  onTap?: (card: Card) => void;
}

export const DraggableCard: React.FC<DraggableCardProps> = React.memo(({
  card,
  isPlayable,
  disabled = false,
  isSelected = false,
  isTutorialHighlighted = false,
  invalidShakeNonce = 0,
  zIndex = 1,
  slotX,
  handSize,
  isMyTurn = false,
  turnScale = 1,
  dealClock,
  dealtAtMs = null,
  onPlay,
  onTap,
}) => {
  const reduceMotion = useReducedMotion();
  // The tutorial's highlighted card keeps its own pulse and lift
  const isRaisedForTurn = isMyTurn && !isTutorialHighlighted;
  const isGlowing = isRaisedForTurn && isPlayable && !disabled && !isSelected;
  const lifts = getHandLifts(isRaisedForTurn, turnScale);
  const growthTarget = isRaisedForTurn ? turnScale : 1;
  // Solid while dealing, so cards that land on each other do not shine through
  const opacityTarget =
    dealtAtMs !== null ? 1 : getHandCardOpacity({ isMyTurn, isPlayable, isDisabled: disabled, isSelected });
  const growth = useSharedValue(growthTarget);
  const faceOpacity = useSharedValue(opacityTarget);
  const glowOpacity = useSharedValue(isGlowing ? 1 : 0);

  useEffect(() => {
    const go = (value: number) =>
      reduceMotion ? value : withTiming(value, { duration: TURN_FADE_MS, easing: Easing.out(Easing.quad) });
    growth.value = go(growthTarget);
    faceOpacity.value = go(opacityTarget);
    glowOpacity.value = go(isGlowing ? 1 : 0);
  }, [growthTarget, opacityTarget, isGlowing, reduceMotion, growth, faceOpacity, glowOpacity]);

  // Slot position is separate from the drag offset, so a card can be dragged while it slides
  const slideX = useSharedValue(slotX);
  const previousHandSizeRef = useRef(handSize);
  const translateX = useSharedValue(0);
  const translateY = useSharedValue(0);
  const liftY = useSharedValue(0);
  const isDragging = useSharedValue(false);
  const isPressed = useSharedValue(false);
  const scale = useSharedValue(1);
  const tutorialPulse = useSharedValue(1);

  useLayoutEffect(() => {
    const wasCardPlayed = handSize < previousHandSizeRef.current;
    previousHandSizeRef.current = handSize;
    slideX.value = wasCardPlayed
      ? withTiming(slotX, { duration: CLOSE_GAP_MS, easing: Easing.out(Easing.cubic) })
      : slotX;
  }, [slotX, handSize, slideX]);

  useEffect(() => {
    if (isTutorialHighlighted) {
      tutorialPulse.value = withRepeat(
        withSequence(
          withTiming(1.07, { duration: 480 }),
          withTiming(1.0, { duration: 480 })
        ),
        -1,
        true
      );
    } else {
      cancelAnimation(tutorialPulse);
      tutorialPulse.value = withTiming(1, { duration: 150 });
    }
  }, [isTutorialHighlighted]);

  useEffect(() => {
    if (isSelected) {
      liftY.value = withSpring(-lifts.selected, { damping: 15, stiffness: 220 });
    } else if (isTutorialHighlighted) {
      liftY.value = withSpring(-10, { damping: 15, stiffness: 220 });
    } else if (!isPressed.value && !isDragging.value) {
      liftY.value = withSpring(0, { damping: 15, stiffness: 220 });
    }
  }, [isSelected, isTutorialHighlighted, lifts.selected]);

  useEffect(() => {
    if (!invalidShakeNonce) return;
    translateX.value = withSequence(
      withTiming(-9, { duration: 42 }),
      withTiming(9, { duration: 48 }),
      withTiming(-7, { duration: 46 }),
      withTiming(6, { duration: 46 }),
      withTiming(-3, { duration: 42 }),
      withTiming(0, { duration: 42 })
    );
  }, [invalidShakeNonce, translateX]);

  const handleDragStartHaptic = () => {
    void hapticsService.cardSnap();
  };

  const handlePlayCardJS = (x: number, y: number) => {
    onPlay(card, { x, y });
  };

  const handleTapCardJS = () => {
    if (onTap) {
      onTap(card);
    } else {
      onPlay(card);
    }
  };

  const pressLift = lifts.press;

  // Pan gesture for dragging card upwards onto discard arena
  const panGesture = Gesture.Pan()
    .enabled(!disabled)
    .onBegin(() => {
      isPressed.value = true;
      liftY.value = withSpring(-pressLift, { damping: 15, stiffness: 220 });
      scale.value = withSpring(1.06, { damping: 15 });
      runOnJS(handleDragStartHaptic)();
    })
    .onUpdate((event) => {
      isDragging.value = true;
      translateX.value = event.translationX;
      translateY.value = event.translationY;
    })
    .onEnd((event) => {
      isDragging.value = false;
      isPressed.value = false;
      scale.value = withSpring(1);

      // If dragged upwards past the drop threshold (-48px)
      if (isPlayable && event.translationY < -48) {
        runOnJS(handlePlayCardJS)(event.translationX, event.translationY + liftY.value);
      }

      translateX.value = withSpring(0, { damping: 14 });
      translateY.value = withSpring(0, { damping: 14 });
      if (!isSelected) {
        liftY.value = withSpring(0, { damping: 15, stiffness: 220 });
      }
    })
    .onFinalize(() => {
      isDragging.value = false;
      isPressed.value = false;
      scale.value = withSpring(1);
      translateX.value = withSpring(0);
      translateY.value = withSpring(0);
      if (!isSelected) {
        liftY.value = withSpring(0, { damping: 15, stiffness: 220 });
      }
    });

  // Tap gesture for quick tap-to-play
  const tapGesture = Gesture.Tap()
    .enabled(!disabled)
    .onBegin(() => {
      isPressed.value = true;
      liftY.value = withSpring(-pressLift, { damping: 15, stiffness: 220 });
    })
    .onEnd(() => {
      isPressed.value = false;
      if (!isSelected) {
        liftY.value = withSpring(0, { damping: 15, stiffness: 220 });
      }
      runOnJS(handleTapCardJS)();
    })
    .onFinalize(() => {
      isPressed.value = false;
      if (!isSelected) {
        liftY.value = withSpring(0, { damping: 15, stiffness: 220 });
      }
    });

  const composedGesture = Gesture.Race(panGesture, tapGesture);

  const animatedStyle = useAnimatedStyle(() => {
    const rotateZ = `${(translateX.value / 180) * 15}deg`;
    const currentY = translateY.value + liftY.value;
    const isElevated =
      isDragging.value ||
      isPressed.value ||
      isSelected ||
      isTutorialHighlighted ||
      liftY.value < -4;
    const turned = dealClock && dealtAtMs !== null ? getDealTurnProgress(dealClock.value, dealtAtMs) : 1;

    return {
      opacity: turned > 0 ? 1 : 0,
      transform: [
        { translateX: slideX.value + translateX.value },
        { translateY: currentY + getBottomAnchorOffset(growth.value) },
        { rotateZ },
        // The larger one wins, so a dragged card does not grow twice
        { scale: Math.max(growth.value, scale.value * tutorialPulse.value) },
        { scaleX: turned },
      ],
      zIndex: isElevated ? 999 : zIndex,
    };
  });
  const faceStyle = useAnimatedStyle(() => ({ opacity: faceOpacity.value }));
  const glowStyle = useAnimatedStyle(() => ({ opacity: glowOpacity.value }));

  return (
    <GestureDetector gesture={composedGesture}>
      <Animated.View
        style={[
          styles.cardContainer,
          isTutorialHighlighted && styles.tutorialGlowContainer,
          { zIndex },
          animatedStyle,
        ]}
      >
        <Animated.View pointerEvents="none" style={[styles.glow, glowStyle]}>
          <Image source={TURN_GLOW_IMAGE} fadeDuration={0} style={styles.glowImage} />
        </Animated.View>
        <Animated.View style={faceStyle}>
          <CardView
            card={card}
            size="medium"
            isPlayable={isPlayable}
            isSelected={isSelected}
            disabled={disabled}
            style={isGlowing ? styles.glowingFace : styles.face}
          />
        </Animated.View>
      </Animated.View>
    </GestureDetector>
  );
});

const styles = StyleSheet.create({
  // Every card shares one anchor in the middle of the tray; only the transform places it.
  // The tray's `justifyContent: 'center'` centres it. Do not use `left: '50%'`: native resolves
  // that against the width inside the tray's padding, which put the hand 96 units off-centre.
  cardContainer: {
    position: 'absolute',
    top: HAND_CARD_TOP,
    width: HAND_CARD_WIDTH,
    paddingTop: 2,
    paddingBottom: 0,
  },
  // `faceOpacity` does the dimming, so it can fade
  face: {
    opacity: 1,
  },
  glowingFace: {
    opacity: 1,
    borderColor: '#FFFFFF',
  },
  // Exactly around a playable card, which sits a little higher than the others
  glow: {
    position: 'absolute',
    top: 2 - PLAYABLE_RAISE - TURN_GLOW_MARGIN,
    left: -TURN_GLOW_MARGIN,
  },
  glowImage: {
    width: HAND_CARD_WIDTH + 2 * TURN_GLOW_MARGIN,
    height: 90 + 2 * TURN_GLOW_MARGIN,
  },
  tutorialGlowContainer: {
    borderRadius: 14,
    shadowColor: '#FACC15',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.95,
    shadowRadius: 12,
    elevation: 24,
  },
});
