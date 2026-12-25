import {
  getAdjacentSlots,
  getCardEffectiveManaCost,
  getEffectiveDefense,
} from '../engine';
import type {
  Card,
  CardInstance,
  CardType,
  GameState,
  SlotIndex,
} from '../types/game';

export interface HandCardComboEval {
  /** True when the card's combo condition can trigger immediately on play this turn */
  isReady: boolean;
  /** Short live-computed badge displayed on the card when combo is ready */
  readyBadge: string | null;
  /** Live-computed effective mana cost (reflects 0-cost Chain discount) */
  effectiveManaCost: number;
  /** Live-computed ATK preview when played with active combo + player auras */
  liveAtk?: number;
  /** Short pairing hint with remaining deck count (never reveals draw order) */
  synergyHint: string | null;
}

export interface SynergyPartners {
  handInstanceIds: Set<string>;
  boardSlotIndices: SlotIndex[];
}

export interface DeckTrackerEntry {
  card: Card;
  remainingCount: number;
}

const TYPE_SORT_ORDER: Record<CardType, number> = {
  attack: 0,
  defense: 1,
  buff: 2,
  trap: 3,
};

function countDeckMatches(deck: CardInstance[], predicate: (card: Card) => boolean): number {
  let count = 0;
  for (const inst of deck) {
    if (predicate(inst.card)) count += 1;
  }
  return count;
}

function getBasePlayerAttackAura(state: GameState): number {
  const player = state.players.player;
  let bonus = 0;
  if (player.hero.passiveEffect.kind === 'ally_attack_atk_bonus') {
    bonus += player.hero.passiveEffect.amount;
  }
  for (const slot of player.board) {
    const eff = slot.card?.card.comboEffect;
    if (!eff) continue;
    if (eff.kind === 'blood_pact_draw' || eff.kind === 'chain_draw_and_aura') {
      bonus += eff.allyAtkAura;
    }
  }
  bonus += player.tempAtkBuffThisTurn;
  bonus -= player.activeAtkDebuffThisTurn;
  return bonus;
}

/**
 * Evaluates real-time combo readiness, live stats, and deck-aware pairing hints
 * for a card in the player's hand. Pure read-only helper — does not alter rules.
 */
