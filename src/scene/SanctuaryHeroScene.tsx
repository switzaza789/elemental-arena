import React, { Suspense, useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { ContactShadows, Environment, useTexture } from '@react-three/drei';
import { Bloom, EffectComposer, Vignette } from '@react-three/postprocessing';
import * as THREE from 'three';
import type { HeroEquipmentSelection } from '../data/equipment';
import type { ElementType, HeroId } from '../types/game';
import { useCourtyardPbrMaps } from './courtyardPbr';
import {
  ElementalAuraShader,
  getRadialEmberTexture,
  SoftEmberParticles,
} from './ElementalAuraShader';
import { createArenaMedallionTexture } from './textures';
import { ScenePerfMonitor } from './ScenePerfMonitor';

const HERO_IDS: HeroId[] = ['ignis', 'marina', 'terra', 'aero', 'umbra'];

const ELEMENT_PALETTE: Record<
  ElementType,
  { keyColor: string; rimColor: string; sparkColor: string }
> = {
  fire: { keyColor: '#ff7033', rimColor: '#ff944d', sparkColor: '#ffd28a' },
  water: { keyColor: '#38bdf8', rimColor: '#67d4ff', sparkColor: '#b8f2ff' },
  earth: { keyColor: '#f0bc52', rimColor: '#f5cb70', sparkColor: '#fce4a6' },
  wind: { keyColor: '#34d399', rimColor: '#5ce6b2', sparkColor: '#bbfce0' },
  dark: { keyColor: '#b366ff', rimColor: '#c98aff', sparkColor: '#ebd4ff' },
};

const LOBBY_ELEMENT_ATMOSPHERE: Record<
  ElementType,
  { bg: string; fog: string; envIntensity: number; floorTint: string; daisTint: string }
> = {
  fire: {
    bg: '#140806',
    fog: '#1e0b08',
    envIntensity: 0.78,
    floorTint: '#9a705d',
    daisTint: '#a67b66',
  },
  water: {
    bg: '#06111f',
    fog: '#0a1b2e',
    envIntensity: 0.88,
    floorTint: '#7a9ab8',
    daisTint: '#8cb0d1',
  },
  earth: {
    bg: '#140f06',
    fog: '#21180a',
    envIntensity: 0.84,
    floorTint: '#b89b6e',
    daisTint: '#c9ad7f',
  },
  wind: {
    bg: '#061410',
    fog: '#0a2019',
    envIntensity: 0.86,
    floorTint: '#7ba695',
    daisTint: '#8db8a6',
  },
  dark: {
    bg: '#0c0514',
    fog: '#150921',
    envIntensity: 0.72,
    floorTint: '#7a698f',
    daisTint: '#88749e',
  },
};

function HeroStandee25D({
  heroId,
  isCompact,
  onHeroTap,
}: {
  heroId: HeroId;
  isCompact: boolean;
  onHeroTap?: () => void;
}) {
  const tex = useTexture(`/heroes/${heroId}.webp`);
  const groupRef = useRef<THREE.Group>(null);
  const matRef = useRef<THREE.MeshBasicMaterial>(null);
  const enterRef = useRef(0);

  useMemo(() => {
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    tex.needsUpdate = true;
  }, [tex]);

  useEffect(() => {
    enterRef.current = 0;
    if (groupRef.current) {
      groupRef.current.position.set(0, -0.16, -0.2);
      groupRef.current.scale.set(1, 1, 1);
    }
    if (matRef.current) {
      matRef.current.opacity = 0;
    }
  }, [heroId]);

  const { width, height } = useMemo(() => {
    const img = tex.image as { width?: number; height?: number } | undefined;
    const aspect =
      img && img.width && img.height && img.height > 0 ? img.width / img.height : 0.72;
    const h = isCompact ? 2.45 : 2.65;
    return { width: h * aspect, height: h };
  }, [tex, isCompact]);

  useFrame(({ clock }, delta) => {
    const dt = Math.min(delta, 0.05);
    const t = clock.elapsedTime;
    const ep = Math.min(1, enterRef.current + dt / 0.42);
    enterRef.current = ep;
    const eased = 1 - Math.pow(1 - ep, 3);
    const enterLift = -0.16 * (1 - eased);
    const enterZ = -0.2 * (1 - eased);

    if (groupRef.current) {
      const breath = Math.sin(t * 2.1);
      // Pivot sits at boots (local y = 0) so breathing never lifts feet off the dais
      groupRef.current.scale.y = 1 + breath * 0.012;
      groupRef.current.position.y = Math.max(0, breath * 0.008) + enterLift;
      groupRef.current.position.z = enterZ;
    }
    if (matRef.current) {
      matRef.current.opacity = eased;
    }
  });

  return (
    <group ref={groupRef} position={[0, 0, 0]}>
      <mesh
        position={[0, height / 2, 0]}
        onClick={(e) => {
          e.stopPropagation();
          onHeroTap?.();
        }}
        onPointerOver={() => {
          document.body.style.cursor = 'pointer';
        }}
        onPointerOut={() => {
          document.body.style.cursor = 'auto';
        }}
      >
        <planeGeometry args={[width, height]} />
        <meshBasicMaterial
          ref={matRef}
          map={tex}
          transparent
          alphaTest={0.05}
          side={THREE.DoubleSide}
        />
      </mesh>
    </group>
  );
}

interface SanctuaryInteriorProps {
  heroId: HeroId;
  element: ElementType;
  forceShowcase: boolean;
  onHeroTap?: () => void;
}

function SanctuaryInterior({
  heroId,
  element,
  forceShowcase,
  onHeroTap,
}: SanctuaryInteriorProps) {
  const palette = ELEMENT_PALETTE[element];
  const atmosphere = LOBBY_ELEMENT_ATMOSPHERE[element];
  const floorPbr = useCourtyardPbrMaps(7, 7);
  const daisPbr = useCourtyardPbrMaps(2, 2);
  const medallionTex = useMemo(() => createArenaMedallionTexture(), []);
  const rimGlowTex = useMemo(() => getRadialEmberTexture(), []);
  const normalScale = useMemo(() => new THREE.Vector2(0.85, 0.85), []);
  const { size } = useThree();
  const isCompact = size.width < 900;

  const rimLightRef = useRef<THREE.DirectionalLight>(null);
  const ringRef = useRef<THREE.Mesh>(null);
  const targetRimColor = useMemo(() => new THREE.Color(), []);

  const altarX = isCompact ? 0 : -1.55;
  const altarZ = -0.3;

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const t = state.clock.elapsedTime;
    targetRimColor.set(palette.rimColor);

    if (rimLightRef.current) {
      rimLightRef.current.color.lerp(targetRimColor, Math.min(1, dt * 3.5));
      rimLightRef.current.intensity = 1.85 + Math.sin(t * 2.8) * 0.14;
    }
    if (ringRef.current) {
      ringRef.current.rotation.z = t * 0.04;
    }

    const baseX = isCompact ? 0 : 0.2;
    const baseY = isCompact ? 1.55 : 1.32;
    const baseZ = isCompact ? 6.0 : 5.05;
    const parallaxX = isCompact ? Math.sin(t * 0.55) * 0.24 : state.pointer.x * 0.42;
    const parallaxY = isCompact ? Math.cos(t * 0.42) * 0.06 : state.pointer.y * 0.18;

    state.camera.position.x = THREE.MathUtils.lerp(
      state.camera.position.x,
      baseX + parallaxX,
      Math.min(1, dt * 3.2)
    );
    state.camera.position.y = THREE.MathUtils.lerp(
      state.camera.position.y,
      baseY + parallaxY,
      Math.min(1, dt * 3.2)
    );
    state.camera.position.z = THREE.MathUtils.lerp(
      state.camera.position.z,
      baseZ,
      Math.min(1, dt * 3.2)
    );
    state.camera.lookAt(isCompact ? 0 : -0.15, isCompact ? 0.92 : 0.98, -0.3);
  });

  return (
    <>
      <color attach="background" args={[atmosphere.bg]} />
      <Suspense fallback={null}>
        <Environment files="/hdri/twilight.hdr" environmentIntensity={atmosphere.envIntensity} />
      </Suspense>

      <fog attach="fog" args={[atmosphere.fog, 4.8, 13.5]} />

      {/* 3-Point Stage Lighting (strictly 3 real-time lights per AGENTS.md) */}
      <directionalLight
        position={[altarX - 3.2, 4.8, 4.4]}
        intensity={1.9}
        color="#ffebd2"
        castShadow
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
        shadow-camera-near={1}
        shadow-camera-far={16}
        shadow-camera-left={-3.5}
        shadow-camera-right={3.5}
        shadow-camera-top={3.5}
        shadow-camera-bottom={-3.5}
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
      />
      <directionalLight position={[altarX + 4.8, 2.4, 2.6]} intensity={0.65} color="#82b8ff" />
      <directionalLight
        ref={rimLightRef}
        position={[altarX + 0.4, 3.6, altarZ - 4.8]}
        intensity={1.85}
        color={palette.rimColor}
      />

      {/* 2.5D Parallax Hero Standee Stage */}
      <group position={[altarX, -0.328, altarZ]}>
        {/* Soft elemental Rim Glow halo behind the standee */}
        <mesh position={[0, 1.4, -1.65]}>
          <planeGeometry args={[5.4, 5.4]} />
          <meshBasicMaterial
            map={rimGlowTex}
            color={palette.rimColor}
            transparent
            opacity={0.34}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
            toneMapped={false}
          />
        </mesh>

        {/* Toned-down 3D Elemental Aura behind/under the standee (-45% brightness) */}
        <group position={[0, 0, -0.08]}>
          <ElementalAuraShader
            element={element}
            intensity={forceShowcase ? 0.56 : 0.44}
            isMobile={isCompact}
            groundY={0.018}
          />
        </group>

        <Suspense fallback={null}>
          <HeroStandee25D heroId={heroId} isCompact={isCompact} onHeroTap={onHeroTap} />
        </Suspense>

        <ContactShadows
          position={[0, 0.01, 0]}
          frames={1}
          opacity={0.72}
          scale={5}
          blur={1.8}
          far={2.6}
          color="#161b2e"
        />
      </group>

      {/* Real PBR Cobblestone Courtyard Floor */}
      <mesh position={[0, -0.95, 0]} receiveShadow>
        <cylinderGeometry args={[16, 16.6, 0.5, 48]} />
        <meshStandardMaterial
          map={floorPbr.map}
          normalMap={floorPbr.normalMap}
          normalScale={normalScale}
          roughnessMap={floorPbr.roughnessMap}
          aoMap={floorPbr.aoMap}
          aoMapIntensity={0.85}
          color={atmosphere.floorTint}
          roughness={1.0}
          metalness={0.05}
        />
      </mesh>

      {/* Raised Real PBR Stone Hero Dais */}
      <mesh position={[altarX, -0.52, altarZ]} receiveShadow>
        <cylinderGeometry args={[2.02, 2.48, 0.36, 8]} />
        <meshStandardMaterial
          map={daisPbr.map}
          normalMap={daisPbr.normalMap}
          normalScale={normalScale}
          roughnessMap={daisPbr.roughnessMap}
          aoMap={daisPbr.aoMap}
          aoMapIntensity={0.85}
          color={atmosphere.daisTint}
          roughness={1.0}
          metalness={0.06}
        />
      </mesh>

      {/* Burnished Gold Dais Rim */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[altarX, -0.335, altarZ]}>
        <ringGeometry args={[1.88, 2.04, 8]} />
        <meshStandardMaterial color="#dfb052" roughness={0.28} metalness={0.88} />
      </mesh>

      {/* Slowly Turning Engraved Medallion */}
      <mesh ref={ringRef} rotation={[-Math.PI / 2, 0, 0]} position={[altarX, -0.33, altarZ]}>
        <planeGeometry args={[3.7, 3.7]} />
        <meshStandardMaterial
          map={medallionTex}
          transparent
          opacity={0.78}
          roughness={0.4}
          metalness={0.72}
          emissive={palette.keyColor}
          emissiveIntensity={0.2}
        />
      </mesh>

      {/* Soft Radial-Gradient Background Ember Particles (reduced opacity) */}
      <SoftEmberParticles
        count={isCompact ? 22 : 40}
        area={[9.5, 5.2, 6.5]}
        position={[altarX, 1.4, altarZ - 0.8]}
        size={isCompact ? 0.12 : 0.14}
        speed={0.28}
        opacity={0.45}
        color={palette.sparkColor}
      />

      {/* Desktop-only Selective Bloom + Vignette (disabled on mobile for 60fps) */}
      {!isCompact && (
        <EffectComposer multisampling={0}>
          <Bloom mipmapBlur luminanceThreshold={1.05} intensity={0.45} />
          <Vignette darkness={0.38} />
        </EffectComposer>
      )}
    </>
  );
}

interface SanctuaryHeroSceneProps {
  heroId: HeroId;
  modelUrl?: string;
  equipment?: HeroEquipmentSelection;
  element: ElementType;
  forceShowcase: boolean;
  onHeroHoverChange?: (hovering: boolean) => void;
  onHeroTap?: () => void;
}

export const SanctuaryHeroScene: React.FC<SanctuaryHeroSceneProps> = ({
  heroId,
  element,
  forceShowcase,
  onHeroTap,
}) => {
  return (
    <div className="fixed inset-0 z-0 bg-[#090807]">
      <Canvas
        shadows
        dpr={[1, 1.5]}
        camera={{ position: [0.2, 1.32, 5.05], fov: 38, near: 0.1, far: 45 }}
        gl={{
          powerPreference: 'high-performance',
          antialias: true,
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.0,
        }}
      >
        <Suspense fallback={null}>
          <SanctuaryInterior
            heroId={heroId}
            element={element}
            forceShowcase={forceShowcase}
            onHeroTap={onHeroTap}
          />
        </Suspense>
        <ScenePerfMonitor />
      </Canvas>
    </div>
  );
};

HERO_IDS.forEach((id) => {
  useTexture.preload(`/heroes/${id}.webp`);
});
