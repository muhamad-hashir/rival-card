// src/components/ThrowEffects.tsx - What an avatar shows when something hits it
//
// Every effect runs on the UI thread, moves with transform and opacity only, and stays inside the boxes from
// utils/throwables.ts, so names, card counts and timers stay readable. With reduce motion it is a still picture.
import React, { useCallback, useEffect, useSyncExternalStore } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { THROW_SHAKE } from '../constants/throwables';
import {
  getFuseBox,
  getSplatBox,
  getStarsBox,
  getThrowItem,
  type SeatPlace,
  type Throw,
  type ThrowStore,
} from '../utils/throwables';
import { THROWABLE_ART, type BlastArt, type SplatArt, type WhackArt } from './throwableArt';

interface EffectProps<Art> {
  item: Throw;
  art: Art;
  size: number;
  place: SeatPlace;
}

/** Runs from 0 to 1 once the item has landed. The wait is on the UI thread, so a busy phone keeps them together. */
function useProgress(item: Throw, delayMs: number, durationMs: number): SharedValue<number> {
  const reduceMotion = useReducedMotion();
  const progress = useSharedValue(0);
  useEffect(() => {
    if (reduceMotion) return;
    progress.value = withDelay(delayMs, withTiming(1, { duration: durationMs, easing: Easing.linear }));
    return () => cancelAnimation(progress);
  }, [item, delayMs, durationMs, progress, reduceMotion]);
  return progress;
}

/** Pops up, wobbles once and fades. The scale never goes above 1, so it stays inside its box. */
function usePopStyle(progress: SharedValue<number>, popMs: number, effectMs: number) {
  const reduceMotion = useReducedMotion();
  const pop = popMs / effectMs;
  return useAnimatedStyle(() => ({
    opacity: reduceMotion ? 1 : interpolate(progress.value, [0, 0.001, 0.8, 1], [0, 1, 1, 0]),
    transform: [
      {
        scale: reduceMotion
          ? 1
          : interpolate(progress.value, [0, pop, pop * 1.8, pop * 2.6, 1], [0.3, 1, 0.9, 1, 1]),
      },
    ],
  }));
}

/** Where the drip hangs from, as a share of the picture height: behind the middle of the yolk. */
const DRIP_ORIGIN = 15.5 / 36;
/** The drip starts this long, just showing below the yolk, and stretches to its full length. */
const DRIP_START = 0.55;
/** How far up a sliding layer starts, as a share of the picture height. */
const SLIDE = 0.24;

const SplatLayer: React.FC<{
  layer: SplatArt['layers'][number];
  progress: SharedValue<number>;
  width: number;
  height: number;
}> = ({ layer: { image, motion }, progress, width, height }) => {
  const reduceMotion = useReducedMotion();
  const layerStyle = useAnimatedStyle(() => {
    if (reduceMotion || !motion) return { transform: [] };
    if (motion === 'slide') {
      return {
        transform: [{ translateY: interpolate(progress.value, [0, 0.1, 0.5, 0.85, 1], [-1, -1, -0.35, 0, 0]) * SLIDE * height }],
      };
    }
    return {
      transform: [{ scaleY: interpolate(progress.value, [0, 0.08, 0.6, 1], [DRIP_START, DRIP_START, 0.96, 1]) }],
    };
  });
  return (
    <Animated.View
      style={[styles.layer, { width, height, transformOrigin: [width / 2, height * DRIP_ORIGIN, 0] }, layerStyle]}
    >
      <Image source={image} fadeDuration={0} style={{ width, height }} />
    </Animated.View>
  );
};

const Splat: React.FC<EffectProps<SplatArt>> = ({ item, art, size, place }) => {
  const progress = useProgress(item, item.flightMs, item.effectMs);
  const popStyle = usePopStyle(progress, 100, item.effectMs);
  const box = getSplatBox(place, size);
  return (
    <Animated.View style={[styles.box, box, popStyle]}>
      {art.layers.map((layer, index) => (
        <SplatLayer key={index} layer={layer} progress={progress} width={box.width} height={box.height} />
      ))}
    </Animated.View>
  );
};

const Whack: React.FC<EffectProps<WhackArt>> = ({ item, art, size, place }) => {
  const progress = useProgress(item, item.flightMs, item.effectMs);
  const popStyle = usePopStyle(progress, 70, item.effectMs);
  const box = getSplatBox(place, size);
  return (
    <Animated.View style={[styles.box, box, popStyle]}>
      <Image source={art.burst} fadeDuration={0} style={{ width: box.width, height: box.height }} />
    </Animated.View>
  );
};

const SPARK_SIZE = 16;
const TWINKLES = 5;

