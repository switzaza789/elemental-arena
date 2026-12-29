import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import type { ElementType } from '../types/game';
import { ArenaDiorama } from './ArenaDiorama';
import { useBoardSlatePbrMaps, useCourtyardPbrMaps } from './courtyardPbr';
import { SoftEmberParticles } from './ElementalAuraShader';
import { createArenaMedallionTexture } from './textures';

function buildRoundedRectShape(width: number, depth: number, radius: number): THREE.Shape {
  const hw = width / 2;
  const hd = depth / 2;
  const r = Math.min(radius, hw, hd);
  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hd);
  shape.lineTo(hw - r, -hd);
  shape.absarc(hw - r, -hd + r, r, -Math.PI / 2, 0, false);
  shape.lineTo(hw, hd - r);
  shape.absarc(hw - r, hd - r, r, 0, Math.PI / 2, false);
  shape.lineTo(-hw + r, hd);
  shape.absarc(-hw + r, hd - r, r, Math.PI / 2, Math.PI, false);
  shape.lineTo(-hw, -hd + r);
  shape.absarc(-hw + r, -hd + r, r, Math.PI, Math.PI * 1.5, false);
  return shape;
}

function createRoundedSlabGeometry(
  width: number,
  depth: number,
  height: number,
  radius: number,
  bevelSize = 0.06
): THREE.ExtrudeGeometry {
  const shape = buildRoundedRectShape(width, depth, radius);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.01, height - bevelSize * 2),
    bevelEnabled: bevelSize > 0,
    bevelThickness: bevelSize,
    bevelSize,
    bevelSegments: 2,
    curveSegments: 18,
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, -height / 2 + bevelSize, 0);
  geo.computeVertexNormals();
  return geo;
}

function createRoundedCapGeometry(
  width: number,
  depth: number,
  radius: number
): THREE.ShapeGeometry {
  const shape = buildRoundedRectShape(width, depth, radius);
  const geo = new THREE.ShapeGeometry(shape, 20);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  // Normalize planar UVs to [0, 1] so boardSlatePbr tiles seamlessly
  for (let i = 0; i < pos.count; i += 1) {
    uv.setXY(i, pos.getX(i) / width + 0.5, pos.getY(i) / depth + 0.5);
  }
  uv.needsUpdate = true;
  geo.rotateX(-Math.PI / 2);
  return geo;
}

function createRoundedFrameGeometry(
  outerW: number,
  outerD: number,
  innerW: number,
  innerD: number,
  height: number,
  outerRadius: number,
  innerRadius: number
): THREE.ExtrudeGeometry {
  const shape = buildRoundedRectShape(outerW, outerD, outerRadius);
  const holePath = new THREE.Path(buildRoundedRectShape(innerW, innerD, innerRadius).getPoints(20));
  shape.holes.push(holePath);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.01, height - 0.04),
    bevelEnabled: true,
    bevelThickness: 0.02,
    bevelSize: 0.02,
    bevelSegments: 2,
    curveSegments: 20,
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, -height / 2 + 0.02, 0);
  geo.computeVertexNormals();
  return geo;
}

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

  const arenaGeos = useMemo(
    () => ({
      tier3: createRoundedSlabGeometry(16.2, 10.6, 0.36, 2.25, 0.05),
      tier2: createRoundedSlabGeometry(14.8, 9.3, 0.34, 1.95, 0.05),
      tier2Lip: createRoundedSlabGeometry(14.94, 9.44, 0.05, 1.98, 0.01),
      tier1: createRoundedSlabGeometry(13.6, 8.2, 0.46, 1.65, 0.04),
      topSlate: createRoundedCapGeometry(13.52, 8.12, 1.62),
      goldRail: createRoundedFrameGeometry(13.94, 8.48, 13.46, 8.0, 0.15, 1.74, 1.6),
    }),
    []
  );

  useEffect(() => {
    return () => {
      Object.values(arenaGeos).forEach((g) => g.dispose());
    };
  }, [arenaGeos]);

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

      {/* Stepped Dark Brushed-Stone Curved Colosseum Plinth — Tier 3 */}
      <mesh geometry={arenaGeos.tier3} position={[0, -0.94, 0]} receiveShadow>
        <meshStandardMaterial color="#2a2931" roughness={0.78} metalness={0.18} />
      </mesh>

      {/* Stepped Dark Brushed-Stone Curved Plinth — Tier 2 + Burnished Gold Trim Lip */}
      <mesh geometry={arenaGeos.tier2} position={[0, -0.62, 0]} receiveShadow castShadow>
        <meshStandardMaterial color="#32313b" roughness={0.74} metalness={0.2} />
      </mesh>
      <mesh geometry={arenaGeos.tier2Lip} position={[0, -0.44, 0]} receiveShadow>
        <meshStandardMaterial color="#c99b42" roughness={0.32} metalness={0.86} />
      </mesh>

      {/* Tier 1 Curved Main Board Body + Smooth Dark Slate PBR Top */}
      <mesh geometry={arenaGeos.tier1} position={[0, -0.25, 0]} receiveShadow castShadow>
        <meshStandardMaterial color="#2a2932" roughness={0.72} metalness={0.22} />
      </mesh>
      <mesh geometry={arenaGeos.topSlate} position={[0, -0.012, 0]} receiveShadow>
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

      {/* Continuous Curved Burnished Gold Outer Frame Rail */}
      <mesh geometry={arenaGeos.goldRail} position={[0, 0.045, 0]} castShadow receiveShadow>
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
