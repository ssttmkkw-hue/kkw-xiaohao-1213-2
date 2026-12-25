import * as THREE from 'three';
import { G, Sculpt, jitter, taper, type V3 } from '../kit/geo';
import { PAL } from '../kit/palette';
import { fbm, mulberry32, rpick, rrange } from '../kit/noise';

/**
 * Whisperwood flora kit: ancient twisted trees, dark pines, dead snags, stumps, fallen logs, glowing mushrooms,
 * rune-carved waystones. Everything sculpts into shared Sculpts so the whole forest is a handful of draw calls.
 */

/** Whisperwood extension of the master palette: deep teal-greens, sage lichen, amber autumn accents, spirit glows. */
export const WW = {
  tealDeep: '#25464a', teal: '#2f5a58', tealMid: '#3f6f68', tealLight: '#57877a', sage: '#86a595',
  olive: '#46604a', oliveLight: '#5f7c5a', mossPale: '#8fa189', mossHang: '#5f7a6c',
  moss: '#476a5a', mossDeep: '#2f4a43', mossLight: '#628a74',
  amber: '#8f6a44', gold: '#a48a58', rust: '#75503e', russet: '#664638',
  bark: '#5c4e45', barkDark: '#443a34', barkWarm: '#6e5a4b', barkPale: '#948b7e', snag: '#67645e', snagPale: '#9c988c',
  shroomCyan: '#58e0cc', shroomBlue: '#5cc0f8', shroomAmber: '#ffae48', shroomStem: '#cfd8c4',
  rune: '#6fd8f0', stone: '#6c7478', stoneDark: '#474e54', stoneLight: '#939a9a', stoneWarm: '#7c7b74',
} as const;

/** canopy tier ramps (dark → light): teal, mossy olive, blue-deep */
export const LEAF_RAMPS: readonly (readonly string[])[] = [
  [WW.tealDeep, WW.teal, WW.tealMid, WW.tealLight],
  ['#2b473d', '#365a49', '#466e56', '#5a8366'],
  ['#23414c', '#2c5560', '#3b6b70', '#548583'],
];

export type GroundFn = (x: number, z: number) => number;
/** true when a prop may stand at (x, z) without poking into the clear centre of a walkable tile */
export type ClearFn = (x: number, z: number, r?: number) => boolean;

const _d = new THREE.Vector3();

/**
 * Soft lumpy foliage / moss blob with painterly smooth normals (computed from the direction, not the facets,
 * so low-poly clumps shade like flock instead of dark faceted tufts).
 */
export function blob(r: number, detail: number, seed: number, squash = 0.8, lump = 0.5): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, detail);
  const P = g.attributes.position as THREE.BufferAttribute, N = g.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i < P.count; i++) {
    _d.fromBufferAttribute(P, i).normalize();
    const n = fbm(_d.x * 1.6 + seed, _d.y * 1.6 + seed * 0.7, _d.z * 1.6 - seed, 3);
    const n2 = fbm(_d.x * 4.2 - seed, _d.y * 4.2, _d.z * 4.2 + seed, 2);
    let k = 1 - lump * 0.55 + n * lump + (n2 - 0.5) * lump * 0.45;
    if (_d.y < 0) k *= 1 + _d.y * 0.22;
    P.setXYZ(i, _d.x * r * k, _d.y * r * k * squash, _d.z * r * k);
    const ny = _d.y / squash + 0.4, l = Math.hypot(_d.x, ny, _d.z) || 1;
    N.setXYZ(i, _d.x / l, ny / l, _d.z / l);
  }
  return g;
}

/** a strand of hanging moss / lichen: a thin strip dropping from its origin, lit as if facing up */
export function strand(len: number, width: number, sway = 0.06, seed = 1): THREE.BufferGeometry {
  const segs = 3, pos: number[] = [], nrm: number[] = [], idx: number[] = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs, w = width * 0.5 * (1 - t * 0.85), y = -len * t, z = Math.sin(t * 2.6 + seed) * sway * t;
    pos.push(-w, y, z, w, y, z); nrm.push(0, 0.9, 0.4, 0, 0.9, 0.4);
  }
  for (let i = 0; i < segs; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setIndex(idx);
  return g;
}

