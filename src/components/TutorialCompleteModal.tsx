// src/components/TutorialCompleteModal.tsx - Celebratory Modal shown when Tutorial finishes
import React from 'react';
import { Image, Modal, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { hapticsService } from '../services/hapticsService';
import { soundService } from '../services/soundService';
import type { TutorialRewardResult } from '../services/tutorialService';
import { FONT_DISPLAY, FONT_LABEL } from '../styles/typography';
import { ModalConfettiBurst } from './ModalConfettiBurst';
import { CoachMascot } from './TutorialCoach';
import { TutorialReward } from './TutorialReward';
import { COMIC_NAVY, ComicButton } from './ui/ComicButton';
import { PopInView } from './ui/PopInView';

const HALO = require('../../assets/home/comic/logo-halo.png');
const STAR = require('../../assets/home/star-5pt.png');
const LEARNED_CARDS = [
  { name: '+2', source: require('../../assets/icons/card/icon_draw2.png') },
  { name: 'Swap', source: require('../../assets/icons/card/icon_swap.png') },
  { name: 'Shield', source: require('../../assets/icons/card/icon_shield.png') },
  { name: 'Wild', source: require('../../assets/icons/card/icon_wild_color_change.png') },
  { name: 'Mirror', source: require('../../assets/icons/card/icon_mirror.png') },
  { name: 'Skip', source: require('../../assets/icons/card/icon_skip.png') },
  { name: '+4', source: require('../../assets/icons/card/icon_wild_4.png') },
  { name: 'Mute', source: require('../../assets/icons/card/icon_mute.png') },
];

export interface TutorialCompleteModalProps {
  visible: boolean;
  rewardResult: TutorialRewardResult | null;
  onContinueHome: () => void;
}

export const TutorialCompleteModal: React.FC<TutorialCompleteModalProps> = ({
  visible,
  rewardResult,
  onContinueHome,
}) => {
  const { height } = useWindowDimensions();

  const handleFinish = () => {
    hapticsService.validPlay();
    soundService.playCardSnap();
    onContinueHome();
  };

  return (
    <Modal
      transparent
      animationType="fade"
      visible={visible}
      onRequestClose={handleFinish}
      statusBarTranslucent
      navigationBarTranslucent
    >
      <View style={styles.backdrop}>
        <ModalConfettiBurst active={visible} />
        <PopInView style={styles.card}>
          <View style={styles.coachColumn}>
            <Image source={HALO} fadeDuration={0} style={styles.halo} />
            <View style={styles.stars}>
              <Image source={STAR} fadeDuration={0} style={[styles.star, styles.starLeft]} />
              <Image source={STAR} fadeDuration={0} style={[styles.star, styles.starMiddle]} />
              <Image source={STAR} fadeDuration={0} style={[styles.star, styles.starRight]} />
            </View>
            <CoachMascot height={Math.min(120, height * 0.32)} hopKey={visible ? 'won' : undefined} />
          </View>

          <View style={styles.content}>
            <Text style={styles.title}>You beat CoachBot!</Text>
            <Text style={styles.text}>You know every move now. Go and find a real rival!</Text>

            <View style={styles.learnedRow} accessible accessibilityLabel="Cards you learned">
              {LEARNED_CARDS.map(({ name, source }) => (
                <View key={name} style={styles.learned}>
                  <View style={styles.learnedIcon}>
                    <Image source={source} fadeDuration={0} style={styles.learnedImage} resizeMode="contain" />
                  </View>
                  <Text style={styles.learnedName}>{name}</Text>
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
                onPress={handleFinish}
                accessibilityLabel="Back to Home"
                testID="tutorial-complete-done"
              >
                <View style={styles.doneContent}>
                  <Text style={styles.doneText}>Let&apos;s play!</Text>
                </View>
              </ComicButton>
              {rewardResult?.awarded ? (
                <TutorialReward coins={rewardResult.coinsAwarded} gems={rewardResult.gemsAwarded} />
              ) : (
                rewardResult && <Text style={styles.replayNote}>You already got the reward for this one.</Text>
              )}
            </View>
          </View>
        </PopInView>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(13, 22, 50, 0.76)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 14,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    maxWidth: 620,
    gap: 14,
    paddingVertical: 18,
    paddingLeft: 12,
    paddingRight: 20,
    borderRadius: 24,
    borderWidth: 3,
    borderBottomWidth: 7,
    borderColor: COMIC_NAVY,
    backgroundColor: '#FFF8ED',
  },
  coachColumn: {
    width: '30%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  halo: {
    position: 'absolute',
    width: 230,
    height: 230,
  },
  stars: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    marginBottom: 4,
  },
  star: {
    width: 32,
    height: 32,
  },
  starLeft: {
    transform: [{ rotate: '-14deg' }],
  },
  starMiddle: {
    width: 44,
    height: 44,
    marginBottom: 8,
  },
  starRight: {
    transform: [{ rotate: '14deg' }],
  },
  content: {
    flex: 1,
  },
  title: {
    ...FONT_DISPLAY,
    fontSize: 27,
    lineHeight: 32,
    color: COMIC_NAVY,
    marginBottom: 2,
  },
  text: {
    ...FONT_LABEL,
    fontSize: 14,
    lineHeight: 19,
    color: '#3B4A6B',
  },
  learnedRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 12,
    marginBottom: 16,
  },
  learned: {
    alignItems: 'center',
    gap: 3,
  },
  learnedIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    borderWidth: 2,
    borderBottomWidth: 3.5,
    borderColor: COMIC_NAVY,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  learnedImage: {
    width: 27,
    height: 27,
  },
  learnedName: {
    ...FONT_LABEL,
    fontSize: 10.5,
    lineHeight: 13,
    color: '#5B6785',
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  doneContent: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  doneText: {
    ...FONT_DISPLAY,
    fontSize: 21,
    lineHeight: 25,
    color: '#FFFFFF',
  },
  replayNote: {
    ...FONT_LABEL,
    flexShrink: 1,
    fontSize: 12.5,
    lineHeight: 16,
    color: '#5B6785',
  },
});
