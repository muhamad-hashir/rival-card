// src/components/SettingsModal.tsx - Settings in three tabs: sound, game and account
import React, { useState, useEffect, useRef } from 'react';
import { Animated, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AvatarIcon } from './AvatarIcon';
import { PAGE_PADDING, PagedModal, usePagedLayout } from './PagedModal';
import type { ModalPage } from './PagedModal';
import { COMIC_NAVY } from './ui/ComicButton';
import { PopupButton, popupStyles } from './ui/ComicPopup';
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
import { FONT_BODY, FONT_DISPLAY, FONT_LABEL } from '../styles/typography';
import { hapticsService } from '../services/hapticsService';
import { soundService } from '../services/soundService';
import { audioService } from '../services/audioService';
import { supabase } from '../services/supabase';
import { signOutNativeGoogle } from '../services/authService';
import { openStoreReviewPage } from '../services/reviewService';
import { copyText } from '../utils/copyText';
import { isSnowSeason } from '../utils/snowfall';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

const GEAR = require('../../assets/home/comic/icon-gear.png');
const PAGE_HEIGHT = 306;
/** In a match there is one more row, the rulebook. */
const PAGE_HEIGHT_IN_MATCH = 344;
const LANDSCAPE_PAGE_HEIGHT = 206;
const ROW_GAP = 8;
const QUESTION_BUTTON_WIDTH = 122;
/** How far the knob of a switch moves. */
const TOGGLE_TRAVEL = 24;

const AUDIO_PRESETS = [
  { key: 'muted', label: 'Muted', iconName: 'volume-mute' },
  { key: 'balanced', label: 'Effects', iconName: 'volume-medium' },
  { key: 'arcade', label: 'All on', iconName: 'musical-notes' },
] as const;

