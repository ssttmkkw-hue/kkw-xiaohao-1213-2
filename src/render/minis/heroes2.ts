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
function skirtSkin(shin = 0.35, yHip = 0.43, yLeg = 0.34): SkinFn {
  return (p) => {
    const left = p.x >= 0, leg = left ? B.legL : B.legR, other = left ? B.legR : B.legL, sh = left ? B.shinL : B.shinR;
    const ax = Math.abs(p.x), s = sm(ax, 0, 0.065);
    if (p.y >= yLeg) { const u = (1 - sm(p.y, yLeg, yHip)) * s; return [B.hips, 1 - u, leg, u]; }
    const k = shin * sm(ax, 0.065, 0.1) * sm(0.25 - p.y, 0, 0.17);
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
  const t = 1 - v, w = o.wTop + (o.wBot - o.wTop) * t;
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
  return G.tube(pts, r, radial, 3);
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
  const skin = skirtSkin(0.35);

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
    b.add(G.tube([[sx * 0.064, 0.715, 0.03], [sx * 0.06, 0.66, 0.086], [sx * 0.046, 0.58, 0.108], [sx * 0.03, 0.5, 0.107], [sx * 0.02, 0.47, 0.1]], 0.0125, 7, 4), { ...THREAD, skin: torsoSkin });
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
    b.add(G.tube([[sx * 0.1, c[1] + 0.07, c[2] + 0.075], [sx * 0.128, c[1] + 0.0, c[2] + 0.07], [sx * 0.13, c[1] - 0.07, c[2] + 0.058], [sx * 0.118, c[1] - 0.115, c[2] + 0.062]], (t) => 0.024 - 0.015 * t, 7, 4), { ...HAIR, bone: B.head });
  }
  // a long braid over the left shoulder, bound with star-cyan rings
  const braid: V3[] = [[0.1, 0.78, -0.03], [0.128, 0.735, 0.04], [0.112, 0.68, 0.128], [0.094, 0.6, 0.134], [0.084, 0.53, 0.122], [0.08, 0.485, 0.124]];
  b.add(G.tube(braid, (t) => (0.024 - 0.006 * t) * (1 + 0.16 * Math.abs(Math.sin(t * 24))), 8, 6), { ...HAIR, skin: drapeSkin(0.775, 0.725) });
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
  b.add(G.tube(crownPts, (t) => 0.114 * Math.pow(1 - t, 0.9) + 0.013 + 0.004 * Math.sin(t * 34) * (1 - t), 16, 6), { ...DEEP, top: '#3f3e9c', skin: hatSkin });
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
  b.add(gem(0.026, 0.048, 0.026), { color: CYAN, top: '#f0fdff', rough: 0.15, zen: 0, vary: 0, glow: 2.3, flat: true, bone: SR, pos: [0, 0.524, 0], rot: [0, 0.5, 0] });
  b.s.pop();
}

/** slightly narrower, lower shoulders than the knight's armoured frame */
const SLIM: Partial<Joints> = { armL: [0.146, 0.658, 0], foreL: [0.162, 0.522, 0], handL: [0.168, 0.39, 0], armR: [-0.146, 0.658, 0], foreR: [-0.162, 0.522, 0], handR: [-0.168, 0.39, 0] };

export const HERO_MINIS_2: MiniSpec[] = [
  { id: 'mage', scale: 0.9, base: 'hero', scenic: 'cobble', style: { stance: 'mage', heavy: 0.25 }, joints: SLIM, build: mage, light: { bone: B.handR, offset: [0, -0.075, 0.528], color: '#8fe8ff', intensity: 0.7, distance: 2.2 }, muzzle: { bone: B.handR, offset: [0, -0.03, 0.528] } },
];
