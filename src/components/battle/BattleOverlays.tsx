import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  CheckCircle2,
  Circle,
  Dices,
  Pin,
  ScrollText,
  Search,
  Swords,
  Trash2,
  Trophy,
  X,
} from 'lucide-react';
import type { CardStatBreakdown } from '../../engine';
import type { DiceRollState } from '../../scene/DiceRoll3D';
import type {
  BoardCard,
  Card,
  CombatLogEntry,
  GameState,
  PlayerId,
  SlotIndex,
} from '../../types/game';
import { BattleCard } from '../cards/BattleCard';

export interface BoardCardPreviewInfo {
  owner: PlayerId;
  slotIndex: SlotIndex;
  boardCard: BoardCard;
  effectiveAtk: number;
  effectiveDef: number;
  displayedHp: number;
  statBreakdown?: CardStatBreakdown;
}

export interface InspectState {
  card: Card;
  boardCard?: BoardCard;
  effectiveAtk?: number;
  effectiveDef?: number;
  displayedHp?: number;
  statBreakdown?: CardStatBreakdown;
}

function formatBreakdownLine(
  statLabel: string,
  base: number,
  total: number,
  sources: Array<{ label: string; amount: number }>
): string | null {
  if (sources.length === 0) return null;
  const parts = [`พื้นฐาน ${base}`];
  for (const s of sources) {
    parts.push(`${s.amount >= 0 ? '+' : '-'} ${s.label} ${Math.abs(s.amount)}`);
  }
  return `${statLabel} ${total} (${parts.join(' ')})`;
}

const LOG_CATEGORY_BADGE: Record<CombatLogEntry['category'], { label: string; cls: string }> = {
  system: { label: 'ระบบ', cls: 'bg-[#262127] text-[#cfc2a8]' },
  play: { label: 'ลงการ์ด', cls: 'bg-[#0e2d40] text-[#7dd3fc]' },
  combat: { label: 'ปะทะ', cls: 'bg-[#3d1416] text-[#fda4af]' },
  combo: { label: 'คอมโบ', cls: 'bg-[#3c2b0e] text-[#f4d27d]' },
  trap: { label: 'กับดัก', cls: 'bg-[#2f1645] text-[#d8b4fe]' },
  skill: { label: 'สกิล', cls: 'bg-[#0f3624] text-[#6ee7b7]' },
  sacrifice: { label: 'ปลดช่อง', cls: 'bg-[#3d210f] text-[#fdba74]' },
};

export const DiceRollOverlay: React.FC<{
  diceState: DiceRollState | null;
  onRoll: () => void;
}> = ({ diceState, onRoll }) => (
  <AnimatePresence>
    {diceState && (
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="pointer-events-none fixed inset-0 z-30 flex flex-col items-center justify-between px-4 pt-24 pb-10 sm:pt-28 sm:pb-14"
      >
        <div className="obsidian-panel max-w-[min(560px,calc(100vw-32px))] rounded-2xl px-5 py-3 text-center">
          <h2 className="font-display text-lg sm:text-2xl font-black tracking-wider text-[#f4dc9e]">
            {diceState.phase === 'ready'
              ? 'ทอยลูกเต๋าตัดสินผู้เริ่มก่อน'
              : diceState.phase === 'rolling'
                ? 'กำลังทอยลูกเต๋า 3D...'
                : diceState.phase === 'tie'
                  ? `แต้มเท่ากัน (${diceState.playerRoll} vs ${diceState.aiRoll}) — ทอยใหม่!`
                  : diceState.winner === 'player'
                    ? `คุณชนะลูกเต๋า! (${diceState.playerRoll} vs ${diceState.aiRoll})`
                    : `AI ชนะลูกเต๋า (${diceState.playerRoll} vs ${diceState.aiRoll})`}
          </h2>
          <p className="mt-1 text-xs text-[#cbbca0]">
            {diceState.phase === 'resolved'
              ? diceState.winner === 'player'
                ? 'คุณได้เริ่มเทิร์นที่ 1 ก่อน (AI ได้จั่วชดเชย +1 ใบ)'
                : 'AI เริ่มเทิร์นที่ 1 ก่อน — คุณได้รับโบนัสจั่วเริ่มต้น +1 ใบ!'
              : 'ฝั่งซ้าย: ลูกเต๋าทองคำของคุณ • ฝั่งขวา: ลูกเต๋าแดงของ AI'}
          </p>
        </div>

        {diceState.phase === 'ready' && (
          <motion.button
            type="button"
            whileHover={{ scale: 1.04 }}
            whileTap={{ scale: 0.96 }}
            onClick={onRoll}
            className="brass-button font-serif-th pointer-events-auto inline-flex cursor-pointer items-center gap-2.5 rounded-2xl px-8 py-4 text-base sm:text-lg font-black shadow-2xl"
          >
            <Dices className="h-6 w-6" />
            ทอยลูกเต๋าเริ่มการดวล!
          </motion.button>
        )}
      </motion.div>
    )}
  </AnimatePresence>
);

