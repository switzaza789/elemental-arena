export type SoundKey =
  | 'ui_click'
  | 'ui_hover'
  | 'card_draw'
  | 'card_play'
  | 'attack_melee'
  | 'attack_ranged'
  | 'shield_block'
  | 'skill_fire'
  | 'skill_ice'
  | 'buff_apply'
  | 'trap_trigger'
  | 'turn_start'
  | 'victory'
  | 'defeat';

export const SOUND_URLS: Record<SoundKey, string> = {
  ui_click: '/sfx/ui_click.mp3',
  ui_hover: '/sfx/ui_hover.mp3',
  card_draw: '/sfx/card_draw.mp3',
  card_play: '/sfx/card_play.mp3',
  attack_melee: '/sfx/attack_melee.mp3',
  attack_ranged: '/sfx/attack_ranged.mp3',
  shield_block: '/sfx/shield_block.mp3',
  skill_fire: '/sfx/skill_fire.mp3',
  skill_ice: '/sfx/skill_ice.mp3',
  buff_apply: '/sfx/buff_apply.mp3',
  trap_trigger: '/sfx/trap_trigger.mp3',
  turn_start: '/sfx/turn_start.mp3',
  victory: '/sfx/victory.mp3',
  defeat: '/sfx/defeat.mp3',
};

/**
 * Web Audio AudioBuffer sound manager loading all 14 studio MP3 SFX files from /sfx/.
 * Preloads & caches decoded AudioBuffers for zero-latency overlapping playback with ±5% pitch jitter.
 * Missing/unreadable files fall back silently to procedural synth with zero console errors.
 */
class SoundManager {
  private ctx: AudioContext | null = null;
  private cache = new Map<SoundKey, AudioBuffer | 'missing'>();
  private loading = new Map<SoundKey, Promise<AudioBuffer | null>>();
  private muted = false;
  private volume = 0.85;
  private warmed = false;

  constructor() {
    if (typeof window !== 'undefined') {
      this.muted = window.localStorage.getItem('ea_muted') === '1';
      const savedVol = Number(window.localStorage.getItem('ea_sfx_vol'));
      if (Number.isFinite(savedVol) && savedVol >= 0 && savedVol <= 1) {
        this.volume = savedVol;
      }
      const unlockOnce = () => {
        this.unlock();
        window.removeEventListener('pointerdown', unlockOnce);
        window.removeEventListener('touchstart', unlockOnce);
        window.removeEventListener('keydown', unlockOnce);
      };
      window.addEventListener('pointerdown', unlockOnce, { passive: true });
      window.addEventListener('touchstart', unlockOnce, { passive: true });
      window.addEventListener('keydown', unlockOnce, { passive: true });
    }
  }

  public unlock(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    try {
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      // Play 1-sample silent buffer to unlock iOS Safari WebAudio on first gesture
      const silent = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = silent;
      src.connect(ctx.destination);
      src.start(0);
    } catch {
      // Ignore unlock errors on restricted contexts
    }
    this.preloadAll();
  }

  private getContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public getVolume(): number {
    return this.volume;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('ea_muted', muted ? '1' : '0');
    }
  }

  public setVolume(next: number): void {
    this.volume = Math.max(0, Math.min(1, next));
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('ea_sfx_vol', String(this.volume));
    }
  }

  public async load(key: SoundKey): Promise<AudioBuffer | null> {
    const cached = this.cache.get(key);
    if (cached === 'missing') return null;
    if (cached) return cached;

    const inflight = this.loading.get(key);
    if (inflight) return inflight;

    const ctx = this.getContext();
    if (!ctx) return null;

    const promise = (async (): Promise<AudioBuffer | null> => {
      try {
        const res = await fetch(SOUND_URLS[key]);
        if (!res.ok) {
          this.cache.set(key, 'missing');
          return null;
        }
        const contentType = res.headers.get('content-type') ?? '';
        // Guard against SPA index.html fallback when /sfx/*.mp3 is absent
        if (contentType.includes('text/html')) {
          this.cache.set(key, 'missing');
          return null;
        }
        const arr = await res.arrayBuffer();
        const decoded = await ctx.decodeAudioData(arr);
        this.cache.set(key, decoded);
        return decoded;
      } catch {
        this.cache.set(key, 'missing');
        return null;
      } finally {
        this.loading.delete(key);
      }
    })();

    this.loading.set(key, promise);
    return promise;
  }

  public preloadAll(): void {
    if (this.warmed || typeof window === 'undefined') return;
    this.warmed = true;
    (Object.keys(SOUND_URLS) as SoundKey[]).forEach((key) => {
      void this.load(key);
    });
  }

  private playBuffer(
    ctx: AudioContext,
    buffer: AudioBuffer,
    volume: number,
    pitchJitter = 0.05
  ): void {
    try {
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value =
        pitchJitter > 0 ? 1 - pitchJitter + Math.random() * (pitchJitter * 2) : 1;

      const gain = ctx.createGain();
      gain.gain.value = Math.max(0, Math.min(1.5, volume * this.volume));

      source.connect(gain);
      gain.connect(ctx.destination);
      source.start(0);
    } catch {
      // Silent fallback
    }
  }

  public play(key: SoundKey, volume = 0.85, fallback?: () => void, pitchJitter = 0.05): void {
    if (this.muted) return;
    const ctx = this.getContext();
    if (!ctx) {
      fallback?.();
      return;
    }

    const cached = this.cache.get(key);
    if (cached === 'missing') {
      fallback?.();
      return;
    }
    if (cached) {
      this.playBuffer(ctx, cached, volume, pitchJitter);
      return;
    }

    void this.load(key).then((buf) => {
      if (this.muted) return;
      if (buf) {
        const activeCtx = this.getContext();
        if (activeCtx) this.playBuffer(activeCtx, buf, volume, pitchJitter);
      } else {
        fallback?.();
      }
    });
  }
}

export const soundManager = new SoundManager();
