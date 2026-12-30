import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Trail } from '@react-three/drei';
import * as THREE from 'three';
import type { ElementalVfxKind } from '../engine';
import type { ElementType, PlayerId, SlotIndex } from '../types/game';
import { sfx } from '../audio/sfxEngine';
import { soundManager } from '../utils/soundManager';
import { getRadialEmberTexture, SoftEmberParticles } from './ElementalAuraShader';

/**
 * Shared zero-setState animation bus mutated inside useFrame (camera shake, hero flinch, card flash).
 */
export interface ArenaImpulseBus {
  shakeEnergy: number;
  heroHitElapsed: Record<PlayerId, number>;
  cardHitElapsed: Record<string, number>;
}

export const ELEMENT_VFX_COLOR: Record<ElementType, string> = {
  fire: '#ff6a1f',
  water: '#38bdf8',
  earth: '#f5b82e',
  wind: '#10b981',
  dark: '#a855f7',
};

export interface ArenaVfxItem {
  id: string;
  kind:
    | 'melee_slash'
    | 'card_ranged_projectile'
    | 'hero_active_spear'
    | 'projectile'
    | 'shockwave'
    | ElementalVfxKind;
  from: [number, number, number];
  to: [number, number, number];
  color: string;
  element?: ElementType;
  createdAt: number;
  durationMs: number;
  /** Fraction of durationMs spent flying before Impact Beat-2 fires (default 0.56). */
  flightRatio?: number;
  impactTarget?:
    { kind: 'hero'; owner: PlayerId } | { kind: 'slot'; owner: PlayerId; slotIndex: SlotIndex };
  heavy?: boolean;
  shieldBlocked?: boolean;
  onImpact?: () => void;
}

const _dummy = new THREE.Object3D();

/**
 * Exactly 15 sparks rendered in ONE draw call via InstancedMesh (AdditiveBlending, zero per-frame allocations).
 */
