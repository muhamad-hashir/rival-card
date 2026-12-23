// src/__tests__/flyingCardMotion.test.ts - Dealing must look the same as before and never hold up a turn
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getFlyingCardFrame } from '../utils/flyingCardMotion';

describe('Flying card motion', () => {
  test('follows exactly the same path as the original left/top animation', () => {
    const start = { startX: 335, startY: 171 };
    for (const [targetX, targetY, targetScale] of [[400, 325, 1], [65, 171, 0.65], [735, 171, 0.65], [400, 65, 0.65]]) {
      for (let i = 0; i <= 100; i++) {
        const p = i / 100;
        const frame = getFlyingCardFrame({ ...start, targetX, targetY, targetScale }, p);
        const oldX = start.startX + (targetX - start.startX) * p;
        const oldY = start.startY + (targetY - start.startY) * p + -35 * Math.sin(p * Math.PI);
        assert.ok(Math.abs(start.startX + frame.translateX - oldX) < 1e-9);
        assert.ok(Math.abs(start.startY + frame.translateY - oldY) < 1e-9);
        assert.ok(Math.abs(frame.scale - (1 + (targetScale - 1) * p)) < 1e-9);
        assert.ok(Math.abs(frame.rotation - (p * 24 - 12)) < 1e-9);
      }
    }
  });

  test('animates no layout properties and always lands, even if the animation is cancelled', () => {
    const source = fs.readFileSync(path.resolve(process.cwd(), 'src/components/FlyingCard.tsx'), 'utf8');
    const animated = source.slice(source.indexOf('useAnimatedStyle(() =>'), source.indexOf('return (\n    <Animated.View'));
    assert.ok(!/\b(left|top|width|height):/.test(animated));
    assert.ok(source.includes('setTimeout(land, duration + FLYING_CARD_FAILSAFE_EXTRA_MS)'));
    assert.ok(source.includes('if (hasLandedRef.current) return;'), 'a card must land only once');
  });
});
