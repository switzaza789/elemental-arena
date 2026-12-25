import type { Card, GameState, PlayerId, SlotIndex } from '../types/game';
import {
  getAdjacentSlots,
  getCardDisplayedHp,
  getCardEffectiveManaCost,
  getEffectiveAttack,
  getEffectiveDefense,
  getOpponentId,
  getValidAttackTargets,
  resolveAttack,
  resolveHeroActiveSkill,
  type CombatTarget,
  type EngineActionResult,
  type EngineEvent,
} from './combatResolver';
import { canPlayCard, endTurn, getEmptySlots, playCard, sacrificeBoardCard } from './gameEngine';

export type AiAction =
  | { type: 'hero_skill'; target?: CombatTarget }
  | { type: 'play_card'; handInstanceId: string; slotIndex?: SlotIndex }
  | { type: 'attack'; attackerSlot: SlotIndex; target: CombatTarget }
  | { type: 'sacrifice'; slotIndex: SlotIndex }
  | { type: 'end_turn' };

interface ScoredAction {
  action: AiAction;
  score: number;
}

function chooseBestSlotForCard(
  state: GameState,
  actorId: PlayerId,
  card: Card,
  emptySlots: SlotIndex[]
): SlotIndex {
  const board = state.players[actorId].board;
  let bestSlot = emptySlots[0];
  let bestScore = -9999;

  for (const slot of emptySlots) {
    let score = 0;
    const neighbors = getAdjacentSlots(slot);

    if (card.comboEffect?.kind === 'center_slot_multiplier') {
      score += slot === 2 ? 140 : -35;
    } else if (card.comboEffect?.kind === 'edge_slot_bonus') {
      score += slot === 0 || slot === 4 ? 95 : -10;
    } else if (card.comboEffect?.kind === 'adjacent_atk_buff') {
      for (const n of neighbors) {
        if (board[n].card?.card.type === 'attack') score += 70;
      }
      if (slot === 1 || slot === 3) score += 25;
    } else if (card.comboEffect?.kind === 'adjacent_def_buff') {
      for (const n of neighbors) {
        if (board[n].card?.card.type === 'defense') score += 65;
      }
      if (slot === 1 || slot === 2 || slot === 3) score += 12;
    } else if (card.type === 'attack') {
      for (const n of neighbors) {
        if (board[n].card?.card.comboEffect?.kind === 'adjacent_atk_buff') {
          score += 80;
        }
      }
      // Keep Slot III open for Centerline Spear unless no better slot exists
      if (slot === 2) score -= 12;
    } else if (card.type === 'defense') {
      for (const n of neighbors) {
        if (board[n].card?.card.comboEffect?.kind === 'adjacent_def_buff') {
          score += 65;
        }
      }
      if (slot === 2) score -= 14;
    } else if (card.type === 'trap') {
      if (slot === 0 || slot === 4) score += 20;
      if (slot === 2) score -= 20;
    }

    if (score > bestScore) {
      bestScore = score;
      bestSlot = slot;
    }
  }

  return bestSlot;
}

