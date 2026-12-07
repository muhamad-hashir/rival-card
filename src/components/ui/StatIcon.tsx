// src/components/ui/StatIcon.tsx - Tactile 3D Arcade Stat & Combat Seal Badges
import React from 'react';
import { StyleProp, View, ViewStyle } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';

export type StatIconName =
  | 'trophy'
  | 'crown'
  | 'streak'
  | 'sword'
  | 'shield'
  | 'energy'
  | 'wins'
  | 'losses'
  | 'mirror'
  | 'swap'
  | 'mute'
  | 'cards'
  | 'stats';

type GlyphName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];

interface StatTokenStyle {
  glyph: GlyphName;
  color: string;
  bg: string;
  border: string;
  lipColor: string;
}

const STAT_ICON_MAP: Record<StatIconName, StatTokenStyle> = {
  trophy: {
    glyph: 'trophy',
    color: '#B45309',
    bg: '#FEF3C7',
    border: '#0F1142',
    lipColor: '#F59E0B',
  },
  wins: {
    glyph: 'trophy-variant',
    color: '#047857',
    bg: '#D1FAE5',
    border: '#0F1142',
    lipColor: '#10B981',
  },
  losses: {
    glyph: 'shield-off',
    color: '#BE123C',
    bg: '#FFE4E6',
    border: '#0F1142',
    lipColor: '#FB7185',
  },
  crown: {
    glyph: 'crown',
    color: '#D97706',
    bg: '#FEF9C3',
    border: '#0F1142',
    lipColor: '#F59E0B',
  },
  streak: {
    glyph: 'fire',
    color: '#EA580C',
    bg: '#FFEDD5',
    border: '#0F1142',
    lipColor: '#F97316',
  },
  sword: {
    glyph: 'sword-cross',
    color: '#DC2626',
    bg: '#FEE2E2',
    border: '#0F1142',
    lipColor: '#EF4444',
  },
  shield: {
    glyph: 'shield-check',
    color: '#0F766E',
    bg: '#CCFBF1',
    border: '#0F1142',
    lipColor: '#14B8A6',
  },
  energy: {
    glyph: 'lightning-bolt',
    color: '#CA8A04',
    bg: '#FEF9C3',
    border: '#0F1142',
    lipColor: '#EAB308',
  },
  mirror: {
    glyph: 'autorenew',
    color: '#6D28D9',
    bg: '#EDE9FE',
    border: '#0F1142',
    lipColor: '#8B5CF6',
  },
  swap: {
    glyph: 'swap-horizontal',
    color: '#B45309',
    bg: '#FEF3C7',
    border: '#0F1142',
    lipColor: '#F59E0B',
  },
  mute: {
    glyph: 'volume-off',
    color: '#BE123C',
    bg: '#FFE4E6',
    border: '#0F1142',
    lipColor: '#F43F5E',
  },
  cards: {
    glyph: 'cards-playing',
    color: '#1D4ED8',
    bg: '#DBEAFE',
    border: '#0F1142',
    lipColor: '#3B82F6',
  },
  stats: {
    glyph: 'chart-bar',
    color: '#4338CA',
    bg: '#E0E7FF',
    border: '#0F1142',
    lipColor: '#6366F1',
  },
};

export interface StatIconProps {
  name: StatIconName;
  size?: number;
  badgeSize?: number;
  framed?: boolean;
  color?: string;
  style?: StyleProp<ViewStyle>;
}

/**
 * Renders an arcade stat or combat badge icon inside a chunky comic-outlined
 * 3D seal container with subtle top specular gloss and matching hue lip.
 */
export const StatIcon: React.FC<StatIconProps> = ({
  name,
  size = 16,
  badgeSize,
  framed = true,
  color,
  style,
}) => {
  const token = STAT_ICON_MAP[name];
  const resolvedColor = color ?? token.color;

  if (!framed) {
    return (
      <View
        style={[{ alignItems: 'center', justifyContent: 'center' }, style]}
        accessibilityElementsHidden
        importantForAccessibility="no"
      >
        <MaterialCommunityIcons name={token.glyph} size={size} color={resolvedColor} />
      </View>
    );
  }

  const boxSize = badgeSize ?? Math.round(size * 1.72);
  const borderRadius = Math.max(8, Math.round(boxSize * 0.34));

  return (
    <View
      style={[
        {
          width: boxSize,
          height: boxSize,
          borderRadius,
          backgroundColor: token.bg,
          borderWidth: 1.75,
          borderBottomWidth: 3.2,
          borderColor: token.border,
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
          position: 'relative',
        },
        style,
      ]}
      accessibilityElementsHidden
      importantForAccessibility="no"
    >
      {/* Tactile hue rim at bottom & subtle top sheen matching HomeScreen arcade cards */}
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          top: 1.5,
          left: 4,
          right: 4,
          height: 2.5,
          borderRadius: 999,
          backgroundColor: 'rgba(255, 255, 255, 0.72)',
        }}
      />
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          bottom: 0,
          left: 0,
          right: 0,
          height: 2.5,
          backgroundColor: token.lipColor,
          opacity: 0.38,
        }}
      />
      <MaterialCommunityIcons name={token.glyph} size={size} color={resolvedColor} />
    </View>
  );
};
