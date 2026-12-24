// src/__tests__/directionArrows.test.ts - Play-direction arrows: free space, ring shape, direction and wiring
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ARROW_CORNERS,
  getArrowShape,
  getDirectionRing,
  getSideFlightLane,
  getTutorialBoxRight,
  GLOW_PADDING,
  MAT_GAP,
  RING_ROUNDNESS,
  type ArrowBox,
} from '../utils/directionArrowLayout';

const read = (file: string) => fs.readFileSync(path.join(process.cwd(), file), 'utf8');

const SCREENS: [number, number][] = [
  [568, 320], [640, 360], [667, 375], [732, 412], [780, 360], [800, 360], [844, 390], [873, 393],
  [915, 412], [932, 430], [960, 600], [1024, 600], [1024, 768], [1180, 820], [1280, 800], [1366, 1024],
];
const PLAYER_COUNTS = [2, 3, 4];

/** Everything the arrows must stay clear of, as left, top, right, bottom. Sizes as measured on screen. */
function getNoGoAreas(w: number, h: number, players: number, isTutorial: boolean) {
  const areas: Record<string, [number, number, number, number]> = {
    topBar: [0, 0, w, 42],
    pileMat: [w / 2 - 110, h / 2 - 87, w / 2 + 110, h / 2 + 67],
    // The table moves up a little while the "Play Pair" pill is showing
    pileMatWithPill: [w / 2 - 110, h / 2 - 111, w / 2 + 110, h / 2 + 43],
    pairPill: [w / 2 - 130, h - 158, w / 2 + 130, h - 112],
    // Widest hand, with cards lifted
    hand: [Math.min(96, w / 2 - 110), h - 112, Math.max(w - 96, w / 2 + 110), h],
    nameBadge: [0, h - 58, 190, h],
    rivalAndPass: [w - 95, h - 112, w, h],
    tauntMessages: [w - 95 - 260, 42, w - 95, 127],
  };
  if (players !== 3) areas.topSeat = [w / 2 - 170, 0, w / 2 + 170, 122];
  if (players !== 2) {
    areas.leftSeat = [0, 40, 100, h];
    areas.rightSeat = [w - 100, 40, w, h];
  }
  if (isTutorial) areas.helpBox = [12, 48, getTutorialBoxRight(w), h];
  return areas;
}

const touches = (b: ArrowBox, [l, t, r, bottom]: [number, number, number, number]) =>
  b.left < r && b.left + b.width > l && b.top < bottom && b.top + b.height > t;

