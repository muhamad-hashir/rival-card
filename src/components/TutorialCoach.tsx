// src/components/TutorialCoach.tsx - CoachBot with a speech bubble: explains the lesson and shows progress
import React, { useEffect, useState } from 'react';
import { Image, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import type { StyleProp, TextStyle } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { TUTORIAL_CHAPTERS } from '../constants/tutorialScenario';
import type { TutorialDefenseOutcomeExplanation, TutorialStepGuide } from '../constants/tutorialScenario';
import { FONT_DISPLAY, FONT_LABEL, FONT_LABEL_HEAVY } from '../styles/typography';
import { getTutorialBoxRight, TUTORIAL_BOX_LEFT } from '../utils/directionArrowLayout';
import { CardView } from './CardView';
import { COMIC_NAVY, ComicButton } from './ui/ComicButton';
import { PopInView } from './ui/PopInView';

export const COACH_IMAGE = require('../../assets/home/comic/icon-bot.png');
/** Width / height of the CoachBot picture. */
export const COACH_ASPECT = 520 / 424;

const COACH_HEIGHT = 50;
/** Below this the bubble has no room for the two example cards. */
const MIN_HEIGHT_FOR_DEMO = 345;
const HIGHLIGHT_COLOR = '#C2410C';

/** Text in which words between *stars* stand out. */
export const HighlightedText: React.FC<{ text: string; style: StyleProp<TextStyle> }> = ({ text, style }) => (
  <Text style={style}>
    {text.split('*').map((part, i) =>
      i % 2 ? (
        <Text key={i} style={styles.highlight}>
          {part}
        </Text>
      ) : (
        part
      )
    )}
  </Text>
);

/** Floats gently, and hops whenever `hopKey` changes. */
export const CoachMascot: React.FC<{ height: number; hopKey?: string }> = ({ height, hopKey }) => {
  const reduceMotion = useReducedMotion();
  const float = useSharedValue(0);
  const hop = useSharedValue(0);

  useEffect(() => {
    if (reduceMotion) return;
    float.value = withRepeat(withTiming(1, { duration: 1100, easing: Easing.inOut(Easing.sin) }), -1, true);
    return () => cancelAnimation(float);
  }, [float, reduceMotion]);

  useEffect(() => {
    if (reduceMotion || !hopKey) return;
    hop.value = withSequence(
      withTiming(1, { duration: 130, easing: Easing.out(Easing.quad) }),
      withTiming(0, { duration: 320, easing: Easing.bounce })
    );
  }, [hop, hopKey, reduceMotion]);

  const mascotStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: -float.value * height * 0.05 - hop.value * height * 0.22 },
      { rotate: `${-3 + float.value * 4 + hop.value * 6}deg` },
    ],
  }));
  return (
    <Animated.View style={mascotStyle}>
      <Image source={COACH_IMAGE} fadeDuration={0} style={{ height, width: height * COACH_ASPECT }} />
    </Animated.View>
  );
};

const ChapterProgress: React.FC<{ done: number }> = ({ done }) => (
  <View style={styles.progressRow}>
    {TUTORIAL_CHAPTERS.map(({ title, from, to }) => {
      const lessons = to - from + 1;
      const filled = Math.max(0, Math.min(lessons, done - from + 1));
      return (
        <View key={title} style={[styles.progressTrack, { flex: lessons }]}>
          <View style={[styles.progressFill, { width: `${(filled / lessons) * 100}%` }]} />
        </View>
      );
    })}
  </View>
);

export interface TutorialCoachProps {
  step: TutorialStepGuide;
  /** After Shield or Mirror: what just happened. The match closes it on Next, or by itself after 12 seconds. */
  notice: TutorialDefenseOutcomeExplanation | null;
  onNext: () => void;
}

