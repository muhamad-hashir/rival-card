// src/utils/snowfall.ts - Season dates, flake counts and flake layout for the festive snowfall

/** Snow shows from `start` to `end`, both days included, by the phone's own date. Months are 1-12. */
export const SNOW_SEASON = {
  start: { month: 12, day: 15 },
  end: { month: 1, day: 30 },
} as const;

export type SnowScene = 'home' | 'game';

/**
 * How many flakes exist. Change the snow amount here. Use multiples of FLAKES_PER_CLUSTER: each
 * cluster is one moving view, so a third of these numbers is what the phone has to animate.
 * About 85% are on screen at once on home and 75% on the table; the rest are just off the edges.
 */
export const FLAKE_COUNTS: Record<SnowScene, { standard: number; lowEnd: number }> = {
  home: { standard: 78, lowEnd: 39 },
  game: { standard: 60, lowEnd: 30 },
};

export const FLAKES_PER_CLUSTER = 3;
/** Width and height of a cluster in dp. It starts and ends fully off screen. */
export const CLUSTER_SIZE = 96;

/** Colours of the plain dots. assets/effects/snowflake.png has the same blue outline baked in. */
export const DOT_COLORS = { fill: '#E3F1FD', outline: '#3F6796' } as const;

export function isSnowSeason(date: Date): boolean {
  const today = (date.getMonth() + 1) * 100 + date.getDate();
  const start = SNOW_SEASON.start.month * 100 + SNOW_SEASON.start.day;
  const end = SNOW_SEASON.end.month * 100 + SNOW_SEASON.end.day;
  return start <= end ? today >= start && today <= end : today >= start || today <= end;
}

/** Best guess without a device-info library: older Android, or a low-density (about 720p) screen. */
export function isLowEndDevice(os: string, apiLevel: number, pixelRatio: number): boolean {
  return os === 'android' && (apiLevel < 29 || pixelRatio <= 2);
}

export interface FlakeSpec {
  shape: 'snowflake' | 'dot';
  size: number;
  opacity: number;
  /** Position inside the cluster, in dp */
  left: number;
  top: number;
  /** Fixed starting angle in degrees; the slow spin comes from the cluster turning */
  angle: number;
}

/** A few flakes that fall, sway and slowly turn together as one view. */
export interface ClusterSpec {
  /** Resting horizontal centre, 0-1 of the width */
  x: number;
  /** Starting point in the fall, 0-1, so snow is already mid-air when it appears */
  phase: number;
  /** Fall speed in dp per second */
  speed: number;
  /** Turning speed in radians per second, either direction */
  spin: number;
  /** Sideways sway: distance in dp, radians per second, and starting angle */
  drift: number;
  swayRate: number;
  swayPhase: number;
  flakes: FlakeSpec[];
}

// Fixed, evenly spread values instead of Math.random, so flakes never clump
const spread = (index: number, step: number) => ((index + 1) * step) % 1;

function createFlake(index: number, slot: number): FlakeSpec {
  const isDot = index % 4 === 3;
  const depth = spread(index, 0.4142);
  const size = Math.round(isDot ? 4 + depth * 4 : 11 + depth * 11);
  // Keep the whole flake inside the circle its cluster turns in, so none pops at the screen edge
  const reach = CLUSTER_SIZE / 2 - size * 0.71;
  const radius = reach * (0.55 + spread(index, 0.3028) * 0.45);
  const direction = ((slot + spread(index, 0.6458) * 0.6) / FLAKES_PER_CLUSTER) * Math.PI * 2;
  return {
    shape: isDot ? 'dot' : 'snowflake',
    size,
    opacity: 0.8 + spread(index, 0.2361) * 0.2,
    left: CLUSTER_SIZE / 2 + Math.cos(direction) * radius - size / 2,
    top: CLUSTER_SIZE / 2 + Math.sin(direction) * radius - size / 2,
    angle: Math.round(spread(index, 0.1623) * 60),
  };
}

/**
 * Far, middle and near layers, in dp per second. Clusters in a layer share one speed and are evenly
 * spaced, so the snow stays steady. With a separate speed each, they bunch up into waves.
 */
const LAYER_SPEEDS = [34, 45, 58] as const;

export function createClusters(flakeCount: number): ClusterSpec[] {
  const clusterCount = Math.ceil(flakeCount / FLAKES_PER_CLUSTER);
  const perLayer = Math.ceil(clusterCount / LAYER_SPEEDS.length);
  return Array.from({ length: clusterCount }, (_, i) => {
    const first = i * FLAKES_PER_CLUSTER;
    const layer = i % LAYER_SPEEDS.length;
    const step = Math.floor(i / LAYER_SPEEDS.length);
    return {
      x: spread(i, 0.7549),
      phase: ((step + layer / LAYER_SPEEDS.length + spread(i, 0.4142) * 0.3) / perLayer) % 1,
      speed: LAYER_SPEEDS[layer],
      spin: (i % 2 === 0 ? 1 : -1) * (0.2 + spread(i, 0.2361) * 0.3),
      drift: 8 + spread(i, 0.3028) * 14,
      swayRate: 0.5 + spread(i, 0.6458) * 0.6,
      swayPhase: spread(i, 0.1623) * Math.PI * 2,
      flakes: Array.from({ length: Math.min(FLAKES_PER_CLUSTER, flakeCount - first) }, (__, slot) =>
        createFlake(first + slot, slot)
      ),
    };
  });
}
