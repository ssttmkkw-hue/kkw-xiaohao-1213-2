import * as THREE from 'three';
import { G, Sculpt, displace, type V3 } from '../kit/geo';
import { PAL } from '../kit/palette';
import { fbm, mulberry32, rpick, rrange, type Rng } from '../kit/noise';
import { lanternBody } from './buildings';

/** Terrain-artist prop kit shared by all boards. Every function sculpts into the given Sculpt at `at` (ground point). */

const Y: V3 = [0, 1, 0];
void Y;

// ───────────────────────── vegetation ─────────────────────────
export interface TreeOpts { height?: number; spread?: number; leaf?: string[]; trunk?: string; seed?: number; lean?: number; clumps?: number }

/** Broadleaf "clump foliage" tree: bent tapered trunk, branches, root flare and lumpy layered canopy. */
export function tree(solid: Sculpt, foliage: Sculpt, at: V3, o: TreeOpts = {}): void {
  const r = mulberry32((o.seed ?? 1) * 1013 + 7);
  const H = o.height ?? rrange(r, 2.0, 2.8), spread = o.spread ?? rrange(r, 0.85, 1.15);
  const leaf = o.leaf ?? [PAL.leaf, PAL.leafLight, PAL.leafDark];
  const trunkCol = o.trunk ?? PAL.bark;
  const lean = o.lean ?? rrange(r, -0.25, 0.25), la = r() * Math.PI * 2;
  const lx = Math.cos(la) * lean, lz = Math.sin(la) * lean;
  const th = H * 0.56;
  solid.push(at);
  const pts: V3[] = [[0, -0.05, 0], [lx * 0.15, th * 0.35, lz * 0.15], [lx * 0.6, th * 0.72, lz * 0.6], [lx, th, lz]];
  const tr = 0.085 + H * 0.022;
  solid.add(G.tube(pts, (t) => tr * (1.35 - t * 0.8) * (1 + Math.max(0, 0.25 - t) * 2.2), 8, 5), { color: trunkCol, top: PAL.barkPale, rough: 0.95, vary: 0.12, ao: 0.3 });
  // root flare
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + r();
    solid.add(G.tube([[Math.cos(a) * 0.04, 0.16, Math.sin(a) * 0.04], [Math.cos(a) * 0.14, 0.05, Math.sin(a) * 0.14], [Math.cos(a) * 0.27, -0.04, Math.sin(a) * 0.27]], (t) => 0.055 * (1 - t * 0.7), 5, 3), { color: trunkCol, rough: 0.95, vary: 0.1 });
  }
  // branches + canopy clumps
  const clumps = o.clumps ?? 6;
  solid.pop();
  for (let i = 0; i < clumps; i++) {
    const a = (i / clumps) * Math.PI * 2 + r() * 0.9, ring = i === 0 ? 0 : rrange(r, 0.35, 0.62) * spread;
    const cy = th + (i === 0 ? H * 0.3 : rrange(r, 0.02, 0.26) * H);
    const cx = lx + Math.cos(a) * ring, cz = lz + Math.sin(a) * ring;
    const cr = (i === 0 ? 0.62 : rrange(r, 0.4, 0.56)) * spread;
    if (i > 0) solid.add(G.tube([[at[0] + lx * 0.7, at[1] + th * 0.78, at[2] + lz * 0.7], [at[0] + (lx + cx) / 2, at[1] + (th + cy) / 2, at[2] + (lz + cz) / 2], [at[0] + cx, at[1] + cy - cr * 0.2, at[2] + cz]], (t) => 0.05 * (1 - t * 0.6), 5, 3), { color: trunkCol, rough: 0.95 });
    const seed = r() * 100;
    const g = displace(G.ico(cr, 3), (p) => {
      const n = fbm(p.x * 2.2 + seed, p.y * 2.2, p.z * 2.2 - seed, 3), n2 = fbm(p.x * 7 + seed, p.y * 7, p.z * 7, 2);
      p.multiplyScalar(0.72 + n * 0.55 + n2 * 0.14);
      p.y *= 0.84;
    });
    const c = leaf[i % leaf.length];
    foliage.add(g, { pos: [at[0] + cx, at[1] + cy, at[2] + cz], color: c, top: leaf[(i + 1) % leaf.length], rough: 0.9, zen: 0.5, ao: 0.45, vary: 0.14 });
    // leafy tufts that break up the silhouette
    for (let k = 0; k < 9; k++) {
      const u = r() * Math.PI * 2, v = Math.acos(rrange(r, -0.3, 1));
      const d = cr * rrange(r, 0.82, 1.02);
      foliage.add(G.ico(rrange(r, 0.1, 0.17), 1), {
        pos: [at[0] + cx + Math.sin(v) * Math.cos(u) * d, at[1] + cy + Math.cos(v) * d * 0.82, at[2] + cz + Math.sin(v) * Math.sin(u) * d],
        rot: [r() * 3, r() * 3, r() * 3], scale: [1, 0.75, 1], color: c, top: leaf[(i + 1) % leaf.length], rough: 0.9, zen: 0.5, vary: 0.1,
      });
    }
  }
}

