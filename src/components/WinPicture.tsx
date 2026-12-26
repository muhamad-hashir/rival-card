// src/components/WinPicture.tsx - The picture a winner shares: 1080 x 1350 pixels on every phone
import React from 'react';
import { Image, PixelRatio, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { FONT_DISPLAY, FONT_LABEL_HEAVY } from '../styles/typography';
import type { WinPictureContent } from '../utils/winPicture';
import { AvatarIcon } from './AvatarIcon';

const WIDTH = 1080;
const HEIGHT = 1350;
/** Pixels of the picture as layout units, so nothing is scaled when the picture is taken. */
const px = (pixels: number) => pixels / PixelRatio.get();
export const WIN_PICTURE_SIZE = { width: px(WIDTH), height: px(HEIGHT) };

const INK = '#0F1142';
const RED = '#E5322D';
const MEDALS = ['#FFC72C', '#C9D3E3', '#E29A5B', '#9FB3D9'];

const RAY_CENTER = { x: WIDTH / 2, y: 520 };
const RAYS = Array.from({ length: 14 }, (_, i) => {
  const corner = (step: number) => {
    const angle = ((step * 2 * Math.PI) / 28) - Math.PI / 2;
    return `${RAY_CENTER.x + Math.cos(angle) * 1200} ${RAY_CENTER.y + Math.sin(angle) * 1200}`;
  };
  return `M${RAY_CENTER.x} ${RAY_CENTER.y}L${corner(2 * i - 0.5)}L${corner(2 * i + 0.5)}Z`;
}).join('');

/** The largest size, up to `max`, at which a text of this font fits into `width`. */
const fit = (text: string, max: number, width: number) => px(Math.min(max, width / (Math.max(1, text.length) * 0.56)));

interface WinPictureProps {
  ref: React.Ref<React.ComponentRef<typeof View>>;
  content: WinPictureContent;
  onReady?: () => void;
}

export const WinPicture: React.FC<WinPictureProps> = ({ ref, content, onReady }) => {
  const { winner, headline, rows } = content;
  return (
    <View ref={ref} collapsable={false} style={styles.picture}>
      <Svg style={StyleSheet.absoluteFill} viewBox={`0 0 ${WIDTH} ${HEIGHT}`}>
        <Path d={RAYS} fill="#FFDB66" />
      </Svg>

      <Image
        source={require('../../assets/logo.png')}
        style={styles.logo}
        resizeMode="contain"
        fadeDuration={0}
        onLoadEnd={onReady}
      />

      <View style={styles.hero}>
        <AvatarIcon avatarId={winner.avatarId || 'fox'} size={px(236)} borderWidth={px(10)} borderColor={INK} />
        <View style={styles.heroText}>
          <Text allowFontScaling={false} numberOfLines={1} style={[styles.name, { fontSize: fit(winner.name, 104, 660) }]}>
            {winner.name}
          </Text>
          <View style={styles.headlineBox}>
            <Text allowFontScaling={false} numberOfLines={1} style={[styles.headline, { fontSize: fit(headline, 60, 580) }]}>
              {headline}
            </Text>
          </View>
        </View>
      </View>

      <View style={styles.board}>
        <Text allowFontScaling={false} style={styles.boardTitle}>
          LEADERBOARD
        </Text>
        {rows.map((row, index) => (
          <View key={row.id} style={[styles.row, row.id === winner.id && styles.winnerRow]}>
            <View style={[styles.medal, { backgroundColor: MEDALS[Math.min(index, MEDALS.length - 1)] }]}>
              <Text allowFontScaling={false} style={styles.medalText}>
                {index + 1}
              </Text>
            </View>
            <AvatarIcon avatarId={row.avatarId || 'fox'} size={px(72)} borderWidth={px(4)} borderColor={INK} />
            <Text allowFontScaling={false} numberOfLines={1} style={styles.rowName}>
              {row.name}
            </Text>
            <Text allowFontScaling={false} style={[styles.rowDetail, row.id === winner.id && styles.winnerDetail]}>
              {row.detail}
            </Text>
          </View>
        ))}
      </View>

      <View style={styles.footer}>
        <Image source={require('../../assets/home/comic/cards-bottom-left.png')} style={styles.cardsLeft} fadeDuration={0} />
        <Image source={require('../../assets/home/comic/cards-bottom-right.png')} style={styles.cardsRight} fadeDuration={0} />
        <Text allowFontScaling={false} style={styles.footerTitle}>
          PLAY RIVAL CARD
        </Text>
        <Text allowFontScaling={false} style={styles.footerText}>
          Available on Google Play
        </Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  picture: { ...WIN_PICTURE_SIZE, backgroundColor: '#FFC93C', alignItems: 'center', overflow: 'hidden' },
  logo: { width: px(470), height: px(355), marginTop: px(22) },
  hero: { flexDirection: 'row', alignItems: 'center', gap: px(34), paddingHorizontal: px(60), marginTop: px(14) },
  heroText: { flexShrink: 1, alignItems: 'flex-start', gap: px(10) },
  name: { ...FONT_DISPLAY, color: INK },
  headlineBox: {
    backgroundColor: RED,
    borderWidth: px(7),
    borderColor: INK,
    borderRadius: px(22),
    paddingHorizontal: px(26),
    paddingVertical: px(8),
    transform: [{ rotate: '-2deg' }],
  },
  headline: { ...FONT_DISPLAY, color: '#FFFFFF' },
  board: {
    width: px(940),
    marginTop: 'auto',
    marginBottom: 'auto',
    backgroundColor: '#FFF8E7',
    borderWidth: px(8),
    borderColor: INK,
    borderRadius: px(38),
    paddingHorizontal: px(22),
    paddingTop: px(14),
    paddingBottom: px(20),
    gap: px(8),
  },
  boardTitle: { ...FONT_DISPLAY, fontSize: px(38), color: INK, textAlign: 'center', letterSpacing: px(3) },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: px(20),
    height: px(88),
    paddingHorizontal: px(18),
    borderRadius: px(24),
    backgroundColor: '#FFFFFF',
    borderWidth: px(4),
    borderColor: '#EADFC8',
  },
  winnerRow: { backgroundColor: '#FFE79A', borderColor: INK },
  medal: {
    width: px(54),
    height: px(54),
    borderRadius: px(27),
    borderWidth: px(5),
    borderColor: INK,
    alignItems: 'center',
    justifyContent: 'center',
  },
  medalText: { ...FONT_DISPLAY, fontSize: px(30), color: INK },
  rowName: { ...FONT_LABEL_HEAVY, flex: 1, fontSize: px(40), color: INK },
  rowDetail: { ...FONT_LABEL_HEAVY, fontSize: px(34), color: '#5B6485' },
  winnerDetail: { ...FONT_DISPLAY, fontSize: px(38), color: RED },
  footer: {
    width: '100%',
    height: px(176),
    backgroundColor: INK,
    alignItems: 'center',
    justifyContent: 'center',
    gap: px(4),
  },
  footerTitle: { ...FONT_DISPLAY, fontSize: px(62), color: '#FFD23F', letterSpacing: px(1) },
  footerText: { ...FONT_LABEL_HEAVY, fontSize: px(40), color: '#FFFFFF' },
  cardsLeft: { position: 'absolute', left: 0, bottom: 0, width: px(275), height: px(152) },
  cardsRight: { position: 'absolute', right: 0, bottom: 0, width: px(275), height: px(152) },
});
