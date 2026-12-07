// src/components/ui/CurrencyIcon.tsx - PNG-Ready Currency Slot & Arcade XP / Chest SVGs
import React, { useId } from 'react';
import { Image, ImageSourcePropType, StyleProp, Text, View, ViewStyle } from 'react-native';
import Svg, {
  Circle,
  ClipPath,
  Defs,
  Ellipse,
  G,
  LinearGradient,
  Path,
  Polygon,
  RadialGradient,
  Stop,
} from 'react-native-svg';

export type CurrencyIconType = 'coins' | 'gems' | 'xp' | 'chest';

export interface CurrencyIconProps {
  type: CurrencyIconType;
  size?: number;
  /** Optional raster PNG artwork asset for coins, gems, xp, or chest. */
  source?: ImageSourcePropType;
  style?: StyleProp<ViewStyle>;
}

const INK_OUTLINE = '#14141A';

function getScaledStrokes(size: number) {
  const factor = size < 18 ? 1.38 : size < 28 ? 1.15 : 1.0;
  return {
    outer: Number((3.4 * factor).toFixed(2)),
    mid: Number((2.05 * factor).toFixed(2)),
    thin: Number((1.35 * factor).toFixed(2)),
  };
}

/**
 * Renders crisp native emoji/PNG assets for coins & gems (or supplied raster
 * artwork via `source`), and custom cel-shaded SVG badges for `xp` and `chest`.
 */
