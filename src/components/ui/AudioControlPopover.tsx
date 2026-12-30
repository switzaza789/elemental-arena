import React, { useEffect, useRef, useState } from 'react';
import { Music, Volume2, VolumeX } from 'lucide-react';
import { bgm } from '../../audio/bgmEngine';
import { sfx } from '../../audio/sfxEngine';
import { soundManager } from '../../utils/soundManager';

interface AudioControlPopoverProps {
  compact?: boolean;
}

/**
 * Compact top-right audio mixer popover for independent BGM and SFX mute/volume controls.
 */
export const AudioControlPopover: React.FC<AudioControlPopoverProps> = ({ compact = false }) => {
  const [open, setOpen] = useState(false);
  const [sfxMuted, setSfxMuted] = useState<boolean>(() => sfx.isMuted());
  const [sfxVol, setSfxVol] = useState<number>(() => sfx.getVolume());
  const [bgmMuted, setBgmMuted] = useState<boolean>(() => bgm.isMuted());
  const [bgmVol, setBgmVol] = useState<number>(() => bgm.getVolume());
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDocDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocDown);
    return () => document.removeEventListener('mousedown', onDocDown);
  }, [open]);

  const allMuted = sfxMuted && bgmMuted;

  const toggleSfx = () => {
    const next = sfx.toggleMute();
    soundManager.setMuted(next);
    setSfxMuted(next);
  };

  const changeSfxVol = (val: number) => {
    sfx.setVolume(val);
    soundManager.setVolume(val);
    setSfxVol(val);
    if (sfxMuted && val > 0) {
      sfx.setMuted(false);
      soundManager.setMuted(false);
      setSfxMuted(false);
    }
  };

  const toggleBgm = () => {
    const next = bgm.toggleMute();
    setBgmMuted(next);
  };

  const changeBgmVol = (val: number) => {
    bgm.setVolume(val);
    setBgmVol(val);
    if (bgmMuted && val > 0) {
      bgm.setMuted(false);
      setBgmMuted(false);
    }
  };

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title="ตั้งค่าเสียง BGM / SFX"
        aria-label="ตั้งค่าเสียง BGM และ SFX"
        className={`obsidian-panel flex cursor-pointer items-center justify-center rounded-full text-[#d8c7a3] transition-colors hover:border-[#f4d27d] hover:text-white ${
          compact ? 'h-7 w-7 sm:h-9 sm:w-9' : 'h-8 w-8'
        }`}
      >
        {allMuted ? (
          <VolumeX className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-[#f43f5e]" />
        ) : (
          <Volume2 className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
        )}
      </button>

      {open && (
        <div className="obsidian-panel absolute right-0 top-full z-50 mt-2 w-56 rounded-xl border border-[#c89b3c]/60 bg-[#120f15]/95 p-3 text-xs text-[#ece5d5] shadow-2xl backdrop-blur-md space-y-2.5">
          <div className="flex items-center justify-between border-b border-[#c89b3c]/25 pb-1.5 font-bold text-[#f4d27d]">
            <span>ตั้งค่าเสียง</span>
            <span className="text-[10px] font-normal text-[#9e8f75]">BGM / SFX</span>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={toggleBgm}
                className="inline-flex cursor-pointer items-center gap-1.5 font-semibold text-[#e6dcc6] hover:text-white"
              >
                <Music className={`h-3.5 w-3.5 ${bgmMuted ? 'text-rose-400' : 'text-[#38bdf8]'}`} />
                เพลงฉาก (BGM)
              </button>
              <span className="tabular-nums text-[10.5px] text-[#a99878]">
                {bgmMuted ? 'ปิด' : `${Math.round(bgmVol * 100)}%`}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={bgmMuted ? 0 : bgmVol}
              onChange={(e) => changeBgmVol(Number(e.target.value))}
              aria-label="ระดับเสียงเพลงประกอบ BGM"
              className="h-1.5 w-full cursor-pointer accent-[#38bdf8]"
            />
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={toggleSfx}
                className="inline-flex cursor-pointer items-center gap-1.5 font-semibold text-[#e6dcc6] hover:text-white"
              >
                {sfxMuted ? (
                  <VolumeX className="h-3.5 w-3.5 text-rose-400" />
                ) : (
                  <Volume2 className="h-3.5 w-3.5 text-[#f4d27d]" />
                )}
                เอฟเฟกต์ (SFX)
              </button>
              <span className="tabular-nums text-[10.5px] text-[#a99878]">
                {sfxMuted ? 'ปิด' : `${Math.round(sfxVol * 100)}%`}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={sfxMuted ? 0 : sfxVol}
              onChange={(e) => changeSfxVol(Number(e.target.value))}
              aria-label="ระดับเสียงเอฟเฟกต์ SFX"
              className="h-1.5 w-full cursor-pointer accent-[#e5bd66]"
            />
          </div>
        </div>
      )}
    </div>
  );
};
