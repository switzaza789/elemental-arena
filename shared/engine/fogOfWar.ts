import { CARD_BACK_ART_URL } from '../data/cards';
import type { Card, CardType, GameState, PlayerId } from '../types/game';
import { cloneGameState, getOpponentId } from './combatResolver';

const TYPE_SORT_ORDER: Record<CardType, number> = {
  attack: 0,
  defense: 1,
  buff: 2,
  trap: 3,
};

export const HIDDEN_CARD_PLACEHOLDER: Card = {
  id: 'hidden_card',
  name: 'การ์ดปริศนา',
  nameEn: 'Hidden Card',
  artUrl: CARD_BACK_ART_URL,
  type: 'trap',
  manaCost: 0,
  atk: 0,
  def: 0,
  hp: 0,
  rarity: 'common',
  comboArchetype: 'none',
  description: '',
  flavorText: '',
  copiesInDeck: 0,
};

/**
 * Produces a cheat-proof projection of authoritative GameState for `viewerId`.
 * - Opponent's hand & deck are replaced with opaque placeholders (lengths preserved).
 * - Opponent's face-down traps on board have card identity & instanceId stripped.
 * - Viewer's own deck is sorted by (manaCost, type, id) so Deck Tracker works
 *   without ever exposing draw order over the network.
 */
export function sanitizeStateForPlayer(state: GameState, viewerId: PlayerId): GameState {
  const sanitized = cloneGameState(state);
  const oppId = getOpponentId(viewerId);
  const opp = sanitized.players[oppId];
  const self = sanitized.players[viewerId];

  // 1. Mask opponent hand (preserve length only)
  opp.hand = opp.hand.map((_, idx) => ({
    instanceId: `hidden_hand_${oppId}_${idx}`,
    card: { ...HIDDEN_CARD_PLACEHOLDER },
  }));

  // 2. Mask opponent deck (preserve length only)
  opp.deck = opp.deck.map((_, idx) => ({
    instanceId: `hidden_deck_${oppId}_${idx}`,
    card: { ...HIDDEN_CARD_PLACEHOLDER },
  }));

  // 3. Mask opponent face-down traps on board
  for (const slot of opp.board) {
    if (slot.card && slot.card.isFaceDown) {
      slot.card = {
        ...slot.card,
        instanceId: `hidden_trap_${oppId}_${slot.slotIndex}`,
        card: { ...HIDDEN_CARD_PLACEHOLDER },
      };
    }
  }

  // 4. Strip draw order from viewer's own deck while keeping exact remaining card counts
  self.deck = [...self.deck]
    .sort((a, b) => {
      if (a.card.manaCost !== b.card.manaCost) return a.card.manaCost - b.card.manaCost;
      if (TYPE_SORT_ORDER[a.card.type] !== TYPE_SORT_ORDER[b.card.type]) {
        return TYPE_SORT_ORDER[a.card.type] - TYPE_SORT_ORDER[b.card.type];
      }
      return a.card.id.localeCompare(b.card.id);
    })
    .map((inst, idx) => ({
      instanceId: `deck_${viewerId}_${idx}`,
      card: inst.card,
    }));

  return sanitized;
}
