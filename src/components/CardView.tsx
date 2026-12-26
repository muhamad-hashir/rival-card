// src/components/CardView.tsx - Visual Card Component for Rival Card with PNG Action Icons & Card Back
import React, { useCallback, useState } from 'react';
import {
  Image,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { ArcadePressable } from './ui/ArcadePressable';
import { COLOR_HEX } from '../types';
import type { Card } from '../types';
import { hapticsService } from '../services/hapticsService';
import { FONT_DISPLAY } from '../styles/typography';

const CARD_BACK_IMAGE = require('../../assets/store/card_backs/classic_back.png');

// Small copies: the originals in assets/icons are up to 2048 px, and took too long to appear on a card
const ACTION_ICONS: Record<string, any> = {
  skip: require('../../assets/icons/card/icon_skip.png'),
  draw2: require('../../assets/icons/card/icon_draw2.png'),
  wild: require('../../assets/icons/card/icon_wild_color_change.png'),
  wild_draw4: require('../../assets/icons/card/icon_wild_4.png'),
  mute: require('../../assets/icons/card/icon_mute.png'),
  rival_swap: require('../../assets/icons/card/icon_swap.png'),
  shield: require('../../assets/icons/card/icon_shield.png'),
  mirror: require('../../assets/icons/card/icon_mirror.png'),
};

/** Whether a card shows a picture. The others are drawn with text and shapes. */
export const hasCardPicture = (value: Card['value']): boolean => value in ACTION_ICONS;

export interface CardViewProps {
  card?: Card;
  isFaceDown?: boolean;
  isPlayable?: boolean;
  disabled?: boolean;
  isSelected?: boolean;
  size?: 'small' | 'medium' | 'large';
  onPress?: () => void;
  style?: ViewStyle;
  cardBackImage?: any;
  cardBackStyle?: {
    primaryColor?: string;
    borderColor?: string;
  };
  activeColor?: string;
  /** Called when the picture of the card is on the screen, or could not be loaded. */
  onPictureReady?: () => void;
}

export const CardView: React.FC<CardViewProps> = React.memo(({
  card,
  isFaceDown = false,
  isPlayable = true,
  disabled = false,
  isSelected = false,
  size = 'medium',
  onPress,
  style,
  cardBackImage,
  cardBackStyle,
  activeColor,
  onPictureReady,
}) => {
  const [imageError, setImageError] = useState(false);
  const dimensions = getCardDimensions(size);

  const handlePress = useCallback(() => {
    if (onPress) {
      void hapticsService.cardSelection();
      onPress();
    }
  }, [onPress]);

  // Face-down card: Render equipped card back PNG with clean rounded borders & fallback
  if (isFaceDown || !card) {
    const resolvedBackSource = cardBackImage || CARD_BACK_IMAGE;
    const faceDownStyles = [
      styles.cardBase,
      dimensions.container,
      { borderWidth: size === 'small' ? 1.5 : 2 },
      styles.faceDownCard,
      cardBackStyle?.primaryColor ? { backgroundColor: cardBackStyle.primaryColor } : null,
      cardBackStyle?.borderColor ? { borderColor: cardBackStyle.borderColor } : null,
      style,
    ];
    const backImage = (
      <Image
        source={resolvedBackSource}
        style={[
          styles.cardBackImage,
          { borderRadius: Math.max(0, dimensions.container.borderRadius - 1.5) },
          !cardBackImage && cardBackStyle?.primaryColor && cardBackStyle.primaryColor !== '#1E293B'
            ? { tintColor: cardBackStyle.primaryColor }
            : null,
        ]}
        resizeMode="cover"
      />
    );

    if (disabled || !onPress) {
      return <View style={faceDownStyles}>{backImage}</View>;
    }

    return (
      <ArcadePressable
        pressScale={0.95}
        pressOpacity={0.9}
        onPress={handlePress}
        style={faceDownStyles}
      >
        {backImage}
      </ArcadePressable>
    );
  }

  const isWild = card.color === 'wild';
  const isShield = card.value === 'shield';
  const isMirror = card.value === 'mirror';
  const activeHex =
    activeColor &&
    (COLOR_HEX[activeColor as keyof typeof COLOR_HEX] ||
      (activeColor.startsWith('#') ? activeColor : undefined));

  // If wild and an active color is chosen (e.g. on discard pile), tint card face and borders to active color
  const customCardBg = isShield ? '#0F2B46' : isMirror ? '#3B1D6E' : COLOR_HEX[card.color];
  const bgColor = isWild && activeHex ? activeHex : customCardBg;
  const customBorderColor =
    isWild && activeHex
      ? '#FFFFFF'
      : isShield
      ? '#FBBF24'
      : isMirror
      ? '#DDD6FE'
      : '#FFFFFF';
  const label = getCardDisplayLabel(card.value);
  const cornerLabel = getCornerDisplayLabel(card.value);
  const actionIcon = ACTION_ICONS[card.value];
  const useCornerActionImage = (isShield || isMirror) && Boolean(actionIcon) && !imageError;

  const renderCornerBadge = () => {
    if (card.value === 'reverse') {
      return (
        <View style={styles.cornerMotifShadow}>
          <ReverseArrowsMotif
            size={size === 'small' ? 'corner_small' : size === 'large' ? 'corner_large' : 'corner_medium'}
            color="#FFFFFF"
          />
        </View>
      );
    }
    if (useCornerActionImage) {
      return (
        <View style={styles.cornerMotifShadow}>
          <Image
            source={actionIcon}
            fadeDuration={0}
            style={dimensions.cornerIcon}
            resizeMode="contain"
            onError={() => setImageError(true)}
          />
        </View>
      );
    }
    if (card.value === 'mute' || card.value === 'rival_swap') {
      const glyph = card.value === 'mute' ? 'volume-off' : 'swap-horizontal';
      const iconSz = size === 'small' ? 8 : size === 'large' ? 13 : 11;
      return (
        <View style={styles.cornerMotifShadow}>
          <MaterialCommunityIcons name={glyph} size={iconSz} color="#FFFFFF" />
        </View>
      );
    }
    return (
      <Text style={[styles.cornerText, dimensions.cornerText]}>
        {cornerLabel}
      </Text>
    );
  };

  const faceUpStyles = [
    styles.cardBase,
    dimensions.container,
    {
      backgroundColor: bgColor,
      borderWidth: size === 'small' ? 1.5 : 2,
      borderColor: customBorderColor,
    },
    isPlayable && !disabled && styles.playableCard,
    (!isPlayable || disabled) && styles.unplayableCard,
    isSelected && styles.selectedCard,
    style,
  ];

  const faceUpInner = (
    <>
      {/* Subtle Cosmic / Arcane Corner Accent */}
      {isShield && !activeHex && <View style={styles.shieldCosmicHalo} pointerEvents="none" />}
      {isMirror && !activeHex && <View style={styles.mirrorArcaneHalo} pointerEvents="none" />}

      {/* Outer Inner Container */}
      <View
        style={[
          styles.cardInnerBorder,
          isWild && activeHex ? { borderColor: 'rgba(255, 255, 255, 0.75)' } : null,
        ]}
      >
        {/* Top-Left Corner Badge */}
        <View style={styles.topLeftCorner}>{renderCornerBadge()}</View>

        {/* Center Oval Visual */}
        <View
          style={[
            styles.centerOval,
            dimensions.centerOval,
            isShield && !activeHex ? styles.shieldCenterOval : null,
            isMirror && !activeHex ? styles.mirrorCenterOval : null,
            isWild && activeHex ? { borderWidth: 2.5, borderColor: activeHex } : null,
          ]}
        >
          {card.value === 'reverse' ? (
            <View style={styles.actionIconContainer}>
              <ReverseArrowsMotif size={size} color={bgColor} />
            </View>
          ) : actionIcon && !imageError ? (
            <View style={styles.actionIconContainer}>
              <Image
                source={actionIcon}
                fadeDuration={0}
                style={[
                  dimensions.actionIcon,
                  (isShield || isMirror) && dimensions.specialIcon,
                  styles.actionIconImage,
                ]}
                resizeMode="contain"
                onLoad={onPictureReady}
                onError={() => {
                  setImageError(true);
                  onPictureReady?.();
                }}
              />
            </View>
          ) : isWild ? (
            <View style={styles.wildCenterContainer}>
              <View style={styles.wildBadgeGrid}>
                <View style={[styles.wildDot, { backgroundColor: COLOR_HEX.red }]} />
                <View style={[styles.wildDot, { backgroundColor: COLOR_HEX.blue }]} />
                <View style={[styles.wildDot, { backgroundColor: COLOR_HEX.yellow }]} />
                <View style={[styles.wildDot, { backgroundColor: COLOR_HEX.green }]} />
              </View>
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                style={[styles.wildCenterText, dimensions.centerText]}
              >
                {label}
              </Text>
            </View>
          ) : (
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              style={[styles.centerValueText, dimensions.centerText, { color: bgColor }]}
            >
              {label}
            </Text>
          )}
        </View>

        {/* Bottom-Right Corner Badge */}
        <View style={styles.bottomRightCorner}>{renderCornerBadge()}</View>
      </View>
    </>
  );

  if (disabled || !onPress) {
    return <View style={faceUpStyles}>{faceUpInner}</View>;
  }

  return (
    <ArcadePressable
      pressScale={0.96}
      pressOpacity={0.9}
      onPress={handlePress}
      style={faceUpStyles}
    >
      {faceUpInner}
    </ArcadePressable>
  );
});

function getCardDimensions(size: 'small' | 'medium' | 'large') {
  switch (size) {
    case 'small':
      return {
        container: { width: 34, height: 50, borderRadius: 6 },
        centerOval: { width: 20, height: 30, borderRadius: 10 },
        centerText: { fontSize: 10 },
        cornerText: { fontSize: 6.5 },
        cornerIcon: { width: 9, height: 9 },
        actionIcon: { width: 13, height: 13 },
        specialIcon: { width: 17, height: 17 },
      };
    case 'large':
      return {
        container: { width: 78, height: 114, borderRadius: 10 },
        centerOval: { width: 56, height: 80, borderRadius: 28 },
        centerText: { fontSize: 22 },
        cornerText: { fontSize: 11 },
        cornerIcon: { width: 17, height: 17 },
        actionIcon: { width: 38, height: 38 },
        specialIcon: { width: 48, height: 48 },
      };
    case 'medium':
    default:
      return {
        container: { width: 62, height: 90, borderRadius: 9 },
        centerOval: { width: 44, height: 62, borderRadius: 22 },
        centerText: { fontSize: 17 },
        cornerText: { fontSize: 9.5 },
        cornerIcon: { width: 14, height: 14 },
        actionIcon: { width: 28, height: 28 },
        specialIcon: { width: 36, height: 36 },
      };
  }
}

function getCardDisplayLabel(value: string): string {
  switch (value) {
    case 'skip':
      return 'SKIP';
    case 'reverse':
      return 'REV';
    case 'draw2':
      return '+2';
    case 'wild':
      return 'WILD';
    case 'wild_draw4':
      return '+4';
    case 'mute':
      return 'MUTE';
    case 'rival_swap':
      return 'SWAP';
    case 'shield':
      return 'SHIELD';
    case 'mirror':
      return 'MIRROR';
    default:
      return value;
  }
}

function getCornerDisplayLabel(value: string): string {
  switch (value) {
    case 'skip':
      return '⊘';
    case 'reverse':
      return '↻';
    case 'draw2':
      return '+2';
    case 'wild':
      return ''; // Center color wheel already identifies the card
    case 'wild_draw4':
      return '+4';
    case 'mute':
      return 'MT';
    case 'rival_swap':
      return 'SW';
    case 'shield':
      return 'SH';
    case 'mirror':
      return 'MR';
    default:
      return value;
  }
}

type ReverseMotifSize = 'corner_small' | 'corner_medium' | 'corner_large' | 'small' | 'medium' | 'large';

const SingleCurvedArrow: React.FC<{
  width: number;
  arcH: number;
  stroke: number;
  arrowHead: number;
  color: string;
}> = ({ width, arcH, stroke, arrowHead, color }) => {
  const headWidth = arrowHead * 1.45;
  const stemWidth = Math.max(4, width - headWidth + 1.5);
  return (
    <View style={[styles.reverseArrowHalf, { width, height: arcH }]}>
      <View
        style={[
          styles.reverseArcStem,
          {
            width: stemWidth,
            height: arcH,
            borderColor: color,
            borderTopWidth: stroke,
            borderLeftWidth: stroke,
            borderTopLeftRadius: arcH * 0.9,
            borderBottomLeftRadius: stroke * 0.5,
          },
        ]}
      />
      <View
        style={[
          styles.reverseArrowHeadRight,
          {
            borderTopWidth: arrowHead,
            borderBottomWidth: arrowHead,
            borderLeftWidth: headWidth,
            borderLeftColor: color,
            top: stroke / 2 - arrowHead,
            right: 0,
          },
        ]}
      />
    </View>
  );
};

// Iconic curved circular looping vector arrows for Reverse cards with flush tangent arrowheads
const ReverseArrowsMotif: React.FC<{ size: ReverseMotifSize; color: string }> = ({
  size,
  color,
}) => {
  const metrics: Record<ReverseMotifSize, { boxW: number; boxH: number; stroke: number; arrowHead: number }> = {
    corner_small: { boxW: 8, boxH: 7.5, stroke: 1.2, arrowHead: 1.9 },
    corner_medium: { boxW: 11, boxH: 10, stroke: 1.6, arrowHead: 2.5 },
    corner_large: { boxW: 13, boxH: 12, stroke: 1.9, arrowHead: 2.9 },
    small: { boxW: 15, boxH: 14, stroke: 2, arrowHead: 3 },
    medium: { boxW: 26, boxH: 23, stroke: 2.8, arrowHead: 4.5 },
    large: { boxW: 34, boxH: 30, stroke: 3.5, arrowHead: 5.8 },
  };
  const { boxW, boxH, stroke, arrowHead } = metrics[size];
  const arcH = boxH * 0.54;

  return (
    <View style={[styles.reverseMotifBox, { width: boxW, height: boxH }]}>
      <View style={[styles.reverseArrowLayerTop, { width: boxW, height: arcH }]}>
        <SingleCurvedArrow width={boxW} arcH={arcH} stroke={stroke} arrowHead={arrowHead} color={color} />
      </View>
      <View style={[styles.reverseArrowLayerBottom, { width: boxW, height: arcH }]}>
        <SingleCurvedArrow width={boxW} arcH={arcH} stroke={stroke} arrowHead={arrowHead} color={color} />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  cardBase: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 5,
    elevation: 4,
    borderWidth: 2,
    borderColor: '#FFFFFF',
    overflow: 'hidden',
    justifyContent: 'center',
    alignItems: 'center',
    opacity: 1.0,
  },
  cardBackImage: {
    width: '100%',
    height: '100%',
  },
  playableCard: {
    borderColor: '#34D399',
    borderWidth: 2.5,
    shadowColor: '#10B981',
    shadowOpacity: 0.7,
    shadowRadius: 10,
    elevation: 8,
    opacity: 1.0,
    transform: [{ translateY: -6 }],
  },
  unplayableCard: {
    opacity: 0.72,
  },
  selectedCard: {
    borderColor: '#F59E0B',
    borderWidth: 2.5,
    shadowColor: '#F59E0B',
    shadowOpacity: 0.6,
    shadowRadius: 10,
    elevation: 8,
    opacity: 1.0,
  },
  cardInnerBorder: {
    width: '100%',
    height: '100%',
    padding: 3,
    justifyContent: 'center',
    alignItems: 'center',
    position: 'relative',
  },
  topLeftCorner: {
    position: 'absolute',
    top: 3,
    left: 4,
  },
  bottomRightCorner: {
    position: 'absolute',
    bottom: 3,
    right: 4,
    transform: [{ rotate: '180deg' }],
  },
  cornerText: {
    ...FONT_DISPLAY,
    color: '#FFFFFF',
    textShadowColor: 'rgba(0, 0, 0, 0.75)',
    textShadowOffset: { width: 0.5, height: 1 },
    textShadowRadius: 1.5,
    letterSpacing: -0.3,
    opacity: 1.0,
  },
  centerOval: {
    backgroundColor: '#FFFDF5',
    borderTopColor: 'rgba(255, 255, 255, 0.95)',
    borderTopWidth: 1.5,
    justifyContent: 'center',
    alignItems: 'center',
    transform: [{ rotate: '-18deg' }],
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.22,
    shadowRadius: 3.5,
    elevation: 3,
    opacity: 1.0,
  },
  actionIconContainer: {
    backgroundColor: 'transparent',
    justifyContent: 'center',
    alignItems: 'center',
    transform: [{ rotate: '18deg' }],
  },
  actionIconImage: {
    backgroundColor: 'transparent',
  },
  cornerMotifShadow: {
    paddingTop: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0.5, height: 1 },
    shadowOpacity: 0.6,
    shadowRadius: 1.5,
    elevation: 2,
  },
  reverseMotifBox: {
    position: 'relative',
  },
  reverseArrowLayerTop: {
    position: 'absolute',
    top: 0,
    left: 0,
  },
  reverseArrowLayerBottom: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    transform: [{ rotate: '180deg' }],
  },
  reverseArrowHalf: {
    position: 'relative',
    overflow: 'visible',
  },
  reverseArcStem: {
    position: 'absolute',
    top: 0,
    left: 0,
    borderRightWidth: 0,
    borderBottomWidth: 0,
  },
  reverseArrowHeadRight: {
    position: 'absolute',
    width: 0,
    height: 0,
    borderStyle: 'solid',
    borderTopColor: 'transparent',
    borderBottomColor: 'transparent',
    borderRightWidth: 0,
  },
  centerValueText: {
    ...FONT_DISPLAY,
    transform: [{ rotate: '18deg' }],
    textAlign: 'center',
    textShadowColor: 'rgba(0, 0, 0, 0.18)',
    textShadowOffset: { width: 0.5, height: 1 },
    textShadowRadius: 1,
    opacity: 1.0,
  },
  wildCenterContainer: {
    justifyContent: 'center',
    alignItems: 'center',
    transform: [{ rotate: '18deg' }],
  },
  wildBadgeGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    width: 16,
    height: 16,
    marginBottom: 2,
  },
  wildDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    margin: 0.5,
  },
  wildCenterText: {
    ...FONT_DISPLAY,
    color: '#1E293B',
    textAlign: 'center',
  },
  faceDownCard: {
    backgroundColor: '#0F172A',
    borderColor: '#334155',
  },
  shieldCosmicHalo: {
    position: 'absolute',
    top: -12,
    right: -12,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(20, 184, 166, 0.28)',
  },
  mirrorArcaneHalo: {
    position: 'absolute',
    bottom: -12,
    left: -12,
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: 'rgba(196, 181, 253, 0.25)',
  },
  shieldCenterOval: {
    backgroundColor: '#FEF9C3',
    borderWidth: 2,
    borderColor: '#F59E0B',
  },
  mirrorCenterOval: {
    backgroundColor: '#F5F3FF',
    borderWidth: 2,
    borderColor: '#A78BFA',
  },
});