export const CurrencyIcon: React.FC<CurrencyIconProps> = ({
  type,
  size = 20,
  source,
  style,
}) => {
  const uid = useId().replace(/:/g, '_');
  const strokes = getScaledStrokes(size);

  if (source) {
    return (
      <View
        style={[
          { width: size, height: size, alignItems: 'center', justifyContent: 'center' },
          style,
        ]}
        accessibilityElementsHidden
        importantForAccessibility="no"
      >
        <Image source={source} style={{ width: size, height: size }} resizeMode="contain" />
      </View>
    );
  }

  if (type === 'coins' || type === 'gems') {
    const glyph = type === 'coins' ? '🪙' : '💎';
    return (
      <View
        style={[
          { width: size, height: size, alignItems: 'center', justifyContent: 'center' },
          style,
        ]}
        accessibilityElementsHidden
        importantForAccessibility="no"
      >
        <Text style={{ fontSize: Math.round(size * 0.88), lineHeight: size + 2 }}>{glyph}</Text>
      </View>
    );
  }

  return (
    <View
      style={[
        { width: size, height: size, alignItems: 'center', justifyContent: 'center' },
        style,
      ]}
      accessibilityElementsHidden
      importantForAccessibility="no"
    >
      {type === 'xp' && (
        <Svg width={size} height={size} viewBox="0 0 48 48">
          <Defs>
            <LinearGradient id={`${uid}_xp_depth`} x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0%" stopColor="#D97706" />
              <Stop offset="100%" stopColor="#78350F" />
            </LinearGradient>
            <LinearGradient id={`${uid}_xp_gold`} x1="0.15" y1="0" x2="0.85" y2="1">
              <Stop offset="0%" stopColor="#FFF7CC" />
              <Stop offset="45%" stopColor="#FACC15" />
              <Stop offset="100%" stopColor="#EA580C" />
            </LinearGradient>
          </Defs>

          {/* 3D Extruded Lower Thickness Lip of Plump Star */}
          <Polygon
            points="24,8.0 29.5,19.9 42.5,21.5 32.9,30.4 35.5,43.3 24,36.9 12.5,43.3 15.1,30.4 5.5,21.5 18.5,19.9"
            fill={`url(#${uid}_xp_depth)`}
            stroke={INK_OUTLINE}
            strokeWidth={strokes.outer}
            strokeLinejoin="round"
          />

          {/* Base Plump Star Silhouette */}
          <Polygon
            points="24,5.0 29.5,16.9 42.5,18.5 32.9,27.4 35.5,40.3 24,33.9 12.5,40.3 15.1,27.4 5.5,18.5 18.5,16.9"
            fill={`url(#${uid}_xp_gold)`}
          />

          {/* Sculpted 3D Bevel Ridges */}
          <Polygon points="24,24.5 18.5,16.9 24,5.0" fill="#FEF9C3" />
          <Polygon points="24,24.5 24,5.0 29.5,16.9" fill="#FBBF24" />
          <Polygon points="24,24.5 5.5,18.5 18.5,16.9" fill="#FFFBEB" />
          <Polygon points="24,24.5 15.1,27.4 5.5,18.5" fill="#F59E0B" />
          <Polygon points="24,24.5 29.5,16.9 42.5,18.5" fill="#FDE047" />
          <Polygon points="24,24.5 42.5,18.5 32.9,27.4" fill="#EA580C" />
          <Polygon points="24,24.5 12.5,40.3 15.1,27.4" fill="#FBBF24" />
          <Polygon points="24,24.5 24,33.9 12.5,40.3" fill="#D97706" />
          <Polygon points="24,24.5 32.9,27.4 35.5,40.3" fill="#D97706" />
          <Polygon points="24,24.5 35.5,40.3 24,33.9" fill="#B45309" />

          {/* Bold Outer Ink Outline */}
          <Polygon
            points="24,5.0 29.5,16.9 42.5,18.5 32.9,27.4 35.5,40.3 24,33.9 12.5,40.3 15.1,27.4 5.5,18.5 18.5,16.9"
            fill="none"
            stroke={INK_OUTLINE}
            strokeWidth={strokes.outer}
            strokeLinejoin="round"
          />

          {/* Glossy Highlight on Upper-Left Ridge */}
          <Path
            d="M 9.5 19.2 L 19.2 17.6 L 23.2 9.2"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth={strokes.mid}
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity="0.92"
          />
          <Ellipse cx="15.2" cy="19.6" rx="3.4" ry="1.6" fill="#FFFFFF" opacity="0.9" />
        </Svg>
      )}

      {type === 'chest' && (
        <Svg width={size} height={size} viewBox="0 0 48 48">
          <Defs>
            <LinearGradient id={`${uid}_wood_lid`} x1="0.2" y1="0" x2="0.8" y2="1">
              <Stop offset="0%" stopColor="#F59E0B" />
              <Stop offset="45%" stopColor="#B45309" />
              <Stop offset="100%" stopColor="#78350F" />
            </LinearGradient>
            <LinearGradient id={`${uid}_wood_box`} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0%" stopColor="#B45309" />
              <Stop offset="60%" stopColor="#78350F" />
              <Stop offset="100%" stopColor="#451A03" />
            </LinearGradient>
            <LinearGradient id={`${uid}_chest_gold`} x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0%" stopColor="#FFF7CC" />
              <Stop offset="45%" stopColor="#FACC15" />
              <Stop offset="100%" stopColor="#B45309" />
            </LinearGradient>
            <LinearGradient id={`${uid}_seam_glow`} x1="0" y1="0" x2="1" y2="0">
              <Stop offset="0%" stopColor="#06B6D4" stopOpacity="0.3" />
              <Stop offset="35%" stopColor="#67E8F9" stopOpacity="0.95" />
              <Stop offset="50%" stopColor="#FEF9C3" stopOpacity="1" />
              <Stop offset="65%" stopColor="#67E8F9" stopOpacity="0.95" />
              <Stop offset="100%" stopColor="#06B6D4" stopOpacity="0.3" />
            </LinearGradient>
            <RadialGradient id={`${uid}_lock_glow`} cx="50%" cy="45%" r="55%">
              <Stop offset="0%" stopColor="#E0F2FE" />
              <Stop offset="55%" stopColor="#22D3EE" />
              <Stop offset="100%" stopColor="#0E7490" />
            </RadialGradient>
            <ClipPath id={`${uid}_chest_lid_clip`}>
              <Path d="M 5.5 22.2 C 5.5 7.5, 42.5 7.5, 42.5 22.2 Z" />
            </ClipPath>
          </Defs>

          <Ellipse cx="24" cy="43.5" rx="16.5" ry="2.6" fill="#0F172A" opacity="0.26" />

          <Path
            d="M 6.5 22.5 L 41.5 22.5 L 39.8 40.5 C 39.6 42.1 38.4 43 36.8 43 L 11.2 43 C 9.6 43 8.4 42.1 8.2 40.5 Z"
            fill={`url(#${uid}_wood_box)`}
          />
          <Path
            d="M 7.8 29.5 Q 24 31.8 40.2 29.5 M 8.4 36.2 Q 24 38.5 39.6 36.2"
            fill="none"
            stroke="#451A03"
            strokeWidth={strokes.thin}
            strokeLinecap="round"
          />
          <Path
            d="M 6.5 22.2 Q 24 24.2 41.5 22.2 L 41.5 25.4 Q 24 27.4 6.5 25.4 Z"
            fill={`url(#${uid}_seam_glow)`}
          />
          <Path
            d="M 11.0 23.0 L 15.6 23.0 L 15.6 43.0 L 11.2 43.0 C 10.6 43.0 10.1 42.7 9.8 42.2 Z"
            fill={`url(#${uid}_chest_gold)`}
            stroke={INK_OUTLINE}
            strokeWidth={strokes.mid}
            strokeLinejoin="round"
          />
          <Path
            d="M 32.4 23.0 L 37.0 23.0 L 38.2 42.2 C 37.9 42.7 37.4 43.0 36.8 43.0 L 32.4 43.0 Z"
            fill={`url(#${uid}_chest_gold)`}
            stroke={INK_OUTLINE}
            strokeWidth={strokes.mid}
            strokeLinejoin="round"
          />
          <Path
            d="M 6.5 22.5 L 41.5 22.5 L 39.8 40.5 C 39.6 42.1 38.4 43 36.8 43 L 11.2 43 C 9.6 43 8.4 42.1 8.2 40.5 Z"
            fill="none"
            stroke={INK_OUTLINE}
            strokeWidth={strokes.outer}
            strokeLinejoin="round"
          />

          <G clipPath={`url(#${uid}_chest_lid_clip)`}>
            <Path d="M 5.5 22.2 C 5.5 7.5, 42.5 7.5, 42.5 22.2 Z" fill={`url(#${uid}_wood_lid)`} />
            <Path
              d="M 7.8 16.5 Q 24 13.8 40.2 16.5"
              fill="none"
              stroke="#78350F"
              strokeWidth={strokes.thin}
              strokeLinecap="round"
            />
            <Path
              d="M 10.8 10.5 L 15.6 10.5 L 15.6 22.5 L 10.8 22.5 Z"
              fill={`url(#${uid}_chest_gold)`}
              stroke={INK_OUTLINE}
              strokeWidth={strokes.mid}
            />
            <Path
              d="M 32.4 10.5 L 37.2 10.5 L 37.2 22.5 L 32.4 22.5 Z"
              fill={`url(#${uid}_chest_gold)`}
              stroke={INK_OUTLINE}
              strokeWidth={strokes.mid}
            />
            <Path
              d="M 17.2 13.2 C 21.0 12.1 27.0 12.1 30.8 13.2"
              fill="none"
              stroke="#FEF9C3"
              strokeWidth={strokes.mid}
              strokeLinecap="round"
              opacity="0.92"
            />
          </G>

          <Path
            d="M 5.5 22.2 C 5.5 7.5, 42.5 7.5, 42.5 22.2 Z"
            fill="none"
            stroke={INK_OUTLINE}
            strokeWidth={strokes.outer}
            strokeLinejoin="round"
          />
          <Path
            d="M 5.0 20.2 Q 24 22.5 43.0 20.2 L 42.5 24.4 Q 24 26.7 5.5 24.4 Z"
            fill={`url(#${uid}_chest_gold)`}
            stroke={INK_OUTLINE}
            strokeWidth={strokes.mid}
            strokeLinejoin="round"
          />
          <Circle cx="13.3" cy="15.8" r="1.25" fill="#78350F" />
          <Circle cx="34.7" cy="15.8" r="1.25" fill="#78350F" />
          <Circle cx="13.2" cy="39.0" r="1.25" fill="#78350F" />
          <Circle cx="34.8" cy="39.0" r="1.25" fill="#78350F" />

          <Path
            d="M 18.5 19.2 L 29.5 19.2 L 29.5 27.6 C 29.5 30.8 24 33.4 24 33.4 C 24 33.4 18.5 30.8 18.5 27.6 Z"
            fill={`url(#${uid}_chest_gold)`}
            stroke={INK_OUTLINE}
            strokeWidth={strokes.mid}
            strokeLinejoin="round"
          />
          <Circle
            cx="24"
            cy="25.2"
            r="3.6"
            fill={`url(#${uid}_lock_glow)`}
            stroke="#92400E"
            strokeWidth={1.15}
          />
          <Circle cx="24" cy="24.5" r="1.35" fill={INK_OUTLINE} />
          <Polygon points="23.2,25.2 24.8,25.2 25.3,27.8 22.7,27.8" fill={INK_OUTLINE} />
          <Circle cx="21.0" cy="21.4" r="1.0" fill="#FFFFFF" opacity="0.94" />
        </Svg>
      )}
    </View>
  );
};
