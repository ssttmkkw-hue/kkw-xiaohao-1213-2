import * as THREE from 'three';
import type { TerrainKind } from '../../engine/types';
import type { BoardContext } from './context';
import { G, Sculpt, jitter, type V3 } from '../kit/geo';
import { painted } from '../kit/materials';
import { PAL } from '../kit/palette';
import { fbm, mulberry32, rpick, rrange, smooth, vnoise, type Rng } from '../kit/noise';
import { WW, blob, shrooms, strand, waystone, type ClearFn } from './forestFlora';
import { TRACE_LINE } from './forestObjects';

/**
 * Whisperwood terrain: the hill that holds the Door, the painted forest floor, stacked-stone terraces,
 * the old stair, the Wardens' forecourt paving, the sunken road, the log bridge, ferns and leaf litter.
 */

type RGB = [number, number, number];
const rgb = (hex: string): RGB => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const mul = (a: RGB, k: number): RGB => [a[0] * k, a[1] * k, a[2] * k];

export interface ForestInfo {
  walkable(tx: number, ty: number): boolean;
  isWall(tx: number, ty: number): boolean;
  /** 0..1 closeness to the nearest tree tile */
  treeProx(wx: number, wz: number): number;
  clear: ClearFn;
}

/** Extends the context's height function with the hill over the 'wall' tiles and returns placement helpers. */
export function installForest(ctx: BoardContext): ForestInfo {
  const { W, H } = ctx;
  const base = ctx.heightAt.bind(ctx);
  const isWall = (x: number, y: number) => ctx.inBounds(x, y) && ctx.kind(x, y) === 'wall';
  const inside = (tx: number, tz: number): number => {
    const ix = Math.floor(tx), iy = Math.floor(tz);
    if (!isWall(ix, iy)) return 0;
    let d = 1;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if ((!dx && !dy) || iy + dy < 0 || isWall(ix + dx, iy + dy)) continue;
      const cx = Math.min(ix + dx + 1, Math.max(ix + dx, tx)), cz = Math.min(iy + dy + 1, Math.max(iy + dy, tz));
      d = Math.min(d, Math.hypot(tx - cx, tz - cz));
    }
    return d;
  };
  ctx.heightAt = (wx: number, wz: number): number => {
    // a second, finer warp so banks, the road and terrace feet wander off the grid
    let h = base(wx + (fbm(wx * 1.5 + 3, wz * 1.5 + 8, 4, 2) - 0.5) * 0.2, wz + (fbm(wx * 1.5 + 14, wz * 1.5 + 1, 6, 2) - 0.5) * 0.2);
    // the ford: gravel bars at the tile centres, darker runnels between them
    if (h < -0.15) {
      const t = ctx.tileAt(wx, wz);
      if (ctx.inBounds(t.x, t.y) && ctx.kind(t.x, t.y) === 'shallows') {
        const d = Math.hypot(wx - ctx.wx(t.x), wz - ctx.wz(t.y));
        h -= smooth(0.3, 0.5, d) * smooth(0.35, 0.65, fbm(wx * 1.7 + 5, wz * 1.7 + 2, 8, 2)) * 0.16;
      }
    }
    const d = inside(wx + W / 2, wz + H / 2);
    if (d > 0) {
      const peak = 0.95 + 0.8 * Math.exp(-(((wx + 1) / 3.4) ** 2)) + (fbm(wx * 0.9 + 3, wz * 0.9, 9, 3) - 0.5) * 0.5;
      h += smooth(0.03, 0.44, d + (fbm(wx * 1.9, wz * 1.9, 5, 2) - 0.5) * 0.08) * peak * (wz > -7 ? 0.72 : 1);
    }
    return h;
  };

  const objTiles = new Set<string>();
  for (const o of ctx.def.objects) for (let dy = 0; dy < (o.size?.h ?? 1); dy++) for (let dx = 0; dx < (o.size?.w ?? 1); dx++) objTiles.add(`${o.pos.x + dx},${o.pos.y + dy}`);
  const walkable = (x: number, y: number) => ctx.inBounds(x, y) && !!ctx.def.legend[ctx.def.tiles[y][x]]?.walkable;
  const clear: ClearFn = (wx, wz, r = 0.38) => {
    const t = ctx.tileAt(wx, wz);
    if (!ctx.inBounds(t.x, t.y)) return false;
    const dx = wx - ctx.wx(t.x), dz = wz - ctx.wz(t.y);
    if (objTiles.has(`${t.x},${t.y}`)) return Math.max(Math.abs(dx), Math.abs(dz)) > 0.45;
    if (!walkable(t.x, t.y)) return true;
    return Math.hypot(dx, dz) > r;
  };
  const trees: [number, number][] = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (ctx.kind(x, y) === 'tree') trees.push([ctx.wx(x), ctx.wz(y)]);
  const treeProx = (wx: number, wz: number) => {
    let best = 9;
    for (const [tx, tz] of trees) { const d = Math.abs(tx - wx) + Math.abs(tz - wz); if (d < 3) best = Math.min(best, Math.hypot(tx - wx, tz - wz)); }
    return smooth(1.25, 0.3, best);
  };
  return { walkable, isWall, treeProx, clear };
}