export const Turn1ChecklistCard: React.FC<{
  show: boolean;
  playedCard: boolean;
  attacked: boolean;
  ended: boolean;
  onDismiss: () => void;
}> = ({ show, playedCard, attacked, ended, onDismiss }) => (
  <AnimatePresence>
    {show && (
      <motion.aside
        initial={{ opacity: 0, x: -12 }}
        animate={{ opacity: 1, x: 0 }}
        exit={{ opacity: 0, x: -12 }}
        className="obsidian-panel pointer-events-auto fixed left-3 top-24 z-30 w-[228px] rounded-xl p-3 text-xs shadow-2xl sm:top-28"
      >
        <div className="mb-2 flex items-center justify-between gap-2 border-b border-[#c89b3c]/25 pb-1.5">
          <span className="font-serif-th font-bold text-[#f5d88c]">คู่มือด่วนเทิร์นที่ 1</span>
          <button
            type="button"
            aria-label="ปิดคำแนะนำเทิร์นแรก"
            onClick={onDismiss}
            className="cursor-pointer rounded p-0.5 text-[#a99a80] hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
        <ul className="space-y-1.5 text-[11px]">
          <li
            className={`flex items-start gap-1.5 ${
              playedCard ? 'text-emerald-300' : 'text-[#e6dcc6]'
            }`}
          >
            {playedCard ? (
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
            ) : (
              <Circle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#c89b3c]" />
            )}
            <span className={playedCard ? 'line-through opacity-80' : ''}>1. ลงการ์ดลงช่อง I–V</span>
          </li>
          <li
            className={`flex items-start gap-1.5 ${
              attacked ? 'text-emerald-300' : 'text-[#e6dcc6]'
            }`}
          >
            {attacked ? (
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
            ) : (
              <Circle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#c89b3c]" />
            )}
            <span className={attacked ? 'line-through opacity-80' : ''}>
              2. สั่งโจมตี / สกิล <span className="text-[10px] text-[#9e8f75]">(เริ่มตีได้เทิร์นหน้า)</span>
            </span>
          </li>
          <li
            className={`flex items-start gap-1.5 ${ended ? 'text-emerald-300' : 'text-[#e6dcc6]'}`}
          >
            {ended ? (
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
            ) : (
              <Circle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#c89b3c]" />
            )}
            <span className={ended ? 'line-through opacity-80' : ''}>
              3. กดปุ่ม &quot;จบเทิร์น&quot;
            </span>
          </li>
        </ul>
      </motion.aside>
    )}
  </AnimatePresence>
);

