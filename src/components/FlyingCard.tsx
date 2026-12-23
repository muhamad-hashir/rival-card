// src/components/FlyingCard.tsx - Animated Flying Card for Dealing & Draws using Reanimated
import React, { useEffect, useRef } from 'react';
import { Image, StyleSheet } from 'react-native';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import {
  FLYING_CARD_FAILSAFE_EXTRA_MS,
  FLYING_CARD_HEIGHT,
  FLYING_CARD_WIDTH,
  getFlyingCardFrame,
} from '../utils/flyingCardMotion';

const CARD_BACK_IMAGE = require('../../assets/store/card_backs/classic_back.png');

export interface FlyingCardData {
  id: string;
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  duration?: number;
  targetScale?: number;
  cardBackImage?: any;
  onArrival?: () => void;
}

interface FlyingCardProps extends FlyingCardData {
  onComplete: (id: string) => void;
}

export const FlyingCard: React.FC<FlyingCardProps> = React.memo(({
  id,
  startX,
  startY,
  targetX,
  targetY,
  duration = 280,
  targetScale = 1.0,
  cardBackImage,
  onComplete,
}) => {
  const progress = useSharedValue(0);
  const hasLandedRef = useRef(false);

  useEffect(() => {
    const land = () => {
      if (hasLandedRef.current) return;
      hasLandedRef.current = true;
      onComplete(id);
    };
    progress.value = withTiming(
      1,
      {
        duration,
        easing: Easing.out(Easing.cubic),
      },
      (finished) => {
        if (finished) {
          runOnJS(land)();
        }
      }
    );
    const failsafe = setTimeout(land, duration + FLYING_CARD_FAILSAFE_EXTRA_MS);
    return () => clearTimeout(failsafe);
  }, [duration, id, onComplete, progress]);

  // Transform and opacity only: no layout work per frame, so dealing stays smooth on slow phones
  const animatedStyle = useAnimatedStyle(() => {
    const frame = getFlyingCardFrame({ startX, startY, targetX, targetY, targetScale }, progress.value);
    return {
      opacity: frame.opacity,
      transform: [
        { translateX: frame.translateX },
        { translateY: frame.translateY },
        { scale: frame.scale },
        { rotateZ: `${frame.rotation}deg` },
      ],
    };
  });

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.flyingCard,
        { left: startX - FLYING_CARD_WIDTH / 2, top: startY - FLYING_CARD_HEIGHT / 2 },
        animatedStyle,
      ]}
    >
      <Image
        source={cardBackImage || CARD_BACK_IMAGE}
        style={styles.cardBackImage}
        resizeMode="cover"
      />
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  flyingCard: {
    position: 'absolute',
    width: FLYING_CARD_WIDTH,
    height: FLYING_CARD_HEIGHT,
    zIndex: 9999,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: 'rgba(255, 255, 255, 0.6)',
    overflow: 'hidden',
    backgroundColor: '#0F172A',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.4,
    shadowRadius: 8,
    elevation: 8,
  },
  cardBackImage: {
    width: '100%',
    height: '100%',
  },
});