const C = {
  forest: rgb('#55705f'), forestD: rgb('#3b544e'), moss: rgb('#5d8470'), mossD: rgb('#416255'), litter: rgb('#84704c'), litterD: rgb('#5e5440'),
  dirt: rgb('#8f7a60'), dirtD: rgb('#6c5a48'), dirtL: rgb('#ad987a'), mud: rgb(PAL.mud), sand: rgb('#b9ad8e'),
  stone: rgb(WW.stone), stoneD: rgb(WW.stoneDark), stoneL: rgb(WW.stoneLight), bed: rgb('#56645a'), bedD: rgb('#2f4142'), teal: rgb('#3c5c48'),
};

function kindColor(kind: TerrainKind, n: number, n2: number): RGB {
  const floor = (): RGB => mix(mix(C.forestD, C.forest, n), mix(C.mossD, C.moss, n2), smooth(0.35, 0.7, n2) * 0.7);
  switch (kind) {
    case 'path': return mix(mix(C.dirtD, C.dirt, 0.25 + n2 * 0.6), C.dirtL, smooth(0.55, 0.85, n) * 0.3);
    case 'floor': case 'stairs': return mix(C.stoneD, C.mossD, 0.3 + n2 * 0.35);
    case 'water': case 'bridge': return mix(C.bedD, C.bed, n2);
    case 'shallows': return mix(C.bed, C.sand, 0.35 + n2 * 0.4);
    case 'garden': return mix(floor(), C.moss, 0.55);
    case 'rough': return mix(mix(C.litterD, C.litter, n2), C.forestD, 0.35 + n * 0.3);
    case 'tree': return mix(C.forestD, C.litterD, 0.2 + n2 * 0.45);
    case 'rock': return mix(floor(), C.stoneD, 0.3);
    case 'wall': return mix(C.mossD, C.forestD, n2 * 0.7);
    default: return floor();
  }
}

/** The sculpted, painted forest floor (one height-field mesh; also the pointer pick mesh). */
export function forestGround(ctx: BoardContext, info: ForestInfo, res = 6): THREE.Mesh {
  const { W, H } = ctx;
  const nx = W * res + 1, nz = H * res + 1;
  const pos = new Float32Array(nx * nz * 3), col = new Float32Array(nx * nz * 3), mat = new Float32Array(nx * nz * 3);
  const hs = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) hs[j * nx + i] = ctx.heightAt(i / res - W / 2, j / res - H / 2);
  const hollow = ctx.def.regions.find((r) => r.id === 'hollow')?.rects[0];
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const wx = i / res - W / 2, wz = j / res - H / 2;
      const k = (j * nx + i) * 3, h = hs[j * nx + i];
      pos[k] = wx; pos[k + 1] = h; pos[k + 2] = wz;
      const n = fbm(wx * 0.55, wz * 0.55, 3, 4), n2 = fbm(wx * 2.3 + 9, wz * 2.3 + 4, 1, 3);
      let r = 0, g = 0, b = 0, soft = 0;
      for (let s = 0; s < 4; s++) {
        const jx = (vnoise(wx * 3.1 + s * 5.3, wz * 3.1) - 0.5) * 0.46 + (s % 2 ? 0.11 : -0.11);
        const jz = (vnoise(wx * 3.1, wz * 3.1 + s * 7.9) - 0.5) * 0.46 + (s > 1 ? 0.11 : -0.11);
        const t = ctx.tileAt(wx + jx, wz + jz);
        const kind = ctx.kind(Math.min(W - 1, Math.max(0, t.x)), Math.min(H - 1, Math.max(0, t.y)));
        const c = kindColor(kind, n, n2);
        r += c[0]; g += c[1]; b += c[2];
        if (kind === 'ground' || kind === 'tree' || kind === 'rough' || kind === 'rock' || kind === 'garden') soft++;
      }
      let c: RGB = [r / 4, g / 4, b / 4];
      soft /= 4;
      // drifts of fallen leaves, thickest under the trees
      const prox = info.treeProx(wx, wz);
      const lit = smooth(0.44, 0.68, fbm(wx * 1.4 + 40, wz * 1.4 + 11, 2, 3)) * (0.3 + 0.6 * prox) * soft;
      c = mix(c, mix(C.litterD, C.litter, n2), lit);
      // the Mossy Hollow is carpeted
      if (hollow) { const hx = wx + W / 2, hz = wz + H / 2; const m = smooth(0, 0.8, Math.min(hx - hollow.x, hollow.x + hollow.w - hx, hz - hollow.y, hollow.y + hollow.h - hz)); c = mix(c, mix(C.mossD, C.moss, 0.3 + n2 * 0.6), m * 0.5 * soft); }
      // exposed rock where the ground is steep
      const il = Math.max(0, i - 1), ir = Math.min(nx - 1, i + 1), ju = Math.max(0, j - 1), jd = Math.min(nz - 1, j + 1);
      const slope = Math.hypot((hs[j * nx + ir] - hs[j * nx + il]) * res / (ir - il), (hs[jd * nx + i] - hs[ju * nx + i]) * res / (jd - ju));
      const rock = smooth(1.0, 2.3, slope);
      if (rock > 0) c = mix(c, mix(C.stoneD, C.stone, vnoise(wx * 0.7 + wz * 0.5, h * 6.5)), rock * 0.92);
      const wet = smooth(-0.02, -0.2, h);
      const shade = (1 - wet * 0.35) * (0.94 + n2 * 0.12);
      col[k] = c[0] * shade; col[k + 1] = c[1] * shade; col[k + 2] = c[2] * shade;
      mat[k] = 0.95 - wet * 0.45; mat[k + 1] = 0; mat[k + 2] = 0;
    }
  }
  const idx: number[] = [];
  for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) { const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1; idx.push(a, c, b, b, c, d); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aMat', new THREE.BufferAttribute(mat, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, painted({ grain: 0.3, grainScale: 1.1 }));
  mesh.receiveShadow = true; mesh.castShadow = true; mesh.name = 'ground';
  ctx.group.add(mesh);
  ctx.pickMeshes.push(mesh);
  return mesh;
}

