// src/components/TutorialPointer.tsx - Bouncing gold arrow that shows what to tap in the tutorial
import React, { useEffect } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { COMIC_NAVY } from './ui/ComicButton';

export const TUTORIAL_POINTER_HEIGHT = 34;
const BOUNCE = 7;
const BOUNCE_HALF_MS = 420;

export const TutorialPointer: React.FC<{ direction?: 'down' | 'up'; style?: StyleProp<ViewStyle> }> = ({
  direction = 'down',
  style,
}) => {
  const reduceMotion = useReducedMotion();
  const bounce = useSharedValue(0);

  useEffect(() => {
    if (reduceMotion) return;
    bounce.value = withRepeat(
      withTiming(1, { duration: BOUNCE_HALF_MS, easing: Easing.inOut(Easing.quad) }),
      -1,
      true
    );
    return () => cancelAnimation(bounce);
  }, [bounce, reduceMotion]);

  const away = direction === 'down' ? -BOUNCE : BOUNCE;
  const bounceStyle = useAnimatedStyle(() => ({ transform: [{ translateY: bounce.value * away }] }));

  return (
    <Animated.View pointerEvents="none" style={[style, bounceStyle]}>
      <Svg
        width={32}
        height={TUTORIAL_POINTER_HEIGHT}
        viewBox="0 0 32 34"
        style={direction === 'up' ? FLIPPED : undefined}
      >
        <Path
          d="M11 3 H21 V15 H28.5 L16 30.5 L3.5 15 H11 Z"
          fill="#FFC629"
          stroke={COMIC_NAVY}
          strokeWidth={3.4}
          strokeLinejoin="round"
        />
        <Path d="M13.8 6 V17.4" stroke="#FFF3BF" strokeWidth={2.4} strokeLinecap="round" />
      </Svg>
    </Animated.View>
  );
};

const FLIPPED = { transform: [{ rotate: '180deg' }] };
