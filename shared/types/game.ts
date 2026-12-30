export const GAME_CONFIG = {
  INITIAL_HERO_HP: 3000,
  INITIAL_MANA: 3,
  MAX_MANA: 10,
  DECK_SIZE: 30,
  INITIAL_HAND_SIZE: 4,
  DRAW_PER_TURN: 2,
  MAX_HAND_SIZE: 7,
  BOARD_SIZE: 5,
  HERO_SKILL_MANA_COST: 3,
} as const;

export type ElementType = 'fire' | 'water' | 'earth' | 'wind' | 'dark';

export type PlayerId = 'player' | 'ai';

export type HeroId = 'ignis' | 'marina' | 'terra' | 'aero' | 'umbra';

export type CardType = 'attack' | 'defense' | 'buff' | 'trap';

export type CardRarity = 'common' | 'rare' | 'finisher';

export type ComboArchetype =
  'none' | 'positional' | 'sacrifice' | 'chain' | 'trap_synergy' | 'risk_reward';

export type SlotIndex = 0 | 1 | 2 | 3 | 4;

export type HeroActiveTargetType =
  'none' | 'enemy_card_or_hero' | 'enemy_attack_card_optional' | 'enemy_buff_card_optional';

export type HeroPassiveEffect =
  | { kind: 'ally_attack_atk_bonus'; amount: number }
  | { kind: 'end_turn_heal'; amount: number }
  | { kind: 'ally_defense_def_bonus'; amount: number }
  | { kind: 'opening_extra_draw'; amount: number }
  | { kind: 'trap_trigger_hero_damage'; amount: number };

export type HeroActiveEffect =
  | { kind: 'deal_damage_card_or_hero'; damage: number }
  | { kind: 'freeze_enemy_attack_and_heal'; freezeTurns: number; healAmount: number }
  | { kind: 'gain_hero_shield'; shieldAmount: number }
  | { kind: 'draw_and_temp_atk_buff'; drawCards: number; atkBonus: number }
  | { kind: 'debuff_enemy_atk_and_destroy_buff'; atkReduction: number; destroyBuffCount: number };

export interface Hero {
  id: HeroId;
  name: string;
  title: string;
  element: ElementType;
  elementLabel: string;
  icon: string;
  artUrl: string;
  playstyle: string;
  accentColor: string;
  maxHp: number;
  passiveName: string;
  passiveDescription: string;
  passiveEffect: HeroPassiveEffect;
  activeName: string;
  activeDescription: string;
  activeManaCost: number;
  activeTargetType: HeroActiveTargetType;
  activeEffect: HeroActiveEffect;
}

export type ComboEffect =
  // 1. Positional Combos
  | { archetype: 'positional'; kind: 'adjacent_atk_buff'; amount: number }
  | { archetype: 'positional'; kind: 'adjacent_def_buff'; amount: number }
  | { archetype: 'positional'; kind: 'center_slot_multiplier'; multiplier: number }
  | { archetype: 'positional'; kind: 'edge_slot_bonus'; bonusAtk: number }
  // 2. Sacrifice Combos
  | { archetype: 'sacrifice'; kind: 'detonate_all_defense'; damageMultiplier: number }
  | { archetype: 'sacrifice'; kind: 'detonate_own_trap'; drawCards: number; gainMana: number }
  // 3. Chain Combos
  | { archetype: 'chain'; kind: 'cost_zero_after_types'; requiredTypes: CardType[] }
  | { archetype: 'chain'; kind: 'chain_atk_boost'; requiredCardsPlayed: number; bonusAtk: number }
  | {
      archetype: 'chain';
      kind: 'chain_draw_and_aura';
      requiredCardsPlayed: number;
      drawCards: number;
      allyAtkAura: number;
    }
  // 4. Trap Synergy Combos
  | { archetype: 'trap_synergy'; kind: 'trap_damage_and_draw'; damage: number; drawCards: number }
  | { archetype: 'trap_synergy'; kind: 'trap_reflect_damage'; reflectPercent: number }
  | {
      archetype: 'trap_synergy';
      kind: 'trap_freeze_attacker';
      damage: number;
      freezeTurns: number;
    }
  | { archetype: 'trap_synergy'; kind: 'trap_count_bonus_atk'; atkPerTrap: number }
  // 5. Risk & Reward Combos
  | {
      archetype: 'risk_reward';
      kind: 'blood_pact_draw';
      selfDamage: number;
      drawCards: number;
      allyAtkAura: number;
    }
  | {
      archetype: 'risk_reward';
      kind: 'self_damage_atk_boost';
      selfDamage: number;
      bonusAtk: number;
    }
  | {
      archetype: 'risk_reward';
      kind: 'self_damage_hero_shield';
      selfDamage: number;
      shieldAmount: number;
    };

