// src/services/specialCardsService.ts - Special Cards Catalogue data & pagination helpers
import { DEFENSE_REACTION_DURATION_MS } from '../gameEngine';

/** Taken from the engine, so the text can never disagree with the real timer. */
const DEFENSE_SECONDS = DEFENSE_REACTION_DURATION_MS / 1000;

export const SPECIAL_CARDS_TOTAL = 4;

export type SpecialCardKey = 'swap' | 'mute' | 'shield' | 'mirror';

export interface SpecialCardRuleDetail {
  label: string;
  description: string;
}

export interface SpecialCardCatalogItem {
  page: number;
  key: SpecialCardKey;
  shortName: string;
  title: string;
  iconName: SpecialCardKey;
  categoryBadge: string;
  deckCountLabel: string;
  accentColor: string;
  accentTintBg: string;
  accentBorderColor: string;
  headline: string;
  details: readonly SpecialCardRuleDetail[];
}

export const getSpecialCardIndicatorText = (page: number): string => {
  return `CARD ${page} OF ${SPECIAL_CARDS_TOTAL}`;
};

export const getSpecialCardNextLabel = (page: number): string => {
  return page === SPECIAL_CARDS_TOTAL ? 'Got It! ✓' : 'Next →';
};

export const clampSpecialCardPage = (requested: number): number => {
  return Math.max(1, Math.min(SPECIAL_CARDS_TOTAL, requested));
};

export const SPECIAL_CARDS_CATALOG: readonly SpecialCardCatalogItem[] = [
  {
    page: 1,
    key: 'swap',
    shortName: 'Swap',
    title: 'RIVAL SWAP',
    iconName: 'swap',
    categoryBadge: 'POWER WILD',
    deckCountLabel: '2 per deck',
    accentColor: '#0F766E',
    accentTintBg: '#F0FDFA',
    accentBorderColor: '#99F6E4',
    headline: 'Trade your whole hand for a better one.',
    details: [
      {
        label: 'Play it anytime',
        description: 'Fits on any card, and you pick the new color. Shield and Mirror cannot block it.',
      },
      {
        label: 'Who do you swap with?',
        description: 'Always the rival with the fewest cards. If two are tied, the one with the stronger hand.',
      },
      {
        label: 'No need to call',
        description: 'If the swap leaves you with 1 card, RIVAL! is called for you.',
      },
      {
        label: 'Is it your last card?',
        description: 'Then nothing is swapped. Play it and you win the match right away!',
      },
    ],
  },
  {
    page: 2,
    key: 'mute',
    shortName: 'Mute',
    title: 'MUTE',
    iconName: 'mute',
    categoryBadge: 'CONTROL WILD',
    deckCountLabel: '2 per deck',
    accentColor: '#B91C1C',
    accentTintBg: '#FEF2F2',
    accentBorderColor: '#FECACA',
    headline: 'Silence the next player. They lose their turn.',
    details: [
      {
        label: 'Play it anytime',
        description: 'Fits on any card, and you pick the new color too.',
      },
      {
        label: 'Turn lost',
        description: 'The next player must skip their turn. In 1v1 you play again right away!',
      },
      {
        label: 'Two Mutes at once',
        description: 'Play a pair and your rival stays muted for 2 rounds.',
      },
      {
        label: 'Cannot be blocked',
        description: 'Shield and Mirror do not work against Mute.',
      },
    ],
  },
  {
    page: 3,
    key: 'shield',
    shortName: 'Shield',
    title: 'SHIELD',
    iconName: 'shield',
    categoryBadge: 'DEFENSE WILD',
    deckCountLabel: '2 per deck',
    accentColor: '#1D4ED8',
    accentTintBg: '#EFF6FF',
    accentBorderColor: '#BFDBFE',
    headline: 'Block a +2 or +4 and draw nothing.',
    details: [
      {
        label: 'When you are attacked',
        description: `Tap Shield within ${DEFENSE_SECONDS} seconds to block the whole hit, even a big stack like +6 or +8.`,
      },
      {
        label: 'After the block',
        description: 'You draw 0 cards and it is your turn to play.',
      },
      {
        label: 'Only against +2 and +4',
        description: 'Shield cannot stop Skip, Mute or Rival Swap.',
      },
      {
        label: 'Or play it as a Wild',
        description: 'On your turn it fits on any card, and you pick the color.',
      },
    ],
  },
  {
    page: 4,
    key: 'mirror',
    shortName: 'Mirror',
    title: 'MIRROR',
    iconName: 'mirror',
    categoryBadge: 'REFLECT WILD',
    deckCountLabel: '2 per deck',
    accentColor: '#6D28D9',
    accentTintBg: '#F5F3FF',
    accentBorderColor: '#DDD6FE',
    headline: 'Send a +2 or +4 back to the attacker.',
    details: [
      {
        label: 'When you are attacked',
        description: `Tap Mirror within ${DEFENSE_SECONDS} seconds. The attacker draws the cards, not you!`,
      },
      {
        label: 'Only against +2 and +4',
        description: 'Works on +2, +4 and stacks. It does not trigger on Skip, Mute or Swap.',
      },
      {
        label: 'Watch out!',
        description: 'If the attacker has a Mirror too, they can Counter-Mirror once and send it back to you.',
      },
      {
        label: 'Or play it as a Wild',
        description: 'On your turn it fits on any card, and you pick the color.',
      },
    ],
  },
] as const;
