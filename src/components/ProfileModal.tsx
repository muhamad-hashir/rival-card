// src/components/ProfileModal.tsx - Player profile in three tabs: account, avatars and career statistics
import React, { useState, useEffect } from 'react';
import { ActivityIndicator, Image, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { applyImmersiveNavigationBar, scheduleImmersiveNavigationBar } from '../utils/immersiveMode';
import { normalizeAnyAvatarKey, normalizePlayerStats, playerProfileService } from '../services/playerProfileService';
import type { AnyAvatarKey, AvatarOption, PlayerProfile } from '../services/playerProfileService';
import { AvatarIcon } from './AvatarIcon';
import { PagedModal, usePagedLayout } from './PagedModal';
import type { ModalPage } from './PagedModal';
import { ProfileAccountPage } from './ProfileAccountPage';
import { ProfileAvatarsPage } from './ProfileAvatarsPage';
import type { AvatarNotice } from './ProfileAvatarsPage';
import { ProfileStatsPage } from './ProfileStatsPage';
import { SignOutQuestion, useCloudStatus, useSafeSignOut } from './SafeSignOut';
import { COMIC_NAVY, ComicButton } from './ui/ComicButton';
import { authService } from '../services/authService';
import { errorToastService } from '../services/errorToastService';
import { networkService } from '../services/networkService';
import { FONT_BODY, FONT_DISPLAY, FONT_LABEL } from '../styles/typography';
import { hapticsService } from '../services/hapticsService';
import { soundService } from '../services/soundService';
import { validateUsername } from '../utils/contentFilter';
import { supabase } from '../services/supabase';

const COIN = require('../../assets/home/comic/coin.png');
const GEM = require('../../assets/home/comic/gem.png');
const PAGE_HEIGHT = 446;
const AVATARS_PAGE = 2;

export interface ProfileModalProps {
  visible: boolean;
  profile: PlayerProfile;
  onClose: () => void;
  onSave: (newNickname: string, newAvatarId: string) => Promise<void>;
}

type IconName = React.ComponentProps<typeof Ionicons>['name'];

const tabIcon = (name: IconName) => {
  const renderTabIcon = (color: string) => <Ionicons name={name} size={15} color={color} />;
  return renderTabIcon;
};

const UnlockQuestion: React.FC<{
  avatar: AvatarOption;
  coins: number;
  gems: number;
  isUnlocking: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}> = ({ avatar: pendingUnlockAvatar, coins, gems, isUnlocking, onCancel, onConfirm }) => {
  const gemCost = pendingUnlockAvatar.gemCost ?? 0;
  const missingCoins = Math.max(0, pendingUnlockAvatar.coinCost - coins);
  const missingGems = Math.max(0, gemCost - gems);
  const hasEnough = missingCoins === 0 && missingGems === 0;
  const missing = [
    missingCoins > 0 && `${missingCoins.toLocaleString()} more coins`,
    missingGems > 0 && `${missingGems} more gems`,
  ].filter(Boolean);
  const amounts = (coinAmount: number, gemAmount: number, textStyle: object) => (
    <>
      <Image source={COIN} fadeDuration={0} style={styles.amountIcon} />
      <Text style={textStyle}>{coinAmount.toLocaleString()}</Text>
      {gemCost > 0 && (
        <>
          <Image source={GEM} fadeDuration={0} style={styles.amountIcon} />
          <Text style={textStyle}>{gemAmount.toLocaleString()}</Text>
        </>
      )}
    </>
  );
  return (
    <View style={styles.questionBackdrop} accessibilityViewIsModal>
      <View style={styles.question}>
        <AvatarIcon avatarId={pendingUnlockAvatar.id} size={92} borderWidth={3} />
        <Text style={styles.questionTitle}>Unlock {pendingUnlockAvatar.label}?</Text>
        <View style={styles.amountRow}>{amounts(pendingUnlockAvatar.coinCost, gemCost, styles.price)}</View>
        {hasEnough ? (
          <View style={styles.amountRow}>
            <Text style={styles.leftText}>You will have</Text>
            {amounts(coins - pendingUnlockAvatar.coinCost, gems - gemCost, styles.leftText)}
          </View>
        ) : (
          <Text style={styles.missing}>You need {missing.join(' and ')}</Text>
        )}
        <View style={styles.questionButtons}>
          <ComicButton
            width={112}
            height={44}
            radius={14}
            faceColor="#FFFFFF"
            lipColor="#D9CDB6"
            onPress={onCancel}
            disabled={isUnlocking}
            testID="cancel-unlock-avatar-btn"
          >
            <View style={styles.buttonContent}>
              <Text style={[styles.buttonText, styles.buttonTextDark]}>{hasEnough ? 'Cancel' : 'OK'}</Text>
            </View>
          </ComicButton>
          {hasEnough && (
            <ComicButton
              width={112}
              height={44}
              radius={14}
              faceColor="#22B45A"
              lipColor="#15803D"
              onPress={onConfirm}
              disabled={isUnlocking}
              testID="confirm-unlock-avatar-btn"
            >
              <View style={styles.buttonContent}>
                {isUnlocking ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.buttonText}>Unlock</Text>
                )}
              </View>
            </ComicButton>
          )}
        </View>
      </View>
    </View>
  );
};

