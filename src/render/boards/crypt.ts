import * as THREE from 'three';
import type { BoardDef, ObjectKind } from '../../engine/types';
import type { Stage } from '../core/stage';
import { BoardContext, type BoardView, type ObjectFactory, type ObjectView, type RegionView } from './context';
import { buildSlab } from './terrain';
import { buildObjects, easeOutBack, easeOutBounce } from './interactives';
import { G, Sculpt, type V3 } from '../kit/geo';
import { painted } from '../kit/materials';
import { fbm, mulberry32, smooth, vnoise } from '../kit/noise';
import { loopParticles, type LoopParticles } from '../kit/ambient';
import { softDisc } from '../kit/textures';
import {
  ANIM, AnimSculpt, assembling, chamferBox, makeLight, makePool, rr,
  type Assembling, type CryptEnv, type CryptHooks, type Dresser, type LightHandle, type PoolHandle,
} from './cryptKit';
import { CRYPT_FACTORIES } from './cryptObjects';
import { dressCrypt } from './cryptDressing';

/**
 * Board C — The Forgotten Lantern Crypt.
 * A dungeon diorama of low, chunky cut-stone walls (so the table-side camera always sees into the rooms)
 * whose chambers lie under dark slate covers until the party opens them — then the flagstones flip into place
 * in a ripple from the doorway, the walls rise, the furniture drops in and the lights come up.
 */

// timeline of a room reveal (seconds)
const T = { slab: 0.05, slabSpan: 0.85, slabDur: 0.55, wall: 0.45, wallSpan: 0.8, wallDur: 0.62, prop: 1.15, propSpan: 0.5, propDur: 0.62, lightA: 1.45, lightB: 2.4, end: 2.6 };

const FLOOR_TONES = ['#8f9097', '#86878f', '#999aa0', '#7f8089', '#8b8c93'];
const FACE_TONES = ['#7b7c84', '#83848b', '#74757e', '#87888e'];
const CAP_TONES = ['#989aa1', '#a0a2a8', '#90929a'];
const DX = [0, 0, 1, -1], DY = [1, -1, 0, 0]; // S, N, E, W
const FACE_D = 0.26;

interface RoomView { v: ObjectView; at: number; baseY: number; style: 'rise' | 'drop' | 'none'; k: number }
interface Room {
  id: string; index: number; hidden: boolean;
  open: [number, number][]; owned: [number, number][];
  ex: number; ez: number; dmax: number;
  solid: AnimSculpt; cloth: AnimSculpt; cover: AnimSculpt | null;
  asm: Assembling; asmCloth: Assembling; asmCover: Assembling | null;
  meshes: THREE.Mesh[]; coverMesh: THREE.Object3D | null; rockCover: boolean;
  extras: { o: THREE.Object3D; fade?: (k: number, time: number) => void }[];
  lights: { h: LightHandle; base: number }[]; pools: { h: PoolHandle; base: number }[];
  motes: LoopParticles | null;
  light: number; t: number; state: 'hidden' | 'revealing' | 'shown';
  views: RoomView[];
  view: RegionView;
}

