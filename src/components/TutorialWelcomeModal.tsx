// src/components/TutorialWelcomeModal.tsx - First-Launch "New to Rival Card?" Interactive Tutorial Invite
import React from 'react';
import { Image, Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { hapticsService } from '../services/hapticsService';
import { soundService } from '../services/soundService';
import { FONT_DISPLAY, FONT_LABEL } from '../styles/typography';
import { CoachMascot } from './TutorialCoach';
import { TutorialReward } from './TutorialReward';
import { COMIC_NAVY, ComicButton } from './ui/ComicButton';
import { PopInView } from './ui/PopInView';

const HALO = require('../../assets/home/comic/logo-halo.png');
const COACH_HEIGHT = 138;

export interface TutorialWelcomeModalProps {
  visible: boolean;
  onPlayTutorial: () => void;
  onDismiss: () => void;
}

export const TutorialWelcomeModal: React.FC<TutorialWelcomeModalProps> = ({
  visible,
  onPlayTutorial,
  onDismiss,
}) => {
  const handleDismiss = () => {
    hapticsService.cardSelection();
    soundService.playCardSnap();
    onDismiss();
  };

  const handlePlay = () => {
    hapticsService.validPlay();
    soundService.playCardDraw();
    onPlayTutorial();
  };

  return (
    <Modal
      transparent
      animationType="fade"
      visible={visible}
      onRequestClose={handleDismiss}
      statusBarTranslucent
      navigationBarTranslucent
    >
      <View style={styles.backdrop}>
        <PopInView style={styles.card}>
          <View style={styles.stage}>
            <Image source={HALO} fadeDuration={0} style={styles.halo} />
            <CoachMascot height={COACH_HEIGHT} />
          </View>

          <Text style={styles.title}>New to Rival Card?</Text>
          <Text style={styles.subtitle}>
            Play one quick practice match with CoachBot. You will learn every card, and how to win with them.
          </Text>

          <Text style={styles.rewardLabel}>Finish it and get</Text>
          <TutorialReward />

          <View style={styles.playButton}>
            <ComicButton
              width={250}
              height={58}
              radius={18}
              faceColor="#22B45A"
              lipColor="#15803D"
              onPress={handlePlay}
              accessibilityLabel="Play Tutorial"
              testID="tutorial-welcome-play"
            >
              <View style={styles.playContent}>
                <Text style={styles.playText}>Teach me!</Text>
              </View>
            </ComicButton>
          </View>

          <TouchableOpacity
            onPress={handleDismiss}
            style={styles.closeBtn}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Dismiss tutorial invite"
            testID="tutorial-welcome-dismiss"
          >
            <Ionicons name="close" size={18} color={COMIC_NAVY} />
          </TouchableOpacity>
        </PopInView>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(13, 22, 50, 0.72)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 22,
  },
  card: {
    width: '100%',
    maxWidth: 360,
    marginTop: COACH_HEIGHT * 0.5,
    backgroundColor: '#FFF8ED',
    borderRadius: 26,
    borderWidth: 3,
    borderBottomWidth: 7,
    borderColor: COMIC_NAVY,
    paddingHorizontal: 22,
    paddingBottom: 22,
    alignItems: 'center',
  },
  // CoachBot stands half above the card
  stage: {
    height: COACH_HEIGHT,
    marginTop: -COACH_HEIGHT * 0.5,
    marginBottom: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  halo: {
    position: 'absolute',
    width: 230,
    height: 230,
  },
  closeBtn: {
    position: 'absolute',
    top: 12,
    right: 12,
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 2,
    borderColor: COMIC_NAVY,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    ...FONT_DISPLAY,
    fontSize: 26,
    lineHeight: 31,
    color: COMIC_NAVY,
    textAlign: 'center',
    marginBottom: 6,
  },
  subtitle: {
    ...FONT_LABEL,
    fontSize: 15,
    lineHeight: 21,
    color: '#3B4A6B',
    textAlign: 'center',
    marginBottom: 16,
  },
  rewardLabel: {
    ...FONT_LABEL,
    fontSize: 13,
    lineHeight: 16,
    color: '#5B6785',
    marginBottom: 7,
  },
  playButton: {
    marginTop: 20,
  },
  playContent: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playText: {
    ...FONT_DISPLAY,
    fontSize: 24,
    lineHeight: 29,
    color: '#FFFFFF',
  },
});
