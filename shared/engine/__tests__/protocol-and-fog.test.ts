import { describe, expect, it } from 'vitest';
import { getCardById } from '../../data/cards';
import {
  createInitialGameState,
  dispatchAction,
  HIDDEN_CARD_PLACEHOLDER,
  playCard,
  sanitizeStateForPlayer,
  validateAction,
} from '../index';
import type { CardInstance, GameState, SlotIndex } from '../../types/game';

function makeRng(seed = 101): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function addCard(state: GameState, owner: 'player' | 'ai', cardId: string, customId: string): void {
  const card = getCardById(cardId);
  if (!card) throw new Error(`Missing card ${cardId}`);
  const inst: CardInstance = { instanceId: customId, card };
  state.players[owner].hand.push(inst);
}

describe('Action Protocol & validateAction()', () => {
  it('rejects out-of-turn actions and post-game actions', () => {
    const state = createInitialGameState('ignis', 'marina', makeRng(1), 'player', true);

    expect(validateAction(state, 'ai', { type: 'END_TURN' }).ok).toBe(false);
    expect(dispatchAction(state, 'ai', { type: 'END_TURN' }).ok).toBe(false);

    const endedState: GameState = { ...state, phase: 'game_over', winner: 'player' };
    expect(validateAction(endedState, 'player', { type: 'END_TURN' }).ok).toBe(false);
  });

  it('rejects invalid slots, insufficient mana, guard bypass, and empty discard', () => {
    let state = createInitialGameState('ignis', 'terra', makeRng(2), 'player', true);
    state.players.player.mana = 1;
    addCard(state, 'player', 'atk_center_spear', 'exp_spear');

    // Insufficient mana
    expect(
      validateAction(state, 'player', {
        type: 'PLAY_CARD',
        handInstanceId: 'exp_spear',
        slotIndex: 2,
      }).ok
    ).toBe(false);

    // Out-of-bounds slot
    expect(
      validateAction(state, 'player', {
        type: 'DISCARD_SLOT',
        slotIndex: 9 as SlotIndex,
      }).ok
    ).toBe(false);

    // Discarding empty slot
    expect(validateAction(state, 'player', { type: 'DISCARD_SLOT', slotIndex: 0 }).ok).toBe(false);

    // Setup Guard bypass test
    state.players.player.mana = 10;
    addCard(state, 'player', 'atk_vanguard_blade', 'p_atk');
    state = dispatchAction(state, 'player', {
      type: 'PLAY_CARD',
      handInstanceId: 'p_atk',
      slotIndex: 0,
    }).state;
    state = dispatchAction(state, 'player', { type: 'END_TURN' }).state;

    state.players.ai.mana = 10;
    addCard(state, 'ai', 'def_iron_wall', 'ai_wall');
    state = dispatchAction(state, 'ai', {
      type: 'PLAY_CARD',
      handInstanceId: 'ai_wall',
      slotIndex: 1,
    }).state;
    state = dispatchAction(state, 'ai', { type: 'END_TURN' }).state;

    // Player cannot bypass AI Guard to hit hero
    const bypass = dispatchAction(state, 'player', {
      type: 'ATTACK',
      attackerSlot: 0,
      target: { kind: 'hero' },
    });
    expect(bypass.ok).toBe(false);

    // Attacking Guard slot is allowed
    const hitGuard = dispatchAction(state, 'player', {
      type: 'ATTACK',
      attackerSlot: 0,
      target: { kind: 'slot', slotIndex: 1 },
    });
    expect(hitGuard.ok).toBe(true);

    // Double-attacking same card in same turn is rejected
    const doubleHit = dispatchAction(hitGuard.state, 'player', {
      type: 'ATTACK',
      attackerSlot: 0,
      target: { kind: 'slot', slotIndex: 1 },
    });
    expect(doubleHit.ok).toBe(false);
  });

  it('prevents using hero skill twice in one turn', () => {
    let state = createInitialGameState('terra', 'ignis', makeRng(3), 'player', true);
    state.players.player.mana = 10;

    const first = dispatchAction(state, 'player', { type: 'USE_SKILL' });
    expect(first.ok).toBe(true);
    state = first.state;

    const second = dispatchAction(state, 'player', { type: 'USE_SKILL' });
    expect(second.ok).toBe(false);
  });
});

describe('Fog of War — sanitizeStateForPlayer()', () => {
  it('conceals opponent hand, opponent deck, and opponent face-down traps completely', () => {
    let state = createInitialGameState('ignis', 'umbra', makeRng(7), 'ai', true);
    state.players.ai.mana = 10;
    // Give AI a uniquely named trap & uniquely named hand card
    addCard(state, 'ai', 'trap_mirror_curse', 'SECRET_AI_TRAP_INSTANCE');
    addCard(state, 'ai', 'atk_crimson_berserker', 'SECRET_AI_HAND_INSTANCE');

    state = playCard(state, 'ai', 'SECRET_AI_TRAP_INSTANCE', 4).state;
    expect(state.players.ai.board[4].card?.isFaceDown).toBe(true);
    expect(state.players.ai.board[4].card?.card.id).toBe('trap_mirror_curse');

    const sanitizedForPlayer = sanitizeStateForPlayer(state, 'player');
    const serialized = JSON.stringify(sanitizedForPlayer);

    // 1. Secret opponent instanceIds MUST NOT appear anywhere in payload
    expect(serialized).not.toContain('SECRET_AI_TRAP_INSTANCE');
    expect(serialized).not.toContain('SECRET_AI_HAND_INSTANCE');

    // 2. Opponent face-down trap is masked while keeping isFaceDown=true
    const maskedTrap = sanitizedForPlayer.players.ai.board[4].card;
    expect(maskedTrap).not.toBeNull();
    expect(maskedTrap?.isFaceDown).toBe(true);
    expect(maskedTrap?.card.id).toBe(HIDDEN_CARD_PLACEHOLDER.id);
    expect(maskedTrap?.card.name).not.toContain('กระจกสะท้อนอาคม');

    // 3. Opponent hand & deck lengths preserved, all entries masked
    expect(sanitizedForPlayer.players.ai.hand.length).toBe(state.players.ai.hand.length);
    expect(
      sanitizedForPlayer.players.ai.hand.every((c) => c.card.id === HIDDEN_CARD_PLACEHOLDER.id)
    ).toBe(true);
    expect(sanitizedForPlayer.players.ai.deck.length).toBe(state.players.ai.deck.length);
    expect(
      sanitizedForPlayer.players.ai.deck.every((c) => c.card.id === HIDDEN_CARD_PLACEHOLDER.id)
    ).toBe(true);

    // 4. Authoritative server state was NOT mutated
    expect(state.players.ai.board[4].card?.card.id).toBe('trap_mirror_curse');
  });

  it('strips draw order from viewer own deck while keeping exact remaining counts', () => {
    const state = createInitialGameState('aero', 'ignis', makeRng(19), 'player', true);
    const sanitized = sanitizeStateForPlayer(state, 'player');

    const viewerDeck = sanitized.players.player.deck;
    expect(viewerDeck.length).toBe(state.players.player.deck.length);

    // Sorted strictly non-decreasing by manaCost (never draw order)
    for (let i = 1; i < viewerDeck.length; i += 1) {
      expect(viewerDeck[i].card.manaCost).toBeGreaterThanOrEqual(viewerDeck[i - 1].card.manaCost);
    }

    // Exact same multiset of card IDs
    const origIds = state.players.player.deck.map((c) => c.card.id).sort();
    const sanIds = viewerDeck.map((c) => c.card.id).sort();
    expect(sanIds).toEqual(origIds);
  });
});
