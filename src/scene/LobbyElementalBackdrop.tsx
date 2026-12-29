import React, { Suspense, useMemo } from 'react';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import type { ElementType } from '../types/game';

interface PropPlacement {
  url: string;
  position: [number, number, number];
  rotationY?: number;
  targetHeight: number;
}

export const LOBBY_ELEMENT_ATMOSPHERE: Record<
  ElementType,
  { bg: string; fog: string; envIntensity: number; floorTint: string; daisTint: string }
> = {
  fire: {
    bg: '#1c0b09',
    fog: '#260e0a',
    envIntensity: 0.72,
    floorTint: '#9a705d',
    daisTint: '#a67b66',
  },
  water: {
    bg: '#091829',
    fog: '#0d2238',
    envIntensity: 0.85,
    floorTint: '#7a9ab8',
    daisTint: '#8cb0d1',
  },
  earth: {
    bg: '#1c1509',
    fog: '#2a1f0c',
    envIntensity: 0.82,
    floorTint: '#b89b6e',
    daisTint: '#c9ad7f',
  },
  wind: {
    bg: '#091c16',
    fog: '#0d2920',
    envIntensity: 0.84,
    floorTint: '#7ba695',
    daisTint: '#8db8a6',
  },
  dark: {
    bg: '#12081c',
    fog: '#1b0c29',
    envIntensity: 0.65,
    floorTint: '#7a698f',
    daisTint: '#88749e',
  },
};

const BASE_Y = -0.7;

const BACKDROP_LAYOUTS: Record<ElementType, PropPlacement[]> = {
  fire: [
    { url: '/models/lobby_props/arch.glb', position: [0.0, BASE_Y, -4.4], targetHeight: 4.5 },
    { url: '/models/lobby_props/torch.glb', position: [-1.85, BASE_Y, -2.5], targetHeight: 2.2 },
    { url: '/models/lobby_props/torch.glb', position: [1.85, BASE_Y, -2.5], targetHeight: 2.2 },
    {
      url: '/models/lobby_props/banner.glb',
      position: [-2.85, BASE_Y, -3.5],
      rotationY: 0.3,
      targetHeight: 3.1,
    },
    {
      url: '/models/lobby_props/banner.glb',
      position: [2.85, BASE_Y, -3.5],
      rotationY: -0.3,
      targetHeight: 3.1,
    },
  ],
  water: [
    { url: '/models/lobby_props/arch.glb', position: [0.0, BASE_Y, -4.6], targetHeight: 4.4 },
    { url: '/models/lobby_props/column.glb', position: [-2.7, BASE_Y, -3.1], targetHeight: 3.8 },
    { url: '/models/lobby_props/column.glb', position: [2.7, BASE_Y, -3.1], targetHeight: 3.8 },
    {
      url: '/models/lobby_props/column_broken.glb',
      position: [-1.95, BASE_Y, -1.9],
      rotationY: 0.5,
      targetHeight: 1.9,
    },
    {
      url: '/models/lobby_props/column_broken.glb',
      position: [2.05, BASE_Y, -2.1],
      rotationY: -0.4,
      targetHeight: 1.6,
    },
  ],
  earth: [
    {
      url: '/models/lobby_props/decorative_wall.glb',
      position: [-2.2, BASE_Y, -4.2],
      rotationY: 0.16,
      targetHeight: 3.3,
    },
    {
      url: '/models/lobby_props/decorative_wall.glb',
      position: [2.2, BASE_Y, -4.2],
      rotationY: -0.16,
      targetHeight: 3.3,
    },
    {
      url: '/models/lobby_props/statue_horse.glb',
      position: [-2.85, BASE_Y, -2.3],
      rotationY: 0.55,
      targetHeight: 2.9,
    },
    {
      url: '/models/lobby_props/statue_horse.glb',
      position: [2.85, BASE_Y, -2.3],
      rotationY: -0.55,
      targetHeight: 2.9,
    },
  ],
  wind: [
    {
      url: '/models/lobby_props/dead_tree.glb',
      position: [-2.85, BASE_Y, -3.6],
      rotationY: 0.35,
      targetHeight: 4.8,
    },
    {
      url: '/models/lobby_props/dead_tree.glb',
      position: [2.95, BASE_Y, -3.9],
      rotationY: -0.7,
      targetHeight: 4.5,
    },
    {
      url: '/models/lobby_props/column_broken.glb',
      position: [-1.4, BASE_Y, -2.8],
      rotationY: 0.25,
      targetHeight: 2.1,
    },
    {
      url: '/models/lobby_props/banner.glb',
      position: [1.55, BASE_Y, -2.9],
      rotationY: -0.35,
      targetHeight: 2.9,
    },
  ],
  dark: [
    {
      url: '/models/lobby_props/fence_straight.glb',
      position: [-1.7, BASE_Y, -3.6],
      rotationY: 0.12,
      targetHeight: 2.0,
    },
    {
      url: '/models/lobby_props/fence_straight.glb',
      position: [1.7, BASE_Y, -3.6],
      rotationY: -0.12,
      targetHeight: 2.0,
    },
    { url: '/models/lobby_props/column.glb', position: [-3.0, BASE_Y, -3.5], targetHeight: 4.1 },
    { url: '/models/lobby_props/column.glb', position: [3.0, BASE_Y, -3.5], targetHeight: 4.1 },
    { url: '/models/lobby_props/torch.glb', position: [-1.9, BASE_Y, -2.1], targetHeight: 2.1 },
    { url: '/models/lobby_props/torch.glb', position: [1.9, BASE_Y, -2.1], targetHeight: 2.1 },
  ],
};

function NormalizedProp({ url, position, rotationY = 0, targetHeight }: PropPlacement) {
  const { scene } = useGLTF(url, true);
  const { cloned, scale, yOffset } = useMemo(() => {
    const c = scene.clone(true);
    const box = new THREE.Box3().setFromObject(c);
    const size = new THREE.Vector3();
    box.getSize(size);
    const s = size.y > 0.001 ? targetHeight / size.y : 1;
    c.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });
    return { cloned: c, scale: s, yOffset: -box.min.y * s };
  }, [scene, targetHeight]);

  return (
    <primitive
      object={cloned}
      position={[position[0], position[1] + yOffset, position[2]]}
      rotation={[0, rotationY, 0]}
      scale={scale}
    />
  );
}

export const LobbyElementalBackdrop: React.FC<{
  element: ElementType;
  altarX: number;
  altarZ: number;
}> = ({ element, altarX, altarZ }) => {
  const items = BACKDROP_LAYOUTS[element];
  return (
    <group position={[altarX, 0, altarZ]}>
      <Suspense fallback={null}>
        {items.map((item, idx) => (
          <NormalizedProp key={`${element}_${idx}_${item.url}`} {...item} />
        ))}
      </Suspense>
    </group>
  );
};
