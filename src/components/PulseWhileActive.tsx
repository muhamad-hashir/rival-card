// src/components/PulseWhileActive.tsx - Gentle looping pulse that runs only while `active` is true
import React, { useEffect } from 'react';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

const PULSE_SCALE = 1.07;
const PULSE_HALF_MS = 550;
const SETTLE_MS = 150;

export const PulseWhileActive: React.FC<{ active: boolean; children: React.ReactNode }> = ({
  active,
  children,
}) => {
  const scale = useSharedValue(1);

  useEffect(() => {
    if (!active) return;
    const beat = { duration: PULSE_HALF_MS, easing: Easing.inOut(Easing.quad) };
    scale.value = withRepeat(
      withSequence(withTiming(PULSE_SCALE, beat), withTiming(1, beat)),
      -1
    );
    // Runs when `active` turns off and on unmount, so the loop never outlives the button
    return () => {
      cancelAnimation(scale);
      scale.value = withTiming(1, { duration: SETTLE_MS });
    };
  }, [active, scale]);

  const pulseStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return <Animated.View style={pulseStyle}>{children}</Animated.View>;
};
