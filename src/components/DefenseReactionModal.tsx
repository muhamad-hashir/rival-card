// src/components/DefenseReactionModal.tsx - Compact 3-Second Reactive Shield & Mirror Defense Overlay
import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import type { DefenseAttackType, PendingDefenseState } from '../types';
import { getTutorialBoxRight } from '../utils/directionArrowLayout';
import { TutorialPointer } from './TutorialPointer';
import { StatIcon } from './ui/StatIcon';
import { DEFENSE_REACTION_DURATION_MS } from '../gameEngine';
import { FONT_DISPLAY, FONT_LABEL, FONT_LABEL_HEAVY } from '../styles/typography';

export interface DefenseReactionModalProps {
  visible: boolean;
  pendingDefense: PendingDefenseState | null;
  attackerName: string;
  canUseShield: boolean;
  canUseMirror: boolean;
  tutorialAllowedAction?: 'shield' | 'mirror' | null;
  onUseShield: () => void;
  onUseMirror: () => void;
  onTakeHit: () => void;
}

function getThreatCopy(attackType: DefenseAttackType, drawPenalty: number, mirrorBounceCount: number): {
  badge: string;
  title: string;
  subtitle: string;
} {
  const safePenalty =
    drawPenalty > 0 ? drawPenalty : attackType === 'wild_draw4' ? 4 : 2;
  const threatLabel = `+${safePenalty} Cards`;

  if (mirrorBounceCount === 1) {
    return {
      badge: 'COUNTER-MIRROR?',
      title: `Reflected ${threatLabel}!`,
      subtitle: 'Use your Mirror now to cancel the bounce!',
    };
  }

  return {
    badge: `INCOMING ${threatLabel.toUpperCase()}!`,
    title: `Incoming ${threatLabel}!`,
    subtitle: `React within ${Math.round(DEFENSE_REACTION_DURATION_MS / 1000)}s or take the hit.`,
  };
}