const STONES = [WW.stone, WW.stoneDark, PAL.stoneBlue, WW.stoneWarm, WW.stone];

/** Stacked faceted stone along every terrace edge and around the hill; low ledges around the knoll. */
export function cliffs(ctx: BoardContext, info: ForestInfo, solid: Sculpt, foliage: Sculpt, hang: Sculpt): void {
  const r = mulberry32(909);
  const { W, H } = ctx;
  const gate = ctx.def.objects.find((o) => o.kind === 'gate');
  const nearGate = (x: number, y: number) => !!gate && y === gate.pos.y && x >= gate.pos.x && x < gate.pos.x + (gate.size?.w ?? 1);
  const level = (x: number, y: number) => ctx.elev(x, y) + (info.isWall(x, y) ? 5 : 0);
  let seed = 1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (const [dx, dy] of [[1, 0], [0, 1]] as const) {
    const x2 = x + dx, y2 = y + dy;
    if (!ctx.inBounds(x2, y2)) continue;
    const la = level(x, y), lb = level(x2, y2);
    if (la === lb || (la >= 5 && lb >= 5)) continue;
    if (ctx.kind(x, y) === 'stairs' || ctx.kind(x2, y2) === 'stairs') continue;
    if (nearGate(x, y) || nearGate(x2, y2)) continue;
    const hill = la >= 5 || lb >= 5;
    // n points from the high side to the low side; e runs along the edge
    const sgn = la > lb ? 1 : -1, nxn = dx * sgn, nzn = dy * sgn, ex = dy, ez = dx;
    const mx = (ctx.wx(x) + ctx.wx(x2)) / 2, mz = (ctx.wz(y) + ctx.wz(y2)) / 2;
    const rim = !hill && Math.abs(la - lb) === 1;
    const samples = rim ? 2 : 3;
    for (let k = 0; k < samples; k++) {
      if (rim && r() < 0.42) continue;
      const s = (k + 0.5) / samples - 0.5 + rrange(r, -0.06, 0.06);
      const px = mx + ex * s, pz = mz + ez * s;
      const hLow = ctx.heightAt(px + nxn * 0.5, pz + nzn * 0.5), hHigh = ctx.heightAt(px - nxn * 0.48, pz - nzn * 0.48);
      const Ht = hHigh - hLow;
      if (Ht < 0.12) continue;
      const uAt = (target: number) => { for (let u = 0.5; u > -0.6; u -= 0.03) if (ctx.heightAt(px + nxn * u, pz + nzn * u) >= target) return u; return -0.6; };
      if (rim) {
        const u = Math.max(-0.1, Math.min(0.1, uAt(hLow + Ht * 0.5))), sx = px + nxn * u, sz = pz + nzn * u;
        if (!info.clear(sx, sz, 0.4)) continue;
        solid.add(G.stone(seed++, rrange(r, 0.3, 0.44), 0.24, rrange(r, 0.2, 0.26), 1, 0.2), { pos: [sx, hLow + Ht * 0.42, sz], rot: [rrange(r, -0.1, 0.1), Math.atan2(-ez, ex) + rrange(r, -0.3, 0.3), 0], flat: true, color: rpick(r, STONES), top: r() < 0.35 ? WW.moss : WW.stoneLight, rough: 0.92, zen: 0.5, ao: 0.3, vary: 0.08 });
        continue;
      }
      const courses = Math.max(1, Math.round(Ht / (hill ? 0.44 : 0.34)));
      const ch = Ht / courses;
      for (let c = 0; c < courses; c++) {
        const bond = (c % 2 ? 0.14 : -0.02) + rrange(r, -0.04, 0.04);
        const qx = px + ex * bond, qz = pz + ez * bond;
        const fy = hLow + (c + 0.5) * ch;
        // the face leans back course by course; its foot never comes nearer than ~0.4 to the low tile's centre
        const big = hill ? 1.25 : 1;
        const w = rrange(r, 0.4, 0.52) * big, d = rrange(r, 0.26, 0.34) * big, hh = ch * 1.3;
        const u = Math.max(-0.3, Math.min(0.1 - d / 2 + (hill ? 0.06 : 0), uAt(fy) - d * 0.25));
        const top = c === courses - 1;
        solid.add(G.stone(seed++, w, hh, d, hill ? 2 : 1, 0.2), {
          pos: [qx + nxn * u, fy - hh * 0.07, qz + nzn * u], rot: [rrange(r, -0.08, 0.08), Math.atan2(-ez, ex) + rrange(r, -0.22, 0.22), rrange(r, -0.06, 0.06)], flat: true,
          color: rpick(r, STONES), top: top && r() < 0.5 ? WW.moss : WW.stoneLight, rough: 0.92, zen: 0.5, ao: 0.3, vary: 0.08,
        });
      }
      // dressing: moss lip, hanging strands, a root spilling over the face, mushrooms at the foot
      const uTop = uAt(hHigh - 0.04);
      if (r() < 0.6) foliage.add(blob(rrange(r, 0.16, 0.24), 1, seed++, 0.4, 0.45), { pos: [px + nxn * (uTop + 0.02), hHigh + 0.0, pz + nzn * (uTop + 0.02)], color: WW.mossDeep, top: WW.moss, rough: 1, zen: 0.5, vary: 0.05 });
      if (r() < 0.7) hang.add(strand(rrange(r, 0.16, 0.34) * (hill ? 1.6 : 1), 0.05, 0.03, seed++), { pos: [px + nxn * (uTop + 0.17), hHigh - 0.03, pz + nzn * (uTop + 0.17)], rot: [0, Math.atan2(nxn, nzn), 0], color: WW.mossPale, top: WW.mossHang, rough: 0.95, zen: 0.3, vary: 0.08 });
      if (r() < (hill ? 0.5 : 0.35)) {
        const uB = Math.min(0.14, uAt(hLow + 0.05) + 0.1), bx = px + nxn * uB + ex * 0.1, bz = pz + nzn * uB + ez * 0.1;
        if (info.clear(bx, bz, 0.42)) {
          const uM = Math.min(0.1, uAt(hLow + Ht * 0.5) + 0.08);
          solid.add(G.tube([[px - nxn * 0.05 + nxn * uTop, hHigh + 0.02, pz - nzn * 0.05 + nzn * uTop], [px + nxn * (uTop + 0.16), hHigh - 0.02, pz + nzn * (uTop + 0.16)], [px + nxn * uM + ex * 0.06, hLow + Ht * 0.45, pz + nzn * uM + ez * 0.06], [bx, hLow - 0.03, bz]], (t) => 0.04 * (1.1 - t * 0.7), 5, 4), { color: WW.bark, top: WW.barkPale, rough: 0.95, vary: 0.1 });
        }
      }
      if (r() < 0.22) {
        const uB = Math.min(0.1, uAt(hLow + 0.04) + 0.08), bx = px + nxn * uB, bz = pz + nzn * uB;
        if (info.clear(bx, bz, 0.4)) shrooms(solid, [bx, ctx.heightAt(bx, bz), bz], seed++, r() < 0.7 ? WW.shroomCyan : WW.shroomAmber, 4, 1, 1.5, (a, b) => ctx.heightAt(a, b));
      }
    }
  }
}

