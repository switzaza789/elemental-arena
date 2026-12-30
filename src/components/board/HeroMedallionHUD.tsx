import React, { useState } from 'react';
import { Layers, Shield, Sparkles, Zap } from 'lucide-react';
import type { PlayerState } from '../../types/game';
import { ElementSigil } from '../ui/ElementSigil';

interface HeroMedallionHUDProps {
  player: PlayerState;
  isSelf: boolean;
  opponentLabel?: string;
  opponentHandCount?: number;
  isActiveTurn: boolean;
  isTargetable?: boolean;
  isGuarded?: boolean;
  skillTargetingActive?: boolean;
  canUseHeroSkill?: boolean;
  compact?: boolean;
  onClickTarget?: () => void;
  onUseHeroSkill?: () => void;
  onOpenDeckTracker?: () => void;
}

export const HeroMedallionHUD: React.FC<HeroMedallionHUDProps> = ({
  player,
  isSelf,
  opponentLabel = 'AI',
  opponentHandCount,
  isActiveTurn,
  isTargetable = false,
  isGuarded = false,
  skillTargetingActive = false,
  canUseHeroSkill = false,
  compact = false,
  onClickTarget,
  onUseHeroSkill,
  onOpenDeckTracker,
}) => {
  const [imgErr, setImgErr] = useState(false);
  const [showPassiveTip, setShowPassiveTip] = useState(false);
  const [showSkillTip, setShowSkillTip] = useState(false);

  const hpPercent = Math.max(0, Math.min(100, (player.hp / player.maxHp) * 100));
  const hpFill = hpPercent > 50 ? '#279e65' : hpPercent > 25 ? '#d18e28' : '#c93838';

  const hasEnoughMana = player.mana >= player.hero.activeManaCost;
  const skillStatus = !isActiveTurn
    ? { ok: false, text: 'รอเทิร์นของคุณ' }
    : player.heroSkillUsedThisTurn
      ? { ok: false, text: 'ใช้สกิลไปแล้วในเทิร์นนี้' }
      : !hasEnoughMana
        ? { ok: false, text: `มานาไม่พอ (ต้องการ ${player.hero.activeManaCost} Mana)` }
        : { ok: true, text: 'พร้อมใช้งาน!' };

  return (
    <div className="pointer-events-auto relative flex items-center gap-1.5 sm:gap-2.5">
      {/* Forged Brass Portrait Medallion + Stats Plaque (zero floating damage overlap!) */}
      <div
        role={isTargetable && onClickTarget ? 'button' : undefined}
        tabIndex={isTargetable && onClickTarget ? 0 : undefined}
        onClick={isTargetable ? onClickTarget : undefined}
        onKeyDown={(e) => {
          if (isTargetable && onClickTarget && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            onClickTarget();
          }
        }}
        className={`obsidian-panel relative flex items-center rounded-2xl transition-all ${
          compact ? 'gap-2 px-2 py-1.5' : 'gap-3 px-3 py-2'
        } ${
          isTargetable
            ? 'cursor-crosshair border-[#f43f5e] ring-2 ring-[#f43f5e]/85 shadow-[0_0_28px_rgba(244,63,94,0.55)]'
            : isActiveTurn
              ? 'border-[#e5bd66]/85 shadow-[0_0_22px_rgba(229,189,102,0.22)]'
              : ''
        }`}
      >
        {/* Circular Painted Hero Portrait with Instant 0ms Custom Passive Tooltip */}
        <div
          className="relative shrink-0"
          onMouseEnter={() => setShowPassiveTip(true)}
          onMouseLeave={() => setShowPassiveTip(false)}
          onFocus={() => setShowPassiveTip(true)}
          onBlur={() => setShowPassiveTip(false)}
        >
          <div
            className={`relative overflow-hidden rounded-full border-2 shadow-lg ${
              compact ? 'h-10 w-10' : 'h-13 w-13 sm:h-14 sm:w-14'
            }`}
            style={{
              borderColor: isTargetable ? '#fb7185' : isActiveTurn ? '#f2cb6b' : '#9c7834',
              backgroundColor: '#161319',
            }}
          >
            {!imgErr ? (
              <img
                src={player.hero.artUrl}
                alt={player.hero.name}
                onError={() => setImgErr(true)}
                className="h-full w-full object-cover object-top"
              />
            ) : (
              <div
                className="flex h-full w-full items-center justify-center"
                style={{ color: player.hero.accentColor }}
              >
                <ElementSigil
                  element={player.hero.element}
                  className={compact ? 'h-5 w-5' : 'h-6 w-6'}
                />
              </div>
            )}

            <span
              className="absolute bottom-0 right-0 flex h-4 w-4 sm:h-5 sm:w-5 items-center justify-center rounded-full border border-[#e5bd66]/80 bg-[#120f14]"
              style={{ color: player.hero.accentColor }}
            >
              <ElementSigil element={player.hero.element} className="h-2.5 w-2.5 sm:h-3 sm:w-3" />
            </span>
          </div>

          {/* Custom Dark Fantasy Passive Tooltip (0ms instant, flips below for top AI HUD, above for bottom Player HUD) */}
          {showPassiveTip && (
            <div
              role="tooltip"
              className={`pointer-events-none absolute left-0 z-50 w-[min(270px,calc(100vw-32px))] rounded-xl border border-[#d8ad52]/75 bg-[#120f15]/98 p-3 text-left shadow-[0_14px_34px_rgba(0,0,0,0.92)] backdrop-blur-md ${
                isSelf ? 'bottom-full mb-2.5' : 'top-full mt-2.5'
              }`}
            >
              <div className="flex items-center justify-between gap-2 border-b border-[#c89b3c]/25 pb-1.5">
                <span className="font-serif-th text-xs font-extrabold text-[#f5d88c]">
                  {player.hero.passiveName}
                </span>
                <span className="rounded border border-[#c89b3c]/45 bg-[#231b10] px-1.5 py-0.5 text-[9px] font-bold tracking-wider text-[#e8c674]">
                  PASSIVE
                </span>
              </div>
              <p className="mt-1.5 text-[11.5px] leading-relaxed text-[#e6dac3]">
                {player.hero.passiveDescription}
              </p>
            </div>
          )}
        </div>

        {/* Name, HP Bar, Shield, Mana Crystals */}
        <div className={compact ? 'min-w-[144px]' : 'min-w-[180px] sm:min-w-[220px]'}>
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1">
              <span
                className={`font-display font-extrabold tracking-wide text-[#f4ecda] ${compact ? 'text-xs' : 'text-sm'}`}
              >
                {player.hero.name}
              </span>
              <span className="text-[10px] font-medium text-[#b5a383]">
                {isSelf ? 'คุณ' : opponentLabel}
              </span>
            </div>

            <div className="flex items-center gap-1">
              {isGuarded && !isSelf && (
                <span className="inline-flex items-center gap-0.5 rounded border border-[#60b6e8]/60 bg-[#0d283b] px-1 py-0.5 text-[8.5px] font-bold text-[#93d7fa]">
                  <Shield className="h-2.5 w-2.5" /> GUARD
                </span>
              )}
              {isTargetable && (
                <span className="rounded bg-[#be123c] px-1 py-0.5 text-[9px] font-extrabold text-white">
                  ตีฮีโร่
                </span>
              )}
              {isSelf && onOpenDeckTracker ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenDeckTracker();
                  }}
                  aria-label={`เปิดดูการ์ดที่เหลือในกอง (${player.deck.length} ใบ)`}
                  title="คลิกดูการ์ดที่เหลือในกอง (Deck Tracker)"
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#c89b3c]/55 bg-[#221a10]/90 px-1.5 py-0.5 text-[10px] font-bold text-[#f3dc9b] tabular-nums transition-colors hover:border-[#fde047] hover:bg-[#332512] hover:text-white"
                >
                  <Layers className="h-2.5 w-2.5 text-[#f4cd71]" />
                  {player.deck.length}
                </button>
              ) : (
                <div className="flex items-center gap-1">
                  <span
                    title={`การ์ดในมือ${opponentLabel}`}
                    className="inline-flex items-center gap-0.5 rounded-full border border-[#38bdf8]/45 bg-[#0b2336]/90 px-1.5 py-0.5 text-[10px] font-bold text-[#bae6fd] tabular-nums"
                  >
                    มือ: {opponentHandCount ?? player.hand.length} ใบ
                  </span>
                  <span
                    title={`การ์ดเหลือในกอง${opponentLabel}`}
                    className="inline-flex items-center gap-0.5 rounded-full border border-[#c89b3c]/40 bg-[#1c1610]/90 px-1.5 py-0.5 text-[10px] font-semibold text-[#d6c39c] tabular-nums"
                  >
                    <Layers className="h-2.5 w-2.5 text-[#c89b3c]" />
                    กอง: {player.deck.length}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* HP Gauge + Shield */}
          <div className="mt-1 flex items-center gap-1">
            <div
              className={`relative flex-1 overflow-hidden rounded-full border border-[#c89b3c]/40 bg-[#0c0a0d] ${compact ? 'h-3.5' : 'h-4'}`}
            >
              <div
                className="h-full transition-all duration-300"
                style={{ width: `${hpPercent}%`, backgroundColor: hpFill }}
              />
              <span
                className={`font-display absolute inset-0 flex items-center justify-center font-extrabold tabular-nums text-white drop-shadow ${compact ? 'text-[9.5px]' : 'text-[10.5px]'}`}
              >
                {player.hp.toLocaleString()} / {player.maxHp.toLocaleString()}
              </span>
            </div>

            {player.shield > 0 && (
              <span className="font-display inline-flex shrink-0 items-center gap-0.5 rounded-full border border-[#68c3ef]/70 bg-[#0c2d45] px-1.5 py-0.5 text-[10px] font-extrabold tabular-nums text-[#a5e1ff]">
                <Shield className="h-2.5 w-2.5" />
                {player.shield}
              </span>
            )}
          </div>

          {/* Mana Crystals Row */}
          <div className="mt-1 flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1">
              <Zap className="h-3 w-3 text-[#53c4ee]" />
              {!compact && (
                <div className="flex gap-0.5">
                  {Array.from({ length: 10 }).map((_, idx) => {
                    const filled = idx < player.mana;
                    const unlocked = idx < player.maxMana;
                    return (
                      <span
                        key={idx}
                        className={`h-2 w-2 rounded-[2px] border transition-colors ${
                          filled
                            ? 'border-[#bae6fd] bg-[#38bdf8] shadow-[0_0_6px_rgba(56,189,248,0.85)]'
                            : unlocked
                              ? 'border-[#5a4e3a] bg-[#241f1c]'
                              : 'border-[#252026] bg-[#0e0c10]'
                        }`}
                      />
                    );
                  })}
                </div>
              )}
              <span className="font-display text-[10.5px] font-bold tabular-nums text-[#a5e1ff]">
                {player.mana}/{player.maxMana} MANA
              </span>
            </div>

            {player.tempAtkBuffThisTurn > 0 && (
              <span className="text-[9.5px] font-bold text-[#6ee7b7]">
                +{player.tempAtkBuffThisTurn} ATK
              </span>
            )}
            {player.activeAtkDebuffThisTurn > 0 && (
              <span className="text-[9.5px] font-bold text-[#d8b4fe]">
                -{player.activeAtkDebuffThisTurn} ATK
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Diegetic Circular Hero Active Skill Medallion + Instant 0ms Custom Dark Fantasy Tooltip */}
      {isSelf && onUseHeroSkill && (
        <div
          className="relative shrink-0"
          onMouseEnter={() => setShowSkillTip(true)}
          onMouseLeave={() => setShowSkillTip(false)}
        >
          <button
            type="button"
            disabled={!canUseHeroSkill}
            onClick={onUseHeroSkill}
            onFocus={() => setShowSkillTip(true)}
            onBlur={() => setShowSkillTip(false)}
            className={`group relative flex flex-col items-center justify-center rounded-full border-2 text-center transition-all ${
              compact ? 'h-12 w-12' : 'h-15 w-15 sm:h-16 sm:w-16'
            } ${
              skillTargetingActive
                ? 'cursor-pointer border-[#fde047] bg-[#422b09] text-[#fef08a] ring-2 ring-[#facc15]/80 scale-105'
                : canUseHeroSkill
                  ? 'cursor-pointer border-[#e5bd66] bg-gradient-to-b from-[#332410] to-[#17110a] text-[#f6e3b4] shadow-[0_8px_22px_rgba(0,0,0,0.75)] hover:scale-105 hover:border-[#fae09e]'
                  : 'cursor-not-allowed border-[#3d352a] bg-[#141115]/90 text-[#6e6456]'
            }`}
          >
            <Sparkles
              className={compact ? 'h-3.5 w-3.5 text-[#e5bd66]' : 'h-4 w-4 text-[#e5bd66]'}
            />
            <span className="mt-0.5 max-w-[46px] truncate text-[8.5px] font-bold leading-tight">
              {skillTargetingActive ? 'ยกเลิก' : 'สกิล'}
            </span>
            <span className="font-display absolute -bottom-1.5 rounded-full border border-[#e5bd66]/80 bg-[#0d3550] px-1.5 text-[9.5px] font-black text-[#e0f2fe]">
              {player.heroSkillUsedThisTurn ? 'ใช้แล้ว' : `${player.hero.activeManaCost}`}
            </span>
          </button>

          {/* Instant 0ms Custom Active Skill Tooltip positioned safely ABOVE button */}
          {showSkillTip && (
            <div
              role="tooltip"
              className="pointer-events-none absolute bottom-full left-1/2 z-50 mb-3 w-[min(280px,calc(100vw-32px))] -translate-x-1/2 rounded-xl border border-[#e5bd66]/80 bg-[#120f15]/98 p-3 text-left shadow-[0_16px_36px_rgba(0,0,0,0.95)] backdrop-blur-md"
            >
              <div className="flex items-center justify-between gap-2 border-b border-[#c89b3c]/25 pb-1.5">
                <span className="font-serif-th text-xs font-extrabold text-[#f7dc94]">
                  {player.hero.activeName}
                </span>
                <span className="font-display shrink-0 rounded-full border border-[#68c3ef]/60 bg-[#0b2e47] px-2 py-0.5 text-[10px] font-black text-[#bae6fd]">
                  {player.hero.activeManaCost} MANA
                </span>
              </div>
              <p className="mt-1.5 text-[11.5px] leading-relaxed text-[#ece0ca]">
                {player.hero.activeDescription}
              </p>
              <div
                className={`mt-2 flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[10.5px] font-bold ${
                  skillStatus.ok
                    ? 'border-emerald-500/60 bg-emerald-950/70 text-emerald-300'
                    : 'border-rose-500/60 bg-rose-950/70 text-rose-300'
                }`}
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    skillStatus.ok ? 'bg-emerald-400' : 'bg-rose-400'
                  }`}
                />
                {skillStatus.text}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
