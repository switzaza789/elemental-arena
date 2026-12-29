import React, { Suspense, useEffect, useMemo } from 'react';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import type { ElementType } from '../types/game';
import { useCourtyardPbrMaps } from './courtyardPbr';

interface PropPlacement {
  url: string;
  position: [number, number, number];
  rotationY?: number;
  targetHeight: number;
}

export const LOBBY_ELEMENT_ATMOSPHERE: Record<
  ElementType,
  {
    bg: string;
    fog: string;
    envIntensity: number;
    floorTint: string;
    daisTint: string;
    propTint: string;
  }
> = {
  fire: {
    bg: '#1c0b09',
    fog: '#260e0a',
    envIntensity: 0.96,
    floorTint: '#9a705d',
    daisTint: '#a67b66',
    propTint: '#5c4b46',
  },
  water: {
    bg: '#091829',
    fog: '#0d2238',
    envIntensity: 1.08,
    floorTint: '#7a9ab8',
    daisTint: '#8cb0d1',
    propTint: '#46586b',
  },
  earth: {
    bg: '#1c1509',
    fog: '#2a1f0c',
    envIntensity: 1.02,
    floorTint: '#b89b6e',
    daisTint: '#c9ad7f',
    propTint: '#665946',
  },
  wind: {
    bg: '#091c16',
    fog: '#0d2920',
    envIntensity: 1.05,
    floorTint: '#7ba695',
    daisTint: '#8db8a6',
    propTint: '#445950',
  },
  dark: {
    bg: '#12081c',
    fog: '#1b0c29',
    envIntensity: 0.9,
    floorTint: '#7a698f',
    daisTint: '#88749e',
    propTint: '#4d435c',
  },
};

const BASE_Y = -0.7;

