// src/components/DirectionArrows.tsx - Ring of four glossy arcs around the pile showing the play direction
//
// Display only: drawn right above the scenery and below the snow, the seats and every card. It never
// receives touches. The drawings themselves are static; only opacity and transform are animated.
import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Circle, Defs, LinearGradient, Path, RadialGradient, Stop } from 'react-native-svg';
import {
  ARROW_CORNERS,
  getArrowShape,
  getDirectionRing,
  type ArrowBox,
  type ArrowCorner,
  type Point,
} from '../utils/directionArrowLayout';

const FLIP_MS = 300;
const GLOW_LAP_MS = 2800;
const STILL_GLOW = 0.6;

const BULBS: Record<ArrowCorner, { light: string; base: string; deep: string; rim: string }> = {
  topLeft: { light: '#FF8A7A', base: '#FF1F2D', deep: '#C10620', rim: '#7A0316' },
  topRight: { light: '#B4FF9A', base: '#25D94A', deep: '#0A9A35', rim: '#04561F' },
  bottomRight: { light: '#93D4FF', base: '#2288FF', deep: '#0B4FD6', rim: '#062C85' },
  bottomLeft: { light: '#FFF5A3', base: '#FFCB12', deep: '#EE9100', rim: '#8F4E00' },
};

const toPath = (points: Point[]) =>
  points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('');

const Arrow = React.memo(function Arrow({
  corner,
  direction,
  box,
  center,
  flip,
  clock,
}: {
  corner: ArrowCorner;
  direction: 1 | -1;
  box: ArrowBox;
  center: Point;
  flip: SharedValue<number>;
  clock: SharedValue<number>;
}) {
  const { shape, outline, gloss } = useMemo(() => {
    const s = getArrowShape(corner, direction, box, center);
    return { shape: s, outline: `${toPath(s.outline)}Z`, gloss: toPath(s.gloss) };
  }, [corner, direction, box, center]);
  const { width, height } = box;
  const { light, base, deep, rim } = BULBS[corner];
  const { radius, head, size, glossWidth } = shape;
  const id = `direction-arrow-${corner}-${direction === 1 ? 'cw' : 'ccw'}`;

  // The glow travels around the table in the direction of play
  const order = ARROW_CORNERS.indexOf(corner) / 4;
  const phase = direction === 1 ? order : 1 - order;

  // Squeezes shut, then opens as the arrow for the other direction. Never larger than its own box.
  const flipStyle = useAnimatedStyle(() => {
    const open = Math.max(0, flip.value * direction);
    return { opacity: open > 0 ? 1 : 0, transform: [{ scaleX: open }] };
  });
  const glowStyle = useAnimatedStyle(() => ({
    opacity:
      clock.value < 0 ? STILL_GLOW : 0.5 + 0.5 * Math.cos((clock.value - phase) * 2 * Math.PI),
  }));

  return (
    <Animated.View style={[styles.fill, flipStyle]}>
      <Svg width={width} height={height}>
        <Defs>
          <LinearGradient id={`${id}-body`} x1="0" y1="0" x2="0" y2={height} gradientUnits="userSpaceOnUse">
            <Stop offset="0.05" stopColor={light} />
            <Stop offset="0.45" stopColor={base} />
            <Stop offset="1" stopColor={deep} />
          </LinearGradient>
        </Defs>
        <Path d={outline} stroke={base} strokeOpacity={0.3} strokeWidth={radius * 2 + 8} strokeLinejoin="round" fill="none" />
        <Path d={outline} stroke={rim} strokeWidth={radius * 2 + 3} strokeLinejoin="round" fill={rim} />
        <Path
          d={outline}
          stroke={`url(#${id}-body)`}
          strokeWidth={radius * 2}
          strokeLinejoin="round"
          fill={`url(#${id}-body)`}
        />
        <Path
          d={gloss}
          stroke="#FFFFFF"
          strokeOpacity={0.75}
          strokeWidth={glossWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
      </Svg>
      <Animated.View style={[styles.fill, glowStyle]}>
        <Svg width={width} height={height}>
          <Defs>
            <RadialGradient id={`${id}-lamp`} cx={head.x} cy={head.y} r={size * 0.42} gradientUnits="userSpaceOnUse">
              <Stop offset="0" stopColor="#FFFFFF" stopOpacity={0.9} />
              <Stop offset="0.45" stopColor={light} stopOpacity={0.5} />
              <Stop offset="1" stopColor={light} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Path d={outline} stroke={light} strokeOpacity={0.45} strokeWidth={radius * 2 + 9} strokeLinejoin="round" fill="none" />
          <Path d={outline} stroke={light} strokeOpacity={0.12} strokeWidth={radius * 2} strokeLinejoin="round" fill={light} fillOpacity={0.12} />
          <Circle cx={head.x} cy={head.y} r={size * 0.27} fill={`url(#${id}-lamp)`} />
        </Svg>
      </Animated.View>
    </Animated.View>
  );
});

export interface DirectionArrowsProps {
  /** 1 is clockwise, -1 is reversed. */
  direction: number;
  hasSideSeats: boolean;
  isTutorial: boolean;
  /** Stops the idle glow, e.g. wherever a full-screen ad can open */
  paused?: boolean;
}

export const DirectionArrows: React.FC<DirectionArrowsProps> = React.memo(function DirectionArrows({
  direction,
  hasSideSeats,
  isTutorial,
  paused = false,
}) {
  const reduceMotion = useReducedMotion();
  const [table, setTable] = useState({ width: 0, height: 0 });
  const target = direction === -1 ? -1 : 1;
  const flip = useSharedValue<number>(target);
  // Negative while the glow is standing still
  const clock = useSharedValue(-1);

  useEffect(() => {
    flip.value = reduceMotion
      ? target
      : withTiming(target, { duration: FLIP_MS, easing: Easing.inOut(Easing.quad) });
  }, [target, reduceMotion, flip]);

  const isStill = reduceMotion || paused;
  useEffect(() => {
    if (isStill) return;
    clock.value = 0;
    clock.value = withRepeat(withTiming(1, { duration: GLOW_LAP_MS, easing: Easing.linear }), -1);
    return () => {
      cancelAnimation(clock);
      clock.value = -1;
    };
  }, [isStill, clock]);

  const handleLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setTable((t) => (t.width === width && t.height === height ? t : { width, height }));
  };

  const { boxes, center } = useMemo(
    () => getDirectionRing({ ...table, hasSideSeats, isTutorial }),
    [table, hasSideSeats, isTutorial]
  );

  return (
    <View
      style={styles.fill}
      pointerEvents="none"
      onLayout={handleLayout}
      testID="direction-arrows"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {ARROW_CORNERS.map((corner) => {
        const box = boxes[corner];
        if (!box) return null;
        return (
          <View key={corner} style={[styles.box, box]}>
            <Arrow corner={corner} direction={1} box={box} center={center} flip={flip} clock={clock} />
            <Arrow corner={corner} direction={-1} box={box} center={center} flip={flip} clock={clock} />
          </View>
        );
      })}
    </View>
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
  box: {
    position: 'absolute',
  },
});
