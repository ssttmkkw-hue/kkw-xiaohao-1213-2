import * as THREE from 'three';
import { G, displace, type PartOpts, type V3 } from '../kit/geo';
import { B, type Joints } from './rig';
import type { MiniSpec } from './mini';
import type { MiniBuilder, Side } from './parts';

/**
 * The other three heroes of the Lantern Realms box: Ilyra Vey (Astral Mage), Fenn (Windtrail Ranger) and
 * Sister Maelis (Moonlight Cleric). Same construction rules as the knight: rigid parts on the shared rig, soft
 * skinning only for cloth (robe skirts, mantles, veils, scarves) and anything that should trail.
 */
type O = Omit<PartOpts, 'pos' | 'rot' | 'scale' | 'matrix'>;
type SkinFn = NonNullable<PartOpts['skin']>;
type P2 = [number, number];

const TAU = Math.PI * 2, HP = Math.PI / 2, lerp = THREE.MathUtils.lerp;
const sm = (x: number, a: number, b: number): number => { const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// shared metallic paints (never mirror-smooth)
const SILVER: O = { color: '#8a94aa', top: '#dfe5f1', metal: 0.7, rough: 0.45, zen: 0.5, vary: 0.03 };
const GOLD: O = { color: '#b08a45', top: '#ecd28c', metal: 0.72, rough: 0.45, zen: 0.45, vary: 0.02 };
const BRASS: O = { color: '#8f6f2e', top: '#cfa955', metal: 0.68, rough: 0.48, zen: 0.4, vary: 0.03 };

// ───────────────────────── sculpting helpers ─────────────────────────
/**
 * Tapered tube through points. The kit's `G.tube` currently winds its triangles inwards (inside-out when back
 * faces are culled), so the closed tube's signed volume is measured and the winding flipped when it is negative.
 */
function tube(pts: V3[], radius: number | ((t: number) => number), radial = 7, perSeg = 5): THREE.BufferGeometry {
  const g = G.tube(pts, radius, radial, perSeg), idx = g.index!, P = g.attributes.position as THREE.BufferAttribute;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  let vol = 0;
  for (let i = 0; i < idx.count; i += 3) { a.fromBufferAttribute(P, idx.getX(i)); b.fromBufferAttribute(P, idx.getX(i + 1)); c.fromBufferAttribute(P, idx.getX(i + 2)); vol += a.dot(b.cross(c)); }
  if (vol < 0) { for (let i = 0; i < idx.count; i += 3) { const t = idx.getX(i + 1); idx.setX(i + 1, idx.getX(i + 2)); idx.setX(i + 2, t); } g.computeVertexNormals(); }
  return g;
}
/** four-pointed sparkle star outline */
function star4(R: number, r = R * 0.34): P2[] {
  const p: P2[] = [];
  for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 + HP, q = i % 2 ? r : R; p.push([Math.cos(a) * q, Math.sin(a) * q]); }
  return p;
}
/** crescent moon outline, opening towards +x (outer radius R, inner radius r whose centre is shifted by d) */
function crescent(R: number, r: number, d: number, n = 9): P2[] {
  const xs = (R * R - r * r + d * d) / (2 * d), ys = Math.sqrt(Math.max(1e-9, R * R - xs * xs));
  const al = Math.atan2(ys, xs), be = Math.atan2(ys, xs - d), pts: P2[] = [];
  for (let i = 0; i <= n * 2; i++) { const a = al + (TAU - 2 * al) * i / (n * 2); pts.push([Math.cos(a) * R, Math.sin(a) * R]); }
  for (let i = 1; i < n * 2; i++) { const a = (TAU - be) - (TAU - 2 * be) * i / (n * 2); pts.push([d + Math.cos(a) * r, Math.sin(a) * r]); }
  return pts;
}
const gem = (rx: number, ry: number, rz: number): THREE.BufferGeometry => new THREE.OctahedronGeometry(1, 0).scale(rx, ry, rz);

/**
 * A sheet of cloth wrapped around the vertical axis (robe skirts, mantles, veils, tabards).
 * Angle 0 is the figure's front (+z), +π/2 its left (+x). v runs 0 (hem) … 1 (top).
 */
interface Wrap {
  yT: number; yB: number;
  /** [x, z] radii at the top / at the hem */
  rT: P2; rB: P2;
  /** centre z at the top / hem */
  zT?: number; zB?: number;
  /** pleats: count (integer on closed wraps) and relative depth */
  folds?: number; amp?: number;
  /** radius profile 0 (top) … 1 (hem); default linear */
  prof?: (t: number) => number;
  /** hem scallop height and count */
  wave?: number; waveN?: number;
}
function wrapPt(o: Wrap, a: number, v: number, off: number, out: THREE.Vector3): THREE.Vector3 {
  const t = 1 - v, e = o.prof ? o.prof(t) : t;
  const rip = 1 + (o.amp ?? 0) * Math.sin(a * (o.folds ?? 0)) * (0.12 + 0.88 * t);
  const rx = lerp(o.rT[0], o.rB[0], e) * rip + off, rz = lerp(o.rT[1], o.rB[1], e) * rip + off;
  const y = o.yB + (o.yT - o.yB) * v + (o.wave ?? 0) * Math.cos(a * (o.waveN ?? 6)) * t * t;
  return out.set(Math.sin(a) * rx, y, lerp(o.zT ?? 0, o.zB ?? 0, t) + Math.cos(a) * rz);
}
interface WrapCut { a0?: number; a1?: number; v0?: number; v1?: number; off?: number; th?: number; nu?: number; nv?: number }
function wrap(o: Wrap, c: WrapCut = {}): THREE.BufferGeometry {
  const a0 = c.a0 ?? -Math.PI, a1 = c.a1 ?? Math.PI, v0 = c.v0 ?? 0, v1 = c.v1 ?? 1, off = c.off ?? 0;
  const nu = c.nu ?? Math.max(3, Math.round(Math.abs(a1 - a0) * 8)), nv = c.nv ?? Math.max(1, Math.round((v1 - v0) * 8));
  return displace(new THREE.BoxGeometry(1, 1, c.th ?? 0.012, nu, nv, 1), (p) => { wrapPt(o, a0 + (p.x + 0.5) * (a1 - a0), v0 + (p.y + 0.5) * (v1 - v0), off + p.z, p); });
}
/** placement matrix for a flat ornament (authored in the xy plane, facing +z) lying on a wrap */
function onWrap(o: Wrap, a: number, v: number, off = 0.008, spin = 0): THREE.Matrix4 {
  const P = wrapPt(o, a, v, off, new THREE.Vector3());
  const T = wrapPt(o, a + 0.02, v, off, new THREE.Vector3()).sub(P).normalize();
  const U = wrapPt(o, a, v + 0.02, off, new THREE.Vector3()).sub(P).normalize();
  const N = new THREE.Vector3().crossVectors(T, U).normalize();
  U.crossVectors(N, T);
  const m = new THREE.Matrix4().makeBasis(T, U, N).setPosition(P);
  return spin ? m.multiply(new THREE.Matrix4().makeRotationZ(spin)) : m;
}

/**
 * Skinning for robe skirts and everything sewn onto them: the waistband follows the hips, each flank follows its
 * thigh, the lower hem trails the shin a little, and the centre line rides half-way between the two legs so the
 * cloth never tears when the legs scissor.
 */
function skirtSkin(shin = 0.5, yHip = 0.43, yLeg = 0.34): SkinFn {
  return (p) => {
    const left = p.x >= 0, leg = left ? B.legL : B.legR, other = left ? B.legR : B.legL, sh = left ? B.shinL : B.shinR;
    const ax = Math.abs(p.x), s = sm(ax, 0, 0.05);
    if (p.y >= yLeg) { const u = (1 - sm(p.y, yLeg, yHip)) * s; return [B.hips, 1 - u, leg, u]; }
    const k = shin * sm(ax, 0.05, 0.075) * sm(0.25 - p.y, 0, 0.17);
    if (k > 0) return [leg, 1 - k, sh, k];
    return [leg, 0.5 + 0.5 * s, other, 0.5 - 0.5 * s];
  };
}
/** same weights the builder's cape uses, for things that lie on the cloak (scarf tails, quiver straps) */
function capeSkin(J: Joints, yB: number): SkinFn {
  const c1 = J.cape1[1], c2 = J.cape2[1];
  return (p) => {
    if (p.y >= c1) return [B.chest, 1, B.cape1, 0];
    if (p.y >= c2) { const t = (c1 - p.y) / (c1 - c2); return [B.chest, Math.max(0, 0.55 - t), B.cape1, 0.45 + t]; }
    const t = Math.min(1, (c2 - p.y) / (c2 - yB)); return [B.cape1, 1 - t * 0.85, B.cape2, t * 0.85];
  };
}
interface CapeShape { yTop: number; yBot: number; wTop: number; wBot: number; zTop: number; zBot: number; folds: number }
/** a point on the builder's cape surface (px −0.5…0.5 across, v 0 hem…1 top), pushed `off` behind it */
function capePt(o: CapeShape, px: number, v: number, off = 0): V3 {
  const t = Math.max(0, 1 - v), w = o.wTop + (o.wBot - o.wTop) * t;
  const fold = Math.sin(px * Math.PI * o.folds * 2) * 0.016 * (0.25 + t) + Math.cos(px * Math.PI) * 0.03 * (1 - t * 0.4);
  const wr = Math.pow(Math.abs(px) * 2, 2) * 0.06 * (1 - t * 0.6);
  return [px * w, o.yBot + (o.yTop - o.yBot) * v, o.zTop + (o.zBot - o.zTop) * Math.pow(t, 1.25) + fold + wr - off];
}
/** spine below, chest above — for straps, lapels and tabards that span the waist */
const torsoSkin: SkinFn = (p) => { const w = sm(p.y, 0.5, 0.6); return [B.spine, 1 - w, B.chest, w]; };
/** shoulder mantle: lies on the chest, lifts with the upper arms */
const mantleSkin = (yTop: number, lift = 0.6): SkinFn => (p) => {
  const w = lift * sm(Math.abs(p.x), 0.115, 0.2) * sm(yTop - p.y, 0, 0.05);
  return [B.chest, 1 - w, p.x > 0 ? B.armL : B.armR, w];
};
/** head above, chest below — hair, veils and hoods that rest on the shoulders */
const drapeSkin = (yHead: number, yChest: number, max = 1): SkinFn => (p) => { const w = max * (1 - sm(p.y, yChest, yHead)); return [B.head, 1 - w, B.chest, w]; };

