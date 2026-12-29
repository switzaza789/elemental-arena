import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { canPlayCard, getCardEffectiveManaCost } from '../../engine';
import type { Card, GameState } from '../../types/game';
import type { HandCardComboEval } from '../../utils/comboAssistant';
import { getHintBorderClass, renderColoredEffectText } from '../../utils/highlightEffectText';
import { BattleCard } from '../cards/BattleCard';
import { HoloCard } from '../ui/HoloCard';

interface HandDockProps {
  gameState: GameState;
  isPlayerTurn: boolean;
  isMobile: boolean;
  prefersReducedMotion: boolean;
  selectedHandId: string | null;
  hoveredHandId: string | null;
  synergyHandIds: Set<string>;
  handComboMap: Map<string, HandCardComboEval>;
  activeSynergyHint: string | null;
  onSelectCard: (instanceId: string) => void;
  onHoverCard: (instanceId: string | null) => void;
  onInspectCard: (card: Card) => void;
}

export const HandDock: React.FC<HandDockProps> = ({
  gameState,
  isPlayerTurn,
  isMobile,
  prefersReducedMotion,
  selectedHandId,
  hoveredHandId,
  synergyHandIds,
  handComboMap,
  activeSynergyHint,
  onSelectCard,
  onHoverCard,
  onInspectCard,
}) => {
  const player = gameState.players.player;
  const handCount = player.hand.length;

  return (
    <div
      aria-label="การ์ดบนมือของคุณ"
      className="pointer-events-auto relative mx-auto flex w-full min-w-0 flex-1 flex-col items-center justify-end overflow-visible"
    >
      {/* Floating Synergy & Missing Piece Hint Pill above Hand */}
      <AnimatePresence>
        {activeSynergyHint && (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 6 }}
            transition={{ duration: 0.14 }}
            className={`pointer-events-none relative z-50 mb-9 max-w-[92vw] rounded-full border bg-[#141019]/95 px-3.5 py-1 text-center text-[11px] font-bold text-[#f7e2a8] shadow-[0_8px_22px_rgba(0,0,0,0.88)] backdrop-blur-sm ${getHintBorderClass(activeSynergyHint)}`}
          >
            {renderColoredEffectText(activeSynergyHint)}
          </motion.div>
        )}
      </AnimatePresence>

      <div
        className={`relative flex w-full max-w-full items-end pb-1 tactical-scroll ${
          isMobile
            ? 'justify-start overflow-x-auto pt-3'
            : 'justify-center overflow-visible pt-0 pr-[104px] xl:pr-0'
        }`}
      >
        {handCount === 0 ? (
          <div className="obsidian-panel mx-auto rounded-full px-4 py-1.5 text-xs text-[#b5a485]">
            ไม่มีการ์ดบนมือ (จั่วเพิ่ม 2 ใบต้นเทิร์นหน้า)
          </div>
        ) : (
          <div className={`flex items-end ${isMobile ? 'gap-2 px-1' : 'justify-center'}`}>
            {player.hand.map((inst, index) => {
              const comboEval = handComboMap.get(inst.instanceId);
              const effectiveCost =
                comboEval?.effectiveManaCost ??
                getCardEffectiveManaCost(gameState, 'player', inst.card);
              const playCheck = canPlayCard(
                gameState,
                'player',
                inst.instanceId,
                inst.card.isInstant ? undefined : 0
              );
              const affordable =
                isPlayerTurn &&
                player.mana >= effectiveCost &&
                (!inst.card.isInstant || playCheck.ok);

              const isSelected = selectedHandId === inst.instanceId;
              const isHovered = hoveredHandId === inst.instanceId;
              const isSynergyPartner = synergyHandIds.has(inst.instanceId);
              const isComboReady = isPlayerTurn && Boolean(comboEval?.isReady);
              const isRareOrFinisher =
                inst.card.rarity === 'rare' || inst.card.rarity === 'finisher';

              const mid = (handCount - 1) / 2;
              const offset = index - mid;
              const fanRotate = prefersReducedMotion || isMobile ? 0 : offset * 3.0;
              const fanArchY =
                prefersReducedMotion || isMobile ? 0 : Math.abs(offset) * Math.abs(offset) * 3.0;

              const cardEl = (
                <BattleCard
                  card={inst.card}
                  variant="hand"
                  effectiveManaCost={effectiveCost}
                  effectiveAtk={comboEval?.liveAtk}
                  selected={isSelected}
                  affordable={affordable}
                  comboReady={isComboReady}
                  comboReadyBadge={isComboReady ? comboEval?.readyBadge : null}
                  synergyHighlighted={isSynergyPartner}
                  onClick={() => onSelectCard(inst.instanceId)}
                  onInspect={() => onInspectCard(inst.card)}
                />
              );

              return (
                <div
                  key={inst.instanceId}
                  onMouseEnter={() => !isMobile && onHoverCard(inst.instanceId)}
                  onMouseLeave={() => !isMobile && onHoverCard(null)}
                  style={{
                    transform: isSelected
                      ? isMobile
                        ? 'translateY(-14px) scale(1.04)'
                        : 'translateY(-34px) scale(1.1) rotate(0deg)'
                      : isHovered && !isMobile
                        ? 'translateY(-24px) scale(1.08) rotate(0deg)'
                        : `translateY(${fanArchY}px) rotate(${fanRotate}deg)`,
                    marginLeft: isMobile || index === 0 ? 0 : handCount >= 6 ? '-28px' : '-10px',
                    zIndex: isSelected ? 40 : isHovered ? 35 : 10 + index,
                  }}
                  className={`relative shrink-0 transition-transform duration-200 ease-out ${
                    isMobile ? 'h-[138px] w-[104px] snap-center' : 'h-[192px] w-[142px]'
                  }`}
                >
                  {isRareOrFinisher && !isMobile ? (
                    <HoloCard
                      active={isHovered}
                      preset={inst.card.rarity === 'finisher' ? 'gold' : 'cosmos'}
                      foilColor={inst.card.rarity === 'finisher' ? '#f4cd71' : '#a78bfa'}
                      tiltMax={11}
                      glare={0.45}
                      intensity={0.82}
                      hoverScale={1.02}
                      radius={12}
                      className="h-full w-full"
                    >
                      {cardEl}
                    </HoloCard>
                  ) : (
                    cardEl
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
