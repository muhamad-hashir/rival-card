// src/components/TurnGlow.tsx - Soft pulsing glow around the player's own panel on their turn
//
// Fills its parent and draws only outside it, so it never changes the layout and never covers content.
import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { TURN_FADE_MS, TURN_GLOW_COLOR } from '../utils/turnHighlight';

const PULSE_LOW = 0.4;
const PULSE_HALF_MS = 750;
const STILL_GLOW = 0.9;
// Rings from the panel outwards; together they fade like a blur on every Android version
const RINGS = [1, 0.86, 0.66, 0.46, 0.28, 0.13];
const RING_WIDTH = 2;

export interface TurnGlowProps {
  active: boolean;
  /** The parent's border width: absolute children start inside it. */
  parentBorder: number;
  parentRadius: number;
}

export const TurnGlow: React.FC<TurnGlowProps> = React.memo(function TurnGlow({
  active,
  parentBorder,
  parentRadius,
}) {
  const reduceMotion = useReducedMotion();
  const glow = useSharedValue(0);

  useEffect(() => {
    if (!active) return;
    if (reduceMotion) {
      glow.value = STILL_GLOW;
    } else {
      const beat = { duration: PULSE_HALF_MS, easing: Easing.inOut(Easing.quad) };
      glow.value = withSequence(
        withTiming(1, { duration: TURN_FADE_MS }),
        withRepeat(withSequence(withTiming(PULSE_LOW, beat), withTiming(1, beat)), -1)
      );
    }
    // Runs when the turn ends and on unmount, so the loop never outlives the turn
    return () => {
      cancelAnimation(glow);
      glow.value = reduceMotion ? 0 : withTiming(0, { duration: TURN_FADE_MS });
    };
  }, [active, reduceMotion, glow]);

  const glowStyle = useAnimatedStyle(() => ({ opacity: glow.value }));
  return (
    <Animated.View pointerEvents="none" style={[styles.fill, glowStyle]}>
      {RINGS.map((opacity, i) => {
        const inset = -parentBorder - RING_WIDTH * (i + 1);
        return (
          <View
            key={opacity}
            style={[
              styles.ring,
              { opacity, top: inset, left: inset, right: inset, bottom: inset },
              { borderRadius: parentRadius + RING_WIDTH * (i + 1) },
            ]}
          />
        );
      })}
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  fill: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  ring: {
    position: 'absolute',
    borderWidth: RING_WIDTH,
    borderColor: TURN_GLOW_COLOR,
  },
});
