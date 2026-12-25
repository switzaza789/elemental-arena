import React, { useMemo } from 'react';
import * as THREE from 'three';
import type { ElementType } from '../types/game';
import { ArenaDiorama } from './ArenaDiorama';
import { useBoardSlatePbrMaps, useCourtyardPbrMaps } from './courtyardPbr';
import { SoftEmberParticles } from './ElementalAuraShader';
import { createArenaMedallionTexture } from './textures';

const ELEMENT_GLOW: Record<ElementType, string> = {
  fire: '#ff6a28',
  water: '#38bdf8',
  earth: '#eab308',
  wind: '#10b981',
  dark: '#a855f7',
};

interface ArenaEnvironmentProps {
  playerElement: ElementType;
  aiElement: ElementType;
  playerHeroPos: [number, number, number];
  aiHeroPos: [number, number, number];
}

export const ArenaEnvironment: React.FC<ArenaEnvironmentProps> = ({
  playerElement,
  aiElement,
  playerHeroPos,
  aiHeroPos,
}) => {
  // Outer courtyard uses cobblestone_floor_08; inner board & pedestal tops use smooth dark stone_tiles_02
  const groundPbr = useCourtyardPbrMaps(14, 14);
  const boardSlatePbr = useBoardSlatePbrMaps(2.4, 1.5);
  const daisSlatePbr = useBoardSlatePbrMaps(1, 1);
  const medallionTex = useMemo(() => createArenaMedallionTexture(), []);
  const groundNormalScale = useMemo(() => new THREE.Vector2(0.85, 0.85), []);
  const slateNormalScale = useMemo(() => new THREE.Vector2(0.45, 0.45), []);

  const spotTarget = useMemo(() => {
    const obj = new THREE.Object3D();
    obj.position.set(0, 0, 0);
    return obj;
  }, []);

  const aiGlow = ELEMENT_GLOW[aiElement];
  const playerGlow = ELEMENT_GLOW[playerElement];

  return (
    <group>
      {/* Deeper twilight fog pulling cool shadow around outer edges to focus attention on the 10-slot board */}
      <color attach="background" args={['#171d2b']} />
      <fogExp2 attach="fog" args={['#171d2b', 0.032]} />

      {/* Strict 3-Light Budget: Low Cool Hemisphere + Focused Warm Center SpotLight + Soft Cool Rim */}
      <hemisphereLight args={['#5274b8', '#2a2220', 0.48]} />

      <primitive object={spotTarget} />
      <spotLight
        position={[3.6, 14.8, 4.4]}
        target={spotTarget}
        angle={0.78}
        penumbra={0.62}
        intensity={225}
        distance={36}
        decay={1.55}
        color="#ffe4be"
        castShadow
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
        shadow-camera-near={3}
        shadow-camera-far={30}
        shadow-bias={-0.0004}
        shadow-normalBias={0.025}
      />

      <directionalLight position={[-8.5, 9.5, -7.5]} intensity={0.28} color="#7ea4e0" />

      {/* Outer Courtyard Cobblestone Floor (muted #a89b8c so it frames rather than competes) */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -1.12, 0]} receiveShadow>
        <planeGeometry args={[72, 72]} />
        <meshStandardMaterial
          map={groundPbr.map}
          normalMap={groundPbr.normalMap}
          normalScale={groundNormalScale}
          roughnessMap={groundPbr.roughnessMap}
          aoMap={groundPbr.aoMap}
          aoMapIntensity={0.9}
          color="#a89b8c"
          roughness={1.0}
          metalness={0.04}
        />
      </mesh>

      {/* Stepped Dark Brushed-Stone Arena Plinth — Tier 3 (solid matte side stone, zero stretched bricks) */}
      <mesh position={[0, -0.94, 0]} receiveShadow>
        <boxGeometry args={[16.2, 0.36, 10.6]} />
        <meshStandardMaterial color="#2a2931" roughness={0.78} metalness={0.18} />
      </mesh>

      {/* Stepped Dark Brushed-Stone Plinth — Tier 2 + Burnished Gold Trim Lip */}
      <mesh position={[0, -0.62, 0]} receiveShadow castShadow>
        <boxGeometry args={[14.8, 0.34, 9.3]} />
        <meshStandardMaterial color="#32313b" roughness={0.74} metalness={0.2} />
      </mesh>
      <mesh position={[0, -0.44, 0]} receiveShadow>
        <boxGeometry args={[14.94, 0.045, 9.44]} />
        <meshStandardMaterial color="#c99b42" roughness={0.32} metalness={0.86} />
      </mesh>

      {/* Tier 1 Main Board Body (solid dark brushed stone sides) + Smooth Dark Slate PBR Top */}
      <mesh position={[0, -0.25, 0]} receiveShadow castShadow>
        <boxGeometry args={[13.6, 0.46, 8.2]} />
        <meshStandardMaterial color="#2a2932" roughness={0.72} metalness={0.22} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.012, 0]} receiveShadow>
        <planeGeometry args={[13.52, 8.12]} />
        <meshStandardMaterial
          map={boardSlatePbr.map}
          normalMap={boardSlatePbr.normalMap}
          normalScale={slateNormalScale}
          roughnessMap={boardSlatePbr.roughnessMap}
          aoMap={boardSlatePbr.aoMap}
          aoMapIntensity={0.85}
          color="#555866"
          roughness={0.96}
          metalness={0.08}
        />
      </mesh>

      {/* Burnished Gold Outer Frame Rails (4 sides) */}
      <mesh position={[0, 0.045, -4.14]} castShadow receiveShadow>
        <boxGeometry args={[13.94, 0.15, 0.24]} />
        <meshStandardMaterial color="#cfa148" roughness={0.32} metalness={0.86} />
      </mesh>
      <mesh position={[0, 0.045, 4.14]} castShadow receiveShadow>
        <boxGeometry args={[13.94, 0.15, 0.24]} />
        <meshStandardMaterial color="#cfa148" roughness={0.32} metalness={0.86} />
      </mesh>
      <mesh position={[-6.86, 0.045, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.24, 0.15, 8.48]} />
        <meshStandardMaterial color="#cfa148" roughness={0.32} metalness={0.86} />
      </mesh>
      <mesh position={[6.86, 0.045, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.24, 0.15, 8.48]} />
        <meshStandardMaterial color="#cfa148" roughness={0.32} metalness={0.86} />
      </mesh>

      {/* Player Hero Octagonal Pedestal: Smooth Slate Top + Solid Dark Brushed Sides + Metallic Bevel */}
      <group position={[playerHeroPos[0], 0, playerHeroPos[2]]}>
        {/* Solid dark brushed-stone sides (zero stretched UVs) */}
        <mesh position={[0, -0.58, 0]} receiveShadow castShadow>
          <cylinderGeometry args={[1.38, 1.66, 1.12, 8]} />
          <meshStandardMaterial color="#2a2932" roughness={0.7} metalness={0.28} />
        </mesh>
        {/* Metallic beveled collar rim */}
        <mesh position={[0, -0.06, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[1.44, 1.48, 0.1, 8]} />
          <meshStandardMaterial color="#c99d46" roughness={0.32} metalness={0.88} />
        </mesh>
        {/* Flat smooth dark slate PBR top cap */}
        <mesh rotation={[-Math.PI / 2, 0, Math.PI / 8]} position={[0, -0.006, 0]} receiveShadow>
          <circleGeometry args={[1.34, 8]} />
          <meshStandardMaterial
            map={daisSlatePbr.map}
            normalMap={daisSlatePbr.normalMap}
            normalScale={slateNormalScale}
            roughnessMap={daisSlatePbr.roughnessMap}
            aoMap={daisSlatePbr.aoMap}
            aoMapIntensity={0.8}
            color="#5a5e6e"
            roughness={0.92}
            metalness={0.08}
          />
        </mesh>
        {/* Elemental inlaid ring */}
        <mesh rotation={[-Math.PI / 2, 0, Math.PI / 8]} position={[0, -0.002, 0]}>
          <ringGeometry args={[1.18, 1.34, 8]} />
          <meshStandardMaterial
            color="#d8ab4e"
            roughness={0.28}
            metalness={0.9}
            emissive={playerGlow}
            emissiveIntensity={0.5}
          />
        </mesh>
      </group>

      {/* AI Hero Octagonal Pedestal: Smooth Slate Top + Solid Dark Brushed Sides + Silver/Gold Bevel */}
      <group position={[aiHeroPos[0], 0, aiHeroPos[2]]}>
        <mesh position={[0, -0.58, 0]} receiveShadow castShadow>
          <cylinderGeometry args={[1.32, 1.58, 1.12, 8]} />
          <meshStandardMaterial color="#2a2932" roughness={0.7} metalness={0.28} />
        </mesh>
        <mesh position={[0, -0.06, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[1.38, 1.42, 0.1, 8]} />
          <meshStandardMaterial color="#9fa6b8" roughness={0.32} metalness={0.88} />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, Math.PI / 8]} position={[0, -0.006, 0]} receiveShadow>
          <circleGeometry args={[1.28, 8]} />
          <meshStandardMaterial
            map={daisSlatePbr.map}
            normalMap={daisSlatePbr.normalMap}
            normalScale={slateNormalScale}
            roughnessMap={daisSlatePbr.roughnessMap}
            aoMap={daisSlatePbr.aoMap}
            aoMapIntensity={0.8}
            color="#5a5e6e"
            roughness={0.92}
            metalness={0.08}
          />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, Math.PI / 8]} position={[0, -0.002, 0]}>
          <ringGeometry args={[1.12, 1.28, 8]} />
          <meshStandardMaterial
            color="#b7c0d4"
            roughness={0.28}
            metalness={0.9}
            emissive={aiGlow}
            emissiveIntensity={0.5}
          />
        </mesh>
      </group>

      {/* Engraved Gold Arcane Circle & Center Dividing Strip popping cleanly against dark slate */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.006, 0]} receiveShadow>
        <planeGeometry args={[7.4, 7.4]} />
        <meshStandardMaterial
          map={medallionTex}
          transparent
          opacity={0.9}
          roughness={0.4}
          metalness={0.74}
          emissive="#e0a942"
          emissiveIntensity={0.28}
        />
      </mesh>
      <mesh position={[0, 0.018, 0]} receiveShadow>
        <boxGeometry args={[12.8, 0.028, 0.06]} />
        <meshStandardMaterial
          color="#dfb254"
          roughness={0.28}
          metalness={0.9}
          emissive="#b57f22"
          emissiveIntensity={0.32}
        />
      </mesh>

      {/* Optional Blender /models/arena_diorama.glb (Draco-enabled, graceful fallback if missing) */}
      <ArenaDiorama />

      {/* Subtle Ambient Dust Motes */}
      <SoftEmberParticles
        count={28}
        area={[16, 4.2, 11]}
        position={[0, 2.0, -0.6]}
        size={0.11}
        speed={0.2}
        opacity={0.4}
        color="#ffe2a8"
      />
    </group>
  );
};
