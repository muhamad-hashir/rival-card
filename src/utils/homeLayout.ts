// src/utils/homeLayout.ts - Sizes of the comic home screen for any phone
//
// The design was drawn 720 wide and 1280 tall. `column` and `header` are screen units per design
// pixel, so a size read off the design is written as `460 * column`.

const DESIGN_WIDTH = 720;
const DESIGN_RATIO = 1280 / 720;

/** Height / width of assets/logo.png. */
export const LOGO_ASPECT = 1728 / 2290;

// Design pixels
export const MODE_BUTTON = { width: 460, height: 108, gap: 26 };
export const DOCK_BUTTON = { height: 86, iconRise: 22, gap: 16, marginTop: 34 };
export const HEADER_HEIGHT = 146;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export interface HomeLayout {
  column: number;
  header: number;
  /** Corner cards, speed lines and dots. */
  decor: number;
  headerTop: number;
  bottomSpace: number;
  logoWidth: number;
  /** Middle of the logo, from the top of the screen. The loading screen puts its logo in the same place. */
  logoCenterY: number;
  /** Everything below the logo: three modes and the dock. */
  controlsHeight: number;
}

export function getHomeLayout(
  screenWidth: number,
  screenHeight: number,
  topInset: number,
  bottomInset: number
): HomeLayout {
  // The home screen is portrait; the window can still be landscape for a moment after a match
  const width = Math.min(screenWidth, screenHeight);
  const height = Math.max(screenWidth, screenHeight);
  const base = width / DESIGN_WIDTH;

  // Taller phones than the design get bigger buttons, shorter ones slightly smaller
  const stretch = clamp(height / width / DESIGN_RATIO, 0.86, 1.2);
  const column = Math.min(base * stretch, 0.84);
  const header = clamp(base, 0.44, 0.66);
  const decor = Math.min(base, 0.8);

  const headerTop = Math.max(topInset + 6, 40 * base);
  const bottomSpace = Math.max(bottomInset + 34 * column, 104 * column);
  const controlsHeight =
    column *
    (MODE_BUTTON.height * 3 +
      MODE_BUTTON.gap * 2 +
      DOCK_BUTTON.marginTop +
      DOCK_BUTTON.iconRise +
      DOCK_BUTTON.height);

  const logoRoom = height - headerTop - HEADER_HEIGHT * header - controlsHeight - bottomSpace - 20;
  const logoWidth = Math.max(120, Math.min(width * 0.72, 400, logoRoom / LOGO_ASPECT));

  const logoCenterY = (headerTop + HEADER_HEIGHT * header + height - controlsHeight - bottomSpace) / 2;

  return { column, header, decor, headerTop, bottomSpace, logoWidth, logoCenterY, controlsHeight };
}

/** Balance for the small header pills. Rounds down, so it never shows more than the player has. */
export function formatBalance(amount: number): string {
  if (amount < 10_000) return String(amount);
  const [unit, suffix] = amount < 1_000_000 ? [1_000, 'K'] : [1_000_000, 'M'];
  const value = amount / unit;
  return `${value < 100 ? Math.floor(value * 10) / 10 : Math.floor(value)}${suffix}`;
}
