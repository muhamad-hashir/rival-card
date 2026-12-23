// src/utils/pileEffects.ts - Which visual effects a card triggers when it lands on the discard pile
import type { Card } from '../types';

export const PILE_SHAKE_STEP_MS = 45;
export const PILE_SHAKE_OFFSETS = [-7, 7, -5, 5, -2, 0] as const;
export const SKIP_STAMP_MS = 850;
export const COLOR_PULSE_MS = 650;

export interface PileEffects {
  shake: boolean;
  skipStamp: boolean;
  colorPulse: boolean;
}

export function getPileEffects(card: Card | undefined): PileEffects {
  return {
    shake: card?.value === 'draw2' || card?.value === 'wild_draw4',
    skipStamp: card?.value === 'skip',
    colorPulse: card?.color === 'wild',
  };
}
