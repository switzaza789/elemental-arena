import {
  GAME_CONFIG,
  type BoardCard,
  type Card,
  type CardInstance,
  type CombatLogCategory,
  type CombatLogEntry,
  type EventBanner,
  type FiveSlotBoard,
  type GameState,
  type PlayerId,
  type PlayerState,
  type SlotIndex,
} from '../types/game';

export const MAX_HERO_SHIELD = 1200;
export const FATIGUE_STEP_DAMAGE = 200;
export const OVERKILL_RATIO = 0.5;
export const SUDDEN_DEATH_TURN = 25;
export const SUDDEN_DEATH_DAMAGE = 300;
export const TERRA_OVERFLOW_DAMAGE = 250;

export type ElementalVfxKind =
  | 'fire_meteor'
  | 'frost_prison'
  | 'water_heal'
  | 'earth_dome'
  | 'wind_cyclone'
  | 'shadow_wave'
  | 'shadow_chains'
  | 'armor_burst_beam'
  | 'blood_ritual'
  | 'trap_burst';

export type EngineEvent =
  | {
      kind: 'floating_number';
      target:
        { kind: 'hero'; owner: PlayerId } | { kind: 'slot'; owner: PlayerId; slotIndex: SlotIndex };
      value: number;
      tone: 'damage' | 'heal' | 'shield' | 'mana' | 'freeze';
      label?: string;
    }
  | {
      kind: 'attack_lunge';
      attackerOwner: PlayerId;
      attackerSlot: SlotIndex;
      target:
        { kind: 'hero'; owner: PlayerId } | { kind: 'slot'; owner: PlayerId; slotIndex: SlotIndex };
    }
  | {
      kind: 'elemental_vfx';
      vfx: ElementalVfxKind;
      caster: PlayerId;
      target?:
        { kind: 'hero'; owner: PlayerId } | { kind: 'slot'; owner: PlayerId; slotIndex: SlotIndex };
    }
  | {
      kind: 'screen_shake';
      intensity: 'medium' | 'heavy';
      damage: number;
    }
  | {
      kind: 'banner';
      banner: EventBanner;
    };

export interface EngineActionResult {
  state: GameState;
  events: EngineEvent[];
  ok: boolean;
  error?: string;
}

export type CombatTarget = { kind: 'hero' } | { kind: 'slot'; slotIndex: SlotIndex };

let logSeq = 1;

export function nextEngineId(prefix: string): string {
  logSeq += 1;
  return `${prefix}_${logSeq}`;
}

export function getOpponentId(playerId: PlayerId): PlayerId {
  return playerId === 'player' ? 'ai' : 'player';
}

export function cloneGameState(state: GameState): GameState {
  const clonePlayer = (p: PlayerState): PlayerState => ({
    ...p,
    deck: [...p.deck],
    hand: [...p.hand],
    discardPile: [...p.discardPile],
    cardsPlayedThisTurn: [...p.cardsPlayedThisTurn],
    board: p.board.map((slot) => ({
      slotIndex: slot.slotIndex,
      card: slot.card ? { ...slot.card } : null,
    })) as FiveSlotBoard,
  });

  return {
    ...state,
    players: {
      player: clonePlayer(state.players.player),
      ai: clonePlayer(state.players.ai),
    },
    combatLog: [...state.combatLog],
    lastEventBanner: state.lastEventBanner ? { ...state.lastEventBanner } : null,
  };
}

export function appendLog(
  state: GameState,
  actor: PlayerId,
  category: CombatLogCategory,
  message: string
): void {
  const entry: CombatLogEntry = {
    id: nextEngineId('log'),
    turn: state.turnNumber,
    actor,
    category,
    message,
  };
  state.combatLog = [entry, ...state.combatLog].slice(0, 80);
}

export function setBanner(
  state: GameState,
  events: EngineEvent[],
  type: EventBanner['type'],
  title: string,
  subtitle: string
): void {
  const banner: EventBanner = {
    id: nextEngineId('banner'),
    type,
    title,
    subtitle,
  };
  state.lastEventBanner = banner;
  events.push({ kind: 'banner', banner });
}

export function drawCardsMutable(
  state: GameState,
  playerId: PlayerId,
  count: number,
  events?: EngineEvent[]
): CardInstance[] {
  const player = state.players[playerId];
  const drawn: CardInstance[] = [];

  for (let i = 0; i < count; i += 1) {
    if (player.deck.length === 0) {
      player.fatigueCount += 1;
      const fatigueDmg = player.fatigueCount * FATIGUE_STEP_DAMAGE;
      applyDamageToHeroMutable(
        state,
        playerId,
        fatigueDmg,
        events ?? [],
        true,
        `-${fatigueDmg} หมดกอง!`
      );
      appendLog(
        state,
        playerId,
        'system',
        `หมดกองครั้งที่ ${player.fatigueCount}! ${player.hero.name} โดนดาเมจหมดกอง -${fatigueDmg} HP (ทะลุเกราะ)`
      );
      checkWinConditionMutable(state);
      if (state.phase === 'game_over') break;
      continue;
    }
    const nextCard = player.deck.shift()!;
    if (player.hand.length >= GAME_CONFIG.MAX_HAND_SIZE) {
      player.discardPile.push(nextCard);
      appendLog(
        state,
        playerId,
        'system',
        `มือเต็ม (${GAME_CONFIG.MAX_HAND_SIZE} ใบ) ทิ้งการ์ด "${nextCard.card.name}" ลงสุสาน`
      );
    } else {
      player.hand.push(nextCard);
      drawn.push(nextCard);
    }
  }

  return drawn;
}

