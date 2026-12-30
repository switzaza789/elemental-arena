import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { ElementType } from '../types/game';

const AURA_COLORS: Record<
  ElementType,
  { core: string; mid: string; outer: string; spark: string }
> = {
  fire: { core: '#fff2c2', mid: '#ff5e12', outer: '#a81812', spark: '#ffb347' },
  water: { core: '#e0f2fe', mid: '#38bdf8', outer: '#0369a1', spark: '#7dd3fc' },
  earth: { core: '#fef08a', mid: '#e5a324', outer: '#78350f', spark: '#fcd34d' },
  wind: { core: '#d1fae5', mid: '#10b981', outer: '#065f46', spark: '#6ee7b7' },
  dark: { core: '#f3e8ff', mid: '#9333ea', outer: '#3b0764', spark: '#d8b4fe' },
};

let cachedEmberTexture: THREE.CanvasTexture | null = null;

/** Soft circular Radial Gradient CanvasTexture so ember particles are NEVER squares. */
export function getRadialEmberTexture(): THREE.CanvasTexture {
  if (cachedEmberTexture) return cachedEmberTexture;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const half = size / 2;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.24, 'rgba(255, 244, 214, 0.92)');
  grad.addColorStop(0.58, 'rgba(255, 196, 128, 0.32)');
  grad.addColorStop(1.0, 'rgba(255, 140, 60, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  cachedEmberTexture = tex;
  return tex;
}

export interface SoftEmberParticlesProps {
  count?: number;
  area?: [number, number, number];
  position?: [number, number, number];
  color?: string;
  size?: number;
  speed?: number;
  opacity?: number;
}

export const SoftEmberParticles: React.FC<SoftEmberParticlesProps> = ({
  count = 48,
  area = [8, 4.8, 6],
  position = [0, 1.2, 0],
  color = '#ffbe66',
  size = 0.16,
  speed = 0.45,
  opacity = 0.85,
}) => {
  const geomRef = useRef<THREE.BufferGeometry>(null);
  const emberTex = useMemo(() => getRadialEmberTexture(), []);

  const [initialPositions, seeds] = useMemo(() => {
    const pos = new Float32Array(count * 3);
    const meta = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * area[0];
      pos[i * 3 + 1] = (Math.random() - 0.5) * area[1];
      pos[i * 3 + 2] = (Math.random() - 0.5) * area[2];
      meta[i * 3] = 0.65 + Math.random() * 0.85; // vertical speed variance
      meta[i * 3 + 1] = Math.random() * Math.PI * 2; // sway phase
      meta[i * 3 + 2] = 0.18 + Math.random() * 0.35; // sway amplitude
    }
    return [pos, meta];
  }, [count, area]);

  useFrame(({ clock }, delta) => {
    const geom = geomRef.current;
    if (!geom) return;
    const attr = geom.getAttribute('position') as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    const t = clock.elapsedTime;
    const halfH = area[1] * 0.5;
    const dt = Math.min(delta, 0.05);

    for (let i = 0; i < count; i++) {
      const idx = i * 3;
      const spd = seeds[idx];
      const phase = seeds[idx + 1];
      const sway = seeds[idx + 2];

      arr[idx + 1] += speed * spd * dt;
      arr[idx] += Math.sin(t * 1.4 + phase) * sway * dt;
      if (arr[idx + 1] > halfH) {
        arr[idx + 1] = -halfH;
      }
    }
    attr.needsUpdate = true;
  });

  return (
    <points position={position} frustumCulled={false}>
      <bufferGeometry ref={geomRef}>
        <bufferAttribute attach="attributes-position" args={[initialPositions, 3]} />
      </bufferGeometry>
      <pointsMaterial
        map={emberTex}
        color={color}
        size={size}
        sizeAttenuation
        transparent
        opacity={opacity}
        alphaTest={0.01}
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        toneMapped={false}
      />
    </points>
  );
};

/**
 * Seamless radial flame ribbon shader (NO cylinder seam!).
 * Fades smoothly on ALL 4 edges (top, bottom, left, right) so overlapping planes blend invisibly.
 */
const FLAME_RIBBON_VERT = /* glsl */ `
  varying vec2 vUv;
  uniform float uTime;
  uniform float uIntensity;
  uniform float uSeed;

  void main() {
    vUv = uv;
    vec3 pos = position;
    float h = smoothstep(0.0, 1.0, uv.y);
    // Gentle organic billow along the ribbon plane without breaking edges
    pos.z += sin(uv.y * 4.5 - uTime * 3.8 + uSeed) * 0.14 * h * uIntensity;
    pos.x += cos(uv.y * 3.2 - uTime * 2.9 + uSeed * 1.7) * 0.08 * h * uIntensity;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`;