export const DesktopBoardInspectPanel: React.FC<{
  panel: (BoardCardPreviewInfo & { isPinned: boolean }) | null;
  visible: boolean;
  isPlayerTurn: boolean;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
  onTogglePin: () => void;
  onZoom: (state: InspectState) => void;
  onClose: () => void;
  onSacrifice: (slotIndex: SlotIndex) => void;
}> = ({
  panel,
  visible,
  isPlayerTurn,
  onMouseEnter,
  onMouseLeave,
  onTogglePin,
  onZoom,
  onClose,
  onSacrifice,
}) => (
  <AnimatePresence>
    {visible && panel && (
      <motion.div
        initial={{ opacity: 0, x: 14 }}
        animate={{ opacity: 1, x: 0 }}
        exit={{ opacity: 0, x: 10 }}
        transition={{ duration: 0.16 }}
        onMouseEnter={onMouseEnter}
        onMouseLeave={onMouseLeave}
        style={{
          right: 'max(16px, env(safe-area-inset-right, 16px))',
          top: 'clamp(58px, 7.5vh, 74px)',
        }}
        className="pointer-events-auto fixed z-30 flex max-w-[calc(100vw-32px)] flex-col items-center gap-2"
      >
        <div className="obsidian-panel flex w-[min(204px,calc(100vw-32px))] items-center justify-between gap-1 rounded-xl px-2 py-1 text-[10.5px]">
          <button
            type="button"
            onClick={onTogglePin}
            className={`inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 font-bold transition-colors ${
              panel.isPinned ? 'bg-[#3c2b0e] text-[#f4d27d]' : 'text-[#bfb195] hover:text-[#f4d27d]'
            }`}
          >
            <Pin className="h-3 w-3" />
            {panel.isPinned ? 'ปักหมุดแล้ว' : 'ปักหมุด'}
          </button>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() =>
                onZoom({
                  card: panel.boardCard.card,
                  boardCard: panel.boardCard,
                  effectiveAtk: panel.effectiveAtk,
                  effectiveDef: panel.effectiveDef,
                  displayedHp: panel.displayedHp,
                  statBreakdown: panel.statBreakdown,
                })
              }
              className="inline-flex cursor-pointer items-center gap-0.5 rounded-md border border-[#c89b3c]/40 bg-[#1f1912] px-1.5 py-0.5 font-bold text-[#e8c674] hover:border-[#f4d27d]"
            >
              <Search className="h-3 w-3" /> ซูม
            </button>
            <button
              type="button"
              aria-label="ปิดหน้าต่างรายละเอียดการ์ด"
              onClick={onClose}
              className="cursor-pointer rounded-md border border-[#3a3126] p-0.5 text-[#c7b89c] hover:border-[#f4d27d] hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="h-[min(278px,calc(100dvh-310px))] w-[min(204px,calc(100vw-32px))]">
          <BattleCard
            card={panel.boardCard.card}
            boardCard={panel.boardCard}
            variant="preview"
            effectiveAtk={panel.effectiveAtk}
            effectiveDef={panel.effectiveDef}
            displayedHp={panel.displayedHp}
            onInspect={() =>
              onZoom({
                card: panel.boardCard.card,
                boardCard: panel.boardCard,
                effectiveAtk: panel.effectiveAtk,
                effectiveDef: panel.effectiveDef,
                displayedHp: panel.displayedHp,
                statBreakdown: panel.statBreakdown,
              })
            }
          />
        </div>

        {panel.statBreakdown &&
          (panel.statBreakdown.atkSources.length > 0 ||
            panel.statBreakdown.defSources.length > 0) && (
            <div className="obsidian-panel w-[min(204px,calc(100vw-32px))] rounded-lg border border-emerald-500/45 bg-[#091c14]/95 px-2.5 py-1.5 text-[10.5px] leading-snug text-emerald-200">
              {formatBreakdownLine(
                'ATK',
                panel.statBreakdown.baseAtk,
                panel.statBreakdown.totalAtk,
                panel.statBreakdown.atkSources
              )}
              {formatBreakdownLine(
                'DEF',
                panel.statBreakdown.baseDef,
                panel.statBreakdown.totalDef,
                panel.statBreakdown.defSources
              )}
            </div>
          )}

        {panel.owner === 'player' && isPlayerTurn && (
          <button
            type="button"
            onClick={() => onSacrifice(panel.slotIndex)}
            className="inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-rose-500/70 bg-[#2d0f14]/95 px-3 py-1.5 text-xs font-bold text-rose-200 shadow-lg hover:bg-rose-700 hover:text-white"
          >
            <Trash2 className="h-3.5 w-3.5" />
            ปลดการ์ดนี้ฟรี (ช่อง {panel.slotIndex + 1})
          </button>
        )}
      </motion.div>
    )}
  </AnimatePresence>
);

