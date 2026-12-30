import React, { Suspense, useEffect, useMemo, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { ContactShadows, Environment, Html } from '@react-three/drei';
import { Bloom, EffectComposer, Vignette } from '@react-three/postprocessing';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  getAdjacentSlots,
  getCardDisplayedHp,
  getCardStatBreakdown,
  getEffectiveAttack,
  getEffectiveDefense,
  type ActiveBuffLink,
  type CardStatBreakdown,
} from '../engine';
import type { HeroEquipmentSelection } from '../data/equipment';
import type { BoardCard, Card, GameState, PlayerId, SlotIndex } from '../types/game';
import { ArenaEnvironment } from './ArenaEnvironment';
import { ArenaVfx3D, type ArenaImpulseBus, type ArenaVfxItem } from './ArenaVfx3D';
import { Card3D } from './Card3D';
import { DiceRoll3D, type DiceRollState } from './DiceRoll3D';
import { HeroStandee25D } from './HeroStandee25D';
import { createRunicSlotTexture } from './textures';
import { ScenePerfMonitor } from './ScenePerfMonitor';

export interface ActiveLunge3D {
  owner: PlayerId;
  slotIndex: SlotIndex;
  mode: 'melee' | 'ranged';
  targetPos: [number, number, number];
  key: number;
}

export interface ActiveHitFlash3D {
  owner: PlayerId;
  slotIndex: SlotIndex;
  key: number;
}

export interface SlotFloatingText {
  id: string;
  label: string;
  tone: 'damage' | 'heal' | 'shield' | 'mana' | 'freeze';
}

export function getSlotWorldPosition(
  owner: PlayerId,
  slotIndex: SlotIndex
): [number, number, number] {
  const x = (slotIndex - 2) * 2.18;
  const z = owner === 'ai' ? -1.85 : 1.85;
  // Center Slot III (index 2) is raised on a sculpted obsidian step
  const y = slotIndex === 2 ? 0.115 : 0.04;
  return [x, y, z];
}

export function getHeroWorldPosition(
  owner: PlayerId,
  isPortrait = false
): [number, number, number] {
  if (owner === 'ai') return [0, 0.02, -5.12];
  // Desktop places Player Hero cleanly OUTSIDE the left board frame (-6.86) with clear gap from Slot I
  return isPortrait ? [-3.85, 0.02, 4.75] : [-8.35, 0.02, 1.35];
}

interface SlotComboHint {
  label: string;
}

function getSlotComboHint(
  state: GameState,
  card: Card | null,
  slotIndex: SlotIndex
): SlotComboHint | null {
  if (!card || card.isInstant) return null;
  const playerState = state.players.player;
  const board = playerState.board;
  const adjacent = getAdjacentSlots(slotIndex);

  if (card.comboEffect) {
    switch (card.comboEffect.kind) {
      case 'center_slot_multiplier':
        if (slotIndex === 2) return { label: 'CENTER ×2' };
        break;
      case 'edge_slot_bonus':
        if (slotIndex === 0 || slotIndex === 4) {
          return { label: `+${card.comboEffect.bonusAtk} ATK` };
        }
        break;
      case 'adjacent_atk_buff': {
        const hasAdjAtk = adjacent.some((n) => board[n].card?.card.type === 'attack');
        if (hasAdjAtk) return { label: `+${card.comboEffect.amount} ATK ข้างเคียง` };
        const hasAnyAtk = board.some((s) => s.card?.card.type === 'attack');
        if (!hasAnyAtk && slotIndex === 2) return { label: 'วางกลางบัฟ II & IV' };
        break;
      }
      case 'adjacent_def_buff': {
        if (adjacent.some((n) => board[n].card?.card.type === 'defense')) {
          return { label: `+${card.comboEffect.amount} DEF ข้างเคียง` };
        }
        break;
      }
      case 'cost_zero_after_types': {
        const triggered = card.comboEffect.requiredTypes.some((t) =>
          playerState.cardsPlayedThisTurn.includes(t)
        );
        if (triggered) return { label: '0 MANA!' };
        break;
      }
      case 'chain_atk_boost': {
        if (playerState.cardsPlayedThisTurn.length >= card.comboEffect.requiredCardsPlayed) {
          return { label: `+${card.comboEffect.bonusAtk} ATK!` };
        }
        break;
      }
      case 'detonate_own_trap': {
        if (board.some((s) => s.card?.card.type === 'trap' && s.card.isFaceDown)) {
          return { label: `จั่ว ${card.comboEffect.drawCards} + ${card.comboEffect.gainMana} MANA` };
        }
        break;
      }
    }
  }

  // Reverse synergy: hovering/selecting Attack or Defense next to an existing Altar or Linked Shield
  if (card.type === 'attack') {
    if (adjacent.some((n) => board[n].card?.card.comboEffect?.kind === 'adjacent_atk_buff')) {
      return { label: '+250 ATK (แท่นบูชา)' };
    }
  }
  if (card.type === 'defense') {
    if (adjacent.some((n) => board[n].card?.card.comboEffect?.kind === 'adjacent_def_buff')) {
      return { label: '+200 DEF (โล่ประสาน)' };
    }
  }

  return null;
}

