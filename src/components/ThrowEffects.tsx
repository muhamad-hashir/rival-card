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
import { BIG_HEART_MS, THROW_SHAKE, THROW_SQUASH, THROW_TIMING, type GiftMotion } from '../constants/throwables';
import {
  getFrostBox,
  getFuseBox,
  getGiftBox,
  getGiftPieces,
  getHammerPose,
  getMsUntil,
  getPieceFrame,
  getSplatBox,
  getStarsBox,
  getThrowItem,
  type GiftPiece,
  type SeatPlace,
  type Throw,
  type ThrowStore,
} from '../utils/throwables';
import {
  THROWABLE_ART,
  type BlastArt,
  type BonkArt,
  type FreezeArt,
  type GiftArt,
  type SplatArt,
  type WhackArt,
} from './throwableArt';

interface EffectProps<Art> {
  item: Throw;
  art: Art;
  size: number;
  place: SeatPlace;
}

/** Wait before the animation of an effect that belongs to this moment of the throw. */
const getWaitMs = (item: Throw, momentMs: number): number =>
  Math.max(0, getMsUntil(item, momentMs) - THROW_TIMING.effectLeadMs);

/** Runs from 0 to 1 once the item has landed. The wait is on the UI thread, so a busy phone keeps them together. */
function useProgress(item: Throw, delayMs: number, durationMs: number): SharedValue<number> {
  const reduceMotion = useReducedMotion();
  const progress = useSharedValue(0);
  useEffect(() => {
    if (reduceMotion) return;
    progress.value = withDelay(getWaitMs(item, delayMs), withTiming(1, { duration: durationMs, easing: Easing.linear }));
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

/** A frosty frame that cracks and bursts. Around the avatar only, so it never looks like the player cannot play. */
const Freeze: React.FC<EffectProps<FreezeArt>> = ({ item, art, size, place }) => {
  const reduceMotion = useReducedMotion();
  const progress = useProgress(item, item.flightMs, item.effectMs);
  const box = getFrostBox(size);
  const shardsBox = getSplatBox(place, size);
  const frostStyle = useAnimatedStyle(() => ({
    opacity: reduceMotion ? 1 : interpolate(progress.value, [0, 0.001, 0.8, 0.87, 1], [0, 1, 1, 0, 0]),
    transform: [{ scale: reduceMotion ? 1 : interpolate(progress.value, [0, 0.06, 0.11, 0.16, 1], [0.7, 1, 0.95, 1, 1]) }],
  }));
  const cracksStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0, 0.64, 0.65, 1], [0, 0, 1, 1]),
  }));
  const shardsStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0, 0.8, 0.81, 0.9, 1], [0, 0, 1, 1, 0]),
    transform: [{ scale: interpolate(progress.value, [0, 0.8, 1], [0.6, 0.6, 1]) }],
  }));
  const picture = { width: box.width, height: box.height };
  return (
    <>
      <Animated.View style={[styles.box, box, frostStyle]}>
        <Image source={art.frost} fadeDuration={0} resizeMode="stretch" style={picture} />
        <Animated.View style={[styles.layer, cracksStyle]}>
          <Image source={art.cracks} fadeDuration={0} resizeMode="stretch" style={picture} />
        </Animated.View>
      </Animated.View>
      <Animated.View style={[styles.box, shardsBox, shardsStyle]}>
        <Image source={art.shards} fadeDuration={0} style={{ width: shardsBox.width, height: shardsBox.height }} />
      </Animated.View>
    </>
  );
};

