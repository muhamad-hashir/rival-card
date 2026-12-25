// src/components/ProfileStatsPage.tsx - Profile, third tab: win rate, wins against losses, streaks
import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import type { PlayerStats } from '../services/playerProfileService';
import { FONT_BODY, FONT_DISPLAY, FONT_LABEL } from '../styles/typography';
import { PAGE_PADDING } from './PagedModal';
import { COMIC_NAVY } from './ui/ComicButton';
import { StatIcon } from './ui/StatIcon';
import type { StatIconName } from './ui/StatIcon';

// Blue and red instead of green and red, so color-blind players can tell them apart
const WIN_COLOR = '#2F7FE0';
const LOSS_COLOR = '#E5383B';

const Tile: React.FC<{ icon: StatIconName; value: number; label: string }> = ({ icon, value, label }) => (
  <View style={styles.tile} accessible accessibilityLabel={`${label}: ${value}`}>
    <StatIcon name={icon} size={21} badgeSize={38} />
    <View style={styles.tileTexts}>
      <Text style={styles.tileValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
        {value.toLocaleString()}
      </Text>
      <Text style={styles.tileLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
        {label}
      </Text>
    </View>
  </View>
);

export const ProfileStatsPage: React.FC<{ stats: PlayerStats }> = ({ stats }) => {
  const { gamesPlayed, wins, winStreak } = stats;
  const losses = stats.losses ?? Math.max(0, gamesPlayed - wins);
  const bestStreak = Math.max(stats.bestStreak ?? 0, winStreak);
  const hasPlayed = wins + losses > 0;
  return (
    <ScrollView contentContainerStyle={styles.page} showsVerticalScrollIndicator={false} nestedScrollEnabled>
      <View style={styles.hero}>
        <View style={styles.heroTop}>
          <StatIcon name="trophy" size={31} badgeSize={56} />
          <View style={styles.heroTexts}>
            <Text style={styles.heroValue}>{stats.winRate ?? 0}%</Text>
            <Text style={styles.heroLabel}>Win rate</Text>
          </View>
        </View>
        <View style={styles.bar}>
          {hasPlayed ? (
            <>
              {wins > 0 && <View style={[styles.barPart, { flex: wins, backgroundColor: WIN_COLOR }]} />}
              {losses > 0 && <View style={[styles.barPart, { flex: losses, backgroundColor: LOSS_COLOR }]} />}
            </>
          ) : (
            <View style={[styles.barPart, styles.barEmpty]} />
          )}
        </View>
        <View style={styles.barLabels}>
          <View style={styles.barLabel}>
            <View style={[styles.barKey, { backgroundColor: WIN_COLOR }]} />
            <Text style={styles.barText}>{wins.toLocaleString()} Wins</Text>
          </View>
          <View style={styles.barLabel}>
            <View style={[styles.barKey, { backgroundColor: LOSS_COLOR }]} />
            <Text style={styles.barText}>{losses.toLocaleString()} Losses</Text>
          </View>
        </View>
      </View>

      <View style={styles.row}>
        <Tile icon="cards" value={gamesPlayed} label="Matches" />
        <Tile icon="energy" value={stats.rivalCalls ?? 0} label="RIVAL! calls" />
      </View>
      <View style={styles.row}>
        <Tile icon="streak" value={winStreak} label="Win streak" />
        <Tile icon="crown" value={bestStreak} label="Best streak" />
      </View>

      <View style={styles.note}>
        <Text style={styles.noteText}>
          {hasPlayed ? '' : 'Play your first online match to start your record! '}
          Only online quick matches count. Bot games, Pass & Play and private rooms do not.
        </Text>
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  page: {
    flexGrow: 1,
    paddingHorizontal: PAGE_PADDING,
    gap: 10,
  },
  hero: {
    flexGrow: 1.4,
    justifyContent: 'center',
    gap: 11,
    padding: 14,
    borderRadius: 18,
    borderWidth: 2.5,
    borderBottomWidth: 5,
    borderColor: COMIC_NAVY,
    backgroundColor: '#FFFFFF',
  },
  heroTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
  },
  heroTexts: {
    alignItems: 'flex-start',
  },
  heroValue: {
    ...FONT_DISPLAY,
    fontSize: 42,
    lineHeight: 47,
    color: COMIC_NAVY,
  },
  heroLabel: {
    ...FONT_LABEL,
    fontSize: 14,
    lineHeight: 17,
    color: '#5B6785',
  },
  bar: {
    flexDirection: 'row',
    height: 18,
    gap: 2,
    borderRadius: 9,
    overflow: 'hidden',
  },
  barPart: {
    borderRadius: 4,
  },
  barEmpty: {
    flex: 1,
    backgroundColor: '#E8E1D2',
  },
  barLabels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  barLabel: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  barKey: {
    width: 11,
    height: 11,
    borderRadius: 4,
  },
  barText: {
    ...FONT_LABEL,
    fontSize: 13.5,
    lineHeight: 17,
    color: COMIC_NAVY,
  },
  row: {
    flexDirection: 'row',
    flexGrow: 1,
    gap: 10,
  },
  tile: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 7,
    paddingVertical: 10,
    borderRadius: 16,
    borderWidth: 2,
    borderBottomWidth: 4,
    borderColor: '#E3D6BD',
    backgroundColor: '#FFFFFF',
  },
  tileTexts: {
    flex: 1,
  },
  tileValue: {
    ...FONT_DISPLAY,
    fontSize: 22,
    lineHeight: 26,
    color: COMIC_NAVY,
  },
  tileLabel: {
    ...FONT_LABEL,
    fontSize: 12.5,
    lineHeight: 15.5,
    color: '#5B6785',
  },
  note: {
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 14,
    backgroundColor: '#F3E9D6',
  },
  noteText: {
    ...FONT_BODY,
    fontSize: 12,
    lineHeight: 16,
    color: '#3B4A6B',
    textAlign: 'center',
  },
});
