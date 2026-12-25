import { GAME_CONFIG, type Hero, type HeroId } from '../types/game';

export const HEROES: readonly Hero[] = [
  {
    id: 'ignis',
    name: 'Ignis',
    title: 'จอมทัพเพลิงผลาญ',
    element: 'fire',
    elementLabel: 'ไฟ',
    icon: '🔥',
    artUrl: '/art/hero-ignis.jpg',
    playstyle: 'สายบุก',
    accentColor: '#ef4444',
    maxHp: GAME_CONFIG.INITIAL_HERO_HP,
    passiveName: 'เปลวไฟโหมกระหน่ำ',
    passiveDescription: 'การ์ดโจมตีฝั่งเราทั้งหมดได้รับ +100 ATK',
    passiveEffect: {
      kind: 'ally_attack_atk_bonus',
      amount: 100,
    },
    activeName: 'หอกเพลิงพิฆาต',
    activeDescription: 'ยิงไฟ 400 DMG ใส่การ์ดศัตรู 1 ใบ หรือฮีโร่ศัตรู',
    activeManaCost: GAME_CONFIG.HERO_SKILL_MANA_COST,
    activeTargetType: 'enemy_card_or_hero',
    activeEffect: {
      kind: 'deal_damage_card_or_hero',
      damage: 400,
    },
  },
  {
    id: 'marina',
    name: 'Marina',
    title: 'ราชินีวารีเยือกแข็ง',
    element: 'water',
    elementLabel: 'น้ำ',
    icon: '💧',
    artUrl: '/art/hero-marina.jpg',
    playstyle: 'สายคุม/ฟื้นฟู',
    accentColor: '#38bdf8',
    maxHp: GAME_CONFIG.INITIAL_HERO_HP,
    passiveName: 'กระแสน้ำเยียวยา',
    passiveDescription: 'จบเทิร์นฟื้นฟู 100 HP ให้ฮีโร่หลัก',
    passiveEffect: {
      kind: 'end_turn_heal',
      amount: 100,
    },
    activeName: 'คลื่นเยือกแข็ง',
    activeDescription: 'แช่แข็งการ์ดโจมตีศัตรู 1 ใบ (ห้ามตี 1 เทิร์น) และฟื้นฟู 200 HP',
    activeManaCost: GAME_CONFIG.HERO_SKILL_MANA_COST,
    activeTargetType: 'enemy_attack_card_optional',
    activeEffect: {
      kind: 'freeze_enemy_attack_and_heal',
      freezeTurns: 1,
      healAmount: 200,
    },
  },
  {
    id: 'terra',
    name: 'Terra',
    title: 'ปราการศิลาไร้พ่าย',
    element: 'earth',
    elementLabel: 'ดิน',
    icon: '🪨',
    artUrl: '/art/hero-terra.jpg',
    playstyle: 'สายเกราะ',
    accentColor: '#f59e0b',
    maxHp: GAME_CONFIG.INITIAL_HERO_HP,
    passiveName: 'รากฐานหินผา',
    passiveDescription: 'การ์ดป้องกันฝั่งเราทั้งหมดได้รับ +150 DEF',
    passiveEffect: {
      kind: 'ally_defense_def_bonus',
      amount: 150,
    },
    activeName: 'เกราะปฐพี',
    activeDescription: 'เพิ่มเกราะ +450 Shield ให้ฮีโร่หลักทันที',
    activeManaCost: GAME_CONFIG.HERO_SKILL_MANA_COST,
    activeTargetType: 'none',
    activeEffect: {
      kind: 'gain_hero_shield',
      shieldAmount: 450,
    },
  },
  {
    id: 'aero',
    name: 'Aero',
    title: 'พายุคลั่งสายลม',
    element: 'wind',
    elementLabel: 'ลม',
    icon: '🌪️',
    artUrl: '/art/hero-aero.jpg',
    playstyle: 'สายจั่ว/คอมโบ',
    accentColor: '#10b981',
    maxHp: GAME_CONFIG.INITIAL_HERO_HP,
    passiveName: 'สายลมนำทาง',
    passiveDescription: 'เริ่มเกมจั่วการ์ดเพิ่ม +1 ใบ',
    passiveEffect: {
      kind: 'opening_extra_draw',
      amount: 1,
    },
    activeName: 'วายุเร่งจังหวะ',
    activeDescription: 'จั่วการ์ด 2 ใบ และเพิ่ม +150 ATK ให้การ์ดโจมตีทุกใบเทิร์นนี้',
    activeManaCost: GAME_CONFIG.HERO_SKILL_MANA_COST,
    activeTargetType: 'none',
    activeEffect: {
      kind: 'draw_and_temp_atk_buff',
      drawCards: 2,
      atkBonus: 150,
    },
  },
  {
    id: 'umbra',
    name: 'Umbra',
    title: 'เงาจอมบงการ',
    element: 'dark',
    elementLabel: 'มืด',
    icon: '🌑',
    artUrl: '/art/hero-umbra.jpg',
    playstyle: 'สายกับดัก/ป่วน',
    accentColor: '#a855f7',
    maxHp: GAME_CONFIG.INITIAL_HERO_HP,
    passiveName: 'คำสาปเงาลวง',
    passiveDescription: 'เมื่อกับดักฝั่งเราทำงาน ยิง 150 DMG ใส่ฮีโร่ศัตรูทันที',
    passiveEffect: {
      kind: 'trap_trigger_hero_damage',
      amount: 150,
    },
    activeName: 'ม่านอับแสง',
    activeDescription: 'ลด ATK การ์ดศัตรูทุกใบ -200 เทิร์นหน้า และทำลายการ์ดบัฟศัตรู 1 ใบ',
    activeManaCost: GAME_CONFIG.HERO_SKILL_MANA_COST,
    activeTargetType: 'enemy_buff_card_optional',
    activeEffect: {
      kind: 'debuff_enemy_atk_and_destroy_buff',
      atkReduction: 200,
      destroyBuffCount: 1,
    },
  },
] as const;

export const HERO_MAP: Readonly<Record<HeroId, Hero>> = HEROES.reduce(
  (acc, hero) => {
    acc[hero.id] = hero;
    return acc;
  },
  {} as Record<HeroId, Hero>
);

export function getHeroById(id: HeroId): Hero {
  return HERO_MAP[id];
}
