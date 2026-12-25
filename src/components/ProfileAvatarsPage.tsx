// src/components/ProfileAvatarsPage.tsx - Profile, second tab: unlocked avatars first, then those still to unlock
import React from 'react';
import { Image, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  AVATAR_OPTIONS,
  VIP_AVATAR_CATALOG,
  getAvatarConfig,
  isAvatarUnlocked,
  isVipAvatarUnlocked,
} from '../services/playerProfileService';
import type { AnyAvatarKey, AvatarOption } from '../services/playerProfileService';
import { FONT_DISPLAY, FONT_LABEL, FONT_LABEL_HEAVY } from '../styles/typography';
import { formatBalance } from '../utils/homeLayout';
import { AvatarIcon } from './AvatarIcon';
import { PAGE_PADDING } from './PagedModal';
import { COMIC_NAVY } from './ui/ComicButton';

const COIN = require('../../assets/home/comic/coin.png');
const GEM = require('../../assets/home/comic/gem.png');
const COLUMNS = 3;
const GAP = 8;
const AVATAR_SIZE = 56;

export interface AvatarNotice {
  text: string;
  tone: 'warn' | 'success';
}

interface AvatarCardProps {
  id: AnyAvatarKey;
  label: string;
  width: number;
  onPress: () => void;
}

