import { useMemo } from 'react';
import { useTexture } from '@react-three/drei';
import * as THREE from 'three';

const COURTYARD_PBR_PATHS = {
  map: '/textures/courtyard/diff.webp',
  normalMap: '/textures/courtyard/nor_gl.webp',
  roughnessMap: '/textures/courtyard/rough.webp',
  aoMap: '/textures/courtyard/ao.webp',
} as const;

const BOARD_SLATE_PBR_PATHS = {
  map: '/textures/board_slate/diff.webp',
  normalMap: '/textures/board_slate/nor_gl.webp',
  roughnessMap: '/textures/board_slate/rough.webp',
  aoMap: '/textures/board_slate/ao.webp',
} as const;

export interface CourtyardPbrMaps {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
  aoMap: THREE.Texture;
}

const TILED_BUNDLE_CACHE = new Map<string, CourtyardPbrMaps>();

function useTiledPbrBundle(
  bundleId: string,
  paths: typeof COURTYARD_PBR_PATHS | typeof BOARD_SLATE_PBR_PATHS,
  repeatX: number,
  repeatY: number
): CourtyardPbrMaps {
  const base = useTexture(paths);

  return useMemo(() => {
    const key = `${bundleId}_${repeatX}_${repeatY}`;
    const existing = TILED_BUNDLE_CACHE.get(key);
    if (existing) return existing;

    const configure = (src: THREE.Texture, isColor: boolean) => {
      const tex = src.clone();
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(repeatX, repeatY);
      tex.anisotropy = 4;
      tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      tex.needsUpdate = true;
      return tex;
    };

    const bundle: CourtyardPbrMaps = {
      map: configure(base.map, true),
      normalMap: configure(base.normalMap, false),
      roughnessMap: configure(base.roughnessMap, false),
      aoMap: configure(base.aoMap, false),
    };
    TILED_BUNDLE_CACHE.set(key, bundle);
    return bundle;
  }, [bundleId, base.map, base.normalMap, base.roughnessMap, base.aoMap, repeatX, repeatY]);
}

/**
 * Loads CC0 1K cobblestone PBR maps from /textures/courtyard/ (globally cached across Lobby/Battle).
 */
export function useCourtyardPbrMaps(repeatX: number, repeatY: number): CourtyardPbrMaps {
  return useTiledPbrBundle('courtyard', COURTYARD_PBR_PATHS, repeatX, repeatY);
}

/**
 * Loads CC0 1K smooth dark slate stone tile PBR maps from /textures/board_slate/ (globally cached).
 */
export function useBoardSlatePbrMaps(repeatX: number, repeatY: number): CourtyardPbrMaps {
  return useTiledPbrBundle('board_slate', BOARD_SLATE_PBR_PATHS, repeatX, repeatY);
}
