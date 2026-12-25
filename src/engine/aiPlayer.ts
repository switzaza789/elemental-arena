import type { Card, GameState, SlotIndex } from '../types/game';
import {
  getAdjacentSlots,
  getCardDisplayedHp,
  getCardEffectiveManaCost,
  getEffectiveAttack,
  getEffectiveDefense,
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

function chooseBestSlotForCard(state: GameState, card: Card, emptySlots: SlotIndex[]): SlotIndex {
  const board = state.players.ai.board;
  let bestSlot = emptySlots[0];
  let bestScore = -9999;

  for (const slot of emptySlots) {
    let score = 0;
    const neighbors = getAdjacentSlots(slot);

    if (card.comboEffect?.kind === 'center_slot_multiplier') {
      score += slot === 2 ? 100 : -20;
    } else if (card.comboEffect?.kind === 'edge_slot_bonus') {
      score += slot === 0 || slot === 4 ? 80 : 0;
    } else if (card.comboEffect?.kind === 'adjacent_atk_buff') {
      for (const n of neighbors) {
        if (board[n].card?.card.type === 'attack') score += 50;
      }
      if (slot === 1 || slot === 3) score += 20;
    } else if (card.comboEffect?.kind === 'adjacent_def_buff') {
      for (const n of neighbors) {
        if (board[n].card?.card.type === 'defense') score += 50;
      }
      if (slot === 1 || slot === 2 || slot === 3) score += 10;
    } else if (card.type === 'attack') {
      for (const n of neighbors) {
        if (board[n].card?.card.comboEffect?.kind === 'adjacent_atk_buff') {
          score += 65;
        }
      }
      // Keep center slot open unless we don't hold Centerline Spear
      if (slot === 2) score -= 5;
    } else if (card.type === 'defense') {
      for (const n of neighbors) {
        if (board[n].card?.card.comboEffect?.kind === 'adjacent_def_buff') {
          score += 55;
        }
      }
      if (slot === 2) score -= 8;
    } else if (card.type === 'trap') {
      // Put traps on outer slots to leave center/inner slots for positional cards
      if (slot === 0 || slot === 4) score += 15;
      if (slot === 2) score -= 15;
    }

    if (score > bestScore) {
      bestScore = score;
      bestSlot = slot;
    }
  }

  return bestSlot;
}

function chooseHeroSkillAction(state: GameState): AiAction | null {
  const ai = state.players.ai;
  const player = state.players.player;

  if (ai.heroSkillUsedThisTurn || ai.mana < ai.hero.activeManaCost) {
    return null;
  }

  const effect = ai.hero.activeEffect;

  switch (effect.kind) {
    case 'draw_and_temp_atk_buff': {
      // Aero: great early in turn if hand has room or we have attack cards
      const hasAttackers = ai.board.some((s) => s.card?.card.type === 'attack' && s.card.canAttack);
      if (ai.hand.length <= 5 || hasAttackers) {
        return { type: 'hero_skill' };
      }
      return null;
    }

    case 'gain_hero_shield': {
      // Terra: build shield proactively
      if (ai.shield < 600 || ai.hp < 2400) {
        return { type: 'hero_skill' };
      }
      return null;
    }

    case 'freeze_enemy_attack_and_heal': {
      // Marina: find strongest unfrozen player Attack card
      let strongestSlot: SlotIndex | null = null;
      let strongestAtk = -1;
      for (const slot of player.board) {
        if (slot.card && slot.card.card.type === 'attack' && slot.card.frozenTurns === 0) {
          const atk = getEffectiveAttack(state, 'player', slot.slotIndex);
          if (atk > strongestAtk) {
            strongestAtk = atk;
            strongestSlot = slot.slotIndex;
          }
        }
      }
      if (strongestSlot !== null) {
        return { type: 'hero_skill', target: { kind: 'slot', slotIndex: strongestSlot } };
      }
      if (ai.hp <= ai.maxHp - 250) {
        return { type: 'hero_skill' };
      }
      return null;
    }

    case 'debuff_enemy_atk_and_destroy_buff': {
      // Umbra: destroy enemy Buff card if present, or debuff enemy Attackers
      const enemyBuff = player.board.find((s) => s.card?.card.type === 'buff');
      if (enemyBuff) {
        return { type: 'hero_skill', target: { kind: 'slot', slotIndex: enemyBuff.slotIndex } };
      }
      const enemyAttackers = player.board.filter((s) => s.card?.card.type === 'attack').length;
      if (enemyAttackers > 0) {
        return { type: 'hero_skill' };
      }
      return null;
    }

    case 'deal_damage_card_or_hero': {
      // Ignis: check hero lethal first
      if (player.hp + player.shield <= effect.damage) {
        return { type: 'hero_skill', target: { kind: 'hero' } };
      }
      // Next, look for an enemy card we can kill cleanly (<= 400 HP)
      let killSlot: SlotIndex | null = null;
      let killPriority = -1;
      for (const slot of player.board) {
        if (!slot.card || slot.card.isFaceDown) continue;
        const hp = getCardDisplayedHp(state, 'player', slot.slotIndex);
        if (hp <= effect.damage) {
          const priority =
            slot.card.card.type === 'attack'
              ? getEffectiveAttack(state, 'player', slot.slotIndex) + 200
              : slot.card.card.type === 'buff'
                ? 500
                : 350;
          if (priority > killPriority) {
            killPriority = priority;
            killSlot = slot.slotIndex;
          }
        }
      }
      if (killSlot !== null) {
        return { type: 'hero_skill', target: { kind: 'slot', slotIndex: killSlot } };
      }
      // Otherwise blast enemy hero directly if we have spare mana
      if (ai.mana >= 5 || ai.hand.length <= 2) {
        return { type: 'hero_skill', target: { kind: 'hero' } };
      }
      return null;
    }
  }
}

function choosePlayCardAction(state: GameState): AiAction | null {
  const ai = state.players.ai;
  const player = state.players.player;
  const emptySlots = getEmptySlots(state, 'ai');

  const hasDefenseOnBoard = ai.board.some((s) => s.card?.card.type === 'defense');
  const hasTrapOnBoard = ai.board.some((s) => s.card?.card.type === 'trap' && s.card.isFaceDown);
  const totalOwnDef = ai.board.reduce(
    (sum, s) =>
      sum + (s.card?.card.type === 'defense' ? getEffectiveDefense(state, 'ai', s.slotIndex) : 0),
    0
  );
  const holdsShadowAssassin = ai.hand.some((c) => c.card.id === 'atk_shadow_assassin');
  const alreadyEnabledAssassin = ai.cardsPlayedThisTurn.some((t) => t === 'trap' || t === 'buff');
  const lowHp = ai.hp <= 1700;
  const enemyThreatAtk = player.board.reduce(
    (sum, s) =>
      sum + (s.card?.card.type === 'attack' ? getEffectiveAttack(state, 'player', s.slotIndex) : 0),
    0
  );

  let bestAction: AiAction | null = null;
  let bestScore = -9999;

  for (const inst of ai.hand) {
    const card = inst.card;
    const cost = getCardEffectiveManaCost(state, 'ai', card);
    if (cost > ai.mana) continue;

    // Avoid lethal self-damage on Risk & Reward cards
    if (
      card.comboEffect &&
      (card.comboEffect.kind === 'blood_pact_draw' ||
        card.comboEffect.kind === 'self_damage_atk_boost' ||
        card.comboEffect.kind === 'self_damage_hero_shield')
    ) {
      if (ai.hp <= card.comboEffect.selfDamage + 250) {
        continue;
      }
    }

    // Instant Spell: Armor Burst
    if (card.isInstant) {
      const check = canPlayCard(state, 'ai', inst.instanceId);
      if (!check.ok) continue;

      let score = 0;
      if (totalOwnDef >= player.hp + player.shield) {
        score = 500; // Lethal finisher!
      } else if (totalOwnDef >= 1300) {
        score = 135;
      } else if (totalOwnDef >= 800 && ai.hp > 1800) {
        score = 75;
      } else {
        continue; // Save Armor Burst for bigger DEF payoff
      }

      if (score > bestScore) {
        bestScore = score;
        bestAction = { type: 'play_card', handInstanceId: inst.instanceId };
      }
      continue;
    }

    if (emptySlots.length === 0) continue;

    const chosenSlot = chooseBestSlotForCard(state, card, emptySlots);
    const check = canPlayCard(state, 'ai', inst.instanceId, chosenSlot);
    if (!check.ok) continue;

    let score = 40 + cost * 8;

    // Chain priority: play Trap or Buff first if holding Shadow Assassin
    if (
      holdsShadowAssassin &&
      !alreadyEnabledAssassin &&
      (card.type === 'trap' || card.type === 'buff')
    ) {
      score += 70;
    }

    // Play 0-mana Shadow Assassin immediately!
    if (card.id === 'atk_shadow_assassin' && cost === 0) {
      score += 120;
    } else if (
      card.id === 'atk_shadow_assassin' &&
      cost > 0 &&
      ai.hand.some((c) => c.card.type === 'trap' || c.card.type === 'buff')
    ) {
      score -= 40; // Wait to chain it for 0 mana
    }

    // Defense priority when low HP or facing enemy threat
    if (card.type === 'defense') {
      if (lowHp || (enemyThreatAtk >= 600 && !hasDefenseOnBoard)) {
        score += 85;
      } else if (!hasDefenseOnBoard) {
        score += 35;
      }
    }

    // Positional Centerline Spear on Slot 3
    if (card.comboEffect?.kind === 'center_slot_multiplier') {
      score += chosenSlot === 2 ? 95 : -10;
    }

    // Trap Synergy: Shadow Detonator when we have a face-down trap
    if (card.comboEffect?.kind === 'detonate_own_trap') {
      score += hasTrapOnBoard ? 90 : -15;
    }

    // Trap placement
    if (card.type === 'trap') {
      const trapCount = ai.board.filter((s) => s.card?.card.type === 'trap').length;
      if (trapCount === 0) score += 45;
      else if (trapCount >= 2) score -= 20;
    }

    // Buff placement
    if (card.type === 'buff') {
      if (card.comboEffect?.kind === 'blood_pact_draw' && ai.hand.length <= 4) {
        score += 65;
      }
      if (card.comboEffect?.kind === 'adjacent_atk_buff') {
        const hasAdjacentAttacker = getAdjacentSlots(chosenSlot).some(
          (n) => ai.board[n].card?.card.type === 'attack'
        );
        score += hasAdjacentAttacker ? 65 : 20;
      }
    }

    // Chain Gale Striker
    if (card.comboEffect?.kind === 'chain_atk_boost') {
      score += ai.cardsPlayedThisTurn.length >= 2 ? 85 : -15;
    }

    if (score > bestScore) {
      bestScore = score;
      bestAction = { type: 'play_card', handInstanceId: inst.instanceId, slotIndex: chosenSlot };
    }
  }

  return bestAction;
}

function chooseAttackAction(state: GameState): AiAction | null {
  const ai = state.players.ai;
  const player = state.players.player;

  const readyAttackers = ai.board.filter(
    (s) => s.card && s.card.card.type === 'attack' && s.card.canAttack && s.card.frozenTurns === 0
  );
  if (readyAttackers.length === 0) return null;

  const valid = getValidAttackTargets(state, 'ai');
  const totalReadyAtk = readyAttackers.reduce(
    (sum, s) => sum + getEffectiveAttack(state, 'ai', s.slotIndex),
    0
  );

  // Sort attackers from highest ATK to lowest (or smallest first when breaking small shields)
  const attackersWithAtk = readyAttackers
    .map((s) => ({
      slotIndex: s.slotIndex,
      atk: getEffectiveAttack(state, 'ai', s.slotIndex),
      hp: s.card!.currentHp,
    }))
    .filter((a) => a.atk > 0);

  if (attackersWithAtk.length === 0) return null;

  // Case 1: Guard Rule active — must attack enemy Defense cards
  if (!valid.canAttackHero && valid.targetSlots.length > 0) {
    // Try to find an exact/minimal-overkill lethal hit on a Defense card
    let bestPair: { attackerSlot: SlotIndex; targetSlot: SlotIndex; score: number } | null = null;
    for (const attacker of attackersWithAtk) {
      for (const targetSlot of valid.targetSlots) {
        const defHp = getEffectiveDefense(state, 'player', targetSlot);
        const kills = attacker.atk >= defHp;
        const score = kills ? 1000 - (attacker.atk - defHp) : attacker.atk - defHp * 0.2;
        if (!bestPair || score > bestPair.score) {
          bestPair = { attackerSlot: attacker.slotIndex, targetSlot, score };
        }
      }
    }
    if (bestPair) {
      return {
        type: 'attack',
        attackerSlot: bestPair.attackerSlot,
        target: { kind: 'slot', slotIndex: bestPair.targetSlot },
      };
    }
  }

  // Case 2: Direct Lethal on Player Hero!
  if (valid.canAttackHero && totalReadyAtk >= player.hp + player.shield) {
    return {
      type: 'attack',
      attackerSlot: attackersWithAtk[0].slotIndex,
      target: { kind: 'hero' },
    };
  }

  // Case 3: Consider clearing a dangerous Buff or favorable Attack trade
  const attacker = attackersWithAtk[0];
  for (const targetSlot of valid.targetSlots) {
    const enemyCard = player.board[targetSlot].card;
    if (!enemyCard) continue;

    // Always smash enemy Buff cards if we can destroy them cleanly
    if (enemyCard.card.type === 'buff' && attacker.atk >= enemyCard.currentHp) {
      return {
        type: 'attack',
        attackerSlot: attacker.slotIndex,
        target: { kind: 'slot', slotIndex: targetSlot },
      };
    }

    // Favorable trade into high-ATK enemy unit if our attacker survives
    if (enemyCard.card.type === 'attack') {
      const enemyAtk = getEffectiveAttack(state, 'player', targetSlot);
      if (attacker.atk >= enemyCard.currentHp && attacker.hp > enemyAtk && enemyAtk >= 500) {
        return {
          type: 'attack',
          attackerSlot: attacker.slotIndex,
          target: { kind: 'slot', slotIndex: targetSlot },
        };
      }
    }
  }

  // Default: Attack Enemy Hero directly
  if (valid.canAttackHero) {
    return {
      type: 'attack',
      attackerSlot: attacker.slotIndex,
      target: { kind: 'hero' },
    };
  }

  return null;
}

export function chooseNextAiAction(state: GameState): AiAction {
  if (state.phase !== 'playing' || state.activePlayer !== 'ai') {
    return { type: 'end_turn' };
  }

  // 1. Aero / Terra / Marina / Umbra / Ignis hero skill if impactful
  const skillAction = chooseHeroSkillAction(state);
  if (skillAction && state.players.ai.hero.id === 'aero') {
    // Aero wants to draw & buff BEFORE playing cards or attacking
    return skillAction;
  }

  // 2. Play cards from hand
  const playAction = choosePlayCardAction(state);
  if (playAction) {
    return playAction;
  }

  // 3. Use hero skill if still available and worthwhile
  if (skillAction) {
    return skillAction;
  }

  // 4. Attack with ready Attack cards
  const attackAction = chooseAttackAction(state);
  if (attackAction) {
    return attackAction;
  }

  // 5. End turn
  return { type: 'end_turn' };
}

export function executeAiAction(state: GameState, action: AiAction): EngineActionResult {
  switch (action.type) {
    case 'hero_skill':
      return resolveHeroActiveSkill(state, 'ai', action.target);
    case 'play_card':
      return playCard(state, 'ai', action.handInstanceId, action.slotIndex);
    case 'attack':
      return resolveAttack(state, 'ai', action.attackerSlot, action.target);
    case 'sacrifice':
      return sacrificeBoardCard(state, 'ai', action.slotIndex);
    case 'end_turn':
      return endTurn(state);
  }
}

export function runAiFullTurn(initialState: GameState): {
  state: GameState;
  events: EngineEvent[];
} {
  let current = initialState;
  const allEvents: EngineEvent[] = [];
  let safetyCounter = 0;

  while (current.phase === 'playing' && current.activePlayer === 'ai' && safetyCounter < 30) {
    safetyCounter += 1;
    const action = chooseNextAiAction(current);
    const result = executeAiAction(current, action);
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
