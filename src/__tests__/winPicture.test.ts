// src/__tests__/winPicture.test.ts - The picture a winner can share: who gets it, and what stands on it
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createGame } from '../gameEngine';
import type { SeriesState } from '../types';
import { createInitialSeriesState, recordSeriesRoundResult } from '../utils/seriesEngine';
import { getMatchWinPicture, getSeriesWinPicture } from '../utils/winPicture';

const seats = ['a', 'b', 'c'].map((id) => ({ id, name: `Name ${id}`, avatarId: 'panda', isBot: false }));

/** Friends' room in which these players won, one match after the other. */
function playSeries(winners: string[], totalMatches = 5) {
  let series: SeriesState = createInitialSeriesState(seats, 'a', totalMatches);
  winners.forEach((id, index) => {
    const game = createGame(seats, 'multiplayer');
    const players = game.players.map((p) => (p.id === id ? { ...p, hand: [] } : p));
    const winner = players.find((p) => p.id === id)!;
    const over = { ...game, players, winner, isGameOver: true, seriesState: { ...series, currentMatchNumber: index + 1 } };
    series = recordSeriesRoundResult(over).seriesState!;
  });
  const last = winners[winners.length - 1];
  return { series, winner: createGame(seats, 'multiplayer').players.find((p) => p.id === last)! };
}

describe('The picture of a match', () => {
  const { players } = createGame(seats, 'multiplayer');
  const table = [{ ...players[1], hand: [] }, { ...players[0], hand: players[0].hand.slice(0, 1) }, players[2]];

  test('only the winner gets it', () => {
    assert.ok(getMatchWinPicture(table[0], table, 'b'));
    assert.equal(getMatchWinPicture(table[0], table, 'a'), null);
    assert.equal(getMatchWinPicture(table[0], table, undefined), null);
    assert.equal(getMatchWinPicture(null, table, 'b'), null);
  });

  test('it shows everybody in the order of the standings', () => {
    const { winner, rows } = getMatchWinPicture(table[0], table, 'b')!;
    assert.equal(winner.name, 'Name b');
    assert.deepEqual(rows.map(({ id, detail }) => [id, detail]), [['b', 'WINNER'], ['a', '1 card left'], ['c', '7 cards left']]);
  });
});

describe("The picture of a friends' room", () => {
  test('after a match only its winner gets it, with the points of the series', () => {
    const { series, winner } = playSeries(['a', 'b']);
    const picture = getSeriesWinPicture(series, winner, 'b')!;
    assert.equal(picture.headline, 'WON MATCH 2 OF 5!');
    assert.equal(picture.rows.length, 3);
    assert.match(picture.rows[0].detail, /^\d+ pts$/);
    assert.equal(getSeriesWinPicture(series, winner, 'a'), null, 'also when this player leads the series');
    assert.equal(getSeriesWinPicture(series, winner, 'c'), null);
  });

  test('after the last match only the champion gets it, not the winner of that match', () => {
    const { series, winner } = playSeries(['a', 'a', 'b'], 3);
    assert.equal(getSeriesWinPicture(series, winner, 'a')!.headline, 'SERIES CHAMPION!');
    assert.equal(getSeriesWinPicture(series, winner, 'b'), null);
  });

  test('nobody is champion because the others left', () => {
    const { series, winner } = playSeries(['a']);
    assert.equal(getSeriesWinPicture({ ...series, seriesEndedEarly: true }, winner, 'a'), null);
  });
});

describe('Sharing', () => {
  const read = (file: string) => fs.readFileSync(file, 'utf8');

  test('the picture names the game and Google Play, and keeps its size on every phone', () => {
    const picture = read('src/components/WinPicture.tsx');
    assert.match(picture, /PLAY RIVAL CARD/);
    assert.match(picture, /Available on Google Play/);
    assert.equal(picture.split('<Text ').length, picture.split('allowFontScaling={false}').length);
  });

  test('both windows show the button only when there is a picture', () => {
    for (const file of ['GameOverModal', 'PrivateSeriesModal']) {
      assert.match(read(`src/components/${file}.tsx`), /\{winPicture && <ShareWinButton/);
      assert.match(read(`src/components/${file}.tsx`), /\{isSharingWin && winPicture && \(\s+<ShareWinOverlay/);
    }
  });

  test('no photo permission is needed', () => {
    assert.doesNotMatch(read('app.json') + read('package.json'), /media-library|READ_MEDIA|EXTERNAL_STORAGE/);
  });
});