/** The old stair up to the Door: worn stone treads laid over the ramp, with flanking boulders and two waystones. */
export function stairs(ctx: BoardContext, info: ForestInfo, solid: Sculpt, foliage: Sculpt): void {
  const r = mulberry32(3131);
  let x0 = 99, x1 = -99, ty = -1;
  for (let y = 0; y < ctx.H; y++) for (let x = 0; x < ctx.W; x++) if (ctx.kind(x, y) === 'stairs') { x0 = Math.min(x0, x); x1 = Math.max(x1, x); ty = y; }
  if (ty < 0) return;
  const xl = ctx.wx(x0) - 0.5, xr = ctx.wx(x1) + 0.5, zc = ctx.wz(ty);
  const topOver = (za: number, zb: number) => { let m = -9; for (let i = 0; i <= 6; i++) for (let j = 0; j <= 3; j++) m = Math.max(m, ctx.heightAt(xl + 0.1 + ((xr - xl - 0.2) * i) / 6, za + ((zb - za) * j) / 3)); return m; };
  const cols = [WW.stone, WW.stoneLight, PAL.stoneWarm, WW.stone, PAL.stoneBlue];
  let seed = 400, prev = -9;
  const tread = (za: number, zb: number, thick: number, sa = za, sb = zb) => {
    const top = Math.max(prev + 0.004, topOver(sa, sb) + 0.012); prev = top;
    // irregular blocks across the width
    let x = xl - 0.03;
    while (x < xr - 0.05) {
      const w = Math.min(rrange(r, 0.5, 0.85), xr + 0.03 - x), dz = Math.abs(zb - za);
      const ww = xr + 0.03 - (x + w) < 0.25 ? xr + 0.03 - x : w;
      solid.add(jitter(G.rbox(ww - 0.012, thick, dz + 0.035, 0.018, 1), 0.01, seed++, 5), { pos: [x + ww / 2, top - thick / 2 + rrange(r, -0.006, 0), (za + zb) / 2], rot: [rrange(r, -0.012, 0.012), rrange(r, -0.02, 0.02), 0], flat: true, color: rpick(r, cols), rough: 0.88, zen: 0.5, ao: 0.25, vary: 0.08 });
      x += ww;
    }
  };
  // two risers up to a deep landing (the stair tile's standing surface), two more to the terrace
  const d = 0.16, half = 0.3;
  const zS = zc + half + 2 * d;
  for (let i = 0; i < 2; i++) tread(zS - i * d, zS - (i + 1) * d, 0.2);
  tread(zc + half, zc - half, 0.16, zc + 0.12, zc - 0.12);
  const zN = zc - half;
  for (let i = 0; i < 2; i++) tread(zN - i * d, zN - (i + 1) * d, 0.2);
  // flanking boulders stepping up with the stair + moss
  for (const sx of [-1, 1]) {
    const bx = sx < 0 ? xl - 0.02 : xr + 0.02;
    for (let i = 0; i < 5; i++) {
      const z = zc + 0.36 - i * 0.26 + rrange(r, -0.04, 0.04), x = bx + sx * rrange(r, 0, 0.04);
      const hgt = ctx.heightAt(x, z), sz = rrange(r, 0.2, 0.27);
      solid.add(G.stone(seed++, sz, sz * rrange(r, 0.8, 1.1), sz * rrange(r, 0.9, 1.2), 2, 0.24), { pos: [x, hgt + sz * 0.22, z], rot: [0, r() * 6, 0], flat: true, color: rpick(r, STONES), top: WW.stoneLight, rough: 0.92, zen: 0.5, ao: 0.35, vary: 0.08 });
      if (i % 2 === 0) foliage.add(blob(sz * 0.4, 1, seed++, 0.4, 0.4), { pos: [x - sx * 0.02, hgt + sz * 0.62, z], color: WW.mossDeep, top: WW.moss, rough: 1, zen: 0.5, vary: 0.05 });
    }
    // waystones marking the foot of the stair
    const wz = zc + 0.52, wx = bx + sx * 0.03;
    waystone(solid, foliage, [wx, ctx.heightAt(wx, wz), wz], { h: 0.78, w: 0.26, seed: 50 + sx, rotY: sx * -0.15, glyph: sx < 0 ? 0 : 1, lean: sx * 0.07 });
  }
}

