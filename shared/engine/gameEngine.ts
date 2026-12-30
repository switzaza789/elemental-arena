import { CARDS } from '../data/cards';
import { getHeroById } from '../data/heroes';
import { validateDeck } from './deckValidator';
import {
  GAME_CONFIG,
  type BoardCard,
  type CardInstance,
  type FiveSlotBoard,
  type GameState,
  type HeroId,
  type PlayerId,
  type PlayerState,
  type SlotIndex,
} from '../types/game';
import {
  addHeroShieldMutable,
  appendLog,
  applyDamageToHeroMutable,
  checkWinConditionMutable,
  cleanupDestroyedCardsMutable,
  cloneGameState,
  destroyBoardCardMutable,
  drawCardsMutable,
  getCardEffectiveManaCost,
  getOpponentId,
  healHeroMutable,
  nextEngineId,
  resolveArmorBurstMutable,
  setBanner,
  SUDDEN_DEATH_DAMAGE,
  SUDDEN_DEATH_TURN,
  type EngineActionResult,
  type EngineEvent,
} from './combatResolver';

function createEmptyBoard(): FiveSlotBoard {
  return [
    { slotIndex: 0, card: null },
    { slotIndex: 1, card: null },
    { slotIndex: 2, card: null },
    { slotIndex: 3, card: null },
    { slotIndex: 4, card: null },
  ];
}

export function createShuffledDeck(
  owner: PlayerId,
  rng: () => number = Math.random,
  customDeckCardIds?: readonly string[]
): CardInstance[] {
  const deck: CardInstance[] = [];
  let copyIdx = 0;

  const validated = customDeckCardIds ? validateDeck(customDeckCardIds) : null;
  if (validated?.ok && validated.cards) {
    for (const card of validated.cards) {
      copyIdx += 1;
      deck.push({
        instanceId: `${owner}_${card.id}_${copyIdx}_${nextEngineId('c')}`,
        card,
      });
    }
  } else {
    for (const card of CARDS) {
      for (let i = 0; i < card.copiesInDeck; i += 1) {
        copyIdx += 1;
        deck.push({
          instanceId: `${owner}_${card.id}_${copyIdx}_${nextEngineId('c')}`,
          card,
        });
      }
    }
  }

  // Fisher-Yates shuffle
  for (let i = deck.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = deck[i];
    deck[i] = deck[j];
    deck[j] = tmp;
  }

  return deck.slice(0, GAME_CONFIG.DECK_SIZE);
}

function createPlayerState(
  id: PlayerId,
  heroId: HeroId,
  rng: () => number,
  customDeckCardIds?: readonly string[]
): PlayerState {
  const hero = getHeroById(heroId);
  return {
    id,
    hero,
    hp: hero.maxHp,
    maxHp: hero.maxHp,
    shield: 0,
    fatigueCount: 0,
    mana: GAME_CONFIG.INITIAL_MANA,
    maxMana: GAME_CONFIG.INITIAL_MANA,
    heroSkillUsedThisTurn: false,
    deck: createShuffledDeck(id, rng, customDeckCardIds),
    hand: [],
    board: createEmptyBoard(),
    discardPile: [],
    cardsPlayedThisTurn: [],
    tempAtkBuffThisTurn: 0,
    pendingAtkDebuffNextTurn: 0,
    activeAtkDebuffThisTurn: 0,
  };
}

export function createInitialGameState(
  playerHeroId: HeroId,
  aiHeroId: HeroId,
  rng: () => number = Math.random,
  startingPlayer: PlayerId = 'player',
  secondPlayerBonusDraw = false,
  playerDeckCardIds?: readonly string[],
  aiDeckCardIds?: readonly string[]
): GameState {
  const state: GameState = {
    phase: 'playing',
    turnNumber: 1,
    activePlayer: startingPlayer,
    winner: null,
    players: {
      player: createPlayerState('player', playerHeroId, rng, playerDeckCardIds),
      ai: createPlayerState('ai', aiHeroId, rng, aiDeckCardIds),
    },
    combatLog: [],
    lastEventBanner: null,
  };

  const secondPlayer = getOpponentId(startingPlayer);

  // Opening draw: 4 cards (+1 if Aero passive, +1 if going second with dice compensation)
  for (const id of ['player', 'ai'] as const) {
    const hero = state.players[id].hero;
    const extraAero =
      hero.passiveEffect.kind === 'opening_extra_draw' ? hero.passiveEffect.amount : 0;
    const extraSecond = secondPlayerBonusDraw && id === secondPlayer ? 1 : 0;
    const totalDraw = GAME_CONFIG.INITIAL_HAND_SIZE + extraAero + extraSecond;
    drawCardsMutable(state, id, totalDraw);

    if (extraAero > 0) {
      appendLog(
        state,
        id,
        'skill',
        `Passive ${hero.name} (${hero.passiveName}): เริ่มเกมจั่วเพิ่ม +${extraAero} ใบ`
      );
    }
    if (extraSecond > 0) {
      appendLog(
        state,
        id,
        'system',
        `${hero.name} เริ่มทีหลัง — ได้รับการ์ดชดเชย +1 ใบ (รวม ${state.players[id].hand.length} ใบ)`
      );
    }
  }

  appendLog(
    state,
    startingPlayer,
    'system',
    `เริ่มการต่อสู้! ${state.players[startingPlayer].hero.name} ชนะลูกเต๋าและได้เริ่มเทิร์นที่ 1 ก่อน`
  );

  return state;
}

