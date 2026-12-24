// src/components/TauntBar.tsx - Quick Taunt Emoji Bar & Game-Themed Broadcast Toast
import React, { useCallback, useEffect, useState } from 'react';
import {
  Animated,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { ArcadePressable } from './ui/ArcadePressable';
import { multiplayerService, TauntMessage } from '../services/supabase';
import { getAvatarConfig } from '../services/playerProfileService';
import { AvatarIcon } from './AvatarIcon';
import { hapticsService } from '../services/hapticsService';
import { soundService } from '../services/soundService';
import { FONT_DISPLAY, FONT_LABEL, FONT_LABEL_HEAVY } from '../styles/typography';
import { TAUNT_EMOJIS } from '../utils/botEmotes';
import { getTauntRowSize, MAX_VISIBLE_TAUNTS, type TauntRowSize } from '../utils/tauntStack';
import {
  formatShopEmoteTauntText,
  getUnlockedShopEmotes,
  shopService,
  ShopItem,
} from '../services/shopService';
import type { Player } from '../types';

export { TAUNT_EMOJIS };

export const TAUNT_TOAST_TOP_OFFSET = getTauntRowSize(1).top;

interface TauntToastBannerProps {
  activeTaunt: TauntMessage | null;
  inline?: boolean;
  stacked?: boolean;
  /** Size of this floor when several emotes are stacked. */
  row?: TauntRowSize;
  players?: readonly Pick<Player, 'id' | 'avatarId'>[];
}

/**
 * Dynamically sized active taunt popup banner matching the Rival Card game board HUD.
 * Displays the sender's avatar in the circular badge and the taunt emoji once beside their name.
 */
export const TauntToastBanner: React.FC<TauntToastBannerProps> = React.memo(({
  activeTaunt,
  inline = false,
  stacked = false,
  row,
  players,
}) => {
  const slim = row && row.height !== null ? row : null;
  const [slideAnim] = useState(() => new Animated.Value(-8));
  const [opacityAnim] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (!activeTaunt) return;

    slideAnim.setValue(-8);
    opacityAnim.setValue(0);

    Animated.parallel([
      Animated.spring(slideAnim, {
        toValue: 0,
        friction: 7,
        tension: 110,
        useNativeDriver: true,
      }),
      Animated.timing(opacityAnim, {
        toValue: 1,
        duration: 180,
        useNativeDriver: true,
      }),
    ]).start();

    const timer = setTimeout(() => {
      Animated.parallel([
        Animated.timing(slideAnim, {
          toValue: -8,
          duration: 220,
          useNativeDriver: true,
        }),
        Animated.timing(opacityAnim, {
          toValue: 0,
          duration: 220,
          useNativeDriver: true,
        }),
      ]).start();
    }, 2250);

    return () => clearTimeout(timer);
  }, [activeTaunt, opacityAnim, slideAnim]);

  if (!activeTaunt) return null;

  const matchedPlayer = players?.find((p) => p.id === activeTaunt.senderId);
  const resolvedEmoji =
    typeof activeTaunt.emoji === 'string' && activeTaunt.emoji.trim().length > 0
      ? activeTaunt.emoji.trim()
      : '💬';
  const resolvedSender =
    typeof activeTaunt.senderName === 'string' && activeTaunt.senderName.trim().length > 0
      ? activeTaunt.senderName.trim()
      : 'Player';

  const pill = (
    <Animated.View
      style={[
        styles.floatingToast,
        stacked && styles.floatingToastCompact,
        slim && [styles.floatingToastSlim, { height: slim.height }],
        {
          transform: [{ translateY: slideAnim }],
          opacity: opacityAnim,
        },
      ]}
    >
      <AvatarIcon
        avatarId={activeTaunt.senderAvatarId || matchedPlayer?.avatarId}
        size={slim ? slim.avatar : stacked ? 24 : 30}
      />
      <Text
        style={[styles.toastText, styles.toastSender, stacked && styles.toastSenderCompact, slim && { fontSize: slim.nameSize, lineHeight: slim.nameSize + 3 }]}
        numberOfLines={1}
        ellipsizeMode="tail"
        allowFontScaling={false}
      >
        {resolvedSender}
      </Text>
      <Text style={styles.toastSeparator} allowFontScaling={false}>
        •
      </Text>
      <Text
        style={[styles.toastEchoEmoji, stacked && styles.toastEchoEmojiCompact, slim && { fontSize: slim.emojiSize, lineHeight: slim.emojiSize + 4 }]}
        allowFontScaling={false}
      >
        {resolvedEmoji}
      </Text>
    </Animated.View>
  );

  if (stacked) {
    return pill;
  }

  return (
    <View
      style={inline ? styles.inlineToastAnchor : styles.boardToastOverlay}
      pointerEvents="none"
    >
      {pill}
    </View>
  );
});