/** Tall conifer for the Whisperwood. */
export function pine(solid: Sculpt, foliage: Sculpt, at: V3, o: { height?: number; seed?: number; color?: string[] } = {}): void {
  const r = mulberry32((o.seed ?? 1) * 733 + 3);
  const H = o.height ?? rrange(r, 2.6, 3.6);
  const cols = o.color ?? [PAL.pine, PAL.leafDark, PAL.leafTeal];
  solid.add(G.tube([[at[0], at[1] - 0.05, at[2]], [at[0] + 0.03, at[1] + H * 0.5, at[2]], [at[0], at[1] + H * 0.95, at[2]]], (t) => 0.13 * (1.2 - t), 7, 5), { color: PAL.barkDark, top: PAL.bark, rough: 0.95, ao: 0.3 });
  const tiers = 6;
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1), y = H * (0.3 + t * 0.66), rad = (1 - t * 0.78) * 0.78;
    const seed = r() * 50;
    const g = displace(G.cone(rad, H * 0.3, 11), (p) => {
      const n = fbm(p.x * 4 + seed, p.y * 3, p.z * 4, 2);
      const k = 1 + (n - 0.5) * 0.5;
      p.x *= k; p.z *= k;
      if (p.y < -H * 0.1) p.y += Math.sin(Math.atan2(p.z, p.x) * 5 + seed) * 0.05;
    });
    foliage.add(g, { pos: [at[0], at[1] + y, at[2]], rot: [0, r() * 3, 0], color: cols[i % cols.length], top: PAL.leaf, rough: 0.9, zen: 0.5, ao: 0.45, vary: 0.1 });
  }
}

export function bush(foliage: Sculpt, at: V3, size = 0.3, seed = 1, colors: string[] = [PAL.leaf, PAL.leafDark, PAL.leafLight], flowers?: string[]): void {
  const r = mulberry32(seed * 311 + 1);
  for (let i = 0; i < 4; i++) {
    const a = r() * 6.28, d = i === 0 ? 0 : size * 0.55, rr = size * rrange(r, 0.6, 0.9);
    const sd = r() * 40;
    foliage.add(displace(G.ico(rr, 1), (p) => { p.multiplyScalar(0.85 + fbm(p.x * 5 + sd, p.y * 5, p.z * 5, 2) * 0.4); }), {
      pos: [at[0] + Math.cos(a) * d, at[1] + rr * 0.6, at[2] + Math.sin(a) * d], color: rpick(r, colors), top: PAL.leafLight, rough: 0.9, zen: 0.5, ao: 0.4, flat: true,
    });
  }
  if (flowers) for (let i = 0; i < 6; i++) {
    const a = r() * 6.28, d = r() * size * 0.8;
    foliage.add(G.ico(0.028, 0), { pos: [at[0] + Math.cos(a) * d, at[1] + size * rrange(r, 0.7, 1.15), at[2] + Math.sin(a) * d], color: rpick(r, flowers), flat: true, rough: 0.6, zen: 0.1 });
  }
}