export function getEmptySlots(state: GameState, playerId: PlayerId): SlotIndex[] {
  return state.players[playerId].board
    .filter((slot) => slot.card === null)
    .map((slot) => slot.slotIndex);
}

export function canPlayCard(
  state: GameState,
  playerId: PlayerId,
  handInstanceId: string,
  slotIndex?: SlotIndex
): { ok: boolean; reason?: string; effectiveCost: number } {
  if (state.phase !== 'playing') {
    return { ok: false, reason: 'เกมจบลงแล้ว', effectiveCost: 0 };
  }
  if (state.activePlayer !== playerId) {
    return { ok: false, reason: 'ยังไม่ถึงเทิร์นของคุณ', effectiveCost: 0 };
  }

  const player = state.players[playerId];
  const cardInst = player.hand.find((c) => c.instanceId === handInstanceId);
  if (!cardInst) {
    return { ok: false, reason: 'ไม่พบการ์ดใบนี้อยู่บนมือ', effectiveCost: 0 };
  }

  const effectiveCost = getCardEffectiveManaCost(state, playerId, cardInst.card);
  if (player.mana < effectiveCost) {
    return {
      ok: false,
      reason: `มานาไม่พอ (ต้องการ ${effectiveCost} Mana)`,
      effectiveCost,
    };
  }

  if (cardInst.card.isInstant) {
    if (cardInst.card.comboEffect?.kind === 'detonate_all_defense') {
      const hasDefense = player.board.some(
        (slot) => slot.card !== null && slot.card.card.type === 'defense'
      );
      if (!hasDefense) {
        return {
          ok: false,
          reason: 'ต้องมีการ์ดป้องกันบนสนามอย่างน้อย 1 ใบก่อนใช้ระเบิดเกราะ',
          effectiveCost,
        };
      }
    }
    return { ok: true, effectiveCost };
  }

  if (slotIndex === undefined) {
    return { ok: false, reason: 'กรุณาเลือกช่องวางการ์ด (1-5)', effectiveCost };
  }
  if (player.board[slotIndex].card !== null) {
    return { ok: false, reason: `ช่อง ${slotIndex + 1} มีการ์ดวางอยู่แล้ว`, effectiveCost };
  }

  return { ok: true, effectiveCost };
}