function InstancedSparkBurst({
  origin,
  color,
  progressRef,
  spread = 2.6,
}: {
  origin: [number, number, number];
  color: string;
  progressRef: React.MutableRefObject<number>;
  spread?: number;
}) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const geom = useMemo(() => new THREE.OctahedronGeometry(0.11, 0), []);
  const mat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    [color]
  );

  const velocities = useMemo(() => {
    const out: Array<[number, number, number, number]> = [];
    for (let i = 0; i < 15; i++) {
      const a = (i / 15) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
      const spd = (0.55 + Math.random() * 0.85) * spread;
      out.push([
        Math.cos(a) * spd,
        1.1 + Math.random() * 2.1,
        Math.sin(a) * spd,
        0.7 + Math.random() * 0.9,
      ]);
    }
    return out;
  }, [spread]);

  useEffect(() => {
    return () => {
      geom.dispose();
      mat.dispose();
    };
  }, [geom, mat]);

  useFrame(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const p = progressRef.current;
    if (p <= 0 || p >= 1) {
      mesh.visible = false;
      return;
    }
    mesh.visible = true;
    const drag = 1 - Math.pow(1 - p, 2.2);
    const scaleFade = Math.max(0.01, (1 - p) * 1.15);
    mat.opacity = Math.pow(1 - p, 1.35) * 0.98;

    for (let i = 0; i < 15; i++) {
      const [vx, vy, vz, sv] = velocities[i];
      _dummy.position.set(
        origin[0] + vx * drag,
        origin[1] + Math.max(0.04, vy * drag - p * p * 1.6),
        origin[2] + vz * drag
      );
      _dummy.rotation.set(p * 8 + i, p * 6 + i * 0.5, 0);
      _dummy.scale.setScalar(scaleFade * sv);
      _dummy.updateMatrix();
      mesh.setMatrixAt(i, _dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh ref={meshRef} args={[geom, mat, 15]} visible={false} frustumCulled={false} />
  );
}

function triggerImpactBeat(
  item: ArenaVfxItem,
  impulseBus: React.MutableRefObject<ArenaImpulseBus>
): void {
  const isSkillBlast =
    item.kind === 'hero_active_spear' ||
    item.kind === 'fire_meteor' ||
    item.kind === 'armor_burst_beam';
  const impactKey = item.shieldBlocked
    ? 'shield_block'
    : isSkillBlast
      ? item.element === 'water'
        ? 'skill_ice'
        : 'skill_fire'
      : item.kind === 'card_ranged_projectile'
        ? 'attack_ranged'
        : 'attack_melee';

  soundManager.play(impactKey, item.heavy ? 0.96 : 0.86, () =>
    item.shieldBlocked ? sfx.playShieldGain() : sfx.playAttackStrike(Boolean(item.heavy))
  );
  impulseBus.current.shakeEnergy = Math.max(
    impulseBus.current.shakeEnergy,
    item.heavy ? 1.05 : 0.78
  );
  if (item.impactTarget) {
    if (item.impactTarget.kind === 'hero') {
      impulseBus.current.heroHitElapsed[item.impactTarget.owner] = 0;
    } else {
      const k = `${item.impactTarget.owner}_${item.impactTarget.slotIndex}`;
      impulseBus.current.cardHitElapsed[k] = 0;
    }
  }
  if (item.onImpact) {
    queueMicrotask(item.onImpact);
  }
}

const SLASH_ARC_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SLASH_ARC_FRAG = /* glsl */ `
  varying vec2 vUv;
  uniform float uProgress;
  uniform vec3 uColor;

  void main() {
    float lead = clamp(uProgress * 1.55, 0.0, 1.0);
    float tail = clamp((uProgress - 0.25) * 1.45, 0.0, 1.0);
    float sweep = smoothstep(tail, tail + 0.18, vUv.x) * (1.0 - smoothstep(lead - 0.08, lead + 0.02, vUv.x));

    float arcProfile = sin(vUv.x * 3.14159265);
    float distFromCenter = abs(vUv.y - 0.5) * 2.0;
    float blade = smoothstep(arcProfile, arcProfile * 0.22, distFromCenter);

    float fade = 1.0 - smoothstep(0.55, 1.0, uProgress);
    float alpha = sweep * blade * fade;
    if (alpha < 0.02) discard;

    vec3 col = mix(uColor, vec3(1.0, 0.98, 0.9), smoothstep(0.35, 0.85, blade));
    gl_FragColor = vec4(col * 2.2, alpha);
  }
`;

/**
 * Melee Card-vs-Card Impact: Diagonal Slash Arc + 3D Shockwave Ring + 15-Spark InstancedMesh.
 */
function MeleeSlashVfx({
  item,
  impulseBus,
}: {
  item: ArenaVfxItem;
  impulseBus: React.MutableRefObject<ArenaImpulseBus>;
}) {
  const flashRef = useRef<THREE.Sprite>(null);
  const shockRingRef = useRef<THREE.Mesh>(null);
  const burstProgressRef = useRef(0);
  const impactFiredRef = useRef(false);
  const emberTex = useMemo(() => getRadialEmberTexture(), []);

  const slashGeo = useMemo(() => {
    const segs = 28;
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const rInner = 0.72;
    const rOuter = 1.48;
    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      const angle = THREE.MathUtils.lerp(-Math.PI * 0.45, Math.PI * 0.45, u);
      const ca = Math.cos(angle);
      const sa = Math.sin(angle);
      positions.push(ca * rInner, sa * rInner, 0);
      uvs.push(u, 0);
      positions.push(ca * rOuter, sa * rOuter, 0);
      uvs.push(u, 1);
      if (i < segs) {
        const a = i * 2;
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(indices);
    return g;
  }, []);

  const slashMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: SLASH_ARC_VERT,
        fragmentShader: SLASH_ARC_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        toneMapped: false,
        uniforms: {
          uProgress: { value: 0 },
          uColor: { value: new THREE.Color(item.color) },
        },
      }),
    [item.color]
  );

  useEffect(() => {
    return () => {
      slashGeo.dispose();
      slashMat.dispose();
    };
  }, [slashGeo, slashMat]);

  useFrame(() => {
    const p = Math.min(1, Math.max(0, (performance.now() - item.createdAt) / item.durationMs));
    const impactAt = item.flightRatio ?? 0.3;

    if (p >= impactAt && !impactFiredRef.current) {
      impactFiredRef.current = true;
      triggerImpactBeat(item, impulseBus);
    }

    const postP = p >= impactAt ? Math.min(1, (p - impactAt) / Math.max(0.01, 1 - impactAt)) : 0;
    slashMat.uniforms.uProgress.value = Math.min(1, postP * 1.45);
    burstProgressRef.current = postP;

    if (shockRingRef.current) {
      if (postP > 0) {
        shockRingRef.current.visible = true;
        const s = 0.45 + postP * 2.4;
        shockRingRef.current.scale.set(s, s, 1);
        (shockRingRef.current.material as THREE.MeshBasicMaterial).opacity =
          Math.pow(1 - postP, 1.35) * 0.88;
      } else {
        shockRingRef.current.visible = false;
      }
    }

    if (flashRef.current) {
      if (postP > 0) {
        flashRef.current.visible = true;
        const fp = Math.min(1, postP * 3.0);
        const s = 0.75 + fp * 2.2;
        flashRef.current.scale.set(s, s, 1);
        (flashRef.current.material as THREE.SpriteMaterial).opacity = Math.max(0, (1 - fp) * 0.95);
      } else {
        flashRef.current.visible = false;
      }
    }
  });

  return (
    <group>
      <mesh
        position={[item.to[0] - 0.15, item.to[1] + 0.52, item.to[2]]}
        rotation={[-Math.PI * 0.36, 0.15, -0.58]}
        geometry={slashGeo}
        material={slashMat}
      />
      <mesh
        ref={shockRingRef}
        position={[item.to[0], item.to[1] + 0.25, item.to[2]]}
        rotation={[-Math.PI / 2, 0, 0]}
        visible={false}
      >
        <torusGeometry args={[0.78, 0.075, 10, 28]} />
        <meshBasicMaterial
          color={item.color}
          transparent
          opacity={0}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
      <sprite ref={flashRef} position={[item.to[0], item.to[1] + 0.45, item.to[2]]} visible={false}>
        <spriteMaterial
          map={emberTex}
          color="#fff4d6"
          transparent
          opacity={0}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          toneMapped={false}
        />
      </sprite>
      <InstancedSparkBurst
        origin={[item.to[0], item.to[1] + 0.32, item.to[2]]}
        color={item.color}
        progressRef={burstProgressRef}
        spread={2.5}
      />
    </group>
  );
}