export function addHeroShieldMutable(
  state: GameState,
  ownerId: PlayerId,
  amount: number,
  events: EngineEvent[]
): { added: number; overflow: number } {
  if (amount <= 0) return { added: 0, overflow: 0 };
  const player = state.players[ownerId];
  const before = player.shield;
  const next = Math.min(MAX_HERO_SHIELD, before + amount);
  const added = Math.max(0, next - before);
  const overflow = Math.max(0, before + amount - MAX_HERO_SHIELD);
  player.shield = next;

  if (added > 0) {
    events.push({
      kind: 'floating_number',
      target: { kind: 'hero', owner: ownerId },
      value: added,
      tone: 'shield',
      label: `+${added} Shield`,
    });
  }

  return { added, overflow };
}

export function getCardEffectiveManaCost(state: GameState, playerId: PlayerId, card: Card): number {
  const player = state.players[playerId];
  const effect = card.comboEffect;

  if (effect && effect.kind === 'cost_zero_after_types') {
    const matched = player.cardsPlayedThisTurn.some((playedType) =>
      effect.requiredTypes.includes(playedType)
    );
    if (matched) {
      return 0;
    }
  }

  return card.manaCost;
}

export function getAdjacentSlots(slotIndex: SlotIndex): SlotIndex[] {
  const neighbors: SlotIndex[] = [];
  if (slotIndex > 0) neighbors.push((slotIndex - 1) as SlotIndex);
  if (slotIndex < GAME_CONFIG.BOARD_SIZE - 1) neighbors.push((slotIndex + 1) as SlotIndex);
  return neighbors;
}

export function getAdjacentDefBonus(board: FiveSlotBoard, slotIndex: SlotIndex): number {
  let bonus = 0;
  for (const adj of getAdjacentSlots(slotIndex)) {
    const neighbor = board[adj].card;
    if (
      neighbor &&
      !neighbor.isFaceDown &&
      neighbor.card.comboEffect?.kind === 'adjacent_def_buff'
    ) {
      bonus += neighbor.card.comboEffect.amount;
    }
  }
  return bonus;
}

export function getEffectiveDefense(
  state: GameState,
  ownerId: PlayerId,
  slotIndex: SlotIndex
): number {
  const player = state.players[ownerId];
  const boardCard = player.board[slotIndex].card;
  if (!boardCard || boardCard.card.type !== 'defense') {
    return 0;
  }
  const adjacentBonus = getAdjacentDefBonus(player.board, slotIndex);
  return Math.max(0, boardCard.currentHp + adjacentBonus);
}

export function getEffectiveAttack(
  state: GameState,
  ownerId: PlayerId,
  slotIndex: SlotIndex
): number {
  const player = state.players[ownerId];
  const boardCard = player.board[slotIndex].card;
  if (!boardCard || boardCard.card.type !== 'attack') {
    return 0;
  }

  // 1. Base ATK + center-slot positional multiplier
  let atk = boardCard.card.atk;
  if (boardCard.card.comboEffect?.kind === 'center_slot_multiplier' && slotIndex === 2) {
    atk *= boardCard.card.comboEffect.multiplier;
  }

  // 2. Permanent on-play bonus ATK (e.g. Crimson Berserker, Gale Chain Striker)
  atk += boardCard.bonusAtk;

  // 3. Edge-slot positional bonus (Slot 1 or Slot 5 -> index 0 or 4)
  if (
    boardCard.card.comboEffect?.kind === 'edge_slot_bonus' &&
    (slotIndex === 0 || slotIndex === 4)
  ) {
    atk += boardCard.card.comboEffect.bonusAtk;
  }

  // 4. Trap synergy: count friendly face-down traps
  if (boardCard.card.comboEffect?.kind === 'trap_count_bonus_atk') {
    const trapCount = player.board.filter(
      (slot) => slot.card && slot.card.card.type === 'trap' && slot.card.isFaceDown
    ).length;
    atk += trapCount * boardCard.card.comboEffect.atkPerTrap;
  }

  // 5. Hero Passive (Ignis: +100 ATK to all friendly attack cards)
  if (player.hero.passiveEffect.kind === 'ally_attack_atk_bonus') {
    atk += player.hero.passiveEffect.amount;
  }

  // 6. Friendly Buff cards on board (adjacent + global auras)
  for (const adj of getAdjacentSlots(slotIndex)) {
    const neighbor = player.board[adj].card;
    if (
      neighbor &&
      !neighbor.isFaceDown &&
      neighbor.card.comboEffect?.kind === 'adjacent_atk_buff'
    ) {
      atk += neighbor.card.comboEffect.amount;
    }
  }

  for (const slot of player.board) {
    const auraCard = slot.card;
    if (!auraCard || auraCard.isFaceDown) continue;
    const eff = auraCard.card.comboEffect;
    if (eff?.kind === 'blood_pact_draw' || eff?.kind === 'chain_draw_and_aura') {
      atk += eff.allyAtkAura;
    }
  }

  // 7. Turn-scoped Hero buffs & debuffs (Aero +150, Umbra -200)
  atk += player.tempAtkBuffThisTurn;
  atk -= player.activeAtkDebuffThisTurn;

  return Math.max(0, atk);
}

export interface StatModifierSource {
  label: string;
  amount: number;
}

export interface CardStatBreakdown {
  baseAtk: number;
  totalAtk: number;
  atkSources: StatModifierSource[];
  baseDef: number;
  totalDef: number;
  defSources: StatModifierSource[];
}

export interface ActiveBuffLink {
  owner: PlayerId;
  fromSlot: SlotIndex;
  toSlot: SlotIndex;
  kind: 'atk' | 'def';
  amount: number;
  label: string;
}

/**
 * Computes an exact human-readable Thai breakdown of a board card's effective ATK/DEF
 * for tooltips and inspection modals.
 */