describe('Play-direction arrows', () => {
  test('never overlap a no-go area or each other on any landscape screen', () => {
    for (const [width, height] of SCREENS) {
      for (const players of PLAYER_COUNTS) {
        for (const isTutorial of players === 2 ? [false, true] : [false]) {
          const { boxes } = getDirectionRing({ width, height, hasSideSeats: players !== 2, isTutorial });
          const label = `${width}x${height}, ${players} players${isTutorial ? ', tutorial' : ''}`;
          const shown = ARROW_CORNERS.filter((corner) => boxes[corner]);
          for (const corner of shown) {
            const box = boxes[corner]!;
            for (const [name, area] of Object.entries(getNoGoAreas(width, height, players, isTutorial))) {
              assert.ok(!touches(box, area), `${corner} arrow touches ${name} at ${label}`);
            }
            for (const other of shown) {
              if (other === corner) continue;
              const o = boxes[other]!;
              assert.ok(!touches(box, [o.left, o.top, o.left + o.width, o.top + o.height]), label);
            }
          }
          if (!isTutorial) assert.strictEqual(shown.length, 4, `all four arrows show at ${label}`);
          assert.ok(boxes.topRight && boxes.bottomRight, label);
          assert.strictEqual(boxes.topLeft === null, boxes.bottomLeft === null, `left pair at ${label}`);
        }
      }
    }
  });

  test('keep at least 12 units clear of the mat, draw deck and pile, evenly on both sides', () => {
    assert.ok(MAT_GAP >= 12);
    for (const [width, height] of SCREENS) {
      for (const hasSideSeats of [true, false]) {
        const { boxes } = getDirectionRing({ width, height, hasSideSeats, isTutorial: false });
        const { topLeft, topRight, bottomRight, bottomLeft } = boxes;
        for (const [left, right] of [[topLeft!, topRight!], [bottomLeft!, bottomRight!]]) {
          const leftGap = width / 2 - 110 - (left.left + left.width);
          const rightGap = right.left - (width / 2 + 110);
          assert.ok(leftGap >= 12, `gap ${leftGap} at ${width}x${height}`);
          assert.ok(Math.abs(leftGap - rightGap) < 1e-6);
          assert.deepStrictEqual([left.top, left.width, left.height], [right.top, right.width, right.height]);
        }
      }
    }
  });

  test('are slimmer and shorter than the first version but still easy to see on phones', () => {
    for (const hasSideSeats of [true, false]) {
      for (const [width, height, minWidth] of [[800, 360, 95], [640, 360, 75]]) {
        const { boxes } = getDirectionRing({ width, height, hasSideSeats, isTutorial: false });
        for (const box of Object.values(boxes)) {
          assert.ok(box!.width >= minWidth && box!.width < 146 && box!.height >= 54 && box!.height <= 59);
        }
      }
    }
  });

  test('all four arcs follow one oval around the pile, in both directions', () => {
    for (const [width, height] of SCREENS) {
      const { boxes, center } = getDirectionRing({ width, height, hasSideSeats: true, isTutorial: false });
      const points = ARROW_CORNERS.flatMap((corner) =>
        ([1, -1] as const).flatMap((direction) => {
          const box = boxes[corner]!;
          return getArrowShape(corner, direction, box, center).arc.map((p) => ({
            x: Math.abs(box.left + p.x - center.x) ** RING_ROUNDNESS,
            y: Math.abs(box.top + p.y - center.y) ** RING_ROUNDNESS,
          }));
        })
      );
      // (x/a)^n + (y/b)^n = 1 solved from two points must hold for every other one
      const outer = points.reduce((a, b) => (b.x > a.x ? b : a));
      const inner = points.reduce((a, b) => (b.x < a.x ? b : a));
      const d = outer.x * inner.y - inner.x * outer.y;
      const u = (inner.y - outer.y) / d;
      const v = (outer.x - inner.x) / d;
      assert.ok(u > 0 && v > 0, `${width}x${height}`);
      for (const p of points) assert.ok(Math.abs(p.x * u + p.y * v - 1) < 1e-6, `${width}x${height}`);
      // Each arc clearly turns, so the four read as a ring instead of straight arrows
      const { arc } = getArrowShape('topLeft', 1, boxes.topLeft!, center);
      const heading = (a: number, b: number) =>
        (Math.atan2(arc[a].y - arc[b].y, arc[b].x - arc[a].x) * 180) / Math.PI;
      const last = arc.length - 1;
      // On tablets the ring is larger, so each arc covers a smaller part of it
      const minTurn = height < 700 ? 35 : 20;
      assert.ok(heading(0, 1) - heading(last - 1, last) >= minTurn, `${width}x${height} turns too little`);
      assert.ok(Math.abs(center.x - width / 2) < 1e-6);
      assert.ok(Math.abs(center.y - (height / 2 - 10)) <= 34, `ring centre at ${width}x${height}`);
    }
  });

  test('tablets also leave the side players card flights free', () => {
    for (const [width, height] of [[1024, 768], [1280, 800], [1366, 1024]]) {
      const lane = getSideFlightLane(height);
      for (const box of Object.values(getDirectionRing({ width, height, hasSideSeats: true, isTutorial: false }).boxes)) {
        assert.ok(box!.top + box!.height <= lane.top || box!.top >= lane.bottom);
      }
    }
  });

  test('nothing is drawn before the table is measured or while the phone is still upright', () => {
    for (const [width, height] of [[0, 0], [360, 800]]) {
      const { boxes } = getDirectionRing({ width, height, hasSideSeats: true, isTutorial: false });
      assert.deepStrictEqual(Object.values(boxes), [null, null, null, null]);
    }
  });

  test('every arrow, with its rim and glow, stays inside its box and points along the play direction', () => {
    const clockwise = {
      topLeft: { x: 1, y: -1 },
      topRight: { x: 1, y: 1 },
      bottomRight: { x: -1, y: 1 },
      bottomLeft: { x: -1, y: -1 },
    };
    for (const [width, height] of SCREENS) {
      for (const hasSideSeats of [true, false]) {
        const { boxes, center } = getDirectionRing({ width, height, hasSideSeats, isTutorial: false });
        for (const corner of ARROW_CORNERS) {
          const box = boxes[corner]!;
          for (const direction of [1, -1] as const) {
            const label = `${corner} ${direction} at ${width}x${height}`;
            const { outline, radius, arc, head } = getArrowShape(corner, direction, box, center);
            const reach = radius + GLOW_PADDING - 0.5;
            for (const p of outline) {
              assert.ok(p.x - reach >= 0 && p.x + reach <= box.width, label);
              assert.ok(p.y - reach >= 0 && p.y + reach <= box.height, label);
            }
            const tail = arc[0];
            assert.strictEqual(Math.sign(head.x - tail.x), clockwise[corner].x * direction, label);
            assert.strictEqual(Math.sign(head.y - tail.y), clockwise[corner].y * direction, label);
          }
        }
      }
    }
  });

  test('sit above the scenery, below the snow and all cards, ignore touches and respect reduce motion', () => {
    const arrows = read('src/components/DirectionArrows.tsx');
    assert.match(arrows, /pointerEvents="none"/);
    assert.match(arrows, /useReducedMotion\(\)/);
    assert.doesNotMatch(arrows, /setTimeout|setInterval|zIndex|elevation|runOnJS/);
    assert.doesNotMatch(arrows, /adService|supabase|gameEngine|commitGameState/i);

    const game = read('src/screens/GameScreen.tsx');
    const arrowsAt = game.indexOf('<DirectionArrows');
    assert.ok(arrowsAt > game.indexOf('style={styles.scenicOverlay}'));
    assert.ok(arrowsAt < game.indexOf('<SnowfallOverlay'));
    assert.ok(arrowsAt < game.indexOf('<View style={styles.container}>'));
    assert.match(game, /<DirectionArrows\s+direction=\{gameState\.direction\}/);
    assert.doesNotMatch(game, /orbitChevron|turnDirectionRing|directionFlipAnim/);
  });
});