/** a little cluster of flowers on stems */
export function flowers(foliage: Sculpt, at: V3, seed = 1, colors: string[] = ['#e86a5a', '#f2c84a', '#e9a0c8', '#f4f0e0', '#9a7ae0', '#6aa8e8'], n = 5): void {
  const r = mulberry32(seed * 97 + 5);
  for (let i = 0; i < n; i++) {
    const x = at[0] + (r() - 0.5) * 0.4, z = at[2] + (r() - 0.5) * 0.4, h = rrange(r, 0.1, 0.2);
    foliage.add(G.cyl(0.006, 0.008, h, 4), { pos: [x, at[1] + h / 2, z], color: PAL.leafDark });
    const c = rpick(r, colors);
    foliage.add(G.ico(0.03, 0), { pos: [x, at[1] + h + 0.01, z], scale: [1, 0.6, 1], color: c, flat: true, rough: 0.6, zen: 0.15 });
    foliage.add(G.sphere(0.012, 5, 4), { pos: [x, at[1] + h + 0.025, z], color: PAL.goldBright, rough: 0.5 });
    foliage.add(G.blade(0.09, 0.03, 0.5, 2), { pos: [x, at[1], z], rot: [0, r() * 6, 0], color: PAL.leaf, top: PAL.leafLight });
  }
}

export function rock(solid: Sculpt, at: V3, size = 0.5, seed = 1, colors: string[] = [PAL.stone, PAL.stoneDark, PAL.stoneBlue, PAL.stoneMoss], mossy = true): void {
  const r = mulberry32(seed * 577 + 9);
  const n = 2 + Math.floor(r() * 3);
  for (let i = 0; i < n; i++) {
    const a = r() * 6.28, d = i === 0 ? 0 : size * rrange(r, 0.4, 0.7), sz = size * (i === 0 ? 1 : rrange(r, 0.35, 0.65));
    solid.add(G.stone(seed * 3 + i, sz * rrange(r, 0.9, 1.3), sz * rrange(r, 0.7, 1.15), sz * rrange(r, 0.9, 1.2), 2, 0.3), {
      pos: [at[0] + Math.cos(a) * d, at[1] + sz * 0.28, at[2] + Math.sin(a) * d], rot: [0, r() * 6, 0], flat: true,
      color: rpick(r, colors), top: mossy ? PAL.moss : undefined, rough: 0.92, vary: 0.1, zen: 0.5, ao: 0.3,
    });
  }
}

// ───────────────────────── village props ─────────────────────────
export function barrel(s: Sculpt, at: V3, scale = 1, seed = 1, lid = true): void {
  const k = scale, r = mulberry32(seed * 61);
  s.push(at, [0, r() * 6, 0], k);
  s.add(G.lathe([[0.13, 0], [0.165, 0.1], [0.175, 0.2], [0.165, 0.3], [0.13, 0.4]], 14), { color: PAL.woodWarm, top: PAL.woodLight, rough: 0.8, ao: 0.25, vary: 0.1 });
  for (const y of [0.06, 0.2, 0.34]) s.add(G.torus(y === 0.2 ? 0.178 : 0.156, 0.012, 5, 16).rotateX(Math.PI / 2), { pos: [0, y, 0], color: PAL.ironDark, metal: 0.9, rough: 0.5 });
  if (lid) s.add(G.cyl(0.125, 0.125, 0.02, 14), { pos: [0, 0.395, 0], color: PAL.wood, top: PAL.woodLight, rough: 0.85 });
  else s.add(G.cyl(0.122, 0.122, 0.01, 14), { pos: [0, 0.36, 0], color: '#2a5a6a', rough: 0.1, metal: 0.2 });
  s.pop();
}

