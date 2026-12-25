import React, { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { RoundedBox } from '@react-three/drei';
import * as THREE from 'three';

const ROMAN_NUMERALS: Record<number, string> = {
  1: 'I',
  2: 'II',
  3: 'III',
  4: 'IV',
  5: 'V',
  6: 'VI',
};

const PIP_LAYOUT: Record<number, Array<[number, number]>> = {
  1: [[0.5, 0.5]],
  2: [
    [0.28, 0.28],
    [0.72, 0.72],
  ],
  3: [
    [0.27, 0.27],
    [0.5, 0.5],
    [0.73, 0.73],
  ],
  4: [
    [0.28, 0.28],
    [0.72, 0.28],
    [0.28, 0.72],
    [0.72, 0.72],
  ],
  5: [
    [0.27, 0.27],
    [0.73, 0.27],
    [0.5, 0.5],
    [0.27, 0.73],
    [0.73, 0.73],
  ],
  6: [
    [0.28, 0.24],
    [0.72, 0.24],
    [0.28, 0.5],
    [0.72, 0.5],
    [0.28, 0.76],
    [0.72, 0.76],
  ],
};

interface DieFaceMaps {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
}

/**
 * Generates high-resolution 512x512 procedural Color + Recessed Bump + Runic Emissive textures
 * for a single flush die face (Roman numeral I–VI + recessed corner runes + sunken pip accents).
 * Strictly zero protruding geometry outside the RoundedBox silhouette.
 */
function createEngravedDieFaceMaps(
  value: number,
  accentHex: string,
  emissiveHex: string
): DieFaceMaps {
  const size = 512;

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;

  const emCanvas = document.createElement('canvas');
  emCanvas.width = size;
  emCanvas.height = size;
  const eCtx = emCanvas.getContext('2d')!;

  // 1. Dark polished obsidian base + neutral flat bump + zero emissive
  const bg = ctx.createRadialGradient(size / 2, size / 2, 24, size / 2, size / 2, size * 0.72);
  bg.addColorStop(0, '#1e1b24');
  bg.addColorStop(0.65, '#110f15');
  bg.addColorStop(1, '#09080c');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  bCtx.fillStyle = '#c4c4c4';
  bCtx.fillRect(0, 0, size, size);

  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, size, size);

  // Subtle brushed volcanic obsidian grain
  for (let i = 0; i < 180; i++) {
    const x = (((Math.sin(i * 127.1 + value * 19.3) * 43758.5453) % 1) + 1) % 1;
    const y = (((Math.sin(i * 311.7 + value * 37.1) * 43758.5453) % 1) + 1) % 1;
    const r = 4 + (i % 14);
    ctx.fillStyle = 'rgba(255,255,255,0.018)';
    ctx.beginPath();
    ctx.arc(x * size, y * size, r, 0, Math.PI * 2);
    ctx.fill();
    bCtx.fillStyle = i % 2 === 0 ? 'rgba(165,165,165,0.22)' : 'rgba(210,210,210,0.16)';
    bCtx.beginPath();
    bCtx.arc(x * size, y * size, r * 0.8, 0, Math.PI * 2);
    bCtx.fill();
  }

  // 2. Engraved outer runic frame (flush metallic inlay + sunken groove in bumpMap)
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 18;
  ctx.strokeRect(20, 20, size - 40, size - 40);

  ctx.strokeStyle = 'rgba(255, 242, 210, 0.35)';
  ctx.lineWidth = 4;
  ctx.strokeRect(42, 42, size - 84, size - 84);

  // Dark = deeply recessed groove in bumpMap
  bCtx.strokeStyle = '#303030';
  bCtx.lineWidth = 22;
  bCtx.strokeRect(20, 20, size - 40, size - 40);
  bCtx.strokeStyle = '#505050';
  bCtx.lineWidth = 6;
  bCtx.strokeRect(42, 42, size - 84, size - 84);

  eCtx.strokeStyle = emissiveHex;
  eCtx.globalAlpha = 0.55;
  eCtx.lineWidth = 5;
  eCtx.strokeRect(42, 42, size - 84, size - 84);
  eCtx.globalAlpha = 1;

  // Corner triangular rune notches
  const cornerMarks: Array<[number, number, number, number]> = [
    [42, 42, 1, 1],
    [size - 42, 42, -1, 1],
    [42, size - 42, 1, -1],
    [size - 42, size - 42, -1, -1],
  ];
  for (const [cx, cy, dx, dy] of cornerMarks) {
    ctx.fillStyle = accentHex;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + dx * 38, cy);
    ctx.lineTo(cx, cy + dy * 38);
    ctx.closePath();
    ctx.fill();

    eCtx.fillStyle = emissiveHex;
    eCtx.globalAlpha = 0.72;
    eCtx.beginPath();
    eCtx.moveTo(cx + dx * 6, cy + dy * 6);
    eCtx.lineTo(cx + dx * 28, cy + dy * 6);
    eCtx.lineTo(cx + dx * 6, cy + dy * 28);
    eCtx.closePath();
    eCtx.fill();
    eCtx.globalAlpha = 1;
  }

  // 3. Recessed glowing pip wells around the Roman numeral (dark bump = sunken inward)
  const pipCoords = PIP_LAYOUT[value] ?? [];
  const pipR = value === 1 ? 28 : 20;
  for (const [nx, ny] of pipCoords) {
    if (nx === 0.5 && ny === 0.5 && value !== 1) continue;
    const px = nx * size;
    const py = ny * size;

    const bgDimple = bCtx.createRadialGradient(px, py, 2, px, py, pipR + 8);
    bgDimple.addColorStop(0, '#080808');
    bgDimple.addColorStop(0.7, '#222222');
    bgDimple.addColorStop(1, '#c4c4c4');
    bCtx.fillStyle = bgDimple;
    bCtx.beginPath();
    bCtx.arc(px, py, pipR + 8, 0, Math.PI * 2);
    bCtx.fill();

    if (value !== 1) {
      const pg = ctx.createRadialGradient(px, py, 2, px, py, pipR);
      pg.addColorStop(0, '#fff7dc');
      pg.addColorStop(0.6, accentHex);
      pg.addColorStop(1, '#36210c');
      ctx.fillStyle = pg;
      ctx.beginPath();
      ctx.arc(px, py, pipR * 0.72, 0, Math.PI * 2);
      ctx.fill();

      const eg = eCtx.createRadialGradient(px, py, 1, px, py, pipR * 0.78);
      eg.addColorStop(0, '#ffffff');
      eg.addColorStop(0.55, emissiveHex);
      eg.addColorStop(1, '#000000');
      eCtx.fillStyle = eg;
      eCtx.beginPath();
      eCtx.arc(px, py, pipR * 0.78, 0, Math.PI * 2);
      eCtx.fill();
    }
  }

  // 4. Center engraved runic medallion circle + bold flush Roman numeral (I–VI)
  const cx = size / 2;
  const cy = size / 2;

  ctx.strokeStyle = `${accentHex}88`;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(cx, cy, 122, 0, Math.PI * 2);
  ctx.stroke();

  bCtx.strokeStyle = '#242424';
  bCtx.lineWidth = 8;
  bCtx.beginPath();
  bCtx.arc(cx, cy, 122, 0, Math.PI * 2);
  bCtx.stroke();

  const roman = ROMAN_NUMERALS[value] ?? String(value);
  const fontSize = roman.length >= 3 ? 132 : roman.length === 2 ? 156 : 186;
  const fontStr = `900 ${fontSize}px "Cinzel", Georgia, serif`;

  bCtx.font = fontStr;
  bCtx.textAlign = 'center';
  bCtx.textBaseline = 'middle';
  bCtx.fillStyle = '#0e0e0e';
  bCtx.fillText(roman, cx, cy + 8);

  ctx.font = fontStr;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 10;
  ctx.strokeStyle = '#070509';
  ctx.strokeText(roman, cx, cy + 8);
  const textGrad = ctx.createLinearGradient(cx, cy - 80, cx, cy + 80);
  textGrad.addColorStop(0, '#fff7de');
  textGrad.addColorStop(0.5, accentHex);
  textGrad.addColorStop(1, '#6b4714');
  ctx.fillStyle = textGrad;
  ctx.fillText(roman, cx, cy + 8);

  eCtx.font = fontStr;
  eCtx.textAlign = 'center';
  eCtx.textBaseline = 'middle';
  eCtx.fillStyle = emissiveHex;
  eCtx.fillText(roman, cx, cy + 8);

  const makeTex = (canvas: HTMLCanvasElement, isSRGB: boolean) => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.anisotropy = 4;
    if (isSRGB) tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  };

  return {
    map: makeTex(colorCanvas, true),
    bumpMap: makeTex(bumpCanvas, false),
    emissiveMap: makeTex(emCanvas, true),
  };
}