export function getCardStatBreakdown(
  state: GameState,
  ownerId: PlayerId,
  slotIndex: SlotIndex
): CardStatBreakdown {
  const player = state.players[ownerId];
  const boardCard = player.board[slotIndex].card;
  if (!boardCard) {
    return { baseAtk: 0, totalAtk: 0, atkSources: [], baseDef: 0, totalDef: 0, defSources: [] };
  }

  const atkSources: StatModifierSource[] = [];
  const defSources: StatModifierSource[] = [];

  if (boardCard.card.type === 'attack') {
    const baseAtk = boardCard.card.atk;
    if (boardCard.card.comboEffect?.kind === 'center_slot_multiplier' && slotIndex === 2) {
      atkSources.push({
        label: 'ช่องกลาง (×2)',
        amount: baseAtk * (boardCard.card.comboEffect.multiplier - 1),
      });
    }
    if (boardCard.bonusAtk !== 0) {
      atkSources.push({ label: 'คอมโบลงสนาม', amount: boardCard.bonusAtk });
    }
    if (
      boardCard.card.comboEffect?.kind === 'edge_slot_bonus' &&
      (slotIndex === 0 || slotIndex === 4)
    ) {
      atkSources.push({ label: 'โบนัสช่องริม', amount: boardCard.card.comboEffect.bonusAtk });
    }
    if (boardCard.card.comboEffect?.kind === 'trap_count_bonus_atk') {
      const trapCount = player.board.filter(
        (s) => s.card && s.card.card.type === 'trap' && s.card.isFaceDown
      ).length;
      if (trapCount > 0) {
        atkSources.push({
          label: `กับดักคว่ำหน้า (${trapCount} ใบ)`,
          amount: trapCount * boardCard.card.comboEffect.atkPerTrap,
        });
      }
    }
    if (player.hero.passiveEffect.kind === 'ally_attack_atk_bonus') {
      atkSources.push({
        label: `Passive ${player.hero.name}`,
        amount: player.hero.passiveEffect.amount,
      });
    }
    for (const adj of getAdjacentSlots(slotIndex)) {
      const neighbor = player.board[adj].card;
      if (neighbor && !neighbor.isFaceDown && neighbor.card.comboEffect?.kind === 'adjacent_atk_buff') {
        atkSources.push({ label: neighbor.card.name, amount: neighbor.card.comboEffect.amount });
      }
    }
    for (const slot of player.board) {
      const auraCard = slot.card;
      if (!auraCard || auraCard.isFaceDown) continue;
      const eff = auraCard.card.comboEffect;
      if (eff?.kind === 'blood_pact_draw' || eff?.kind === 'chain_draw_and_aura') {
        atkSources.push({ label: auraCard.card.name, amount: eff.allyAtkAura });
      }
    }
    if (player.tempAtkBuffThisTurn > 0) {
      atkSources.push({ label: 'บัฟเทิร์นนี้', amount: player.tempAtkBuffThisTurn });
    }
    if (player.activeAtkDebuffThisTurn > 0) {
      atkSources.push({ label: 'ดีบัฟลดพลัง', amount: -player.activeAtkDebuffThisTurn });
    }

    return {
      baseAtk,
      totalAtk: getEffectiveAttack(state, ownerId, slotIndex),
      atkSources,
      baseDef: 0,
      totalDef: 0,
      defSources,
    };
  }

  if (boardCard.card.type === 'defense') {
    const baseDef = boardCard.currentHp;
    for (const adj of getAdjacentSlots(slotIndex)) {
      const neighbor = player.board[adj].card;
      if (neighbor && !neighbor.isFaceDown && neighbor.card.comboEffect?.kind === 'adjacent_def_buff') {
        defSources.push({ label: neighbor.card.name, amount: neighbor.card.comboEffect.amount });
      }
    }
    return {
      baseAtk: 0,
      totalAtk: 0,
      atkSources,
      baseDef,
      totalDef: getEffectiveDefense(state, ownerId, slotIndex),
      defSources,
    };
  }

  return { baseAtk: 0, totalAtk: 0, atkSources, baseDef: 0, totalDef: 0, defSources };
}

/**
 * Lists all active positional and aura buff links currently active on a player's board.
 */
export function getActiveBuffLinks(state: GameState, ownerId: PlayerId): ActiveBuffLink[] {
  const board = state.players[ownerId].board;
  const links: ActiveBuffLink[] = [];

  for (const slot of board) {
    const src = slot.card;
    if (!src || src.isFaceDown || !src.card.comboEffect) continue;
    const eff = src.card.comboEffect;

    if (eff.kind === 'adjacent_atk_buff') {
      for (const adj of getAdjacentSlots(slot.slotIndex)) {
        const target = board[adj].card;
        if (target && !target.isFaceDown && target.card.type === 'attack') {
          links.push({
            owner: ownerId,
            fromSlot: slot.slotIndex,
            toSlot: adj,
            kind: 'atk',
            amount: eff.amount,
            label: `+${eff.amount} ATK`,
          });
        }
      }
    } else if (eff.kind === 'adjacent_def_buff') {
      for (const adj of getAdjacentSlots(slot.slotIndex)) {
        const target = board[adj].card;
        if (target && !target.isFaceDown && target.card.type === 'defense') {
          links.push({
            owner: ownerId,
            fromSlot: slot.slotIndex,
            toSlot: adj,
            kind: 'def',
            amount: eff.amount,
            label: `+${eff.amount} DEF`,
          });
        }
      }
    } else if (eff.kind === 'blood_pact_draw' || eff.kind === 'chain_draw_and_aura') {
      for (const targetSlot of board) {
        const target = targetSlot.card;
        if (
          target &&
          targetSlot.slotIndex !== slot.slotIndex &&
          !target.isFaceDown &&
          target.card.type === 'attack'
        ) {
          links.push({
            owner: ownerId,
            fromSlot: slot.slotIndex,
            toSlot: targetSlot.slotIndex,
            kind: 'atk',
            amount: eff.allyAtkAura,
            label: `+${eff.allyAtkAura} ATK`,
          });
        }
      }
    }
  }

  return links;
}

