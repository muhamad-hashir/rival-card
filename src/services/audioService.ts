// src/services/audioService.ts - Background Music & Action Sound Effects Engine for Rival Card
import { settingsService, UserSettings } from './settingsService';
import { soundService } from './soundService';

let ExpoAudio: any = null;
let AudioModule: any = null;
let createAudioPlayer: any = null;
let ExpoAsset: any = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const expoAudio = require('expo-audio');
  if (expoAudio) {
    ExpoAudio = expoAudio;
    AudioModule = expoAudio.AudioModule;
    createAudioPlayer = expoAudio.createAudioPlayer;
  }
} catch {
  ExpoAudio = null;
  AudioModule = null;
  createAudioPlayer = null;
}

try {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const expoAsset = require('expo-asset');
  if (expoAsset && expoAsset.Asset) {
    ExpoAsset = expoAsset.Asset;
  }
} catch {
  ExpoAsset = null;
}

export type BgmTrackType = 'none' | 'menu' | 'gameplay';

export const FINAL_SECONDS_BGM_THRESHOLD = 20;
export const NORMAL_BGM_PLAYBACK_RATE = 1.0;
export const ESCALATED_BGM_PLAYBACK_RATE = 1.18;
export const BASE_GAMEPLAY_BGM_VOLUME = 0.85;
export const ESCALATED_GAMEPLAY_BGM_VOLUME = 0.98;
export const BGM_ESCALATION_RAMP_MS = 1200;
export const BGM_ESCALATION_STEPS = 12;

export interface GameplayBgmIntensityState {
  isEscalated: boolean;
  currentRate: number;
  targetRate: number;
  currentVolume: number;
  targetVolume: number;
  shouldCorrectPitch: boolean;
}

export function shouldEscalateGameplayBgm(
  timeLeftSeconds: number,
  isMatchActive: boolean
): boolean {
  return (
    isMatchActive &&
    Number.isFinite(timeLeftSeconds) &&
    timeLeftSeconds > 0 &&
    timeLeftSeconds <= FINAL_SECONDS_BGM_THRESHOLD
  );
}

// ============================================================================
// Asset Loaders with Safe Fallback Protection
// ============================================================================

function safeWarn(message: string, err?: any): void {
  if (
    typeof process !== 'undefined' &&
    (process.env?.NODE_ENV === 'test' ||
      process.env?.npm_lifecycle_event?.includes('test') ||
      process.argv?.some((a) => a.includes('test')))
  ) {
    return;
  }
  console.warn(message, err);
}

function getMenuBgmAsset(): any {
  try {
    return require('../../assets/sounds/background.mp3');
  } catch (err) {
    safeWarn('[AudioService] Failed to load menu BGM asset (background.mp3):', err);
    return null;
  }
}

function getGameplayBgmAsset(): any {
  try {
    return require('../../assets/sounds/match-background.mp3');
  } catch (err) {
    safeWarn('[AudioService] Failed to load gameplay BGM asset (match-background.mp3):', err);
    return null;
  }
}

function getRivalShoutAsset(): any {
  try {
    return require('../../assets/sounds/game-sounds/rival_shout.mp3');
  } catch {
    try {
      return require('../../assets/sounds/game-sounds/rival-voice.mp3');
    } catch (err) {
      safeWarn('[AudioService] Failed to load rival shout/voice asset:', err);
      return null;
    }
  }
}

function getColorChangeAsset(): any {
  try {
    return require('../../assets/sounds/game-sounds/color-change.mp3');
  } catch (err) {
    safeWarn('[AudioService] Failed to load color change asset:', err);
    return null;
  }
}

function getPlusFourAsset(): any {
  try {
    return require('../../assets/sounds/game-sounds/plus-four.mp3');
  } catch (err) {
    safeWarn('[AudioService] Failed to load plus four asset:', err);
    return null;
  }
}

function getPlusTwoAsset(): any {
  try {
    return require('../../assets/sounds/game-sounds/plus-two.mp3');
  } catch (err) {
    safeWarn('[AudioService] Failed to load plus two asset:', err);
    return null;
  }
}

