// src/__tests__/popIn.test.ts - Popups bounce open without ever holding anything up
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const read = (file: string) => fs.readFileSync(path.resolve(process.cwd(), file), 'utf8');

describe('Popups open with a small bounce', () => {
  const source = read('src/components/ui/PopInView.tsx');

  test('is short, with a small overshoot', () => {
    const value = (name: string) => Number(source.match(new RegExp(`${name}: ([\\d.]+)`))?.[1]);
    const total = value('growMs') + value('settleMs');
    assert.ok(total >= 200 && total <= 250, `${total} ms`);
    assert.ok(value('overshoot') > 1 && value('overshoot') <= 1.05);
    assert.ok(value('from') >= 0.8 && value('from') < 1);
  });

  test('cannot hide the popup, block touches or call back into the app', () => {
    const code = source.replace(/^\s*\/\/.*$/gm, '');
    assert.ok(!/opacity|pointerEvents|runOnJS|scheduleOnRN|setTimeout|exiting|onClose/.test(code));
  });

  test('the other popups use it inside a Modal that fades', () => {
    for (const name of ['ColorPickerModal', 'GameOverModal']) {
      const modal = read(`src/components/${name}.tsx`);
      assert.equal(modal.split('<PopInView').length - 1, 1, name);
      assert.equal(modal.split('</PopInView>').length - 1, 1, name);
      assert.ok(modal.includes('animationType="fade"'), name);
    }
  });

  test('the remaining popups bounce the whole card, buttons included, inside a Modal that fades', () => {
    const names = [
      'ModesModal',
      'PagedModal', // Profile, Store, Settings, How to Play and Special Cards
      'LeaveConfirmationModal',
      'PrivateSeriesModal',
      'MultiplayerLobbyModal',
      'OnboardingAuthModal',
      'ResumeMatchModal',
      'TutorialWelcomeModal',
      'TutorialCompleteModal',
    ];
    for (const name of names) {
      const modal = read(`src/components/${name}.tsx`);
      assert.equal(modal.split('<PopInView').length - 1, 1, name);
      // The share window of the winner lies over the card, so it is the only thing that may follow it
      const card = modal.replace(/\{isSharingWin && winPicture && \(\s*<ShareWinOverlay [^\n]*\/>\s*\)\}/, '');
      assert.match(card, /<\/PopInView>\s*<\/View>\s*<\/Modal>/, name);
      assert.ok(modal.includes('animationType="fade"'), name);
      assert.ok(!modal.includes('animationType="slide"'), name);
    }
  });

  test('the defense timer and the privacy mask open without a bounce', () => {
    for (const name of ['DefenseReactionModal', 'PrivacyMaskModal']) {
      assert.ok(!read(`src/components/${name}.tsx`).includes('PopInView'), name);
    }
  });
});
