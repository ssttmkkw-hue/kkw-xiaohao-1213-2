import * as THREE from 'three';
import { G, Sculpt, displace, type PartOpts, type V3 } from '../kit/geo';
import { PAL } from '../kit/palette';
import { B, type Joints } from './rig';

/**
 * Sculpting helpers for miniatures. Everything is authored in figure space (see rig.ts) and bound to bones so the
 * finished figure is ONE skinned mesh with baked "painted miniature" vertex colour.
 */
export type Side = 1 | -1; // +1 = figure's left (+X), −1 = right
type O = Omit<PartOpts, 'pos' | 'rot' | 'scale' | 'matrix'>;

const _q = new THREE.Quaternion(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0), _s1 = new THREE.Vector3(1, 1, 1);

/** tapered capsule from a to b */
export function capsuleGeo(len: number, ra: number, rb: number, seg = 10): THREE.BufferGeometry {
  const prof: [number, number][] = [];
  for (let i = 0; i <= 4; i++) { const t = (i / 4) * Math.PI / 2; prof.push([Math.sin(t) * ra, -Math.cos(t) * ra]); }
  for (let i = 0; i <= 4; i++) { const t = (i / 4) * Math.PI / 2; prof.push([Math.cos(t) * rb, len + Math.sin(t) * rb]); }
  return G.lathe(prof, seg);
}

export class MiniBuilder {
  readonly s: Sculpt;
  constructor(readonly J: Joints, seed = 1) { this.s = new Sculpt(seed); }

  add(geo: THREE.BufferGeometry, o: PartOpts): this { this.s.add(geo, o); return this; }
  /** tapered capsule between two points */
  cap(bone: number, a: V3, b: V3, ra: number, rb: number, o: O, seg = 10): this {
    _a.set(...a); _b.set(...b);
    const d = _b.clone().sub(_a), len = d.length();
    _q.setFromUnitVectors(_up, d.normalize());
    const m = new THREE.Matrix4().compose(_a, _q, _s1);
    this.s.add(capsuleGeo(len, ra, rb, seg), { ...o, bone: o.skin ? undefined : bone, matrix: m });
    return this;
  }
  ball(bone: number, c: V3, r: number | V3, o: O, rot?: V3, seg = 14): this {
    const sc: V3 = typeof r === 'number' ? [r, r, r] : r;
    this.s.add(G.sphere(1, seg, Math.max(6, Math.round(seg * 0.7))), { ...o, bone: o.skin ? undefined : bone, pos: c, scale: sc, rot });
    return this;
  }
  box(bone: number, c: V3, size: V3, o: O, rot?: V3, radius = 0.012): this {
    this.s.add(G.rbox(size[0], size[1], size[2], radius, 2), { ...o, bone: o.skin ? undefined : bone, pos: c, rot });
    return this;
  }
  cyl(bone: number, c: V3, rTop: number, rBot: number, h: number, o: O, rot?: V3, seg = 14): this {
    this.s.add(G.cyl(rTop, rBot, h, seg), { ...o, bone: o.skin ? undefined : bone, pos: c, rot });
    return this;
  }
  ring(bone: number, c: V3, R: number, r: number, o: O, rot: V3 = [Math.PI / 2, 0, 0], scale: V3 = [1, 1, 1]): this {
    this.s.add(G.torus(R, r, 6, 20), { ...o, bone, pos: c, rot, scale });
    return this;
  }
  geo(bone: number, g: THREE.BufferGeometry, c: V3, o: O, rot?: V3, scale?: number | V3): this {
    this.s.add(g, { ...o, bone: o.skin ? undefined : bone, pos: c, rot, scale });
    return this;
  }

  // ───────────── anatomy ─────────────
  get headC(): V3 { const h = this.J.head; return [h[0], h[1] + 0.125, h[2] + 0.012]; }

