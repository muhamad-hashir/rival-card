// src/__tests__/handSlide.test.ts - Hand cards keep their old places and slide by transform only
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getCardOverlapMargin, getHandSlotX, getHandSpanWidth, HAND_CARD_WIDTH } from '../utils/boardLayout';

const read = (file: string) => fs.readFileSync(path.resolve(process.cwd(), file), 'utf8');

describe('Hand cards slide together', () => {
  test('slots match where a centred row of overlapping cards would sit', () => {
    for (const width of [568, 640, 800, 932]) {
      for (let count = 1; count <= 20; count++) {
        for (const margin of [getCardOverlapMargin(count, width), -8, -20]) {
          const span = getHandSpanWidth(count, margin);
          for (let index = 0; index < count; index++) {
            const rowLeft = -span / 2 + index * (HAND_CARD_WIDTH + margin);
            const slotLeft = getHandSlotX(index, count, margin) - HAND_CARD_WIDTH / 2;
            assert.ok(Math.abs(rowLeft - slotLeft) < 1e-9, `${count} cards, index ${index}`);
          }
        }
      }
    }
  });

  test('slides by transform, only after a play, and leaves dragging independent', () => {
    const source = read('src/components/DraggableCard.tsx');
    assert.ok(source.includes('translateX: slideX.value + translateX.value'));
    assert.ok(source.includes('handSize < previousHandSizeRef.current'));
    assert.ok(!/LayoutAnimation|layout=\{/.test(source));
    const animated = source.slice(source.indexOf('useAnimatedStyle(() =>'), source.indexOf('return (\n    <GestureDetector'));
    assert.ok(!/\b(width|height|left|top|margin\w*):/.test(animated));
    // Only the drag offset may feed the gestures
    const gestures = source.slice(source.indexOf('Gesture.Pan()'), source.indexOf('Gesture.Race('));
    assert.ok(!gestures.includes('slideX'));
  });
});