/** ground-hugging root from a trunk; stops short of walkable tile centres */
function roots(solid: Sculpt, at: V3, tr: number, n: number, reach: number, r: () => number, ground: GroundFn, clear: ClearFn, color: string): void {
  const [ax, ay, az] = at;
  const a0 = r() * 6.283;
  for (let i = 0; i < n; i++) {
    const a = a0 + (i / n) * Math.PI * 2 + rrange(r, -0.3, 0.3);
    let L = reach * rrange(r, 0.6, 1.05);
    const ca = Math.cos(a), sa = Math.sin(a);
    for (let k = 0; k < 4 && !(clear(ax + ca * L, az + sa * L, 0.4) && clear(ax + ca * L * 0.6, az + sa * L * 0.6, 0.4)); k++) L *= 0.62;
    L = Math.max(L, tr * 2.2);
    const wig = rrange(r, -0.25, 0.25), px = -sa * wig * L, pz = ca * wig * L;
    const p = (d: number, lift: number, side: number): V3 => { const x = ax + ca * d + px * side, z = az + sa * d + pz * side; return [x, ground(x, z) + lift, z]; };
    const pts: V3[] = [[ax + ca * tr * 0.4, ay + tr * 1.9, az + sa * tr * 0.4], p(tr * 1.5, tr * 0.6, 0), p(L * 0.6, tr * 0.16, 1), p(L, -0.035, 0.4)];
    solid.add(G.tube(pts, (t) => tr * 0.46 * (1 - t * 0.78), 6, 4), { color, top: WW.barkPale, rough: 0.95, vary: 0.1, ao: 0.2 });
  }
}

export interface WTreeOpts {
  height: number; seed: number;
  /** canopy width multiplier */
  spread?: number;
  /** tier colours, dark → light (4 entries) */
  leaf?: readonly string[];
  /** one clump painted in autumn colours [base, top] */
  accent?: readonly [string, string] | null;
  /** number of hanging moss strands */
  moss?: number;
  lean?: number;
  /** spiralling buttress strands for the oldest trunks */
  twist?: boolean;
  trunk?: string;
  ground: GroundFn; clear: ClearFn;
}

