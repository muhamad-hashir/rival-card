// src/components/TutorialPraise.tsx - "NICE!" burst beside the pile whenever a lesson is done
//
// Display only. It watches the lesson change and never blocks a touch or delays the match.
import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import type { SharedValue } from 'react-native-reanimated';
import { TUTORIAL_PRAISE } from '../constants/tutorialScenario';
import type { TutorialStepId } from '../constants/tutorialScenario';
import { FONT_DISPLAY } from '../styles/typography';
import { COMIC_NAVY } from './ui/ComicButton';

const STAR = require('../../assets/home/star-5pt.png');
const SPARKLE = require('../../assets/home/sparkle-4pt.png');

const PRAISE_MS = 1250;
/** Lets the played card reach the pile first. */
const PRAISE_DELAY_MS = 260;
const OUTLINE = [
  [-2, 0], [2, 0], [0, -2], [0, 2], [-1.5, -1.5], [1.5, -1.5], [-1.5, 1.5], [1.5, 1.5], [0, 4],
] as const;
const STARS = Array.from({ length: 9 }, (_, i) => {
  const angle = (i / 9) * Math.PI * 2 - Math.PI / 2;
  const reach = i % 2 ? 50 : 64;
  return { x: Math.cos(angle) * reach * 1.35, y: Math.sin(angle) * reach, size: i % 2 ? 13 : 18 };
});

const BurstStar: React.FC<{ index: number; progress: SharedValue<number> }> = ({ index, progress }) => {
  const { x, y, size } = STARS[index];
  const starStyle = useAnimatedStyle(() => {
    const spread = interpolate(progress.value, [0, 0.45, 1], [0.1, 0.85, 1]);
    return {
      opacity: interpolate(progress.value, [0, 0.08, 0.55, 0.9], [0, 1, 1, 0], 'clamp'),
      transform: [
        { translateX: x * spread },
        { translateY: y * spread },
        { rotate: `${progress.value * 160}deg` },
        { scale: interpolate(progress.value, [0, 0.3, 1], [0.3, 1, 0.6]) },
      ],
    };
  });
  return (
    <Animated.Image
      source={index % 2 ? SPARKLE : STAR}
      fadeDuration={0}
      style={[styles.star, { width: size, height: size }, starStyle]}
    />
  );
};

const PraiseBurst: React.FC<{ text: string }> = ({ text }) => {
  const reduceMotion = useReducedMotion();
  const progress = useSharedValue(0);
  const [isDone, setIsDone] = useState(false);

  useEffect(() => {
    progress.value = withDelay(PRAISE_DELAY_MS, withTiming(1, { duration: PRAISE_MS, easing: Easing.linear }));
    const timer = setTimeout(() => setIsDone(true), PRAISE_DELAY_MS + PRAISE_MS + 100);
    return () => clearTimeout(timer);
  }, [progress]);

  const textStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0, 0.06, 0.78, 1], [0, 1, 1, 0]),
    transform: [
      { rotate: '-7deg' },
      { scale: reduceMotion ? 1 : interpolate(progress.value, [0, 0.14, 0.24, 1], [0.3, 1.22, 1, 1.04]) },
    ],
  }));

  if (isDone) return null;
  return (
    <>
      {!reduceMotion && STARS.map((star, i) => <BurstStar key={`${star.x}_${star.y}`} index={i} progress={progress} />)}
      <Animated.View style={textStyle}>
        {OUTLINE.map(([x, y]) => (
          <Text key={`${x}_${y}`} style={[styles.text, styles.outline, { transform: [{ translateX: x }, { translateY: y }] }]}>
            {text}
          </Text>
        ))}
        <Text style={styles.text}>{text}</Text>
      </Animated.View>
    </>
  );
};

export const TutorialPraise: React.FC<{ stepId: TutorialStepId }> = ({ stepId }) => {
  const [lastStepId, setLastStepId] = useState(stepId);
  const [praise, setPraise] = useState<{ text: string; count: number } | null>(null);
  // Derived during render: a lesson is done as soon as the guide moves on from it
  if (stepId !== lastStepId) {
    setLastStepId(stepId);
    const text = TUTORIAL_PRAISE[lastStepId];
    if (text) setPraise((previous) => ({ text, count: (previous?.count ?? 0) + 1 }));
  }

  return (
    <View pointerEvents="none" style={styles.layer}>
      <View style={styles.anchor}>{praise && <PraiseBurst key={praise.count} text={praise.text} />}</View>
    </View>
  );
};

const styles = StyleSheet.create({
  layer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 940,
  },
  // Starts at the right edge of the top card, so a long word grows away from the pile
  anchor: {
    position: 'absolute',
    left: '50%',
    marginLeft: 50,
    height: 90,
    alignItems: 'center',
    justifyContent: 'center',
    transform: [{ translateY: -52 }],
  },
  star: {
    position: 'absolute',
  },
  text: {
    ...FONT_DISPLAY,
    fontSize: 31,
    lineHeight: 38,
    letterSpacing: 0.5,
    color: '#FFD33D',
    textAlign: 'center',
  },
  outline: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    color: COMIC_NAVY,
  },
});
