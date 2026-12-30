import React, { useMemo, useState } from 'react';
import { Check, Layers, Minus, Plus, RotateCcw, X } from 'lucide-react';
import { CARDS } from '../../data/cards';
import {
  getPresetForSlot,
  MAX_COPIES_PER_CARD,
  validateDeck,
} from '../../engine';
import type { CardType } from '../../types/game';
import { GAME_CONFIG } from '../../types/game';
import type { DeckStoreState } from '../../utils/deckStorage';

interface DeckBuilderModalProps {
  open: boolean;
  store: DeckStoreState;
  onSaveStore: (next: DeckStoreState) => void;
  onClose: () => void;
}

const TYPE_FILTERS: Array<{ id: 'all' | CardType; label: string }> = [
  { id: 'all', label: 'ทั้งหมด' },
  { id: 'attack', label: 'โจมตี' },
  { id: 'defense', label: 'ป้องกัน' },
  { id: 'buff', label: 'บัฟ' },
  { id: 'trap', label: 'กับดัก' },
];

const MANA_FILTERS: Array<{ id: 'all' | '1' | '2' | '3' | '4+'; label: string }> = [
  { id: 'all', label: 'ทุก Mana' },
  { id: '1', label: '1' },
  { id: '2', label: '2' },
  { id: '3', label: '3' },
  { id: '4+', label: '4+' },
];

const TYPE_COLOR: Record<CardType, string> = {
  attack: 'border-rose-500/50 text-rose-300',
  defense: 'border-sky-500/50 text-sky-300',
  buff: 'border-amber-500/50 text-amber-300',
  trap: 'border-purple-500/50 text-purple-300',
};

