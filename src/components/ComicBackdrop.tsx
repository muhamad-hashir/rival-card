// src/components/ComicBackdrop.tsx - The comic page behind the loading and home screens
//
// Both screens draw the same page, so the game opens without a visible jump.
import React from 'react';
import type { ReactNode } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import type { HomeLayout } from '../utils/homeLayout';
import { COMIC_NAVY } from './ui/ComicButton';

const ART = {
  background: require('../../assets/home/comic/bg-suits.png'),
  halftone: require('../../assets/home/comic/halftone-corner.png'),
  speedLines: require('../../assets/home/comic/speed-lines.png'),
  cardsTopRight: require('../../assets/home/comic/cards-top-right.png'),
  cardsBottomLeft: require('../../assets/home/comic/cards-bottom-left.png'),
  cardsBottomRight: require('../../assets/home/comic/cards-bottom-right.png'),
  sparkle: require('../../assets/home/sparkle-4pt.png'),
  star: require('../../assets/home/star-5pt.png'),
};

export const CREAM_BG = '#FDF3DA';

interface ComicBackdropProps {
  layout: HomeLayout;
  /** Drawn on the page itself, under the corner cards and stars. */
  behind?: ReactNode;
  /** Drawn over the page and its decoration, for example snow. */
  children?: ReactNode;
}

/** Decoration only: it never receives touches. */
export const ComicBackdrop: React.FC<ComicBackdropProps> = ({ layout, behind, children }) => {
  const { header: h, decor: d, headerTop } = layout;
  return (
    <>
      <Image source={ART.background} fadeDuration={0} style={styles.background} resizeMode="cover" />

      <View style={styles.layer} pointerEvents="none">
        {behind}
        {(['topLeft', 'topRight', 'bottomLeft', 'bottomRight'] as const).map((corner) => (
          <Image
            key={corner}
            source={ART.halftone}
            style={[styles.halftone, styles[corner], { width: 250 * d, height: 250 * d }]}
          />
        ))}
        <View style={styles.frameBorder} />

        {(['Left', 'Right'] as const).map((side) => {
          const edge = side === 'Left' ? { left: 9 } : { right: 9 };
          const flip = side === 'Left' ? 1 : -1;
          const size = { width: 72 * d, height: 84 * d };
          return (
            <React.Fragment key={side}>
              <Image
                source={ART.speedLines}
                style={[styles.decor, edge, size, { top: headerTop + 184 * h, transform: [{ scaleX: flip }] }]}
              />
              <Image
                source={ART.speedLines}
                style={[
                  styles.decor,
                  edge,
                  size,
                  { bottom: 146 * d, transform: [{ scaleX: flip }, { scaleY: -1 }] },
                ]}
              />
            </React.Fragment>
          );
        })}

        <Image
          source={ART.cardsTopRight}
          style={[styles.decor, { top: 0, right: 0, width: 90 * d, height: 80 * d }]}
        />
        <Image
          source={ART.cardsBottomLeft}
          style={[styles.decor, { bottom: 0, left: 0, width: 246 * d, height: 136 * d }]}
        />
        <Image
          source={ART.cardsBottomRight}
          style={[styles.decor, { bottom: 0, right: 0, width: 246 * d, height: 136 * d }]}
        />

        <Image
          source={ART.star}
          style={[styles.decor, { top: 12 * d, right: 156 * d, width: 36 * d, height: 36 * d }]}
        />
        <Image
          source={ART.star}
          style={[styles.decor, { top: headerTop + 222 * h, right: 28 * d, width: 42 * d, height: 42 * d }]}
        />
        <Image
          source={ART.sparkle}
          style={[styles.decor, { top: headerTop + 176 * h, right: 66 * d, width: 36 * d, height: 36 * d }]}
        />
        <Image
          source={ART.sparkle}
          style={[styles.decor, { bottom: 184 * d, left: 92 * d, width: 32 * d, height: 32 * d }]}
        />
        <Image
          source={ART.sparkle}
          style={[styles.decor, { bottom: 192 * d, right: 98 * d, width: 36 * d, height: 36 * d }]}
        />
        <Image
          source={ART.sparkle}
          style={[styles.decor, { bottom: 32 * d, right: 222 * d, width: 32 * d, height: 32 * d }]}
        />
        {children}
      </View>
    </>
  );
};

const styles = StyleSheet.create({
  background: {
    position: 'absolute',
    width: '100%',
    height: '100%',
  },
  layer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    overflow: 'hidden',
    zIndex: 2,
  },
  decor: {
    position: 'absolute',
    resizeMode: 'contain',
  },
  frameBorder: {
    position: 'absolute',
    top: 7,
    bottom: 7,
    left: 7,
    right: 7,
    borderRadius: 3,
    borderWidth: 2.5,
    borderColor: COMIC_NAVY,
  },
  halftone: {
    position: 'absolute',
  },
  topLeft: { top: 9, left: 9 },
  topRight: { top: 9, right: 9, transform: [{ scaleX: -1 }] },
  bottomLeft: { bottom: 9, left: 9, transform: [{ scaleY: -1 }] },
  bottomRight: { bottom: 9, right: 9, transform: [{ scaleX: -1 }, { scaleY: -1 }] },
});
