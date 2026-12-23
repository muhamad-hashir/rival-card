// src/components/ui/PopInView.tsx - Popup card that opens with a small bounce
//
// Scale only: the Modal around it does the fade, so the card is always visible and tappable even if
// the animation never runs. It plays once when the popup opens and nothing waits for it. There is no
// closing animation, so closing (and any ad that follows) is never delayed.
import React, { useEffect } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

export const POP_IN = { from: 0.88, overshoot: 1.03, growMs: 150, settleMs: 90 } as const;

interface PopInViewProps {
  style?: StyleProp<ViewStyle>;
  testID?: string;
  children: React.ReactNode;
}

export const PopInView: React.FC<PopInViewProps> = ({ style, testID, children }) => {
  const scale = useSharedValue<number>(POP_IN.from);

  useEffect(() => {
    scale.value = withSequence(
      withTiming(POP_IN.overshoot, { duration: POP_IN.growMs, easing: Easing.out(Easing.quad) }),
      withTiming(1, { duration: POP_IN.settleMs, easing: Easing.inOut(Easing.quad) })
    );
    return () => cancelAnimation(scale);
  }, [scale]);

  const popStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return (
    <Animated.View style={[style, popStyle]} testID={testID}>
      {children}
    </Animated.View>
  );
};
