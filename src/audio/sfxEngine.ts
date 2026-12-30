import { soundManager } from '../utils/soundManager';

/**
 * Hybrid Studio-MP3 + Procedural Fallback SFX Engine for Elemental Arena.
 * Plays preloaded Web Audio AudioBuffers from `/sfx/*.mp3` (14 files) with ±5% pitch jitter,
 * falling back to procedural Web Audio synthesis only if an MP3 fails to load.
 */
class SfxEngine {
  private ctx: AudioContext | null = null;
  private muted: boolean = false;
  private volume: number = 0.85;

  constructor() {
    if (typeof window !== 'undefined') {
      this.muted = window.localStorage.getItem('ea_muted') === '1';
      const savedVol = Number(window.localStorage.getItem('ea_sfx_vol'));
      if (Number.isFinite(savedVol) && savedVol >= 0 && savedVol <= 1) {
        this.volume = savedVol;
      }
    }
  }

  private jitter(): number {
    // ±5% pitch variation so repeated SFX never sound robotic
    return 0.95 + Math.random() * 0.1;
  }

  private getContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public getVolume(): number {
    return this.volume;
  }

  public setVolume(next: number): void {
    this.volume = Math.max(0, Math.min(1, next));
    soundManager.setVolume(this.volume);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('ea_sfx_vol', String(this.volume));
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    soundManager.setMuted(muted);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('ea_muted', muted ? '1' : '0');
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  private playNoiseBurst(
    ctx: AudioContext,
    duration: number,
    filterFreq: number,
    filterType: BiquadFilterType,
    volume: number,
    delay = 0
  ): void {
    const bufferSize = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i += 1) {
      data[i] = (Math.random() * 2 - 1) * Math.exp((-i / bufferSize) * 4);
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(filterFreq, ctx.currentTime + delay);

    const scaledVol = Math.max(0.001, volume * this.volume);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(scaledVol, ctx.currentTime + delay);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + delay + duration);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    noise.start(ctx.currentTime + delay);
    noise.stop(ctx.currentTime + delay + duration);
  }

  private playTone(
    ctx: AudioContext,
    type: OscillatorType,
    startFreq: number,
    endFreq: number,
    duration: number,
    volume: number,
    delay = 0
  ): void {
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    const j = this.jitter();
    const scaledVol = Math.max(0.001, volume * this.volume);
    osc.type = type;
    osc.frequency.setValueAtTime(startFreq * j, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq * j), t + duration);

    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(scaledVol, t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, t + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(t);
    osc.stop(t + duration + 0.02);
  }

  public playUiClick(): void {
    soundManager.play('ui_click', 0.72, () => {
      const ctx = this.getContext();
      if (!ctx) return;
      this.playTone(ctx, 'triangle', 520, 680, 0.05, 0.05);
    });
  }

  public playUiHover(): void {
    soundManager.play('ui_hover', 0.45, () => {
      const ctx = this.getContext();
      if (!ctx) return;
      this.playTone(ctx, 'sine', 760, 880, 0.035, 0.025);
    });
  }

  public playCardSelect(): void {
    soundManager.play('ui_click', 0.7, () => {
      const ctx = this.getContext();
      if (!ctx) return;
      this.playNoiseBurst(ctx, 0.07, 1900, 'bandpass', 0.09);
      this.playTone(ctx, 'triangle', 520, 680, 0.06, 0.045);
    });
  }

  public playCardSlam(isCombo = false): void {
    soundManager.play('card_play', 0.9, () => {
      const ctx = this.getContext();
      if (!ctx) return;
      this.playTone(ctx, 'sine', 135, 38, 0.24, 0.32);
      this.playNoiseBurst(ctx, 0.14, 340, 'lowpass', 0.24);
      this.playTone(ctx, 'triangle', 820, 740, 0.18, 0.05, 0.02);
    });
    if (isCombo) {
      soundManager.play('buff_apply', 0.85, () => {
        const ctx = this.getContext();
        if (!ctx) return;
        this.playTone(ctx, 'sine', 523.25, 523.25, 0.32, 0.09, 0.05);
        this.playTone(ctx, 'sine', 659.25, 659.25, 0.36, 0.09, 0.11);
        this.playTone(ctx, 'sine', 783.99, 1046.5, 0.45, 0.1, 0.17);
      });
    }
  }

