// Canvas-generated texture atlases for the dice: marbled body colour with inked numerals, an engraving
// normal map, a roughness/metalness map and an ink mask (used as emissive map for glowing numerals).

import * as THREE from 'three';
import { type AtlasLayout, getAtlasLayout } from './geometry';
import { type DieShape, type DieType, getDieShape, v3 } from './polyhedra';
import { DICE_STYLES, type DiceStyle, type StyleDef } from './styles';

export const DICE_FONT = '"Cinzel", "Georgia", "Times New Roman", serif';

export interface DieTextures {
  map: THREE.CanvasTexture;
  ormMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
}

// ───────────────────────────── helpers ─────────────────────────────

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function ctx2d(c: HTMLCanvasElement, readback = false): CanvasRenderingContext2D {
  const ctx = c.getContext('2d', readback ? { willReadFrequently: true } : undefined);
  if (!ctx) throw new Error('dice: 2d canvas unavailable');
  return ctx;
}

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** periodic value noise on a lattice of the given period */
function makeNoise(seed: number): (x: number, y: number, period: number) => number {
  const hash = (ix: number, iy: number): number => {
    let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
  return (x, y, period) => {
    const x0 = Math.floor(x), y0 = Math.floor(y);
    const fx = x - x0, fy = y - y0;
    const sx = fx * fx * fx * (fx * (fx * 6 - 15) + 10), sy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
    const xa = ((x0 % period) + period) % period, xb = (xa + 1) % period;
    const ya = ((y0 % period) + period) % period, yb = (ya + 1) % period;
    const a = hash(xa, ya), b = hash(xb, ya), c = hash(xa, yb), d = hash(xb, yb);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  };
}

function fbm(noise: (x: number, y: number, p: number) => number, x: number, y: number, period: number, octaves: number): number {
  let sum = 0, amp = 0.5, norm = 0, f = 1;
  for (let o = 0; o < octaves; o++) {
    sum += noise(x * f, y * f, period * f) * amp;
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return sum / norm;
}

const TILE = 256;
const marbleTiles = new Map<DiceStyle, HTMLCanvasElement>();
let polishTile: HTMLCanvasElement | null = null;

/** seamless marbling tile of a style */
function getMarbleTile(style: DiceStyle): HTMLCanvasElement {
  const hit = marbleTiles.get(style);
  if (hit) return hit;
  const def = DICE_STYLES[style];
  const c = makeCanvas(TILE, TILE);
  const ctx = ctx2d(c);
  const img = ctx.createImageData(TILE, TILE);
  const noise = makeNoise(style.length * 131 + style.charCodeAt(0) * 17 + style.charCodeAt(2));
  const base = hexToRgb(def.base), dark = hexToRgb(def.veinDark), light = hexToRgb(def.veinLight);
  const P = 3;
  for (let y = 0; y < TILE; y++)
    for (let x = 0; x < TILE; x++) {
      const u = (x / TILE) * P, v = (y / TILE) * P;
      const wx = fbm(noise, u + 5.2, v + 1.3, P, 3), wy = fbm(noise, u + 1.7, v + 9.2, P, 3);
      const n = fbm(noise, u + wx * 2.2, v + wy * 2.2, P, 4);
      const ridge = 1 - Math.abs(2 * n - 1);
      let kd = Math.min(1, Math.max(0, (0.56 - n) / 0.3)) * def.marble;
      let kl = Math.pow(ridge, 7) * def.marble * 0.9 + Math.min(1, Math.max(0, (n - 0.62) / 0.3)) * def.marble * 0.35;
      if (def.grain > 0) {
        // fine cross-banding, like the grain of old ivory
        const g1 = Math.sin((y + wx * 30) * 0.9) * 0.5 + 0.5;
        const g2 = Math.sin((x * 0.5 + y * 0.866 + wy * 24) * 0.55) * 0.5 + 0.5;
        kd += (g1 * 0.6 + g2 * 0.4) * def.grain * 0.22;
        kl *= 0.6;
      }
      kd = Math.min(1, kd);
      kl = Math.min(1, kl);
      const o = (y * TILE + x) * 4;
      for (let k = 0; k < 3; k++) {
        let col = base[k] + (dark[k] - base[k]) * kd;
        col = col + (light[k] - col) * kl;
        img.data[o + k] = col;
      }
      img.data[o + 3] = 255;
    }
  ctx.putImageData(img, 0, 0);
  marbleTiles.set(style, c);
  return c;
}

/** roughness modulation tile (green channel varies, red/blue stay white so "multiply" leaves them alone) */
function getPolishTile(): HTMLCanvasElement {
  if (polishTile) return polishTile;
  const c = makeCanvas(TILE, TILE);
  const ctx = ctx2d(c);
  const img = ctx.createImageData(TILE, TILE);
  const noise = makeNoise(9001);
  for (let y = 0; y < TILE; y++)
    for (let x = 0; x < TILE; x++) {
      const n = fbm(noise, (x / TILE) * 6, (y / TILE) * 6, 6, 4);
      const fine = noise(x * 0.5, y * 0.5, TILE / 2);
      const o = (y * TILE + x) * 4;
      img.data[o] = 255;
      img.data[o + 1] = 255 * (0.8 + 0.2 * (n * 0.7 + fine * 0.3));
      img.data[o + 2] = 255;
      img.data[o + 3] = 255;
    }
  ctx.putImageData(img, 0, 0);
  polishTile = c;
  return c;
}

// ───────────────────────────── numerals ─────────────────────────────

interface LabelPx {
  x: number;
  y: number;
  angle: number;
  cap: number;
  text: string;
  underline: boolean;
}

function labelsInPixels(shape: DieShape, layout: AtlasLayout): LabelPx[] {
  const out: LabelPx[] = [];
  const marks = shape.type !== 'd6' && shape.type !== 'd4';
  for (let f = 0; f < shape.faceLabels.length; f++) {
    const fr = layout.frames[f];
    for (const l of shape.faceLabels[f]) {
      const d = v3.sub(l.pos, fr.origin);
      out.push({
        x: fr.cx + v3.dot(d, fr.right) * layout.ppu,
        y: fr.cy - v3.dot(d, fr.up) * layout.ppu,
        angle: Math.atan2(v3.dot(l.up, fr.right), v3.dot(l.up, fr.up)),
        cap: l.size * layout.ppu,
        text: String(l.value),
        underline: marks && (l.value === 6 || l.value === 9),
      });
    }
  }
  return out;
}

let capRatio = 0;
let capRatioFont = '';

function fontReady(): boolean {
  try {
    return typeof document !== 'undefined' && !!document.fonts && document.fonts.check('700 40px Cinzel');
  } catch {
    return true;
  }
}

/** digit height / font size for the font actually in use */
function getCapRatio(ctx: CanvasRenderingContext2D): number {
  const key = fontReady() ? 'cinzel' : 'fallback';
  if (capRatio > 0 && capRatioFont === key) return capRatio;
  ctx.save();
  ctx.font = `700 200px ${DICE_FONT}`;
  const m = ctx.measureText('0');
  ctx.restore();
  capRatio = Math.max(0.5, Math.min(0.9, (m.actualBoundingBoxAscent || 140) / 200));
  capRatioFont = key;
  return capRatio;
}

type Painter = (ctx: CanvasRenderingContext2D, text: string, x: number, y: number, bar: { x: number; y: number; w: number; h: number } | null, cap: number) => void;

function drawLabels(ctx: CanvasRenderingContext2D, labels: LabelPx[], paint: Painter): void {
  const ratio = getCapRatio(ctx);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  for (const l of labels) {
    const two = l.text.length > 1;
    const cap = l.cap * (two ? 0.86 : 1);
    const squeeze = two ? 0.9 : 1;
    ctx.save();
    ctx.translate(l.x, l.y);
    ctx.rotate(l.angle);
    ctx.scale(squeeze, 1);
    ctx.font = `700 ${(cap / ratio).toFixed(2)}px ${DICE_FONT}`;
    const m = ctx.measureText(l.text);
    const left = m.actualBoundingBoxLeft, right = m.actualBoundingBoxRight;
    const gap = cap * 0.13, thick = cap * 0.085;
    const lift = l.underline ? (gap + thick) * 0.5 : 0;
    const x0 = (left - right) / 2;
    const y0 = cap / 2 - lift;
    const w = left + right;
    const bar = l.underline ? { x: -w * 0.36, y: y0 + gap, w: w * 0.72, h: thick } : null;
    paint(ctx, l.text, x0, y0, bar, cap);
    ctx.restore();
  }
}

// ───────────────────────────── shared per type: mask + normal ─────────────────────────────

interface TypeMaps {
  mask: HTMLCanvasElement;
  normal: HTMLCanvasElement;
  emissiveMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  usedCinzel: boolean;
}

const typeMaps = new Map<DieType, TypeMaps>();

function boxBlur(src: Float32Array, tmp: Float32Array, w: number, h: number, r: number): void {
  const win = 2 * r + 1;
  // horizontal
  for (let y = 0; y < h; y++) {
    let acc = 0;
    const row = y * w;
    for (let x = -r; x <= r; x++) acc += src[row + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      tmp[row + x] = acc / win;
      const a = x - r, b = x + r + 1;
      acc += src[row + (b < w ? b : w - 1)] - src[row + (a >= 0 ? a : 0)];
    }
  }
  // vertical
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let y = -r; y <= r; y++) acc += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      src[y * w + x] = acc / win;
      const a = y - r, b = y + r + 1;
      acc += tmp[(b < h ? b : h - 1) * w + x] - tmp[(a >= 0 ? a : 0) * w + x];
    }
  }
}

