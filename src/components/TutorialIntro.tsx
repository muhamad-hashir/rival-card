// src/components/TutorialIntro.tsx - CoachBot says hello before the practice match and shows what it covers
//
// A plain layer over the table, not a Modal: it opens while the phone is still turning to landscape.
import React, { useEffect, useState } from 'react';
import { Image, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { TUTORIAL_CHAPTERS } from '../constants/tutorialScenario';
import { hapticsService } from '../services/hapticsService';
import { soundService } from '../services/soundService';
import { tutorialService } from '../services/tutorialService';
import { FONT_DISPLAY, FONT_LABEL } from '../styles/typography';
import { CoachMascot, HighlightedText } from './TutorialCoach';
import { TutorialReward } from './TutorialReward';
import { COMIC_NAVY, ComicButton } from './ui/ComicButton';
import { PopInView } from './ui/PopInView';

const HALO = require('../../assets/home/comic/logo-halo.png');
const CHAPTER_COLORS = ['#2F8FEA', '#EF4351', '#8B46D6', '#22B45A'];

export const TutorialIntro: React.FC<{ onStart: () => void }> = ({ onStart }) => {
  const { height } = useWindowDimensions();
  const [hasReward, setHasReward] = useState(false);

  useEffect(() => {
    let isMounted = true;
    void tutorialService.hasCompletedTutorial().then((isCompleted) => {
      if (isMounted) setHasReward(!isCompleted);
    });
    return () => {
      isMounted = false;
    };
  }, []);

  const handleStart = () => {
    void hapticsService.validPlay();
    soundService.playCardDraw();
    onStart();
  };

  const coachHeight = Math.min(150, height * 0.4);
  return (
    <View style={styles.backdrop} testID="tutorial-intro">
      <PopInView style={styles.card}>
        <View style={styles.coachColumn}>
          <Image source={HALO} fadeDuration={0} style={styles.halo} resizeMode="contain" />
          <CoachMascot height={coachHeight} />
        </View>

        <View style={styles.content}>
          <Text style={styles.title}>Hi, I&apos;m CoachBot!</Text>
          <HighlightedText
            text="Play one quick match against me and learn every move. *Empty your hand first* to win!"
            style={styles.text}
          />

          <View style={styles.chapters}>
            {TUTORIAL_CHAPTERS.map(({ title, summary }, i) => (
              <View key={title} style={styles.chapter}>
                <View style={[styles.chapterNumber, { backgroundColor: CHAPTER_COLORS[i] }]}>
                  <Text style={styles.chapterNumberText}>{i + 1}</Text>
                </View>
                <View style={styles.chapterTexts}>
                  <Text style={styles.chapterTitle}>{title}</Text>
                  <Text style={styles.chapterSummary} numberOfLines={1}>
                    {summary}
                  </Text>
                </View>
              </View>
            ))}
          </View>

          <View style={styles.footer}>
            <ComicButton
              width={150}
              height={48}
              radius={15}
              faceColor="#22B45A"
              lipColor="#15803D"
              onPress={handleStart}
              testID="tutorial-intro-start"
              accessibilityLabel="Start the tutorial"
            >
              <View style={styles.startContent}>
                <Text style={styles.startText}>Let&apos;s go!</Text>
              </View>
            </ComicButton>
            {hasReward && <TutorialReward />}
          </View>
        </View>
      </PopInView>
    </View>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 1100,
    elevation: 30,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 14,
    backgroundColor: 'rgba(13, 22, 50, 0.72)',
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    maxWidth: 620,
    gap: 14,
    paddingVertical: 16,
    paddingLeft: 12,
    paddingRight: 20,
    borderRadius: 24,
    borderWidth: 3,
    borderBottomWidth: 7,
    borderColor: COMIC_NAVY,
    backgroundColor: '#FFF8ED',
  },
  coachColumn: {
    width: '33%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  halo: {
    position: 'absolute',
    width: 230,
    height: 230,
  },
  content: {
    flex: 1,
  },
  title: {
    ...FONT_DISPLAY,
    fontSize: 26,
    lineHeight: 31,
    color: COMIC_NAVY,
    marginBottom: 3,
  },
  text: {
    ...FONT_LABEL,
    fontSize: 14,
    lineHeight: 19,
    color: '#3B4A6B',
  },
  chapters: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginTop: 12,
    marginBottom: 14,
    rowGap: 9,
  },
  chapter: {
    width: '50%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingRight: 6,
  },
  chapterNumber: {
    width: 30,
    height: 30,
    borderRadius: 10,
    borderWidth: 2,
    borderBottomWidth: 3.5,
    borderColor: COMIC_NAVY,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chapterNumberText: {
    ...FONT_DISPLAY,
    fontSize: 15,
    lineHeight: 18,
    color: '#FFFFFF',
  },
  chapterTexts: {
    flexShrink: 1,
  },
  chapterTitle: {
    ...FONT_DISPLAY,
    fontSize: 14.5,
    lineHeight: 17.5,
    color: COMIC_NAVY,
  },
  chapterSummary: {
    ...FONT_LABEL,
    fontSize: 11.5,
    lineHeight: 14.5,
    color: '#5B6785',
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 14,
  },
  startContent: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  startText: {
    ...FONT_DISPLAY,
    fontSize: 21,
    lineHeight: 25,
    color: '#FFFFFF',
  },
});
