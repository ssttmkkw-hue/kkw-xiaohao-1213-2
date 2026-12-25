import * as THREE from 'three';
import { G, Sculpt, type V3 } from '../kit/geo';
import { PAL } from '../kit/palette';
import { mulberry32, type Rng } from '../kit/noise';
import { loopParticles } from '../kit/ambient';
import { lanternBody } from './buildings';
import { FLAG, METAL, chain, chamferBox, lanternSigil, ringGeo, rr, type Dresser } from './cryptKit';
import { paintedUnique } from '../kit/materials';

/**
 * Set dressing for the Forgotten Lantern Crypt: pillars, vault ribs, banners of the Vigil, candles, bones,
 * urns, cobwebs, chains, murals, floor sigils and the room lights. Everything is attached to a room so it
 * assembles with it, and nothing stands inside the clear circle (r ≈ 0.35) at the centre of a walkable tile.
 */
const IRON = METAL.iron, BRASS = METAL.brass, GOLD = METAL.gold;
const BONE = { color: '#d6ccb4', rough: 0.7, vary: 0.05, zen: 0.4 } as const;
const WAX = { color: '#e6dcc2', top: '#f4ecd6', rough: 0.55, vary: 0.04 } as const;
const FLOOR = 0.06;

// ───────────────────────── prop sculptors ─────────────────────────
function skull(s: Sculpt, at: V3, rotY = 0, k = 1): void {
  s.push(at, [0, rotY, 0], k);
  s.add(G.sphere(0.06, 9, 7), { pos: [0, 0.07, -0.005], scale: [1, 0.95, 1.12], ...BONE });
  s.add(G.rbox(0.07, 0.04, 0.05, 0.012), { pos: [0, 0.025, 0.03], ...BONE, color: '#c9bfa6' });
  for (const sx of [-1, 1]) s.add(G.sphere(0.017, 6, 5), { pos: [sx * 0.024, 0.07, 0.052], color: '#1a1614', rough: 0.9, vary: 0 });
  s.add(G.cone(0.008, 0.02, 4), { pos: [0, 0.048, 0.062], rot: [Math.PI, 0, 0], color: '#1a1614', vary: 0 });
  s.pop();
}
function longBone(s: Sculpt, at: V3, rotY: number, len = 0.2, tilt = 0): void {
  s.push(at, [0, rotY, tilt]);
  s.add(G.cyl(0.011, 0.011, len, 5).rotateZ(Math.PI / 2), { pos: [0, 0.014, 0], ...BONE });
  for (const sx of [-1, 1]) s.add(G.sphere(0.02, 6, 5), { pos: [sx * len / 2, 0.016, 0], scale: [0.8, 1, 1.2], ...BONE });
  s.pop();
}
function bonePile(s: Sculpt, at: V3, seed: number, withSkull = true): void {
  const r = mulberry32(seed * 131 + 7);
  for (let i = 0; i < 4; i++) longBone(s, [at[0] + rr(r, -0.1, 0.1), at[1] + i * 0.004, at[2] + rr(r, -0.08, 0.08)], r() * 6.3, rr(r, 0.14, 0.24), rr(r, -0.1, 0.1));
  for (let i = 0; i < 3; i++) s.add(G.torus(0.06, 0.008, 4, 8, Math.PI * 0.9), { pos: [at[0] + 0.06 + i * 0.035, at[1] + 0.01, at[2] - 0.08], rot: [0.2, 0.5, 0], ...BONE });
  if (withSkull) skull(s, [at[0] - 0.05, at[1], at[2] + 0.06], rr(r, -0.9, 0.9));
}
function urn(s: Sculpt, at: V3, k = 1, color = '#7d5a44', band: string = PAL.brass, broken = false): void {
  s.push(at, [0, 0, 0], k);
  const prof: [number, number][] = broken ? [[0.05, 0], [0.09, 0.04], [0.115, 0.13], [0.105, 0.19]] : [[0.05, 0], [0.09, 0.04], [0.115, 0.13], [0.09, 0.23], [0.05, 0.27], [0.065, 0.31], [0.055, 0.315]];
  s.add(G.lathe(prof, 10), { color, top: '#9a7560', rough: 0.72, vary: 0.06, zen: 0.45 });
  s.add(G.torus(0.108, 0.009, 4, 12).rotateX(Math.PI / 2), { pos: [0, 0.15, 0], color: band, metal: 0.75, rough: 0.46 });
  if (!broken) s.add(G.cyl(0.045, 0.06, 0.02, 8), { pos: [0, 0.325, 0], color: band, metal: 0.75, rough: 0.46 });
  else for (let i = 0; i < 4; i++) s.add(G.extrude([[0, 0], [0.07, 0.01], [0.03, 0.07]], 0.012), { pos: [0.14 + i * 0.03, 0.01, 0.06 - i * 0.07], rot: [-1.4, i * 1.3, 0], color, rough: 0.72 });
  s.pop();
}
function rubble(s: Sculpt, at: V3, seed: number, n = 5, spread = 0.16): void {
  const r = mulberry32(seed * 977 + 3);
  for (let i = 0; i < n; i++) {
    const sz = rr(r, 0.07, 0.17) * (i === 0 ? 1.4 : 1);
    const pos: V3 = [at[0] + rr(r, -spread, spread), at[1] + sz * 0.3, at[2] + rr(r, -spread, spread)];
    if (i % 2 === 0) s.add(chamferBox(sz * 1.3, sz * 0.8, sz, 0.02, seed * 7 + i, 4), { pos, rot: [rr(r, -0.4, 0.4), r() * 6.3, rr(r, -0.4, 0.4)], color: i ? '#747a88' : '#858b98', rough: 0.88, flat: true, vary: 0.07, zen: 0.4 });
    else s.add(G.stone(seed * 3 + i, sz, sz * 0.7, sz * 0.9, 0, 0.25), { pos, rot: [0, r() * 6.3, 0], color: '#666c7a', rough: 0.9, flat: true, vary: 0.08, zen: 0.4 });
  }
}
function moss(s: Sculpt, at: V3, seed: number, k = 1): void {
  const r = mulberry32(seed * 53 + 1);
  for (let i = 0; i < 4; i++) s.add(G.ico(rr(r, 0.035, 0.07) * k, 0), { pos: [at[0] + rr(r, -0.09, 0.09) * k, at[1] + 0.008, at[2] + rr(r, -0.09, 0.09) * k], scale: [1, 0.35, 1], rot: [0, r() * 6, 0], color: i % 2 ? PAL.stoneMoss : '#56684a', rough: 0.95, flat: true, vary: 0.08 });
}
/** a quarter cobweb spanning the corner at `c` between unit directions a and b */
function cobweb(s: Sculpt, c: V3, a: V3, b: V3, size: number, seed: number): void {
  const r = mulberry32(seed * 71 + 5);
  const C = new THREE.Vector3(...c), A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
  const o = { color: '#cfd3dc', rough: 0.9, vary: 0, zen: 0.1 };
  const n = 5, ends: THREE.Vector3[] = [];
  const sagV = new THREE.Vector3(0, -1, 0);
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1), dir = A.clone().multiplyScalar(1 - t).add(B.clone().multiplyScalar(t)).normalize();
    const len = size * rr(r, 0.8, 1.1) * (i === 0 || i === n - 1 ? 1.05 : 0.9);
    const e = C.clone().add(dir.multiplyScalar(len)); ends.push(e);
    s.add(G.tube([[C.x, C.y, C.z], [e.x, e.y, e.z]], 0.0028, 3, 1, false), o);
  }
  for (const f of [0.35, 0.62, 0.9]) {
    const pts: V3[] = [];
    for (let i = 0; i < n; i++) {
      const p = C.clone().lerp(ends[i], f);
      pts.push([p.x, p.y, p.z]);
      if (i < n - 1) { const q = C.clone().lerp(ends[i + 1], f), m = p.clone().add(q).multiplyScalar(0.5).add(sagV.clone().multiplyScalar(size * 0.035)).lerp(C, 0.06); pts.push([m.x, m.y, m.z]); }
    }
    s.add(G.tube(pts, 0.0024, 3, 2, false), o);
  }
}
function candleCluster(d: Dresser, room: string, at: V3, n: number, seed: number, spread = 0.08, glowPool = 0): void {
  const r = mulberry32(seed * 311 + 17);
  const list: { x: number; z: number; h: number; w: number }[] = [];
  for (let i = 0; i < n; i++) {
    const a = r() * 6.3, dd = i === 0 ? 0 : rr(r, 0.4, 1) * spread;
    list.push({ x: at[0] + Math.cos(a) * dd, z: at[2] + Math.sin(a) * dd, h: rr(r, 0.05, 0.17) * (i === 0 ? 1.2 : 1), w: rr(r, 0.016, 0.024) });
  }
  d.prop(room, at, (s) => {
    s.add(G.sphere(spread * 1.15 + 0.03, 9, 5), { pos: [at[0], at[1], at[2]], scale: [1, 0.09, 1], ...WAX, color: '#d9cfb4' });
    for (const c of list) {
      s.add(G.cyl(c.w * 0.92, c.w, c.h, 7), { pos: [c.x, at[1] + c.h / 2, c.z], ...WAX });
      s.add(G.sphere(c.w * 0.6, 5, 4), { pos: [c.x + c.w * 0.8, at[1] + c.h * 0.6, c.z], scale: [0.7, 1.6, 0.7], ...WAX });
      s.add(G.cyl(0.002, 0.002, 0.012, 3), { pos: [c.x, at[1] + c.h + 0.006, c.z], color: '#1a1410', vary: 0 });
    }
  });
  for (const c of list) d.flame(room, [c.x, at[1] + c.h + 0.01, c.z], 1 + r() * 0.3);
  if (glowPool > 0) d.pool(room, [at[0], at[1] + 0.012, at[2]], 0.55 + n * 0.06, PAL.candle, glowPool);
}
/** iron wall sconce with a fat candle; `dir` = unit vector pointing out of the wall */
function sconce(d: Dresser, room: string, at: V3, dir: [number, number]): void {
  const [x, y, z] = at, [dx, dz] = dir;
  d.prop(room, at, (s) => {
    s.add(G.tube([[x, y - 0.1, z], [x + dx * 0.07, y - 0.09, z + dz * 0.07], [x + dx * 0.1, y - 0.01, z + dz * 0.1]], 0.012, 5, 4), { ...IRON });
    s.add(G.cyl(0.045, 0.03, 0.025, 8), { pos: [x + dx * 0.1, y, z + dz * 0.1], ...IRON });
    s.add(G.cyl(0.022, 0.024, 0.09, 7), { pos: [x + dx * 0.1, y + 0.055, z + dz * 0.1], ...WAX });
    s.add(G.box(0.06, 0.1, 0.012), { pos: [x + dx * 0.005, y - 0.06, z + dz * 0.005], rot: [0, dx ? Math.PI / 2 : 0, 0], ...IRON });
  });
  d.flame(room, [x + dx * 0.1, y + 0.105, z + dz * 0.1], 1.35);
}
/** a banner of the Lantern Vigil hanging from an iron bar. `at` = centre of the bar; hangs facing +z (or +x). */
function banner(d: Dresser, room: string, at: V3, w: number, len: number, o: { faceX?: number; field?: string; trim?: string; tatter?: number; pole?: boolean } = {}): void {
  const [x, y, z] = at, field = o.field ?? PAL.clothBlue, trim = o.trim ?? PAL.clothGold, fx = o.faceX ?? 0;
  const rotY = fx ? (fx > 0 ? Math.PI / 2 : -Math.PI / 2) : 0;
  d.prop(room, at, (s) => {
    s.push(at, [0, rotY, 0]);
    s.add(G.cyl(0.012, 0.012, w + 0.14, 6).rotateZ(Math.PI / 2), { ...IRON });
    for (const sx of [-1, 1]) s.add(G.cone(0.022, 0.05, 6), { pos: [sx * (w / 2 + 0.09), 0, 0], rot: [0, 0, -sx * Math.PI / 2], ...BRASS });
    if (o.pole !== false) for (const sx of [-1, 1]) s.add(G.tube([[sx * w * 0.3, 0, 0], [sx * w * 0.3, 0.05, -0.06], [sx * w * 0.3, -0.02, -0.13]], 0.008, 4, 3), { ...IRON });
    s.pop();
  });
  d.cloth(room, at, (s) => {
    s.push(at, [0, rotY, 0]);
    const cloth = { rough: 0.78, zen: 0.5, vary: 0.05 };
    const body = len * 0.8, tat = o.tatter ?? 0.5;
    s.add(G.plane(w, body, 1, 4).translate(0, -body / 2, 0), { pos: [0, 0, 0.012], color: field, top: '#3a5c98', ...cloth });
    // swallow-tail
    const tail = new THREE.BufferGeometry();
    tail.setAttribute('position', new THREE.Float32BufferAttribute([-w / 2, -body, 0, 0, -body, 0, -w / 2 + 0.02, -len * (1 - 0.06 * tat), 0, 0, -body, 0, w / 2, -body, 0, w / 2 - 0.03, -len * (1 - 0.14 * tat), 0], 3));
    tail.computeVertexNormals();
    s.add(tail, { pos: [0, 0, 0.012], color: field, ...cloth });
    for (const sx of [-1, 1]) s.add(G.plane(0.035, body, 1, 4).translate(0, -body / 2, 0), { pos: [sx * (w / 2 - 0.03), 0, 0.016], color: trim, ...cloth });
    s.add(G.plane(w, 0.05).translate(0, -0.03, 0), { pos: [0, 0, 0.017], color: trim, ...cloth });
    // the lantern of the Vigil, embroidered in gold
    s.push([0, -body * 0.5, 0.019], [Math.PI / 2, 0, 0]);
    lanternSigil(s, [0, 0, 0], w * 0.52, { color: PAL.goldBright, metal: 0.2, rough: 0.6, thick: 0.004 });
    s.pop();
    s.pop();
  }, fx ? FLAG.swayX : FLAG.swayZ);
}
/** a round pillar with a carved cushion capital and the stump of the vault it once carried */
function pillar(d: Dresser, room: string, tx: number, ty: number, h: number, seed: number): void {
  const x = d.wx(tx), z = d.wz(ty), y0 = d.top(tx, ty) - 0.04;
  const r = mulberry32(seed * 41 + 3);
  d.rise(room, [x, 0, z], (s) => {
    const st = { color: '#868c99', top: '#9aa0ab', rough: 0.86, flat: true, vary: 0.05, zen: 0.42 } as const;
    s.push([x, y0, z]);
    s.add(chamferBox(0.68, 0.13, 0.68, 0.03, seed, 2.5), { pos: [0, 0.065, 0], ...st, color: '#7a808d' });
    s.add(chamferBox(0.56, 0.09, 0.56, 0.025, seed + 1, 2), { pos: [0, 0.175, 0], ...st });
    s.add(G.lathe([[0.26, 0], [0.27, 0.03], [0.22, 0.07], [0.215, 0.1]], 10), { pos: [0, 0.22, 0], ...st });
    // drums of the shaft, each a hair off the last
    const drums = Math.round((h - 0.62) / 0.3), dh = (h - 0.62) / drums;
    for (let i = 0; i < drums; i++) s.add(G.cyl(0.2 - i * 0.004, 0.205 - i * 0.004, dh - 0.012, 8), { pos: [rr(r, -0.006, 0.006), 0.32 + i * dh + dh / 2, rr(r, -0.006, 0.006)], rot: [0, rr(r, -0.2, 0.2), 0], ...st });
    s.add(G.torus(0.208, 0.016, 5, 16).rotateX(Math.PI / 2), { pos: [0, 0.32 + dh, 0], color: PAL.bronze, metal: 0.72, rough: 0.5 });
    // capital: necking ring, cushion block with a lantern on every face, abacus
    const cy = h - 0.3;
    s.add(G.torus(0.2, 0.022, 5, 16).rotateX(Math.PI / 2), { pos: [0, cy, 0], ...st });
    s.add(G.lathe([[0.2, 0], [0.22, 0.03], [0.29, 0.1], [0.3, 0.13]], 8), { pos: [0, cy + 0.01, 0], rot: [0, Math.PI / 8, 0], ...st, color: '#9096a2' });
    s.add(chamferBox(0.46, 0.14, 0.46, 0.03, seed + 2, 2), { pos: [0, cy + 0.2, 0], ...st, color: '#959ba6' });
    for (let f = 0; f < 4; f++) {
      s.push([0, cy + 0.2, 0], [0, f * Math.PI / 2, 0]); s.push([0, 0, 0.232], [Math.PI / 2, 0, 0]);
      lanternSigil(s, [0, 0, 0], 0.12, { color: PAL.goldBright, thick: 0.008 });
      s.pop(); s.pop();
    }
    s.add(chamferBox(0.54, 0.06, 0.54, 0.02, seed + 3, 3), { pos: [0, cy + 0.3, 0], ...st, color: '#a1a6b0' });
    // springing stones of the lost vault
    for (let i = 0; i < 2; i++) { const a = r() * 6.3; s.add(chamferBox(0.17, 0.12, 0.14, 0.025, seed + 5 + i, 4), { pos: [Math.cos(a) * 0.12, cy + 0.38 + i * 0.02, Math.sin(a) * 0.12], rot: [rr(r, -0.2, 0.2), a, rr(r, 0.1, 0.4)], ...st }); }
    s.pop();
  });
}
/** a rib of the vanished vault springing from a wall-top pier and breaking off in mid-air */
function vaultRib(d: Dresser, room: string, base: V3, dir: [number, number], n = 5, R = 1.55, seed = 1): void {
  const [bx, by, bz] = base, [dx, dz] = dir;
  d.rise(room, [bx, 0, bz], (s) => {
    const st = { rough: 0.86, flat: true, vary: 0.05, zen: 0.42 } as const;
    s.add(chamferBox(0.36, 0.1, 0.36, 0.02, seed, 2), { pos: [bx, by + 0.05, bz], color: '#959ba6', ...st });
    for (let i = 0; i < n; i++) {
      const phi = (i + 0.5) * 0.19, len = R * 0.19 - 0.012;
      const px = bx + dx * R * (1 - Math.cos(phi)), py = by + 0.1 + R * Math.sin(phi), pz = bz + dz * R * (1 - Math.cos(phi));
      const last = i === n - 1;
      s.add(chamferBox(dx ? 0.22 : 0.24, last ? len * 0.7 : len, dx ? 0.24 : 0.22, 0.026, seed * 9 + i, last ? 6 : 3), { pos: [px, py, pz], rot: [dz * phi, 0, -dx * phi], color: i % 2 ? '#7d8390' : '#8a909d', ...st });
    }
  });
}
/** hexagonal brass floor seal with the lantern of the Vigil */
function floorSeal(d: Dresser, room: string, at: V3, R: number, glow = 0): void {
  d.inlay(room, at, (s) => {
    const o = { color: '#b08d4a', metal: 0.78, rough: 0.45, vary: 0.03, zen: 0.15, glow };
    s.add(ringGeo(R * 0.94, R, 48), { pos: at, ...o });
    s.add(ringGeo(R * 0.66, R * 0.7, 40), { pos: at, ...o });
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; s.add(G.box(R * 0.22, 0.004, 0.026), { pos: [at[0] + Math.cos(a) * R * 0.82, at[1], at[2] + Math.sin(a) * R * 0.82], rot: [0, -a, 0], ...o }); }
    lanternSigil(s, [at[0], at[1], at[2] + R * 0.03], R * 0.72, { color: '#c29a4c', thick: 0.004, glow });
  });
}