/** wide bell sleeve on the forearm; `droop` hangs the cuff towards bind −z (down, once the forearm is flexed) */
function bellSleeve(b: MiniBuilder, sx: Side, o: { rTop: number; rBot: number; droop: number; cloth: O; lining: O; trim?: O; len?: number }): void {
  const F = sx > 0 ? b.J.foreL : b.J.foreR, bf = sx > 0 ? B.foreL : B.foreR, L = o.len ?? 0.128, rM = lerp(o.rBot, o.rTop, 0.52);
  const sag = (p: THREE.Vector3): void => { const k = sm(-p.y, 0.02, L); p.z -= o.droop * k * k; if (p.z < 0) p.z *= 1 + 0.45 * k; p.y -= Math.max(0, -p.z) * 0.35 * k; };
  const at = { bone: bf, pos: [F[0], F[1], F[2]] as V3 };
  b.add(displace(G.lathe([[o.rBot, -L], [rM, -L * 0.5], [o.rTop, -0.012], [o.rTop * 0.86, 0.03]], 16), sag), { ...o.cloth, ...at });
  b.add(displace(G.lathe([[0.03, -L + 0.075], [o.rBot - 0.012, -L + 0.004], [o.rBot, -L]], 16), sag), { ...o.lining, ...at });
  if (o.trim) b.add(displace(G.lathe([[o.rBot, -L - 0.003], [o.rBot + 0.005, -L], [lerp(o.rBot, rM, 0.3) + 0.005, -L * 0.85], [lerp(o.rBot, rM, 0.3), -L * 0.84]], 16), sag), { ...o.trim, ...at });
}
/** hair / coif / veil shell: a tilted partial sphere open towards the face */
function shell(b: MiniBuilder, c: V3, r: number, tilt: number, reach: number, o: O, scale: V3 = [1, 1, 1]): void {
  b.geo(B.head, new THREE.SphereGeometry(r, 22, 14, 0, TAU, 0, reach), c, o, [tilt, 0, 0], scale);
}
/** tapered arc tube in the local xy plane (crescent horns, bow limbs, handles) */
function arc(R: number, a0: number, a1: number, r: (t: number) => number, n = 12, radial = 7): THREE.BufferGeometry {
  const pts: V3[] = [];
  for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n; pts.push([Math.cos(a) * R, Math.sin(a) * R, 0]); }
  return tube(pts, r, radial, 3);
}

