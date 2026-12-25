// src/components/PileEffects.tsx - One-shot skip stamp and wild colour pulse for the discard pile
//
// Display only. Each effect removes itself on a timer, so it goes away even if its animation is
// interrupted.
import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { FONT_DISPLAY } from '../styles/typography';
import { COLOR_PULSE_MS, SKIP_STAMP_MS } from '../utils/pileEffects';

function useOneShot(durationMs: number) {
  const progress = useSharedValue(0);
  const [isDone, setIsDone] = useState(false);

  useEffect(() => {
    progress.value = withTiming(1, { duration: durationMs, easing: Easing.linear });
    const timer = setTimeout(() => setIsDone(true), durationMs + 100);
    return () => clearTimeout(timer);
  }, [durationMs, progress]);

  return { progress, isDone };
}

export const SkipStamp: React.FC = () => {
  const { progress, isDone } = useOneShot(SKIP_STAMP_MS);
  const stampStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0, 0.12, 0.75, 1], [0, 1, 1, 0]),
    transform: [
      { rotate: '-14deg' },
      { scale: interpolate(progress.value, [0, 0.18, 0.28, 1], [1.7, 0.94, 1, 1]) },
    ],
  }));
  if (isDone) return null;
  return (
    <View pointerEvents="none" style={styles.stampAnchor}>
      <Animated.View style={[styles.stamp, stampStyle]}>
        <Text style={styles.stampText} numberOfLines={1}>
          SKIP!
        </Text>
      </Animated.View>
    </View>
  );
};

export const ColorPulse: React.FC<{ color: string }> = ({ color }) => {
  const { progress, isDone } = useOneShot(COLOR_PULSE_MS);
  const pulseStyle = useAnimatedStyle(() => ({
    // Spreads fast while still bright, then fades, so the outer area is actually seen in colour
    opacity: interpolate(progress.value, [0, 0.1, 0.45, 1], [0, 0.85, 0.65, 0]),
    transform: [{ scale: interpolate(progress.value, [0, 0.45, 1], [0.95, 1.8, 2.2]) }],
  }));
  if (isDone) return null;
  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.pulse, { backgroundColor: color }, pulseStyle]}
    />
  );
};

const styles = StyleSheet.create({
  stampAnchor: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    // Nudged right: the draw deck overlaps the left edge of the pile
    left: -20,
    right: -48,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 12,
  },
  stamp: {
    backgroundColor: '#FFF7E6',
    borderWidth: 3,
    borderColor: '#DC2626',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  stampText: {
    ...FONT_DISPLAY,
    fontSize: 28,
    lineHeight: 34,
    letterSpacing: 0.5,
    color: '#DC2626',
  },
  pulse: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: 14,
    zIndex: 0,
  },
});