// ───────────────────────── the rooms ─────────────────────────
export function dressCrypt(d: Dresser): void {
  const { env } = d;
  let seed = 1;
  const wallTop = (tx: number, ty: number) => d.wallHeight(tx, ty) + 0.012;

  // ═════════ The Descent (entry) ═════════
  {
    const R = 'entry';
    d.light(R, '#ffdcb0', 3.6, 9, [0, 2.5, 5.4], 0.03);
    d.light(R, PAL.lantern, 2.3, 5.5, [0, 1.0, 7.1], 0.2);
    // the last step of the stair, worn hollow, at the lip of the board
    d.rise(R, [0, 0, 7.9], (s) => {
      s.add(chamferBox(1.98, 0.16, 0.15, 0.02, 3, 3), { pos: [0, 0.1, 7.915], color: '#9a9fa9', rough: 0.85, flat: true, vary: 0.05, zen: 0.42 });
      s.add(chamferBox(1.98, 0.14, 0.07, 0.02, 4, 3), { pos: [0, 0.25, 7.96], color: '#8d929d', rough: 0.85, flat: true, vary: 0.05, zen: 0.42 });
    });
    // lantern posts on the stair cheeks
    for (const sx of [-1, 1]) {
      const px = sx * 1.3, pz = 7.52, py = wallTop(sx < 0 ? 8 : 11, 15);
      d.prop(R, [px, py, pz], (s) => {
        s.add(chamferBox(0.2, 0.08, 0.2, 0.02, 2), { pos: [px, py + 0.04, pz], color: '#868c99', rough: 0.86, flat: true });
        s.add(G.cyl(0.018, 0.024, 0.66, 6), { pos: [px, py + 0.4, pz], ...IRON });
        s.add(G.tube([[px, py + 0.72, pz], [px, py + 0.82, pz], [px - sx * 0.1, py + 0.86, pz], [px - sx * 0.18, py + 0.8, pz]], 0.012, 5, 4), { ...IRON });
        s.add(G.torus(0.05, 0.01, 4, 10).rotateX(Math.PI / 2), { pos: [px, py + 0.2, pz], ...BRASS });
        lanternBody(s, [px - sx * 0.18, py + 0.68, pz], 1.25, 1.0);
      });
      d.pool(R, [sx * 1.0, FLOOR + 0.012, 7.4], 0.9, PAL.lantern, 0.3);
    }
    // old banners of the Vigil flank the bronze doors
    for (const sx of [-1, 1]) banner(d, R, [sx * 2.2, 1.22, 4.13], 0.46, 0.66, { tatter: sx < 0 ? 1 : 0.4 });
    for (const sx of [-1, 1]) d.prop(R, [sx * 2.2, 0.5, 4.0], (s) => {
      s.add(G.tube([[sx * 2.2 - 0.14, wallTop(sx < 0 ? 7 : 12, 11), 3.9], [sx * 2.2 - 0.14, 1.0, 3.95], [sx * 2.2 - 0.14, 1.24, 4.13]], 0.014, 5, 4), { ...IRON });
      s.add(G.tube([[sx * 2.2 + 0.14, wallTop(sx < 0 ? 7 : 12, 11), 3.9], [sx * 2.2 + 0.14, 1.0, 3.95], [sx * 2.2 + 0.14, 1.24, 4.13]], 0.014, 5, 4), { ...IRON });
    });
    floorSeal(d, R, [0, FLOOR + 0.003, 5.5], 0.62);
    candleCluster(d, R, [-2.88, FLOOR, 4.12], 4, seed++, 0.07, 0.3);
    candleCluster(d, R, [-3.4, wallTop(6, 13), 5.7], 3, seed++, 0.07);
    candleCluster(d, R, [3.35, wallTop(13, 12), 4.8], 4, seed++, 0.08);
    d.prop(R, [2.84, FLOOR, 6.84], (s) => { rubble(s, [2.84, FLOOR, 6.84], seed++, 5, 0.1); bonePile(s, [2.6, FLOOR, 6.9], seed++, false); });
    d.prop(R, [-2.86, FLOOR, 6.86], (s) => { urn(s, [-2.86, FLOOR, 6.86], 0.9); urn(s, [-2.62, FLOOR, 6.9], 0.6, '#5f6a7a', PAL.verdigris); });
    d.prop(R, [2.9, FLOOR, 4.1], (s) => { skull(s, [2.88, FLOOR, 4.12], -0.6); longBone(s, [2.7, FLOOR, 4.1], 0.3); moss(s, [2.9, FLOOR, 4.4], seed++); });
    d.prop(R, [3, 0.6, 4], (s) => cobweb(s, [2.98, 0.6, 4.02], [-1, -0.1, 0], [0, -0.1, 1], 0.42, seed++));
    d.prop(R, [-3, 0.6, 7], (s) => cobweb(s, [-2.98, 0.34, 6.98], [1, 0.25, 0], [0, 0.25, -1], 0.36, seed++));
    d.prop(R, [-3.5, wallTop(6, 12), 4.6], (s) => { moss(s, [-3.5, wallTop(6, 12), 4.6], seed++, 1.3); rubble(s, [-3.6, wallTop(6, 14), 6.5], seed++, 3, 0.12); });
  }

  // ═════════ Gallery of the Vigil ═════════
  {
    const R = 'gallery';
    d.light(R, '#ffdfb8', 3.8, 10, [0, 2.6, 1.6], 0.03);
    for (const [tx, ty] of [[7, 8], [12, 8], [7, 10], [12, 10]]) pillar(d, R, tx, ty, 1.24, seed++);
    floorSeal(d, R, [0, FLOOR + 0.003, 1.5], 0.86);
    // processional brass lines from the bronze doors to the Great Door
    d.inlay(R, [0, FLOOR, 2.6], (s) => { for (const sx of [-1, 1]) { s.add(G.box(0.03, 0.004, 0.62), { pos: [sx * 0.42, FLOOR + 0.003, 2.68], ...BRASS, zen: 0.15 }); s.add(G.box(0.03, 0.004, 0.62), { pos: [sx * 0.42, FLOOR + 0.003, 0.32], ...BRASS, zen: 0.15 }); } });
    // banners on the housings of the Great Door, sconces beside them
    for (const sx of [-1, 1]) {
      banner(d, R, [sx * 1.5, 1.34, 0.045], 0.5, 0.74, { tatter: sx > 0 ? 1 : 0.3, pole: false });
      sconce(d, R, [sx * 2.5, 0.52, 0.0], [0, 1]);
      d.pool(R, [sx * 2.5, FLOOR + 0.012, 0.35], 0.7, PAL.candle, 0.22);
    }
    // the murals (dim until a brazier finds them): leaning reliefs against the north wall
    const mural = (cx: number, which: 'raising' | 'threads', brazier: string) => {
      const mat = paintedUnique();
      const s = new Sculpt(900 + seed++);
      s.push([cx, FLOOR, 0.135], [-0.27, 0, 0]);
      s.add(chamferBox(1.72, 0.5, 0.04, 0.012, 3, 1), { pos: [0, 0.25, 0], color: '#8f7f62', top: '#a8977a', rough: 0.9, flat: true, vary: 0.08 });
      s.add(G.box(1.76, 0.035, 0.05), { pos: [0, 0.5, 0], color: '#6f5a34', metal: 0.7, rough: 0.5 });
      const z = 0.022, fig = (x: number, hh: number, col: string) => {
        s.add(G.extrude([[-0.05, 0], [0.05, 0], [0.025, hh * 0.72], [-0.025, hh * 0.72]], 0.012), { pos: [x, 0.05, z], color: col, rough: 0.85, vary: 0.05 });
        s.add(G.cyl(0.026, 0.026, 0.012, 8).rotateX(Math.PI / 2), { pos: [x, 0.05 + hh * 0.84, z], color: '#d8c39a', rough: 0.85 });
      };
      const keeper = (x: number) => {
        s.add(G.box(0.16, 0.2, 0.014), { pos: [x, 0.17, z], color: '#aab0ba', rough: 0.85 });
        s.add(G.box(0.24, 0.06, 0.014), { pos: [x, 0.29, z], color: '#aab0ba', rough: 0.85 });
        s.add(G.box(0.07, 0.07, 0.014), { pos: [x, 0.355, z], color: '#aab0ba', rough: 0.85 });
        for (const sx of [-1, 1]) s.add(G.box(0.05, 0.16, 0.014), { pos: [x + sx * 0.12, 0.19, z], color: '#9aa0aa', rough: 0.85 });
        s.add(G.cyl(0.02, 0.02, 0.018, 8).rotateX(Math.PI / 2), { pos: [x, 0.22, z + 0.004], color: PAL.goldBright, glow: 0.35, vary: 0 });
      };
      if (which === 'raising') {
        keeper(0);
        for (const [x, hh] of [[-0.66, 0.26], [-0.48, 0.3], [-0.3, 0.27], [0.3, 0.27], [0.48, 0.3], [0.66, 0.26]] as [number, number][]) fig(x, hh, x < 0 ? '#3f5a8c' : '#35507e');
        for (let i = 0; i < 7; i++) { const a = Math.PI * (i / 6); s.add(G.box(0.05, 0.008, 0.012), { pos: [Math.cos(a) * 0.2, 0.22 + Math.sin(a) * 0.2 * 0.9, z], rot: [0, 0, a], color: PAL.gold, rough: 0.6, metal: 0.5 }); }
      } else {
        keeper(0.5);
        [-0.6, -0.3, 0.0].forEach((x, i) => {
          s.add(G.box(0.07, 0.3, 0.014), { pos: [x, 0.2, z], color: '#70768a', rough: 0.85 });
          for (let k = 0; k < 4; k++) s.add(G.box(0.03, 0.012, 0.016), { pos: [x, 0.1 + k * 0.065, z + 0.002], color: '#b79aff', glow: 0.3, vary: 0 });
          const dx = 0.5 - x, dy = 0.22 - (0.37 - i * 0.02), len = Math.hypot(dx, dy);
          s.add(G.box(len, 0.008, 0.012), { pos: [x + dx / 2, 0.37 - i * 0.02 + dy / 2, z - 0.001], rot: [0, 0, Math.atan2(dy, dx)], color: '#8a6ad0', rough: 0.7 });
        });
      }
      s.pop();
      const m = s.mesh(mat, `crypt-mural-${which}`);
      let lit = 0, target = 0;
      env.hooks.onBrazier.push((id, on, animate) => { if (id !== brazier) return; target = on ? 1 : 0; if (!animate) lit = target; });
      d.extra(R, m, (k) => { lit += (target - lit) * 0.035; const v = (0.3 + 0.7 * lit) * (0.4 + 0.6 * k); mat.color.setScalar(v); mat.emissive.setRGB(0.05 * lit, 0.035 * lit, 0.012 * lit); });
    };
    mural(-3, 'raising', 'c_brazier_w');
    mural(3, 'threads', 'c_brazier_e');
    // dressing
    d.prop(R, [-3.86, FLOOR, 0.14], (s) => { bonePile(s, [-3.8, FLOOR, 2.86], seed++); urn(s, [-3.86, FLOOR, 0.9], 0.7, '#6b5a4a', PAL.verdigris, true); });
    d.prop(R, [3.86, FLOOR, 2.86], (s) => { rubble(s, [3.84, FLOOR, 0.84], seed++, 4, 0.08); skull(s, [3.86, FLOOR, 2.1], 1.9, 0.9); });
    candleCluster(d, R, [-1.5, wallTop(8, 7), -0.2], 5, seed++, 0.1);
    candleCluster(d, R, [1.4, wallTop(11, 7), -0.25], 4, seed++, 0.09);
    d.prop(R, [-2.17, 1.1, 0.83], (s) => cobweb(s, [-2.22, 1.06, 0.78], [-1, -0.5, -1], [-0.6, -1, 0.2], 0.4, seed++));
    d.prop(R, [2.8, 1.1, 2.2], (s) => cobweb(s, [2.72, 1.06, 2.28], [1, -0.4, 1.2], [0.3, -1, 0.5], 0.42, seed++));
    d.prop(R, [-4, 0.6, 0], (s) => cobweb(s, [-3.98, 0.56, 0.02], [1, -0.15, 0], [0, -0.15, 1], 0.4, seed++));
    d.prop(R, [0, wallTop(6, 7), -0.5], (s) => { moss(s, [-3.4, wallTop(6, 7), -0.5], seed++, 1.2); moss(s, [3.1, wallTop(13, 7), -0.6], seed++, 1.2); rubble(s, [3.6, wallTop(13, 7), -0.45], seed++, 3, 0.1); });
    // water drips from the lost vault into a shallow pool by the north-east pillar
    const px = 2.0, pz = 1.02;
    d.inlay(R, [px, FLOOR, pz], (s) => { s.add(G.disc(0.24, 18), { pos: [px, FLOOR + 0.002, pz], scale: [1.15, 1, 0.85], color: '#5a6c82', rough: 0.14, metal: 0.15, vary: 0, zen: 0.1 }); moss(s, [px + 0.2, FLOOR, pz + 0.12], seed++, 0.8); });
    const drops = loopParticles({ count: 2, color: '#bcd8f0', opacity: 0.8, gravity: 5.5, grow: 1, fadeIn: 0.02, fadeOut: 0.98, seed: 7, spawn: (_i, _r, p) => { p.origin.set(px, 1.7, pz); p.vel.set(0, 0, 0); p.life = 0.77; p.size = 0.035; } });
    drops.points.frustumCulled = false;
    const rings = [0, 1].map(() => { const m = new THREE.Mesh(ringGeo(0.9, 1, 24), new THREE.MeshBasicMaterial({ color: '#9fc4e8', transparent: true, opacity: 0, depthWrite: false })); m.position.set(px, FLOOR + 0.006, pz); m.renderOrder = 3; return m; });
    d.extra(R, drops.points, (k) => { drops.opacity = 0.8 * k; });
    rings.forEach((m, i) => d.extra(R, m, (k, time) => { const u = ((time + i * 0.385) % 0.77) / 0.77; m.scale.set(0.03 + u * 0.2, 1, 0.03 + u * 0.16); (m.material as THREE.MeshBasicMaterial).opacity = (1 - u) * 0.32 * k; }));
  }

  // ═════════ Hall of Whispers (west) ═════════
  {
    const R = 'west';
    d.light(R, '#f6dcc0', 3.2, 8, [-7, 2.4, 1.4], 0.03);
    banner(d, R, [-6.5, 1.16, 0.13], 0.44, 0.62, { field: PAL.clothNavy, tatter: 1 });
    d.prop(R, [-6.5, 0.6, 0], (s) => { for (const sx of [-1, 1]) s.add(G.tube([[-6.5 + sx * 0.13, wallTop(3, 7), -0.1], [-6.5 + sx * 0.13, 0.95, -0.05], [-6.5 + sx * 0.13, 1.18, 0.13]], 0.014, 5, 4), { ...IRON }); });
    candleCluster(d, R, [-5.13, FLOOR, 2.87], 5, seed++, 0.07, 0.34);
    candleCluster(d, R, [-8.2, wallTop(1, 7), -0.3], 3, seed++, 0.08);
    candleCluster(d, R, [-5.6, wallTop(4, 11), 3.5], 4, seed++, 0.09);
    d.prop(R, [-8.86, FLOOR, 0.14], (s) => { urn(s, [-8.84, FLOOR, 0.16], 0.95, '#6a5a6a', PAL.brass); urn(s, [-8.86, FLOOR, 0.46], 0.6); });
    d.prop(R, [-8.86, FLOOR, 2.86], (s) => { bonePile(s, [-8.8, FLOOR, 2.86], seed++); moss(s, [-8.9, FLOOR, 2.5], seed++); });
    d.prop(R, [-5.14, FLOOR, 0.14], (s) => { rubble(s, [-5.14, FLOOR, 0.14], seed++, 4, 0.07); skull(s, [-5.3, FLOOR, 0.12], 0.5, 0.9); });
    d.prop(R, [-9, 0.62, 0], (s) => cobweb(s, [-8.98, 0.6, 0.02], [1, -0.12, 0], [0, -0.12, 1], 0.5, seed++));
    d.prop(R, [-5, 0.6, 3], (s) => cobweb(s, [-5.02, 0.5, 2.98], [-1, 0.15, 0], [0, 0.15, -1], 0.36, seed++));
    // whisper-holes: bronze listening masks set along the north wall
    d.prop(R, [-7.5, 0.4, 0.0], (s) => {
      for (const x of [-7.5, -6.0]) { s.add(G.cyl(0.07, 0.07, 0.02, 10).rotateX(Math.PI / 2), { pos: [x, 0.43, 0.012], ...METAL.bronze }); s.add(G.cyl(0.03, 0.03, 0.025, 8).rotateX(Math.PI / 2), { pos: [x, 0.42, 0.016], color: '#0e0d0c', rough: 0.9, vary: 0 }); for (const sx of [-1, 1]) s.add(G.sphere(0.012, 5, 4), { pos: [x + sx * 0.03, 0.46, 0.022], color: '#0e0d0c', vary: 0 }); }
    });
    d.prop(R, [-7.5, wallTop(2, 7), -0.5], (s) => { rubble(s, [-7.3, wallTop(2, 7), -0.5], seed++, 3, 0.12); moss(s, [-6.4, wallTop(3, 7), -0.4], seed++, 1.3); });
  }

  // ═════════ The Wardens' Rest (east) ═════════
  {
    const R = 'east';
    d.light(R, '#ffdcb4', 4.0, 10, [7, 2.6, 3.0], 0.03);
    // iron candle-stands keeping vigil
    const stand = (x: number, z: number, hgt: number) => {
      d.prop(R, [x, FLOOR, z], (s) => {
        s.add(G.cyl(0.07, 0.09, 0.03, 8), { pos: [x, FLOOR + 0.015, z], ...IRON });
        s.add(G.cyl(0.012, 0.016, hgt, 6), { pos: [x, FLOOR + hgt / 2, z], ...IRON });
        s.add(G.cyl(0.06, 0.03, 0.03, 8), { pos: [x, FLOOR + hgt, z], ...BRASS });
        s.add(G.cyl(0.024, 0.026, 0.1, 7), { pos: [x, FLOOR + hgt + 0.06, z], ...WAX });
      });
      d.flame(R, [x, FLOOR + hgt + 0.115, z], 1.4);
    };
    stand(8.87, 0.13, 0.7); stand(5.13, 0.13, 0.62); stand(8.87, 5.87, 0.66); stand(8.87, 3.0, 0.6);
    d.pool(R, [8.6, FLOOR + 0.012, 0.4], 0.8, PAL.candle, 0.26); d.pool(R, [8.6, FLOOR + 0.012, 3.0], 0.8, PAL.candle, 0.22); d.pool(R, [5.4, FLOOR + 0.012, 0.4], 0.75, PAL.candle, 0.22);
    banner(d, R, [6.0, 1.16, 0.13], 0.44, 0.62, { tatter: 0.8 });
    banner(d, R, [8.0, 1.16, 0.13], 0.44, 0.62, { field: PAL.clothNavy, tatter: 0.2 });
    d.prop(R, [7, 0.6, 0], (s) => { for (const x of [6.0, 8.0]) for (const sx of [-1, 1]) s.add(G.tube([[x + sx * 0.13, wallTop(16, 7), -0.1], [x + sx * 0.13, 0.95, -0.05], [x + sx * 0.13, 1.18, 0.13]], 0.014, 5, 4), { ...IRON }); });
    d.prop(R, [5.14, FLOOR, 5.86], (s) => { rubble(s, [5.6, FLOOR, 5.88], seed++, 4, 0.08); });
    d.prop(R, [5.12, FLOOR, 3.0], (s) => { bonePile(s, [5.14, FLOOR, 2.1], seed++); urn(s, [5.13, FLOOR, 3.0], 0.75, '#5a6676', PAL.verdigris); });
    d.prop(R, [8.86, FLOOR, 2.0], (s) => { skull(s, [8.88, FLOOR, 2.05], -1.4, 0.9); longBone(s, [8.85, FLOOR, 1.86], 1.2); });
    d.prop(R, [9, 0.62, 0], (s) => cobweb(s, [8.98, 0.6, 0.02], [-1, -0.12, 0], [0, -0.12, 1], 0.5, seed++));
    d.prop(R, [5, 0.62, 6], (s) => cobweb(s, [5.02, 0.4, 5.98], [1, 0.2, 0], [0, 0.3, -1], 0.4, seed++));
    d.prop(R, [9, 0.62, 6], (s) => cobweb(s, [8.98, 0.4, 5.98], [-1, 0.2, 0], [0, 0.3, -1], 0.34, seed++));
    candleCluster(d, R, [9.4, wallTop(19, 10), 2.5], 4, seed++, 0.09);
    candleCluster(d, R, [9.45, wallTop(19, 13), 5.4], 3, seed++, 0.08);
    d.prop(R, [7, wallTop(16, 7), -0.5], (s) => { urn(s, [6.9, wallTop(16, 7), -0.5], 0.7, '#5a6676', PAL.verdigris); urn(s, [7.3, wallTop(17, 7), -0.45], 0.55); moss(s, [8.4, wallTop(18, 7), -0.5], seed++, 1.2); });
    // chains hanging from the north wall
    d.prop(R, [7.0, 0.6, 0.03], (s) => chain(s, [6.55, 0.58, 0.04], [7.45, 0.58, 0.04], 0.2, 0.05), FLAG.swayZ);
  }

  // ═════════ The Reliquary (secret) ═════════
  {
    const R = 'secret';
    d.light(R, '#ffdca8', 3.4, 7.5, [-7, 2.0, 5.4], 0.1);
    floorSeal(d, R, [-7, FLOOR + 0.003, 5.5], 0.5);
    banner(d, R, [-5.9, 1.08, 4.13], 0.46, 0.6, { tatter: 0 });
    d.prop(R, [-5.9, 0.5, 4.0], (s) => { for (const sx of [-1, 1]) s.add(G.tube([[-5.9 + sx * 0.13, wallTop(3, 11), 3.9], [-5.9 + sx * 0.13, 0.9, 3.95], [-5.9 + sx * 0.13, 1.1, 4.13]], 0.014, 5, 4), { ...IRON }); });
    // relics along the walls: gilt candlesticks, urns, a coffer, scattered coin
    const stick = (x: number, z: number, hgt: number) => {
      d.prop(R, [x, FLOOR, z], (s) => {
        s.add(G.lathe([[0.06, 0], [0.065, 0.015], [0.02, 0.05], [0.014, hgt * 0.5], [0.028, hgt * 0.55], [0.014, hgt * 0.6], [0.014, hgt - 0.03], [0.045, hgt]], 8), { pos: [x, FLOOR, z], ...GOLD });
        s.add(G.cyl(0.02, 0.022, 0.09, 7), { pos: [x, FLOOR + hgt + 0.045, z], ...WAX });
      });
      d.flame(R, [x, FLOOR + hgt + 0.095, z], 1.3);
    };
    stick(-8.87, 4.13, 0.5); stick(-5.13, 4.13, 0.44); stick(-8.87, 6.87, 0.4); stick(-5.13, 6.87, 0.52);
    d.pool(R, [-8.6, FLOOR + 0.012, 4.4], 0.8, PAL.candle, 0.3); d.pool(R, [-5.4, FLOOR + 0.012, 6.6], 0.8, PAL.candle, 0.3);
    d.prop(R, [-8.86, FLOOR, 5.5], (s) => {
      urn(s, [-8.86, FLOOR, 5.0], 0.85, '#34506e', PAL.gold); urn(s, [-8.87, FLOOR, 6.0], 0.7, '#6e3a3a', PAL.gold);
      const r = mulberry32(91);
      for (let i = 0; i < 9; i++) s.add(G.cyl(0.022, 0.022, 0.006, 7), { pos: [-8.75 + r() * 0.2, FLOOR + 0.004 + i * 0.001, 5.4 + r() * 0.24], rot: [rr(r, -0.2, 0.2), 0, rr(r, -0.2, 0.2)], ...GOLD });
    });
    d.prop(R, [-6.0, FLOOR, 6.88], (s) => {
      s.add(chamferBox(0.3, 0.14, 0.18, 0.015, 3), { pos: [-6.0, FLOOR + 0.07, 6.88], color: '#4a2c1c', top: '#62402a', rough: 0.8, flat: true });
      for (const sx of [-1, 1]) s.add(G.box(0.03, 0.15, 0.19), { pos: [-6.0 + sx * 0.1, FLOOR + 0.07, 6.88], ...BRASS });
      skull(s, [-6.0, FLOOR + 0.14, 6.88], 2.9, 0.8);
    });
    d.prop(R, [-9, 0.5, 4], (s) => cobweb(s, [-8.98, 0.5, 4.02], [1, -0.1, 0], [0, -0.1, 1], 0.6, seed++));
    d.prop(R, [-5, 0.6, 7], (s) => cobweb(s, [-5.02, 0.34, 6.98], [-1, 0.3, 0], [0, 0.4, -1], 0.5, seed++));
    d.prop(R, [-9, 0.6, 7], (s) => cobweb(s, [-8.98, 0.34, 6.98], [1, 0.3, 0], [0, 0.4, -1], 0.42, seed++));
    candleCluster(d, R, [-9.45, wallTop(0, 13), 5.6], 4, seed++, 0.09);
    candleCluster(d, R, [-4.55, wallTop(5, 13), 5.2], 3, seed++, 0.08);
  }

  // ═════════ The Lantern Chamber (boss) ═════════
  {
    const R = 'boss';
    const fill = d.light(R, '#e4dcec', 5.0, 14, [0, 3.2, -3.4], 0.02);
    void fill;
    for (const [tx, ty] of [[6, 2], [13, 2], [6, 5], [13, 5]]) pillar(d, R, tx, ty, 1.42, seed++);
    // the dais of pale stone
    d.rise(R, [0, 0, -6], (s) => {
      const pale = { rough: 0.82, flat: true, vary: 0.04, zen: 0.42 } as const;
      s.add(G.box(3.96, 0.27, 1.96), { pos: [0, 0.145, -6.0], color: '#8d919b', rough: 0.9, vary: 0.02 });
      const r = mulberry32(55);
      // facing stones along the three free edges, and a low step moulding
      let x = -2.0;
      while (x < 1.99) { const w = Math.min(rr(r, 0.45, 0.8), 2.0 - x); s.add(chamferBox(w - 0.014, 0.27, 0.2, 0.022, seed++, 3), { pos: [x + w / 2, 0.15, -5.1], color: r() < 0.5 ? '#b0b3b9' : '#a4a8af', ...pale }); x += w; }
      for (const sx of [-1, 1]) { let z = -7.0; while (z < -5.21) { const w = Math.min(rr(r, 0.45, 0.8), -5.2 - z); s.add(chamferBox(0.2, 0.27, w - 0.014, 0.022, seed++, 3), { pos: [sx * 1.9, 0.15, z + w / 2], color: r() < 0.5 ? '#b0b3b9' : '#a4a8af', ...pale }); z += w; } }
      s.add(chamferBox(4.26, 0.12, 0.13, 0.02, seed++, 2), { pos: [0, 0.08, -4.935], color: '#9a9ea7', ...pale });
      for (const sx of [-1, 1]) s.add(chamferBox(0.13, 0.12, 2.0, 0.02, seed++, 2), { pos: [sx * 2.065, 0.08, -6.0], color: '#9a9ea7', ...pale });
      s.add(G.box(3.9, 0.012, 0.025), { pos: [0, 0.292, -5.0], ...BRASS });
    });
    candleCluster(d, R, [-1.87, 0.36, -5.13], 5, seed++, 0.07, 0.3);
    candleCluster(d, R, [1.87, 0.36, -5.13], 5, seed++, 0.07, 0.3);
    // ribs of the fallen vault along the walls: the chamber still feels roofed
    for (const tx of [5, 7, 12, 14]) vaultRib(d, R, [d.wx(tx), d.wallHeight(tx, 0), -7.32], [0, 1], 5, 1.6, seed++);
    for (const ty of [2, 5]) { vaultRib(d, R, [-7.32, d.wallHeight(2, ty), d.wz(ty) + (ty === 2 ? 0.5 : -0.5)], [1, 0], 4, 1.5, seed++); vaultRib(d, R, [7.32, d.wallHeight(17, ty), d.wz(ty) + (ty === 2 ? 0.5 : -0.5)], [-1, 0], 4, 1.5, seed++); }
    // tall banners behind the dais
    for (const sx of [-1, 1]) {
      banner(d, R, [sx * 1.5, 1.72, -6.86], 0.56, 1.05, { tatter: sx < 0 ? 0.6 : 1 });
      d.prop(R, [sx * 1.5, 0.62, -7.0], (s) => { for (const k of [-1, 1]) s.add(G.tube([[sx * 1.5 + k * 0.17, d.wallHeight(sx < 0 ? 8 : 11, 0), -7.1], [sx * 1.5 + k * 0.17, 1.5, -7.05], [sx * 1.5 + k * 0.17, 1.74, -6.86]], 0.016, 5, 4), { ...IRON }); });
    }
    // great chains: from pillar to pillar along both flanks, and from the ribs down to the dais
    for (const sx of [-1, 1]) {
      d.prop(R, [sx * 3.5, 1.4, -4.0], (s) => chain(s, [sx * 3.5, 1.38, -5.3], [sx * 3.5, 1.38, -2.7], 0.5, 0.085), FLAG.swayX);
      d.prop(R, [sx * 2.9, 1.9, -6.6], (s) => { chain(s, [sx * 2.5, 1.75, -6.75], [sx * 2.02, 0.4, -5.2], 0.34, 0.085); s.add(G.torus(0.07, 0.018, 5, 10), { pos: [sx * 2.02, 0.36, -5.18], ...IRON }); }, FLAG.swayX);
    }
    // corners: fallen masonry, bones, urns
    d.prop(R, [-6.86, FLOOR, -1.14], (s) => { rubble(s, [-6.84, FLOOR, -1.16], seed++, 6, 0.1); });
    d.prop(R, [6.86, FLOOR, -1.14], (s) => { bonePile(s, [6.82, FLOOR, -1.16], seed++); urn(s, [6.86, FLOOR, -1.6], 0.8, '#5a6676', PAL.verdigris, true); });
    d.prop(R, [-6.86, FLOOR, -5.86], (s) => { urn(s, [-6.86, FLOOR, -5.86], 1.0, '#6a5a6a', PAL.brass); urn(s, [-6.6, FLOOR, -5.9], 0.6); });
    d.prop(R, [6.86, FLOOR, -5.86], (s) => { rubble(s, [6.84, FLOOR, -5.84], seed++, 4, 0.09); skull(s, [6.6, FLOOR, -5.88], -0.8); });
    d.prop(R, [-4.86, FLOOR, -6.86], (s) => cobweb(s, [-4.98, 0.6, -6.98], [1, -0.12, 0], [0, -0.12, 1], 0.5, seed++));
    d.prop(R, [4.86, FLOOR, -6.86], (s) => cobweb(s, [4.98, 0.6, -6.98], [-1, -0.12, 0], [0, -0.12, 1], 0.5, seed++));
    candleCluster(d, R, [-4.5, wallTop(5, 0), -7.6], 4, seed++, 0.09);
    candleCluster(d, R, [4.5, wallTop(14, 0), -7.6], 4, seed++, 0.09);
    candleCluster(d, R, [-7.5, wallTop(2, 4), -3.6], 3, seed++, 0.08);
    candleCluster(d, R, [7.5, wallTop(17, 3), -4.4], 3, seed++, 0.08);

    // ── the great floor sigil: brass inlay that breathes with the ward ──
    const C: V3 = [0, FLOOR + 0.004, -3.3], RAD = 1.55;
    const pyl: Record<string, [number, number]> = { c_pylon_w: [-6.5, -4.5], c_pylon_e: [6.5, -4.5], c_pylon_s: [-0.5, -2.5] };
    d.inlay(R, C, (s) => {
      const o = { color: '#a8874a', metal: 0.78, rough: 0.46, vary: 0.03, zen: 0.15 };
      s.add(ringGeo(RAD - 0.07, RAD, 64), { pos: C, ...o });
      s.add(ringGeo(RAD * 0.72 - 0.035, RAD * 0.72, 56), { pos: C, ...o });
      for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6 + 0.26; s.add(G.box(RAD * 0.16, 0.004, 0.03), { pos: [C[0] + Math.cos(a) * RAD * 0.84, C[1], C[2] + Math.sin(a) * RAD * 0.84], rot: [0, -a, 0], ...o }); }
      lanternSigil(s, [C[0], C[1], C[2] + 0.05], RAD * 0.78, { color: '#b8944e', thick: 0.004 });
    });
    const glowMat = new THREE.MeshBasicMaterial({ color: '#8a5cff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
    const gs = new Sculpt(77);
    gs.add(ringGeo(RAD - 0.05, RAD - 0.02, 64), { pos: [0, 0, 0], color: '#ffffff' });
    gs.add(ringGeo(RAD * 0.72 - 0.026, RAD * 0.72 - 0.009, 56), { pos: [0, 0, 0], color: '#ffffff' });
    for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6 + 0.26; gs.add(G.box(RAD * 0.14, 0.002, 0.012), { pos: [Math.cos(a) * RAD * 0.84, 0, Math.sin(a) * RAD * 0.84], rot: [0, -a, 0], color: '#ffffff' }); }
    lanternSigil(gs, [0, 0, 0.05], RAD * 0.78, { color: '#ffffff', thick: 0.002 });
    const glow = new THREE.Mesh(gs.build(), glowMat); glow.position.set(C[0], C[1] + 0.004, C[2]); glow.renderOrder = 3; glow.scale.set(1, 1, 1);
    // the three threads binding the Keeper to its pylons
    const threads = Object.entries(pyl).map(([id, [px, pz]]) => {
      const dx = px - C[0], dz = pz - C[2], len = Math.hypot(dx, dz), a = Math.atan2(dz, dx);
      const from = Math.min(len - 0.5, id === 'c_pylon_s' ? 0.25 : RAD + 0.06), L = len - 0.36 - from;
      d.inlay(R, [C[0] + Math.cos(a) * (from + L / 2), C[1], C[2] + Math.sin(a) * (from + L / 2)], (s) => {
        for (const off of [-0.035, 0.035]) s.add(G.box(L, 0.004, 0.014), { pos: [C[0] + Math.cos(a) * (from + L / 2) - Math.sin(a) * off, C[1], C[2] + Math.sin(a) * (from + L / 2) + Math.cos(a) * off], rot: [0, -a, 0], color: '#a8874a', metal: 0.78, rough: 0.46, zen: 0.15 });
      });
      const mat = new THREE.MeshBasicMaterial({ color: '#9a6aff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(L, 0.04).rotateX(-Math.PI / 2), mat);
      m.position.set(C[0] + Math.cos(a) * (from + L / 2), C[1] + 0.004, C[2] + Math.sin(a) * (from + L / 2)); m.rotation.y = -a; m.renderOrder = 3;
      const st = { id, on: 1, target: 1, mat, m };
      return st;
    });
    let lantern = 1, lanternT = 1;
    env.hooks.onPylon.push((id, active, animate) => { const t = threads.find((q) => q.id === id); if (!t) return; t.target = active ? 1 : 0; if (!animate) t.on = t.target; });
    env.hooks.onLantern.push((here, animate) => { lanternT = here ? 1 : 0; if (!animate) lantern = lanternT; });
    const violet = new THREE.Color('#8a5cff'), gold = new THREE.Color('#ffc163'), cc = new THREE.Color();
    d.extra(R, glow, (k, time) => {
      let ward = 0;
      for (const t of threads) { t.on += (t.target - t.on) * 0.04; ward += t.on / threads.length; }
      lantern += (lanternT - lantern) * 0.03;
      // slow breath; violet while the ward holds, settling to a calm gold when every thread is cut
      const breath = 0.6 + 0.4 * Math.sin(time * 0.9);
      cc.copy(gold).lerp(violet, Math.min(1, ward * 1.6));
      glowMat.color.copy(cc);
      glowMat.opacity = k * (0.12 + 0.3 * ward + 0.14 * (1 - ward) * lantern) * breath;
    });
    for (const t of threads) d.extra(R, t.m, (k, time) => { t.mat.opacity = k * t.on * (0.35 + 0.25 * Math.sin(time * 2.2 + t.m.position.x)); t.m.visible = t.mat.opacity > 0.004; });
    d.pool(R, [C[0], C[1] + 0.006, C[2]], 2.4, '#7a5cff', 0.12);
  }
}

export type { Rng };