// ───────────────────────── Ilyra Vey, the Astral Mage ─────────────────────────
function mage(b: MiniBuilder): void {
  const J = b.J;
  const ROBE: O = { color: '#272663', top: '#4543a6', rough: 0.76, zen: 0.5, vary: 0.05 };
  const DEEP: O = { color: '#1e1d54', top: '#38378f', rough: 0.76, zen: 0.5, vary: 0.05 };
  const VIO: O = { color: '#4f3894', top: '#8163cf', rough: 0.74, zen: 0.5, vary: 0.05 };
  const SASH: O = { color: '#959cc0', top: '#dde1f3', rough: 0.62, zen: 0.5, vary: 0.04 };
  const THREAD: O = { color: '#aeb8d6', top: '#eef1fb', metal: 0.45, rough: 0.5, zen: 0.4, vary: 0 };
  const CYAN = '#8fe8ff';
  const BOOT: O = { color: '#2a2440', top: '#483e69', rough: 0.66, zen: 0.4, vary: 0.04 };
  const LEATHER: O = { color: '#3b2634', top: '#5e3f50', rough: 0.7, zen: 0.4, vary: 0.05 };
  const TAN: O = { color: '#6e4e34', top: '#9a7248', rough: 0.7, zen: 0.4, vary: 0.05 };
  const WOOD: O = { color: '#4f3524', top: '#7d593b', rough: 0.66, zen: 0.4, vary: 0.06 };
  const HAIR: O = { color: '#b4acd6', top: '#f1eefb', rough: 0.58, zen: 0.5, vary: 0.05 };
  const SK = '#97623f', SKIN: O = { color: SK, rough: 0.62, zen: 0.26, vary: 0.02 };
  const skin = skirtSkin(0.5);

  // legs and pointed astronomer's boots (mostly hidden by the robe; the toes peek out)
  for (const sx of [1, -1] as Side[]) {
    const S = sx > 0 ? J.shinL : J.shinR, bs = sx > 0 ? B.shinL : B.shinR;
    b.leg(sx, { upper: DEEP, lower: BOOT, foot: BOOT, ra: 0.054, rb: 0.045, rc: 0.04, footLen: 0.15, footW: 0.082 });
    b.ball(bs, [S[0], 0.036, 0.1], [0.039, 0.031, 0.045], BOOT, undefined, 8);
    b.geo(bs, G.cone(0.024, 0.07, 8), [S[0], 0.044, 0.15], BOOT, [HP - 0.5, 0, 0]);
    b.ball(bs, [S[0], 0.07, 0.178], 0.011, SILVER, undefined, 6);
    b.ring(bs, [S[0], 0.078, 0.002], 0.044, 0.007, SILVER);
    b.box(bs, [S[0], 0.01, 0.03], [0.086, 0.018, 0.162], { color: '#17142a', rough: 0.7 }, undefined, 0.007);
  }

  // robe: violet under-robe, indigo star-coat open down the front, silver thread hems
  const UNDER: Wrap = { yT: 0.47, yB: 0.068, rT: [0.1, 0.084], rB: [0.18, 0.168], folds: 8, amp: 0.045 };
  const COAT: Wrap = { yT: 0.478, yB: 0.056, rT: [0.111, 0.094], rB: [0.202, 0.19], folds: 8, amp: 0.045, wave: 0.007, waveN: 8 };
  const A0 = 0.36;
  b.add(wrap(UNDER, { nu: 56, nv: 8 }), { ...VIO, ao: 0.4, skin });
  b.add(wrap(UNDER, { v0: 0, v1: 0.07, off: 0.004, th: 0.01, nu: 56 }), { ...THREAD, skin });
  b.add(wrap(COAT, { a0: A0, a1: TAU - A0, nu: 52, nv: 8 }), { ...ROBE, ao: 0.3, skin });
  b.add(wrap(COAT, { a0: A0, a1: TAU - A0, v0: 0, v1: 0.075, off: 0.004, th: 0.013, nu: 52 }), { ...THREAD, skin });
  b.add(wrap(COAT, { a0: A0 - 0.012, a1: A0 + 0.085, off: 0.004, th: 0.013, nu: 2, nv: 8 }), { ...THREAD, skin });
  b.add(wrap(COAT, { a0: TAU - A0 - 0.085, a1: TAU - A0 + 0.012, off: 0.004, th: 0.013, nu: 2, nv: 8 }), { ...THREAD, skin });
  const stars: [number, number, number, number][] = [
    [0.78, 0.2, 0.021, 0], [1.18, 0.44, 0.014, 1], [1.62, 0.24, 0.018, 0], [2.12, 0.5, 0.013, 0], [2.55, 0.2, 0.02, 0], [1.38, 0.64, 0.011, 0], [0.64, 0.52, 0.012, 0], [1.95, 0.76, 0.01, 1],
    [-0.82, 0.36, 0.017, 0], [-1.22, 0.17, 0.021, 0], [-1.72, 0.46, 0.014, 1], [-2.22, 0.26, 0.019, 0], [-1.46, 0.66, 0.011, 0], [-0.62, 0.62, 0.012, 0], [-2.72, 0.5, 0.014, 0], [3.05, 0.32, 0.018, 0], [-1.0, 0.8, 0.009, 0],
  ];
  for (const [a, v, r, g] of stars) {
    b.add(G.extrude(star4(r), 0.006, 0.002), g ? { color: CYAN, rough: 0.3, zen: 0, vary: 0, glow: 0.9, matrix: onWrap(COAT, a, v, 0.008, a * 3), skin } : { ...THREAD, matrix: onWrap(COAT, a, v, 0.008, a * 3), skin });
  }
  for (const [a, v] of [[0.95, 0.33], [1.42, 0.37], [1.85, 0.36], [-1.05, 0.56], [-1.95, 0.4], [-2.45, 0.42], [2.35, 0.66], [-0.75, 0.2]]) {
    b.add(G.sphere(0.0048, 6, 4), { ...THREAD, matrix: onWrap(COAT, a, v, 0.007), skin });
  }

  // hips, waist, chest
  b.ball(B.hips, [0, 0.432, 0], [0.106, 0.06, 0.088], DEEP);
  b.cap(B.spine, [0, 0.45, 0], [0, 0.54, 0], 0.093, 0.103, ROBE, 14);
  b.ball(B.chest, [0, 0.598, 0.006], [0.127, 0.1, 0.097], ROBE, undefined, 18);
  b.ball(B.chest, [0, 0.6, 0.03], [0.05, 0.098, 0.081], VIO, undefined, 12);
  b.cap(B.spine, [0, 0.47, 0.06], [0, 0.56, 0.066], 0.04, 0.046, VIO, 8);
  for (const sx of [1, -1]) {
    b.add(tube([[sx * 0.064, 0.715, 0.03], [sx * 0.06, 0.66, 0.086], [sx * 0.046, 0.58, 0.108], [sx * 0.03, 0.5, 0.107], [sx * 0.02, 0.47, 0.1]], 0.01, 7, 4), { ...THREAD, skin: torsoSkin });
  }
  // sash, belt and the things an astronomer carries
  b.geo(B.hips, G.cyl(0.113, 0.117, 0.052, 20), [0, 0.467, 0], SASH, undefined, [1, 1, 0.86]);
  b.geo(B.hips, G.torus(0.118, 0.0075, 6, 24), [0, 0.46, 0], LEATHER, [HP, 0, 0], [1, 0.86, 1]);
  b.ball(B.hips, [-0.052, 0.466, 0.098], [0.027, 0.023, 0.018], SASH, undefined, 8);
  b.add(wrap(COAT, { a0: -0.62, a1: -0.44, v0: 0.42, v1: 0.985, off: 0.013, th: 0.01, nu: 2, nv: 5 }), { ...SASH, ao: 0.2, skin });
  b.add(wrap(COAT, { a0: -0.46, a1: -0.34, v0: 0.6, v1: 0.985, off: 0.016, th: 0.01, nu: 2, nv: 4 }), { ...SASH, skin });
  b.add(wrap(COAT, { a0: -0.62, a1: -0.44, v0: 0.42, v1: 0.45, off: 0.016, th: 0.012, nu: 2, nv: 1 }), { ...THREAD, skin });
  b.geo(B.hips, G.extrude(crescent(0.027, 0.022, 0.013), 0.009, 0.0025), [0.004, 0.464, 0.106], SILVER, [0, 0, HP]);
  b.ball(B.hips, [0.004, 0.473, 0.11], 0.0085, { color: CYAN, rough: 0.25, zen: 0, vary: 0, glow: 0.8 }, undefined, 8);
  // spellbook on the left hip
  const COVER: O = { color: '#1c4658', top: '#327a92', rough: 0.6, zen: 0.4, vary: 0.04 };
  b.s.push([0.146, 0.392, 0.026], [0, 0.1, -0.12]);
  b.box(B.hips, [0, 0, 0.002], [0.026, 0.1, 0.08], { color: '#d9cba6', top: '#f1e8cc', rough: 0.8, zen: 0.3, vary: 0.03 }, undefined, 0.003);
  for (const s of [1, -1]) b.box(B.hips, [s * 0.016, 0, 0], [0.0075, 0.114, 0.09], COVER, undefined, 0.0035);
  b.box(B.hips, [0, 0, -0.043], [0.039, 0.114, 0.009], COVER, undefined, 0.004);
  for (const y of [-0.036, 0.036]) b.box(B.hips, [0, y, -0.044], [0.042, 0.009, 0.011], SILVER, undefined, 0.003);
  for (const [y, z] of [[0.048, 0.037], [-0.048, 0.037], [0.048, -0.034], [-0.048, -0.034]]) b.box(B.hips, [0.0185, y, z], [0.006, 0.02, 0.02], SILVER, undefined, 0.003);
  b.geo(B.hips, G.extrude(star4(0.026), 0.006, 0.002), [0.021, 0, 0.002], SILVER, [0, HP, 0]);
  b.ball(B.hips, [0.0235, 0, 0.002], 0.0075, { color: CYAN, rough: 0.25, zen: 0, vary: 0, glow: 0.8 }, undefined, 8);
  b.box(B.hips, [0, -0.012, 0.045], [0.044, 0.016, 0.007], LEATHER, undefined, 0.003);
  b.ball(B.hips, [0.012, -0.012, 0.05], 0.006, SILVER, undefined, 6);
  for (const z of [-0.022, 0.026]) b.box(B.hips, [-0.006, 0.066, z], [0.007, 0.05, 0.013], LEATHER, [0, 0, -0.2], 0.003);
  b.s.pop();
  // scroll case on the right hip, a pouch and a little vial of starlight
  b.s.push([-0.142, 0.405, -0.012], [0.5, 0, 0.14]);
  b.cyl(B.hips, [0, 0, 0], 0.024, 0.024, 0.125, TAN, undefined, 10);
  for (const y of [-0.064, 0.064]) b.cyl(B.hips, [0, y, 0], 0.027, 0.027, 0.016, SILVER, undefined, 10);
  b.ball(B.hips, [0, 0.076, 0], [0.018, 0.012, 0.018], SILVER, undefined, 8);
  b.ring(B.hips, [0, 0.012, 0], 0.025, 0.004, LEATHER);
  b.geo(B.hips, G.extrude(star4(0.014), 0.005, 0.0015), [-0.0245, -0.02, 0], THREAD, [0, -HP, 0]);
  b.s.pop();
  b.ball(B.hips, [-0.1, 0.425, 0.066], [0.03, 0.034, 0.024], LEATHER, [0, -0.9, 0], 10);
  b.box(B.hips, [-0.104, 0.44, 0.072], [0.05, 0.024, 0.03], { ...LEATHER, color: '#4a3040' }, [0, -0.9, 0], 0.009);
  b.ball(B.hips, [-0.117, 0.432, 0.088], 0.006, SILVER, undefined, 6);
  b.cyl(B.hips, [0.078, 0.443, 0.1], 0.006, 0.006, 0.022, SILVER, undefined, 6);
  b.ball(B.hips, [0.078, 0.418, 0.102], [0.016, 0.019, 0.016], { color: CYAN, top: '#e6fbff', rough: 0.2, zen: 0, vary: 0, glow: 1.1 }, undefined, 10);
  b.cyl(B.hips, [0.078, 0.457, 0.1], 0.0075, 0.0065, 0.01, TAN, undefined, 6);

  // arms: fitted upper sleeve, violet under-sleeve, wide star-coat bell sleeve with a silver cuff
  for (const sx of [1, -1] as Side[]) {
    const Hn = sx > 0 ? J.handL : J.handR, bf = sx > 0 ? B.foreL : B.foreR;
    b.arm(sx, { upper: ROBE, lower: VIO, hand: SKIN, ra: 0.047, rb: 0.041, rc: 0.035, fist: 0.95 });
    bellSleeve(b, sx, { rTop: 0.05, rBot: 0.08, droop: 0.03, cloth: ROBE, lining: { ...VIO, color: '#3a2a70' }, trim: THREAD });
    b.ring(bf, [Hn[0], Hn[1] + 0.022, 0], 0.037, 0.006, SILVER);
  }
  b.ball(B.foreL, [J.handL[0] + 0.036, J.handL[1] + 0.022, 0.006], 0.008, { color: CYAN, rough: 0.25, zen: 0, vary: 0, glow: 0.8 }, undefined, 6);

  // star mantle over the shoulders + short cape behind
  const MAN: Wrap = { yT: 0.748, yB: 0.612, rT: [0.058, 0.056], rB: [0.212, 0.136], zT: -0.004, zB: -0.006, prof: (t) => 1 - Math.pow(1 - t, 3), wave: 0.014, waveN: 10 };
  const mskin = mantleSkin(0.748);
  b.cape({ color: '#463188', lining: '#7355c2', hem: '#b9c2dc', yTop: 0.7, yBot: 0.3, wTop: 0.28, wBot: 0.36, zTop: -0.105, zBot: -0.17, folds: 3 });
  b.add(wrap(MAN, { nu: 50, nv: 8, th: 0.012 }), { ...DEEP, skin: mskin });
  b.add(wrap(MAN, { v0: 0, v1: 0.17, off: 0.004, th: 0.013, nu: 50, nv: 2 }), { ...THREAD, skin: mskin });
  for (const a of [0.72, -0.72, 1.57, -1.57, 2.45, -2.45, 3.14]) b.add(G.extrude(star4(0.017), 0.006, 0.002), { ...THREAD, matrix: onWrap(MAN, a, 0.45, 0.008, a), skin: mskin });
  b.add(G.extrude(crescent(0.03, 0.025, 0.014), 0.01, 0.003), { ...SILVER, matrix: onWrap(MAN, 0, 0.5, 0.01, HP), skin: mskin });
  b.add(gem(0.012, 0.017, 0.008), { color: CYAN, top: '#e6fbff', rough: 0.2, zen: 0, vary: 0, glow: 1.0, flat: true, matrix: onWrap(MAN, 0, 0.56, 0.014), skin: mskin });

  // head: warm brown skin, moon-pale hair, star-cyan eyes
  const c = b.head({ skin: SK, eye: '#3fb6e2', brow: '#e2dcf2', mouth: 'smile', browTilt: -0.05, blush: '#b9684c', lash: true, eyeScale: 1.08, jaw: 0.96 });
  b.geo(B.head, G.extrude(star4(0.012), 0.004, 0.001), [c[0] + 0.083, c[1] - 0.03, c[2] + 0.1], { color: CYAN, rough: 0.3, zen: 0, vary: 0, glow: 0.7 }, [0, 0.62, 0.3]);
  b.ball(B.head, [c[0] + 0.068, c[1] - 0.05, c[2] + 0.106], 0.004, { color: CYAN, rough: 0.3, zen: 0, vary: 0, glow: 0.7 }, undefined, 5);
  shell(b, [c[0], c[1] + 0.004, c[2] - 0.012], 0.134, -0.75, 1.75, HAIR);
  b.ball(B.head, [c[0], c[1] - 0.04, c[2] - 0.05], [0.116, 0.078, 0.082], HAIR, undefined, 12);
  for (const sx of [1, -1]) {
    b.ball(B.head, [c[0] + sx * 0.052, c[1] + 0.082, c[2] + 0.088], [0.062, 0.03, 0.04], HAIR, [0.35, 0, -sx * 0.55], 10);
    b.add(tube([[sx * 0.1, c[1] + 0.07, c[2] + 0.075], [sx * 0.128, c[1] + 0.0, c[2] + 0.07], [sx * 0.13, c[1] - 0.07, c[2] + 0.058], [sx * 0.118, c[1] - 0.115, c[2] + 0.062]], (t) => 0.024 - 0.015 * t, 7, 4), { ...HAIR, bone: B.head });
  }
  // a long braid over the left shoulder, bound with star-cyan rings
  const braid: V3[] = [[0.1, 0.78, -0.03], [0.128, 0.735, 0.04], [0.112, 0.68, 0.128], [0.094, 0.6, 0.134], [0.084, 0.53, 0.122], [0.08, 0.485, 0.124]];
  b.add(tube(braid, (t) => (0.024 - 0.006 * t) * (1 + 0.16 * Math.abs(Math.sin(t * 24))), 8, 6), { ...HAIR, skin: drapeSkin(0.775, 0.725) });
  b.ring(B.chest, [0.103, 0.64, 0.132], 0.024, 0.006, { color: CYAN, rough: 0.3, zen: 0, vary: 0, glow: 0.8 }, [HP - 0.15, 0, 0.2]);
  b.ring(B.spine, [0.081, 0.5, 0.123], 0.02, 0.006, SILVER, [HP, 0, 0.05]);
  b.geo(B.spine, G.cone(0.02, 0.05, 7), [0.079, 0.468, 0.124], HAIR, [Math.PI, 0, 0]);
  b.geo(B.head, G.torus(0.017, 0.004, 5, 12), [c[0] - 0.128, c[1] - 0.055, c[2] + 0.012], SILVER, [0, HP, 0]);

  // the hat: wide floppy brim pushed back off the face, tall crooked crown whose tip sways
  const hatM = new THREE.Matrix4().compose(new THREE.Vector3(c[0], c[1] + 0.066, c[2] - 0.022), new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.3, 0, 0.07)), new THREE.Vector3(1, 1, 1));
  const hp = (x: number, y: number, z: number): V3 => { const v = new THREE.Vector3(x, y, z).applyMatrix4(hatM); return [v.x, v.y, v.z]; };
  const hatSkin: SkinFn = (p) => { const w = 0.9 * sm(p.y, 1.0, 1.15); return [B.head, 1 - w, B.aux, w]; };
  const flop = (p: THREE.Vector3): void => { const r = Math.hypot(p.x, p.z), a = Math.atan2(p.x, p.z), k = sm(r, 0.12, 0.235); p.y += k * (0.018 * Math.cos(2 * a) + 0.01 * Math.sin(3 * a + 0.6)); };
  b.add(displace(G.lathe([[0.112, -0.004], [0.2, -0.011], [0.23, -0.005], [0.237, 0.003]], 36), flop), { ...VIO, color: '#3c2c7c', bone: B.head, matrix: hatM });
  b.add(displace(G.lathe([[0.237, 0.003], [0.229, 0.01], [0.19, 0.005], [0.118, 0.016]], 36), flop), { ...DEEP, bone: B.head, matrix: hatM });
  b.add(displace(G.lathe([[0.238, -0.002], [0.243, 0.004], [0.236, 0.011]], 36), flop), { ...THREAD, bone: B.head, matrix: hatM });
  const crownPts = ([[0, 0.004, 0], [0, 0.09, -0.002], [0.004, 0.17, -0.02], [0.014, 0.235, -0.058], [0.032, 0.28, -0.115], [0.046, 0.292, -0.172], [0.05, 0.27, -0.215]] as V3[]).map((q) => hp(...q));
  b.add(tube(crownPts, (t) => 0.114 * Math.pow(1 - t, 0.9) + 0.013 + 0.004 * Math.sin(t * 34) * (1 - t), 16, 6), { ...DEEP, top: '#3f3e9c', skin: hatSkin });
  const bandM = hatM.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.03, 0)).multiply(new THREE.Matrix4().makeRotationX(HP));
  b.add(G.torus(0.121, 0.013, 6, 28), { ...VIO, top: '#9a7ee0', bone: B.head, matrix: bandM });
  const onHat = (a: number, y: number, out = 0.006): THREE.Matrix4 => {
    const rho = 0.114 * Math.pow(1 - y / 0.44, 0.9) + 0.013 + out, zc = y < 0.09 ? 0 : -0.02 * (y - 0.09) / 0.08;
    const N = new THREE.Vector3(Math.sin(a), 0.28, Math.cos(a)).normalize(), T = new THREE.Vector3(Math.cos(a), 0, -Math.sin(a)), U = new THREE.Vector3().crossVectors(N, T);
    return hatM.clone().multiply(new THREE.Matrix4().makeBasis(T, U, N).setPosition(Math.sin(a) * rho, y, Math.cos(a) * rho + zc));
  };
  b.add(G.extrude(crescent(0.028, 0.023, 0.013), 0.009, 0.0025), { ...SILVER, matrix: onHat(-0.5, 0.034, 0.012).multiply(new THREE.Matrix4().makeRotationZ(HP)), skin: hatSkin });
  b.add(gem(0.009, 0.013, 0.007), { color: CYAN, rough: 0.2, zen: 0, vary: 0, glow: 0.9, flat: true, matrix: onHat(-0.5, 0.044, 0.016), skin: hatSkin });
  for (const [a, y, r] of [[0.55, 0.1, 0.02], [-1.3, 0.14, 0.015], [1.7, 0.085, 0.016], [0.05, 0.17, 0.012], [2.7, 0.13, 0.018], [-2.3, 0.09, 0.014]]) b.add(G.extrude(star4(r), 0.006, 0.002), { ...THREAD, matrix: onHat(a, y), skin: hatSkin });
  const tip = crownPts[crownPts.length - 1];
  b.cap(B.aux, [tip[0], tip[1] + 0.004, tip[2]], [tip[0], tip[1] - 0.05, tip[2] - 0.004], 0.003, 0.003, THREAD, 5);
  b.add(gem(0.016, 0.022, 0.016), { color: CYAN, top: '#e6fbff', rough: 0.2, zen: 0, vary: 0, glow: 1.3, flat: true, bone: B.aux, pos: [tip[0], tip[1] - 0.07, tip[2] - 0.004] });
  b.ball(B.aux, [tip[0], tip[1], tip[2]], 0.016, SILVER, undefined, 8);

  // the astral staff, authored along +z through the right fist so the flexed forearm carries it upright
  const h: V3 = [J.handR[0], J.handR[1] - 0.03, J.handR[2] + 0.004], SR = B.handR;
  b.s.push(h, [HP, 0, 0]);                       // staff frame: +y up the shaft, +z forward, x across
  b.s.push([0, 0, 0], [0, 0, STAFF_TILT]);       // canted outward so the crystal clears the hat brim in her resting pose
  b.cyl(SR, [0, -0.045, 0], 0.013, 0.0155, 0.87, WOOD, undefined, 8);
  b.cyl(SR, [0, 0, 0], 0.0175, 0.0175, 0.12, { ...VIO, color: '#3a2a70', rough: 0.66 }, undefined, 8);
  for (const y of [-0.066, 0.066, 0.2, 0.3]) b.ring(SR, [0, y, 0], 0.0165, 0.0055, SILVER);
  b.cyl(SR, [0, -0.462, 0], 0.0165, 0.011, 0.05, SILVER, undefined, 8);
  b.ball(SR, [0, -0.49, 0], 0.012, SILVER, undefined, 8);
  b.geo(SR, G.lathe([[0.014, 0], [0.021, 0.012], [0.016, 0.032], [0.024, 0.052], [0.031, 0.06], [0.012, 0.068]], 10), [0, 0.378, 0], SILVER);
  // crescent cradle (faces forward), orrery ring, floating crystal
  b.geo(SR, arc(0.074, -HP - 2.7, -HP + 1.45, (t) => 0.0035 + 0.0125 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.08)), 0.8), 16, 8), [0, 0.52, 0], SILVER, undefined, [1, 1, 0.62]);
  b.add(G.extrude(star4(0.022), 0.008, 0.002), { ...SILVER, bone: SR, pos: [Math.cos(-HP - 2.7) * 0.074, 0.52 + Math.sin(-HP - 2.7) * 0.074 + 0.012, 0] });
  b.geo(SR, G.torus(0.05, 0.0035, 5, 28), [0, 0.522, 0], SILVER, [HP + 0.45, 0, 0.5]);
  b.ball(SR, [0.044, 0.5, 0.012], 0.0085, SILVER, undefined, 8);
  b.ball(SR, [-0.04, 0.548, -0.018], 0.006, { color: CYAN, rough: 0.25, zen: 0, vary: 0, glow: 1.4 }, undefined, 6);
  b.add(gem(0.026, 0.048, 0.026), { color: '#5fd4f7', top: '#c9f6ff', rough: 0.15, zen: 0, vary: 0, glow: 2.0, flat: true, bone: SR, pos: [0, 0.524, 0], rot: [0, 0.5, 0] });
  b.s.pop();
  b.s.pop();
}