/** The hammer swings back and hits, then stars circle. For the squashed avatar see useSquashStyle. */
const Bonk: React.FC<EffectProps<BonkArt>> = ({ item, art, size, place }) => {
  const reduceMotion = useReducedMotion();
  const swing = useProgress(item, item.flightMs, item.fuseMs);
  const progress = useProgress(item, item.flightMs + item.fuseMs, item.effectMs);
  const { box, pivot, back, hit } = getHammerPose(place, size, getThrowItem(item.item).size);
  const burstBox = getSplatBox(place, size);
  const starsBox = getStarsBox(place, size);

  const hammerStyle = useAnimatedStyle(() => {
    const down = interpolate(swing.value, [0, 0.65, 1], [0, back, hit]);
    const bounce = interpolate(progress.value, [0, 0.08, 0.2, 0.3, 1], [0, 0, -34, -26, -26]);
    const isWaiting = swing.value > 0 && progress.value === 0;
    return {
      opacity: reduceMotion || isWaiting ? 1 : interpolate(progress.value, [0, 0.001, 0.24, 0.32, 1], [0, 1, 1, 0, 0]),
      transform: [{ rotate: `${reduceMotion ? hit : down + bounce}deg` }],
    };
  });
  const burstStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0, 0.001, 0.4, 0.5, 1], [0, 1, 1, 0, 0]),
    transform: [{ scale: interpolate(progress.value, [0, 0.07, 0.13, 0.2, 1], [0.3, 1, 0.92, 1, 1]) }],
  }));
  const starsStyle = useAnimatedStyle(() => ({
    opacity: reduceMotion ? 1 : interpolate(progress.value, [0, 0.42, 0.5, 0.88, 1], [0, 0, 1, 1, 0]),
    transform: [
      { translateX: Math.sin(progress.value * Math.PI * 2 * 2) * 2 },
      { rotate: `${Math.cos(progress.value * Math.PI * 2 * 2) * 5}deg` },
    ],
  }));

  return (
    <>
      <Animated.View style={[styles.box, starsBox, starsStyle]}>
        <Image source={art.stars} fadeDuration={0} style={{ width: starsBox.width, height: starsBox.height }} />
      </Animated.View>
      {!reduceMotion && (
        <Animated.View style={[styles.box, burstBox, burstStyle]}>
          <Image source={art.burst} fadeDuration={0} style={{ width: burstBox.width, height: burstBox.height }} />
        </Animated.View>
      )}
      <Animated.View style={[styles.box, box, { transformOrigin: [pivot.x, pivot.y, 0] }, hammerStyle]}>
        <Image source={THROWABLE_ART[item.item].item} fadeDuration={0} style={{ width: box.width, height: box.height }} />
      </Animated.View>
    </>
  );
};

const FloatingPiece: React.FC<{ piece: GiftPiece; image: GiftArt['piece']; progress: SharedValue<number> }> = ({
  piece,
  image,
  progress,
}) => {
  const reduceMotion = useReducedMotion();
  const pieceStyle = useAnimatedStyle(() => {
    const own = reduceMotion ? piece.stillAt : (progress.value - piece.startAt) / piece.lasts;
    const frame = getPieceFrame(piece, Math.min(1, Math.max(0, own)));
    return {
      opacity: reduceMotion ? 1 : frame.opacity,
      transform: [
        { translateX: frame.x - piece.width / 2 },
        { translateY: frame.y - piece.height / 2 },
        { rotate: `${frame.rotation}deg` },
      ],
    };
  });
  return (
    <Animated.View style={[styles.layer, pieceStyle]}>
      <Image source={image} fadeDuration={0} style={{ width: piece.width, height: piece.height }} />
    </Animated.View>
  );
};

const CLINK_SIZE = 24;

/** A friendly item at the avatar, with petals, steam or small hearts floating around it. */
const Gift: React.FC<EffectProps<GiftArt> & { motion: GiftMotion }> = ({ item, art, size, place, motion }) => {
  const reduceMotion = useReducedMotion();
  const progress = useProgress(item, item.flightMs, item.effectMs);
  const itemSize = getThrowItem(item.item).size;
  const box = getGiftBox(motion, size, itemSize, reduceMotion);
  const heartEnd = BIG_HEART_MS / item.effectMs;

  const itemStyle = useAnimatedStyle(() => {
    const p = progress.value;
    if (reduceMotion) return { opacity: 1, transform: [{ rotate: '0deg' }, { scale: 1 }] };
    if (motion === 'beat') {
      const own = Math.min(1, p / heartEnd);
      return {
        opacity: interpolate(own, [0, 0.004, 0.68, 1], [0, 1, 1, 0]),
        transform: [
          { rotate: '0deg' },
          { scale: interpolate(own, [0, 0.16, 0.34, 0.52, 0.68, 1], [0.8, 1, 0.84, 1, 0.92, 0.5]) },
        ],
      };
    }
    const sway = 4 * Math.sin(p * Math.PI * 4) * (1 - p);
    const tip = interpolate(p, [0, 0.05, 0.14, 0.24, 0.34, 1], [4, 13, -5, 3, 0, 0]);
    return {
      opacity: interpolate(p, [0, 0.001, 0.82, 1], [0, 1, 1, 0]),
      transform: [
        { rotate: `${motion === 'tip' ? tip : sway}deg` },
        { scale: motion === 'tip' ? 1 : interpolate(p, [0, 0.05, 0.1, 0.15, 1], [0.85, 1, 0.95, 1, 1]) },
      ],
    };
  });
  const burstStyle = useAnimatedStyle(() => ({
    opacity: reduceMotion ? 1 : interpolate(progress.value, [0, 0.001, 0.24, 0.36, 1], [0, 1, 1, 0, 0]),
    transform: [
      { scale: reduceMotion ? 1 : interpolate(progress.value, [0, 0.07, 0.12, 0.18, 1], [0.3, 1, 0.9, 1, 1]) },
    ],
  }));

  const pieces = getGiftPieces(motion, place, size, itemSize, reduceMotion).map((piece, index) => (
    <FloatingPiece key={index} piece={piece} image={art.piece} progress={progress} />
  ));
  // Bouquet and cup move around their foot, a heart around its middle
  const origin = [box.width / 2, motion === 'beat' && !reduceMotion ? box.height / 2 : box.height, 0];
  const isFalling = motion === 'sway';
  return (
    <>
      {!isFalling && pieces}
      <Animated.View style={[styles.box, box, { transformOrigin: origin }, itemStyle]}>
        <Image source={THROWABLE_ART[item.item].item} fadeDuration={0} style={{ width: box.width, height: box.height }} />
      </Animated.View>
      {isFalling && pieces}
      {art.burst && (
        <Animated.View
          style={[styles.box, { left: box.left + box.width + 4 - CLINK_SIZE / 2, top: box.top + 9 - CLINK_SIZE / 2 }, burstStyle]}
        >
          <Image source={art.burst} fadeDuration={0} style={{ width: CLINK_SIZE, height: CLINK_SIZE }} />
        </Animated.View>
      )}
    </>
  );
};