// Flush face plates sized strictly to the flat inner square (1.06 - 2 * 0.14 = 0.78)
const DIE_FACES: Array<{
  value: number;
  pos: [number, number, number];
  rot: [number, number, number];
}> = [
  { value: 1, pos: [0, 0.5308, 0], rot: [-Math.PI / 2, 0, 0] }, // +Y
  { value: 6, pos: [0, -0.5308, 0], rot: [Math.PI / 2, 0, 0] }, // -Y
  { value: 2, pos: [0.5308, 0, 0], rot: [0, Math.PI / 2, 0] }, // +X
  { value: 5, pos: [-0.5308, 0, 0], rot: [0, -Math.PI / 2, 0] }, // -X
  { value: 3, pos: [0, 0, 0.5308], rot: [0, 0, 0] }, // +Z
  { value: 4, pos: [0, 0, -0.5308], rot: [0, Math.PI, 0] }, // -Z
];

const VALUE_TO_EULER: Record<number, [number, number, number]> = {
  1: [0, 0, 0],
  2: [0, 0, Math.PI / 2],
  3: [-Math.PI / 2, 0, 0],
  4: [Math.PI / 2, 0, 0],
  5: [0, 0, -Math.PI / 2],
  6: [Math.PI, 0, 0],
};

function computeGravityBounceY(t: number, dropHeight: number): number {
  if (t >= 1) return 0;
  if (t < 0.44) {
    const u = t / 0.44;
    return dropHeight * (1 - u * u);
  }
  if (t < 0.72) {
    const u = (t - 0.44) / 0.28;
    return dropHeight * 0.44 * 4 * u * (1 - u);
  }
  if (t < 0.9) {
    const u = (t - 0.72) / 0.18;
    return dropHeight * 0.16 * 4 * u * (1 - u);
  }
  const u = (t - 0.9) / 0.1;
  return dropHeight * 0.045 * 4 * u * (1 - u);
}

