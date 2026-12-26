// src/components/OpponentFan.tsx - Face-down cards of an opponent, spread on the table
//
// Drawn again only when something about these cards changes, not with every tick of the turn timer.
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { CardView } from './CardView';
import type { CardViewProps } from './CardView';
import { DealtCard } from './Dealing';
import type { Deal } from './Dealing';
import { FONT_LABEL, FONT_LABEL_HEAVY } from '../styles/typography';
import { getDealLandMs } from '../utils/dealing';

const MAX_TOP_CARDS = 6;
const MAX_SIDE_CARDS = 4;

export type OpponentPlace = 'top' | 'left' | 'right';

/** Angle and offset of each card in the fan. */
export function getOpponentFanSlots(place: OpponentPlace, cardCount: number) {
  const shown = Math.min(cardCount, place === 'top' ? MAX_TOP_CARDS : MAX_SIDE_CARDS);
  return Array.from({ length: shown }, (_, index) => {
    const fromMiddle = index - (shown - 1) / 2;
    if (place === 'top') {
      return { rotation: fromMiddle * 4, margins: { marginLeft: index === 0 ? 0 : -22 } };
    }
    return {
      rotation: fromMiddle * 8 + (place === 'left' ? -12 : 12),
      margins: {
        marginTop: index === 0 ? 0 : -34,
        marginLeft: place === 'left' ? index * 7 : 0,
        marginRight: place === 'right' ? index * 7 : 0,
      },
    };
  });
}

interface OpponentFanProps {
  deal: Deal;
  playerId: string;
  place: OpponentPlace;
  cardCount: number;
  isActive: boolean;
  isDealing: boolean;
  seat: number;
  playerCount: number;
  cardBackImage: CardViewProps['cardBackImage'];
  cardBackStyle: CardViewProps['cardBackStyle'];
}

export const OpponentFan: React.FC<OpponentFanProps> = React.memo(
  ({ deal, playerId, place, cardCount, isActive, isDealing, seat, playerCount, cardBackImage, cardBackStyle }) => {
    const slots = getOpponentFanSlots(place, cardCount);
    if (slots.length === 0) return <Text style={styles.empty}>Empty</Text>;
    const isTop = place === 'top';
    return (
      <>
        {slots.map(({ rotation, margins }, index) => (
          <DealtCard
            key={index}
            deal={deal}
            playerId={playerId}
            index={index}
            rotation={rotation}
            landMs={isDealing ? getDealLandMs(seat, playerCount, index) : null}
            style={[
              styles.card,
              isActive && styles.activeCard,
              margins,
              { zIndex: index + 1, transform: [{ rotate: `${rotation}deg` }] },
            ]}
          >
            <CardView
              isFaceDown
              size="small"
              disabled
              cardBackImage={cardBackImage}
              cardBackStyle={cardBackStyle}
            />
          </DealtCard>
        ))}
        {cardCount > slots.length && (
          // Keeps its place while dealing, so the box does not change size when the deal is over
          <View style={[styles.more, isTop ? styles.moreTop : styles.moreSide, isDealing && styles.notDealtYet]}>
            <Text style={styles.moreText}>+{cardCount - slots.length}</Text>
          </View>
        )}
      </>
    );
  }
);

const styles = StyleSheet.create({
  card: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 3,
    elevation: 2,
  },
  activeCard: {
    shadowColor: '#34D399',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.85,
    shadowRadius: 6,
    elevation: 6,
  },
  empty: {
    ...FONT_LABEL,
    fontSize: 9,
    lineHeight: 11,
    color: '#34D399',
    paddingVertical: 8,
  },
  more: {
    backgroundColor: 'rgba(15, 23, 42, 0.9)',
    paddingHorizontal: 5,
    borderRadius: 6,
  },
  moreTop: {
    paddingVertical: 2,
    marginLeft: 4,
  },
  moreSide: {
    paddingVertical: 1,
    marginTop: 2,
  },
  moreText: {
    ...FONT_LABEL_HEAVY,
    color: '#FFFFFF',
    fontSize: 9,
    lineHeight: 11,
  },
  notDealtYet: {
    opacity: 0,
  },
});
