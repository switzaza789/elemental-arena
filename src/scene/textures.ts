import * as THREE from 'three';

function seededNoise(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

let cachedObsidianTextures: {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} | null = null;
let cachedMedallionTexture: THREE.CanvasTexture | null = null;
const cachedSlotTextures = new Map<number, THREE.CanvasTexture>();

/**
 * Generates (and globally caches) procedural PBR textures for carved volcanic obsidian stone.
 */
export function createObsidianStoneTextures(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  if (cachedObsidianTextures) return cachedObsidianTextures;
  const size = 512;

  // Color canvas
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d')!;

  // Bump canvas
  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;

  // Roughness canvas
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;

  // Base dark basalt obsidian fill
  ctx.fillStyle = '#121014';
  ctx.fillRect(0, 0, size, size);

  bCtx.fillStyle = '#787878';
  bCtx.fillRect(0, 0, size, size);

  rCtx.fillStyle = '#c8c8c8';
  rCtx.fillRect(0, 0, size, size);

  // Coarse + fine multi-octave procedural noise for chiseled volcanic rock relief (never smooth plastic)
  for (let i = 0; i < 650; i += 1) {
    const x = seededNoise(i, 1) * size;
    const y = seededNoise(i, 2) * size;
    const isFine = i > 360;
    const r = isFine ? 2 + seededNoise(i, 3) * 9 : 12 + seededNoise(i, 3) * 44;
    const shade = Math.floor(12 + seededNoise(i, 4) * 24);
    const warm = Math.floor(seededNoise(i, 5) * 7);

    const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(
      0,
      `rgba(${shade + warm}, ${shade + Math.floor(warm * 0.55)}, ${shade + 2}, ${isFine ? 0.42 : 0.32})`
    );
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();

    // High-contrast bump grain so SpotLight rakes across carved rock pores
    const bShade = Math.floor(isFine ? 45 + seededNoise(i, 6) * 165 : 75 + seededNoise(i, 6) * 105);
    bCtx.fillStyle = `rgba(${bShade},${bShade},${bShade},${isFine ? 0.38 : 0.28})`;
    bCtx.beginPath();
    bCtx.arc(x, y, r * 0.72, 0, Math.PI * 2);
    bCtx.fill();

    // Matte stone pockets mixed with faint obsidian mineral sheen
    const rShade = Math.floor(135 + seededNoise(i, 7) * 115);
    rCtx.fillStyle = `rgba(${rShade},${rShade},${rShade},0.28)`;
    rCtx.beginPath();
    rCtx.arc(x, y, r * 0.85, 0, Math.PI * 2);
    rCtx.fill();
  }

  // Deep fractured rock fissures & subtle antique gold mineral seams
  for (let v = 0; v < 36; v += 1) {
    let vx = seededNoise(v, 11) * size;
    let vy = seededNoise(v, 12) * size;
    const isGoldVein = v % 7 === 0;

    ctx.strokeStyle = isGoldVein ? 'rgba(196, 150, 66, 0.18)' : 'rgba(4, 3, 6, 0.72)';
    ctx.lineWidth = isGoldVein ? 1.3 : 1.9;
    bCtx.strokeStyle = isGoldVein ? 'rgba(205,205,205,0.55)' : 'rgba(12,12,12,0.85)';
    bCtx.lineWidth = isGoldVein ? 2 : 2.8;

    ctx.beginPath();
    bCtx.beginPath();
    ctx.moveTo(vx, vy);
    bCtx.moveTo(vx, vy);

    for (let seg = 0; seg < 12; seg += 1) {
      vx += (seededNoise(v * 20 + seg, 13) - 0.5) * 58;
      vy += (seededNoise(v * 20 + seg, 14) - 0.5) * 58;
      ctx.lineTo(vx, vy);
      bCtx.lineTo(vx, vy);
    }
    ctx.stroke();
    bCtx.stroke();
  }

  // Deeply chiseled temple masonry bevel lines
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.58)';
  ctx.lineWidth = 2.5;
  bCtx.strokeStyle = 'rgba(10, 10, 10, 0.92)';
  bCtx.lineWidth = 4;

  const step = 128;
  for (let p = 0; p <= size; p += step) {
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();

    bCtx.beginPath();
    bCtx.moveTo(p, 0);
    bCtx.lineTo(p, size);
    bCtx.stroke();
    bCtx.beginPath();
    bCtx.moveTo(0, p);
    bCtx.lineTo(size, p);
    bCtx.stroke();
  }

  const configure = (canvas: HTMLCanvasElement, repeat = 3, isSRGB = false) => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeat, repeat);
    if (isSRGB) tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  };

  cachedObsidianTextures = {
    map: configure(colorCanvas, 3, true),
    bumpMap: configure(bumpCanvas, 3, false),
    roughnessMap: configure(roughCanvas, 3, false),
  };
  return cachedObsidianTextures;
}

/**
 * Generates (and globally caches) an engraved stone & burnished-brass arena center medallion texture.
 */