function scoreHeroSkillCandidates(state: GameState, actorId: PlayerId): ScoredAction[] {
  const self = state.players[actorId];
  const oppId = getOpponentId(actorId);
  const opp = state.players[oppId];
  const out: ScoredAction[] = [];

  if (self.heroSkillUsedThisTurn || self.mana < self.hero.activeManaCost) {
    return out;
  }

  const oppEffectiveHp = opp.hp + opp.shield;
  const effect = self.hero.activeEffect;

  switch (effect.kind) {
    case 'deal_damage_card_or_hero': {
      // 1. Immediate lethal on enemy hero
      if (oppEffectiveHp <= effect.damage) {
        out.push({ action: { type: 'hero_skill', target: { kind: 'hero' } }, score: 12000 });
        return out;
      }
      // 2. Clean kill on high-value enemy board card
      for (const slot of opp.board) {
        if (!slot.card || slot.card.isFaceDown) continue;
        const hp = getCardDisplayedHp(state, oppId, slot.slotIndex);
        if (hp <= effect.damage) {
          const val =
            slot.card.card.type === 'attack'
              ? 185 + getEffectiveAttack(state, oppId, slot.slotIndex) * 0.25
              : slot.card.card.type === 'buff'
                ? 210
                : 150;
          out.push({
            action: { type: 'hero_skill', target: { kind: 'slot', slotIndex: slot.slotIndex } },
            score: val,
          });
        }
      }
      // 3. Direct face damage when mana is plentiful or hand is light
      const faceScore = self.mana >= 5 || self.hand.length <= 2 ? 125 : 75;
      out.push({ action: { type: 'hero_skill', target: { kind: 'hero' } }, score: faceScore });
      break;
    }

    case 'draw_and_temp_atk_buff': {
      const readyAttackers = self.board.filter(
        (s) => s.card?.card.type === 'attack' && s.card.canAttack && s.card.frozenTurns === 0
      ).length;
      if (self.hand.length <= 5 || readyAttackers >= 1) {
        const val = 170 + readyAttackers * 65 + (self.hand.length <= 3 ? 60 : 0);
        out.push({ action: { type: 'hero_skill' }, score: val });
      }
      break;
    }

    case 'freeze_enemy_attack_and_heal': {
      let bestSlot: SlotIndex | null = null;
      let bestAtk = -1;
      for (const slot of opp.board) {
        if (slot.card && slot.card.card.type === 'attack' && slot.card.frozenTurns === 0) {
          const atk = getEffectiveAttack(state, oppId, slot.slotIndex);
          if (atk > bestAtk) {
            bestAtk = atk;
            bestSlot = slot.slotIndex;
          }
        }
      }
      const missingHp = self.maxHp - self.hp;
      if (bestSlot !== null) {
        const val = 140 + bestAtk * 0.22 + (missingHp >= 250 ? 45 : 0);
        out.push({
          action: { type: 'hero_skill', target: { kind: 'slot', slotIndex: bestSlot } },
          score: val,
        });
      } else if (missingHp >= 450) {
        out.push({ action: { type: 'hero_skill' }, score: 115 });
      }
      break;
    }

    case 'gain_hero_shield': {
      const oppThreat = opp.board.reduce(
        (sum, s) =>
          sum +
          (s.card?.card.type === 'attack' ? getEffectiveAttack(state, oppId, s.slotIndex) : 0),
        0
      );
      if (self.shield < 700 || self.hp < 2400 || oppThreat >= 700) {
        const val = 115 + (self.hp < 1800 ? 75 : 0) + (oppThreat >= 800 ? 45 : 0);
        out.push({ action: { type: 'hero_skill' }, score: val });
      }
      break;
    }

    case 'debuff_enemy_atk_and_destroy_buff': {
      const enemyBuff = opp.board.find((s) => s.card?.card.type === 'buff');
      const enemyAttackers = opp.board.filter((s) => s.card?.card.type === 'attack').length;
      if (enemyBuff) {
        out.push({
          action: { type: 'hero_skill', target: { kind: 'slot', slotIndex: enemyBuff.slotIndex } },
          score: 195 + enemyAttackers * 35,
        });
      } else if (enemyAttackers >= 2) {
        out.push({ action: { type: 'hero_skill' }, score: 135 + enemyAttackers * 25 });
      }
      break;
    }
  }

  return out;
}

