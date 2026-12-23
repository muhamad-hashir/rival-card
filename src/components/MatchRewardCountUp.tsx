// src/components/MatchRewardCountUp.tsx - Count-up numbers, level bar fill and LEVEL UP pop
//
// Display only. With `animate` off, every piece renders its plain final value, so the popup is
// correct even if an animation is skipped or interrupted.
import React, { useEffect, useState } from 'react';
import { Text } from 'react-native';
import type { StyleProp, TextStyle, ViewStyle } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import type { SharedValue } from 'react-native-reanimated';
import {
  getLevelFrame,
  LEVEL_UP_POP_MS,
  REWARD_COUNT_UP_DONE_MS,
  REWARD_COUNT_UP_MS,
} from '../utils/rewardCountUp';
import type { LevelFrame, LevelResult } from '../utils/rewardCountUp';

/** Number text updates at most this many times, so slow phones are not flooded with renders. */
const TEXT_STEPS = 30;
/** Larger than this and the card is cut off by the edge of the popup. */
const LEVEL_UP_POP_SCALE = 1.05;

export interface RewardCountUp {
  animate: boolean;
  progress: SharedValue<number>;
}

/**
 * Runs once per match: `isOpen` is the whole popup, `isShown` its rewards step. `interrupted` ends it for good, which is how a
 * rewarded ad gets the finished screen straight away.
 */
export function useRewardCountUp(
  isOpen: boolean,
  isShown: boolean,
  hasRewards: boolean,
  interrupted: boolean
): RewardCountUp {
  const progress = useSharedValue(0);
  const [isDone, setIsDone] = useState(false);

  useEffect(() => {
    if (!isOpen) setIsDone(false);
  }, [isOpen]);

  useEffect(() => {
    if (!isShown) {
      progress.value = 0;
      return;
    }
    if (!hasRewards || interrupted) {
      setIsDone(true);
      return;
    }
    progress.value = 0;
    progress.value = withTiming(1, { duration: REWARD_COUNT_UP_MS, easing: Easing.out(Easing.quad) });
    const doneTimer = setTimeout(() => setIsDone(true), REWARD_COUNT_UP_DONE_MS);
    return () => {
      clearTimeout(doneTimer);
      cancelAnimation(progress);
    };
    // Rewards that arrive after the screen is open are shown directly, without a late count-up
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isShown, interrupted, progress]);

  return { animate: isShown && hasRewards && !interrupted && !isDone, progress };
}

function useTextProgress({ animate, progress }: RewardCountUp): number {
  const [shown, setShown] = useState(0);
  useAnimatedReaction(
    () => Math.round(progress.value * TEXT_STEPS) / TEXT_STEPS,
    (current, previous) => {
      if (current !== previous) runOnJS(setShown)(current);
    }
  );
  return animate ? shown : 1;
}

export const CountUpText: React.FC<{
  countUp: RewardCountUp;
  value: number;
  unit: string;
  style: StyleProp<TextStyle>;
}> = ({ countUp, value, unit, style }) => {
  const shown = useTextProgress(countUp);
  return (
    <Text style={style}>
      +{Math.round(value * shown)} {unit}
    </Text>
  );
};

/** Hands the level numbers for the current moment to `children`. */
export const LevelCountUp: React.FC<{
  countUp: RewardCountUp;
  before: { level: number; currentXp: number };
  result: LevelResult;
  children: (frame: LevelFrame) => React.ReactNode;
}> = ({ countUp, before, result, children }) => {
  const shown = useTextProgress(countUp);
  return <>{children(getLevelFrame(before, result, shown))}</>;
};

export const LevelBarFill: React.FC<{
  countUp: RewardCountUp;
  before: { level: number; currentXp: number };
  result: LevelResult;
  style: StyleProp<ViewStyle>;
}> = ({ countUp, before, result, style }) => {
  const { animate, progress } = countUp;
  const fillStyle = useAnimatedStyle(() => ({
    width: `${getLevelFrame(before, result, animate ? progress.value : 1).pct}%`,
  }));
  return <Animated.View style={[style, fillStyle]} />;
};

/** Keeps its space from the start, so nothing below it moves when it pops in. */
export const LevelUpPop: React.FC<{
  countUp: RewardCountUp;
  popAt: number;
  /** Called as the card pops in; never called when the count-up was cut short. */
  onPop: () => void;
  style: StyleProp<ViewStyle>;
  children: React.ReactNode;
}> = ({ countUp, popAt, onPop, style, children }) => {
  const { animate, progress } = countUp;
  const scale = useSharedValue(0);
  useAnimatedReaction(
    () => progress.value >= popAt,
    (hasReached, hadReached) => {
      if (animate && hasReached && !hadReached) {
        runOnJS(onPop)();
        scale.value = withSequence(
          withTiming(LEVEL_UP_POP_SCALE, { duration: LEVEL_UP_POP_MS * 0.55, easing: Easing.out(Easing.quad) }),
          withTiming(1, { duration: LEVEL_UP_POP_MS * 0.45, easing: Easing.inOut(Easing.quad) })
        );
      }
    }
  );
  const popStyle = useAnimatedStyle(() => ({
    opacity: animate ? Math.min(1, scale.value * 2) : 1,
    transform: [{ scale: animate ? scale.value : 1 }],
  }));
  return <Animated.View style={[style, popStyle]}>{children}</Animated.View>;
};