export function buildCrypt(def: BoardDef, stage: Stage): BoardView {
  const ctx = new BoardContext(def, stage, 303);
  const { W, H } = ctx;
  const hw = W / 2, hd = H / 2;
  const r = mulberry32(7717);
  const pick = <A>(arr: readonly A[]): A => arr[Math.floor(r() * arr.length) % arr.length];
  let seedN = 1;

  // ───────────── layout analysis ─────────────
  const inB = (x: number, y: number) => ctx.inBounds(x, y);
  const isOpen = (x: number, y: number) => { if (!inB(x, y)) return false; const k = ctx.kind(x, y); return k !== 'wall' && k !== 'void'; };
  const top = (x: number, y: number) => ctx.tileTop(x, y);
  const roomOfOpen = (x: number, y: number): number => {
    for (let i = 0; i < def.regions.length; i++) for (const rc of def.regions[i].rects) if (x >= rc.x && y >= rc.y && x < rc.x + rc.w && y < rc.y + rc.h) return i;
    return 0;
  };
  const owner = new Int8Array(W * H).fill(-1);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (isOpen(x, y)) { owner[y * W + x] = roomOfOpen(x, y); continue; }
    let best = 99;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (isOpen(x + dx, y + dy)) best = Math.min(best, roomOfOpen(x + dx, y + dy));
    owner[y * W + x] = best === 99 ? -1 : best;
  }
  const own = (x: number, y: number) => (inB(x, y) ? owner[y * W + x] : -1);
  const built = (x: number, y: number) => inB(x, y) && !isOpen(x, y) && owner[y * W + x] >= 0;
  const isRock = (x: number, y: number) => inB(x, y) && !isOpen(x, y) && owner[y * W + x] < 0;

  // wall heights: walls that stand south of a room are kept low so the camera sees the floor behind them
  const PIER: Record<string, number> = { '8,7': 1.42, '11,7': 1.42, '8,11': 0.8, '11,11': 0.8, '5,8': 0.86, '14,8': 0.86, '5,10': 0.4, '14,10': 0.4 };
  const wallH = new Float32Array(W * H);
  const hasFace = (x: number, y: number, d: number) => built(x, y) && isOpen(x + DX[d], y + DY[d]);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!built(x, y)) continue;
    const n = isOpen(x, y - 1), s = isOpen(x, y + 1);
    let h = n && s ? 0.5 : n ? 0.34 : 0.62;
    if (!n && !s && !isOpen(x - 1, y) && !isOpen(x + 1, y)) h = y >= H - 1 ? 0.5 : 0.74; // corner piers
    wallH[y * W + x] = PIER[`${x},${y}`] ?? h;
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!built(x, y) || PIER[`${x},${y}`] || wallH[y * W + x] > 0.36) continue;
    const a = built(x - 1, y) ? wallH[y * W + x - 1] : 0, b = built(x + 1, y) ? wallH[y * W + x + 1] : 0;
    if (a >= 0.5 && b >= 0.5) wallH[y * W + x] = 0.5;
  }
  const wallHeight = (x: number, y: number) => (built(x, y) ? wallH[y * W + x] : 0);

  // ───────────── rooms ─────────────
  const ENTRANCE: Record<string, [number, number]> = { entry: [0, 8], gallery: [0, 3.5], west: [-4.5, 1.5], east: [4.5, 1.5], secret: [-7.5, 3.5], boss: [0, -0.5] };
  const rooms: Room[] = def.regions.map((rd, index) => {
    const e = ENTRANCE[rd.id] ?? [0, 0];
    const room: Room = {
      id: rd.id, index, hidden: rd.hidden, open: [], owned: [], ex: e[0], ez: e[1], dmax: 1,
      solid: new AnimSculpt(100 + index), cloth: new AnimSculpt(200 + index), cover: null,
      asm: assembling(), asmCloth: assembling({ doubleSide: true }), asmCover: null,
      meshes: [], coverMesh: null, rockCover: rd.id === 'secret',
      extras: [], lights: [], pools: [], motes: null, light: rd.hidden ? 0 : 1, t: 0, state: rd.hidden ? 'hidden' : 'shown', views: [],
      view: null as unknown as RegionView,
    };
    return room;
  });
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const o = owner[y * W + x];
    if (o < 0) continue;
    rooms[o].owned.push([x, y]);
    if (isOpen(x, y)) rooms[o].open.push([x, y]);
  }
  for (const room of rooms) for (const [x, y] of room.owned) room.dmax = Math.max(room.dmax, Math.hypot(ctx.wx(x) - room.ex, ctx.wz(y) - room.ez) + 0.7);
  const roomById = (id: string) => rooms.find((q) => q.id === id) ?? rooms[0];
  const dn = (room: Room, x: number, z: number) => Math.min(1, Math.hypot(x - room.ex, z - room.ez) / room.dmax);
  const slabT = (room: Room, x: number, z: number) => T.slab + T.slabSpan * dn(room, x, z);
  const wallT = (room: Room, x: number, z: number) => T.wall + T.wallSpan * dn(room, x, z);
  const propT = (room: Room, x: number, z: number) => T.prop + T.propSpan * dn(room, x, z);
  const riseUnit = (room: Room, pivot: V3, fn: (s: Sculpt) => void) => room.solid.unit(ANIM.wall, pivot, wallT(room, pivot[0], pivot[2]), T.wallDur, fn);

  // a whisper of neutral fill so stone reads blue-grey (not ink) between the pools of firelight
  ctx.group.add(new THREE.HemisphereLight('#c9c6c4', '#4a433e', 0.4));
  // and the table's candle-glow from the player's side, so the faces turned to the camera are never ink-black
  const front = new THREE.DirectionalLight('#ffd2a0', 0.55);
  front.position.set(1.5, 5, 12); front.target.position.set(0, 0, 0);
  ctx.group.add(front, front.target);

  // ───────────── bedrock ─────────────
  const rockH = (x: number, z: number): number => {
    const e = Math.min(hw - Math.abs(x), hd - Math.abs(z));
    const n = fbm(x * 0.62 + 3.1, z * 0.62 + 7.7, 1, 3);
    let h = 0.34 + n * 0.62;
    h = Math.floor(h / 0.12) * 0.12 * 0.65 + h * 0.35 + (vnoise(x * 2.7, z * 2.7, 4) - 0.5) * 0.07;
    return h * (0.5 + 0.5 * smooth(-0.1, 1.5, e));
  };
  const rockField = (inSet: (x: number, y: number) => boolean, edgeSides: boolean, name: string): THREE.Mesh => {
    const res = 3, pos: number[] = [];
    const jx = (i: number, j: number) => (i % res === 0 ? 0 : (vnoise(i * 1.7, j * 2.3, 9) - 0.5) * 0.16);
    const jz = (i: number, j: number) => (j % res === 0 ? 0 : (vnoise(i * 2.1, j * 1.3, 5) - 0.5) * 0.16);
    const vx = (i: number, j: number) => i / res - hw + jx(i, j), vz = (i: number, j: number) => j / res - hd + jz(i, j);
    const P = (i: number, j: number): V3 => { const x = vx(i, j), z = vz(i, j); return [x, rockH(x, z), z]; };
    const tri = (a: V3, b: V3, c: V3) => pos.push(...a, ...b, ...c);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (!inSet(x, y)) continue;
      for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) {
        const I = x * res + i, J = y * res + j;
        const a = P(I, J), b = P(I + 1, J), c = P(I, J + 1), d = P(I + 1, J + 1);
        if ((I + J) % 2) { tri(a, c, b); tri(b, c, d); } else { tri(a, c, d); tri(a, d, b); }
      }
      // skirts where the rock mass ends
      const side = (x0: number, y0: number, x1: number, y1: number) => {
        for (let k = 0; k < res; k++) {
          const I0 = x0 * res + (x1 - x0) * k, J0 = y0 * res + (y1 - y0) * k, I1 = x0 * res + (x1 - x0) * (k + 1), J1 = y0 * res + (y1 - y0) * (k + 1);
          const a = P(I0, J0), b = P(I1, J1);
          tri(a, [a[0], 0, a[2]], b); tri(b, [a[0], 0, a[2]], [b[0], 0, b[2]]);
        }
      };
      const need = (nx: number, ny: number) => (inB(nx, ny) ? !inSet(nx, ny) : edgeSides);
      if (need(x, y + 1)) side(x, y + 1, x + 1, y + 1);
      if (need(x, y - 1)) side(x + 1, y, x, y);
      if (need(x + 1, y)) side(x + 1, y + 1, x + 1, y);
      if (need(x - 1, y)) side(x, y, x, y + 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    const n = pos.length / 3, col = new Float32Array(n * 3), mat = new Float32Array(n * 3);
    const nrm = g.attributes.normal as THREE.BufferAttribute;
    const cA = new THREE.Color('#5d6272'), cB = new THREE.Color('#3d4250'), cC = new THREE.Color('#727788'), c = new THREE.Color();
    for (let f = 0; f < n; f += 3) {
      const cx = (pos[f * 3] + pos[f * 3 + 3] + pos[f * 3 + 6]) / 3, cy = (pos[f * 3 + 1] + pos[f * 3 + 4] + pos[f * 3 + 7]) / 3, cz = (pos[f * 3 + 2] + pos[f * 3 + 5] + pos[f * 3 + 8]) / 3;
      const up = nrm.getY(f);
      const strata = vnoise(cy * 14 + vnoise(cx, cz) * 3, cx * 0.4, cz * 0.4);
      c.copy(cB).lerp(cA, smooth(0.3, 0.95, up)).lerp(cC, smooth(0.6, 0.9, strata) * 0.5 * up);
      const f2 = 0.82 + vnoise(cx * 3.3, cz * 3.3, 2) * 0.36;
      for (let k = 0; k < 3; k++) { col[(f + k) * 3] = c.r * f2; col[(f + k) * 3 + 1] = c.g * f2; col[(f + k) * 3 + 2] = c.b * f2; mat[(f + k) * 3] = 0.93; }
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aMat', new THREE.BufferAttribute(mat, 3));
    const m = new THREE.Mesh(g, painted({ grain: 0.2, grainScale: 1.3 }));
    m.castShadow = true; m.receiveShadow = true; m.name = name;
    return m;
  };
  ctx.group.add(rockField(isRock, false, 'crypt-bedrock'));

  // mortar bed under everything + the diorama base
  {
    const bed = new Sculpt(5);
    bed.add(G.box(W - 0.02, 0.07, H - 0.02), { pos: [0, -0.025, 0], color: '#1b1d25', rough: 0.95, zen: 0.1, vary: 0 });
    ctx.group.add(bed.mesh(painted(), 'crypt-bed'));
  }
  const secretIdx = rooms.findIndex((q) => q.rockCover);
  buildSlab(ctx, {
    stoneSides: true,
    topAt: (x, z) => {
      const t = ctx.tileAt(x, z); const tx = Math.min(W - 1, Math.max(0, t.x)), ty = Math.min(H - 1, Math.max(0, t.y));
      if (isRock(tx, ty)) return rockH(x, z) - 0.01;
      if (own(tx, ty) === secretIdx) return 0.26;
      if (built(tx, ty)) return wallH[ty * W + tx] - 0.1;
      return 0.0;
    },
  });

  // ───────────── flagstone floors ─────────────
  const slabAxis = () => Math.floor(r() * 4);
  for (const room of rooms) {
    const C2 = W * 2;
    const cells = new Set<number>(), used = new Set<number>();
    for (const [x, y] of room.open) for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) cells.add((y * 2 + j) * C2 + x * 2 + i);
    const big = room.id === 'boss';
    const sizes: [number, number][] = big
      ? [[4, 3], [3, 4], [4, 2], [3, 3], [2, 4], [3, 2], [2, 3], [2, 2], [3, 2], [2, 2], [2, 1], [1, 2], [1, 1]]
      : [[3, 2], [2, 3], [2, 2], [2, 2], [3, 3], [4, 2], [2, 2], [3, 2], [2, 1], [1, 2], [2, 2], [1, 1]];
    const elevOf = (cx: number, cy: number) => ctx.elev(cx >> 1, cy >> 1);
    const fits = (cx: number, cy: number, w: number, h: number) => {
      const e = elevOf(cx, cy);
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const k = (cy + j) * C2 + cx + i; if (!cells.has(k) || used.has(k) || elevOf(cx + i, cy + j) !== e) return false; }
      return true;
    };
    for (let cy = 0; cy < H * 2; cy++) for (let cx = 0; cx < C2; cx++) {
      const k0 = cy * C2 + cx;
      if (!cells.has(k0) || used.has(k0)) continue;
      let w = 1, h = 1;
      const start = Math.floor(r() * (sizes.length - 3));
      for (let t = start; t < sizes.length; t++) if (fits(cx, cy, sizes[t][0], sizes[t][1])) { [w, h] = sizes[t]; break; }
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) used.add((cy + j) * C2 + cx + i);
      const sw = w * 0.5, sd = h * 0.5, x = cx * 0.5 - hw + sw / 2, z = cy * 0.5 - hd + sd / 2;
      const yTop = ctx.elev(cx >> 1, cy >> 1) * 0.3 + 0.06 - r() * 0.007;
      const roll = r();
      const tone = roll < 0.05 ? '#7c7c84' : roll < 0.08 ? '#8b8f86' : pick(FLOOR_TONES);
      const rough = roll < 0.05 ? 0.5 : 0.8;
      const seed = seedN++;
      room.solid.unit(ANIM.slab, [x, yTop - 0.04, z], slabT(room, x, z), T.slabDur, (s) => {
        const o = { color: tone, rough, flat: true, vary: 0.07, zen: 0.3 };
        if (w >= 2 && h >= 2 && r() < 0.13) {
          // cracked slab: two pieces along a kinked break
          const a = rr(r, -0.25, 0.25) * sd, b = rr(r, -0.25, 0.25) * sd, kx = rr(r, -0.2, 0.2) * sw, kz = (a + b) / 2 + rr(r, -0.12, 0.12) * sd, gp = 0.014;
          const x0 = -sw / 2 + 0.012, x1 = sw / 2 - 0.012, z0 = -sd / 2 + 0.012, z1 = sd / 2 - 0.012;
          const p1: [number, number][] = [[x0, z0], [x1, z0], [x1, b - gp], [kx, kz - gp], [x0, a - gp]];
          const p2: [number, number][] = [[x0, a + gp], [kx, kz + gp], [x1, b + gp], [x1, z1], [x0, z1]];
          s.add(G.extrude(p1, 0.08, 0.01).rotateX(Math.PI / 2), { pos: [x, yTop - 0.04, z], ...o });
          s.add(G.extrude(p2, 0.08, 0.01).rotateX(Math.PI / 2), { pos: [x, yTop - 0.045 - r() * 0.006, z], rot: [rr(r, -0.012, 0.012), 0, 0], ...o });
        } else {
          s.add(chamferBox(sw - 0.022, 0.08, sd - 0.022, 0.012, seed, 2.5), { pos: [x, yTop - 0.04, z], rot: [rr(r, -0.006, 0.006), 0, rr(r, -0.006, 0.006)], ...o });
        }
      }, slabAxis());
    }
  }

  // ───────────── masonry ─────────────
  /** one face of coursed blocks along a line. `emit` decides which sculpt / animation unit a block joins. */
  const faceRun = (emit: (pivot: V3, fn: (s: Sculpt) => void) => void, axis: 'x' | 'z', a: number, b: number, plane: number, inward: number, y0: number, h: number, gaps: [number, number][] = [], depth = FACE_D): void => {
    const n = Math.max(1, Math.round(h / 0.215)), ch = h / n;
    for (let c = 0; c < n; c++) {
      const topC = c === n - 1;
      const dep = depth + (c === 0 && n >= 3 ? 0.025 : 0);
      let p = a;
      let first = true;
      while (p < b - 0.01) {
        let lim = b;
        if (!topC && gaps.length) {
          for (let pass = 0; pass < 2; pass++) for (const [g0, g1] of gaps) if (p >= g0 - 0.01 && p < g1) p = g1;
          for (const [g0] of gaps) if (g0 > p && g0 < lim) lim = g0;
        }
        if (p >= b - 0.01) break;
        let len = first ? rr(r, 0.22, 0.6) : rr(r, 0.4, 0.74);
        first = false;
        if (lim - (p + len) < 0.24) len = lim - p;
        const s0 = p, s1 = p + len;
        p = s1;
        if (s1 - s0 < 0.05) continue;
        const L = s1 - s0, mid = (s0 + s1) / 2;
        const hh = ch - 0.012 + (topC ? rr(r, -0.012, 0.014) : 0);
        const inset = r() * 0.014;
        const cy = y0 + c * ch + hh / 2 + 0.004;
        const perp = plane + inward * (dep / 2 + inset - (c === 0 && n >= 3 ? 0.025 : 0));
        const pos: V3 = axis === 'x' ? [mid, cy, perp] : [perp, cy, mid];
        const seed = seedN++;
        const roll = r();
        const color = topC ? pick(CAP_TONES) : roll < 0.07 ? '#8a847b' : roll < 0.14 ? '#6f6f78' : pick(FACE_TONES);
        emit(pos, (s) => s.add(axis === 'x' ? chamferBox(L - 0.016, hh, dep, 0.024, seed, 3) : chamferBox(dep, hh, L - 0.016, 0.024, seed, 3), { pos, color, flat: true, rough: 0.86, vary: 0.06, zen: 0.42, ao: c === 0 ? 0.22 : 0.08 }));
      }
    }
  };
  /** capstones paving the whole top of a tile-sized mass (piers and corner blocks) */
  const capTile = (emit: (pivot: V3, fn: (s: Sculpt) => void) => void, cx: number, cz: number, y: number, size = 1.0): void => {
    const sx = rr(r, -0.12, 0.12) * size, sz = rr(r, -0.12, 0.12) * size, hs = size / 2;
    const quads: [number, number, number, number][] = [[-hs, -hs, sx, sz], [sx, -hs, hs, sz], [-hs, sz, sx, hs], [sx, sz, hs, hs]];
    for (const [x0, z0, x1, z1] of quads) {
      const pos: V3 = [cx + (x0 + x1) / 2, y - 0.055 + rr(r, -0.008, 0.01), cz + (z0 + z1) / 2];
      const seed = seedN++;
      emit(pos, (s) => s.add(chamferBox(x1 - x0 - 0.014, 0.13, z1 - z0 - 0.014, 0.026, seed, 3), { pos, color: pick(CAP_TONES), flat: true, rough: 0.86, vary: 0.06, zen: 0.42 }));
    }
  };

  // niches cut into south-facing wall faces
  const NICHES: Record<string, 'skull' | 'urn' | 'dark'> = {
    '1,7': 'skull', '2,7': 'urn', '4,7': 'skull', '16,7': 'urn', '17,7': 'skull', '18,7': 'urn',
    '6,0': 'skull', '8,0': 'urn', '11,0': 'urn', '13,0': 'skull', '7,11': 'dark', '12,11': 'dark',
  };

  for (const room of rooms) {
    const emit = (pivot: V3, fn: (s: Sculpt) => void) => riseUnit(room, pivot, fn);
    const mine = (x: number, y: number) => built(x, y) && owner[y * W + x] === room.index;
    // horizontal faces (S then N)
    for (const d of [0, 1]) for (let y = 0; y < H; y++) {
      let x = 0;
      while (x < W) {
        if (!(mine(x, y) && hasFace(x, y, d))) { x++; continue; }
        const h = wallH[y * W + x];
        let x1 = x;
        while (x1 + 1 < W && mine(x1 + 1, y) && hasFace(x1 + 1, y, d) && wallH[y * W + x1 + 1] === h) x1++;
        let a = ctx.wx(x) - 0.5, b = ctx.wx(x1) + 0.5;
        const concave = (nx: number) => !isOpen(nx, y) && !isOpen(nx, y + DY[d]) && !hasFace(nx, y, d);
        if (concave(x - 1)) a -= FACE_D;
        if (concave(x1 + 1)) b += FACE_D;
        const plane = ctx.wz(y) + (d === 0 ? 0.5 : -0.5);
        const gaps: [number, number][] = [];
        if (d === 0) for (let gx = x; gx <= x1; gx++) if (NICHES[`${gx},${y}`]) gaps.push([ctx.wx(gx) - 0.19, ctx.wx(gx) + 0.19]);
        faceRun(emit, 'x', a, b, plane, d === 0 ? -1 : 1, 0.02, h - 0.02, gaps);
        x = x1 + 1;
      }
    }
    // vertical faces (E then W)
    for (const d of [2, 3]) for (let x = 0; x < W; x++) {
      let y = 0;
      while (y < H) {
        if (!(mine(x, y) && hasFace(x, y, d))) { y++; continue; }
        const h = wallH[y * W + x];
        let y1 = y;
        while (y1 + 1 < H && mine(x, y1 + 1) && hasFace(x, y1 + 1, d) && wallH[(y1 + 1) * W + x] === h) y1++;
        let a = ctx.wz(y) - 0.5, b = ctx.wz(y1) + 0.5;
        if (hasFace(x, y, 1)) a += FACE_D;
        if (hasFace(x, y1, 0)) b -= FACE_D;
        const plane = ctx.wx(x) + (d === 2 ? 0.5 : -0.5);
        if (b - a > 0.1) faceRun(emit, 'z', a, b, plane, d === 2 ? -1 : 1, 0.02, h - 0.02);
        y = y1 + 1;
      }
    }
    // where a wall stands taller than the masonry beside it (piers, housings, the board edge) the step is faced too
    for (const [x, y] of room.owned) {
      if (!built(x, y)) continue;
      const h = wallH[y * W + x], cx = ctx.wx(x), cz = ctx.wz(y);
      for (let d = 0; d < 4; d++) {
        const nx = x + DX[d], ny = y + DY[d];
        if (isOpen(nx, ny)) continue;
        const nh = !inB(nx, ny) ? h - 0.2 : built(nx, ny) ? wallH[ny * W + nx] : 0.2;
        if (h - nh < 0.09) continue;
        if (d < 2) faceRun(emit, 'x', cx - 0.5, cx + 0.5, cz + (d === 0 ? 0.5 : -0.5), d === 0 ? -1 : 1, nh, h - nh);
        else faceRun(emit, 'z', cz - 0.5, cz + 0.5, cx + (d === 2 ? 0.5 : -0.5), d === 2 ? -1 : 1, nh, h - nh);
      }
    }
    // cores, rubble fill, caps and niche contents
    for (const [x, y] of room.owned) {
      if (!built(x, y)) continue;
      const h = wallH[y * W + x], cx = ctx.wx(x), cz = ctx.wz(y);
      const f = [0, 1, 2, 3].map((d) => hasFace(x, y, d));
      const nFaces = f.filter(Boolean).length;
      const x0 = -0.5 + (f[3] ? 0.07 : 0), x1 = 0.5 - (f[2] ? 0.07 : 0), z0 = -0.5 + (f[1] ? 0.07 : 0), z1 = 0.5 - (f[0] ? 0.07 : 0);
      const niche = f[0] ? NICHES[`${x},${y}`] : undefined;
      const full = nFaces === 0 || PIER[`${x},${y}`] !== undefined;
      const coreTop = full ? h - 0.1 : h - 0.075;
      emit([cx, 0, cz], (s) => {
        if (niche) {
          // leave the niche hollow: core in three pieces
          const zb = 0.5 - 0.23;
          s.add(G.box(x1 - x0, coreTop, zb - z0), { pos: [cx + (x0 + x1) / 2, coreTop / 2, cz + (z0 + zb) / 2], color: '#454956', rough: 0.95, zen: 0.25, vary: 0.03 });
          s.add(G.box(0.4, 0.02, 0.24), { pos: [cx, 0.03, cz + 0.38], color: '#4c5160', rough: 0.9, vary: 0 });
        } else {
          s.add(G.box(x1 - x0, coreTop, z1 - z0), { pos: [cx + (x0 + x1) / 2, coreTop / 2, cz + (z0 + z1) / 2], color: '#454956', rough: 0.95, zen: 0.25, vary: 0.03 });
        }
      });
      if (full) capTile(emit, cx, cz, h + (nFaces === 0 ? 0 : 0.02), nFaces === 0 ? 1.0 : 1.07);
      else {
        // rubble core showing between the facing stones, like a sectioned wall
        const ix0 = -0.5 + (f[3] ? FACE_D : 0), ix1 = 0.5 - (f[2] ? FACE_D : 0), iz0 = -0.5 + (f[1] ? FACE_D : 0), iz1 = 0.5 - (f[0] ? FACE_D : 0);
        // hearting stones laid between the facing courses: big flat pieces, a touch lower and darker than the caps
        emit([cx, 0, cz], (s) => {
          const wx_ = ix1 - ix0, wz_ = iz1 - iz0, alongX = wx_ >= wz_;
          const cuts: number[] = [0];
          const span = alongX ? wx_ : wz_;
          let p = 0;
          while (p < span - 0.01) { let len = rr(r, 0.3, 0.56); if (span - (p + len) < 0.2) len = span - p; p += len; cuts.push(p); }
          for (let i = 0; i + 1 < cuts.length; i++) {
            const a = cuts[i], b = cuts[i + 1], m = (a + b) / 2, L = b - a - 0.012;
            const hh = 0.1 + rr(r, -0.012, 0.012);
            const pos: V3 = alongX ? [cx + ix0 + m, coreTop + 0.062 - hh / 2 - r() * 0.012, cz + (iz0 + iz1) / 2] : [cx + (ix0 + ix1) / 2, coreTop + 0.062 - hh / 2 - r() * 0.012, cz + iz0 + m];
            s.add(alongX ? chamferBox(L, hh, wz_ - 0.012, 0.022, seedN++, 3.5) : chamferBox(wx_ - 0.012, hh, L, 0.022, seedN++, 3.5), { pos, rot: [rr(r, -0.012, 0.012), 0, rr(r, -0.012, 0.012)], color: pick(['#86858b', '#7e7d84', '#8c8b8f', '#787780']), flat: true, rough: 0.9, vary: 0.06, zen: 0.42 });
          }
          if (r() < 0.22) s.add(G.stone(seedN++, 0.15, 0.08, 0.12, 0, 0.25), { pos: [cx + rr(r, ix0 + 0.08, ix1 - 0.08), coreTop + 0.07, cz + rr(r, iz0 + 0.08, iz1 - 0.08)], rot: [0, r() * 6.3, 0], flat: true, color: '#7b7a82', rough: 0.92, vary: 0.08, zen: 0.45 });
        });
      }
      if (niche) {
        const zf = cz + 0.5, ny = 0.04;
        emit([cx, 0, zf - 0.1], (s) => {
          // dark back, side jamb stones and a little arch
          s.add(G.box(0.4, h - 0.2, 0.03), { pos: [cx, (h - 0.2) / 2 + 0.02, zf - 0.225], color: '#20232c', rough: 0.95, zen: 0.1, vary: 0 });
          for (const sx of [-1, 1]) s.add(chamferBox(0.05, h - 0.24, 0.2, 0.012, seedN++, 1), { pos: [cx + sx * 0.2, (h - 0.24) / 2 + 0.02, zf - 0.11], color: '#a09fa3', flat: true, rough: 0.85 });
          if (niche === 'skull') {
            s.add(G.sphere(0.058, 9, 7), { pos: [cx, ny + 0.075, zf - 0.11], scale: [1, 0.95, 1.1], color: '#d8cfb8', rough: 0.7, zen: 0.4 });
            s.add(G.box(0.07, 0.04, 0.06), { pos: [cx, ny + 0.025, zf - 0.085], color: '#c9bfa6', rough: 0.7 });
            for (const sx of [-1, 1]) s.add(G.sphere(0.016, 6, 5), { pos: [cx + sx * 0.024, ny + 0.078, zf - 0.052], color: '#1a1614', rough: 0.9, vary: 0 });
            s.add(G.cyl(0.012, 0.014, 0.05, 6), { pos: [cx + 0.12, ny + 0.03, zf - 0.07], color: '#e6dcc0', rough: 0.6 });
          } else if (niche === 'urn') {
            s.add(G.lathe([[0.03, 0], [0.06, 0.03], [0.075, 0.09], [0.055, 0.15], [0.03, 0.17], [0.04, 0.2]], 9), { pos: [cx, ny, zf - 0.11], color: '#7d5a44', top: '#96705a', rough: 0.7, vary: 0.06 });
            s.add(G.torus(0.062, 0.008, 4, 10).rotateX(Math.PI / 2), { pos: [cx, ny + 0.1, zf - 0.11], color: '#b08d4a', metal: 0.75, rough: 0.45 });
          }
        });
      }
    }
  }

  // ───────────── foundation course: the cut edge of the diorama reads as dressed stone, not a dark slab ─────────────
  {
    const f = new Sculpt(6);
    const emit = (_p: V3, fn: (q: Sculpt) => void) => fn(f);
    faceRun(emit, 'x', -hw - 0.05, hw + 0.05, hd + 0.05, -1, -0.47, 0.47, [], 0.13);
    faceRun(emit, 'x', -hw - 0.05, hw + 0.05, -hd - 0.05, 1, -0.47, 0.47, [], 0.13);
    faceRun(emit, 'z', -hd + 0.08, hd - 0.08, hw + 0.05, -1, -0.47, 0.47, [], 0.13);
    faceRun(emit, 'z', -hd + 0.08, hd - 0.08, -hw - 0.05, 1, -0.47, 0.47, [], 0.13);
    const m = f.mesh(painted({ grain: 0.3 }), 'crypt-foundation');
    ctx.group.add(m);
  }

  // ───────────── covers for unexplored rooms ─────────────
  const coverTex = softDisc(8, 1);
  void coverTex;
  for (const room of rooms) {
    if (!room.hidden) continue;
    if (room.rockCover) {
      const set = new Set(room.owned.map(([x, y]) => y * W + x));
      const m = rockField((x, y) => set.has(y * W + x), true, `crypt-cover-${room.id}`);
      ctx.group.add(m); room.coverMesh = m;
      continue;
    }
    const cov = new AnimSculpt(300 + room.index);
    room.cover = cov; room.asmCover = assembling({ grain: 0.13, grainScale: 0.9 });
    const set = new Set(room.owned.map(([x, y]) => y * W + x)), used = new Set<number>();
    const plateOf = new Map<number, { pivot: V3; delay: number }>();
    const sizes: [number, number][] = [[3, 2], [2, 3], [2, 2], [3, 3], [2, 2], [2, 1], [1, 2], [1, 1]];
    const coverTop = 0.3;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const k0 = y * W + x;
      if (!set.has(k0) || used.has(k0)) continue;
      let w = 1, h = 1;
      const fits = (ww: number, hh: number) => { for (let j = 0; j < hh; j++) for (let i = 0; i < ww; i++) { if (x + i >= W || !set.has((y + j) * W + x + i) || used.has((y + j) * W + x + i)) return false; } return true; };
      for (let t = Math.floor(r() * 4); t < sizes.length; t++) if (fits(sizes[t][0], sizes[t][1])) { [w, h] = sizes[t]; break; }
      const cx = ctx.wx(x) + (w - 1) / 2, cz = ctx.wz(y) + (h - 1) / 2;
      const info = { pivot: [cx, coverTop - 0.1, cz] as V3, delay: 0.72 * dn(room, cx, cz) };
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { used.add((y + j) * W + x + i); plateOf.set((y + j) * W + x + i, info); }
      const seed = seedN++;
      cov.unit(ANIM.cover, info.pivot, info.delay, 0.42, (s) => {
        s.add(chamferBox(w - 0.012, coverTop - 0.01, h - 0.012, 0.03, seed, 1.5), { pos: [cx, (coverTop + 0.01) / 2 + rr(r, -0.006, 0.006), cz], color: pick(['#5a6074', '#60667a', '#545a6d']), flat: true, rough: 0.8, vary: 0.05, zen: 0.5 });
      });
    }
    // engraved floor plan: a pale line tracing the room, tick marks and a compass star
    const inRoom = (x: number, y: number) => isOpen(x, y) && own(x, y) === room.index;
    const line = (tile: number, x: number, z: number, len: number, alongX: boolean, wide = 0.03, tone = '#8391b8') => {
      const info = plateOf.get(tile); if (!info) return;
      cov.unit(ANIM.cover, info.pivot, info.delay, 0.42, (s) => s.add(G.box(alongX ? len : wide, 0.012, alongX ? wide : len), { pos: [x, coverTop + 0.004, z], color: tone, rough: 0.6, zen: 0.1, vary: 0, glow: 0.05 }));
    };
    let sx = 0, sz = 0;
    for (const [x, y] of room.open) {
      const cx = ctx.wx(x), cz = ctx.wz(y), k = y * W + x, ins = 0.16;
      sx += cx; sz += cz;
      const n = !inRoom(x, y - 1), s = !inRoom(x, y + 1), e = !inRoom(x + 1, y), w = !inRoom(x - 1, y);
      const span = (lo: boolean, hi: boolean, loDiag: boolean, hiDiag: boolean, c: number): [number, number] => {
        const a0 = lo ? c - 0.5 + ins : loDiag ? c - 0.5 - ins : c - 0.5, a1 = hi ? c + 0.5 - ins : hiDiag ? c + 0.5 + ins : c + 0.5;
        return [(a0 + a1) / 2, a1 - a0 + 0.02];
      };
      if (n) { const [m, l] = span(w, e, inRoom(x - 1, y - 1), inRoom(x + 1, y - 1), cx); line(k, m, cz - 0.5 + ins, l, true); }
      if (s) { const [m, l] = span(w, e, inRoom(x - 1, y + 1), inRoom(x + 1, y + 1), cx); line(k, m, cz + 0.5 - ins, l, true); }
      if (w) { const [m, l] = span(n, s, inRoom(x - 1, y - 1), inRoom(x - 1, y + 1), cz); line(k, cx - 0.5 + ins, m, l, false); }
      if (e) { const [m, l] = span(n, s, inRoom(x + 1, y - 1), inRoom(x + 1, y + 1), cz); line(k, cx + 0.5 - ins, m, l, false); }
      // faint survey ticks
      if ((x + y) % 2 === 0) { line(k, cx, cz, 0.16, true, 0.014, '#454e66'); line(k, cx, cz, 0.16, false, 0.014, '#454e66'); }
    }
    const nOpen = Math.max(1, room.open.length);
    const mx = Math.round(sx / nOpen + 0.5) - 0.5, mz = Math.round(sz / nOpen + 0.5) - 0.5;
    const ct = ctx.tileAt(mx, mz), ck = ct.y * W + ct.x, cinfo = plateOf.get(ck);
    if (cinfo) cov.unit(ANIM.cover, cinfo.pivot, cinfo.delay, 0.42, (s) => {
      for (let i = 0; i < 4; i++) s.add(G.cone(0.05, 0.3, 4).rotateX(Math.PI / 2), { pos: [mx + Math.sin(i * Math.PI / 2) * 0.17, coverTop + 0.002, mz + Math.cos(i * Math.PI / 2) * 0.17], rot: [0, i * Math.PI / 2, 0], scale: [1, 0.12, 1], color: i === 2 ? '#b89a58' : '#8391b8', rough: 0.55, metal: i === 2 ? 0.6 : 0, zen: 0.1, vary: 0, glow: 0.05 });
      s.add(new THREE.RingGeometry(0.34, 0.365, 28).rotateX(-Math.PI / 2), { pos: [mx, coverTop + 0.007, mz], color: '#8391b8', rough: 0.6, zen: 0.1, vary: 0, glow: 0.05 });
    });
  }

  // ───────────── shared services for objects & dressing ─────────────
  const glowTex = softDisc(128, 2.2);
  const hooks: CryptHooks = { seals: { crystal: false, iron: false }, onSeal: [], pylons: new Map(), onPylon: [], onBrazier: [], onChest: [], onLantern: [] };
  const roomAt = (x: number, y: number): Room => rooms[Math.max(0, own(Math.min(W - 1, Math.max(0, x)), Math.min(H - 1, Math.max(0, y))))];
  const env: CryptEnv = {
    ctx, hooks,
    lightAt: (x, y) => { const room = roomAt(x, y); return () => room.light; },
    light: (color, distance, pos, flicker) => makeLight(ctx, color, distance, pos, flicker),
    pool: (pos, radius, color) => makePool(ctx.group, pos, radius, color, glowTex),
    wallHeight,
    masonry: (s, h, seed) => {
      const keep = seedN; seedN = 90000 + seed * 97;
      const emit = (_p: V3, fn: (q: Sculpt) => void) => fn(s);
      faceRun(emit, 'x', -0.5, 0.5, 0.5, -1, 0.0, h);
      faceRun(emit, 'x', -0.5, 0.5, -0.5, 1, 0.0, h);
      s.add(G.box(0.98, h - 0.075, 0.86), { pos: [0, (h - 0.075) / 2, 0], color: '#454956', rough: 0.95, zen: 0.25, vary: 0.03 });
      let p = -0.5;
      while (p < 0.49) { let len = rr(r, 0.3, 0.5); if (0.5 - (p + len) < 0.2) len = 0.5 - p; s.add(chamferBox(len - 0.012, 0.1, 0.468, 0.022, seedN++, 3.5), { pos: [p + len / 2, h - 0.06 - r() * 0.012, 0], color: pick(['#86858b', '#7e7d84', '#8c8b8f']), flat: true, rough: 0.9, vary: 0.06, zen: 0.42 }); p += len; }
      seedN = keep;
    },
    add: (o) => ctx.group.add(o),
  };

  const dresser: Dresser = {
    ctx, env, r,
    wx: (x) => ctx.wx(x), wz: (y) => ctx.wz(y), top,
    prop: (id, pivot, fn, flag = 0) => { const room = roomById(id); room.solid.unit(ANIM.prop, pivot, propT(room, pivot[0], pivot[2]), T.propDur, fn, flag); },
    rise: (id, pivot, fn) => riseUnit(roomById(id), pivot, fn),
    inlay: (id, pivot, fn) => { const room = roomById(id); room.solid.unit(ANIM.slab, pivot, slabT(room, pivot[0], pivot[2]) + 0.25, T.slabDur, fn, slabAxis()); },
    cloth: (id, pivot, fn, flag = 0) => { const room = roomById(id); room.cloth.unit(ANIM.prop, pivot, propT(room, pivot[0], pivot[2]), T.propDur, fn, flag); },
    flame: (id, at, size = 1, color = '#ffd27a') => {
      const room = roomById(id);
      room.solid.unit(ANIM.prop, at, propT(room, at[0], at[2]), T.propDur, (s) => {
        s.add(G.lathe([[0.0, 0], [0.011, 0.008], [0.013, 0.022], [0.007, 0.044], [0.0, 0.062]], 6), { pos: at, scale: size, color, glow: 1.5, rough: 0.5, vary: 0 });
      }, 1);
    },
    light: (id, color, base, distance, pos, flicker = 0.16) => { const h = makeLight(ctx, color, distance, new THREE.Vector3(...pos), flicker); roomById(id).lights.push({ h, base }); return h; },
    pool: (id, pos, radius, color, base) => { const h = makePool(ctx.group, new THREE.Vector3(...pos), radius, color, glowTex); roomById(id).pools.push({ h, base }); return h; },
    extra: (id, obj, fade) => { ctx.group.add(obj); roomById(id).extras.push({ o: obj, fade }); },
    wallHeight,
  };
  dressCrypt(dresser);

  // ───────────── objects ─────────────
  const factories: Partial<Record<ObjectKind, ObjectFactory>> = {};
  for (const k of Object.keys(CRYPT_FACTORIES) as ObjectKind[]) { const f = CRYPT_FACTORIES[k]!; factories[k] = (d) => f(d, env); }
  buildObjects(ctx, [], factories);
  const RISE: ObjectKind[] = ['door', 'gate', 'secretWall'], NONE: ObjectKind[] = ['trap'];
  for (const od of def.objects) {
    const v = ctx.objects.get(od.id); if (!v) continue;
    const room = roomAt(od.pos.x, od.pos.y);
    const wx = ctx.wx(od.pos.x), wz = ctx.wz(od.pos.y);
    room.views.push({ v, at: T.prop + T.propSpan * dn(room, wx, wz) + 0.1, baseY: v.group.position.y, style: RISE.includes(od.kind) ? 'rise' : NONE.includes(od.kind) ? 'none' : 'drop', k: 1 });
  }

  // ───────────── finalize room meshes & region views ─────────────
  for (const room of rooms) {
    const solid = room.solid.mesh(room.asm.mat, `crypt-room-${room.id}`);
    const cloth = room.cloth.mesh(room.asmCloth.mat, `crypt-cloth-${room.id}`);
    cloth.castShadow = false;
    room.meshes.push(solid, cloth);
    ctx.group.add(solid, cloth);
    if (room.cover && room.asmCover) { const m = room.cover.mesh(room.asmCover.mat, `crypt-cover-${room.id}`); ctx.group.add(m); room.coverMesh = m; }
    // dust motes that hang in the room's light
    const area = room.open.length;
    const cells = room.open;
    room.motes = loopParticles({
      count: Math.round(area * 1.5 * stage.quality.density) + 4, color: '#9fb8ff', additive: true, opacity: 0, sway: 0.4, swayFreq: 0.3, grow: 1, fadeIn: 0.25, fadeOut: 0.7, seed: 500 + room.index,
      spawn: (_i, rnd, p) => {
        const c = cells[Math.floor(rnd() * cells.length) % cells.length];
        p.origin.set(ctx.wx(c[0]) + rnd() - 0.5, 0.15 + rnd() * 1.3, ctx.wz(c[1]) + rnd() - 0.5);
        p.vel.set((rnd() - 0.5) * 0.07, (rnd() - 0.35) * 0.05, (rnd() - 0.5) * 0.07); p.life = 7 + rnd() * 8; p.size = 0.022 + rnd() * 0.03;
      },
    });
    ctx.group.add(room.motes.points);

    const setShown = (shown: boolean) => {
      for (const m of room.meshes) { m.visible = shown; }
      for (const e of room.extras) e.o.visible = shown;
      for (const rv of room.views) { rv.v.group.visible = shown; rv.v.group.position.y = rv.baseY; rv.v.group.scale.setScalar(1); rv.k = 1; }
    };
    const applyLight = (time: number) => {
      for (const l of room.lights) l.h.set(l.base * room.light);
      for (const p of room.pools) p.h.set(p.base * room.light);
      for (const e of room.extras) e.fade?.(room.light, time);
      if (room.motes) {
        const mk = stage.atmo.motes === 'none' ? 0 : 1;
        room.motes.opacity = 0.5 * room.light * mk;
        (room.motes.material.uniforms.uColor.value as THREE.Color).set(stage.atmo.moteColor);
        (room.motes.material.uniforms.uColor2.value as THREE.Color).set(stage.atmo.moteColor);
      }
      room.asm.glow.value = room.light; room.asmCloth.glow.value = room.light;
    };
    const finish = () => {
      room.state = 'shown'; room.light = 1; room.t = T.end;
      room.asm.reveal.value = 1e3; room.asmCloth.reveal.value = 1e3;
      setShown(true);
      solid.castShadow = true;
      if (room.coverMesh) room.coverMesh.visible = false;
    };
    const view: RegionView = {
      id: room.id, revealed: !room.hidden,
      reveal(animate: boolean) {
        view.revealed = true;
        if (room.state === 'shown') return;
        if (!animate) { finish(); return; }
        if (room.state === 'revealing') return;
        room.state = 'revealing'; room.t = 0; room.light = 0;
        room.asm.reveal.value = 0; room.asmCloth.reveal.value = 0;
        for (const m of room.meshes) m.visible = true;
        for (const e of room.extras) e.o.visible = true;
        solid.castShadow = false;
        for (const rv of room.views) rv.k = 0;
      },
      update(dt: number, time: number) {
        if (room.state === 'revealing') {
          room.t += dt;
          const t = room.t;
          room.asm.reveal.value = t; room.asmCloth.reveal.value = t;
          if (room.asmCover) room.asmCover.reveal.value = t;
          else if (room.coverMesh) {
            // the false bedrock over the secret room crumbles away
            const k = smooth(0, 0.9, t);
            room.coverMesh.position.set(Math.sin(t * 61) * 0.012 * (1 - k), -k * 1.0, Math.cos(t * 53) * 0.012 * (1 - k));
            if (k >= 1) room.coverMesh.visible = false;
          }
          room.light = smooth(T.lightA, T.lightB, t);
          for (const rv of room.views) {
            if (t < rv.at) continue;
            const g = rv.v.group;
            if (!g.visible) g.visible = true;
            if (rv.k >= 1) continue;
            rv.k = Math.min(1, (t - rv.at) / 0.6);
            if (rv.style === 'rise') g.position.y = rv.baseY - (1 - easeOutBack(rv.k)) * 0.95;
            else if (rv.style === 'drop') { g.position.y = rv.baseY + (1 - easeOutBounce(rv.k)) * 1.2; g.scale.setScalar(Math.max(0.001, smooth(0, 0.25, rv.k))); }
          }
          if (t >= T.end + 0.25) finish();
        }
        applyLight(time);
      },
    };
    room.view = view;
    ctx.regions.set(room.id, view);
    if (room.hidden) {
      setShown(false);
      if (room.asmCover) room.asmCover.reveal.value = -1;
    } else finish();
    applyLight(0);
  }

  // ───────────── pointer picking: one invisible quad per tile at standing height ─────────────
  {
    const pos: number[] = [], idx: number[] = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const cx = ctx.wx(x), cz = ctx.wz(y), h = top(x, y), v = pos.length / 3;
      pos.push(cx - 0.5, h, cz - 0.5, cx + 0.5, h, cz - 0.5, cx - 0.5, h, cz + 0.5, cx + 0.5, h, cz + 0.5);
      idx.push(v, v + 2, v + 1, v + 1, v + 2, v + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ visible: false }));
    m.name = 'crypt-pick';
    ctx.group.add(m); ctx.pickMeshes.push(m);
  }

  // ───────────── dev preview hooks (harmless in the game): ?cryptdemo=gallery:0.5,c_great=open:1.2 ─────────────
  if (typeof location !== 'undefined') {
    const demo = new URLSearchParams(location.search).get('cryptdemo');
    if (demo) {
      const cues = demo.split(',').map((c) => { const [what, at] = c.split(':'); return { what, at: +at || 0, done: false }; });
      let clock = 0;
      ctx.onUpdate((dt) => {
        clock += dt;
        for (const c of cues) {
          if (c.done || clock < c.at) continue;
          c.done = true;
          if (c.what.includes('=')) { const [id, st] = c.what.split('='); ctx.objects.get(id)?.setState(st, true); } else ctx.regions.get(c.what)?.reveal(true);
        }
      });
    }
  }

  return ctx.view();
}