// ───────────────────────── Fenn, the Windtrail Ranger ─────────────────────────
function ranger(b: MiniBuilder): void {
  const J = b.J;
  const CLOAK: O = { color: '#2d4a2b', top: '#56794a', rough: 0.8, zen: 0.5, vary: 0.06 };
  const TUNIC: O = { color: '#465c34', top: '#6f8a52', rough: 0.76, zen: 0.5, vary: 0.05 };
  const JERKIN: O = { color: '#6d4e30', top: '#ac8552', rough: 0.68, zen: 0.45, vary: 0.06 };
  const DARK: O = { color: '#33211a', top: '#573b29', rough: 0.7, zen: 0.4, vary: 0.05 };
  const TROU: O = { color: '#48483e', top: '#6d6b5a', rough: 0.8, zen: 0.45, vary: 0.05 };
  const BOOT: O = { color: '#472d1d', top: '#6f4a2d', rough: 0.68, zen: 0.4, vary: 0.05 };
  const RUST: O = { color: '#9a3e23', top: '#d2703c', rough: 0.76, zen: 0.5, vary: 0.05 };
  const HAIR: O = { color: '#2b1a12', top: '#54361f', rough: 0.7, zen: 0.45, vary: 0.06 };
  const BONE: O = { color: '#cdbf9c', top: '#efe6cc', rough: 0.6, zen: 0.35, vary: 0.03 };
  const YEW: O = { color: '#7a4e24', top: '#b98444', rough: 0.6, zen: 0.4, vary: 0.05 };
  const SK = '#d39d74', SKIN: O = { color: SK, rough: 0.62, zen: 0.26, vary: 0.02 };
  const skin = skirtSkin(0);

  // legs: worn trousers, soft boots with turned-down cuffs and buckled straps
  for (const sx of [1, -1] as Side[]) {
    const S = sx > 0 ? J.shinL : J.shinR, bs = sx > 0 ? B.shinL : B.shinR;
    b.leg(sx, { upper: TROU, lower: BOOT, foot: BOOT, ra: 0.057, rb: 0.047, rc: 0.041, footLen: 0.15, footW: 0.082 });
    b.cyl(bs, [S[0], 0.192, 0.002], 0.059, 0.052, 0.044, { ...JERKIN, color: '#5e4028', top: '#8a6442' }, undefined, 12);
    b.ring(bs, [S[0], 0.171, 0.002], 0.053, 0.006, DARK);
    for (const y of [0.125, 0.078]) {
      b.ring(bs, [S[0], y, 0.002], y > 0.1 ? 0.047 : 0.044, 0.0065, DARK);
      b.box(bs, [S[0] + sx * 0.047, y, 0.008], [0.012, 0.022, 0.02], BRASS, undefined, 0.004);
    }
    b.ball(bs, [S[0], 0.034, 0.1], [0.04, 0.032, 0.043], BOOT, undefined, 8);
    b.box(bs, [S[0], 0.01, 0.03], [0.088, 0.018, 0.166], { color: '#2a1a10', rough: 0.75 }, undefined, 0.007);
    b.ball(bs, [S[0], S[1] + 0.006, 0.03], [0.044, 0.05, 0.034], DARK, undefined, 8);
  }
  b.ring(B.legR, [J.legR[0] - 0.003, 0.258, 0], 0.054, 0.007, DARK);
  b.box(B.legR, [J.legR[0] - 0.058, 0.258, 0.012], [0.024, 0.05, 0.042], DARK, [0, 0, 0.06], 0.008);
  b.ball(B.legR, [J.legR[0] - 0.071, 0.268, 0.012], 0.006, BRASS, undefined, 6);

  // tunic skirt under split leather tassets
  const TS: Wrap = { yT: 0.47, yB: 0.285, rT: [0.108, 0.09], rB: [0.148, 0.126], folds: 6, amp: 0.04, wave: 0.008, waveN: 6 };
  const JS: Wrap = { yT: 0.47, yB: 0.322, rT: [0.114, 0.096], rB: [0.153, 0.131] };
  b.add(wrap(TS, { nu: 44, nv: 5 }), { ...TUNIC, ao: 0.35, skin });
  b.add(wrap(TS, { v0: 0, v1: 0.12, off: 0.003, th: 0.01, nu: 44, nv: 1 }), { color: '#8b9a5a', top: '#a9b674', rough: 0.7, zen: 0.4, vary: 0.03, skin });
  for (const [a0, a1] of [[0.1, 1.3], [-1.3, -0.1], [1.72, TAU - 1.72]]) {
    b.add(wrap(JS, { a0, a1, th: 0.014, nv: 3 }), { ...JERKIN, ao: 0.3, skin });
    b.add(wrap(JS, { a0, a1, v0: 0, v1: 0.14, off: 0.003, th: 0.014, nv: 1 }), { ...DARK, skin });
  }
  // hips and torso: laced jerkin over the green tunic
  b.ball(B.hips, [0, 0.425, 0], [0.105, 0.065, 0.087], TROU);
  b.cap(B.spine, [0, 0.45, 0], [0, 0.54, 0], 0.093, 0.103, JERKIN, 14);
  b.ball(B.chest, [0, 0.598, 0.006], [0.125, 0.098, 0.096], JERKIN, undefined, 18);
  b.ball(B.chest, [0, 0.645, 0.03], [0.046, 0.062, 0.074], TUNIC, undefined, 10);
  b.add(G.rbox(0.012, 0.14, 0.012, 0.004), { ...DARK, pos: [0, 0.535, 0.101], skin: torsoSkin });
  for (let i = 0; i < 4; i++) b.add(G.rbox(0.044, 0.0065, 0.008, 0.003), { color: '#d8c8a0', rough: 0.7, vary: 0.02, pos: [0, 0.49 + i * 0.033, 0.106], rot: [0, 0, i % 2 ? 0.45 : -0.45], skin: torsoSkin });
  for (const sx of [1, -1]) b.add(tube([[sx * 0.06, 0.7, 0.045], [sx * 0.05, 0.66, 0.088], [sx * 0.022, 0.61, 0.104], [sx * 0.008, 0.585, 0.104]], 0.009, 6, 4), { ...DARK, bone: B.chest });
  b.geo(B.hips, G.cyl(0.115, 0.117, 0.036, 18), [0, 0.457, 0], DARK, undefined, [1, 1, 0.86]);
  b.box(B.hips, [0, 0.457, 0.101], [0.04, 0.044, 0.012], BRASS, undefined, 0.007);
  b.box(B.hips, [0, 0.457, 0.105], [0.022, 0.026, 0.01], DARK, undefined, 0.004);
  // quiver strap across the chest (right shoulder → left hip)
  b.geo(B.chest, G.torus(0.126, 0.0105, 6, 28), [0, 0.598, 0.004], DARK, [HP, -0.85, 0], [1, 0.8, 1]);
  b.box(B.chest, [0.012, 0.588, 0.106], [0.026, 0.03, 0.01], BRASS, [0, 0, -0.85], 0.005);
  // hunting knife on the right hip, belt pouch on the left
  b.s.push([-0.1, 0.395, 0.078], [0.2, -0.3, 0.3]);
  b.box(B.hips, [0, -0.04, 0], [0.03, 0.1, 0.016], DARK, undefined, 0.007);
  b.box(B.hips, [0, -0.085, 0], [0.024, 0.02, 0.018], BRASS, undefined, 0.006);
  b.box(B.hips, [0, 0.014, 0], [0.044, 0.011, 0.02], BRASS, undefined, 0.004);
  b.cyl(B.hips, [0, 0.05, 0], 0.011, 0.0125, 0.06, BONE, undefined, 7);
  b.ball(B.hips, [0, 0.084, 0], [0.014, 0.011, 0.014], BRASS, undefined, 7);
  b.s.pop();
  b.box(B.hips, [0.1, 0.412, 0.07], [0.058, 0.062, 0.036], { ...JERKIN, color: '#5e4028', top: '#8a6442' }, [0, 0.6, 0], 0.014);
  b.box(B.hips, [0.102, 0.428, 0.074], [0.062, 0.032, 0.038], DARK, [0, 0.6, 0], 0.012);
  b.ball(B.hips, [0.114, 0.416, 0.09], 0.0065, BRASS, undefined, 6);

  // arms: rolled sleeves, archer's bracer on the bow arm, shooting glove on the string hand
  for (const sx of [1, -1] as Side[]) {
    const A = sx > 0 ? J.armL : J.armR, F = sx > 0 ? J.foreL : J.foreR, Hn = sx > 0 ? J.handL : J.handR, ba = sx > 0 ? B.armL : B.armR, bf = sx > 0 ? B.foreL : B.foreR;
    b.arm(sx, { upper: TUNIC, lower: SKIN, hand: sx < 0 ? DARK : SKIN, ra: 0.046, rb: 0.04, rc: 0.035, fist: 0.96 });
    b.cyl(ba, [lerp(A[0], F[0], 0.8), lerp(A[1], F[1], 0.8), 0], 0.051, 0.048, 0.032, { ...TUNIC, color: '#5a7244' }, undefined, 10);
    const k = sx > 0 ? 0.24 : 0.52;
    b.cap(bf, [lerp(F[0], Hn[0], k), lerp(F[1], Hn[1], k), 0], [Hn[0], Hn[1] + 0.03, 0], 0.045, 0.041, sx > 0 ? JERKIN : DARK, 10);
    b.ring(bf, [Hn[0], Hn[1] + 0.034, 0], 0.042, 0.0055, sx > 0 ? DARK : BRASS);
    if (sx > 0) {
      b.ring(bf, [lerp(F[0], Hn[0], 0.5), lerp(F[1], Hn[1], 0.5), 0], 0.045, 0.0055, DARK);
      b.ring(bf, [lerp(F[0], Hn[0], 0.3), lerp(F[1], Hn[1], 0.3), 0], 0.046, 0.0055, DARK);
      for (const t of [0.4, 0.62]) b.ball(bf, [lerp(F[0], Hn[0], t) + 0.044, lerp(F[1], Hn[1], t), 0], 0.006, BRASS, undefined, 6);
    }
  }

  // forest cloak: back sheet, open shoulder mantle, hood thrown back
  const CS: CapeShape = { yTop: 0.7, yBot: 0.17, wTop: 0.28, wBot: 0.38, zTop: -0.125, zBot: -0.21, folds: 4 };
  b.cape({ color: '#2d4a2b', lining: '#56794a', ...CS, ragged: 0.012 });
  const MAN: Wrap = { yT: 0.74, yB: 0.63, rT: [0.062, 0.06], rB: [0.2, 0.131], zT: -0.006, zB: -0.008, prof: (t) => 1 - Math.pow(1 - t, 3), wave: 0.008, waveN: 7 };
  const mskin = mantleSkin(0.74), M0 = 0.52;
  b.add(wrap(MAN, { a0: M0, a1: TAU - M0, nu: 44, nv: 8, th: 0.013 }), { ...CLOAK, skin: mskin });
  b.add(wrap(MAN, { a0: M0, a1: TAU - M0, v0: 0.05, v1: 0.12, off: 0.004, th: 0.012, nu: 44, nv: 1 }), { color: '#7d9454', rough: 0.7, vary: 0.02, skin: mskin });
  const leaf = (L: number, W: number): P2[] => [[0, 0], [W * 0.5, L * 0.3], [W * 0.42, L * 0.62], [0, L], [-W * 0.42, L * 0.62], [-W * 0.5, L * 0.3]];
  b.add(G.extrude(leaf(0.05, 0.034), 0.008, 0.002), { ...BRASS, matrix: onWrap(MAN, M0 + 0.1, 0.42, 0.009, 0.5), skin: mskin });
  b.add(G.extrude(leaf(0.05, 0.034), 0.008, 0.002), { ...BRASS, matrix: onWrap(MAN, TAU - M0 - 0.1, 0.42, 0.009, -0.5), skin: mskin });
  b.ball(B.chest, [0, 0.728, -0.094], [0.1, 0.046, 0.06], CLOAK, [0.3, 0, 0], 12);
  for (const sx of [1, -1]) b.ball(B.chest, [sx * 0.084, 0.73, -0.045], [0.046, 0.038, 0.062], CLOAK, [0, sx * 0.4, 0], 10);
  b.geo(B.chest, G.cone(0.078, 0.17, 9), [0, 0.652, -0.15], { ...CLOAK, top: '#577845' }, [Math.PI + 0.24, 0, 0], [1, 1, 0.6]);
  b.geo(B.chest, G.torus(0.066, 0.012, 6, 14, Math.PI), [0, 0.744, -0.09], { ...CLOAK, color: '#56733f' }, [-HP + 0.3, 0, 0]);

  // russet scarf: wrapped high, knotted at the left collarbone, one end trailing down the cloak
  b.geo(B.chest, G.torus(0.075, 0.03, 8, 20), [0, 0.716, 0.004], RUST, [HP + 0.22, 0, 0], [1, 1, 0.85]);
  b.ball(B.chest, [0.07, 0.694, 0.08], [0.03, 0.028, 0.026], RUST, undefined, 10);
  b.geo(B.chest, tube([[0, 0, 0], [0.007, -0.05, 0.022], [0.01, -0.105, 0.02], [0.006, -0.15, 0.014]], (t) => 0.016 - 0.004 * t, 6, 4), [0.072, 0.69, 0.084], RUST, undefined, [1.7, 1, 0.55]);
  for (const dx of [-0.014, 0, 0.014]) b.geo(B.chest, G.cone(0.006, 0.024, 4), [0.083 + dx, 0.527, 0.094], { ...RUST, color: '#7a2f1c' }, [Math.PI, 0, 0]);
  const cskin = capeSkin(J, CS.yBot), tmp = new THREE.Vector3();
  b.add(displace(new THREE.BoxGeometry(1, 1, 0.011, 2, 12, 1), (p) => {
    const v = lerp(0.36, 1.0, p.y + 0.5), px = 0.2 + p.x * 0.17 + 0.03 * Math.sin(v * 7);
    const q = capePt(CS, px, v, 0.016 + p.z);
    if (q[1] > 0.6) q[2] = Math.min(q[2], wrapPt(MAN, Math.PI - 0.5, THREE.MathUtils.clamp((q[1] - MAN.yB) / (MAN.yT - MAN.yB), 0, 1), 0.016 + p.z, tmp).z - 0.02 * sm(q[1], 0.6, 0.64));
    p.set(q[0], q[1], q[2]);
  }), { ...RUST, ao: 0.25, skin: cskin });
  for (const dx of [-0.02, 0, 0.02]) { const q = capePt(CS, 0.2 + 0.03 * Math.sin(0.36 * 7) + dx * 2.2, 0.35, 0.018); b.add(G.cone(0.007, 0.03, 4), { ...RUST, color: '#7a2f1c', pos: q, rot: [Math.PI, 0, 0], skin: cskin }); }

  // head: sun-browned, freckled, a crooked grin; wind-tossed chestnut hair under a leather band with a hawk feather
  const c = b.head({ skin: SK, eye: '#4f8a3c', brow: '#3a2416', mouth: 'smile', browTilt: 0.07, blush: '#e09078', jaw: 0.97, nose: 1.05 });
  const face = (x: number, y: number): V3 => [c[0] + x, c[1] + y, c[2] + Math.sqrt(Math.max(0, 0.0149 - x * x - y * y)) - 0.001];
  for (const [x, y] of [[0.05, -0.034], [0.066, -0.028], [0.036, -0.027], [-0.05, -0.034], [-0.066, -0.028], [-0.036, -0.027], [0.058, -0.046], [-0.058, -0.046]]) b.ball(B.head, face(x, y), 0.0038, { color: '#a06a44', rough: 0.7, zen: 0, vary: 0 }, undefined, 5);
  for (const [x, y] of [[-0.07, -0.074], [-0.058, -0.088]]) b.ball(B.head, face(x, y), [0.014, 0.0042, 0.005], { color: '#4f7a3e', rough: 0.75, zen: 0, vary: 0 }, [0, -0.62, 0.32], 6);   // moss war-paint
  for (const y of [-0.052, -0.066]) b.box(B.head, face(-0.08, y), [0.03, 0.0065, 0.006], { color: '#4a6a36', rough: 0.7, vary: 0 }, [0, -0.72, -0.18], 0.002);
  shell(b, [c[0], c[1] + 0.006, c[2] - 0.01], 0.133, -0.7, 1.78, HAIR);
  for (const [x, y, z, rx, rz, l] of [[0.075, 0.07, 0.085, 1.9, -0.5, 0.07], [0.035, 0.082, 0.1, 2.0, -0.75, 0.075], [-0.01, 0.086, 0.105, 2.0, -0.9, 0.07], [-0.055, 0.08, 0.095, 2.0, -0.6, 0.065], [-0.09, 0.066, 0.075, 2.1, -0.1, 0.06]]) {
    b.geo(B.head, G.cone(0.026, l, 6), [c[0] + x, c[1] + y, c[2] + z], HAIR, [rx, 0, rz], [1, 1, 0.6]);
  }
  for (const [x, y, z, rx, rz, l] of [[0.05, 0.125, 0.02, -0.5, -0.5, 0.075], [-0.04, 0.13, 0.0, -0.7, 0.4, 0.08], [0.0, 0.132, -0.04, -1.0, -0.1, 0.085], [0.085, 0.09, -0.04, -0.8, -1.0, 0.07], [-0.09, 0.085, -0.05, -0.9, 0.9, 0.07], [0.04, 0.09, -0.1, -1.5, -0.3, 0.075], [-0.045, 0.085, -0.1, -1.5, 0.35, 0.07], [0.02, 0.118, 0.055, 0.1, -0.7, 0.06]]) {
    b.geo(B.head, G.cone(0.03, l, 6), [c[0] + x, c[1] + y, c[2] + z], HAIR, [rx, 0, rz]);
  }
  for (const sx of [1, -1]) b.geo(B.head, G.cone(0.017, 0.06, 5), [c[0] + sx * 0.118, c[1] - 0.012, c[2] + 0.04], HAIR, [Math.PI, 0, sx * 0.12], [1, 1, 0.6]);
  b.add(tube([[0, c[1] + 0.03, c[2] - 0.122], [0, c[1] - 0.008, c[2] - 0.172], [0.008, c[1] - 0.06, c[2] - 0.188]], (t) => 0.03 - 0.019 * t, 7, 5), { ...HAIR, skin: (p) => { const w = 0.8 * sm(-p.z, 0.12, 0.2); return [B.head, 1 - w, B.aux, w]; } });
  b.ring(B.head, [c[0], c[1] + 0.022, c[2] - 0.128], 0.024, 0.007, RUST, [0.6, 0, 0]);
  b.geo(B.head, G.torus(0.131, 0.0085, 6, 28), [c[0], c[1] + 0.066, c[2] - 0.008], DARK, [HP + 0.14, 0, 0]);
  b.ball(B.head, [c[0] - 0.126, c[1] + 0.06, c[2] + 0.02], 0.011, BRASS, undefined, 7);
  const fskin: SkinFn = (p) => { const w = 0.75 * sm(p.y, c[1] + 0.09, c[1] + 0.22); return [B.head, 1 - w, B.aux, w]; };
  b.add(G.extrude([[0, 0], [0.02, 0.03], [0.027, 0.085], [0.017, 0.14], [0, 0.175], [-0.012, 0.13], [-0.018, 0.075], [-0.012, 0.025]], 0.005, 0.0015), { color: '#e9e1cd', top: '#a2472a', rough: 0.7, zen: 0.3, vary: 0.03, pos: [c[0] - 0.131, c[1] + 0.05, c[2] + 0.005], rot: [-0.55, HP, 0], skin: fskin });
  b.add(G.rbox(0.004, 0.17, 0.007, 0.002), { ...BONE, pos: [c[0] - 0.134, c[1] + 0.05 + 0.085 * Math.cos(0.55), c[2] + 0.005 - 0.085 * Math.sin(0.55)], rot: [-0.55, 0, 0], skin: fskin });
  b.add(G.extrude([[0, 0], [0.013, 0.02], [0.016, 0.06], [0, 0.1], [-0.012, 0.055], [-0.009, 0.02]], 0.004, 0.001), { color: '#5f7a44', top: '#2f4a2c', rough: 0.7, zen: 0.3, vary: 0.03, pos: [c[0] - 0.132, c[1] + 0.05, c[2] - 0.012], rot: [-0.95, HP, 0], skin: fskin });

  // quiver slung over the cloak (rides the cloak's upper bone so the two never fight)
  const Q = B.cape1;
  b.s.push([-0.0475, 0.5725, -0.19], [0.045, 0, 0.592]);
  b.geo(Q, G.lathe([[0.012, -0.172], [0.029, -0.166], [0.031, -0.1], [0.036, 0.13], [0.041, 0.16], [0.038, 0.167], [0.032, 0.158]], 12), [0, 0, 0], JERKIN);
  b.cyl(Q, [0, 0.15, 0], 0.031, 0.031, 0.004, { color: '#1c120c', rough: 0.9, vary: 0 }, undefined, 10);
  b.ring(Q, [0, 0.146, 0], 0.039, 0.007, DARK);
  b.ring(Q, [0, -0.1, 0], 0.0325, 0.006, DARK);
  b.ring(Q, [0, 0.03, 0], 0.0345, 0.0055, RUST);
  b.geo(Q, G.extrude(leaf(0.06, 0.036), 0.006, 0.002), [0, 0.045, -0.036], { color: '#56733f', rough: 0.7, vary: 0.03 }, [0, Math.PI, 0]);
  const fl = ['#a2472a', '#e9e1cd', '#56733f', '#e9e1cd', '#a2472a'];
  for (let i = 0; i < 5; i++) {
    const a = i * 1.257 + 0.4, ox = Math.cos(a) * 0.016, oz = Math.sin(a) * 0.014, tx = oz * 2.2, tz = -ox * 2.2, hgt = 0.02 * (i % 3);
    b.s.push([ox, 0.12, oz], [tx, a, tz]);
    b.cyl(Q, [0, 0.085 + hgt * 0.5, 0], 0.0042, 0.0042, 0.17 + hgt, { color: '#b99a66', rough: 0.7, vary: 0.04 }, undefined, 5);
    b.box(Q, [0, 0.135 + hgt, 0], [0.026, 0.056, 0.004], { color: fl[i], rough: 0.75, vary: 0.04 }, undefined, 0.002);
    b.box(Q, [0, 0.135 + hgt, 0], [0.004, 0.056, 0.026], { color: fl[i], rough: 0.75, vary: 0.04 }, undefined, 0.002);
    b.ball(Q, [0, 0.174 + hgt, 0], 0.0055, BONE, undefined, 5);
    b.s.pop();
  }
  b.s.pop();

  // recurve bow in the left fist: authored along +z, belly towards bind −y, canted so the string clears the forearm
  const hL: V3 = [J.handL[0], J.handL[1] - 0.03, J.handL[2] + 0.004], BW = B.handL;
  b.s.push(hL, [HP, 0, 0]); b.s.push([0, 0, 0], [0, 0.6, 0]);   // bow frame: +y up the bow, +z belly, string at −z
  for (const s of [1, -1]) {
    b.geo(BW, tube([[0, s * 0.04, 0.014], [0, s * 0.1, 0.004], [0, s * 0.17, -0.032], [0, s * 0.245, -0.08], [0, s * 0.3, -0.11], [0, s * 0.332, -0.112], [0, s * 0.352, -0.094]], (t) => 0.0145 - 0.007 * t, 7, 4), [0, 0, 0], YEW, undefined, [1.35, 1, 1]);
    b.ring(BW, [0, s * 0.092, 0.005], 0.0135, 0.0045, RUST);
    b.ring(BW, [0, s * 0.108, 0.001], 0.013, 0.004, RUST);
    b.ball(BW, [0, s * 0.354, -0.092], [0.008, 0.013, 0.01], BONE, undefined, 7);
    b.ring(BW, [0, s * 0.3, -0.11], 0.0095, 0.0035, DARK, [HP - s * 0.4, 0, 0]);
  }
  b.cap(BW, [0, -0.052, 0.012], [0, 0.052, 0.012], 0.0165, 0.0165, DARK, 8);
  for (const y of [-0.058, 0.058]) b.ring(BW, [0, y, 0.012], 0.016, 0.0045, BRASS);
  b.cyl(BW, [0, 0, -0.1], 0.0026, 0.0026, 0.69, { color: '#e6dcc0', rough: 0.6, vary: 0 }, undefined, 5);
  b.s.pop(); b.s.pop();
}