const UnlockedCard: React.FC<AvatarCardProps & { isEquipped: boolean }> = ({
  id,
  label,
  width,
  isEquipped,
  onPress,
}) => (
  <TouchableOpacity
    activeOpacity={0.78}
    onPress={onPress}
    accessibilityRole="button"
    aria-selected={isEquipped}
    accessibilityLabel={`${label} avatar, ${isEquipped ? 'equipped' : 'unlocked, tap to equip'}`}
    testID={`avatar-option-${id}`}
    style={[styles.card, { width }, isEquipped && styles.cardEquipped]}
  >
    <AvatarIcon avatarId={id} size={AVATAR_SIZE} />
    <Text style={styles.cardLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
      {label}
    </Text>
    <View style={[styles.pill, isEquipped ? styles.pillEquipped : styles.pillEquip]}>
      {isEquipped && <Ionicons name="checkmark" size={12} color="#FFFFFF" />}
      <Text style={[styles.pillText, isEquipped && styles.pillTextLight]}>{isEquipped ? 'Equipped' : 'Equip'}</Text>
    </View>
  </TouchableOpacity>
);

const LockedCard: React.FC<
  Omit<AvatarCardProps, 'id' | 'label'> & { avatar: AvatarOption; isLevelReached: boolean; canAfford: boolean }
> = ({ avatar, width, isLevelReached, canAfford, onPress }) => {
  const { id, label, requiredLevel, coinCost, gemCost = 0 } = avatar;
  const price = `${coinCost} coins${gemCost > 0 ? ` and ${gemCost} gems` : ''}`;
  const priceStyle = [styles.priceText, isLevelReached && !canAfford && styles.priceTextLow];
  return (
    <TouchableOpacity
      activeOpacity={0.78}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${label} avatar, ${
        isLevelReached ? `unlock for ${price}` : `locked until level ${requiredLevel}, costs ${price}`
      }`}
      testID={`avatar-option-${id}`}
      style={[styles.card, { width }, isLevelReached ? styles.cardReady : styles.cardLocked]}
    >
      <View>
        <AvatarIcon avatarId={id} size={AVATAR_SIZE} dimmed={!isLevelReached} />
        {!isLevelReached && (
          <View style={styles.lockBadge}>
            <Ionicons name="lock-closed" size={11} color="#FFFFFF" />
          </View>
        )}
      </View>
      <Text style={styles.cardLabel} numberOfLines={1}>
        {label}
      </Text>
      <View style={[styles.pill, isLevelReached ? styles.pillReady : styles.pillLevel]}>
        <Text style={[styles.pillText, isLevelReached && styles.pillTextLight]}>
          {isLevelReached ? 'Unlock' : `Level ${requiredLevel}`}
        </Text>
      </View>
      <View style={styles.price}>
        <Image source={COIN} fadeDuration={0} style={styles.priceIcon} />
        <Text style={priceStyle}>{coinCost < 10_000 ? coinCost.toLocaleString() : formatBalance(coinCost)}</Text>
        {gemCost > 0 && (
          <>
            <Image source={GEM} fadeDuration={0} style={[styles.priceIcon, styles.priceIconGem]} />
            <Text style={priceStyle}>{gemCost}</Text>
          </>
        )}
      </View>
    </TouchableOpacity>
  );
};

const SectionTitle: React.FC<{ title: string; count: number; color: string }> = ({ title, count, color }) => (
  <View style={styles.sectionTitle} accessibilityRole="header">
    <Text style={styles.sectionText}>{title}</Text>
    <View style={[styles.sectionCount, { backgroundColor: color }]}>
      <Text style={styles.sectionCountText}>{count}</Text>
    </View>
    <View style={styles.sectionLine} />
  </View>
);

interface ProfileAvatarsPageProps {
  pageWidth: number;
  equippedAvatarId: AnyAvatarKey;
  unlockedAvatars: readonly string[];
  level: number;
  coins: number;
  gems: number;
  notice: AvatarNotice | null;
  onSelect: (avatar: { id: AnyAvatarKey }) => void;
  onSelectLocked: (avatar: AvatarOption) => void;
}

export const ProfileAvatarsPage: React.FC<ProfileAvatarsPageProps> = ({
  pageWidth,
  equippedAvatarId,
  unlockedAvatars,
  level,
  coins,
  gems,
  notice,
  onSelect,
  onSelectLocked,
}) => {
  const cardWidth = Math.floor((pageWidth - PAGE_PADDING * 2 - GAP * (COLUMNS - 1)) / COLUMNS);
  const locked = AVATAR_OPTIONS.filter(({ id }) => !isAvatarUnlocked(unlockedAvatars, id));
  // Store avatars are listed only once the player owns them
  const unlocked: { id: AnyAvatarKey; label: string }[] = [
    ...AVATAR_OPTIONS.filter(({ id }) => isAvatarUnlocked(unlockedAvatars, id)),
    ...VIP_AVATAR_CATALOG.filter(({ id }) => isVipAvatarUnlocked(unlockedAvatars, id)),
  ];
  const total = unlocked.length + locked.length;

  return (
    <View style={styles.page}>
      {/* Stays in place while the avatars scroll below it, so a message is always seen */}
      <View style={styles.summary}>
        <AvatarIcon avatarId={equippedAvatarId} size={44} />
        <View style={styles.summaryTexts}>
          <Text
            style={[
              styles.summaryTitle,
              notice && (notice.tone === 'success' ? styles.noticeSuccess : styles.noticeWarn),
            ]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.7}
            accessibilityLiveRegion="polite"
          >
            {notice?.text ?? `${getAvatarConfig(equippedAvatarId).label} is equipped`}
          </Text>
          <View style={styles.collection}>
            <View style={styles.collectionTrack}>
              <View style={[styles.collectionFill, { width: `${(unlocked.length / total) * 100}%` }]} />
            </View>
            <Text style={styles.collectionText}>
              {unlocked.length}/{total}
            </Text>
          </View>
        </View>
      </View>

      <ScrollView
        style={styles.list}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        nestedScrollEnabled
      >
        <SectionTitle title="Unlocked" count={unlocked.length} color="#1B9A4B" />
        <View style={styles.grid}>
          {unlocked.map(({ id, label }) => (
            <UnlockedCard
              key={id}
              id={id}
              label={label}
              width={cardWidth}
              isEquipped={id === equippedAvatarId}
              onPress={() => onSelect({ id })}
            />
          ))}
        </View>
        {locked.length > 0 && (
          <>
            <SectionTitle title="Still to unlock" count={locked.length} color="#8B46D6" />
            <View style={styles.grid}>
              {locked.map((avatar) => (
                <LockedCard
                  key={avatar.id}
                  avatar={avatar}
                  width={cardWidth}
                  isLevelReached={level >= avatar.requiredLevel}
                  canAfford={coins >= avatar.coinCost && gems >= (avatar.gemCost ?? 0)}
                  onPress={() => onSelectLocked(avatar)}
                />
              ))}
            </View>
          </>
        )}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  page: {
    flex: 1,
    paddingHorizontal: PAGE_PADDING,
  },
  summary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 16,
    borderWidth: 2.5,
    borderBottomWidth: 4.5,
    borderColor: COMIC_NAVY,
    backgroundColor: '#FFFFFF',
  },
  summaryTexts: {
    flex: 1,
    gap: 5,
  },
  summaryTitle: {
    ...FONT_DISPLAY,
    fontSize: 15,
    lineHeight: 19,
    color: COMIC_NAVY,
  },
  noticeSuccess: {
    color: '#15803D',
  },
  noticeWarn: {
    color: '#B45309',
  },
  collection: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  collectionTrack: {
    flex: 1,
    height: 12,
    borderRadius: 6,
    backgroundColor: '#E8E1D2',
    overflow: 'hidden',
  },
  collectionFill: {
    height: '100%',
    borderRadius: 6,
    backgroundColor: '#8B46D6',
  },
  collectionText: {
    ...FONT_LABEL_HEAVY,
    fontSize: 12.5,
    lineHeight: 15,
    color: COMIC_NAVY,
  },

  list: {
    flex: 1,
  },
  listContent: {
    paddingBottom: 4,
  },
  sectionTitle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginTop: 11,
    marginBottom: 8,
  },
  sectionText: {
    ...FONT_DISPLAY,
    fontSize: 15,
    lineHeight: 19,
    color: COMIC_NAVY,
  },
  sectionCount: {
    minWidth: 22,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 10,
    alignItems: 'center',
  },
  sectionCountText: {
    ...FONT_LABEL_HEAVY,
    fontSize: 12,
    lineHeight: 15,
    color: '#FFFFFF',
  },
  sectionLine: {
    flex: 1,
    height: 2,
    borderRadius: 1,
    backgroundColor: '#E8DCC4',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: GAP,
  },

  card: {
    alignItems: 'center',
    gap: 4,
    paddingTop: 9,
    paddingBottom: 8,
    paddingHorizontal: 4,
    borderRadius: 16,
    borderWidth: 2,
    borderBottomWidth: 4,
    borderColor: '#E3D6BD',
    backgroundColor: '#FFFFFF',
  },
  cardEquipped: {
    borderColor: '#1B9A4B',
    backgroundColor: '#EAF9EF',
  },
  cardReady: {
    borderColor: '#F0A800',
    backgroundColor: '#FFF6D8',
  },
  cardLocked: {
    backgroundColor: '#F7EFDF',
  },
  cardLabel: {
    ...FONT_LABEL,
    fontSize: 13,
    lineHeight: 16,
    color: COMIC_NAVY,
  },
  lockBadge: {
    position: 'absolute',
    right: -3,
    bottom: -1,
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: '#F7EFDF',
    backgroundColor: '#5B6785',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    minWidth: 66,
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 10,
  },
  pillEquipped: {
    backgroundColor: '#1B7F40',
  },
  pillEquip: {
    backgroundColor: '#DCE9FC',
  },
  pillReady: {
    backgroundColor: '#1B7F40',
  },
  pillLevel: {
    backgroundColor: '#E6DBC5',
  },
  pillText: {
    ...FONT_LABEL,
    fontSize: 11.5,
    lineHeight: 14.5,
    color: COMIC_NAVY,
  },
  pillTextLight: {
    color: '#FFFFFF',
  },
  price: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  priceIcon: {
    width: 13,
    height: 13,
    resizeMode: 'contain',
  },
  priceIconGem: {
    marginLeft: 3,
  },
  priceText: {
    ...FONT_LABEL_HEAVY,
    fontSize: 11.5,
    lineHeight: 14.5,
    color: '#3B4A6B',
  },
  priceTextLow: {
    color: '#C81E1E',
  },
});
