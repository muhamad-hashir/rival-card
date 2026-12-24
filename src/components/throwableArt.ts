// src/components/throwableArt.ts - The pictures of every throwable item
//
// TypeScript asks for an entry here for each item in constants/throwables.ts.
import type { ImageSourcePropType } from 'react-native';
import type { ThrowItemId } from '../constants/throwables';

export interface ThrowableArt {
  /** In the air, in the tray and as the small "ready" badge. */
  item: ImageSourcePropType;
  width: number;
  height: number;
  /** The mess on the avatar: three 48:36 pictures stacked in this order. The drip stretches downwards. */
  splat: ImageSourcePropType;
  drip: ImageSourcePropType;
  top: ImageSourcePropType;
}

export const THROWABLE_ART: Record<ThrowItemId, ThrowableArt> = {
  egg: {
    item: require('../../assets/effects/egg.png'),
    width: 63,
    height: 77,
    splat: require('../../assets/effects/egg_splat.png'),
    drip: require('../../assets/effects/egg_drip.png'),
    top: require('../../assets/effects/egg_yolk.png'),
  },
};