export function createArenaMedallionTexture(): THREE.CanvasTexture {
  if (cachedMedallionTexture) return cachedMedallionTexture;
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;

  ctx.clearRect(0, 0, size, size);

  // Subtle dark engraved ring shadow
  ctx.strokeStyle = 'rgba(200, 155, 60, 0.42)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(c, c, 440, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(200, 155, 60, 0.25)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(c, c, 412, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(c, c, 320, 0, Math.PI * 2);
  ctx.stroke();

  // 12 compass tick marks + geometric arcane star
  for (let i = 0; i < 24; i += 1) {
    const a = (i / 24) * Math.PI * 2;
    const r0 = i % 2 === 0 ? 320 : 385;
    const r1 = 440;
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(218, 173, 82, 0.48)' : 'rgba(200, 155, 60, 0.24)';
    ctx.lineWidth = i % 2 === 0 ? 3 : 1.5;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(a) * r0, c + Math.sin(a) * r0);
    ctx.lineTo(c + Math.cos(a) * r1, c + Math.sin(a) * r1);
    ctx.stroke();
  }

  // Central horizontal battle line inlay
  ctx.strokeStyle = 'rgba(220, 174, 80, 0.55)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(40, c);
  ctx.lineTo(size - 40, c);
  ctx.stroke();

  // Inner octagon
  ctx.strokeStyle = 'rgba(218, 173, 82, 0.45)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  for (let i = 0; i <= 8; i += 1) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const x = c + Math.cos(a) * 145;
    const y = c + Math.sin(a) * 145;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  cachedMedallionTexture = tex;
  return tex;
}

const ROMAN = ['I', 'II', 'III', 'IV', 'V'];

/**
 * Generates (and globally caches) an engraved runic pedestal face texture for Slots 1-5.
 * Slot 3 (index 2) gets an ornate sunburst center-line crest.
 */
export function createRunicSlotTexture(slotIndex: number): THREE.CanvasTexture {
  const existing = cachedSlotTextures.get(slotIndex);
  if (existing) return existing;
  const w = 256;
  const h = 360;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Recessed obsidian slab base
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#141216');
  bg.addColorStop(0.5, '#19171d');
  bg.addColorStop(1, '#100e13');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  const isCenter = slotIndex === 2;
  const isEdge = slotIndex === 0 || slotIndex === 4;
  const strokeMain = isCenter ? 'rgba(226, 180, 82, 0.85)' : 'rgba(182, 146, 86, 0.48)';

  // Engraved beveled outer & inner brass border
  ctx.strokeStyle = strokeMain;
  ctx.lineWidth = isCenter ? 5 : 3;
  ctx.strokeRect(12, 12, w - 24, h - 24);

  ctx.strokeStyle = 'rgba(200, 155, 60, 0.25)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(22, 22, w - 44, h - 44);

  // Corner L-brackets
  const corners = [
    [12, 12, 1, 1],
    [w - 12, 12, -1, 1],
    [12, h - 12, 1, -1],
    [w - 12, h - 12, -1, -1],
  ];
  ctx.strokeStyle = isCenter ? '#e6bc62' : '#b79049';
  ctx.lineWidth = 4;
  for (const [cx, cy, dx, dy] of corners) {
    ctx.beginPath();
    ctx.moveTo(cx, cy + dy * 26);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx + dx * 26, cy);
    ctx.stroke();
  }

  // Center emblem
  const cx = w / 2;
  const cy = h / 2;
  ctx.strokeStyle = isCenter ? 'rgba(230, 186, 92, 0.6)' : 'rgba(180, 145, 85, 0.28)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, isCenter ? 58 : 44, 0, Math.PI * 2);
  ctx.stroke();

  if (isCenter) {
    // 8-point tactical center-line sunburst
    for (let i = 0; i < 8; i += 1) {
      const a = (i / 8) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 60, cy + Math.sin(a) * 60);
      ctx.lineTo(cx + Math.cos(a) * 86, cy + Math.sin(a) * 86);
      ctx.stroke();
    }
  } else if (isEdge) {
    // Subtle flank chevrons
    ctx.beginPath();
    ctx.moveTo(cx - 24, cy - 64);
    ctx.lineTo(cx, cy - 78);
    ctx.lineTo(cx + 24, cy - 64);
    ctx.moveTo(cx - 24, cy + 64);
    ctx.lineTo(cx, cy + 78);
    ctx.lineTo(cx + 24, cy + 64);
    ctx.stroke();
  }

  // Roman numeral carved in the middle
  ctx.fillStyle = isCenter ? 'rgba(238, 198, 108, 0.85)' : 'rgba(198, 166, 106, 0.55)';
  ctx.font = '700 44px "Cinzel", Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(ROMAN[slotIndex] ?? String(slotIndex + 1), cx, cy);

  if (isCenter) {
    ctx.font = '700 16px "Cinzel", Georgia, serif';
    ctx.fillStyle = 'rgba(238, 198, 108, 0.72)';
    ctx.fillText('CENTER ×2', cx, h - 46);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  cachedSlotTextures.set(slotIndex, tex);
  return tex;
}
