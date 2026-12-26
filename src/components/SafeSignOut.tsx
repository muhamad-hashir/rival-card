// src/components/SafeSignOut.tsx - Signing out without losing progress: saves first, and asks when that fails
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { authService } from '../services/authService';
import { playerProfileService } from '../services/playerProfileService';
import type { CloudSaveStatus, PlayerProfile } from '../services/playerProfileService';
import { FONT_BODY, FONT_DISPLAY } from '../styles/typography';
import { COMIC_NAVY, ComicButton } from './ui/ComicButton';

export function useCloudStatus(): CloudSaveStatus {
  const [status, setStatus] = useState(() => playerProfileService.getCloudStatus());
  useEffect(() => playerProfileService.subscribeCloudStatus(setStatus), []);
  return status;
}

type Step = 'saving' | 'question' | 'signing_in' | 'signing_out';
interface Question {
  isLoginNeeded: boolean;
  onlyItems: boolean;
}

export interface SafeSignOut {
  step: Step | null;
  question: Question;
  error: string | null;
  start: () => Promise<void>;
  signInAgain: () => Promise<void>;
  stay: () => void;
  signOutAnyway: () => Promise<void>;
}

export function useSafeSignOut(onSignedOut: (guest: PlayerProfile) => void): SafeSignOut {
  const [step, setStep] = useState<Step | null>(null);
  const [question, setQuestion] = useState<Question>({ isLoginNeeded: false, onlyItems: false });
  const [error, setError] = useState<string | null>(null);

  const signOut = async () => {
    setStep('signing_out');
    try {
      const guest = await authService.signOutNativeGoogle();
      setStep(null);
      onSignedOut(guest);
    } catch {
      setError('Signing out did not work. Please try again.');
      setStep('question');
    }
  };

  const start = async () => {
    setError(null);
    setStep('saving');
    try {
      const { isSaved, isLoginNeeded, onlyItems } = await playerProfileService.saveBeforeSignOut();
      if (isSaved) return await signOut();
      setQuestion({ isLoginNeeded, onlyItems });
    } catch {
      setQuestion({ isLoginNeeded: false, onlyItems: false });
    }
    setStep('question');
  };

  const signInAgain = async () => {
    setError(null);
    setStep('signing_in');
    try {
      const { cancelled } = await authService.signInWithGoogleNative();
      setStep(cancelled ? 'question' : null);
    } catch (err: any) {
      setError(err?.message || 'Google sign-in failed. Please try again.');
      setStep('question');
    }
  };

  return { step, question, error, start, signInAgain, stay: () => setStep(null), signOutAnyway: signOut };
}

const WAITING_TEXT: Record<Exclude<Step, 'question'>, string> = {
  saving: 'Saving your progress…',
  signing_in: 'Signing in…',
  signing_out: 'Signing out…',
};

const getReason = ({ isLoginNeeded, onlyItems }: Question): string => {
  if (isLoginNeeded) return 'Your login has ended, so your newest progress is only on this phone.';
  if (onlyItems) return 'Your newest card backs or emotes are only on this phone.';
  return 'Your newest progress is only on this phone. Please check your internet.';
};

/** Covers the window it is in while signing out. */
export const SignOutQuestion: React.FC<{ signOut: SafeSignOut }> = ({ signOut }) => {
  const { step, question, error, start, signInAgain, stay, signOutAnyway } = signOut;
  if (!step) return null;

  const button = (label: string, face: string, lip: string, onPress: () => void, testID: string) => (
    <ComicButton
      width={228}
      height={38}
      radius={14}
      faceColor={face}
      lipColor={lip}
      onPress={onPress}
      accessibilityLabel={label}
      testID={testID}
    >
      <View style={styles.buttonContent}>
        <Text style={[styles.buttonText, face === '#FFFFFF' && styles.buttonTextDark]}>{label}</Text>
      </View>
    </ComicButton>
  );

  return (
    <View style={styles.backdrop} accessibilityViewIsModal>
      <View style={styles.card}>
        {step !== 'question' ? (
          <View style={styles.waiting}>
            <ActivityIndicator size="small" color={COMIC_NAVY} />
            <Text style={styles.waitingText} accessibilityLiveRegion="polite">
              {WAITING_TEXT[step]}
            </Text>
          </View>
        ) : (
          <ScrollView contentContainerStyle={styles.question} showsVerticalScrollIndicator={false} bounces={false}>
            <Text style={styles.title}>Not saved online yet</Text>
            <Text style={styles.text}>{getReason(question)}</Text>
            <Text style={styles.text}>
              If you sign out now, it is kept here and added when you sign in on this phone again. Other phones will
              not have it.
            </Text>
            {!!error && (
              <Text style={styles.error} accessibilityRole="alert">
                {error}
              </Text>
            )}
            {question.isLoginNeeded
              ? button('Sign in again', '#22B45A', '#15803D', signInAgain, 'sign-out-sign-in-again-btn')
              : button('Try again', '#22B45A', '#15803D', start, 'sign-out-try-again-btn')}
            {button('Stay signed in', '#FFFFFF', '#D9CDB6', stay, 'sign-out-stay-btn')}
            {button('Sign out anyway', '#DC2626', '#991B1B', signOutAnyway, 'sign-out-anyway-btn')}
          </ScrollView>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFill,
    borderTopLeftRadius: 23,
    borderTopRightRadius: 23,
    borderBottomLeftRadius: 18,
    borderBottomRightRadius: 18,
    backgroundColor: 'rgba(13, 22, 50, 0.78)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 6,
  },
  card: {
    maxWidth: 320,
    maxHeight: '100%',
    borderRadius: 24,
    borderWidth: 3,
    borderBottomWidth: 6,
    borderColor: COMIC_NAVY,
    backgroundColor: '#FFF8ED',
    overflow: 'hidden',
  },
  waiting: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 22,
    paddingVertical: 20,
  },
  waitingText: {
    ...FONT_DISPLAY,
    fontSize: 16,
    lineHeight: 20,
    color: COMIC_NAVY,
  },
  question: {
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 18,
    paddingVertical: 11,
  },
  title: {
    ...FONT_DISPLAY,
    fontSize: 20,
    lineHeight: 25,
    color: COMIC_NAVY,
  },
  text: {
    ...FONT_BODY,
    fontSize: 13,
    lineHeight: 16.5,
    color: '#3B4A6B',
    textAlign: 'center',
  },
  error: {
    ...FONT_BODY,
    fontSize: 13,
    lineHeight: 17,
    color: '#B91C1C',
    textAlign: 'center',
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
