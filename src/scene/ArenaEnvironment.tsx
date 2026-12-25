import React, { useMemo } from 'react';
import * as THREE from 'three';
import type { ElementType } from '../types/game';
import { SoftEmberParticles } from './ElementalAuraShader';
import { createArenaMedallionTexture, createObsidianStoneTextures } from './textures';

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

const BRAZIER_POSITIONS: [number, number, number][] = [
  [-6.35, 0.18, -3.72],
  [6.35, 0.18, -3.72],
  [-6.35, 0.18, 3.72],
  [6.35, 0.18, 3.72],
];

// Dark carved obsidian temple columns framing the distant sanctuary behind & flanking the board
const TEMPLE_PILLARS: Array<{ pos: [number, number, number]; radius: number; height: number }> = [
  { pos: [-11.5, 2.4, -7.8], radius: 0.72, height: 9.2 },
  { pos: [-6.4, 2.6, -9.4], radius: 0.78, height: 9.8 },
  { pos: [-1.8, 2.8, -10.5], radius: 0.82, height: 10.2 },
  { pos: [1.8, 2.8, -10.5], radius: 0.82, height: 10.2 },
  { pos: [6.4, 2.6, -9.4], radius: 0.78, height: 9.8 },
  { pos: [11.5, 2.4, -7.8], radius: 0.72, height: 9.2 },
  { pos: [-12.2, 2.2, -1.8], radius: 0.68, height: 8.6 },
  { pos: [12.2, 2.2, -1.8], radius: 0.68, height: 8.6 },
];

