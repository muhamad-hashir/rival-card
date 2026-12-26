// src/screens/LoadingScreen.tsx - Boot screen: the home page with sun rays, a flipping hand of cards and a tip
//
// The page and the logo stand exactly where the home screen has them, so the game opens without a jump.
// Every animation runs on the UI thread, because the JS thread is busy starting the game.
// It counts as ready once every picture is drawn. Until then the splash screen of the phone covers it.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Image, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useFonts } from 'expo-font';
import Animated, {
  Easing,
  cancelAnimation,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import type { SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { CardView, hasCardPicture } from '../components/CardView';
import { ComicBackdrop, CREAM_BG } from '../components/ComicBackdrop';
import { CoachMascot } from '../components/TutorialCoach';
import { COMIC_NAVY } from '../components/ui/ComicButton';
import { FONT_ASSETS, FONT_DISPLAY, FONT_LABEL } from '../styles/typography';
import type { Card } from '../types';
import { LOGO_ASPECT, getHomeLayout } from '../utils/homeLayout';

const RIVAL_LOGO = require('../../assets/logo.png');
const LOGO_HALO = require('../../assets/home/comic/logo-halo.png');
const STAR = require('../../assets/home/star-5pt.png');

export interface LoadingScreenProps {
  progress?: number;
  status?: string;
  /** The whole screen is drawn: the splash screen can go. */
  onReady?: () => void;
}

export const LOADING_TIPS: readonly string[] = [
  'Save a Shield or Mirror card to block +2 and +4 attacks!',
  'Call RIVAL before playing your second-to-last card!',
  'Stack +2 on +2 or +4 on +4 to turn up the heat!',
  'Wild Swap and Mute cards can flip any match in one turn!',
  'Level up to unlock new avatars in your profile!',
];
const TIP_TIME = 3600;

export function clampProgress(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(Math.max(value, 0), 100);
}

export function getNextLoadingTipIndex(currentIndex: number, totalTips: number = LOADING_TIPS.length): number {
  if (totalTips <= 0) return 0;
  return (currentIndex + 1) % totalTips;
}

// ---------------------------------------------------------------- Sun rays

const RAY_COUNT = 12;

/** Gold rays turning slowly behind the logo. Plain triangles: a drawing this big would cost a lot of memory. */
const SunRays: React.FC<{ centerX: number; centerY: number; radius: number }> = ({ centerX, centerY, radius }) => {
  const reduceMotion = useReducedMotion();
  const turn = useSharedValue(0);
  useEffect(() => {
    if (reduceMotion) return;
    turn.value = withRepeat(withTiming(1, { duration: 48000, easing: Easing.linear }), -1);
    return () => cancelAnimation(turn);
  }, [reduceMotion, turn]);
  const raysStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.value * 360}deg` }] }));

  const halfWidth = radius * Math.tan(Math.PI / RAY_COUNT / 2);
  const square = { width: radius * 2, height: radius * 2 };
  return (
    <Animated.View style={[styles.absolute, square, { left: centerX - radius, top: centerY - radius }, raysStyle]}>
      {Array.from({ length: RAY_COUNT }, (_, i) => (
        <View
          key={i}
          style={[styles.absolute, square, { transform: [{ rotate: `${(i * 360) / RAY_COUNT}deg` }] }]}
        >
          <View
            style={[
              styles.ray,
              {
                left: radius - halfWidth,
                borderLeftWidth: halfWidth,
                borderRightWidth: halfWidth,
                borderTopWidth: radius,
              },
            ]}
          />
        </View>
      ))}
    </Animated.View>
  );
};

// ---------------------------------------------------------------- Hand of cards

const demoCard = (color: Card['color'], value: Card['value']): Card => ({
  id: `loading_${color}_${value}`,
  color,
  value,
  scoreValue: 0,
});

/** Each place in the hand: the card at the start, and the special card it turns into. */
const HAND: readonly [Card, Card][] = [
  [demoCard('red', '7'), demoCard('wild', 'mirror')],
  [demoCard('blue', 'skip'), demoCard('wild', 'mute')],
  [demoCard('wild', 'wild'), demoCard('wild', 'wild_draw4')],
  [demoCard('green', 'reverse'), demoCard('wild', 'rival_swap')],
  [demoCard('yellow', 'draw2'), demoCard('wild', 'shield')],
];
const PICTURE_CARD_IDS = HAND.flat()
  .filter(({ value }) => hasCardPicture(value))
  .map(({ id }) => id);
const CARD_WIDTH = 62;
const CARD_HEIGHT = 90;
const CARD_STEP = 46;
const HAND_WIDTH = CARD_STEP * (HAND.length - 1) + CARD_WIDTH;
/** Room above the cards for the hop, and below them for the outer cards of the fan. */
const HOP = 24;
const HAND_HEIGHT = CARD_HEIGHT + HOP + 16;
const getHandSize = (scale: number) => ({ width: HAND_WIDTH * scale, height: HAND_HEIGHT * scale });
const WAVE_TIME = 1500;
const WAVE_DELAY = 200;
const FLIP_LENGTH = 0.36;
const FLIP_DELAY = 0.13;
/** From the first card being dealt until every special card has been turned over, and a short look at them. */
export const FULL_HAND_TIME = WAVE_DELAY + WAVE_TIME * (FLIP_DELAY * (HAND.length - 1) + FLIP_LENGTH) + 180;
const OPAQUE = { opacity: 1 };

/** `wave` runs from 0 to 2: the first wave turns the hand into special cards, the second turns it back. */
const FlippingGameCard: React.FC<{
  index: number;
  wave: SharedValue<number>;
  dealt: SharedValue<number>;
  onPictureReady: (cardId: string) => void;
}> = ({ index, wave, dealt, onPictureReady }) => {
  const place = index - (HAND.length - 1) / 2;
  const cardStyle = useAnimatedStyle(() => {
    const flip = Math.min(1, Math.max(0, ((wave.value % 1) - index * FLIP_DELAY) / FLIP_LENGTH));
    const height = Math.sin(flip * Math.PI);
    return {
      transform: [
        { translateX: place * CARD_STEP * dealt.value },
        { translateY: place * place * 4 * dealt.value - height * HOP },
        { rotate: `${place * 7 * dealt.value}deg` },
        { scaleX: Math.max(0.02, Math.abs(Math.cos(flip * Math.PI))) },
      ],
    };
  });
  const turned = (value: number) => {
    'worklet';
    const middle = index * FLIP_DELAY + FLIP_LENGTH / 2;
    return value >= middle && value < 1 + middle;
  };
  const frontStyle = useAnimatedStyle(() => ({ opacity: turned(wave.value) ? 0 : 1 }));
  const specialStyle = useAnimatedStyle(() => ({ opacity: turned(wave.value) ? 1 : 0 }));
  const [front, special] = HAND[index];
  return (
    <Animated.View style={[styles.card, cardStyle]}>
      <Animated.View style={frontStyle}>
        <CardView
          card={front}
          size="medium"
          disabled
          style={OPAQUE}
          onPictureReady={() => onPictureReady(front.id)}
        />
      </Animated.View>
      <Animated.View style={[styles.absolute, specialStyle]}>
        <CardView
          card={special}
          size="medium"
          disabled
          style={OPAQUE}
          onPictureReady={() => onPictureReady(special.id)}
        />
      </Animated.View>
    </Animated.View>
  );
};

interface CardHandProps {
  scale: number;
  /** The cards are dealt from this moment on. */
  isShown: boolean;
  /** Every card has its picture, also the special cards that only appear after the flip. */
  onReady: () => void;
}

const CardHand: React.FC<CardHandProps> = ({ scale, isShown, onReady }) => {
  const reduceMotion = useReducedMotion();
  const missing = useRef(new Set(PICTURE_CARD_IDS));
  const handlePictureReady = useCallback(
    (cardId: string) => {
      if (missing.current.delete(cardId) && missing.current.size === 0) onReady();
    },
    [onReady]
  );
  const wave = useSharedValue(0);
  const dealt = useSharedValue(reduceMotion ? 1 : 0.15);
  useEffect(() => {
    if (reduceMotion || !isShown) return;
    dealt.value = withSpring(1, { mass: 1, damping: 16, stiffness: 190 });
    wave.value = withDelay(
      WAVE_DELAY,
      withRepeat(withTiming(2, { duration: WAVE_TIME * 2, easing: Easing.linear }), -1)
    );
    return () => {
      cancelAnimation(dealt);
      cancelAnimation(wave);
    };
  }, [dealt, isShown, reduceMotion, wave]);
  return (
    <View style={[getHandSize(scale), !isShown && styles.hidden]} accessible={false} aria-hidden>
      <View style={[styles.hand, { transform: [{ scale }] }]}>
        {HAND.map((_, i) => (
          <FlippingGameCard key={i} index={i} wave={wave} dealt={dealt} onPictureReady={handlePictureReady} />
        ))}
      </View>
    </View>
  );
};

// ---------------------------------------------------------------- Loading bar

const BAR_HEIGHT = 30;
const BAR_BORDER = 3;
const STAR_SIZE = 40;
const SHINE_WIDTH = 34;

const LoadingBar: React.FC<{ width: number; progress: number }> = ({ width, progress }) => {
  const reduceMotion = useReducedMotion();
  const inner = width - BAR_BORDER * 2;
  const filled = useSharedValue(progress);
  const shine = useSharedValue(0);

  // Go to the new value, then creep on a little, so a slow step never looks frozen
  useEffect(() => {
    const creepTo = progress < 100 ? progress + (100 - progress) * 0.25 : 100;
    filled.value = withSequence(
      withTiming(progress, { duration: 380, easing: Easing.out(Easing.cubic) }),
      withTiming(creepTo, { duration: 6000, easing: Easing.out(Easing.quad) })
    );
  }, [filled, progress]);

  useEffect(() => {
    if (reduceMotion) return;
    shine.value = withRepeat(withTiming(1, { duration: 1700, easing: Easing.inOut(Easing.ease) }), -1);
    return () => cancelAnimation(shine);
  }, [reduceMotion, shine]);

  const fillStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: (filled.value / 100 - 1) * inner }],
  }));
  const shineStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: interpolate(shine.value, [0, 1], [-SHINE_WIDTH * 2, inner]) }, { skewX: '-22deg' }],
  }));
  const starStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: (filled.value / 100) * inner + BAR_BORDER - STAR_SIZE / 2 },
      { rotate: `${filled.value * 3.6}deg` },
    ],
  }));
  return (
    <View
      style={{ width }}
      accessibilityRole="progressbar"
      accessibilityLabel="Loading"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(progress) }}
    >
      <View style={styles.barTrack}>
        <Animated.View style={[styles.barFill, fillStyle]}>
          <Svg width="100%" height="100%" viewBox="0 0 100 30" preserveAspectRatio="none">
            <Defs>
              <LinearGradient id="goldFill" x1="0%" y1="0%" x2="0%" y2="100%">
                <Stop offset="0%" stopColor="#FFE36B" />
                <Stop offset="55%" stopColor="#FFC629" />
                <Stop offset="100%" stopColor="#F08A00" />
              </LinearGradient>
            </Defs>
            <Rect x="0" y="0" width="100" height="30" fill="url(#goldFill)" />
          </Svg>
          <View style={styles.barGloss} />
          {!reduceMotion && <Animated.View style={[styles.goldShimmerSweep, shineStyle]} />}
        </Animated.View>
      </View>
      <Animated.Image source={STAR} fadeDuration={0} style={[styles.barStar, starStyle]} />
    </View>
  );
};

// ---------------------------------------------------------------- Tip

const TipBubble: React.FC<{ width: number; mascotHeight: number }> = ({ width, mascotHeight }) => {
  const reduceMotion = useReducedMotion();
  // Start with a different tip each time: a quick start only ever shows the first one
  const [tipIndex, setTipIndex] = useState(() => Math.floor(Math.random() * LOADING_TIPS.length));
  const shown = useSharedValue(1);

  useEffect(() => {
    const timer = setInterval(() => setTipIndex((current) => getNextLoadingTipIndex(current)), TIP_TIME);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    shown.value = 0;
    shown.value = withTiming(1, { duration: reduceMotion ? 120 : 260, easing: Easing.out(Easing.cubic) });
  }, [reduceMotion, shown, tipIndex]);

  const tipStyle = useAnimatedStyle(() => ({
    opacity: shown.value,
    transform: [{ translateY: reduceMotion ? 0 : (1 - shown.value) * 6 }],
  }));
  return (
    <View style={[styles.tipRow, { width }]}>
      <CoachMascot height={mascotHeight} hopKey={`tip_${tipIndex}`} />
      <View style={styles.bubble}>
        <View style={styles.bubbleTail} />
        <Animated.View style={tipStyle}>
          <Text style={styles.tipTitle}>TIP</Text>
          <Text style={styles.tipText} numberOfLines={3} maxFontSizeMultiplier={1.15}>
            {LOADING_TIPS[tipIndex]}
          </Text>
        </Animated.View>
      </View>
    </View>
  );
};

// ---------------------------------------------------------------- Screen

const TIP_HEIGHT = 84;
const BAR_BLOCK_HEIGHT = 64;
const MAX_CONTENT_WIDTH = 360;
/** Below this the cards are too small to be worth showing. */
const MIN_HAND_SCALE = 0.45;
/** Show the screen anyway when a picture or font takes longer than this. The cards wait for their pictures. */
const MAX_WAIT = 3000;

export const LoadingScreen: React.FC<LoadingScreenProps> = ({ progress = 0, status = 'Shuffling deck...', onReady }) => {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  // App.tsx loads these fonts too; this only tells when they are here. Until then no text is shown,
  // because Android keeps a text in the wrong font once it is drawn.
  const [fontsLoaded, fontError] = useFonts(FONT_ASSETS);
  const isTextReady = fontsLoaded || !!fontError;

  const layout = getHomeLayout(width, height, insets.top, insets.bottom);
  const isLandscape = width > height;
  const logoWidth = isLandscape ? Math.min(width * 0.4, (height * 0.66) / LOGO_ASPECT) : layout.logoWidth;
  const logoHeight = logoWidth * LOGO_ASPECT;
  const logoX = isLandscape ? width * 0.27 : width / 2;
  const logoY = isLandscape ? height * 0.47 : layout.logoCenterY;

  // The loader stands below the logo, or beside it when the phone lies on its side
  const loader = isLandscape
    ? { left: width * 0.5, right: 24, top: 20, bottom: 20 }
    : { left: 0, right: 0, top: logoY + logoHeight / 2 + 10, bottom: Math.max(98 * layout.decor, insets.bottom + 12) };
  const loaderHeight = height - loader.top - loader.bottom;
  const contentWidth = Math.min(width - loader.left - loader.right - 48, MAX_CONTENT_WIDTH);
  const handScale = Math.min(1.2, (contentWidth - 24) / HAND_WIDTH, (loaderHeight - TIP_HEIGHT - BAR_BLOCK_HEIGHT - 24) / HAND_HEIGHT);
  const hasHand = handScale > MIN_HAND_SCALE;

  const [isLogoReady, setIsLogoReady] = useState(false);
  const [isHandReady, setIsHandReady] = useState(false);
  const [isTimeUp, setIsTimeUp] = useState(false);
  const handleLogoReady = useCallback(() => setIsLogoReady(true), []);
  const handleHandReady = useCallback(() => setIsHandReady(true), []);
  const isShown = isTimeUp || (isTextReady && isLogoReady && (isHandReady || !hasHand));
  useEffect(() => {
    const timer = setTimeout(() => setIsTimeUp(true), MAX_WAIT);
    return () => clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (isShown) onReady?.();
  }, [isShown, onReady]);

  const logoScale = useSharedValue(reduceMotion ? 1 : 0.88);
  const logoFloat = useSharedValue(0);
  useEffect(() => {
    if (reduceMotion || !isShown) return;
    logoScale.value = withSpring(1, { mass: 1, damping: 11, stiffness: 210 });
    logoFloat.value = withRepeat(withTiming(-4, { duration: 1800, easing: Easing.inOut(Easing.sin) }), -1, true);
    return () => {
      cancelAnimation(logoScale);
      cancelAnimation(logoFloat);
    };
  }, [isShown, logoFloat, logoScale, reduceMotion]);
  const logoStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: logoFloat.value }, { scale: logoScale.value }],
  }));

  const haloSize = logoWidth * 1.15;
  return (
    <View style={styles.container}>
      <ComicBackdrop
        layout={layout}
        behind={
          <SunRays
            centerX={logoX}
            centerY={logoY}
            radius={Math.hypot(Math.max(logoX, width - logoX), Math.max(logoY, height - logoY))}
          />
        }
      />

      <View style={styles.stage}>
        <Image
          source={LOGO_HALO}
          fadeDuration={0}
          style={[
            styles.absolute,
            { left: logoX - haloSize / 2, top: logoY - haloSize / 2, width: haloSize, height: haloSize },
          ]}
        />
        <Animated.View
          style={[styles.absolute, { left: logoX - logoWidth / 2, top: logoY - logoHeight / 2 }, logoStyle]}
        >
          <Image
            source={RIVAL_LOGO}
            fadeDuration={0}
            resizeMethod="scale"
            style={{ width: logoWidth, height: logoHeight }}
            resizeMode="contain"
            accessibilityLabel="Rival Card Logo"
            onLoad={handleLogoReady}
            onError={handleLogoReady}
          />
        </Animated.View>

        <View style={[styles.loader, loader]}>
          {hasHand &&
            (isTextReady ? (
              <CardHand scale={handScale} isShown={isShown && isHandReady} onReady={handleHandReady} />
            ) : (
              <View style={getHandSize(handScale)} />
            ))}
          <View style={styles.barBlock}>
            <LoadingBar width={contentWidth} progress={clampProgress(progress)} />
            <Text style={[styles.status, !isTextReady && styles.hidden]} numberOfLines={1} maxFontSizeMultiplier={1.15}>
              {isTextReady ? status : ' '}
            </Text>
          </View>
          <View style={styles.tipSlot}>
            {isTextReady && <TipBubble width={contentWidth} mascotHeight={contentWidth < 300 ? 58 : TIP_HEIGHT - 8} />}
          </View>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: CREAM_BG,
    overflow: 'hidden',
  },
  absolute: {
    position: 'absolute',
  },
  stage: {
    ...StyleSheet.absoluteFill,
    zIndex: 10,
  },
  ray: {
    position: 'absolute',
    top: 0,
    width: 0,
    height: 0,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    borderTopColor: 'rgba(255, 198, 41, 0.3)',
  },
  loader: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'space-evenly',
  },

  hand: {
    width: HAND_WIDTH,
    height: HAND_HEIGHT,
    transformOrigin: 'top left',
  },
  card: {
    position: 'absolute',
    left: (HAND_WIDTH - CARD_WIDTH) / 2,
    top: HOP,
    width: CARD_WIDTH,
    height: CARD_HEIGHT,
  },

  barBlock: {
    alignItems: 'center',
    gap: 9,
  },
  barTrack: {
    height: BAR_HEIGHT,
    borderRadius: BAR_HEIGHT / 2,
    borderWidth: BAR_BORDER,
    borderBottomWidth: BAR_BORDER + 2,
    borderColor: COMIC_NAVY,
    backgroundColor: '#FFFFFF',
    overflow: 'hidden',
  },
  barFill: {
    width: '100%',
    height: '100%',
    overflow: 'hidden',
  },
  barGloss: {
    position: 'absolute',
    top: 3,
    left: 6,
    right: 14,
    height: 5,
    borderRadius: 3,
    backgroundColor: 'rgba(255, 255, 255, 0.6)',
  },
  goldShimmerSweep: {
    position: 'absolute',
    top: -4,
    bottom: -4,
    width: SHINE_WIDTH,
    backgroundColor: 'rgba(255, 255, 255, 0.4)',
  },
  barStar: {
    position: 'absolute',
    left: 0,
    top: (BAR_HEIGHT - STAR_SIZE) / 2 - 1,
    width: STAR_SIZE,
    height: STAR_SIZE,
    resizeMode: 'contain',
  },
  status: {
    ...FONT_DISPLAY,
    fontSize: 18,
    lineHeight: 22,
    letterSpacing: 0.4,
    color: COMIC_NAVY,
    textAlign: 'center',
  },
  hidden: {
    opacity: 0,
  },

  tipSlot: {
    minHeight: TIP_HEIGHT,
    justifyContent: 'center',
  },
  tipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  bubble: {
    flex: 1,
    minHeight: 68,
    justifyContent: 'center',
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 18,
    borderWidth: 2.5,
    borderBottomWidth: 4.5,
    borderColor: COMIC_NAVY,
    backgroundColor: '#FFFFFF',
  },
  bubbleTail: {
    position: 'absolute',
    left: -9,
    top: '42%',
    width: 14,
    height: 14,
    borderLeftWidth: 2.5,
    borderBottomWidth: 2.5,
    borderColor: COMIC_NAVY,
    backgroundColor: '#FFFFFF',
    transform: [{ rotate: '45deg' }],
  },
  tipTitle: {
    ...FONT_DISPLAY,
    fontSize: 13,
    lineHeight: 16,
    letterSpacing: 0.6,
    color: '#D9480F',
  },
  tipText: {
    ...FONT_LABEL,
    fontSize: 13.5,
    lineHeight: 17.5,
    color: '#3B4A6B',
  },
});
