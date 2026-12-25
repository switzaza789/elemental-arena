import React, { useMemo } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Flame, Layers, Shield, Sparkles, Swords, X } from 'lucide-react';
import { CARD_TYPE_FRAME } from '../cards/BattleCard';
import { GAME_CONFIG, type Card, type CardInstance } from '../../types/game';
import { getRemainingDeckSummary } from '../../utils/comboAssistant';

interface DeckTrackerModalProps {
  open: boolean;
  deck: CardInstance[];
  onClose: () => void;
  onInspectCard?: (card: Card) => void;
}

export const DeckTrackerModal: React.FC<DeckTrackerModalProps> = ({
  open,
  deck,
  onClose,
  onInspectCard,
}) => {
  const entries = useMemo(() => getRemainingDeckSummary(deck), [deck]);

  const typeCounts = useMemo(() => {
    const counts = { attack: 0, defense: 0, buff: 0, trap: 0 };
    for (const inst of deck) {
      counts[inst.card.type] += 1;
    }
    return counts;
  }, [deck]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 sm:p-5 backdrop-blur-sm"
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="การ์ดที่เหลือในกอง"
            initial={{ opacity: 0, scale: 0.94, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 10 }}
            transition={{ duration: 0.18 }}
            onClick={(e) => e.stopPropagation()}
            className="obsidian-panel flex max-h-[84dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-[#d8ad52]/70 shadow-[0_24px_60px_rgba(0,0,0,0.92)]"
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-3 border-b border-[#c89b3c]/25 bg-[#151118] px-4 py-3">
              <div>
                <h2 className="font-serif-th flex items-center gap-2 text-base font-extrabold text-[#f5dc95]">
                  <Layers className="h-4 w-4 text-[#e5bd66]" />
                  การ์ดที่เหลือในกอง ({deck.length}/{GAME_CONFIG.DECK_SIZE} ใบ)
                </h2>
                <p className="mt-0.5 text-[11px] text-[#b4a487]">
                  เรียงตามค่าร่าย Mana • ไม่แสดงลำดับการจั่ว
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="ปิด Deck Tracker"
                className="cursor-pointer rounded-lg border border-[#3a3126] p-1.5 text-[#cbbca0] hover:border-[#f4d27d] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Type Breakdown Summary Bar */}
            <div className="grid grid-cols-4 gap-1.5 border-b border-[#c89b3c]/20 bg-[#110e14] px-4 py-2 text-[11px] font-bold">
              <div className="flex items-center justify-center gap-1 rounded-lg border border-[#b95244]/40 bg-[#241212] py-1 text-[#f2796a]">
                <Swords className="h-3 w-3" /> {typeCounts.attack}
              </div>
              <div className="flex items-center justify-center gap-1 rounded-lg border border-[#4d93b8]/40 bg-[#10202b] py-1 text-[#73c5f0]">
                <Shield className="h-3 w-3" /> {typeCounts.defense}
              </div>
              <div className="flex items-center justify-center gap-1 rounded-lg border border-[#d4a648]/40 bg-[#241c0d] py-1 text-[#f0c76e]">
                <Flame className="h-3 w-3" /> {typeCounts.buff}
              </div>
              <div className="flex items-center justify-center gap-1 rounded-lg border border-[#8f56bd]/40 bg-[#20112e] py-1 text-[#c995f5]">
                <Sparkles className="h-3 w-3" /> {typeCounts.trap}
              </div>
            </div>

            {/* Mana-sorted Card List */}
            <div className="flex-1 space-y-1.5 overflow-y-auto p-3 tactical-scroll">
              {entries.length === 0 ? (
                <div className="py-10 text-center text-sm text-[#a89a80]">ไม่มีการ์ดเหลือในกองแล้ว</div>
              ) : (
                entries.map(({ card, remainingCount }) => {
                  const frame = CARD_TYPE_FRAME[card.type];
                  return (
                    <button
                      key={card.id}
                      type="button"
                      onClick={() => onInspectCard?.(card)}
                      className="flex w-full cursor-pointer items-center gap-2.5 rounded-xl border border-[#c89b3c]/25 bg-[#16121a]/95 px-2.5 py-2 text-left transition-colors hover:border-[#f4d27d]/70 hover:bg-[#1e1823]"
                    >
                      {/* Mana Gem */}
                      <span className="font-display flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 border-[#e5bd66] bg-[#0d3550] text-xs font-black tabular-nums text-[#e0f2fe]">
                        {card.manaCost}
                      </span>

                      {/* Thumbnail */}
                      <img
                        src={card.artUrl}
                        alt={card.name}
                        className="h-9 w-9 shrink-0 rounded-lg border border-[#c89b3c]/40 object-cover"
                      />

                      {/* Name & Type */}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="font-serif-th truncate text-xs font-bold text-[#f5ecda]">
                            {card.name}
                          </span>
                          <span className={`shrink-0 text-[10px] font-bold ${frame.accentText}`}>
                            {card.isInstant ? 'เวททันที' : frame.label}
                          </span>
                        </div>
                        <p className="truncate text-[10.5px] text-[#b4a68d]">{card.description}</p>
                      </div>

                      {/* Remaining Copies */}
                      <span className="font-display shrink-0 rounded-lg border border-[#d8ad52]/55 bg-[#261c0c] px-2 py-0.5 text-xs font-black tabular-nums text-[#f7dc94]">
                        ×{remainingCount}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
