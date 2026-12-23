// src/__tests__/pileEffects.test.ts - Landing effects match the card, stay short and respect haptics settings
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createGame } from '../gameEngine';
import { COLOR_PULSE_MS, getPileEffects, PILE_SHAKE_OFFSETS, PILE_SHAKE_STEP_MS, SKIP_STAMP_MS } from '../utils/pileEffects';
import { FINAL_CARD_REVEAL_DELAY_MS } from '../utils/matchEndPacing';
import { PLAYED_CARD_FLIGHT_FAILSAFE_MS } from '../utils/playedCardFlight';

const read = (file: string) => fs.readFileSync(path.resolve(process.cwd(), file), 'utf8');

describe('Discard pile landing effects', () => {
  test('every card in the deck gets the right effects', () => {
    const game = createGame([{ id: 'a', name: 'A', isBot: false }, { id: 'b', name: 'B', isBot: true }], 'vs_bot');
    const cards = [...game.deck, ...game.discardPile, ...game.players.flatMap((p) => p.hand)];
    const seen = new Set<string>();
    for (const card of cards) {
      const effects = getPileEffects(card);
      assert.equal(effects.shake, ['draw2', 'wild_draw4'].includes(card.value), card.value);
      assert.equal(effects.skipStamp, card.value === 'skip', card.value);
      assert.equal(effects.colorPulse, card.color === 'wild', card.value);
      seen.add(card.value);
    }
    for (const value of ['draw2', 'wild_draw4', 'skip', 'wild']) assert.ok(seen.has(value), value);
    assert.deepEqual(getPileEffects(undefined), { shake: false, skipStamp: false, colorPulse: false });
  });

  test('effects finish well inside the final card reveal and the pile ends centred', () => {
    const longest = Math.max(SKIP_STAMP_MS, COLOR_PULSE_MS, PILE_SHAKE_OFFSETS.length * PILE_SHAKE_STEP_MS);
    assert.ok(PLAYED_CARD_FLIGHT_FAILSAFE_MS + longest < FINAL_CARD_REVEAL_DELAY_MS / 2);
    assert.equal(PILE_SHAKE_OFFSETS[PILE_SHAKE_OFFSETS.length - 1], 0);
  });

  test('vibrations go through hapticsService, which the settings switch controls', () => {
    for (const file of ['src/components/DiscardPile.tsx', 'src/components/PileEffects.tsx', 'src/components/MatchRewardCountUp.tsx']) {
      assert.ok(!/expo-haptics|Vibration/.test(read(file)), file);
    }
    assert.ok(read('src/services/settingsService.ts').includes('hapticsService.setEnabled(settings.hapticsEnabled)'));
  });
});
