// src/screens/LoadingScreen.tsx - Animated Splash & Boot Loader using Official Rival Card Assets
import React, { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Image,
  Platform,
  StyleSheet,
  Text,
  TextStyle,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
import { CardView } from '../components/CardView';
import type { Card } from '../types';

const SCENIC_BG = require('../../assets/background1.png');
const RIVAL_LOGO = require('../../assets/logo.png');
const STAR_5PT = require('../../assets/home/star-5pt.png');
const SPARKLE_4PT = require('../../assets/home/sparkle-4pt.png');

export interface LoadingScreenProps {
  progress?: number;
  status?: string;
  onReady?: () => void;
}

export const LOADING_TIPS: readonly string[] = [
  'Save a Shield or Mirror card to block +2 and +4 attacks!',
  'Call RIVAL before playing your second-to-last card!',
  'Stack +2 on +2 or +4 on +4 to turn up the heat!',
  'Wild Swap and Mute cards can flip any match in one turn!',
];

export function clampProgress(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(Math.max(value, 0), 100);
}

export function getNextLoadingTipIndex(currentIndex: number, totalTips: number = LOADING_TIPS.length): number {
  if (totalTips <= 0) return 0;
  return (currentIndex + 1) % totalTips;
}

interface FloatingCardSpec {
  id: string;
  card: Card;
  side: 'left' | 'right';
  topPct: `${number}%`;
  horizontalOffset: number;
  baseRotateDeg: number;
  driftY: number;
  duration: number;
  delay: number;
  opacity: number;
  scale: number;
}

const FLOATING_CARDS: readonly FloatingCardSpec[] = [
  {
    id: 'splash-card-7',
    card: { id: 'splash-red-7', color: 'red', value: '7', scoreValue: 7 },
    side: 'left',
    topPct: '14%',
    horizontalOffset: -6,
    baseRotateDeg: -16,
    driftY: 7,
    duration: 2800,
    delay: 0,
    opacity: 0.92,
    scale: 0.92,
  },
  {
    id: 'splash-card-8',
    card: { id: 'splash-blue-8', color: 'blue', value: '8', scoreValue: 8 },
    side: 'right',
    topPct: '13%',
    horizontalOffset: -6,
    baseRotateDeg: 15,
    driftY: -7,
    duration: 3100,
    delay: 350,
    opacity: 0.92,
    scale: 0.92,
  },
  {
    id: 'splash-card-shield',
    card: { id: 'splash-shield', color: 'wild', value: 'shield', scoreValue: 50 },
    side: 'left',
    topPct: '56%',
    horizontalOffset: -10,
    baseRotateDeg: 14,
    driftY: -6,
    duration: 3300,
    delay: 600,
    opacity: 0.85,
    scale: 0.86,
  },
  {
    id: 'splash-card-mirror',
    card: { id: 'splash-mirror', color: 'wild', value: 'mirror', scoreValue: 50 },
    side: 'right',
    topPct: '57%',
    horizontalOffset: -10,
    baseRotateDeg: -14,
    driftY: 6,
    duration: 2950,
    delay: 200,
    opacity: 0.85,
    scale: 0.86,
  },
];

const OUTLINE_COLOR = '#0D1322';
const OUTLINE_OFFSETS: readonly { dx: number; dy: number }[] = [
  { dx: -2, dy: 0 },
  { dx: 2, dy: 0 },
  { dx: 0, dy: -2 },
  { dx: 0, dy: 2 },
  { dx: -1.5, dy: -1.5 },
  { dx: 1.5, dy: -1.5 },
  { dx: -1.5, dy: 1.5 },
  { dx: 1.5, dy: 1.5 },
];

const CARTOON_FONT = Platform.select({
  web: '"Fredoka_700Bold", "Fredoka", system-ui, -apple-system, sans-serif',
  default: 'Fredoka_700Bold',
});

const CARTOON_SEMIBOLD = Platform.select({
  web: '"Fredoka_600SemiBold", "Fredoka", system-ui, -apple-system, sans-serif',
  default: 'Fredoka_600SemiBold',
});

const OutlinedLabel: React.FC<{
  text: string;
  style: TextStyle;
  numberOfLines?: number;
}> = ({ text, style, numberOfLines = 1 }) => (
  <View style={styles.outlinedWrap}>
    {OUTLINE_OFFSETS.map((offset, idx) => (
      <Text
        key={idx}
        accessible={false}
        importantForAccessibility="no"
        numberOfLines={numberOfLines}
        maxFontSizeMultiplier={1.15}
        style={[
          style,
          styles.outlinedStroke,
          {
            color: OUTLINE_COLOR,
            transform: [{ translateX: offset.dx }, { translateY: offset.dy }],
          },
        ]}
      >
        {text}
      </Text>
    ))}
    <Text numberOfLines={numberOfLines} maxFontSizeMultiplier={1.15} style={style}>
      {text}
    </Text>
  </View>
);

const FloatingGameCard: React.FC<{
  spec: FloatingCardSpec;
  sizeScale: number;
  reduceMotion: boolean;
}> = ({ spec, sizeScale, reduceMotion }) => {
  const bobAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (reduceMotion) {
      bobAnim.setValue(0.5);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.delay(spec.delay),
        Animated.timing(bobAnim, {
          toValue: 1,
          duration: spec.duration,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(bobAnim, {
          toValue: 0,
          duration: spec.duration,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [bobAnim, reduceMotion, spec.delay, spec.duration]);

  const translateY = bobAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [-spec.driftY, spec.driftY],
  });

  const rotate = bobAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [`${spec.baseRotateDeg - 2}deg`, `${spec.baseRotateDeg + 2}deg`],
  });

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.floatingCardWrap,
        {
          top: spec.topPct,
          [spec.side]: spec.horizontalOffset,
          opacity: spec.opacity,
          transform: [
            { translateY },
            { rotate },
            { scale: spec.scale * sizeScale },
          ],
        },
      ]}
    >
      <CardView card={spec.card} size="medium" />
    </Animated.View>
  );
};