export const TutorialCoach: React.FC<TutorialCoachProps> = ({ step, notice, onNext }) => {
  const { width, height } = useWindowDimensions();
  // CoachBot's own turns have no number, so the last lesson is remembered
  const [reached, setReached] = useState(1);
  if (step.stepNumber > reached) setReached(step.stepNumber);

  const isLessonOpen = step.stepNumber > 0 && !notice;
  // After Shield or Mirror the guide already points at the next lesson
  const lesson = notice ? Math.max(1, reached - 1) : reached;
  const chapter = TUTORIAL_CHAPTERS.find(({ to }) => lesson <= to) ?? TUTORIAL_CHAPTERS[0];
  const bubbleKey = notice ? `notice_${notice.type}` : `${step.id}_${reached}`;
  const demo = !notice && height >= MIN_HEIGHT_FOR_DEMO ? step.demo : undefined;

  return (
    <View
      pointerEvents="box-none"
      style={[styles.root, { width: getTutorialBoxRight(width) - TUTORIAL_BOX_LEFT }]}
      testID="tutorial-coach"
    >
      <View style={styles.topRow} pointerEvents="none">
        <CoachMascot height={COACH_HEIGHT} hopKey={bubbleKey} />
        <View style={styles.chapterPill}>
          <Text style={styles.chapterText} numberOfLines={1}>
            {chapter.title}
          </Text>
          <Text style={styles.counterText}>
            {lesson}/{step.totalSteps}
          </Text>
        </View>
      </View>

      <PopInView key={bubbleKey} style={styles.bubble}>
        <View style={styles.bubbleTail} />
        <Text style={styles.title} accessibilityLiveRegion="polite">
          {notice?.title ?? step.title}
        </Text>
        <HighlightedText text={notice?.explanation ?? step.instruction} style={styles.text} />

        {demo && (
          <View style={styles.demoRow}>
            <CardView card={demo.cards[0]} size="small" disabled style={styles.demoCard} />
            <Text style={styles.demoPlus}>+</Text>
            <CardView card={demo.cards[1]} size="small" disabled style={styles.demoCard} />
            <Text style={styles.demoLabel}>{demo.label}</Text>
          </View>
        )}

        {notice && (
          <View style={styles.nextButton}>
            <ComicButton
              width={92}
              height={36}
              radius={12}
              faceColor="#22B45A"
              lipColor="#15803D"
              onPress={onNext}
              hitSlop={8}
              testID="tutorial-defense-continue-btn"
              accessibilityLabel="Next lesson"
            >
              <View style={styles.nextContent}>
                <Text style={styles.nextText}>Next</Text>
              </View>
            </ComicButton>
          </View>
        )}

        <ChapterProgress done={isLessonOpen ? reached - 1 : lesson} />
      </PopInView>
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    position: 'absolute',
    top: 34,
    left: TUTORIAL_BOX_LEFT,
    zIndex: 960,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingLeft: 6,
    gap: 6,
    zIndex: 2,
    marginBottom: -5,
  },
  chapterPill: {
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 10,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 2,
    borderColor: COMIC_NAVY,
    backgroundColor: '#FFC629',
  },
  chapterText: {
    ...FONT_DISPLAY,
    flexShrink: 1,
    fontSize: 12.5,
    lineHeight: 15.5,
    color: COMIC_NAVY,
  },
  counterText: {
    ...FONT_LABEL_HEAVY,
    fontSize: 11,
    lineHeight: 14,
    color: '#7A4A00',
  },
  bubble: {
    backgroundColor: '#FFF8ED',
    borderRadius: 16,
    borderWidth: 2.5,
    borderColor: COMIC_NAVY,
    borderBottomWidth: 5,
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 9,
  },
  bubbleTail: {
    position: 'absolute',
    top: -8,
    left: 66,
    width: 13,
    height: 13,
    backgroundColor: '#FFF8ED',
    borderLeftWidth: 2.5,
    borderTopWidth: 2.5,
    borderColor: COMIC_NAVY,
    transform: [{ rotate: '45deg' }],
  },
  title: {
    ...FONT_DISPLAY,
    fontSize: 16.5,
    lineHeight: 20,
    color: COMIC_NAVY,
    marginBottom: 3,
  },
  text: {
    ...FONT_LABEL,
    fontSize: 12.5,
    lineHeight: 16.5,
    color: '#3B4A6B',
  },
  highlight: {
    ...FONT_LABEL_HEAVY,
    color: HIGHLIGHT_COLOR,
  },
  demoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 7,
  },
  demoCard: {
    opacity: 1,
  },
  demoPlus: {
    ...FONT_DISPLAY,
    fontSize: 16,
    lineHeight: 20,
    color: COMIC_NAVY,
  },
  demoLabel: {
    ...FONT_DISPLAY,
    flexShrink: 1,
    marginLeft: 4,
    fontSize: 13,
    lineHeight: 16,
    color: '#15803D',
  },
  nextButton: {
    alignSelf: 'flex-end',
    marginTop: 6,
  },
  nextContent: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nextText: {
    ...FONT_DISPLAY,
    fontSize: 15,
    lineHeight: 18,
    color: '#FFFFFF',
  },
  progressRow: {
    flexDirection: 'row',
    gap: 4,
    marginTop: 9,
  },
  progressTrack: {
    height: 7,
    borderRadius: 4,
    backgroundColor: '#E6DCC8',
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 4,
    backgroundColor: '#22B45A',
  },
});
