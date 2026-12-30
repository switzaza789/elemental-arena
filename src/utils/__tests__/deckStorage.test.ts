import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getStandardDeckCardIds } from '../../../shared/engine/deckValidator';
import {
  DECK_STORAGE_KEY,
  getPresetForSlot,
  loadDeckStore,
  type DeckStoreState,
} from '../deckStorage';

class MemoryStorage {
  private map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  clear(): void {
    this.map.clear();
  }
}

describe('deckStorage auto-migration', () => {
  const originalWindow = globalThis.window;
  let storage: MemoryStorage;

  beforeEach(() => {
    storage = new MemoryStorage();
    Object.defineProperty(globalThis, 'window', {
      value: { localStorage: storage },
      configurable: true,
      writable: true,
    });
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'window', {
      value: originalWindow,
      configurable: true,
      writable: true,
    });
  });

  it('migrates legacy localStorage where all 3 slots had identical card lists into 3 distinct presets', () => {
    const std = getStandardDeckCardIds();
    const legacy: DeckStoreState = {
      activeSlotId: 'slot_1',
      slots: [
        { id: 'slot_1', name: 'เด็คหลัก', cardIds: [...std] },
        { id: 'slot_2', name: 'เด็คบุกสายฟ้า', cardIds: [...std] },
        { id: 'slot_3', name: 'เด็คคุมเกม/กับดัก', cardIds: [...std] },
      ],
    };
    storage.setItem(DECK_STORAGE_KEY, JSON.stringify(legacy));

    const migrated = loadDeckStore();
    expect(migrated.slots[0].cardIds).toEqual(getPresetForSlot('slot_1').cardIds);
    expect(migrated.slots[1].cardIds).toEqual(getPresetForSlot('slot_2').cardIds);
    expect(migrated.slots[2].cardIds).toEqual(getPresetForSlot('slot_3').cardIds);

    // Persists migrated store back to localStorage
    const saved = JSON.parse(storage.getItem(DECK_STORAGE_KEY)!) as DeckStoreState;
    expect(saved.slots[1].cardIds).toEqual(getPresetForSlot('slot_2').cardIds);
    expect(saved.slots[2].cardIds).toEqual(getPresetForSlot('slot_3').cardIds);
  });

  it('preserves user-customized slots without overwriting them', () => {
    const aggro = [...getPresetForSlot('slot_2').cardIds];
    const custom: DeckStoreState = {
      activeSlotId: 'slot_2',
      slots: [
        { id: 'slot_1', name: 'เด็คหลัก (สมดุล)', cardIds: [...getPresetForSlot('slot_1').cardIds] },
        { id: 'slot_2', name: 'เด็คบุกของฉัน', cardIds: aggro },
        { id: 'slot_3', name: 'เด็คคุมเกม/กับดัก', cardIds: [...getPresetForSlot('slot_3').cardIds] },
      ],
    };
    storage.setItem(DECK_STORAGE_KEY, JSON.stringify(custom));

    const loaded = loadDeckStore();
    expect(loaded.activeSlotId).toBe('slot_2');
    expect(loaded.slots[1].name).toBe('เด็คบุกของฉัน');
    expect(loaded.slots[1].cardIds).toEqual(aggro);
  });
});