const BACKDROP_LAYOUTS: Record<ElementType, PropPlacement[]> = {
  fire: [
    { url: '/models/lobby_props/arch.glb', position: [0.0, BASE_Y, -6.2], targetHeight: 4.9 },
    {
      url: '/models/lobby_props/column_broken.glb',
      position: [-2.25, BASE_Y, -4.3],
      rotationY: 0.4,
      targetHeight: 2.3,
    },
    {
      url: '/models/lobby_props/column_broken.glb',
      position: [2.25, BASE_Y, -4.3],
      rotationY: -0.4,
      targetHeight: 2.1,
    },
    {
      url: '/models/lobby_props/banner.glb',
      position: [-3.25, BASE_Y, -5.3],
      rotationY: 0.3,
      targetHeight: 3.3,
    },
    {
      url: '/models/lobby_props/banner.glb',
      position: [3.25, BASE_Y, -5.3],
      rotationY: -0.3,
      targetHeight: 3.3,
    },
  ],
  water: [
    { url: '/models/lobby_props/arch.glb', position: [0.0, BASE_Y, -6.3], targetHeight: 4.7 },
    { url: '/models/lobby_props/column.glb', position: [-3.0, BASE_Y, -4.9], targetHeight: 4.0 },
    { url: '/models/lobby_props/column.glb', position: [3.0, BASE_Y, -4.9], targetHeight: 4.0 },
    {
      url: '/models/lobby_props/column_broken.glb',
      position: [-2.15, BASE_Y, -3.9],
      rotationY: 0.5,
      targetHeight: 2.0,
    },
    {
      url: '/models/lobby_props/column_broken.glb',
      position: [2.25, BASE_Y, -4.0],
      rotationY: -0.4,
      targetHeight: 1.7,
    },
  ],
  earth: [
    {
      url: '/models/lobby_props/decorative_wall.glb',
      position: [-2.4, BASE_Y, -6.0],
      rotationY: 0.16,
      targetHeight: 3.5,
    },
    {
      url: '/models/lobby_props/decorative_wall.glb',
      position: [2.4, BASE_Y, -6.0],
      rotationY: -0.16,
      targetHeight: 3.5,
    },
    {
      url: '/models/lobby_props/statue_horse.glb',
      position: [-3.1, BASE_Y, -4.2],
      rotationY: 0.55,
      targetHeight: 3.0,
    },
    {
      url: '/models/lobby_props/statue_horse.glb',
      position: [3.1, BASE_Y, -4.2],
      rotationY: -0.55,
      targetHeight: 3.0,
    },
  ],
  wind: [
    {
      url: '/models/lobby_props/dead_tree.glb',
      position: [-3.1, BASE_Y, -5.4],
      rotationY: 0.35,
      targetHeight: 5.0,
    },
    {
      url: '/models/lobby_props/dead_tree.glb',
      position: [3.2, BASE_Y, -5.7],
      rotationY: -0.7,
      targetHeight: 4.7,
    },
    {
      url: '/models/lobby_props/column_broken.glb',
      position: [-1.65, BASE_Y, -4.6],
      rotationY: 0.25,
      targetHeight: 2.2,
    },
    {
      url: '/models/lobby_props/banner.glb',
      position: [1.85, BASE_Y, -4.7],
      rotationY: -0.35,
      targetHeight: 3.0,
    },
  ],
  dark: [
    {
      url: '/models/lobby_props/fence_straight.glb',
      position: [-1.85, BASE_Y, -5.4],
      rotationY: 0.12,
      targetHeight: 2.1,
    },
    {
      url: '/models/lobby_props/fence_straight.glb',
      position: [1.85, BASE_Y, -5.4],
      rotationY: -0.12,
      targetHeight: 2.1,
    },
    { url: '/models/lobby_props/column.glb', position: [-3.25, BASE_Y, -5.3], targetHeight: 4.3 },
    { url: '/models/lobby_props/column.glb', position: [3.25, BASE_Y, -5.3], targetHeight: 4.3 },
    {
      url: '/models/lobby_props/column_broken.glb',
      position: [-2.15, BASE_Y, -3.9],
      rotationY: 0.3,
      targetHeight: 2.1,
    },
    {
      url: '/models/lobby_props/column_broken.glb',
      position: [2.15, BASE_Y, -3.9],
      rotationY: -0.3,
      targetHeight: 2.0,
    },
  ],
};

function NormalizedProp({
  url,
  position,
  rotationY = 0,
  targetHeight,
  propTint,
}: PropPlacement & { propTint: string }) {
  const { scene } = useGLTF(url, true);
  const pbr = useCourtyardPbrMaps(2, 2);

  const stoneMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        map: pbr.map,
        normalMap: pbr.normalMap,
        normalScale: new THREE.Vector2(0.7, 0.7),
        roughnessMap: pbr.roughnessMap,
        aoMap: pbr.aoMap,
        aoMapIntensity: 0.9,
        color: propTint,
        roughness: 0.94,
        metalness: 0.08,
      }),
    [pbr, propTint]
  );

  useEffect(() => {
    return () => {
      stoneMat.dispose();
    };
  }, [stoneMat]);

  const { cloned, scale, yOffset } = useMemo(() => {
    const c = scene.clone(true);
    const box = new THREE.Box3().setFromObject(c);
    const size = new THREE.Vector3();
    box.getSize(size);
    const s = size.y > 0.001 ? targetHeight / size.y : 1;
    c.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.material = stoneMat;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
      }
    });
    return { cloned: c, scale: s, yOffset: -box.min.y * s };
  }, [scene, targetHeight, stoneMat]);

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
  const { propTint } = LOBBY_ELEMENT_ATMOSPHERE[element];
  return (
    <group position={[altarX, 0, altarZ]}>
      <Suspense fallback={null}>
        {items.map((item, idx) => (
          <NormalizedProp key={`${element}_${idx}_${item.url}`} {...item} propTint={propTint} />
        ))}
      </Suspense>
    </group>
  );
};
