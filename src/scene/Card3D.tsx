import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BoardCard, PlayerId } from '../types/game';
import type { ArenaImpulseBus } from './ArenaVfx3D';
import { getCachedCardTexture } from './cardTextureCache';
import { SoftEmberParticles } from './ElementalAuraShader';

let cachedFrozenShardsGeo: THREE.BufferGeometry | null = null;

/**
 * Merged 6-crystal low-poly 3D ice shard cluster ringing a frozen card (~120 tris, 1 draw call).
 */
function getFrozenShardsGeometry(): THREE.BufferGeometry {
  if (cachedFrozenShardsGeo) return cachedFrozenShardsGeo;
  const specs: Array<{ pos: [number, number, number]; rot: [number, number, number]; r: number; h: number }> = [
    { pos: [-0.74, 0.24, -1.02], rot: [0.32, 0.2, 0.35], r: 0.14, h: 0.56 },
    { pos: [0.74, 0.24, -1.02], rot: [0.32, -0.2, -0.35], r: 0.14, h: 0.56 },
    { pos: [-0.74, 0.22, 1.02], rot: [-0.32, -0.2, 0.35], r: 0.13, h: 0.52 },
    { pos: [0.74, 0.22, 1.02], rot: [-0.32, 0.2, -0.35], r: 0.13, h: 0.52 },
    { pos: [-0.82, 0.18, 0.0], rot: [0.0, 0.1, 0.45], r: 0.11, h: 0.44 },
    { pos: [0.82, 0.18, 0.0], rot: [0.0, -0.1, -0.45], r: 0.11, h: 0.44 },
  ];
  const parts = specs.map((s) => {
    const g = new THREE.ConeGeometry(s.r, s.h, 5);
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(...s.pos),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...s.rot)),
      new THREE.Vector3(1, 1, 1)
    );
    g.applyMatrix4(m);
    return g;
  });
  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  if (!merged) throw new Error('Failed to build frozen ice shards geometry');
  cachedFrozenShardsGeo = merged;
  return cachedFrozenShardsGeo;
}

interface Card3DProps {
  boardCard: BoardCard;
  position: [number, number, number];
  owner: PlayerId;
  effectiveAtk: number;
  effectiveDef: number;
  displayedHp: number;
  isSelected: boolean;
  canAttack: boolean;
  hasAttackedThisTurn?: boolean;
  isPlayerTurn?: boolean;
  isValidTarget: boolean;
  isLunging: boolean;
  lungeMode?: 'melee' | 'ranged';
  lungeTargetPos?: [number, number, number] | null;
  lungeKey?: number;
  impulseBus: React.MutableRefObject<ArenaImpulseBus>;
  onClick?: () => void;
  onPinInspect?: () => void;
  onHoverChange?: (hovering: boolean) => void;
}

const RIM_COLOR: Record<BoardCard['card']['type'], string> = {
  attack: '#8c342b',
  defense: '#356d8c',
  buff: '#c89b3c',
  trap: '#6c3c94',
};

// Card vs Card: 80ms wind-up + 100ms fast strike + 60ms hitstop + 180ms snap-back = 420ms
const MELEE_TOTAL = 0.42;
// Card vs Hero: tilts up & charges energy circle on its own slot, fires projectile (NEVER flies across board!)
const RANGED_TOTAL = 0.44;
const HIT_FLASH_DURATION = 0.22;

