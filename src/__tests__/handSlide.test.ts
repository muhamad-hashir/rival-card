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

  test('shared anchors are centred by the parent, never by a percentage', () => {
    // Native resolves `left: '50%'` against the width inside the parent's padding, browsers do not
    const styleBlock = (file: string, name: string) => {
      const source = read(file);
      const start = source.indexOf(`  ${name}: {`);
      assert.ok(start > 0, `${name} exists`);
      return source.slice(start, source.indexOf('\n  },', start));
    };
    for (const block of [
      styleBlock('src/components/DraggableCard.tsx', 'cardContainer'),
      styleBlock('src/components/DiscardPile.tsx', 'aboveDeckAnchor'),
    ]) {
      assert.ok(block.includes("position: 'absolute'"));
      assert.ok(!/\b(left|right|start|end|margin\w*):/.test(block));
      assert.ok(!block.includes('%'));
    }
    assert.ok(styleBlock('src/screens/GameScreen.tsx', 'handScrollList').includes("justifyContent: 'center'"));
    const arena = styleBlock('src/screens/GameScreen.tsx', 'arenaSection');
    assert.ok(arena.includes("justifyContent: 'center'") && arena.includes("alignItems: 'center'"));
  });
});
