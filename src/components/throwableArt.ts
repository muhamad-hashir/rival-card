// src/components/throwableArt.ts - The pictures of every throwable item, drawn by scripts/make-throwable-art.py
//
// TypeScript asks for an entry here for each item in constants/throwables.ts, with the pictures its effect needs.
import type { ImageSourcePropType } from 'react-native';
import type { THROW_ITEMS, ThrowItemId } from '../constants/throwables';

export type SplatArt = {
  kind: 'splat';
  /** 48:36 pictures from back to front. stretch: runs down like yolk. slide: slips down to where it is drawn. */
  layers: readonly { image: ImageSourcePropType; motion?: 'stretch' | 'slide' }[];
};
export type WhackArt = { kind: 'whack'; burst: ImageSourcePropType };
export type BlastArt = {
  kind: 'blast';
  /** Twinkles at the end of the fuse. Its middle is given as a share of the item's picture. */
  spark: { image: ImageSourcePropType; x: number; y: number };
  smoke: ImageSourcePropType;
  /** Square, exactly over the avatar. */
  face: ImageSourcePropType;
  stars: ImageSourcePropType;
};

export type FreezeArt = {
  kind: 'freeze';
  /** Both fit the box of getFrostBox. The cracks lie over the frost. */
  frost: ImageSourcePropType;
  cracks: ImageSourcePropType;
  shards: ImageSourcePropType;
};
export type BonkArt = { kind: 'bonk'; burst: ImageSourcePropType; stars: ImageSourcePropType };
export type GiftArt = {
  kind: 'gift';
  /** One petal, wisp of steam or small heart. */
  piece: ImageSourcePropType;
  /** Square, where a cup touches the avatar. */
  burst?: ImageSourcePropType;
};

export interface ThrowableArt {
  /** In the air and in the tray. */
  item: ImageSourcePropType;
  effect: SplatArt | WhackArt | BlastArt | FreezeArt | BonkArt | GiftArt;
}

type KindOf<Id extends ThrowItemId> = Extract<(typeof THROW_ITEMS)[number], { id: Id }>['effect']['kind'];

const ART: { [Id in ThrowItemId]: ThrowableArt & { effect: { kind: KindOf<Id> } } } = {
  egg: {
    item: require('../../assets/effects/egg.png'),
    effect: {
      kind: 'splat',
      layers: [
        { image: require('../../assets/effects/egg_splat.png') },
        { image: require('../../assets/effects/egg_drip.png'), motion: 'stretch' },
        { image: require('../../assets/effects/egg_yolk.png') },
      ],
    },
  },
  tomato: {
    item: require('../../assets/effects/tomato.png'),
    effect: {
      kind: 'splat',
      layers: [
        { image: require('../../assets/effects/tomato_splat.png') },
        { image: require('../../assets/effects/tomato_pulp.png'), motion: 'slide' },
      ],
    },
  },
  chappal: {
    item: require('../../assets/effects/chappal.png'),
    effect: { kind: 'whack', burst: require('../../assets/effects/chappal_whack.png') },
  },
  bomb: {
    item: require('../../assets/effects/bomb.png'),
    effect: {
      kind: 'blast',
      spark: { image: require('../../assets/effects/bomb_spark.png'), x: 0.79, y: 0.11 },
      smoke: require('../../assets/effects/bomb_smoke.png'),
      face: require('../../assets/effects/bomb_soot.png'),
      stars: require('../../assets/effects/bomb_stars.png'),
    },
  },
  ice: {
    item: require('../../assets/effects/ice.png'),
    effect: {
      kind: 'freeze',
      frost: require('../../assets/effects/ice_frost.png'),
      cracks: require('../../assets/effects/ice_cracks.png'),
      shards: require('../../assets/effects/ice_shards.png'),
    },
  },
  hammer: {
    item: require('../../assets/effects/hammer.png'),
    effect: {
      kind: 'bonk',
      burst: require('../../assets/effects/hammer_burst.png'),
      stars: require('../../assets/effects/bomb_stars.png'),
    },
  },
  roses: {
    item: require('../../assets/effects/roses.png'),
    effect: { kind: 'gift', piece: require('../../assets/effects/roses_petal.png') },
  },
  chai: {
    item: require('../../assets/effects/chai.png'),
    effect: {
      kind: 'gift',
      piece: require('../../assets/effects/chai_steam.png'),
      burst: require('../../assets/effects/chai_clink.png'),
    },
  },
  hearts: {
    item: require('../../assets/effects/hearts.png'),
    effect: { kind: 'gift', piece: require('../../assets/effects/hearts_mini.png') },
  },
};

export const THROWABLE_ART: Record<ThrowItemId, ThrowableArt> = ART;