function getSkipAsset(): any {
  try {
    return require('../../assets/sounds/game-sounds/skip.mp3');
  } catch (err) {
    safeWarn('[AudioService] Failed to load skip asset:', err);
    return null;
  }
}

function getReverseAsset(): any {
  try {
    return require('../../assets/sounds/game-sounds/reverse.mp3');
  } catch (err) {
    safeWarn('[AudioService] Failed to load reverse asset:', err);
    return null;
  }
}

function getSwapAsset(): any {
  try {
    return require('../../assets/sounds/game-sounds/swap.mp3');
  } catch (err) {
    safeWarn('[AudioService] Failed to load swap asset:', err);
    return null;
  }
}

function getMuteAsset(): any {
  try {
    return require('../../assets/sounds/game-sounds/mute.mp3');
  } catch (err) {
    safeWarn('[AudioService] Failed to load mute asset:', err);
    return null;
  }
}

function getShieldAsset(): any {
  try {
    return require('../../assets/sounds/game-sounds/shield.mp3');
  } catch (err) {
    safeWarn('[AudioService] Failed to load shield asset:', err);
    return null;
  }
}

function getMirrorAsset(): any {
  try {
    return require('../../assets/sounds/game-sounds/mirror.mp3');
  } catch (err) {
    safeWarn('[AudioService] Failed to load mirror asset:', err);
    return null;
  }
}

/** Music that kept playing this long counts as fine again. */
const BGM_RETRY_FORGET_MS = 15_000;

/** Wait before background music that stopped by itself is started again: at once, then 1, 2, 4 and at most 8 seconds. */
export function getBgmRetryPause(tries: number): number {
  return tries === 0 ? 0 : Math.min(8000, 500 * 2 ** Math.min(tries, 4));
}

export class AudioService {
  private currentBgmType: BgmTrackType = 'none';
  private currentBgmPlayer: any | null = null;
  private bgmStatusSubscription: { remove?: () => void } | null = null;
  private bgmTransitionEpoch: number = 0;
  private isBgmPaused: boolean = false;
  private masterMuted: boolean = false;
  private pausedByAppState: boolean = false;
  private sfxPlayers: Map<string, any> = new Map();
  private audioModeConfigured: boolean = false;
  private isBgmLoading: boolean = false;
  private isGameplayEscalated: boolean = false;
  private currentBgmRate: number = NORMAL_BGM_PLAYBACK_RATE;
  private targetBgmRate: number = NORMAL_BGM_PLAYBACK_RATE;
  private currentBgmVolume: number = BASE_GAMEPLAY_BGM_VOLUME;
  private targetBgmVolume: number = BASE_GAMEPLAY_BGM_VOLUME;
  private shouldCorrectBgmPitch: boolean = true;
  private bgmRampInterval: ReturnType<typeof setInterval> | null = null;

  constructor() {
    this.initSettingsSubscription();
  }

  private initSettingsSubscription(): void {
    try {
      settingsService.subscribe((settings: UserSettings) => {
        this.handleSettingsChange(settings);
      });
    } catch {
      // Ignore in test environments
    }
  }

  private audioModePromise: Promise<void> | null = null;

  public async ensureAudioMode(forceRefresh: boolean = false): Promise<void> {
    if (this.audioModeConfigured && !forceRefresh) return;
    if (this.audioModePromise) {
      await this.audioModePromise;
      return;
    }
    this.audioModePromise = (async () => {
      try {
        const modeConfig = {
          playsInSilentMode: true,
          playsInSilentModeIOS: true,
          shouldDuckAndroid: true,
          interruptionMode: 'duckOthers',
          allowsRecording: false,
          shouldPlayInBackground: false,
          shouldRouteThroughEarpiece: false,
        };
        if (ExpoAudio && typeof ExpoAudio.setAudioModeAsync === 'function') {
          await ExpoAudio.setAudioModeAsync(modeConfig);
        } else if (AudioModule && typeof AudioModule.setAudioModeAsync === 'function') {
          await AudioModule.setAudioModeAsync(modeConfig);
        }
        this.audioModeConfigured = true;
      } catch (err) {
        safeWarn('[AudioService] Failed to configure audio mode:', err);
      } finally {
        this.audioModePromise = null;
      }
    })();
    await this.audioModePromise;
  }