// ───────────────────────── Sister Maelis, the Moonlight Cleric ─────────────────────────
function cleric(b: MiniBuilder): void {
  const J = b.J;
  const IVORY: O = { color: '#c9c5bd', top: '#f2efe8', rough: 0.76, zen: 0.5, vary: 0.04 };
  const BLUE: O = { color: '#5b82bd', top: '#9bbbe6', rough: 0.74, zen: 0.5, vary: 0.04 };
  const BLUE_DK: O = { color: '#40619a', top: '#6f90c4', rough: 0.72, zen: 0.5, vary: 0.04 };
  const GILT: O = { color: '#b3924e', top: '#ead190', metal: 0.5, rough: 0.5, zen: 0.4, vary: 0 };
  const CORD: O = { color: '#b89a5c', top: '#e2cb90', rough: 0.62, zen: 0.45, vary: 0.04 };
  const TAN: O = { color: '#86674a', top: '#b8946c', rough: 0.7, zen: 0.4, vary: 0.05 };
  const LINEN: O = { color: '#dcd4c2', top: '#f4efe2', rough: 0.85, zen: 0.4, vary: 0.04 };
  const HAIR: O = { color: '#c0924c', top: '#ecc980', rough: 0.6, zen: 0.45, vary: 0.05 };
  const WARM = '#ffe9b8';
  const STEEL_LT: O = { color: '#a3adc0', top: '#eef2f8', metal: 0.7, rough: 0.44, zen: 0.5, vary: 0.03 };
  const SK = '#f1c7a7', SKIN: O = { color: SK, rough: 0.62, zen: 0.26, vary: 0.02 };
  const skin = skirtSkin(0.5);

  // soft shoes under the robe
  for (const sx of [1, -1] as Side[]) {
    const S = sx > 0 ? J.shinL : J.shinR, bs = sx > 0 ? B.shinL : B.shinR;
    b.leg(sx, { upper: BLUE_DK, lower: LINEN, foot: TAN, ra: 0.054, rb: 0.045, rc: 0.04, footLen: 0.15, footW: 0.082 });
    b.ball(bs, [S[0], 0.034, 0.1], [0.04, 0.032, 0.044], TAN, undefined, 8);
    b.box(bs, [S[0], 0.01, 0.03], [0.086, 0.018, 0.164], { color: '#4a3626', rough: 0.75 }, undefined, 0.007);
    b.ring(bs, [S[0], 0.07, 0.004], 0.043, 0.006, GILT);
  }

  // ivory robe with gilt hem, pale-blue scapular front and back
  const RB: Wrap = { yT: 0.478, yB: 0.056, rT: [0.111, 0.094], rB: [0.2, 0.186], folds: 9, amp: 0.04 };
  b.add(wrap(RB, { nu: 58, nv: 8 }), { ...IVORY, ao: 0.3, skin });
  b.add(wrap(RB, { v0: 0, v1: 0.06, off: 0.004, th: 0.013, nu: 58 }), { ...GILT, skin });
  b.add(wrap(RB, { v0: 0.085, v1: 0.115, off: 0.003, th: 0.011, nu: 58 }), { ...BLUE, skin });
  for (const mid of [0, Math.PI]) {
    b.add(wrap(RB, { a0: mid - 0.4, a1: mid + 0.4, v0: 0.17, v1: 1, off: 0.011, th: 0.012, nu: 8, nv: 8 }), { ...BLUE, ao: 0.2, skin });
    b.add(wrap(RB, { a0: mid - 0.43, a1: mid - 0.35, v0: 0.17, v1: 1, off: 0.014, th: 0.012, nu: 1, nv: 8 }), { ...GILT, skin });
    b.add(wrap(RB, { a0: mid + 0.35, a1: mid + 0.43, v0: 0.17, v1: 1, off: 0.014, th: 0.012, nu: 1, nv: 8 }), { ...GILT, skin });
    b.add(wrap(RB, { a0: mid - 0.43, a1: mid + 0.43, v0: 0.155, v1: 0.2, off: 0.015, th: 0.012, nu: 8, nv: 1 }), { ...GILT, skin });
  }
  b.add(G.extrude(crescent(0.04, 0.034, 0.018), 0.008, 0.0025), { ...SILVER, matrix: onWrap(RB, 0, 0.52, 0.02, HP), skin });
  b.add(G.extrude(star4(0.017), 0.007, 0.002), { ...GILT, matrix: onWrap(RB, 0, 0.555, 0.021), skin });
  for (const [a, v, r] of [[-0.2, 0.36, 0.012], [0.2, 0.36, 0.012], [0, 0.3, 0.015], [-0.14, 0.68, 0.009], [0.14, 0.68, 0.009]]) b.add(G.extrude(star4(r), 0.006, 0.002), { ...SILVER, matrix: onWrap(RB, a, v, 0.02), skin });
  b.add(G.extrude(crescent(0.04, 0.034, 0.018), 0.008, 0.0025), { ...SILVER, matrix: onWrap(RB, Math.PI, 0.42, 0.02, HP), skin });

  // hips, torso, chest scapular with the crescent of the Moonlit Order
  b.ball(B.hips, [0, 0.432, 0], [0.106, 0.06, 0.088], IVORY);
  b.cap(B.spine, [0, 0.45, 0], [0, 0.54, 0], 0.093, 0.103, IVORY, 14);
  b.ball(B.chest, [0, 0.598, 0.006], [0.127, 0.1, 0.097], IVORY, undefined, 18);
  b.add(G.rbox(0.118, 0.2, 0.024, 0.008, 2), { ...BLUE, pos: [0, 0.56, 0.097], skin: torsoSkin });
  for (const sx of [1, -1]) b.add(G.rbox(0.014, 0.2, 0.026, 0.005, 2), { ...GILT, pos: [sx * 0.058, 0.56, 0.099], skin: torsoSkin });
  b.geo(B.chest, G.extrude(crescent(0.036, 0.03, 0.016), 0.009, 0.0025), [0, 0.572, 0.112], SILVER, [0, 0, HP]);
  b.geo(B.chest, G.extrude(star4(0.014), 0.007, 0.002), [0, 0.584, 0.114], GILT);
  // rope cincture with tasselled ends, prayer beads, bandage satchel
  b.geo(B.hips, G.torus(0.116, 0.0095, 6, 26), [0, 0.47, 0], CORD, [HP, 0, 0], [1, 0.86, 1]);
  b.geo(B.hips, G.torus(0.116, 0.0095, 6, 26), [0, 0.456, 0], CORD, [HP, 0, 0], [1, 0.86, 1]);
  b.ball(B.hips, [0.062, 0.463, 0.092], [0.02, 0.022, 0.016], CORD, undefined, 8);
  b.add(wrap(RB, { a0: 0.52, a1: 0.57, v0: 0.56, v1: 0.975, off: 0.012, th: 0.013, nu: 1, nv: 4 }), { ...CORD, skin });
  b.add(wrap(RB, { a0: 0.6, a1: 0.65, v0: 0.64, v1: 0.975, off: 0.012, th: 0.013, nu: 1, nv: 4 }), { ...CORD, skin });
  for (const [a, v] of [[0.545, 0.545], [0.625, 0.625]]) b.add(G.cone(0.013, 0.038, 6), { ...GILT, matrix: onWrap(RB, a, v, 0.014), skin });
  for (let i = 0; i <= 12; i++) {
    const t = i / 12, a = -0.72 - 0.62 * t, v = 0.965 - 0.2 * Math.sin(Math.PI * t);
    b.add(G.sphere(i % 4 === 2 ? 0.0105 : 0.008, 8, 6), { ...(i % 4 === 2 ? SILVER : BLUE_DK), matrix: onWrap(RB, a, v, 0.01), skin });
  }
  b.add(G.rbox(0.005, 0.04, 0.005, 0.002), { ...SILVER, matrix: onWrap(RB, -1.03, 0.72, 0.01), skin });
  b.add(G.extrude(crescent(0.02, 0.0165, 0.009), 0.007, 0.002), { ...SILVER, matrix: onWrap(RB, -1.03, 0.665, 0.011, -HP), skin });
  b.geo(B.chest, G.torus(0.127, 0.0105, 6, 28), [0, 0.598, 0.004], TAN, [HP, -0.85, 0], [1, 0.9, 1]);
  b.s.push([0.142, 0.392, -0.012], [0, 0.1, -0.1]);
  b.box(B.hips, [0, 0, 0], [0.05, 0.085, 0.104], TAN, undefined, 0.014);
  b.box(B.hips, [0.004, 0.022, 0], [0.052, 0.05, 0.11], { ...TAN, color: '#9a7a58', top: '#c8a67c' }, undefined, 0.014);
  b.box(B.hips, [0.031, 0.0, 0], [0.008, 0.022, 0.02], SILVER, undefined, 0.004);
  b.geo(B.hips, G.extrude(crescent(0.015, 0.0125, 0.007), 0.005, 0.0015), [0.031, 0.03, 0], { ...BLUE_DK }, [0, HP, HP]);
  for (const [z, r] of [[-0.028, 0.2], [0.004, -0.15], [0.034, 0.3]]) {
    b.cyl(B.hips, [-0.004, 0.054, z], 0.0145, 0.0145, 0.04, LINEN, [r, 0, 0.15], 9);
    b.cyl(B.hips, [-0.004, 0.0745, z + r * 0.02], 0.006, 0.006, 0.004, { color: '#a99f8c', rough: 0.9 }, [r, 0, 0.15], 6);
  }
  b.cyl(B.hips, [-0.004, 0.056, -0.028], 0.0152, 0.0152, 0.01, BLUE, [0.2, 0, 0.15], 9);
  b.s.pop();

  // arms: ivory bell sleeves, blue lining, gilt cuffs
  for (const sx of [1, -1] as Side[]) {
    const Hn = sx > 0 ? J.handL : J.handR, bf = sx > 0 ? B.foreL : B.foreR;
    b.arm(sx, { upper: IVORY, lower: BLUE, hand: SKIN, ra: 0.047, rb: 0.041, rc: 0.035, fist: 0.95 });
    bellSleeve(b, sx, { rTop: 0.05, rBot: 0.078, droop: 0.028, cloth: IVORY, lining: BLUE_DK, trim: GILT });
    b.ring(bf, [Hn[0], Hn[1] + 0.022, 0], 0.037, 0.0055, GILT);
  }

  // shoulder yoke, short moon-blue mantle behind
  const YOKE: Wrap = { yT: 0.746, yB: 0.622, rT: [0.06, 0.058], rB: [0.208, 0.134], zT: -0.004, zB: -0.006, prof: (t) => 1 - Math.pow(1 - t, 3) };
  const yskin = mantleSkin(0.746);
  b.cape({ color: '#4f76b2', lining: '#8fb0de', hem: '#c9d2da', yTop: 0.7, yBot: 0.31, wTop: 0.28, wBot: 0.36, zTop: -0.105, zBot: -0.17, folds: 3 });
  b.add(wrap(YOKE, { nu: 48, nv: 8, th: 0.012 }), { ...IVORY, skin: yskin });
  b.add(wrap(YOKE, { v0: 0, v1: 0.13, off: 0.004, th: 0.013, nu: 48, nv: 1 }), { ...GILT, skin: yskin });
  b.add(wrap(YOKE, { v0: 0.17, v1: 0.24, off: 0.003, th: 0.012, nu: 48, nv: 1 }), { ...BLUE, skin: yskin });
  for (const a of [0.8, -0.8, 1.57, -1.57, 2.4, -2.4]) b.add(G.extrude(crescent(0.016, 0.013, 0.007), 0.006, 0.002), { ...SILVER, matrix: onWrap(YOKE, a, 0.5, 0.008, HP), skin: yskin });
  b.add(G.cyl(0.024, 0.024, 0.01, 12), { ...GILT, matrix: onWrap(YOKE, 0, 0.44, 0.008).multiply(new THREE.Matrix4().makeRotationX(HP)), skin: yskin });
  b.add(G.sphere(0.014, 10, 8), { color: '#cfe0f6', top: '#ffffff', rough: 0.3, zen: 0.2, vary: 0, glow: 0.35, matrix: onWrap(YOKE, 0, 0.44, 0.014).multiply(new THREE.Matrix4().makeScale(1, 1, 0.6)), skin: yskin });

  // head: fair, rosy, half-smiling; ivory coif, blue veil, silver crescent circlet
  b.geo(B.chest, G.cyl(0.066, 0.094, 0.085, 14), [0, 0.714, 0.008], IVORY);
  const c = b.head({ skin: SK, eye: '#5f86b8', brow: '#b08a4c', mouth: 'smile', browTilt: -0.2, blush: '#eb9c8c', lash: true, eyeScale: 1.03, ears: 'none', jaw: 0.97, nose: 0.92 });
  shell(b, [c[0], c[1] + 0.002, c[2] - 0.01], 0.131, -0.85, 1.9, IVORY);
  for (const sx of [1, -1]) {
    b.ball(B.head, [c[0] + sx * 0.05, c[1] + 0.04, c[2] + 0.1], [0.045, 0.014, 0.026], HAIR, [0.2, sx * 0.3, -sx * 0.75], 10);
    b.ball(B.head, [c[0] + sx * 0.112, c[1] - 0.03, c[2] + 0.036], [0.022, 0.09, 0.05], IVORY, [0.1, 0, sx * 0.08], 10);
  }
  b.ball(B.head, [c[0], c[1] - 0.105, c[2] + 0.03], [0.1, 0.04, 0.085], IVORY, undefined, 12);
  shell(b, [c[0], c[1] + 0.004, c[2] - 0.016], 0.14, -1.0, 1.55, BLUE);
  const VEIL: Wrap = { yT: c[1] + 0.085, yB: 0.555, rT: [0.108, 0.108], rB: [0.198, 0.15], zT: c[2] - 0.016, zB: -0.05, prof: (t) => 0.42 * (1 - Math.pow(1 - Math.min(1, t / 0.3), 2)) + 0.58 * sm(t, 0.5, 0.95), wave: 0.012, waveN: 5 };
  const vskin = drapeSkin(0.78, 0.67);
  b.add(wrap(VEIL, { a0: Math.PI - 2.0, a1: Math.PI + 2.0, nu: 30, nv: 10, th: 0.012 }), { ...BLUE, ao: 0.2, skin: vskin });
  b.add(wrap(VEIL, { a0: Math.PI - 2.0, a1: Math.PI + 2.0, v0: 0, v1: 0.07, off: 0.004, th: 0.013, nu: 30, nv: 1 }), { ...SILVER, skin: vskin });
  b.add(wrap(VEIL, { a0: Math.PI - 2.02, a1: Math.PI - 1.93, off: 0.004, th: 0.013, nu: 1, nv: 10 }), { ...SILVER, skin: vskin });
  b.add(wrap(VEIL, { a0: Math.PI + 1.93, a1: Math.PI + 2.02, off: 0.004, th: 0.013, nu: 1, nv: 10 }), { ...SILVER, skin: vskin });
  b.add(G.extrude(crescent(0.036, 0.03, 0.016), 0.007, 0.002), { ...SILVER, matrix: onWrap(VEIL, Math.PI, 0.3, 0.008, HP), skin: vskin });
  for (const [a, v, r] of [[-0.5, 0.22, 0.014], [0.5, 0.22, 0.014], [0, 0.14, 0.012], [-0.85, 0.34, 0.01], [0.85, 0.34, 0.01]]) b.add(G.extrude(star4(r), 0.006, 0.002), { ...SILVER, matrix: onWrap(VEIL, Math.PI + a, v, 0.008), skin: vskin });
  b.geo(B.head, G.torus(0.1215, 0.0065, 6, 20, 2.2), [c[0], c[1] + 0.066, c[2] - 0.004], SILVER, [HP + 0.1, 0, HP - 1.1]);
  b.geo(B.head, G.extrude(crescent(0.034, 0.028, 0.015), 0.01, 0.003), [c[0], c[1] + 0.094, c[2] + 0.118], SILVER, [-0.3, 0, HP]);
  b.ball(B.head, [c[0], c[1] + 0.058, c[2] + 0.119], [0.009, 0.011, 0.007], { ...GOLD, glow: 0.25 }, undefined, 8);
  for (const sx of [1, -1]) b.ball(B.head, [c[0] + sx * 0.062, c[1] + 0.06, c[2] + 0.101], 0.0065, SILVER, undefined, 6);

  // flanged mace in the right fist, authored along +z so the flexed forearm carries it upright
  const h: V3 = [J.handR[0], J.handR[1] - 0.03, J.handR[2] + 0.004], MR = B.handR;
  b.s.push(h, [HP, 0, 0]);
  b.cyl(MR, [0, 0.03, 0], 0.011, 0.0125, 0.27, SILVER, undefined, 8);
  b.cyl(MR, [0, 0, 0], 0.0168, 0.0168, 0.116, { ...BLUE_DK, rough: 0.66 }, undefined, 8);
  for (const y of [-0.064, 0.064]) b.ring(MR, [0, y, 0], 0.0165, 0.0055, GOLD);
  b.ball(MR, [0, -0.112, 0], [0.021, 0.017, 0.021], GOLD, undefined, 8);
  b.cyl(MR, [0, 0.2, 0], 0.022, 0.022, 0.094, STEEL_LT, undefined, 8);
  for (let i = 0; i < 6; i++) b.geo(MR, G.extrude([[0.014, -0.048], [0.046, -0.028], [0.054, 0.004], [0.043, 0.034], [0.014, 0.048]], 0.011, 0.003), [0, 0.2, 0], STEEL_LT, [0, i * Math.PI / 3, 0]);
  for (const y of [0.148, 0.252]) b.ring(MR, [0, y, 0], 0.023, 0.007, GOLD);
  b.geo(MR, G.cone(0.019, 0.034, 6), [0, 0.274, 0], GOLD);
  b.ball(MR, [0, 0.297, 0], 0.01, { color: '#cfe0f6', top: '#ffffff', rough: 0.3, zen: 0.2, vary: 0, glow: 0.35 }, undefined, 8);
  b.s.pop();

  // the moon-lantern: hangs from the left fist (straight down in her resting pose)
  const hL: V3 = [J.handL[0], J.handL[1] - 0.03, J.handL[2] + 0.004], LN = B.handL;
  const le = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), LANTERN_DIR));
  b.s.push(hL, [le.x, le.y, le.z]);
  b.geo(LN, G.torus(0.027, 0.0055, 5, 16), [0, -0.014, 0], SILVER);
  b.cyl(LN, [0, -0.05, 0], 0.005, 0.005, 0.03, SILVER, undefined, 5);
  b.ball(LN, [0, -0.064, 0], 0.0105, GOLD, undefined, 8);
  b.geo(LN, G.cone(0.054, 0.042, 6), [0, -0.089, 0], SILVER);
  b.cyl(LN, [0, -0.112, 0], 0.052, 0.052, 0.008, GOLD, undefined, 6);
  b.cyl(LN, [0, -0.16, 0], 0.036, 0.036, 0.09, { color: WARM, top: '#fff8e2', rough: 0.3, zen: 0, vary: 0, glow: 2.5 }, undefined, 6);
  for (let i = 0; i < 6; i++) {
    const a = i * Math.PI / 3;
    b.box(LN, [Math.sin(a) * 0.039, -0.16, Math.cos(a) * 0.039], [0.009, 0.094, 0.009], SILVER, [0, a, 0], 0.003);
    if (i % 2 === 0) b.geo(LN, G.extrude(crescent(0.016, 0.013, 0.008), 0.004, 0.001), [Math.sin(a + Math.PI / 6) * 0.0325, -0.158, Math.cos(a + Math.PI / 6) * 0.0325], SILVER, [0, a + Math.PI / 6, HP]);
  }
  b.cyl(LN, [0, -0.209, 0], 0.046, 0.052, 0.012, SILVER, undefined, 6);
  b.cyl(LN, [0, -0.22, 0], 0.028, 0.036, 0.012, GOLD, undefined, 6);
  b.ball(LN, [0, -0.231, 0], 0.01, GOLD, undefined, 8);
  b.s.pop();
}
/** bind-space direction in which the lantern hangs from the left fist: world-down in the cleric's rest stance */
const LANTERN_DIR = new THREE.Vector3(-0.5, -0.24, -0.83).normalize();
const LANTERN_AT: V3 = [LANTERN_DIR.x * 0.16, -0.03 + LANTERN_DIR.y * 0.16, 0.004 + LANTERN_DIR.z * 0.16];