interface SingleDie3DProps {
  value: number;
  rollSeed: number;
  startPos: [number, number, number];
  endPos: [number, number, number];
  accentColor: string;
  emissiveColor: string;
  isWinner: boolean;
}

let cachedDieBodyMaterial: THREE.MeshPhysicalMaterial | null = null;
const DIE_FACE_MATERIAL_CACHE = new Map<string, THREE.MeshPhysicalMaterial>();

function getDieBodyMaterial(): THREE.MeshPhysicalMaterial {
  if (!cachedDieBodyMaterial) {
    cachedDieBodyMaterial = new THREE.MeshPhysicalMaterial({
      color: '#141219',
      metalness: 0.85,
      roughness: 0.25,
      clearcoat: 0.6,
      clearcoatRoughness: 0.2,
    });
  }
  return cachedDieBodyMaterial;
}

function getDieFaceMaterial(
  value: number,
  accentColor: string,
  emissiveColor: string
): THREE.MeshPhysicalMaterial {
  const key = `${value}_${accentColor}_${emissiveColor}`;
  const existing = DIE_FACE_MATERIAL_CACHE.get(key);
  if (existing) return existing;

  const maps = createEngravedDieFaceMaps(value, accentColor, emissiveColor);
  const mat = new THREE.MeshPhysicalMaterial({
    map: maps.map,
    bumpMap: maps.bumpMap,
    bumpScale: 0.045,
    emissive: new THREE.Color(emissiveColor),
    emissiveMap: maps.emissiveMap,
    emissiveIntensity: 1.55,
    metalness: 0.85,
    roughness: 0.25,
    clearcoat: 0.6,
    clearcoatRoughness: 0.18,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  DIE_FACE_MATERIAL_CACHE.set(key, mat);
  return mat;
}

function SingleDie3D({
  value,
  rollSeed,
  startPos,
  endPos,
  accentColor,
  emissiveColor,
  isWinner,
}: SingleDie3DProps) {
  const dieGroupRef = useRef<THREE.Group>(null);
  const shadowDiscRef = useRef<THREE.Mesh>(null);
  const startTimeRef = useRef<number>(-1);
  const lastSeedRef = useRef<number>(-1);

  const bodyMaterial = useMemo(() => getDieBodyMaterial(), []);

  const faceMaterials = useMemo(() => {
    const mapByValue: Record<number, THREE.MeshPhysicalMaterial> = {};
    for (const face of DIE_FACES) {
      mapByValue[face.value] = getDieFaceMaterial(face.value, accentColor, emissiveColor);
    }
    return mapByValue;
  }, [accentColor, emissiveColor]);

  useFrame(({ clock }) => {
    const group = dieGroupRef.current;
    if (!group) return;

    if (lastSeedRef.current !== rollSeed) {
      lastSeedRef.current = rollSeed;
      startTimeRef.current = clock.elapsedTime;
    }

    const elapsed = Math.max(0, clock.elapsedTime - startTimeRef.current);
    const duration = 1.22;
    const t = Math.min(1, elapsed / duration);
    const easeOut = 1 - Math.pow(1 - t, 2.6);

    const bounceY =
      t < 1
        ? computeGravityBounceY(t, 2.65)
        : isWinner
          ? 0.08 + Math.sin(clock.elapsedTime * 4.5) * 0.035
          : 0;

    const curX = THREE.MathUtils.lerp(startPos[0], endPos[0], easeOut);
    const curZ = THREE.MathUtils.lerp(startPos[2], endPos[2], easeOut);
    const restY = 0.55;

    group.position.set(curX, restY + bounceY, curZ);

    const [tx, ty, tz] = VALUE_TO_EULER[value] ?? [0, 0, 0];
    const spinDecay = Math.pow(1 - t, 2.15);
    const dir = startPos[0] < 0 ? 1 : -1;
    group.rotation.set(
      tx + spinDecay * Math.PI * 5.2,
      ty + spinDecay * Math.PI * 3.8 * dir,
      tz + spinDecay * Math.PI * 4.4 * dir
    );

    if (shadowDiscRef.current) {
      shadowDiscRef.current.position.set(curX, 0.025, curZ);
      const s = 0.85 + bounceY * 0.22;
      shadowDiscRef.current.scale.set(s, s, 1);
      (shadowDiscRef.current.material as THREE.MeshBasicMaterial).opacity = Math.max(
        0.14,
        0.58 - bounceY * 0.14
      );
    }
  });

  return (
    <group>
      {/* Dynamic Tabletop Shadow Disc */}
      <mesh ref={shadowDiscRef} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.72, 24]} />
        <meshBasicMaterial color="#000000" transparent opacity={0.55} depthWrite={false} />
      </mesh>

      <group ref={dieGroupRef}>
        {/* Smooth Clearcoat Obsidian RoundedBox Body (radius 0.14, zero protruding bumps) */}
        <RoundedBox args={[1.06, 1.06, 1.06]} radius={0.14} smoothness={4} castShadow receiveShadow>
          <primitive object={bodyMaterial} attach="material" />
        </RoundedBox>

        {/* 6 Flush Recessed Engraved Runic Face Plates (512x512 Color + Bump + Emissive) */}
        {DIE_FACES.map((face) => (
          <mesh
            key={face.value}
            position={face.pos}
            rotation={face.rot}
            material={faceMaterials[face.value]}
          >
            <planeGeometry args={[0.78, 0.78]} />
          </mesh>
        ))}
      </group>

      {isWinner && (
        <mesh position={[endPos[0], 0.03, endPos[2]]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.82, 0.96, 32]} />
          <meshBasicMaterial
            color={accentColor}
            transparent
            opacity={0.82}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
            toneMapped={false}
          />
        </mesh>
      )}
    </group>
  );
}