export const ArenaEnvironment: React.FC<ArenaEnvironmentProps> = ({
  playerElement,
  aiElement,
  playerHeroPos,
  aiHeroPos,
}) => {
  const stoneTex = useMemo(() => createObsidianStoneTextures(), []);
  const medallionTex = useMemo(() => createArenaMedallionTexture(), []);

  const spotTarget = useMemo(() => {
    const obj = new THREE.Object3D();
    obj.position.set(0, 0, 0);
    return obj;
  }, []);

  const aiGlow = ELEMENT_GLOW[aiElement];
  const playerGlow = ELEMENT_GLOW[playerElement];

  return (
    <group>
      {/* Warm dark obsidian-umber atmosphere with exponential temple fog */}
      <color attach="background" args={['#100b08']} />
      <fogExp2 attach="fog" args={['#100b08', 0.036]} />

      {/* Strict 3-light budget: 1 Hemisphere + 1 Shadow SpotLight (1024px) + 1 Board Key Directional */}
      <hemisphereLight args={['#ffdcb2', '#100c12', 0.35]} />

      <primitive object={spotTarget} />
      <spotLight
        position={[0.8, 12.8, 2.4]}
        target={spotTarget}
        angle={0.76}
        penumbra={0.58}
        intensity={135}
        distance={30}
        decay={1.65}
        color="#ffe2ba"
        castShadow
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
        shadow-camera-near={3}
        shadow-camera-far={26}
        shadow-bias={-0.0004}
        shadow-normalBias={0.025}
      />

      {/* Soft-white overhead DirectionalLight focused across all 10 card slots for crisp card art & stats */}
      <directionalLight
        position={[0.6, 13.5, 3.8]}
        intensity={1.45}
        color="#fff8ee"
      />

      {/* Surrounding Sanctuary Stone Floor */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -1.12, 0]} receiveShadow>
        <planeGeometry args={[56, 56]} />
        <meshStandardMaterial
          map={stoneTex.map}
          bumpMap={stoneTex.bumpMap}
          bumpScale={0.14}
          roughnessMap={stoneTex.roughnessMap}
          color="#131012"
          roughness={0.94}
          metalness={0.1}
        />
      </mesh>

      {/* Multi-Layered Stepped Obsidian Pedestal — Tier 3 (Broad Sanctuary Base) */}
      <mesh position={[0, -0.94, 0]} receiveShadow>
        <boxGeometry args={[16.2, 0.36, 10.6]} />
        <meshStandardMaterial
          map={stoneTex.map}
          bumpMap={stoneTex.bumpMap}
          bumpScale={0.12}
          roughnessMap={stoneTex.roughnessMap}
          color="#171418"
          roughness={0.9}
          metalness={0.14}
        />
      </mesh>

      {/* Stepped Obsidian Pedestal — Tier 2 (Mid Carved Step + Brass Trim Lip) */}
      <mesh position={[0, -0.62, 0]} receiveShadow castShadow>
        <boxGeometry args={[14.8, 0.34, 9.3]} />
        <meshStandardMaterial
          map={stoneTex.map}
          bumpMap={stoneTex.bumpMap}
          bumpScale={0.14}
          roughnessMap={stoneTex.roughnessMap}
          color="#1b181d"
          roughness={0.86}
          metalness={0.18}
        />
      </mesh>
      <mesh position={[0, -0.44, 0]} receiveShadow>
        <boxGeometry args={[14.92, 0.04, 9.42]} />
        <meshStandardMaterial color="#8f6b28" roughness={0.36} metalness={0.85} />
      </mesh>

      {/* Stepped Obsidian Pedestal — Tier 1 (Main Carved Volcanic Arena Slab) */}
      <mesh position={[0, -0.24, 0]} receiveShadow castShadow>
        <boxGeometry args={[13.6, 0.48, 8.2]} />
        <meshStandardMaterial
          map={stoneTex.map}
          bumpMap={stoneTex.bumpMap}
          bumpScale={0.16}
          roughnessMap={stoneTex.roughnessMap}
          color="#211d22"
          roughness={0.84}
          metalness={0.18}
        />
      </mesh>

      {/* Burnished Brass Outer Beveled Frame Rails (4 sides) */}
      <mesh position={[0, 0.045, -4.14]} castShadow receiveShadow>
        <boxGeometry args={[13.94, 0.15, 0.22]} />
        <meshStandardMaterial color="#b98d36" roughness={0.32} metalness={0.88} />
      </mesh>
      <mesh position={[0, 0.045, 4.14]} castShadow receiveShadow>
        <boxGeometry args={[13.94, 0.15, 0.22]} />
        <meshStandardMaterial color="#b98d36" roughness={0.32} metalness={0.88} />
      </mesh>
      <mesh position={[-6.86, 0.045, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.22, 0.15, 8.48]} />
        <meshStandardMaterial color="#b98d36" roughness={0.32} metalness={0.88} />
      </mesh>
      <mesh position={[6.86, 0.045, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.22, 0.15, 8.48]} />
        <meshStandardMaterial color="#b98d36" roughness={0.32} metalness={0.88} />
      </mesh>

      {/* Dedicated Player Hero Obsidian Pedestal OUTSIDE left board frame (clear of Slot I) */}
      <group position={[playerHeroPos[0], 0, playerHeroPos[2]]}>
        <mesh position={[0, -0.58, 0]} receiveShadow castShadow>
          <cylinderGeometry args={[1.38, 1.68, 1.12, 8]} />
          <meshStandardMaterial
            map={stoneTex.map}
            bumpMap={stoneTex.bumpMap}
            bumpScale={0.14}
            roughnessMap={stoneTex.roughnessMap}
            color="#1c181e"
            roughness={0.84}
            metalness={0.2}
          />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.015, 0]}>
          <ringGeometry args={[1.18, 1.35, 8]} />
          <meshStandardMaterial
            color="#cfa247"
            roughness={0.3}
            metalness={0.9}
            emissive={playerGlow}
            emissiveIntensity={0.45}
          />
        </mesh>
      </group>

      {/* Dedicated AI Hero Obsidian Pedestal OUTSIDE north board frame */}
      <group position={[aiHeroPos[0], 0, aiHeroPos[2]]}>
        <mesh position={[0, -0.58, 0]} receiveShadow castShadow>
          <cylinderGeometry args={[1.32, 1.6, 1.12, 8]} />
          <meshStandardMaterial
            map={stoneTex.map}
            bumpMap={stoneTex.bumpMap}
            bumpScale={0.14}
            roughnessMap={stoneTex.roughnessMap}
            color="#1c181e"
            roughness={0.84}
            metalness={0.2}
          />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.015, 0]}>
          <ringGeometry args={[1.12, 1.28, 8]} />
          <meshStandardMaterial
            color="#cfa247"
            roughness={0.3}
            metalness={0.9}
            emissive={aiGlow}
            emissiveIntensity={0.45}
          />
        </mesh>
      </group>

      {/* Inlaid Arcane Center Medallion & Dividing Battle Line */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.006, 0]} receiveShadow>
        <planeGeometry args={[7.4, 7.4]} />
        <meshStandardMaterial
          map={medallionTex}
          transparent
          opacity={0.74}
          roughness={0.44}
          metalness={0.72}
          emissive="#c89b3c"
          emissiveIntensity={0.22}
        />
      </mesh>

      {/* Solid Burnished Brass Dividing Strip across the center */}
      <mesh position={[0, 0.018, 0]} receiveShadow>
        <boxGeometry args={[12.8, 0.028, 0.06]} />
        <meshStandardMaterial
          color="#cfa247"
          roughness={0.28}
          metalness={0.9}
          emissive="#8a621c"
          emissiveIntensity={0.3}
        />
      </mesh>

      {/* Dark Sanctuary Temple Pillars ringing the background so arena sits inside a real hall */}
      {TEMPLE_PILLARS.map((pillar, idx) => (
        <group key={idx} position={pillar.pos}>
          <mesh castShadow receiveShadow>
            <cylinderGeometry args={[pillar.radius * 0.88, pillar.radius, pillar.height, 8]} />
            <meshStandardMaterial
              map={stoneTex.map}
              bumpMap={stoneTex.bumpMap}
              bumpScale={0.14}
              color="#1b171b"
              roughness={0.88}
              metalness={0.16}
            />
          </mesh>
          {/* Stone Plinth Base */}
          <mesh position={[0, -pillar.height * 0.42, 0]} receiveShadow>
            <cylinderGeometry args={[pillar.radius * 1.12, pillar.radius * 1.24, 0.9, 8]} />
            <meshStandardMaterial color="#141115" roughness={0.9} metalness={0.14} />
          </mesh>
          {/* Burnished Brass Pillar Collar */}
          <mesh position={[0, -pillar.height * 0.2, 0]}>
            <cylinderGeometry args={[pillar.radius * 0.98, pillar.radius * 1.0, 0.22, 8]} />
            <meshStandardMaterial color="#a67c2e" roughness={0.36} metalness={0.86} />
          </mesh>
        </group>
      ))}

      {/* Four Corner Iron & Brass Fire Braziers */}
      {BRAZIER_POSITIONS.map((pos, idx) => (
        <group key={idx} position={pos}>
          <mesh position={[0, -0.04, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.38, 0.48, 0.34, 8]} />
            <meshStandardMaterial color="#1a181c" roughness={0.84} metalness={0.22} />
          </mesh>
          <mesh position={[0, 0.2, 0]} castShadow>
            <cylinderGeometry args={[0.42, 0.28, 0.22, 8]} />
            <meshStandardMaterial color="#9e7429" roughness={0.38} metalness={0.86} />
          </mesh>
          <mesh position={[0, 0.28, 0]}>
            <cylinderGeometry args={[0.31, 0.24, 0.08, 12]} />
            <meshStandardMaterial
              color="#d97528"
              emissive="#ff5a14"
              emissiveIntensity={1.45}
              roughness={0.62}
            />
          </mesh>
          <SoftEmberParticles
            count={6}
            area={[0.5, 0.9, 0.5]}
            position={[0, 0.68, 0]}
            size={0.1}
            speed={0.75}
            opacity={0.42}
            color="#ffb55c"
          />
        </group>
      ))}

      {/* Soft Radial-Gradient Sanctuary Embers drifting over the table */}
      <SoftEmberParticles
        count={42}
        area={[16, 4.2, 11]}
        position={[0, 2.0, -0.6]}
        size={0.14}
        speed={0.28}
        opacity={0.55}
        color="#f0c878"
      />
    </group>
  );
};