/** outward cant of the mage's staff in her fist (radians) and the crystal's resulting hand-bone offset */
const STAFF_TILT = 0.2;
const CRYSTAL_AT: V3 = [-0.524 * Math.sin(STAFF_TILT), -0.03, 0.004 + 0.524 * Math.cos(STAFF_TILT)];

/** slightly narrower, lower shoulders than the knight's armoured frame */
const SLIM: Partial<Joints> = { armL: [0.146, 0.658, 0], foreL: [0.162, 0.522, 0], handL: [0.168, 0.39, 0], armR: [-0.146, 0.658, 0], foreR: [-0.162, 0.522, 0], handR: [-0.168, 0.39, 0] };

export const HERO_MINIS_2: MiniSpec[] = [
  { id: 'mage', scale: 0.9, base: 'hero', scenic: 'stone', style: { stance: 'mage', heavy: 0.25 }, joints: SLIM, build: mage, light: { bone: B.handR, offset: [CRYSTAL_AT[0], CRYSTAL_AT[1] - 0.045, CRYSTAL_AT[2]], color: '#8fe8ff', intensity: 0.6, distance: 2.2 }, muzzle: { bone: B.handR, offset: CRYSTAL_AT } },
  { id: 'ranger', scale: 0.91, base: 'hero', scenic: 'grass', style: { stance: 'ranger', heavy: 0.1 }, joints: SLIM, build: ranger, muzzle: { bone: B.handL, offset: [0, -0.07, 0.01] } },
  { id: 'cleric', scale: 0.9, base: 'hero', scenic: 'cobble', style: { stance: 'cleric', heavy: 0.35 }, joints: SLIM, build: cleric, light: { bone: B.handL, offset: LANTERN_AT, color: '#ffe6b8', intensity: 0.5, distance: 2.4 }, muzzle: { bone: B.handL, offset: LANTERN_AT } },
];
