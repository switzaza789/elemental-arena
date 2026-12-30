import { describe, expect, it } from 'vitest';
import {
  createInitialGameState,
  getStandardDeckCardIds,
  MAX_COPIES_PER_CARD,
  validateDeck,
} from '../index';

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
});
