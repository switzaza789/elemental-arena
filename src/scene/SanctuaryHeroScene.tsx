import React, { Suspense, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { ContactShadows, Environment } from '@react-three/drei';
import { Bloom, EffectComposer, Vignette } from '@react-three/postprocessing';
import * as THREE from 'three';
import type { HeroEquipmentSelection } from '../data/equipment';
import type { ElementType, HeroId } from '../types/game';
import { useCourtyardPbrMaps } from './courtyardPbr';
import { SoftEmberParticles } from './ElementalAuraShader';
import { HeroModelViewer } from './HeroModelViewer';
import { LOBBY_ELEMENT_ATMOSPHERE, LobbyElementalBackdrop } from './LobbyElementalBackdrop';
import { createArenaMedallionTexture } from './textures';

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
  const atmosphere = LOBBY_ELEMENT_ATMOSPHERE[element];
  const floorPbr = useCourtyardPbrMaps(7, 7);
  const daisPbr = useCourtyardPbrMaps(2, 2);
  const medallionTex = useMemo(() => createArenaMedallionTexture(), []);
  const normalScale = useMemo(() => new THREE.Vector2(0.85, 0.85), []);
  const { size } = useThree();
  const isCompact = size.width < 900;

  const rimLightRef = useRef<THREE.DirectionalLight>(null);
  const ringRef = useRef<THREE.Mesh>(null);
  const targetRimColor = useMemo(() => new THREE.Color(), []);

  const altarX = isCompact ? 0 : -1.55;
  const altarZ = -0.3;

  useFrame((state, delta) => {
    const t = state.clock.elapsedTime;
    targetRimColor.set(palette.rimColor);

    if (rimLightRef.current) {
      rimLightRef.current.color.lerp(targetRimColor, Math.min(1, delta * 3.5));
      rimLightRef.current.intensity = 2.0 + Math.sin(t * 3.2) * 0.16;
    }
    if (ringRef.current) {
      ringRef.current.rotation.z = t * 0.04;
    }

    const baseX = isCompact ? 0 : 0.2;
    const baseY = isCompact ? 1.85 : 1.32;
    const baseZ = isCompact ? 6.2 : 5.05;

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
    state.camera.lookAt(isCompact ? 0 : 0.05, isCompact ? 0.85 : 0.98, -0.3);
  });

  return (
    <>
      {/* Unique Elemental Background & Atmospheric Fog per Hero */}
      <color attach="background" args={[atmosphere.bg]} />
      <Suspense fallback={null}>
        <Environment files="/hdri/twilight.hdr" environmentIntensity={atmosphere.envIntensity} />
      </Suspense>

      {/* Atmospheric fog tinted per hero element blending far stone into backdrop */}
      <fog attach="fog" args={[atmosphere.fog, 5.5, 16.5]} />

      {/* RoV 3-Point Hero Showcase Lighting complementing the real Twilight HDRI */}
      <directionalLight
        position={[altarX - 3.2, 4.8, 4.4]}
        intensity={2.1}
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

      <directionalLight position={[altarX + 4.8, 2.4, 2.6]} intensity={0.75} color="#82b8ff" />

      <directionalLight
        ref={rimLightRef}
        position={[altarX + 0.4, 3.6, altarZ - 4.8]}
        intensity={2.0}
        color={palette.rimColor}
      />

      {/* Hero Altar Group: feet stand directly on PBR stone dais + baked ContactShadows */}
      <group position={[altarX, -0.328, altarZ]}>
        <HeroModelViewer
          key={`${heroId}_${modelUrl ?? equipment?.skinId ?? 'default'}`}
          heroId={heroId}
          modelUrl={modelUrl}
          equipment={equipment}
          position={[0, 0, 0]}
          rotation={[0, isCompact ? 0 : 0.12, 0]}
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
          opacity={0.72}
          scale={5}
          blur={1.8}
          far={2.6}
          color="#161b2e"
        />
      </group>

      {/* Unique 3D CC0 Elemental Backdrop Props behind the Hero Dais */}
      <LobbyElementalBackdrop element={element} altarX={altarX} altarZ={altarZ} />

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
          opacity={0.82}
          roughness={0.4}
          metalness={0.72}
          emissive={palette.keyColor}
          emissiveIntensity={0.24}
        />
      </mesh>

      {/* Soft Radial-Gradient Background Ember Particles */}
      <SoftEmberParticles
        count={isCompact ? 24 : 44}
        area={[9.5, 5.2, 6.5]}
        position={[altarX, 1.4, altarZ - 0.8]}
        size={isCompact ? 0.12 : 0.14}
        speed={0.3}
        opacity={0.68}
        color={palette.sparkColor}
      />

      {/* Selective Bloom strictly on HDR emissives/flames + Subtle Vignette */}
      <EffectComposer multisampling={0}>
        <Bloom mipmapBlur luminanceThreshold={1.0} intensity={0.65} />
        <Vignette darkness={0.34} />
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
    <div className="fixed inset-0 z-0 bg-[#090807]">
      <Canvas
        shadows
        dpr={[1, 1.5]}
        camera={{ position: [0.2, 1.32, 5.05], fov: 38, near: 0.1, far: 45 }}
        gl={{
          powerPreference: 'high-performance',
          antialias: false,
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.0,
        }}
      >
        <Suspense fallback={null}>
          <SanctuaryInterior
            heroId={heroId}
            modelUrl={modelUrl}
            equipment={equipment}
            element={element}
            forceShowcase={forceShowcase}
            onHeroHoverChange={onHeroHoverChange}
            onHeroTap={onHeroTap}
          />
        </Suspense>
      </Canvas>
    </div>
  );
};
