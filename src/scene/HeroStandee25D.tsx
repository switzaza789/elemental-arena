import React, { Suspense, useEffect, useMemo, useRef } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { useTexture } from '@react-three/drei';
import * as THREE from 'three';
import type { ElementType, HeroId, PlayerId } from '../types/game';
import type { ArenaImpulseBus } from './ArenaVfx3D';
import { ElementalAuraShader, SoftEmberParticles } from './ElementalAuraShader';

const HERO_IDS: HeroId[] = ['ignis', 'marina', 'terra', 'aero', 'umbra'];

const ELEMENT_TINT: Record<ElementType, { rim: string; spark: string }> = {
  fire: { rim: '#ff6e2e', spark: '#ffd28a' },
  water: { rim: '#38bdf8', spark: '#b8f2ff' },
  earth: { rim: '#f0bc52', spark: '#fce4a6' },
  wind: { rim: '#34d399', spark: '#bbfce0' },
  dark: { rim: '#b366ff', spark: '#ebd4ff' },
};

const _worldPos = new THREE.Vector3();

let cachedContactShadowTex: THREE.CanvasTexture | null = null;

/** Soft radial dark shadow disc anchored under the standee's boots (globally cached). */
function getSoftContactShadowTexture(): THREE.CanvasTexture {
  if (cachedContactShadowTex) return cachedContactShadowTex;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const half = size / 2;
  const grad = ctx.createRadialGradient(half, half, 4, half, half, half);
  grad.addColorStop(0.0, 'rgba(6, 5, 10, 0.78)');
  grad.addColorStop(0.45, 'rgba(6, 5, 10, 0.42)');
  grad.addColorStop(0.78, 'rgba(6, 5, 10, 0.12)');
  grad.addColorStop(1.0, 'rgba(6, 5, 10, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  cachedContactShadowTex = tex;
  return tex;
}

const STANDEE_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const STANDEE_FRAG = /* glsl */ `
  varying vec2 vUv;
  uniform sampler2D uMap;
  uniform float uOpacity;
  uniform vec3 uElementColor;
  uniform float uTintStrength;
  uniform float uSkillGlow;
  uniform float uHitFlash;

  void main() {
    vec4 tex = texture2D(uMap, vUv);
    if (tex.a < 0.05) discard;

    vec3 col = tex.rgb;

    // Subtle bottom elemental bounce light from the glowing dais rune circle
    float bottomMask = smoothstep(0.32, 0.0, vUv.y);
    col = mix(col, col + uElementColor * 0.48, bottomMask * uTintStrength);

    // Elemental aura boost when casting Active Skill / Attacking
    col += uElementColor * (uSkillGlow * (0.28 + bottomMask * 0.25));

    // Crimson hit flash on damage
    col = mix(col, vec3(1.0, 0.14, 0.2), clamp(uHitFlash, 0.0, 0.82));

    gl_FragColor = vec4(col, tex.a * uOpacity);
  }
`;

export interface HeroStandee25DProps {
  heroId: HeroId;
  element: ElementType;
  height?: number;
  billboard?: boolean;
  enableEntrance?: boolean;
  ownerId?: PlayerId;
  impulseBus?: React.MutableRefObject<ArenaImpulseBus>;
  isChargingSkill?: boolean;
  turnPulseKey?: number;
  matchOutcome?: 'victory' | 'defeat' | null;
  isTargetable?: boolean;
  isMobile?: boolean;
  showBattleAura?: boolean;
  onClick?: () => void;
  onHoverChange?: (hovering: boolean) => void;
}

function HeroStandee25DInner({
  heroId,
  element,
  height = 2.55,
  billboard = false,
  enableEntrance = false,
  ownerId,
  impulseBus,
  isChargingSkill = false,
  turnPulseKey = 0,
  matchOutcome = null,
  isTargetable = false,
  isMobile = false,
  showBattleAura = false,
  onClick,
  onHoverChange,
}: HeroStandee25DProps) {
  const tex = useTexture(`/heroes/${heroId}.webp`);
  const contactShadowTex = useMemo(() => getSoftContactShadowTexture(), []);
  const palette = ELEMENT_TINT[element];

  const outerRef = useRef<THREE.Group>(null);
  const standeeGroupRef = useRef<THREE.Group>(null);
  const chargeRingRef = useRef<THREE.Mesh>(null);
  const enterRef = useRef(enableEntrance ? 0 : 1);
  const lungeRef = useRef(0);
  const defeatRef = useRef(0);
  const turnPulseElapsedRef = useRef(99);
  const lastTurnPulseKeyRef = useRef(turnPulseKey);

  useMemo(() => {
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    tex.needsUpdate = true;
  }, [tex]);

  const width = useMemo(() => {
    const img = tex.image as { width?: number; height?: number } | undefined;
    const aspect =
      img && img.width && img.height && img.height > 0 ? img.width / img.height : 0.62;
    return height * aspect;
  }, [tex, height]);

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: STANDEE_VERT,
        fragmentShader: STANDEE_FRAG,
        transparent: true,
        side: THREE.DoubleSide,
        depthWrite: true,
        uniforms: {
          uMap: { value: tex },
          uOpacity: { value: enableEntrance ? 0 : 1 },
          uElementColor: { value: new THREE.Color(palette.rim) },
          uTintStrength: { value: 0.42 },
          uSkillGlow: { value: 0 },
          uHitFlash: { value: 0 },
        },
      }),
    [tex, palette.rim, enableEntrance]
  );

  useEffect(() => {
    return () => {
      material.dispose();
    };
  }, [material]);

  useEffect(() => {
    if (!enableEntrance) return;
    enterRef.current = 0;
    if (standeeGroupRef.current) {
      standeeGroupRef.current.position.set(0, -0.16, -0.2);
    }
    material.uniforms.uOpacity.value = 0;
  }, [heroId, enableEntrance, material]);

  useFrame(({ clock, camera }, delta) => {
    const dt = Math.min(delta, 0.05);
    const t = clock.elapsedTime;

    // Cylindrical Y-billboard toward tabletop camera in Battle so standee never looks edge-on
    if (billboard && outerRef.current) {
      outerRef.current.getWorldPosition(_worldPos);
      outerRef.current.rotation.y = Math.atan2(
        camera.position.x - _worldPos.x,
        camera.position.z - _worldPos.z
      );
    }

    // Entrance transition (Lobby switch)
    let enterLift = 0;
    let enterZ = 0;
    let baseOpacity = 1;
    if (enableEntrance) {
      const ep = Math.min(1, enterRef.current + dt / 0.42);
      enterRef.current = ep;
      const eased = 1 - Math.pow(1 - ep, 3);
      enterLift = -0.16 * (1 - eased);
      enterZ = -0.2 * (1 - eased);
      baseOpacity = eased;
    }

    // Skill / Attack lunge & glow
    const targetLunge = isChargingSkill ? 1 : 0;
    lungeRef.current = THREE.MathUtils.lerp(lungeRef.current, targetLunge, Math.min(1, dt * 8));
    const lunge = lungeRef.current;

    // Turn Start Pose bounce + elemental flare (0.72s)
    if (turnPulseKey !== lastTurnPulseKeyRef.current) {
      lastTurnPulseKeyRef.current = turnPulseKey;
      turnPulseElapsedRef.current = 0;
    }
    let turnPulse = 0;
    if (turnPulseElapsedRef.current < 0.72) {
      turnPulseElapsedRef.current += dt;
      const u = Math.min(1, turnPulseElapsedRef.current / 0.72);
      turnPulse = Math.sin(u * Math.PI);
    }

    // Defeat tilt & fade
    const targetDefeat = matchOutcome === 'defeat' ? 1 : 0;
    defeatRef.current = THREE.MathUtils.lerp(defeatRef.current, targetDefeat, Math.min(1, dt * 3.2));
    const defeat = defeatRef.current;

    // Hit / Damaged reaction read straight from impulseBus ref (zero setState)
    let hitShakeX = 0;
    let hitLeanX = 0;
    let hitFlash = 0;
    const bus = impulseBus?.current;
    const curHit = bus && ownerId ? bus.heroHitElapsed[ownerId] : -1;
    if (bus && ownerId && curHit >= 0) {
      const he = curHit + dt;
      bus.heroHitElapsed[ownerId] = he;
      if (he < 0.18) {
        hitFlash = 1 - he / 0.18;
      }
      if (he < 0.32) {
        const recoil = Math.sin((he / 0.32) * Math.PI);
        hitShakeX = Math.sin(he * 68) * 0.11 * (1 - he / 0.32);
        hitLeanX = -recoil * 0.24;
      } else {
        bus.heroHitElapsed[ownerId] = -1;
      }
    }

    if (standeeGroupRef.current) {
      const breath = Math.sin(t * 2.1);
      const victoryLift = matchOutcome === 'victory' ? 0.08 + Math.sin(t * 3.5) * 0.04 : 0;
      const baseTiltX = billboard ? -0.14 : 0;
      const lungeForwardZ = lunge * 0.38 + turnPulse * 0.24;

      // Pivot at boots (local y = 0) so breathing never lifts feet off the dais
      standeeGroupRef.current.scale.set(
        1 + lunge * 0.05 + turnPulse * 0.04,
        (1 + breath * 0.012 * (1 - defeat)) * (1 + lunge * 0.06 + turnPulse * 0.055),
        1
      );
      standeeGroupRef.current.position.set(
        hitShakeX,
        Math.max(0, breath * 0.008) * (1 - defeat) + enterLift + victoryLift + turnPulse * 0.14,
        enterZ + lungeForwardZ
      );
      standeeGroupRef.current.rotation.set(
        baseTiltX + hitLeanX + lunge * 0.08 + turnPulse * 0.06 - defeat * 0.32,
        0,
        defeat * (ownerId === 'ai' ? -1.08 : 1.08) + hitShakeX * 0.6
      );
    }

    material.uniforms.uOpacity.value = baseOpacity * (1 - defeat * 0.72);
    material.uniforms.uSkillGlow.value =
      lunge * (0.7 + Math.sin(t * 14) * 0.22) +
      turnPulse * 0.65 +
      (matchOutcome === 'victory' ? 0.28 : 0);
    material.uniforms.uHitFlash.value = hitFlash;
    material.depthWrite = defeat < 0.15;

    if (chargeRingRef.current) {
      chargeRingRef.current.rotation.z = t * 3.8;
      const pulse = 1 + Math.sin(t * 14) * 0.08;
      chargeRingRef.current.scale.set(pulse, pulse, 1);
    }
  });

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    if (!onClick) return;
    e.stopPropagation();
    onClick();
  };

  return (
    <group ref={outerRef}>
      {/* Soft radial ground contact shadow anchoring boots directly to the stone dais */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.014, 0]}>
        <planeGeometry args={[width * 0.82, 0.62]} />
        <meshBasicMaterial
          map={contactShadowTex}
          transparent
          opacity={0.85}
          depthWrite={false}
        />
      </mesh>

      {/* Optional Battle Elemental Aura behind standee when casting Skill / Victory */}
      {showBattleAura && (isChargingSkill || matchOutcome === 'victory') && (
        <group position={[0, 0, -0.14]}>
          <ElementalAuraShader
            element={element}
            intensity={isChargingSkill ? 0.62 : 0.42}
            isMobile={isMobile}
            groundY={0.018}
          />
        </group>
      )}

      {/* 2.5D Standee Plane pivoted at feet (y = 0) */}
      <group ref={standeeGroupRef}>
        <mesh
          position={[0, height / 2, 0]}
          material={material}
          onClick={handleClick}
          onPointerOver={() => {
            onHoverChange?.(true);
            if (onClick) {
              document.body.style.cursor = isTargetable ? 'crosshair' : 'pointer';
            }
          }}
          onPointerOut={() => {
            onHoverChange?.(false);
            if (onClick) {
              document.body.style.cursor = 'auto';
            }
          }}
        >
          <planeGeometry args={[width, height]} />
        </mesh>
      </group>

      {/* Foreground Depth Embers (~35% crossing IN FRONT of the standee so it blends into 3D space) */}
      <SoftEmberParticles
        count={isMobile ? 6 : 12}
        area={[width * 1.15, height * 0.72, 0.25]}
        position={[0, height * 0.36, 0.26]}
        size={isMobile ? 0.11 : 0.13}
        speed={0.42}
        opacity={0.48}
        color={palette.spark}
      />

      {isChargingSkill && (
        <mesh ref={chargeRingRef} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.04, 0]}>
          <torusGeometry args={[1.02, 0.055, 8, 28]} />
          <meshBasicMaterial
            color={palette.rim}
            transparent
            opacity={0.92}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
            toneMapped={false}
          />
        </mesh>
      )}

      {isTargetable && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.04, 0]}>
          <ringGeometry args={[0.88, 1.12, 32]} />
          <meshBasicMaterial color="#f43f5e" transparent opacity={0.92} side={THREE.DoubleSide} />
        </mesh>
      )}
    </group>
  );
}

export const HeroStandee25D: React.FC<HeroStandee25DProps> = (props) => (
  <Suspense fallback={null}>
    <HeroStandee25DInner {...props} />
  </Suspense>
);

HERO_IDS.forEach((id) => {
  useTexture.preload(`/heroes/${id}.webp`);
});