function getNeighborBuffPreviewLabel(
  state: GameState,
  card: Card | null,
  slotIndex: SlotIndex
): string | null {
  if (!card?.comboEffect) return null;
  const board = state.players.player.board;
  const targetCard = board[slotIndex].card;
  if (!targetCard) return null;
  const emptyAdj = getAdjacentSlots(slotIndex).some((n) => board[n].card === null);
  if (!emptyAdj) return null;

  if (card.comboEffect.kind === 'adjacent_atk_buff' && targetCard.card.type === 'attack') {
    return `+${card.comboEffect.amount} ATK`;
  }
  if (card.comboEffect.kind === 'adjacent_def_buff' && targetCard.card.type === 'defense') {
    return `+${card.comboEffect.amount} DEF`;
  }
  return null;
}

interface CameraRigProps {
  impulseBus: React.MutableRefObject<ArenaImpulseBus>;
  diceZoomActive: boolean;
}

/**
 * Adaptive 3D Tabletop Camera framing all 5 slots + Left-Side Hero Pedestal + North AI Pedestal cleanly.
 * Reads camera shake directly from shared impulseBus ref (zero setState in useFrame).
 */
function TabletopCameraRig({ impulseBus, diceZoomActive }: CameraRigProps) {
  const { size } = useThree();

  useFrame(({ camera, pointer }, delta) => {
    const bus = impulseBus.current;
    if (bus.shakeEnergy > 0.001) {
      bus.shakeEnergy = Math.max(0, bus.shakeEnergy - delta * 3.8);
    }

    const aspect = size.width / Math.max(1, size.height);
    const isPortrait = aspect < 0.92;
    const isCompactLandscape = !isPortrait && size.width < 920;

    let baseX = -1.25;
    let baseY = 10.95;
    let baseZ = 11.45;
    let lookX = -1.05;
    let lookZ = -0.15;
    let targetFov = 46;

    if (isPortrait) {
      const portraitPull = Math.min(2.0, Math.max(1.22, 0.8 / Math.max(0.38, aspect)));
      baseX = 0;
      baseY = 13.0 * portraitPull;
      baseZ = 9.9 * portraitPull;
      lookX = 0;
      lookZ = 0.75;
      targetFov = 56;
    } else if (isCompactLandscape) {
      baseX = -0.35;
      baseY = 10.2;
      baseZ = 9.5;
      lookX = -0.3;
      lookZ = 0.25;
      targetFov = 47;
    }

    if (diceZoomActive) {
      baseX = 0;
      lookX = 0;
      baseY *= 0.74;
      baseZ *= 0.72;
      lookZ = 0.05;
    }

    const pCam = camera as THREE.PerspectiveCamera;
    if (Math.abs(pCam.fov - targetFov) > 0.1) {
      pCam.fov = THREE.MathUtils.lerp(pCam.fov, targetFov, Math.min(1, delta * 5));
      pCam.updateProjectionMatrix();
    }

    const jitterX = (Math.random() - 0.5) * bus.shakeEnergy * 0.48;
    const jitterY = (Math.random() - 0.5) * bus.shakeEnergy * 0.34;
    const parallaxScale = isPortrait ? 0.06 : 0.24;

    const targetX = baseX + pointer.x * parallaxScale + jitterX;
    const targetY = baseY + pointer.y * (parallaxScale * 0.45) + jitterY;

    camera.position.x = THREE.MathUtils.lerp(camera.position.x, targetX, Math.min(1, delta * 5.5));
    camera.position.y = THREE.MathUtils.lerp(camera.position.y, targetY, Math.min(1, delta * 5.5));
    camera.position.z = THREE.MathUtils.lerp(camera.position.z, baseZ, Math.min(1, delta * 5.5));
    camera.lookAt(lookX, -0.32, lookZ);
  });

  return null;
}

// Transparent high-contrast floating combat numerals with thick black text-shadow outline
const FLOAT_TONE_COLOR: Record<SlotFloatingText['tone'], string> = {
  damage: '#fff6c8',
  heal: '#6ee7b7',
  shield: '#7dd3fc',
  mana: '#67e8f9',
  freeze: '#bae6fd',
};

