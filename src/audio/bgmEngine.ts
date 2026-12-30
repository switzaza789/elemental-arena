export type BgmTrack = 'lobby' | 'battle';

const BGM_URLS: Record<BgmTrack, string> = {
  lobby: '/audio/bgm/lobby.mp3',
  battle: '/audio/bgm/battle.mp3',
};

const STORAGE_BGM_VOL = 'ea_bgm_vol';
const STORAGE_BGM_MUTED = 'ea_bgm_muted';
const CROSSFADE_SEC = 0.8;

// D minor / Dorian musical frequencies (Hz)
const LOBBY_CHORDS = [
  [146.83, 220.0, 261.63, 349.23], // Dm7
  [116.54, 174.61, 233.08, 293.66], // Bbmaj7
  [196.0, 233.08, 293.66, 349.23], // Gm7
  [110.0, 164.81, 220.0, 277.18], // A7
];
const LOBBY_ARP = [293.66, 349.23, 440.0, 523.25, 440.0, 349.23, 329.63, 293.66];

const BATTLE_BASS = [73.42, 73.42, 87.31, 73.42, 65.41, 65.41, 82.41, 55.0]; // D2, F2, C2, E2, A1
const BATTLE_MELODY = [
  293.66, 0, 349.23, 440.0, 392.0, 349.23, 329.63, 293.66,
  261.63, 0, 293.66, 349.23, 329.63, 293.66, 220.0, 261.63,
];

/**
 * Dual-track Background Music Engine with 0.8s smooth crossfade.
 * Attempts to load `/audio/bgm/{lobby,battle}.mp3` first; falls back seamlessly to
 * musical Web Audio API procedural synthesis (Dark Fantasy Ambient Pad + Battle Drums/Ostinato).
 */
class BgmEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private trackGain: GainNode | null = null;
  private mp3Source: AudioBufferSourceNode | null = null;
  private bufferCache = new Map<BgmTrack, AudioBuffer | 'missing'>();
  private desiredTrack: BgmTrack | null = null;
  private activeTrack: BgmTrack | null = null;
  private stepTimer: number | null = null;
  private stepIndex = 0;
  private unlocked = false;
  private volume = 0.36;
  private muted = false;

  constructor() {
    if (typeof window !== 'undefined') {
      const savedVol = Number(window.localStorage.getItem(STORAGE_BGM_VOL));
      if (Number.isFinite(savedVol) && savedVol >= 0 && savedVol <= 1) {
        this.volume = savedVol;
      }
      this.muted = window.localStorage.getItem(STORAGE_BGM_MUTED) === '1';

      const unlockOnce = () => {
        this.unlocked = true;
        window.removeEventListener('pointerdown', unlockOnce);
        window.removeEventListener('touchstart', unlockOnce);
        window.removeEventListener('keydown', unlockOnce);
        if (this.desiredTrack && !this.muted) {
          void this.startTrack(this.desiredTrack);
        }
      };
      window.addEventListener('pointerdown', unlockOnce, { passive: true });
      window.addEventListener('touchstart', unlockOnce, { passive: true });
      window.addEventListener('keydown', unlockOnce, { passive: true });
    }
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.volume;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public getVolume(): number {
    return this.volume;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setVolume(next: number): void {
    this.volume = Math.max(0, Math.min(1, next));
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(STORAGE_BGM_VOL, String(this.volume));
    }
    if (this.masterGain && this.ctx && !this.muted) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.06);
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(STORAGE_BGM_MUTED, muted ? '1' : '0');
    }
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : this.volume, this.ctx.currentTime, 0.08);
    }
    if (!muted && this.unlocked && this.desiredTrack && this.activeTrack !== this.desiredTrack) {
      void this.startTrack(this.desiredTrack);
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  public playTrack(track: BgmTrack): void {
    this.desiredTrack = track;
    if (!this.unlocked || this.muted) return;
    if (this.activeTrack === track) return;
    void this.startTrack(track);
  }

  public stop(): void {
    this.activeTrack = null;
    if (this.stepTimer !== null) {
      window.clearInterval(this.stepTimer);
      this.stepTimer = null;
    }
    const oldSource = this.mp3Source;
    this.mp3Source = null;

    if (this.trackGain && this.ctx) {
      const oldGain = this.trackGain;
      this.trackGain = null;
      const now = this.ctx.currentTime;
      oldGain.gain.cancelScheduledValues(now);
      oldGain.gain.setValueAtTime(oldGain.gain.value, now);
      oldGain.gain.linearRampToValueAtTime(0, now + CROSSFADE_SEC);
      window.setTimeout(() => {
        if (oldSource) {
          try {
            oldSource.stop();
            oldSource.disconnect();
          } catch {
            // already stopped
          }
        }
        try {
          oldGain.disconnect();
        } catch {
          // ignore
        }
      }, CROSSFADE_SEC * 1000 + 120);
    } else if (oldSource) {
      try {
        oldSource.stop();
        oldSource.disconnect();
      } catch {
        // already stopped
      }
    }
  }

  private async tryLoadMp3(ctx: AudioContext, track: BgmTrack): Promise<AudioBuffer | null> {
    const cached = this.bufferCache.get(track);
    if (cached === 'missing') return null;
    if (cached) return cached;
    try {
      const res = await fetch(BGM_URLS[track]);
      if (!res.ok) {
        this.bufferCache.set(track, 'missing');
        return null;
      }
      const ct = res.headers.get('content-type') ?? '';
      if (ct.includes('text/html')) {
        this.bufferCache.set(track, 'missing');
        return null;
      }
      const arr = await res.arrayBuffer();
      const buf = await ctx.decodeAudioData(arr);
      this.bufferCache.set(track, buf);
      return buf;
    } catch {
      this.bufferCache.set(track, 'missing');
      return null;
    }
  }

  private async startTrack(track: BgmTrack): Promise<void> {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    // Crossfade out previous track cleanly
    this.stop();
    this.activeTrack = track;

    const gain = ctx.createGain();
    const now = ctx.currentTime;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(1.0, now + CROSSFADE_SEC);
    gain.connect(this.masterGain);
    this.trackGain = gain;

    const mp3 = await this.tryLoadMp3(ctx, track);
    if (this.activeTrack !== track || this.trackGain !== gain) return;

    if (mp3) {
      const src = ctx.createBufferSource();
      src.buffer = mp3;
      src.loop = true;
      src.connect(gain);
      src.start(0);
      this.mp3Source = src;
      return;
    }

    // Musical Procedural Web Audio Fallback
    this.stepIndex = 0;
    if (track === 'lobby') {
      this.playLobbyStep(ctx, gain);
      this.stepTimer = window.setInterval(() => {
        if (this.activeTrack === 'lobby' && this.trackGain === gain && !this.muted) {
          this.playLobbyStep(ctx, gain);
        }
      }, 950);
    } else {
      this.playBattleStep(ctx, gain);
      this.stepTimer = window.setInterval(() => {
        if (this.activeTrack === 'battle' && this.trackGain === gain && !this.muted) {
          this.playBattleStep(ctx, gain);
        }
      }, 240); // ~125 BPM 8th notes
    }
  }

  private playLobbyStep(ctx: AudioContext, dest: GainNode): void {
    const now = ctx.currentTime;
    const step = this.stepIndex++;

    // Warm dark-fantasy ambient chord pad every 4 beats
    if (step % 4 === 0) {
      const chord = LOBBY_CHORDS[(step / 4) % LOBBY_CHORDS.length];
      for (const freq of chord) {
        const osc = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, now);
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(520, now);
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(0.065, now + 0.9);
        g.gain.exponentialRampToValueAtTime(0.0005, now + 3.9);
        osc.connect(filter);
        filter.connect(g);
        g.connect(dest);
        osc.start(now);
        osc.stop(now + 4.0);
      }
    }

    // Gentle harp arpeggio sparkle
    const note = LOBBY_ARP[step % LOBBY_ARP.length];
    const arp = ctx.createOscillator();
    const arpGain = ctx.createGain();
    arp.type = 'sine';
    arp.frequency.setValueAtTime(note, now);
    arpGain.gain.setValueAtTime(0.0001, now);
    arpGain.gain.linearRampToValueAtTime(0.045, now + 0.03);
    arpGain.gain.exponentialRampToValueAtTime(0.0004, now + 1.15);
    arp.connect(arpGain);
    arpGain.connect(dest);
    arp.start(now);
    arp.stop(now + 1.2);
  }

  private playBattleStep(ctx: AudioContext, dest: GainNode): void {
    const now = ctx.currentTime;
    const step = this.stepIndex++;

    // War drum kick on beats 0, 3, 4, 6
    if (step % 8 === 0 || step % 8 === 3 || step % 8 === 4 || step % 8 === 6) {
      const kick = ctx.createOscillator();
      const kg = ctx.createGain();
      kick.type = 'sine';
      kick.frequency.setValueAtTime(118, now);
      kick.frequency.exponentialRampToValueAtTime(36, now + 0.16);
      kg.gain.setValueAtTime(0.24, now);
      kg.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
      kick.connect(kg);
      kg.connect(dest);
      kick.start(now);
      kick.stop(now + 0.22);
    }

    // Driving bass ostinato every 2 steps
    if (step % 2 === 0) {
      const bassFreq = BATTLE_BASS[(step / 2) % BATTLE_BASS.length];
      const bass = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const bg = ctx.createGain();
      bass.type = 'sawtooth';
      bass.frequency.setValueAtTime(bassFreq, now);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(340, now);
      bg.gain.setValueAtTime(0.001, now);
      bg.gain.linearRampToValueAtTime(0.095, now + 0.02);
      bg.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
      bass.connect(filter);
      filter.connect(bg);
      bg.connect(dest);
      bass.start(now);
      bass.stop(now + 0.45);
    }

    // Heroic minor melody motif
    const mel = BATTLE_MELODY[step % BATTLE_MELODY.length];
    if (mel > 0) {
      const lead = ctx.createOscillator();
      const lf = ctx.createBiquadFilter();
      const lg = ctx.createGain();
      lead.type = 'triangle';
      lead.frequency.setValueAtTime(mel, now);
      lf.type = 'lowpass';
      lf.frequency.setValueAtTime(1400, now);
      lg.gain.setValueAtTime(0.001, now);
      lg.gain.linearRampToValueAtTime(0.055, now + 0.02);
      lg.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
      lead.connect(lf);
      lf.connect(lg);
      lg.connect(dest);
      lead.start(now);
      lead.stop(now + 0.28);
    }
  }
}

export const bgm = new BgmEngine();