/** Ancient Whisperwood tree: thick S-curved trunk with root flare, boughs, layered soft canopy, hanging moss. */
export function whisperTree(solid: Sculpt, foliage: Sculpt, hang: Sculpt, at: V3, o: WTreeOpts): void {
  const r = mulberry32(o.seed * 1013 + 71);
  const H = o.height, spread = (o.spread ?? 1) * (0.42 + H * 0.2);
  const th = H * 0.5;
  const la = r() * 6.283, lean = o.lean ?? rrange(r, 0.1, 0.3) * (H / 3);
  const lx = Math.cos(la) * lean, lz = Math.sin(la) * lean;
  const kx = -Math.sin(la) * lean * 0.7, kz = Math.cos(la) * lean * 0.7;
  const tr = 0.06 + H * 0.04;
  const [ax, ay, az] = at;
  const bark = o.trunk ?? WW.bark;
  const pts: V3[] = [[ax, ay - 0.08, az], [ax + lx * 0.1 + kx * 0.55, ay + th * 0.32, az + lz * 0.1 + kz * 0.55], [ax + lx * 0.55 - kx * 0.45, ay + th * 0.7, az + lz * 0.55 - kz * 0.45], [ax + lx, ay + th, az + lz]];
  const radius = (t: number) => tr * (1.5 - t * 0.85) * (1 + Math.max(0, 0.22 - t) * 2.6);
  solid.add(G.tube(pts, radius, 9, 5), { color: bark, top: WW.barkPale, rough: 0.95, vary: 0.14, ao: 0.35 });
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), false, 'centripetal', 0.5);
  if (o.twist ?? H > 2.9) {
    // spiralling buttress strands: the "twisted" look of very old trunks
    for (let s = 0; s < 3; s++) {
      const a0 = r() * 6.283 + s * 2.1, sp: V3[] = [];
      for (let i = 0; i <= 5; i++) {
        const t = 0.02 + (i / 5) * 0.72;
        const c = curve.getPointAt(t), a = a0 + t * 3.6, rr = radius(t) * 0.86;
        sp.push([c.x + Math.cos(a) * rr, c.y, c.z + Math.sin(a) * rr]);
      }
      solid.add(G.tube(sp, (t) => tr * 0.36 * (1.1 - t * 0.8), 5, 3), { color: bark, top: WW.barkPale, rough: 0.95, vary: 0.1 });
    }
  }
  roots(solid, at, tr, H > 2.8 ? 7 : 5, 0.3 + H * 0.16, r, o.ground, o.clear, bark);

  // ── canopy tiers ──
  const leaf = o.leaf ?? [WW.tealDeep, WW.teal, WW.tealMid, WW.tealLight];
  const tx = ax + lx, ty = ay + th, tz = az + lz;
  const fork = curve.getPointAt(0.8);
  const nLow = H > 2.6 ? 4 : H > 1.7 ? 3 : 2, nMid = H > 3 ? 3 : H > 2.2 ? 2 : H > 1.5 ? 1 : 0;
  const clumps: { x: number; y: number; z: number; cr: number; tier: number }[] = [];
  const a0 = r() * 6.283;
  for (let i = 0; i < nLow; i++) {
    const a = a0 + (i / nLow) * Math.PI * 2 + rrange(r, -0.3, 0.3), ring = spread * rrange(r, 0.56, 0.76);
    clumps.push({ x: tx + Math.cos(a) * ring, y: ty + H * rrange(r, 0.04, 0.12), z: tz + Math.sin(a) * ring, cr: spread * rrange(r, 0.58, 0.7), tier: 0 });
  }
  for (let i = 0; i < nMid; i++) {
    const a = a0 + 0.9 + (i / nMid) * Math.PI * 2 + rrange(r, -0.3, 0.3), ring = spread * rrange(r, 0.26, 0.42);
    clumps.push({ x: tx + Math.cos(a) * ring, y: ty + H * rrange(r, 0.19, 0.25), z: tz + Math.sin(a) * ring, cr: spread * rrange(r, 0.54, 0.64), tier: 1 });
  }
  clumps.push({ x: tx, y: ty + H * (nMid ? 0.33 : 0.24), z: tz, cr: spread * 0.64, tier: 2 });
  const accentAt = o.accent ? Math.floor(r() * (clumps.length - 1)) : -1;
  clumps.forEach((c, i) => {
    if (c.tier < 2) solid.add(G.tube([[fork.x, fork.y, fork.z], [(fork.x + c.x) / 2, (fork.y + c.y) / 2 + 0.05, (fork.z + c.z) / 2], [c.x, c.y - c.cr * 0.2, c.z]], (t) => tr * 0.5 * (1 - t * 0.6), 5, 3), { color: bark, top: WW.barkPale, rough: 0.95 });
    const col = i === accentAt ? o.accent![0] : leaf[c.tier], top = i === accentAt ? o.accent![1] : leaf[c.tier + 1];
    const sd = r() * 90;
    foliage.add(blob(c.cr, 2, sd, 0.6, 0.36), { pos: [c.x, c.y, c.z], color: col, top, rough: 0.92, zen: 0.5, ao: 0.4, vary: 0.04 });
    const subs = H > 2.2 ? 3 : 2;
    for (let k = 0; k < subs; k++) {
      const u = r() * 6.283, d = c.cr * rrange(r, 0.5, 0.66);
      foliage.add(blob(c.cr * rrange(r, 0.5, 0.62), 2, sd + k * 7, 0.62, 0.36), { pos: [c.x + Math.cos(u) * d, c.y + c.cr * rrange(r, -0.08, 0.2), c.z + Math.sin(u) * d], color: col, top, rough: 0.92, zen: 0.5, ao: 0.3, vary: 0.04 });
    }
  });
  // ── hanging moss under the lower tier ──
  const nStr = o.moss ?? (H > 2.8 ? 12 : H > 2 ? 5 : 2);
  for (let i = 0; i < nStr; i++) {
    const c = clumps[Math.floor(r() * nLow)], u = r() * 6.283, d = c.cr * rrange(r, 0.35, 0.8);
    hang.add(strand(rrange(r, 0.2, 0.55) * Math.min(1.2, H / 3), 0.05, 0.05, i), { pos: [c.x + Math.cos(u) * d, c.y - c.cr * 0.3, c.z + Math.sin(u) * d], rot: [0, r() * 6.283, 0], color: WW.mossPale, top: WW.mossHang, rough: 0.95, zen: 0.3, vary: 0.08 });
  }
}

