// src/components/ModesModal.tsx - Choice of how many bots to play against
import React, { useCallback, useEffect, useState } from 'react';
import { Image, Modal, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ArcadePressable } from './ui/ArcadePressable';
import { COMIC_NAVY } from './ui/ComicButton';
import { POPUP_BORDER, POPUP_PADDING, PopupButton, PopupHeader, popupStyles } from './ui/ComicPopup';
import { PopInView } from './ui/PopInView';
import { SetupPreset } from '../screens/HomeScreen';
import { hapticsService } from '../services/hapticsService';
import { soundService } from '../services/soundService';
import { deferAfterPress } from '../utils/uiSchedule';
import { FONT_BODY, FONT_DISPLAY, FONT_LABEL, FONT_LABEL_HEAVY } from '../styles/typography';

const BOT = require('../../assets/home/comic/icon-bot.png');
const OPTION_GAP = 8;

interface BotOption {
  preset: SetupPreset;
  bots: number;
  title: string;
  players: string;
  tagline: string;
  color: string;
  tint: string;
}

const BOT_OPTIONS: BotOption[] = [
  {
    preset: 'vs_bot_2p',
    bots: 1,
    title: '1 Bot',
    players: '2 players',
    tagline: 'Quick duel',
    color: '#2472C8',
    tint: '#E3F0FF',
  },
  {
    preset: 'vs_bot_3p',
    bots: 2,
    title: '2 Bots',
    players: '3 players',
    tagline: 'Trio clash',
    color: '#B45309',
    tint: '#FFF0CC',
  },
  {
    preset: 'vs_bot_4p',
    bots: 3,
    title: '3 Bots',
    players: '4 players',
    tagline: 'Full table',
    color: '#C92A3A',
    tint: '#FFE5E5',
  },
];

export interface ModesModalProps {
  visible: boolean;
  onClose: () => void;
  onSelectPreset: (preset: SetupPreset) => void;
  onOpenMultiplayer?: () => void;
  onGoHome?: () => void;
}