  private async resolveAudioSource(asset: any): Promise<any> {
    if (!asset) return null;
    if (typeof asset === 'number' && ExpoAsset && typeof ExpoAsset.fromModule === 'function') {
      try {
        const loaded = ExpoAsset.fromModule(asset);
        if (loaded && !loaded.localUri && typeof loaded.downloadAsync === 'function') {
          await loaded.downloadAsync();
        }
        if (loaded?.localUri) {
          return { uri: loaded.localUri };
        }
      } catch (err) {
        safeWarn('[AudioService] Asset download warning, falling back to module source:', err);
      }
    }
    return asset;
  }

  private safeCreatePlayer(source: any): any | null {
    try {
      if (createAudioPlayer && typeof createAudioPlayer === 'function') {
        return createAudioPlayer(source);
      }
      if (ExpoAudio && typeof ExpoAudio.createAudioPlayer === 'function') {
        return ExpoAudio.createAudioPlayer(source);
      }
      return null;
    } catch (err) {
      safeWarn('[AudioService] Failed to create AudioPlayer safely:', err);
      return null;
    }
  }

  public async initAudio(): Promise<void> {
    await this.ensureAudioMode();
    await this.preloadSfx();
    try {
      await soundService.preloadSounds();
    } catch {}
  }

  /**
   * Preloads dedicated player instances for action sound effects on startup.
   */
  public async preloadSfx(): Promise<void> {
    if (!createAudioPlayer && (!ExpoAudio || typeof ExpoAudio.createAudioPlayer !== 'function')) return;
    try {
      await this.ensureAudioMode();
      const sfxAssets: Array<[string, () => any]> = [
        ['rival_shout', getRivalShoutAsset],
        ['color_change', getColorChangeAsset],
        ['plus_four', getPlusFourAsset],
        ['plus_two', getPlusTwoAsset],
        ['skip', getSkipAsset],
        ['reverse', getReverseAsset],
        ['swap', getSwapAsset],
        ['mute', getMuteAsset],
        ['shield', getShieldAsset],
        ['mirror', getMirrorAsset],
      ];

      for (const [key, getter] of sfxAssets) {
        if (this.sfxPlayers.has(key)) continue;
        try {
          const asset = getter();
          if (!asset) continue;
          const player = this.safeCreatePlayer(asset);
          if (player) {
            player.volume = 1.0;
            this.sfxPlayers.set(key, player);
          }
        } catch {
          // Gracefully continue
        }
      }
    } catch {
      // Gracefully continue
    }
  }

  public getCurrentBgmType(): BgmTrackType {
    return this.currentBgmType;
  }

  public isMasterMuted(): boolean {
    return this.masterMuted;
  }

  public syncWithSettings(settings: UserSettings): void {
    const allMuted = !settings.sfxEnabled && !settings.bgmEnabled;
    this.masterMuted = allMuted;
    soundService.setMuted(!settings.sfxEnabled || allMuted);
  }

  public stopAllSfx(): void {
    soundService.stopAll();
    for (const player of this.sfxPlayers.values()) {
      try {
        player.pause?.();
      } catch {}
      try {
        player.seekTo?.(0)?.catch?.(() => {});
      } catch {}
    }
  }

  /**
   * Unified master mute toggle: immediately silences or restores ALL audio
   * (BGM, procedural card SFX, and special card / taunt voice lines).
   */
  public async setMasterMuted(muted: boolean): Promise<void> {
    this.masterMuted = muted;
    soundService.setMuted(muted);

    if (this.currentBgmPlayer) {
      try {
        this.currentBgmPlayer.muted = muted;
      } catch {}
    }

    if (muted) {
      this.pausedByAppState = false;
      this.stopAllSfx();
      await this.pauseBgm();
    }

    await settingsService.updateSettings({
      sfxEnabled: !muted,
      bgmEnabled: !muted,
    });

    if (!muted) {
      await this.resumeBgm();
    }
  }