/** Tall dark conifer with drooping scalloped skirts. */
export function whisperPine(solid: Sculpt, foliage: Sculpt, at: V3, o: { height: number; seed: number; ground: GroundFn; clear: ClearFn }): void {
  const r = mulberry32(o.seed * 733 + 3);
  const H = o.height, [ax, ay, az] = at;
  const bx = rrange(r, -0.06, 0.06), bz = rrange(r, -0.06, 0.06);
  const tr = 0.05 + H * 0.024;
  solid.add(G.tube([[ax, ay - 0.06, az], [ax + bx, ay + H * 0.5, az + bz], [ax, ay + H * 0.96, az]], (t) => tr * (1.3 - t) * (1 + Math.max(0, 0.15 - t) * 3), 7, 5), { color: WW.barkDark, top: WW.bark, rough: 0.95, ao: 0.3, vary: 0.1 });
  roots(solid, at, tr * 0.9, 4, 0.28 + H * 0.05, r, o.ground, o.clear, WW.barkDark);
  const tiers = Math.round(4 + H * 1.1);
  const R = 0.22 + H * 0.15;
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1), y = H * (0.27 + t * 0.66), rad = R * (1 - t * 0.8), hgt = H * 0.25 * (1 - t * 0.3);
    const sd = r() * 50;
    const g = G.cone(rad, hgt, 12);
    const P = g.attributes.position as THREE.BufferAttribute;
    for (let v = 0; v < P.count; v++) {
      _d.fromBufferAttribute(P, v);
      const ang = Math.atan2(_d.z, _d.x);
      if (_d.y < 0) {
        const k = 1 + (fbm(Math.cos(ang) * 2 + sd, Math.sin(ang) * 2, sd, 2) - 0.5) * 0.5 + Math.sin(ang * 6 + sd) * 0.1;
        _d.x *= k; _d.z *= k; _d.y -= (0.5 + 0.5 * Math.sin(ang * 6 + sd + 1.5)) * rad * 0.22;
      }
      P.setXYZ(v, _d.x, _d.y, _d.z);
    }
    g.computeVertexNormals();
    foliage.add(g, { pos: [ax + bx * (1 - Math.abs(t - 0.5) * 2), ay + y, az + bz * (1 - Math.abs(t - 0.5) * 2)], rot: [0, r() * 3, 0], color: i % 2 ? WW.tealDeep : PAL.pine, top: i % 2 ? WW.teal : WW.tealMid, rough: 0.92, zen: 0.55, ao: 0.5, vary: 0.05 });
  }
  // dead branch stubs on the bare lower trunk
  for (let i = 0; i < 3; i++) { const a = r() * 6.283, y = H * rrange(r, 0.1, 0.24); solid.add(G.cone(0.02, 0.2, 5), { pos: [ax + Math.cos(a) * (tr + 0.07), ay + y, az + Math.sin(a) * (tr + 0.07)], rot: [0, -a, -Math.PI / 2 + 0.3], color: WW.barkDark, rough: 0.95 }); }
}

