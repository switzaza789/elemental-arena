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

/**
 * Live2D-style vertex shader on a 16x24 subdivided plane (~768 tris):
 * - Boots locked strictly to ground (uv.y < 0.14 => 0% motion, zero stretch).
 * - Organic chest & shoulder breathing lift + subtle micro-expansion around torso (uv.y ~0.58-0.78).
 * - Gentle cloak / fabric hem side sway along outer horizontal edges.
 * - Subtle 3D parallax vertex skew in Lobby when pointer moves.
 */
const STANDEE_VERT = /* glsl */ `
  varying vec2 vUv;
  uniform float uTime;
  uniform float uBreathAmp;
  uniform vec2 uParallax;

  void main() {
    vUv = uv;
    vec3 pos = position;

    // 1. Foot lock: strictly 0 motion below uv.y = 0.14 so boots stay planted on dais
    float groundLock = smoothstep(0.14, 0.28, uv.y);

    // 2. Organic chest/shoulder breathing (peaks around torso uv.y = 0.68, tapers at head & hips)
    float breathWave = sin(uTime * 1.95);
    float chestBand = exp(-pow((uv.y - 0.68) / 0.22, 2.0));
    float upperBody = smoothstep(0.42, 0.76, uv.y);
    pos.y += breathWave * 0.022 * upperBody * uBreathAmp * groundLock;
    pos.x += (uv.x - 0.5) * breathWave * 0.018 * chestBand * uBreathAmp * groundLock;

    // 3. Cloak / hem side sway along outer edges above boots
    float edgeMask = smoothstep(0.18, 0.48, abs(uv.x - 0.5));
    float cloakBand = smoothstep(0.16, 0.42, uv.y) * (1.0 - smoothstep(0.74, 0.94, uv.y));
    float sway = sin(uTime * 2.4 + uv.y * 5.2) * 0.026 * edgeMask * cloakBand * uBreathAmp;
    pos.x += sway;
    pos.z += cos(uTime * 2.1 + uv.y * 4.0) * 0.018 * edgeMask * cloakBand * uBreathAmp;

    // 4. Subtle 2.5D pointer parallax skew (Lobby only; uParallax = 0 in Battle)
    pos.x += uParallax.x * (uv.y - 0.14) * 0.11 * groundLock;
    pos.z += uParallax.y * (uv.y - 0.14) * 0.08 * groundLock;

    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`;

const STANDEE_FRAG = /* glsl */ `
  varying vec2 vUv;
  uniform sampler2D uMap;
  uniform float uTime;
  uniform float uOpacity;
  uniform vec3 uElementColor;
  uniform float uTintStrength;
  uniform float uSkillGlow;
  uniform float uHitFlash;
  uniform float uAfterimage;

  void main() {
    vec4 tex = texture2D(uMap, vUv);
    if (tex.a < 0.05) discard;

    vec3 col = tex.rgb;

    if (uAfterimage > 0.5) {
      // Monochrome elemental silhouette for Dash Strike afterimage ghosts
      float lum = dot(col, vec3(0.299, 0.587, 0.114));
      col = mix(uElementColor * 0.65, uElementColor * 1.45, lum);
      gl_FragColor = vec4(col, tex.a * uOpacity);
      return;
    }

    // Subtle bottom elemental bounce light from the glowing dais rune circle
    float bottomMask = smoothstep(0.32, 0.0, vUv.y);
    col = mix(col, col + uElementColor * 0.48, bottomMask * uTintStrength);

    // Subtle periodic metallic armor glint sweep across upper silhouette (every ~4.6s)
    float cycle = fract(uTime / 4.6);
    float sweepPos = -0.35 + cycle * 2.4;
    float diag = vUv.x * 0.72 + vUv.y * 0.55;
    float glintBand = smoothstep(0.08, 0.0, abs(diag - sweepPos)) * step(cycle, 0.42);
    float armorMask = smoothstep(0.22, 0.52, vUv.y) * smoothstep(0.18, 0.55, dot(tex.rgb, vec3(0.333)));
    col += mix(vec3(1.0, 0.96, 0.88), uElementColor, 0.35) * glintBand * armorMask * 0.24;

    // Elemental aura boost when casting Active Skill / Attacking / Turn Start
    col += uElementColor * (uSkillGlow * (0.30 + bottomMask * 0.26));

    // Crimson + white impact hit flash on damage
    col = mix(col, vec3(1.0, 0.18, 0.22), clamp(uHitFlash, 0.0, 0.84));

    gl_FragColor = vec4(col, tex.a * uOpacity);
  }
`;

const DASH_WINDUP_END = 0.14;
const DASH_STRIKE_END = 0.32;
const DASH_TOTAL = 0.57;

