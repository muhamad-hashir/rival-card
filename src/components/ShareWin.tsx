// src/components/ShareWin.tsx - Lets the winner look at the win picture and share it
import React, { useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { FONT_BODY, FONT_DISPLAY } from '../styles/typography';
import { hapticsService } from '../services/hapticsService';
import { soundService } from '../services/soundService';
import { sharePicture } from '../utils/pictureFile';
import type { WinPictureContent } from '../utils/winPicture';
import { ArcadePressable } from './ui/ArcadePressable';
import { WIN_PICTURE_SIZE, WinPicture } from './WinPicture';

function tapFeedback() {
  hapticsService.cardSnap();
  soundService.playCardSnap();
}

export const ShareWinButton: React.FC<{ label: string; onPress: () => void }> = ({ label, onPress }) => (
  <ArcadePressable
    onPress={() => {
      tapFeedback();
      onPress();
    }}
    style={[styles.button, styles.openButton]}
    accessibilityRole="button"
    accessibilityLabel={label}
    testID="share-win-btn"
  >
    <Ionicons name="share-social" size={16} color="#FFFFFF" />
    <Text style={styles.openButtonText}>{label}</Text>
  </ArcadePressable>
);

/** Lies over the window of the finished match, inside the same modal. */
export const ShareWinOverlay: React.FC<{ content: WinPictureContent; onClose: () => void }> = ({ content, onClose }) => {
  const { width, height } = useWindowDimensions();
  const isLandscape = width > height;
  const pictureRef = useRef<React.ComponentRef<typeof View>>(null);
  const [isReady, setIsReady] = useState(false);
  const [isSharing, setIsSharing] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);

  const scale = isLandscape
    ? Math.min((height - 32) / WIN_PICTURE_SIZE.height, (width * 0.45) / WIN_PICTURE_SIZE.width)
    : Math.min((height * 0.6) / WIN_PICTURE_SIZE.height, (width - 48) / WIN_PICTURE_SIZE.width);

  const share = async () => {
    if (isSharing || !isReady || !pictureRef.current) return;
    tapFeedback();
    setIsSharing(true);
    setHasFailed(false);
    const isShared = await sharePicture(pictureRef.current);
    setIsSharing(false);
    setHasFailed(!isShared);
  };

  const isDisabled = !isReady || isSharing;
  return (
    <View style={[styles.overlay, isLandscape && styles.overlayLandscape]} testID="share-win-overlay">
      <View
        style={[styles.preview, { width: WIN_PICTURE_SIZE.width * scale, height: WIN_PICTURE_SIZE.height * scale }]}
      >
        <View style={[WIN_PICTURE_SIZE, styles.scaled, { transform: [{ scale }] }]} testID="win-picture">
          <WinPicture ref={pictureRef} content={content} onReady={() => setIsReady(true)} />
        </View>
      </View>

      <View style={styles.side}>
        <Text style={styles.title}>Show off your win!</Text>
        <Text style={styles.text}>Send it on WhatsApp or post it on Instagram.</Text>
        <ArcadePressable
          onPress={share}
          disabled={isDisabled}
          style={[styles.button, styles.shareButton, isDisabled && styles.disabled]}
          accessibilityRole="button"
          accessibilityLabel="Share picture"
          testID="share-win-share-btn"
        >
          {isSharing ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <Ionicons name="share-social" size={20} color="#FFFFFF" />
          )}
          <Text style={styles.buttonText}>Share</Text>
        </ArcadePressable>
        <ArcadePressable
          onPress={onClose}
          style={styles.closeButton}
          accessibilityRole="button"
          accessibilityLabel="Close"
          testID="share-win-close-btn"
        >
          <Text style={styles.closeText}>Close</Text>
        </ArcadePressable>
        <Text style={styles.message} accessibilityLiveRegion="polite">
          {hasFailed ? 'That did not work. Please try again.' : ' '}
        </Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(15, 17, 66, 0.96)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
    zIndex: 10,
    elevation: 20,
  },
  overlayLandscape: { flexDirection: 'row', gap: 32 },
  preview: { borderRadius: 12, overflow: 'hidden' },
  scaled: { transformOrigin: 'top left' },
  side: { width: 250, alignItems: 'center' },
  title: { ...FONT_DISPLAY, fontSize: 24, lineHeight: 29, color: '#FFD23F', textAlign: 'center' },
  text: { ...FONT_BODY, fontSize: 13, lineHeight: 17, color: '#E2E8F0', textAlign: 'center', marginTop: 4, marginBottom: 14 },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    width: '100%',
    borderRadius: 14,
    borderWidth: 2,
    borderBottomWidth: 4,
    paddingVertical: 11,
    marginBottom: 10,
  },
  shareButton: { backgroundColor: '#22C55E', borderColor: '#15803D' },
  disabled: { opacity: 0.6 },
  buttonText: { ...FONT_DISPLAY, fontSize: 18, lineHeight: 22, color: '#FFFFFF' },
  openButton: { backgroundColor: '#F59E0B', borderColor: '#B45309', paddingVertical: 7, marginTop: 4, marginBottom: 4 },
  openButtonText: { ...FONT_DISPLAY, fontSize: 14, lineHeight: 17, color: '#FFFFFF' },
  closeButton: { paddingVertical: 10, paddingHorizontal: 32 },
  closeText: { ...FONT_DISPLAY, fontSize: 16, lineHeight: 20, color: '#CBD5E1' },
  message: { ...FONT_BODY, fontSize: 13, lineHeight: 17, color: '#FFFFFF', textAlign: 'center' },
});
