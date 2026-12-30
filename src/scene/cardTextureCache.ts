import * as THREE from 'three';
import type { Card, CardType } from '../types/game';
import { CARD_BACK_ART_URL } from '../data/cards';

const imageCache = new Map<string, HTMLImageElement | 'error'>();
const imageListeners = new Map<string, Array<() => void>>();

function loadArtImage(url: string, onLoad: () => void): HTMLImageElement | null {
  const existing = imageCache.get(url);
  if (existing === 'error') return null;
  if (existing) return existing;

  const list = imageListeners.get(url);
  if (list) {
    list.push(onLoad);
    return null;
  }

  imageListeners.set(url, [onLoad]);
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    imageCache.set(url, img);
    const callbacks = imageListeners.get(url) ?? [];
    imageListeners.delete(url);
    callbacks.forEach((cb) => cb());
  };
  img.onerror = () => {
    imageCache.set(url, 'error');
    imageListeners.delete(url);
  };
  img.src = url;
  return null;
}

const FRAME_PALETTE: Record<
  CardType,
  { borderTop: string; borderBot: string; accent: string; innerGlow: string }
> = {
  attack: {
    borderTop: '#b9483b',
    borderBot: '#4e1a15',
    accent: '#ef6452',
    innerGlow: '#6e1c14',
  },
  defense: {
    borderTop: '#4c94b8',
    borderBot: '#18374b',
    accent: '#68c3ef',
    innerGlow: '#173f59',
  },
  buff: {
    borderTop: '#d7aa48',
    borderBot: '#614412',
    accent: '#f2cb6b',
    innerGlow: '#5c400e',
  },
  trap: {
    borderTop: '#8f52b8',
    borderBot: '#33174a',
    accent: '#c084fc',
    innerGlow: '#3c1659',
  },
};

function drawFallbackArt(
  ctx: CanvasRenderingContext2D,
  card: Card,
  x: number,
  y: number,
  w: number,
  h: number
): void {
  const pal = FRAME_PALETTE[card.type];
  const cx = x + w / 2;
  const cy = y + h / 2;

  const grad = ctx.createRadialGradient(cx, cy * 0.85, 18, cx, cy, w * 0.85);
  grad.addColorStop(0, pal.innerGlow);
  grad.addColorStop(0.65, '#141115');
  grad.addColorStop(1, '#09080a');
  ctx.fillStyle = grad;
  ctx.fillRect(x, y, w, h);

  // Etched brass arcane sigil backdrop
  ctx.save();
  ctx.strokeStyle = `${pal.accent}66`;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, 92, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(200, 155, 60, 0.35)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let i = 0; i <= 8; i += 1) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const r = i % 2 === 0 ? 115 : 64;
    const px = cx + Math.cos(a) * r;
    const py = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.stroke();
  ctx.restore();
}

export interface CardFaceParams {
  card: Card;
  effectiveAtk: number;
  effectiveDef: number;
  displayedHp: number;
  isFrozen: boolean;
  isFaceDown: boolean;
}

/**
 * Draws a crisp 512x720 physical collectible dark-fantasy card onto a CanvasTexture
 * for use on 3D board card meshes.
 */
