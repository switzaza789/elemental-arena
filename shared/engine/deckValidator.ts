import { CARD_MAP, CARDS } from '../data/cards';
import { GAME_CONFIG, type Card } from '../types/game';

export const MAX_COPIES_PER_CARD = 3;

export interface DeckValidationResult {
  ok: boolean;
  error?: string;
  cards?: Card[];
}

export interface DeckPresetDefinition {
  id: 'slot_1' | 'slot_2' | 'slot_3';
  name: string;
  styleDescription: string;
  cardIds: readonly string[];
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

const AGGRO_DECK_IDS: readonly string[] = [
  // Attack (19): low-cost rush + burst finishers
  'atk_vanguard_blade',
  'atk_vanguard_blade',
  'atk_vanguard_blade',
  'atk_flank_sniper',
  'atk_flank_sniper',
  'atk_flank_sniper',
  'atk_gale_striker',
  'atk_gale_striker',
  'atk_gale_striker',
  'atk_shadow_detonator',
  'atk_shadow_detonator',
  'atk_shadow_assassin',
  'atk_shadow_assassin',
  'atk_shadow_assassin',
  'atk_crimson_berserker',
  'atk_crimson_berserker',
  'atk_crimson_berserker',
  'atk_center_spear',
  'atk_center_spear',
  // Buff (6): fast tempo & ATK amp
  'buff_blood_pact',
  'buff_blood_pact',
  'buff_adjacent_altar',
  'buff_adjacent_altar',
  'buff_tactical_banner',
  'buff_tactical_banner',
  // Defense (3): minimal emergency guard
  'def_iron_wall',
  'def_iron_wall',
  'def_linked_shield',
  // Trap (2): cheap 1-mana chain enabler
  'trap_mirage',
  'trap_mirage',
];

const CONTROL_DECK_IDS: readonly string[] = [
  // Attack (11): trap scalers + Armor Burst & Center Spear finishers
  'atk_armor_burst',
  'atk_armor_burst',
  'atk_armor_burst',
  'atk_center_spear',
  'atk_center_spear',
  'atk_shadow_stalker',
  'atk_shadow_stalker',
  'atk_shadow_stalker',
  'atk_shadow_assassin',
  'atk_shadow_assassin',
  'atk_shadow_detonator',
  // Defense (10): heavy Guard fortress
  'def_iron_wall',
  'def_iron_wall',
  'def_linked_shield',
  'def_linked_shield',
  'def_linked_shield',
  'def_aegis_bastion',
  'def_aegis_bastion',
  'def_aegis_bastion',
  'def_thorn_guard',
  'def_thorn_guard',
  // Trap (6): full trap disruption suite
  'trap_mirage',
  'trap_mirage',
  'trap_mirror_curse',
  'trap_mirror_curse',
  'trap_frost_snare',
  'trap_frost_snare',
  // Buff (3): board value
  'buff_adjacent_altar',
  'buff_adjacent_altar',
  'buff_tactical_banner',
];

export const DECK_PRESETS: Readonly<Record<'slot_1' | 'slot_2' | 'slot_3', DeckPresetDefinition>> =
  {
    slot_1: {
      id: 'slot_1',
      name: 'เด็คหลัก (สมดุล)',
      styleDescription: 'รุก–รับสมดุล เล่นง่าย คุมสนามได้ต่อเนื่อง เหมาะกับมือใหม่',
      cardIds: getStandardDeckCardIds(),
    },
    slot_2: {
      id: 'slot_2',
      name: 'เด็คบุกสายฟ้า (Aggro)',
      styleDescription: 'ปิดเกมไว บุกกดดันตั้งแต่เทิร์นแรก เคลียร์บอร์ดศัตรูเร็ว',
      cardIds: AGGRO_DECK_IDS,
    },
    slot_3: {
      id: 'slot_3',
      name: 'เด็คคุมเกม/กับดัก (Control)',
      styleDescription: 'ตั้งโล่หนา ล่อศัตรูติดกับดัก แล้วสวนกลับปิดเกมทีเดียว',
      cardIds: CONTROL_DECK_IDS,
    },
  };

export function getPresetForSlot(slotId: string): DeckPresetDefinition {
  if (slotId === 'slot_2') return DECK_PRESETS.slot_2;
  if (slotId === 'slot_3') return DECK_PRESETS.slot_3;
  return DECK_PRESETS.slot_1;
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