export const DeckBuilderModal: React.FC<DeckBuilderModalProps> = ({
  open,
  store,
  onSaveStore,
  onClose,
}) => {
  const [editingSlotId, setEditingSlotId] = useState<string>(store.activeSlotId);
  const [draftSlots, setDraftSlots] = useState(() =>
    store.slots.map((s) => ({ ...s, cardIds: [...s.cardIds] }))
  );
  const [typeFilter, setTypeFilter] = useState<'all' | CardType>('all');
  const [manaFilter, setManaFilter] = useState<'all' | '1' | '2' | '3' | '4+'>('all');

  const activeDraft = useMemo(
    () => draftSlots.find((s) => s.id === editingSlotId) ?? draftSlots[0],
    [draftSlots, editingSlotId]
  );

  const countMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const id of activeDraft.cardIds) {
      map.set(id, (map.get(id) ?? 0) + 1);
    }
    return map;
  }, [activeDraft.cardIds]);

  const manaCurve = useMemo(() => {
    const buckets = { '1': 0, '2': 0, '3': 0, '4+': 0 };
    for (const id of activeDraft.cardIds) {
      const card = CARDS.find((c) => c.id === id);
      if (!card) continue;
      if (card.manaCost <= 1) buckets['1'] += 1;
      else if (card.manaCost === 2) buckets['2'] += 1;
      else if (card.manaCost === 3) buckets['3'] += 1;
      else buckets['4+'] += 1;
    }
    return buckets;
  }, [activeDraft.cardIds]);

  const typeBreakdown = useMemo(() => {
    const counts = { attack: 0, defense: 0, buff: 0, trap: 0 };
    for (const id of activeDraft.cardIds) {
      const card = CARDS.find((c) => c.id === id);
      if (card) counts[card.type] += 1;
    }
    return counts;
  }, [activeDraft.cardIds]);

  const activePreset = getPresetForSlot(activeDraft.id);

  const filteredCards = useMemo(
    () =>
      CARDS.filter((c) => {
        if (typeFilter !== 'all' && c.type !== typeFilter) return false;
        if (manaFilter === '1' && c.manaCost !== 1) return false;
        if (manaFilter === '2' && c.manaCost !== 2) return false;
        if (manaFilter === '3' && c.manaCost !== 3) return false;
        if (manaFilter === '4+' && c.manaCost < 4) return false;
        return true;
      }),
    [typeFilter, manaFilter]
  );

  if (!open) return null;

  const totalCount = activeDraft.cardIds.length;
  const validation = validateDeck(activeDraft.cardIds);
  const maxCurve = Math.max(1, ...Object.values(manaCurve));

  const adjustCard = (cardId: string, delta: 1 | -1) => {
    setDraftSlots((prev) =>
      prev.map((slot) => {
        if (slot.id !== activeDraft.id) return slot;
        const curCount = slot.cardIds.filter((id) => id === cardId).length;
        if (delta === 1) {
          if (curCount >= MAX_COPIES_PER_CARD || slot.cardIds.length >= GAME_CONFIG.DECK_SIZE) {
            return slot;
          }
          return { ...slot, cardIds: [...slot.cardIds, cardId] };
        }
        if (curCount <= 0) return slot;
        const idx = slot.cardIds.indexOf(cardId);
        const next = [...slot.cardIds];
        next.splice(idx, 1);
        return { ...slot, cardIds: next };
      })
    );
  };

  const handleResetSlotPreset = () => {
    const preset = getPresetForSlot(activeDraft.id);
    setDraftSlots((prev) =>
      prev.map((slot) =>
        slot.id === activeDraft.id
          ? { ...slot, name: preset.name, cardIds: [...preset.cardIds] }
          : slot
      )
    );
  };

  const handleSaveAndEquip = () => {
    if (!validation.ok) return;
    onSaveStore({
      activeSlotId: activeDraft.id,
      slots: draftSlots.map((s) => ({
        ...s,
        cardIds: validateDeck(s.cardIds).ok ? [...s.cardIds] : [...getPresetForSlot(s.id).cardIds],
      })),
    });
    onClose();
  };

  return (
    <div
      className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-2 sm:p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="obsidian-panel flex max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-[#c89b3c]/60 bg-[#100e13]"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-[#c89b3c]/25 px-4 py-3">
          <div className="flex items-center gap-2">
            <Layers className="h-5 w-5 text-[#f4d27d]" />
            <div>
              <h2 className="font-serif-th text-base sm:text-lg font-black text-[#f5e7c4]">
                จัดเด็คส่วนตัว (Deck Builder)
              </h2>
              <p className="text-[11px] text-[#b8a582]">
                ต้องครบ {GAME_CONFIG.DECK_SIZE} ใบ • ซ้ำได้สูงสุดใบละ {MAX_COPIES_PER_CARD} ใบ
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่างจัดเด็ค"
            className="cursor-pointer rounded-lg border border-[#3a3126] p-1.5 text-[#c9b99b] hover:border-[#f4d27d] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Deck Slots + Summary & Mana Curve */}
        <div className="flex flex-col gap-2.5 border-b border-[#c89b3c]/20 bg-[#151219] px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-1.5">
            {draftSlots.map((slot) => {
              const isSelected = slot.id === activeDraft.id;
              return (
                <button
                  key={slot.id}
                  type="button"
                  onClick={() => setEditingSlotId(slot.id)}
                  className={`min-h-[38px] cursor-pointer rounded-lg border px-2.5 py-1 text-xs font-bold transition-colors ${
                    isSelected
                      ? 'border-[#e5bd66] bg-[#36260d] text-[#fae3a8]'
                      : 'border-[#3a3228] bg-[#100d12] text-[#9f9177] hover:text-white'
                  }`}
                >
                  {slot.name} ({slot.cardIds.length}/{GAME_CONFIG.DECK_SIZE})
                </button>
              );
            })}
          </div>

          {/* Mini Mana Curve */}
          <div className="flex items-end gap-2">
            <div className="flex items-end gap-1.5 rounded-lg border border-[#c89b3c]/25 bg-[#0d0b10] px-2.5 py-1.5">
              {(['1', '2', '3', '4+'] as const).map((bucket) => (
                <div key={bucket} className="flex flex-col items-center gap-0.5">
                  <span className="text-[9px] font-bold text-[#93c5fd] tabular-nums">
                    {manaCurve[bucket]}
                  </span>
                  <div className="flex h-6 w-3 items-end rounded-xs bg-[#1e1b24]">
                    <div
                      className="w-full rounded-xs bg-[#38bdf8]"
                      style={{ height: `${Math.round((manaCurve[bucket] / maxCurve) * 100)}%` }}
                    />
                  </div>
                  <span className="text-[9px] text-[#a99878]">{bucket}</span>
                </div>
              ))}
            </div>
            <div
              className={`font-display rounded-lg border px-3 py-1.5 text-sm font-black tabular-nums ${
                validation.ok
                  ? 'border-emerald-500/60 bg-emerald-950/70 text-emerald-300'
                  : 'border-amber-500/60 bg-amber-950/70 text-amber-200'
              }`}
            >
              {totalCount}/{GAME_CONFIG.DECK_SIZE}
            </div>
          </div>
        </div>

        {/* Playstyle Description & Live Type Composition Bar */}
        <div className="flex flex-col gap-1.5 border-b border-[#c89b3c]/20 bg-[#110e16] px-4 py-2 text-xs sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[#dfd2b6]">{activePreset.styleDescription}</p>
          <div className="flex flex-wrap items-center gap-2 font-bold tabular-nums text-[11px]">
            <span className="text-rose-300">⚔️ โจมตี {typeBreakdown.attack}</span>
            <span className="text-[#4a4134]">|</span>
            <span className="text-sky-300">🛡️ ป้องกัน {typeBreakdown.defense}</span>
            <span className="text-[#4a4134]">|</span>
            <span className="text-amber-300">✨ บัฟ {typeBreakdown.buff}</span>
            <span className="text-[#4a4134]">|</span>
            <span className="text-purple-300">🪤 กับดัก {typeBreakdown.trap}</span>
          </div>
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#c89b3c]/20 px-4 py-2 text-xs">
          <div className="flex flex-wrap gap-1">
            {TYPE_FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setTypeFilter(f.id)}
                className={`cursor-pointer rounded-lg border px-2.5 py-1 font-semibold ${
                  typeFilter === f.id
                    ? 'border-[#e5bd66] bg-[#36260d] text-[#fae3a8]'
                    : 'border-[#3a3228] bg-[#120f15] text-[#a99878] hover:text-white'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-1">
            {MANA_FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setManaFilter(f.id)}
                className={`cursor-pointer rounded-lg border px-2 py-1 font-semibold ${
                  manaFilter === f.id
                    ? 'border-[#38bdf8] bg-[#0c2d45] text-[#bae6fd]'
                    : 'border-[#3a3228] bg-[#120f15] text-[#a99878] hover:text-white'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {/* Card Grid */}
        <div className="grid flex-1 grid-cols-1 gap-2 overflow-y-auto p-3 sm:grid-cols-2 lg:grid-cols-3 tactical-scroll">
          {filteredCards.map((card) => {
            const count = countMap.get(card.id) ?? 0;
            const canAdd = count < MAX_COPIES_PER_CARD && totalCount < GAME_CONFIG.DECK_SIZE;
            const canRemove = count > 0;
            return (
              <div
                key={card.id}
                className={`flex items-center gap-2.5 rounded-xl border p-2 transition-colors ${
                  count > 0
                    ? 'border-[#c89b3c]/55 bg-[#1b1612]'
                    : 'border-[#2f2924] bg-[#121015]/85 opacity-85'
                }`}
              >
                <img
                  src={card.artUrl}
                  alt={card.name}
                  className="h-14 w-14 shrink-0 rounded-lg border border-[#c89b3c]/40 object-cover"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="font-display inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-[#68c3ef]/60 bg-[#0b2e47] text-[11px] font-black text-[#e0f2fe]">
                      {card.manaCost}
                    </span>
                    <span className="font-serif-th truncate text-xs font-bold text-[#f5e7c4]">
                      {card.name}
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-[10px]">
                    <span className={`rounded border px-1 py-0.2 font-bold ${TYPE_COLOR[card.type]}`}>
                      {card.type === 'attack'
                        ? `ATK ${card.atk} / HP ${card.hp}`
                        : card.type === 'defense'
                          ? `DEF ${card.def}`
                          : card.type === 'buff'
                            ? `BUFF / HP ${card.hp}`
                            : 'TRAP'}
                    </span>
                  </div>
                  <p className="mt-0.5 line-clamp-2 text-[10px] leading-snug text-[#b8a582]">
                    {card.description}
                  </p>
                </div>

                <div className="flex shrink-0 flex-col items-center gap-1">
                  <button
                    type="button"
                    disabled={!canAdd}
                    onClick={() => adjustCard(card.id, 1)}
                    aria-label={`เพิ่ม ${card.name}`}
                    className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-emerald-500/60 bg-emerald-950/70 text-emerald-200 hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                  <span className="font-display text-xs font-black tabular-nums text-[#fae3a8]">
                    {count}/{MAX_COPIES_PER_CARD}
                  </span>
                  <button
                    type="button"
                    disabled={!canRemove}
                    onClick={() => adjustCard(card.id, -1)}
                    aria-label={`ลด ${card.name}`}
                    className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-rose-500/60 bg-rose-950/70 text-rose-200 hover:bg-rose-800 disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    <Minus className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-col gap-2 border-t border-[#c89b3c]/25 bg-[#131017] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-xs font-semibold">
            {validation.ok ? (
              <span className="text-emerald-300">✓ เด็คครบ 30 ใบพร้อมใช้งานทั้งโหมด AI และ PvP</span>
            ) : (
              <span className="text-amber-300">{validation.error}</span>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleResetSlotPreset}
              className="inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 rounded-xl border border-[#c89b3c]/50 bg-[#1f1912] px-3.5 py-2 text-xs font-bold text-[#e8c674] hover:border-[#f4d27d]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              รีเซ็ตเด็คสายนี้
            </button>
            <button
              type="button"
              disabled={!validation.ok}
              onClick={handleSaveAndEquip}
              className="brass-button font-serif-th inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 rounded-xl px-5 py-2 text-xs sm:text-sm font-extrabold disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Check className="h-4 w-4" />
              บันทึกและใช้เด็คนี้
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