export function crate(s: Sculpt, at: V3, size = 0.34, seed = 1, rotY = 0): void {
  s.push(at, [0, rotY, 0]);
  const h = size;
  s.add(G.rbox(size * 0.94, h * 0.94, size * 0.94, 0.01), { pos: [0, h / 2, 0], color: PAL.woodLight, top: PAL.woodPale, rough: 0.9, ao: 0.2 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) s.add(G.plank(0.045, h, 0.045, seed + sx + sz * 2, 0.003), { pos: [(sx * size) / 2 - sx * 0.02, h / 2, (sz * size) / 2 - sz * 0.02], color: PAL.wood, rough: 0.9 });
  for (const y of [0.03, h - 0.03]) for (const a of [0, Math.PI / 2]) for (const sg of [-1, 1]) {
    s.add(G.plank(size, 0.045, 0.03, seed + y * 10, 0.003), { pos: [a ? (sg * size) / 2 - sg * 0.012 : 0, y, a ? 0 : (sg * size) / 2 - sg * 0.012], rot: [0, a, 0], color: PAL.wood, rough: 0.9 });
  }
  s.add(G.plank(size * 1.25, 0.04, 0.02, seed, 0.003), { pos: [0, h / 2, size / 2 - 0.005], rot: [0, 0, 0.78], color: PAL.woodWarm, rough: 0.9 });
  s.pop();
}

export function sack(s: Sculpt, at: V3, seed = 1, color: string = PAL.linen): void {
  const r = mulberry32(seed * 43);
  const g = displace(G.sphere(0.14, 10, 8), (p) => { if (p.y < -0.06) p.y = -0.06 + (p.y + 0.06) * 0.3; p.x *= 1 + fbm(p.y * 6, p.z * 6, seed, 2) * 0.2; });
  s.add(g, { pos: [at[0], at[1] + 0.09, at[2]], rot: [0, r() * 6, 0], scale: [1, 1.15, 0.9], color, top: PAL.clothWhite, rough: 0.95, ao: 0.3 });
  s.add(G.cone(0.05, 0.07, 6), { pos: [at[0], at[1] + 0.26, at[2]], rot: [Math.PI, 0, 0], color, rough: 0.95 });
  s.add(G.torus(0.03, 0.008, 4, 8).rotateX(Math.PI / 2), { pos: [at[0], at[1] + 0.225, at[2]], color: PAL.leatherDark });
}

/** split-rail fence between two ground points */
export function fence(s: Sculpt, a: V3, b: V3, seed = 1): void {
  const r = mulberry32(seed * 19 + 3);
  const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), len = d.length();
  const rotY = -Math.atan2(d.z, d.x), posts = Math.max(2, Math.round(len / 0.5) + 1);
  for (let i = 0; i < posts; i++) {
    const t = i / (posts - 1), h = rrange(r, 0.34, 0.42);
    s.add(G.plank(0.06, h, 0.06, i + seed, 0.006), { pos: [a[0] + d.x * t, a[1] + d.y * t + h / 2 - 0.03, a[2] + d.z * t], rot: [(r() - 0.5) * 0.12, r(), (r() - 0.5) * 0.12], color: PAL.woodGrey, top: PAL.woodPale, rough: 0.95, ao: 0.3 });
  }
  for (const y of [0.14, 0.28]) s.add(G.plank(len + 0.06, 0.045, 0.03, seed + y * 9, 0.01), { pos: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + y + (r() - 0.5) * 0.02, (a[2] + b[2]) / 2], rot: [0, rotY, (r() - 0.5) * 0.05], color: PAL.woodGrey, top: PAL.woodPale, rough: 0.95 });
}

/** freestanding lamp post; returns the lantern position for a practical light */
export function lampPost(s: Sculpt, at: V3, rotY = 0, h = 1.25): THREE.Vector3 {
  s.push(at, [0, rotY, 0]);
  s.add(G.cyl(0.07, 0.1, 0.1, 8), { pos: [0, 0.05, 0], color: PAL.stoneDark, flat: true });
  s.add(G.tube([[0, 0.08, 0], [0.012, h * 0.6, 0], [0, h, 0]], (t) => 0.032 * (1.1 - t * 0.35), 7, 4), { color: PAL.woodDark, top: PAL.wood, rough: 0.9 });
  s.add(G.tube([[0, h - 0.04, 0], [0.1, h + 0.08, 0], [0.24, h + 0.02, 0]], 0.012, 5, 4), { color: PAL.ironDark, metal: 0.9, rough: 0.5 });
  s.add(G.cyl(0.003, 0.003, 0.08, 4), { pos: [0.24, h - 0.03, 0], color: PAL.iron, metal: 0.9 });
  lanternBody(s, [0.24, h - 0.16, 0], 1.15);
  s.pop();
  return new THREE.Vector3(0.24, h - 0.16, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), rotY).add(new THREE.Vector3(...at));
}

