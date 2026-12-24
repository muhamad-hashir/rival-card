// src/services/soundService.ts - Audio Sound Effects Service for Rival Card
import type { ThrowSound } from '../constants/throwables';

const isWeb = typeof window !== 'undefined' && typeof window.document !== 'undefined';

// Safely require expo-audio inside a try/catch block so Audio fails gracefully
let ExpoAudio: typeof import('expo-audio') | null = null;
let AudioModule: any = null;
let createAudioPlayer: any = null;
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

const THROW_SAMPLE_RATE = 22050;

type SoundType = 'cardSnap' | 'cardDraw' | 'penalty' | 'rivalCallout' | 'winChime' | 'error' | ThrowSound;

class SoundService {
  private isMuted: boolean = false;
  private soundCache: Map<SoundType, string> = new Map();
  private players: Map<SoundType, any> = new Map();
  private audioModeConfigured: boolean = false;

  constructor() {
    this.pregenerateSounds();
  }

  public setMuted(muted: boolean): void {
    this.isMuted = muted;
    if (muted) {
      this.stopAll();
    }
  }

  public stopAll(): void {
    for (const player of this.players.values()) {
      try {
        player.pause?.();
      } catch {}
      try {
        player.seekTo?.(0)?.catch?.(() => {});
      } catch {}
    }
  }

  public getMuted(): boolean {
    return this.isMuted;
  }

  public toggleMute(): boolean {
    this.isMuted = !this.isMuted;
    return this.isMuted;
  }

  private audioModePromise: Promise<void> | null = null;