  /** head with a stylised face. `r` scales the whole head. */
  head(o: { skin: string; eye?: string; brow?: string; r?: number; blush?: string | null; mouth?: 'smile' | 'line' | 'open' | 'frown' | 'none'; nose?: number; ears?: 'round' | 'point' | 'none'; browTilt?: number; eyeScale?: number; jaw?: number; lash?: boolean }): V3 {
    const r = o.r ?? 1, c = this.headC, H = B.head, sk = { color: o.skin, rough: 0.62, zen: 0.26, vary: 0.02 };
    const P = (x: number, y: number, z: number): V3 => [c[0] + x * r, c[1] + y * r, c[2] + z * r];
    this.ball(H, c, [0.122 * r, 0.128 * r, 0.122 * r], sk, undefined, 18);
    this.ball(H, P(0, -0.052, 0.02), [0.098 * r * (o.jaw ?? 1), 0.085 * r, 0.098 * r], sk, undefined, 16);
    this.cap(B.head, [c[0], this.J.head[1] - 0.03, c[2] - 0.012], [c[0], this.J.head[1] + 0.04, c[2] - 0.012], 0.045 * r, 0.045 * r, sk, 8);
    if (o.ears !== 'none') for (const sx of [1, -1]) {
      if (o.ears === 'point') this.geo(H, G.cone(0.03 * r, 0.13 * r, 6), P(sx * 0.135, 0.005, -0.012), sk, [0.25, 0, -sx * 1.15], [1, 1, 0.45]);
      else this.ball(H, P(sx * 0.12, -0.012, 0), [0.022 * r, 0.032 * r, 0.026 * r], sk, undefined, 8);
    }
    const es = (o.eyeScale ?? 1) * r, eyeCol = o.eye ?? '#3a2a1c';
    for (const sx of [1, -1]) {
      this.ball(H, P(sx * 0.047, -0.008, 0.105), [0.027 * es, 0.031 * es, 0.014 * es], { color: '#f6f1e6', rough: 0.35, zen: 0.1, vary: 0 }, [0, sx * 0.32, 0], 10);
      this.ball(H, P(sx * 0.0475, -0.011, 0.113), [0.018 * es, 0.021 * es, 0.01 * es], { color: eyeCol, rough: 0.25, zen: 0.05, vary: 0 }, [0, sx * 0.32, 0], 10);
      this.ball(H, P(sx * 0.048, -0.012, 0.1185), [0.0095 * es, 0.011 * es, 0.006 * es], { color: '#0e0a08', rough: 0.2, zen: 0, vary: 0 }, [0, sx * 0.32, 0], 8);
      this.ball(H, P(sx * 0.047 - 0.008 * es, -0.002, 0.1225), 0.0052 * es, { color: '#ffffff', rough: 0.2, zen: 0, vary: 0, glow: 0.35 }, undefined, 6);
      if (o.lash) this.box(H, P(sx * 0.049, 0.02, 0.114), [0.05 * es, 0.007, 0.01], { color: '#2a1c14', rough: 0.6, vary: 0 }, [0.1, sx * 0.3, -sx * 0.12], 0.003);
      this.box(H, P(sx * 0.05, 0.037 * (o.eyeScale ?? 1), 0.112), [0.05 * r, 0.012 * r, 0.014 * r], { color: o.brow ?? '#4a3020', rough: 0.8, vary: 0 }, [0.15, sx * 0.3, sx * (o.browTilt ?? -0.12)], 0.005);
      if (o.blush !== null) this.ball(H, P(sx * 0.078, -0.05, 0.082), [0.026 * r, 0.018 * r, 0.012 * r], { color: o.blush ?? '#e89a86', rough: 0.7, zen: 0.1, vary: 0 }, [0, sx * 0.7, 0], 8);
    }
    this.ball(H, P(0, -0.04, 0.122), [0.016 * r * (o.nose ?? 1), 0.016 * r * (o.nose ?? 1), 0.018 * r * (o.nose ?? 1)], { ...sk, top: o.blush ?? '#e8a08a' }, undefined, 8);
    const mcol = { color: '#7a3a30', rough: 0.5, vary: 0, zen: 0 };
    if (o.mouth === 'smile' || o.mouth === undefined) this.geo(H, G.torus(0.024 * r, 0.0048 * r, 5, 10, Math.PI * 0.8), P(0, -0.062, 0.108), mcol, [0.2, 0, Math.PI + Math.PI * 0.1]);
    else if (o.mouth === 'frown') this.geo(H, G.torus(0.022 * r, 0.0048 * r, 5, 10, Math.PI * 0.7), P(0, -0.096, 0.104), mcol, [-0.1, 0, Math.PI * 0.15]);
    else if (o.mouth === 'line') this.box(H, P(0, -0.078, 0.11), [0.036 * r, 0.0065 * r, 0.01], mcol, [0.2, 0, 0], 0.003);
    else if (o.mouth === 'open') this.ball(H, P(0, -0.08, 0.108), [0.02 * r, 0.016 * r, 0.01 * r], { color: '#4a1c1c', rough: 0.5, vary: 0, zen: 0 }, undefined, 8);
    return c;
  }

