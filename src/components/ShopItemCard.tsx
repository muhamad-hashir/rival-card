// src/components/ShopItemCard.tsx - One thing for sale in the store: picture, name and button
import React from 'react';
import type { ReactNode } from 'react';
import { ActivityIndicator, Image, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { getCardBackPreviewSource } from '../services/shopService';
import type { ShopItem } from '../services/shopService';
import { FONT_BODY, FONT_DISPLAY, FONT_LABEL, FONT_LABEL_HEAVY } from '../styles/typography';
import { AvatarIcon } from './AvatarIcon';
import { COMIC_NAVY, ComicButton } from './ui/ComicButton';

export const COIN = require('../../assets/home/comic/coin.png');
export const GEM = require('../../assets/home/comic/gem.png');
const CHEST = require('../../assets/home/comic/chest.png');

const BORDER = 2;
const PADDING = 7;
const BUTTON_HEIGHT = 38;
/** Three cards in a row: smaller letters, so a price like "PKR 280.00" fits. */
const NARROW_BUTTON = 80;

const LOOKS = {
  equip: { face: '#2F7FE0', lip: '#1D5BB0', text: '#FFFFFF' },
  coins: { face: '#FFC629', lip: '#D99400', text: COMIC_NAVY },
  gems: { face: '#BDE7FF', lip: '#6FB9E6', text: COMIC_NAVY },
  buy: { face: '#22B45A', lip: '#15803D', text: '#FFFFFF' },
  /** The player has too few coins or gems: still a button, it tells how many are missing. */
  short: { face: '#FFFFFF', lip: '#D9CDB6', text: '#C81E1E' },
  locked: { face: '#E6DBC5', lip: '#C9BB9C', text: '#3B4A6B' },
} as const;

export interface ShopButton {
  look: keyof typeof LOOKS;
  text: string;
  currency?: 'coins' | 'gems';
  isLocked?: boolean;
  isBusy?: boolean;
  disabled?: boolean;
  onPress: () => void;
  accessibilityLabel: string;
  testID: string;
}

/** What the player can do with an item. An equipped item has nothing left to press. */
export type ShopAction = 'equipped' | ShopButton;

const ActionButton: React.FC<{ button: ShopButton; width: number }> = ({ button, width }) => {
  const { look, text, currency, isLocked, isBusy, disabled, onPress, accessibilityLabel, testID } = button;
  const { face, lip, text: color } = LOOKS[look];
  const isNarrow = width < NARROW_BUTTON;
  return (
    <ComicButton
      width={width}
      height={BUTTON_HEIGHT}
      radius={12}
      outline={2}
      faceColor={face}
      lipColor={lip}
      inScrollView
      onPress={onPress}
      disabled={disabled}
      accessibilityLabel={accessibilityLabel}
      testID={testID}
    >
      <View style={styles.buttonContent}>
        {isBusy ? (
          <ActivityIndicator size="small" color={color} />
        ) : (
          <>
            {isLocked && <Ionicons name="lock-closed" size={13} color={color} />}
            {currency && (
              <Image
                source={currency === 'gems' ? GEM : COIN}
                fadeDuration={0}
                style={[styles.buttonIcon, isNarrow && styles.buttonIconNarrow]}
              />
            )}
            <Text
              style={[styles.buttonText, isNarrow && styles.buttonTextNarrow, { color }]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.6}
            >
              {text}
            </Text>
          </>
        )}
      </View>
    </ComicButton>
  );
};

/** A back lies a little turned behind the same back, like two cards in a hand. */
const CardBackPreview: React.FC<{ item: ShopItem }> = ({ item }) => {
  const image = getCardBackPreviewSource(item.id) || item.image;
  return (
    <View style={styles.cardBacks}>
      {(['12deg', '-4deg'] as const).map((rotate) => (
        <View key={rotate} style={[styles.cardBack, { transform: [{ rotate }] }]}>
          <Image source={image} fadeDuration={0} style={styles.cardBackImage} />
        </View>
      ))}
    </View>
  );
};

const EmotePreview: React.FC<{ item: ShopItem; width: number }> = ({ item, width }) => {
  const { primaryColor, borderColor = COMIC_NAVY, emoji, text } = item.previewStyle;
  return (
    <View style={styles.emote}>
      <View style={[styles.bubble, { width, backgroundColor: primaryColor, borderColor }]}>
        <Text style={styles.emoji}>{emoji}</Text>
        <Text style={styles.bubbleText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
          {text || item.name}
        </Text>
      </View>
      <View style={[styles.bubbleTail, { backgroundColor: primaryColor, borderColor }]} />
    </View>
  );
};

/** Where every coin or gem of a pack lies: left, top and size. The largest pack also has the chest. */
const PACK_PILES = [
  [[18, 8, 44]],
  [
    [2, 22, 34],
    [44, 22, 34],
    [20, 2, 40],
  ],
  [
    [0, 30, 28],
    [52, 30, 28],
  ],
] as const;

/** Bigger packs show a bigger pile. */
export type PackSize = 0 | 1 | 2;

const PackPreview: React.FC<{ item: ShopItem; size: PackSize }> = ({ item, size }) => {
  const source = item.packType === 'gems' ? GEM : COIN;
  return (
    <View style={styles.pack}>
      <View style={styles.pile}>
        {size === 2 && <Image source={CHEST} fadeDuration={0} style={styles.chest} />}
        {PACK_PILES[size].map(([left, top, side]) => (
          <Image
            key={left}
            source={source}
            fadeDuration={0}
            style={[styles.pileImage, { left, top, width: side, height: side }]}
          />
        ))}
      </View>
      <Text style={styles.packAmount}>{item.packAmount?.toLocaleString()}</Text>
    </View>
  );
};

interface ShopItemCardProps {
  item: ShopItem;
  width: number;
  action: ShopAction;
  /** Small ribbon in the corner. */
  tag?: string;
  packSize?: PackSize;
  avatarSize?: number;
  isDimmed?: boolean;
  description?: string;
  /** Between the name and the button, for example what it costs. */
  children?: ReactNode;
}

/** The same button for the player. `onPress` is left out: the store always runs its newest handler. */
function isSameAction(a: ShopAction, b: ShopAction): boolean {
  if (a === 'equipped' || b === 'equipped') return a === b;
  return (
    a.look === b.look &&
    a.text === b.text &&
    a.currency === b.currency &&
    a.isLocked === b.isLocked &&
    a.isBusy === b.isBusy &&
    a.disabled === b.disabled &&
    a.accessibilityLabel === b.accessibilityLabel &&
    a.testID === b.testID
  );
}

export function isSameShopItemCard(before: ShopItemCardProps, after: ShopItemCardProps): boolean {
  return (
    before.item === after.item &&
    before.width === after.width &&
    before.tag === after.tag &&
    before.packSize === after.packSize &&
    before.avatarSize === after.avatarSize &&
    before.isDimmed === after.isDimmed &&
    before.description === after.description &&
    before.children === after.children &&
    isSameAction(before.action, after.action)
  );
}

export const ShopItemCard: React.FC<ShopItemCardProps> = React.memo(({
  item,
  width,
  action,
  tag,
  packSize = 0,
  avatarSize = 58,
  isDimmed,
  description,
  children,
}) => {
  const innerWidth = width - (BORDER + PADDING) * 2;
  const isEquipped = action === 'equipped';
  const isVip = item.category === 'avatars' && item.unlockType === 'iap';
  return (
    <View
      style={[styles.card, { width }, isVip && styles.cardVip, isEquipped && styles.cardEquipped]}
      testID={`shop-item-${item.id}`}
    >
      {item.category === 'card_backs' && <CardBackPreview item={item} />}
      {item.category === 'avatars' && (
        <AvatarIcon avatarId={item.avatarKey || item.id} size={avatarSize} dimmed={isDimmed} />
      )}
      {item.category === 'emotes' && <EmotePreview item={item} width={innerWidth} />}
      {item.category === 'currency' && <PackPreview item={item} size={packSize} />}

      {/* The bubble of an emote already says its name */}
      {item.category !== 'emotes' && (
        <Text style={[styles.name, item.category === 'currency' && styles.packName]} numberOfLines={2}>
          {item.name}
        </Text>
      )}
      {description && <Text style={styles.description}>{description}</Text>}
      {children}

      <View style={styles.action}>
        {isEquipped ? (
          <View style={styles.equipped} testID={`item-equipped-${item.id}`}>
            <Ionicons name="checkmark-circle" size={16} color="#1B7F40" />
            <Text style={styles.equippedText}>Equipped</Text>
          </View>
        ) : (
          <ActionButton button={action} width={innerWidth} />
        )}
      </View>
      {tag && (
        <View style={styles.tag}>
          <Text style={styles.tagText}>{tag}</Text>
        </View>
      )}
    </View>
  );
}, isSameShopItemCard);

// The card fills this part of its picture, the rest is a white margin
const BACK_WIDTH = 70;
const BACK_IMAGE_WIDTH = BACK_WIDTH / 0.716;
const BACK_IMAGE_HEIGHT = (BACK_IMAGE_WIDTH * 1200) / 896;

const styles = StyleSheet.create({
  card: {
    alignItems: 'center',
    gap: 5,
    padding: PADDING,
    paddingTop: 10,
    borderRadius: 16,
    borderWidth: BORDER,
    borderBottomWidth: 4,
    borderColor: '#E3D6BD',
    backgroundColor: '#FFFFFF',
  },
  cardVip: {
    borderColor: '#F0A800',
    backgroundColor: '#FFF9E3',
  },
  cardEquipped: {
    borderColor: '#1B9A4B',
    backgroundColor: '#EAF9EF',
  },
  name: {
    ...FONT_DISPLAY,
    fontSize: 14.5,
    lineHeight: 18,
    color: COMIC_NAVY,
    textAlign: 'center',
  },
  // Two lines for every pack, so all prices stand on one line
  packName: {
    ...FONT_LABEL,
    minHeight: 32,
    fontSize: 12.5,
    lineHeight: 16,
    color: '#3B4A6B',
  },
  description: {
    ...FONT_BODY,
    fontSize: 12.5,
    lineHeight: 15.5,
    color: '#5B6785',
    textAlign: 'center',
  },
  // Buttons of one row stand on one line, however long the texts are
  action: {
    marginTop: 'auto',
    paddingTop: 3,
  },
  buttonContent: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingHorizontal: 3,
  },
  buttonIcon: {
    width: 17,
    height: 17,
    resizeMode: 'contain',
  },
  buttonText: {
    ...FONT_DISPLAY,
    flexShrink: 1,
    fontSize: 14.5,
    lineHeight: 18,
  },
  buttonIconNarrow: {
    width: 15,
    height: 15,
  },
  buttonTextNarrow: {
    fontSize: 12.5,
    lineHeight: 16,
  },
  equipped: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    height: BUTTON_HEIGHT,
  },
  equippedText: {
    ...FONT_DISPLAY,
    fontSize: 13.5,
    lineHeight: 17,
    color: '#1B7F40',
  },
  tag: {
    position: 'absolute',
    top: -7,
    right: -4,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: COMIC_NAVY,
    backgroundColor: '#E5383B',
    transform: [{ rotate: '5deg' }],
  },
  tagText: {
    ...FONT_LABEL_HEAVY,
    fontSize: 10,
    lineHeight: 12.5,
    color: '#FFFFFF',
  },

  cardBacks: {
    width: BACK_WIDTH + 36,
    height: BACK_IMAGE_HEIGHT * 0.764 + 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardBack: {
    position: 'absolute',
    width: BACK_WIDTH,
    height: BACK_IMAGE_HEIGHT * 0.764,
    borderRadius: 7,
    overflow: 'hidden',
  },
  cardBackImage: {
    position: 'absolute',
    left: -0.142 * BACK_IMAGE_WIDTH,
    top: -0.118 * BACK_IMAGE_HEIGHT,
    width: BACK_IMAGE_WIDTH,
    height: BACK_IMAGE_HEIGHT,
  },

  emote: {
    alignItems: 'center',
    paddingBottom: 6,
  },
  bubble: {
    alignItems: 'center',
    paddingTop: 5,
    paddingBottom: 6,
    paddingHorizontal: 2,
    borderRadius: 14,
    borderWidth: 2,
  },
  emoji: {
    fontSize: 28,
    lineHeight: 36,
  },
  bubbleText: {
    ...FONT_DISPLAY,
    fontSize: 13,
    lineHeight: 16,
    color: '#FFFFFF',
  },
  bubbleTail: {
    position: 'absolute',
    bottom: 2,
    width: 11,
    height: 11,
    borderRightWidth: 2,
    borderBottomWidth: 2,
    transform: [{ rotate: '45deg' }],
  },

  pack: {
    alignItems: 'center',
    gap: 3,
  },
  pile: {
    width: 80,
    height: 60,
  },
  pileImage: {
    position: 'absolute',
    resizeMode: 'contain',
  },
  chest: {
    position: 'absolute',
    left: 8,
    top: 0,
    width: 64,
    height: 57,
    resizeMode: 'contain',
  },
  packAmount: {
    ...FONT_DISPLAY,
    fontSize: 20,
    lineHeight: 25,
    color: COMIC_NAVY,
  },
});