/** Great weathered flags of the Wardens' forecourt on every 'floor' tile. */
export function flagstones(ctx: BoardContext, solid: Sculpt, foliage: Sculpt): void {
  const r = mulberry32(5150);
  const cols = [WW.stone, WW.stoneLight, PAL.stoneWarm, WW.stoneDark, PAL.stoneBlue, WW.stone];
  let seed = 800;
  for (let y = 0; y < ctx.H; y++) for (let x = 0; x < ctx.W; x++) {
    if (ctx.kind(x, y) !== 'floor') continue;
    const cx = ctx.wx(x), cz = ctx.wz(y);
    const sx = rrange(r, -0.06, 0.06), sz = rrange(r, -0.06, 0.06);
    for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
      const w = 0.5 + (i ? -sx : sx), d = 0.5 + (j ? -sz : sz);
      const px = cx + (i ? 0.25 + sx / 2 : -0.25 + sx / 2), pz = cz + (j ? 0.25 + sz / 2 : -0.25 + sz / 2);
      if (r() < 0.07) { foliage.add(blob(0.17, 1, seed++, 0.3, 0.4), { pos: [px, ctx.heightAt(px, pz) - 0.01, pz], color: WW.mossDeep, top: WW.moss, rough: 1, zen: 0.5 }); continue; }
      const top = Math.max(ctx.heightAt(px, pz), ctx.heightAt(cx, cz)) + 0.012;
      solid.add(jitter(G.rbox(w - 0.03, 0.08, d - 0.03, 0.02, 1), 0.012, seed++, 4), { pos: [px, top - 0.04, pz], rot: [rrange(r, -0.012, 0.012), rrange(r, -0.04, 0.04), rrange(r, -0.012, 0.012)], flat: true, color: rpick(r, cols), rough: 0.86, zen: 0.5, ao: 0.2, vary: 0.1 });
    }
  }
}