function scoreAttackCandidates(state: GameState, actorId: PlayerId): ScoredAction[] {
  const self = state.players[actorId];
  const oppId = getOpponentId(actorId);
  const opp = state.players[oppId];
  const out: ScoredAction[] = [];

  const readyAttackers = self.board
    .filter(
      (s) => s.card && s.card.card.type === 'attack' && s.card.canAttack && s.card.frozenTurns === 0
    )
    .map((s) => ({
      slotIndex: s.slotIndex,
      atk: getEffectiveAttack(state, actorId, s.slotIndex),
      hp: s.card!.currentHp,
    }))
    .filter((a) => a.atk > 0);

  if (readyAttackers.length === 0) return out;

  const valid = getValidAttackTargets(state, actorId);
  const oppEffectiveHp = opp.hp + opp.shield;
  const totalReadyAtk = readyAttackers.reduce((sum, a) => sum + a.atk, 0);

  // Priority 1: Direct lethal on enemy hero right now!
  if (valid.canAttackHero && totalReadyAtk >= oppEffectiveHp) {
    const strongest = [...readyAttackers].sort((a, b) => b.atk - a.atk)[0];
    out.push({
      action: { type: 'attack', attackerSlot: strongest.slotIndex, target: { kind: 'hero' } },
      score: 11000,
    });
    return out;
  }

  // Priority 2: GUARD Rule active — score all (attacker x GUARD) pairs for minimal overkill
  if (!valid.canAttackHero && valid.targetSlots.length > 0) {
    for (const attacker of readyAttackers) {
      for (const targetSlot of valid.targetSlots) {
        const defHp = getEffectiveDefense(state, oppId, targetSlot);
        const kills = attacker.atk >= defHp;
        const score = kills
          ? 900 - Math.min(300, (attacker.atk - defHp) * 0.25)
          : 520 + attacker.atk * 0.2 - defHp * 0.05;
        out.push({
          action: {
            type: 'attack',
            attackerSlot: attacker.slotIndex,
            target: { kind: 'slot', slotIndex: targetSlot },
          },
          score,
        });
      }
    }
    return out;
  }

  // Priority 3: Open board — score face attacks vs high-value board trades
  for (const attacker of readyAttackers) {
    if (valid.canAttackHero) {
      // Slightly prefer attacking AFTER buffs/Aero skill have been played (score < play_card buff score)
      out.push({
        action: { type: 'attack', attackerSlot: attacker.slotIndex, target: { kind: 'hero' } },
        score: 85 + attacker.atk * 0.08,
      });
    }

    for (const targetSlot of valid.targetSlots) {
      const enemyCard = opp.board[targetSlot].card;
      if (!enemyCard || enemyCard.isFaceDown) continue;

      if (enemyCard.card.type === 'buff' && attacker.atk >= enemyCard.currentHp) {
        out.push({
          action: {
            type: 'attack',
            attackerSlot: attacker.slotIndex,
            target: { kind: 'slot', slotIndex: targetSlot },
          },
          score: 145 + (1000 - attacker.atk) * 0.05,
        });
      } else if (enemyCard.card.type === 'attack') {
        const enemyAtk = getEffectiveAttack(state, oppId, targetSlot);
        if (attacker.atk >= enemyCard.currentHp && attacker.hp > enemyAtk && enemyAtk >= 450) {
          out.push({
            action: {
              type: 'attack',
              attackerSlot: attacker.slotIndex,
              target: { kind: 'slot', slotIndex: targetSlot },
            },
            score: 130 + enemyAtk * 0.12,
          });
        }
      }
    }
  }

  return out;
}