export function getCardDisplayedHp(
  state: GameState,
  ownerId: PlayerId,
  slotIndex: SlotIndex
): number {
  const boardCard = state.players[ownerId].board[slotIndex].card;
  if (!boardCard) return 0;
  if (boardCard.card.type === 'defense') {
    return getEffectiveDefense(state, ownerId, slotIndex);
  }
  return Math.max(0, boardCard.currentHp);
}

export function hasDefenseGuard(state: GameState, defenderId: PlayerId): boolean {
  return state.players[defenderId].board.some(
    (slot) => slot.card !== null && slot.card.card.type === 'defense'
  );
}

export function getValidAttackTargets(
  state: GameState,
  attackerOwner: PlayerId
): { canAttackHero: boolean; targetSlots: SlotIndex[] } {
  const defenderId = getOpponentId(attackerOwner);
  const defenderBoard = state.players[defenderId].board;

  const defenseSlots = defenderBoard
    .filter((slot) => slot.card !== null && slot.card.card.type === 'defense')
    .map((slot) => slot.slotIndex);

  // Priority 1 (Guard Rule): must destroy all Defense cards first
  if (defenseSlots.length > 0) {
    return {
      canAttackHero: false,
      targetSlots: defenseSlots,
    };
  }

  const hasEnemyAttackUnit = defenderBoard.some(
    (slot) => slot.card !== null && !slot.card.isFaceDown && slot.card.card.type === 'attack'
  );

  const nonTrapSlots = defenderBoard
    .filter((slot) => slot.card !== null && !slot.card.isFaceDown)
    .map((slot) => slot.slotIndex);

  // Priority 2 (Yu-Gi-Oh! Frontline Rule): cannot hit hero directly while enemy has Attack units on board
  return {
    canAttackHero: !hasEnemyAttackUnit,
    targetSlots: nonTrapSlots,
  };
}

export function applyDamageToHeroMutable(
  state: GameState,
  targetOwner: PlayerId,
  rawDamage: number,
  events: EngineEvent[],
  ignoreShield = false,
  customLabel?: string
): { shieldAbsorbed: number; hpDamage: number } {
  if (rawDamage <= 0) return { shieldAbsorbed: 0, hpDamage: 0 };

  const target = state.players[targetOwner];
  let shieldAbsorbed = 0;
  let remaining = rawDamage;

  if (!ignoreShield && target.shield > 0) {
    shieldAbsorbed = Math.min(target.shield, remaining);
    target.shield -= shieldAbsorbed;
    remaining -= shieldAbsorbed;
  }

  const hpDamage = Math.min(target.hp, remaining);
  target.hp = Math.max(0, target.hp - remaining);

  events.push({
    kind: 'floating_number',
    target: { kind: 'hero', owner: targetOwner },
    value: rawDamage,
    tone: 'damage',
    label:
      customLabel ??
      (shieldAbsorbed > 0 && hpDamage === 0 ? `เกราะรับ -${shieldAbsorbed}` : `-${rawDamage}`),
  });

  if (rawDamage >= 600) {
    events.push({
      kind: 'screen_shake',
      intensity: rawDamage >= 900 ? 'heavy' : 'medium',
      damage: rawDamage,
    });
  }

  return { shieldAbsorbed, hpDamage };
}

export function healHeroMutable(
  state: GameState,
  ownerId: PlayerId,
  amount: number,
  events: EngineEvent[]
): number {
  const player = state.players[ownerId];
  const actualHeal = Math.min(player.maxHp - player.hp, amount);
  player.hp += actualHeal;

  if (amount > 0) {
    events.push({
      kind: 'floating_number',
      target: { kind: 'hero', owner: ownerId },
      value: amount,
      tone: 'heal',
      label: `+${actualHeal > 0 ? actualHeal : amount} HP`,
    });
  }

  return actualHeal;
}

export function destroyBoardCardMutable(
  state: GameState,
  ownerId: PlayerId,
  slotIndex: SlotIndex
): BoardCard | null {
  const player = state.players[ownerId];
  const existing = player.board[slotIndex].card;
  if (!existing) return null;

  player.board[slotIndex].card = null;
  player.discardPile.push({
    instanceId: existing.instanceId,
    card: existing.card,
  });

  return existing;
}

export function cleanupDestroyedCardsMutable(state: GameState): void {
  const owners: PlayerId[] = ['player', 'ai'];
  let changed = true;

  while (changed) {
    changed = false;
    for (const ownerId of owners) {
      const player = state.players[ownerId];
      for (const slot of player.board) {
        const boardCard = slot.card;
        if (!boardCard || boardCard.isFaceDown) continue;

        const aliveHp =
          boardCard.card.type === 'defense'
            ? getEffectiveDefense(state, ownerId, slot.slotIndex)
            : boardCard.currentHp;

        if (aliveHp <= 0) {
          destroyBoardCardMutable(state, ownerId, slot.slotIndex);
          appendLog(
            state,
            ownerId,
            'combat',
            `การ์ด "${boardCard.card.name}" (ช่อง ${slot.slotIndex + 1}) ถูกทำลาย!`
          );
          changed = true;
        }
      }
    }
  }
}