/** Dead, twisted snag: bare forked limbs, pale weathered wood, shelf fungus, a wisp of moss. */
export function snag(solid: Sculpt, hang: Sculpt, at: V3, o: { height: number; seed: number; ground: GroundFn; clear: ClearFn; fungus?: string }): void {
  const r = mulberry32(o.seed * 419 + 13);
  const H = o.height, [ax, ay, az] = at;
  const tr = 0.1 + H * 0.02;
  const z1 = rrange(r, -0.14, 0.14), x1 = rrange(r, -0.14, 0.14);
  const pts: V3[] = [[ax, ay - 0.06, az], [ax + x1, ay + H * 0.33, az + z1], [ax - x1 * 0.8, ay + H * 0.66, az - z1 * 0.6], [ax + x1 * 0.5, ay + H, az + z1 * 0.4]];
  solid.add(G.tube(pts, (t) => tr * (1.4 - t * 1.05) * (1 + Math.max(0, 0.2 - t) * 2.4), 8, 5), { color: WW.snag, top: WW.snagPale, rough: 0.95, vary: 0.14, ao: 0.4 });
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), false, 'centripetal', 0.5);
  solid.add(G.cone(tr * 0.32, 0.16, 5), { pos: [pts[3][0], pts[3][1] + 0.05, pts[3][2]], rot: [0.2, 0, 0.3], color: WW.snagPale, flat: true, rough: 0.95 });
  roots(solid, at, tr, 5, 0.42, r, o.ground, o.clear, WW.snag);
  const a0 = r() * 6.283;
  for (let i = 0; i < 4; i++) {
    const t = 0.42 + i * 0.15, c = curve.getPointAt(Math.min(0.97, t)), a = a0 + i * 2.2 + rrange(r, -0.3, 0.3), L = H * rrange(r, 0.2, 0.34) * (1.2 - t * 0.5);
    const ex = c.x + Math.cos(a) * L, ey = c.y + L * rrange(r, 0.5, 0.9), ez = c.z + Math.sin(a) * L;
    const mx = c.x + Math.cos(a) * L * 0.6, my = c.y + L * 0.18, mz = c.z + Math.sin(a) * L * 0.6;
    solid.add(G.tube([[c.x, c.y, c.z], [mx, my, mz], [ex, ey, ez]], (tt) => tr * 0.4 * (1.05 - tt * 0.85), 5, 4), { color: WW.snag, top: WW.snagPale, rough: 0.95, vary: 0.1 });
    // a twig forking off
    solid.add(G.tube([[mx, my, mz], [mx + Math.cos(a + 1.1) * L * 0.3, my + L * 0.3, mz + Math.sin(a + 1.1) * L * 0.3]], (tt) => tr * 0.18 * (1.05 - tt * 0.8), 4, 3), { color: WW.snagPale, rough: 0.95 });
    if (i % 2 === 0) hang.add(strand(rrange(r, 0.18, 0.34), 0.045, 0.04, i), { pos: [mx, my - 0.02, mz], rot: [0, r() * 6, 0], color: WW.mossPale, top: WW.mossHang, rough: 0.95, zen: 0.3 });
  }
  // shelf fungus climbing the trunk
  for (let i = 0; i < 4; i++) {
    const t = 0.12 + i * 0.09, c = curve.getPointAt(t), a = a0 + 1 + i * 0.5, rad = tr * (1.4 - t);
    solid.add(G.cyl(0.07, 0.05, 0.022, 8), { pos: [c.x + Math.cos(a) * rad, c.y, c.z + Math.sin(a) * rad], scale: [1, 1, 0.8], rot: [0, -a, 0], color: o.fungus ?? WW.shroomAmber, top: '#ffe0a0', glow: o.fungus ? 0.7 : 0.4, rough: 0.6, vary: 0 });
  }
}