/** market stall with a striped cloth awning and produce */
export function stall(s: Sculpt, cloth: Sculpt, at: V3, rotY: number, seed = 1, stripes: [string, string] = [PAL.clothRed, PAL.clothWhite], goods: 'fruit' | 'herbs' | 'pots' = 'fruit'): void {
  const r = mulberry32(seed * 271 + 1);
  s.push(at, [0, rotY, 0]); cloth.push(at, [0, rotY, 0]);
  const w = 1.5, d = 0.8;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) s.add(G.plank(0.055, sz > 0 ? 0.95 : 1.2, 0.055, seed + sx + sz, 0.006), { pos: [(sx * w) / 2, (sz > 0 ? 0.95 : 1.2) / 2, (sz * d) / 2], color: PAL.wood, top: PAL.woodLight, rough: 0.9 });
  s.add(G.plank(w + 0.12, 0.05, d + 0.1, seed, 0.006), { pos: [0, 0.46, 0], color: PAL.woodLight, top: PAL.woodPale, rough: 0.9 });
  s.add(G.plank(w, 0.3, 0.03, seed + 3, 0.005), { pos: [0, 0.28, d / 2], color: PAL.woodWarm, rough: 0.9 });
  // awning: striped cloth strips with a scalloped front edge and a gentle sag
  const n = 8;
  for (let i = 0; i < n; i++) {
    const x = -w / 2 - 0.08 + ((i + 0.5) * (w + 0.16)) / n;
    const g = displace(G.box((w + 0.16) / n, 0.014, d + 0.34), (p) => { const t = (p.z + (d + 0.34) / 2) / (d + 0.34); p.y += -t * 0.27 - Math.sin(t * Math.PI) * 0.035; });
    cloth.add(g, { pos: [x, 1.22, 0.04], color: stripes[i % 2], rough: 0.95, vary: 0.06, zen: 0.35 });
    cloth.add(G.cyl(((w + 0.16) / n) * 0.5, ((w + 0.16) / n) * 0.5, 0.012, 8, false).rotateX(Math.PI / 2), { pos: [x, 0.925, d / 2 + 0.2], scale: [1, 0.7, 1], color: stripes[i % 2], rough: 0.95 });
  }
  // goods
  const gc = goods === 'fruit' ? ['#d8452f', '#e8a23a', '#8fb04a', '#f0d060'] : goods === 'herbs' ? [PAL.leaf, PAL.leafLight, '#b07ae0', '#e9a0c8'] : [PAL.roofOrange, PAL.copper, PAL.stoneBlue, PAL.plaster];
  for (let b = 0; b < 3; b++) {
    const bx = -w / 2 + 0.3 + b * 0.45;
    s.add(G.cyl(0.17, 0.13, 0.1, 10, true), { pos: [bx, 0.54, 0.02], color: PAL.woodPale, rough: 0.95 });
    s.add(G.cyl(0.13, 0.13, 0.01, 10), { pos: [bx, 0.5, 0.02], color: PAL.woodPale });
    for (let k = 0; k < 9; k++) {
      const a = r() * 6.28, rd = r() * 0.11;
      if (goods === 'pots') { if (k < 3) s.add(G.lathe([[0.03, 0], [0.05, 0.04], [0.035, 0.09], [0.04, 0.1]], 8), { pos: [bx + Math.cos(a) * 0.07, 0.5, 0.02 + Math.sin(a) * 0.07], color: gc[(b + k) % gc.length], rough: 0.5 }); }
      else s.add(G.ico(goods === 'herbs' ? 0.045 : 0.04, goods === 'herbs' ? 0 : 1), { pos: [bx + Math.cos(a) * rd, 0.57 + r() * 0.04, 0.02 + Math.sin(a) * rd], color: gc[(b + (k % 2)) % gc.length], rough: goods === 'herbs' ? 0.9 : 0.45, flat: goods === 'herbs', zen: 0.3 });
    }
  }
  s.pop(); cloth.pop();
}