/** The item on its fuse. Swells a little before it goes off. */
const Fuse: React.FC<{ item: Throw; art: BlastArt; size: number }> = ({ item, art, size }) => {
  const progress = useProgress(item, item.flightMs, item.fuseMs);
  const box = getFuseBox(size, getThrowItem(item.item).size);
  const itemStyle = useAnimatedStyle(() => ({
    opacity: progress.value > 0 && progress.value < 1 ? 1 : 0,
    transform: [{ scale: 0.94 + 0.06 * Math.sin(progress.value * Math.PI * 2 * 3) * progress.value }],
  }));
  const sparkStyle = useAnimatedStyle(() => ({
    transform: [
      { scale: 0.75 + 0.25 * Math.sin(progress.value * Math.PI * 2 * TWINKLES) },
      { rotate: `${progress.value * 180}deg` },
    ],
  }));
  return (
    <Animated.View style={[styles.box, box, itemStyle]}>
      <Image
        source={THROWABLE_ART[item.item].item}
        fadeDuration={0}
        style={{ width: box.width, height: box.height }}
      />
      <Animated.View
        style={[
          styles.layer,
          { left: box.width * art.spark.x - SPARK_SIZE / 2, top: box.height * art.spark.y - SPARK_SIZE / 2 },
          sparkStyle,
        ]}
      >
        <Image source={art.spark.image} fadeDuration={0} style={styles.spark} />
      </Animated.View>
    </Animated.View>
  );
};

const Blast: React.FC<EffectProps<BlastArt>> = ({ item, art, size, place }) => {
  const reduceMotion = useReducedMotion();
  const progress = useProgress(item, item.flightMs + item.fuseMs, item.effectMs);
  const box = getSplatBox(place, size);
  const starsBox = getStarsBox(place, size);

  const smokeStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0, 0.001, 0.28, 0.52, 1], [0, 1, 1, 0, 0]),
    transform: [{ scale: interpolate(progress.value, [0, 0.07, 0.52, 1], [0.35, 0.9, 1, 1]) }],
  }));
  // Appears behind the smoke
  const dizzyStyle = useAnimatedStyle(() => ({
    opacity: reduceMotion ? 1 : interpolate(progress.value, [0, 0.07, 0.08, 0.85, 1], [0, 0, 1, 1, 0]),
  }));
  const starsStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: Math.sin(progress.value * Math.PI * 2 * 3) * 2 },
      { rotate: `${Math.cos(progress.value * Math.PI * 2 * 3) * 5}deg` },
    ],
  }));

  return (
    <>
      <Animated.View style={[styles.box, { left: 0, top: 0, width: size, height: size }, dizzyStyle]}>
        <Image source={art.face} fadeDuration={0} style={{ width: size, height: size }} />
        <Animated.View style={[styles.layer, starsBox, starsStyle]}>
          <Image source={art.stars} fadeDuration={0} style={{ width: starsBox.width, height: starsBox.height }} />
        </Animated.View>
      </Animated.View>
      {!reduceMotion && (
        <>
          <Animated.View style={[styles.box, box, smokeStyle]}>
            <Image source={art.smoke} fadeDuration={0} style={{ width: box.width, height: box.height }} />
          </Animated.View>
          <Fuse item={item} art={art} size={size} />
        </>
      )}
    </>
  );
};

/** Lies over the avatar it belongs to. Mounted when the throw starts, visible from the moment it lands. */
export const ThrowEffect: React.FC<{ item: Throw; size: number; place: SeatPlace }> = ({ item, size, place }) => {
  const { effect } = THROWABLE_ART[item.item];
  const shared = { item, size, place };
  return (
    <View pointerEvents="none" style={[styles.box, styles.aboveAvatar, { left: 0, top: 0, width: size, height: size }]}>
      {effect.kind === 'splat' && <Splat art={effect} {...shared} />}
      {effect.kind === 'whack' && <Whack art={effect} {...shared} />}
      {effect.kind === 'blast' && <Blast art={effect} {...shared} />}
    </View>
  );
};

/** Shakes whatever wears the style when a whack lands on this player. */
export function useShakeStyle(store: ThrowStore, playerId: string) {
  const reduceMotion = useReducedMotion();
  const shake = useSharedValue(0);
  // A plain id, so other throws do not redraw anything
  const getWhackId = useCallback(
    () => store.getSplats(playerId).findLast((item) => getThrowItem(item.item).effect.kind === 'whack')?.id,
    [store, playerId]
  );
  const whackId = useSyncExternalStore(store.subscribe, getWhackId, getWhackId);

  useEffect(() => {
    const whack = store.getSplats(playerId).find((item) => item.id === whackId);
    if (!whack || reduceMotion) return;
    shake.value = 0;
    shake.value = withDelay(whack.flightMs, withTiming(1, { duration: THROW_SHAKE.ms, easing: Easing.linear }));
    return () => {
      cancelAnimation(shake);
      shake.value = 0;
    };
  }, [store, playerId, whackId, shake, reduceMotion]);

  // Three swings that die down. Still at 0 and at 1
  return useAnimatedStyle(() => ({
    transform: [{ translateX: Math.sin(shake.value * Math.PI * 6) * (1 - shake.value) * THROW_SHAKE.px }],
  }));
}

const styles = StyleSheet.create({
  box: {
    position: 'absolute',
  },
  // Android draws by elevation, and VIP avatars have 6
  aboveAvatar: {
    zIndex: 2,
    elevation: 8,
  },
  layer: {
    position: 'absolute',
    top: 0,
    left: 0,
  },
  spark: {
    width: SPARK_SIZE,
    height: SPARK_SIZE,
  },
});