export interface DiceRollState {
  phase: 'ready' | 'rolling' | 'tie' | 'resolved';
  playerRoll: number;
  aiRoll: number;
  rollSeed: number;
  winner: 'player' | 'ai' | null;
}

export const DiceRoll3D: React.FC<{ diceState: DiceRollState }> = ({ diceState }) => {
  if (diceState.phase === 'ready') return null;

  return (
    <group>
      {/* Player Obsidian & Burnished Gold Engraved Runic Die */}
      <SingleDie3D
        value={diceState.playerRoll}
        rollSeed={diceState.rollSeed}
        startPos={[-4.6, 2.8, 2.1]}
        endPos={[-1.48, 0.55, 0.25]}
        accentColor="#e5bd58"
        emissiveColor="#ffb838"
        isWinner={diceState.phase === 'resolved' && diceState.winner === 'player'}
      />

      {/* AI Obsidian & Molten Crimson Engraved Runic Die */}
      <SingleDie3D
        value={diceState.aiRoll}
        rollSeed={diceState.rollSeed}
        startPos={[4.6, 2.8, -2.1]}
        endPos={[1.48, 0.55, -0.25]}
        accentColor="#e83b4c"
        emissiveColor="#ff3b48"
        isWinner={diceState.phase === 'resolved' && diceState.winner === 'ai'}
      />
    </group>
  );
};