  public playAttackStrike(heavy = false): void {
    soundManager.play('attack_melee', heavy ? 0.98 : 0.86, () => {
      const ctx = this.getContext();
      if (!ctx) return;
      this.playNoiseBurst(ctx, 0.16, 2600, 'bandpass', 0.2);
      this.playTone(
        ctx,
        'sawtooth',
        heavy ? 180 : 220,
        42,
        heavy ? 0.36 : 0.22,
        heavy ? 0.28 : 0.18,
        0.05
      );
      this.playTone(
        ctx,
        'sine',
        heavy ? 95 : 120,
        28,
        heavy ? 0.45 : 0.26,
        heavy ? 0.38 : 0.24,
        0.05
      );
      if (heavy) {
        this.playNoiseBurst(ctx, 0.35, 520, 'lowpass', 0.3, 0.06);
      }
    });
  }

  public playTrapTrigger(): void {
    soundManager.play('trap_trigger', 0.92, () => {
      const ctx = this.getContext();
      if (!ctx) return;
      this.playTone(ctx, 'sawtooth', 310, 920, 0.22, 0.12);
      this.playTone(ctx, 'triangle', 1480, 740, 0.34, 0.11, 0.08);
      this.playTone(ctx, 'sine', 2093, 1244, 0.28, 0.08, 0.12);
      this.playNoiseBurst(ctx, 0.24, 4200, 'highpass', 0.18, 0.06);
    });
  }

  public playShieldGain(): void {
    soundManager.play('shield_block', 0.9, () => {
      const ctx = this.getContext();
      if (!ctx) return;
      this.playTone(ctx, 'triangle', 440, 430, 0.38, 0.14);
      this.playTone(ctx, 'sine', 880, 865, 0.32, 0.08, 0.02);
      this.playTone(ctx, 'sine', 1318, 1290, 0.22, 0.04, 0.03);
    });
  }

  public playHeal(): void {
    soundManager.play('buff_apply', 0.8, () => {
      const ctx = this.getContext();
      if (!ctx) return;
      this.playTone(ctx, 'sine', 523.25, 587.33, 0.28, 0.09, 0);
      this.playTone(ctx, 'sine', 659.25, 783.99, 0.32, 0.09, 0.09);
      this.playTone(ctx, 'sine', 1046.5, 1046.5, 0.42, 0.08, 0.18);
    });
  }

  public playHeroSkill(element?: 'fire' | 'water' | 'earth' | 'wind' | 'dark'): void {
    const key = element === 'water' ? 'skill_ice' : 'skill_fire';
    soundManager.play(key, 0.92, () => {
      const ctx = this.getContext();
      if (!ctx) return;
      this.playTone(ctx, 'sawtooth', 165, 330, 0.28, 0.11);
      this.playTone(ctx, 'triangle', 330, 660, 0.38, 0.12, 0.08);
      this.playNoiseBurst(ctx, 0.26, 1200, 'bandpass', 0.14, 0.05);
    });
  }

  public playEndTurn(): void {
    soundManager.play('ui_click', 0.78, () => {
      const ctx = this.getContext();
      if (!ctx) return;
      this.playTone(ctx, 'triangle', 392, 293.66, 0.3, 0.14);
      this.playTone(ctx, 'sine', 784, 587.33, 0.34, 0.07, 0.02);
      this.playTone(ctx, 'sine', 110, 62, 0.18, 0.16, 0.03);
    });
  }

  public playVictory(): void {
    soundManager.play(
      'victory',
      0.95,
      () => {
        const ctx = this.getContext();
        if (!ctx) return;
        const notes = [392, 493.88, 587.33, 783.99];
        notes.forEach((n, i) => {
          this.playTone(ctx, 'triangle', n, n, 0.55, 0.12, i * 0.11);
          this.playTone(ctx, 'sine', n * 0.5, n * 0.5, 0.65, 0.08, i * 0.11);
        });
      },
      0
    );
  }

  public playDefeat(): void {
    soundManager.play(
      'defeat',
      0.95,
      () => {
        const ctx = this.getContext();
        if (!ctx) return;
        const notes = [311.13, 277.18, 246.94, 196.0];
        notes.forEach((n, i) => {
          this.playTone(ctx, 'sawtooth', n, n * 0.98, 0.55, 0.08, i * 0.15);
        });
      },
      0
    );
  }