/** Half-buried paving of the old road: flat stones sunk flush into the path. */
export function roadStones(ctx: BoardContext, solid: Sculpt): void {
  const r = mulberry32(6161);
  let seed = 1200;
  // keep the paving clear of the frost-trail so its prints lie on bare earth
  const trail: [number, number][] = [];
  for (const o of ctx.def.objects) if (o.kind === 'trace') for (let i = 0; i < TRACE_LINE.length - 1; i++) for (let k = 0; k < 4; k++) {
    const t = k / 4; trail.push([ctx.wx(o.pos.x) + TRACE_LINE[i][0] * (1 - t) + TRACE_LINE[i + 1][0] * t, ctx.wz(o.pos.y) + TRACE_LINE[i][1] * (1 - t) + TRACE_LINE[i + 1][1] * t]);
  }
  for (let y = 0; y < ctx.H; y++) for (let x = 0; x < ctx.W; x++) {
    if (ctx.kind(x, y) !== 'path') continue;
    const n = 2 + Math.floor(r() * 3);
    for (let i = 0; i < n; i++) {
      const px = ctx.wx(x) + rrange(r, -0.45, 0.45), pz = ctx.wz(y) + rrange(r, -0.45, 0.45);
      const t = ctx.tileAt(px, pz); if (ctx.kind(t.x, t.y) !== 'path') continue;
      const w = rrange(r, 0.2, 0.4);
      if (trail.some(([tx, tz]) => Math.hypot(tx - px, tz - pz) < w * 0.55 + 0.14)) continue;
      solid.add(G.stone(seed++, w, 0.07, w * rrange(r, 0.7, 1.1), 1, 0.14), { pos: [px, ctx.heightAt(px, pz) - 0.008, pz], rot: [0, r() * 6, 0], flat: true, color: rpick(r, [WW.stone, WW.stoneWarm, WW.stoneDark, WW.stoneLight]), rough: 0.88, zen: 0.45, vary: 0.1 });
    }
  }
}