function createStandeeMaterial(
  tex: THREE.Texture,
  rimColor: string,
  initialOpacity: number,
  isAfterimage: boolean
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: STANDEE_VERT,
    fragmentShader: STANDEE_FRAG,
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: !isAfterimage,
    blending: isAfterimage ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: {
      uMap: { value: tex },
      uTime: { value: 0 },
      uBreathAmp: { value: 1 },
      uParallax: { value: new THREE.Vector2(0, 0) },
      uOpacity: { value: initialOpacity },
      uElementColor: { value: new THREE.Color(rimColor) },
      uTintStrength: { value: 0.42 },
      uSkillGlow: { value: 0 },
      uHitFlash: { value: 0 },
      uAfterimage: { value: isAfterimage ? 1 : 0 },
    },
  });
}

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
  const ghost1Ref = useRef<THREE.Mesh>(null);
  const ghost2Ref = useRef<THREE.Mesh>(null);
  const chargeRingRef = useRef<THREE.Mesh>(null);

  const enterRef = useRef(enableEntrance ? 0 : 1);
  const defeatRef = useRef(0);
  const turnPulseElapsedRef = useRef(99);
  const lastTurnPulseKeyRef = useRef(turnPulseKey);

  // 3-Beat Combat Dash state (Wind-up -> Dash Strike + Afterimages -> Recoil Return)
  const dashElapsedRef = useRef(-1);
  const prevChargingRef = useRef(false);
  const dashShakeFiredRef = useRef(false);
  const smoothParallaxRef = useRef({ x: 0, y: 0 });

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
    () => createStandeeMaterial(tex, palette.rim, enableEntrance ? 0 : 1, false),
    [tex, palette.rim, enableEntrance]
  );

  const ghostMat1 = useMemo(
    () => createStandeeMaterial(tex, palette.rim, 0, true),
    [tex, palette.rim]
  );
  const ghostMat2 = useMemo(
    () => createStandeeMaterial(tex, palette.rim, 0, true),
    [tex, palette.rim]
  );

  useEffect(() => {
    return () => {
      material.dispose();
      ghostMat1.dispose();
      ghostMat2.dispose();
    };
  }, [material, ghostMat1, ghostMat2]);

  useEffect(() => {
    if (!enableEntrance) return;
    enterRef.current = 0;
    if (standeeGroupRef.current) {
      standeeGroupRef.current.position.set(0, -0.14, -0.2);
    }
    material.uniforms.uOpacity.value = 0;
  }, [heroId, enableEntrance, material]);

  useFrame(({ clock, camera, pointer }, delta) => {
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
      enterLift = -0.14 * (1 - eased);
      enterZ = -0.2 * (1 - eased);
      baseOpacity = eased;
    }

    // Trigger 3-Beat Combat Dash on skill/attack activation
    if (isChargingSkill && !prevChargingRef.current) {
      dashElapsedRef.current = 0;
      dashShakeFiredRef.current = false;
    }
    prevChargingRef.current = isChargingSkill;

    let dashZ = 0;
    let dashPitch = 0;
    let dashGlow = 0;
    let ghost1Alpha = 0;
    let ghost2Alpha = 0;
    let ghost1Z = 0;
    let ghost2Z = 0;

    if (dashElapsedRef.current >= 0) {
      dashElapsedRef.current += dt;
      const de = dashElapsedRef.current;

      if (de < DASH_WINDUP_END) {
        // Beat 1: Wind-up coil back (0.00 - 0.14s)
        const u = de / DASH_WINDUP_END;
        const ease = Math.sin(u * Math.PI * 0.5);
        dashZ = -0.18 * ease;
        dashPitch = -0.11 * ease;
        dashGlow = 0.55 + 0.45 * ease;
      } else if (de < DASH_STRIKE_END) {
        // Beat 2: High-speed Dash Strike forward + 2 fading Afterimages (0.14 - 0.32s)
        const u = (de - DASH_WINDUP_END) / (DASH_STRIKE_END - DASH_WINDUP_END);
        const snap = 1 - Math.pow(1 - u, 3);
        dashZ = THREE.MathUtils.lerp(-0.18, 0.58, snap);
        dashPitch = THREE.MathUtils.lerp(-0.11, 0.16, snap);
        dashGlow = 1.05;

        ghost1Alpha = (1 - u * 0.55) * 0.48;
        ghost2Alpha = (1 - u * 0.72) * 0.28;
        ghost1Z = dashZ - 0.24;
        ghost2Z = dashZ - 0.46;

        if (!dashShakeFiredRef.current && impulseBus?.current) {
          dashShakeFiredRef.current = true;
          impulseBus.current.shakeEnergy = Math.max(impulseBus.current.shakeEnergy, 0.35);
        }
      } else if (de < DASH_TOTAL) {
        // Beat 3: Smooth Recoil Return (0.32 - 0.57s)
        const u = (de - DASH_STRIKE_END) / (DASH_TOTAL - DASH_STRIKE_END);
        const back = 1 - Math.pow(1 - u, 3);
        dashZ = THREE.MathUtils.lerp(0.58, 0, back);
        dashPitch = THREE.MathUtils.lerp(0.16, 0, back);
        dashGlow = (1 - back) * 0.75;

        ghost1Alpha = Math.max(0, (1 - u * 2.1) * 0.24);
        ghost2Alpha = 0;
        ghost1Z = dashZ - 0.18;
      } else {
        dashElapsedRef.current = -1;
      }
    } else if (isChargingSkill) {
      dashGlow = 0.45 + Math.sin(t * 14) * 0.18;
    }

    // Turn Start Pose: crisp forward stance shift + elemental flare (no scale.y stretch)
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

    // Smooth Lobby pointer parallax for vertex shader
    const targetPx = !billboard && !isMobile ? pointer.x : 0;
    const targetPy = !billboard && !isMobile ? pointer.y : 0;
    smoothParallaxRef.current.x = THREE.MathUtils.lerp(
      smoothParallaxRef.current.x,
      targetPx,
      Math.min(1, dt * 5)
    );
    smoothParallaxRef.current.y = THREE.MathUtils.lerp(
      smoothParallaxRef.current.y,
      targetPy,
      Math.min(1, dt * 5)
    );

    const baseTiltX = billboard ? -0.14 : 0;
    const victoryLift = matchOutcome === 'victory' ? 0.06 + Math.sin(t * 3.5) * 0.03 : 0;

    if (standeeGroupRef.current) {
      // Strictly NO scale.y image stretching — all breathing/sway is handled in vertex shader
      standeeGroupRef.current.scale.set(1, 1, 1);
      standeeGroupRef.current.position.set(
        hitShakeX,
        enterLift + victoryLift + turnPulse * 0.08,
        enterZ + dashZ + turnPulse * 0.22
      );
      standeeGroupRef.current.rotation.set(
        baseTiltX + hitLeanX + dashPitch + turnPulse * 0.06 - defeat * 0.32,
        0,
        defeat * (ownerId === 'ai' ? -1.08 : 1.08) + hitShakeX * 0.6
      );
    }

    // Update main shader uniforms
    material.uniforms.uTime.value = t;
    material.uniforms.uBreathAmp.value = 1 - defeat;
    (material.uniforms.uParallax.value as THREE.Vector2).set(
      smoothParallaxRef.current.x,
      smoothParallaxRef.current.y
    );
    material.uniforms.uOpacity.value = baseOpacity * (1 - defeat * 0.72);
    material.uniforms.uSkillGlow.value =
      dashGlow + turnPulse * 0.65 + (matchOutcome === 'victory' ? 0.28 : 0);
    material.uniforms.uHitFlash.value = hitFlash;
    material.depthWrite = defeat < 0.15;

    // Update Dash Strike Afterimage ghost meshes (hidden when alpha <= 0.01 to save draw calls)
    if (ghost1Ref.current) {
      const show1 = ghost1Alpha > 0.01;
      ghost1Ref.current.visible = show1;
      if (show1) {
        ghost1Ref.current.position.set(0, height / 2, ghost1Z);
        ghost1Ref.current.rotation.x = baseTiltX + dashPitch * 0.7;
        ghostMat1.uniforms.uTime.value = t;
        ghostMat1.uniforms.uOpacity.value = ghost1Alpha;
      }
    }
    if (ghost2Ref.current) {
      const show2 = ghost2Alpha > 0.01;
      ghost2Ref.current.visible = show2;
      if (show2) {
        ghost2Ref.current.position.set(0, height / 2, ghost2Z);
        ghost2Ref.current.rotation.x = baseTiltX + dashPitch * 0.4;
        ghostMat2.uniforms.uTime.value = t;
        ghostMat2.uniforms.uOpacity.value = ghost2Alpha;
      }
    }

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

      {/* 2.5D Live2D-Style Subdivided Standee Plane (16x24 = 768 tris) pivoted at feet */}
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
          <planeGeometry args={[width, height, 16, 24]} />
        </mesh>
      </group>

      {/* Dash Strike Afterimage Ghosts (only visible during the 0.18s dash strike) */}
      <mesh ref={ghost1Ref} visible={false} position={[0, height / 2, 0]} material={ghostMat1}>
        <planeGeometry args={[width, height, 16, 24]} />
      </mesh>
      <mesh ref={ghost2Ref} visible={false} position={[0, height / 2, 0]} material={ghostMat2}>
        <planeGeometry args={[width, height, 16, 24]} />
      </mesh>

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
