// src/components/ui/SectionTitle.tsx - Title of a part of a list, with a small colored badge and a line
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { LayoutChangeEvent } from 'react-native';
import { FONT_DISPLAY, FONT_LABEL_HEAVY } from '../../styles/typography';
import { COMIC_NAVY } from './ComicButton';

interface SectionTitleProps {
  title: string;
  /** Short text or number beside the title. */
  badge?: string | number;
  color?: string;
  onLayout?: (event: LayoutChangeEvent) => void;
}

export const SectionTitle: React.FC<SectionTitleProps> = ({ title, badge, color, onLayout }) => (
  <View style={styles.row} accessibilityRole="header" onLayout={onLayout}>
    <Text style={styles.title}>{title}</Text>
    {badge !== undefined && (
      <View style={[styles.badge, { backgroundColor: color }]}>
        <Text style={styles.badgeText}>{badge}</Text>
      </View>
    )}
    <View style={styles.line} />
  </View>
);

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginTop: 11,
    marginBottom: 8,
  },
  title: {
    ...FONT_DISPLAY,
    fontSize: 15,
    lineHeight: 19,
    color: COMIC_NAVY,
  },
  badge: {
    minWidth: 22,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 10,
    alignItems: 'center',
  },
  badgeText: {
    ...FONT_LABEL_HEAVY,
    fontSize: 12,
    lineHeight: 15,
    color: '#FFFFFF',
  },
  line: {
    flex: 1,
    height: 2,
    borderRadius: 1,
    backgroundColor: '#E8DCC4',
  },
});