export function damageBoardCardMutable(
  state: GameState,
  ownerId: PlayerId,
  slotIndex: SlotIndex,
  damage: number,
  events: EngineEvent[]
): boolean {
  const boardCard = state.players[ownerId].board[slotIndex].card;
  if (!boardCard || damage <= 0) return false;

  boardCard.currentHp -= damage;
  events.push({
    kind: 'floating_number',
    target: { kind: 'slot', owner: ownerId, slotIndex },
    value: damage,
    tone: 'damage',
    label: `-${damage}`,
  });

  if (damage >= 600) {
    events.push({
      kind: 'screen_shake',
      intensity: damage >= 900 ? 'heavy' : 'medium',
      damage,
    });
  }

  const remaining =
    boardCard.card.type === 'defense'
      ? getEffectiveDefense(state, ownerId, slotIndex)
      : boardCard.currentHp;

  if (remaining <= 0) {
    destroyBoardCardMutable(state, ownerId, slotIndex);
    appendLog(
      state,
      ownerId,
      'combat',
      `การ์ด "${boardCard.card.name}" (ช่อง ${slotIndex + 1}) ถูกทำลาย!`
    );
    cleanupDestroyedCardsMutable(state);
    return true;
  }

  return false;
}

export function checkWinConditionMutable(state: GameState): void {
  if (state.phase === 'game_over') return;

  const playerDead = state.players.player.hp <= 0;
  const aiDead = state.players.ai.hp <= 0;

  if (playerDead && aiDead) {
    // Active player loses on simultaneous lethal (e.g., reckless self-damage/reflect)
    state.winner = getOpponentId(state.activePlayer);
    state.phase = 'game_over';
    appendLog(
      state,
      state.winner,
      'system',
      `จบเกม! ${state.players[state.winner].hero.name} เป็นฝ่ายชนะ`
    );
  } else if (aiDead) {
    state.winner = 'player';
    state.phase = 'game_over';
    appendLog(
      state,
      'player',
      'system',
      `ชัยชนะ! ${state.players.player.hero.name} เอาชนะคู่ต่อสู้ได้สำเร็จ`
    );
  } else if (playerDead) {
    state.winner = 'ai';
    state.phase = 'game_over';
    appendLog(state, 'ai', 'system', `พ่ายแพ้! ${state.players.ai.hero.name} เอาชนะคุณในศึกนี้`);
  }
}

function triggerFirstTrapOnAttackMutable(
  state: GameState,
  attackerOwner: PlayerId,
  attackerSlot: SlotIndex,
  attackerAtk: number,
  events: EngineEvent[]
): { attackerDestroyed: boolean } {
  const defenderId = getOpponentId(attackerOwner);
  const defender = state.players[defenderId];

  const trapSlot = defender.board.find(
    (slot) => slot.card !== null && slot.card.card.type === 'trap' && slot.card.isFaceDown
  );

  if (!trapSlot || !trapSlot.card) {
    return { attackerDestroyed: false };
  }

  const trapCard = trapSlot.card;
  destroyBoardCardMutable(state, defenderId, trapSlot.slotIndex);

  let attackerDestroyed = false;
  const eff = trapCard.card.comboEffect;

  setBanner(state, events, 'trap', `กับดักทำงาน! ${trapCard.card.name}`, trapCard.card.description);

  if (eff?.kind === 'trap_damage_and_draw') {
    applyDamageToHeroMutable(state, attackerOwner, eff.damage, events);
    drawCardsMutable(state, defenderId, eff.drawCards, events);
    appendLog(
      state,
      defenderId,
      'trap',
      `กับดัก "${trapCard.card.name}" ทำงาน! ยิง ${eff.damage} DMG ใส่ฮีโร่ศัตรู และจั่ว ${eff.drawCards} ใบ`
    );
  } else if (eff?.kind === 'trap_reflect_damage') {
    const reflected = Math.floor(attackerAtk * eff.reflectPercent);
    applyDamageToHeroMutable(state, attackerOwner, reflected, events);
    attackerDestroyed = damageBoardCardMutable(
      state,
      attackerOwner,
      attackerSlot,
      reflected,
      events
    );
    appendLog(
      state,
      defenderId,
      'trap',
      `กับดัก "${trapCard.card.name}" ทำงาน! สะท้อน ${reflected} DMG กลับใส่ทั้งผู้โจมตีและฮีโร่`
    );
  } else if (eff?.kind === 'trap_freeze_attacker') {
    attackerDestroyed = damageBoardCardMutable(
      state,
      attackerOwner,
      attackerSlot,
      eff.damage,
      events
    );
    const attackerCard = state.players[attackerOwner].board[attackerSlot].card;
    if (attackerCard && !attackerDestroyed) {
      // Frozen during attacker's own turn: set to 2 so it persists across their next turn
      attackerCard.frozenTurns = Math.max(attackerCard.frozenTurns, eff.freezeTurns + 1);
      attackerCard.canAttack = false;
      events.push({
        kind: 'floating_number',
        target: { kind: 'slot', owner: attackerOwner, slotIndex: attackerSlot },
        value: eff.freezeTurns,
        tone: 'freeze',
        label: 'แช่แข็ง!',
      });
    }
    appendLog(
      state,
      defenderId,
      'trap',
      `กับดัก "${trapCard.card.name}" ทำงาน! ยิง ${eff.damage} DMG และแช่แข็งผู้โจมตี ${eff.freezeTurns} เทิร์น`
    );
  }

  // Umbra Passive: whenever our trap triggers, deal 150 DMG to enemy hero
  if (defender.hero.passiveEffect.kind === 'trap_trigger_hero_damage') {
    const bonusDmg = defender.hero.passiveEffect.amount;
    applyDamageToHeroMutable(state, attackerOwner, bonusDmg, events);
    appendLog(
      state,
      defenderId,
      'skill',
      `Passive ${defender.hero.name} (${defender.hero.passiveName}): ยิงเสริม ${bonusDmg} DMG ใส่ฮีโร่ศัตรู!`
    );
  }

  return { attackerDestroyed };
}