const FLOAT_TEXT_SHADOW =
  '0 3px 0 #000, -2px -2px 0 #000, 2px -2px 0 #000, -2px 2px 0 #000, 2px 2px 0 #000, 0 6px 16px rgba(0,0,0,0.95)';

let cachedSlotFrameGeo: THREE.BufferGeometry | null = null;
let cachedSlotFloorGeo: THREE.PlaneGeometry | null = null;
let cachedCenterStepGeo: THREE.BoxGeometry | null = null;
let cachedCenterGrooveGeo: THREE.BoxGeometry | null = null;

function getSharedSlotGeometries() {
  if (!cachedSlotFrameGeo) {
    const top = new THREE.BoxGeometry(1.92, 0.075, 0.085);
    top.translate(0, 0.042, -1.24);
    const bot = new THREE.BoxGeometry(1.92, 0.075, 0.085);
    bot.translate(0, 0.042, 1.24);
    const left = new THREE.BoxGeometry(0.085, 0.075, 2.56);
    left.translate(-0.918, 0.042, 0);
    const right = new THREE.BoxGeometry(0.085, 0.075, 2.56);
    right.translate(0.918, 0.042, 0);
    const merged = mergeGeometries([top, bot, left, right], false);
    top.dispose();
    bot.dispose();
    left.dispose();
    right.dispose();
    if (!merged) {
      throw new Error('Failed to merge card slot frame geometries');
    }
    cachedSlotFrameGeo = merged;
  }
  if (!cachedSlotFloorGeo) {
    cachedSlotFloorGeo = new THREE.PlaneGeometry(1.76, 2.42);
  }
  if (!cachedCenterStepGeo) {
    cachedCenterStepGeo = new THREE.BoxGeometry(1.98, 0.08, 2.66);
  }
  if (!cachedCenterGrooveGeo) {
    cachedCenterGrooveGeo = new THREE.BoxGeometry(2.06, 0.018, 2.74);
  }
  return {
    frameGeo: cachedSlotFrameGeo,
    floorGeo: cachedSlotFloorGeo,
    centerStepGeo: cachedCenterStepGeo,
    centerGrooveGeo: cachedCenterGrooveGeo,
  };
}

function CurvedEnergyBeam({
  from,
  to,
  color,
  height = 0.85,
  radius = 0.025,
  opacity = 0.45,
}: {
  from: [number, number, number];
  to: [number, number, number];
  color: string;
  height?: number;
  radius?: number;
  opacity?: number;
}) {
  const geo = useMemo(() => {
    const p0 = new THREE.Vector3(from[0], from[1] + 0.18, from[2]);
    const p2 = new THREE.Vector3(to[0], to[1] + 0.18, to[2]);
    const mid = new THREE.Vector3(
      (p0.x + p2.x) * 0.5,
      Math.max(p0.y, p2.y) + height,
      (p0.z + p2.z) * 0.5
    );
    const curve = new THREE.QuadraticBezierCurve3(p0, mid, p2);
    return new THREE.TubeGeometry(curve, 18, radius, 6, false);
  }, [from, to, height, radius]);

  useEffect(() => {
    return () => {
      geo.dispose();
    };
  }, [geo]);

  return (
    <mesh geometry={geo}>
      <meshBasicMaterial
        color={color}
        transparent
        opacity={opacity}
        blending={THREE.AdditiveBlending}
        depthWrite={false}
        toneMapped={false}
      />
    </mesh>
  );
}

interface BattleArena3DProps {
  state: GameState;
  playerEquipment?: HeroEquipmentSelection;
  selectedHandCard: Card | null;
  previewHandCard?: Card | null;
  synergyBoardSlots?: SlotIndex[];
  selectedAttackerSlot: SlotIndex | null;
  attackedSlotsThisTurn?: SlotIndex[];
  activeBuffLinks?: ActiveBuffLink[];
  validEnemyTargetSlots: SlotIndex[];
  canTargetEnemyHero: boolean;
  castingHero: PlayerId | null;
  turnPulseKeys?: Record<PlayerId, number>;
  activeLunge: ActiveLunge3D | null;
  impulseBus: React.MutableRefObject<ArenaImpulseBus>;
  vfxItems: ArenaVfxItem[];
  slotFloatingNumbers: Record<string, SlotFloatingText[]>;
  heroFloatingNumbers: Record<PlayerId, SlotFloatingText[]>;
  diceState: DiceRollState | null;
  isMobile: boolean;
  onSelectEmptyPlayerSlot: (slotIndex: SlotIndex) => void;
  onSelectPlayerBoardCard: (slotIndex: SlotIndex) => void;
  onBlockedCardClick?: (reason: string) => void;
  onSelectEnemyBoardSlot: (slotIndex: SlotIndex) => void;
  onClickEnemyHero3D: () => void;
  onBackgroundClick?: () => void;
  onHoverBoardCard: (
    info: {
      owner: PlayerId;
      slotIndex: SlotIndex;
      boardCard: BoardCard;
      effectiveAtk: number;
      effectiveDef: number;
      displayedHp: number;
      statBreakdown?: CardStatBreakdown;
    } | null
  ) => void;
  onPinBoardCard: (info: {
    owner: PlayerId;
    slotIndex: SlotIndex;
    boardCard: BoardCard;
    effectiveAtk: number;
    effectiveDef: number;
    displayedHp: number;
    statBreakdown?: CardStatBreakdown;
  }) => void;
  onTapBoardCardMobile: (info: {
    owner: PlayerId;
    slotIndex: SlotIndex;
    boardCard: BoardCard;
    effectiveAtk: number;
    effectiveDef: number;
    displayedHp: number;
    statBreakdown?: CardStatBreakdown;
  }) => void;
}

