import React, { useState } from 'react';
import { Flame, Heart, Search, Shield, Snowflake, Sparkles, Swords, Trash2 } from 'lucide-react';
import { CARD_BACK_ART_URL } from '../../data/cards';
import { renderColoredEffectText } from '../../utils/highlightEffectText';
import type { BoardCard, Card, CardType } from '../../types/game';

export const CARD_TYPE_FRAME: Record<
  CardType,
  {
    label: string;
    outerBorder: string;
    innerBg: string;
    accentText: string;
    artFallbackBg: string;
  }
> = {
  attack: {
    label: 'โจมตี',
    outerBorder: 'border-[#b95244]',
    innerBg: 'from-[#281312] via-[#151114] to-[#0d0a0c]',
    accentText: 'text-[#f2796a]',
    artFallbackBg: 'from-[#571914] via-[#261112] to-[#0d0a0c]',
  },
  defense: {
    label: 'ป้องกัน',
    outerBorder: 'border-[#4d93b8]',
    innerBg: 'from-[#11222e] via-[#12151b] to-[#0a0c10]',
    accentText: 'text-[#73c5f0]',
    artFallbackBg: 'from-[#153f59] via-[#10202e] to-[#0a0d12]',
  },
  buff: {
    label: 'บัฟถาวร',
    outerBorder: 'border-[#d4a648]',
    innerBg: 'from-[#2b200e] via-[#17130f] to-[#0e0b09]',
    accentText: 'text-[#f0c76e]',
    artFallbackBg: 'from-[#573c0f] via-[#261b0c] to-[#0e0b09]',
  },
  trap: {
    label: 'กับดัก',
    outerBorder: 'border-[#8f56bd]',
    innerBg: 'from-[#241333] via-[#15101b] to-[#0c0910]',
    accentText: 'text-[#c995f5]',
    artFallbackBg: 'from-[#411a61] via-[#1e102b] to-[#0c0910]',
  },
};

export const ARCHETYPE_LABEL: Record<Card['comboArchetype'], string | null> = {
  none: null,
  positional: 'ตำแหน่ง',
  sacrifice: 'ระเบิดช่อง',
  chain: 'ต่อเนื่อง',
  trap_synergy: 'กับดัก',
  risk_reward: 'เสี่ยงแลกคุ้ม',
};

interface BattleCardProps {
  card: Card;
  boardCard?: BoardCard;
  hiddenTrap?: boolean;
  variant?: 'hand' | 'board' | 'preview' | 'inspect';
  effectiveManaCost?: number;
  effectiveAtk?: number;
  effectiveDef?: number;
  displayedHp?: number;
  selected?: boolean;
  canAttack?: boolean;
  isValidTarget?: boolean;
  affordable?: boolean;
  comboReady?: boolean;
  comboReadyBadge?: string | null;
  synergyHighlighted?: boolean;
  onClick?: () => void;
  onInspect?: () => void;
  onSacrifice?: () => void;
}

