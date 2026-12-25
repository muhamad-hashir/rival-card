// src/components/SpecialCardsModal.tsx - Special Cards catalogue: one swipeable page per card
import React from 'react';
import { Image, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SPECIAL_CARDS_CATALOG } from '../services/specialCardsService';
import type { SpecialCardCatalogItem, SpecialCardKey } from '../services/specialCardsService';
import { FONT_DISPLAY, FONT_LABEL, FONT_LABEL_HEAVY } from '../styles/typography';
import { GUIDE_PADDING, GuideModal, useGuideLayout } from './GuideModal';
import type { GuideLayout } from './GuideModal';
import { COMIC_NAVY } from './ui/ComicButton';
import { StatIcon } from './ui/StatIcon';

const SPECIAL_FAN = require('../../assets/home/comic/special-fan.png');
const CARD_PREVIEW_IMAGES: Record<SpecialCardKey, number> = {
  swap: require('../../card-previews/card-swap.png'),
  mute: require('../../card-previews/card-mute.png'),
  shield: require('../../card-previews/card-shield.png'),
  mirror: require('../../card-previews/card-mirror.png'),
};
const PREVIEW_ASPECT = 420 / 580;
const GAP = 7;
/** Four rules of two lines each, with the gaps between them. */
const RULES_HEIGHT = 4 * 65 + 3 * GAP;
const SHOWCASE = { min: 106, max: 148 };

export interface SpecialCardsModalProps {
  visible: boolean;
  onClose: () => void;
  initialPage?: number;
}

const SpecialCardPage: React.FC<{ item: SpecialCardCatalogItem; layout: GuideLayout }> = ({ item, layout }) => {
  const { isLandscape, pageHeight } = layout;
  // On low screens the picture gets smaller, so the rules still fit without scrolling
  const showcaseHeight = Math.max(SHOWCASE.min, Math.min(SHOWCASE.max, pageHeight - GAP - RULES_HEIGHT));
  const rulesHeight = isLandscape ? pageHeight : pageHeight - GAP - showcaseHeight;
  const ruleHeight = (rulesHeight - GAP * (item.details.length - 1)) / item.details.length;
  const previewHeight = isLandscape ? Math.min(120, pageHeight * 0.48) : showcaseHeight - 20;

  const rules = item.details.map(({ label, description }) => (
    <View key={label} style={[styles.rule, { minHeight: ruleHeight }]}>
      <View style={styles.ruleTitleRow}>
        <View style={[styles.ruleDot, { backgroundColor: item.accentColor }]} />
        <Text style={styles.ruleTitle}>{label}</Text>
      </View>
      <Text style={styles.ruleText}>{description}</Text>
    </View>
  ));

  return (
    // Only scrolls when a small screen or a large system font needs more room
    <ScrollView showsVerticalScrollIndicator={false} bounces={false} overScrollMode="never">
      <View style={[styles.page, isLandscape && styles.pageRow]}>
        <View
          style={[
            styles.showcase,
            isLandscape ? [styles.showcaseUpright, { minHeight: pageHeight }] : { minHeight: showcaseHeight },
            { backgroundColor: item.accentTintBg, borderColor: item.accentBorderColor },
          ]}
        >
          <Image
            source={CARD_PREVIEW_IMAGES[item.key]}
            fadeDuration={0}
            style={[styles.preview, { height: previewHeight, width: previewHeight * PREVIEW_ASPECT }]}
            resizeMode="contain"
            accessibilityLabel={`${item.title} card`}
          />
          <View style={isLandscape ? styles.showcaseTextsUpright : styles.showcaseTexts}>
            <Text style={[styles.title, { color: item.accentColor }]}>{item.title}</Text>
            <Text style={styles.headline}>{item.headline}</Text>
            <View style={[styles.chips, isLandscape && styles.chipsCentered]}>
              <View style={[styles.chip, { backgroundColor: item.accentColor, borderColor: item.accentColor }]}>
                <Text style={[styles.chipText, styles.chipTextWhite]}>{item.categoryBadge}</Text>
              </View>
              {!isLandscape && (
                <View style={styles.chip}>
                  <Text style={styles.chipText}>{item.deckCountLabel}</Text>
                </View>
              )}
            </View>
          </View>
        </View>
        <View style={[styles.rules, isLandscape && styles.rulesBeside]}>{rules}</View>
      </View>
    </ScrollView>
  );
};

export const SpecialCardsModal: React.FC<SpecialCardsModalProps> = ({ visible, onClose, initialPage }) => {
  const layout = useGuideLayout();
  return (
    <GuideModal
      visible={visible}
      onClose={onClose}
      initialPage={initialPage}
      layout={layout}
      title="SPECIAL CARDS"
      art={SPECIAL_FAN}
      testIDPrefix="special-cards"
      pages={SPECIAL_CARDS_CATALOG.map((item) => ({
        key: item.key,
        tab: item.shortName,
        accessibilityLabel: `View ${item.title}`,
        color: item.accentColor,
        renderIcon: (color) => <StatIcon name={item.iconName} size={15} framed={false} color={color} />,
        content: <SpecialCardPage item={item} layout={layout} />,
      }))}
    />
  );
};

const styles = StyleSheet.create({
  page: {
    gap: GAP,
    paddingHorizontal: GUIDE_PADDING,
  },
  pageRow: {
    flexDirection: 'row',
  },
  showcase: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 18,
    borderWidth: 2,
  },
  showcaseUpright: {
    width: '32%',
    flexDirection: 'column',
    justifyContent: 'center',
    gap: 7,
    paddingHorizontal: 8,
  },
  preview: {
    transform: [{ rotate: '-4deg' }],
  },
  showcaseTexts: {
    flex: 1,
  },
  showcaseTextsUpright: {
    alignItems: 'center',
  },
  title: {
    ...FONT_DISPLAY,
    fontSize: 21,
    lineHeight: 25,
  },
  headline: {
    ...FONT_LABEL,
    marginTop: 2,
    fontSize: 13.5,
    lineHeight: 17.5,
    color: '#3B4A6B',
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
    marginTop: 7,
  },
  chipsCentered: {
    justifyContent: 'center',
  },
  chip: {
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: '#E3D6BD',
    backgroundColor: '#FFFFFF',
  },
  chipText: {
    ...FONT_LABEL_HEAVY,
    fontSize: 9.5,
    lineHeight: 12,
    color: '#3B4A6B',
  },
  chipTextWhite: {
    color: '#FFFFFF',
  },
  rules: {
    gap: GAP,
  },
  rulesBeside: {
    flex: 1,
  },
  rule: {
    justifyContent: 'center',
    paddingVertical: 5,
    paddingHorizontal: 12,
    borderRadius: 14,
    borderWidth: 2,
    borderBottomWidth: 3.5,
    borderColor: '#E3D6BD',
    backgroundColor: '#FFFFFF',
  },
  ruleTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 1,
  },
  ruleDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  ruleTitle: {
    ...FONT_DISPLAY,
    fontSize: 14,
    lineHeight: 17,
    color: COMIC_NAVY,
  },
  ruleText: {
    ...FONT_LABEL,
    fontSize: 12,
    lineHeight: 15.5,
    color: '#3B4A6B',
  },
});