export const LoadingScreen: React.FC<LoadingScreenProps> = ({
  progress = 0,
  status = 'SHUFFLING DECK...',
  onReady,
}) => {
  const insets = useSafeAreaInsets();
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const hasFiredReady = useRef(false);

  const [reduceMotion, setReduceMotion] = useState(false);
  const [tipIndex, setTipIndex] = useState(0);

  const clampedTarget = clampProgress(progress);
  const animProgress = useRef(new Animated.Value(clampedTarget)).current;
  const glowPulseAnim = useRef(new Animated.Value(0)).current;
  const logoFloatAnim = useRef(new Animated.Value(0)).current;
  const shimmerAnim = useRef(new Animated.Value(0)).current;
  const tipFadeAnim = useRef(new Animated.Value(1)).current;
  const tipSlideAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (mounted) setReduceMotion(Boolean(enabled));
      })
      .catch(() => {});

    const sub = AccessibilityInfo.addEventListener?.('reduceMotionChanged', (enabled) => {
      setReduceMotion(Boolean(enabled));
    });
    return () => {
      mounted = false;
      sub?.remove?.();
    };
  }, []);

  // GPU-accelerated progress bar fill using translateX inside overflow:hidden
  useEffect(() => {
    Animated.timing(animProgress, {
      toValue: clampedTarget,
      duration: reduceMotion ? 160 : 380,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [clampedTarget, animProgress, reduceMotion]);

  // Subtle breathing logo float & warm halo pulse
  useEffect(() => {
    if (reduceMotion) {
      glowPulseAnim.setValue(0.5);
      logoFloatAnim.setValue(0.5);
      return;
    }

    const glowLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(glowPulseAnim, {
          toValue: 1,
          duration: 1650,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(glowPulseAnim, {
          toValue: 0,
          duration: 1650,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ])
    );

    const floatLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(logoFloatAnim, {
          toValue: 1,
          duration: 1900,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(logoFloatAnim, {
          toValue: 0,
          duration: 1900,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ])
    );

    glowLoop.start();
    floatLoop.start();
    return () => {
      glowLoop.stop();
      floatLoop.stop();
    };
  }, [glowPulseAnim, logoFloatAnim, reduceMotion]);

  // Traveling gloss shimmer across the golden fill bar
  useEffect(() => {
    if (reduceMotion) return;
    const shimmerLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(shimmerAnim, {
          toValue: 1,
          duration: 1600,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.delay(500),
        Animated.timing(shimmerAnim, {
          toValue: 0,
          duration: 0,
          useNativeDriver: true,
        }),
      ])
    );
    shimmerLoop.start();
    return () => shimmerLoop.stop();
  }, [shimmerAnim, reduceMotion]);

  // Smooth rotating gameplay tips
  useEffect(() => {
    const intervalId = setInterval(() => {
      Animated.parallel([
        Animated.timing(tipFadeAnim, {
          toValue: 0,
          duration: reduceMotion ? 100 : 180,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(tipSlideAnim, {
          toValue: reduceMotion ? 0 : -4,
          duration: reduceMotion ? 100 : 180,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
      ]).start(({ finished }) => {
        if (!finished) return;
        setTipIndex((prev) => getNextLoadingTipIndex(prev));
        tipSlideAnim.setValue(reduceMotion ? 0 : 5);
        Animated.parallel([
          Animated.timing(tipFadeAnim, {
            toValue: 1,
            duration: reduceMotion ? 120 : 220,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          }),
          Animated.timing(tipSlideAnim, {
            toValue: 0,
            duration: reduceMotion ? 120 : 220,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          }),
        ]).start();
      });
    }, 2600);

    return () => clearInterval(intervalId);
  }, [reduceMotion, tipFadeAnim, tipSlideAnim]);

  const handleRootLayout = () => {
    if (!hasFiredReady.current) {
      hasFiredReady.current = true;
      onReady?.();
    }
  };

  // Responsive metrics across phones, tablets & landscape
  const shortEdge = Math.min(screenWidth, screenHeight);
  const isCompactHeight = screenHeight < 640;
  const logoWidth = Math.round(Math.min(344, Math.max(220, shortEdge * 0.8)));
  const logoHeight = Math.round(logoWidth * (1545 / 2048));
  const glowSize = Math.round(logoWidth * 1.24);
  const cardScale = Math.min(1.05, Math.max(0.75, shortEdge / 390));
  const barWidth = Math.round(Math.min(320, Math.max(220, screenWidth * 0.74)));
  const barTrackInnerWidth = barWidth - 14;

  const fillTranslateX = animProgress.interpolate({
    inputRange: [0, 100],
    outputRange: [-barTrackInnerWidth, 0],
    extrapolate: 'clamp',
  });

  const shimmerTranslateX = shimmerAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [-70, barTrackInnerWidth + 40],
  });

  const glowScale = glowPulseAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.95, 1.07],
  });
  const glowOpacity = glowPulseAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.68, 1],
  });

  const logoTranslateY = logoFloatAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [-5, 5],
  });

  const formattedStatus = status.trim().toUpperCase() || 'SHUFFLING DECK...';

  return (
    <View style={styles.container} onLayout={handleRootLayout}>
      {/* Official Painted Scenic Sunset Valley Background (`assets/background1.png`) */}
      <Image
        source={SCENIC_BG}
        fadeDuration={0}
        resizeMode="cover"
        style={styles.bgImage}
      />

      {/* Ambient Sky Stars from `assets/home/` */}
      <Image
        source={STAR_5PT}
        fadeDuration={0}
        style={[styles.skyStar, { left: '22%', top: '12%' }]}
        resizeMode="contain"
      />
      <Image
        source={SPARKLE_4PT}
        fadeDuration={0}
        style={[styles.skySparkle, { right: '20%', top: '19%' }]}
        resizeMode="contain"
      />

      {/* Real In-Game Rival Cards Gently Floating in Background Corners */}
      {FLOATING_CARDS.map((spec) => (
        <FloatingGameCard
          key={spec.id}
          spec={spec}
          sizeScale={cardScale}
          reduceMotion={reduceMotion}
        />
      ))}

      {/* Main Vertical Safe-Area Layout */}
      <View
        style={[
          styles.safeContent,
          {
            paddingTop: Math.max(insets.top + 16, isCompactHeight ? 18 : 36),
            paddingBottom: Math.max(insets.bottom + 20, isCompactHeight ? 18 : 38),
          },
        ]}
      >
        {/* Centerpiece Hero: Pulsing Warm Glow + Official Rival Card Logo */}
        <View style={styles.heroSlot}>
          <View style={styles.heroCenterBox}>
            <Animated.View
              pointerEvents="none"
              style={[
                styles.heroAura,
                {
                  width: glowSize,
                  height: glowSize * 0.82,
                  opacity: glowOpacity,
                  transform: [{ scale: glowScale }],
                },
              ]}
            >
              <Svg width="100%" height="100%" viewBox="0 0 100 100">
                <Defs>
                  <RadialGradient id="logoWarmAura" cx="50%" cy="50%" r="50%">
                    <Stop offset="0%" stopColor="#FFF099" stopOpacity="0.82" />
                    <Stop offset="45%" stopColor="#FBBF24" stopOpacity="0.38" />
                    <Stop offset="100%" stopColor="#F59E0B" stopOpacity="0" />
                  </RadialGradient>
                </Defs>
                <Circle cx="50" cy="50" r="48" fill="url(#logoWarmAura)" />
              </Svg>
            </Animated.View>

            <Animated.View style={{ transform: [{ translateY: logoTranslateY }] }}>
              <Image
                source={RIVAL_LOGO}
                fadeDuration={0}
                resizeMethod="scale"
                style={{ width: logoWidth, height: logoHeight }}
                resizeMode="contain"
                accessibilityLabel="Rival Card Logo"
              />
            </Animated.View>
          </View>
        </View>

        {/* Bottom Progress Capsule, Outlined Status & Rotating Gameplay Tip */}
        <View style={styles.bottomLoaderArea}>
          <View style={[styles.progressOuterRim, { width: barWidth }]}>
            <View style={styles.progressTrack}>
              <View style={styles.trackTopHighlight} />

              {/* GPU-Composited Animated Golden Progress Fill */}
              <Animated.View
                style={[
                  styles.progressFillClip,
                  {
                    width: barTrackInnerWidth,
                    opacity: clampedTarget > 0 ? 1 : 0,
                    transform: [{ translateX: fillTranslateX }],
                  },
                ]}
              >
                <Svg
                  width="100%"
                  height="100%"
                  viewBox="0 0 100 30"
                  preserveAspectRatio="none"
                  style={StyleSheet.absoluteFill}
                >
                  <Defs>
                    <LinearGradient id="goldFill" x1="0%" y1="0%" x2="0%" y2="100%">
                      <Stop offset="0%" stopColor="#FFF39E" />
                      <Stop offset="28%" stopColor="#FFD23F" />
                      <Stop offset="76%" stopColor="#F59E0B" />
                      <Stop offset="100%" stopColor="#C96A04" />
                    </LinearGradient>
                  </Defs>
                  <Rect x="0" y="0" width="100" height="30" fill="url(#goldFill)" />
                </Svg>

                <View style={styles.goldGlossHighlight} />

                {!reduceMotion && (
                  <Animated.View
                    pointerEvents="none"
                    style={[
                      styles.goldShimmerSweep,
                      { transform: [{ translateX: shimmerTranslateX }, { skewX: '-22deg' }] },
                    ]}
                  />
                )}
              </Animated.View>
            </View>
          </View>

          {/* Bold Outlined Loading Status Text */}
          <View style={styles.statusContainer}>
            <OutlinedLabel text={formattedStatus} style={styles.statusText} />
          </View>

          {/* Rotating Gameplay Tip */}
          <Animated.View
            style={[
              styles.tipPill,
              {
                opacity: tipFadeAnim,
                transform: [{ translateY: tipSlideAnim }],
              },
            ]}
          >
            <Text numberOfLines={2} maxFontSizeMultiplier={1.15} style={styles.tipText}>
              <Text style={styles.tipPrefix}>TIP: </Text>
              {LOADING_TIPS[tipIndex]}
            </Text>
          </Animated.View>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0B1020',
    position: 'relative',
    overflow: 'hidden',
  },
  bgImage: {
    ...StyleSheet.absoluteFill,
    width: '100%',
    height: '100%',
  },
  skyStar: {
    position: 'absolute',
    width: 18,
    height: 18,
    opacity: 0.72,
    zIndex: 2,
  },
  skySparkle: {
    position: 'absolute',
    width: 16,
    height: 16,
    opacity: 0.75,
    zIndex: 2,
  },
  floatingCardWrap: {
    position: 'absolute',
    zIndex: 3,
  },
  safeContent: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    zIndex: 10,
  },
  heroSlot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
  },
  heroCenterBox: {
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  heroAura: {
    position: 'absolute',
  },
  bottomLoaderArea: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingBottom: 6,
  },
  progressOuterRim: {
    height: 36,
    borderRadius: 999,
    backgroundColor: OUTLINE_COLOR,
    padding: 4,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.48,
    shadowRadius: 10,
    elevation: 10,
  },
  progressTrack: {
    flex: 1,
    borderRadius: 999,
    backgroundColor: '#192236',
    borderWidth: 1.5,
    borderColor: '#364362',
    padding: 3,
    overflow: 'hidden',
    position: 'relative',
    justifyContent: 'center',
  },
  trackTopHighlight: {
    position: 'absolute',
    top: 0,
    left: 8,
    right: 8,
    height: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
  progressFillClip: {
    height: '100%',
    borderRadius: 999,
    overflow: 'hidden',
    position: 'relative',
    borderWidth: 1,
    borderColor: '#B45309',
  },
  goldGlossHighlight: {
    position: 'absolute',
    top: 2,
    left: 6,
    right: 6,
    height: 4.5,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.56)',
  },
  goldShimmerSweep: {
    position: 'absolute',
    top: -4,
    bottom: -4,
    width: 34,
    backgroundColor: 'rgba(255, 255, 255, 0.34)',
  },
  statusContainer: {
    marginTop: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  outlinedWrap: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  outlinedStroke: {
    position: 'absolute',
    left: 0,
    right: 0,
    textAlign: 'center',
  },
  statusText: {
    fontFamily: CARTOON_FONT,
    fontWeight: '900',
    fontSize: 17.5,
    color: '#FFFFFF',
    letterSpacing: 1.1,
    textAlign: 'center',
  },
  tipPill: {
    marginTop: 10,
    backgroundColor: 'rgba(10, 15, 28, 0.78)',
    borderWidth: 1.5,
    borderColor: 'rgba(251, 191, 36, 0.45)',
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 6,
    maxWidth: 336,
  },
  tipText: {
    fontFamily: CARTOON_SEMIBOLD,
    fontWeight: '600',
    fontSize: 11.5,
    lineHeight: 15,
    color: '#F8FAFC',
    textAlign: 'center',
  },
  tipPrefix: {
    fontFamily: CARTOON_FONT,
    fontWeight: '800',
    color: '#FBBF24',
  },
});