/** Mossy stump with a root flare and a pale cut (or splintered) top. */
export function stump(solid: Sculpt, foliage: Sculpt, at: V3, o: { r?: number; h?: number; seed: number; ground: GroundFn; clear: ClearFn; cut?: boolean }): void {
  const r = mulberry32(o.seed * 211 + 5);
  const R = o.r ?? 0.24, h = o.h ?? 0.3, [ax, ay, az] = at;
  solid.add(jitter(G.lathe([[R * 1.45, -0.06], [R * 1.12, h * 0.3], [R, h * 0.65], [R * 0.94, h]], 10), 0.02, o.seed, 4), { pos: at, color: WW.bark, top: WW.barkWarm, rough: 0.95, ao: 0.35, vary: 0.12 });
  solid.add(G.cyl(R * 0.93, R * 0.93, 0.02, 10), { pos: [ax, ay + h, az], color: PAL.woodLight, top: PAL.woodPale, rough: 0.9, vary: 0.08 });
  solid.add(G.torus(R * 0.55, 0.008, 4, 14).rotateX(Math.PI / 2), { pos: [ax + 0.01, ay + h + 0.012, az], color: PAL.woodWarm, rough: 0.9 });
  solid.add(G.torus(R * 0.25, 0.007, 4, 10).rotateX(Math.PI / 2), { pos: [ax + 0.02, ay + h + 0.012, az + 0.01], color: PAL.woodWarm, rough: 0.9 });
  if (!o.cut) for (let i = 0; i < 3; i++) { const a = 2.4 + i * 0.5; solid.add(G.cone(R * 0.22, R * rrange(r, 0.5, 0.9), 4), { pos: [ax + Math.cos(a) * R * 0.7, ay + h + R * 0.25, az + Math.sin(a) * R * 0.7], rot: [0, r() * 3, rrange(r, -0.15, 0.15)], color: WW.barkWarm, top: PAL.woodPale, flat: true, rough: 0.95 }); }
  roots(solid, at, R * 0.8, 5, R * 2.4, r, o.ground, o.clear, WW.bark);
  const ma = r() * 6.283;
  foliage.add(blob(R * 0.75, 1, o.seed, 0.4, 0.4), { pos: [ax + Math.cos(ma) * R * 0.55, ay + h * 0.9, az + Math.sin(ma) * R * 0.55], color: WW.mossDeep, top: WW.moss, rough: 1, zen: 0.5, vary: 0.05 });
  foliage.add(blob(R * 0.6, 1, o.seed + 3, 0.4, 0.4), { pos: [ax + Math.cos(ma + 2.6) * R * 1.1, ay + 0.04, az + Math.sin(ma + 2.6) * R * 1.1], color: WW.mossDeep, top: WW.moss, rough: 1, zen: 0.5, vary: 0.05 });
}

/** Fallen, moss-backed log lying along `rotY`. */
export function fallenLog(solid: Sculpt, foliage: Sculpt, at: V3, rotY: number, len: number, rad: number, seed: number): void {
  const r = mulberry32(seed * 157 + 9);
  solid.push(at, [0, rotY, 0]);
  foliage.push(at, [0, rotY, 0]);
  const y = rad * 0.82, bend = rrange(r, -0.08, 0.08);
  solid.add(G.tube([[-len / 2, y, 0], [0, y + 0.01, bend], [len / 2, y - 0.015, 0]], (t) => rad * (1.08 - t * 0.22), 9, 5, false), { color: WW.bark, top: WW.barkWarm, rough: 0.95, vary: 0.14, ao: 0.3 });
  for (const sx of [-1, 1]) {
    const rr = rad * (sx < 0 ? 1.08 : 0.86);
    solid.add(G.cyl(rr * 0.98, rr * 0.98, 0.012, 9).rotateZ(Math.PI / 2), { pos: [sx * (len / 2 - 0.004), y - (sx > 0 ? 0.015 : 0), 0], color: PAL.woodLight, top: PAL.woodPale, rough: 0.9, vary: 0.06 });
    solid.add(G.cyl(rr * 0.4, rr * 0.4, 0.016, 8).rotateZ(Math.PI / 2), { pos: [sx * (len / 2 - 0.003), y - (sx > 0 ? 0.015 : 0), 0], color: WW.barkDark, rough: 1, vary: 0 });
  }
  // snapped branch stubs
  for (let i = 0; i < 2; i++) { const x = rrange(r, -len * 0.3, len * 0.3), a = rrange(r, -1, 1); solid.add(G.cone(rad * 0.3, rad * 1.3, 5), { pos: [x, y + rad * 0.9 * Math.cos(a), rad * 0.9 * Math.sin(a)], rot: [a, 0, rrange(r, -0.3, 0.3)], color: WW.bark, top: WW.barkPale, rough: 0.95 }); }
  // moss saddle
  for (let i = 0; i < 3; i++) { const x = -len * 0.32 + i * len * 0.3 + rrange(r, -0.06, 0.06); foliage.add(blob(rad * rrange(r, 0.9, 1.25), 1, seed + i * 5, 0.42, 0.45), { pos: [x, y + rad * 0.72, rrange(r, -0.03, 0.03)], color: WW.mossDeep, top: WW.moss, rough: 1, zen: 0.5, vary: 0.05 }); }
  solid.pop(); foliage.pop();
}

