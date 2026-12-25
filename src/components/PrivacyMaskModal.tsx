// src/components/PrivacyMaskModal.tsx - Pass & Play: the page that covers the table while the phone changes hands
import React from 'react';
import { Image, Modal, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { FONT_BODY, FONT_DISPLAY, FONT_LABEL_HEAVY } from '../styles/typography';
import { hapticsService } from '../services/hapticsService';
import { soundService } from '../services/soundService';
import { CREAM_BG } from './ComicBackdrop';
import { COMIC_NAVY, ComicButton } from './ui/ComicButton';

const PASS_ART = require('../../assets/home/comic/icon-pass.png');
const PAGE_BACKGROUND = require('../../assets/home/comic/bg-suits.png');
const MAX_CARD_WIDTH = 520;
const SCREEN_MARGIN = 16;
const CARD_PADDING = 18;
const BORDER = 3;
const ART_WIDTH = 150;
const ART_GAP = 18;

interface PrivacyMaskModalProps {
  visible: boolean;
  targetPlayerName: string;
  onDismiss: () => void;
}

export const PrivacyMaskModal: React.FC<PrivacyMaskModalProps> = ({
  visible,
  targetPlayerName,
  onDismiss,
}) => {
  const { width, height } = useWindowDimensions();
  // Sideways the picture stands beside the text, so everything fits on a low screen
  const isLandscape = width > height;
  const cardWidth = Math.min(width - SCREEN_MARGIN * 2, MAX_CARD_WIDTH);
  const contentWidth = cardWidth - (CARD_PADDING + BORDER) * 2 - (isLandscape ? ART_WIDTH + ART_GAP : 0);

  const handleReveal = () => {
    hapticsService.cardSnap();
    soundService.playCardDraw();
    onDismiss();
  };

  return (
    <Modal
      transparent
      animationType="fade"
      visible={visible}
      statusBarTranslucent
      navigationBarTranslucent
    >
      {/* Solid, so nobody sees the next player's cards through it */}
      <View style={styles.page}>
        <Image source={PAGE_BACKGROUND} fadeDuration={0} style={styles.pageBackground} resizeMode="cover" />
        <Text style={styles.brand} numberOfLines={1}>
          RIVAL CARD • LOCAL MULTIPLAYER
        </Text>
        <View style={[styles.card, { width: cardWidth }, isLandscape && styles.cardLandscape]}>
          <Image
            source={PASS_ART}
            fadeDuration={0}
            style={isLandscape ? styles.artLandscape : styles.art}
            resizeMode="contain"
          />
          <View style={[styles.content, { width: contentWidth }]}>
            <Text style={styles.title}>Pass the phone to</Text>
            <Text style={styles.playerName} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
              {targetPlayerName}
            </Text>
            <View style={styles.warning}>
              <Ionicons name="eye-off" size={20} color="#B45309" />
              <Text style={styles.warningText}>Keep the screen hidden from the others, so nobody sees your cards!</Text>
            </View>
            <ComicButton
              width={contentWidth}
              height={50}
              radius={16}
              faceColor="#22B45A"
              lipColor="#15803D"
              onPress={handleReveal}
              accessibilityLabel={`I am ${targetPlayerName}, show my cards`}
              testID="privacy-mask-reveal-btn"
            >
              <View style={styles.buttonContent}>
                <Text style={styles.buttonText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
                  I am {targetPlayerName}, show my cards
                </Text>
              </View>
            </ComicButton>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  page: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    backgroundColor: CREAM_BG,
  },
  pageBackground: {
    position: 'absolute',
    width: '100%',
    height: '100%',
  },
  brand: {
    ...FONT_LABEL_HEAVY,
    fontSize: 13,
    lineHeight: 16,
    letterSpacing: 1.5,
    color: COMIC_NAVY,
  },
  card: {
    alignItems: 'center',
    gap: 12,
    padding: CARD_PADDING,
    borderRadius: 26,
    borderWidth: BORDER,
    borderBottomWidth: 7,
    borderColor: COMIC_NAVY,
    backgroundColor: '#FFFFFF',
  },
  cardLandscape: {
    flexDirection: 'row',
    gap: ART_GAP,
  },
  art: {
    width: 170,
    height: 142,
  },
  artLandscape: {
    width: ART_WIDTH,
    height: 126,
  },
  content: {
    alignItems: 'center',
  },
  title: {
    ...FONT_DISPLAY,
    fontSize: 17,
    lineHeight: 21,
    color: '#5B6785',
  },
  playerName: {
    ...FONT_DISPLAY,
    fontSize: 32,
    lineHeight: 39,
    color: COMIC_NAVY,
  },
  warning: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'stretch',
    gap: 9,
    marginTop: 8,
    marginBottom: 14,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: '#F5C542',
    backgroundColor: '#FFF6D8',
  },
  warningText: {
    ...FONT_BODY,
    flex: 1,
    fontSize: 13.5,
    lineHeight: 17,
    color: '#7A3E06',
  },
  buttonContent: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  buttonText: {
    ...FONT_DISPLAY,
    fontSize: 17,
    lineHeight: 21,
    color: '#FFFFFF',
  },
});
