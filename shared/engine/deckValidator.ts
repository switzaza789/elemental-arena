import { CARD_MAP, CARDS } from '../data/cards';
import { GAME_CONFIG, type Card } from '../types/game';

export const MAX_COPIES_PER_CARD = 3;

export interface DeckValidationResult {
  ok: boolean;
  error?: string;
  cards?: Card[];
}

export function getStandardDeckCardIds(): string[] {
  const ids: string[] = [];
  for (const card of CARDS) {
    for (let i = 0; i < card.copiesInDeck; i += 1) {
      ids.push(card.id);
    }
  }
  return ids.slice(0, GAME_CONFIG.DECK_SIZE);
}

/**
 * Validates a custom 30-card deck (exact 30 cards, valid IDs, max 3 copies per card).
 */
export function validateDeck(cardIds: readonly string[]): DeckValidationResult {
  if (!Array.isArray(cardIds)) {
    return { ok: false, error: 'รูปแบบเด็คไม่ถูกต้อง' };
  }
  if (cardIds.length !== GAME_CONFIG.DECK_SIZE) {
    return {
      ok: false,
      error: `เด็คต้องมีครบ ${GAME_CONFIG.DECK_SIZE} ใบ (ตอนนี้มี ${cardIds.length} ใบ)`,
    };
  }

  const counts = new Map<string, number>();
  const resolved: Card[] = [];

  for (const id of cardIds) {
    const card = CARD_MAP[id];
    if (!card) {
      return { ok: false, error: `ไม่พบการ์ดรหัส "${id}" ในระบบ` };
    }
    const nextCount = (counts.get(id) ?? 0) + 1;
    if (nextCount > MAX_COPIES_PER_CARD) {
      return {
        ok: false,
        error: `การ์ด "${card.name}" ใส่ซ้ำได้สูงสุด ${MAX_COPIES_PER_CARD} ใบ`,
      };
    }
    counts.set(id, nextCount);
    resolved.push(card);
  }

  return { ok: true, cards: resolved };
}