/** Cluster of small luminous mushrooms (caps are emissive; keep them tiny so the bloom stays a pin-prick halo). */
export function shrooms(solid: Sculpt, at: V3, seed: number, color: string = WW.shroomCyan, n = 5, scale = 1, glow = 1.5, ground?: GroundFn): void {
  const r = mulberry32(seed * 89 + 17);
  for (let i = 0; i < n; i++) {
    const a = r() * 6.283, d = i === 0 ? 0 : rrange(r, 0.04, 0.13) * scale;
    const x = at[0] + Math.cos(a) * d, z = at[2] + Math.sin(a) * d, y = ground ? ground(x, z) : at[1];
    const h = rrange(r, 0.04, 0.1) * scale * (i === 0 ? 1.3 : 1), cr = rrange(r, 0.022, 0.04) * scale * (i === 0 ? 1.3 : 1);
    const lean = rrange(r, -0.25, 0.25);
    solid.add(G.cyl(cr * 0.22, cr * 0.3, h, 5), { pos: [x, y + h / 2 - 0.005, z], rot: [lean, 0, lean * 0.6], color: WW.shroomStem, rough: 0.7, zen: 0.2, vary: 0.04 });
    solid.add(G.sphere(cr, 8, 5), { pos: [x + lean * h * 0.3, y + h, z - lean * h * 0.5], scale: [1, 0.62, 1], rot: [lean, 0, lean * 0.6], color, glow, rough: 0.5, vary: 0 });
  }
}

/** Plain (unlit) toadstools for colour interest. */
export function toadstools(solid: Sculpt, at: V3, seed: number, n = 3, ground?: GroundFn): void {
  const r = mulberry32(seed * 53 + 29);
  for (let i = 0; i < n; i++) {
    const a = r() * 6.283, d = i === 0 ? 0 : rrange(r, 0.05, 0.12);
    const x = at[0] + Math.cos(a) * d, z = at[2] + Math.sin(a) * d, y = ground ? ground(x, z) : at[1];
    const h = rrange(r, 0.05, 0.1), cr = rrange(r, 0.03, 0.05);
    solid.add(G.cyl(cr * 0.25, cr * 0.34, h, 6), { pos: [x, y + h / 2 - 0.005, z], color: '#d9d2bc', rough: 0.8, zen: 0.3 });
    solid.add(G.sphere(cr, 8, 5), { pos: [x, y + h, z], scale: [1, 0.6, 1], color: rpick(r, [WW.russet, WW.rust, '#8a6a48']), top: '#c9844a', rough: 0.6, zen: 0.5, vary: 0.05 });
  }
}

