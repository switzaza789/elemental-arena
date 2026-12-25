import React, { Suspense, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { ContactShadows, Environment } from '@react-three/drei';
import { Bloom, EffectComposer, Vignette } from '@react-three/postprocessing';
import * as THREE from 'three';
import type { HeroEquipmentSelection } from '../data/equipment';
import type { ElementType, HeroId } from '../types/game';
import { SoftEmberParticles } from './ElementalAuraShader';
import { HeroModelViewer } from './HeroModelViewer';
import { createArenaMedallionTexture, createObsidianStoneTextures } from './textures';

const ELEMENT_PALETTE: Record<
  ElementType,
  { keyColor: string; rimColor: string; sparkColor: string; bgColor: string }
> = {
  fire: {
    keyColor: '#ff4d14',
    rimColor: '#c82b0c',
    sparkColor: '#ffbe66',
    bgColor: '#130c09',
  },
  water: {
    keyColor: '#38bdf8',
    rimColor: '#2594d4',
    sparkColor: '#9ceeff',
    bgColor: '#09121c',
  },
  earth: {
    keyColor: '#eab348',
    rimColor: '#c48a28',
    sparkColor: '#f7d586',
    bgColor: '#14100a',
  },
  wind: {
    keyColor: '#22c55e',
    rimColor: '#16a36a',
    sparkColor: '#96f7b8',
    bgColor: '#091410',
  },
  dark: {
    keyColor: '#a855f7',
    rimColor: '#7c3aed',
    sparkColor: '#e2c2ff',
    bgColor: '#100a18',
  },
};

function createSoftBacklightTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 10, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,0.8)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.28)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

interface SanctuaryInteriorProps {
  heroId: HeroId;
  modelUrl?: string;
  equipment?: HeroEquipmentSelection;
  element: ElementType;
  forceShowcase: boolean;
  onHeroHoverChange?: (hovering: boolean) => void;
  onHeroTap?: () => void;
}

