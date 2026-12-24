// src/components/SnowfallOverlay.tsx - Festive snow drawn above the scenery and behind everything else
//
// Display only. It never receives touches, never calls back into a screen and holds no timers.
// When it should not show, the flakes are unmounted, which also stops their clock.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AppState, Image, PixelRatio, Platform, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useFrameCallback,
  useReducedMotion,
  useSharedValue,
  type FrameInfo,
  type SharedValue,
} from 'react-native-reanimated';
import { settingsService } from '../services/settingsService';
import {
  CLUSTER_SIZE,
  createClusters,
  DOT_COLORS,
  FLAKE_COUNTS,
  isLowEndDevice,
  isSnowSeason,
  type ClusterSpec,
  type FlakeSpec,
  type SnowScene,
} from '../utils/snowfall';

const SNOWFLAKE_IMAGE = require('../../assets/effects/snowflake.png');

// Move the snow about 30 times a second on every screen, including 90 and 120 Hz ones
const MIN_STEP_MS = 30;
// After a long stall, carry on from where the snow was instead of jumping
const MAX_STEP_MS = 100;

const IS_LOW_END = isLowEndDevice(Platform.OS, Number(Platform.Version), PixelRatio.get());

// Never animated itself: it only rides along inside its cluster
const Flake: React.FC<{ spec: FlakeSpec }> = ({ spec }) => {
  const { shape, size, opacity, left, top, angle } = spec;
  const box = { left, top, width: size, height: size, opacity };
  if (shape === 'dot') return <View style={[styles.dot, box, { borderRadius: size / 2 }]} />;
  return (
    <Image
      source={SNOWFLAKE_IMAGE}
      fadeDuration={0}
      style={[styles.snowflake, box, { transform: [{ rotate: `${angle}deg` }] }]}
    />
  );
};

const Cluster = React.memo(function Cluster({
  spec,
  clock,
  width,
  height,
}: {
  spec: ClusterSpec;
  clock: SharedValue<number>;
  width: number;
  height: number;
}) {
  const { x, phase, speed, spin, drift, swayRate, swayPhase, flakes } = spec;
  const fallStyle = useAnimatedStyle(() => {
    const travel = height + CLUSTER_SIZE;
    const sway = Math.sin(clock.value * swayRate + swayPhase) * drift;
    return {
      transform: [
        { translateX: x * width - CLUSTER_SIZE / 2 + sway },
        { translateY: ((phase * travel + clock.value * speed) % travel) - CLUSTER_SIZE },
        { rotate: `${clock.value * spin}rad` },
      ],
    };
  });
  return (
    <Animated.View style={[styles.cluster, fallStyle]}>
      {flakes.map((flake, index) => (
        <Flake key={index} spec={flake} />
      ))}
    </Animated.View>
  );
});

const SnowLayer: React.FC<{ count: number }> = ({ count }) => {
  const { width, height } = useWindowDimensions();
  const clusters = useMemo(() => createClusters(count), [count]);
  const clock = useSharedValue(0);
  const pendingMs = useSharedValue(0);

  // One clock for all the snow, on the UI thread. It is removed when this layer unmounts.
  const tick = useCallback(
    (frame: FrameInfo) => {
      'worklet';
      const elapsed = pendingMs.value + (frame.timeSincePreviousFrame ?? 0);
      if (elapsed < MIN_STEP_MS) {
        pendingMs.value = elapsed;
        return;
      }
      pendingMs.value = 0;
      clock.value += Math.min(elapsed, MAX_STEP_MS) / 1000;
    },
    [clock, pendingMs]
  );
  useFrameCallback(tick);

  return (
    <View
      pointerEvents="none"
      style={styles.layer}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID="snowfall-overlay"
    >
      {clusters.map((spec, index) => (
        <Cluster key={index} spec={spec} clock={clock} width={width} height={height} />
      ))}
    </View>
  );
};

export interface SnowfallOverlayProps {
  scene: SnowScene;
  /** Hides the snow, e.g. wherever a full-screen ad can open */
  paused?: boolean;
}

export const SnowfallOverlay: React.FC<SnowfallOverlayProps> = React.memo(function SnowfallOverlay({
  scene,
  paused = false,
}) {
  const reduceMotion = useReducedMotion();
  // Off until the saved setting is known, so it never flashes for players who turned it off
  const [isEnabled, setIsEnabled] = useState(false);
  const [isForeground, setIsForeground] = useState(AppState.currentState !== 'background');
  const [isInSeason, setIsInSeason] = useState(() => isSnowSeason(new Date()));

  useEffect(() => {
    let isMounted = true;
    settingsService
      .getSettings()
      .then((s) => {
        if (isMounted) setIsEnabled(s.snowfallEnabled);
      })
      .catch(() => {});
    const unsubscribe = settingsService.subscribe((s) => setIsEnabled(s.snowfallEnabled));
    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, []);

  // Full-screen ads on Android also send the app to the background, which hides the snow here
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      setIsForeground(next === 'active');
      if (next === 'active') setIsInSeason(isSnowSeason(new Date()));
    });
    return () => sub.remove();
  }, []);

  if (!isEnabled || !isInSeason || !isForeground || paused || reduceMotion) return null;
  const counts = FLAKE_COUNTS[scene];
  return <SnowLayer count={IS_LOW_END ? counts.lowEnd : counts.standard} />;
});

const styles = StyleSheet.create({
  layer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    overflow: 'hidden',
  },
  cluster: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: CLUSTER_SIZE,
    height: CLUSTER_SIZE,
  },
  snowflake: {
    position: 'absolute',
  },
  dot: {
    position: 'absolute',
    backgroundColor: DOT_COLORS.fill,
    borderColor: DOT_COLORS.outline,
    borderWidth: 1,
  },
});