export const Card3D: React.FC<Card3DProps> = ({
  boardCard,
  position,
  owner,
  effectiveAtk,
  effectiveDef,
  displayedHp,
  isSelected,
  canAttack,
  hasAttackedThisTurn = false,
  isPlayerTurn = false,
  isValidTarget,
  isLunging,
  lungeMode = 'melee',
  lungeTargetPos = null,
  lungeKey = 0,
  impulseBus,
  onClick,
  onPinInspect,
  onHoverChange,
}) => {
  const groupRef = useRef<THREE.Group>(null);
  const flashMeshRef = useRef<THREE.Mesh>(null);
  const chargeRingRef = useRef<THREE.Mesh>(null);
  const [hovered, setHovered] = useState(false);

  const spawnProgress = useRef(0);
  const animElapsed = useRef(-1);
  const activeMode = useRef<'melee' | 'ranged'>('melee');
  const savedTargetPos = useRef<[number, number, number]>([0, 0.2, 0]);
  const lastLungeKey = useRef(0);
  const slotKey = `${owner}_${boardCard.slotIndex}`;

  const texture = useMemo(
    () =>
      getCachedCardTexture({
        card: boardCard.card,
        effectiveAtk,
        effectiveDef,
        displayedHp,
        isFrozen: boardCard.frozenTurns > 0,
        isFaceDown: boardCard.isFaceDown,
      }),
    [
      boardCard.card,
      boardCard.frozenTurns,
      boardCard.isFaceDown,
      effectiveAtk,
      effectiveDef,
      displayedHp,
    ]
  );

  useEffect(() => {
    if (isLunging && lungeKey !== lastLungeKey.current) {
      lastLungeKey.current = lungeKey;
      animElapsed.current = 0;
      activeMode.current = lungeMode;
      const dir = owner === 'player' ? -1 : 1;
      savedTargetPos.current = lungeTargetPos ?? [
        position[0],
        position[1],
        position[2] + dir * 3.4,
      ];
    }
  }, [isLunging, lungeKey, lungeMode, lungeTargetPos, owner, position]);

  useFrame(({ clock }, delta) => {
    const g = groupRef.current;
    if (!g) return;
    const dt = Math.min(delta, 0.05);

    if (spawnProgress.current < 1) {
      spawnProgress.current = Math.min(1, spawnProgress.current + dt * 4.2);
    }
    const easeOut = 1 - Math.pow(1 - spawnProgress.current, 3);
    const dropY = (1 - easeOut) * 1.4;

    const liftTarget = isSelected
      ? 0.34
      : hovered && (canAttack || isValidTarget || owner === 'player')
        ? 0.16
        : 0.05;

    let targetX = position[0];
    let targetY = position[1] + liftTarget + dropY;
    let targetZ = position[2];
    let targetRotX = isSelected ? -0.14 : hovered ? -0.06 : 0;
    let targetRotY = 0;
    let targetRotZ = 0;
    let snapDirectly = false;
    let showChargeRing = false;

    if (animElapsed.current >= 0) {
      animElapsed.current += dt;
      const t = animElapsed.current;
      const dir = owner === 'player' ? -1 : 1;

      if (activeMode.current === 'melee') {
        // Card vs Card: 80ms pullback -> 100ms fast dash -> 60ms hitstop -> 180ms recoil return
        const dx = (savedTargetPos.current[0] - position[0]) * 0.78;
        const dz = (savedTargetPos.current[2] - position[2]) * 0.78;
        const aimYaw = Math.atan2(dx, Math.max(0.2, Math.abs(dz))) * (dir < 0 ? -0.35 : 0.35);

        if (t < 0.08) {
          // 0..80ms: Pullback wind-up
          const u = t / 0.08;
          const ease = 1 - Math.pow(1 - u, 2);
          targetX = position[0] - dx * 0.1 * ease;
          targetY = position[1] + 0.06 + 0.56 * ease;
          targetZ = position[2] - dir * 0.42 * ease;
          targetRotX = dir * -0.34 * ease;
          targetRotY = aimYaw * ease;
          snapDirectly = true;
        } else if (t < 0.18) {
          // 80..180ms: Ultra-fast 100ms strike dash
          const u = (t - 0.08) / 0.1;
          const ease = u * u * (3 - 2 * u);
          targetX = position[0] + THREE.MathUtils.lerp(-dx * 0.1, dx, ease);
          targetY = position[1] + THREE.MathUtils.lerp(0.62, 0.38, ease);
          targetZ = position[2] + THREE.MathUtils.lerp(-dir * 0.42, dz, ease);
          targetRotX = THREE.MathUtils.lerp(dir * -0.34, dir * 0.38, ease);
          targetRotY = aimYaw;
          targetRotZ = (dx >= 0 ? -1 : 1) * 0.14 * ease;
          snapDirectly = true;
        } else if (t < 0.24) {
          // 180..240ms: Exact 60ms Hitstop freeze with tight impact vibration
          const vib = Math.sin(t * 280) * 0.028;
          targetX = position[0] + dx + vib;
          targetY = position[1] + 0.38;
          targetZ = position[2] + dz + vib;
          targetRotX = dir * 0.38;
          targetRotY = aimYaw;
          targetRotZ = (dx >= 0 ? -1 : 1) * 0.14;
          snapDirectly = true;
        } else if (t < MELEE_TOTAL) {
          // 240..420ms: Elastic return to slot
          const u = (t - 0.24) / (MELEE_TOTAL - 0.24);
          const ease = 1 - Math.pow(1 - u, 3);
          targetX = position[0] + dx * (1 - ease);
          targetY =
            position[1] +
            THREE.MathUtils.lerp(0.38, liftTarget, ease) +
            Math.sin(u * Math.PI) * 0.16;
          targetZ = position[2] + dz * (1 - ease);
          targetRotX = dir * 0.38 * (1 - ease);
          targetRotY = aimYaw * (1 - ease);
          targetRotZ = (dx >= 0 ? -1 : 1) * 0.14 * (1 - ease);
          snapDirectly = true;
        } else {
          animElapsed.current = -1;
        }
      } else {
        // Card vs 3D Hero: Stay on own slot, tilt upright + glowing charge ring -> recoil fire projectile!
        if (t < 0.18) {
          const u = t / 0.18;
          const ease = 1 - Math.pow(1 - u, 2);
          targetY = position[1] + 0.08 + 0.62 * ease;
          targetRotX = dir * 0.48 * ease; // tilts upward toward enemy hero
          showChargeRing = true;
          snapDirectly = true;
        } else if (t < 0.26) {
          // Projectile launch recoil kick
          const u = (t - 0.18) / 0.08;
          targetY = position[1] + 0.7;
          targetZ = position[2] - dir * 0.26 * Math.sin(u * Math.PI);
          targetRotX = dir * (0.48 - 0.24 * Math.sin(u * Math.PI));
          showChargeRing = true;
          snapDirectly = true;
        } else if (t < RANGED_TOTAL) {
          const u = (t - 0.26) / (RANGED_TOTAL - 0.26);
          const ease = 1 - Math.pow(1 - u, 3);
          targetY = position[1] + THREE.MathUtils.lerp(0.7, liftTarget, ease);
          targetRotX = dir * 0.48 * (1 - ease);
          snapDirectly = true;
        } else {
          animElapsed.current = -1;
        }
      }
    }

    if (chargeRingRef.current) {
      chargeRingRef.current.visible = showChargeRing;
      if (showChargeRing) {
        chargeRingRef.current.rotation.z = clock.elapsedTime * 7.5;
        const s = 0.85 + Math.sin(clock.elapsedTime * 22) * 0.12;
        chargeRingRef.current.scale.set(s, s, 1);
      }
    }

    // Zero-setState hit flash read straight from shared impulseBus ref
    const curFlash = impulseBus.current.cardHitElapsed[slotKey] ?? -1;
    if (curFlash >= 0) {
      const nextFlash = curFlash + dt;
      impulseBus.current.cardHitElapsed[slotKey] = nextFlash;
      const fp = nextFlash / HIT_FLASH_DURATION;
      if (fp < 1) {
        const recoil = Math.sin(fp * Math.PI) * (owner === 'ai' ? -0.18 : 0.18);
        targetZ += recoil;
        targetRotZ += Math.sin(fp * Math.PI * 5) * 0.09 * (1 - fp);
        if (flashMeshRef.current) {
          flashMeshRef.current.visible = true;
          (flashMeshRef.current.material as THREE.MeshBasicMaterial).opacity =
            Math.pow(1 - fp, 1.5) * 0.95;
        }
      } else {
        impulseBus.current.cardHitElapsed[slotKey] = -1;
        if (flashMeshRef.current) flashMeshRef.current.visible = false;
      }
    }

    if (snapDirectly) {
      g.position.set(targetX, targetY, targetZ);
      g.rotation.set(targetRotX, targetRotY, targetRotZ);
    } else {
      g.position.x = THREE.MathUtils.lerp(g.position.x, targetX, Math.min(1, dt * 15));
      g.position.y = THREE.MathUtils.lerp(g.position.y, targetY, Math.min(1, dt * 15));
      g.position.z = THREE.MathUtils.lerp(g.position.z, targetZ, Math.min(1, dt * 16));
      const idleFloat = isSelected ? Math.sin(clock.elapsedTime * 5) * 0.03 : 0;
      g.position.y += idleFloat;
      g.rotation.x = THREE.MathUtils.lerp(g.rotation.x, targetRotX, Math.min(1, dt * 12));
      g.rotation.y = THREE.MathUtils.lerp(g.rotation.y, targetRotY, Math.min(1, dt * 12));
      g.rotation.z = THREE.MathUtils.lerp(g.rotation.z, targetRotZ, Math.min(1, dt * 12));
    }
  });

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (onClick) onClick();
  };

  const handleContextMenu = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    e.nativeEvent.preventDefault();
    if (onPinInspect && !(owner === 'ai' && boardCard.isFaceDown)) {
      onPinInspect();
    }
  };

  const handlePointerOver = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    setHovered(true);
    if (onHoverChange) onHoverChange(true);
    if (onClick) document.body.style.cursor = isValidTarget ? 'crosshair' : 'pointer';
  };

  const handlePointerOut = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    setHovered(false);
    if (onHoverChange) onHoverChange(false);
    document.body.style.cursor = 'auto';
  };

  const rimColor = isSelected
    ? '#f6cb64'
    : isValidTarget
      ? '#f43f5e'
      : canAttack
        ? '#34d399'
        : RIM_COLOR[boardCard.card.type];

  const rimEmissive = isSelected
    ? '#d49a2a'
    : isValidTarget
      ? '#be123c'
      : canAttack
        ? '#059669'
        : '#000000';

  const rimEmissiveIntensity = isSelected ? 1.25 : isValidTarget ? 1.35 : canAttack ? 0.65 : 0;

  const frozenShardsGeo = useMemo(() => getFrozenShardsGeometry(), []);

  return (
    <group
      ref={groupRef}
      position={[position[0], position[1] + 1.2, position[2]]}
      onClick={handleClick}
      onContextMenu={handleContextMenu}
      onPointerOver={handlePointerOver}
      onPointerOut={handlePointerOut}
    >
      {/* Thick Physical Metallic Card Slab */}
      <mesh castShadow receiveShadow>
        <boxGeometry args={[1.64, 0.075, 2.28]} />
        <meshStandardMaterial
          color={rimColor}
          metalness={0.82}
          roughness={0.28}
          emissive={rimEmissive}
          emissiveIntensity={rimEmissiveIntensity}
        />
      </mesh>

      {/* High-DPI Painted Card Top Face (Huge ATK/HP/DEF numerals, clean art) */}
      <mesh position={[0, 0.04, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[1.54, 2.16]} />
        <meshStandardMaterial map={texture} roughness={0.44} metalness={0.12} />
      </mesh>

      {/* Glowing Ranged-Attack Charge Ring when firing Energy Projectile at 3D Hero */}
      <mesh
        ref={chargeRingRef}
        position={[0, 0.12, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        visible={false}
      >
        <torusGeometry args={[1.05, 0.055, 8, 28]} />
        <meshBasicMaterial
          color={owner === 'player' ? '#ffae42' : '#fb7185'}
          transparent
          opacity={0.92}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>

      {/* Additive White Impact Hit-Flash Overlay */}
      <mesh
        ref={flashMeshRef}
        position={[0, 0.055, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        visible={false}
      >
        <planeGeometry args={[1.66, 2.3]} />
        <meshBasicMaterial
          color="#ffffff"
          transparent
          opacity={0}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          toneMapped={false}
        />
      </mesh>

      {/* 3D Low-Poly Ice Crystal Shards + Frost Motes when Frozen (~120 tris, 1 draw call) */}
      {boardCard.frozenTurns > 0 && (
        <group>
          <mesh geometry={frozenShardsGeo}>
            <meshStandardMaterial
              color="#bae6fd"
              emissive="#38bdf8"
              emissiveIntensity={1.25}
              transparent
              opacity={0.78}
              roughness={0.12}
              metalness={0.22}
              toneMapped={false}
            />
          </mesh>
          <SoftEmberParticles
            count={6}
            area={[1.6, 0.9, 2.1]}
            position={[0, 0.45, 0]}
            size={0.12}
            speed={0.45}
            opacity={0.72}
            color="#bae6fd"
          />
          <Html
            position={[0, 0.42, 0]}
            center
            distanceFactor={11}
            style={{ pointerEvents: 'none' }}
          >
            <div className="pointer-events-none whitespace-nowrap rounded-full border border-[#7dd3fc] bg-[#082f49]/95 px-2 py-0.5 text-[10px] font-black text-[#e0f2fe] shadow-lg">
              ❄️ แช่แข็ง
            </div>
          </Html>
        </group>
      )}

      {/* Combat Clarity Status Badge (Ready to Attack / Summoning Sickness / Already Attacked / Enemy Target) */}
      {boardCard.frozenTurns === 0 && owner === 'player' && isPlayerTurn && canAttack && (
        <Html
          position={[0, 0.36, -0.95]}
          center
          distanceFactor={11}
          style={{ pointerEvents: 'none' }}
        >
          <div className="pointer-events-none animate-bounce whitespace-nowrap rounded-full border border-[#fde047] bg-[#064e3b]/95 px-2 py-0.5 text-[10px] font-black text-[#fef08a] shadow-[0_4px_12px_rgba(0,0,0,0.9)]">
            ⚔️ ตีได้
          </div>
        </Html>
      )}

      {boardCard.frozenTurns === 0 &&
        owner === 'player' &&
        boardCard.card.type === 'attack' &&
        !canAttack && (
          <Html
            position={[0, 0.28, -0.95]}
            center
            distanceFactor={11}
            style={{ pointerEvents: 'none' }}
          >
            <div className="pointer-events-none whitespace-nowrap rounded-full border border-[#94a3b8]/60 bg-[#0f172a]/90 px-2 py-0.5 text-[9.5px] font-bold text-[#cbd5e1] shadow-md">
              {hasAttackedThisTurn ? '✓ โจมตีแล้ว' : '💤 รอเทิร์นหน้า'}
            </div>
          </Html>
        )}

      {isValidTarget && (
        <Html
          position={[0, 0.45, 0]}
          center
          distanceFactor={10.5}
          style={{ pointerEvents: 'none' }}
        >
          <div className="pointer-events-none animate-pulse whitespace-nowrap rounded-full border border-[#fda4af] bg-[#9f1239]/95 px-2.5 py-0.5 text-[10.5px] font-black text-white shadow-[0_4px_16px_rgba(225,29,72,0.85)]">
            แตะเพื่อโจมตี
          </div>
        </Html>
      )}
    </group>
  );
};
