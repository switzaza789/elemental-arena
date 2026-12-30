import { describe, expect, it } from 'vitest';
import {
  createInitialGameState,
  DECK_PRESETS,
  getPresetForSlot,
  getStandardDeckCardIds,
  MAX_COPIES_PER_CARD,
  validateDeck,
} from '../index';
import { CARDS } from '../../data/cards';

describe('validateDeck & custom deck integration', () => {
  it('accepts the standard 30-card deck', () => {
    const std = getStandardDeckCardIds();
    const res = validateDeck(std);
    expect(res.ok).toBe(true);
    expect(res.cards?.length).toBe(30);
  });

  it('rejects decks with fewer or more than 30 cards', () => {
    const std = getStandardDeckCardIds();
    expect(validateDeck(std.slice(0, 29)).ok).toBe(false);
    expect(validateDeck([...std, std[0]]).ok).toBe(false);
  });

  it('rejects more than MAX_COPIES_PER_CARD (3) copies of the same card', () => {
    const std = getStandardDeckCardIds();
    const invalid = [
      'atk_vanguard_blade',
      'atk_vanguard_blade',
      'atk_vanguard_blade',
      'atk_vanguard_blade',
      ...std.slice(4),
    ];
    expect(MAX_COPIES_PER_CARD).toBe(3);
    const res = validateDeck(invalid);
    expect(res.ok).toBe(false);
    expect(res.error).toContain('สูงสุด 3 ใบ');
  });

  it('rejects unknown card IDs', () => {
    const std = getStandardDeckCardIds();
    const res = validateDeck(['unknown_card_xyz', ...std.slice(1)]);
    expect(res.ok).toBe(false);
  });

  it('builds custom 30-card deck in createInitialGameState', () => {
    const customIds = [
      ...Array(3).fill('atk_vanguard_blade'),
      ...Array(3).fill('atk_flank_sniper'),
      ...Array(3).fill('atk_gale_striker'),
      ...Array(3).fill('atk_shadow_assassin'),
      ...Array(3).fill('def_iron_wall'),
      ...Array(3).fill('def_linked_shield'),
      ...Array(3).fill('def_aegis_bastion'),
      ...Array(3).fill('buff_adjacent_altar'),
      ...Array(3).fill('trap_mirage'),
      ...Array(3).fill('trap_frost_snare'),
    ] as string[];
    expect(validateDeck(customIds).ok).toBe(true);
    const state = createInitialGameState('ignis', 'marina', () => 0.42, 'player', false, customIds);
    const totalOwned = state.players.player.deck.length + state.players.player.hand.length;
    expect(totalOwned).toBe(30);
    const allIds = [
      ...state.players.player.deck.map((c) => c.card.id),
      ...state.players.player.hand.map((c) => c.card.id),
    ];
    expect(allIds.filter((id) => id === 'atk_vanguard_blade').length).toBe(3);
  });

  it('provides 3 distinct valid 30-card DECK_PRESETS with different archetypes and Mana curves', () => {
    const presetList = Object.values(DECK_PRESETS);
    expect(presetList.length).toBe(3);
    const cardMap = new Map(CARDS.map((c) => [c.id, c]));

    const signatures = new Set<string>();
    const stats = presetList.map((preset) => {
      const res = validateDeck(preset.cardIds);
      expect(res.ok, `${preset.id}: ${res.error ?? ''}`).toBe(true);
      expect(preset.cardIds.length).toBe(30);
      signatures.add([...preset.cardIds].sort().join(','));

      let attack = 0;
      let defense = 0;
      let buff = 0;
      let trap = 0;
      let mana1 = 0;
      let manaHigh = 0;
      for (const id of preset.cardIds) {
        const card = cardMap.get(id)!;
        if (card.type === 'attack') attack += 1;
        else if (card.type === 'defense') defense += 1;
        else if (card.type === 'buff') buff += 1;
        else if (card.type === 'trap') trap += 1;
        if (card.manaCost === 1) mana1 += 1;
        if (card.manaCost >= 4) manaHigh += 1;
      }
      return { id: preset.id, attack, defense, buff, trap, mana1, manaHigh };
    });

    // All 3 presets must have genuinely distinct card lists
    expect(signatures.size).toBe(3);

    const balanced = stats.find((s) => s.id === 'slot_1')!;
    const aggro = stats.find((s) => s.id === 'slot_2')!;
    const control = stats.find((s) => s.id === 'slot_3')!;

    // Aggro: highest attack count & most 1-mana cards
    expect(aggro.attack).toBeGreaterThan(balanced.attack);
    expect(aggro.attack).toBeGreaterThan(control.attack);
    expect(aggro.mana1).toBeGreaterThan(control.mana1);

    // Control: highest defense & trap counts & more high-cost finishers
    expect(control.defense).toBeGreaterThan(balanced.defense);
    expect(control.trap).toBeGreaterThan(aggro.trap);
    expect(control.manaHigh).toBeGreaterThan(aggro.manaHigh);

    // getPresetForSlot resolves each slot to its own preset
    expect(getPresetForSlot('slot_1').id).toBe('slot_1');
    expect(getPresetForSlot('slot_2').id).toBe('slot_2');
    expect(getPresetForSlot('slot_3').id).toBe('slot_3');
  });
});