/** round stone fountain (2×2 tiles); returns water surface y-levels for the animated water */
export function fountain(s: Sculpt, at: V3, radius = 0.86): { basinY: number; bowlY: number; topY: number } {
  const r = mulberry32(808);
  s.push(at);
  const n = 16;
  for (let row = 0; row < 2; row++) for (let i = 0; i < n; i++) {
    const a = ((i + row * 0.5) / n) * Math.PI * 2;
    s.add(G.stone(i + row * 30, 0.36, 0.17, 0.22, 1, 0.12), { pos: [Math.cos(a) * radius, 0.08 + row * 0.15, Math.sin(a) * radius], rot: [0, -a + Math.PI / 2, 0], flat: true, color: rpick(r, [PAL.stoneLight, PAL.stone, PAL.stoneWarm, PAL.stoneBlue]), rough: 0.85, vary: 0.1 });
  }
  s.add(G.torus(radius, 0.07, 6, 32).rotateX(Math.PI / 2), { pos: [0, 0.33, 0], scale: [1, 0.6, 1], color: PAL.stoneLight, rough: 0.8, flat: true });
  s.add(G.cyl(radius - 0.08, radius - 0.08, 0.06, 24), { pos: [0, 0.03, 0], color: PAL.stoneDark, rough: 0.9 });
  // pedestal, bowl and lantern finial
  s.add(G.lathe([[0.2, 0], [0.16, 0.08], [0.09, 0.16], [0.08, 0.52], [0.12, 0.6], [0.34, 0.68], [0.4, 0.74], [0.36, 0.76], [0.1, 0.7], [0.07, 0.74], [0.06, 1.02], [0.1, 1.06], [0.18, 1.1], [0.2, 1.13], [0.16, 1.14], [0.05, 1.1]], 18), { color: PAL.stoneLight, top: PAL.plaster, rough: 0.8, ao: 0.2 });
  lanternBody(s, [0, 1.25, 0], 1.3, 1.6);
  for (let i = 0; i < 4; i++) { const a = (i * Math.PI) / 2 + Math.PI / 4; s.add(G.sphere(0.035, 8, 6), { pos: [Math.cos(a) * 0.36, 0.72, Math.sin(a) * 0.36], color: PAL.verdigris, metal: 0.8, rough: 0.5 }); }
  s.pop();
  return { basinY: at[1] + 0.26, bowlY: at[1] + 0.745, topY: at[1] + 1.125 };
}

