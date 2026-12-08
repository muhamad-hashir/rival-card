// src/components/ui/ArcadePressable.tsx - Zero-delay UI-thread Reanimated Pressable
import React, { useCallback } from 'react';
import {
  GestureResponderEvent,
  Pressable,
  PressableProps,
  StyleProp,
  ViewStyle,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export interface ArcadePressableProps extends Omit<PressableProps, 'style'> {
  style?: StyleProp<ViewStyle>;
  pressScale?: number;
  pressOpacity?: number;
  inScrollView?: boolean;
}

const ArcadePressableBase: React.FC<ArcadePressableProps> = ({
  children,
  style,
  pressScale = 0.95,
  pressOpacity = 0.9,
  inScrollView = false,
  disabled,
  onPressIn,
  onPressOut,
  unstable_pressDelay,
  ...rest
}) => {
  const scale = useSharedValue(1);
  const opacity = useSharedValue(1);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
    opacity: opacity.value,
  }));

  const handlePressIn = useCallback(
    (e: GestureResponderEvent) => {
      if (!disabled) {
        scale.value = withTiming(pressScale, { duration: 50 });
        opacity.value = withTiming(pressOpacity, { duration: 50 });
      }
      onPressIn?.(e);
    },
    [disabled, onPressIn, opacity, pressOpacity, pressScale, scale]
  );

  const handlePressOut = useCallback(
    (e: GestureResponderEvent) => {
      scale.value = withSpring(1, { damping: 16, stiffness: 380, mass: 0.6 });
      opacity.value = withTiming(1, { duration: 85 });
      onPressOut?.(e);
    },
    [onPressOut, opacity, scale]
  );

  return (
    <AnimatedPressable
      {...rest}
      disabled={disabled}
      unstable_pressDelay={unstable_pressDelay ?? (inScrollView ? undefined : 0)}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      style={[style, animatedStyle]}
    >
      {children}
    </AnimatedPressable>
  );
};

export const ArcadePressable = React.memo(ArcadePressableBase);
