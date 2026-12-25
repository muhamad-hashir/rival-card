// src/utils/directionArrowLayout.ts - The ring of four play-direction arcs around the pile
//
// The arcs share one flattened circle (an oval). It is open at the top and bottom, where the top player and the
// hand are, and at the sides between the upper and the lower arcs.
//
// Every number describes something on GameScreen that the arrows must stay clear of. If one of those
// moves or grows, change it here too: directionArrows.test.ts checks the result on many screen sizes.
import { HAND_TRAY_HEIGHT } from './boardLayout';

export type ArrowCorner = 'topLeft' | 'topRight' | 'bottomRight' | 'bottomLeft';
/** In clockwise play order, starting at the top left. */
export const ARROW_CORNERS: readonly ArrowCorner[] = ['topLeft', 'topRight', 'bottomRight', 'bottomLeft'];

export interface ArrowBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface ArrowLayoutInput {
  /** Size of the game table area, not of the whole phone screen. */
  width: number;
  height: number;
  hasSideSeats: boolean;
  isTutorial: boolean;
}

/** Side seats: 14 from the edge and 86 wide. */
export const SIDE_SEAT_EDGE = 100;
/** Half of the dark mat that holds the draw deck, the pile and the pile effects. */
export const MAT_HALF_WIDTH = 110;
/** Half of the "Play Pair" pill, which floats just above the hand. */
export const PAIR_PILL_HALF_WIDTH = 131;
/** Stacked taunt messages (see tauntStack.ts) end here; the top bar and the top seat end higher up. */
export const TAUNTS_BOTTOM = 127;
/** Tutorial help box: 12 from the left, 214 wide but at most 31% of the table. */
export const TUTORIAL_BOX_LEFT = 12;
export const getTutorialBoxRight = (width: number) => TUTORIAL_BOX_LEFT + Math.min(214, width * 0.31);

/** Clear space kept between the arcs and the mat, which holds the draw deck and the pile. */
export const MAT_GAP = 12;
const SEAT_GAP = 8;
const EDGE_MARGIN = 16;
const ROW_GAP = 4;
const MAX_HEIGHT = 84;
const MAX_ASPECT = 1.85;
/** Anything smaller would not read as an arrow. */
const MIN_WIDTH = 40;
const MIN_HEIGHT = 30;

/** Heights that cards cross on their way between the table centre and the side seats. */
export function getSideFlightLane(height: number): { top: number; bottom: number } {
  return { top: height * 0.44 - 105, bottom: height / 2 - 10 + 90 };
}

export interface ArrowRing {
  /** Middle of the oval all four arcs follow. */
  center: Point;
  /** A corner is null when there is no room for a readable arc. */
  boxes: Record<ArrowCorner, ArrowBox | null>;
}

export function getDirectionRing(input: ArrowLayoutInput): ArrowRing {
  const { width, height, hasSideSeats, isTutorial } = input;
  const top = TAUNTS_BOTTOM + 1;
  const bottom = height - HAND_TRAY_HEIGHT - 1;
  const lane = getSideFlightLane(height);

  let rowHeight = Math.min(MAX_HEIGHT, (bottom - top - ROW_GAP) / 2);
  // The table centre sits 10 above the middle of the screen
  const reach = rowHeight + ROW_GAP / 2;
  const middle = Math.max(top + reach, Math.min(bottom - reach, height / 2 - 10));
  let upperBottom = middle - ROW_GAP / 2;
  let lowerTop = middle + ROW_GAP / 2;
  // Tall screens have room to leave the side players' card flights free as well
  const heightOutsideLane = Math.min(MAX_HEIGHT, lane.top - top, bottom - lane.bottom);
  if (heightOutsideLane >= 70) {
    rowHeight = heightOutsideLane;
    upperBottom = lane.top;
    lowerTop = lane.bottom;
  }

  const outerEdge = hasSideSeats ? SIDE_SEAT_EDGE + SEAT_GAP : EDGE_MARGIN;
  // The same on every corner, so the ring is the same shape left and right, top and bottom
  const inner = width / 2 - Math.max(MAT_HALF_WIDTH + MAT_GAP, PAIR_PILL_HALF_WIDTH + 1);
  const boxWidth = Math.min(inner - outerEdge, rowHeight * MAX_ASPECT);
  const hasRoom = boxWidth >= MIN_WIDTH && rowHeight >= MIN_HEIGHT;
  // The left pair shows whole beside the tutorial help box, or not at all
  const hasRoomLeft = hasRoom && (!isTutorial || inner - boxWidth >= getTutorialBoxRight(width) + SEAT_GAP);

  const place = (isLeft: boolean, isUpper: boolean): ArrowBox => ({
    left: isLeft ? inner - boxWidth : width - inner,
    top: isUpper ? upperBottom - rowHeight : lowerTop,
    width: boxWidth,
    height: rowHeight,
  });
  return {
    center: { x: width / 2, y: (upperBottom + lowerTop) / 2 },
    boxes: {
      topLeft: hasRoomLeft ? place(true, true) : null,
      topRight: hasRoom ? place(false, true) : null,
      bottomRight: hasRoom ? place(false, false) : null,
      bottomLeft: hasRoomLeft ? place(true, false) : null,
    },
  };
}

