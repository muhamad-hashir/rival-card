// src/__tests__/rivalPulse.test.ts - The RIVAL! button pulses exactly when it can be pressed
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const read = (file: string) => fs.readFileSync(path.resolve(process.cwd(), file), 'utf8');

describe('RIVAL! button pulse', () => {
  test('uses the same condition that enables the button', () => {
    const screen = read('src/screens/GameScreen.tsx');
    const start = screen.indexOf('<PulseWhileActive active={canCallRival}>');
    const button = screen.slice(start, screen.indexOf('</PulseWhileActive>', start));
    assert.ok(start > 0);
    assert.ok(button.includes('testID="rival-call-button"'));
    assert.ok(button.includes('disabled={!canCallRival}'));
    assert.ok(button.includes('onPress={handleDeclareRival}'));
  });

  test('animates transforms only and cancels its loop when inactive or unmounted', () => {
    const source = read('src/components/PulseWhileActive.tsx');
    const animated = source.slice(source.indexOf('useAnimatedStyle(() =>'));
    assert.ok(!/\b(width|height|left|top|margin\w*|padding\w*):/.test(animated));
    assert.match(source, /return \(\) => \{\s*cancelAnimation\(scale\);/);
    assert.ok(!/services/.test(source));
  });
});
