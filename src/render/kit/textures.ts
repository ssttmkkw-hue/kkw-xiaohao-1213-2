import * as THREE from 'three';
import { clamp01, fbm, smooth, vnoise, worley } from './noise';

/**
 * Procedural, tiling PBR texture sets generated on canvases at load time.
 * Nothing is downloaded: every surface in the Lantern Realms is painted by these functions.
 */
export interface TexSet { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture }

type Sample = { h: number; r: number; g: number; b: number; rough: number };
type Painter = (u: number, v: number, out: Sample) => void;

const cache = new Map<string, TexSet>();

function hexToRgb(hex: string): [number, number, number] {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
}
const mix3 = (a: [number, number, number], b: [number, number, number], t: number): [number, number, number] =>
  [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

function build(key: string, size: number, normalStrength: number, paint: Painter): TexSet {
  const hit = cache.get(key);
  if (hit) return hit;
  const n = size * size;
  const H = new Float32Array(n);
  const col = new Uint8ClampedArray(n * 4);
  const rgh = new Uint8ClampedArray(n * 4);
  const s: Sample = { h: 0, r: 0, g: 0, b: 0, rough: 0.8 };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      s.h = 0.5; s.r = s.g = s.b = 0.5; s.rough = 0.8;
      paint(x / size, y / size, s);
      const i = y * size + x;
      H[i] = s.h;
      // colours are authored in sRGB-ish space; canvas stores sRGB
      col[i * 4] = Math.pow(clamp01(s.r), 1 / 2.2) * 255;
      col[i * 4 + 1] = Math.pow(clamp01(s.g), 1 / 2.2) * 255;
      col[i * 4 + 2] = Math.pow(clamp01(s.b), 1 / 2.2) * 255;
      col[i * 4 + 3] = 255;
      const rv = clamp01(s.rough) * 255;
      rgh[i * 4] = rv; rgh[i * 4 + 1] = rv; rgh[i * 4 + 2] = rv; rgh[i * 4 + 3] = 255;
    }
  }
  const nrm = new Uint8ClampedArray(n * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const xl = (x - 1 + size) % size, xr = (x + 1) % size, yu = (y - 1 + size) % size, yd = (y + 1) % size;
      const dx = (H[y * size + xr] - H[y * size + xl]) * normalStrength;
      const dy = (H[yd * size + x] - H[yu * size + x]) * normalStrength;
      const inv = 1 / Math.hypot(dx, dy, 1);
      const i = (y * size + x) * 4;
      nrm[i] = (-dx * inv * 0.5 + 0.5) * 255;
      nrm[i + 1] = (dy * inv * 0.5 + 0.5) * 255;
      nrm[i + 2] = (inv * 0.5 + 0.5) * 255;
      nrm[i + 3] = 255;
    }
  }
  const mk = (data: Uint8ClampedArray, srgb: boolean) => {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    c.getContext('2d')!.putImageData(new ImageData(data as unknown as Uint8ClampedArray<ArrayBuffer>, size, size), 0, 0);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = 8;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    return t;
  };
  const set: TexSet = { map: mk(col, true), normalMap: mk(nrm, false), roughnessMap: mk(rgh, false) };
  cache.set(key, set);
  return set;
}

// ───────────────────────── wood ─────────────────────────
export function woodPlanks(opts: { key?: string; base?: string; dark?: string; planks?: number; size?: number; gloss?: number } = {}): TexSet {
  const base = hexToRgb(opts.base ?? '#5a3a22'), dark = hexToRgb(opts.dark ?? '#2e1c10');
  const planks = opts.planks ?? 4, size = opts.size ?? 512, gloss = opts.gloss ?? 0.55;
  return build(opts.key ?? `wood_${opts.base}_${opts.dark}_${planks}_${gloss}`, size, 3.2, (u, v, s) => {
    const pv = v * planks;
    const pi = Math.floor(pv), pf = pv - pi;
    const seed = pi * 7.31;
    // staggered butt joints
    const jointU = (u + vnoise(pi * 3.7, 1.3) * 0.8) % 1;
    const joint = Math.min(Math.abs(jointU - 0.5), 1) < 0.004 ? 1 : 0;
    const gap = Math.max(smooth(0.035, 0.0, pf), smooth(0.965, 1.0, pf), joint);
    // long grain: stretched noise + rings
    const gx = u * 6 + seed, gy = pf * 1.2 + seed;
    const warp = fbm(gx * 0.7, gy * 3, seed, 3, 0) * 2.0;
    const rings = Math.sin((pf * 9 + warp * 3.5 + vnoise(u * 3 + seed, pi) * 4) * 3.2) * 0.5 + 0.5;
    const fine = fbm(u * 90 + seed, pf * 7 + seed, 0, 3, 0);
    const knotN = worley(u * 3 + seed * 0.37, pv * 0.9, 0, 0.9);
    const knot = smooth(0.16, 0.02, knotN[0]) * (knotN[2] > 0.72 ? 1 : 0);
    const tone = 0.75 + (vnoise(pi * 5.1, 9.7) - 0.5) * 0.35;
    const g = clamp01(rings * 0.45 + fine * 0.45 + 0.1);
    let c = mix3(dark, base, clamp01(g * 0.9 + 0.2));
    c = [c[0] * tone, c[1] * tone, c[2] * tone];
    c = mix3(c, dark, knot * 0.8);
    const edgeDark = 1 - gap * 0.75;
    s.r = c[0] * edgeDark; s.g = c[1] * edgeDark; s.b = c[2] * edgeDark;
    s.h = 0.6 + g * 0.12 - gap * 0.55 - knot * 0.1 + fine * 0.05;
    s.rough = gloss + (1 - g) * 0.2 + gap * 0.3;
  });
}

