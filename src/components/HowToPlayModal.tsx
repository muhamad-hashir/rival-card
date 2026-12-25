// src/components/HowToPlayModal.tsx - Rulebook: 4 swipeable pages with 3 equal rule cards each
import React from 'react';
import type { ReactNode } from 'react';
import { Image, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { hapticsService } from '../services/hapticsService';
import { RULEBOOK_CHAPTERS } from '../services/rulebookService';
import { soundService } from '../services/soundService';
import { FONT_DISPLAY, FONT_LABEL } from '../styles/typography';
import type { Card } from '../types';
import { CardView } from './CardView';
import { GUIDE_PADDING, GuideModal, useGuideLayout } from './GuideModal';
import type { GuideLayout, GuidePage } from './GuideModal';
import { HighlightedText } from './TutorialCoach';
import { COMIC_NAVY, ComicButton } from './ui/ComicButton';

const BOOK = require('../../assets/home/comic/icon-book.png');
const SPECIAL_FAN = require('../../assets/home/comic/special-fan.png');
const RULES_PER_PAGE = 3;
const CARD_GAP = 9;
const ART_SIZE = 66;

export interface HowToPlayModalProps {
  visible: boolean;
  onClose: () => void;
  initialPage?: number;
  onStartTutorial?: () => void;
}

type IconName = React.ComponentProps<typeof Ionicons>['name'];

interface Rule {
  title: string;
  art: ReactNode;
  /** Words between *stars* stand out. */
  text: string;
  tip?: string;
  pills?: { label: string; color: string }[];
}

interface Chapter {
  key: string;
  tab: string;
  icon: IconName;
  color: string;
  tint: string;
  rules: Rule[];
}

const demoCard = (color: Card['color'], value: Card['value']): Card => ({
  id: `rulebook_${color}_${value}`,
  color,
  value,
  scoreValue: 0,
});

const OPAQUE = { opacity: 1 };

/** One card, or two lying over each other. */
const CardArt: React.FC<{ cards: [Card] | [Card, Card] }> = ({ cards }) => (
  <View style={styles.art}>
    {cards.map((card, i) => (
      <View key={i} style={[styles.artCard, cards.length === 2 && (i ? styles.artCardRight : styles.artCardLeft)]}>
        <CardView card={card} size="small" disabled style={OPAQUE} />
      </View>
    ))}
  </View>
);

const IconArt: React.FC<{ icon: IconName; color: string }> = ({ icon, color }) => (
  <View style={styles.art}>
    <View style={[styles.iconTile, { backgroundColor: color }]}>
      <Ionicons name={icon} size={30} color="#FFFFFF" />
    </View>
  </View>
);

const SpecialFanArt: React.FC = () => (
  <View style={styles.art}>
    <Image source={SPECIAL_FAN} fadeDuration={0} style={styles.fan} resizeMode="contain" />
  </View>
);

const CHAPTERS: Chapter[] = [
  {
    key: 'basics',
    tab: 'Basics',
    icon: 'flag',
    color: '#2F7FE0',
    tint: '#EAF3FF',
    rules: [
      {
        title: 'Your goal',
        art: <IconArt icon="trophy" color="#F2A413" />,
        text: 'Be the first to play *all your cards*. An empty hand wins the match!',
      },
      {
        title: 'Match the pile',
        art: <CardArt cards={[demoCard('red', '7'), demoCard('blue', '7')]} />,
        text: 'Play a card that fits the top card by:',
        pills: [
          { label: 'Color', color: '#E5383B' },
          { label: 'Number', color: '#2F7FE0' },
          { label: 'Symbol', color: '#D98A00' },
        ],
      },
      {
        title: 'No match? Draw!',
        art: <CardArt cards={[demoCard('green', '4'), demoCard('green', '4')]} />,
        text: 'Tap the deck to draw *1 card*. If it fits, you can play it right away.',
        tip: 'Got a pair? Play both at once!',
      },
    ],
  },
  {
    key: 'actions',
    tab: 'Actions',
    icon: 'flash',
    color: '#E5383B',
    tint: '#FFEDEC',
    rules: [
      {
        title: 'Skip',
        art: <CardArt cards={[demoCard('blue', 'skip')]} />,
        text: 'The next player *misses a turn*. Nobody can block it.',
        tip: '1v1: you play again right away!',
      },
      {
        title: 'Reverse',
        art: <CardArt cards={[demoCard('yellow', 'reverse')]} />,
        text: 'Turns now go *the other way* around the table.',
        tip: '1v1: it works like a Skip!',
      },
      {
        title: 'Draw Two',
        art: <CardArt cards={[demoCard('green', 'draw2')]} />,
        text: 'The next player draws *2 cards* and misses a turn.',
        tip: 'Got a +2 too? Stack it: +4, +6!',
      },
    ],
  },
  {
    key: 'wilds',
    tab: 'Wilds',
    icon: 'color-palette',
    color: '#8B46D6',
    tint: '#F5EDFF',
    rules: [
      {
        title: 'Wild and +4',
        art: <CardArt cards={[demoCard('wild', 'wild'), demoCard('wild', 'wild_draw4')]} />,
        text: 'They fit on *any card* and you pick the color. *+4* also makes the next player draw 4.',
        tip: 'You can stack a +4 on a +4!',
      },
      {
        title: 'Call RIVAL!',
        art: <IconArt icon="megaphone" color="#E5383B" />,
        text: 'With *2 cards left*, tap RIVAL! before you play. If you forget, a rival can catch you: *+2 cards*!',
      },
      {
        title: 'Special cards',
        art: <SpecialFanArt />,
        text: '*Swap*, *Mute*, *Shield* and *Mirror* can turn a match around.',
        tip: 'Find them on the home screen!',
      },
    ],
  },
  {
    key: 'clock',
    tab: 'Clock',
    icon: 'time',
    color: '#1B9A4B',
    tint: '#E9F9EE',
    rules: [
      {
        title: '3-minute match',
        art: <IconArt icon="time" color="#1B9A4B" />,
        text: 'Every match lasts *3 minutes* at most. Play fast!',
      },
      {
        title: "Time's up!",
        art: <IconArt icon="hourglass" color="#F2A413" />,
        text: 'When the clock hits 0:00, the player with the *fewest cards* wins.',
      },
      {
        title: 'Is it a tie?',
        art: <IconArt icon="podium" color="#8B46D6" />,
        text: 'Add up the cards still in your hand. *Most points* wins!',
        pills: [
          { label: 'Wild 10', color: '#8B46D6' },
          { label: 'Action 5', color: '#E5383B' },
          { label: 'Number 1', color: '#2F7FE0' },
        ],
      },
    ],
  },
];

const RuleCard: React.FC<{ rule: Rule; chapter: Chapter; layout: GuideLayout }> = ({
  rule: { title, art, text, tip, pills },
  chapter,
  layout: { isLandscape, pageHeight },
}) => (
  <View
    style={[
      styles.rule,
      isLandscape
        ? [styles.ruleUpright, { minHeight: pageHeight }]
        : { minHeight: (pageHeight - CARD_GAP * (RULES_PER_PAGE - 1)) / RULES_PER_PAGE },
    ]}
  >
    {art}
    <View style={isLandscape ? styles.ruleTextsUpright : styles.ruleTexts}>
      <Text style={[styles.ruleTitle, isLandscape && styles.textCentered]}>{title}</Text>
      <HighlightedText text={text} style={[styles.ruleText, isLandscape && styles.textCentered]} />
      {pills && (
        <View style={styles.pills}>
          {pills.map(({ label, color }) => (
            <View key={label} style={[styles.pill, { backgroundColor: color }]}>
              <Text style={styles.pillText}>{label}</Text>
            </View>
          ))}
        </View>
      )}
      {tip && (
        <View style={[styles.tip, isLandscape && styles.tipCentered, { backgroundColor: chapter.tint }]}>
          <Text style={[styles.tipText, { color: chapter.color }]}>{tip}</Text>
        </View>
      )}
    </View>
  </View>
);

const ChapterPage: React.FC<{ chapter: Chapter; layout: GuideLayout }> = ({ chapter, layout }) => (
  // Only scrolls when a small screen or a large system font needs more room
  <ScrollView showsVerticalScrollIndicator={false} bounces={false} overScrollMode="never">
    <View style={[styles.rules, layout.isLandscape && styles.rulesRow]}>
      {chapter.rules.map((rule) => (
        <RuleCard key={rule.title} rule={rule} chapter={chapter} layout={layout} />
      ))}
    </View>
  </ScrollView>
);

export const HowToPlayModal: React.FC<HowToPlayModalProps> = ({
  visible,
  onClose,
  initialPage,
  onStartTutorial,
}) => {
  const layout = useGuideLayout();
  const pages: GuidePage[] = CHAPTERS.map((chapter, i) => ({
    key: chapter.key,
    tab: chapter.tab,
    accessibilityLabel: `Chapter ${i + 1}, ${RULEBOOK_CHAPTERS[i].title}`,
    color: chapter.color,
    renderIcon: (color) => <Ionicons name={chapter.icon} size={14} color={color} />,
    content: <ChapterPage chapter={chapter} layout={layout} />,
  }));

  const handleStartTutorial = () => {
    hapticsService.validPlay();
    soundService.playCardDraw();
    onClose();
    onStartTutorial?.();
  };

  return (
    <GuideModal
      visible={visible}
      onClose={onClose}
      initialPage={initialPage}
      layout={layout}
      title="HOW TO PLAY"
      art={BOOK}
      pages={pages}
      testIDPrefix="rulebook"
      headerAction={
        onStartTutorial && (
          <ComicButton
            width={88}
            height={34}
            radius={12}
            faceColor="#FFC629"
            lipColor="#D98A00"
            onPress={handleStartTutorial}
            accessibilityLabel="Play Interactive Tutorial"
            testID="rulebook-tutorial-btn"
          >
            <View style={styles.tutorialContent}>
              <Ionicons name="play" size={13} color={COMIC_NAVY} />
              <Text style={styles.tutorialText}>Tutorial</Text>
            </View>
          </ComicButton>
        )
      }
    />
  );
};

const styles = StyleSheet.create({
  rules: {
    gap: CARD_GAP,
    paddingHorizontal: GUIDE_PADDING,
  },
  rulesRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  rule: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingVertical: 6,
    paddingHorizontal: 11,
    borderRadius: 18,
    borderWidth: 2,
    borderBottomWidth: 4,
    borderColor: '#E3D6BD',
    backgroundColor: '#FFFFFF',
  },
  ruleUpright: {
    flex: 1,
    flexDirection: 'column',
    // From the top, so the three titles stand on one line
    justifyContent: 'flex-start',
    gap: 4,
    paddingTop: 10,
    paddingHorizontal: 9,
  },
  ruleTexts: {
    flex: 1,
  },
  ruleTextsUpright: {
    alignSelf: 'stretch',
    alignItems: 'center',
  },
  textCentered: {
    textAlign: 'center',
  },
  ruleTitle: {
    ...FONT_DISPLAY,
    fontSize: 17,
    lineHeight: 21,
    color: COMIC_NAVY,
    marginBottom: 2,
  },
  ruleText: {
    ...FONT_LABEL,
    fontSize: 13,
    lineHeight: 17,
    color: '#3B4A6B',
  },
  pills: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 5,
    marginTop: 7,
  },
  pill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  pillText: {
    ...FONT_DISPLAY,
    fontSize: 11.5,
    lineHeight: 14,
    color: '#FFFFFF',
  },
  tip: {
    alignSelf: 'flex-start',
    marginTop: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 9,
  },
  tipCentered: {
    alignSelf: 'center',
  },
  tipText: {
    ...FONT_LABEL,
    fontSize: 11.5,
    lineHeight: 14,
  },
  art: {
    width: ART_SIZE,
    height: ART_SIZE + 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  artCard: {
    transform: [{ rotate: '-5deg' }, { scale: 1.36 }],
  },
  artCardLeft: {
    position: 'absolute',
    transform: [{ translateX: -11 }, { rotate: '-9deg' }, { scale: 1.12 }],
  },
  artCardRight: {
    position: 'absolute',
    transform: [{ translateX: 11 }, { translateY: 2 }, { rotate: '8deg' }, { scale: 1.12 }],
  },
  iconTile: {
    width: 56,
    height: 56,
    borderRadius: 17,
    borderWidth: 2.5,
    borderBottomWidth: 5,
    borderColor: COMIC_NAVY,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fan: {
    width: ART_SIZE + 6,
    height: ART_SIZE,
  },
  tutorialContent: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  tutorialText: {
    ...FONT_DISPLAY,
    fontSize: 14,
    lineHeight: 17,
    color: COMIC_NAVY,
  },
});