  public async ensureAudioMode(): Promise<void> {
    if (this.audioModeConfigured) return;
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
        if (!isWeb && ExpoAudio && typeof ExpoAudio.setAudioModeAsync === 'function') {
          await ExpoAudio.setAudioModeAsync(modeConfig as any);
        } else if (!isWeb && AudioModule && typeof AudioModule.setAudioModeAsync === 'function') {
          await AudioModule.setAudioModeAsync(modeConfig);
        }
        this.audioModeConfigured = true;
      } catch {
        // Ignore if not supported in environment
      } finally {
        this.audioModePromise = null;
      }
    })();
    await this.audioModePromise;
  }

  /**
   * Generates procedural PCM audio data URIs for all sounds.
   */
  private pregenerateSounds(): void {
    this.soundCache.set('cardSnap', this.generateCardSnapDataUri());
    this.soundCache.set('cardDraw', this.generateCardDrawDataUri());
    this.soundCache.set('penalty', this.generatePenaltyDataUri());
    this.soundCache.set('rivalCallout', this.generateRivalCalloutDataUri());
    this.soundCache.set('winChime', this.generateWinChimeDataUri());
    this.soundCache.set('error', this.generateErrorDataUri());
    this.soundCache.set('splat', this.generateSplatDataUri());
  }

  /**
   * Preloads dedicated player instances on startup for common SFX.
   */
  public async preloadSounds(): Promise<void> {
    if (isWeb) return;
    if (!createAudioPlayer && (!ExpoAudio || typeof ExpoAudio.createAudioPlayer !== 'function')) return;
    try {
      await this.ensureAudioMode();
      const soundTypes: SoundType[] = ['cardSnap', 'cardDraw', 'penalty', 'rivalCallout', 'winChime', 'error', 'splat'];
      for (const type of soundTypes) {
        if (this.players.has(type)) continue;
        const uri = this.soundCache.get(type);
        if (!uri) continue;
        try {
          let player: any = null;
          if (createAudioPlayer && typeof createAudioPlayer === 'function') {
            player = createAudioPlayer({ uri });
          } else if (ExpoAudio && typeof ExpoAudio.createAudioPlayer === 'function') {
            player = ExpoAudio.createAudioPlayer({ uri });
          }
          if (player) {
            player.volume = 0.85;
            this.players.set(type, player);
          }
        } catch {
          // Fall back gracefully
        }
      }
    } catch {
      // Ignore preloading errors
    }
  }

  public async play(type: SoundType): Promise<void> {
    if (this.isMuted) return;
    if (!this.soundCache.has(type)) this.generateThrowSound(type);

    // Web Audio Fallback for instantaneous playback on web
    if (isWeb && typeof window !== 'undefined' && (window as any).AudioContext) {
      try {
        this.playWebAudio(type);
        return;
      } catch {
        // Fall back to silent
      }
    }

    // If ExpoAudio native module is not available, gracefully return
    if (!createAudioPlayer && (!ExpoAudio || typeof ExpoAudio.createAudioPlayer !== 'function')) {
      return;
    }

    try {
      if (!this.audioModeConfigured) {
        await this.ensureAudioMode();
      }
      let player = this.players.get(type);

      // If not yet preloaded, lazy-create and cache instance
      if (!player) {
        const uri = this.soundCache.get(type);
        if (!uri) return;
        try {
          if (createAudioPlayer && typeof createAudioPlayer === 'function') {
            player = createAudioPlayer({ uri });
          } else if (ExpoAudio && typeof ExpoAudio.createAudioPlayer === 'function') {
            player = ExpoAudio.createAudioPlayer({ uri });
          }
          if (player) {
            player.volume = 0.85;
            this.players.set(type, player);
          }
        } catch {
          return;
        }
      }

      if (!player) return;

      // Reuse pattern: rewind to 0 and play without blocking JS thread callers
      try {
        player.volume = 0.85;
        if (typeof player.seekTo === 'function') {
          try {
            const seekResult = player.seekTo(0);
            if (seekResult && typeof seekResult.then === 'function') {
              void seekResult
                .then(() => {
                  try {
                    player.play();
                  } catch {}
                })
                .catch(() => {
                  try {
                    player.play();
                  } catch {}
                });
              return;
            }
          } catch {}
        }
        player.play();
      } catch {
        // Guard check: fallback silently without breaking game logic
      }
    } catch {
      // Gracefully ignore audio errors (e.g. on headless simulator/Expo Go environments)
    }
  }

  public playCardSnap(): Promise<void> {
    void this.play('cardSnap').catch(() => {});
    return Promise.resolve();
  }

  public playCardPlay(): Promise<void> {
    return this.playCardSnap();
  }

  public playButtonClick(): Promise<void> {
    return this.playCardSnap();
  }

  public playTurnAlert(): Promise<void> {
    return this.playRivalCallout();
  }

  public playCardDraw(): Promise<void> {
    void this.play('cardDraw').catch(() => {});
    return Promise.resolve();
  }

  public playPenalty(): Promise<void> {
    void this.play('penalty').catch(() => {});
    return Promise.resolve();
  }

  public playRivalCallout(): Promise<void> {
    void this.play('rivalCallout').catch(() => {});
    return Promise.resolve();
  }

  public playWinChime(): Promise<void> {
    void this.play('winChime').catch(() => {});
    return Promise.resolve();
  }

  public playError(): Promise<void> {
    void this.play('error').catch(() => {});
    return Promise.resolve();
  }

  public playThrowSound(sound: ThrowSound): Promise<void> {
    void this.play(sound).catch(() => {});
    return Promise.resolve();
  }

  // ==========================================================================
  // PROCEDURAL AUDIO SYNTHESIS HELPERS
  // ==========================================================================

  private playWebAudio(type: SoundType): void {
    const AudioCtx = (window as any).AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();

    switch (type) {
      case 'cardSnap': {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(420, ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(140, ctx.currentTime + 0.06);
        gain.gain.setValueAtTime(0.5, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.06);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.06);
        break;
      }
      case 'cardDraw': {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(260, ctx.currentTime);
        osc.frequency.linearRampToValueAtTime(380, ctx.currentTime + 0.08);
        gain.gain.setValueAtTime(0.3, ctx.currentTime);
        gain.gain.linearRampToValueAtTime(0.001, ctx.currentTime + 0.08);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.08);
        break;
      }
      case 'penalty': {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(220, ctx.currentTime);
        osc.frequency.linearRampToValueAtTime(110, ctx.currentTime + 0.2);
        gain.gain.setValueAtTime(0.4, ctx.currentTime);
        gain.gain.linearRampToValueAtTime(0.001, ctx.currentTime + 0.2);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.2);
        break;
      }
      case 'rivalCallout': {
        const osc1 = ctx.createOscillator();
        const osc2 = ctx.createOscillator();
        const gain = ctx.createGain();
        osc1.type = 'sine';
        osc2.type = 'sine';
        osc1.frequency.setValueAtTime(523.25, ctx.currentTime); // C5
        osc1.frequency.setValueAtTime(659.25, ctx.currentTime + 0.08); // E5
        osc2.frequency.setValueAtTime(783.99, ctx.currentTime); // G5
        osc2.frequency.setValueAtTime(1046.5, ctx.currentTime + 0.08); // C6
        gain.gain.setValueAtTime(0.4, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
        osc1.connect(gain);
        osc2.connect(gain);
        gain.connect(ctx.destination);
        osc1.start();
        osc2.start();
        osc1.stop(ctx.currentTime + 0.25);
        osc2.stop(ctx.currentTime + 0.25);
        break;
      }
      case 'winChime': {
        const notes = [523.25, 659.25, 783.99, 1046.5]; // C5, E5, G5, C6
        notes.forEach((freq, idx) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          const start = ctx.currentTime + idx * 0.1;
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, start);
          gain.gain.setValueAtTime(0.35, start);
          gain.gain.exponentialRampToValueAtTime(0.001, start + 0.35);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(start);
          osc.stop(start + 0.35);
        });
        break;
      }
      case 'error': {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'square';
        osc.frequency.setValueAtTime(150, ctx.currentTime);
        osc.frequency.setValueAtTime(120, ctx.currentTime + 0.07);
        gain.gain.setValueAtTime(0.3, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.15);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.15);
        break;
      }
      case 'squish':
      case 'slap':
      case 'fuse':
      case 'boom': {
        void new (window as any).Audio(this.soundCache.get(type)).play().catch(() => {});
        void ctx.close().catch(() => {});
        break;
      }
      case 'splat': {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(240, ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(65, ctx.currentTime + 0.16);
        gain.gain.setValueAtTime(0.5, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.2);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.2);
        break;
      }
    }
  }

  private generateCardSnapDataUri(): string {
    const sampleRate = 22050;
    const duration = 0.07;
    const numSamples = Math.floor(sampleRate * duration);
    const samples: number[] = new Array(numSamples);

    for (let i = 0; i < numSamples; i++) {
      const t = i / sampleRate;
      const freq = 450 - t * 3000;
      const decay = Math.exp(-t * 45);
      samples[i] = Math.sin(2 * Math.PI * freq * t) * decay * 0.6;
    }
    return this.createWavDataUri(samples, sampleRate);
  }

  private generateCardDrawDataUri(): string {
    const sampleRate = 22050;
    const duration = 0.09;
    const numSamples = Math.floor(sampleRate * duration);
    const samples: number[] = new Array(numSamples);

    for (let i = 0; i < numSamples; i++) {
      const t = i / sampleRate;
      const freq = 220 + t * 1500;
      const envelope = Math.sin((Math.PI * t) / duration);
      samples[i] = Math.sin(2 * Math.PI * freq * t) * envelope * 0.4;
    }
    return this.createWavDataUri(samples, sampleRate);
  }

  private generatePenaltyDataUri(): string {
    const sampleRate = 22050;
    const duration = 0.22;
    const numSamples = Math.floor(sampleRate * duration);
    const samples: number[] = new Array(numSamples);

    for (let i = 0; i < numSamples; i++) {
      const t = i / sampleRate;
      const freq = 200 - t * 450;
      const decay = 1 - t / duration;
      const tone = Math.sin(2 * Math.PI * Math.max(60, freq) * t);
      samples[i] = (tone > 0 ? 0.35 : -0.35) * decay;
    }
    return this.createWavDataUri(samples, sampleRate);
  }

  private generateRivalCalloutDataUri(): string {
    const sampleRate = 22050;
    const duration = 0.25;
    const numSamples = Math.floor(sampleRate * duration);
    const samples: number[] = new Array(numSamples);

    for (let i = 0; i < numSamples; i++) {
      const t = i / sampleRate;
      const freq = t < 0.1 ? 523 : 784;
      const decay = Math.exp(-((t % 0.1) * 12));
      samples[i] = Math.sin(2 * Math.PI * freq * t) * decay * 0.5;
    }
    return this.createWavDataUri(samples, sampleRate);
  }

  private generateWinChimeDataUri(): string {
    const sampleRate = 22050;
    const duration = 0.45;
    const numSamples = Math.floor(sampleRate * duration);
    const samples: number[] = new Array(numSamples);

    for (let i = 0; i < numSamples; i++) {
      const t = i / sampleRate;
      let freq = 523.25;
      if (t > 0.1) freq = 659.25;
      if (t > 0.2) freq = 783.99;
      if (t > 0.3) freq = 1046.5;
      const decay = Math.exp(-((t % 0.1) * 8));
      samples[i] = Math.sin(2 * Math.PI * freq * t) * decay * 0.45;
    }
    return this.createWavDataUri(samples, sampleRate);
  }

  private generateErrorDataUri(): string {
    const sampleRate = 22050;
    const duration = 0.14;
    const numSamples = Math.floor(sampleRate * duration);
    const samples: number[] = new Array(numSamples);

    for (let i = 0; i < numSamples; i++) {
      const t = i / sampleRate;
      const freq = 140;
      const wave = Math.sin(2 * Math.PI * freq * t) > 0 ? 0.3 : -0.3;
      const decay = 1 - t / duration;
      samples[i] = wave * decay;
    }
    return this.createWavDataUri(samples, sampleRate);
  }

  /** A short crack, then a wet, falling "blop". */
  private generateSplatDataUri(): string {
    const sampleRate = 22050;
    const duration = 0.24;
    const numSamples = Math.floor(sampleRate * duration);
    const samples: number[] = new Array(numSamples);
    let seed = 7;
    let soft = 0;
    let phase = 0;

    for (let i = 0; i < numSamples; i++) {
      const t = i / sampleRate;
      seed = (seed * 16807) % 2147483647;
      const noise = (seed / 2147483647) * 2 - 1;
      // Smoothed more and more, so the bright crack turns into a dull squelch
      soft += (noise - soft) * (0.08 + 0.6 * Math.exp(-t * 70));
      phase += (2 * Math.PI * (65 + 190 * Math.exp(-t * 22))) / sampleRate;
      const wobble = 0.75 + 0.25 * Math.sin(2 * Math.PI * 34 * t);
      const fadeOut = Math.min(1, (duration - t) / 0.03);
      samples[i] = (soft * 1.1 * Math.exp(-t * 20) * wobble + Math.sin(phase) * 0.5 * Math.exp(-t * 16)) * fadeOut;
    }
    const peak = Math.max(...samples.map(Math.abs));
    return this.createWavDataUri(samples.map((sample) => (sample / peak) * 0.8), sampleRate);
  }

  /** Makes the sounds of a thrown item while it flies, so app start does not have to wait for them. */
  public prepareThrowSounds(sounds: readonly ThrowSound[]): void {
    if (this.isMuted) return;
    sounds.forEach((sound) => {
      if (!this.soundCache.has(sound)) this.generateThrowSound(sound);
      if (isWeb || this.players.has(sound) || typeof createAudioPlayer !== 'function') return;
      try {
        const player = createAudioPlayer({ uri: this.soundCache.get(sound)! });
        player.volume = 0.85;
        this.players.set(sound, player);
      } catch {
        // play() tries again
      }
    });
  }

  private generateThrowSound(sound: SoundType): void {
    const fall = (from: number, to: number, speed: number) => {
      let phase = 0;
      return (t: number) => {
        phase += (2 * Math.PI * (to + (from - to) * Math.exp(-t * speed))) / THROW_SAMPLE_RATE;
        return Math.sin(phase);
      };
    };
    let soft = 0;
    /** Noise with less treble the lower `brightness` is, from 1 to 0. */
    const muffle = (noise: number, brightness: number) => (soft += (noise - soft) * brightness);

    if (sound === 'squish') {
      // Two wet blobs, the second one smaller and higher
      const first = fall(210, 55, 20);
      const second = fall(330, 90, 26);
      this.soundCache.set(sound, this.synthesize(0.3, 0.75, (t, noise) => {
        const late = Math.max(0, t - 0.09);
        const wet = muffle(noise, 0.06 + 0.25 * Math.exp(-t * 30)) * (0.6 + 0.4 * Math.sin(2 * Math.PI * 27 * t));
        const blobs = first(t) * 0.5 * Math.exp(-t * 18) + (t > 0.09 ? second(late) * 0.35 * Math.exp(-late * 24) : 0);
        return wet * 1.6 * Math.exp(-t * 11) + blobs;
      }));
    } else if (sound === 'slap') {
      // A bright, dry crack with a little thump under it
      const thump = fall(260, 95, 45);
      this.soundCache.set(sound, this.synthesize(0.16, 0.75, (t, noise) =>
        muffle(noise, 0.75) * Math.exp(-t * 65) + thump(t) * 0.45 * Math.exp(-t * 32)
      ));
    } else if (sound === 'fuse') {
      // Hiss without bass, with random crackles
      let crackle = 0;
      this.soundCache.set(sound, this.synthesize(0.6, 0.35, (t, noise) => {
        crackle = Math.abs(noise) > 0.9985 ? 1 : crackle * 0.992;
        return (noise - muffle(noise, 0.35)) * (0.35 + 0.65 * crackle) * Math.min(1, t / 0.04);
      }));
    } else if (sound === 'boom') {
      // Round and soft, more "poof" than explosion
      const body = fall(125, 42, 12);
      this.soundCache.set(sound, this.synthesize(0.5, 0.8, (t, noise) => {
        const puff = muffle(noise, 0.03 + 0.12 * Math.exp(-t * 18));
        return (body(t) * 0.8 * Math.exp(-t * 8) + puff * 1.8 * Math.exp(-t * 7)) * Math.min(1, t / 0.006);
      }));
    } else if (sound === 'freeze') {
      // Small glass bells, one after the other, over a frosty crackle
      const bells = [[0, 2093], [0.05, 2794], [0.1, 3520], [0.17, 4186]];
      let crackle = 0;
      this.soundCache.set(sound, this.synthesize(0.5, 0.55, (t, noise) => {
        crackle = Math.abs(noise) > 0.996 ? 1 : crackle * 0.985;
        const ring = bells.reduce((sum, [start, pitch]) => {
          const age = t - start;
          return age < 0 ? sum : sum + Math.sin(2 * Math.PI * pitch * age) * Math.min(1, age / 0.002) * Math.exp(-age * 13);
        }, 0);
        return ring * 0.4 + (noise - muffle(noise, 0.4)) * crackle * 0.9 * Math.exp(-t * 7);
      }));
    } else if (sound === 'whoosh') {
      // Air only, brightest just before the hit
      this.soundCache.set(sound, this.synthesize(0.3, 0.4, (t, noise) => {
        const swell = Math.min(1, t / 0.24) ** 2;
        return muffle(noise, 0.05 + 0.3 * swell) * swell;
      }));
    } else if (sound === 'bonk') {
      // A hollow knock, then the squeak of a toy
      const knock = fall(520, 300, 30);
      let phase = 0;
      this.soundCache.set(sound, this.synthesize(0.36, 0.75, (t, noise) => {
        const late = t - 0.07;
        phase += (2 * Math.PI * (900 + 900 * Math.sin(Math.min(1, Math.max(0, late) / 0.2) * Math.PI))) / THROW_SAMPLE_RATE;
        const squeak = late < 0 ? 0 : Math.sin(phase + 0.6 * Math.sin(phase * 2)) * Math.min(1, late / 0.015) * Math.exp(-late * 11);
        return knock(t) * Math.exp(-t * 22) + muffle(noise, 0.5) * 0.4 * Math.exp(-t * 90) + squeak * 0.4;
      }));
    } else if (sound === 'rustle') {
      // Wrapping paper, then two warm notes
      this.soundCache.set(sound, this.synthesize(0.6, 0.5, (t, noise) => {
        const paper = muffle(noise, 0.3) * (0.4 + 0.6 * Math.abs(Math.sin(2 * Math.PI * 11 * t))) * Math.exp(-t * 14);
        return [[0.04, 659], [0.17, 880]].reduce((sum, [start, pitch]) => {
          const age = t - start;
          if (age < 0) return sum;
          const tone = Math.sin(2 * Math.PI * pitch * age) + 0.25 * Math.sin(4 * Math.PI * pitch * age);
          return sum + tone * 0.45 * Math.min(1, age / 0.015) * Math.exp(-age * 7);
        }, paper * 0.8);
      }));
    } else if (sound === 'clink') {
      // Two cups touch, and touch once more. The overtones of china are not in tune
      const overtones = [[2350, 1, 14], [3910, 0.6, 20], [6120, 0.35, 32]];
      this.soundCache.set(sound, this.synthesize(0.45, 0.55, (t) =>
        [[0, 1], [0.085, 0.45]].reduce((sum, [start, loudness]) => {
          const age = t - start;
          if (age < 0) return sum;
          const ring = overtones.reduce((all, [pitch, part, fade]) => all + part * Math.sin(2 * Math.PI * pitch * age) * Math.exp(-age * fade), 0);
          return sum + ring * loudness * Math.min(1, age / 0.001);
        }, 0)
      ));
    } else if (sound === 'pops') {
      // Two soft bubbles, the second one higher
      const phases = [0, 0];
      this.soundCache.set(sound, this.synthesize(0.36, 0.6, (t) =>
        [[0, 340], [0.13, 480]].reduce((sum, [start, pitch], i) => {
          const age = t - start;
          if (age < 0) return sum;
          phases[i] += (2 * Math.PI * pitch * (1 + 0.8 * (1 - Math.exp(-age * 22)))) / THROW_SAMPLE_RATE;
          return sum + Math.sin(phases[i]) * Math.min(1, age / 0.008) * Math.exp(-age * 17);
        }, 0)
      ));
    }
  }

  /** Builds a sound from a formula for each moment. `peak` is its loudness, below 1 so it never clips. */
  private synthesize(seconds: number, peak: number, at: (t: number, noise: number) => number): string {
    const samples: number[] = new Array(Math.floor(THROW_SAMPLE_RATE * seconds));
    let seed = 7;
    let loudest = 0;
    for (let i = 0; i < samples.length; i++) {
      const t = i / THROW_SAMPLE_RATE;
      seed = (seed * 16807) % 2147483647;
      samples[i] = at(t, (seed / 2147483647) * 2 - 1) * Math.min(1, (seconds - t) / 0.03);
      loudest = Math.max(loudest, Math.abs(samples[i]));
    }
    return this.createWavDataUri(samples.map((sample) => (sample / loudest) * peak), THROW_SAMPLE_RATE);
  }

  private createWavDataUri(samples: number[], sampleRate: number): string {
    const buffer = new ArrayBuffer(44 + samples.length * 2);
    const view = new DataView(buffer);

    this.writeString(view, 0, 'RIFF');
    view.setUint32(4, 36 + samples.length * 2, true);
    this.writeString(view, 8, 'WAVE');
    this.writeString(view, 12, 'fmt ');
    view.setUint32(16, 16, true); // PCM
    view.setUint16(20, 1, true); // Linear quantization
    view.setUint16(22, 1, true); // Mono
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true); // Byte rate
    view.setUint16(32, 2, true); // Block align
    view.setUint16(34, 16, true); // 16-bit
    this.writeString(view, 36, 'data');
    view.setUint32(40, samples.length * 2, true);

    let offset = 44;
    for (let i = 0; i < samples.length; i++) {
      const clamped = Math.max(-1, Math.min(1, samples[i]));
      view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
      offset += 2;
    }

    const bytes = new Uint8Array(buffer);
    let binary = '';
    for (let i = 0; i < bytes.byteLength; i++) {
      binary += String.fromCharCode(bytes[i]);
    }

    const base64 =
      typeof btoa !== 'undefined'
        ? btoa(binary)
        : (global as any).Buffer
        ? (global as any).Buffer.from(binary, 'binary').toString('base64')
        : '';

    return `data:audio/wav;base64,${base64}`;
  }

  private writeString(view: DataView, offset: number, string: string): void {
    for (let i = 0; i < string.length; i++) {
      view.setUint8(offset + i, string.charCodeAt(i));
    }
  }
}

export const soundService = new SoundService();