/**
 * Unified 3D Energy Spear / Arrowhead (Cone + Luminous Elemental Core + short thick Trail).
 * Accelerates with Ease-In Cubic (t*t*t) and triggers Beat-2 audio/shake/flash/HP synchronously
 * on the exact frame flight progress hits 1.0 inside useFrame.
 */
function EnergySpearImpactVfx({
  item,
  impulseBus,
}: {
  item: ArenaVfxItem;
  impulseBus: React.MutableRefObject<ArenaImpulseBus>;
}) {
  const spearRef = useRef<THREE.Group>(null);
  const shockRingRef = useRef<THREE.Mesh>(null);
  const flareRef = useRef<THREE.Sprite>(null);
  const burstProgressRef = useRef(0);
  const impactFiredRef = useRef(false);
  const emberTex = useMemo(() => getRadialEmberTexture(), []);

  const prevPos = useMemo(() => new THREE.Vector3(...item.from), [item.from]);
  const curPos = useMemo(() => new THREE.Vector3(...item.from), [item.from]);
  const lookTarget = useMemo(() => new THREE.Vector3(), []);
  const dirVec = useMemo(() => new THREE.Vector3(), []);

  const spearColor = item.element ? ELEMENT_VFX_COLOR[item.element] : item.color;
  const isHeroLance =
    item.kind === 'hero_active_spear' ||
    item.kind === 'fire_meteor' ||
    item.kind === 'armor_burst_beam' ||
    item.kind === 'shadow_chains';

  useFrame(() => {
    const rawElapsed = Math.max(0, performance.now() - item.createdAt);
    const totalP = Math.min(1, rawElapsed / item.durationMs);
    const flightEnd = item.flightRatio ?? 0.56;
    const flightProgress = Math.min(1, totalP / flightEnd);

    if (spearRef.current) {
      if (flightProgress < 1) {
        // Ease-In Cubic acceleration (coiled weight -> violent impact!)
        const ease = flightProgress * flightProgress * flightProgress;
        const arcHeight = isHeroLance ? 1.45 : 1.85;
        const startY = item.from[1] + (isHeroLance ? 1.35 : 0.72);
        const endY = item.to[1] + (item.impactTarget?.kind === 'hero' ? 1.05 : 0.45);

        prevPos.copy(curPos);
        curPos.set(
          THREE.MathUtils.lerp(item.from[0], item.to[0], ease),
          THREE.MathUtils.lerp(startY, endY, ease) + Math.sin(ease * Math.PI) * arcHeight,
          THREE.MathUtils.lerp(item.from[2], item.to[2], ease)
        );
        spearRef.current.position.copy(curPos);
        dirVec.copy(curPos).sub(prevPos);
        if (dirVec.lengthSq() > 0.00001) {
          lookTarget.copy(curPos).add(dirVec);
          spearRef.current.lookAt(lookTarget);
        }
        spearRef.current.visible = true;
      } else {
        spearRef.current.visible = false;
      }
    }

    // Exact Frame-Synced Beat-2 Impact when flightProgress >= 1.0
    if (flightProgress >= 1 && !impactFiredRef.current) {
      impactFiredRef.current = true;
      triggerImpactBeat(item, impulseBus);
    }

    const postP =
      flightProgress >= 1 ? Math.min(1, (totalP - flightEnd) / Math.max(0.01, 1 - flightEnd)) : 0;
    burstProgressRef.current = postP;

    if (shockRingRef.current) {
      if (postP > 0) {
        shockRingRef.current.visible = true;
        const s = 0.45 + postP * (isHeroLance ? 3.2 : 2.5);
        shockRingRef.current.scale.set(s, s, 1 + postP * 0.45);
        (shockRingRef.current.material as THREE.MeshBasicMaterial).opacity =
          Math.pow(1 - postP, 1.3) * 0.92;
      } else {
        shockRingRef.current.visible = false;
      }
    }

    if (flareRef.current) {
      if (postP > 0) {
        flareRef.current.visible = true;
        const s = 1.15 + postP * (isHeroLance ? 3.6 : 2.8);
        flareRef.current.scale.set(s, s, 1);
        (flareRef.current.material as THREE.SpriteMaterial).opacity =
          Math.pow(1 - postP, 1.5) * 0.96;
      } else {
        flareRef.current.visible = false;
      }
    }
  });

  const impactY = item.to[1] + (item.impactTarget?.kind === 'hero' ? 1.0 : 0.45);

  return (
    <group>
      <Trail width={isHeroLance ? 1.45 : 1.15} length={5} color={spearColor} attenuation={(w) => w}>
        <group ref={spearRef} position={item.from}>
          {/* Solid 3D Spearhead Cone aligned along +Z (lookAt forward axis) */}
          <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0, 0.45]}>
            <coneGeometry args={[isHeroLance ? 0.28 : 0.22, isHeroLance ? 1.4 : 1.15, 6]} />
            <meshBasicMaterial color="#fff8e6" toneMapped={false} />
          </mesh>
          {/* Glowing Elemental Core & Shaft */}
          <mesh position={[0, 0, -0.1]}>
            <octahedronGeometry args={[isHeroLance ? 0.34 : 0.26, 0]} />
            <meshBasicMaterial
              color={spearColor}
              transparent
              opacity={0.92}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
              toneMapped={false}
            />
          </mesh>
          <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0, -0.62]}>
            <cylinderGeometry
              args={[isHeroLance ? 0.12 : 0.09, 0.05, isHeroLance ? 1.6 : 1.25, 6]}
            />
            <meshBasicMaterial
              color={spearColor}
              transparent
              opacity={0.85}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
              toneMapped={false}
            />
          </mesh>
        </group>
      </Trail>

      {/* Expanding 3D Torus Shockwave Ring on Impact */}
      <mesh
        ref={shockRingRef}
        position={[item.to[0], impactY * 0.65, item.to[2]]}
        rotation={[-Math.PI / 2, 0, 0]}
        visible={false}
      >
        <torusGeometry args={[0.88, 0.088, 10, 30]} />
        <meshBasicMaterial
          color={spearColor}
          transparent
          opacity={0}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>

      <sprite ref={flareRef} position={[item.to[0], impactY, item.to[2]]} visible={false}>
        <spriteMaterial
          map={emberTex}
          color="#fff4d6"
          transparent
          opacity={0}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          toneMapped={false}
        />
      </sprite>

      <InstancedSparkBurst
        origin={[item.to[0], impactY, item.to[2]]}
        color={spearColor}
        progressRef={burstProgressRef}
        spread={isHeroLance ? 3.2 : 2.6}
      />
    </group>
  );
}