export const MobileBoardActionBar: React.FC<{
  info: BoardCardPreviewInfo | null;
  visible: boolean;
  isPlayerTurn: boolean;
  onZoom: (state: InspectState) => void;
  onSacrifice: (slotIndex: SlotIndex) => void;
  onClose: () => void;
}> = ({ info, visible, isPlayerTurn, onZoom, onSacrifice, onClose }) => (
  <AnimatePresence>
    {visible && info && (
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 12 }}
        className="obsidian-panel pointer-events-auto fixed left-1/2 top-24 z-30 flex w-[92vw] max-w-sm -translate-x-1/2 items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs shadow-2xl"
      >
        <div className="min-w-0">
          <div className="font-serif-th truncate font-bold text-[#f5e7c4]">
            {info.boardCard.card.name}
          </div>
          <div className="text-[10.5px] text-[#c7b89c]">
            {info.boardCard.card.type === 'attack'
              ? `ATK ${info.effectiveAtk} • HP ${info.displayedHp}`
              : info.boardCard.card.type === 'defense'
                ? `GUARD ${info.effectiveDef}`
                : `HP ${info.displayedHp}`}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() =>
              onZoom({
                card: info.boardCard.card,
                boardCard: info.boardCard,
                effectiveAtk: info.effectiveAtk,
                effectiveDef: info.effectiveDef,
                displayedHp: info.displayedHp,
              })
            }
            className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[#c89b3c]/60 bg-[#231b11] px-2.5 py-1.5 text-[11px] font-bold text-[#f4d27d]"
          >
            <Search className="h-3.5 w-3.5" /> ซูม
          </button>
          {info.owner === 'player' && isPlayerTurn && (
            <button
              type="button"
              onClick={() => onSacrifice(info.slotIndex)}
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-rose-500/70 bg-[#381016] px-2.5 py-1.5 text-[11px] font-bold text-rose-200"
            >
              <Trash2 className="h-3.5 w-3.5" /> ปลดฟรี
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#3a3126] p-1 text-[#c7b89c]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </motion.div>
    )}
  </AnimatePresence>
);

export const CombatLogDrawer: React.FC<{
  open: boolean;
  entries: CombatLogEntry[];
  opponentLabel?: string;
  onClose: () => void;
}> = ({ open, entries, opponentLabel = 'AI', onClose }) => (
  <AnimatePresence>
    {open && (
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
        className="fixed inset-0 z-40 bg-black/60 backdrop-blur-xs"
      >
        <motion.aside
          initial={{ x: '100%' }}
          animate={{ x: 0 }}
          exit={{ x: '100%' }}
          transition={{ type: 'spring', damping: 28, stiffness: 300 }}
          onClick={(e) => e.stopPropagation()}
          className="ml-auto flex h-full w-[88vw] max-w-sm flex-col border-l border-[#c89b3c]/35 bg-[#100e13]"
        >
          <div className="flex items-center justify-between border-b border-[#c89b3c]/25 px-4 py-3">
            <span className="font-display inline-flex items-center gap-2 text-sm font-bold tracking-wider text-[#f2dfae]">
              <ScrollText className="h-4 w-4 text-[#e5bd66]" /> COMBAT LOG
            </span>
            <button
              type="button"
              onClick={onClose}
              aria-label="ปิด Combat Log"
              className="cursor-pointer rounded-lg border border-[#3a3126] p-1 text-[#c9b99b] hover:border-[#e5bd66]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="flex-1 space-y-2 overflow-y-auto p-3 tactical-scroll">
            {entries.map((entry) => {
              const badge = LOG_CATEGORY_BADGE[entry.category];
              return (
                <div
                  key={entry.id}
                  className="rounded-lg border border-[#c89b3c]/20 bg-[#17141b] p-2.5 text-xs leading-snug"
                >
                  <div className="mb-1 flex items-center justify-between text-[10px]">
                    <span className={`rounded px-1.5 py-0.5 font-bold ${badge.cls}`}>
                      {badge.label}
                    </span>
                    <span className="text-[#8e8068]">
                      T{entry.turn} • {entry.actor === 'player' ? 'คุณ' : opponentLabel}
                    </span>
                  </div>
                  <p className="text-[#e6dcc6]">{entry.message}</p>
                </div>
              );
            })}
          </div>
        </motion.aside>
      </motion.div>
    )}
  </AnimatePresence>
);

export const MatchResultOverlay: React.FC<{
  gameState: GameState;
  visible: boolean;
  prefersReducedMotion: boolean;
  opponentLabel?: string;
  isPvp?: boolean;
  rematchSelfReady?: boolean;
  rematchOpponentReady?: boolean;
  onRematch: () => void;
  onExit: () => void;
}> = ({
  gameState,
  visible,
  prefersReducedMotion,
  opponentLabel = 'AI',
  isPvp = false,
  rematchSelfReady = false,
  rematchOpponentReady = false,
  onRematch,
  onExit,
}) => {
  const player = gameState.players.player;
  const ai = gameState.players.ai;
  const rematchLabel = !isPvp
    ? 'ทอยเต๋าดวลอีกครั้ง'
    : rematchSelfReady
      ? 'รอคู่ต่อสู้กดพร้อม...'
      : rematchOpponentReady
        ? 'คู่ต่อสู้พร้อมแล้ว! กดดวลต่อ'
        : 'ดวลต่ออีกตา (Rematch)';
  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md"
        >
          <motion.div
            initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.9, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            className={`obsidian-panel w-full max-w-md rounded-2xl border-2 p-6 sm:p-7 text-center ${
              gameState.winner === 'player' ? 'border-[#f4cd71]' : 'border-[#f43f5e]'
            }`}
          >
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full border-2 border-[#e5bd66]/60 bg-[#1b1610]">
              {gameState.winner === 'player' ? (
                <Trophy className="h-8 w-8 text-[#f4cd71]" />
              ) : (
                <Swords className="h-8 w-8 text-[#fb7185]" />
              )}
            </div>
            <h2 className="font-display mt-4 text-3xl font-black tracking-wider text-[#faf1da]">
              {gameState.winner === 'player' ? 'VICTORY' : 'DEFEAT'}
            </h2>
            <p className="mt-2 text-sm text-[#d4c7ac]">
              {gameState.winner === 'player'
                ? `${player.hero.name} พิชิต ${ai.hero.name} ได้สำเร็จในเทิร์นที่ ${gameState.turnNumber}`
                : `${ai.hero.name} ครองสังเวียนในเทิร์นที่ ${gameState.turnNumber}`}
            </p>

            <div className="mt-5 grid grid-cols-2 gap-3 rounded-xl border border-[#c89b3c]/25 bg-[#0d0b0f] p-3 text-xs">
              <div>
                <div className="text-[#9e8f75]">HP ของคุณ</div>
                <div className="font-display mt-0.5 text-lg font-extrabold text-[#6ee7b7] tabular-nums">
                  {player.hp.toLocaleString()}
                </div>
              </div>
              <div>
                <div className="text-[#9e8f75]">HP ของ {opponentLabel}</div>
                <div className="font-display mt-0.5 text-lg font-extrabold text-[#fda4af] tabular-nums">
                  {ai.hp.toLocaleString()}
                </div>
              </div>
            </div>

            {isPvp && (rematchSelfReady || rematchOpponentReady) && (
              <div className="mt-3 rounded-lg border border-[#38bdf8]/50 bg-[#0b2336]/90 px-3 py-1.5 text-xs font-semibold text-[#bae6fd]">
                {rematchSelfReady
                  ? 'คุณกดพร้อมดวลต่อแล้ว — กำลังรอคู่ต่อสู้ยืนยัน...'
                  : 'คู่ต่อสู้ขอท้าดวลอีกตา! กด "ดวลต่ออีกตา" เพื่อเริ่มทันที'}
              </div>
            )}

            <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
              <button
                type="button"
                disabled={isPvp && rematchSelfReady}
                onClick={onRematch}
                className="brass-button font-serif-th min-h-[44px] flex-1 cursor-pointer rounded-xl px-4 py-2.5 text-sm font-extrabold disabled:cursor-wait disabled:opacity-70"
              >
                {rematchLabel}
              </button>
              <button
                type="button"
                onClick={onExit}
                className="obsidian-panel min-h-[44px] flex-1 cursor-pointer rounded-xl px-4 py-2.5 text-sm font-bold text-[#e5d9bf] hover:border-[#e5bd66]"
              >
                {isPvp ? 'กลับหน้า Lobby' : 'เปลี่ยนฮีโร่'}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
