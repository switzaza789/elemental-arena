import { describe, expect, it } from 'vitest';
import { getCardById, STANDARD_DECK_COUNT } from '../../data/cards';
import {
  createInitialGameState,
  endTurn,
  getCardEffectiveManaCost,
  getEffectiveAttack,
  getEffectiveDefense,
  getValidAttackTargets,
  playCard,
  resolveAttack,
  resolveHeroActiveSkill,
  runAiFullTurn,
  sacrificeBoardCard,
} from '../index';
import type { CardInstance, GameState } from '../../types/game';

function makeSeededRng(seed = 42): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function injectCardToHand(state: GameState, owner: 'player' | 'ai', cardId: string): string {
  const card = getCardById(cardId);
  if (!card) throw new Error(`Unknown card ${cardId}`);
  const inst: CardInstance = { instanceId: `test_${owner}_${cardId}_${Math.random()}`, card };
  state.players[owner].hand.push(inst);
  return inst.instanceId;
}

describe('Elemental Arena Pure Game Engine', () => {
  it('initializes 30-card deck, 3000 HP, 3 Mana, and Aero +1 opening draw', () => {
    expect(STANDARD_DECK_COUNT).toBe(30);
    const state = createInitialGameState('aero', 'ignis', makeSeededRng(1));

    expect(state.players.player.hp).toBe(3000);
    expect(state.players.player.mana).toBe(3);
    expect(state.players.player.maxMana).toBe(3);
    expect(state.players.player.hand.length).toBe(5); // 4 base + 1 Aero passive
    expect(state.players.player.deck.length).toBe(25);

    expect(state.players.ai.hand.length).toBe(4);
    expect(state.players.ai.deck.length).toBe(26);
  });

  it('enforces Guard Rule: must destroy Defense cards before hitting hero', () => {
    let state = createInitialGameState('ignis', 'terra', makeSeededRng(2));
    state.players.player.mana = 10;
    state.players.ai.mana = 10;

    // Player plays Vanguard Blade (350 + 75 Ignis passive = 425 ATK)
    const atkId = injectCardToHand(state, 'player', 'atk_vanguard_blade');
    state = playCard(state, 'player', atkId, 0).state;

    // Switch to AI and play Iron Wall (700 + 150 Terra passive = 850 DEF)
    state = endTurn(state).state;
    const defId = injectCardToHand(state, 'ai', 'def_iron_wall');
    state = playCard(state, 'ai', defId, 1).state;

    // Back to Player
    state = endTurn(state).state;
    const targets = getValidAttackTargets(state, 'player');
    expect(targets.canAttackHero).toBe(false);
    expect(targets.targetSlots).toEqual([1]);

    // Attempting to attack hero must fail
    const failRes = resolveAttack(state, 'player', 0, { kind: 'hero' });
    expect(failRes.ok).toBe(false);

    // Attacking defense slot works and reduces DEF
    const hitDef = resolveAttack(state, 'player', 0, { kind: 'slot', slotIndex: 1 });
    expect(hitDef.ok).toBe(true);
    expect(getEffectiveDefense(hitDef.state, 'ai', 1)).toBe(425); // 850 - 425
  });

  it('enforces Yu-Gi-Oh! Hero Protection: Attack unit without Guard blocks hero direct attack, empty/buff-only allows hero attack', () => {
    let state = createInitialGameState('ignis', 'marina', makeSeededRng(21));
    state.players.player.mana = 10;
    state.players.ai.mana = 10;

    // Player deploys attacker on slot 0
    const pAtk = injectCardToHand(state, 'player', 'atk_vanguard_blade');
    state = playCard(state, 'player', pAtk, 0).state;

    // AI deploys Attack card (slot 1) and Buff card (slot 2) — NO Defense/Guard
    state = endTurn(state).state;
    const aiAtk = injectCardToHand(state, 'ai', 'atk_vanguard_blade');
    const aiBuff = injectCardToHand(state, 'ai', 'buff_adjacent_altar');
    state = playCard(state, 'ai', aiAtk, 1).state;
    state = playCard(state, 'ai', aiBuff, 2).state;

    // Case B: AI has Attack card (no Guard) -> player can target cards [1, 2] but CANNOT hit hero
    state = endTurn(state).state;
    const targetsWithAtk = getValidAttackTargets(state, 'player');
    expect(targetsWithAtk.canAttackHero).toBe(false);
    expect(targetsWithAtk.targetSlots).toEqual([1, 2]);
    const blockedHero = resolveAttack(state, 'player', 0, { kind: 'hero' });
    expect(blockedHero.ok).toBe(false);
    expect(blockedHero.error).toContain('ต้องกำจัดการ์ดโจมตี/ป้องกัน');

    // Case C: Destroy AI Attack card -> only Buff card remains -> player CAN hit hero directly!
    const destroyAtk = resolveAttack(state, 'player', 0, { kind: 'slot', slotIndex: 1 });
    expect(destroyAtk.ok).toBe(true);
    state = destroyAtk.state;
    expect(state.players.ai.board[1].card).toBeNull();
    expect(state.players.ai.board[2].card).not.toBeNull();

    const targetsBuffOnly = getValidAttackTargets(state, 'player');
    expect(targetsBuffOnly.canAttackHero).toBe(true);
    expect(targetsBuffOnly.targetSlots).toEqual([2]);

    // Ready attacker for next turn & verify direct hero hit succeeds
    const pAtk2 = injectCardToHand(state, 'player', 'atk_vanguard_blade');
    state = playCard(state, 'player', pAtk2, 4).state;
    state = endTurn(state).state;
    state = endTurn(state).state;
    const directHit = resolveAttack(state, 'player', 4, { kind: 'hero' });
    expect(directHit.ok).toBe(true);
    expect(directHit.state.players.ai.hp).toBeLessThan(3000);
  });

  it('computes Positional Combos (Centerline Spear x2 + Adjacent Altar +250)', () => {
    let state = createInitialGameState('terra', 'ignis', makeSeededRng(3));
    state.players.player.mana = 10;

    const spearId = injectCardToHand(state, 'player', 'atk_center_spear');
    const altarId = injectCardToHand(state, 'player', 'buff_adjacent_altar');

    state = playCard(state, 'player', spearId, 2).state; // Slot 3 (index 2)
    expect(getEffectiveAttack(state, 'player', 2)).toBe(800); // 400 * 2

    state = playCard(state, 'player', altarId, 1).state; // Adjacent Slot 2 (index 1)
    expect(getEffectiveAttack(state, 'player', 2)).toBe(1050); // 800 + 250
  });

  it('resolves Sacrifice Combo (Armor Burst destroys all Defense & blasts enemy hero)', () => {
    let state = createInitialGameState('terra', 'ignis', makeSeededRng(4));
    state.players.player.mana = 10;

    const wallId = injectCardToHand(state, 'player', 'def_iron_wall'); // 700 + 150 Terra = 850
    const linkId = injectCardToHand(state, 'player', 'def_linked_shield'); // 550 + 150 Terra = 700, gives +200 to wall -> wall=1050
    const burstId = injectCardToHand(state, 'player', 'atk_armor_burst');

    state = playCard(state, 'player', wallId, 0).state;
    state = playCard(state, 'player', linkId, 1).state;
    expect(getEffectiveDefense(state, 'player', 0)).toBe(1050);
    expect(getEffectiveDefense(state, 'player', 1)).toBe(700);

    const res = playCard(state, 'player', burstId);
    expect(res.ok).toBe(true);
    expect(res.state.players.player.board[0].card).toBeNull();
    expect(res.state.players.player.board[1].card).toBeNull();
    expect(res.state.players.ai.hp).toBe(3000 - 1750);
  });

  it('resolves Chain Combo (Shadow Assassin costs 0 Mana after Trap or Buff)', () => {
    let state = createInitialGameState('umbra', 'ignis', makeSeededRng(5));
    state.players.player.mana = 1;

    const trapId = injectCardToHand(state, 'player', 'trap_mirage');
    const assassinId = injectCardToHand(state, 'player', 'atk_shadow_assassin');

    expect(getCardEffectiveManaCost(state, 'player', getCardById('atk_shadow_assassin')!)).toBe(3);

    state = playCard(state, 'player', trapId, 0).state; // 1 Mana spent -> 0 Mana left
    expect(state.players.player.mana).toBe(0);
    expect(getCardEffectiveManaCost(state, 'player', getCardById('atk_shadow_assassin')!)).toBe(0);

    const playAssassin = playCard(state, 'player', assassinId, 1);
    expect(playAssassin.ok).toBe(true);
    expect(playAssassin.state.players.player.board[1].card?.card.id).toBe('atk_shadow_assassin');
  });

  it('triggers Face-Down Traps + Umbra Passive + Shadow Detonator Trap Synergy', () => {
    let state = createInitialGameState('umbra', 'ignis', makeSeededRng(6));
    state.players.player.mana = 10;

    // Player (Umbra) places 2 Mirage Traps, detonates 1 with Shadow Detonator
    const trap1 = injectCardToHand(state, 'player', 'trap_mirage');
    const trap2 = injectCardToHand(state, 'player', 'trap_mirage');
    const detonator = injectCardToHand(state, 'player', 'atk_shadow_detonator');

    state = playCard(state, 'player', trap1, 0).state;
    state = playCard(state, 'player', trap2, 4).state;
    const handBeforeDetonate = state.players.player.hand.length;
    state = playCard(state, 'player', detonator, 2).state;
    expect(state.players.player.board[0].card).toBeNull(); // Trap 1 detonated
    expect(state.players.player.hand.length).toBeGreaterThanOrEqual(handBeforeDetonate); // drew 2 (-1 played)

    // Switch to AI, play attacker, advance 1 round to clear Summoning Sickness, then attack
    state = endTurn(state).state;
    state.players.ai.mana = 10;
    const aiAtk = injectCardToHand(state, 'ai', 'atk_vanguard_blade');
    state = playCard(state, 'ai', aiAtk, 0).state;
    state = endTurn(state).state;
    state = endTurn(state).state;

    const aiHpBefore = state.players.ai.hp;
    const atkRes = resolveAttack(state, 'ai', 0, { kind: 'slot', slotIndex: 2 });
    expect(atkRes.ok).toBe(true);
    expect(atkRes.state.players.player.board[4].card).toBeNull(); // Trap consumed
    expect(atkRes.state.players.ai.hp).toBe(aiHpBefore - 400); // 150 Mirage + 250 Umbra passive
  });

  it('supports Free Sacrifice and all Hero Active Skills', () => {
    let state = createInitialGameState('marina', 'terra', makeSeededRng(7));
    state.players.player.mana = 10;
    state.players.player.hp = 2000;

    // Sacrifice test
    const cardId = injectCardToHand(state, 'player', 'atk_vanguard_blade');
    state = playCard(state, 'player', cardId, 0).state;
    state = sacrificeBoardCard(state, 'player', 0).state;
    expect(state.players.player.board[0].card).toBeNull();

    // Marina Active: +100 HP
    const skillRes = resolveHeroActiveSkill(state, 'player');
    expect(skillRes.ok).toBe(true);
    expect(skillRes.state.players.player.hp).toBe(2100);

    // End turn triggers Marina Passive: +35 HP -> 2135
    const endRes = endTurn(skillRes.state);
    expect(endRes.state.players.player.hp).toBe(2135);
  });

  it('simulates a full game with AI playing legal turns until completion', () => {
    let state = createInitialGameState('ignis', 'terra', makeSeededRng(99));
    let turns = 0;

    while (state.phase === 'playing' && turns < 60) {
      turns += 1;
      if (state.activePlayer === 'player') {
        // Simple player pass/attack via endTurn or AI helper
        const res = endTurn(state);
        state = res.state;
      } else {
        const res = runAiFullTurn(state);
        state = res.state;
      }
    }

    expect(state.phase).toBe('game_over');
    expect(state.winner).toBe('ai');
  });

  it('supports dice-roll starting player and +1 second-player opening draw bonus', () => {
    const state = createInitialGameState('ignis', 'terra', makeSeededRng(12), 'ai', true);
    expect(state.activePlayer).toBe('ai');
    expect(state.players.ai.hand.length).toBe(4);
    expect(state.players.player.hand.length).toBe(5); // +1 compensation draw
  });

  it('enforces Summoning Sickness: attack cards cannot attack until owner next turn', () => {
    let state = createInitialGameState('ignis', 'terra', makeSeededRng(21));
    state.players.player.mana = 10;

    const atkId = injectCardToHand(state, 'player', 'atk_vanguard_blade');
    state = playCard(state, 'player', atkId, 0).state;
    expect(state.players.player.board[0].card?.canAttack).toBe(false);

    const sameTurn = resolveAttack(state, 'player', 0, { kind: 'hero' });
    expect(sameTurn.ok).toBe(false);

    state = endTurn(state).state;
    state = endTurn(state).state;
    expect(state.players.player.board[0].card?.canAttack).toBe(true);

    const nextTurn = resolveAttack(state, 'player', 0, { kind: 'hero' });
    expect(nextTurn.ok).toBe(true);
  });
});
