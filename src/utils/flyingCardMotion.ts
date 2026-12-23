// src/utils/flyingCardMotion.ts - Path of a dealt or drawn card, as offsets from its start position

export const FLYING_CARD_WIDTH = 84;
export const FLYING_CARD_HEIGHT = 122;
/**
 * Extra time before a card counts as landed without the animation reporting it. Draws are saved
 * on landing, so an interrupted animation must never be able to hold up a turn.
 */
export const FLYING_CARD_FAILSAFE_EXTRA_MS = 300;

export interface FlyingCardPath {
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  targetScale: number;
}

export function getFlyingCardFrame(path: FlyingCardPath, progress: number) {
  'worklet';
  const arc = -35 * Math.sin(progress * Math.PI);
  return {
    translateX: (path.targetX - path.startX) * progress,
    translateY: (path.targetY - path.startY) * progress + arc,
    scale: 1 + (path.targetScale - 1) * progress,
    rotation: progress * 24 - 12,
    opacity: progress < 0.05 ? progress * 20 : progress > 0.95 ? (1 - progress) * 20 : 1,
  };
}