export const DefenseReactionModal: React.FC<DefenseReactionModalProps> = ({
  visible,
  pendingDefense,
  attackerName,
  canUseShield,
  canUseMirror,
  tutorialAllowedAction = null,
  onUseShield,
  onUseMirror,
  onTakeHit,
}) => {
  const { width } = useWindowDimensions();
  // On narrow screens the card moves right, so CoachBot's bubble does not cover it
  const tutorialShift = tutorialAllowedAction
    ? Math.max(0, getTutorialBoxRight(width) + 8 - (width - CARD_MAX_WIDTH) / 2)
    : 0;
  const progressAnim = useRef(new Animated.Value(1)).current;
  const [secondsLeft, setSecondsLeft] = useState(
    `${(DEFENSE_REACTION_DURATION_MS / 1000).toFixed(1)}s`
  );

  useEffect(() => {
    if (!visible || !pendingDefense) return;

    if (tutorialAllowedAction) {
      progressAnim.setValue(1);
      setSecondsLeft('NO RUSH');
      return;
    }

    const totalDuration = DEFENSE_REACTION_DURATION_MS;
    const remainingMs = Math.max(0, pendingDefense.expiresAt - Date.now());
    const initialFraction = Math.min(1, Math.max(0.05, remainingMs / totalDuration));

    progressAnim.setValue(initialFraction);
    Animated.timing(progressAnim, {
      toValue: 0,
      duration: Math.max(100, remainingMs),
      useNativeDriver: false,
    }).start();

    const updateLabel = () => {
      const ms = Math.max(0, pendingDefense.expiresAt - Date.now());
      setSecondsLeft(`${(ms / 1000).toFixed(1)}s`);
    };
    updateLabel();

    const interval = setInterval(updateLabel, 100);
    return () => {
      clearInterval(interval);
      progressAnim.stopAnimation();
    };
  }, [
    visible,
    pendingDefense?.defenseEventId,
    pendingDefense?.expiresAt,
    progressAnim,
    tutorialAllowedAction,
  ]);

  if (!visible || !pendingDefense) return null;

  const isCounterMirror = pendingDefense.mirrorBounceCount === 1;
  const copy = getThreatCopy(
    pendingDefense.attackType,
    pendingDefense.drawPenalty,
    pendingDefense.mirrorBounceCount
  );

  const barWidth = progressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0%', '100%'],
  });

  return (
    <View style={styles.overlayRoot} pointerEvents="box-none">
      <View style={[styles.card, tutorialShift > 0 && { transform: [{ translateX: tutorialShift }] }]}>
        {/* Top Threat Pill & Timer */}
        <View style={styles.topRow}>
          <View
            style={[
              styles.threatPill,
              isCounterMirror ? styles.threatPillMirror : styles.threatPillAttack,
            ]}
          >
            <Text style={styles.threatPillText}>{copy.badge}</Text>
          </View>
          <View style={styles.timerChip}>
            <Text style={styles.timerChipText}>{secondsLeft}</Text>
          </View>
        </View>

        {/* Attacker + Description */}
        <Text style={styles.title}>{copy.title}</Text>
        <Text style={styles.subtitle}>
          {tutorialAllowedAction === 'shield' ? (
            'Take your time here. In a real match you only have a few seconds!'
          ) : tutorialAllowedAction === 'mirror' ? (
            'Your Shield is gone, but Mirror works too. Send it back!'
          ) : (
            <>
              <Text style={styles.attackerHighlight}>{attackerName}</Text> triggered this move.{' '}
              {copy.subtitle}
            </>
          )}
        </Text>

        {/* Smooth 3.0s Animated Progress Bar */}
        <View style={styles.progressTrack}>
          <Animated.View
            style={[
              styles.progressFill,
              {
                width: barWidth,
                backgroundColor: isCounterMirror ? '#7C3AED' : '#F59E0B',
              },
            ]}
          />
        </View>

        {/* Valid Defense Action Buttons */}
        <View style={styles.actionsRow}>
          {canUseShield && (
            <TouchableOpacity
              activeOpacity={0.82}
              onPress={onUseShield}
              disabled={Boolean(tutorialAllowedAction && tutorialAllowedAction !== 'shield')}
              style={[
                styles.shieldBtn,
                tutorialAllowedAction === 'shield' && { borderColor: '#FACC15', borderWidth: 2.5 },
                tutorialAllowedAction && tutorialAllowedAction !== 'shield' && { opacity: 0.4 },
              ]}
              accessibilityRole="button"
              accessibilityLabel="Use Shield"
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                <StatIcon name="shield" size={14} framed={false} color="#FDE047" />
                <Text style={styles.shieldBtnText}>Use Shield</Text>
              </View>
              {tutorialAllowedAction === 'shield' && <TutorialPointer direction="up" style={styles.tutorialPointer} />}
            </TouchableOpacity>
          )}

          {canUseMirror && (
            <TouchableOpacity
              activeOpacity={0.82}
              onPress={onUseMirror}
              disabled={Boolean(tutorialAllowedAction && tutorialAllowedAction !== 'mirror')}
              style={[
                styles.mirrorBtn,
                tutorialAllowedAction === 'mirror' && { borderColor: '#FACC15', borderWidth: 2.5 },
                tutorialAllowedAction && tutorialAllowedAction !== 'mirror' && { opacity: 0.4 },
              ]}
              accessibilityRole="button"
              accessibilityLabel={isCounterMirror ? 'Counter Mirror' : 'Use Mirror'}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                <StatIcon name="mirror" size={14} framed={false} color="#E9D5FF" />
                <Text style={styles.mirrorBtnText}>
                  {isCounterMirror ? 'Counter-Mirror' : 'Use Mirror'}
                </Text>
              </View>
              {tutorialAllowedAction === 'mirror' && <TutorialPointer direction="up" style={styles.tutorialPointer} />}
            </TouchableOpacity>
          )}

          {!tutorialAllowedAction && (
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={onTakeHit}
              style={styles.takeHitBtn}
              accessibilityRole="button"
              accessibilityLabel="Take Hit"
            >
              <Text style={styles.takeHitText}>Take Hit</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    </View>
  );
};

const CARD_MAX_WIDTH = 274;

const styles = StyleSheet.create({
  tutorialPointer: {
    position: 'absolute',
    top: '100%',
    marginTop: 12,
    alignSelf: 'center',
  },
  overlayRoot: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(15, 23, 42, 0.34)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
    zIndex: 920,
  },
  card: {
    alignSelf: 'center',
    minWidth: 230,
    maxWidth: CARD_MAX_WIDTH,
    backgroundColor: '#FEF6E9',
    borderRadius: 18,
    borderWidth: 2.5,
    borderColor: '#E2D9C8',
    paddingHorizontal: 13,
    paddingVertical: 11,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.32,
    shadowRadius: 12,
    elevation: 14,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 4,
  },
  threatPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1.5,
  },
  threatPillAttack: {
    backgroundColor: '#FEE2E2',
    borderColor: '#FCA5A5',
  },
  threatPillMirror: {
    backgroundColor: '#EDE9FE',
    borderColor: '#C4B5FD',
  },
  threatPillText: {
    ...FONT_LABEL_HEAVY,
    fontSize: 9.5,
    lineHeight: 11.5,
    color: '#0F172A',
    letterSpacing: 0.4,
  },
  timerChip: {
    backgroundColor: '#FEF3C7',
    borderColor: '#F59E0B',
    borderWidth: 1.5,
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  timerChipText: {
    ...FONT_LABEL_HEAVY,
    fontSize: 10.5,
    lineHeight: 12.5,
    color: '#92400E',
  },
  title: {
    ...FONT_DISPLAY,
    fontSize: 15,
    lineHeight: 18,
    color: '#0F172A',
    marginBottom: 2,
  },
  subtitle: {
    ...FONT_LABEL,
    fontSize: 11,
    color: '#475569',
    lineHeight: 15,
    marginBottom: 8,
  },
  attackerHighlight: {
    ...FONT_LABEL,
    color: '#0F172A',
  },
  progressTrack: {
    height: 6,
    borderRadius: 999,
    backgroundColor: '#E2D9C8',
    overflow: 'hidden',
    marginBottom: 9,
  },
  progressFill: {
    height: '100%',
    borderRadius: 999,
  },
  actionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 6,
  },
  shieldBtn: {
    flexGrow: 0,
    backgroundColor: '#0F2B46',
    borderRadius: 12,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderWidth: 2,
    borderBottomWidth: 3.5,
    borderColor: '#F59E0B',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shieldBtnText: {
    ...FONT_DISPLAY,
    fontSize: 12,
    lineHeight: 14.5,
    color: '#FDE047',
    letterSpacing: 0.2,
  },
  mirrorBtn: {
    flexGrow: 0,
    backgroundColor: '#4C1D95',
    borderRadius: 12,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderWidth: 2,
    borderBottomWidth: 3.5,
    borderColor: '#C4B5FD',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mirrorBtnText: {
    ...FONT_DISPLAY,
    fontSize: 12,
    lineHeight: 14.5,
    color: '#FFFFFF',
    letterSpacing: 0.2,
  },
  takeHitBtn: {
    flexGrow: 0,
    backgroundColor: '#F1F5F9',
    borderRadius: 12,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderWidth: 2,
    borderBottomWidth: 3.5,
    borderColor: '#CBD5E1',
    alignItems: 'center',
    justifyContent: 'center',
    ...(Platform.OS === 'web' ? { cursor: 'pointer' } as any : null),
  },
  takeHitText: {
    ...FONT_DISPLAY,
    fontSize: 12,
    lineHeight: 14.5,
    color: '#475569',
  },
});