function SanctuaryInterior({
  heroId,
  modelUrl,
  equipment,
  element,
  forceShowcase,
  onHeroHoverChange,
  onHeroTap,
}: SanctuaryInteriorProps) {
  const palette = ELEMENT_PALETTE[element];
  const stoneTex = useMemo(() => createObsidianStoneTextures(), []);
  const medallionTex = useMemo(() => createArenaMedallionTexture(), []);
  const glowTex = useMemo(() => createSoftBacklightTexture(), []);
  const { size } = useThree();
  const isCompact = size.width < 900;

  const rimLightRef = useRef<THREE.PointLight>(null);
  const ringRef = useRef<THREE.Mesh>(null);
  const targetRimColor = useMemo(() => new THREE.Color(), []);

  const altarX = isCompact ? 0 : -1.55;
  const altarZ = -0.3;

  useFrame((state, delta) => {
    const t = state.clock.elapsedTime;
    targetRimColor.set(palette.keyColor);

    if (rimLightRef.current) {
      rimLightRef.current.color.lerp(targetRimColor, Math.min(1, delta * 3.5));
      rimLightRef.current.intensity = 28 + Math.sin(t * 4.0) * 2.2;
    }
    if (ringRef.current) {
      ringRef.current.rotation.z = t * 0.04;
    }

    const baseX = isCompact ? 0 : 0.2;
    const baseY = isCompact ? 2.05 : 1.65;
    const baseZ = isCompact ? 6.6 : 5.3;

    state.camera.position.x = THREE.MathUtils.lerp(
      state.camera.position.x,
      baseX + state.pointer.x * 0.3,
      Math.min(1, delta * 3)
    );
    state.camera.position.y = THREE.MathUtils.lerp(
      state.camera.position.y,
      baseY + state.pointer.y * 0.14,
      Math.min(1, delta * 3)
    );
    state.camera.position.z = THREE.MathUtils.lerp(
      state.camera.position.z,
      baseZ,
      Math.min(1, delta * 3)
    );
    state.camera.lookAt(isCompact ? 0 : 0.05, isCompact ? 0.55 : 0.85, -0.3);
  });

  const pillarAngles = [0.48, 1.18, 2.0, -0.48, -1.18];

  return (
    <>
      <color attach="background" args={[palette.bgColor]} />
      <fog attach="fog" args={[palette.bgColor, 10, 26]} />

      {/* 1. Night HDRI Environment for realistic metallic PBR reflections */}
      <Suspense fallback={null}>
        <Environment preset="night" environmentIntensity={0.8} />
      </Suspense>

      {/* Subtle dark ambient bounce so recesses stay deep Dark Fantasy without crushing black */}
      <hemisphereLight args={['#d8c2a6', '#100e16', 0.25]} />

      {/* 1a. 3-Point Lighting: Warm Key Light angled 45 deg (sculpts armor without blowing out chest) */}
      <directionalLight
        position={[altarX - 3.6, 4.6, 3.6]}
        intensity={1.85}
        color="#ffd6a5"
        castShadow
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-near={1}
        shadow-camera-far={16}
        shadow-camera-left={-3.5}
        shadow-camera-right={3.5}
        shadow-camera-top={3.5}
        shadow-camera-bottom={-3.5}
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
      />

      {/* 1b. 3-Point Lighting: Dark Cool Fill Light on opposite side for dramatic shadow modeling */}
      <directionalLight position={[altarX + 4.4, 2.0, 2.2]} intensity={0.48} color="#4d6fa3" />

      {/* 1c. 3-Point Lighting: Deep Orange-Red / Elemental Rim Light behind hero to carve silhouette */}
      <pointLight
        ref={rimLightRef}
        position={[altarX + 0.15, 2.45, altarZ - 2.05]}
        color={palette.keyColor}
        intensity={28}
        distance={12}
        decay={2}
      />

      {/* Soft Luminous Elemental Backdrop Aura */}
      <mesh position={[altarX, 1.08, altarZ - 1.55]}>
        <planeGeometry args={[5.0, 5.0]} />
        <meshBasicMaterial
          map={glowTex}
          color={palette.rimColor}
          transparent
          opacity={0.45}
          depthWrite={false}
        />
      </mesh>

      {/* 2 & 4. Hero Altar Group: feet stand directly on magic circle dais (no inner disc) + ContactShadows */}
      <group position={[altarX, -0.328, altarZ]}>
        <HeroModelViewer
          key={`${heroId}_${modelUrl ?? equipment?.skinId ?? 'default'}`}
          heroId={heroId}
          modelUrl={modelUrl}
          equipment={equipment}
          position={[0, 0, 0]}
          rotation={[0, isCompact ? 0 : 0.24, 0]}
          scale={isCompact ? 1.18 : 1.25}
          forceShowcase={forceShowcase}
          hidePedestal
          isMobile={isCompact}
          onHoverChange={onHeroHoverChange}
          onClick={onHeroTap}
        />

        <ContactShadows
          position={[0, 0.01, 0]}
          frames={1}
          opacity={0.75}
          scale={5}
          blur={1.8}
          far={2.6}
          color="#000000"
        />
      </group>

      {/* Sanctuary Obsidian Floor */}
      <mesh position={[0, -0.95, 0]} receiveShadow>
        <cylinderGeometry args={[12, 12.6, 0.5, 48]} />
        <meshStandardMaterial
          map={stoneTex.map}
          bumpMap={stoneTex.bumpMap}
          bumpScale={0.08}
          roughnessMap={stoneTex.roughnessMap}
          color="#242028"
          roughness={0.8}
          metalness={0.18}
        />
      </mesh>

      {/* Raised Central Altar Dais */}
      <mesh position={[altarX, -0.52, altarZ]} receiveShadow>
        <cylinderGeometry args={[2.0, 2.45, 0.36, 8]} />
        <meshStandardMaterial
          map={stoneTex.map}
          bumpMap={stoneTex.bumpMap}
          bumpScale={0.05}
          color="#231f25"
          roughness={0.72}
          metalness={0.25}
        />
      </mesh>

      {/* Burnished Brass Altar Rim */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[altarX, -0.335, altarZ]}>
        <ringGeometry args={[1.88, 2.02, 8]} />
        <meshStandardMaterial color="#d4a648" roughness={0.28} metalness={0.9} />
      </mesh>

      {/* Slowly Turning Engraved Medallion */}
      <mesh ref={ringRef} rotation={[-Math.PI / 2, 0, 0]} position={[altarX, -0.33, altarZ]}>
        <planeGeometry args={[3.7, 3.7]} />
        <meshStandardMaterial
          map={medallionTex}
          transparent
          opacity={0.75}
          roughness={0.4}
          metalness={0.72}
          emissive={palette.keyColor}
          emissiveIntensity={0.28}
        />
      </mesh>

      {/* Background Carved Stone Pillars clearly lit by temple glow */}
      {pillarAngles.map((angle, idx) => {
        const radius = 6.2;
        const x = Math.sin(angle) * radius;
        const z = -Math.cos(angle) * radius - 1.5;
        return (
          <group key={idx} position={[x, 1.8, z]}>
            <mesh castShadow receiveShadow>
              <cylinderGeometry args={[0.42, 0.54, 5.6, 8]} />
              <meshStandardMaterial
                map={stoneTex.map}
                color="#231f26"
                roughness={0.82}
                metalness={0.18}
              />
            </mesh>
            <mesh position={[0, -1.5, 0]}>
              <cylinderGeometry args={[0.5, 0.52, 0.18, 8]} />
              <meshStandardMaterial color="#c49438" roughness={0.3} metalness={0.9} />
            </mesh>
          </group>
        );
      })}

      {/* Soft Radial-Gradient Background Ember Particles (circular glow, never square) */}
      <SoftEmberParticles
        count={isCompact ? 28 : 56}
        area={[9.5, 5.2, 6.5]}
        position={[altarX, 1.4, altarZ - 0.8]}
        size={isCompact ? 0.13 : 0.16}
        speed={0.38}
        opacity={0.78}
        color={palette.sparkColor}
      />

      {/* 2. Selective Post-Processing: Bloom strictly on HDR emissives/flames (> 1.0) + Dark Fantasy Vignette */}
      <EffectComposer multisampling={0}>
        <Bloom mipmapBlur luminanceThreshold={1.0} intensity={0.8} />
        <Vignette darkness={0.6} />
      </EffectComposer>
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
  modelUrl,
  equipment,
  element,
  forceShowcase,
  onHeroHoverChange,
  onHeroTap,
}) => {
  return (
    <div className="fixed inset-0 z-0">
      <Canvas
        shadows
        dpr={[1, 1.5]}
        camera={{ position: [0.2, 1.65, 5.3], fov: 40, near: 0.1, far: 40 }}
        gl={{
          powerPreference: 'high-performance',
          antialias: false,
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.0,
        }}
      >
        <SanctuaryInterior
          heroId={heroId}
          modelUrl={modelUrl}
          equipment={equipment}
          element={element}
          forceShowcase={forceShowcase}
          onHeroHoverChange={onHeroHoverChange}
          onHeroTap={onHeroTap}
        />
      </Canvas>
    </div>
  );
};