function ArenaContent(props: BattleArena3DProps) {
  const {
    state,
    selectedHandCard,
    previewHandCard = null,
    synergyBoardSlots = [],
    selectedAttackerSlot,
    attackedSlotsThisTurn = [],
    activeBuffLinks = [],
    validEnemyTargetSlots,
    canTargetEnemyHero,
    castingHero,
    turnPulseKeys,
    activeLunge,
    impulseBus,
    slotFloatingNumbers,
    heroFloatingNumbers,
    isMobile,
    onSelectEmptyPlayerSlot,
    onSelectPlayerBoardCard,
    onBlockedCardClick,
    onSelectEnemyBoardSlot,
    onClickEnemyHero3D,
    onHoverBoardCard,
    onPinBoardCard,
    onTapBoardCardMobile,
  } = props;

  const { size } = useThree();
  const isPortrait = size.width / Math.max(1, size.height) < 0.92;
  const [hoveredEnemyTarget, setHoveredEnemyTarget] = useState<
    { kind: 'hero' } | { kind: 'slot'; slotIndex: SlotIndex } | null
  >(null);

  useEffect(() => {
    if (selectedAttackerSlot === null) {
      setHoveredEnemyTarget(null);
    }
  }, [selectedAttackerSlot]);

  const slotTextures = useMemo(() => [0, 1, 2, 3, 4].map((i) => createRunicSlotTexture(i)), []);
  const slotGeos = useMemo(() => getSharedSlotGeometries(), []);

  const isPlayerTurn = state.activePlayer === 'player' && state.phase === 'playing';
  const activeHintCard = selectedHandCard ?? previewHandCard;
  const canPlaceSelectedCard =
    isPlayerTurn && selectedHandCard !== null && !selectedHandCard.isInstant;
  const canPreviewPlacement = isPlayerTurn && activeHintCard !== null && !activeHintCard.isInstant;

  const aiHeroPos = getHeroWorldPosition('ai', isPortrait);
  const playerHeroPos = getHeroWorldPosition('player', isPortrait);

  const renderRow = (owner: PlayerId) => {
    const board = state.players[owner].board;

    return board.map((slot) => {
      const pos = getSlotWorldPosition(owner, slot.slotIndex);
      const isCenter = slot.slotIndex === 2;
      const baseElevation = isCenter ? 0.075 : 0;

      const boardCard = slot.card;
      const isEmpty = boardCard === null;
      const highlightPlacement = owner === 'player' && canPlaceSelectedCard && isEmpty;
      const comboHint =
        owner === 'player' && canPreviewPlacement && isEmpty
          ? getSlotComboHint(state, activeHintCard, slot.slotIndex)
          : null;
      const neighborBuffLabel =
        owner === 'player' && canPreviewPlacement && !isEmpty
          ? getNeighborBuffPreviewLabel(state, activeHintCard, slot.slotIndex)
          : null;
      const isSynergyPartnerSlot =
        owner === 'player' && !isEmpty && synergyBoardSlots.includes(slot.slotIndex);
      const comboPreview = comboHint !== null;
      const isEnemyTarget = owner === 'ai' && validEnemyTargetSlots.includes(slot.slotIndex);
      const isSelectedAttacker = owner === 'player' && selectedAttackerSlot === slot.slotIndex;
      const canThisAttack =
        owner === 'player' &&
        isPlayerTurn &&
        boardCard !== null &&
        boardCard.card.type === 'attack' &&
        boardCard.canAttack &&
        boardCard.frozenTurns === 0;
      const isLunging = activeLunge?.owner === owner && activeLunge.slotIndex === slot.slotIndex;

      const effAtk = boardCard ? getEffectiveAttack(state, owner, slot.slotIndex) : 0;
      const effDef = boardCard ? getEffectiveDefense(state, owner, slot.slotIndex) : 0;
      const dispHp = boardCard ? getCardDisplayedHp(state, owner, slot.slotIndex) : 0;
      const statBreakdown = boardCard
        ? getCardStatBreakdown(state, owner, slot.slotIndex)
        : undefined;
      const hasAttackedThisTurn =
        owner === 'player' && attackedSlotsThisTurn.includes(slot.slotIndex);
      const floatKey = `${owner}_${slot.slotIndex}`;
      const floats = slotFloatingNumbers[floatKey] ?? [];

      const frameColor = comboPreview
        ? '#facc15'
        : isSynergyPartnerSlot
          ? '#38bdf8'
          : neighborBuffLabel
            ? '#4ade80'
            : highlightPlacement
              ? '#f4c752'
              : isEnemyTarget
                ? '#f43f5e'
                : isCenter
                  ? '#d4a644'
                  : '#9a7532';

      const frameEmissive = comboPreview
        ? '#eab308'
        : isSynergyPartnerSlot
          ? '#0ea5e9'
          : neighborBuffLabel
            ? '#22c55e'
            : highlightPlacement
              ? '#d97706'
              : isEnemyTarget
                ? '#e11d48'
                : isCenter
                  ? '#b47412'
                  : '#000000';

      const frameEmissiveIntensity = comboPreview
        ? 1.85
        : isSynergyPartnerSlot
          ? 1.7
          : neighborBuffLabel
            ? 1.5
            : highlightPlacement
              ? 1.15
              : isEnemyTarget
                ? 1.35
                : isCenter
                  ? 0.6
                  : 0;

      return (
        <group key={`${owner}-${slot.slotIndex}`}>
          {/* 3D Recessed Socket Well + Beveled Raised Metallic Rim (Center III elevated + glowing groove) */}
          <group position={[pos[0], baseElevation, pos[2]]}>
            {/* Elevated Warm Sandstone Step + Glowing Floor Groove for CENTER x2 (Slot III) */}
            {isCenter && (
              <>
                <mesh
                  geometry={slotGeos.centerStepGeo}
                  position={[0, -0.04, 0]}
                  castShadow
                  receiveShadow
                >
                  <meshStandardMaterial color="#a68e6e" roughness={0.86} metalness={0.08} />
                </mesh>
                {/* Luminous floor groove ringing the base of Center Slot III */}
                <mesh geometry={slotGeos.centerGrooveGeo} position={[0, -0.068, 0]}>
                  <meshStandardMaterial
                    color="#fbbf24"
                    emissive="#f59e0b"
                    emissiveIntensity={2.1}
                    toneMapped={false}
                  />
                </mesh>
              </>
            )}

            {/* Recessed Runic Socket Floor */}
            <mesh
              geometry={slotGeos.floorGeo}
              position={[0, 0.008, 0]}
              rotation={[-Math.PI / 2, 0, 0]}
              receiveShadow
              onClick={(e) => {
                e.stopPropagation();
                if (highlightPlacement) {
                  onSelectEmptyPlayerSlot(slot.slotIndex);
                }
              }}
              onPointerOver={(e) => {
                if (highlightPlacement) {
                  e.stopPropagation();
                  document.body.style.cursor = 'pointer';
                }
              }}
              onPointerOut={() => {
                if (highlightPlacement) {
                  document.body.style.cursor = 'auto';
                }
              }}
            >
              <meshStandardMaterial
                map={slotTextures[slot.slotIndex]}
                roughness={0.72}
                metalness={0.28}
                emissive={
                  comboPreview
                    ? '#22c55e'
                    : highlightPlacement
                      ? '#d98a1e'
                      : isEnemyTarget
                        ? '#e11d48'
                        : isCenter
                          ? '#7a4d10'
                          : '#000000'
                }
                emissiveIntensity={
                  comboPreview
                    ? 0.55
                    : highlightPlacement
                      ? 0.38
                      : isEnemyTarget
                        ? 0.45
                        : isCenter
                          ? 0.22
                          : 0
                }
              />
            </mesh>

            {/* Merged 4-Bar Raised Beveled Metallic Frame (1 draw call per slot instead of 4!) */}
            <mesh geometry={slotGeos.frameGeo} receiveShadow>
              <meshStandardMaterial
                color={frameColor}
                roughness={0.28}
                metalness={0.88}
                emissive={frameEmissive}
                emissiveIntensity={frameEmissiveIntensity}
              />
            </mesh>

            {comboHint && (
              <Html
                position={[0, 0.34, 0]}
                center
                distanceFactor={10.5}
                style={{ pointerEvents: 'none' }}
              >
                <div className="pointer-events-none whitespace-nowrap rounded-full border border-[#fde047] bg-[#2c1f06]/95 px-2.5 py-0.5 text-[11px] font-black tracking-wide text-[#fef08a] shadow-[0_6px_16px_rgba(0,0,0,0.85)]">
                  {comboHint.label}
                </div>
              </Html>
            )}

            {(neighborBuffLabel || isSynergyPartnerSlot) && (
              <Html
                position={[0, 0.72, 0]}
                center
                distanceFactor={10.5}
                style={{ pointerEvents: 'none' }}
              >
                <div
                  className={`pointer-events-none whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-black tracking-wide shadow-[0_6px_16px_rgba(0,0,0,0.85)] ${
                    neighborBuffLabel
                      ? 'border-emerald-400 bg-[#07291b]/95 text-emerald-200'
                      : 'border-[#38bdf8] bg-[#082f49]/95 text-[#bae6fd]'
                  }`}
                >
                  {neighborBuffLabel ?? 'คู่คอมโบ'}
                </div>
              </Html>
            )}
          </group>

          {/* Physical 3D Card Slab */}
          {boardCard && (
            <Card3D
              boardCard={boardCard}
              position={pos}
              owner={owner}
              effectiveAtk={effAtk}
              effectiveDef={effDef}
              displayedHp={dispHp}
              isSelected={isSelectedAttacker}
              canAttack={canThisAttack}
              hasAttackedThisTurn={hasAttackedThisTurn}
              isPlayerTurn={isPlayerTurn}
              isValidTarget={isEnemyTarget}
              isLunging={isLunging}
              lungeMode={isLunging ? (activeLunge?.mode ?? 'melee') : 'melee'}
              lungeTargetPos={isLunging ? (activeLunge?.targetPos ?? null) : null}
              lungeKey={isLunging ? (activeLunge?.key ?? 0) : 0}
              impulseBus={impulseBus}
              onClick={() => {
                if (isEnemyTarget) {
                  onSelectEnemyBoardSlot(slot.slotIndex);
                  return;
                }
                if (owner === 'player' && canThisAttack) {
                  onSelectPlayerBoardCard(slot.slotIndex);
                  if (isMobile) {
                    onTapBoardCardMobile({
                      owner,
                      slotIndex: slot.slotIndex,
                      boardCard,
                      effectiveAtk: effAtk,
                      effectiveDef: effDef,
                      displayedHp: dispHp,
                      statBreakdown,
                    });
                  }
                  return;
                }
                if (owner === 'player' && onBlockedCardClick) {
                  if (!isPlayerTurn) {
                    onBlockedCardClick('ยังไม่ใช่เทิร์นของคุณ');
                  } else if (boardCard.frozenTurns > 0) {
                    onBlockedCardClick('การ์ดนี้ถูกแช่แข็งอยู่ (โจมตีไม่ได้ในเทิร์นนี้)');
                  } else if (boardCard.card.type === 'attack' && !boardCard.canAttack) {
                    onBlockedCardClick(
                      hasAttackedThisTurn
                        ? 'การ์ดนี้โจมตีไปแล้วในเทิร์นนี้'
                        : 'การ์ดเพิ่งลงสนาม จะโจมตีได้ในเทิร์นถัดไป'
                    );
                  } else if (boardCard.card.type !== 'attack') {
                    onBlockedCardClick('การ์ดประเภทนี้ไม่สามารถสั่งโจมตีได้');
                  }
                }
                if (isMobile && !(owner === 'ai' && boardCard.isFaceDown)) {
                  onTapBoardCardMobile({
                    owner,
                    slotIndex: slot.slotIndex,
                    boardCard,
                    effectiveAtk: effAtk,
                    effectiveDef: effDef,
                    displayedHp: dispHp,
                    statBreakdown,
                  });
                } else if (!isMobile && !(owner === 'ai' && boardCard.isFaceDown)) {
                  // Clicking any non-attacking card on desktop pins its Inspect/Sacrifice panel cleanly
                  onPinBoardCard({
                    owner,
                    slotIndex: slot.slotIndex,
                    boardCard,
                    effectiveAtk: effAtk,
                    effectiveDef: effDef,
                    displayedHp: dispHp,
                    statBreakdown,
                  });
                }
              }}
              onPinInspect={() =>
                onPinBoardCard({
                  owner,
                  slotIndex: slot.slotIndex,
                  boardCard,
                  effectiveAtk: effAtk,
                  effectiveDef: effDef,
                  displayedHp: dispHp,
                  statBreakdown,
                })
              }
              onHoverChange={(hovering) => {
                if (isMobile) return;
                if (owner === 'ai' && isEnemyTarget) {
                  setHoveredEnemyTarget(
                    hovering ? { kind: 'slot', slotIndex: slot.slotIndex } : null
                  );
                }
                if (hovering) {
                  if (owner === 'ai' && boardCard.isFaceDown) return;
                  onHoverBoardCard({
                    owner,
                    slotIndex: slot.slotIndex,
                    boardCard,
                    effectiveAtk: effAtk,
                    effectiveDef: effDef,
                    displayedHp: dispHp,
                    statBreakdown,
                  });
                } else {
                  onHoverBoardCard(null);
                }
              }}
            />
          )}

          {/* 3D-Projected Floating Combat Numbers (large transparent white/gold with thick black outline) */}
          {floats.length > 0 && (
            <Html
              position={[pos[0], 1.25, pos[2]]}
              center
              distanceFactor={10}
              style={{ pointerEvents: 'none' }}
            >
              <div className="pointer-events-none flex flex-col items-center gap-0.5">
                {floats.map((f) => (
                  <div
                    key={f.id}
                    style={{
                      color:
                        f.tone === 'damage' && f.label.length >= 5
                          ? '#fde047'
                          : FLOAT_TONE_COLOR[f.tone],
                      textShadow: FLOAT_TEXT_SHADOW,
                    }}
                    className="animate-float-3d font-display text-3xl sm:text-4xl font-black tracking-tight whitespace-nowrap"
                  >
                    {f.label}
                  </div>
                ))}
              </div>
            </Html>
          )}
        </group>
      );
    });
  };

  return (
    <group>
      <ArenaEnvironment
        playerElement={state.players.player.hero.element}
        aiElement={state.players.ai.hero.element}
        playerHeroPos={playerHeroPos}
        aiHeroPos={aiHeroPos}
      />

      {/* AI 2.5D Hero Standee on North Obsidian Dais + 3D Floating Damage/Heal */}
      <group position={aiHeroPos}>
        <HeroStandee25D
          heroId={state.players.ai.hero.id}
          element={state.players.ai.hero.element}
          ownerId="ai"
          impulseBus={impulseBus}
          height={isPortrait ? 2.0 : 2.4}
          billboard
          showBattleAura
          isChargingSkill={castingHero === 'ai'}
          turnPulseKey={turnPulseKeys?.ai ?? 0}
          matchOutcome={
            state.phase === 'game_over' ? (state.winner === 'ai' ? 'victory' : 'defeat') : null
          }
          isTargetable={canTargetEnemyHero}
          isMobile={isMobile}
          onHoverChange={(hovering) => {
            if (!isMobile && canTargetEnemyHero) {
              setHoveredEnemyTarget(hovering ? { kind: 'hero' } : null);
            }
          }}
          onClick={
            canTargetEnemyHero
              ? onClickEnemyHero3D
              : selectedAttackerSlot !== null
                ? () =>
                    onBlockedCardClick?.(
                      'ต้องกำจัดการ์ดโจมตี/ป้องกันบนสนามศัตรูก่อน จึงจะโจมตีฮีโร่ได้'
                    )
                : undefined
          }
        />
        <ContactShadows
          frames={1}
          position={[0, 0.01, 0]}
          opacity={0.72}
          scale={3.2}
          blur={1.8}
          far={2.4}
        />
        {canTargetEnemyHero && (
          <Html
            position={[0, 2.25, 0]}
            center
            distanceFactor={10.5}
            style={{ pointerEvents: 'none' }}
          >
            <div className="pointer-events-none animate-pulse whitespace-nowrap rounded-full border border-[#fda4af] bg-[#9f1239]/95 px-2.5 py-0.5 text-[11px] font-black text-white shadow-[0_4px_16px_rgba(225,29,72,0.9)]">
              แตะเพื่อโจมตีฮีโร่
            </div>
          </Html>
        )}
        {heroFloatingNumbers.ai.length > 0 && (
          <Html
            position={[0, 2.55, 0]}
            center
            distanceFactor={10}
            style={{ pointerEvents: 'none' }}
          >
            <div className="pointer-events-none flex flex-col items-center gap-0.5">
              {heroFloatingNumbers.ai.map((f) => (
                <div
                  key={f.id}
                  style={{
                    color:
                      f.tone === 'damage' && f.label.length >= 5
                        ? '#fde047'
                        : FLOAT_TONE_COLOR[f.tone],
                    textShadow: FLOAT_TEXT_SHADOW,
                  }}
                  className="animate-float-3d font-display text-3xl sm:text-4xl font-black tracking-tight whitespace-nowrap"
                >
                  {f.label}
                </div>
              ))}
            </div>
          </Html>
        )}
      </group>

      {/* Player 2.5D Hero Standee on Dedicated Left-Side Obsidian Dais + 3D Floating Damage/Heal */}
      <group position={playerHeroPos}>
        <HeroStandee25D
          heroId={state.players.player.hero.id}
          element={state.players.player.hero.element}
          ownerId="player"
          impulseBus={impulseBus}
          height={isPortrait ? 2.0 : 2.5}
          billboard
          showBattleAura
          isChargingSkill={castingHero === 'player'}
          turnPulseKey={turnPulseKeys?.player ?? 0}
          matchOutcome={
            state.phase === 'game_over' ? (state.winner === 'player' ? 'victory' : 'defeat') : null
          }
          isMobile={isMobile}
        />
        <ContactShadows
          frames={1}
          position={[0, 0.01, 0]}
          opacity={0.72}
          scale={3.2}
          blur={1.8}
          far={2.4}
        />
        {heroFloatingNumbers.player.length > 0 && (
          <Html
            position={[0, 2.55, 0]}
            center
            distanceFactor={10}
            style={{ pointerEvents: 'none' }}
          >
            <div className="pointer-events-none flex flex-col items-center gap-0.5">
              {heroFloatingNumbers.player.map((f) => (
                <div
                  key={f.id}
                  style={{
                    color:
                      f.tone === 'damage' && f.label.length >= 5
                        ? '#fde047'
                        : FLOAT_TONE_COLOR[f.tone],
                    textShadow: FLOAT_TEXT_SHADOW,
                  }}
                  className="animate-float-3d font-display text-3xl sm:text-4xl font-black tracking-tight whitespace-nowrap"
                >
                  {f.label}
                </div>
              ))}
            </div>
          </Html>
        )}
      </group>

      {renderRow('ai')}
      {renderRow('player')}

      {/* 3D Curved Buff Link Beams (hidden during attack targeting; thin & translucent) */}
      {selectedAttackerSlot === null &&
        activeBuffLinks.map((link, idx) => (
          <CurvedEnergyBeam
            key={`${link.owner}_${link.fromSlot}_${link.toSlot}_${idx}`}
            from={getSlotWorldPosition(link.owner, link.fromSlot)}
            to={getSlotWorldPosition(link.owner, link.toSlot)}
            color={link.kind === 'atk' ? '#fbbf24' : '#38bdf8'}
            height={0.72}
            radius={0.025}
            opacity={0.45}
          />
        ))}

      {/* Single 3D Aiming Arc ONLY toward the currently hovered valid enemy target (never all at once!) */}
      {selectedAttackerSlot !== null &&
        hoveredEnemyTarget &&
        (hoveredEnemyTarget.kind === 'slot' &&
        validEnemyTargetSlots.includes(hoveredEnemyTarget.slotIndex) ? (
          <CurvedEnergyBeam
            from={getSlotWorldPosition('player', selectedAttackerSlot)}
            to={getSlotWorldPosition('ai', hoveredEnemyTarget.slotIndex)}
            color="#fb7185"
            height={1.05}
            radius={0.032}
            opacity={0.82}
          />
        ) : hoveredEnemyTarget.kind === 'hero' && canTargetEnemyHero ? (
          <CurvedEnergyBeam
            from={getSlotWorldPosition('player', selectedAttackerSlot)}
            to={[aiHeroPos[0], aiHeroPos[1] + 0.85, aiHeroPos[2]]}
            color="#f43f5e"
            height={1.3}
            radius={0.035}
            opacity={0.85}
          />
        ) : null)}
    </group>
  );
}