/** Old-road waystone: a leaning, chipped monolith with a faintly glowing Warden glyph on its south face. */
export function waystone(solid: Sculpt, foliage: Sculpt, at: V3, o: { h?: number; w?: number; seed: number; rotY?: number; lean?: number; glyph?: number; glow?: number }): void {
  const r = mulberry32(o.seed * 67 + 3);
  const h = o.h ?? 1.0, w = o.w ?? 0.36, d = w * 0.62;
  const lean = o.lean ?? rrange(r, -0.1, 0.1);
  solid.push([at[0], at[1] - 0.05, at[2]], [rrange(r, -0.06, 0.02), o.rotY ?? 0, lean]);
  const tap = 0.28;
  solid.add(jitter(taper(G.rbox(w, h, d, 0.05, 3), (t) => 1 - t * tap), 0.022, o.seed, 2.4), { pos: [0, h / 2, 0], flat: true, color: WW.stoneDark, top: WW.stoneLight, rough: 0.92, zen: 0.5, ao: 0.3, vary: 0.1 });
  // glyph (flame within a ring, the Lantern sigil) + tally marks, carved on the +z face
  const glow = o.glow ?? 0.45, gy = h * 0.62, zf = (d / 2) * (1 - tap * 0.62) + 0.004;
  const col = WW.rune;
  solid.push([0, gy, zf], [-Math.atan2((d / 2) * tap, h), 0, 0]);
  const kind = o.glyph ?? 0;
  if (kind === 0) {
    solid.add(G.torus(0.062, 0.009, 4, 14), { color: col, glow, rough: 0.5, vary: 0 });
    solid.add(G.extrude([[0, 0.045], [0.022, 0], [0, -0.035], [-0.022, 0]], 0.012), { color: col, glow, rough: 0.5, vary: 0 });
  } else if (kind === 1) {
    solid.add(G.box(0.012, 0.16, 0.012), { color: col, glow, vary: 0 });
    solid.add(G.box(0.012, 0.09, 0.012), { pos: [0.03, 0.03, 0], rot: [0, 0, -0.75], color: col, glow, vary: 0 });
    solid.add(G.box(0.012, 0.09, 0.012), { pos: [-0.03, -0.02, 0], rot: [0, 0, -0.75], color: col, glow, vary: 0 });
  } else {
    solid.add(G.torus(0.05, 0.008, 4, 10, Math.PI * 1.3), { rot: [0, 0, 0.6], color: col, glow, vary: 0 });
    solid.add(G.box(0.012, 0.12, 0.012), { pos: [0, -0.02, 0], color: col, glow, vary: 0 });
  }
  for (let i = 0; i < 3; i++) solid.add(G.box(0.01, 0.035, 0.01), { pos: [-0.035 + i * 0.035, -0.14, 0.004], color: col, glow: glow * 0.7, vary: 0 });
  solid.pop();
  solid.pop();
  // moss skirt and lichen cap
  for (let i = 0; i < 3; i++) { const a = r() * 6.283; foliage.add(blob(w * rrange(r, 0.4, 0.55), 1, o.seed + i, 0.4, 0.4), { pos: [at[0] + Math.cos(a) * w * 0.45, at[1] + 0.03, at[2] + Math.sin(a) * d * 0.7], color: WW.mossDeep, top: WW.moss, rough: 1, zen: 0.5, vary: 0.05 }); }
  foliage.add(blob(w * 0.34, 1, o.seed + 9, 0.35, 0.4), { pos: [at[0] - lean * h, at[1] + h - 0.07, at[2]], color: WW.mossDeep, top: WW.moss, rough: 1, zen: 0.5, vary: 0.05 });
}

/** A mossy boulder group (blocked 'rock' tiles and dressing). */
export function boulder(solid: Sculpt, foliage: Sculpt, at: V3, size: number, seed: number, mossy = true): void {
  const r = mulberry32(seed * 577 + 9);
  const n = 2 + Math.floor(r() * 2);
  for (let i = 0; i < n; i++) {
    const a = r() * 6.283, d = i === 0 ? 0 : size * rrange(r, 0.5, 0.75), sz = size * (i === 0 ? 1 : rrange(r, 0.4, 0.62));
    const w = sz * rrange(r, 0.95, 1.3), h = sz * rrange(r, 0.75, 1.1), dd = sz * rrange(r, 0.9, 1.2);
    const x = at[0] + Math.cos(a) * d, z = at[2] + Math.sin(a) * d;
    solid.add(G.stone(seed * 3 + i, w, h, dd, 2, 0.28), { pos: [x, at[1] + h * 0.3, z], rot: [0, r() * 6, 0], flat: true, color: rpick(r, [WW.stone, WW.stoneDark, PAL.stoneBlue]), top: WW.stoneLight, rough: 0.92, vary: 0.08, zen: 0.5, ao: 0.35 });
    if (mossy) foliage.add(blob(sz * 0.42, 1, seed + i * 3, 0.38, 0.45), { pos: [x + rrange(r, -0.1, 0.1) * sz, at[1] + h * 0.74, z + rrange(r, -0.1, 0.1) * sz], color: WW.mossDeep, top: WW.moss, rough: 1, zen: 0.5, vary: 0.05 });
  }
}