// ───────────────────────── stone blocks ─────────────────────────
export function stoneBlocks(opts: { key?: string; base?: string; dark?: string; mortar?: string; rows?: number; size?: number } = {}): TexSet {
  const base = hexToRgb(opts.base ?? '#8b8a84'), dark = hexToRgb(opts.dark ?? '#5e5f62'), mortar = hexToRgb(opts.mortar ?? '#4a4640');
  const rows = opts.rows ?? 4, size = opts.size ?? 512;
  return build(opts.key ?? `stone_${opts.base}_${rows}`, size, 4.5, (u, v, s) => {
    const rv = v * rows, ri = Math.floor(rv), rf = rv - ri;
    const cols = rows * 0.5 + (ri % 2 ? 0.5 : 0);
    const cu = u * rows * 0.5 + (ri % 2) * 0.5 + vnoise(ri * 3.1, 2.2) * 0.3;
    const ci = Math.floor(cu), cf = cu - ci;
    void cols;
    const wob = (fbm(u * 24, v * 24, 0, 3, 24) - 0.5) * 0.06;
    const edge = Math.min(rf, 1 - rf, cf * 0.5, (1 - cf) * 0.5) + wob;
    const mort = smooth(0.06, 0.02, edge);
    const bevel = smooth(0.02, 0.14, edge);
    const tone = 0.7 + vnoise(ci * 7.7 + 0.3, ri * 3.3 + 0.7, 0, 0) * 0.5;
    const grain = fbm(u * 40, v * 40, 3, 4, 40);
    const pit = smooth(0.62, 0.8, fbm(u * 70, v * 70, 9, 2, 70));
    let c = mix3(dark, base, clamp01(grain * 0.8 + 0.25));
    c = [c[0] * tone, c[1] * tone, c[2] * tone];
    c = mix3(c, mortar, mort);
    s.r = c[0] * (1 - pit * 0.25); s.g = c[1] * (1 - pit * 0.25); s.b = c[2] * (1 - pit * 0.25);
    s.h = bevel * 0.7 + grain * 0.2 - pit * 0.15 - mort * 0.2;
    s.rough = 0.82 + mort * 0.1 - grain * 0.1;
  });
}

// ───────────────────────── flagstones (crypt floors) ─────────────────────────
export function flagstones(opts: { key?: string; base?: string; dark?: string; cells?: number; size?: number } = {}): TexSet {
  const base = hexToRgb(opts.base ?? '#6a6f7a'), dark = hexToRgb(opts.dark ?? '#3d4250');
  const cells = opts.cells ?? 4, size = opts.size ?? 512;
  return build(opts.key ?? `flag_${opts.base}_${cells}`, size, 4.0, (u, v, s) => {
    const [f1, f2, id] = worley(u * cells, v * cells, cells, 0.75);
    const edge = f2 - f1;
    const gapv = smooth(0.07, 0.015, edge);
    const grain = fbm(u * 36, v * 36, 5, 4, 36);
    const crack = smooth(0.012, 0.0, Math.abs(fbm(u * 9, v * 9, 2, 3, 9) - 0.5)) * (id > 0.6 ? 1 : 0);
    const tone = 0.72 + id * 0.45;
    let c = mix3(dark, base, clamp01(grain * 0.9 + 0.2));
    c = [c[0] * tone, c[1] * tone, c[2] * tone];
    const d = 1 - gapv * 0.7 - crack * 0.4;
    s.r = c[0] * d; s.g = c[1] * d; s.b = c[2] * d;
    s.h = smooth(0.0, 0.16, edge) * 0.7 + grain * 0.22 - crack * 0.3;
    s.rough = 0.78 - grain * 0.12 + gapv * 0.15;
  });
}

// ───────────────────────── plaster / generic grain ─────────────────────────
export function plaster(opts: { key?: string; base?: string; dark?: string; size?: number } = {}): TexSet {
  const base = hexToRgb(opts.base ?? '#e2d3b4'), dark = hexToRgb(opts.dark ?? '#b9a47c');
  return build(opts.key ?? `plaster_${opts.base}`, opts.size ?? 256, 2.2, (u, v, s) => {
    const a = fbm(u * 6, v * 6, 1, 5, 6);
    const b = fbm(u * 28, v * 28, 4, 3, 28);
    const t = clamp01(a * 0.75 + b * 0.35);
    const c = mix3(dark, base, t);
    s.r = c[0]; s.g = c[1]; s.b = c[2];
    s.h = a * 0.6 + b * 0.4;
    s.rough = 0.9;
  });
}