export interface Card {
  id: string;
  name: string;
  nameEn: string;
  artUrl: string;
  type: CardType;
  manaCost: number;
  /** Base attack power (for Attack cards; 0 for others) */
  atk: number;
  /** Base defense power (for Defense cards; 0 for others) */
  def: number;
  /** Board durability HP (Attack, Defense, and persistent Buff cards; 0 for Traps & Instant spells) */
  hp: number;
  rarity: CardRarity;
  comboArchetype: ComboArchetype;
  comboEffect?: ComboEffect;
  /** True for instant spell-like cards (e.g. Armor Burst) that resolve immediately without occupying a board slot */
  isInstant?: boolean;
  description: string;
  flavorText: string;
  /** Default number of copies when constructing a standard 30-card deck */
  copiesInDeck: number;
}

export interface CardInstance {
  instanceId: string;
  card: Card;
}

export interface BoardCard {
  instanceId: string;
  card: Card;
  owner: PlayerId;
  slotIndex: SlotIndex;
  currentHp: number;
  maxHp: number;
  /** Permanent bonus ATK gained on play (e.g. Risk & Reward or Chain on-play bonuses) */
  bonusAtk: number;
  /** Whether the card can attack during the current turn */
  canAttack: boolean;
  /** Number of turns remaining while frozen (0 = not frozen) */
  frozenTurns: number;
  /** True for face-down Trap cards until triggered */
  isFaceDown: boolean;
}

export interface BoardSlot {
  slotIndex: SlotIndex;
  card: BoardCard | null;
}

export type FiveSlotBoard = [BoardSlot, BoardSlot, BoardSlot, BoardSlot, BoardSlot];

export interface PlayerState {
  id: PlayerId;
  hero: Hero;
  hp: number;
  maxHp: number;
  shield: number;
  /** Number of empty-deck fatigue draws suffered by this player (deals fatigueCount * 200 true damage) */
  fatigueCount: number;
  mana: number;
  maxMana: number;
  heroSkillUsedThisTurn: boolean;
  deck: CardInstance[];
  hand: CardInstance[];
  board: FiveSlotBoard;
  discardPile: CardInstance[];
  /** Card types played during the current turn (used for Chain combo conditions) */
  cardsPlayedThisTurn: CardType[];
  /** Temporary ATK buff applied to all friendly Attack cards this turn (e.g. Aero Active) */
  tempAtkBuffThisTurn: number;
  /** ATK debuff queued to take effect on this player's next turn (e.g. Umbra Active) */
  pendingAtkDebuffNextTurn: number;
  /** Active ATK debuff affecting this player's Attack cards during the current turn */
  activeAtkDebuffThisTurn: number;
}

export type CombatLogCategory =
  'system' | 'play' | 'combat' | 'combo' | 'trap' | 'skill' | 'sacrifice';

export interface CombatLogEntry {
  id: string;
  turn: number;
  actor: PlayerId;
  category: CombatLogCategory;
  message: string;
}

export interface EventBanner {
  id: string;
  type: 'trap' | 'combo' | 'skill';
  title: string;
  subtitle: string;
}

export type GamePhase = 'hero_select' | 'playing' | 'game_over';

export interface GameState {
  phase: GamePhase;
  turnNumber: number;
  activePlayer: PlayerId;
  winner: PlayerId | null;
  players: Record<PlayerId, PlayerState>;
  combatLog: CombatLogEntry[];
  lastEventBanner: EventBanner | null;
}
