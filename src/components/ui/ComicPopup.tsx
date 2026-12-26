// src/components/ui/ComicPopup.tsx - Frame, header and buttons that all comic popups share
import React from 'react';
import type { ReactElement, ReactNode } from 'react';
import { ActivityIndicator, Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import type { ImageSourcePropType } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { FONT_DISPLAY } from '../../styles/typography';
import { COMIC_NAVY, ComicButton } from './ComicButton';

export const POPUP_BORDER = 3;
export const POPUP_BOTTOM_BORDER = 7;
export const POPUP_PADDING = 14;
export const POPUP_HEADER_HEIGHT = 54;

interface PopupHeaderProps {
  title: string;
  /** Picture that stands a little above the edge, at the left of the title. */
  art: ImageSourcePropType | ReactElement;
  isCompact?: boolean;
  onClose: () => void;
  testID?: string;
  /** Stands between the title and the close button. */
  children?: ReactNode;
}

export const PopupHeader: React.FC<PopupHeaderProps> = ({ title, art, isCompact, onClose, testID, children }) => (
  <View style={styles.header}>
    {React.isValidElement(art) ? (
      art
    ) : (
      <Image source={art as ImageSourcePropType} fadeDuration={0} style={styles.art} resizeMode="contain" />
    )}
    <Text
      style={[styles.title, isCompact && styles.titleCompact]}
      numberOfLines={1}
      adjustsFontSizeToFit
      minimumFontScale={0.7}
    >
      {title}
    </Text>
    {children}
    <TouchableOpacity
      onPress={onClose}
      style={styles.closeButton}
      hitSlop={8}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={`Close ${title}`}
      testID={testID}
    >
      <Ionicons name="close" size={19} color={COMIC_NAVY} />
    </TouchableOpacity>
  </View>
);

const TONES = {
  green: { face: '#22B45A', lip: '#15803D', text: '#FFFFFF' },
  blue: { face: '#2E86DE', lip: '#1B5FA8', text: '#FFFFFF' },
  red: { face: '#DC2626', lip: '#991B1B', text: '#FFFFFF' },
  white: { face: '#FFFFFF', lip: '#D9CDB6', text: COMIC_NAVY },
  off: { face: '#E9DFCB', lip: '#CBBFA6', text: '#4A5674' },
} as const;

interface PopupButtonProps {
  label: string;
  tone: 'green' | 'blue' | 'red' | 'white';
  width: number;
  height?: number;
  icon?: React.ComponentProps<typeof Ionicons>['name'];
  onPress: () => void;
  disabled?: boolean;
  /** Shows a spinner in place of the label. */
  isBusy?: boolean;
  inScrollView?: boolean;
  accessibilityLabel?: string;
  testID?: string;
}

export const PopupButton: React.FC<PopupButtonProps> = ({
  label,
  tone,
  height = 46,
  icon,
  disabled,
  isBusy,
  accessibilityLabel = label,
  ...button
}) => {
  const { face, lip, text } = TONES[disabled && !isBusy ? 'off' : tone];
  return (
    <ComicButton
      {...button}
      height={height}
      radius={15}
      faceColor={face}
      lipColor={lip}
      disabled={disabled || isBusy}
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: Boolean(disabled || isBusy), busy: Boolean(isBusy) }}
    >
      <View style={styles.buttonContent}>
        {isBusy ? (
          <ActivityIndicator size="small" color={text} />
        ) : (
          <>
            {icon && <Ionicons name={icon} size={18} color={text} />}
            <Text
              style={[styles.buttonText, { color: text }]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.7}
            >
              {label}
            </Text>
          </>
        )}
      </View>
    </ComicButton>
  );
};

export const popupStyles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(13, 22, 50, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {
    backgroundColor: '#FFF8ED',
    borderRadius: 26,
    borderWidth: POPUP_BORDER,
    borderBottomWidth: POPUP_BOTTOM_BORDER,
    borderColor: COMIC_NAVY,
  },
  /** White box for one thing inside a popup. */
  panel: {
    borderRadius: 16,
    borderWidth: 2,
    borderBottomWidth: 4,
    borderColor: '#E3D6BD',
    backgroundColor: '#FFFFFF',
  },
});

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    height: POPUP_HEADER_HEIGHT,
    paddingHorizontal: POPUP_PADDING,
    gap: 6,
  },
  art: {
    width: 48,
    height: 58,
    marginLeft: -8,
    marginTop: -20,
    transform: [{ rotate: '-7deg' }],
  },
  title: {
    ...FONT_DISPLAY,
    flex: 1,
    fontSize: 18.5,
    lineHeight: 23,
    color: COMIC_NAVY,
  },
  titleCompact: {
    fontSize: 14.5,
  },
  closeButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 2,
    borderColor: COMIC_NAVY,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonContent: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingHorizontal: 10,
  },
  buttonText: {
    ...FONT_DISPLAY,
    flexShrink: 1,
    fontSize: 16.5,
    lineHeight: 21,
  },
});
