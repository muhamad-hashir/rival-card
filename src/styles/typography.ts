// src/styles/typography.ts - Single source of truth for Rival Card typography.
//
//   FONT_DISPLAY       Lilita One         Titles, buttons, game modes, card faces, key callouts
//   FONT_BODY          Nunito Bold        Descriptions, helper and footnote text
//   FONT_LABEL         Nunito ExtraBold   Names, settings, statuses, small labels
//   FONT_LABEL_HEAVY   Nunito Black       Player names, counters (coins, gems, XP), tiny badges
//
// Spread a token into a style, then set only size / color / spacing on top of it.
// Never add `fontWeight` or `fontStyle` next to a token: every family below is a single static
// weight, so an extra weight makes Android and web smear the glyphs with synthetic bold.
// Nunito's natural line is tall (1.36em), so give new styles a `lineHeight` of about 1.2x the size.
import { Platform, TextStyle } from 'react-native';
import { LilitaOne_400Regular } from '@expo-google-fonts/lilita-one/400Regular';
import { Nunito_700Bold } from '@expo-google-fonts/nunito/700Bold';
import { Nunito_800ExtraBold } from '@expo-google-fonts/nunito/800ExtraBold';
import { Nunito_900Black } from '@expo-google-fonts/nunito/900Black';

/** Font files to load at boot (passed to `Font.loadAsync` in App.tsx). */
export const FONT_ASSETS = {
  LilitaOne_400Regular,
  Nunito_700Bold,
  Nunito_800ExtraBold,
  Nunito_900Black,
};

function fontToken(family: keyof typeof FONT_ASSETS): TextStyle {
  return {
    fontFamily: Platform.select({
      web: `${family}, system-ui, -apple-system, sans-serif`,
      default: family,
    }),
    fontWeight: 'normal',
    includeFontPadding: false,
  };
}

export const FONT_DISPLAY: TextStyle = fontToken('LilitaOne_400Regular');
export const FONT_BODY: TextStyle = fontToken('Nunito_700Bold');
export const FONT_LABEL: TextStyle = fontToken('Nunito_800ExtraBold');
export const FONT_LABEL_HEAVY: TextStyle = fontToken('Nunito_900Black');
