import * as THREE from 'three';

let cachedMedallionTexture: THREE.CanvasTexture | null = null;
const cachedSlotTextures = new Map<number, THREE.CanvasTexture>();

/**
 * Generates (and globally caches) an engraved burnished-gold courtyard center medallion overlay.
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

  ctx.strokeStyle = 'rgba(42, 32, 22, 0.48)';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(c, c, 440, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(226, 178, 78, 0.78)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(c, c, 440, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(130, 96, 48, 0.45)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(c, c, 412, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(c, c, 320, 0, Math.PI * 2);
  ctx.stroke();

  for (let i = 0; i < 24; i += 1) {
    const a = (i / 24) * Math.PI * 2;
    const r0 = i % 2 === 0 ? 320 : 385;
    const r1 = 440;
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(222, 174, 76, 0.72)' : 'rgba(120, 90, 48, 0.42)';
    ctx.lineWidth = i % 2 === 0 ? 3.5 : 1.8;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(a) * r0, c + Math.sin(a) * r0);
    ctx.lineTo(c + Math.cos(a) * r1, c + Math.sin(a) * r1);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(226, 178, 78, 0.78)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(40, c);
  ctx.lineTo(size - 40, c);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(226, 178, 78, 0.65)';
  ctx.lineWidth = 3.5;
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
 * Generates (and globally caches) a gold-inlaid runic slot plaque overlay for Slots I-V.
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

  const isCenter = slotIndex === 2;
  const isEdge = slotIndex === 0 || slotIndex === 4;

  // Recessed translucent dark-warm glaze over the real cobblestone PBR surface
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  if (isCenter) {
    bg.addColorStop(0, '#6e583b');
    bg.addColorStop(0.5, '#8a6f4c');
    bg.addColorStop(1, '#5e4a31');
  } else {
    bg.addColorStop(0, '#5a4d3f');
    bg.addColorStop(0.5, '#6d5e4d');
    bg.addColorStop(1, '#4f4336');
  }
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  const vig = ctx.createRadialGradient(w / 2, h / 2, 40, w / 2, h / 2, h * 0.62);
  vig.addColorStop(0, isCenter ? 'rgba(255, 224, 150, 0.24)' : 'rgba(255, 240, 210, 0.08)');
  vig.addColorStop(1, 'rgba(20, 15, 12, 0.45)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = isCenter ? '#f4cd6b' : '#d2a854';
  ctx.lineWidth = isCenter ? 6 : 3.5;
  ctx.strokeRect(12, 12, w - 24, h - 24);

  ctx.strokeStyle = 'rgba(32, 24, 16, 0.55)';
  ctx.lineWidth = 2;
  ctx.strokeRect(22, 22, w - 44, h - 44);

  const corners = [
    [12, 12, 1, 1],
    [w - 12, 12, -1, 1],
    [12, h - 12, 1, -1],
    [w - 12, h - 12, -1, -1],
  ];
  ctx.strokeStyle = isCenter ? '#ffe08a' : '#dfba68';
  ctx.lineWidth = 4.5;
  for (const [cx, cy, dx, dy] of corners) {
    ctx.beginPath();
    ctx.moveTo(cx, cy + dy * 26);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx + dx * 26, cy);
    ctx.stroke();
  }

  const cx = w / 2;
  const cy = h / 2;
  ctx.strokeStyle = isCenter ? 'rgba(255, 224, 130, 0.88)' : 'rgba(220, 190, 130, 0.45)';
  ctx.lineWidth = isCenter ? 3 : 2;
  ctx.beginPath();
  ctx.arc(cx, cy, isCenter ? 58 : 44, 0, Math.PI * 2);
  ctx.stroke();

  if (isCenter) {
    for (let i = 0; i < 8; i += 1) {
      const a = (i / 8) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 60, cy + Math.sin(a) * 60);
      ctx.lineTo(cx + Math.cos(a) * 88, cy + Math.sin(a) * 88);
      ctx.stroke();
    }
  } else if (isEdge) {
    ctx.beginPath();
    ctx.moveTo(cx - 24, cy - 64);
    ctx.lineTo(cx, cy - 78);
    ctx.lineTo(cx + 24, cy - 64);
    ctx.moveTo(cx - 24, cy + 64);
    ctx.lineTo(cx, cy + 78);
    ctx.lineTo(cx + 24, cy + 64);
    ctx.stroke();
  }

  ctx.fillStyle = isCenter ? '#fff0bd' : '#e6d2aa';
  ctx.font = '700 44px "Cinzel", Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(ROMAN[slotIndex] ?? String(slotIndex + 1), cx, cy);

  if (isCenter) {
    ctx.font = '700 16px "Cinzel", Georgia, serif';
    ctx.fillStyle = '#ffe8a3';
    ctx.fillText('CENTER ×2', cx, h - 46);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  cachedSlotTextures.set(slotIndex, tex);
  return tex;
}
