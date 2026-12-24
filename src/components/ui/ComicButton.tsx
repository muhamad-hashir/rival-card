// src/components/ui/ComicButton.tsx - Glossy rounded button with a navy outline and a thick lower lip
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { ArcadePressable, ArcadePressableProps } from './ArcadePressable';

export const COMIC_NAVY = '#14234B';

interface ComicButtonProps extends Omit<ArcadePressableProps, 'children' | 'style'> {
  width: number;
  height: number;
  radius: number;
  faceColor: string;
  lipColor: string;
  outline?: number;
  /** Gold ring and glow around the button. */
  glowing?: boolean;
  children?: React.ReactNode;
}

const GLOW_RINGS = [
  { spread: 9, color: 'rgba(255, 214, 74, 0.22)' },
  { spread: 6, color: 'rgba(255, 214, 74, 0.45)' },
  { spread: 3, color: '#FFDB57' },
];

export const ComicButton: React.FC<ComicButtonProps> = ({
  width,
  height,
  radius,
  faceColor,
  lipColor,
  outline = 2.5,
  glowing = false,
  children,
  ...pressable
}) => {
  const lip = Math.max(3, height * 0.075);
  const faceRadius = Math.max(2, radius - outline);

  return (
    <ArcadePressable accessibilityRole="button" {...pressable} style={{ width, height }}>
      {glowing &&
        GLOW_RINGS.map(({ spread, color }) => (
          <View
            key={spread}
            pointerEvents="none"
            style={[
              styles.ring,
              {
                top: -spread,
                bottom: -spread,
                left: -spread,
                right: -spread,
                borderRadius: radius + spread,
                backgroundColor: color,
              },
            ]}
          />
        ))}
      <View style={[styles.outline, { borderRadius: radius, padding: outline }]}>
        <View
          style={[
            styles.lip,
            { borderRadius: faceRadius, backgroundColor: lipColor, paddingBottom: lip },
          ]}
        >
          <View style={[styles.face, { borderRadius: faceRadius, backgroundColor: faceColor }]}>
            <View style={styles.shine} />
            <View
              style={[
                styles.gloss,
                { top: height * 0.07, left: radius * 0.6, width: height * 0.16, height: height * 0.07 },
              ]}
            />
          </View>
        </View>
      </View>
      <View style={[StyleSheet.absoluteFill, { bottom: lip }]} pointerEvents="none">
        {children}
      </View>
    </ArcadePressable>
  );
};

const styles = StyleSheet.create({
  ring: {
    position: 'absolute',
  },
  outline: {
    flex: 1,
    backgroundColor: COMIC_NAVY,
  },
  lip: {
    flex: 1,
  },
  face: {
    flex: 1,
    overflow: 'hidden',
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.38)',
  },
  shine: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: '46%',
    backgroundColor: 'rgba(255, 255, 255, 0.13)',
  },
  gloss: {
    position: 'absolute',
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.7)',
    transform: [{ rotate: '-24deg' }],
  },
});