export const ProfileModal: React.FC<ProfileModalProps> = ({
  visible,
  profile,
  onClose,
  onSave,
}) => {
  // Live profile bound to playerProfileService updates + cloud/storage refresh on open
  const [liveProfile, setLiveProfile] = useState<PlayerProfile>(profile);
  // Isolated local input buffer (allows clearing freely without forcing 'Player' while typing)
  const [inputValue, setInputValue] = useState<string>(profile.nickname || 'Player');
  const [nameError, setNameError] = useState<string | null>(null);
  const [selectedAvatarId, setSelectedAvatarId] = useState<string>(profile.avatarId);
  const [isSaving, setIsSaving] = useState(false);
  const [isEditingName, setIsEditingName] = useState(false);
  const [session, setSession] = useState<any>(null);

  // Native Google Sign-In state
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // 12-Avatar Unlock Flow State
  const [pendingUnlockAvatar, setPendingUnlockAvatar] = useState<AvatarOption | null>(null);
  const [isUnlockingAvatar, setIsUnlockingAvatar] = useState(false);
  const [avatarNotice, setAvatarNotice] = useState<AvatarNotice | null>(null);

  // Re-assert sticky-immersive mode helper
  const reassertImmersiveMode = async () => {
    await applyImmersiveNavigationBar();
    scheduleImmersiveNavigationBar([150, 450]);
  };

  // Listen to Supabase auth session changes for real-time connected state
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (data?.session) {
        setSession(data.session);
      }
    });

    const { data: authListener } = supabase.auth.onAuthStateChange((_event, newSession) => {
      setSession(newSession);
    });

    return () => {
      authListener?.subscription?.unsubscribe?.();
    };
  }, []);

  // Subscribe to live profile/career-stats updates on mount and keep prop in sync
  useEffect(() => {
    setLiveProfile(profile);
  }, [profile]);

  useEffect(() => {
    playerProfileService.getProfile(true).then(setLiveProfile).catch(() => {});
    const unsubscribe = playerProfileService.subscribe(setLiveProfile);
    return () => unsubscribe();
  }, []);

  // Sync state & refresh latest persisted/cloud Career Statistics whenever modal opens
  useEffect(() => {
    if (visible) {
      playerProfileService
        .refreshFromCloudIfAuthenticated()
        .then((refreshed) => {
          setLiveProfile(refreshed);
        })
        .catch(() => {});
      setInputValue(liveProfile.nickname || profile.nickname || 'Player');
      setNameError(null);
      setSelectedAvatarId(liveProfile.avatarId || profile.avatarId);
      setIsSaving(false);
      setIsEditingName(false);
      setIsSigningIn(false);
      setAuthError(null);
      setPendingUnlockAvatar(null);
      setIsUnlockingAvatar(false);
      setAvatarNotice(null);
      reassertImmersiveMode();
    }
  }, [visible]);

  const activeProfile = liveProfile || profile;
  const careerStats = normalizePlayerStats(activeProfile.stats);
  const isConnected = !activeProfile.isGuest || Boolean(session?.user);
  const connectedEmail = session?.user?.email || activeProfile.email;
  const currentLevel = activeProfile.level ?? 1;
  const currentCoins = activeProfile.coins ?? 250;
  const currentGems = activeProfile.gems ?? 10;
  const equippedAvatarKey =
    normalizeAnyAvatarKey(selectedAvatarId) ||
    normalizeAnyAvatarKey(activeProfile.avatarId) ||
    'fox';
  const unlockedAvatarsList = activeProfile.unlockedAvatars ?? ['fox', 'bot'];

  const handleGoogleSignIn = async () => {
    if (isSigningIn) return;
    setAuthError(null);
    setIsSigningIn(true);
    hapticsService.cardSnap();
    soundService.playCardSnap();

    try {
      const isOnline = await networkService.isOnline();
      if (!isOnline) {
        setAuthError("You're offline! Please check your internet connection.");
        return;
      }

      const res = await authService.signInWithGoogleNative();
      if (res && !res.cancelled) {
        soundService.playWinChime();
        errorToastService.show({
          message: 'Connected with Google!',
          type: 'info',
          durationMs: 3000,
        });
        await playerProfileService.getProfile(true);
      }
    } catch (err: any) {
      if (err?.code !== 'SIGN_IN_CANCELLED' && err?.message !== 'SIGN_IN_CANCELLED') {
        setAuthError(err?.message || 'Google sign-in failed. Please try again.');
      }
    } finally {
      setIsSigningIn(false);
      await reassertImmersiveMode();
    }
  };

  const cloudStatus = useCloudStatus();
  const safeSignOut = useSafeSignOut((guest) => {
    setSession(null);
    setLiveProfile(guest);
    setSelectedAvatarId(guest.avatarId);
    setAuthError(null);
    errorToastService.show({
      message: 'Signed out. Playing as Guest.',
      type: 'info',
      durationMs: 2500,
    });
    void reassertImmersiveMode();
  });

  const handleSignOut = () => {
    hapticsService.cardSnap();
    soundService.playCardDraw();
    void safeSignOut.start();
  };

  // An avatar the player owns: equip it right away
  const handleSelectAvatar = async ({ id }: { id: AnyAvatarKey }) => {
    hapticsService.cardSelection();
    soundService.playCardSnap();
    setAvatarNotice(null);
    setSelectedAvatarId(id);
    try {
      const updated = await playerProfileService.updateAvatar(id);
      setLiveProfile(updated);
    } catch (err) {
      console.warn('Failed to auto-save avatar:', err);
    }
  };

  // An avatar still to unlock: say which level it needs, or ask to pay for it
  const handleSelectLockedAvatar = (item: AvatarOption) => {
    hapticsService.cardSelection();
    soundService.playCardSnap();
    if (currentLevel < item.requiredLevel) {
      setAvatarNotice({ text: `Reach Level ${item.requiredLevel} to unlock ${item.label}!`, tone: 'warn' });
      return;
    }
    // The question handles both enough and not enough coins
    setAvatarNotice(null);
    setPendingUnlockAvatar(item);
  };

  const handleConfirmUnlockAvatar = async () => {
    if (!pendingUnlockAvatar || isUnlockingAvatar) return;
    setIsUnlockingAvatar(true);

    try {
      const result = await playerProfileService.unlockAvatar(pendingUnlockAvatar.id);
      if (result.success) {
        soundService.playWinChime();
        hapticsService.victory();
        setLiveProfile(result.profile);
        setSelectedAvatarId(result.profile.avatarId);
        setPendingUnlockAvatar(null);
        setAvatarNotice({
          text: `${pendingUnlockAvatar.label} unlocked & equipped!`,
          tone: 'success',
        });
      } else {
        hapticsService.cardSelection();
        setAvatarNotice({
          text: result.error || 'Unable to unlock avatar.',
          tone: 'warn',
        });
        setPendingUnlockAvatar(null);
      }
    } catch (err) {
      console.warn('Failed to unlock avatar:', err);
      setAvatarNotice({ text: 'Could not unlock avatar. Please try again.', tone: 'warn' });
    } finally {
      setIsUnlockingAvatar(false);
    }
  };

  // Keystroke handler: updates local buffer freely without debounced overwriting to 'Player'
  const handleNameChange = (text: string) => {
    setInputValue(text);
    if (nameError) setNameError(null);
  };

  // On blur handler: reverts empty input to previous name, or validates if typed
  const handleNameBlur = () => {
    const trimmed = inputValue.trim();
    if (trimmed.length === 0) {
      // If abandoned completely empty on blur, revert to previous name
      setInputValue(profile.nickname || 'Player');
      setNameError(null);
      return;
    }
    if (trimmed.length < 3) {
      setNameError('Name must be at least 3 characters');
      return;
    }
    const valResult = validateUsername(trimmed);
    if (!valResult.isValid) {
      setNameError(valResult.error || 'Invalid username');
    } else {
      setNameError(null);
    }
  };

  const handleStartNameEdit = () => {
    hapticsService.cardSelection();
    soundService.playCardSnap();
    setInputValue(activeProfile.nickname || 'Player');
    setNameError(null);
    setIsEditingName(true);
  };

  const handleCancelNameEdit = () => {
    setNameError(null);
    setIsEditingName(false);
  };

  // Safe close: discards uncommitted nickname changes without forcing 'Player' and reasserts sticky immersive mode
  const handleClose = async () => {
    setNameError(null);
    await reassertImmersiveMode();
    onClose();
  };

  const handleSaveName = async () => {
    if (isSaving) return;
    const trimmed = inputValue.trim();
    if (trimmed === activeProfile.nickname) {
      handleCancelNameEdit();
      return;
    }
    if (trimmed.length < 3) {
      setNameError('Name must be at least 3 characters');
      hapticsService.cardSelection();
      soundService.playCardSnap();
      return;
    }

    // 1. Validate username criteria (3-16 chars, profanity filter, leetspeak)
    const validation = validateUsername(trimmed);
    if (!validation.isValid) {
      setNameError(validation.error || 'Invalid username');
      hapticsService.cardSelection();
      soundService.playCardSnap();
      return;
    }

    setNameError(null);
    setIsSaving(true);
    hapticsService.cardSnap();
    soundService.playCardDraw();

    try {
      await playerProfileService.updateNickname(trimmed);
      await playerProfileService.updateAvatar(selectedAvatarId);
      await onSave(trimmed, selectedAvatarId);
      setIsEditingName(false);
      await reassertImmersiveMode();
    } catch (err) {
      console.warn('Failed to save profile:', err);
    } finally {
      setIsSaving(false);
    }
  };

  const layout = usePagedLayout({ portraitPageHeight: PAGE_HEIGHT, hasFooter: false });
  const pages: ModalPage[] = [
    {
      key: 'account',
      tab: 'PROFILE',
      accessibilityLabel: 'Profile and account',
      color: '#2F7FE0',
      renderIcon: tabIcon('person'),
      content: (goTo) => (
        <ProfileAccountPage
          profile={activeProfile}
          avatarId={equippedAvatarKey}
          pageWidth={layout.pageWidth}
          nameEditor={{
            isEditing: isEditingName,
            value: inputValue,
            error: nameError,
            isSaving,
            onStart: handleStartNameEdit,
            onChange: handleNameChange,
            onBlur: handleNameBlur,
            onCancel: handleCancelNameEdit,
            onSave: handleSaveName,
          }}
          account={{
            isConnected,
            email: connectedEmail,
            cloudStatus,
            isSigningIn,
            error: authError,
            onSignIn: handleGoogleSignIn,
            onSignOut: handleSignOut,
          }}
          onOpenAvatars={() => goTo(AVATARS_PAGE)}
        />
      ),
    },
    {
      key: 'avatars',
      tab: 'AVATARS',
      accessibilityLabel: 'Avatars',
      color: '#8B46D6',
      renderIcon: tabIcon('happy'),
      content: (
        <ProfileAvatarsPage
          pageWidth={layout.pageWidth}
          equippedAvatarId={equippedAvatarKey}
          unlockedAvatars={unlockedAvatarsList}
          level={currentLevel}
          coins={currentCoins}
          gems={currentGems}
          notice={avatarNotice}
          onSelect={handleSelectAvatar}
          onSelectLocked={handleSelectLockedAvatar}
        />
      ),
    },
    {
      key: 'stats',
      tab: 'STATS',
      accessibilityLabel: 'Career statistics',
      color: '#D9480F',
      renderIcon: tabIcon('stats-chart'),
      content: <ProfileStatsPage stats={careerStats} />,
    },
  ];

  return (
    <PagedModal
      visible={visible}
      onClose={handleClose}
      layout={layout}
      title="PLAYER PROFILE"
      art={
        <View style={styles.headerArt}>
          <Ionicons name="person" size={24} color="#FFFFFF" />
        </View>
      }
      pages={pages}
      footer={null}
      testIDPrefix="profile"
      overlay={
        safeSignOut.step ? (
          <SignOutQuestion signOut={safeSignOut} />
        ) : pendingUnlockAvatar && (
          <UnlockQuestion
            avatar={pendingUnlockAvatar}
            coins={currentCoins}
            gems={currentGems}
            isUnlocking={isUnlockingAvatar}
            onCancel={() => setPendingUnlockAvatar(null)}
            onConfirm={handleConfirmUnlockAvatar}
          />
        )
      }
    />
  );
};

