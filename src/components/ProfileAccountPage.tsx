// src/components/ProfileAccountPage.tsx - Profile, first tab: name, level, coins, gems and Google account
import React from 'react';
import {
  ActivityIndicator,
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import type { ImageSourcePropType } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { CloudSaveStatus, PlayerProfile } from '../services/playerProfileService';
import { FONT_BODY, FONT_DISPLAY, FONT_LABEL, FONT_LABEL_HEAVY } from '../styles/typography';
import { AvatarIcon } from './AvatarIcon';
import { PAGE_PADDING } from './PagedModal';
import { COMIC_NAVY, ComicButton } from './ui/ComicButton';

const COIN = require('../../assets/home/comic/coin.png');
const GEM = require('../../assets/home/comic/gem.png');
const LEVEL_RIBBON = require('../../assets/home/comic/ribbon-level.png');
const AVATAR_SIZE = 86;
const CARD_PADDING = 12;
export const MAX_NAME_LENGTH = 16;

export interface NameEditor {
  isEditing: boolean;
  value: string;
  error: string | null;
  isSaving: boolean;
  onStart: () => void;
  onChange: (text: string) => void;
  onBlur: () => void;
  onCancel: () => void;
  onSave: () => void;
}

export interface GoogleAccount {
  isConnected: boolean;
  email?: string | null;
  cloudStatus: CloudSaveStatus;
  isSigningIn: boolean;
  error: string | null;
  onSignIn: () => void;
  onSignOut: () => void;
}

const PlayerCard: React.FC<{
  profile: PlayerProfile;
  avatarId: string;
  onEditName: () => void;
  onOpenAvatars: () => void;
}> = ({ profile, avatarId, onEditName, onOpenAvatars }) => {
  const name = profile.nickname || 'Player';
  const level = profile.level ?? 1;
  const xp = profile.currentXp ?? 0;
  const xpGoal = profile.xpToNextLevel || 100;
  const xpPercent = Math.min(100, Math.max(0, Math.round((xp / xpGoal) * 100)));
  return (
    <View style={styles.playerRow}>
      <TouchableOpacity
        onPress={onOpenAvatars}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel="Change avatar"
        testID="profile-change-avatar-btn"
      >
        <View style={styles.avatarRing}>
          <AvatarIcon avatarId={avatarId} size={AVATAR_SIZE - 10} borderColor={COMIC_NAVY} borderWidth={2} />
        </View>
        <View style={styles.levelRibbon}>
          <Image source={LEVEL_RIBBON} fadeDuration={0} style={styles.levelRibbonImage} resizeMode="contain" />
          <Text style={styles.levelText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
            Lv. {level}
          </Text>
        </View>
      </TouchableOpacity>

      <View style={styles.playerInfo}>
        <View style={styles.nameRow}>
          <Text
            style={[styles.name, { fontSize: name.length > 12 ? 16 : name.length > 9 ? 19 : 23 }]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.7}
          >
            {name}
          </Text>
          <TouchableOpacity
            onPress={onEditName}
            style={styles.editButton}
            hitSlop={10}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Change your name"
            testID="profile-edit-name-btn"
          >
            <Ionicons name="pencil" size={14} color={COMIC_NAVY} />
          </TouchableOpacity>
        </View>
        <View style={styles.xpLabels}>
          <Text style={styles.xpWord}>XP</Text>
          <Text style={styles.xpNumbers}>
            {xp.toLocaleString()} / {xpGoal.toLocaleString()}
          </Text>
        </View>
        <View style={styles.xpTrack}>
          <View style={[styles.xpFill, { width: `${xpPercent}%` }]}>
            <View style={styles.xpShine} />
          </View>
        </View>
        <Text style={styles.xpHint} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
          {Math.max(0, xpGoal - xp).toLocaleString()} XP to Level {level + 1}
        </Text>
      </View>
    </View>
  );
};

const NameForm: React.FC<{ editor: NameEditor; width: number }> = ({ editor, width }) => {
  const { value, error, isSaving, onChange, onBlur, onCancel, onSave } = editor;
  const buttonWidth = (width - 8) / 2;
  return (
    <View style={styles.nameForm}>
      <View style={styles.nameFormHeader}>
        <Text
          style={[styles.nameFormLabel, !!error && styles.nameFormError]}
          numberOfLines={1}
          accessibilityLiveRegion="polite"
        >
          {error ?? 'Your name'}
        </Text>
        <Text style={styles.nameFormCount}>
          {value.length}/{MAX_NAME_LENGTH}
        </Text>
      </View>
      <TextInput
        style={[styles.nameInput, !!error && styles.nameInputError]}
        value={value}
        onChangeText={onChange}
        onBlur={onBlur}
        onSubmitEditing={onSave}
        placeholder="At least 3 letters"
        placeholderTextColor="#8A97AF"
        maxLength={MAX_NAME_LENGTH}
        autoCorrect={false}
        autoCapitalize="words"
        returnKeyType="done"
        autoFocus
        accessibilityLabel="Your name"
        testID="profile-name-input"
      />
      <View style={styles.nameFormButtons}>
        <ComicButton
          width={buttonWidth}
          height={36}
          radius={12}
          faceColor="#FFFFFF"
          lipColor="#D9CDB6"
          onPress={onCancel}
          disabled={isSaving}
          accessibilityLabel="Cancel"
          testID="profile-cancel-name-btn"
        >
          <View style={styles.buttonContent}>
            <Text style={[styles.buttonText, styles.buttonTextDark]}>Cancel</Text>
          </View>
        </ComicButton>
        <ComicButton
          width={buttonWidth}
          height={36}
          radius={12}
          faceColor="#22B45A"
          lipColor="#15803D"
          onPress={onSave}
          disabled={isSaving}
          accessibilityLabel="Save name"
          testID="profile-save-name-btn"
        >
          <View style={styles.buttonContent}>
            {isSaving ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Text style={styles.buttonText}>Save</Text>
            )}
          </View>
        </ComicButton>
      </View>
    </View>
  );
};

const Balance: React.FC<{ image: ImageSourcePropType; amount: number; label: string }> = ({
  image,
  amount,
  label,
}) => (
  <View style={styles.balance} accessible accessibilityLabel={`${amount} ${label}`}>
    <Image source={image} fadeDuration={0} style={styles.balanceIcon} resizeMode="contain" />
    <View style={styles.balanceTexts}>
      <Text style={styles.balanceAmount} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
        {amount.toLocaleString()}
      </Text>
      <Text style={styles.balanceLabel}>{label}</Text>
    </View>
  </View>
);

interface AccountInfo {
  isGood: boolean;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  status: string;
  text: string;
}

/** Says "saved" only when it is true. */
const getAccountInfo = ({ isConnected, cloudStatus }: GoogleAccount): AccountInfo => {
  if (!isConnected) {
    return {
      isGood: false,
      icon: 'cloud-offline',
      status: 'Not signed in',
      text: 'Sign in to save your level, coins, avatars and items online, so you never lose them.',
    };
  }
  switch (cloudStatus.state) {
    case 'sign_in_needed':
      return {
        isGood: false,
        icon: 'cloud-offline',
        status: 'Not saved online',
        text: 'Your login has ended. Sign in again to save your progress online. It is safe on this phone.',
      };
    case 'waiting':
      return {
        isGood: false,
        icon: 'cloud-offline',
        status: 'Not saved online yet',
        text: 'Your newest progress is safe on this phone. We keep trying to save it online.',
      };
    case 'saved':
      return {
        isGood: true,
        icon: 'cloud-done',
        status: 'Saved online',
        text: cloudStatus.areItemsWaiting
          ? 'Your level, coins and avatars are saved. Your newest card backs, emotes and choices are still only on this phone.'
          : 'Your level, coins, avatars and items are saved online. Sign in on any phone to get them back.',
      };
    default:
      return {
        isGood: true,
        icon: 'cloud-upload',
        status: 'Saving…',
        text: 'Your progress is being saved online.',
      };
  }
};

const AccountCard: React.FC<{ account: GoogleAccount; width: number }> = ({ account, width }) => {
  const { isConnected, email, cloudStatus, isSigningIn, error, onSignIn, onSignOut } = account;
  const { isGood, icon, status, text } = getAccountInfo(account);
  const isSignInShown = !isConnected || cloudStatus.state === 'sign_in_needed';
  const signInLabel = isConnected ? 'Sign in again' : 'Sign in with Google';
  return (
    <View style={[styles.account, isGood ? styles.accountOn : styles.accountOff]}>
      <View style={styles.accountHeader}>
        <View style={[styles.accountIcon, { backgroundColor: isGood ? '#1B9A4B' : '#F08A00' }]}>
          <Ionicons name={icon} size={22} color="#FFFFFF" />
        </View>
        <View style={styles.accountTitles}>
          <Text style={styles.accountTitle}>{isConnected ? 'Google account' : 'Guest account'}</Text>
          <View style={styles.accountStatusRow}>
            <Ionicons
              name={isGood ? 'checkmark-circle' : 'alert-circle'}
              size={14}
              color={isGood ? '#15803D' : '#B45309'}
            />
            <Text style={[styles.accountStatus, { color: isGood ? '#15803D' : '#B45309' }]}>{status}</Text>
          </View>
        </View>
        {isConnected && (
          <TouchableOpacity
            onPress={onSignOut}
            activeOpacity={0.75}
            style={styles.signOutButton}
            hitSlop={6}
            accessibilityRole="button"
            testID="profile-sign-out-btn"
          >
            <Text style={styles.signOutText}>Sign Out</Text>
          </TouchableOpacity>
        )}
      </View>

      {isConnected && !!email && (
        <Text style={styles.email} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
          {email}
        </Text>
      )}
      <Text style={styles.accountText}>{text}</Text>

      {!!error && isSignInShown && (
        <View style={styles.accountError}>
          <Ionicons name="warning" size={14} color="#C81E1E" />
          <Text style={styles.accountErrorText}>{error}</Text>
        </View>
      )}

      {isSignInShown && (
        <ComicButton
          width={width}
          height={46}
          radius={14}
          faceColor="#FFFFFF"
          lipColor="#D9CDB6"
          onPress={onSignIn}
          disabled={isSigningIn}
          accessibilityLabel={signInLabel}
          testID="profile-google-sign-in-btn"
        >
          <View style={styles.buttonContent}>
            {isSigningIn ? (
              <ActivityIndicator size="small" color={COMIC_NAVY} />
            ) : (
              <>
                <Ionicons name="logo-google" size={19} color="#4285F4" />
                <Text style={[styles.buttonText, styles.buttonTextDark]}>{signInLabel}</Text>
              </>
            )}
          </View>
        </ComicButton>
      )}
    </View>
  );
};

interface ProfileAccountPageProps {
  profile: PlayerProfile;
  avatarId: string;
  pageWidth: number;
  nameEditor: NameEditor;
  account: GoogleAccount;
  onOpenAvatars: () => void;
}

export const ProfileAccountPage: React.FC<ProfileAccountPageProps> = ({
  profile,
  avatarId,
  pageWidth,
  nameEditor,
  account,
  onOpenAvatars,
}) => {
  const cardWidth = pageWidth - PAGE_PADDING * 2;
  return (
    <ScrollView
      contentContainerStyle={styles.page}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      nestedScrollEnabled
    >
      <View style={styles.playerCard}>
        {nameEditor.isEditing ? (
          <NameForm editor={nameEditor} width={cardWidth - CARD_PADDING * 2 - 5} />
        ) : (
          <PlayerCard
            profile={profile}
            avatarId={avatarId}
            onEditName={nameEditor.onStart}
            onOpenAvatars={onOpenAvatars}
          />
        )}
      </View>
      <View style={styles.balances}>
        <Balance image={COIN} amount={profile.coins ?? 250} label="Coins" />
        <Balance image={GEM} amount={profile.gems ?? 10} label="Gems" />
      </View>
      <AccountCard account={account} width={cardWidth - CARD_PADDING * 2 - 4} />
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  page: {
    flexGrow: 1,
    paddingHorizontal: PAGE_PADDING,
    gap: 10,
  },

  // Name and level. The same height while the name is being changed, so nothing below it moves.
  playerCard: {
    minHeight: 143,
    justifyContent: 'center',
    padding: CARD_PADDING,
    borderRadius: 18,
    borderWidth: 2.5,
    borderBottomWidth: 5,
    borderColor: COMIC_NAVY,
    backgroundColor: '#2D5288',
  },
  playerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  avatarRing: {
    width: AVATAR_SIZE,
    height: AVATAR_SIZE,
    marginBottom: 14,
    borderRadius: AVATAR_SIZE / 2,
    borderWidth: 2,
    borderColor: COMIC_NAVY,
    backgroundColor: '#FFC629',
    alignItems: 'center',
    justifyContent: 'center',
  },
  levelRibbon: {
    position: 'absolute',
    bottom: 0,
    left: -3,
    right: -3,
    height: 34,
    alignItems: 'center',
  },
  levelRibbonImage: {
    position: 'absolute',
    width: '100%',
    height: '100%',
  },
  levelText: {
    ...FONT_DISPLAY,
    marginTop: 5,
    maxWidth: 40,
    fontSize: 14,
    lineHeight: 17,
    color: COMIC_NAVY,
  },
  playerInfo: {
    flex: 1,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  name: {
    ...FONT_DISPLAY,
    flexShrink: 1,
    lineHeight: 28,
    color: '#FFFFFF',
  },
  editButton: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: COMIC_NAVY,
    backgroundColor: '#FFC629',
    alignItems: 'center',
    justifyContent: 'center',
  },
  xpLabels: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    marginTop: 7,
  },
  xpWord: {
    ...FONT_DISPLAY,
    fontSize: 14,
    lineHeight: 17,
    color: '#FFD447',
  },
  xpNumbers: {
    ...FONT_LABEL_HEAVY,
    fontSize: 12.5,
    lineHeight: 15,
    color: '#FFFFFF',
    fontVariant: ['tabular-nums'],
  },
  xpTrack: {
    height: 16,
    marginTop: 3,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: COMIC_NAVY,
    backgroundColor: '#1B2F5C',
    overflow: 'hidden',
  },
  xpFill: {
    height: '100%',
    borderRadius: 6,
    backgroundColor: '#FFC629',
  },
  xpShine: {
    height: '45%',
    borderRadius: 6,
    backgroundColor: 'rgba(255, 255, 255, 0.45)',
  },
  xpHint: {
    ...FONT_LABEL,
    marginTop: 4,
    fontSize: 12,
    lineHeight: 15,
    color: '#D5E3FA',
  },

  // Changing the name
  nameForm: {
    gap: 7,
  },
  nameFormHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  nameFormLabel: {
    ...FONT_LABEL,
    flex: 1,
    fontSize: 12.5,
    lineHeight: 16,
    color: '#FFFFFF',
  },
  nameFormError: {
    color: '#FFD447',
  },
  nameFormCount: {
    ...FONT_LABEL,
    fontSize: 12,
    lineHeight: 15,
    color: '#D5E3FA',
  },
  nameInput: {
    ...FONT_LABEL_HEAVY,
    height: 42,
    paddingHorizontal: 12,
    paddingVertical: 0,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: COMIC_NAVY,
    backgroundColor: '#FFFFFF',
    fontSize: 17,
    color: COMIC_NAVY,
  },
  nameInputError: {
    borderColor: '#FFD447',
  },
  nameFormButtons: {
    flexDirection: 'row',
    gap: 8,
  },

  // Coins and gems
  balances: {
    flexDirection: 'row',
    gap: 10,
  },
  balance: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingHorizontal: 11,
    paddingVertical: 9,
    borderRadius: 16,
    borderWidth: 2,
    borderBottomWidth: 4,
    borderColor: '#E3D6BD',
    backgroundColor: '#FFFFFF',
  },
  balanceIcon: {
    width: 36,
    height: 36,
  },
  balanceTexts: {
    flex: 1,
  },
  balanceAmount: {
    ...FONT_DISPLAY,
    fontSize: 19,
    lineHeight: 23,
    color: COMIC_NAVY,
  },
  balanceLabel: {
    ...FONT_LABEL,
    fontSize: 12,
    lineHeight: 15,
    color: '#5B6785',
  },

  // Google account
  account: {
    flexGrow: 1,
    justifyContent: 'center',
    gap: 9,
    padding: CARD_PADDING,
    borderRadius: 18,
    borderWidth: 2,
    borderBottomWidth: 4,
  },
  accountOn: {
    borderColor: '#A5D9B7',
    backgroundColor: '#EFFBF3',
  },
  accountOff: {
    borderColor: '#F3D08B',
    backgroundColor: '#FFF6DE',
  },
  accountHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  accountIcon: {
    width: 42,
    height: 42,
    borderRadius: 13,
    borderWidth: 2,
    borderColor: COMIC_NAVY,
    alignItems: 'center',
    justifyContent: 'center',
  },
  accountTitles: {
    flex: 1,
  },
  accountTitle: {
    ...FONT_DISPLAY,
    fontSize: 17,
    lineHeight: 21,
    color: COMIC_NAVY,
  },
  accountStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  accountStatus: {
    ...FONT_LABEL,
    fontSize: 12.5,
    lineHeight: 16,
  },
  email: {
    ...FONT_LABEL_HEAVY,
    fontSize: 14,
    lineHeight: 18,
    color: COMIC_NAVY,
  },
  accountText: {
    ...FONT_BODY,
    fontSize: 13,
    lineHeight: 17.5,
    color: '#3B4A6B',
  },
  accountError: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: '#FDE4E4',
  },
  accountErrorText: {
    ...FONT_LABEL,
    flex: 1,
    fontSize: 12,
    lineHeight: 15,
    color: '#A61B1B',
  },
  signOutButton: {
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: '#A5D9B7',
    backgroundColor: '#FFFFFF',
  },
  signOutText: {
    ...FONT_LABEL,
    fontSize: 12.5,
    lineHeight: 15.5,
    color: '#B42323',
  },

  buttonContent: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  buttonText: {
    ...FONT_DISPLAY,
    fontSize: 15.5,
    lineHeight: 19,
    color: '#FFFFFF',
  },
  buttonTextDark: {
    color: COMIC_NAVY,
  },
});
