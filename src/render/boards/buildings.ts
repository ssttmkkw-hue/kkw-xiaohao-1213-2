import * as THREE from 'three';
import { fbm as _fbmRoof, smooth as _smoothRoof } from '../kit/noise';
import { G, Sculpt, jitter, type V3 } from '../kit/geo';
import { PAL } from '../kit/palette';
import { mulberry32, rpick, rrange, type Rng } from '../kit/noise';

/**
 * Timber-framed storybook architecture, built piece by piece like a terrain artist would:
 * individual foundation stones, plaster infill, pegged oak frames, hand-laid shingles with a sagging ridge.
 */
export type Side = 'n' | 's' | 'e' | 'w';
export interface WindowSpec { side: Side; u: number; floor: number; w?: number; h?: number; shutters?: string | null; box?: boolean; glow?: number; round?: boolean }
export interface DoorSpec { side: Side; u: number; color?: string; w?: number; h?: number; lantern?: boolean; awning?: boolean }
export interface HouseSpec {
  w: number; d: number; floors: 1 | 2;
  stoneH?: number; floorH?: number; upperH?: number;
  plaster: string; timber?: string; roof: string[];
  ridge: 'x' | 'z'; pitchDeg?: number; overhang?: number; jetty?: number;
  door?: DoorSpec; windows: WindowSpec[];
  chimney?: { x: number; z: number; h?: number; w?: number };
  /** decorative timber pattern on the upper floor */
  bracing?: 'x' | 'diag' | 'none';
  seed: number;
}
export interface HouseBuild {
  sculpt: Sculpt;
  chimneyTop?: THREE.Vector3;
  lanterns: THREE.Vector3[];
  windows: { pos: THREE.Vector3; glow: number }[];
  height: number;
}

const SIDE_ROT: Record<Side, number> = { s: 0, e: Math.PI / 2, n: Math.PI, w: -Math.PI / 2 };