const tabIcon = (name: IconName) => {
  const renderTabIcon = (color: string) => <Ionicons name={name} size={15} color={color} />;
  return renderTabIcon;
};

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
  const layout = usePagedLayout({
    portraitPageHeight: onOpenRulebook ? PAGE_HEIGHT_IN_MATCH : PAGE_HEIGHT,
    landscapePageHeight: LANDSCAPE_PAGE_HEIGHT,
    hasFooter: false,
  });
  const { isLandscape, pageWidth } = layout;
  const showSnowfallToggle = isSnowSeason(new Date());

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
      void audioService.pauseBgm().catch(() => {});
      void settingsService.updateSettings({ sfxEnabled: false, bgmEnabled: false });
    } else if (preset === 'balanced') {
      soundService.setMuted(false);
      void soundService.playCardSnap();
      setSettings((prev) => ({ ...prev, sfxEnabled: true, bgmEnabled: false }));
      void audioService.pauseBgm().catch(() => {});
      void settingsService.updateSettings({ sfxEnabled: true, bgmEnabled: false });
    } else {
      soundService.setMuted(false);
      void soundService.playCardSnap();
      setSettings((prev) => ({ ...prev, sfxEnabled: true, bgmEnabled: true }));
      void settingsService.updateSettings({ sfxEnabled: true, bgmEnabled: true });
      void audioService.resumeBgm().catch(() => {});
    }
  };

  const handleCopyId = async () => {
    if (!displayAccountId) return;
    hapticsService.cardSelection();
    soundService.playCardSnap();
    const isCopied = await copyText(displayAccountId);
    showToast(isCopied ? 'Player ID copied!' : 'Copying did not work. Please try again.');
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

  const rowWidth = isLandscape ? (pageWidth - PAGE_PADDING * 2 - ROW_GAP) / 2 : pageWidth - PAGE_PADDING * 2;

  const renderToggle = (
    key: keyof UserSettings,
    row: { icon: IconName; color: string; title: string; text: string; testID: string }
  ) => (
    <SettingRow icon={row.icon} color={row.color} title={row.title} text={row.text} width={rowWidth}>
      <CartoonToggle
        value={settings[key]}
        onValueChange={() => handleToggle(key)}
        testID={row.testID}
        accessibilityLabel={row.title}
      />
    </SettingRow>
  );

  const soundPage = (
    <Page>
      <View style={[popupStyles.panel, styles.presets, { width: rowWidth }]}>
        <Text style={styles.rowTitle}>Sound mode</Text>
        <View style={styles.presetRow} accessibilityRole="radiogroup">
          {AUDIO_PRESETS.map((preset) => {
            const isActive = activePreset === preset.key;
            return (
              <TouchableOpacity
                key={preset.key}
                onPress={() => handleSelectPreset(preset.key)}
                style={[styles.preset, isActive && styles.presetActive]}
                activeOpacity={0.8}
                accessibilityRole="radio"
                aria-checked={isActive}
                accessibilityLabel={`Audio preset ${preset.label}`}
              >
                <Ionicons name={preset.iconName} size={15} color={isActive ? '#FFFFFF' : COMIC_NAVY} />
                <Text style={[styles.presetText, isActive && styles.presetTextActive]} numberOfLines={1}>
                  {preset.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>
      {renderToggle(
        'sfxEnabled',
        { icon: 'volume-high', color: '#2472C8', title: 'Sound effects', text: 'Card snaps and game sounds', testID: 'toggle-sfx' }
      )}
      {renderToggle(
        'bgmEnabled',
        { icon: 'musical-notes', color: '#8B46D6', title: 'Music', text: 'Music in the menu and in matches', testID: 'toggle-bgm' }
      )}
      {renderToggle(
        'hapticsEnabled',
        { icon: 'phone-portrait', color: '#D9480F', title: 'Vibration', text: 'Feel it when you play cards', testID: 'toggle-haptics' }
      )}
    </Page>
  );

  const gamePage = (
    <Page>
      {renderToggle(
        'fastBots',
        { icon: 'flash', color: '#B7791F', title: 'Fast bots', text: 'Bots think for a shorter time', testID: 'toggle-fast-bots' }
      )}
      {renderToggle(
        'autoPass',
        { icon: 'play-forward', color: '#1B9A4B', title: 'Auto-pass', text: 'Pass if you cannot play the card', testID: 'toggle-auto-pass' }
      )}
      {renderToggle(
        'throwablesEnabled',
        { icon: 'rocket', color: '#C92A3A', title: 'Throwables', text: 'See what other players throw', testID: 'toggle-throwables' }
      )}
      {/* Festive season only */}
      {showSnowfallToggle &&
        renderToggle(
          'snowfallEnabled',
          { icon: 'snow', color: '#2F8FCB', title: 'Snowfall', text: 'Snow in the menu and matches', testID: 'toggle-snowfall' }
        )}
      {onOpenRulebook && (
        <SettingRow
          icon="book"
          color="#C2410C"
          title="Rulebook"
          text="Card rules, match timer and ties"
          width={rowWidth}
          onPress={() => {
            hapticsService.cardSelection();
            soundService.playCardSnap();
            onOpenRulebook();
          }}
          accessibilityLabel="Open Rulebook"
        >
          <Ionicons name="chevron-forward" size={20} color={COMIC_NAVY} />
        </SettingRow>
      )}
    </Page>
  );

  const accountPage = (
    <Page>
      <View style={[styles.player, { width: rowWidth }]}>
        <AvatarIcon avatarId={profile?.avatarId} size={54} borderColor="#FFC629" borderWidth={2.5} />
        <View style={styles.rowTexts}>
          <Text style={styles.playerName} numberOfLines={1}>
            {profile?.nickname || 'Player'}
          </Text>
          <Text style={styles.playerText} numberOfLines={1}>
            {isConnected ? connectedEmail || 'Google account' : 'Guest'}
          </Text>
          {cloudStatusText && (
            <Text style={styles.playerStatus} testID="cloud-save-status">
              {cloudStatusText}
            </Text>
          )}
        </View>
      </View>
      <SettingRow
        icon="id-card"
        color="#2472C8"
        title="Player ID"
        text={displayAccountId || '—'}
        isTextShort
        width={rowWidth}
        onPress={handleCopyId}
        accessibilityLabel="Copy Player ID"
        testID="copy-id-chip"
      >
        <View style={styles.chip}>
          <Ionicons name="copy" size={13} color={COMIC_NAVY} />
          <Text style={styles.chipText}>Copy</Text>
        </View>
      </SettingRow>
      <SettingRow
        icon="star"
        color="#E08A00"
        title="Rate & Review"
        text="Do you like Rival Card? Tell us!"
        width={rowWidth}
        onPress={() => {
          hapticsService.cardSelection();
          soundService.playCardSnap();
          openStoreReviewPage().catch(() => {});
        }}
        accessibilityLabel="Rate and Review Rival Card"
        testID="rate-review-btn"
      >
        <Ionicons name="chevron-forward" size={20} color={COMIC_NAVY} />
      </SettingRow>
      <View style={[styles.accountButtons, { width: rowWidth }]}>
        {/* A guest has no login. Signing out would only erase the progress on this phone. */}
        {isConnected && (
          <TouchableOpacity
            onPress={() => setPendingConfirmation('sign_out')}
            style={[popupStyles.panel, styles.accountButton]}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityLabel="Sign Out"
            testID="sign-out-btn"
          >
            <Ionicons name="log-out" size={17} color={COMIC_NAVY} />
            <Text style={styles.accountButtonText}>Sign Out</Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity
          onPress={() => {
            setDeleteError(null);
            setPendingConfirmation('delete_account');
          }}
          style={[popupStyles.panel, styles.accountButton, styles.deleteButton]}
          activeOpacity={0.75}
          accessibilityRole="button"
          accessibilityLabel="Delete Account"
          testID="delete-account-btn"
        >
          <Ionicons name="trash" size={16} color="#B42323" />
          <Text style={[styles.accountButtonText, styles.deleteButtonText]}>Delete Account</Text>
        </TouchableOpacity>
      </View>
      <Text style={styles.version}>Rival Card • v{getAppVersion()}</Text>
    </Page>
  );

  const pages: ModalPage[] = [
    {
      key: 'sound',
      tab: 'SOUND',
      accessibilityLabel: 'Sound settings',
      color: '#2F7FE0',
      renderIcon: tabIcon('volume-high'),
      content: soundPage,
    },
    {
      key: 'game',
      tab: 'GAME',
      accessibilityLabel: 'Game settings',
      color: '#C2410C',
      renderIcon: tabIcon('game-controller'),
      content: gamePage,
    },
    {
      key: 'account',
      tab: 'ACCOUNT',
      accessibilityLabel: 'Account settings',
      color: '#8B46D6',
      renderIcon: tabIcon('person'),
      content: accountPage,
    },
  ];

  const isDeleting = pendingConfirmation === 'delete_account';
  const overlay = (
    <>
      {toastMessage && (
        <Animated.View style={[styles.toast, { opacity: toastFadeAnim }]} pointerEvents="none">
          <Text style={styles.toastText} accessibilityLiveRegion="polite">
            {toastMessage}
          </Text>
        </Animated.View>
      )}
      {pendingConfirmation && (
        <View style={styles.questionBackdrop} accessibilityViewIsModal>
          <View style={styles.question}>
            <Text style={styles.questionTitle}>{isDeleting ? 'Delete your account?' : 'Sign out?'}</Text>
            <Text style={styles.questionText}>
              {isDeleting
                ? 'This cannot be undone. Your level, stats, coins and gems will be lost. Avatars bought with real money can be restored from Google Play.'
                : 'Your progress is saved online first. After that you play as a new guest on this phone.'}
            </Text>
            {isDeleting && deleteError && (
              <Text style={styles.questionError} accessibilityRole="alert" testID="delete-account-error">
                {deleteError}
              </Text>
            )}
            <View style={styles.questionButtons}>
              <PopupButton
                label="Cancel"
                tone="white"
                width={QUESTION_BUTTON_WIDTH}
                onPress={() => setPendingConfirmation(null)}
                disabled={isProcessing}
              />
              <PopupButton
                label={isDeleting ? 'Delete' : 'Sign Out'}
                tone={isDeleting ? 'red' : 'green'}
                width={QUESTION_BUTTON_WIDTH}
                onPress={isDeleting ? handleDeleteAccountConfirm : handleSignOutConfirm}
                isBusy={isProcessing}
                accessibilityLabel={isDeleting ? 'Delete account permanently' : 'Sign Out'}
                testID="confirm-action-btn"
              />
            </View>
          </View>
        </View>
      )}
      <SignOutQuestion signOut={safeSignOut} />
    </>
  );

  return (
    <PagedModal
      visible={visible}
      onClose={onClose}
      layout={layout}
      title="SETTINGS"
      art={GEAR}
      pages={pages}
      footer={null}
      testIDPrefix="settings"
      overlay={overlay}
    />
  );
};

const Page: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <ScrollView contentContainerStyle={styles.page} showsVerticalScrollIndicator={false} nestedScrollEnabled>
    {children}
  </ScrollView>
);

interface SettingRowProps {
  icon: IconName;
  color: string;
  title: string;
  text: string;
  /** Cuts the text off after one line, for the long player ID. */
  isTextShort?: boolean;
  width: number;
  onPress?: () => void;
  accessibilityLabel?: string;
  testID?: string;
  /** Stands at the right: a switch, or an arrow. */
  children: React.ReactNode;
}

const SettingRow: React.FC<SettingRowProps> = ({
  icon,
  color,
  title,
  text,
  isTextShort,
  width,
  onPress,
  accessibilityLabel,
  testID,
  children,
}) => {
  const style = [popupStyles.panel, styles.row, { width }];
  const content = (
    <>
      <View style={[styles.rowIcon, { backgroundColor: color }]}>
        <Ionicons name={icon} size={19} color="#FFFFFF" />
      </View>
      <View style={styles.rowTexts}>
        <Text style={styles.rowTitle}>{title}</Text>
        <Text style={styles.rowText} numberOfLines={isTextShort ? 1 : 2}>
          {text}
        </Text>
      </View>
      {children}
    </>
  );
  if (!onPress) return <View style={style}>{content}</View>;
  return (
    <TouchableOpacity
      onPress={onPress}
      style={style}
      activeOpacity={0.75}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      testID={testID}
    >
      {content}
    </TouchableOpacity>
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
  const slideAnim = useRef(new Animated.Value(value ? TOGGLE_TRAVEL : 0)).current;

  useEffect(() => {
    Animated.spring(slideAnim, {
      toValue: value ? TOGGLE_TRAVEL : 0,
      speed: 30,
      bounciness: 4,
      useNativeDriver: true,
    }).start();
  }, [value]);

  return (
    <TouchableOpacity
      activeOpacity={0.85}
      hitSlop={8}
      onPress={() => onValueChange(!value)}
      accessibilityRole="switch"
      aria-checked={value}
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
      />
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  // In landscape two rows stand beside each other
  page: {
    flexGrow: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignContent: 'flex-start',
    gap: ROW_GAP,
    paddingHorizontal: PAGE_PADDING,
  },
  row: {
    minHeight: 62,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  rowIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: COMIC_NAVY,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowTexts: {
    flex: 1,
  },
  rowTitle: {
    ...FONT_DISPLAY,
    fontSize: 16,
    lineHeight: 20,
    color: COMIC_NAVY,
  },
  rowText: {
    ...FONT_BODY,
    fontSize: 12.5,
    lineHeight: 15.5,
    color: '#4A5674',
  },

  // Three sound modes in one row
  presets: {
    gap: 7,
    paddingHorizontal: 10,
    paddingTop: 8,
    paddingBottom: 10,
  },
  presetRow: {
    flexDirection: 'row',
    gap: 6,
  },
  preset: {
    flex: 1,
    height: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    borderRadius: 12,
    borderWidth: 2,
    borderBottomWidth: 3.5,
    borderColor: '#D9CDB6',
    backgroundColor: '#FFF8ED',
  },
  presetActive: {
    borderColor: COMIC_NAVY,
    backgroundColor: '#1B9A4B',
  },
  presetText: {
    ...FONT_DISPLAY,
    fontSize: 13,
    lineHeight: 17,
    color: COMIC_NAVY,
  },
  presetTextActive: {
    color: '#FFFFFF',
  },

  // Account
  player: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 18,
    borderWidth: 2.5,
    borderBottomWidth: 5,
    borderColor: COMIC_NAVY,
    backgroundColor: '#2D5288',
  },
  playerName: {
    ...FONT_DISPLAY,
    fontSize: 20,
    lineHeight: 25,
    color: '#FFFFFF',
  },
  playerText: {
    ...FONT_LABEL,
    fontSize: 13,
    lineHeight: 17,
    color: '#D5E3FA',
  },
  playerStatus: {
    ...FONT_LABEL,
    fontSize: 12.5,
    lineHeight: 16,
    color: '#FFD447',
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: COMIC_NAVY,
    backgroundColor: '#FFC629',
  },
  chipText: {
    ...FONT_DISPLAY,
    fontSize: 13,
    lineHeight: 16,
    color: COMIC_NAVY,
  },
  accountButtons: {
    flexDirection: 'row',
    gap: ROW_GAP,
  },
  accountButton: {
    flex: 1,
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  accountButtonText: {
    ...FONT_DISPLAY,
    fontSize: 14.5,
    lineHeight: 18,
    color: COMIC_NAVY,
  },
  deleteButton: {
    borderColor: '#F0B9B9',
    backgroundColor: '#FFF1F1',
  },
  deleteButtonText: {
    color: '#B42323',
  },
  version: {
    ...FONT_LABEL,
    width: '100%',
    fontSize: 12,
    lineHeight: 15,
    color: '#5B6785',
    textAlign: 'center',
  },

  // Short message at the bottom
  toast: {
    position: 'absolute',
    left: PAGE_PADDING,
    right: PAGE_PADDING,
    bottom: PAGE_PADDING,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: '#FFC629',
    backgroundColor: COMIC_NAVY,
  },
  toastText: {
    ...FONT_LABEL,
    fontSize: 13.5,
    lineHeight: 17,
    color: '#FFFFFF',
    textAlign: 'center',
  },

  // Question before signing out or deleting
  questionBackdrop: {
    ...StyleSheet.absoluteFill,
    borderTopLeftRadius: 23,
    borderTopRightRadius: 23,
    borderBottomLeftRadius: 18,
    borderBottomRightRadius: 18,
    backgroundColor: 'rgba(13, 22, 50, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 12,
  },
  question: {
    maxWidth: 320,
    alignItems: 'center',
    gap: 9,
    padding: 16,
    borderRadius: 24,
    borderWidth: 3,
    borderBottomWidth: 6,
    borderColor: COMIC_NAVY,
    backgroundColor: '#FFF8ED',
  },
  questionTitle: {
    ...FONT_DISPLAY,
    fontSize: 20,
    lineHeight: 25,
    color: COMIC_NAVY,
    textAlign: 'center',
  },
  questionText: {
    ...FONT_BODY,
    fontSize: 13.5,
    lineHeight: 18,
    color: '#3B4A6B',
    textAlign: 'center',
  },
  questionError: {
    ...FONT_BODY,
    fontSize: 13,
    lineHeight: 17,
    color: '#B91C1C',
    textAlign: 'center',
  },
  questionButtons: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 3,
  },

  // Switch
  toggleTrack: {
    width: 56,
    height: 32,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: COMIC_NAVY,
    justifyContent: 'center',
    paddingHorizontal: 2,
  },
  toggleTrackOn: {
    backgroundColor: '#22B45A',
  },
  toggleTrackOff: {
    backgroundColor: '#CBBFA6',
  },
  toggleThumb: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: COMIC_NAVY,
    backgroundColor: '#FFFFFF',
  },
});
