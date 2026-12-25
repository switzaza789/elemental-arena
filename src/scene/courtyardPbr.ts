import { useMemo } from 'react';
import { useTexture } from '@react-three/drei';
import * as THREE from 'three';

const COURTYARD_PBR_PATHS = {
  map: '/textures/courtyard/diff.jpg',
  normalMap: '/textures/courtyard/nor_gl.jpg',
  roughnessMap: '/textures/courtyard/rough.jpg',
  aoMap: '/textures/courtyard/ao.jpg',
} as const;

const BOARD_SLATE_PBR_PATHS = {
  map: '/textures/board_slate/diff.jpg',
  normalMap: '/textures/board_slate/nor_gl.jpg',
  roughnessMap: '/textures/board_slate/rough.jpg',
  aoMap: '/textures/board_slate/ao.jpg',
} as const;

export interface CourtyardPbrMaps {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
  aoMap: THREE.Texture;
}

function useTiledPbrBundle(
  paths: typeof COURTYARD_PBR_PATHS | typeof BOARD_SLATE_PBR_PATHS,
  repeatX: number,
  repeatY: number
): CourtyardPbrMaps {
  const base = useTexture(paths);

  return useMemo(() => {
    const configure = (src: THREE.Texture, isColor: boolean) => {
      const tex = src.clone();
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(repeatX, repeatY);
      tex.anisotropy = 8;
      tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      tex.needsUpdate = true;
      return tex;
    };

    return {
      map: configure(base.map, true),
      normalMap: configure(base.normalMap, false),
      roughnessMap: configure(base.roughnessMap, false),
      aoMap: configure(base.aoMap, false),
    };
  }, [base.map, base.normalMap, base.roughnessMap, base.aoMap, repeatX, repeatY]);
}

/**
 * Loads CC0 1K cobblestone PBR maps from /textures/courtyard/ (outer courtyard floor).
 */
export function useCourtyardPbrMaps(repeatX: number, repeatY: number): CourtyardPbrMaps {
  return useTiledPbrBundle(COURTYARD_PBR_PATHS, repeatX, repeatY);
}

/**
 * Loads CC0 1K smooth dark slate stone tile PBR maps from /textures/board_slate/ (board & dais tops).
 */
export function useBoardSlatePbrMaps(repeatX: number, repeatY: number): CourtyardPbrMaps {
  return useTiledPbrBundle(BOARD_SLATE_PBR_PATHS, repeatX, repeatY);
}
