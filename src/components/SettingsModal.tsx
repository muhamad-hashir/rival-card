// src/components/SettingsModal.tsx - Interactive Settings Modal with Audio/Gameplay Toggles & Account Management
import React, { useState, useEffect, useRef } from 'react';
import {
  Alert,
  Animated,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { PopInView } from './ui/PopInView';
import { StatIcon } from './ui/StatIcon';
import { SignOutQuestion, useCloudStatus, useSafeSignOut } from './SafeSignOut';
import {
  UserSettings,
  DEFAULT_SETTINGS,
  settingsService,
} from '../services/settingsService';
import {
  playerProfileService,
  CloudSaveState,
  PlayerProfile,
} from '../services/playerProfileService';
import { FONT_BODY, FONT_DISPLAY, FONT_LABEL, FONT_LABEL_HEAVY } from '../styles/typography';
import { hapticsService } from '../services/hapticsService';
import { soundService } from '../services/soundService';
import { audioService } from '../services/audioService';
import { supabase } from '../services/supabase';
import { signOutNativeGoogle } from '../services/authService';
import { openStoreReviewPage } from '../services/reviewService';
import { isSnowSeason } from '../utils/snowfall';

const CLOUD_STATUS_TEXT: Record<CloudSaveState, string | null> = {
  guest: null,
  saved: 'Saved online',
  saving: 'Saving online…',
  waiting: 'Not saved online yet. We keep trying.',
  sign_in_needed: 'Not saved online. Sign in again in your profile.',
};

function getAppVersion(): string {
  try {
    const Constants = require('expo-constants')?.default ?? require('expo-constants');
    const expoVersion = Constants?.expoConfig?.version;
    if (typeof expoVersion === 'string' && expoVersion.trim().length > 0) {
      return expoVersion.trim();
    }
  } catch {
    // Fallback if expo-constants is unavailable in test runner
  }
  return '1.3.0';
}

export interface SettingsModalProps {
  visible: boolean;
  onClose: () => void;
  onOpenRulebook?: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  visible,
  onClose,
  onOpenRulebook,
}) => {
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const [profile, setProfile] = useState<PlayerProfile | null>(null);
  const [sessionUser, setSessionUser] = useState<any | null>(null);
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const isLandscape = screenWidth > screenHeight;
  const showSnowfallToggle = isSnowSeason(new Date());
  const modalCardWidth = isLandscape ? Math.min(screenWidth - 36, 740) : 400;

  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [pendingConfirmation, setPendingConfirmation] = useState<'sign_out' | 'delete_account' | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const toastTimerRef = useRef<NodeJS.Timeout | null>(null);
  const toastFadeAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (visible) {
      settingsService.getSettings().then(setSettings);
      setPendingConfirmation(null);

      Promise.all([
        playerProfileService.getProfile(),
        supabase.auth.getSession().catch(() => ({ data: { session: null } })),
      ]).then(async ([loadedProfile, sessionRes]) => {
        const activeUser = sessionRes?.data?.session?.user ?? null;
        setSessionUser(activeUser);
        if (activeUser && (loadedProfile.isGuest || loadedProfile.id !== activeUser.id)) {
          try {
            const linked = await playerProfileService.migrateAndLinkGuestAccount(activeUser);
            setProfile(linked);
            return;
          } catch {
            // fallback to loaded profile below
          }
        }
        setProfile(loadedProfile);
      });
    }
  }, [visible]);

  const isConnected = Boolean(sessionUser) || (profile ? !profile.isGuest : false);
  const connectedEmail = sessionUser?.email || profile?.email;
  const displayAccountId = sessionUser?.id || profile?.id;

  useEffect(() => {
    const unsubSettings = settingsService.subscribe((s) => setSettings(s));
    const unsubProfile = playerProfileService.subscribe((p) => setProfile(p));
    return () => {
      unsubSettings();
      unsubProfile();
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const showToast = (message: string) => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    setToastMessage(message);
    toastFadeAnim.setValue(0);
    Animated.timing(toastFadeAnim, {
      toValue: 1,
      duration: 160,
      useNativeDriver: true,
    }).start();

    toastTimerRef.current = setTimeout(() => {
      Animated.timing(toastFadeAnim, {
        toValue: 0,
        duration: 180,
        useNativeDriver: true,
      }).start(() => setToastMessage(null));
    }, 2200);
  };

  const handleToggle = <K extends keyof UserSettings>(key: K) => {
    void hapticsService.cardSelection();
    if (key !== 'sfxEnabled' || settings.sfxEnabled) {
      void soundService.playCardSnap();
    }
    const nextVal = !settings[key];
    // Update UI state immediately so CartoonToggle animates with zero AsyncStorage wait
    setSettings((prev) => ({ ...prev, [key]: nextVal }));
    void settingsService.updateSetting(key, nextVal);

    if (key === 'bgmEnabled') {
      if (nextVal) {
        void audioService.resumeBgm().catch(() => {});
      } else {
        void audioService.pauseBgm().catch(() => {});
      }
    } else if (key === 'sfxEnabled') {
      soundService.setMuted(!nextVal);
    }
  };

  const activePreset =
    !settings.sfxEnabled && !settings.bgmEnabled
      ? 'muted'
      : settings.sfxEnabled && !settings.bgmEnabled
      ? 'balanced'
      : settings.sfxEnabled && settings.bgmEnabled
      ? 'arcade'
      : null;

  const handleSelectPreset = (preset: 'muted' | 'balanced' | 'arcade') => {
    void hapticsService.cardSelection();
    if (preset === 'muted') {
      soundService.setMuted(true);
      setSettings((prev) => ({ ...prev, sfxEnabled: false, bgmEnabled: false }));
      showToast('Audio preset: All Muted');
      void audioService.pauseBgm().catch(() => {});
      void settingsService.updateSettings({ sfxEnabled: false, bgmEnabled: false });
    } else if (preset === 'balanced') {
      soundService.setMuted(false);
      void soundService.playCardSnap();
      setSettings((prev) => ({ ...prev, sfxEnabled: true, bgmEnabled: false }));
      showToast('Audio preset: Balanced (SFX only)');
      void audioService.pauseBgm().catch(() => {});
      void settingsService.updateSettings({ sfxEnabled: true, bgmEnabled: false });
    } else {
      soundService.setMuted(false);
      void soundService.playCardSnap();
      setSettings((prev) => ({ ...prev, sfxEnabled: true, bgmEnabled: true }));
      showToast('Audio preset: Full Arcade (SFX + BGM)');
      void settingsService.updateSettings({ sfxEnabled: true, bgmEnabled: true });
      void audioService.resumeBgm().catch(() => {});
    }
  };

  const handleCopyId = () => {
    if (!displayAccountId) return;
    hapticsService.cardSelection();
    soundService.playCardSnap();

    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(displayAccountId);
      }
    } catch {
      // ignore
    }

    showToast('Player ID copied to clipboard!');
  };

  const { state: cloudState, areItemsWaiting } = useCloudStatus();
  const cloudStatusText =
    cloudState === 'saved' && areItemsWaiting
      ? 'Saved online, but not your newest items yet'
      : CLOUD_STATUS_TEXT[cloudState];
  const safeSignOut = useSafeSignOut((freshGuest) => {
    setSessionUser(null);
    setProfile(freshGuest);
    showToast('Signed out. You now play as a guest.');
    setTimeout(() => {
      onClose();
    }, 700);
  });

  const handleSignOutConfirm = () => {
    hapticsService.cardSnap();
    soundService.playCardSnap();
    setPendingConfirmation(null);
    void safeSignOut.start();
  };

  const handleDeleteAccountConfirm = async () => {
    if (isProcessing) return;
    setIsProcessing(true);
    setDeleteError(null);
    hapticsService.cardSnap();
    soundService.playCardSnap();

    try {
      // The server needs the login to delete the account, so signing out comes after it
      await playerProfileService.deleteAccount();
      const freshGuest = await signOutNativeGoogle();
      await settingsService.resetSettings();
      setSessionUser(null);
      setProfile(freshGuest);
      setPendingConfirmation(null);
      showToast('Account deleted. You now play as a guest.');
      setTimeout(() => {
        onClose();
      }, 700);
    } catch (err: any) {
      // Shown in the box, because the box covers the toast
      setDeleteError(err?.message || 'Error deleting account. Please try again.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleClose = () => {
    hapticsService.cardSelection();
    soundService.playCardSnap();
    onClose();
  };

  return (
    <Modal
      transparent
      animationType="fade"
      visible={visible}
      onRequestClose={handleClose}
      statusBarTranslucent
      navigationBarTranslucent
    >
      <View style={[styles.backdrop, isLandscape && { padding: 10 }]}>
        <PopInView
          style={[
            styles.modalCard,
            {
              maxWidth: modalCardWidth,
              maxHeight: isLandscape ? '95%' : '90%',
              padding: isLandscape ? 12 : 16,
            },
          ]}
        >
          {/* Header Row */}
          <View style={[styles.headerRow, isLandscape && { paddingBottom: 6 }]}>
            <View style={styles.headerLeft}>
              <Ionicons name="settings-sharp" size={20} color="#0F172A" />
              <Text style={styles.headerTitle}>SETTINGS</Text>
            </View>

            <TouchableOpacity
              onPress={handleClose}
              style={styles.closeBtn}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Close Settings"
            >
              <Ionicons name="close" size={16} color="#334155" />
            </TouchableOpacity>
          </View>

          {/* Toast Notification Banner */}
          {toastMessage && (
            <Animated.View style={[styles.toastBanner, { opacity: toastFadeAnim }]}>
              <Text style={styles.toastText}>{toastMessage}</Text>
            </Animated.View>
          )}

          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={[
              styles.scrollContent,
              isLandscape && styles.scrollContentLandscape,
            ]}
            bounces={false}
          >
            <View style={isLandscape ? styles.landscapeColumnsRow : styles.singleColumnStack}>
              <View style={isLandscape ? styles.landscapeLeftCol : undefined}>
                {/* Section 1: Audio & Haptics */}
                <View style={[styles.sectionCard, isLandscape && styles.sectionCardCompact]}>
                  <View style={[styles.sectionHeader, { flexDirection: 'row', alignItems: 'center', gap: 6 }, isLandscape && { marginBottom: 4 }]}>
                    <Ionicons name="volume-high" size={14} color="#92400E" />
                    <Text style={styles.sectionBadge}>AUDIO & HAPTICS</Text>
                  </View>

                  {/* Audio Preset Segmented Control */}
                  <View style={[styles.presetControlBox, isLandscape && { padding: 7, marginBottom: 6 }]}>
                    <Text style={[styles.presetControlLabel, isLandscape && { marginBottom: 4 }]}>AUDIO PROFILE</Text>
                    <View style={styles.segmentedContainer}>
                      {(
                        [
                          { key: 'muted', label: 'MUTED', iconName: 'volume-mute' },
                          { key: 'balanced', label: 'BALANCED', iconName: 'headset' },
                          { key: 'arcade', label: 'ARCADE', iconName: 'flash' },
                        ] as const
                      ).map((preset) => {
                        const isActive = activePreset === preset.key;
                        return (
                          <TouchableOpacity
                            key={preset.key}
                            onPress={() => handleSelectPreset(preset.key)}
                            style={[styles.segmentBtn, isLandscape && { paddingVertical: 5 }, isActive && styles.segmentBtnActive]}
                            activeOpacity={0.8}
                            accessibilityRole="button"
                            accessibilityLabel={`Audio preset ${preset.label}`}
                          >
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                              <Ionicons
                                name={preset.iconName}
                                size={12}
                                color={isActive ? '#FFFFFF' : '#64748B'}
                              />
                              <Text
                                style={[
                                  styles.segmentBtnText,
                                  isActive && styles.segmentBtnTextActive,
                                ]}
                              >
                                {preset.label}
                              </Text>
                            </View>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </View>

                  {/* Row 1: Sound Effects */}
                  <View style={[styles.settingRow, isLandscape && styles.settingRowCompact]}>
                    <View style={styles.settingTextCol}>
                      <Text style={styles.settingLabel}>Sound Effects (SFX)</Text>
                      {!isLandscape && (
                        <Text style={styles.settingSubtext}>Card snaps, draw audio & game chimes</Text>
                      )}
                    </View>
                    <CartoonToggle
                      value={settings.sfxEnabled}
                      onValueChange={() => handleToggle('sfxEnabled')}
                      testID="toggle-sfx"
                      accessibilityLabel="Sound Effects"
                    />
                  </View>

                  {/* Row 2: Background Music */}
                  <View style={[styles.settingRow, isLandscape && styles.settingRowCompact]}>
                    <View style={styles.settingTextCol}>
                      <Text style={styles.settingLabel}>Background Music (BGM)</Text>
                      {!isLandscape && (
                        <Text style={styles.settingSubtext}>Ambient soundtrack during matches</Text>
                      )}
                    </View>
                    <CartoonToggle
                      value={settings.bgmEnabled}
                      onValueChange={() => handleToggle('bgmEnabled')}
                      testID="toggle-bgm"
                      accessibilityLabel="Background Music"
                    />
                  </View>

                  {/* Row 3: Vibration / Haptics */}
                  <View style={[styles.settingRow, isLandscape && styles.settingRowCompact, styles.lastRow]}>
                    <View style={styles.settingTextCol}>
                      <Text style={styles.settingLabel}>Vibration / Haptics</Text>
                      {!isLandscape && (
                        <Text style={styles.settingSubtext}>Tactile feel when dragging and playing cards</Text>
                      )}
                    </View>
                    <CartoonToggle
                      value={settings.hapticsEnabled}
                      onValueChange={() => handleToggle('hapticsEnabled')}
                      testID="toggle-haptics"
                      accessibilityLabel="Vibration Haptics"
                    />
                  </View>
                </View>

                {/* Support & Feedback: Rate & Review */}
                <View style={[styles.sectionCard, isLandscape && styles.sectionCardCompact, isLandscape && { marginTop: 8 }]}>
                  <TouchableOpacity
                    onPress={() => {
                      hapticsService.cardSelection();
                      soundService.playCardSnap();
                      openStoreReviewPage().catch(() => {});
                    }}
                    style={[styles.settingRow, isLandscape && styles.settingRowCompact, styles.lastRow]}
                    activeOpacity={0.75}
                    accessibilityRole="button"
                    accessibilityLabel="Rate and Review Rival Card"
                    testID="rate-review-btn"
                  >
                    <View style={styles.settingTextCol}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <Ionicons name="star" size={14} color="#F59E0B" />
                        <Text style={styles.settingLabel}>Rate & Review</Text>
                      </View>
                      {!isLandscape && (
                        <Text style={styles.settingSubtext}>
                          Enjoying Rival Card? Rate us on Google Play
                        </Text>
                      )}
                    </View>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                      <Text style={styles.copyChipText}>Rate</Text>
                      <Ionicons name="arrow-forward" size={12} color="#475569" />
                    </View>
                  </TouchableOpacity>
                </View>
              </View>

              <View style={isLandscape ? styles.landscapeRightCol : styles.singleColumnStack}>
                {/* Section 2: Gameplay */}
                <View style={[styles.sectionCard, isLandscape && styles.sectionCardCompact]}>
                  <View style={[styles.sectionHeader, { flexDirection: 'row', alignItems: 'center', gap: 6 }, isLandscape && { marginBottom: 4 }]}>
                    <StatIcon name="energy" size={13} badgeSize={21} />
                    <Text style={styles.sectionBadge}>GAMEPLAY</Text>
                  </View>

                  {/* Row 4: Fast Bot Turns */}
                  <View style={[styles.settingRow, isLandscape && styles.settingRowCompact]}>
                    <View style={styles.settingTextCol}>
                      <Text style={styles.settingLabel}>Fast Bot Turns</Text>
                      {!isLandscape && (
                        <Text style={styles.settingSubtext}>Shorten bot thinking delays for rapid matches</Text>
                      )}
                    </View>
                    <CartoonToggle
                      value={settings.fastBots}
                      onValueChange={() => handleToggle('fastBots')}
                      testID="toggle-fast-bots"
                      accessibilityLabel="Fast Bot Turns"
                    />
                  </View>

                  {/* Row 5: Auto-Pass on Draw */}
                  <View style={[styles.settingRow, isLandscape && styles.settingRowCompact]}>
                    <View style={styles.settingTextCol}>
                      <Text style={styles.settingLabel}>Auto-Pass on Draw</Text>
                      {!isLandscape && (
                        <Text style={styles.settingSubtext}>Automatically pass if drawn card is unplayable</Text>
                      )}
                    </View>
                    <CartoonToggle
                      value={settings.autoPass}
                      onValueChange={() => handleToggle('autoPass')}
                      testID="toggle-auto-pass"
                      accessibilityLabel="Auto-Pass on Draw"
                    />
                  </View>

                  {/* Row 6: Items thrown by others */}
                  <View style={[styles.settingRow, isLandscape && styles.settingRowCompact, !showSnowfallToggle && !onOpenRulebook && styles.lastRow]}>
                    <View style={styles.settingTextCol}>
                      <Text style={styles.settingLabel}>Show Throwables</Text>
                      {!isLandscape && (
                        <Text style={styles.settingSubtext}>See what other players throw at the table</Text>
                      )}
                    </View>
                    <CartoonToggle
                      value={settings.throwablesEnabled}
                      onValueChange={() => handleToggle('throwablesEnabled')}
                      testID="toggle-throwables"
                      accessibilityLabel="Show Throwables"
                    />
                  </View>

                  {/* Row 7: Snowfall (festive season only) */}
                  {showSnowfallToggle && (
                    <View style={[styles.settingRow, isLandscape && styles.settingRowCompact, !onOpenRulebook && styles.lastRow]}>
                      <View style={styles.settingTextCol}>
                        <Text style={styles.settingLabel}>Snowfall</Text>
                        {!isLandscape && (
                          <Text style={styles.settingSubtext}>Festive snow on the home screen and table</Text>
                        )}
                      </View>
                      <CartoonToggle
                        value={settings.snowfallEnabled}
                        onValueChange={() => handleToggle('snowfallEnabled')}
                        testID="toggle-snowfall"
                        accessibilityLabel="Snowfall"
                      />
                    </View>
                  )}

                  {Boolean(onOpenRulebook) && (
                    <TouchableOpacity
                      onPress={() => {
                        hapticsService.cardSelection();
                        soundService.playCardSnap();
                        onOpenRulebook?.();
                      }}
                      style={[styles.settingRow, isLandscape && styles.settingRowCompact, styles.lastRow]}
                      activeOpacity={0.75}
                      accessibilityRole="button"
                      accessibilityLabel="Open Rulebook"
                    >
                      <View style={styles.settingTextCol}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <Ionicons name="book-outline" size={15} color="#0F172A" />
                          <Text style={styles.settingLabel}>Rival Rulebook</Text>
                        </View>
                        {!isLandscape && (
                          <Text style={styles.settingSubtext}>View card rules, 3-minute timer & tie-breakers</Text>
                        )}
                      </View>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
                        <Text style={styles.copyChipText}>Open</Text>
                        <Ionicons name="arrow-forward" size={12} color="#475569" />
                      </View>
                    </TouchableOpacity>
                  )}
                </View>

                {/* Section 3: Account & Session */}
                <View style={[styles.sectionCard, isLandscape && styles.sectionCardCompact]}>
                  <View style={[styles.sectionHeader, { flexDirection: 'row', alignItems: 'center', gap: 6 }, isLandscape && { marginBottom: 4 }]}>
                    <Ionicons name="person" size={14} color="#92400E" />
                    <Text style={styles.sectionBadge}>ACCOUNT & SESSION</Text>
                  </View>

                  {/* Player ID & Copy Chip */}
                  <View style={[styles.accountCard, isLandscape && { marginBottom: 6 }]}>
                    <View style={styles.accountInfoCol}>
                      <Text style={styles.accountName} numberOfLines={1}>
                        {profile?.nickname || 'Player'}
                        {isConnected ? (
                          <Text style={styles.connectedBadgeText}>
                            {' '}
                            • {connectedEmail || 'Cloud Account'}
                          </Text>
                        ) : (
                          <Text style={styles.guestBadgeText}> (Guest)</Text>
                        )}
                      </Text>
                      <Text style={styles.accountIdText} numberOfLines={1}>
                        ID: {displayAccountId || '—'}
                      </Text>
                      {cloudStatusText && (
                        <Text style={styles.accountIdText} testID="cloud-save-status">
                          {cloudStatusText}
                        </Text>
                      )}
                    </View>

                    <TouchableOpacity
                      onPress={handleCopyId}
                      style={styles.copyChip}
                      activeOpacity={0.7}
                      accessibilityRole="button"
                      accessibilityLabel="Copy Player ID"
                      testID="copy-id-chip"
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                        <Ionicons name="copy-outline" size={12} color="#475569" />
                        <Text style={styles.copyChipText}>Copy ID</Text>
                      </View>
                    </TouchableOpacity>
                  </View>

                  {/* Side-by-side Action Buttons Row */}
                  <View style={styles.accountActionRow}>
                    {/* A guest has no login. Signing out would only erase the progress on this phone. */}
                    {isConnected && (
                      <TouchableOpacity
                        onPress={() => setPendingConfirmation('sign_out')}
                        style={[styles.signOutBtn, { flex: 1 }]}
                        activeOpacity={0.8}
                        accessibilityRole="button"
                        accessibilityLabel="Sign Out"
                        testID="sign-out-btn"
                      >
                        <Text style={styles.signOutBtnText}>Sign Out</Text>
                      </TouchableOpacity>
                    )}

                    <TouchableOpacity
                      onPress={() => {
                        setDeleteError(null);
                        setPendingConfirmation('delete_account');
                      }}
                      style={[styles.deleteAccountBtn, { flex: 1 }]}
                      activeOpacity={0.8}
                      accessibilityRole="button"
                      accessibilityLabel="Delete Account"
                      testID="delete-account-btn"
                    >
                      <Text style={styles.deleteAccountBtnText}>Delete Account</Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {/* App Version Footer */}
                <Text style={[styles.versionFooterText, isLandscape && { marginTop: 0, marginBottom: 0 }]}>
                  Rival Card • v{getAppVersion()}
                </Text>
              </View>
            </View>
          </ScrollView>

          {/* In-Modal Confirmation Overlay */}
          {pendingConfirmation && (
            <View style={styles.confirmationOverlay}>
              <View style={styles.confirmationCard}>
                <Text style={styles.confirmationTitle}>
                  {pendingConfirmation === 'sign_out' ? 'SIGN OUT' : 'DELETE ACCOUNT'}
                </Text>
                <Text style={styles.confirmationBody}>
                  {pendingConfirmation === 'sign_out'
                    ? 'Sign out on this phone? Your progress is saved online first. After that you play as a new guest.'
                    : 'Delete your account? This cannot be undone. Your level, stats, coins and gems will be lost. Avatars bought with real money can be restored from Google Play.'}
                </Text>
                {pendingConfirmation === 'delete_account' && deleteError && (
                  <Text style={styles.confirmationError} accessibilityRole="alert" testID="delete-account-error">
                    {deleteError}
                  </Text>
                )}

                <View style={styles.confirmationBtnRow}>
                  <TouchableOpacity
                    onPress={() => setPendingConfirmation(null)}
                    disabled={isProcessing}
                    style={styles.confirmCancelBtn}
                    activeOpacity={0.7}
                  >
                    <Text style={styles.confirmCancelText}>Cancel</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={
                      pendingConfirmation === 'sign_out'
                        ? handleSignOutConfirm
                        : handleDeleteAccountConfirm
                    }
                    disabled={isProcessing}
                    style={[
                      styles.confirmActionBtn,
                      pendingConfirmation === 'delete_account'
                        ? styles.confirmActionBtnDanger
                        : styles.confirmActionBtnPrimary,
                    ]}
                    activeOpacity={0.8}
                    testID="confirm-action-btn"
                  >
                    <Text style={styles.confirmActionText}>
                      {pendingConfirmation === 'sign_out'
                        ? 'Sign Out'
                        : isProcessing
                        ? 'Deleting…'
                        : 'Delete Permanently'}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          )}
          <SignOutQuestion signOut={safeSignOut} />
        </PopInView>
      </View>
    </Modal>
  );
};

// Styled Cartoon Toggle Switch Component
interface CartoonToggleProps {
  value: boolean;
  onValueChange: (val: boolean) => void;
  testID?: string;
  accessibilityLabel: string;
}

const CartoonToggle: React.FC<CartoonToggleProps> = ({
  value,
  onValueChange,
  testID,
  accessibilityLabel,
}) => {
  const slideAnim = useRef(new Animated.Value(value ? 23 : 0)).current;

  useEffect(() => {
    Animated.spring(slideAnim, {
      toValue: value ? 23 : 0,
      speed: 30,
      bounciness: 4,
      useNativeDriver: true,
    }).start();
  }, [value]);

  return (
    <TouchableOpacity
      activeOpacity={0.85}
      onPress={() => onValueChange(!value)}
      accessibilityRole="switch"
      accessibilityState={{ checked: value }}
      accessibilityLabel={accessibilityLabel}
      testID={testID}
      style={[
        styles.toggleTrack,
        value ? styles.toggleTrackOn : styles.toggleTrackOff,
      ]}
    >
      <Animated.View
        style={[
          styles.toggleThumb,
          { transform: [{ translateX: slideAnim }] },
        ]}
      >
        <View style={styles.toggleThumbGlint} />
      </Animated.View>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.78)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  modalCard: {
    width: '100%',
    maxWidth: 400,
    maxHeight: '90%',
    backgroundColor: '#FEF6E9', // Warm cream surface matching design system
    borderRadius: 24,
    borderWidth: 3,
    borderColor: '#E2D9C8',
    padding: 18,
    shadowColor: '#1E293B',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.28,
    shadowRadius: 20,
    elevation: 8,
    overflow: 'hidden',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 10,
    borderBottomWidth: 2,
    borderBottomColor: '#E2D9C8',
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerIcon: {
    fontSize: 18,
  },
  headerTitle: {
    ...FONT_DISPLAY,
    fontSize: 16,
    lineHeight: 19.5,
    color: '#0F172A',
    letterSpacing: 0.8,
  },
  closeBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#E2D9C8',
    justifyContent: 'center',
    alignItems: 'center',
  },
  closeBtnText: {
    fontSize: 13,
    color: '#475569',
    fontWeight: '900',
  },
  toastBanner: {
    backgroundColor: '#0F172A',
    borderRadius: 12,
    paddingVertical: 6,
    paddingHorizontal: 12,
    marginTop: 8,
    alignItems: 'center',
  },
  toastText: {
    ...FONT_LABEL,
    fontSize: 12,
    lineHeight: 14.5,
    color: '#FACC15',
  },
  scrollContent: {
    paddingVertical: 8,
    gap: 10,
  },
  scrollContentLandscape: {
    paddingTop: 6,
    paddingBottom: 2,
    gap: 8,
  },
  singleColumnStack: {
    gap: 10,
  },
  landscapeColumnsRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  landscapeLeftCol: {
    flex: 1,
  },
  landscapeRightCol: {
    flex: 1,
    gap: 8,
  },
  sectionCard: {
    backgroundColor: '#FFFDF7',
    borderRadius: 18,
    borderWidth: 2,
    borderColor: '#E2D9C8',
    padding: 12,
    shadowColor: '#1E293B',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    elevation: 2,
  },
  sectionCardCompact: {
    borderRadius: 14,
    padding: 9,
  },
  sectionHeader: {
    marginBottom: 8,
  },
  sectionBadge: {
    ...FONT_DISPLAY,
    fontSize: 11,
    lineHeight: 13.5,
    color: '#92400E',
    letterSpacing: 0.5,
  },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(226, 217, 200, 0.5)',
  },
  settingRowCompact: {
    paddingVertical: 4.5,
  },
  lastRow: {
    borderBottomWidth: 0,
    paddingBottom: 2,
  },
  settingTextCol: {
    flex: 1,
    marginRight: 12,
  },
  settingLabel: {
    ...FONT_LABEL,
    fontSize: 13,
    lineHeight: 15.5,
    color: '#0F172A',
    marginBottom: 2,
  },
  settingSubtext: {
    ...FONT_BODY,
    fontSize: 10.5,
    color: '#64748B',
    lineHeight: 15,
  },
  presetControlBox: {
    backgroundColor: '#F8FAFC',
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: '#E2D9C8',
    padding: 10,
    marginBottom: 10,
  },
  presetControlLabel: {
    ...FONT_LABEL_HEAVY,
    fontSize: 10,
    lineHeight: 12,
    color: '#64748B',
    letterSpacing: 0.8,
    marginBottom: 6,
  },
  segmentedContainer: {
    flexDirection: 'row',
    backgroundColor: '#E2E8F0',
    borderRadius: 12,
    padding: 3,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentBtnActive: {
    backgroundColor: '#10B981',
    borderBottomWidth: 2.5,
    borderBottomColor: '#059669',
    shadowColor: '#10B981',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 3,
    elevation: 2,
  },
  segmentBtnText: {
    ...FONT_LABEL,
    fontSize: 10.5,
    lineHeight: 12.5,
    color: '#64748B',
    letterSpacing: 0.3,
  },
  segmentBtnTextActive: {
    ...FONT_LABEL_HEAVY,
    color: '#FFFFFF',
  },
  toggleTrack: {
    width: 52,
    height: 30,
    borderRadius: 15,
    borderWidth: 2,
    justifyContent: 'center',
    paddingHorizontal: 2.5,
  },
  toggleTrackOn: {
    backgroundColor: '#10B981',
    borderColor: '#059669',
  },
  toggleTrackOff: {
    backgroundColor: '#334155',
    borderColor: '#1E293B',
  },
  toggleThumb: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1.5,
    borderTopColor: 'rgba(255, 255, 255, 0.95)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 2.5,
    elevation: 4,
    position: 'relative',
    overflow: 'hidden',
  },
  toggleThumbGlint: {
    position: 'absolute',
    top: 2,
    left: 3,
    width: 6,
    height: 3,
    borderRadius: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.8)',
  },
  accountCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FEF6E9',
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: '#E2D9C8',
    padding: 10,
    marginBottom: 10,
  },
  accountInfoCol: {
    flex: 1,
    marginRight: 8,
  },
  accountName: {
    ...FONT_LABEL_HEAVY,
    fontSize: 13,
    lineHeight: 15.5,
    color: '#0F172A',
  },
  guestBadgeText: {
    ...FONT_BODY,
    fontSize: 10,
    lineHeight: 12,
    color: '#64748B',
  },
  connectedBadgeText: {
    ...FONT_LABEL,
    fontSize: 10.5,
    lineHeight: 12.5,
    color: '#059669',
  },
  accountIdText: {
    ...FONT_BODY,
    fontSize: 10,
    lineHeight: 12,
    color: '#475569',
    marginTop: 2,
  },
  copyChip: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  copyChipText: {
    ...FONT_LABEL,
    fontSize: 11,
    lineHeight: 13.5,
    color: '#475569',
  },
  accountActionRow: {
    flexDirection: 'row',
    gap: 8,
  },
  signOutBtn: {
    backgroundColor: '#E0F2FE',
    borderWidth: 2,
    borderColor: '#BAE6FD',
    borderRadius: 999,
    paddingVertical: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  signOutBtnText: {
    ...FONT_DISPLAY,
    fontSize: 12,
    lineHeight: 14.5,
    color: '#0369A1',
    letterSpacing: 0.3,
  },
  deleteAccountBtn: {
    backgroundColor: '#FEE2E2',
    borderWidth: 2,
    borderColor: '#FCA5A5',
    borderRadius: 999,
    paddingVertical: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteAccountBtnText: {
    ...FONT_DISPLAY,
    fontSize: 12,
    lineHeight: 14.5,
    color: '#DC2626',
    letterSpacing: 0.3,
  },
  confirmationOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
    borderRadius: 24,
  },
  confirmationCard: {
    width: '100%',
    backgroundColor: '#FEF6E9',
    borderRadius: 20,
    borderWidth: 3,
    borderColor: '#E2D9C8',
    padding: 16,
    alignItems: 'center',
    shadowColor: '#1E293B',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.3,
    shadowRadius: 10,
    elevation: 8,
  },
  confirmationTitle: {
    ...FONT_DISPLAY,
    fontSize: 15,
    lineHeight: 18,
    color: '#0F172A',
    marginBottom: 6,
    letterSpacing: 0.5,
  },
  confirmationBody: {
    ...FONT_BODY,
    fontSize: 12,
    color: '#475569',
    textAlign: 'center',
    lineHeight: 17,
    marginBottom: 14,
  },
  confirmationError: {
    ...FONT_LABEL,
    fontSize: 12,
    color: '#B91C1C',
    textAlign: 'center',
    lineHeight: 17,
    marginBottom: 14,
  },
  confirmationBtnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    width: '100%',
  },
  confirmCancelBtn: {
    flex: 1,
    backgroundColor: '#F1F5F9',
    borderWidth: 2,
    borderColor: '#CBD5E1',
    borderRadius: 999,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmCancelText: {
    ...FONT_DISPLAY,
    fontSize: 12,
    lineHeight: 14.5,
    color: '#475569',
  },
  confirmActionBtn: {
    flex: 1.2,
    borderBottomWidth: 3,
    borderRadius: 999,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmActionBtnPrimary: {
    backgroundColor: '#0284C7',
    borderColor: '#0369A1',
  },
  confirmActionBtnDanger: {
    backgroundColor: '#DC2626',
    borderColor: '#B91C1C',
  },
  confirmActionText: {
    ...FONT_DISPLAY,
    fontSize: 12,
    lineHeight: 14.5,
    color: '#FFFFFF',
    letterSpacing: 0.3,
  },
  versionFooterText: {
    ...FONT_LABEL,
    fontSize: 11,
    lineHeight: 13.5,
    color: '#64748B',
    textAlign: 'center',
    marginTop: 10,
    marginBottom: 4,
  },
});