/** arched stone bridge spanning `span` along z (the river runs along x). Deck top follows `deckY(t)`. */
export function stoneBridge(s: Sculpt, at: V3, width: number, span: number, rise = 0.16): (t: number) => number {
  const r = mulberry32(515);
  const deckY = (t: number) => 0.06 + rise * Math.sin(Math.min(1, Math.max(0, t)) * Math.PI);
  s.push(at);
  const segs = 9;
  for (let i = 0; i < segs; i++) {
    const t0 = i / segs, t1 = (i + 1) / segs, tm = (t0 + t1) / 2;
    const z = -span / 2 + tm * span, y = deckY(tm), slope = Math.atan2(deckY(t1) - deckY(t0), span / segs);
    // deck slabs
    for (let k = 0; k < 4; k++) s.add(G.stone(i * 5 + k, width / 4 + 0.02, 0.12, span / segs + 0.03, 1, 0.1), { pos: [-width / 2 + (k + 0.5) * (width / 4), y - 0.05, z], rot: [-slope, 0, 0], flat: true, color: rpick(r, [PAL.stone, PAL.stoneWarm, PAL.stoneLight, PAL.stoneBlue]), rough: 0.85, vary: 0.1 });
    // parapets
    for (const sx of [-1, 1]) {
      s.add(G.stone(i * 7 + sx, 0.2, 0.3, span / segs + 0.04, 1, 0.14), { pos: [sx * (width / 2 + 0.06), y + 0.1, z], rot: [-slope, 0, 0], flat: true, color: rpick(r, [PAL.stone, PAL.stoneLight, PAL.stoneMoss, PAL.stoneDark]), rough: 0.9, vary: 0.1 });
      if (i % 2 === 0) s.add(G.stone(i * 11 + sx, 0.24, 0.1, span / segs + 0.08, 1, 0.1), { pos: [sx * (width / 2 + 0.06), y + 0.28, z], rot: [-slope, 0, 0], flat: true, color: PAL.stoneLight, rough: 0.85 });
    }
  }
  // arch underside + abutments
  for (const sx of [-1, 1]) {
    const arch: [number, number][] = [];
    for (let i = 0; i <= 12; i++) { const a = (i / 12) * Math.PI; arch.push([Math.cos(a) * span * 0.33, Math.sin(a) * 0.32 - 0.36]); }
    const outline: [number, number][] = [[-span / 2, -0.55], [-span / 2, 0.02], [0, rise + 0.02], [span / 2, 0.02], [span / 2, -0.55], ...arch.map(([x, y]) => [x, y] as [number, number])];
    s.add(G.extrude(outline, 0.16).rotateY(Math.PI / 2), { pos: [sx * (width / 2 - 0.02), 0, 0], color: PAL.stoneDark, top: PAL.stone, rough: 0.9, flat: true });
  }
  for (const sz of [-1, 1]) for (const sx of [-1, 1]) {
    s.add(G.stone(sz * 3 + sx, 0.3, 0.5, 0.3, 1, 0.12), { pos: [sx * (width / 2 + 0.07), 0.18, sz * (span / 2 + 0.02)], flat: true, color: PAL.stoneLight, rough: 0.85 });
    s.add(G.sphere(0.09, 8, 6), { pos: [sx * (width / 2 + 0.07), 0.47, sz * (span / 2 + 0.02)], color: PAL.stone, flat: true });
  }
  s.pop();
  return deckY;
}

export function bench(s: Sculpt, at: V3, rotY = 0): void {
  s.push(at, [0, rotY, 0]);
  for (let i = 0; i < 3; i++) s.add(G.plank(0.7, 0.03, 0.07, i, 0.004), { pos: [0, 0.2, -0.08 + i * 0.08], color: PAL.woodLight, top: PAL.woodPale });
  for (const sx of [-1, 1]) { s.add(G.plank(0.05, 0.2, 0.22, sx + 2), { pos: [sx * 0.28, 0.1, 0], color: PAL.wood }); s.add(G.plank(0.04, 0.26, 0.04, sx), { pos: [sx * 0.28, 0.33, -0.1], rot: [-0.15, 0, 0], color: PAL.wood }); }
  for (let i = 0; i < 2; i++) s.add(G.plank(0.7, 0.07, 0.02, i + 5, 0.004), { pos: [0, 0.3 + i * 0.1, -0.115 - i * 0.015], rot: [-0.15, 0, 0], color: PAL.woodLight, top: PAL.woodPale });
  s.pop();
}

