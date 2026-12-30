import { DECK_PRESETS, getPresetForSlot, validateDeck } from '../../shared/engine';

export interface SavedDeckSlot {
  id: string;
  name: string;
  cardIds: string[];
}

export interface DeckStoreState {
  activeSlotId: string;
  slots: SavedDeckSlot[];
}

export const DECK_STORAGE_KEY = 'ea_custom_decks_v1';

export function createDefaultDeckStore(): DeckStoreState {
  return {
    activeSlotId: 'slot_1',
    slots: [
      { id: 'slot_1', name: DECK_PRESETS.slot_1.name, cardIds: [...DECK_PRESETS.slot_1.cardIds] },
      { id: 'slot_2', name: DECK_PRESETS.slot_2.name, cardIds: [...DECK_PRESETS.slot_2.cardIds] },
      { id: 'slot_3', name: DECK_PRESETS.slot_3.name, cardIds: [...DECK_PRESETS.slot_3.cardIds] },
    ],
  };
}

function deckSignature(cardIds: readonly string[]): string {
  return [...cardIds].sort().join('|');
}

export function loadDeckStore(): DeckStoreState {
  const fallback = createDefaultDeckStore();
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(DECK_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<DeckStoreState>;
    if (!Array.isArray(parsed.slots) || parsed.slots.length !== 3) return fallback;

    const validSlots: SavedDeckSlot[] = parsed.slots.map((s, idx) => {
      const fallbackSlot = fallback.slots[idx];
      return {
        id: typeof s?.id === 'string' ? s.id : fallbackSlot.id,
        name: typeof s?.name === 'string' && s.name.trim() ? s.name : fallbackSlot.name,
        cardIds:
          Array.isArray(s?.cardIds) && validateDeck(s.cardIds).ok
            ? [...s.cardIds]
            : [...fallbackSlot.cardIds],
      };
    });

    // Auto-migrate legacy localStorage where all 3 slots held the exact same standard deck
    const sig0 = deckSignature(validSlots[0].cardIds);
    const sig1 = deckSignature(validSlots[1].cardIds);
    const sig2 = deckSignature(validSlots[2].cardIds);
    let migrated = false;
    if (sig0 === sig1 && sig1 === sig2) {
      validSlots[0] = {
        ...validSlots[0],
        name: DECK_PRESETS.slot_1.name,
      };
      validSlots[1] = {
        ...validSlots[1],
        name: DECK_PRESETS.slot_2.name,
        cardIds: [...DECK_PRESETS.slot_2.cardIds],
      };
      validSlots[2] = {
        ...validSlots[2],
        name: DECK_PRESETS.slot_3.name,
        cardIds: [...DECK_PRESETS.slot_3.cardIds],
      };
      migrated = true;
    }

    const activeId = validSlots.some((s) => s.id === parsed.activeSlotId)
      ? (parsed.activeSlotId as string)
      : validSlots[0].id;
    const result: DeckStoreState = { activeSlotId: activeId, slots: validSlots };
    if (migrated) {
      saveDeckStore(result);
    }
    return result;
  } catch {
    return fallback;
  }
}

export function saveDeckStore(store: DeckStoreState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(DECK_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // ignore quota errors
  }
}

export function getActiveDeckSlot(store: DeckStoreState): SavedDeckSlot {
  return store.slots.find((s) => s.id === store.activeSlotId) ?? store.slots[0];
}

export { getPresetForSlot };