function scorePlayCardCandidates(state: GameState, actorId: PlayerId): ScoredAction[] {
  const self = state.players[actorId];
  const oppId = getOpponentId(actorId);
  const opp = state.players[oppId];
  const emptySlots = getEmptySlots(state, actorId);
  const out: ScoredAction[] = [];

  const hasDefenseOnBoard = self.board.some((s) => s.card?.card.type === 'defense');
  const faceDownTraps = self.board.filter(
    (s) => s.card?.card.type === 'trap' && s.card.isFaceDown
  ).length;
  const totalOwnDef = self.board.reduce(
    (sum, s) =>
      sum +
      (s.card?.card.type === 'defense' ? getEffectiveDefense(state, actorId, s.slotIndex) : 0),
    0
  );
  const oppEffectiveHp = opp.hp + opp.shield;
  const holdsShadowAssassin = self.hand.some((c) => c.card.id === 'atk_shadow_assassin');
  const alreadyEnabledAssassin = self.cardsPlayedThisTurn.some((t) => t === 'trap' || t === 'buff');
  const holdsChainPayoff = self.hand.some(
    (c) =>
      c.card.comboEffect?.kind === 'chain_atk_boost' ||
      c.card.comboEffect?.kind === 'chain_draw_and_aura'
  );
  const lowHp = self.hp <= 1700;
  const enemyThreatAtk = opp.board.reduce(
    (sum, s) =>
      sum + (s.card?.card.type === 'attack' ? getEffectiveAttack(state, oppId, s.slotIndex) : 0),
    0
  );

  for (const inst of self.hand) {
    const card = inst.card;
    const cost = getCardEffectiveManaCost(state, actorId, card);
    if (cost > self.mana) continue;

    // Never suicide with Risk & Reward self-damage
    if (
      card.comboEffect &&
      (card.comboEffect.kind === 'blood_pact_draw' ||
        card.comboEffect.kind === 'self_damage_atk_boost' ||
        card.comboEffect.kind === 'self_damage_hero_shield')
    ) {
      if (self.hp <= card.comboEffect.selfDamage + 250) {
        continue;
      }
    }

    // Instant Spell: Armor Burst
    if (card.isInstant) {
      const check = canPlayCard(state, actorId, inst.instanceId);
      if (!check.ok) continue;

      if (totalOwnDef >= oppEffectiveHp) {
        out.push({ action: { type: 'play_card', handInstanceId: inst.instanceId }, score: 11500 });
      } else if (totalOwnDef >= 1300) {
        out.push({ action: { type: 'play_card', handInstanceId: inst.instanceId }, score: 290 });
      } else if (totalOwnDef >= 850 && self.hp > 1800) {
        out.push({ action: { type: 'play_card', handInstanceId: inst.instanceId }, score: 175 });
      }
      continue;
    }

    if (emptySlots.length === 0) continue;

    const chosenSlot = chooseBestSlotForCard(state, actorId, card, emptySlots);
    const check = canPlayCard(state, actorId, inst.instanceId, chosenSlot);
    if (!check.ok) continue;

    let score = 110 + cost * 12;

    // Chain priority: play Trap/Buff before Shadow Assassin
    if (
      holdsShadowAssassin &&
      !alreadyEnabledAssassin &&
      (card.type === 'trap' || card.type === 'buff')
    ) {
      score += 115;
    }

    // Play 0-mana Shadow Assassin immediately
    if (card.id === 'atk_shadow_assassin') {
      if (cost === 0) {
        score += 210;
      } else if (self.hand.some((c) => c.card.type === 'trap' || c.card.type === 'buff')) {
        score -= 65;
      }
    }

    // Cheap chain enabler before Gale Striker / Tactical Banner
    if (holdsChainPayoff && cost <= 2 && card.comboArchetype !== 'chain') {
      score += 45;
    }

    // Contest Slot III (CENTER x2)
    if (card.comboEffect?.kind === 'center_slot_multiplier') {
      score += chosenSlot === 2 ? 175 : -30;
    }

    // Edge slot sniper bonus
    if (card.comboEffect?.kind === 'edge_slot_bonus') {
      score += chosenSlot === 0 || chosenSlot === 4 ? 75 : -10;
    }

    // Defense priority under pressure
    if (card.type === 'defense') {
      if (lowHp || (enemyThreatAtk >= 650 && !hasDefenseOnBoard)) {
        score += 125;
      } else if (!hasDefenseOnBoard) {
        score += 55;
      }
    }

    // Trap synergies
    if (card.comboEffect?.kind === 'detonate_own_trap') {
      score += faceDownTraps > 0 ? 155 : -25;
    }
    if (card.comboEffect?.kind === 'trap_count_bonus_atk') {
      score += faceDownTraps > 0 ? faceDownTraps * 70 : -20;
    }
    if (card.type === 'trap') {
      if (faceDownTraps === 0) score += 70;
      else if (faceDownTraps >= 2) score -= 35;
    }

    // Buff placement
    if (card.type === 'buff') {
      if (card.comboEffect?.kind === 'blood_pact_draw' && self.hand.length <= 5) {
        score += 125;
      }
      if (card.comboEffect?.kind === 'adjacent_atk_buff') {
        const adjAttackers = getAdjacentSlots(chosenSlot).filter(
          (n) => self.board[n].card?.card.type === 'attack'
        ).length;
        score += adjAttackers > 0 ? 95 + adjAttackers * 40 : 25;
      }
      if (card.comboEffect?.kind === 'chain_draw_and_aura') {
        score += self.cardsPlayedThisTurn.length >= 1 ? 130 : -20;
      }
    }

    // Chain Gale Striker
    if (card.comboEffect?.kind === 'chain_atk_boost') {
      score += self.cardsPlayedThisTurn.length >= 2 ? 150 : -35;
    }

    // Risk & Reward Crimson Berserker
    if (card.comboEffect?.kind === 'self_damage_atk_boost') {
      score += self.hp >= 1500 ? 115 : 30;
    }

    out.push({
      action: { type: 'play_card', handInstanceId: inst.instanceId, slotIndex: chosenSlot },
      score,
    });
  }

  return out;
}

