// src/services/hapticsService.ts - Tactile Haptic Feedback Service for Rival Card
import type { ThrowHaptic } from '../constants/throwables';

let ExpoHaptics: typeof import('expo-haptics') | null = null;
try {
  ExpoHaptics = require('expo-haptics');
} catch {
  ExpoHaptics = null;
}

class HapticsService {
  private isEnabled: boolean = true;

  public setEnabled(enabled: boolean): void {
    this.isEnabled = enabled;
  }

  public getEnabled(): boolean {
    return this.isEnabled;
  }

  /**
   * Subtle tick when touching a card or selecting an item (fire-and-forget).
   */
  public cardSelection(): Promise<void> {
    if (!this.isEnabled || !ExpoHaptics) return Promise.resolve();
    try {
      void ExpoHaptics.selectionAsync().catch(() => {});
    } catch {
      // Gracefully ignore if haptics is unsupported
    }
    return Promise.resolve();
  }

  /**
   * Crisp light tap when dragging or snapping a card (fire-and-forget).
   */
  public cardSnap(): Promise<void> {
    if (!this.isEnabled || !ExpoHaptics) return Promise.resolve();
    try {
      void ExpoHaptics.impactAsync(ExpoHaptics.ImpactFeedbackStyle.Light).catch(() => {});
    } catch {
      // Gracefully ignore
    }
    return Promise.resolve();
  }

  /**
   * Solid medium feedback when successfully playing a card (fire-and-forget).
   */
  public validPlay(): Promise<void> {
    if (!this.isEnabled || !ExpoHaptics) return Promise.resolve();
    try {
      void ExpoHaptics.impactAsync(ExpoHaptics.ImpactFeedbackStyle.Medium).catch(() => {});
    } catch {
      // Gracefully ignore
    }
    return Promise.resolve();
  }

  /**
   * Error buzz when attempting an invalid move (fire-and-forget).
   */
  public invalidMove(): Promise<void> {
    if (!this.isEnabled || !ExpoHaptics) return Promise.resolve();
    try {
      void ExpoHaptics.notificationAsync(ExpoHaptics.NotificationFeedbackType.Warning).catch(() => {});
    } catch {
      // Gracefully ignore
    }
    return Promise.resolve();
  }

  /**
   * Heavy thump when declaring RIVAL! (fire-and-forget).
   */
  public rivalCallout(): Promise<void> {
    if (!this.isEnabled || !ExpoHaptics) return Promise.resolve();
    try {
      void ExpoHaptics.impactAsync(ExpoHaptics.ImpactFeedbackStyle.Heavy).catch(() => {});
    } catch {
      // Gracefully ignore
    }
    return Promise.resolve();
  }

  /**
   * Warning vibration when catching an opponent who forgot to declare RIVAL! (fire-and-forget).
   */
  public rivalCatch(): Promise<void> {
    if (!this.isEnabled || !ExpoHaptics) return Promise.resolve();
    try {
      void ExpoHaptics.notificationAsync(ExpoHaptics.NotificationFeedbackType.Warning).catch(() => {});
    } catch {
      // Gracefully ignore
    }
    return Promise.resolve();
  }

  /**
   * Light feedback when a thrown item hits, a different one for each kind of item (fire-and-forget).
   */
  public throwImpact(kind: ThrowHaptic): Promise<void> {
    if (kind === 'light') return this.cardSnap();
    if (kind === 'double') {
      setTimeout(() => void this.cardSnap(), 110);
      return this.cardSnap();
    }
    if (kind === 'thump') return this.validPlay();
    if (kind === 'ticks') {
      // Like shivering
      [70, 140].forEach((ms) => setTimeout(() => void this.cardSelection(), ms));
      return this.cardSelection();
    }
    if (kind === 'flutter') {
      setTimeout(() => void this.cardSelection(), 160);
      return this.cardSelection();
    }
    if (kind === 'clink') setTimeout(() => void this.cardSnap(), 90);
    if (kind === 'heartbeat') setTimeout(() => void this.throwImpact('soft'), 170);
    if (!this.isEnabled || !ExpoHaptics) return Promise.resolve();
    try {
      const { Rigid, Soft } = ExpoHaptics.ImpactFeedbackStyle;
      void ExpoHaptics.impactAsync(kind === 'sharp' || kind === 'clink' ? Rigid : Soft).catch(() => {});
    } catch {
      // Gracefully ignore
    }
    return Promise.resolve();
  }

  /**
   * Celebratory success feedback when winning the game (fire-and-forget).
   */
  public victory(): Promise<void> {
    if (!this.isEnabled || !ExpoHaptics) return Promise.resolve();
    try {
      void ExpoHaptics.notificationAsync(ExpoHaptics.NotificationFeedbackType.Success).catch(() => {});
    } catch {
      // Gracefully ignore
    }
    return Promise.resolve();
  }
}

export const hapticsService = new HapticsService();