  /**
   * AppState background/foreground lifecycle handler: pauses all audio on
   * background/inactive and resumes BGM on active only when enabled and unmuted.
   */
  public async handleAppStateChange(nextState: string): Promise<void> {
    if (nextState === 'background' || nextState === 'inactive') {
      if (this.currentBgmType !== 'none' && !this.isBgmPaused) {
        this.pausedByAppState = true;
      }
      this.stopAllSfx();
      await this.pauseBgm();
      return;
    }

    if (nextState === 'active') {
      const wasPausedByBg = this.pausedByAppState;
      this.pausedByAppState = false;
      try {
        const settings = await settingsService.getSettings();
        this.syncWithSettings(settings);
        if (
          settings.bgmEnabled &&
          !this.masterMuted &&
          (wasPausedByBg || this.currentBgmType !== 'none')
        ) {
          await this.resumeBgm();
        }
      } catch {
        // Ignore storage failures on resume
      }
    }
  }

  public getGameplayIntensityState(): GameplayBgmIntensityState {
    return {
      isEscalated: this.isGameplayEscalated,
      currentRate: this.currentBgmRate,
      targetRate: this.targetBgmRate,
      currentVolume: this.currentBgmVolume,
      targetVolume: this.targetBgmVolume,
      shouldCorrectPitch: this.shouldCorrectBgmPitch,
    };
  }

  private getActiveBgmVolume(trackType: BgmTrackType = this.currentBgmType): number {
    return trackType === 'gameplay' ? this.currentBgmVolume : 1.0;
  }

  private clearBgmRampInterval(): void {
    if (this.bgmRampInterval !== null) {
      clearInterval(this.bgmRampInterval);
      this.bgmRampInterval = null;
    }
  }

  private applyPlayerBgmParams(player: any, rate: number, volume: number): void {
    if (!player) return;
    try {
      player.shouldCorrectPitch = this.shouldCorrectBgmPitch;
    } catch {}
    try {
      if (typeof player.setPlaybackRate === 'function') {
        player.setPlaybackRate(rate, 'high');
      } else {
        player.playbackRate = rate;
      }
    } catch {
      try {
        player.playbackRate = rate;
      } catch {}
    }
    try {
      player.volume = Math.max(0, Math.min(1, volume));
    } catch {}
  }

  /**
   * Smoothly ramps gameplay BGM rate (1.0x -> 1.18x, pitch-corrected) and volume (+15% clamped <= 1.0)
   * without restarting or cutting the active loop.
   */
  public escalateGameplayBgm(options?: { immediate?: boolean }): void {
    if (this.isGameplayEscalated) return;

    this.isGameplayEscalated = true;
    this.targetBgmRate = ESCALATED_BGM_PLAYBACK_RATE;
    this.targetBgmVolume = ESCALATED_GAMEPLAY_BGM_VOLUME;
    this.shouldCorrectBgmPitch = true;
    this.clearBgmRampInterval();

    const startRate = this.currentBgmRate;
    const startVolume =
      this.currentBgmType === 'gameplay' ? this.currentBgmVolume : BASE_GAMEPLAY_BGM_VOLUME;

    if (options?.immediate || typeof setInterval !== 'function') {
      this.currentBgmRate = this.targetBgmRate;
      this.currentBgmVolume = this.targetBgmVolume;
      if (this.currentBgmPlayer && this.currentBgmType === 'gameplay' && !this.isBgmPaused) {
        this.applyPlayerBgmParams(
          this.currentBgmPlayer,
          this.currentBgmRate,
          this.currentBgmVolume
        );
      }
      return;
    }

    const totalSteps = BGM_ESCALATION_STEPS;
    const stepMs = Math.max(25, Math.round(BGM_ESCALATION_RAMP_MS / totalSteps));
    let step = 0;

    this.bgmRampInterval = setInterval(() => {
      if (!this.isGameplayEscalated) {
        this.clearBgmRampInterval();
        return;
      }

      step += 1;
      const t = Math.min(1, step / totalSteps);
      // Smooth ease-out glide into high-stakes tempo
      const eased = 1 - Math.pow(1 - t, 2);

      this.currentBgmRate = Number(
        (startRate + (this.targetBgmRate - startRate) * eased).toFixed(3)
      );
      this.currentBgmVolume = Number(
        Math.min(1.0, startVolume + (this.targetBgmVolume - startVolume) * eased).toFixed(3)
      );

      if (this.currentBgmPlayer && this.currentBgmType === 'gameplay' && !this.isBgmPaused) {
        this.applyPlayerBgmParams(
          this.currentBgmPlayer,
          this.currentBgmRate,
          this.currentBgmVolume
        );
      }

      if (step >= totalSteps) {
        this.currentBgmRate = this.targetBgmRate;
        this.currentBgmVolume = this.targetBgmVolume;
        this.clearBgmRampInterval();
      }
    }, stepMs);
  }