export function resolveAttack(
  prevState: GameState,
  attackerOwner: PlayerId,
  attackerSlot: SlotIndex,
  target: CombatTarget
): EngineActionResult {
  if (prevState.phase !== 'playing') {
    return { state: prevState, events: [], ok: false, error: 'เกมจบลงแล้ว' };
  }
  if (prevState.activePlayer !== attackerOwner) {
    return { state: prevState, events: [], ok: false, error: 'ยังไม่ถึงเทิร์นของคุณ' };
  }

  const attackerCard = prevState.players[attackerOwner].board[attackerSlot].card;
  if (!attackerCard || attackerCard.card.type !== 'attack') {
    return { state: prevState, events: [], ok: false, error: 'ช่องนี้ไม่ใช่การ์ดโจมตี' };
  }
  if (attackerCard.frozenTurns > 0) {
    return { state: prevState, events: [], ok: false, error: 'การ์ดใบนี้ถูกแช่แข็งอยู่ ไม่สามารถโจมตีได้' };
  }
  if (!attackerCard.canAttack) {
    return { state: prevState, events: [], ok: false, error: 'การ์ดใบนี้ยังไม่พร้อมโจมตี (เริ่มตีได้เทิร์นหน้า หรือโจมตีไปแล้ว)' };
  }

  const validTargets = getValidAttackTargets(prevState, attackerOwner);
  if (target.kind === 'hero' && !validTargets.canAttackHero) {
    return {
      state: prevState,
      events: [],
      ok: false,
      error: 'ต้องกำจัดการ์ดโจมตี/ป้องกันบนสนามศัตรูก่อน จึงจะโจมตีฮีโร่ได้',
    };
  }
  if (target.kind === 'slot' && !validTargets.targetSlots.includes(target.slotIndex)) {
    return {
      state: prevState,
      events: [],
      ok: false,
      error: 'เป้าหมายนี้ไม่สามารถโจมตีได้ในขณะนี้ (ติดกฎ Guard Rule หรือไม่มีการ์ด)',
    };
  }

  const state = cloneGameState(prevState);
  const events: EngineEvent[] = [];
  const defenderId = getOpponentId(attackerOwner);

  const attackerAtk = getEffectiveAttack(state, attackerOwner, attackerSlot);
  const activeAttacker = state.players[attackerOwner].board[attackerSlot].card!;
  activeAttacker.canAttack = false;

  events.push({
    kind: 'attack_lunge',
    attackerOwner,
    attackerSlot,
    target:
      target.kind === 'hero'
        ? { kind: 'hero', owner: defenderId }
        : { kind: 'slot', owner: defenderId, slotIndex: target.slotIndex },
  });

  // Step 1: Trigger defender's face-down trap (if any)
  const trapResult = triggerFirstTrapOnAttackMutable(
    state,
    attackerOwner,
    attackerSlot,
    attackerAtk,
    events
  );

  checkWinConditionMutable(state);
  if (state.phase === 'game_over' || trapResult.attackerDestroyed) {
    return { state, events, ok: true };
  }

  // Step 2: Resolve main strike
  if (target.kind === 'hero') {
    const { shieldAbsorbed, hpDamage } = applyDamageToHeroMutable(
      state,
      defenderId,
      attackerAtk,
      events
    );
    appendLog(
      state,
      attackerOwner,
      'combat',
      `"${activeAttacker.card.name}" โจมตีฮีโร่ ${state.players[defenderId].hero.name} ทำดาเมจ ${attackerAtk}` +
        (shieldAbsorbed > 0 ? ` (เกราะรับ ${shieldAbsorbed}, เข้า HP ${hpDamage})` : '')
    );
  } else {
    const defenderCard = state.players[defenderId].board[target.slotIndex].card;
    if (defenderCard) {
      const targetType = defenderCard.card.type;
      const targetHpBefore = defenderCard.currentHp;
      const counterAtk =
        targetType === 'attack' ? getEffectiveAttack(state, defenderId, target.slotIndex) : 0;

      appendLog(
        state,
        attackerOwner,
        'combat',
        `"${activeAttacker.card.name}" (${attackerAtk} ATK) ปะทะ "${defenderCard.card.name}" (ช่อง ${target.slotIndex + 1})`
      );

      const destroyed = damageBoardCardMutable(
        state,
        defenderId,
        target.slotIndex,
        attackerAtk,
        events
      );

      // Overkill 50% pierces to enemy hero when destroying non-Defense cards (Guard blocks 100%)
      if (destroyed && targetType !== 'defense' && attackerAtk > targetHpBefore) {
        const excess = attackerAtk - targetHpBefore;
        const overkillDmg = Math.floor(excess * OVERKILL_RATIO);
        if (overkillDmg > 0) {
          const { shieldAbsorbed, hpDamage } = applyDamageToHeroMutable(
            state,
            defenderId,
            overkillDmg,
            events,
            false,
            `-${overkillDmg} ทะลุ!`
          );
          appendLog(
            state,
            attackerOwner,
            'combat',
            `Overkill ทะลุ! ดาเมจส่วนเกิน ${overkillDmg} พุ่งเข้าฮีโร่ ${state.players[defenderId].hero.name}` +
              (shieldAbsorbed > 0 ? ` (เกราะรับ ${shieldAbsorbed}, เข้า HP ${hpDamage})` : '')
          );
        }
      }

      // Mutual counter-damage if attacking an enemy Attack card
      if (counterAtk > 0) {
        damageBoardCardMutable(state, attackerOwner, attackerSlot, counterAtk, events);
      }
    }
  }

  cleanupDestroyedCardsMutable(state);
  checkWinConditionMutable(state);

  return { state, events, ok: true };
}