export const BattleCard: React.FC<BattleCardProps> = ({
  card,
  boardCard,
  hiddenTrap = false,
  variant = 'hand',
  effectiveManaCost,
  effectiveAtk,
  effectiveDef,
  displayedHp,
  selected = false,
  canAttack = false,
  isValidTarget = false,
  affordable = true,
  comboReady = false,
  comboReadyBadge = null,
  synergyHighlighted = false,
  onClick,
  onInspect,
  onSacrifice,
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  const handleContextMenu = (e: React.MouseEvent) => {
    if (hiddenTrap || !onInspect) return;
    e.preventDefault();
    onInspect();
  };

  if (hiddenTrap) {
    return (
      <div className="relative flex h-full w-full items-center justify-center overflow-hidden rounded-xl border-2 border-[#b98d36] bg-[#130e19] shadow-xl select-none">
        <img
          src={CARD_BACK_ART_URL}
          alt="การ์ดกับดักคว่ำหน้า"
          className="h-full w-full object-cover"
          onError={(e) => {
            (e.currentTarget as HTMLImageElement).style.display = 'none';
          }}
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/30" />
        <span className="font-display absolute bottom-2 rounded border border-[#c89b3c]/60 bg-black/75 px-2 py-0.5 text-[10px] font-bold tracking-widest text-[#e5c273]">
          TRAP SET
        </span>
      </div>
    );
  }

  const frame = CARD_TYPE_FRAME[card.type];
  const manaShown = effectiveManaCost ?? card.manaCost;
  const manaDiscounted = manaShown < card.manaCost;
  const atkShown = effectiveAtk ?? card.atk;
  const atkBuffed = card.type === 'attack' && effectiveAtk !== undefined && effectiveAtk > card.atk;
  const atkDebuffed =
    card.type === 'attack' && effectiveAtk !== undefined && effectiveAtk < card.atk;
  const hpShown =
    displayedHp ??
    (card.type === 'defense' ? (effectiveDef ?? card.def) : (boardCard?.currentHp ?? card.hp));

  const isFrozen = (boardCard?.frozenTurns ?? 0) > 0;
  const isInspect = variant === 'inspect';
  const isPreview = variant === 'preview';
  const isLarge = isInspect || isPreview;
  const archetypeTag = ARCHETYPE_LABEL[card.comboArchetype];

  const borderState = selected
    ? 'border-[#f4cd71] ring-2 ring-[#e5bd66]/80 shadow-[0_14px_34px_rgba(229,189,102,0.4)]'
    : synergyHighlighted
      ? 'border-[#38bdf8] ring-2 ring-[#38bdf8]/90 shadow-[0_0_24px_rgba(56,189,248,0.58)]'
      : comboReady
        ? 'border-[#facc15] ring-2 ring-[#eab308]/85 shadow-[0_0_24px_rgba(250,204,21,0.52)]'
        : isValidTarget
          ? 'border-[#f43f5e] ring-2 ring-[#f43f5e]/80 cursor-crosshair'
          : canAttack
            ? 'border-[#34d399] ring-1 ring-[#34d399]/75'
            : `${frame.outerBorder}`;

  return (
    <div
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onClick={onClick}
      onKeyDown={(e) => {
        if (onClick && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          onClick();
        }
      }}
      onContextMenu={handleContextMenu}
      className={`group relative flex h-full w-full flex-col overflow-hidden rounded-xl border-2 bg-gradient-to-b ${frame.innerBg} ${borderState} ${
        variant === 'hand' && !affordable ? 'opacity-60 saturate-50' : ''
      } ${onClick ? 'cursor-pointer' : ''} shadow-[0_10px_28px_rgba(0,0,0,0.75)] select-none transition-all duration-150`}
    >
      {/* Artwork Portrait Window (Hero visual focus of the physical card) */}
      <div
        className={`relative w-full overflow-hidden bg-gradient-to-b ${frame.artFallbackBg} ${
          isInspect ? 'h-[218px]' : isPreview ? 'h-[155px]' : 'h-[98px]'
        }`}
      >
        {!imgFailed ? (
          <img
            src={card.artUrl}
            alt={card.name}
            draggable={false}
            onError={() => setImgFailed(true)}
            className="h-full w-full object-cover object-center transition-transform duration-300 group-hover:scale-[1.04]"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center opacity-50">
            {card.type === 'attack' && <Swords className="h-10 w-10 text-[#f2796a]" />}
            {card.type === 'defense' && <Shield className="h-10 w-10 text-[#73c5f0]" />}
            {card.type === 'buff' && <Flame className="h-10 w-10 text-[#f0c76e]" />}
            {card.type === 'trap' && <Sparkles className="h-10 w-10 text-[#c995f5]" />}
          </div>
        )}

        {/* Warm dark vignette blending art into engraved nameplate */}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#120f13] via-transparent to-black/35" />

        {/* Brass Mana Gem — Top Left */}
        <span
          className={`font-display absolute left-1.5 top-1.5 inline-flex items-center justify-center rounded-full border-2 font-black tabular-nums shadow-lg ${
            isInspect ? 'h-9 w-9 text-base' : 'h-6 w-6 text-xs'
          } ${
            manaDiscounted
              ? 'border-[#86efac] bg-[#0f4c32] text-[#d1fae5]'
              : 'border-[#e5bd66] bg-[#0d3550] text-[#e0f2fe]'
          }`}
          title={`ค่าร่าย ${manaShown} Mana`}
        >
          {manaShown}
        </span>

        {/* Top-Right Rarity & Inspect/Sacrifice Controls */}
        <div className="absolute right-1.5 top-1.5 flex items-center gap-1">
          {card.rarity === 'finisher' && (
            <span className="font-display rounded border border-[#f2cb6b]/70 bg-[#2a1d08]/90 px-1.5 py-0.5 text-[8.5px] font-bold tracking-wider text-[#f7d887]">
              {isLarge ? 'FINISHER' : 'FIN'}
            </span>
          )}
          {card.rarity === 'rare' && (
            <span className="font-display rounded border border-[#a5b4fc]/60 bg-[#181633]/90 px-1.5 py-0.5 text-[8.5px] font-bold tracking-wider text-[#c7d2fe]">
              RARE
            </span>
          )}
          {onInspect && !isInspect && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onInspect();
              }}
              aria-label={`ซูมดูการ์ด ${card.name}`}
              title="ซูมดูการ์ดแบบ 3D Holo (หรือคลิกขวา)"
              className="flex h-5 w-5 cursor-pointer items-center justify-center rounded-full border border-[#c89b3c]/60 bg-black/75 text-[#e5c273] hover:bg-[#c89b3c] hover:text-[#141009] transition-colors"
            >
              <Search className="h-3 w-3" />
            </button>
          )}
          {onSacrifice && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onSacrifice();
              }}
              aria-label={`ปลดการ์ด ${card.name} ออกจากสนามฟรี`}
              title="ปลดการ์ดออกฟรี (Sacrifice)"
              className="flex h-5 w-5 cursor-pointer items-center justify-center rounded-full border border-rose-500/60 bg-black/75 text-rose-300 hover:bg-rose-600 hover:text-white transition-colors"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          )}
        </div>

        {/* Combo Ready / Synergy Partner Pill overlaid cleanly on lower-left above nameplate */}
        {!isInspect && (synergyHighlighted || (comboReady && comboReadyBadge)) && (
          <div className="pointer-events-none absolute bottom-6 left-1.5 right-1.5 flex items-center gap-1">
            {synergyHighlighted ? (
              <span className="truncate rounded-full border border-[#7dd3fc] bg-[#082f49]/95 px-1.5 py-0.5 text-[9px] font-black tracking-wide text-[#bae6fd] shadow-md">
                คู่คอมโบ
              </span>
            ) : comboReadyBadge ? (
              <span className="truncate rounded-full border border-[#fde047] bg-[#362304]/95 px-1.5 py-0.5 text-[9px] font-black tracking-wide text-[#fef08a] shadow-md">
                ⚡ {comboReadyBadge}
              </span>
            ) : null}
          </div>
        )}

        {/* Bottom-left Type Emblem Ribbon overlaid on art */}
        <div className="absolute bottom-1 left-2 right-2 flex items-center justify-between gap-1">
          <h3
            className={`font-serif-th truncate font-bold text-[#f5eedc] drop-shadow-[0_2px_4px_rgba(0,0,0,0.95)] ${
              isInspect ? 'text-lg' : isPreview ? 'text-sm' : 'text-[11.5px]'
            }`}
          >
            {card.name}
          </h3>
        </div>
      </div>

      {/* Engraved Brass Hairline Divider */}
      <div className="h-[1.5px] w-full bg-gradient-to-r from-transparent via-[#c89b3c]/75 to-transparent" />

      {/* Lower Parchment/Obsidian Rule Body */}
      <div
        className={`flex flex-1 flex-col justify-between bg-[#120f13]/95 ${
          isInspect ? 'px-4 py-3 gap-2' : isPreview ? 'px-3 py-2 gap-1.5' : 'px-2 py-1.5 gap-1'
        }`}
      >
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-1 text-[9.5px] whitespace-nowrap">
            <span className={`font-bold ${frame.accentText}`}>
              {card.isInstant ? 'เวททันที' : frame.label}
            </span>
            {archetypeTag && (
              <span className="truncate font-semibold text-[#d4b06a]">คอมโบ{archetypeTag}</span>
            )}
          </div>

          <p
            className={`leading-snug text-[#d9d0bc] ${
              isInspect
                ? 'text-sm leading-relaxed'
                : isPreview
                  ? 'text-xs leading-relaxed'
                  : 'text-[9.5px] line-clamp-3'
            }`}
          >
            {renderColoredEffectText(card.description)}
          </p>

          {isInspect && (
            <p className="border-t border-[#c89b3c]/20 pt-2 text-xs italic text-[#9e8e70]">
              “{card.flavorText}”
            </p>
          )}
        </div>

        {/* Bottom Embossed Metallic Stat Bar */}
        <div
          className={`flex items-center justify-between border-t border-[#c89b3c]/25 pt-1.5 ${
            isInspect ? 'text-base' : isPreview ? 'text-sm' : 'text-xs'
          }`}
        >
          {card.type === 'attack' && !card.isInstant ? (
            <>
              <span
                className={`font-display inline-flex items-center gap-1 font-extrabold tabular-nums ${
                  atkBuffed ? 'text-[#6ee7b7]' : atkDebuffed ? 'text-[#fb923c]' : 'text-[#f2796a]'
                }`}
              >
                <Swords className={isInspect ? 'h-4 w-4' : 'h-3.5 w-3.5'} />
                {atkShown}
              </span>
              <span className="font-display inline-flex items-center gap-1 font-bold tabular-nums text-[#86efac]">
                <Heart className={isInspect ? 'h-4 w-4' : 'h-3.5 w-3.5'} />
                {hpShown}
              </span>
            </>
          ) : card.type === 'defense' ? (
            <>
              <span className="font-display text-[10px] font-bold tracking-widest text-[#73c5f0]">
                GUARD
              </span>
              <span className="font-display inline-flex items-center gap-1 font-extrabold tabular-nums text-[#93d7fa]">
                <Shield className={isInspect ? 'h-4 w-4' : 'h-3.5 w-3.5'} />
                {hpShown}
              </span>
            </>
          ) : card.type === 'buff' ? (
            <>
              <span className="font-display text-[10px] font-bold tracking-widest text-[#e8bf68]">
                AURA
              </span>
              <span className="font-display inline-flex items-center gap-1 font-bold tabular-nums text-[#f3d48c]">
                <Heart className={isInspect ? 'h-4 w-4' : 'h-3.5 w-3.5'} />
                {hpShown}
              </span>
            </>
          ) : card.isInstant ? (
            <span className="font-display w-full text-center text-[10px] font-bold tracking-widest text-[#f2796a]">
              INSTANT SPELL
            </span>
          ) : (
            <span className="font-display w-full text-center text-[10px] font-bold tracking-widest text-[#c995f5]">
              SECRET TRAP
            </span>
          )}
        </div>
      </div>

      {isFrozen && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#0c4a6e]/35">
          <span className="inline-flex items-center gap-1 rounded border border-[#7dd3fc] bg-[#082f49]/90 px-2.5 py-1 text-xs font-bold text-[#e0f2fe]">
            <Snowflake className="h-3.5 w-3.5" /> แช่แข็ง
          </span>
        </div>
      )}
    </div>
  );
};
