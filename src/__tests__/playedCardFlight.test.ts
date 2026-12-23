// src/__tests__/playedCardFlight.test.ts - Played card flight must mirror saved state and never affect it
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createGame, isValidMove, playCard, playerDrawCard, playerPassTurn, resolvePendingDraw } from '../gameEngine';
import type { Card, GameState, Player } from '../types';
import {
  advancePileView,
  getFlightPath,
  getFlightStart,
  getPlayedCardFrame,
  LANDING_BOUNCE,
  PILE_TOP_ROTATION,
  PLAYED_CARD_FLIGHT_MS,
  settledPileView,
} from '../utils/playedCardFlight';
import type { PileInput } from '../utils/playedCardFlight';

const card = (id: string, color: Card['color'] = 'red', value: Card['value'] = '5'): Card =>
  ({ id, color, value }) as Card;
const player = (id: string, hand: Card[]): Player => ({ id, name: id, hand, isBot: id !== 'me' }) as Player;
const input = (over: Partial<PileInput>): PileInput => ({
  discardPile: [card('start')],
  activeColor: 'red',
  players: [player('me', [card('a'), card('b')]), player('l', [card('c')]), player('t', [card('d')]), player('r', [card('e')])],
  isDealing: false,
  isGameOver: false,
  seats: { bottomId: 'me', leftId: 'l', rightId: 'r' },
  ...over,
});
const ids = (cards: Card[]) => cards.map((c) => c.id);