const FLAME_RIBBON_FRAG = /* glsl */ `
  varying vec2 vUv;
  uniform float uTime;
  uniform float uIntensity;
  uniform float uOpacityScale;
  uniform float uSeed;
  uniform vec3 uColorCore;
  uniform vec3 uColorMid;
  uniform vec3 uColorOuter;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.55;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p = p * 2.04 + vec2(3.1, 7.4);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    // Smooth 4-sided UV edge fade (left, right, bottom, top) — guarantees ZERO hard seams!
    float fadeX = smoothstep(0.0, 0.28, vUv.x) * (1.0 - smoothstep(0.72, 1.0, vUv.x));
    float fadeY = smoothstep(0.0, 0.16, vUv.y) * (1.0 - smoothstep(0.38, 0.98, vUv.y));
    float envelope = fadeX * fadeY;
    if (envelope < 0.01) discard;

    // Rising turbulent flame plumes
    vec2 flow = vec2((vUv.x - 0.5) * 3.2 + uSeed, vUv.y * 2.8 - uTime * 2.5);
    float n1 = fbm(flow);
    float n2 = fbm(flow * 1.9 - vec2(uTime * 0.4, uTime * 3.2));
    float turb = n1 * 0.62 + n2 * 0.38;

    float flame = smoothstep(0.24 + vUv.y * 0.36, 0.72, turb) * envelope;
    float alpha = clamp(flame * uIntensity * 1.35 * uOpacityScale, 0.0, 0.92);
    if (alpha < 0.015) discard;

    vec3 col = mix(uColorOuter, uColorMid, smoothstep(0.12, 0.52, flame));
    col = mix(col, uColorCore, smoothstep(0.54, 0.88, flame * turb * 1.45));

    // HDR luminance > 1.0 on hot flame core so selective Bloom catches ONLY the fire!
    gl_FragColor = vec4(col * (1.15 + flame * 1.05 * uOpacityScale), alpha);
  }
`;

/**
 * Polar-seamless ground vortex shader: samples noise on (cos(a), sin(a)) instead of raw atan()
 * so there is ZERO radial seam line at angle = ±PI!
 */
const GROUND_VORTEX_FRAG = /* glsl */ `
  varying vec2 vUv;
  uniform float uTime;
  uniform float uIntensity;
  uniform vec3 uColorCore;
  uniform vec3 uColorMid;
  uniform vec3 uColorOuter;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    if (r > 1.0) discard;

    // Rotate 2D coordinates continuously -> 100% seamless 360-degree swirl!
    float ca = cos(uTime * 1.4);
    float sa = sin(uTime * 1.4);
    vec2 rp = mat2(ca, -sa, sa, ca) * p;
    float swirl = noise(rp * 3.8 + vec2(uTime * 0.4, -uTime * 0.6)) * 0.65
                + noise(rp * 7.5 - vec2(uTime * 0.9, uTime * 0.5)) * 0.35;

    float ringInner = smoothstep(0.36, 0.52, r) * (1.0 - smoothstep(0.56, 0.84, r));
    float ringOuter = smoothstep(0.74, 0.82, r) * (1.0 - smoothstep(0.86, 0.98, r));
    float energy = (ringInner * (0.45 + swirl * 0.95) + ringOuter * 0.72) * uIntensity;

    float alpha = clamp(energy, 0.0, 0.88);
    if (alpha < 0.015) discard;

    vec3 col = mix(uColorOuter, uColorMid, smoothstep(0.18, 0.56, energy));
    col = mix(col, uColorCore, smoothstep(0.58, 0.9, energy));
    gl_FragColor = vec4(col * 1.45, alpha);
  }
`;