export function buildHouse(spec: HouseSpec): HouseBuild {
  const s = new Sculpt(spec.seed);
  const r = mulberry32(spec.seed * 7919 + 13);
  const W = spec.w, D = spec.d;
  const stoneH = spec.stoneH ?? 0.3, f0 = spec.floorH ?? 0.82, f1 = spec.upperH ?? 0.72;
  const jet = spec.floors === 2 ? spec.jetty ?? 0.08 : 0;
  const timber = spec.timber ?? PAL.woodDark;
  const out: HouseBuild = { sculpt: s, lanterns: [], windows: [], height: 0 };
  const wallLen = (side: Side) => (side === 'n' || side === 's' ? W : D);
  const wallDist = (side: Side, j: number) => (side === 'n' || side === 's' ? D : W) / 2 + j;
  const toWorld = (side: Side, local: V3, j: number): THREE.Vector3 =>
    new THREE.Vector3(local[0], local[1], local[2] + wallDist(side, j)).applyAxisAngle(new THREE.Vector3(0, 1, 0), SIDE_ROT[side]);

  // ── foundation: a solid plinth dressed with individual stones ──
  s.add(G.rbox(W + 0.02, stoneH, D + 0.02, 0.03), { pos: [0, stoneH / 2, 0], color: PAL.stoneDark, rough: 0.95 });
  for (const side of ['s', 'e', 'n', 'w'] as Side[]) {
    s.push([0, 0, 0], [0, SIDE_ROT[side], 0]);
    const len = wallLen(side), dist = wallDist(side, 0);
    for (let row = 0; row < 2; row++) {
      let x = -len / 2 - 0.05 + (row ? 0.1 : 0);
      while (x < len / 2) {
        const sw = rrange(r, 0.2, 0.34);
        s.add(G.stone(r() * 99, sw, stoneH * 0.58, 0.16, 1, 0.14), {
          pos: [x + sw / 2, stoneH * (0.27 + row * 0.5), dist + 0.01], flat: true, rot: [0, 0, (r() - 0.5) * 0.08],
          color: rpick(r, [PAL.stone, PAL.stoneWarm, PAL.stoneLight, PAL.stoneBlue, PAL.stoneMoss]), rough: 0.9, vary: 0.12, zen: 0.4,
        });
        x += sw * 0.92;
      }
    }
    s.pop();
  }

  // ── a storey: plaster body + oak frame on each face ──
  const storey = (y0: number, h: number, j: number, upper: boolean) => {
    s.add(G.rbox(W + j * 2, h, D + j * 2, 0.02), { pos: [0, y0 + h / 2, 0], color: spec.plaster, top: PAL.plaster, rough: 0.95, ao: 0.18, vary: 0.03 });
    for (const side of ['s', 'e', 'n', 'w'] as Side[]) {
      s.push([0, 0, 0], [0, SIDE_ROT[side], 0]);
      const len = wallLen(side) + j * 2, z = wallDist(side, j) + 0.012;
      const beam = (x: number, y: number, bw: number, bh: number, rot = 0) =>
        s.add(G.plank(bw, bh, 0.06, r() * 50, 0.006), { pos: [x, y, z], rot: [0, 0, rot], color: timber, top: PAL.wood, rough: 0.85, vary: 0.1, zen: 0.3 });
      beam(0, y0 + 0.045, len + 0.06, 0.09); beam(0, y0 + h - 0.045, len + 0.06, 0.09);
      beam(-len / 2 + 0.045, y0 + h / 2, 0.09, h); beam(len / 2 - 0.045, y0 + h / 2, 0.09, h);
      const bays = Math.max(2, Math.round(len / 0.62));
      for (let i = 1; i < bays; i++) beam(-len / 2 + (len * i) / bays, y0 + h / 2, 0.065, h - 0.08);
      const bw = len / bays, bl = Math.hypot(bw, h) * 0.92, ang = Math.atan2(h, bw);
      if (upper && spec.bracing !== 'none') {
        for (let i = 0; i < bays; i++) {
          const cx = -len / 2 + bw * (i + 0.5);
          if (spec.bracing === 'x') { if (i % 2 === 0) { beam(cx, y0 + h / 2, bl, 0.05, ang); beam(cx, y0 + h / 2, bl, 0.05, -ang); } }
          else if (i === 0) beam(cx, y0 + h / 2, bl, 0.055, ang); else if (i === bays - 1) beam(cx, y0 + h / 2, bl, 0.055, -ang);
        }
      } else if (!upper) {
        beam(-len / 2 + bw * 0.5, y0 + h / 2, bl, 0.055, ang); beam(len / 2 - bw * 0.5, y0 + h / 2, bl, 0.055, -ang);
      }
      if (upper && j > 0) {
        // jetty brackets: beam-ends poking out under the overhang
        const n = Math.max(3, Math.round(len / 0.4));
        for (let i = 0; i <= n; i++) s.add(G.plank(0.07, 0.08, j + 0.14, i, 0.004), { pos: [-len / 2 + (len * i) / n, y0 - 0.03, z - j / 2 - 0.04], color: timber, rough: 0.85 });
      }
      s.pop();
    }
  };
  storey(stoneH, f0, 0, false);
  let top = stoneH + f0;
  if (spec.floors === 2) { storey(top, f1, jet, true); top += f1; }

  // ── roof ──
  const ov = spec.overhang ?? 0.2, pitch = ((spec.pitchDeg ?? 50) * Math.PI) / 180;
  const alongX = spec.ridge === 'x';
  const len = (alongX ? W : D) + jet * 2 + ov * 2, span = (alongX ? D : W) + jet * 2 + ov * 2;
  const rh = (span / 2) * Math.tan(pitch), slopeLen = span / 2 / Math.cos(pitch);
  s.push([0, top, 0], [0, alongX ? 0 : Math.PI / 2, 0]);
  // solid core (dark under-roof) + gable infill
  const gableSpan = (alongX ? D : W) + jet * 2;
  s.add(G.prism(span - 0.16, rh - 0.09, len - 0.1).rotateY(Math.PI / 2), { pos: [0, -0.03, 0], color: PAL.walnutDeep, rough: 0.95, zen: 0.1 });
  for (const sx of [-1, 1]) {
    const gx = sx * ((alongX ? W : D) / 2 + jet);
    const gh = (gableSpan / 2) * Math.tan(pitch);
    s.add(G.prism(gableSpan, gh, 0.05).rotateY(Math.PI / 2), { pos: [gx, 0, 0], color: spec.plaster, top: PAL.plaster, rough: 0.95, ao: 0.15 });
    const bz = 0.012 * sx;
    // king post, collar tie, rafters
    s.add(G.plank(0.06, 0.07, gh - 0.05, 3), { pos: [gx + bz * 3, gh / 2, 0], rot: [Math.PI / 2, 0, 0], color: timber, top: PAL.wood });
    s.add(G.plank(0.06, 0.06, gableSpan * 0.52, 4), { pos: [gx + bz * 3, gh * 0.45, 0], color: timber, top: PAL.wood });
    for (const sz of [-1, 1]) {
      s.add(G.plank(0.07, 0.11, slopeLen + 0.05, 5 + sz), { pos: [sx * (len / 2 - 0.03), rh / 2 - 0.02, (sz * span) / 4], rot: [sz * pitch, 0, 0], color: timber, top: PAL.woodWarm, rough: 0.85 });
    }
  }
  // hand-laid shingles
  const shW = 0.2, shL = 0.3, rows = Math.ceil(slopeLen / (shL * 0.62)), cols = Math.ceil(len / shW);
  const shingle = new THREE.BoxGeometry(shW * 1.04, 0.035, shL);
  // weathered-tile colouring: broad correlated patches of the roof's palette with only a little per-shingle jitter
  const roofCols = spec.roof.map((c) => new THREE.Color(c)), roofSeed = r() * 50;
  const shingleColor = (x: number, row: number, sz: number): THREE.Color => {
    const n = _fbmRoof(x * 0.8 + roofSeed, row * 0.3 + sz * 9, roofSeed, 3);
    const n2 = _fbmRoof(x * 2.3 - roofSeed, row * 0.9 + sz * 5, 3.1, 2);
    const c = roofCols[0].clone();
    if (roofCols.length > 1) c.lerp(roofCols[1], _smoothRoof(0.35, 0.7, n) * 0.85);
    if (roofCols.length > 2) c.lerp(roofCols[2], _smoothRoof(0.55, 0.8, n2) * 0.7);
    if (r() < 0.12) c.lerp(roofCols[Math.floor(r() * roofCols.length)], 0.6);
    return c.multiplyScalar(0.92 + r() * 0.14);
  };
  for (const sz of [-1, 1]) {
    for (let row = 0; row < rows; row++) {
      const t = (row + 0.5) / rows;                  // 0 = eave … 1 = ridge
      const dist = (1 - t) * slopeLen;               // distance down the slope from the ridge
      for (let c = 0; c < cols + (row % 2); c++) {
        if (r() < 0.012) continue;                   // the odd missing shingle
        const x = -len / 2 + (c + 0.5 - (row % 2) * 0.5) * (len / cols);
        if (Math.abs(x) > len / 2 + 0.02) continue;
        const u = x / (len / 2);
        const sag = -0.07 * (1 - u * u) * (0.35 + t * 0.65);
        const y = rh - Math.sin(pitch) * dist + 0.03 + sag + (r() - 0.5) * 0.012;
        const z = sz * Math.cos(pitch) * dist;
        const mossy = r() < 0.03 + (t < 0.25 ? 0.05 : 0);
        s.add(shingle, {
          pos: [x + (r() - 0.5) * 0.02, y, z], rot: [sz * (pitch - 0.1), (r() - 0.5) * 0.12, (r() - 0.5) * 0.06],
          color: mossy ? PAL.roofMoss : shingleColor(x, row, sz), rough: 0.82, vary: 0.07, zen: 0.4, ao: 0.25,
        });
      }
    }
  }
  // ridge caps
  const caps = Math.ceil(len / 0.22);
  for (let i = 0; i < caps; i++) {
    const x = -len / 2 + (i + 0.5) * (len / caps), u = x / (len / 2);
    s.add(G.cyl(0.075, 0.075, len / caps + 0.03, 7).rotateZ(Math.PI / 2), { pos: [x, rh + 0.045 - 0.07 * (1 - u * u), 0], rot: [0, 0, (r() - 0.5) * 0.08], color: rpick(r, spec.roof), rough: 0.8, vary: 0.14 });
  }
  s.pop();
  out.height = top + rh;

  // ── chimney ──
  if (spec.chimney) {
    const cw = spec.chimney.w ?? 0.36, cx = spec.chimney.x, cz = spec.chimney.z;
    const ch = (spec.chimney.h ?? out.height + 0.35);
    s.add(G.rbox(cw, ch, cw, 0.02), { pos: [cx, ch / 2, cz], color: PAL.stoneDark, rough: 0.95, ao: 0.2 });
    const courses = Math.floor(ch / 0.13);
    for (let c = 0; c < courses; c++) for (let f = 0; f < 4; f++) for (let k = 0; k < 2; k++) {
      const a = (f * Math.PI) / 2, off = (k - 0.5) * cw * 0.5 + ((c % 2) - 0.5) * 0.06;
      const lx = Math.cos(a) * (cw / 2) - Math.sin(a) * off, lz = Math.sin(a) * (cw / 2) + Math.cos(a) * off;
      s.add(G.stone(c * 13 + f * 7 + k, 0.2, 0.12, 0.11, 1, 0.14), { pos: [cx + lx, 0.08 + c * 0.13, cz + lz], rot: [0, -a + Math.PI / 2, 0], flat: true, color: rpick(r, [PAL.stone, PAL.stoneWarm, PAL.stoneLight, PAL.stoneDark]), rough: 0.9, vary: 0.12 });
    }
    s.add(G.rbox(cw + 0.12, 0.07, cw + 0.12, 0.02), { pos: [cx, ch + 0.03, cz], color: PAL.stoneLight, rough: 0.9 });
    s.add(G.cyl(0.07, 0.09, 0.2, 9, true), { pos: [cx - 0.07, ch + 0.16, cz], color: PAL.roofOrange, rough: 0.8 });
    s.add(G.cyl(0.06, 0.08, 0.15, 9, true), { pos: [cx + 0.09, ch + 0.13, cz + 0.03], color: PAL.roofRust, rough: 0.8 });
    out.chimneyTop = new THREE.Vector3(cx, ch + 0.28, cz);
  }

  // ── door ──
  if (spec.door) {
    const d = spec.door, dw = d.w ?? 0.44, dh = d.h ?? 0.72;
    s.push([0, 0, 0], [0, SIDE_ROT[d.side], 0]);
    const x = d.u * wallLen(d.side), z = wallDist(d.side, 0) + 0.02;
    const y0 = stoneH - 0.14;
    s.add(G.rbox(dw + 0.34, 0.09, 0.3, 0.02), { pos: [x, y0 - 0.02, z + 0.12], color: PAL.stoneLight, rough: 0.9, flat: true });
    s.add(G.rbox(dw + 0.5, 0.07, 0.44, 0.02), { pos: [x, y0 - 0.1, z + 0.18], color: PAL.stone, rough: 0.9, flat: true });
    const planks = 4;
    for (let i = 0; i < planks; i++) s.add(G.plank(dw / planks - 0.008, dh, 0.05, i + spec.seed, 0.004), { pos: [x - dw / 2 + (i + 0.5) * (dw / planks), y0 + 0.02 + dh / 2, z + 0.01], color: d.color ?? PAL.woodWarm, top: PAL.woodLight, rough: 0.8, vary: 0.12 });
    s.add(G.plank(0.09, dh + 0.1, 0.09, 1), { pos: [x - dw / 2 - 0.045, y0 + dh / 2 + 0.04, z + 0.02], color: timber, top: PAL.wood });
    s.add(G.plank(0.09, dh + 0.1, 0.09, 2), { pos: [x + dw / 2 + 0.045, y0 + dh / 2 + 0.04, z + 0.02], color: timber, top: PAL.wood });
    s.add(G.plank(dw + 0.28, 0.11, 0.1, 3), { pos: [x, y0 + dh + 0.07, z + 0.02], color: timber, top: PAL.wood });
    for (const hy of [0.18, 0.56]) s.add(G.rbox(dw * 0.8, 0.035, 0.015, 0.006), { pos: [x - dw * 0.08, y0 + dh * hy + 0.04, z + 0.04], color: PAL.ironDark, metal: 0.9, rough: 0.5 });
    s.add(G.torus(0.035, 0.009, 6, 12), { pos: [x + dw * 0.3, y0 + dh * 0.45, z + 0.045], color: PAL.brass, metal: 1, rough: 0.35 });
    if (d.awning) {
      s.add(G.plank(dw + 0.5, 0.04, 0.42, 9), { pos: [x, y0 + dh + 0.3, z + 0.2], rot: [0.5, 0, 0], color: PAL.wood, top: PAL.woodLight });
      for (const sx of [-1, 1]) s.add(G.plank(0.045, 0.045, 0.42, 4), { pos: [x + sx * (dw / 2 + 0.16), y0 + dh + 0.14, z + 0.16], rot: [-0.75, 0, 0], color: timber });
    }
    if (d.lantern) {
      const lx = x + dw / 2 + 0.24, ly = y0 + dh * 0.82;
      wallLantern(s, [lx, ly, z + 0.02]);
      out.lanterns.push(toWorld(d.side, [lx, ly - 0.05, 0.22], 0));
    }
    s.pop();
  }

  // ── windows ──
  for (const w of spec.windows) {
    const ww = w.w ?? 0.3, wh = w.h ?? 0.36;
    const j = w.floor === 1 ? jet : 0;
    const yc = w.floor === 1 ? stoneH + f0 + f1 * 0.52 : stoneH + f0 * 0.56;
    s.push([0, 0, 0], [0, SIDE_ROT[w.side], 0]);
    const x = w.u * wallLen(w.side), z = wallDist(w.side, j) + 0.01;
    const glow = w.glow ?? rrange(r, 0.55, 1.2);
    const lit = glow > 0.2;
    s.add(G.rbox(ww, wh, 0.03, 0.008), { pos: [x, yc, z + 0.012], color: lit ? PAL.lantern : '#2a3a52', top: lit ? PAL.lanternHot : '#4a6080', glow: lit ? glow : 0.04, rough: 0.2, vary: 0 });
    const fr = (fx: number, fy: number, fw: number, fh: number, deep = 0.07) => s.add(G.plank(fw, fh, deep, r() * 9, 0.003), { pos: [x + fx, yc + fy, z + 0.02], color: timber, top: PAL.wood, rough: 0.85 });
    fr(0, wh / 2 + 0.03, ww + 0.12, 0.06); fr(0, -wh / 2 - 0.03, ww + 0.16, 0.07, 0.11);
    fr(-ww / 2 - 0.03, 0, 0.06, wh + 0.02); fr(ww / 2 + 0.03, 0, 0.06, wh + 0.02);
    // leaded mullions
    s.add(G.box(0.018, wh, 0.02), { pos: [x, yc, z + 0.03], color: PAL.ironDark, rough: 0.6, metal: 0.6 });
    s.add(G.box(ww, 0.018, 0.02), { pos: [x, yc + wh * 0.12, z + 0.03], color: PAL.ironDark, rough: 0.6, metal: 0.6 });
    if (w.shutters !== null) {
      const sc = w.shutters ?? PAL.clothTeal;
      for (const sx of [-1, 1]) {
        for (let k = 0; k < 2; k++) s.add(G.plank(ww * 0.24, wh + 0.02, 0.025, k + sx, 0.003), { pos: [x + sx * (ww / 2 + 0.07 + ww * 0.125 + k * ww * 0.25 - ww * 0.125), yc, z + 0.022], rot: [0, sx * -0.12, 0], color: sc, rough: 0.8, vary: 0.1, ao: 0.2 });
        s.add(G.box(ww * 0.5, 0.02, 0.012), { pos: [x + sx * (ww / 2 + 0.07 + ww * 0.25), yc + wh * 0.28, z + 0.04], color: PAL.ironDark, metal: 0.8, rough: 0.5 });
      }
    }
    if (w.box) {
      s.add(G.rbox(ww + 0.1, 0.09, 0.12, 0.015), { pos: [x, yc - wh / 2 - 0.1, z + 0.09], color: PAL.wood, rough: 0.9 });
      for (let k = 0; k < 7; k++) {
        const fx = x - ww / 2 + (k / 6) * ww;
        s.add(G.ico(0.045, 0), { pos: [fx, yc - wh / 2 - 0.03 + r() * 0.03, z + 0.09 + (r() - 0.5) * 0.05], color: rpick(r, [PAL.leaf, PAL.leafLight, PAL.leafDark]), flat: true, rough: 0.9 });
        if (k % 2 === 0) s.add(G.ico(0.03, 0), { pos: [fx + 0.02, yc - wh / 2 + 0.015 + r() * 0.02, z + 0.11], color: rpick(r, ['#e86a5a', '#f2c84a', '#e9a0c8', '#f4f0e0', '#b07ae0']), flat: true, rough: 0.7, zen: 0.15 });
      }
    }
    s.pop();
    out.windows.push({ pos: toWorld(w.side, [x, yc, 0.25], j), glow });
  }
  return out;
}