  /** bare limb segments; armour is layered on top by the character */
  arm(side: Side, o: { upper: O; lower: O; hand: O; ra?: number; rb?: number; rc?: number; fist?: number }): this {
    const J = this.J, A = side > 0 ? J.armL : J.armR, F = side > 0 ? J.foreL : J.foreR, Hn = side > 0 ? J.handL : J.handR;
    const ba = side > 0 ? B.armL : B.armR, bf = side > 0 ? B.foreL : B.foreR, bh = side > 0 ? B.handL : B.handR;
    const ra = o.ra ?? 0.05, rb = o.rb ?? 0.043, rc = o.rc ?? 0.038, f = o.fist ?? 1;
    this.ball(ba, A, ra * 1.12, o.upper, undefined, 10);
    this.cap(ba, A, F, ra, rb, o.upper);
    this.ball(bf, F, rb * 1.08, o.lower, undefined, 10);
    this.cap(bf, F, [Hn[0], Hn[1] + 0.02, Hn[2]], rb, rc, o.lower);
    this.ball(bh, [Hn[0], Hn[1] - 0.028, Hn[2] + 0.004], [0.043 * f, 0.048 * f, 0.05 * f], o.hand, undefined, 10);
    this.ball(bh, [Hn[0] - side * 0.02 * f, Hn[1] - 0.03, Hn[2] + 0.04 * f], [0.018 * f, 0.022 * f, 0.026 * f], o.hand, undefined, 8);
    return this;
  }
  leg(side: Side, o: { upper: O; lower: O; foot: O; ra?: number; rb?: number; rc?: number; footLen?: number; footW?: number }): this {
    const J = this.J, L = side > 0 ? J.legL : J.legR, S = side > 0 ? J.shinL : J.shinR;
    const bl = side > 0 ? B.legL : B.legR, bs = side > 0 ? B.shinL : B.shinR;
    const ra = o.ra ?? 0.062, rb = o.rb ?? 0.05, rc = o.rc ?? 0.04, fl = o.footLen ?? 0.15, fw = o.footW ?? 0.085;
    this.cap(bl, L, S, ra, rb, o.upper);
    this.ball(bs, S, rb * 1.06, o.lower, undefined, 10);
    this.cap(bs, S, [S[0], 0.06, S[2]], rb, rc, o.lower);
    this.box(bs, [S[0], 0.03, S[2] + fl * 0.24], [fw, 0.06, fl], o.foot, undefined, 0.028);
    return this;
  }

  /**
   * A cloak / cape sheet hanging behind the figure, skinned down a two-bone chain so it trails and sways.
   * top/bottom: y extents; wTop/wBot: widths; zTop/zBot: distance behind the body; folds: number of pleats.
   */
  cape(o: { color: string; hem?: string; lining?: string; yTop?: number; yBot?: number; wTop?: number; wBot?: number; zTop?: number; zBot?: number; folds?: number; ragged?: number }): this {
    const yT = o.yTop ?? 0.68, yB = o.yBot ?? 0.13, wT = o.wTop ?? 0.27, wB = o.wBot ?? 0.4, zT = o.zTop ?? -0.085, zB = o.zBot ?? -0.19, folds = o.folds ?? 4;
    const J = this.J, c1 = J.cape1[1], c2 = J.cape2[1];
    const skin = (p: THREE.Vector3): [number, number, number, number] => {
      if (p.y >= c1) return [B.chest, 1, B.cape1, 0];
      if (p.y >= c2) { const t = (c1 - p.y) / (c1 - c2); return [B.chest, Math.max(0, 0.55 - t), B.cape1, 0.45 + t]; }
      const t = Math.min(1, (c2 - p.y) / (c2 - yB)); return [B.cape1, 1 - t * 0.85, B.cape2, t * 0.85];
    };
    const shape = (p: THREE.Vector3): void => {
      const v = (p.y + 0.5), t = 1 - v;                           // v: 0 bottom … 1 top
      const w = wT + (wB - wT) * t, x = p.x * w;
      const fold = Math.sin(p.x * Math.PI * folds * 2) * 0.016 * (0.25 + t) + Math.cos(p.x * Math.PI) * 0.03 * (1 - t * 0.4);
      const wrap = -Math.pow(Math.abs(p.x) * 2, 2) * -0.06 * (1 - t * 0.6);  // shoulders wrap forward
      const rag = o.ragged ? Math.sin(p.x * 37) * o.ragged * Math.max(0, t - 0.9) * 10 : 0;
      p.set(x, yB + (yT - yB) * v + rag, zT + (zB - zT) * Math.pow(t, 1.25) + fold + wrap + p.z);
    };
    const sheet = displace(new THREE.BoxGeometry(1, 1, 0.014, 14, 9, 1), shape);
    this.s.add(sheet, { color: o.color, top: o.lining ?? o.color, rough: 0.78, zen: 0.5, ao: 0.3, vary: 0.05, skin });
    if (o.hem) {
      const hem = displace(new THREE.BoxGeometry(1.012, 0.045, 0.02, 14, 1, 1), (p) => { p.y = -0.5 + (p.y + 0.0225); shape(p); });
      this.s.add(hem, { color: o.hem, rough: 0.4, metal: 0.6, zen: 0.3, skin });
    }
    return this;
  }
}

