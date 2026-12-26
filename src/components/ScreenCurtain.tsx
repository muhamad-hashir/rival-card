// src/components/ScreenCurtain.tsx - Soft change between the home screen and a match
//
// Building a whole screen takes a moment on slower phones. The curtain closes on the UI thread, so the tap is
// answered at once, the screens change behind it, and it opens when the new one has been drawn.
// Timers do the work, not the animation: an interrupted animation can never keep the game covered.
import React, { useCallback, useEffect, useRef } from 'react';
import { Dimensions, StyleSheet } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { CREAM_BG } from './ComicBackdrop';

export const CURTAIN_CLOSE_MS = 130;
export const CURTAIN_OPEN_MS = 260;
/** Longest time the curtain waits for the phone to turn. */
export const CURTAIN_TURN_LIMIT_MS = 700;
const CHECK_MS = 50;

export type ScreenOrientationName = 'portrait' | 'landscape';

function isTurnedTo(orientation: ScreenOrientationName): boolean {
  const { width, height } = Dimensions.get('window');
  return width > height === (orientation === 'landscape');
}

export function useScreenCurtain() {
  const opacity = useSharedValue(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isChanging = useRef(false);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    []
  );

  /** Home is upright and a match is not, so the phone turns now. Nobody needs to see that. */
  const openWhenTurned = useCallback(
    (orientation: ScreenOrientationName) => {
      const startedAt = Date.now();
      const check = () => {
        if (isTurnedTo(orientation) || Date.now() - startedAt >= CURTAIN_TURN_LIMIT_MS) {
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              opacity.value = withTiming(0, { duration: CURTAIN_OPEN_MS, easing: Easing.inOut(Easing.quad) });
            })
          );
          return;
        }
        timer.current = setTimeout(check, CHECK_MS);
      };
      timer.current = setTimeout(check, CHECK_MS);
    },
    [opacity]
  );

  /** Closes the curtain, runs `change`, and opens it again. A second tap in that time does nothing. */
  const changeScreen = useCallback(
    (orientation: ScreenOrientationName, change: () => void) => {
      if (isChanging.current) return;
      isChanging.current = true;
      if (timer.current) clearTimeout(timer.current);
      opacity.value = withTiming(1, { duration: CURTAIN_CLOSE_MS, easing: Easing.out(Easing.quad) });
      timer.current = setTimeout(() => {
        isChanging.current = false;
        try {
          change();
        } finally {
          openWhenTurned(orientation);
        }
      }, CURTAIN_CLOSE_MS + 20);
    },
    [opacity, openWhenTurned]
  );

  /** The same for a screen that must exist at once: the curtain is closed immediately. */
  const changeScreenNow = useCallback(
    (orientation: ScreenOrientationName, change: () => void) => {
      isChanging.current = false;
      if (timer.current) clearTimeout(timer.current);
      opacity.value = 1;
      try {
        change();
      } finally {
        openWhenTurned(orientation);
      }
    },
    [opacity, openWhenTurned]
  );

  const style = useAnimatedStyle(() => ({ opacity: opacity.value }));
  const curtain = <Animated.View pointerEvents="none" style={[styles.curtain, style]} />;
  return { changeScreen, changeScreenNow, curtain };
}

const styles = StyleSheet.create({
  curtain: {
    ...StyleSheet.absoluteFill,
    backgroundColor: CREAM_BG,
    zIndex: 99999,
  },
});