/** Neutral grey "brush + flock" grain used as a triplanar detail layer on every painted miniature surface. */
export function paintGrain(size = 256): THREE.CanvasTexture {
  return build('paintGrain', size, 1, (u, v, s) => {
    const strokes = fbm(u * 4 + fbm(u * 3, v * 3, 5, 2, 3) * 1.5, v * 9, 0, 3, 0);
    const speck = fbm(u * 48, v * 48, 3, 2, 48);
    const blot = fbm(u * 4, v * 4, 11, 4, 4);
    const t = clamp01(blot * 0.62 + strokes * 0.22 + speck * 0.2 - 0.02);
    s.r = s.g = s.b = Math.pow(t, 2.2);
    s.h = t; s.rough = 0.8;
  }).map;
}

// ───────────────────────── cloth / felt / leather / parchment ─────────────────────────
export function felt(opts: { key?: string; base?: string; size?: number } = {}): TexSet {
  const base = hexToRgb(opts.base ?? '#1f3b33');
  return build(opts.key ?? `felt_${opts.base}`, opts.size ?? 256, 1.6, (u, v, s) => {
    const fib = fbm(u * 90, v * 90, 0, 3, 90);
    const blot = fbm(u * 5, v * 5, 4, 3, 5);
    const t = 0.82 + (fib - 0.5) * 0.3 + (blot - 0.5) * 0.18;
    s.r = base[0] * t; s.g = base[1] * t; s.b = base[2] * t;
    s.h = fib; s.rough = 0.97;
  });
}

export function leather(opts: { key?: string; base?: string; dark?: string; size?: number } = {}): TexSet {
  const base = hexToRgb(opts.base ?? '#6b4630'), dark = hexToRgb(opts.dark ?? '#3a2418');
  return build(opts.key ?? `leather_${opts.base}`, opts.size ?? 256, 3.0, (u, v, s) => {
    const [f1, f2] = worley(u * 28, v * 28, 28, 1);
    const cell = smooth(0.0, 0.22, f2 - f1);
    const blot = fbm(u * 4, v * 4, 2, 4, 4);
    const c = mix3(dark, base, clamp01(cell * 0.6 + blot * 0.6));
    s.r = c[0]; s.g = c[1]; s.b = c[2];
    s.h = cell * 0.8 + blot * 0.2;
    s.rough = 0.55 + (1 - cell) * 0.25;
  });
}

export function parchment(opts: { key?: string; base?: string; dark?: string; size?: number } = {}): TexSet {
  const base = hexToRgb(opts.base ?? '#e6d6ae'), dark = hexToRgb(opts.dark ?? '#b99b66');
  return build(opts.key ?? `parch_${opts.base}`, opts.size ?? 256, 1.2, (u, v, s) => {
    const a = fbm(u * 4, v * 4, 0, 5, 4);
    const fib = fbm(u * 50, v * 12, 3, 3, 0);
    const edge = Math.min(u, 1 - u, v, 1 - v);
    const burn = smooth(0.08, 0.0, edge + (a - 0.5) * 0.08);
    let c = mix3(dark, base, clamp01(a * 0.8 + fib * 0.3 + 0.1));
    c = mix3(c, [dark[0] * 0.5, dark[1] * 0.45, dark[2] * 0.4], burn * 0.8);
    s.r = c[0]; s.g = c[1]; s.b = c[2];
    s.h = a * 0.5 + fib * 0.5; s.rough = 0.88;
  });
}

/** Scrolling water normals (tiling). */
export function waterNormals(size = 256): THREE.CanvasTexture {
  return build('waterN', size, 5, (u, v, s) => {
    const a = fbm(u * 6, v * 6, 0, 4, 6);
    const b = fbm(u * 14, v * 14, 5, 3, 14);
    s.h = a * 0.7 + b * 0.3;
    s.r = s.g = s.b = s.h; s.rough = 0.1;
  }).normalMap;
}

/** Soft round sprite (alpha in all channels) for particles / glows. */
export function softDisc(size = 128, power = 2, core = 0): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = Math.hypot((x + 0.5) / size - 0.5, (y + 0.5) / size - 0.5) * 2;
      let a = Math.pow(clamp01(1 - d), power);
      if (core > 0) a = clamp01(a + smooth(core, 0, d) * 0.6);
      const i = (y * size + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
      img.data[i + 3] = a * 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Wispy cloud/mist puff sprite. */
export function mistPuff(size = 128, seed = 1): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size, v = (y + 0.5) / size;
      const d = Math.hypot(u - 0.5, v - 0.5) * 2;
      const n = fbm(u * 4 + seed, v * 4 + seed * 1.7, seed, 4, 0);
      const a = clamp01((1 - d) * 1.4 - 0.15) * clamp01(n * 1.6 - 0.25);
      const i = (y * size + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
      img.data[i + 3] = Math.pow(a, 1.2) * 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