  /**
   * Immediately restores gameplay BGM tempo (1.0x) and base volume (0.85),
   * cancelling any in-flight escalation ramp.
   */
  public resetGameplayBgmIntensity(): void {
    this.clearBgmRampInterval();
    const baseVolume = this.currentBgmType === 'gameplay' ? BASE_GAMEPLAY_BGM_VOLUME : 1.0;
    this.isGameplayEscalated = false;
    this.currentBgmRate = NORMAL_BGM_PLAYBACK_RATE;
    this.targetBgmRate = NORMAL_BGM_PLAYBACK_RATE;
    this.currentBgmVolume = baseVolume;
    this.targetBgmVolume = baseVolume;
    this.shouldCorrectBgmPitch = true;

    if (this.currentBgmPlayer && this.currentBgmType === 'gameplay') {
      const targetVol = this.isBgmPaused ? 0.0 : baseVolume;
      this.applyPlayerBgmParams(this.currentBgmPlayer, NORMAL_BGM_PLAYBACK_RATE, targetVol);
    }
  }

  /**
   * Syncs dynamic final-20-seconds BGM escalation with match clock & active play state.
   */
  public updateGameplayBgmIntensity(
    timeLeftSeconds: number,
    isMatchActive: boolean,
    options?: { immediate?: boolean }
  ): void {
    if (shouldEscalateGameplayBgm(timeLeftSeconds, isMatchActive)) {
      if (!this.isGameplayEscalated && !this.isBgmPaused) {
        this.escalateGameplayBgm(options);
      }
      return;
    }

    if (
      this.isGameplayEscalated ||
      this.currentBgmRate !== NORMAL_BGM_PLAYBACK_RATE ||
      this.bgmRampInterval !== null
    ) {
      this.resetGameplayBgmIntensity();
    }
  }

  /**
   * Optional test/hook helper to inspect or attach an active BGM player safely.
   */
  public setActiveBgmPlayerForTesting(
    player: any | null,
    trackType: BgmTrackType = 'gameplay'
  ): void {
    this.clearBgmRampInterval();
    this.currentBgmPlayer = player;
    this.currentBgmType = trackType;
    this.isBgmPaused = false;
    this.isGameplayEscalated = false;
    this.currentBgmRate = NORMAL_BGM_PLAYBACK_RATE;
    this.targetBgmRate = NORMAL_BGM_PLAYBACK_RATE;
    this.currentBgmVolume = trackType === 'gameplay' ? BASE_GAMEPLAY_BGM_VOLUME : 1.0;
    this.targetBgmVolume = this.currentBgmVolume;
    if (player) {
      this.applyPlayerBgmParams(player, this.currentBgmRate, this.currentBgmVolume);
    }
  }

  private attachBgmLoopSafety(player: any, trackType: Exclude<BgmTrackType, 'none'>): void {
    if (!player || typeof player.addListener !== 'function') return;
    // A refused play() reports "not playing" again, for example during a phone call. Without a pause between
    // the tries that never ends and freezes the game.
    let tries = 0;
    let lastTryAt = 0;
    let isTryPlanned = false;

    const playAgain = (fromStart: boolean) => {
      if (isTryPlanned) return;
      isTryPlanned = true;
      const run = async () => {
        try {
          const s = await settingsService.getSettings();
          if (
            !s.bgmEnabled ||
            this.masterMuted ||
            this.isBgmPaused ||
            this.currentBgmPlayer !== player ||
            this.currentBgmType !== trackType
          ) {
            return;
          }
          player.loop = true;
          player.muted = false;
          this.applyPlayerBgmParams(player, this.currentBgmRate, this.getActiveBgmVolume(trackType));
          if (fromStart) player.seekTo?.(0)?.catch?.(() => {});
          player.play();
        } catch {
          // the next status update tries again
        } finally {
          isTryPlanned = false;
        }
      };
      const now = Date.now();
      if (now - lastTryAt > BGM_RETRY_FORGET_MS) tries = 0;
      const pause = getBgmRetryPause(tries++);
      lastTryAt = now + pause;
      if (pause === 0) void run();
      else setTimeout(run, pause);
    };

    try {
      this.bgmStatusSubscription = player.addListener('playbackStatusUpdate', (status: any) => {
        if (this.currentBgmPlayer !== player || this.currentBgmType !== trackType) return;
        if (this.isBgmPaused) return;

        // Expo-audio players created from local modules can finish native load asynchronously after initial play()
        if (status?.didJustFinish) playAgain(true);
        else if (status?.isLoaded && !status?.playing) playAgain(false);
      });
    } catch {
      // Ignore on environments without addListener
    }
  }