/** wrought-iron bracket with a small glass lantern; origin on the wall */
export function wallLantern(s: Sculpt, at: V3): void {
  const [x, y, z] = at;
  s.add(G.tube([[x, y + 0.02, z], [x, y + 0.1, z + 0.1], [x, y + 0.06, z + 0.2]], 0.011, 5, 4), { color: PAL.ironDark, metal: 0.9, rough: 0.5 });
  lanternBody(s, [x, y - 0.06, z + 0.2], 0.9);
}

/** the little four-sided lantern used everywhere in the Lantern Realms */
export function lanternBody(s: Sculpt, at: V3, scale = 1, glow = 2.6): void {
  const [x, y, z] = at, k = scale;
  s.add(G.cyl(0.03 * k, 0.045 * k, 0.11 * k, 4), { pos: [x, y, z], rot: [0, Math.PI / 4, 0], color: PAL.lantern, top: PAL.lanternHot, glow, rough: 0.3, vary: 0 });
  s.add(G.cone(0.062 * k, 0.05 * k, 4), { pos: [x, y + 0.078 * k, z], rot: [0, Math.PI / 4, 0], color: PAL.ironDark, metal: 0.9, rough: 0.45 });
  s.add(G.cyl(0.05 * k, 0.05 * k, 0.014 * k, 4), { pos: [x, y - 0.058 * k, z], rot: [0, Math.PI / 4, 0], color: PAL.ironDark, metal: 0.9, rough: 0.45 });
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    s.add(G.box(0.008 * k, 0.11 * k, 0.008 * k), { pos: [x + Math.cos(a) * 0.036 * k, y, z + Math.sin(a) * 0.036 * k], color: PAL.ironDark, metal: 0.9, rough: 0.45 });
  }
  s.add(G.torus(0.014 * k, 0.004 * k, 5, 8), { pos: [x, y + 0.112 * k, z], color: PAL.ironDark, metal: 0.9, rough: 0.45 });
}