export interface Point {
  x: number;
  y: number;
}

export interface ArrowShape {
  /** Sharp outline; drawn with a round stroke of `radius` it becomes the puffy arrow. */
  outline: Point[];
  radius: number;
  /** Middle line of the whole arc, from tail to tip. */
  arc: Point[];
  /** Shine along the upper side of the body. */
  gloss: Point[];
  glossWidth: number;
  /** Middle of the arrow head. */
  head: Point;
  size: number;
}

/** Space kept inside the box for the dark rim and the glow around the arrow. */
export const GLOW_PADDING = 4.5;
const BODY_STEPS = 16;

type ArcPair = Record<'headInner' | 'headOuter', ArrowShape>;

/**
 * The arc for one corner, in the coordinates of its box. Clockwise arcs run up on the left and down
 * on the right.
 */
export function getArrowShape(
  corner: ArrowCorner,
  direction: 1 | -1,
  box: ArrowBox,
  center: Point
): ArrowShape {
  const isLeft = corner === 'topLeft' || corner === 'bottomLeft';
  const isUpper = corner === 'topLeft' || corner === 'topRight';
  const { width, height } = box;
  // Worked out as the top-left arc, then mirrored into its corner
  const pair = fitArcs(
    width,
    height,
    isLeft ? center.x - box.left : box.left + width - center.x,
    isUpper ? center.y - box.top : box.top + height - center.y
  );
  const shape = (isLeft === isUpper) === (direction === 1) ? pair.headInner : pair.headOuter;

  const mirror = (p: Point): Point => ({ x: isLeft ? p.x : width - p.x, y: isUpper ? p.y : height - p.y });
  const arc = shape.arc.map(mirror);
  const { size, radius } = shape;
  const gloss = arc.slice(2, BODY_STEPS - 1).map((p, i) => {
    const before = arc[i + 1];
    const after = arc[i + 3];
    const length = Math.hypot(after.x - before.x, after.y - before.y) || 1;
    const normal = { x: -(after.y - before.y) / length, y: (after.x - before.x) / length };
    const offset = size * 0.05 * (normal.y < 0 ? 1 : -1);
    return { x: p.x + normal.x * offset, y: p.y + normal.y * offset };
  });
  return {
    outline: shape.outline.map(mirror),
    radius,
    arc,
    gloss,
    glossWidth: size * 0.055,
    head: mirror(shape.head),
    size,
  };
}

interface ArcEnds {
  /** Distances from the ring centre to the end near the side of the table, and to the end near the pile. */
  outerX: number;
  outerY: number;
  innerX: number;
  innerY: number;
}

let lastFit: { key: string; pair: ArcPair } | null = null;