/** Log bridge over the stream on the 'bridge' tile; installs ctx.bridgeHeight. */
export function logBridge(ctx: BoardContext, solid: Sculpt, foliage: Sculpt): void {
  let bx = -1, by = -1;
  for (let y = 0; y < ctx.H; y++) for (let x = 0; x < ctx.W; x++) if (ctx.kind(x, y) === 'bridge') { bx = x; by = y; }
  if (bx < 0) return;
  const r = mulberry32(7171);
  const deckTop = 0.085;
  ctx.bridgeHeight = () => deckTop;
  const cx = ctx.wx(bx), cz = ctx.wz(by);
  solid.push([cx, 0, cz], [0, 0.04, 0]);
  foliage.push([cx, 0, cz], [0, 0.04, 0]);
  const span = 1.84, half = span / 2;
  // stringer logs resting on the banks
  for (const sx of [-0.31, 0.31]) {
    solid.add(G.tube([[sx, deckTop - 0.13, -half], [sx + 0.02, deckTop - 0.11, 0], [sx, deckTop - 0.13, half]], (t) => 0.1 * (1.05 - t * 0.12), 8, 4), { color: WW.bark, top: WW.barkWarm, rough: 0.95, vary: 0.12, ao: 0.2 });
    for (const sz of [-1, 1]) solid.add(G.cyl(0.095, 0.095, 0.012, 8).rotateX(Math.PI / 2), { pos: [sx, deckTop - 0.13, sz * (half - 0.003)], color: PAL.woodLight, top: PAL.woodPale, rough: 0.9 });
  }
  // split-log decking
  const n = 10;
  for (let i = 0; i < n; i++) {
    const z = -half + 0.1 + (i * (span - 0.2)) / (n - 1), end = i === 0 || i === n - 1;
    const g = G.cyl(0.092, 0.092, rrange(r, 0.92, 1.02), 8).rotateZ(Math.PI / 2);
    g.scale(1, 0.5, 1);
    solid.add(g, { pos: [rrange(r, -0.02, 0.02), deckTop - 0.046 - (end ? 0.035 : 0), z], rot: [end ? (i ? 0.25 : -0.25) : rrange(r, -0.03, 0.03), rrange(r, -0.05, 0.05), 0], color: rpick(r, [PAL.wood, WW.barkWarm, PAL.woodGrey, WW.barkWarm]), top: rpick(r, [PAL.woodGrey, WW.barkPale, PAL.woodLight]), rough: 0.92, vary: 0.1, zen: 0.45 });
  }
  // posts and a sagging rope rail on the downstream side
  const posts: V3[] = [];
  for (const sz of [-1, 1]) for (const sx of [-1, 1]) {
    const px = sx * 0.5, pz = sz * (half - 0.18), ph = sx > 0 ? 0.5 : 0.24;
    solid.add(G.plank(0.07, ph + 0.2, 0.07, 9 + sx + sz * 2, 0.008), { pos: [px, deckTop - 0.2 + (ph + 0.2) / 2, pz], rot: [rrange(r, -0.06, 0.06), r(), rrange(r, -0.06, 0.06)], color: PAL.woodDark, top: PAL.woodGrey, rough: 0.95, ao: 0.3 });
    if (sx > 0) posts.push([px, deckTop + ph - 0.05, pz]);
  }
  if (posts.length === 2) solid.add(G.tube([posts[0], [posts[0][0] + 0.02, posts[0][1] - 0.12, 0], posts[1]], 0.014, 5, 6), { color: PAL.linen, rough: 0.95, vary: 0.06 });
  for (let i = 0; i < 3; i++) foliage.add(blob(rrange(r, 0.08, 0.12), 1, 70 + i, 0.4, 0.4), { pos: [rpick(r, [-0.33, 0.33]), deckTop - 0.03, rrange(r, -0.8, 0.8)], color: WW.mossDeep, top: WW.moss, rough: 1, zen: 0.5 });
  solid.pop(); foliage.pop();
  // footing stones on both banks
  for (const sz of [-1, 1]) for (let i = 0; i < 3; i++) {
    const px = cx + (i - 1) * 0.42 + rrange(r, -0.05, 0.05), pz = cz + sz * (half + 0.02);
    solid.add(G.stone(90 + i + sz, 0.34, 0.16, 0.26, 1, 0.16), { pos: [px, Math.max(ctx.heightAt(px, pz), -0.1) + 0.0, pz], rot: [0, r() * 6, 0], flat: true, color: rpick(r, STONES), top: WW.stoneLight, rough: 0.9, zen: 0.5, vary: 0.08 });
  }
}

