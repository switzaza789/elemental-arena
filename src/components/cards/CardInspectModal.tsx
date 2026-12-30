import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import type { CardStatBreakdown } from '../../engine';
import type { BoardCard, Card } from '../../types/game';
import { HoloCard, type HoloPreset } from '../ui/HoloCard';
import { BattleCard } from './BattleCard';

interface CardInspectModalProps {
  card: Card | null;
  boardCard?: BoardCard;
  effectiveAtk?: number;
  effectiveDef?: number;
  displayedHp?: number;
  statBreakdown?: CardStatBreakdown;
  onClose: () => void;
}

function getPresetForCard(card: Card): { preset: HoloPreset; foilColor: string } {
  if (card.rarity === 'finisher') {
    return { preset: 'gold', foilColor: '#fbbf24' };
  }
  switch (card.type) {
    case 'attack':
      return { preset: 'bursts', foilColor: '#fb7185' };
    case 'defense':
      return { preset: 'shards', foilColor: '#38bdf8' };
    case 'buff':
      return { preset: 'gold', foilColor: '#f59e0b' };
    case 'trap':
      return { preset: 'cosmos', foilColor: '#c084fc' };
  }
}

export const CardInspectModal: React.FC<CardInspectModalProps> = ({
  card,
  boardCard,
  effectiveAtk,
  effectiveDef,
  displayedHp,
  statBreakdown,
  onClose,
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (card && !dialog.open) {
      dialog.showModal();
    } else if (!card && dialog.open) {
      dialog.close();
    }
  }, [card]);

  if (!card) return null;

  const { preset, foilColor } = getPresetForCard(card);

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: 'any' } as Record<string, string>)}
      aria-labelledby="inspect-card-dialog-title"
      className="inspect-dialog"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClose={() => {
        onClose();
      }}
      onClick={(e) => {
        // Fallback light-dismiss for browsers without native closedby support
        if (
          typeof HTMLDialogElement !== 'undefined' &&
          !('closedBy' in HTMLDialogElement.prototype) &&
          e.target === dialogRef.current
        ) {
          const rect = dialogRef.current.getBoundingClientRect();
          const inside =
            rect.top <= e.clientY &&
            e.clientY <= rect.top + rect.height &&
            rect.left <= e.clientX &&
            e.clientX <= rect.left + rect.width;
          if (!inside) {
            onClose();
          }
        } else if (e.target === dialogRef.current) {
          onClose();
        }
      }}
    >
      <div className="relative mx-auto flex max-h-[calc(100dvh-24px)] max-w-[calc(100vw-24px)] flex-col items-center justify-center gap-3 overflow-y-auto p-3 sm:p-4">
        <div className="flex w-full max-w-[min(320px,calc(100vw-32px))] items-center justify-between text-xs text-[#dfd2b6]">
          <span
            id="inspect-card-dialog-title"
            className="font-display font-bold tracking-widest text-[#f0c76e] uppercase"
          >
            3D Holo Inspect
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่างดูการ์ด"
            className="obsidian-panel inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold text-[#ece5d5] hover:border-[#f4d27d]"
          >
            <X className="h-3.5 w-3.5" /> ปิด (ESC)
          </button>
        </div>

        <HoloCard
          active
          idle
          preset={preset}
          foilColor={foilColor}
          tiltMax={16}
          glare={0.55}
          intensity={0.9}
          hoverScale={1.03}
          radius={16}
          className="h-[min(445px,calc(100dvh-140px))] w-[min(308px,calc(100vw-40px))]"
        >
          <BattleCard
            card={card}
            boardCard={boardCard}
            variant="inspect"
            effectiveAtk={effectiveAtk}
            effectiveDef={effectiveDef}
            displayedHp={displayedHp}
          />
        </HoloCard>

        {statBreakdown &&
          (statBreakdown.atkSources.length > 0 || statBreakdown.defSources.length > 0) && (
            <div className="obsidian-panel w-full max-w-[min(320px,calc(100vw-32px))] rounded-xl border border-emerald-500/50 bg-[#081c14]/95 px-3 py-2 text-xs text-emerald-200 space-y-1">
              <div className="font-bold text-emerald-300">ที่มาค่าพลังปัจจุบัน</div>
              {statBreakdown.atkSources.length > 0 && (
                <div>
                  ATK {statBreakdown.totalAtk} (พื้นฐาน {statBreakdown.baseAtk}
                  {statBreakdown.atkSources.map(
                    (s) => ` ${s.amount >= 0 ? '+' : '-'} ${s.label} ${Math.abs(s.amount)}`
                  )}
                  )
                </div>
              )}
              {statBreakdown.defSources.length > 0 && (
                <div>
                  DEF {statBreakdown.totalDef} (พื้นฐาน {statBreakdown.baseDef}
                  {statBreakdown.defSources.map(
                    (s) => ` ${s.amount >= 0 ? '+' : '-'} ${s.label} ${Math.abs(s.amount)}`
                  )}
                  )
                </div>
              )}
            </div>
          )}

        <p className="max-w-[min(320px,calc(100vw-32px))] text-center text-xs text-[#b5a485]">
          เลื่อนเมาส์บนการ์ดเพื่อหมุนดูเอฟเฟกต์โฮโลแกรม 3D • คลิกพื้นที่ว่างเพื่อปิด
        </p>
      </div>
    </dialog>
  );
};