export function playCard(
  prevState: GameState,
  playerId: PlayerId,
  handInstanceId: string,
  slotIndex?: SlotIndex
): EngineActionResult {
  const check = canPlayCard(prevState, playerId, handInstanceId, slotIndex);
  if (!check.ok) {
    return { state: prevState, events: [], ok: false, error: check.reason };
  }

  const state = cloneGameState(prevState);
  const events: EngineEvent[] = [];
  const player = state.players[playerId];

  const handIdx = player.hand.findIndex((c) => c.instanceId === handInstanceId);
  const [cardInst] = player.hand.splice(handIdx, 1);
  const card = cardInst.card;
  const cardsPlayedBefore = player.cardsPlayedThisTurn.length;

  player.mana -= check.effectiveCost;
  player.cardsPlayedThisTurn.push(card.type);

  // Chain Cost-0 Combo Banner
  if (check.effectiveCost === 0 && card.manaCost > 0) {
    setBanner(
      state,
      events,
      'combo',
      'Chain Combo: ค่าร่าย 0 Mana!',
      `${card.name} ลงสนามฟรีจากคอมโบต่อเนื่อง`
    );
    appendLog(state, playerId, 'combo', `Chain Combo! ลง "${card.name}" ด้วยค่าร่าย 0 Mana!`);
  }

  // Handle Instant Spell Cards (e.g. Armor Burst)
  if (card.isInstant) {
    player.discardPile.push(cardInst);
    if (card.comboEffect?.kind === 'detonate_all_defense') {
      resolveArmorBurstMutable(state, playerId, card.comboEffect.damageMultiplier, events);
    }
    cleanupDestroyedCardsMutable(state);
    checkWinConditionMutable(state);
    return { state, events, ok: true };
  }

  const targetSlot = slotIndex!;
  const terraDefBonus =
    card.type === 'defense' && player.hero.passiveEffect.kind === 'ally_defense_def_bonus'
      ? player.hero.passiveEffect.amount
      : 0;

  const baseHp = card.type === 'defense' ? card.def + terraDefBonus : card.hp;

  const boardCard: BoardCard = {
    instanceId: cardInst.instanceId,
    card,
    owner: playerId,
    slotIndex: targetSlot,
    currentHp: baseHp,
    maxHp: baseHp,
    bonusAtk: 0,
    canAttack: false,
    frozenTurns: 0,
    isFaceDown: card.type === 'trap',
  };

  player.board[targetSlot].card = boardCard;

  if (card.type === 'trap') {
    appendLog(
      state,
      playerId,
      'play',
      `${player.hero.name} วางการ์ดกับดักคว่ำหน้าลงช่อง ${targetSlot + 1} (${check.effectiveCost} Mana)`
    );
  } else {
    appendLog(
      state,
      playerId,
      'play',
      `${player.hero.name} ลง "${card.name}" ที่ช่อง ${targetSlot + 1} (${check.effectiveCost} Mana)`
    );
  }

  // Resolve On-Play Combo Effects
  const eff = card.comboEffect;
  if (eff) {
    switch (eff.kind) {
      case 'center_slot_multiplier': {
        if (targetSlot === 2) {
          setBanner(
            state,
            events,
            'combo',
            'Positional Combo: หอกกลางสนาม!',
            `วางที่ช่องกลาง (Slot 3) — พลังโจมตีคูณ ${eff.multiplier} (${card.atk * eff.multiplier} ATK)!`
          );
          appendLog(
            state,
            playerId,
            'combo',
            `Positional Combo! "${card.name}" วางช่องกลาง พลังโจมตีคูณ ${eff.multiplier}!`
          );
        }
        break;
      }

      case 'edge_slot_bonus': {
        if (targetSlot === 0 || targetSlot === 4) {
          setBanner(
            state,
            events,
            'combo',
            'Positional Combo: ปีกข้าง!',
            `${card.name} วางช่องริม ได้รับ +${eff.bonusAtk} ATK`
          );
          appendLog(
            state,
            playerId,
            'combo',
            `Positional Combo! "${card.name}" วางช่องริม ได้รับ +${eff.bonusAtk} ATK`
          );
        }
        break;
      }

      case 'detonate_own_trap': {
        const ownTrapSlot = player.board.find(
          (slot) => slot.card !== null && slot.card.card.type === 'trap' && slot.card.isFaceDown
        );
        if (ownTrapSlot && ownTrapSlot.card) {
          const blownTrap = destroyBoardCardMutable(state, playerId, ownTrapSlot.slotIndex);
          const drawn = drawCardsMutable(state, playerId, eff.drawCards, events);
          player.mana = Math.min(GAME_CONFIG.MAX_MANA, player.mana + eff.gainMana);

          events.push({
            kind: 'floating_number',
            target: { kind: 'hero', owner: playerId },
            value: eff.gainMana,
            tone: 'mana',
            label: `+${eff.gainMana} Mana`,
          });
          setBanner(
            state,
            events,
            'combo',
            'Trap Synergy: จุดชนวนเงา!',
            `ทำลายกับดักของตัวเอง จั่ว ${drawn.length} ใบ และได้รับ +${eff.gainMana} Mana!`
          );
          appendLog(
            state,
            playerId,
            'combo',
            `Trap Synergy! "${card.name}" จุดชนวน "${blownTrap?.card.name}" จั่ว ${drawn.length} ใบ +${eff.gainMana} Mana`
          );
        }
        break;
      }

      case 'chain_atk_boost': {
        if (cardsPlayedBefore >= eff.requiredCardsPlayed) {
          boardCard.bonusAtk += eff.bonusAtk;
          setBanner(
            state,
            events,
            'combo',
            'Chain Combo: คมดาบวายุ!',
            `เล่นการ์ดต่อเนื่องครบ ${eff.requiredCardsPlayed} ใบ — ได้รับ +${eff.bonusAtk} ATK!`
          );
          appendLog(
            state,
            playerId,
            'combo',
            `Chain Combo! "${card.name}" ได้รับ +${eff.bonusAtk} ATK!`
          );
        }
        break;
      }

      case 'chain_draw_and_aura': {
        if (cardsPlayedBefore >= eff.requiredCardsPlayed) {
          const drawn = drawCardsMutable(state, playerId, eff.drawCards, events);
          setBanner(
            state,
            events,
            'combo',
            'Chain Combo: ธงศึกจู่โจม!',
            `จั่วการ์ด +${drawn.length} ใบ และเสริม +${eff.allyAtkAura} ATK ทั้งสนาม`
          );
          appendLog(
            state,
            playerId,
            'combo',
            `Chain Combo! "${card.name}" จั่วการ์ดเพิ่ม ${drawn.length} ใบ`
          );
        }
        break;
      }

      case 'blood_pact_draw': {
        applyDamageToHeroMutable(state, playerId, eff.selfDamage, events, true);
        events.push({
          kind: 'elemental_vfx',
          vfx: 'blood_ritual',
          caster: playerId,
          target: { kind: 'hero', owner: playerId },
        });
        const drawn = drawCardsMutable(state, playerId, eff.drawCards, events);
        setBanner(
          state,
          events,
          'combo',
          'Risk & Reward: พันธสัญญาเลือด!',
          `สังเวย ${eff.selfDamage} HP เพื่อจั่ว ${drawn.length} ใบ (+${eff.allyAtkAura} ATK Aura)`
        );
        appendLog(
          state,
          playerId,
          'combo',
          `Risk & Reward! "${card.name}" เสีย ${eff.selfDamage} HP เพื่อจั่วการ์ด ${drawn.length} ใบ`
        );
        break;
      }

      case 'self_damage_atk_boost': {
        applyDamageToHeroMutable(state, playerId, eff.selfDamage, events, true);
        events.push({
          kind: 'elemental_vfx',
          vfx: 'blood_ritual',
          caster: playerId,
          target: { kind: 'slot', owner: playerId, slotIndex: targetSlot },
        });
        boardCard.bonusAtk += eff.bonusAtk;
        setBanner(
          state,
          events,
          'combo',
          'Risk & Reward: คลั่งโลหิต!',
          `สังเวย ${eff.selfDamage} HP เพิ่มพลัง +${eff.bonusAtk} ATK ทันที!`
        );
        appendLog(
          state,
          playerId,
          'combo',
          `Risk & Reward! "${card.name}" เสีย ${eff.selfDamage} HP ได้รับ +${eff.bonusAtk} ATK`
        );
        break;
      }

      case 'self_damage_hero_shield': {
        applyDamageToHeroMutable(state, playerId, eff.selfDamage, events, true);
        events.push({
          kind: 'elemental_vfx',
          vfx: 'earth_dome',
          caster: playerId,
          target: { kind: 'hero', owner: playerId },
        });
        const { added } = addHeroShieldMutable(state, playerId, eff.shieldAmount, events);
        setBanner(
          state,
          events,
          'combo',
          'Risk & Reward: หนามโลหิต!',
          `เสีย ${eff.selfDamage} HP เพื่อสร้างเกราะ +${added} Shield!`
        );
        appendLog(
          state,
          playerId,
          'combo',
          `Risk & Reward! "${card.name}" เสีย ${eff.selfDamage} HP รับเกราะ +${added} Shield`
        );
        break;
      }

      default:
        break;
    }
  }

  cleanupDestroyedCardsMutable(state);
  checkWinConditionMutable(state);

  return { state, events, ok: true };
}