export function noticeBoard(s: Sculpt, at: V3, rotY = 0): void {
  s.push(at, [0, rotY, 0]);
  for (const sx of [-1, 1]) s.add(G.plank(0.06, 0.9, 0.06, sx + 3), { pos: [sx * 0.33, 0.45, 0], color: PAL.woodDark, top: PAL.wood });
  s.add(G.rbox(0.62, 0.42, 0.04, 0.01), { pos: [0, 0.62, 0], color: PAL.woodWarm, top: PAL.woodLight, rough: 0.9 });
  s.add(G.prism(0.86, 0.12, 0.16), { pos: [0, 0.86, 0], color: PAL.roofRust, rough: 0.85 });
  const notes: [number, number, number, string][] = [[-0.17, 0.68, 0.1, PAL.parchment], [0.05, 0.7, -0.08, PAL.clothWhite], [0.18, 0.58, 0.14, PAL.parchmentDark], [-0.08, 0.52, -0.05, PAL.parchment]];
  for (const [x, y, rz, c] of notes) {
    s.add(G.box(0.15, 0.17, 0.006), { pos: [x, y, 0.024], rot: [0, 0, rz], color: c, rough: 0.9, zen: 0.1 });
    s.add(G.sphere(0.012, 6, 5), { pos: [x, y + 0.06, 0.03], color: PAL.clothRed, rough: 0.4 });
  }
  s.pop();
}

export function woodpile(s: Sculpt, at: V3, rotY = 0, seed = 1): void {
  const r = mulberry32(seed * 131);
  s.push(at, [0, rotY, 0]);
  let k = 0;
  for (let row = 0; row < 3; row++) for (let i = 0; i < 4 - row; i++) {
    s.add(G.cyl(0.055, 0.06, 0.42, 7).rotateX(Math.PI / 2), { pos: [-0.2 + i * 0.125 + row * 0.062, 0.06 + row * 0.105, (r() - 0.5) * 0.04], rot: [0, 0, r()], color: rpick(r, [PAL.bark, PAL.barkDark, PAL.wood]), rough: 0.95 });
    s.add(G.cyl(0.045, 0.045, 0.425, 7).rotateX(Math.PI / 2), { pos: [-0.2 + i * 0.125 + row * 0.062, 0.06 + row * 0.105, 0], color: PAL.woodPale, rough: 0.9 });
    k++;
  }
  void k;
  s.pop();
}

export function hayBale(s: Sculpt, at: V3, rotY = 0): void {
  s.add(G.rbox(0.5, 0.3, 0.32, 0.05, 3), { pos: [at[0], at[1] + 0.15, at[2]], rot: [0, rotY, 0], color: PAL.grassDry, top: '#d8c070', rough: 1, vary: 0.12 });
  for (const dx of [-0.13, 0.13]) s.add(G.rbox(0.02, 0.31, 0.33, 0.005), { pos: [at[0] + Math.cos(rotY) * dx, at[1] + 0.15, at[2] - Math.sin(rotY) * dx], rot: [0, rotY, 0], color: PAL.leatherDark });
}

/** two-wheeled hand cart */
export function cart(s: Sculpt, at: V3, rotY = 0): void {
  s.push(at, [0, rotY, 0]);
  s.add(G.rbox(0.9, 0.05, 0.5, 0.01), { pos: [0, 0.3, 0], rot: [0, 0, 0.08], color: PAL.woodLight, top: PAL.woodPale });
  for (const sz of [-1, 1]) {
    s.add(G.plank(0.9, 0.16, 0.03, sz + 2), { pos: [0, 0.4, sz * 0.25], rot: [0, 0, 0.08], color: PAL.wood, top: PAL.woodLight });
    s.add(G.torus(0.2, 0.025, 6, 16), { pos: [-0.12, 0.22, sz * 0.3], color: PAL.woodDark, rough: 0.9 });
    for (let i = 0; i < 4; i++) s.add(G.box(0.38, 0.02, 0.02), { pos: [-0.12, 0.22, sz * 0.3], rot: [0, 0, (i * Math.PI) / 4], color: PAL.wood });
    s.add(G.cyl(0.035, 0.035, 0.05, 8).rotateX(Math.PI / 2), { pos: [-0.12, 0.22, sz * 0.3], color: PAL.ironDark, metal: 0.9, rough: 0.5 });
    s.add(G.plank(0.6, 0.035, 0.035, sz + 5), { pos: [0.7, 0.3, sz * 0.2], rot: [0, 0, -0.1], color: PAL.wood });
  }
  s.add(G.plank(0.03, 0.26, 0.03, 9), { pos: [0.4, 0.14, 0], color: PAL.wood });
  s.pop();
}