interface TauntBarProps {
  activeTaunt?: TauntMessage | null;
  taunts?: readonly TauntMessage[];
  players?: readonly Pick<Player, 'id' | 'avatarId'>[];
  onSendTaunt?: (emoji: string) => void;
  disabled?: boolean;
  hideToast?: boolean;
}

export const TauntBar: React.FC<TauntBarProps> = React.memo(({
  activeTaunt = null,
  taunts,
  players,
  onSendTaunt,
  disabled = false,
  hideToast = false,
}) => {
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [isTrayOpen, setIsTrayOpen] = useState(false);
  const [trayScale] = useState(() => new Animated.Value(0.88));
  const [trayOpacity] = useState(() => new Animated.Value(0));
  const [unlockedShopEmotes, setUnlockedShopEmotes] = useState<ShopItem[]>([]);

  const isLandscape = screenWidth > screenHeight;
  const safeHorizPad = Math.max(insets.left + insets.right, 24);
  const safeVertPad = Math.max(insets.top + insets.bottom, 24);
  const drawerWidth = Math.round(
    Math.min(screenWidth - safeHorizPad - 16, isLandscape ? 430 : 320)
  );
  const drawerMaxHeight = Math.round(
    Math.max(210, Math.min(screenHeight - safeVertPad - 20, 360))
  );

  useEffect(() => {
    let mounted = true;
    shopService
      .getInventory()
      .then((inv) => {
        if (mounted) {
          setUnlockedShopEmotes(getUnlockedShopEmotes(inv.ownedItemIds));
        }
      })
      .catch(() => {});

    const unsubscribe = shopService.subscribe((inv) => {
      if (mounted) {
        setUnlockedShopEmotes(getUnlockedShopEmotes(inv.ownedItemIds));
      }
    });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (isTrayOpen) {
      Animated.parallel([
        Animated.spring(trayScale, {
          toValue: 1,
          friction: 7,
          tension: 95,
          useNativeDriver: true,
        }),
        Animated.timing(trayOpacity, {
          toValue: 1,
          duration: 180,
          useNativeDriver: true,
        }),
      ]).start();
    } else {
      Animated.parallel([
        Animated.timing(trayScale, {
          toValue: 0.88,
          duration: 120,
          useNativeDriver: true,
        }),
        Animated.timing(trayOpacity, {
          toValue: 0,
          duration: 120,
          useNativeDriver: true,
        }),
      ]).start();
    }
  }, [isTrayOpen, trayOpacity, trayScale]);

  const handleToggleTray = useCallback(() => {
    if (disabled) return;
    void hapticsService.cardSelection();
    void soundService.playCardSnap();
    setIsTrayOpen((prev) => !prev);
  }, [disabled]);

  const handlePressEmoji = useCallback(
    (emoji: string) => {
      if (disabled) return;
      void hapticsService.cardSnap();
      void soundService.playCardSnap();
      setIsTrayOpen(false);

      if (onSendTaunt) {
        onSendTaunt(emoji);
      } else {
        void multiplayerService.broadcastTaunt(emoji).catch(() => {});
      }
    },
    [disabled, onSendTaunt]
  );

  const visibleTaunts =
    taunts && taunts.length > 0
      ? taunts.slice(-MAX_VISIBLE_TAUNTS)
      : activeTaunt
      ? [activeTaunt]
      : [];
  const row = getTauntRowSize(visibleTaunts.length);

  return (
    <View style={styles.container}>
      {!hideToast && visibleTaunts.length > 0 && (
        <View style={[styles.inlineToastAnchor, { top: row.top, gap: row.gap }]} pointerEvents="none">
          {visibleTaunts.map((taunt) => (
            <TauntToastBanner
              key={taunt.id}
              activeTaunt={taunt}
              stacked
              row={row}
              players={players}
            />
          ))}
        </View>
      )}

      {/* Compact Game-Themed Toggle Button */}
      <ArcadePressable
        pressScale={0.94}
        style={[
          styles.toggleButton,
          isTrayOpen && styles.toggleButtonActive,
          disabled && styles.toggleButtonDisabled,
        ]}
        onPress={handleToggleTray}
        disabled={disabled}
      >
        <Text style={styles.toggleButtonIcon}>💬</Text>
        <Text style={styles.toggleButtonText}>Taunts</Text>
        <Text style={styles.toggleButtonChevron}>{isTrayOpen ? '▲' : '▼'}</Text>
      </ArcadePressable>

      {/* Game-Themed Popover Reaction Drawer */}
      <Modal
        transparent
        animationType="none"
        visible={isTrayOpen}
        onRequestClose={() => setIsTrayOpen(false)}
        statusBarTranslucent
        navigationBarTranslucent
      >
        <View style={styles.modalBackdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setIsTrayOpen(false)} />

          <Animated.View
            style={[
              styles.popoverDrawer,
              {
                width: drawerWidth,
                maxHeight: drawerMaxHeight,
                opacity: trayOpacity,
                transform: [{ scale: trayScale }],
              },
            ]}
          >
            <View style={styles.drawerHeader}>
              <View style={styles.drawerTitleRow}>
                <View style={styles.drawerBadgePill}>
                  <Text style={styles.drawerBadge}>⚡</Text>
                </View>
                <Text style={styles.drawerTitle}>QUICK TAUNTS</Text>
              </View>
              <TouchableOpacity
                onPress={() => setIsTrayOpen(false)}
                style={styles.drawerCloseBtn}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Text style={styles.drawerCloseText}>✕</Text>
              </TouchableOpacity>
            </View>

            <ScrollView
              style={styles.drawerScroll}
              contentContainerStyle={styles.drawerScrollContent}
              showsVerticalScrollIndicator={true}
              nestedScrollEnabled={true}
              bounces={false}
            >
              {unlockedShopEmotes.length > 0 && (
                <View style={styles.unlockedEmotesSection}>
                  <Text style={styles.unlockedEmotesLabel}>MY EMOTES</Text>
                  <View style={styles.unlockedEmotesWrap}>
                    {unlockedShopEmotes.map((emote) => (
                      <TouchableOpacity
                        key={emote.id}
                        style={[
                          styles.unlockedEmoteChip,
                          {
                            backgroundColor: emote.previewStyle.primaryColor,
                            borderColor: emote.previewStyle.borderColor || '#0F172A',
                          },
                        ]}
                        onPress={() => handlePressEmoji(formatShopEmoteTauntText(emote))}
                        activeOpacity={0.72}
                        testID={`taunt-shop-emote-${emote.id}`}
                      >
                        {Boolean(emote.previewStyle.emoji) && (
                          <Text style={styles.unlockedEmoteIcon}>
                            {emote.previewStyle.emoji}
                          </Text>
                        )}
                        <Text style={styles.unlockedEmoteText} numberOfLines={1}>
                          {emote.name}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              )}

              {unlockedShopEmotes.length > 0 && (
                <Text style={styles.sectionLabel}>REACTIONS</Text>
              )}

              <View style={styles.emojiGrid}>
                {TAUNT_EMOJIS.map((emoji) => (
                  <TouchableOpacity
                    key={emoji}
                    style={styles.emojiBtn}
                    onPress={() => handlePressEmoji(emoji)}
                    activeOpacity={0.65}
                  >
                    <Text style={styles.emojiText}>{emoji}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </ScrollView>
          </Animated.View>
        </View>
      </Modal>
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    position: 'relative',
    zIndex: 80,
    overflow: 'visible',
  },
  boardToastOverlay: {
    position: 'absolute',
    top: 48,
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 999,
  },
  inlineToastAnchor: {
    position: 'absolute',
    top: TAUNT_TOAST_TOP_OFFSET,
    right: 0,
    minWidth: 260,
    alignItems: 'flex-end',
    gap: 5,
    zIndex: 9999,
  },
  floatingToast: {
    alignSelf: 'center',
    maxWidth: '90%',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF6E9',
    paddingHorizontal: 14,
    paddingVertical: 7,
    gap: 6,
    borderRadius: 999,
    borderWidth: 2,
    borderColor: '#F59E0B',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.38,
    shadowRadius: 10,
    elevation: 10,
  },
  floatingToastCompact: {
    alignSelf: 'flex-end',
    maxWidth: 260,
    paddingHorizontal: 10,
    paddingVertical: 5,
    gap: 5,
  },
  floatingToastSlim: {
    paddingVertical: 0,
    borderWidth: 1.5,
  },
  toastEmojiBubble: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FDE68A',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 8,
    flexShrink: 0,
  },
  toastEmoji: {
    fontSize: 15,
  },
  toastText: {
    ...FONT_LABEL,
    fontSize: 13,
    lineHeight: 15.5,
    color: '#0F172A',
    flexShrink: 1,
  },
  toastSender: {
    ...FONT_LABEL_HEAVY,
    color: '#92400E',
    maxWidth: 180,
  },
  toastSenderCompact: {
    maxWidth: 135,
  },
  toastSeparator: {
    ...FONT_LABEL,
    color: '#64748B',
    flexShrink: 0,
  },
  toastEchoEmoji: {
    ...FONT_DISPLAY,
    color: '#0F172A',
    fontSize: 17,
    lineHeight: 23,
    minWidth: 22,
    paddingHorizontal: 2,
    textAlign: 'center',
    flexShrink: 0,
  },
  toastEchoEmojiCompact: {
    fontSize: 16,
    lineHeight: 22,
    minWidth: 22,
    paddingHorizontal: 2,
  },
  toggleButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.22)',
    gap: 5,
  },
  toggleButtonActive: {
    borderColor: '#FBBF24',
    backgroundColor: 'rgba(30, 41, 59, 0.95)',
  },
  toggleButtonDisabled: {
    opacity: 0.5,
  },
  toggleButtonIcon: {
    fontSize: 12,
  },
  toggleButtonText: {
    ...FONT_DISPLAY,
    fontSize: 11,
    lineHeight: 13.5,
    color: '#FFFFFF',
    letterSpacing: 0.4,
  },
  toggleButtonChevron: {
    fontSize: 8,
    color: '#FDE68A',
    marginLeft: 1,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.58)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  popoverDrawer: {
    backgroundColor: '#FEF6E9',
    borderRadius: 22,
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 12,
    borderWidth: 3,
    borderColor: '#E2D9C8',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.38,
    shadowRadius: 16,
    elevation: 12,
    overflow: 'hidden',
  },
  drawerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
    paddingBottom: 8,
    borderBottomWidth: 1.5,
    borderBottomColor: '#E2D9C8',
    flexShrink: 0,
  },
  drawerScroll: {
    flexShrink: 1,
  },
  drawerScrollContent: {
    paddingBottom: 6,
  },
  drawerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  drawerBadgePill: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FDE68A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  drawerBadge: {
    fontSize: 11,
  },
  drawerTitle: {
    ...FONT_DISPLAY,
    fontSize: 13,
    lineHeight: 15.5,
    color: '#0F172A',
    letterSpacing: 0.6,
  },
  drawerCloseBtn: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#FEE2E2',
    borderWidth: 1,
    borderColor: '#FECACA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  drawerCloseText: {
    ...FONT_DISPLAY,
    fontSize: 12,
    lineHeight: 14.5,
    color: '#DC2626',
  },
  unlockedEmotesSection: {
    marginBottom: 10,
    paddingBottom: 10,
    borderBottomWidth: 1.5,
    borderBottomColor: '#E2D9C8',
  },
  sectionLabel: {
    ...FONT_LABEL_HEAVY,
    fontSize: 9.5,
    lineHeight: 11.5,
    color: '#64748B',
    letterSpacing: 0.6,
    marginBottom: 6,
  },
  unlockedEmotesLabel: {
    ...FONT_LABEL_HEAVY,
    fontSize: 9.5,
    lineHeight: 11.5,
    color: '#64748B',
    letterSpacing: 0.6,
    marginBottom: 6,
  },
  unlockedEmotesWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  unlockedEmoteChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 12,
    borderWidth: 1.5,
    borderBottomWidth: 3,
  },
  unlockedEmoteIcon: {
    fontSize: 13,
  },
  unlockedEmoteText: {
    ...FONT_DISPLAY,
    fontSize: 11,
    lineHeight: 13.5,
    color: '#FFFFFF',
  },
  emojiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
  },
  emojiBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#FFFDF7',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1.5,
    borderBottomWidth: 3,
    borderColor: '#E2D9C8',
  },
  emojiText: {
    fontSize: 19,
  },
});
