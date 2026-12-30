import React, { Component, Suspense, useMemo } from 'react';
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
        mesh.castShadow = false;
        mesh.receiveShadow = true;
      }
    });
    return root;
  }, [scene]);

  return <primitive object={cloned} position={[0, 0, 0]} />;
}

/**
 * Loads /models/arena_diorama.glb (Draco-enabled) directly inside an ErrorBoundary
 * so there is no redundant HEAD probe and any unexpected load failure stays silent.
 */
export const ArenaDiorama: React.FC = () => (
  <DioramaErrorBoundary>
    <Suspense fallback={null}>
      <LoadedArenaDiorama />
    </Suspense>
  </DioramaErrorBoundary>
);