export function evaluateHandCardCombo(state: GameState, card: Card): HandCardComboEval {
  const player = state.players.player;
  const board = player.board;
  const deck = player.deck;
  const effectiveManaCost = getCardEffectiveManaCost(state, 'player', card);
  const auraAtk = card.type === 'attack' && !card.isInstant ? getBasePlayerAttackAura(state) : 0;

  const emptySlots = board.filter((s) => s.card === null).map((s) => s.slotIndex);
  const hasEmptySlot = emptySlots.length > 0;
  const defSlots = board.filter((s) => s.card?.card.type === 'defense');
  const faceDownTrapCount = board.filter(
    (s) => s.card?.card.type === 'trap' && s.card.isFaceDown
  ).length;

  let isReady = false;
  let readyBadge: string | null = null;
  let liveAtk: number | undefined =
    card.type === 'attack' && !card.isInstant ? Math.max(0, card.atk + auraAtk) : undefined;
  let synergyHint: string | null = null;

  const eff = card.comboEffect;

  if (eff) {
    switch (eff.kind) {
      case 'detonate_all_defense': {
        const totalDef = defSlots.reduce(
          (sum, s) => sum + getEffectiveDefense(state, 'player', s.slotIndex),
          0
        );
        const remDef = countDeckMatches(deck, (c) => c.type === 'defense');
        if (defSlots.length > 0 && totalDef > 0) {
          isReady = true;
          readyBadge = `ยิง ${totalDef.toLocaleString()} DMG`;
          synergyHint = `พร้อมระเบิดเกราะ ${totalDef.toLocaleString()} DMG • การ์ดป้องกันในกอง ${remDef} ใบ`;
        } else {
          synergyHint = `รอคู่: การ์ดป้องกันบนสนาม — เหลือในกอง ${remDef} ใบ`;
        }
        break;
      }

      case 'cost_zero_after_types': {
        const triggered = eff.requiredTypes.some((t) => player.cardsPlayedThisTurn.includes(t));
        const remPartners = countDeckMatches(deck, (c) => eff.requiredTypes.includes(c.type));
        if (triggered && hasEmptySlot) {
          isReady = true;
          readyBadge = '0 MANA!';
          synergyHint = `คอมโบพร้อม! ร่ายฟรี 0 Mana • กับดัก/บัฟในกอง ${remPartners} ใบ`;
        } else {
          synergyHint = `รอคู่: เล่นกับดักหรือบัฟก่อน — เหลือในกอง ${remPartners} ใบ`;
        }
        break;
      }

      case 'chain_atk_boost': {
        const played = player.cardsPlayedThisTurn.length;
        const needed = Math.max(0, eff.requiredCardsPlayed - played);
        const remCheap = countDeckMatches(deck, (c) => c.manaCost <= 2);
        if (needed === 0 && hasEmptySlot) {
          isReady = true;
          liveAtk = Math.max(0, card.atk + eff.bonusAtk + auraAtk);
          readyBadge = `${liveAtk} ATK (+${eff.bonusAtk})`;
          synergyHint = `Chain ครบ! ลงรับ +${eff.bonusAtk} ATK ทันที`;
        } else {
          synergyHint = `รอเล่นการ์ดอีก ${needed} ใบเทิร์นนี้ • การ์ด 1–2 Mana ในกอง ${remCheap} ใบ`;
        }
        break;
      }

      case 'detonate_own_trap': {
        const remTraps = countDeckMatches(deck, (c) => c.type === 'trap');
        if (faceDownTrapCount > 0 && hasEmptySlot) {
          isReady = true;
          readyBadge = `จั่ว ${eff.drawCards} + ${eff.gainMana} MANA`;
          synergyHint = `พร้อมจุดชนวนกับดัก! • กับดักเหลือในกอง ${remTraps} ใบ`;
        } else {
          synergyHint = `รอคู่: การ์ดกับดักคว่ำหน้า — เหลือในกอง ${remTraps} ใบ`;
        }
        break;
      }

      case 'trap_count_bonus_atk': {
        const remTraps = countDeckMatches(deck, (c) => c.type === 'trap');
        if (faceDownTrapCount > 0 && hasEmptySlot) {
          const bonus = faceDownTrapCount * eff.atkPerTrap;
          isReady = true;
          liveAtk = Math.max(0, card.atk + bonus + auraAtk);
          readyBadge = `${liveAtk} ATK (+${bonus})`;
          synergyHint = `กับดักบนสนาม ${faceDownTrapCount} ใบ (+${bonus} ATK) • ในกอง ${remTraps} ใบ`;
        } else {
          synergyHint = `รอคู่: การ์ดกับดักบนสนาม — เหลือในกอง ${remTraps} ใบ`;
        }
        break;
      }

      case 'center_slot_multiplier': {
        const centerOpen = board[2].card === null;
        const remBuffs = countDeckMatches(deck, (c) => c.type === 'buff');
        if (centerOpen) {
          isReady = true;
          liveAtk = Math.max(0, (card.atk + auraAtk) * eff.multiplier);
          readyBadge = `${liveAtk.toLocaleString()} ATK (×2)`;
          synergyHint = `ช่อง III ว่าง! วางกลางคูณ ${eff.multiplier} • การ์ดบัฟในกอง ${remBuffs} ใบ`;
        } else {
          synergyHint = `รอช่อง III ว่าง (ปลดการ์ดกลางฟรีได้) • การ์ดบัฟในกอง ${remBuffs} ใบ`;
        }
        break;
      }

      case 'edge_slot_bonus': {
        const edgeOpen = board[0].card === null || board[4].card === null;
        const remAltars = countDeckMatches(deck, (c) => c.id === 'buff_adjacent_altar');
        if (edgeOpen) {
          isReady = true;
          liveAtk = Math.max(0, card.atk + eff.bonusAtk + auraAtk);
          readyBadge = `${liveAtk} ATK (ริม)`;
          synergyHint = `ช่องริม I/V ว่าง! ได้ +${eff.bonusAtk} ATK • แท่นบูชาในกอง ${remAltars} ใบ`;
        } else {
          synergyHint = `รอช่อง I หรือ V ว่าง เพื่อรับ +${eff.bonusAtk} ATK`;
        }
        break;
      }

      case 'adjacent_atk_buff': {
        const canBuffNow = emptySlots.some((slotIdx) =>
          getAdjacentSlots(slotIdx).some((n) => board[n].card?.card.type === 'attack')
        );
        const remAtk = countDeckMatches(deck, (c) => c.type === 'attack' && !c.isInstant);
        if (canBuffNow) {
          isReady = true;
          readyBadge = `+${eff.amount} ATK คู่`;
          synergyHint = `วางติดการ์ดโจมตีรับ +${eff.amount} ATK • โจมตีในกอง ${remAtk} ใบ`;
        } else {
          synergyHint = `รอคู่: การ์ดโจมตีข้างเคียง — เหลือในกอง ${remAtk} ใบ`;
        }
        break;
      }

      case 'adjacent_def_buff': {
        const canBuffNow = emptySlots.some((slotIdx) =>
          getAdjacentSlots(slotIdx).some((n) => board[n].card?.card.type === 'defense')
        );
        const remDef = countDeckMatches(deck, (c) => c.type === 'defense');
        if (canBuffNow) {
          isReady = true;
          readyBadge = `+${eff.amount} DEF คู่`;
          synergyHint = `วางติดการ์ดป้องกันรับ +${eff.amount} DEF • ป้องกันในกอง ${remDef} ใบ`;
        } else {
          synergyHint = `รอคู่: การ์ดป้องกันข้างเคียง — เหลือในกอง ${remDef} ใบ`;
        }
        break;
      }

      case 'chain_draw_and_aura': {
        const triggered = player.cardsPlayedThisTurn.length >= eff.requiredCardsPlayed;
        const remCheap = countDeckMatches(deck, (c) => c.manaCost <= 2);
        if (triggered && hasEmptySlot) {
          isReady = true;
          readyBadge = `จั่ว ${eff.drawCards} +${eff.allyAtkAura} ATK`;
          synergyHint = `Chain พร้อม! ลงสนามจั่วเพิ่ม ${eff.drawCards} ใบทันที`;
        } else {
          synergyHint = `รอเล่นการ์ดก่อน 1 ใบ • การ์ด 1–2 Mana ในกอง ${remCheap} ใบ`;
        }
        break;
      }

      case 'self_damage_atk_boost': {
        const remBuffs = countDeckMatches(deck, (c) => c.type === 'buff');
        if (hasEmptySlot && player.hp > eff.selfDamage) {
          isReady = true;
          liveAtk = Math.max(0, card.atk + eff.bonusAtk + auraAtk);
          readyBadge = `${liveAtk.toLocaleString()} ATK`;
          synergyHint = `แลก ${eff.selfDamage} HP รับ +${eff.bonusAtk} ATK • บัฟในกอง ${remBuffs} ใบ`;
        } else {
          synergyHint = `HP เสี่ยงเกินไปสำหรับแลก ${eff.selfDamage} HP`;
        }
        break;
      }

      case 'self_damage_hero_shield': {
        const remBurst = countDeckMatches(deck, (c) => c.id === 'atk_armor_burst');
        if (hasEmptySlot && player.hp > eff.selfDamage) {
          isReady = true;
          readyBadge = `+${eff.shieldAmount} SHIELD`;
          synergyHint = `คู่คอมโบ: ระเบิดเกราะ — เหลือในกอง ${remBurst} ใบ`;
        }
        break;
      }

      case 'blood_pact_draw': {
        const remChain = countDeckMatches(deck, (c) => c.comboArchetype === 'chain');
        if (hasEmptySlot && player.hp > eff.selfDamage) {
          isReady = true;
          readyBadge = `จั่ว ${eff.drawCards} ใบ`;
          synergyHint = `เปิดทางคอมโบต่อเนื่อง • การ์ด Chain ในกอง ${remChain} ใบ`;
        }
        break;
      }

      case 'trap_damage_and_draw':
      case 'trap_reflect_damage':
      case 'trap_freeze_attacker': {
        const remTrapPayoff = countDeckMatches(
          deck,
          (c) =>
            c.id === 'atk_shadow_assassin' ||
            c.id === 'atk_shadow_detonator' ||
            c.id === 'atk_shadow_stalker'
        );
        synergyHint = `คู่คอมโบ: นักฆ่าเงา/จุดชนวน/ผู้ล่าเงา — เหลือในกอง ${remTrapPayoff} ใบ`;
        break;
      }
    }
  } else {
    // Non-combo cards still participate in reverse synergies
    if (card.type === 'defense') {
      const remPayoff = countDeckMatches(
        deck,
        (c) => c.id === 'atk_armor_burst' || c.id === 'def_linked_shield'
      );
      synergyHint = `คู่คอมโบ: ระเบิดเกราะ/โล่ประสาน — เหลือในกอง ${remPayoff} ใบ`;
    } else if (card.type === 'attack') {
      const remBuff = countDeckMatches(deck, (c) => c.type === 'buff');
      synergyHint = `คู่คอมโบ: แท่นบูชา/ธงศึก — การ์ดบัฟเหลือในกอง ${remBuff} ใบ`;
    }
  }

  return {
    isReady,
    readyBadge,
    effectiveManaCost,
    liveAtk,
    synergyHint,
  };
}