/** Both directions use the same oval, and each stays inside the box together with rim and glow. */
function fitArcs(width: number, height: number, centerX: number, centerY: number): ArcPair {
  const key = [width, height, centerX, centerY].join();
  if (lastFit?.key === key) return lastFit.pair;

  let pair!: ArcPair;
  for (let scale = 1; scale >= 0.4; scale -= 0.1) {
    const size = Math.min(height, width * 0.75) * scale;
    const pad = GLOW_PADDING + size * RADIUS;
    const ends: ArcEnds = {
      outerX: centerX - pad,
      outerY: centerY - height + pad,
      innerX: centerX - width + pad,
      innerY: centerY - pad,
    };
    for (let i = 0; i < 40; i++) {
      pair = {
        headInner: buildArc(true, ends, centerX, centerY, size),
        headOuter: buildArc(false, ends, centerX, centerY, size),
      };
      const points = [...pair.headInner.outline, ...pair.headOuter.outline];
      const xs = points.map((p) => p.x);
      const ys = points.map((p) => p.y);
      ends.outerX -= (pad - Math.min(...xs)) * 0.8;
      ends.innerX -= (width - pad - Math.max(...xs)) * 0.8;
      ends.innerY -= (pad - Math.min(...ys)) * 0.8;
      ends.outerY -= (height - pad - Math.max(...ys)) * 0.8;
    }
    // Thinner arcs until there is enough length left to read as one
    if (ends.outerX - ends.innerX >= width * 0.4 && ends.innerY - ends.outerY >= height * 0.4) break;
  }
  lastFit = { key, pair };
  return pair;
}

/**
 * 2 is a plain ellipse. The free space is so flat that its arcs would look almost straight; a little
 * more makes them turn down clearly at the sides.
 */
export const RING_ROUNDNESS = 3.4;
/** Corner rounding, as a share of the arc's size. */
const RADIUS = 0.07;

function buildArc(headIsInner: boolean, ends: ArcEnds, centerX: number, centerY: number, size: number): ArrowShape {
  // The one oval around the centre that passes through both ends: (x/a)^n + (y/b)^n = 1
  const n = RING_ROUNDNESS;
  const [ox, oy, ix, iy] = [ends.outerX, ends.outerY, ends.innerX, ends.innerY].map((v) => Math.max(1, v) ** n);
  const d = Math.max(1, ox * iy - ix * oy);
  const radiusX = (d / Math.max(1, iy - oy)) ** (1 / n);
  const radiusY = (d / Math.max(1, ox - ix)) ** (1 / n);
  const angleOf = (x: number, y: number) => Math.atan2((y / radiusY) ** (n / 2), (x / radiusX) ** (n / 2));
  const outerAngle = angleOf(Math.max(1, ends.outerX), Math.max(1, ends.outerY));
  const innerAngle = angleOf(Math.max(1, ends.innerX), Math.max(1, ends.innerY));
  const [from, to] = headIsInner ? [outerAngle, innerAngle] : [innerAngle, outerAngle];
  const at = (t: number): Point => {
    const angle = from + (to - from) * t;
    return {
      x: centerX - radiusX * Math.cos(angle) ** (2 / n),
      y: centerY - radiusY * Math.sin(angle) ** (2 / n),
    };
  };

  const tip = at(1);
  let neck = 1;
  while (neck > 0.3 && Math.hypot(at(neck).x - tip.x, at(neck).y - tip.y) < size * 0.33) neck -= 0.01;
  const radius = size * RADIUS;
  const spine = Array.from({ length: BODY_STEPS + 1 }, (_, i) => {
    const t = (neck * i) / BODY_STEPS;
    const a = at(t - 0.01);
    const b = at(t + 0.01);
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return {
      point: at(t),
      normal: { x: -(b.y - a.y) / length, y: (b.x - a.x) / length },
      half: size * (0.05 + (0.03 * i) / BODY_STEPS),
    };
  });
  const base = spine[BODY_STEPS].point;
  const length = Math.hypot(tip.x - base.x, tip.y - base.y) || 1;
  const forward = { x: (tip.x - base.x) / length, y: (tip.y - base.y) / length };
  const barb = (side: 1 | -1): Point => ({
    x: base.x - forward.y * side * size * 0.21 - forward.x * radius * 0.6,
    y: base.y + forward.x * side * size * 0.21 - forward.y * radius * 0.6,
  });
  const edge = (side: 1 | -1) =>
    spine.map(({ point, normal, half }) => ({
      x: point.x + normal.x * half * side,
      y: point.y + normal.y * half * side,
    }));
  return {
    outline: [...edge(1), barb(1), tip, barb(-1), ...edge(-1).reverse()],
    radius,
    arc: [...spine.map((s) => s.point), tip],
    gloss: [],
    glossWidth: 0,
    head: { x: (base.x * 1.6 + tip.x) / 2.6, y: (base.y * 1.6 + tip.y) / 2.6 },
    size,
  };
}
