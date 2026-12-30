import { getStandardDeckCardIds, validateDeck } from '../../shared/engine';

export interface SavedDeckSlot {
  id: string;
  name: string;
  cardIds: string[];
}

export interface DeckStoreState {
  activeSlotId: string;
  slots: SavedDeckSlot[];
}

const STORAGE_KEY = 'ea_custom_decks_v1';

export function createDefaultDeckStore(): DeckStoreState {
  const std = getStandardDeckCardIds();
  return {
    activeSlotId: 'slot_1',
    slots: [
      { id: 'slot_1', name: 'เด็คหลัก (มาตรฐาน)', cardIds: [...std] },
      { id: 'slot_2', name: 'เด็คบุกสายฟ้า', cardIds: [...std] },
      { id: 'slot_3', name: 'เด็คคุมเกม/กับดัก', cardIds: [...std] },
    ],
  };
}

export function loadDeckStore(): DeckStoreState {
  const fallback = createDefaultDeckStore();
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<DeckStoreState>;
    if (!Array.isArray(parsed.slots) || parsed.slots.length !== 3) return fallback;
    const validSlots = parsed.slots.map((s, idx) => ({
      id: typeof s?.id === 'string' ? s.id : `slot_${idx + 1}`,
      name: typeof s?.name === 'string' && s.name.trim() ? s.name : fallback.slots[idx].name,
      cardIds:
        Array.isArray(s?.cardIds) && validateDeck(s.cardIds).ok
          ? [...s.cardIds]
          : [...fallback.slots[idx].cardIds],
    }));
    const activeId = validSlots.some((s) => s.id === parsed.activeSlotId)
      ? (parsed.activeSlotId as string)
      : validSlots[0].id;
    return { activeSlotId: activeId, slots: validSlots };
  } catch {
    return fallback;
  }
}

export function saveDeckStore(store: DeckStoreState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    // ignore quota errors
  }
}

export function getActiveDeckSlot(store: DeckStoreState): SavedDeckSlot {
  return store.slots.find((s) => s.id === store.activeSlotId) ?? store.slots[0];
}