/** MARINA Active (Freeze): Jagged crystalline ice spikes erupting around target slot */
function FrostPrisonVfx({ item }: { item: ArenaVfxItem }) {
  const groupRef = useRef<THREE.Group>(null);
  const progressRef = useRef(0);
  useFrame(() => {
    const p = Math.min(1, Math.max(0, (performance.now() - item.createdAt) / item.durationMs));
    progressRef.current = p;
    if (!groupRef.current) return;
    const rise = Math.min(1, p * 3.4);
    const fade = p > 0.7 ? 1 - (p - 0.7) / 0.3 : 1;
    groupRef.current.scale.set(1, rise, 1);
    groupRef.current.traverse((obj) => {
      const m = (obj as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (m && 'opacity' in m) m.opacity = fade * 0.85;
    });
  });

  return (
    <group>
      <group ref={groupRef} position={[item.to[0], 0.05, item.to[2]]}>
        {[0, 1, 2, 3, 4, 5].map((i) => {
          const a = (i / 6) * Math.PI * 2;
          return (
            <mesh
              key={i}
              position={[Math.cos(a) * 0.78, 0.72, Math.sin(a) * 0.92]}
              rotation={[Math.sin(a) * 0.25, a, -Math.cos(a) * 0.25]}
            >
              <coneGeometry args={[0.24, 1.65, 5]} />
              <meshStandardMaterial
                color="#bae6fd"
                emissive="#38bdf8"
                emissiveIntensity={1.8}
                transparent
                opacity={0.85}
                roughness={0.1}
                toneMapped={false}
              />
            </mesh>
          );
        })}
      </group>
      <InstancedSparkBurst
        origin={[item.to[0], 0.4, item.to[2]]}
        color="#7dd3fc"
        progressRef={progressRef}
        spread={2.0}
      />
    </group>
  );
}

/** MARINA Heal: Ascending luminous soft radial-gradient healing embers */
function WaterHealVfx({ item }: { item: ArenaVfxItem }) {
  const flareRef = useRef<THREE.Sprite>(null);
  const emberTex = useMemo(() => getRadialEmberTexture(), []);

  useFrame(() => {
    const p = Math.min(1, Math.max(0, (performance.now() - item.createdAt) / item.durationMs));
    if (flareRef.current) {
      flareRef.current.position.y = 0.5 + p * 1.6;
      const s = 1.6 + Math.sin(p * Math.PI) * 1.4;
      flareRef.current.scale.set(s, s, 1);
      (flareRef.current.material as THREE.SpriteMaterial).opacity = Math.sin(p * Math.PI) * 0.75;
    }
  });

  return (
    <group position={[item.to[0], 0.1, item.to[2]]}>
      <sprite ref={flareRef}>
        <spriteMaterial
          map={emberTex}
          color="#34d399"
          transparent
          opacity={0.7}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          toneMapped={false}
        />
      </sprite>
      <SoftEmberParticles
        count={24}
        area={[2.2, 2.2, 2.2]}
        position={[0, 1.1, 0]}
        size={0.22}
        speed={1.4}
        opacity={0.95}
        color="#6ee7b7"
      />
    </group>
  );
}

/** TERRA Active: Golden hexagonal geodesic bastion shield dome (no pointLight!) */
function EarthDomeVfx({ item }: { item: ArenaVfxItem }) {
  const groupRef = useRef<THREE.Group>(null);
  const domeRef = useRef<THREE.Mesh>(null);
  const wireRef = useRef<THREE.Mesh>(null);

  useFrame((_, delta) => {
    const p = Math.min(1, Math.max(0, (performance.now() - item.createdAt) / item.durationMs));
    if (groupRef.current) groupRef.current.rotation.y += delta * 1.6;
    const grow = Math.min(1, p * 3.8);
    const fade = p > 0.65 ? 1 - (p - 0.65) / 0.35 : 1;
    if (domeRef.current) {
      domeRef.current.scale.setScalar(0.6 + grow * 1.4);
      (domeRef.current.material as THREE.MeshStandardMaterial).opacity = fade * 0.32;
    }
    if (wireRef.current) {
      wireRef.current.scale.setScalar(0.62 + grow * 1.48);
      (wireRef.current.material as THREE.MeshBasicMaterial).opacity = fade * 0.9;
    }
  });

  return (
    <group position={[item.to[0], 0.15, item.to[2]]}>
      <group ref={groupRef} position={[0, 0.9, 0]}>
        <mesh ref={domeRef}>
          <icosahedronGeometry args={[1.15, 1]} />
          <meshStandardMaterial
            color="#f5c451"
            emissive="#f59e0b"
            emissiveIntensity={2.0}
            transparent
            opacity={0.32}
            roughness={0.18}
            metalness={0.5}
            depthWrite={false}
            toneMapped={false}
          />
        </mesh>
        <mesh ref={wireRef}>
          <icosahedronGeometry args={[1.18, 1]} />
          <meshBasicMaterial
            color="#fef08a"
            wireframe
            transparent
            opacity={0.9}
            depthWrite={false}
            toneMapped={false}
          />
        </mesh>
      </group>
    </group>
  );
}

/** AERO Active: Sweeping emerald cyclone ember vortex across the arena (no pointLight!) */
function WindCycloneVfx({ item }: { item: ArenaVfxItem }) {
  const groupRef = useRef<THREE.Group>(null);
  useFrame((_, delta) => {
    const p = Math.min(1, Math.max(0, (performance.now() - item.createdAt) / item.durationMs));
    if (!groupRef.current) return;
    groupRef.current.rotation.y += delta * 10;
    groupRef.current.position.x = THREE.MathUtils.lerp(-4.6, 4.6, p);
    const fade = Math.sin(p * Math.PI);
    groupRef.current.scale.setScalar(0.75 + fade * 0.55);
  });

  return (
    <group ref={groupRef} position={[-4.6, 0.25, item.to[2] * 0.45]}>
      <SoftEmberParticles
        count={32}
        area={[2.4, 2.8, 2.4]}
        position={[0, 1.3, 0]}
        size={0.22}
        speed={2.2}
        opacity={0.95}
        color="#6ee7b7"
      />
    </group>
  );
}

/** Dramatic Energy Burst for Trap / Shadow Wave / Blood Ritual using 15-spark InstancedMesh */
function EnergyBurstVfx({ item }: { item: ArenaVfxItem }) {
  const progressRef = useRef(0);
  const flareRef = useRef<THREE.Sprite>(null);
  const emberTex = useMemo(() => getRadialEmberTexture(), []);

  useFrame(() => {
    const p = Math.min(1, Math.max(0, (performance.now() - item.createdAt) / item.durationMs));
    progressRef.current = p;
    if (flareRef.current) {
      const s = 1.2 + p * 3.8;
      flareRef.current.scale.set(s, s, 1);
      (flareRef.current.material as THREE.SpriteMaterial).opacity = Math.pow(1 - p, 1.4) * 0.9;
    }
  });

  return (
    <group>
      <sprite ref={flareRef} position={[item.to[0], 0.48, item.to[2]]}>
        <spriteMaterial
          map={emberTex}
          color={item.color}
          transparent
          opacity={0.9}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          toneMapped={false}
        />
      </sprite>
      <InstancedSparkBurst
        origin={[item.to[0], 0.35, item.to[2]]}
        color={item.color}
        progressRef={progressRef}
        spread={item.kind === 'shadow_wave' ? 4.0 : 2.8}
      />
    </group>
  );
}

export const ArenaVfx3D: React.FC<{
  items: ArenaVfxItem[];
  impulseBus: React.MutableRefObject<ArenaImpulseBus>;
}> = ({ items, impulseBus }) => {
  return (
    <group>
      {items.map((item) => {
        switch (item.kind) {
          case 'melee_slash':
            return <MeleeSlashVfx key={item.id} item={item} impulseBus={impulseBus} />;
          case 'card_ranged_projectile':
          case 'projectile':
          case 'hero_active_spear':
          case 'fire_meteor':
          case 'armor_burst_beam':
          case 'shadow_chains':
            return <EnergySpearImpactVfx key={item.id} item={item} impulseBus={impulseBus} />;
          case 'frost_prison':
            return <FrostPrisonVfx key={item.id} item={item} />;
          case 'water_heal':
            return <WaterHealVfx key={item.id} item={item} />;
          case 'earth_dome':
            return <EarthDomeVfx key={item.id} item={item} />;
          case 'wind_cyclone':
            return <WindCycloneVfx key={item.id} item={item} />;
          default:
            return <EnergyBurstVfx key={item.id} item={item} />;
        }
      })}
    </group>
  );
};