export const ModesModal: React.FC<ModesModalProps> = ({
  visible,
  onClose,
  onSelectPreset,
  onOpenMultiplayer: _onOpenMultiplayer,
  onGoHome,
}) => {
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const isLandscape = screenWidth > screenHeight;
  const cardWidth = Math.min(screenWidth - 28, isLandscape ? 500 : 430);
  const contentWidth = cardWidth - (POPUP_BORDER + POPUP_PADDING) * 2;
  const optionWidth = (contentWidth - OPTION_GAP * 2) / 3;
  const botSize = Math.min(58, optionWidth * 0.45);
  const homeWidth = onGoHome ? 104 : 0;
  const [selectedPreset, setSelectedPreset] = useState<SetupPreset>('vs_bot_2p');

  useEffect(() => {
    if (visible) {
      setSelectedPreset('vs_bot_2p');
    }
  }, [visible]);

  const handleCardPress = useCallback((preset: SetupPreset) => {
    void hapticsService.cardSelection();
    void soundService.playCardSnap();
    setSelectedPreset(preset);
  }, []);

  const handleStartMatch = useCallback(() => {
    void hapticsService.victory();
    void soundService.playCardSnap();
    deferAfterPress(() => {
      onClose();
      onSelectPreset(selectedPreset);
    });
  }, [onClose, onSelectPreset, selectedPreset]);

  const handleClose = useCallback(() => {
    void hapticsService.cardSnap();
    void soundService.playCardSnap();
    onClose();
  }, [onClose]);

  return (
    <Modal
      transparent
      animationType="fade"
      visible={visible}
      onRequestClose={handleClose}
      statusBarTranslucent
      navigationBarTranslucent
    >
      <View style={popupStyles.backdrop}>
        <PopInView style={[popupStyles.card, { width: cardWidth }]}>
          <PopupHeader title="PLAY WITH BOT" art={BOT} onClose={handleClose} testID="modes-close-btn" />

          <View style={styles.content}>
            <Text style={styles.question}>How many bots do you want to beat?</Text>
            <View style={styles.options} accessibilityRole="radiogroup">
              {BOT_OPTIONS.map(({ preset, bots, title, players, tagline, color, tint }) => {
                const isSelected = selectedPreset === preset;
                return (
                  <ArcadePressable
                    key={preset}
                    onPress={() => handleCardPress(preset)}
                    style={[
                      popupStyles.panel,
                      styles.option,
                      { width: optionWidth },
                      isSelected && [styles.optionSelected, { backgroundColor: tint }],
                    ]}
                    accessibilityRole="radio"
                    aria-checked={isSelected}
                    accessibilityLabel={`${title}, ${players}`}
                    testID={`bot-option-${bots}`}
                  >
                    <View style={styles.bots}>
                      {Array.from({ length: bots }, (_, i) => (
                        <Image
                          key={i}
                          source={BOT}
                          fadeDuration={0}
                          resizeMode="contain"
                          style={{ width: botSize, height: botSize, marginLeft: i === 0 ? 0 : -botSize * 0.52 }}
                        />
                      ))}
                    </View>
                    <Text style={styles.optionTitle}>{title}</Text>
                    <View style={[styles.players, { backgroundColor: color }]}>
                      <Text style={styles.playersText} numberOfLines={1}>
                        {players}
                      </Text>
                    </View>
                    <Text style={styles.tagline} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                      {tagline}
                    </Text>
                    {isSelected && (
                      <View style={styles.check}>
                        <Ionicons name="checkmark" size={15} color="#FFFFFF" />
                      </View>
                    )}
                  </ArcadePressable>
                );
              })}
            </View>

            <View style={styles.buttons}>
              {/* Only when it is opened inside a match */}
              {onGoHome && (
                <PopupButton
                  label="Home"
                  icon="home"
                  tone="white"
                  width={homeWidth}
                  height={50}
                  onPress={() => {
                    onClose();
                    onGoHome();
                  }}
                  accessibilityLabel="Return to Main Menu"
                />
              )}
              <PopupButton
                label="Start Match"
                icon="play"
                tone="green"
                width={contentWidth - (homeWidth ? homeWidth + OPTION_GAP : 0)}
                height={50}
                onPress={handleStartMatch}
                testID="start-bot-match-btn"
              />
            </View>
          </View>
        </PopInView>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: POPUP_PADDING,
    paddingBottom: POPUP_PADDING,
    gap: 12,
  },
  question: {
    ...FONT_LABEL,
    fontSize: 14,
    lineHeight: 18,
    color: '#3B4A6B',
  },
  options: {
    flexDirection: 'row',
    gap: OPTION_GAP,
  },
  option: {
    alignItems: 'center',
    paddingTop: 12,
    paddingBottom: 9,
    paddingHorizontal: 2,
  },
  optionSelected: {
    borderColor: COMIC_NAVY,
  },
  bots: {
    flexDirection: 'row',
    justifyContent: 'center',
  },
  optionTitle: {
    ...FONT_DISPLAY,
    marginTop: 6,
    fontSize: 18,
    lineHeight: 22,
    color: COMIC_NAVY,
  },
  players: {
    marginTop: 4,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 10,
  },
  playersText: {
    ...FONT_LABEL_HEAVY,
    fontSize: 12,
    lineHeight: 15,
    color: '#FFFFFF',
  },
  tagline: {
    ...FONT_BODY,
    marginTop: 5,
    fontSize: 12,
    lineHeight: 15,
    color: '#4A5674',
  },
  check: {
    position: 'absolute',
    top: -8,
    right: -6,
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 2,
    borderColor: COMIC_NAVY,
    backgroundColor: '#22B45A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttons: {
    flexDirection: 'row',
    gap: OPTION_GAP,
  },
});