  public playPowerShowcase(element: 'fire' | 'water' | 'earth' | 'wind' | 'dark'): void {
    const keyMap = {
      fire: 'skill_fire',
      water: 'skill_ice',
      earth: 'shield_block',
      wind: 'attack_ranged',
      dark: 'trap_trigger',
    } as const;
    soundManager.play(keyMap[element], 0.85, () => {
      const ctx = this.getContext();
      if (!ctx) return;
      switch (element) {
        case 'fire':
          this.playNoiseBurst(ctx, 0.32, 650, 'bandpass', 0.16);
          this.playTone(ctx, 'sawtooth', 140, 260, 0.3, 0.08);
          break;
        case 'water':
          this.playTone(ctx, 'sine', 640, 960, 0.34, 0.07);
          this.playTone(ctx, 'triangle', 1280, 1020, 0.3, 0.05, 0.06);
          break;
        case 'earth':
          this.playTone(ctx, 'sine', 95, 52, 0.38, 0.22);
          this.playTone(ctx, 'triangle', 220, 180, 0.26, 0.08, 0.03);
          break;
        case 'wind':
          this.playNoiseBurst(ctx, 0.36, 2200, 'bandpass', 0.13);
          this.playTone(ctx, 'triangle', 480, 760, 0.28, 0.06);
          break;
        case 'dark':
          this.playTone(ctx, 'sawtooth', 240, 120, 0.38, 0.08);
          this.playTone(ctx, 'sine', 520, 390, 0.32, 0.06, 0.05);
          break;
      }
    });
  }

  public playDiceRoll(): void {
    soundManager.play('card_draw', 0.82, () => {
      const ctx = this.getContext();
      if (!ctx) return;
      const bounceDelays = [0, 0.14, 0.28, 0.44, 0.62, 0.82];
      bounceDelays.forEach((d, idx) => {
        const vol = Math.max(0.05, 0.2 - idx * 0.025);
        this.playNoiseBurst(ctx, 0.055, 1600 - idx * 140, 'bandpass', vol, d);
        this.playTone(ctx, 'triangle', 420 - idx * 30, 190, 0.06, vol * 0.55, d);
      });
    });
  }

  public playTurnStart(isSelf: boolean): void {
    soundManager.play(
      'turn_start',
      isSelf ? 0.88 : 0.68,
      () => {
        const ctx = this.getContext();
        if (!ctx) return;
        if (isSelf) {
          this.playTone(ctx, 'triangle', 440, 587, 0.16, 0.12);
          this.playTone(ctx, 'sine', 659, 880, 0.24, 0.1, 0.07);
        } else {
          this.playTone(ctx, 'triangle', 340, 260, 0.18, 0.09);
          this.playTone(ctx, 'sine', 240, 190, 0.22, 0.08, 0.08);
        }
      },
      0.03
    );
  }

  public playTimerTick(): void {
    soundManager.play('ui_hover', 0.72, () => {
      const ctx = this.getContext();
      if (!ctx) return;
      this.playTone(ctx, 'square', 920, 620, 0.045, 0.07);
    });
  }

  public playCardDraw(): void {
    soundManager.play('card_draw', 0.78, () => {
      const ctx = this.getContext();
      if (!ctx) return;
      this.playNoiseBurst(ctx, 0.09, 2600, 'bandpass', 0.12);
      this.playTone(ctx, 'triangle', 420, 640, 0.08, 0.05);
    });
  }

  public playRangedCast(): void {
    soundManager.play('attack_ranged', 0.88, () => {
      const ctx = this.getContext();
      if (!ctx) return;
      this.playNoiseBurst(ctx, 0.22, 1800, 'bandpass', 0.18);
      this.playTone(ctx, 'sawtooth', 260, 740, 0.22, 0.1);
      this.playTone(ctx, 'sine', 90, 42, 0.18, 0.18, 0.04);
    });
  }

  public playBuffApply(): void {
    soundManager.play('buff_apply', 0.86, () => {
      const ctx = this.getContext();
      if (!ctx) return;
      this.playTone(ctx, 'triangle', 523.25, 783.99, 0.22, 0.1);
      this.playTone(ctx, 'sine', 1046.5, 1318.5, 0.28, 0.07, 0.06);
    });
  }

  public playFreeze(): void {
    soundManager.play('skill_ice', 0.9, () => {
      const ctx = this.getContext();
      if (!ctx) return;
      this.playNoiseBurst(ctx, 0.22, 4800, 'highpass', 0.16);
      this.playTone(ctx, 'sine', 1760, 1180, 0.28, 0.09);
      this.playTone(ctx, 'triangle', 2637, 1975, 0.24, 0.06, 0.05);
    });
  }
}

export const sfx = new SfxEngine();