  private async startBgmTrack(
    trackType: Exclude<BgmTrackType, 'none'>,
    assetGetter: () => any
  ): Promise<void> {
    const label = trackType === 'menu' ? 'menu' : 'gameplay';
    const epoch = ++this.bgmTransitionEpoch;

    try {
      if (this.currentBgmType === trackType && this.currentBgmPlayer) {
        this.isBgmPaused = false;
        const settings = await settingsService.getSettings();
        if (epoch !== this.bgmTransitionEpoch) return;
        await this.ensureAudioMode(true);
        if (settings.bgmEnabled && !this.masterMuted) {
          try {
            this.currentBgmPlayer.loop = true;
            this.currentBgmPlayer.muted = false;
            this.applyPlayerBgmParams(
              this.currentBgmPlayer,
              this.currentBgmRate,
              this.getActiveBgmVolume(trackType)
            );
            this.currentBgmPlayer.play();
          } catch {}
        }
        return;
      }

      this.currentBgmType = trackType;
      this.isBgmPaused = false;
      this.clearBgmRampInterval();
      const baseVolume = trackType === 'gameplay' ? BASE_GAMEPLAY_BGM_VOLUME : 1.0;
      this.isGameplayEscalated = false;
      this.currentBgmRate = NORMAL_BGM_PLAYBACK_RATE;
      this.targetBgmRate = NORMAL_BGM_PLAYBACK_RATE;
      this.currentBgmVolume = baseVolume;
      this.targetBgmVolume = baseVolume;
      this.shouldCorrectBgmPitch = true;

      const settings = await settingsService.getSettings();
      if (epoch !== this.bgmTransitionEpoch) return;

      await this.stopBgmSoundOnly();
      if (epoch !== this.bgmTransitionEpoch) return;

      const rawAsset = assetGetter();
      if (!rawAsset) {
        safeWarn(`[AudioService] Cannot play ${label} BGM: asset unavailable`);
        return;
      }

      await this.ensureAudioMode(true);
      if (epoch !== this.bgmTransitionEpoch) return;
      this.isBgmLoading = true;

      const resolvedSource = await this.resolveAudioSource(rawAsset);
      if (epoch !== this.bgmTransitionEpoch || this.currentBgmType !== trackType) return;

      const player = this.safeCreatePlayer(resolvedSource);
      if (!player) {
        safeWarn(`[AudioService] Cannot play ${label} BGM: AudioPlayer creation failed`);
        return;
      }

      try {
        player.loop = true;
        player.muted = false;
        this.applyPlayerBgmParams(
          player,
          this.currentBgmRate,
          settings.bgmEnabled && !this.isBgmPaused && !this.masterMuted
            ? this.getActiveBgmVolume(trackType)
            : 0.0
        );
      } catch {}

      if (epoch !== this.bgmTransitionEpoch || this.currentBgmType !== trackType) {
        try {
          player.remove();
        } catch {}
        return;
      }

      this.currentBgmPlayer = player;
      this.attachBgmLoopSafety(player, trackType);

      if (settings.bgmEnabled && !this.isBgmPaused && !this.masterMuted) {
        try {
          player.play();
        } catch (playErr) {
          safeWarn(`[AudioService] Error calling player.play() for ${label} BGM:`, playErr);
        }
      }
    } catch (err) {
      safeWarn(`[AudioService] Failed to play ${label} BGM:`, err);
    } finally {
      this.isBgmLoading = false;
    }
  }