export const BattleArena3D: React.FC<BattleArena3DProps> = (props) => {
  return (
    <div className="fixed inset-0 z-0 h-screen w-screen bg-[#100b08]">
      <Canvas
        shadows
        dpr={[1, 1.5]}
        camera={{ position: [-1.25, 10.95, 11.45], fov: 46, near: 0.1, far: 75 }}
        onPointerMissed={() => props.onBackgroundClick?.()}
        gl={{
          powerPreference: 'high-performance',
          antialias: !props.isMobile,
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.0,
        }}
      >
        <TabletopCameraRig
          impulseBus={props.impulseBus}
          diceZoomActive={props.diceState !== null && props.diceState.phase !== 'ready'}
        />
        <Suspense fallback={null}>
          <Environment files="/hdri/twilight.hdr" environmentIntensity={0.5} />
          <ArenaContent {...props} />
        </Suspense>
        {props.diceState && <DiceRoll3D diceState={props.diceState} />}
        <ArenaVfx3D items={props.vfxItems} impulseBus={props.impulseBus} />
        {/* Desktop-only Selective Bloom + Vignette (disabled on mobile to maintain 60fps) */}
        {!props.isMobile && (
          <EffectComposer multisampling={0}>
            <Bloom mipmapBlur luminanceThreshold={1.0} intensity={0.75} />
            <Vignette darkness={0.62} />
          </EffectComposer>
        )}
        <ScenePerfMonitor style={{ left: 320 }} />
      </Canvas>
    </div>
  );
};