export function resolveArmorBurstMutable(
  state: GameState,
  playerId: PlayerId,
  damageMultiplier: number,
  events: EngineEvent[]
): number {
  const player = state.players[playerId];
  const defenderId = getOpponentId(playerId);

  const defenseEntries: Array<{ slotIndex: SlotIndex; defValue: number; name: string }> = [];
  for (const slot of player.board) {
    if (slot.card && slot.card.card.type === 'defense') {
      defenseEntries.push({
        slotIndex: slot.slotIndex,
        defValue: getEffectiveDefense(state, playerId, slot.slotIndex),
        name: slot.card.card.name,
      });
    }
  }

  const totalDamage = Math.floor(
    defenseEntries.reduce((sum, item) => sum + item.defValue, 0) * damageMultiplier
  );

  for (const entry of defenseEntries) {
    destroyBoardCardMutable(state, playerId, entry.slotIndex);
  }

  if (totalDamage > 0) {
    applyDamageToHeroMutable(state, defenderId, totalDamage, events);
    events.push({
      kind: 'elemental_vfx',
      vfx: 'armor_burst_beam',
      caster: playerId,
      target: { kind: 'hero', owner: defenderId },
    });
    setBanner(
      state,
      events,
      'combo',
      'คอมโบระเบิดเกราะ!',
      `ทำลายการ์ดป้องกัน ${defenseEntries.length} ใบ ยิงตรง ${totalDamage.toLocaleString()} DMG ใส่ฮีโร่ศัตรู!`
    );
    appendLog(
      state,
      playerId,
      'combo',
      `คอมโบ "ระเบิดเกราะ" ทำลายการ์ดป้องกัน ${defenseEntries.length} ใบ ยิงตรง ${totalDamage} DMG ใส่ฮีโร่ศัตรู!`
    );
  } else {
    appendLog(state, playerId, 'combo', 'ระเบิดเกราะทำงาน แต่ไม่มีการ์ดป้องกันบนสนาม (0 DMG)');
  }

  return totalDamage;
}