const styles = StyleSheet.create({
  headerArt: {
    width: 42,
    height: 42,
    borderRadius: 13,
    borderWidth: 2.5,
    borderBottomWidth: 4.5,
    borderColor: COMIC_NAVY,
    backgroundColor: '#2F7FE0',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: -26,
    marginRight: 4,
    transform: [{ rotate: '-7deg' }],
  },

  // Question before paying for an avatar
  questionBackdrop: {
    ...StyleSheet.absoluteFill,
    borderTopLeftRadius: 23,
    borderTopRightRadius: 23,
    borderBottomLeftRadius: 18,
    borderBottomRightRadius: 18,
    backgroundColor: 'rgba(13, 22, 50, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
  },
  question: {
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 18,
    paddingVertical: 18,
    borderRadius: 24,
    borderWidth: 3,
    borderBottomWidth: 6,
    borderColor: COMIC_NAVY,
    backgroundColor: '#FFF8ED',
  },
  questionTitle: {
    ...FONT_DISPLAY,
    marginTop: 4,
    fontSize: 21,
    lineHeight: 26,
    color: COMIC_NAVY,
  },
  amountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  amountIcon: {
    width: 20,
    height: 20,
    resizeMode: 'contain',
  },
  price: {
    ...FONT_DISPLAY,
    marginRight: 4,
    fontSize: 18,
    lineHeight: 22,
    color: COMIC_NAVY,
  },
  leftText: {
    ...FONT_BODY,
    fontSize: 13,
    lineHeight: 17,
    color: '#3B4A6B',
  },
  missing: {
    ...FONT_LABEL,
    fontSize: 13.5,
    lineHeight: 17,
    color: '#C81E1E',
  },
  questionButtons: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 8,
  },
  buttonContent: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: {
    ...FONT_DISPLAY,
    fontSize: 16,
    lineHeight: 20,
    color: '#FFFFFF',
  },
  buttonTextDark: {
    color: COMIC_NAVY,
  },
});
