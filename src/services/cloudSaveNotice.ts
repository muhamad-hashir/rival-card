// src/services/cloudSaveNotice.ts - Small messages on the home screen when progress is not saved online
import { authService } from './authService';
import { errorToastService } from './errorToastService';
import { playerProfileService } from './playerProfileService';
import type { CloudSaveStatus } from './playerProfileService';

/** About a minute without success. A short break in the internet is not worth a message. */
const FAILURES_BEFORE_NOTICE = 3;
const NOTICE_MS = 9000;

type Notice = 'sign_in' | 'waiting';
/** Each message comes once, until saving works again. */
let lastNotice: Notice | null = null;

function getNotice({ state, failures }: CloudSaveStatus): Notice | null {
  if (state === 'sign_in_needed') return 'sign_in';
  return state === 'waiting' && failures >= FAILURES_BEFORE_NOTICE ? 'waiting' : null;
}

async function signInAgain(): Promise<void> {
  try {
    const { cancelled } = await authService.signInWithGoogleNative();
    if (cancelled) return;
    errorToastService.show({ message: 'Signed in. Your progress is kept.', type: 'info', durationMs: 3000 });
  } catch (err: any) {
    errorToastService.showError(err?.message || 'Google sign-in failed. Please try again.');
  }
}

function showNotice(notice: Notice): void {
  if (notice === 'sign_in') {
    errorToastService.showWarning('Sign in again to save your progress online. It is safe on this phone.', NOTICE_MS, {
      label: 'Sign in',
      onPress: () => void signInAgain(),
    });
  } else {
    errorToastService.showWarning(
      'Your progress is not saved online yet. It is safe on this phone, and we keep trying.',
      NOTICE_MS
    );
  }
}

/** Call it while the home screen is open. The returned function also takes the message away before a match. */
export function showCloudSaveNotices(): () => void {
  let shownId: string | undefined;
  const unsubscribe = playerProfileService.subscribeCloudStatus((status) => {
    const notice = getNotice(status);
    if (notice === null) {
      if (status.state === 'saved' || status.state === 'guest') lastNotice = null;
      return;
    }
    if (notice === lastNotice) return;
    lastNotice = notice;
    showNotice(notice);
    shownId = errorToastService.getCurrentToast()?.id;
  });
  return () => {
    unsubscribe();
    if (shownId && errorToastService.getCurrentToast()?.id === shownId) {
      errorToastService.hide();
      // Maybe not read yet, so it comes again after the match
      lastNotice = null;
    }
  };
}
