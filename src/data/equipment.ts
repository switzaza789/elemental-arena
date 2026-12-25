import type { HeroId } from '../types/game';

export type WeaponSocketName = 'socket_weapon_r' | 'socket_weapon_l';

export interface HeroSkinAsset {
  id: string;
  heroId: HeroId;
  name: string;
  bodyModelUrl: string;
  /** Optional integrated armor attachment URL for base bodies that mount pauldrons separately */
  integratedArmorUrl?: string;
  rarity: 'common' | 'rare' | 'legendary';
}

export interface WeaponAsset {
  id: string;
  name: string;
  modelUrl: string;
  socketName: WeaponSocketName;
  /** Optional dual-wield secondary socket */
  offhandSocketName?: WeaponSocketName;
  /** Fine-tuned mount rotation [rx, ry, rz] in radians (ensures blade/head faces forward) */
  mountRotation?: [number, number, number];
  rarity: 'common' | 'rare' | 'legendary';
}

export interface HeroEquipmentSelection {
  skinId: string;
  weaponId: string | null;
}

/**
 * 2-Slot Marketplace Catalog (LoL / Valorant Architecture):
 *   Slot 1: Full-Body Hero Skin (.glb)
 *   Slot 2: Swappable Weapon (.glb) mounted onto Blender socket_weapon_r / socket_weapon_l
 */
export const HERO_SKINS: Readonly<Record<string, HeroSkinAsset>> = {
  skin_ignis_obsidian: {
    id: 'skin_ignis_obsidian',
    heroId: 'ignis',
    name: 'จอมทัพศิลาเพลิง (Obsidian)',
    bodyModelUrl: '/models/heroes/ignis.glb',
    integratedArmorUrl: '/models/equipment/armor-ignis.glb',
    rarity: 'rare',
  },
  skin_ignis_solar: {
    id: 'skin_ignis_solar',
    heroId: 'ignis',
    name: 'จักรพรรดิสุริยะ (Solar Gold)',
    bodyModelUrl: '/models/heroes/ignis-solar.glb',
    rarity: 'legendary',
  },
  skin_marina_default: {
    id: 'skin_marina_default',
    heroId: 'marina',
    name: 'ราชินีวารีเยือกแข็ง',
    bodyModelUrl: '/models/heroes/marina.glb',
    integratedArmorUrl: '/models/equipment/armor-marina.glb',
    rarity: 'rare',
  },
  skin_terra_default: {
    id: 'skin_terra_default',
    heroId: 'terra',
    name: 'ปราการศิลาไร้พ่าย',
    bodyModelUrl: '/models/heroes/terra.glb',
    integratedArmorUrl: '/models/equipment/armor-terra.glb',
    rarity: 'rare',
  },
  skin_aero_default: {
    id: 'skin_aero_default',
    heroId: 'aero',
    name: 'พายุคลั่งสายลม',
    bodyModelUrl: '/models/heroes/aero.glb',
    integratedArmorUrl: '/models/equipment/armor-aero.glb',
    rarity: 'rare',
  },
  skin_umbra_default: {
    id: 'skin_umbra_default',
    heroId: 'umbra',
    name: 'เงาจอมบงการ',
    bodyModelUrl: '/models/heroes/umbra.glb',
    integratedArmorUrl: '/models/equipment/armor-umbra.glb',
    rarity: 'rare',
  },
};

export const WEAPON_CATALOG: Readonly<Record<string, WeaponAsset>> = {
  weapon_ignis_halberd: {
    id: 'weapon_ignis_halberd',
    name: 'หอกขวานเพลิง',
    modelUrl: '/models/equipment/weapon-ignis.glb',
    socketName: 'socket_weapon_r',
    rarity: 'legendary',
  },
  weapon_ignis_greatsword: {
    id: 'weapon_ignis_greatsword',
    name: 'ดาบใหญ่สุริยะ',
    modelUrl: '/models/equipment/weapon-ignis-greatsword.glb',
    socketName: 'socket_weapon_r',
    rarity: 'legendary',
  },
  weapon_marina_staff: {
    id: 'weapon_marina_staff',
    name: 'คทาตรีศูลน้ำแข็ง',
    modelUrl: '/models/equipment/weapon-marina.glb',
    socketName: 'socket_weapon_r',
    rarity: 'legendary',
  },
  weapon_terra_shield: {
    id: 'weapon_terra_shield',
    name: 'โล่ปราการศิลา',
    modelUrl: '/models/equipment/weapon-terra.glb',
    socketName: 'socket_weapon_l',
    rarity: 'legendary',
  },
  weapon_aero_sabers: {
    id: 'weapon_aero_sabers',
    name: 'ดาบคู่วายุ',
    modelUrl: '/models/equipment/weapon-aero.glb',
    socketName: 'socket_weapon_r',
    offhandSocketName: 'socket_weapon_l',
    rarity: 'legendary',
  },
  weapon_umbra_daggers: {
    id: 'weapon_umbra_daggers',
    name: 'มีดคู่เงามืด',
    modelUrl: '/models/equipment/weapon-umbra.glb',
    socketName: 'socket_weapon_r',
    offhandSocketName: 'socket_weapon_l',
    rarity: 'legendary',
  },
};

export const DEFAULT_HERO_EQUIPMENT: Readonly<Record<HeroId, HeroEquipmentSelection>> = {
  ignis: { skinId: 'skin_ignis_obsidian', weaponId: 'weapon_ignis_halberd' },
  marina: { skinId: 'skin_marina_default', weaponId: 'weapon_marina_staff' },
  terra: { skinId: 'skin_terra_default', weaponId: 'weapon_terra_shield' },
  aero: { skinId: 'skin_aero_default', weaponId: 'weapon_aero_sabers' },
  umbra: { skinId: 'skin_umbra_default', weaponId: 'weapon_umbra_daggers' },
};

export function getSkinsForHero(heroId: HeroId): HeroSkinAsset[] {
  return Object.values(HERO_SKINS).filter((s) => s.heroId === heroId);
}

export const ALL_WEAPONS: readonly WeaponAsset[] = Object.values(WEAPON_CATALOG);
