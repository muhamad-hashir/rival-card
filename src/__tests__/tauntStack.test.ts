// src/__tests__/tauntStack.test.ts - Emotes stack up instead of replacing each other
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addTauntToStack,
  FULL_TAUNT_ROW_HEIGHT,
  getTauntRowSize,
  MAX_VISIBLE_TAUNTS,
} from '../utils/tauntStack';
import { TAUNTS_BOTTOM } from '../utils/directionArrowLayout';

const taunt = (id: string, senderId: string) => ({ id, senderId });
const stackOf = (...taunts: { id: string; senderId: string }[]) =>
  taunts.reduce<{ id: string; senderId: string }[]>((stack, t) => addTauntToStack(stack, t), []);
const ids = (stack: { id: string }[]) => stack.map((t) => t.id).join('');

describe('Emote stack', () => {
  test('all four players stay visible together, oldest on top', () => {
    assert.strictEqual(ids(stackOf(taunt('a', '1'), taunt('b', '2'), taunt('c', '3'), taunt('d', '4'))), 'abcd');
  });

  test('a player sending many never pushes out the only emote of someone else', () => {
    const stack = stackOf(taunt('a', '1'), taunt('b', '2'), taunt('c', '2'), taunt('d', '2'), taunt('e', '2'), taunt('f', '3'));
    assert.strictEqual(ids(stack), 'adef');
    assert.strictEqual(stack.length, MAX_VISIBLE_TAUNTS);
  });

  test('the same emote arriving twice is shown once', () => {
    assert.strictEqual(ids(stackOf(taunt('a', '1'), taunt('b', '2'), taunt('a', '1'))), 'ba');
  });

  test('any number of floors ends above the arrow ring and below the top bar', () => {
    // The Taunts button starts 7 below the top of the table
    for (let count = 1; count <= MAX_VISIBLE_TAUNTS; count++) {
      const { top, gap, height, avatar, emojiSize } = getTauntRowSize(count);
      const row = height ?? FULL_TAUNT_ROW_HEIGHT;
      assert.ok(7 + top >= 38, `${count} floors start below the top bar`);
      assert.ok(7 + top + count * row + (count - 1) * gap <= TAUNTS_BOTTOM, `${count} floors`);
      assert.ok(avatar <= row - 3 && emojiSize + 4 <= row - 3, `${count} floors fit their content`);
    }
  });
});