describe('Played card flight', () => {
  test('flies from the seat of whoever held the card', () => {
    const before = settledPileView(input({}));
    for (const [cardId, seat] of [['b', 'bottom'], ['c', 'left'], ['d', 'top'], ['e', 'right']]) {
      const view = advancePileView(before, input({ discardPile: [card('start'), card(cardId)] }));
      assert.equal(view.flight?.id, cardId);
      assert.equal(view.flight?.seat, seat);
      assert.deepEqual(ids(view.layers), ['start'], 'old pile stays visible until landing');
    }
  });

  test('a play during a flight settles the earlier card and flies the new one', () => {
    const first = advancePileView(settledPileView(input({})), input({ discardPile: [card('start'), card('c')] }));
    const second = advancePileView(first, input({ discardPile: [card('start'), card('c'), card('d')] }));
    assert.deepEqual(ids(second.layers), ['start', 'c']);
    assert.equal(second.flight?.id, 'd');
  });

  test('pair plays fly both cards; draws and passes fly nothing', () => {
    const before = settledPileView(input({}));
    const pair = advancePileView(before, input({ discardPile: [card('start'), card('a'), card('b')] }));
    assert.deepEqual(ids(pair.flight!.cards), ['a', 'b']);
    assert.equal(advancePileView(before, input({ players: [...input({}).players] })).flight, null);
  });

  test('new matches and deals never animate, even when card ids repeat', () => {
    const next = { discardPile: [card('a')] };
    assert.equal(advancePileView(settledPileView(input({ isGameOver: true })), input(next)).flight, null);
    assert.equal(advancePileView(settledPileView(input({})), input({ ...next, isDealing: true })).flight, null);
  });

  test('a dragged card starts where it was let go, but only right after release', () => {
    const { flight } = advancePileView(settledPileView(input({})), input({ discardPile: [card('start'), card('a')] }));
    const win = { width: 800, height: 400 };
    const release = { cardId: 'a', x: 30, y: -80, at: 1000 };
    const slot = getFlightStart(flight!, win, { x: 400, y: 180 }, null);
    const dragged = getFlightStart(flight!, win, { x: 400, y: 180 }, release, 1050);
    assert.deepEqual([dragged.x - slot.x, dragged.y - slot.y], [30, -80]);
    assert.deepEqual(getFlightStart(flight!, win, { x: 400, y: 180 }, release, 9000), slot);
  });

  test('flights are curved, lifted and end exactly on the pile, with a different feel per seat', () => {
    const starts = {
      bottom: { x: -40, y: 160, scale: 0.8, rotation: 0 },
      top: { x: 0, y: -120, scale: 0.6, rotation: 14 },
      left: { x: -357, y: 0, scale: 0.6, rotation: -18 },
      right: { x: 357, y: 0, scale: 0.6, rotation: 18 },
    } as const;
    const middles = new Set<string>();
    for (const seat of ['bottom', 'top', 'left', 'right'] as const) {
      const start = starts[seat];
      const path = getFlightPath(seat, start);
      const first = getPlayedCardFrame(path, 0);
      assert.deepEqual(
        [first.translateX, first.translateY, first.scale, first.rotation, first.shadowOpacity],
        [start.x, start.y, start.scale, start.rotation, 0]
      );
      const last = getPlayedCardFrame(path, 1);
      assert.ok(Math.abs(last.translateX) + Math.abs(last.translateY) === 0);
      assert.deepEqual([last.scale, last.rotation, last.shadowOpacity], [1, PILE_TOP_ROTATION, 0]);

      let biggest = 0;
      let darkest = 0;
      let widest = 0;
      for (let i = 0; i <= 50; i++) {
        const frame = getPlayedCardFrame(path, i / 50);
        biggest = Math.max(biggest, frame.scale);
        darkest = Math.max(darkest, frame.shadowOpacity);
        const offLine = Math.abs(frame.translateX * start.y - frame.translateY * start.x) / Math.hypot(start.x, start.y);
        widest = Math.max(widest, offLine);
      }
      assert.ok(biggest > 1.05 && biggest < 1.2, `${seat} lifts slightly: ${biggest}`);
      assert.ok(darkest > 0.95);
      assert.ok(widest > 12 && widest <= 40.001, `${seat} arc: ${widest}`);
      middles.add(`${Math.sign(Math.round(path.arcX))},${Math.sign(Math.round(path.arcY))},${path.twist}`);
    }
    assert.equal(middles.size, 4);
  });

  test('flight and landing bounce together stay within 0.4 seconds', () => {
    const bounceMs = LANDING_BOUNCE.reduce((total, step) => total + step.ms, 0);
    assert.ok(PLAYED_CARD_FLIGHT_MS + bounceMs >= 300 && PLAYED_CARD_FLIGHT_MS + bounceMs <= 400);
    assert.equal(LANDING_BOUNCE[LANDING_BOUNCE.length - 1].scale, 1);
  });

  test('stays in sync through 40 full games with no flight ever finishing', () => {
    let plays = 0;
    for (let g = 0; g < 40; g++) {
      const names = ['p1', 'p2', 'p3', 'p4'].slice(0, 2 + (g % 3));
      let state: GameState = createGame(names.map((id) => ({ id, name: id, isBot: true })), 'vs_bot', { allowStacking: true });
      const toInput = (s: GameState): PileInput =>
        input({ discardPile: s.discardPile, activeColor: s.activeColor, players: s.players, isGameOver: s.isGameOver });
      let view = settledPileView(toInput(state));
      for (let turn = 0; turn < 400 && !state.isGameOver && !state.pendingDefense; turn++) {
        const current = state.players[state.currentTurnIndex];
        const top = state.discardPile[state.discardPile.length - 1];
        const playable = current.hand.find((c) => isValidMove(c, top, state.activeColor, state.pendingDrawCount || 0));
        const before = state;
        if (playable) state = playCard(state, current.id, playable.id, { chosenColor: 'blue' });
        else if ((state.pendingDrawCount || 0) > 0) state = resolvePendingDraw(state, current.id);
        else state = state.hasDrawnThisTurn ? playerPassTurn(state, current.id) : playerDrawCard(state, current.id);

        const snapshot = JSON.stringify(state);
        view = advancePileView(view, toInput(state));
        assert.equal(JSON.stringify(state), snapshot, 'the view must never change game state');
        const newTop = state.discardPile[state.discardPile.length - 1];
        if (playable) {
          plays++;
          assert.equal(view.flight?.id, newTop.id);
          assert.deepEqual(ids(view.layers), ids(before.discardPile.slice(-3)));
        }
        assert.deepEqual(ids(settledPileView(view.input).layers), ids(state.discardPile.slice(-3)));
      }
    }
    assert.ok(plays > 400, `expected many plays, got ${plays}`);
  });

  test('the pile has no access to turns, saving, rewards or ads', () => {
    for (const file of [
      'src/components/DiscardPile.tsx',
      'src/components/PileEffects.tsx',
      'src/utils/playedCardFlight.ts',
      'src/utils/pileEffects.ts',
    ]) {
      const source = fs.readFileSync(path.resolve(process.cwd(), file), 'utf8');
      // Vibration is the one service the pile may use
      const imports = (source.match(/from '[^']+'/g) ?? [])
        .filter((line) => !line.endsWith("/services/hapticsService'"))
        .join(' ');
      assert.ok(!/services|gameEngine|supabase/i.test(imports), `${file} must stay display-only`);
    }
  });
});