/** Lies over the avatar it belongs to. Mounted when the throw starts, visible from the moment it lands. */
export const ThrowEffect: React.FC<{ item: Throw; size: number; place: SeatPlace }> = ({ item, size, place }) => {
  const { effect } = THROWABLE_ART[item.item];
  const config = getThrowItem(item.item).effect;
  const shared = { item, size, place };
  return (
    <View pointerEvents="none" style={[styles.box, styles.aboveAvatar, { left: 0, top: 0, width: size, height: size }]}>
      {effect.kind === 'splat' && <Splat art={effect} {...shared} />}
      {effect.kind === 'whack' && <Whack art={effect} {...shared} />}
      {effect.kind === 'blast' && <Blast art={effect} {...shared} />}
      {effect.kind === 'freeze' && <Freeze art={effect} {...shared} />}
      {effect.kind === 'bonk' && <Bonk art={effect} {...shared} />}
      {effect.kind === 'gift' && config.kind === 'gift' && <Gift art={effect} motion={config.motion} {...shared} />}
    </View>
  );
};

/** Runs from 0 to 1 each time an effect of this kind starts on this player. Always at rest at 0 and at 1. */
function useHitProgress(store: ThrowStore, playerId: string, kind: 'whack' | 'bonk', durationMs: number) {
  const reduceMotion = useReducedMotion();
  const progress = useSharedValue(0);
  // A plain id, so other throws do not redraw anything
  const getHitId = useCallback(
    () => store.getSplats(playerId).findLast((item) => getThrowItem(item.item).effect.kind === kind)?.id,
    [store, playerId, kind]
  );
  const hitId = useSyncExternalStore(store.subscribe, getHitId, getHitId);

  useEffect(() => {
    const hit = store.getSplats(playerId).find((item) => item.id === hitId);
    if (!hit || reduceMotion) return;
    progress.value = 0;
    progress.value = withDelay(
      getWaitMs(hit, hit.flightMs + hit.fuseMs),
      withTiming(1, { duration: durationMs, easing: Easing.linear })
    );
    return () => {
      cancelAnimation(progress);
      progress.value = 0;
    };
  }, [store, playerId, hitId, progress, durationMs, reduceMotion]);
  return progress;
}

/** Squashes the avatar when a hammer lands on it. */
export function useSquashStyle(store: ThrowStore, playerId: string) {
  const squash = useHitProgress(store, playerId, 'bonk', THROW_SQUASH.ms);
  return useAnimatedStyle(() => ({
    transform: [
      { scaleX: interpolate(squash.value, [0, 0.1, 0.45, 0.7, 1], [1, 1.12, 0.97, 1.01, 1]) },
      { scaleY: interpolate(squash.value, [0, 0.1, 0.45, 0.7, 1], [1, THROW_SQUASH.scale, 1.05, 0.98, 1]) },
    ],
  }));
}

/** Shakes whatever wears the style when a whack lands on this player. */
export function useShakeStyle(store: ThrowStore, playerId: string) {
  const shake = useHitProgress(store, playerId, 'whack', THROW_SHAKE.ms);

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