function scoreSacrificeCandidates(state: GameState, actorId: PlayerId): ScoredAction[] {
  const self = state.players[actorId];
  const out: ScoredAction[] = [];

  // Only consider freeing Slot III if we hold affordable Centerline Spear and Slot III has a weak card
  const hasCenterSpear = self.hand.some(
    (c) =>
      c.card.comboEffect?.kind === 'center_slot_multiplier' &&
      getCardEffectiveManaCost(state, actorId, c.card) <= self.mana
  );
  const centerCard = self.board[2].card;
  if (
    hasCenterSpear &&
    centerCard &&
    centerCard.card.id !== 'atk_center_spear' &&
    centerCard.card.type === 'attack' &&
    getEffectiveAttack(state, actorId, 2) <= 450
  ) {
    out.push({ action: { type: 'sacrifice', slotIndex: 2 }, score: 185 });
  }

  return out;
}

export function chooseNextAiAction(state: GameState, actorId: PlayerId = 'ai'): AiAction {
  if (state.phase !== 'playing' || state.activePlayer !== actorId) {
    return { type: 'end_turn' };
  }

  const candidates: ScoredAction[] = [
    ...scoreAttackCandidates(state, actorId),
    ...scorePlayCardCandidates(state, actorId),
    ...scoreHeroSkillCandidates(state, actorId),
    ...scoreSacrificeCandidates(state, actorId),
  ];

  if (candidates.length === 0) {
    return { type: 'end_turn' };
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates[0].action;
}

export function executeAiAction(
  state: GameState,
  action: AiAction,
  actorId: PlayerId = 'ai'
): EngineActionResult {
  switch (action.type) {
    case 'hero_skill':
      return resolveHeroActiveSkill(state, actorId, action.target);
    case 'play_card':
      return playCard(state, actorId, action.handInstanceId, action.slotIndex);
    case 'attack':
      return resolveAttack(state, actorId, action.attackerSlot, action.target);
    case 'sacrifice':
      return sacrificeBoardCard(state, actorId, action.slotIndex);
    case 'end_turn':
      return endTurn(state);
  }
}

export function runAiFullTurn(
  initialState: GameState,
  actorId: PlayerId = 'ai'
): {
  state: GameState;
  events: EngineEvent[];
} {
  let current = initialState;
  const allEvents: EngineEvent[] = [];
  let safetyCounter = 0;

  while (current.phase === 'playing' && current.activePlayer === actorId && safetyCounter < 30) {
    safetyCounter += 1;
    const action = chooseNextAiAction(current, actorId);
    const result = executeAiAction(current, action, actorId);
    if (!result.ok) {
      const ended = endTurn(current);
      current = ended.state;
      allEvents.push(...ended.events);
      break;
    }
    current = result.state;
    allEvents.push(...result.events);
    if (action.type === 'end_turn') break;
  }

  return { state: current, events: allEvents };
}
