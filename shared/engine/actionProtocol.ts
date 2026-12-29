import type { GameState, PlayerId, SlotIndex } from '../types/game';
import {
  getOpponentId,
  getValidAttackTargets,
  resolveAttack,
  resolveHeroActiveSkill,
  type CombatTarget,
  type EngineActionResult,
} from './combatResolver';
import { canPlayCard, endTurn, playCard, sacrificeBoardCard } from './gameEngine';

export type GameAction =
  | { type: 'PLAY_CARD'; handInstanceId: string; slotIndex?: SlotIndex }
  | { type: 'ATTACK'; attackerSlot: SlotIndex; target: CombatTarget }
  | { type: 'USE_SKILL'; target?: CombatTarget }
  | { type: 'DISCARD_SLOT'; slotIndex: SlotIndex }
  | { type: 'END_TURN' };

export interface ActionValidationResult {
  ok: boolean;
  error?: string;
}

function isValidSlotIndex(slot: unknown): slot is SlotIndex {
  return typeof slot === 'number' && Number.isInteger(slot) && slot >= 0 && slot <= 4;
}

/**
 * Authoritative pre-execution guard for every player action.
 * Rejects out-of-turn, post-game, invalid-slot, insufficient-mana,
 * and Guard-rule-violating actions before mutating state.
 */
export function validateAction(
  state: GameState,
  actorId: PlayerId,
  action: GameAction
): ActionValidationResult {
  if (state.phase !== 'playing') {
    return { ok: false, error: 'เกมยังไม่เริ่มหรือจบลงแล้ว' };
  }
  if (state.activePlayer !== actorId) {
    return { ok: false, error: 'ยังไม่ถึงเทิร์นของคุณ' };
  }

  const actor = state.players[actorId];
  const oppId = getOpponentId(actorId);
  const opp = state.players[oppId];

  switch (action.type) {
    case 'PLAY_CARD': {
      if (action.slotIndex !== undefined && !isValidSlotIndex(action.slotIndex)) {
        return { ok: false, error: 'หมายเลขช่องวางการ์ดไม่ถูกต้อง' };
      }
      return canPlayCard(state, actorId, action.handInstanceId, action.slotIndex);
    }

    case 'ATTACK': {
      if (!isValidSlotIndex(action.attackerSlot)) {
        return { ok: false, error: 'หมายเลขช่องผู้โจมตีไม่ถูกต้อง' };
      }
      const attacker = actor.board[action.attackerSlot].card;
      if (!attacker || attacker.card.type !== 'attack') {
        return { ok: false, error: 'ช่องที่เลือกไม่มีการ์ดโจมตี' };
      }
      if (!attacker.canAttack) {
        return { ok: false, error: 'การ์ดใบนี้ยังไม่พร้อมโจมตี (เริ่มตีได้เทิร์นหน้า หรือโจมตีไปแล้ว)' };
      }
      if (attacker.frozenTurns > 0) {
        return { ok: false, error: 'การ์ดใบนี้ถูกแช่แข็งอยู่' };
      }

      const valid = getValidAttackTargets(state, actorId);
      if (action.target.kind === 'hero') {
        if (!valid.canAttackHero) {
          return { ok: false, error: 'ต้องทำลายการ์ดป้องกัน (GUARD) ของศัตรูก่อน' };
        }
        return { ok: true };
      }

      if (!isValidSlotIndex(action.target.slotIndex)) {
        return { ok: false, error: 'หมายเลขช่องเป้าหมายไม่ถูกต้อง' };
      }
      if (!valid.targetSlots.includes(action.target.slotIndex)) {
        return { ok: false, error: 'ไม่สามารถโจมตีเป้าหมายช่องนี้ได้' };
      }
      return { ok: true };
    }

    case 'USE_SKILL': {
      if (actor.heroSkillUsedThisTurn) {
        return { ok: false, error: 'ใช้สกิลฮีโร่ไปแล้วในเทิร์นนี้' };
      }
      if (actor.mana < actor.hero.activeManaCost) {
        return { ok: false, error: 'มานาไม่พอสำหรับสกิลฮีโร่' };
      }
      const targetType = actor.hero.activeTargetType;
      if (targetType === 'enemy_card_or_hero') {
        if (!action.target) {
          return { ok: false, error: 'ต้องระบุเป้าหมายของสกิล' };
        }
        if (action.target.kind === 'slot') {
          if (!isValidSlotIndex(action.target.slotIndex)) {
            return { ok: false, error: 'หมายเลขช่องเป้าหมายไม่ถูกต้อง' };
          }
          const card = opp.board[action.target.slotIndex].card;
          if (!card || card.isFaceDown) {
            return { ok: false, error: 'เป้าหมายช่องนี้ไม่ถูกต้อง' };
          }
        }
      } else if (targetType === 'enemy_attack_card_optional' && action.target?.kind === 'slot') {
        if (!isValidSlotIndex(action.target.slotIndex)) {
          return { ok: false, error: 'หมายเลขช่องเป้าหมายไม่ถูกต้อง' };
        }
        const card = opp.board[action.target.slotIndex].card;
        if (!card || card.card.type !== 'attack') {
          return { ok: false, error: 'ต้องเลือกการ์ดโจมตีของศัตรู' };
        }
      } else if (targetType === 'enemy_buff_card_optional' && action.target?.kind === 'slot') {
        if (!isValidSlotIndex(action.target.slotIndex)) {
          return { ok: false, error: 'หมายเลขช่องเป้าหมายไม่ถูกต้อง' };
        }
        const card = opp.board[action.target.slotIndex].card;
        if (!card || card.card.type !== 'buff') {
          return { ok: false, error: 'ต้องเลือกการ์ดบัฟของศัตรู' };
        }
      }
      return { ok: true };
    }

    case 'DISCARD_SLOT': {
      if (!isValidSlotIndex(action.slotIndex)) {
        return { ok: false, error: 'หมายเลขช่องไม่ถูกต้อง' };
      }
      if (!actor.board[action.slotIndex].card) {
        return { ok: false, error: 'ช่องนี้ไม่มีการ์ดให้ปลด' };
      }
      return { ok: true };
    }

    case 'END_TURN':
      return { ok: true };
  }
}

/**
 * Single authoritative action dispatcher used by both local play and PvP server.
 */
export function dispatchAction(
  state: GameState,
  actorId: PlayerId,
  action: GameAction
): EngineActionResult {
  const check = validateAction(state, actorId, action);
  if (!check.ok) {
    return { ok: false, state, events: [], error: check.error };
  }

  switch (action.type) {
    case 'PLAY_CARD':
      return playCard(state, actorId, action.handInstanceId, action.slotIndex);
    case 'ATTACK':
      return resolveAttack(state, actorId, action.attackerSlot, action.target);
    case 'USE_SKILL':
      return resolveHeroActiveSkill(state, actorId, action.target);
    case 'DISCARD_SLOT':
      return sacrificeBoardCard(state, actorId, action.slotIndex);
    case 'END_TURN':
      return endTurn(state);
  }
}