function isPartnerCard(source: Card, candidate: Card): boolean {
  const eff = source.comboEffect;
  if (eff) {
    switch (eff.kind) {
      case 'detonate_all_defense':
        return candidate.type === 'defense';
      case 'detonate_own_trap':
      case 'trap_count_bonus_atk':
        return candidate.type === 'trap';
      case 'cost_zero_after_types':
        return eff.requiredTypes.includes(candidate.type);
      case 'chain_atk_boost':
      case 'chain_draw_and_aura':
        return candidate.manaCost <= 2 && candidate.id !== source.id;
      case 'adjacent_atk_buff':
        return candidate.type === 'attack' && !candidate.isInstant;
      case 'adjacent_def_buff':
        return candidate.type === 'defense';
      case 'trap_damage_and_draw':
      case 'trap_reflect_damage':
      case 'trap_freeze_attacker':
        return (
          candidate.id === 'atk_shadow_assassin' ||
          candidate.id === 'atk_shadow_detonator' ||
          candidate.id === 'atk_shadow_stalker'
        );
      case 'blood_pact_draw':
        return candidate.id === 'atk_shadow_assassin' || candidate.comboArchetype === 'chain';
    }
  }

  // Reverse synergy matching
  if (source.type === 'defense') {
    return candidate.id === 'atk_armor_burst' || candidate.id === 'def_linked_shield';
  }
  if (source.type === 'attack' && !source.isInstant) {
    return candidate.id === 'buff_adjacent_altar' || candidate.id === 'buff_tactical_banner';
  }
  return false;
}