function paintTypeMaps(type: DieType, tm: TypeMaps): void {
  const shape = getDieShape(type);
  const layout = getAtlasLayout(type);
  const { width: w, height: h } = layout;
  const labels = labelsInPixels(shape, layout);

  const mctx = ctx2d(tm.mask, true);
  mctx.fillStyle = '#000';
  mctx.fillRect(0, 0, w, h);
  mctx.fillStyle = '#fff';
  drawLabels(mctx, labels, (ctx, text, x, y, bar) => {
    ctx.fillText(text, x, y);
    if (bar) ctx.fillRect(bar.x, bar.y, bar.w, bar.h);
  });

  // engraving: height = -blurred mask → tangent-space normals
  const src = mctx.getImageData(0, 0, w, h).data;
  const hgt = new Float32Array(w * h), tmp = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) hgt[i] = src[i * 4] / 255;
  const r = Math.max(1, Math.round(layout.cell / 200));
  boxBlur(hgt, tmp, w, h, r);
  boxBlur(hgt, tmp, w, h, r);
  const nctx = ctx2d(tm.normal);
  const out = nctx.createImageData(w, h);
  const depth = 2.6 * (layout.cell / 256);
  for (let y = 0; y < h; y++) {
    const ya = y > 0 ? y - 1 : y, yb = y < h - 1 ? y + 1 : y;
    for (let x = 0; x < w; x++) {
      const xa = x > 0 ? x - 1 : x, xb = x < w - 1 ? x + 1 : x;
      const dx = (hgt[y * w + xb] - hgt[y * w + xa]) * depth;
      const dy = (hgt[yb * w + x] - hgt[ya * w + x]) * depth;
      // surface height is -hgt; v runs opposite to canvas y
      const nx = dx, ny = -dy;
      const il = 1 / Math.sqrt(nx * nx + ny * ny + 1);
      const o = (y * w + x) * 4;
      out.data[o] = (nx * il * 0.5 + 0.5) * 255;
      out.data[o + 1] = (ny * il * 0.5 + 0.5) * 255;
      out.data[o + 2] = (il * 0.5 + 0.5) * 255;
      out.data[o + 3] = 255;
    }
  }
  nctx.putImageData(out, 0, 0);
  tm.usedCinzel = fontReady();
  tm.emissiveMap.needsUpdate = true;
  tm.normalMap.needsUpdate = true;
}