export function sacrificeBoardCard(
  prevState: GameState,
  playerId: PlayerId,
  slotIndex: SlotIndex
): EngineActionResult {
  if (prevState.phase !== 'playing') {
    return { state: prevState, events: [], ok: false, error: 'เกมจบลงแล้ว' };
  }
  if (prevState.activePlayer !== playerId) {
    return { state: prevState, events: [], ok: false, error: 'ยังไม่ถึงเทิร์นของคุณ' };
  }

  const targetCard = prevState.players[playerId].board[slotIndex].card;
  if (!targetCard) {
    return { state: prevState, events: [], ok: false, error: 'ช่องนี้ว่างอยู่แล้ว' };
  }

  const state = cloneGameState(prevState);
  const removed = destroyBoardCardMutable(state, playerId, slotIndex);
  appendLog(
    state,
    playerId,
    'sacrifice',
    `ปลดการ์ด "${removed?.card.name}" ออกจากช่อง ${slotIndex + 1} (ฟรี) เพื่อเปิดพื้นที่`
  );
  cleanupDestroyedCardsMutable(state);

  return { state, events: [], ok: true };
}

export function endTurn(prevState: GameState): EngineActionResult {
  if (prevState.phase !== 'playing') {
    return { state: prevState, events: [], ok: false, error: 'เกมจบลงแล้ว' };
  }

  const state = cloneGameState(prevState);
  const events: EngineEvent[] = [];
  const endingPlayerId = state.activePlayer;
  const endingPlayer = state.players[endingPlayerId];

  // End-of-turn Passive: Marina heals +100 HP
  if (endingPlayer.hero.passiveEffect.kind === 'end_turn_heal') {
    const healed = healHeroMutable(
      state,
      endingPlayerId,
      endingPlayer.hero.passiveEffect.amount,
      events
    );
    if (healed > 0) {
      appendLog(
        state,
        endingPlayerId,
        'skill',
        `Passive ${endingPlayer.hero.name} (${endingPlayer.hero.passiveName}): จบเทิร์นฟื้นฟู +${healed} HP`
      );
    }
  }

  // Decrement freeze counters for ending player's cards & reset turn flags
  for (const slot of endingPlayer.board) {
    if (slot.card && slot.card.frozenTurns > 0) {
      slot.card.frozenTurns = Math.max(0, slot.card.frozenTurns - 1);
    }
  }
  endingPlayer.cardsPlayedThisTurn = [];
  endingPlayer.tempAtkBuffThisTurn = 0;
  endingPlayer.activeAtkDebuffThisTurn = 0;
  endingPlayer.heroSkillUsedThisTurn = false;

  // Switch to next player
  const nextPlayerId = getOpponentId(endingPlayerId);
  state.activePlayer = nextPlayerId;
  state.turnNumber += 1;

  const nextPlayer = state.players[nextPlayerId];

  // Increase Max Mana by +1 per round (both players start their first turn at 3 Mana)
  if (state.turnNumber > 2) {
    nextPlayer.maxMana = Math.min(GAME_CONFIG.MAX_MANA, nextPlayer.maxMana + 1);
  }
  nextPlayer.mana = nextPlayer.maxMana;
  nextPlayer.heroSkillUsedThisTurn = false;
  nextPlayer.cardsPlayedThisTurn = [];

  // Activate any queued enemy ATK debuff (Umbra Active Skill)
  nextPlayer.activeAtkDebuffThisTurn = nextPlayer.pendingAtkDebuffNextTurn;
  nextPlayer.pendingAtkDebuffNextTurn = 0;

  // Refresh attack readiness for unfrozen Attack cards
  for (const slot of nextPlayer.board) {
    if (slot.card && slot.card.card.type === 'attack') {
      slot.card.canAttack = slot.card.frozenTurns === 0;
    }
  }

  // Sudden Death: from Turn 25 onward, burn 300 HP bypassing shield at start of turn
  if (state.turnNumber >= SUDDEN_DEATH_TURN) {
    if (state.turnNumber === SUDDEN_DEATH_TURN) {
      setBanner(
        state,
        events,
        'trap',
        '🔥 SUDDEN DEATH!',
        `ตั้งแต่เทิร์น ${SUDDEN_DEATH_TURN} เป็นต้นไป เผา HP ทะลุเกราะ ${SUDDEN_DEATH_DAMAGE}/เทิร์น!`
      );
    }
    applyDamageToHeroMutable(
      state,
      nextPlayerId,
      SUDDEN_DEATH_DAMAGE,
      events,
      true,
      `-${SUDDEN_DEATH_DAMAGE} เผาไหม้!`
    );
    appendLog(
      state,
      nextPlayerId,
      'system',
      `🔥 SUDDEN DEATH เทิร์น ${state.turnNumber}: ${nextPlayer.hero.name} โดนเผาไหม้ -${SUDDEN_DEATH_DAMAGE} HP (ทะลุเกราะ)`
    );
    checkWinConditionMutable(state);
    if (state.phase === 'game_over') {
      return { state, events, ok: true };
    }
  }

  // Start-of-turn draw: 2 cards (triggers Fatigue Damage if deck is empty)
  drawCardsMutable(state, nextPlayerId, GAME_CONFIG.DRAW_PER_TURN, events);

  appendLog(
    state,
    nextPlayerId,
    'system',
    `เข้าสู่เทิร์นที่ ${state.turnNumber} (${nextPlayer.hero.name}) — Mana ${nextPlayer.mana}/${nextPlayer.maxMana}`
  );

  checkWinConditionMutable(state);
  return { state, events, ok: true };
}