export function resolveHeroActiveSkill(
  prevState: GameState,
  playerId: PlayerId,
  target?: CombatTarget
): EngineActionResult {
  if (prevState.phase !== 'playing') {
    return { state: prevState, events: [], ok: false, error: 'เกมจบลงแล้ว' };
  }
  if (prevState.activePlayer !== playerId) {
    return { state: prevState, events: [], ok: false, error: 'ยังไม่ถึงเทิร์นของคุณ' };
  }

  const actor = prevState.players[playerId];
  if (actor.heroSkillUsedThisTurn) {
    return { state: prevState, events: [], ok: false, error: 'ใช้สกิลฮีโร่ไปแล้วในเทิร์นนี้' };
  }
  if (actor.mana < actor.hero.activeManaCost) {
    return {
      state: prevState,
      events: [],
      ok: false,
      error: `มานาไม่พอ (ต้องการ ${actor.hero.activeManaCost} Mana)`,
    };
  }

  const defenderId = getOpponentId(playerId);
  const effect = actor.hero.activeEffect;

  // Validate required targets
  if (effect.kind === 'deal_damage_card_or_hero') {
    if (!target) {
      return {
        state: prevState,
        events: [],
        ok: false,
        error: 'กรุณาเลือกเป้าหมาย (การ์ดศัตรูหรือฮีโร่ศัตรู) สำหรับสกิล Ignis',
      };
    }
    if (target.kind === 'slot') {
      const card = prevState.players[defenderId].board[target.slotIndex].card;
      if (!card || card.isFaceDown) {
        return {
          state: prevState,
          events: [],
          ok: false,
          error: 'เป้าหมายช่องนี้ไม่มีการ์ดหงายหน้าให้โจมตี',
        };
      }
    }
  }

  const state = cloneGameState(prevState);
  const events: EngineEvent[] = [];
  const activePlayer = state.players[playerId];
  const enemyPlayer = state.players[defenderId];

  activePlayer.mana -= activePlayer.hero.activeManaCost;
  activePlayer.heroSkillUsedThisTurn = true;

  setBanner(
    state,
    events,
    'skill',
    `สกิลฮีโร่: ${activePlayer.hero.activeName}`,
    `${activePlayer.hero.name} — ${activePlayer.hero.activeDescription}`
  );

  switch (effect.kind) {
    case 'deal_damage_card_or_hero': {
      if (target?.kind === 'slot') {
        const targetCard = enemyPlayer.board[target.slotIndex].card;
        if (targetCard) {
          events.push({
            kind: 'elemental_vfx',
            vfx: 'fire_meteor',
            caster: playerId,
            target: { kind: 'slot', owner: defenderId, slotIndex: target.slotIndex },
          });
          damageBoardCardMutable(state, defenderId, target.slotIndex, effect.damage, events);
          appendLog(
            state,
            playerId,
            'skill',
            `${activePlayer.hero.name} ใช้ "${activePlayer.hero.activeName}" ยิง ${effect.damage} DMG ใส่ "${targetCard.card.name}"`
          );
        }
      } else {
        events.push({
          kind: 'elemental_vfx',
          vfx: 'fire_meteor',
          caster: playerId,
          target: { kind: 'hero', owner: defenderId },
        });
        applyDamageToHeroMutable(state, defenderId, effect.damage, events);
        appendLog(
          state,
          playerId,
          'skill',
          `${activePlayer.hero.name} ใช้ "${activePlayer.hero.activeName}" ยิง ${effect.damage} DMG ใส่ฮีโร่ ${enemyPlayer.hero.name}`
        );
      }
      break;
    }

    case 'freeze_enemy_attack_and_heal': {
      const healed = healHeroMutable(state, playerId, effect.healAmount, events);
      events.push({
        kind: 'elemental_vfx',
        vfx: 'water_heal',
        caster: playerId,
        target: { kind: 'hero', owner: playerId },
      });
      let frozenName: string | null = null;

      let chosenSlot: SlotIndex | null = null;
      if (target?.kind === 'slot') {
        const candidate = enemyPlayer.board[target.slotIndex].card;
        if (candidate && candidate.card.type === 'attack') {
          chosenSlot = target.slotIndex;
        }
      }
      if (chosenSlot === null) {
        // Auto-select strongest unfrozen enemy Attack card if available
        let bestAtk = -1;
        for (const slot of enemyPlayer.board) {
          if (slot.card && slot.card.card.type === 'attack' && slot.card.frozenTurns === 0) {
            const atk = getEffectiveAttack(state, defenderId, slot.slotIndex);
            if (atk > bestAtk) {
              bestAtk = atk;
              chosenSlot = slot.slotIndex;
            }
          }
        }
      }

      if (chosenSlot !== null) {
        const frozenCard = enemyPlayer.board[chosenSlot].card;
        if (frozenCard) {
          frozenCard.frozenTurns = Math.max(frozenCard.frozenTurns, effect.freezeTurns);
          frozenCard.canAttack = false;
          frozenName = frozenCard.card.name;
          events.push({
            kind: 'elemental_vfx',
            vfx: 'frost_prison',
            caster: playerId,
            target: { kind: 'slot', owner: defenderId, slotIndex: chosenSlot },
          });
          events.push({
            kind: 'floating_number',
            target: { kind: 'slot', owner: defenderId, slotIndex: chosenSlot },
            value: effect.freezeTurns,
            tone: 'freeze',
            label: 'แช่แข็ง!',
          });
        }
      }

      appendLog(
        state,
        playerId,
        'skill',
        `${activePlayer.hero.name} ใช้ "${activePlayer.hero.activeName}" ฮีล +${healed} HP` +
          (frozenName ? ` และแช่แข็ง "${frozenName}" 1 เทิร์น` : '')
      );
      break;
    }

    case 'gain_hero_shield': {
      const { added, overflow } = addHeroShieldMutable(
        state,
        playerId,
        effect.shieldAmount,
        events
      );
      events.push({
        kind: 'elemental_vfx',
        vfx: 'earth_dome',
        caster: playerId,
        target: { kind: 'hero', owner: playerId },
      });
      if (overflow > 0) {
        events.push({
          kind: 'elemental_vfx',
          vfx: 'armor_burst_beam',
          caster: playerId,
          target: { kind: 'hero', owner: defenderId },
        });
        applyDamageToHeroMutable(state, defenderId, TERRA_OVERFLOW_DAMAGE, events);
        appendLog(
          state,
          playerId,
          'skill',
          `${activePlayer.hero.name} ใช้ "${activePlayer.hero.activeName}"` +
            (added > 0 ? ` เพิ่มเกราะ +${added} (เต็มเพดาน ${MAX_HERO_SHIELD})` : ` เกราะเต็ม ${MAX_HERO_SHIELD} อยู่แล้ว`) +
            ` แปลงพลังส่วนเกินยิง ${TERRA_OVERFLOW_DAMAGE} DMG ใส่ฮีโร่ ${enemyPlayer.hero.name}!`
        );
      } else {
        appendLog(
          state,
          playerId,
          'skill',
          `${activePlayer.hero.name} ใช้ "${activePlayer.hero.activeName}" เพิ่มเกราะ +${added} Shield (${activePlayer.shield}/${MAX_HERO_SHIELD})`
        );
      }
      break;
    }

    case 'draw_and_temp_atk_buff': {
      const drawn = drawCardsMutable(state, playerId, effect.drawCards, events);
      activePlayer.tempAtkBuffThisTurn += effect.atkBonus;
      events.push({
        kind: 'elemental_vfx',
        vfx: 'wind_cyclone',
        caster: playerId,
        target: { kind: 'hero', owner: playerId },
      });
      appendLog(
        state,
        playerId,
        'skill',
        `${activePlayer.hero.name} ใช้ "${activePlayer.hero.activeName}" จั่ว ${drawn.length} ใบ และการ์ดโจมตีทั้งหมด +${effect.atkBonus} ATK เทิร์นนี้`
      );
      break;
    }

    case 'debuff_enemy_atk_and_destroy_buff': {
      enemyPlayer.pendingAtkDebuffNextTurn += effect.atkReduction;
      events.push({
        kind: 'elemental_vfx',
        vfx: 'shadow_wave',
        caster: playerId,
        target: { kind: 'hero', owner: defenderId },
      });
      let destroyedBuffName: string | null = null;

      let buffSlot: SlotIndex | null = null;
      if (target?.kind === 'slot') {
        const candidate = enemyPlayer.board[target.slotIndex].card;
        if (candidate && candidate.card.type === 'buff') {
          buffSlot = target.slotIndex;
        }
      }
      if (buffSlot === null) {
        const found = enemyPlayer.board.find(
          (slot) => slot.card !== null && slot.card.card.type === 'buff'
        );
        if (found) buffSlot = found.slotIndex;
      }

      if (buffSlot !== null) {
        events.push({
          kind: 'elemental_vfx',
          vfx: 'shadow_chains',
          caster: playerId,
          target: { kind: 'slot', owner: defenderId, slotIndex: buffSlot },
        });
        const destroyed = destroyBoardCardMutable(state, defenderId, buffSlot);
        if (destroyed) destroyedBuffName = destroyed.card.name;
      }

      appendLog(
        state,
        playerId,
        'skill',
        `${activePlayer.hero.name} ใช้ "${activePlayer.hero.activeName}" ลด ATK ศัตรู -${effect.atkReduction} เทิร์นหน้า` +
          (destroyedBuffName ? ` และทำลายการ์ดบัฟ "${destroyedBuffName}"` : '')
      );
      break;
    }
  }

  cleanupDestroyedCardsMutable(state);
  checkWinConditionMutable(state);

  return { state, events, ok: true };
}