function configure(tex: THREE.CanvasTexture, srgb: boolean): THREE.CanvasTexture {
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = 8;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function getTypeMaps(type: DieType): TypeMaps {
  let tm = typeMaps.get(type);
  if (tm) return tm;
  const layout = getAtlasLayout(type);
  const mask = makeCanvas(layout.width, layout.height);
  const normal = makeCanvas(layout.width, layout.height);
  tm = {
    mask, normal,
    emissiveMap: configure(new THREE.CanvasTexture(mask), true),
    normalMap: configure(new THREE.CanvasTexture(normal), false),
    usedCinzel: false,
  };
  paintTypeMaps(type, tm);
  typeMaps.set(type, tm);
  return tm;
}

// ───────────────────────────── per type + style: colour + ORM ─────────────────────────────

interface StyleMaps {
  color: HTMLCanvasElement;
  orm: HTMLCanvasElement;
  map: THREE.CanvasTexture;
  ormMap: THREE.CanvasTexture;
}

const styleMaps = new Map<string, StyleMaps>();

function paintStyleMaps(type: DieType, style: DiceStyle, sm: StyleMaps): void {
  const def: StyleDef = DICE_STYLES[style];
  const shape = getDieShape(type);
  const layout = getAtlasLayout(type);
  const { width: w, height: h, cell } = layout;
  const labels = labelsInPixels(shape, layout);

  // colour
  const ctx = ctx2d(sm.color);
  const pat = ctx.createPattern(getMarbleTile(style), 'repeat');
  if (pat) {
    const k = (cell / TILE) * def.marbleScale;
    pat.setTransform(new DOMMatrix().scale(k, k).rotate(17));
    ctx.fillStyle = pat;
  } else ctx.fillStyle = def.base;
  ctx.fillRect(0, 0, w, h);
  if (def.flecks > 0) {
    // sparse mineral flecks (deterministic)
    let s = (type.length * 7919 + style.length * 104729) >>> 0;
    const rnd = () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };
    const count = def.flecks * layout.cols * layout.rows;
    ctx.fillStyle = def.fleckColor;
    for (let i = 0; i < count; i++) {
      ctx.globalAlpha = 0.1 + rnd() * 0.45;
      const rr = (0.4 + rnd() * rnd() * 1.3) * (cell / 256);
      ctx.beginPath();
      ctx.arc(rnd() * w, rnd() * h, rr, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  drawLabels(ctx, labels, (c, text, x, y, bar, cap) => {
    // dark lining of the cut, then the ink pooled in the groove
    c.lineJoin = 'round';
    c.strokeStyle = def.inkShade;
    c.fillStyle = def.inkShade;
    c.lineWidth = Math.max(1.5, cap * 0.075);
    c.globalAlpha = 0.85;
    c.strokeText(text, x, y);
    if (bar) {
      c.lineWidth *= 0.5;
      c.strokeRect(bar.x, bar.y, bar.w, bar.h);
    }
    c.globalAlpha = 1;
    c.fillStyle = def.ink;
    c.fillText(text, x, y);
    if (bar) c.fillRect(bar.x, bar.y, bar.w, bar.h);
  });

  // roughness (G) / metalness (B)
  const rmax = Math.max(def.roughness, def.inkRoughness);
  const octx = ctx2d(sm.orm);
  octx.globalCompositeOperation = 'source-over';
  octx.fillStyle = `rgb(255, ${Math.round((def.roughness / rmax) * 255)}, 0)`;
  octx.fillRect(0, 0, w, h);
  const pol = octx.createPattern(getPolishTile(), 'repeat');
  if (pol) {
    octx.globalCompositeOperation = 'multiply';
    octx.fillStyle = pol;
    octx.fillRect(0, 0, w, h);
    octx.globalCompositeOperation = 'source-over';
  }
  octx.fillStyle = `rgb(255, ${Math.round((def.inkRoughness / rmax) * 255)}, ${Math.round(def.inkMetal * 255)})`;
  drawLabels(octx, labels, (c, text, x, y, bar) => {
    c.fillText(text, x, y);
    if (bar) c.fillRect(bar.x, bar.y, bar.w, bar.h);
  });
  sm.map.needsUpdate = true;
  sm.ormMap.needsUpdate = true;
}

let fontHooked = false;

/** if the atlases were drawn before Cinzel finished loading, redraw them once it is there */
function hookFontRepaint(): void {
  if (fontHooked || typeof document === 'undefined' || !document.fonts) return;
  fontHooked = true;
  const repaint = () => {
    if (!fontReady()) return;
    typeMaps.forEach((tm, type) => {
      if (tm.usedCinzel) return;
      paintTypeMaps(type, tm);
      styleMaps.forEach((sm, key) => {
        const [t, s] = key.split('|') as [DieType, DiceStyle];
        if (t === type) paintStyleMaps(t, s, sm);
      });
    });
  };
  document.fonts.load('700 40px Cinzel').then(repaint, () => undefined);
  document.fonts.ready.then(repaint, () => undefined);
}

export function getDieTextures(type: DieType, style: DiceStyle): DieTextures {
  const tm = getTypeMaps(type);
  if (!tm.usedCinzel) hookFontRepaint();
  const key = `${type}|${style}`;
  let sm = styleMaps.get(key);
  if (!sm) {
    const layout = getAtlasLayout(type);
    const color = makeCanvas(layout.width, layout.height);
    const orm = makeCanvas(layout.width, layout.height);
    sm = { color, orm, map: configure(new THREE.CanvasTexture(color), true), ormMap: configure(new THREE.CanvasTexture(orm), false) };
    paintStyleMaps(type, style, sm);
    styleMaps.set(key, sm);
  }
  return { map: sm.map, ormMap: sm.ormMap, normalMap: tm.normalMap, emissiveMap: tm.emissiveMap };
}

export function disposeDieTextures(): void {
  typeMaps.forEach((tm) => {
    tm.emissiveMap.dispose();
    tm.normalMap.dispose();
  });
  styleMaps.forEach((sm) => {
    sm.map.dispose();
    sm.ormMap.dispose();
  });
  typeMaps.clear();
  styleMaps.clear();
}

// ───────────────────────────── small shared sprites ─────────────────────────────

let blobTex: THREE.CanvasTexture | null = null;
let haloTex: THREE.CanvasTexture | null = null;
let crackTex: THREE.CanvasTexture | null = null;

/** soft round contact shadow (white alpha blob, tint with material colour) */
export function getBlobTexture(): THREE.CanvasTexture {
  if (blobTex) return blobTex;
  const c = makeCanvas(128, 128);
  const ctx = ctx2d(c);
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.72)');
  g.addColorStop(0.75, 'rgba(255,255,255,0.22)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  blobTex = new THREE.CanvasTexture(c);
  blobTex.colorSpace = THREE.NoColorSpace;
  return blobTex;
}

/** ring-shaped glow used by the highlight flourish */
export function getHaloTexture(): THREE.CanvasTexture {
  if (haloTex) return haloTex;
  const c = makeCanvas(256, 256);
  const ctx = ctx2d(c);
  const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0, 'rgba(255,255,255,0.55)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.28)');
  g.addColorStop(0.62, 'rgba(255,255,255,0.5)');
  g.addColorStop(0.7, 'rgba(255,255,255,0.9)');
  g.addColorStop(0.78, 'rgba(255,255,255,0.3)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  // fine rays
  ctx.globalCompositeOperation = 'lighter';
  ctx.translate(128, 128);
  for (let i = 0; i < 28; i++) {
    ctx.rotate((Math.PI * 2) / 28 + (i % 3) * 0.02);
    const len = 60 + ((i * 37) % 50);
    const lg = ctx.createLinearGradient(0, 0, len + 30, 0);
    lg.addColorStop(0, 'rgba(255,255,255,0)');
    lg.addColorStop(0.5, 'rgba(255,255,255,0.22)');
    lg.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = lg;
    ctx.beginPath();
    ctx.moveTo(24, -1.2);
    ctx.lineTo(len + 30, 0);
    ctx.lineTo(24, 1.2);
    ctx.fill();
  }
  haloTex = new THREE.CanvasTexture(c);
  haloTex.colorSpace = THREE.NoColorSpace;
  return haloTex;
}

/** jagged frost cracks radiating from the centre (fumble) */
export function getCrackTexture(): THREE.CanvasTexture {
  if (crackTex) return crackTex;
  const c = makeCanvas(256, 256);
  const ctx = ctx2d(c);
  let s = 4242;
  const rnd = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const branch = (x: number, y: number, a: number, len: number, width: number, depth: number) => {
    ctx.beginPath();
    ctx.moveTo(x, y);
    const steps = 4 + Math.floor(rnd() * 3);
    for (let i = 0; i < steps; i++) {
      a += (rnd() - 0.5) * 0.9;
      x += Math.cos(a) * (len / steps);
      y += Math.sin(a) * (len / steps);
      ctx.lineTo(x, y);
      if (depth > 0 && rnd() < 0.45) {
        ctx.lineWidth = width;
        ctx.stroke();
        branch(x, y, a + (rnd() < 0.5 ? 1 : -1) * (0.5 + rnd() * 0.6), len * 0.5, width * 0.6, depth - 1);
        ctx.beginPath();
        ctx.moveTo(x, y);
      }
    }
    ctx.lineWidth = width;
    ctx.stroke();
  };
  for (let pass = 0; pass < 2; pass++) {
    s = 4242;
    ctx.strokeStyle = pass === 0 ? 'rgba(255,255,255,0.25)' : 'rgba(255,255,255,0.95)';
    const wmul = pass === 0 ? 3.2 : 1;
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + rnd() * 0.5;
      branch(128 + Math.cos(a) * 30, 128 + Math.sin(a) * 30, a, 62 + rnd() * 26, 3.4 * wmul, 2);
    }
  }
  // fade out towards the rim
  ctx.globalCompositeOperation = 'destination-in';
  const g = ctx.createRadialGradient(128, 128, 20, 128, 128, 126);
  g.addColorStop(0, 'rgba(0,0,0,1)');
  g.addColorStop(0.7, 'rgba(0,0,0,0.8)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  crackTex = new THREE.CanvasTexture(c);
  crackTex.colorSpace = THREE.NoColorSpace;
  return crackTex;
}