/** hanging painted sign on an iron bracket (inn / smithy) */
export function hangingSign(s: Sculpt, at: V3, rotY: number, kind: 'inn' | 'smith', r: Rng): void {
  s.push(at, [0, rotY, 0]);
  s.add(G.tube([[0, 0.26, 0], [0, 0.3, 0.2], [0, 0.26, 0.42]], 0.014, 5, 4), { color: PAL.ironDark, metal: 0.9, rough: 0.5 });
  s.add(G.tube([[0, 0.08, 0], [0, 0.2, 0.16]], 0.01, 5, 3), { color: PAL.ironDark, metal: 0.9, rough: 0.5 });
  for (const dz of [0.16, 0.36]) s.add(G.cyl(0.004, 0.004, 0.08, 4), { pos: [0, 0.22, dz], color: PAL.iron, metal: 0.9, rough: 0.5 });
  s.add(G.rbox(0.035, 0.26, 0.32, 0.012), { pos: [0, 0.05, 0.26], color: PAL.woodWarm, top: PAL.woodLight, rough: 0.8 });
  for (const sx of [-1, 1]) {
    const px = sx * 0.02;
    if (kind === 'inn') {
      // a golden lantern-flame over a tankard
      s.add(G.cyl(0.05, 0.045, 0.09, 8), { pos: [px, 0.02, 0.24], rot: [0, 0, Math.PI / 2], scale: [0.25, 1, 1], color: PAL.brass, metal: 1, rough: 0.35 });
      s.add(G.torus(0.03, 0.008, 5, 8), { pos: [px, 0.02, 0.31], rot: [0, Math.PI / 2, 0], color: PAL.brass, metal: 1, rough: 0.35 });
      s.add(G.cone(0.03, 0.08, 6), { pos: [px, 0.12, 0.24], scale: [0.3, 1, 1], color: PAL.lantern, glow: 1.2, rough: 0.4 });
    } else {
      // hammer over anvil
      s.add(G.rbox(0.012, 0.035, 0.14, 0.004), { pos: [px, -0.01, 0.26], color: PAL.ironDark, metal: 0.9, rough: 0.45 });
      s.add(G.rbox(0.012, 0.05, 0.07, 0.004), { pos: [px, -0.045, 0.26], color: PAL.ironDark, metal: 0.9, rough: 0.45 });
      s.add(G.rbox(0.012, 0.03, 0.2, 0.004), { pos: [px, 0.09, 0.26], rot: [0.5, 0, 0], color: PAL.woodPale });
      s.add(G.rbox(0.014, 0.06, 0.09, 0.004), { pos: [px, 0.125, 0.33], rot: [0.5, 0, 0], color: PAL.steel, metal: 1, rough: 0.35 });
    }
  }
  void r; void jitter;
  s.pop();
}