// Front/flanking ribbons reduced 40% in height & opacity so legs & boots stay fully visible;
// Back ribbons remain tall behind the hero for dramatic Dark Fantasy silhouette.
const RIBBON_SLOTS: Array<{
  pos: [number, number, number];
  rotY: number;
  scale: [number, number];
  opacityScale: number;
  seed: number;
}> = [
  { pos: [-0.78, 0.58, -0.18], rotY: 0.38, scale: [1.1, 1.23], opacityScale: 0.6, seed: 0.7 },
  { pos: [0.78, 0.58, -0.18], rotY: -0.38, scale: [1.1, 1.23], opacityScale: 0.6, seed: 2.3 },
  { pos: [-0.46, 1.12, -0.55], rotY: 0.15, scale: [1.25, 2.2], opacityScale: 0.95, seed: 4.1 },
  { pos: [0.46, 1.12, -0.55], rotY: -0.15, scale: [1.25, 2.2], opacityScale: 0.95, seed: 5.9 },
  { pos: [0.0, 1.18, -0.66], rotY: 0.0, scale: [1.35, 2.3], opacityScale: 0.95, seed: 8.2 },
  { pos: [-0.92, 0.48, 0.14], rotY: 0.75, scale: [0.92, 1.05], opacityScale: 0.6, seed: 10.4 },
];

interface ElementalAuraShaderProps {
  element: ElementType;
  intensity: number;
  isMobile?: boolean;
  groundY?: number;
}

export const ElementalAuraShader: React.FC<ElementalAuraShaderProps> = ({
  element,
  intensity,
  isMobile = false,
  groundY = 0.018,
}) => {
  const palette = AURA_COLORS[element];
  const groupRef = useRef<THREE.Group>(null);
  const smoothRef = useRef(0);

  const ribbonMaterials = useMemo(
    () =>
      RIBBON_SLOTS.map(
        (slot) =>
          new THREE.ShaderMaterial({
            vertexShader: FLAME_RIBBON_VERT,
            fragmentShader: FLAME_RIBBON_FRAG,
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            side: THREE.DoubleSide,
            toneMapped: false,
            uniforms: {
              uTime: { value: 0 },
              uIntensity: { value: 0 },
              uOpacityScale: { value: slot.opacityScale },
              uSeed: { value: slot.seed },
              uColorCore: { value: new THREE.Color(palette.core) },
              uColorMid: { value: new THREE.Color(palette.mid) },
              uColorOuter: { value: new THREE.Color(palette.outer) },
            },
          })
      ),
    [palette]
  );

  const groundMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: GROUND_VORTEX_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        toneMapped: false,
        uniforms: {
          uTime: { value: 0 },
          uIntensity: { value: 0 },
          uColorCore: { value: new THREE.Color(palette.core) },
          uColorMid: { value: new THREE.Color(palette.mid) },
          uColorOuter: { value: new THREE.Color(palette.outer) },
        },
      }),
    [palette]
  );

  useEffect(() => {
    return () => {
      ribbonMaterials.forEach((mat) => mat.dispose());
    };
  }, [ribbonMaterials]);

  useEffect(() => {
    return () => {
      groundMat.dispose();
    };
  }, [groundMat]);

  useFrame(({ clock }, delta) => {
    const t = clock.elapsedTime;
    smoothRef.current = THREE.MathUtils.lerp(
      smoothRef.current,
      intensity,
      Math.min(1, delta * 5.8)
    );
    const p = smoothRef.current;

    if (groupRef.current) {
      groupRef.current.visible = p > 0.015;
    }

    for (const mat of ribbonMaterials) {
      mat.uniforms.uTime.value = t;
      mat.uniforms.uIntensity.value = p;
    }
    groundMat.uniforms.uTime.value = t;
    groundMat.uniforms.uIntensity.value = p;
  });

  return (
    <group ref={groupRef} visible={false}>
      {/* Seamless 4-edge-faded Flame Plume Ribbons (front lowered 40% height & opacity) */}
      {RIBBON_SLOTS.map((slot, i) => (
        <mesh
          key={i}
          position={slot.pos}
          rotation={[0, slot.rotY, 0]}
          material={ribbonMaterials[i]}
        >
          <planeGeometry args={[slot.scale[0], slot.scale[1], 1, 14]} />
        </mesh>
      ))}

      {/* Seamless 360-degree Polar Ground Vortex */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, groundY, 0]} material={groundMat}>
        <planeGeometry args={[2.75, 2.75]} />
      </mesh>

      {/* Soft Radial-Gradient Rising Ember Particles (never square!) */}
      {intensity > 0.12 && (
        <SoftEmberParticles
          count={isMobile ? 22 : 46}
          area={[2.2, 2.4, 2.0]}
          position={[0, 1.15, -0.15]}
          size={isMobile ? 0.14 : 0.18}
          speed={1.25}
          opacity={0.9}
          color={palette.spark}
        />
      )}
    </group>
  );
};