  /**
   * Background Music: Menu Loop (plays across HomeScreen, Modals)
   * Loops seamlessly at volume 1.0.
   */
  public async playMenuBgm(): Promise<void> {
    await this.startBgmTrack('menu', getMenuBgmAsset);
  }

  /**
   * Background Music: Match Loop (plays during active match on GameScreen)
   * Loops comfortably at volume 1.0.
   */
  public async playGameplayBgm(): Promise<void> {
    await this.startBgmTrack('gameplay', getGameplayBgmAsset);
  }

  /**
   * Unloads current BGM track cleanly on unmounts.
   */
  public async stopBgm(): Promise<void> {
    this.bgmTransitionEpoch++;
    this.currentBgmType = 'none';
    this.isBgmPaused = false;
    this.resetGameplayBgmIntensity();
    await this.stopBgmSoundOnly();
  }

  private async stopBgmSoundOnly(): Promise<void> {
    this.clearBgmRampInterval();
    if (this.bgmStatusSubscription) {
      try {
        this.bgmStatusSubscription.remove?.();
      } catch {}
      this.bgmStatusSubscription = null;
    }
    if (this.currentBgmPlayer) {
      const player = this.currentBgmPlayer;
      this.currentBgmPlayer = null;
      try {
        player.pause();
      } catch {}
      try {
        player.remove();
      } catch {}
    }
  }

  /**
   * Pauses the active BGM track immediately (e.g. when BGM toggled off in settings).
   */
  public async pauseBgm(): Promise<void> {
    this.isBgmPaused = true;
    const wasRamping = this.bgmRampInterval !== null;
    this.clearBgmRampInterval();
    if (wasRamping && this.currentBgmRate < this.targetBgmRate) {
      // Allow escalation ramp to resume cleanly if paused mid-transition
      this.isGameplayEscalated = false;
    }
    try {
      if (this.currentBgmPlayer) {
        try {
          this.currentBgmPlayer.pause();
        } catch {}
        try {
          this.currentBgmPlayer.volume = 0.0;
        } catch {}
      }
    } catch (err) {
      safeWarn('[AudioService] Failed to pause BGM:', err);
    }
  }

  /**
   * Resumes the active BGM track immediately (e.g. when BGM toggled on in settings).
   */
  public async resumeBgm(): Promise<void> {
    try {
      const settings = await settingsService.getSettings();
      if (!settings.bgmEnabled || this.masterMuted) return;

      this.isBgmPaused = false;
      await this.ensureAudioMode(true);

      if (this.currentBgmPlayer) {
        try {
          this.currentBgmPlayer.loop = true;
          this.currentBgmPlayer.muted = false;
          this.applyPlayerBgmParams(
            this.currentBgmPlayer,
            this.currentBgmRate,
            this.getActiveBgmVolume()
          );
          this.currentBgmPlayer.play();
        } catch {}
      } else if (this.currentBgmType === 'menu') {
        await this.playMenuBgm();
      } else if (this.currentBgmType === 'gameplay') {
        await this.playGameplayBgm();
      }
    } catch (err) {
      safeWarn('[AudioService] Failed to resume BGM:', err);
    }
  }

  /**
   * Reacts to settings changes (pausing or resuming active track).
   */
  public async handleSettingsChange(settings: UserSettings): Promise<void> {
    try {
      this.syncWithSettings(settings);
      if (!settings.bgmEnabled || this.masterMuted) {
        await this.pauseBgm();
      } else {
        await this.resumeBgm();
      }
      if (!settings.sfxEnabled || this.masterMuted) {
        this.stopAllSfx();
      }
    } catch {
      // Gracefully ignore
    }
  }

  // ============================================================================
  // Reusable Dedicated SFX Player Engine with Seek Rewind
  // ============================================================================

