import React, { Component, Suspense, useEffect, useMemo, useState } from 'react';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';

const DIORAMA_URL = '/models/arena_diorama.glb';

class DioramaErrorBoundary extends Component<{ children: React.ReactNode }, { hasError: boolean }> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  render() {
    return this.state.hasError ? null : this.props.children;
  }
}

function LoadedArenaDiorama() {
  // Draco-enabled GLTF loader for custom Blender diorama
  const { scene } = useGLTF(DIORAMA_URL, true);
  const cloned = useMemo(() => {
    const root = scene.clone(true);
    root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
      }
    });
    return root;
  }, [scene]);

  return <primitive object={cloned} position={[0, 0, 0]} />;
}

/**
 * Gracefully loads /models/arena_diorama.glb (Draco-enabled) if present on disk.
 * Guards against Vite's SPA HTML fallback so a missing file produces zero errors.
 */
export const ArenaDiorama: React.FC = () => {
  const [available, setAvailable] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch(DIORAMA_URL, { method: 'HEAD' })
      .then((res) => {
        const ct = (res.headers.get('content-type') ?? '').toLowerCase();
        if (!cancelled && res.ok && !ct.includes('text/html')) {
          setAvailable(true);
        }
      })
      .catch(() => {
        // Optional asset not yet present; stay silent
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!available) return null;

  return (
    <DioramaErrorBoundary>
      <Suspense fallback={null}>
        <LoadedArenaDiorama />
      </Suspense>
    </DioramaErrorBoundary>
  );
};
