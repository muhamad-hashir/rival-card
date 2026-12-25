// src/components/TutorialReward.tsx - Coins and gems for finishing the tutorial, with the home screen's artwork
import React from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { TUTORIAL_REWARD_COINS, TUTORIAL_REWARD_GEMS } from '../services/tutorialService';
import { FONT_DISPLAY } from '../styles/typography';
import { COMIC_NAVY } from './ui/ComicButton';

const COIN = require('../../assets/home/comic/coin.png');
const GEM = require('../../assets/home/comic/gem.png');

export const TutorialReward: React.FC<{ coins?: number; gems?: number }> = ({
  coins = TUTORIAL_REWARD_COINS,
  gems = TUTORIAL_REWARD_GEMS,
}) => (
  <View style={styles.row} accessible accessibilityLabel={`Reward: ${coins} coins and ${gems} gems`}>
    <View style={styles.pill}>
      <Image source={COIN} fadeDuration={0} style={styles.coin} />
      <Text style={styles.text}>+{coins}</Text>
    </View>
    <View style={styles.pill}>
      <Image source={GEM} fadeDuration={0} style={styles.gem} />
      <Text style={styles.text}>+{gems}</Text>
    </View>
  </View>
);

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: 10,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 32,
    paddingLeft: 4,
    paddingRight: 13,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: COMIC_NAVY,
    backgroundColor: '#35528F',
  },
  coin: {
    width: 25,
    height: 25,
  },
  gem: {
    width: 27,
    height: 24,
  },
  text: {
    ...FONT_DISPLAY,
    fontSize: 16,
    lineHeight: 20,
    color: '#FFFFFF',
  },
});