// ───────────── display bases ─────────────
export type BaseKind = 'hero' | 'enemy' | 'npc' | 'boss' | 'spirit';
const BASE_RIM: Record<BaseKind, [string, string]> = {
  hero: ['#b8923f', '#1f1b24'], enemy: ['#8f2f2a', '#241a1a'], npc: ['#8a8f98', '#2a2a30'], boss: ['#6c5a8a', '#1c1a24'], spirit: ['#5fa88a', '#1a2824'],
};
/** A turned display base: dark lacquered plinth, coloured metal rim, scenic top. Radius is in world units. */
export function buildBase(kind: BaseKind, radius = 0.36, scenic: 'cobble' | 'grass' | 'stone' | 'moss' = 'cobble', seed = 1): Sculpt {
  const s = new Sculpt(900 + seed), [rim, body] = BASE_RIM[kind], h = 0.075;
  s.add(G.lathe([[radius * 0.5, 0], [radius, 0], [radius, 0.012], [radius * 0.97, 0.02], [radius * 0.955, h * 0.62], [radius * 0.93, h * 0.7], [radius * 0.5, h * 0.7]], 36), { color: body, rough: 0.6, zen: 0.25, vary: 0 });
  s.add(G.torus(radius * 0.985, 0.011, 6, 40), { pos: [0, 0.014, 0], rot: [Math.PI / 2, 0, 0], color: rim, metal: 0.8, rough: 0.42, zen: 0.3, vary: 0 });
  s.add(G.torus(radius * 0.93, 0.012, 6, 40), { pos: [0, h * 0.7, 0], rot: [Math.PI / 2, 0, 0], color: rim, metal: 0.8, rough: 0.42, zen: 0.3, vary: 0 });
  const top = h * 0.7, R = radius * 0.9;
  const ground = scenic === 'grass' || scenic === 'moss' ? PAL.grass : scenic === 'stone' ? PAL.cryptStone : PAL.dirt;
  s.add(G.cyl(R, R, 0.012, 28), { pos: [0, top, 0], color: ground, rough: 0.9, vary: 0.1 });
  const r = s.random;
  if (scenic === 'cobble' || scenic === 'stone') {
    const cols = scenic === 'stone' ? [PAL.cryptStone, PAL.cryptLight, PAL.cryptDark] : [PAL.stone, PAL.stoneWarm, PAL.stoneLight, PAL.stoneDark];
    for (let i = 0; i < 16; i++) {
      const a = r() * 6.28, d = Math.sqrt(r()) * R * 0.86, sz = 0.07 + r() * 0.07;
      s.add(G.stone(i + seed * 7, sz, 0.035, sz * (0.8 + r() * 0.4), 1, 0.2), { pos: [Math.cos(a) * d, top + 0.012, Math.sin(a) * d], rot: [0, r() * 3, 0], flat: true, color: cols[i % cols.length], rough: 0.8, vary: 0.1 });
    }
  } else {
    for (let i = 0; i < 26; i++) {
      const a = r() * 6.28, d = Math.sqrt(r()) * R * 0.88;
      s.add(G.cone(0.014, 0.04 + r() * 0.04, 4), { pos: [Math.cos(a) * d, top + 0.03, Math.sin(a) * d], rot: [(r() - 0.5) * 0.5, 0, (r() - 0.5) * 0.5], color: [PAL.grass, PAL.grassLight, PAL.grassDry][i % 3], rough: 0.9, zen: 0.1 });
    }
    for (let i = 0; i < 3; i++) { const a = r() * 6.28, d = r() * R * 0.8; s.add(G.stone(i + seed, 0.07, 0.04, 0.06), { pos: [Math.cos(a) * d, top + 0.012, Math.sin(a) * d], flat: true, color: PAL.stone, rough: 0.85 }); }
  }
  return s;
}