  private async playSfx(
    key: string,
    assetGetter: () => any,
    volume: number = 1.0,
    force: boolean = false
  ): Promise<void> {
    try {
      if (this.masterMuted) return;
      if (!force) {
        const settings = await settingsService.getSettings();
        if (!settings.sfxEnabled || soundService.getMuted() || this.masterMuted) return;
      }

      await this.ensureAudioMode();

      let player = this.sfxPlayers.get(key);
      if (!player) {
        const asset = assetGetter();
        if (!asset) {
          safeWarn('[AudioService] SFX asset unavailable or missing for ' + key);
          return;
        }
        player = this.safeCreatePlayer(asset);
        if (player) {
          this.sfxPlayers.set(key, player);
        }
      }

      if (!player) return;

      // Reuse pattern: ensure non-looping, rewind to 0s and play
      try {
        player.loop = false;
        player.volume = volume;
        if (typeof player.seekTo === 'function') {
          try {
            await player.seekTo(0);
          } catch {}
        }
        player.play();
      } catch (playErr) {
        safeWarn('[AudioService] Error calling player.play() for SFX ' + key + ':', playErr);
      }
    } catch (err) {
      safeWarn('[AudioService] Failed to play SFX ' + key + ':', err);
    }
  }

  // ============================================================================
  // Dedicated Action SFX Methods
  // ============================================================================

  /**
   * SFX: 1-second "RIVAL!" shout triggered when tapping the RIVAL! button.
   */
  public async playRivalShout(): Promise<void> {
    await this.playSfx('rival_shout', getRivalShoutAsset, 1.0);
  }

  /**
   * SFX: Played when choosing a color for a standard Wild card.
   */
  public async playColorChangeSfx(): Promise<void> {
    await this.playSfx('color_change', getColorChangeAsset, 1.0);
  }

  /**
   * SFX: Played when a Wild Draw 4 (+4) card is placed on the discard pile.
   */
  public async playPlusFourSfx(): Promise<void> {
    await this.playSfx('plus_four', getPlusFourAsset, 1.0);
  }

  /**
   * SFX: Played when a Draw Two (+2) card is played.
   */
  public async playPlusTwoSfx(): Promise<void> {
    await this.playSfx('plus_two', getPlusTwoAsset, 1.0);
  }

  /**
   * SFX: Played when a Skip card is played and a player's turn is skipped.
   */
  public async playSkipSfx(): Promise<void> {
    await this.playSfx('skip', getSkipAsset, 1.0);
  }

  /**
   * SFX: Played when a Reverse card is played and turn direction changes.
   */
  public async playReverseSfx(): Promise<void> {
    await this.playSfx('reverse', getReverseAsset, 1.0);
  }

  /**
   * SFX: Played when cards or hands are swapped / passed.
   */
  public async playSwapSfx(): Promise<void> {
    await this.playSfx('swap', getSwapAsset, 1.0);
  }

  /**
   * SFX: Played when toggling mute/audio settings or as an action modifier.
   * Accepts optional `force` flag to give audio confirmation when turning audio off.
   */
  public async playMuteSfx(force: boolean = false): Promise<void> {
    await this.playSfx('mute', getMuteAsset, 1.0, force);
  }

  /**
   * SFX: Custom Shield voice line played when a reactive Shield block resolves.
   */
  public async playShieldBlockSfx(): Promise<void> {
    await this.playSfx('shield', getShieldAsset, 1.0);
  }

  /**
   * SFX: Custom Mirror voice line played when a reactive Mirror or Counter-Mirror resolves.
   */
  public async playMirrorReflectSfx(): Promise<void> {
    await this.playSfx('mirror', getMirrorAsset, 1.0);
  }

  /**
   * Common SFX Convenience Methods (card play, draw, clicks, win chime)
   */
  public async playCardDraw(): Promise<void> {
    try {
      await soundService.playCardDraw();
    } catch {}
  }

  public async playCardPlay(): Promise<void> {
    try {
      await soundService.playCardSnap();
    } catch {}
  }

  public async playButtonClick(): Promise<void> {
    try {
      await soundService.playCardSnap();
    } catch {}
  }

  public async playTurnAlert(): Promise<void> {
    try {
      await soundService.playRivalCallout();
    } catch {}
  }

  public async playWinChime(): Promise<void> {
    try {
      await soundService.playWinChime();
    } catch {}
  }
}

export const audioService = new AudioService();