/**
 * Finds combo partners of `sourceCard` currently in the player's hand and on the player's board.
 */
export function getSynergyPartners(
  state: GameState,
  sourceCard: Card | null,
  sourceInstanceId?: string
): SynergyPartners {
  const handInstanceIds = new Set<string>();
  const boardSlotIndices: SlotIndex[] = [];

  if (!sourceCard) {
    return { handInstanceIds, boardSlotIndices };
  }

  const player = state.players.player;

  for (const inst of player.hand) {
    if (inst.instanceId === sourceInstanceId) continue;
    if (isPartnerCard(sourceCard, inst.card)) {
      handInstanceIds.add(inst.instanceId);
    }
  }

  for (const slot of player.board) {
    if (!slot.card) continue;
    if (isPartnerCard(sourceCard, slot.card.card)) {
      boardSlotIndices.push(slot.slotIndex);
    }
  }

  return { handInstanceIds, boardSlotIndices };
}

/**
 * Aggregates remaining cards in a player's deck sorted strictly by Mana cost
 * (then card type and name). NEVER preserves or exposes draw order.
 */
export function getRemainingDeckSummary(deck: CardInstance[]): DeckTrackerEntry[] {
  const counts = new Map<string, DeckTrackerEntry>();
  for (const inst of deck) {
    const existing = counts.get(inst.card.id);
    if (existing) {
      existing.remainingCount += 1;
    } else {
      counts.set(inst.card.id, { card: inst.card, remainingCount: 1 });
    }
  }

  return Array.from(counts.values()).sort((a, b) => {
    if (a.card.manaCost !== b.card.manaCost) {
      return a.card.manaCost - b.card.manaCost;
    }
    if (TYPE_SORT_ORDER[a.card.type] !== TYPE_SORT_ORDER[b.card.type]) {
      return TYPE_SORT_ORDER[a.card.type] - TYPE_SORT_ORDER[b.card.type];
    }
    return a.card.name.localeCompare(b.card.name, 'th');
  });
}