export function drawCardFaceToCanvas(
  canvas: HTMLCanvasElement,
  params: CardFaceParams,
  onAsyncImageReady: () => void
): void {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext('2d')!;

  if (params.isFaceDown) {
    const backImg = loadArtImage(CARD_BACK_ART_URL, onAsyncImageReady);
    ctx.fillStyle = '#120e16';
    ctx.fillRect(0, 0, w, h);

    if (backImg) {
      ctx.drawImage(backImg, 16, 16, w - 32, h - 32);
    } else {
      // Ornate procedural obsidian & brass card back
      const g = ctx.createRadialGradient(w / 2, h / 2, 20, w / 2, h / 2, 340);
      g.addColorStop(0, '#381e4f');
      g.addColorStop(0.6, '#17111d');
      g.addColorStop(1, '#0b090e');
      ctx.fillStyle = g;
      ctx.fillRect(16, 16, w - 32, h - 32);

      ctx.strokeStyle = '#c89b3c';
      ctx.lineWidth = 8;
      ctx.strokeRect(24, 24, w - 48, h - 48);

      ctx.strokeStyle = 'rgba(200,155,60,0.65)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, 130, 0, Math.PI * 2);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(w / 2, h / 2 - 160);
      ctx.lineTo(w / 2 + 115, h / 2);
      ctx.lineTo(w / 2, h / 2 + 160);
      ctx.lineTo(w / 2 - 115, h / 2);
      ctx.closePath();
      ctx.stroke();
    }

    // Metallic brass rim
    ctx.strokeStyle = '#cfa247';
    ctx.lineWidth = 10;
    ctx.strokeRect(10, 10, w - 20, h - 20);
    return;
  }

  const { card, effectiveAtk, effectiveDef, displayedHp, isFrozen } = params;
  const pal = FRAME_PALETTE[card.type];

  // Outer forged obsidian & metallic bevel
  const frameGrad = ctx.createLinearGradient(0, 0, w, h);
  frameGrad.addColorStop(0, pal.borderTop);
  frameGrad.addColorStop(0.5, '#2b241d');
  frameGrad.addColorStop(1, pal.borderBot);
  ctx.fillStyle = frameGrad;
  ctx.fillRect(0, 0, w, h);

  // Dark inner backing
  ctx.fillStyle = '#0e0c10';
  ctx.fillRect(18, 18, w - 36, h - 36);

  // Artwork viewport (crisp full-bleed art, zero tiny body text on board cards)
  const artX = 26;
  const artY = 26;
  const artW = w - 52;
  const artH = 446;

  const artImg = loadArtImage(card.artUrl, onAsyncImageReady);
  if (artImg) {
    // Center-crop cover draw
    const imgRatio = artImg.width / artImg.height;
    const boxRatio = artW / artH;
    let sx = 0;
    let sy = 0;
    let sw = artImg.width;
    let sh = artImg.height;
    if (imgRatio > boxRatio) {
      sw = artImg.height * boxRatio;
      sx = (artImg.width - sw) / 2;
    } else {
      sh = artImg.width / boxRatio;
      sy = (artImg.height - sh) / 2;
    }
    ctx.drawImage(artImg, sx, sy, sw, sh, artX, artY, artW, artH);
  } else {
    drawFallbackArt(ctx, card, artX, artY, artW, artH);
  }

  // Soft bottom vignette over art so nameplate blends cleanly
  const vig = ctx.createLinearGradient(0, artY + artH - 115, 0, artY + artH);
  vig.addColorStop(0, 'rgba(12,10,13,0)');
  vig.addColorStop(1, 'rgba(12,10,13,0.92)');
  ctx.fillStyle = vig;
  ctx.fillRect(artX, artY + artH - 115, artW, 115);

  // Burnished brass inner art border
  ctx.strokeStyle = card.rarity === 'finisher' ? '#f0c866' : '#c99c4a';
  ctx.lineWidth = 4;
  ctx.strokeRect(artX, artY, artW, artH);

  // Bold Nameplate ribbon (zero small description lines on 3D board card!)
  const plateY = artY + artH + 8;
  ctx.fillStyle = '#151218';
  ctx.fillRect(26, plateY, w - 52, 68);
  ctx.strokeStyle = 'rgba(218, 172, 74, 0.72)';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(26, plateY, w - 52, 68);

  ctx.font = '800 36px "Noto Serif Thai", Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#070508';
  ctx.lineWidth = 5;
  ctx.strokeText(card.name, w / 2, plateY + 35, w - 76);
  ctx.fillStyle = '#fbf3de';
  ctx.fillText(card.name, w / 2, plateY + 35, w - 76);

  // Bottom stat medallions: +40% larger bold numerals with dark outline for instant overhead readability!
  const statY = plateY + 144;
  const drawStatOrb = (
    cx: number,
    cy: number,
    colorTop: string,
    colorBot: string,
    value: string,
    label: string
  ) => {
    const r = 74;
    const g = ctx.createRadialGradient(cx - 14, cy - 16, 10, cx, cy, r);
    g.addColorStop(0, colorTop);
    g.addColorStop(1, colorBot);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    // High-contrast outer dark halo + burnished gold ring
    ctx.strokeStyle = '#09070a';
    ctx.lineWidth = 10;
    ctx.stroke();
    ctx.strokeStyle = '#f2cc70';
    ctx.lineWidth = 5;
    ctx.stroke();

    // +40% oversized bold numeral with crisp dark stroke outline
    ctx.font = '900 54px "Cinzel", Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#070508';
    ctx.lineWidth = 8;
    ctx.strokeText(value, cx, cy - 8, r * 1.72);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(value, cx, cy - 8, r * 1.72);

    ctx.font = '800 18px "Cinzel", Georgia, serif';
    ctx.strokeStyle = '#070508';
    ctx.lineWidth = 4;
    ctx.strokeText(label, cx, cy + 36);
    ctx.fillStyle = '#fae8be';
    ctx.fillText(label, cx, cy + 36);
  };

  if (card.type === 'attack') {
    const atkBuffed = effectiveAtk > card.atk;
    drawStatOrb(
      104,
      statY,
      atkBuffed ? '#22c55e' : '#e54e3c',
      atkBuffed ? '#14532d' : '#631510',
      String(effectiveAtk),
      'ATK'
    );
    drawStatOrb(w - 104, statY, '#2ea86f', '#0f3d28', String(displayedHp), 'HP');
  } else if (card.type === 'defense') {
    const defBuffed = effectiveDef > card.def;
    drawStatOrb(
      w / 2,
      statY,
      defBuffed ? '#22c55e' : '#3ca8de',
      defBuffed ? '#14532d' : '#123e59',
      String(effectiveDef),
      'DEF'
    );
  } else if (card.type === 'buff') {
    drawStatOrb(w / 2, statY, '#e0ac3f', '#5e400b', String(displayedHp), 'HP');
  }

  // Top-left Mana jewel (enlarged & high-contrast dark stroke)
  const mx = 74;
  const my = 74;
  const mg = ctx.createRadialGradient(mx - 10, my - 10, 4, mx, my, 46);
  mg.addColorStop(0, '#44c8ff');
  mg.addColorStop(1, '#0e3c5c');
  ctx.fillStyle = mg;
  ctx.beginPath();
  ctx.arc(mx, my, 44, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#09070a';
  ctx.lineWidth = 8;
  ctx.stroke();
  ctx.strokeStyle = '#f2cc70';
  ctx.lineWidth = 4.5;
  ctx.stroke();

  ctx.font = '900 48px "Cinzel", Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#070508';
  ctx.lineWidth = 7;
  ctx.strokeText(String(card.manaCost), mx, my + 2);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(String(card.manaCost), mx, my + 2);

  // Frozen crystalline frost overlay
  if (isFrozen) {
    ctx.fillStyle = 'rgba(86, 204, 242, 0.34)';
    ctx.fillRect(18, 18, w - 36, h - 36);
    ctx.strokeStyle = '#a5f3fc';
    ctx.lineWidth = 10;
    ctx.strokeRect(22, 22, w - 44, h - 44);
  }
}

const CARD_FACE_TEXTURE_CACHE = new Map<
  string,
  { canvas: HTMLCanvasElement; texture: THREE.CanvasTexture }
>();

/**
 * Returns a globally cached 512x720 CanvasTexture for the exact card visual state
 * so React re-renders never recreate or re-upload duplicate textures.
 */
export function getCachedCardTexture(params: CardFaceParams): THREE.CanvasTexture {
  const key = params.isFaceDown
    ? '__FACE_DOWN__'
    : `${params.card.id}|${params.effectiveAtk}|${params.effectiveDef}|${params.displayedHp}|${params.isFrozen ? 1 : 0}`;

  const existing = CARD_FACE_TEXTURE_CACHE.get(key);
  if (existing) return existing.texture;

  const { canvas, texture } = createCardCanvasTexture();
  const entry = { canvas, texture };
  CARD_FACE_TEXTURE_CACHE.set(key, entry);

  const redraw = () => {
    drawCardFaceToCanvas(entry.canvas, params, () => {
      redraw();
    });
    entry.texture.needsUpdate = true;
  };
  redraw();

  return texture;
}

export function createCardCanvasTexture(): {
  canvas: HTMLCanvasElement;
  texture: THREE.CanvasTexture;
} {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 720;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return { canvas, texture };
}