/** an arching, creased, saw-edged frond (rises along +y and bows over towards +z) */
function frond(len: number, width: number, curl: number): THREE.BufferGeometry {
  const pos: number[] = [], idx: number[] = [];
  const n = 6;
  for (let i = 0; i <= n; i++) {
    const t = i / n, y = len * (t - 0.3 * t * t * t), z = curl * len * t * t;
    const w = width * 0.5 * Math.sin(Math.PI * Math.pow(0.08 + 0.92 * t, 0.8)) * (i % 2 ? 1 : 0.66);
    pos.push(-w, y - w * 0.3, z - w * 0.12, 0, y, z, w, y - w * 0.3, z - w * 0.12);
    if (i < n) { const b = i * 3; idx.push(b, b + 1, b + 3, b + 1, b + 4, b + 3, b + 1, b + 2, b + 4, b + 2, b + 5, b + 4); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Instanced bracken ferns, thickest by trees, rocks and the stream. */
export function ferns(ctx: BoardContext, info: ForestInfo, count = 380): THREE.InstancedMesh {
  const n = Math.round(count * ctx.stage.quality.density);
  const tuft = new Sculpt(6);
  const tr = mulberry32(19);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 4 + tr() * 0.5, inner = i >= 5;
    tuft.add(frond(rrange(tr, 0.22, 0.3) * (inner ? 0.8 : 1), rrange(tr, 0.075, 0.1), inner ? rrange(tr, 0.3, 0.5) : rrange(tr, 0.75, 1.15)), { pos: [Math.cos(a) * 0.015, 0, Math.sin(a) * 0.015], rot: [0, -a + Math.PI / 2, 0], color: '#7c7c7c', top: '#ffffff', rough: 0.9, zen: 0, vary: 0.04 });
  }
  const geo = tuft.build();
  { const nrm = geo.attributes.normal as THREE.BufferAttribute; for (let i = 0; i < nrm.count; i++) nrm.setXYZ(i, nrm.getX(i) * 0.3, 1, nrm.getZ(i) * 0.3); }
  const mesh = new THREE.InstancedMesh(geo, painted({ wind: 0.16, doubleSide: true, grain: 0.1, noFlip: true }), n);
  const cols = [WW.mossLight, WW.oliveLight, WW.tealMid, WW.moss, WW.olive, WW.tealLight].map((c) => new THREE.Color(c));
  const r = mulberry32(2718);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const ok = new Set<TerrainKind>(['ground', 'tree', 'rock', 'rough', 'garden']);
  let k = 0, guard = 0;
  while (k < n && guard++ < n * 60) {
    const wx = (r() - 0.5) * ctx.W, wz = (r() - 0.5) * ctx.H;
    const t = ctx.tileAt(wx, wz), kind = ctx.kind(t.x, t.y);
    if (!ok.has(kind) || !info.clear(wx, wz, 0.43)) continue;
    const h = ctx.heightAt(wx, wz);
    if (h < -0.04) continue;
    const bank = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).some(([dx, dy]) => ctx.kind(t.x + dx, t.y + dy) === 'water') ? 0.6 : 0;
    const want = Math.max(info.treeProx(wx, wz), kind === 'rock' ? 0.8 : 0, bank) * 0.85 + 0.1;
    if (r() > want) continue;
    p.set(wx, h - 0.01, wz); q.setFromAxisAngle(up, r() * Math.PI * 2);
    const s = rrange(r, 0.6, 1.15);
    sc.set(s, s * rrange(r, 0.8, 1.15), s);
    mesh.setMatrixAt(k, m4.compose(p, q, sc));
    mesh.setColorAt(k, cols[Math.floor(r() * cols.length)].clone().multiplyScalar(rrange(r, 0.85, 1.1)));
    k++;
  }
  mesh.count = k;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.receiveShadow = true; mesh.castShadow = false; mesh.frustumCulled = false; mesh.name = 'ferns';
  ctx.group.add(mesh);
  return mesh;
}

/** Instanced fallen leaves scattered flat over the floor (amber, rust and tired olive). */
export function leafLitter(ctx: BoardContext, info: ForestInfo, count = 1500): THREE.InstancedMesh {
  const n = Math.round(count * ctx.stage.quality.density);
  const s = new Sculpt(8);
  const leaf = new THREE.BufferGeometry();
  leaf.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -0.05, 0.028, 0.008, 0, 0, 0, 0.05, -0.028, 0.008, 0], 3));
  leaf.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
  leaf.setIndex([0, 2, 1, 0, 3, 2]);
  s.add(leaf, { color: '#ffffff', rough: 0.9, zen: 0, vary: 0 });
  const mesh = new THREE.InstancedMesh(s.build(), painted({ doubleSide: true, grain: 0.1, noFlip: true }), n);
  const cols = [WW.amber, WW.gold, WW.rust, WW.russet, '#6b5a30', '#7c6a3a', WW.amber].map((c) => new THREE.Color(c));
  const r: Rng = mulberry32(1618);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3(), e = new THREE.Euler();
  const ok = new Set<TerrainKind>(['ground', 'tree', 'rock', 'rough', 'garden', 'path', 'floor', 'stairs']);
  let k = 0, guard = 0;
  while (k < n && guard++ < n * 40) {
    const wx = (r() - 0.5) * ctx.W, wz = (r() - 0.5) * ctx.H;
    const t = ctx.tileAt(wx, wz), kind = ctx.kind(t.x, t.y);
    if (!ok.has(kind)) continue;
    const prox = info.treeProx(wx, wz), patch = fbm(wx * 1.4 + 40, wz * 1.4 + 11, 2, 3);
    if (r() > 0.08 + prox * 0.6 + smooth(0.5, 0.75, patch) * 0.4 + (kind === 'rough' ? 0.5 : 0)) continue;
    const h = ctx.heightAt(wx, wz);
    if (h < -0.03) continue;
    p.set(wx, h + 0.012, wz); e.set(rrange(r, -0.25, 0.25), r() * 6.283, rrange(r, -0.25, 0.25)); q.setFromEuler(e);
    const sz = rrange(r, 0.7, 1.4);
    sc.set(sz, sz, sz);
    mesh.setMatrixAt(k, m4.compose(p, q, sc));
    mesh.setColorAt(k, cols[Math.floor(r() * cols.length)].clone().multiplyScalar(rrange(r, 0.7, 1.0)));
    k++;
  }
  mesh.count = k;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.receiveShadow = true; mesh.castShadow = false; mesh.frustumCulled = false; mesh.name = 'leaf-litter';
  ctx.group.add(mesh);
  return mesh;
}
