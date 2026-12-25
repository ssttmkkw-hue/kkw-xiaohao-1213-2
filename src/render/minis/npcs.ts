import * as THREE from 'three';
import { G, displace, type PartOpts, type V3 } from '../kit/geo';
import { rest, type Style } from './anim';
import { B, Pose, createRig, makeJoints, type BoneName, type Joints } from './rig';
import type { MiniSpec } from './mini';
import { MiniBuilder, type Side } from './parts';

/**
 * The villagers of Lanternbrook: Caretaker Maren, Bram the innkeeper, Odile the Herbwife, Hilda Emberhand and Pip.
 * Same jointed-figurine construction as the heroes, but soft cloth (skirts, aprons) is skinned between the hips
 * and the thighs so it drapes when they walk, and hand-held props are sculpted in the figure's REST STANCE
 * (see `restFrame`) so a staff stands plumb and a tankard stays level without touching the animation.
 */
type O = Omit<PartOpts, 'pos' | 'rot' | 'scale' | 'matrix'>;
type Skin = (p: THREE.Vector3) => [number, number, number, number];

// ───────────────────────── paint ─────────────────────────
const cloth = (color: string, top?: string, x: Partial<O> = {}): O => ({ color, top, rough: 0.78, zen: 0.5, vary: 0.05, ...x });
const leather = (color: string, top?: string, x: Partial<O> = {}): O => ({ color, top, rough: 0.7, zen: 0.4, vary: 0.05, ...x });
const skinOf = (color: string): O => ({ color, rough: 0.62, zen: 0.26, vary: 0.02 });
const hairOf = (color: string, top?: string): O => ({ color, top, rough: 0.85, zen: 0.4, vary: 0.08 });
const wood = (color: string, top?: string, x: Partial<O> = {}): O => ({ color, top, rough: 0.8, zen: 0.4, vary: 0.07, ...x });
const matte = (color: string, x: Partial<O> = {}): O => ({ color, rough: 0.6, zen: 0.1, vary: 0, ...x });
const BRASS: O = { color: '#a87a2c', top: '#e4c06a', metal: 0.75, rough: 0.44, zen: 0.45, vary: 0.02 };
const IRON: O = { color: '#4a505c', top: '#858e9c', metal: 0.68, rough: 0.5, zen: 0.45, vary: 0.03 };
const STEEL: O = { color: '#8f99aa', top: '#cfd6e0', metal: 0.7, rough: 0.46, zen: 0.5, vary: 0.03 };

// ───────────────────────── sculpting helpers ─────────────────────────
const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
/** smoothstep that also works with a > b */
const sm = (a: number, b: number, x: number): number => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

/** radius of a [radius, y] profile at height y */
function profR(profile: [number, number][], y: number): number {
  for (let i = 1; i < profile.length; i++) {
    const [r0, y0] = profile[i - 1], [r1, y1] = profile[i];
    if ((y >= y0 && y <= y1) || (y <= y0 && y >= y1)) return r0 + (r1 - r0) * ((y - y0) / (y1 - y0 || 1e-6));
  }
  return y < profile[0][1] ? profile[0][0] : profile[profile.length - 1][0];
}

interface BellOpts { seg?: number; pleats?: number; depth?: number; zs?: number; dip?: number; zOff?: number; range?: [number, number]; dr?: number }
/** A lathed cloth bell (skirt, capelet): pleats deepen towards the hem, squashed front-to-back, optional front/back dip. */
function bellXf(profile: [number, number][], o: BellOpts): (p: THREE.Vector3) => void {
  const ys = profile.map((p) => p[1]);
  const [yB, yT] = o.range ?? [Math.min(...ys), Math.max(...ys)];
  return (p) => {
    const a = Math.atan2(p.x, p.z), t = clamp01((yT - p.y) / (yT - yB));
    const k = 1 + (o.depth ?? 0) * t * Math.cos(a * (o.pleats ?? 0));
    p.x *= k; p.z = p.z * k * (o.zs ?? 1) + (o.zOff ?? 0);
    p.y -= (o.dip ?? 0) * (0.5 + 0.5 * Math.cos(2 * a)) * t;
  };
}
function bell(profile: [number, number][], o: BellOpts = {}): THREE.BufferGeometry {
  const g = G.lathe(profile.map(([r, y]) => [r + (o.dr ?? 0), y] as [number, number]), o.seg ?? 28).rotateY(Math.PI);
  return displace(g, bellXf(profile, o));
}
/** a point on a bell's surface (angle a from the front, profile height y, lifted dr off the cloth) */
function onBell(profile: [number, number][], o: BellOpts, a: number, y: number, dr = 0): V3 {
  const r = profR(profile, y) + dr, p = new THREE.Vector3(Math.sin(a) * r, y, Math.cos(a) * r);
  bellXf(profile, o)(p);
  return [p.x, p.y, p.z];
}
/** a raised trim band that follows a bell between two heights */
function band(profile: [number, number][], ya: number, yb: number, dr: number, o: BellOpts): THREE.BufferGeometry {
  const e = (yb - ya) * 0.2;
  const ys = profile.map((p) => p[1]);
  const range = o.range ?? [Math.min(...ys), Math.max(...ys)] as [number, number];
  return bell([[profR(profile, ya), ya], [profR(profile, ya + e) + dr, ya + e], [profR(profile, yb - e) + dr, yb - e], [profR(profile, yb), yb]], { ...o, range });
}

/** A thick cloth panel: fn maps (u −0.5…0.5, v 0 bottom…1 top) to a point and an outward normal. */
function sheet(nu: number, nv: number, th: number, fn: (u: number, v: number, out: THREE.Vector3, n: THREE.Vector3) => void): THREE.BufferGeometry {
  const out = new THREE.Vector3(), n = new THREE.Vector3();
  return displace(new THREE.BoxGeometry(1, 1, 1, nu, nv, 1), (p) => {
    const side = p.z; n.set(0, 0, 1);
    fn(p.x, p.y + 0.5, out, n);
    p.copy(out).addScaledVector(n.normalize(), side * th);
  });
}
/** arc-shaped panel wrapped round the body axis; `r(a, y)` is the distance from the axis (a = 0 is the front) */
function panel(o: { a0: number; span: number | ((v: number) => number); y0: number; y1: number; r: (a: number, y: number) => number; zs?: number; th?: number; nu?: number; nv?: number }): THREE.BufferGeometry {
  const zs = o.zs ?? 1;
  return sheet(o.nu ?? 8, o.nv ?? 5, o.th ?? 0.012, (u, v, out, n) => {
    const y = o.y0 + (o.y1 - o.y0) * v, a = o.a0 + u * (typeof o.span === 'number' ? o.span : o.span(v)), r = o.r(a, y);
    out.set(Math.sin(a) * r, y, Math.cos(a) * r * zs); n.set(Math.sin(a), 0, Math.cos(a) * zs);
  });
}
/** a strip of cloth laid along a path in the YZ plane at lateral position x (towel over a shoulder, straps) */
function drape(pts: V3[], width: number, th = 0.012, nv = 12, v0 = 0, v1 = 1): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), false, 'centripetal', 0.5);
  const P = new THREE.Vector3(), T = new THREE.Vector3();
  return sheet(3, nv, th, (u, vv, out, n) => {
    const v = v0 + (v1 - v0) * vv;
    curve.getPointAt(v, P); curve.getTangentAt(v, T);
    out.set(P.x + u * width, P.y, P.z); n.set(0, -T.z, T.y);
  });
}

/** distance from the body axis to the outside of a stack of ellipsoids, in direction a at height y (aprons hug this) */
function hullR(ells: { c: V3; r: V3 }[], a: number, y: number): number {
  let best = 0; const s = Math.sin(a), c = Math.cos(a);
  for (const e of ells) {
    const d = (y - e.c[1]) / e.r[1]; if (Math.abs(d) >= 1) continue;
    const k = Math.sqrt(1 - d * d), A = e.r[0] * k, C = e.r[2] * k, cz = e.c[2];
    const qa = (s * s) / (A * A) + (c * c) / (C * C), qb = (c * cz) / (C * C), qc = (cz * cz) / (C * C) - 1;
    const disc = qb * qb - qa * qc; if (disc < 0) continue;
    best = Math.max(best, (qb + Math.sqrt(disc)) / qa);
  }
  return best;
}

/** cloth skinning for skirts and apron tails: the centre hangs from the hips, each side follows its thigh */
function skirtSkin(yTop: number, yFull: number, wMax = 0.9): Skin {
  return (p) => {
    const w = wMax * sm(0.012, 0.075, Math.abs(p.x)) * sm(yTop, yFull, p.y);
    return [B.hips, 1 - w, p.x >= 0 ? B.legL : B.legR, w];
  };
}

/**
 * Rest-stance frame of a bone. Props sculpted in *posed* figure space (upright, as they should look when the figure
 * stands idle) are carried back to bind space with `toBind`; `fist` is the posed centre of the hand.
 */
function restFrame(J: Joints, style: Style, bone: number): { toBind: THREE.Matrix4; fist: V3 } {
  const rig = createRig(J), pose = new Pose();
  rest(pose, style); pose.apply(rig); rig.bones[0].updateMatrixWorld(true);
  const posed = rig.bones[bone].matrixWorld.clone();
  const j = J[(Object.keys(B) as BoneName[])[bone]];
  const toBind = new THREE.Matrix4().makeTranslation(j[0], j[1], j[2]).multiply(posed.clone().invert());
  const f = new THREE.Vector3(0, -0.03, 0.004).applyMatrix4(posed);
  rig.skeleton.dispose();
  return { toBind, fist: [f.x, f.y, f.z] };
}
/** bake a posed-space prop (its own builder, so zenithal paint is right way up) onto the figure */
function mergeHeld(b: MiniBuilder, hb: MiniBuilder, toBind: THREE.Matrix4): void {
  const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  toBind.decompose(p, q, s);
  const e = new THREE.Euler().setFromQuaternion(q);
  b.s.push([p.x, p.y, p.z], [e.x, e.y, e.z]); b.s.merge(hb.s); b.s.pop();
}
/** bone-local offset of a posed-space point (for light anchors) */
function heldOffset(J: Joints, bone: number, toBind: THREE.Matrix4, posed: V3): V3 {
  const j = J[(Object.keys(B) as BoneName[])[bone]], v = new THREE.Vector3(...posed).applyMatrix4(toBind);
  return [v.x - j[0], v.y - j[1], v.z - j[2]];
}

/** front surface of the stock head (head ball ∪ jaw ball) at face-local (x, y), in head units */
function faceZ(x: number, y: number, jaw = 1): number {
  const h = 1 - (x / 0.122) ** 2 - (y / 0.128) ** 2, j = 1 - (x / (0.098 * jaw)) ** 2 - ((y + 0.052) / 0.085) ** 2;
  return Math.max(h > 0 ? 0.122 * Math.sqrt(h) : 0, j > 0 ? 0.02 + 0.098 * Math.sqrt(j) : 0);
}
/** a point on the face: head-local (x, y) → figure space, lifted `lift` off the skin */
function onFace(c: V3, r: number, x: number, y: number, jaw = 1, lift = 0): V3 {
  return [c[0] + x * r, c[1] + y * r, c[2] + (faceZ(x, y, jaw) + lift) * r];
}
/** a painted mouth line that hugs the face: curve > 0 smiles, < 0 frowns; skew tilts it into a smirk */
function mouth(b: MiniBuilder, c: V3, r: number, o: { color: string; w?: number; y?: number; curve?: number; jaw?: number; th?: number; skew?: number }): void {
  const w = o.w ?? 0.03, y0 = o.y ?? -0.064, pts: V3[] = [];
  for (let i = 0; i <= 6; i++) {
    const x = (i / 6 - 0.5) * 2 * w, y = y0 - (o.curve ?? 0.016) * (1 - (x / w) ** 2) + (o.skew ?? 0) * x;
    pts.push(onFace(c, r, x, y, o.jaw, 0.0015));
  }
  b.geo(B.head, G.tube(pts, (o.th ?? 0.0052) * r, 5, 3), [0, 0, 0], matte(o.color, { rough: 0.5 }));
}
/** hair cap: a tilted partial sphere whose front edge is the hairline */
function hairCap(b: MiniBuilder, c: V3, r: number, tilt: number, reach: number, o: O, lift = 0.008): void {
  b.geo(B.head, new THREE.SphereGeometry(0.1315 * r, 20, 12, 0, Math.PI * 2, 0, reach), [c[0], c[1] + lift * r, c[2] - 0.012 * r], o, [tilt, 0, 0]);
}

// ───────────────────────── Caretaker Maren, keeper of the Lantern Shrine ─────────────────────────
const ELDER_STYLE: Style = { stance: 'elder', heavy: 0.6 };
const ELDER_J = makeJoints({
  armL: [0.14, 0.655, 0], foreL: [0.152, 0.52, 0], handL: [0.157, 0.392, 0],
  armR: [-0.14, 0.655, 0], foreR: [-0.152, 0.52, 0], handR: [-0.157, 0.392, 0],
  legL: [0.068, 0.4, 0], shinL: [0.072, 0.215, 0], legR: [-0.068, 0.4, 0], shinR: [-0.072, 0.215, 0],
});
const ELDER_STAFF = restFrame(ELDER_J, ELDER_STYLE, B.handR);
/** posed-space centre of the little brass lantern hanging from the crook of her pole */
const ELDER_LANTERN: V3 = [ELDER_STAFF.fist[0] - 0.105, 0.972, ELDER_STAFF.fist[2] + 0.13];

function elder(b: MiniBuilder): void {
  const J = b.J, sk = skinOf('#8a5c42');
  const ROBE = cloth('#756d80', '#9a93a2'), SKIRT = cloth('#625b6e', '#857e90', { ao: 0.25 });
  const PLUM = cloth('#5a3d61', '#82598c'), GREY = cloth('#8e8996', '#bcb7c0');
  const HONEY: O = { color: '#c08a28', top: '#f0c866', rough: 0.55, metal: 0.25, zen: 0.4, vary: 0.03 };
  const WHITE = hairOf('#b4b0ab', '#d9d6d0');
  for (const sx of [1, -1] as Side[]) {
    const S = sx > 0 ? J.shinL : J.shinR, bs = sx > 0 ? B.shinL : B.shinR;
    const Hn = sx > 0 ? J.handL : J.handR, bf = sx > 0 ? B.foreL : B.foreR;
    b.leg(sx, { upper: cloth('#cfc8ba'), lower: cloth('#5d5866', '#77717f'), foot: leather('#4c3629', '#6c4e3a'), ra: 0.05, rb: 0.042, rc: 0.036, footLen: 0.135, footW: 0.08 });
    b.box(bs, [S[0], 0.009, S[2] + 0.032], [0.084, 0.016, 0.14], leather('#2e221b'), undefined, 0.006);                 // sole
    b.arm(sx, { upper: ROBE, lower: ROBE, hand: sk, ra: 0.047, rb: 0.042, rc: 0.036, fist: 0.9 });
    b.ball(bf, sx > 0 ? J.foreL : J.foreR, 0.051, ROBE, undefined, 14);
    b.cyl(bf, [Hn[0], Hn[1] + 0.045, Hn[2]], 0.04, 0.052, 0.055, ROBE, undefined, 12);                                    // bell cuff
    b.ring(bf, [Hn[0], Hn[1] + 0.022, Hn[2]], 0.048, 0.007, HONEY);
  }
  // long skirt: one pleated bell, skinned hips ↔ thighs so it swings with her steps
  const SK: [number, number][] = [[0.15, 0.05], [0.172, 0.056], [0.168, 0.1], [0.156, 0.17], [0.141, 0.25], [0.126, 0.33], [0.112, 0.4], [0.1, 0.458]];
  const so: BellOpts = { pleats: 11, depth: 0.05, zs: 0.84, range: [0.05, 0.458], seg: 44 };
  const skin = skirtSkin(0.44, 0.2, 0.9);
  b.add(bell(SK, so), { ...SKIRT, skin });
  b.add(band(SK, 0.07, 0.098, 0.0045, so), { ...HONEY, skin });
  b.add(band(SK, 0.112, 0.121, 0.003, so), { ...HONEY, skin });
  for (let i = 0; i < 11; i++) {                                                                                         // embroidered lozenges on the pleat crests
    const a = (i / 11) * Math.PI * 2, y = 0.152, t = (0.458 - y) / 0.408, r = profR(SK, y) * (1 + 0.05 * t) + 0.002;
    b.box(B.hips, [Math.sin(a) * r, y, Math.cos(a) * r * 0.84], [0.017, 0.017, 0.006], { ...HONEY, skin }, [0, a, Math.PI / 4], 0.002);
  }
  // body
  b.ball(B.hips, [0, 0.42, 0], [0.105, 0.07, 0.088], ROBE);
  b.cap(B.spine, [0, 0.44, 0], [0, 0.54, 0.002], 0.094, 0.1, ROBE, 14);
  b.ball(B.chest, [0, 0.6, 0.008], [0.118, 0.095, 0.092], ROBE, undefined, 16);
  b.ball(B.chest, [0, 0.645, -0.045], [0.1, 0.068, 0.07], ROBE);                                                          // rounded upper back
  b.ring(B.hips, [0, 0.458, 0], 0.099, 0.011, HONEY, [Math.PI / 2, 0, 0], [1, 0.86, 1]);                                 // cord belt
  // layered shawl: grey wool under plum, honey trim, pinned with a brooch; the point hangs down her back and sways
  const SH: [number, number][] = [[0.198, 0.598], [0.213, 0.604], [0.21, 0.645], [0.19, 0.69], [0.135, 0.726], [0.068, 0.744], [0.05, 0.752]];
  const sho: BellOpts = { zs: 0.7, dip: 0.05, range: [0.598, 0.752], zOff: -0.004, seg: 36, pleats: 9, depth: 0.02 };
  const SH2: [number, number][] = [[0.19, 0.548], [0.207, 0.555], [0.206, 0.61], [0.185, 0.68], [0.13, 0.715], [0.06, 0.735]];
  b.add(bell(SH2, { ...sho, dip: 0.06, range: [0.548, 0.735] }), { ...GREY, bone: B.chest });
  b.add(bell(SH, sho), { ...PLUM, bone: B.chest });
  b.add(band(SH, 0.612, 0.626, 0.004, sho), { ...HONEY, bone: B.chest });
  b.cape({ color: '#5a3d61', lining: '#82598c', hem: '#c9952f', yTop: 0.61, yBot: 0.35, wTop: 0.3, wBot: 0.07, zTop: -0.128, zBot: -0.15, folds: 2 });
  for (let i = -4; i <= 4; i++) {                                                                                        // embroidery along the shawl
    const a = i * 0.36 + (i === 0 ? 0.18 : 0);
    b.box(B.chest, onBell(SH, sho, a, 0.648, 0.002), [0.015, 0.015, 0.006], HONEY, [0, a, Math.PI / 4], 0.002);
    b.ball(B.chest, onBell(SH, sho, a + 0.18, 0.664, 0.002), 0.005, HONEY, undefined, 6);
  }
  for (let i = 0; i < 20; i++) {                                                                                         // wool fringe on the under-shawl
    const a = (i + 0.5) / 20 * Math.PI * 2, q = onBell(SH2, { ...sho, dip: 0.06, range: [0.548, 0.735] }, a, 0.55, -0.004);
    b.geo(B.chest, G.cone(0.0085, 0.032, 5), [q[0], q[1] - 0.012, q[2]], GREY);
  }
  b.cyl(B.chest, [0, 0.607, 0.146], 0.021, 0.021, 0.009, BRASS, [Math.PI / 2 - 0.3, 0, 0], 12);                           // brooch
  b.ball(B.chest, [0, 0.608, 0.152], 0.011, { color: '#ffb347', rough: 0.3, glow: 0.35, vary: 0 }, undefined, 8);
  // head: deep umber skin, snow-white bun, round spectacles, kind worried brows
  const c = b.head({ skin: '#8a5c42', eye: '#4a2f1c', brow: '#ece8e0', browTilt: -0.24, mouth: 'none', blush: '#a85840', jaw: 0.95, nose: 1.15, eyeScale: 0.95 });
  mouth(b, c, 1, { color: '#4a1f1a', w: 0.026, y: -0.068, curve: 0.013, jaw: 0.95 });
  for (const sx of [1, -1]) {
    b.box(B.head, [c[0] + sx * 0.062, c[1] - 0.052, c[2] + 0.1], [0.006, 0.03, 0.006], matte('#6a4330'), [0.1, sx * 0.4, sx * 0.35], 0.002);   // smile lines
    b.ball(B.head, [c[0] + sx * 0.106, c[1] + 0.004, c[2] + 0.03], [0.03, 0.052, 0.046], WHITE);                           // temple hair
    // spectacles
    b.geo(B.head, G.torus(0.034, 0.0042, 5, 20), [c[0] + sx * 0.05, c[1] - 0.011, c[2] + 0.128], BRASS, [0, sx * 0.3, 0]);
    b.cap(B.head, [c[0] + sx * 0.083, c[1] - 0.006, c[2] + 0.117], [c[0] + sx * 0.124, c[1] + 0.002, c[2] + 0.01], 0.0034, 0.0034, BRASS, 5);
  }
  b.box(B.head, [c[0], c[1] - 0.008, c[2] + 0.134], [0.034, 0.006, 0.006], BRASS, undefined, 0.002);
  hairCap(b, c, 1, -0.56, 1.5, WHITE);
  b.ball(B.head, [c[0], c[1] + 0.088, c[2] - 0.104], [0.06, 0.054, 0.056], WHITE, [-0.6, 0, 0]);                           // bun
  b.geo(B.head, G.torus(0.043, 0.016, 6, 14), [c[0], c[1] + 0.066, c[2] - 0.078], WHITE, [Math.PI / 2 - 0.85, 0, 0]);
  b.cyl(B.head, [c[0], c[1] + 0.09, c[2] - 0.106], 0.006, 0.0045, 0.2, wood('#6b4426', '#8f6238'), [0.5, 0, 1.05], 6);     // wooden pin
  b.ball(B.head, [c[0] - 0.088, c[1] + 0.137, c[2] - 0.08], 0.012, HONEY, undefined, 8);
  // ring of shrine keys at her belt
  b.cap(B.hips, [0.07, 0.455, 0.085], [0.074, 0.41, 0.098], 0.004, 0.004, leather('#3a2a20'), 5);
  b.geo(B.hips, G.torus(0.027, 0.0045, 5, 16), [0.076, 0.385, 0.102], IRON, [0, 0.5, 0]);
  for (let i = 0; i < 3; i++) {
    const kx = 0.064 + i * 0.013, ky = 0.34 - (i % 2) * 0.012, kz = 0.104 + i * 0.004, m = i === 1 ? BRASS : IRON;
    b.cyl(B.hips, [kx, ky, kz], 0.0042, 0.0042, 0.052, m, [0, 0, (i - 1) * 0.22], 5);
    b.box(B.hips, [kx + (i - 1) * 0.006 + 0.008, ky - 0.02, kz], [0.016, 0.012, 0.005], m, [0, 0, (i - 1) * 0.22], 0.002);
  }
  // crooked lantern-pole, sculpted in her rest stance so it stands plumb in the right hand
  const hb = new MiniBuilder(J, 77), f = ELDER_STAFF.fist, H = B.handR, L = ELDER_LANTERN;
  const WOODS = wood('#5f4126', '#8a6238'), lx = (y: number): number => f[0] - (y - f[1]) * 0.13;                          // leans out, clear of her face
  hb.add(G.tube([[lx(0.004) + 0.008, 0.004, f[2] + 0.012], [lx(0.2) - 0.008, 0.2, f[2] + 0.004], [f[0], f[1], f[2]], [lx(0.66) + 0.008, 0.66, f[2] - 0.008], [lx(0.86) - 0.01, 0.86, f[2] + 0.004],
    [lx(1.0), 1.0, f[2]], [lx(1.08) - 0.004, 1.085, f[2] + 0.02], [lx(1.12) - 0.004, 1.122, f[2] + 0.07], [L[0] + 0.004, 1.104, L[2] - 0.012], [L[0], 1.076, L[2]]], (t) => 0.022 - 0.009 * t, 7, 5), { ...WOODS, bone: H });
  hb.cyl(H, [lx(0.02) + 0.008, 0.02, f[2] + 0.012], 0.022, 0.019, 0.04, IRON, undefined, 8);                              // ferrule
  hb.ball(H, [lx(0.7) + 0.006, 0.7, f[2] - 0.006], 0.024, WOODS, undefined, 7);                                           // burl
  hb.cyl(H, [lx(f[1] + 0.085), f[1] + 0.085, f[2]], 0.023, 0.023, 0.05, cloth('#5a3d61', '#82598c'), [0, 0, 0.13], 8);    // grip binding
  hb.ring(H, [lx(f[1] + 0.114), f[1] + 0.114, f[2]], 0.022, 0.006, HONEY);
  hb.ring(H, [L[0], 1.063, L[2]], 0.012, 0.0035, BRASS, [0, Math.PI / 2, 0]);
  hb.ring(H, [L[0], 1.043, L[2]], 0.011, 0.0035, BRASS, [0, 0, 0]);
  hb.geo(H, G.cone(0.042, 0.036, 8), [L[0], L[1] + 0.052, L[2]], BRASS);
  hb.cyl(H, [L[0], L[1] + 0.034, L[2]], 0.044, 0.044, 0.008, BRASS, undefined, 8);
  hb.cyl(H, [L[0], L[1], L[2]], 0.027, 0.029, 0.064, { color: '#ffd27a', rough: 0.3, glow: 0.85, vary: 0 }, undefined, 8);
  for (let i = 0; i < 4; i++) { const a = Math.PI / 4 + i * Math.PI / 2; hb.box(H, [L[0] + Math.cos(a) * 0.035, L[1], L[2] + Math.sin(a) * 0.035], [0.008, 0.066, 0.008], BRASS, undefined, 0.002); }
  hb.cyl(H, [L[0], L[1] - 0.038, L[2]], 0.044, 0.037, 0.013, BRASS, undefined, 8);
  mergeHeld(b, hb, ELDER_STAFF.toBind);
}

// ───────────────────────── Bram, host of the Gilded Wick ─────────────────────────
const INN_STYLE: Style = { stance: 'villager', heavy: 0.6 };
const INN_J = makeJoints({
  armL: [0.192, 0.662, 0], foreL: [0.214, 0.525, 0], handL: [0.222, 0.395, 0],
  armR: [-0.192, 0.662, 0], foreR: [-0.214, 0.525, 0], handR: [-0.222, 0.395, 0],
  legL: [0.088, 0.4, 0], shinL: [0.094, 0.215, 0], legR: [-0.088, 0.4, 0], shinR: [-0.094, 0.215, 0],
});
const INN_MUG = restFrame(INN_J, INN_STYLE, B.handR);   // right hand: the left is the one that gestures when he talks

function innkeeper(b: MiniBuilder): void {
  const J = b.J, SKIN = '#dd8e70', sk = skinOf(SKIN);
  const SHIRT = cloth('#ac8234', '#d4ab58'), TROUS = cloth('#6e4530', '#8c5c40'), APRON = cloth('#d3c8ad', '#efe6cf', { ao: 0.18 });
  const BOOT = leather('#3c2a1f', '#5a4030'), HAIR = hairOf('#804824', '#ac6636'), TIE = cloth('#b3a787', '#cfc4a6');
  for (const sx of [1, -1] as Side[]) {
    const S = sx > 0 ? J.shinL : J.shinR, bs = sx > 0 ? B.shinL : B.shinR;
    const F = sx > 0 ? J.foreL : J.foreR, ba = sx > 0 ? B.armL : B.armR;
    b.leg(sx, { upper: TROUS, lower: BOOT, foot: BOOT, ra: 0.078, rb: 0.062, rc: 0.054, footLen: 0.175, footW: 0.105 });
    b.ball(bs, S, 0.074, BOOT, undefined, 14);
    b.cyl(bs, [S[0], 0.205, S[2]], 0.08, 0.07, 0.045, leather('#5a4030', '#7c5c44'), undefined, 14);                      // turned boot cuff
    b.ball(bs, [S[0], 0.04, 0.105], [0.05, 0.04, 0.046], BOOT, undefined, 8);
    b.box(bs, [S[0], 0.01, 0.04], [0.112, 0.02, 0.19], leather('#241a14'), undefined, 0.008);
    b.arm(sx, { upper: SHIRT, lower: sk, hand: sk, ra: 0.066, rb: 0.056, rc: 0.048, fist: 1.12 });
    b.ball(sx > 0 ? B.foreL : B.foreR, F, 0.067, sk, undefined, 14);
    b.ball(ba, sx > 0 ? J.armL : J.armR, [0.08, 0.078, 0.08], SHIRT, undefined, 14);
    b.ring(ba, [F[0] - sx * 0.003, F[1] + 0.03, 0], 0.057, 0.022, cloth('#bf9442', '#e6c070'));                           // rolled sleeve
  }
  // barrel of a body
  const BELLY = { c: [0, 0.5, 0.04] as V3, r: [0.178, 0.135, 0.162] as V3 }, CHEST = { c: [0, 0.618, 0.008] as V3, r: [0.172, 0.105, 0.124] as V3 };
  const hull = (a: number, y: number): number => hullR([BELLY, CHEST], a, y);
  b.ball(B.hips, [0, 0.415, 0], [0.156, 0.085, 0.126], TROUS, undefined, 16);
  b.ball(B.spine, BELLY.c, BELLY.r, SHIRT, undefined, 20);
  b.ball(B.chest, CHEST.c, CHEST.r, SHIRT, undefined, 18);
  b.ball(B.chest, [0, 0.712, 0.004], [0.068, 0.04, 0.064], sk);                                                           // bull neck
  for (const sx of [1, -1]) b.box(B.chest, [sx * 0.04, 0.703, 0.088], [0.06, 0.03, 0.014], cloth('#bf9442', '#e6c070'), [-0.5, sx * 0.5, sx * 0.5], 0.008); // open collar
  const torso: Skin = (p) => { const t = sm(0.55, 0.63, p.y); return [B.spine, 1 - t, B.chest, t]; };
  // russet waistcoat, seen from the back and sides
  const VEST = cloth('#6f3f28', '#96583a');
  b.add(panel({ a0: Math.PI, span: (v) => 3.7 - 0.9 * sm(0.55, 1, v), y0: 0.44, y1: 0.7, r: (a, y) => hull(a, y) + 0.007, th: 0.012, nu: 18, nv: 10 }), { ...VEST, skin: torso });
  b.box(B.spine, [0, 0.49, -(hull(Math.PI, 0.49) + 0.016)], [0.09, 0.022, 0.01], cloth('#59321f', '#7c4a30'), undefined, 0.005);   // cinch strap
  b.box(B.spine, [0, 0.49, -(hull(Math.PI, 0.49) + 0.022)], [0.026, 0.03, 0.008], BRASS, undefined, 0.004);
  // stained apron: bib and belly hug the body, the tail swings with his thighs
  b.add(panel({ a0: 0, span: (v) => 2.3 - 1.3 * sm(0.45, 0.72, v), y0: 0.425, y1: 0.676, r: (a, y) => hull(a, y) + 0.01, th: 0.012, nu: 14, nv: 10 }), { ...APRON, skin: torso });
  b.add(panel({ a0: 0, span: (v) => 1.95 + 0.25 * v, y0: 0.2, y1: 0.432, r: (a, y) => (hull(a, 0.432) + 0.01) * (1 - 0.08 * sm(0.432, 0.2, y)), th: 0.012, nu: 12, nv: 6 }), { ...APRON, skin: skirtSkin(0.42, 0.24, 0.5) });
  b.ring(B.spine, [0, 0.436, 0.03], 0.163, 0.009, TIE, [Math.PI / 2, 0, 0], [1, 0.93, 1]);                                // apron strings
  for (const sx of [1, -1]) {
    b.geo(B.spine, G.torus(0.022, 0.007, 5, 10), [sx * 0.026, 0.442, -0.124], TIE, [0.3, sx * 0.5, 0]);                   // bow at the back
    b.cap(B.spine, [sx * 0.008, 0.436, -0.126], [sx * 0.03, 0.37, -0.14], 0.007, 0.006, TIE, 5);
    b.add(G.tube([[sx * 0.068, 0.668, 0.116], [sx * 0.088, 0.716, 0.05], [sx * 0.07, 0.732, -0.025], [0, 0.722, -0.062]], 0.0085, 6, 4), { ...TIE, bone: B.chest }); // neck strap
  }
  b.ball(B.spine, [0, 0.438, -0.126], 0.012, TIE, undefined, 8);
  const stain = (a: number, y: number, w: number, h: number, col: string, bone: number): void => {
    const r = (y > 0.432 ? hull(a, y) : hull(a, 0.432) * (1 - 0.08 * sm(0.432, 0.2, y))) + 0.016;
    b.ball(bone, [Math.sin(a) * r, y, Math.cos(a) * r], [w, h, 0.0035], { color: col, rough: 0.85, zen: 0.2, vary: 0.04 }, [0, a, 0.3], 8);
  };
  stain(0.42, 0.5, 0.036, 0.024, '#c2b189', B.spine); stain(0.28, 0.468, 0.018, 0.013, '#b5a178', B.spine);
  stain(-0.1, 0.585, 0.02, 0.024, '#c6b68e', B.spine); stain(-0.12, 0.33, 0.034, 0.022, '#bba77c', B.hips); stain(0.3, 0.27, 0.016, 0.02, '#c2b189', B.hips);
  { // pocket with the stew spoon
    const a = -0.5, r = hull(a, 0.49) + 0.019, px = Math.sin(a) * r, pz = Math.cos(a) * r;
    b.box(B.spine, [px, 0.49, pz], [0.078, 0.058, 0.012], cloth('#c2b697', '#ddd3b8'), [-0.12, a, 0], 0.006);
    b.cap(B.spine, [px - 0.012, 0.5, pz + 0.008], [px - 0.02, 0.575, pz - 0.012], 0.0075, 0.0075, wood('#9a6e3c', '#c49a5c'), 6);
    b.ball(B.spine, [px - 0.022, 0.592, pz - 0.014], [0.02, 0.027, 0.01], wood('#9a6e3c', '#c49a5c'), [-0.25, a, 0.1], 8);
  }
  // bar towel over the left shoulder
  const TW: V3[] = [[0.112, 0.548, 0.176], [0.112, 0.62, 0.118], [0.112, 0.688, 0.066], [0.112, 0.714, 0.004], [0.112, 0.686, -0.062], [0.112, 0.62, -0.099], [0.112, 0.555, -0.09]];
  b.add(drape(TW, 0.09, 0.011, 14), { ...cloth('#e2dccb', '#f6f2e6'), bone: B.chest });
  for (const [v0, v1] of [[0.035, 0.065], [0.09, 0.105], [0.9, 0.915], [0.935, 0.965]]) b.add(drape(TW, 0.092, 0.0135, 2, v0, v1), { ...cloth('#a5492e', '#c8603c'), bone: B.chest });
  // head: ruddy, bald on top, mutton chops and a moustache you could hang a coat on
  const c = b.head({ skin: SKIN, eye: '#4a5f2e', brow: '#8a4a22', browTilt: -0.1, mouth: 'none', blush: '#d6604c', jaw: 1.22, nose: 1.55, eyeScale: 0.92 });
  const JAW = 1.22;
  b.ball(B.head, [c[0], c[1] - 0.116, c[2] + 0.026], [0.102, 0.046, 0.086], sk);                                          // second chin
  for (const a of [1.2, 1.85, 2.5, Math.PI, -2.5, -1.85, -1.2]) {
    const side = Math.abs(a) < 2.2;
    b.ball(B.head, [c[0] + Math.sin(a) * 0.098, c[1] + (side ? 0.014 : -0.024), c[2] + Math.cos(a) * 0.098 - 0.008], [0.037, side ? 0.04 : 0.052, 0.037], HAIR, undefined, 10);
  }
  for (const sx of [1, -1]) {
    b.ball(B.head, [c[0] + sx * 0.11, c[1] - 0.046, c[2] + 0.026], [0.022, 0.046, 0.034], HAIR, undefined, 10);           // mutton chops
    b.ball(B.head, [c[0] + sx * 0.1, c[1] - 0.09, c[2] + 0.046], [0.026, 0.03, 0.03], HAIR, undefined, 10);
    b.ball(B.head, [c[0] + sx * 0.052, c[1] + 0.043, c[2] + 0.108], [0.032, 0.013, 0.014], HAIR, [0, sx * 0.3, sx * 0.1], 8); // bushy brows
    const m0 = onFace(c, 1, sx * 0.012, -0.058, JAW, 0.006), m1 = onFace(c, 1, sx * 0.068, -0.078, JAW, 0.006), m2 = onFace(c, 1, sx * 0.094, -0.058, JAW, 0.008);
    b.cap(B.head, m0, m1, 0.022, 0.014, HAIR, 8); b.cap(B.head, m1, m2, 0.014, 0.006, HAIR, 6);                             // moustache
  }
  b.ball(B.head, onFace(c, 1, 0, -0.096, JAW, -0.002), [0.027, 0.014, 0.008], matte('#4a1c1c', { rough: 0.5 }), undefined, 8); // laughing mouth
  b.box(B.head, onFace(c, 1, 0, -0.088, JAW, 0.003), [0.034, 0.007, 0.006], matte('#f3ecdc'), undefined, 0.002);
  // tankard of the good cider in the right hand (sculpted level in his rest stance)
  const hb = new MiniBuilder(J, 31), f = INN_MUG.fist, H = B.handR;
  const m: V3 = [f[0] - 0.004, f[1] + 0.014, f[2] + 0.092], STAVE = wood('#855630', '#a8743e');
  hb.geo(H, G.cyl(0.046, 0.052, 0.112, 10), m, { ...STAVE, flat: true });
  hb.ring(H, [m[0], m[1] - 0.034, m[2]], 0.0515, 0.0065, IRON); hb.ring(H, [m[0], m[1] + 0.03, m[2]], 0.048, 0.0065, IRON);
  hb.ring(H, [m[0], m[1] + 0.056, m[2]], 0.045, 0.006, wood('#9a6a3a', '#c08a4c'));
  hb.geo(H, G.torus(0.032, 0.0095, 6, 10, Math.PI), [m[0], m[1], m[2] - 0.046], STAVE, [0, Math.PI / 2, -Math.PI / 2]);
  const FOAM: O = { color: '#e9e0c8', top: '#fbf7ea', rough: 0.6, zen: 0.3, vary: 0.02 };
  hb.ball(H, [m[0], m[1] + 0.06, m[2]], [0.042, 0.02, 0.042], FOAM, undefined, 10);
  hb.ball(H, [m[0] + 0.016, m[1] + 0.074, m[2] + 0.01], 0.021, FOAM, undefined, 8); hb.ball(H, [m[0] - 0.018, m[1] + 0.071, m[2] - 0.012], 0.019, FOAM, undefined, 8);
  hb.ball(H, [m[0] + 0.03, m[1] + 0.04, m[2] + 0.036], [0.012, 0.024, 0.01], FOAM, undefined, 8);
  mergeHeld(b, hb, INN_MUG.toBind);
}

// ───────────────────────── Odile the Herbwife ─────────────────────────
const HERB_STYLE: Style = { stance: 'villager', heavy: 0.3 };
const HERB_J = makeJoints({
  armL: [0.136, 0.665, 0], foreL: [0.148, 0.528, 0], handL: [0.154, 0.395, 0],
  armR: [-0.136, 0.665, 0], foreR: [-0.148, 0.528, 0], handR: [-0.154, 0.395, 0],
  legL: [0.064, 0.4, 0], shinL: [0.068, 0.215, 0], legR: [-0.064, 0.4, 0], shinR: [-0.068, 0.215, 0],
});
const HERB_BASKET = restFrame(HERB_J, HERB_STYLE, B.handR);   // right hand, so it hangs level while the left gestures

function merchant(b: MiniBuilder): void {
  const J = b.J, SKIN = '#c79a68', sk = skinOf(SKIN);
  const GREEN = cloth('#526a3a', '#7c9556'), CREAM = cloth('#d6ccb2', '#f2ead6'), LEA = leather('#6a4428', '#8c603c'), RUST = cloth('#a5533a', '#c8704c');
  const STRAW: O = { color: '#c6a24e', top: '#ecd68e', rough: 0.85, zen: 0.4, vary: 0.08 }, HAIR = hairOf('#4a3324', '#6c4c34');
  const LEAF = cloth('#5f7a3a', '#8aa35a'), SAGE = cloth('#8a9c70', '#b2c296'), LAV = cloth('#7d62a8', '#a88fd0'), GLASS = (col: string): O => ({ color: col, rough: 0.25, zen: 0.2, vary: 0, glow: 0.22 });
  for (const sx of [1, -1] as Side[]) {
    const S = sx > 0 ? J.shinL : J.shinR, bs = sx > 0 ? B.shinL : B.shinR;
    const A = sx > 0 ? J.armL : J.armR, Hn = sx > 0 ? J.handL : J.handR, ba = sx > 0 ? B.armL : B.armR, bf = sx > 0 ? B.foreL : B.foreR, bh = sx > 0 ? B.handL : B.handR;
    b.leg(sx, { upper: CREAM, lower: leather('#5a3c26', '#7a543a'), foot: leather('#5a3c26', '#7a543a'), ra: 0.046, rb: 0.04, rc: 0.036, footLen: 0.14, footW: 0.076 });
    b.box(bs, [S[0], 0.009, S[2] + 0.034], [0.08, 0.016, 0.146], leather('#2e221b'), undefined, 0.006);
    b.ring(bs, [S[0], 0.17, S[2]], 0.041, 0.008, LEA);
    b.arm(sx, { upper: CREAM, lower: CREAM, hand: sk, ra: 0.042, rb: 0.037, rc: 0.032, fist: 0.9 });
    b.ball(bf, sx > 0 ? J.foreL : J.foreR, 0.046, CREAM, undefined, 14);
    b.ball(ba, [A[0] + sx * 0.004, A[1] - 0.014, 0], [0.058, 0.06, 0.058], CREAM, undefined, 12);                          // puffed sleeve
    b.ring(ba, [A[0] + sx * 0.008, A[1] - 0.07, 0], 0.043, 0.007, GREEN);
    b.cyl(bf, [Hn[0], Hn[1] + 0.048, Hn[2]], 0.043, 0.039, 0.07, LEA, undefined, 12);                                      // fingerless gloves
    b.ball(bh, [Hn[0], Hn[1] - 0.015, Hn[2] + 0.002], [0.042, 0.034, 0.047], LEA, undefined, 10);
  }
  // green dress over a cream petticoat, patchwork overskirt on top
  const SK: [number, number][] = [[0.128, 0.11], [0.148, 0.115], [0.142, 0.19], [0.128, 0.27], [0.113, 0.35], [0.099, 0.42], [0.088, 0.462]];
  const so: BellOpts = { pleats: 9, depth: 0.045, zs: 0.86, range: [0.11, 0.462], seg: 36 };
  const skin = skirtSkin(0.44, 0.22, 0.9);
  b.add(bell(SK.map(([r, y]) => [r - 0.012, y - 0.024] as [number, number]), { ...so, range: [0.086, 0.438] }), { ...CREAM, skin });
  b.add(bell(SK, so), { ...cloth('#4a6034', '#6f8a4c', { ao: 0.25 }), skin });
  b.add(band(SK, 0.13, 0.142, 0.0035, so), { ...CREAM, skin });
  const PATCH = ['#d6c9a8', '#a5533a', '#c79a3e', '#6b84a6', '#8a9a62', '#b5856a', '#86688c'];
  const over = (y: number): number => profR(SK, y) * (1 + 0.045 * clamp01((0.462 - y) / 0.352)) + 0.008;
  for (let i = 0; i < 7; i++) {
    const a0 = ((i + 0.5) / 7) * Math.PI * 2 - Math.PI, yb = 0.262 + ((i * 3) % 5) * 0.014;
    b.add(panel({ a0, span: (Math.PI * 2 / 7) * 1.07, y0: yb, y1: 0.464, r: (_a, y) => over(y), zs: 0.86, th: 0.009, nu: 5, nv: 4 }), { ...cloth(PATCH[i]), skin });
    const as = a0 + Math.PI / 7;                                                                                           // big cream stitches down each seam
    for (let k = 0; k < 3; k++) { const y = 0.31 + k * 0.045, r = over(y) + 0.006; b.box(B.hips, [Math.sin(as) * r, y, Math.cos(as) * r * 0.86], [0.02, 0.005, 0.005], { ...matte('#efe6cf'), skin }, [0, as, 0.5], 0.002); }
  }
  { const a = -0.3, y = 0.35, r = over(y) + 0.007; b.box(B.hips, [Math.sin(a) * r, y, Math.cos(a) * r * 0.86], [0.04, 0.04, 0.007], { ...cloth('#6b84a6'), skin }, [0, a, 0.2], 0.003); }
  { const a = 2.2, y = 0.38, r = over(y) + 0.007; b.box(B.hips, [Math.sin(a) * r, y, Math.cos(a) * r * 0.86], [0.04, 0.036, 0.007], { ...cloth('#c79a3e'), skin }, [0, a, -0.15], 0.003); }
  b.ball(B.hips, [0, 0.42, 0], [0.095, 0.065, 0.08], GREEN);
  b.cap(B.spine, [0, 0.445, 0], [0, 0.54, 0.002], 0.08, 0.09, GREEN, 14);
  b.ball(B.chest, [0, 0.603, 0.008], [0.108, 0.09, 0.086], GREEN, undefined, 16);
  b.ball(B.chest, [0, 0.655, 0.004], [0.096, 0.055, 0.078], CREAM, undefined, 14);                                         // blouse yoke
  for (let i = 0; i < 3; i++) b.box(i < 2 ? B.spine : B.chest, [0, 0.498 + i * 0.035, 0.09], [0.04, 0.006, 0.007], matte('#efe6cf'), [0, 0, i % 2 ? 0.5 : -0.5], 0.002); // lacing
  b.ring(B.hips, [0, 0.46, 0], 0.09, 0.013, LEA, [Math.PI / 2, 0, 0], [1, 0.88, 1]);
  b.box(B.hips, [0, 0.46, 0.09], [0.032, 0.032, 0.01], BRASS, undefined, 0.006);
  b.ring(B.chest, [0, 0.7, 0.006], 0.056, 0.015, RUST, [Math.PI / 2 + 0.12, 0, 0], [1, 0.95, 1]);                         // neckerchief
  b.ball(B.chest, [0.012, 0.684, 0.072], 0.019, RUST, undefined, 8);
  b.geo(B.chest, G.cone(0.016, 0.05, 5), [0.03, 0.655, 0.078], RUST, [0.2, 0, 2.7]); b.geo(B.chest, G.cone(0.014, 0.042, 5), [0.0, 0.656, 0.084], RUST, [0.2, 0, 3.4]);
  // belt: drying herbs, a pouch, tonic bottles and a sickle
  const hip = (a: number, y: number, d = 0.012): V3 => { const r = over(y) + d; return [Math.sin(a) * r, y, Math.cos(a) * r * 0.86]; };
  for (const [a, col, n] of [[0.75, LEAF, 0], [1.15, LAV, 1], [0.95, SAGE, 2]] as [number, O, number][]) {
    const q = hip(a, 0.4, 0.02 + (n === 2 ? 0.012 : 0));
    b.cap(B.hips, [q[0], 0.456, q[2] * 0.93], [q[0], 0.425, q[2]], 0.0045, 0.006, wood('#8a7a4a'), 5);
    b.geo(B.hips, G.cone(0.024 - n * 0.003, 0.07 - n * 0.008, 7), [q[0], 0.39 + n * 0.006, q[2]], col, [0.1, a, 0]);
    b.ring(B.hips, [q[0], 0.422, q[2]], 0.008, 0.004, matte('#d9c9a0'));
  }
  { const q = hip(1.85, 0.415, 0.022); b.ball(B.hips, q, [0.03, 0.036, 0.024], LEA, [0, 1.85, 0], 10); b.box(B.hips, [q[0] * 1.06, q[1] + 0.012, q[2] * 1.06], [0.05, 0.026, 0.012], leather('#7c5434', '#9a6c44'), [0, 1.85, 0], 0.006); b.ball(B.hips, [q[0] * 1.13, q[1] + 0.004, q[2] * 1.13], 0.006, BRASS, undefined, 6); }
  for (const [a, col, h] of [[-0.62, '#c9862e', 0.046], [-0.92, '#4f9a8a', 0.038]] as [number, string, number][]) {
    const q = hip(a, 0.405, 0.02);
    b.cap(B.hips, [q[0], 0.456, q[2] * 0.93], [q[0], 0.43, q[2]], 0.003, 0.003, matte('#d9c9a0'), 5);
    b.cyl(B.hips, q, 0.012, 0.015, h, GLASS(col), undefined, 8); b.cyl(B.hips, [q[0], q[1] + h / 2 + 0.006, q[2]], 0.007, 0.008, 0.014, wood('#b08a5a'), undefined, 6);
  }
  { const q = hip(-2.45, 0.41, 0.014);                                                                                     // sickle
    b.cap(B.hips, [q[0], 0.47, q[2]], [q[0] - 0.006, 0.4, q[2] - 0.004], 0.009, 0.008, wood('#7a5230', '#9a6e40'), 6);
    b.geo(B.hips, G.torus(0.036, 0.006, 4, 12, Math.PI * 1.15), [q[0] - 0.03, 0.372, q[2] - 0.014], STEEL, [0, -2.45, 2.2], [1, 1, 0.5]); }
  // head: sharp green eyes under a wide straw hat
  const JAW = 0.9;
  const c = b.head({ skin: SKIN, eye: '#4f7a3a', brow: '#3a2a1e', browTilt: -0.04, mouth: 'none', blush: '#cc8466', jaw: JAW, nose: 1.2, eyeScale: 0.96, lash: true });
  mouth(b, c, 1, { color: '#7a3028', w: 0.027, y: -0.072, curve: 0.01, skew: 0.14, jaw: JAW });                              // wry half-smile
  hairCap(b, c, 1, -0.5, 1.6, HAIR);
  for (const sx of [1, -1]) b.cap(B.head, [c[0] + sx * 0.1, c[1] + 0.04, c[2] + 0.05], [c[0] + sx * 0.11, c[1] - 0.06, c[2] + 0.03], 0.03, 0.02, HAIR, 8);
  const braidSkin: Skin = (p) => { const w = sm(0.77, 0.69, p.y); return [B.head, 1 - w, B.chest, w]; };
  b.add(G.tube([[-0.06, 0.77, -0.09], [-0.112, 0.735, -0.045], [-0.122, 0.722, 0.025], [-0.104, 0.66, 0.074], [-0.092, 0.59, 0.086], [-0.086, 0.535, 0.088]], (t) => 0.021 + 0.006 * Math.abs(Math.sin(t * Math.PI * 8)) - 0.004 * t, 7, 8), { ...HAIR, skin: braidSkin });
  b.ball(B.chest, [-0.086, 0.528, 0.088], 0.017, RUST, undefined, 8); b.geo(B.chest, G.cone(0.016, 0.04, 6), [-0.085, 0.498, 0.089], HAIR, [Math.PI, 0, 0]);
  { // sprig tucked behind her left ear
    b.cap(B.head, [c[0] + 0.124, c[1] - 0.03, c[2] - 0.004], [c[0] + 0.146, c[1] + 0.056, c[2] + 0.034], 0.0045, 0.003, LEAF, 5);
    for (const [t, s2] of [[0.3, 1], [0.55, -1], [0.8, 1]] as [number, number][]) b.ball(B.head, [c[0] + 0.124 + 0.022 * t + s2 * 0.012, c[1] - 0.03 + 0.086 * t, c[2] - 0.004 + 0.038 * t + 0.008], [0.014, 0.008, 0.02], LEAF, [0.4, s2 * 0.8, 0], 6);
    b.ball(B.head, [c[0] + 0.148, c[1] + 0.064, c[2] + 0.038], 0.011, matte('#f1e7c4'), undefined, 6); b.ball(B.head, [c[0] + 0.138, c[1] + 0.05, c[2] + 0.048], 0.008, matte('#e7c95a'), undefined, 6);
  }
  // straw hat, pushed back so the brim never hides her face from above
  b.s.push([c[0], c[1] + 0.086, c[2] - 0.022], [-0.32, 0, 0.07]);
  const wave = (p: THREE.Vector3): void => { const rr = Math.hypot(p.x, p.z), a = Math.atan2(p.x, p.z); p.y += (Math.sin(a * 3 + 0.6) * 0.012 + Math.sin(a * 5 + 1) * 0.005) * sm(0.1, 0.23, rr); };
  b.geo(B.head, displace(G.lathe([[0.084, -0.014], [0.16, -0.02], [0.226, -0.04], [0.235, -0.034], [0.22, -0.016], [0.16, 0.002], [0.094, 0.012]], 32).rotateY(Math.PI), wave), [0, 0, 0], STRAW);
  for (const [R, y] of [[0.148, 0.007], [0.19, -0.006]]) b.geo(B.head, displace(G.torus(R, 0.0045, 4, 32).rotateX(Math.PI / 2), wave), [0, y, 0], { ...STRAW, color: '#a8853a', top: '#c9a550' });
  b.cyl(B.head, [0, 0.046, 0], 0.088, 0.1, 0.082, STRAW, undefined, 18);
  b.ball(B.head, [0, 0.087, 0], [0.088, 0.024, 0.088], STRAW, undefined, 14);
  b.ring(B.head, [0, 0.02, 0], 0.1, 0.014, cloth('#586e3c', '#7c9556'));
  const DRIED = ['#c58a90', '#9a86b8', '#dcb450', '#e8dcc0', '#c58a90', '#9a86b8'];
  for (let i = 0; i < 6; i++) { const a = 0.55 + i * 0.2, rr = 0.112 + (i % 2) * 0.012; b.ball(B.head, [Math.sin(a) * rr, 0.024 + (i % 3) * 0.012, Math.cos(a) * rr], 0.015 - (i % 2) * 0.003, matte(DRIED[i], { rough: 0.8 }), undefined, 7); }
  for (const a of [0.42, 1.72]) b.ball(B.head, [Math.sin(a) * 0.118, 0.018, Math.cos(a) * 0.118], [0.012, 0.008, 0.026], SAGE, [0.2, a + 1.57, 0], 6);
  for (const [a, h] of [[0.75, 0.075], [1.2, 0.06]]) b.geo(B.head, G.cone(0.007, h, 5), [Math.sin(a) * 0.106, 0.04 + h / 2, Math.cos(a) * 0.106], cloth('#b8a060', '#d9c58a'), [0.25 * Math.cos(a), 0, -0.25 * Math.sin(a)]);
  b.s.pop();
  // wicker basket of fresh cuttings, hanging from her right hand
  const hb = new MiniBuilder(J, 53), f = HERB_BASKET.fist, H = B.handR, WICK = wood('#a87c40', '#d0a45e');
  const k: V3 = [f[0] - 0.022, f[1] - 0.143, f[2] + 0.012];
  hb.geo(H, G.lathe([[0.002, 0], [0.046, 0.002], [0.064, 0.018], [0.073, 0.048], [0.075, 0.07], [0.068, 0.073], [0.064, 0.058]], 12), k, { ...WICK, flat: true });
  hb.ring(H, [k[0], k[1] + 0.028, k[2]], 0.068, 0.0055, wood('#8a6230', '#a87c40')); hb.ring(H, [k[0], k[1] + 0.05, k[2]], 0.0735, 0.0055, wood('#8a6230', '#a87c40'));
  hb.ring(H, [k[0], k[1] + 0.072, k[2]], 0.073, 0.008, WICK);
  hb.geo(H, G.torus(0.068, 0.0075, 6, 14, Math.PI), [k[0], k[1] + 0.07, k[2]], WICK, [0, Math.PI / 2, 0]);
  hb.cyl(H, [k[0], k[1] + 0.058, k[2]], 0.066, 0.066, 0.012, cloth('#3f5228'), undefined, 12);
  const tufts: [number, number, number, O][] = [[-0.03, 0.02, 0.02, LEAF], [0.028, 0.03, 0.022, SAGE], [0.0, -0.035, 0.019, LEAF], [-0.036, -0.02, 0.017, SAGE], [0.036, -0.018, 0.018, LEAF]];
  for (const [dx, dz, r, col] of tufts) hb.geo(H, G.cone(r, 0.062, 6), [k[0] + dx, k[1] + 0.09, k[2] + dz], col, [dz * 6, 0, -dx * 6]);
  for (const [dx, dz] of [[0.012, 0.046], [-0.012, 0.05], [0.03, 0.04]]) hb.geo(H, G.cone(0.008, 0.075, 5), [k[0] + dx, k[1] + 0.1, k[2] + dz], LAV, [0.35, 0, -dx * 8]);
  for (const [dx, dz] of [[-0.046, 0.016], [-0.03, 0.046], [-0.052, -0.01]]) hb.ball(H, [k[0] + dx, k[1] + 0.082, k[2] + dz], 0.011, matte('#e2ba48', { rough: 0.8 }), undefined, 6);
  hb.cyl(H, [k[0] + 0.022, k[1] + 0.09, k[2] - 0.036], 0.013, 0.015, 0.05, GLASS('#4f9a8a'), [0.25, 0, -0.2], 8);
  hb.cyl(H, [k[0] + 0.028, k[1] + 0.12, k[2] - 0.044], 0.008, 0.009, 0.016, wood('#b08a5a'), [0.25, 0, -0.2], 6);
  mergeHeld(b, hb, HERB_BASKET.toBind);
}

// ───────────────────────── Hilda Emberhand, the smith ─────────────────────────
const SMITH_STYLE: Style = { stance: 'smith', heavy: 0.6 };
const SMITH_J = makeJoints({
  chest: [0, 0.565, 0], head: [0, 0.712, 0], aux: [0, 0.965, 0],
  armL: [0.188, 0.678, 0], foreL: [0.204, 0.536, 0], handL: [0.21, 0.398, 0],
  armR: [-0.188, 0.678, 0], foreR: [-0.204, 0.536, 0], handR: [-0.21, 0.398, 0],
  legL: [0.084, 0.4, 0], shinL: [0.088, 0.215, 0], legR: [-0.084, 0.4, 0], shinR: [-0.088, 0.215, 0],
});
const SMITH_HAMMER = restFrame(SMITH_J, SMITH_STYLE, B.handR);

function smith(b: MiniBuilder): void {
  const J = b.J, SKIN = '#f0c4a4', sk = skinOf(SKIN);
  const SHIRT = cloth('#a2977f', '#c9c0aa'), TROUS = cloth('#3a3940', '#56545e'), APRON = leather('#6a4226', '#92603a', { ao: 0.22 });
  const GLOVE = leather('#3f2c1e', '#5e4432'), BOOT = leather('#2e2520', '#4c3e34'), DARK = leather('#2c1f18', '#46342a');
  const COPPER = hairOf('#8f3d1c', '#bd5c2a'), TEAL = cloth('#2c5d78', '#5290ae');
  for (const sx of [1, -1] as Side[]) {
    const S = sx > 0 ? J.shinL : J.shinR, bs = sx > 0 ? B.shinL : B.shinR;
    const A = sx > 0 ? J.armL : J.armR, Hn = sx > 0 ? J.handL : J.handR, ba = sx > 0 ? B.armL : B.armR, bf = sx > 0 ? B.foreL : B.foreR;
    b.leg(sx, { upper: TROUS, lower: BOOT, foot: BOOT, ra: 0.072, rb: 0.06, rc: 0.054, footLen: 0.175, footW: 0.1 });
    b.ball(bs, S, 0.071, BOOT, undefined, 14);
    b.cyl(bs, [S[0], 0.2, S[2]], 0.076, 0.068, 0.04, leather('#4c3e34', '#68564a'), undefined, 14);
    b.ball(bs, [S[0], 0.038, 0.106], [0.049, 0.038, 0.044], { color: '#4e545e', top: '#7c848f', metal: 0.65, rough: 0.55, zen: 0.45, vary: 0.03 }, undefined, 10); // steel toe cap
    b.box(bs, [S[0], 0.01, 0.04], [0.108, 0.02, 0.19], leather('#1e1814'), undefined, 0.008);
    b.box(bs, [S[0], 0.105, 0.05], [0.07, 0.014, 0.03], DARK, undefined, 0.005); b.box(bs, [S[0] + sx * 0.03, 0.105, 0.058], [0.016, 0.02, 0.012], IRON, undefined, 0.004);
    b.arm(sx, { upper: sk, lower: sk, hand: GLOVE, ra: 0.064, rb: 0.056, rc: 0.05, fist: 1.2 });
    b.ball(bf, sx > 0 ? J.foreL : J.foreR, 0.068, sk, undefined, 14);
    b.ball(ba, [A[0] + sx * 0.006, A[1] - 0.078, 0.008], [0.067, 0.058, 0.068], sk, undefined, 12);                         // working arms
    b.ball(ba, [A[0] - sx * 0.002, A[1] + 0.008, 0], [0.08, 0.073, 0.079], SHIRT, undefined, 14);
    b.ring(ba, [A[0] + sx * 0.003, A[1] - 0.05, 0], 0.062, 0.018, cloth('#b9af98', '#ddd5c2'));                             // sleeve rolled to the shoulder
    b.ball(ba, [A[0] + sx * 0.058, A[1] - 0.085, 0.02], [0.008, 0.022, 0.018], { color: '#54463e', rough: 0.9, zen: 0.1, vary: 0.05 }, [0, 0, sx * 0.3], 7); // soot
    b.cyl(bf, [Hn[0], Hn[1] + 0.045, Hn[2]], 0.063, 0.051, 0.052, GLOVE, undefined, 12);                                    // gauntlet cuff
    b.ring(bf, [Hn[0], Hn[1] + 0.07, Hn[2]], 0.063, 0.007, leather('#5e4432', '#7c5c46'));
  }
  const CH = { c: [0, 0.625, 0.01] as V3, r: [0.17, 0.108, 0.116] as V3 }, AB = { c: [0, 0.5, 0.008] as V3, r: [0.13, 0.1, 0.104] as V3 }, HP = { c: [0, 0.42, 0] as V3, r: [0.134, 0.08, 0.108] as V3 };
  const hull = (a: number, y: number): number => hullR([CH, AB, HP], a, y);
  b.ball(B.hips, HP.c, HP.r, TROUS, undefined, 16);
  b.ball(B.spine, AB.c, AB.r, SHIRT, undefined, 16);
  b.ball(B.chest, CH.c, CH.r, SHIRT, undefined, 18);
  b.ball(B.chest, [0, 0.722, 0.002], [0.056, 0.036, 0.054], sk);
  // thick leather apron with burn marks
  const torso: Skin = (p) => { const t = sm(0.55, 0.63, p.y); return [B.spine, 1 - t, B.chest, t]; };
  b.add(panel({ a0: 0, span: (v) => 1.75 - 0.65 * sm(0.4, 0.75, v), y0: 0.44, y1: 0.694, r: (a, y) => hull(a, y) + 0.012, th: 0.016, nu: 12, nv: 10 }), { ...APRON, skin: torso });
  const tailR = (a: number, y: number): number => (hull(a, 0.445) + 0.012) * (1 + 0.1 * sm(0.445, 0.2, y));
  b.add(panel({ a0: 0, span: (v) => 2.05 - 0.25 * v, y0: 0.2, y1: 0.45, r: tailR, th: 0.016, nu: 12, nv: 6 }), { ...APRON, skin: skirtSkin(0.43, 0.24, 0.5) });
  b.ring(B.hips, [0, 0.452, 0.002], 0.137, 0.015, DARK, [Math.PI / 2, 0, 0], [1, 0.86, 1]);                               // belt
  b.box(B.hips, [0, 0.452, 0.132], [0.044, 0.04, 0.012], STEEL, undefined, 0.006);
  for (const sx of [1, -1]) {
    b.add(G.tube([[sx * 0.07, 0.688, 0.118], [sx * 0.09, 0.735, 0.05], [sx * 0.085, 0.745, -0.02], [sx * 0.03, 0.62, -0.112], [-sx * 0.06, 0.47, -0.108]], 0.011, 6, 5), { ...DARK, bone: B.chest }); // straps cross at the back
    b.ball(B.chest, [sx * 0.068, 0.676, hull(Math.atan2(sx * 0.068, 0.11), 0.676) * 0.86 + 0.016], 0.011, BRASS, undefined, 8);  // rivets
  }
  const burn = (a: number, y: number, w: number, h: number, col: string, bone: number): void => {
    const r = (y > 0.445 ? hull(a, y) + 0.012 : tailR(a, y)) + 0.007;
    b.ball(bone, [Math.sin(a) * r, y, Math.cos(a) * r], [w, h, 0.005], { color: col, rough: 0.9, zen: 0.15, vary: 0.05 }, [0, a, 0.4], 8);
  };
  burn(0.3, 0.56, 0.022, 0.016, '#2e1c12', B.spine); burn(-0.25, 0.5, 0.014, 0.018, '#3a2416', B.spine); burn(-0.1, 0.36, 0.026, 0.018, '#2e1c12', B.hips);
  burn(0.35, 0.3, 0.016, 0.022, '#3a2416', B.hips); burn(0.12, 0.26, 0.012, 0.012, '#24160e', B.hips); burn(-0.4, 0.28, 0.014, 0.012, '#3a2416', B.hips);
  { const a = -0.34, r = hull(a, 0.585) + 0.022; b.box(B.chest, [Math.sin(a) * r, 0.585, Math.cos(a) * r], [0.064, 0.05, 0.012], leather('#5a3820', '#7c5030'), [-0.05, a, 0], 0.005);   // chest pocket + chalk
    b.cyl(B.chest, [Math.sin(a) * r - 0.012, 0.618, Math.cos(a) * r - 0.002], 0.007, 0.007, 0.04, matte('#e9e4d8'), [0, 0, 0.2], 6); }
  { // tongs hanging from the belt, behind her right hip
    const a = -2.25, r = 0.146, x = Math.sin(a) * r, z = Math.cos(a) * r * 0.86;
    b.cap(B.hips, [x - 0.012, 0.46, z], [x + 0.014, 0.25, z - 0.004], 0.0065, 0.0065, IRON, 5); b.cap(B.hips, [x + 0.012, 0.46, z - 0.006], [x - 0.014, 0.25, z - 0.002], 0.0065, 0.0065, IRON, 5);
    b.ball(B.hips, [x, 0.355, z - 0.004], 0.011, STEEL, undefined, 7);
    b.box(B.hips, [x + 0.01, 0.238, z - 0.004], [0.012, 0.03, 0.012], IRON, [0, 0, -0.3], 0.004); b.box(B.hips, [x - 0.01, 0.238, z - 0.002], [0.012, 0.03, 0.012], IRON, [0, 0, 0.3], 0.004);
    b.ring(B.hips, [x, 0.462, z], 0.02, 0.005, DARK, [0, a, 0]);
  }
  // head: soot-smudged, stern brows, a smirk; teal bandana over copper hair tied back
  const JAW = 1.1, c = b.head({ skin: SKIN, eye: '#3f8088', brow: '#96401c', browTilt: 0.14, mouth: 'none', blush: '#d98468', jaw: JAW, nose: 1.1, lash: true });
  mouth(b, c, 1, { color: '#7a3028', w: 0.03, y: -0.07, curve: 0.012, skew: -0.16, jaw: JAW });
  const soot = (x: number, y: number, w: number, h: number, rz: number): void => { b.ball(B.head, onFace(c, 1, x, y, JAW, 0.0005), [w, h, 0.004], { color: '#54463e', rough: 0.9, zen: 0.1, vary: 0.05 }, [0, x * 6, rz], 8); };
  soot(0.074, -0.022, 0.02, 0.011, 0.5); soot(-0.036, -0.104, 0.018, 0.009, -0.2); soot(-0.07, 0.03, 0.014, 0.008, -0.5);
  for (const [x, y] of [[-0.03, -0.03], [-0.017, -0.022], [0.018, -0.022], [0.032, -0.031], [0.0, -0.018]]) b.ball(B.head, onFace(c, 1, x, y, JAW, 0.0005), 0.0042, matte('#b8704e'), undefined, 5);
  hairCap(b, c, 1, -0.5, 1.62, COPPER);
  for (const [x, y, z, rz] of [[-0.058, 0.076, 0.094, 0.5], [0.0, 0.088, 0.104, 0], [0.058, 0.076, 0.094, -0.5]]) b.ball(B.head, [c[0] + x, c[1] + y, c[2] + z], [0.036, 0.024, 0.024], COPPER, [0.3, 0, rz], 8);
  for (const sx of [1, -1]) b.cap(B.head, [c[0] + sx * 0.104, c[1] + 0.03, c[2] + 0.045], [c[0] + sx * 0.108, c[1] - 0.045, c[2] + 0.04], 0.024, 0.012, COPPER, 7);
  const BT = -0.36, bc: V3 = [c[0], c[1] + 0.012, c[2] - 0.014];
  b.geo(B.head, new THREE.SphereGeometry(0.139, 20, 12, 0, Math.PI * 2, 0, 1.38), bc, TEAL, [BT, 0, 0]);
  b.geo(B.head, G.torus(0.1365, 0.011, 6, 28), [bc[0], bc[1] + 0.026 * Math.cos(BT), bc[2] + 0.026 * Math.sin(BT)], cloth('#3f7692', '#6aa6c2'), [Math.PI / 2 + BT, 0, 0]);
  for (let i = 0; i < 7; i++) { const a = -1.5 + i * 0.5, e = 0.75 + (i % 2) * 0.3; b.ball(B.head, [bc[0] + Math.sin(a) * Math.sin(e) * 0.139, bc[1] + Math.cos(e) * 0.139 * Math.cos(BT) + Math.cos(a) * Math.sin(e) * 0.139 * Math.sin(-BT), bc[2] + Math.cos(a) * Math.sin(e) * 0.139 * Math.cos(BT) + Math.cos(e) * 0.139 * Math.sin(BT)], 0.008, matte('#e6dcc0'), undefined, 6); }
  b.ball(B.head, [c[0], c[1] + 0.0, c[2] - 0.142], [0.03, 0.026, 0.024], TEAL, undefined, 8);                              // knot
  const tailSkin: Skin = (p) => { const t = 0.8 * sm(c[1] - 0.02, c[1] - 0.2, p.y); return [B.head, 1 - t, B.aux, t]; };
  for (const sx of [1, -1]) b.add(G.tube([[sx * 0.012, c[1] - 0.004, c[2] - 0.15], [sx * 0.04, c[1] - 0.04, c[2] - 0.19], [sx * 0.06, c[1] - 0.1 - sx * 0.012, c[2] - 0.2]], (t) => 0.014 - 0.006 * t, 6, 4), { ...TEAL, skin: tailSkin });
  b.add(G.tube([[0, c[1] - 0.035, c[2] - 0.115], [0, c[1] - 0.085, c[2] - 0.16], [0.006, c[1] - 0.16, c[2] - 0.172], [0.012, c[1] - 0.225, c[2] - 0.152], [0.014, c[1] - 0.26, c[2] - 0.142]], (t) => 0.03 + 0.009 * Math.abs(Math.sin(t * Math.PI * 5)) - 0.012 * t * t, 8, 8), { ...COPPER, skin: tailSkin }); // thick braid
  b.add(G.sphere(0.02, 8, 6), { ...TEAL, pos: [c[0] + 0.014, c[1] - 0.262, c[2] - 0.142], skin: tailSkin });
  b.add(G.cone(0.022, 0.05, 6), { ...COPPER, pos: [c[0] + 0.015, c[1] - 0.298, c[2] - 0.136], rot: [Math.PI, 0, 0], skin: tailSkin });
  b.ring(B.head, [c[0], c[1] - 0.062, c[2] - 0.142], 0.03, 0.008, TEAL, [Math.PI / 2 - 0.6, 0, 0]);
  // smithing hammer in the right hand
  const hb = new MiniBuilder(J, 91), H = B.handR;
  hb.s.push(SMITH_HAMMER.fist, [2.0, 0, 0.08]);                                                                          // head low and forward at rest, so the 'work' swing lands flat in front of her
  hb.cyl(H, [0, 0.08, 0], 0.014, 0.017, 0.34, wood('#7a5230', '#a87a48'), undefined, 8);
  hb.ball(H, [0, -0.094, 0], [0.021, 0.016, 0.021], wood('#6a4426', '#8a6238'), undefined, 8);
  for (const y of [-0.045, 0.045]) hb.ring(H, [0, y, 0], 0.017, 0.006, DARK);
  hb.box(H, [0, 0.262, 0.002], [0.074, 0.08, 0.13], IRON, undefined, 0.012);
  hb.box(H, [0, 0.262, 0.074], [0.082, 0.088, 0.024], STEEL, undefined, 0.008);                                            // striking face
  hb.add(G.extrude([[-0.04, 0], [0.04, 0], [0.012, 0.06], [-0.012, 0.06]], 0.07, 0.006), { ...IRON, bone: H, matrix: new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, -1), new THREE.Vector3(-1, 0, 0)).setPosition(0, 0.262, -0.06) }); // cross peen
  hb.cyl(H, [0, 0.262, 0.002], 0.02, 0.02, 0.09, wood('#8a6238', '#b08450'), undefined, 8);
  hb.s.pop();
  mergeHeld(b, hb, SMITH_HAMMER.toBind);
}

// ───────────────────────── Pip, who lost a kite ─────────────────────────
const CHILD_STYLE: Style = { stance: 'child', heavy: 0, nervous: 0.6 };
const CHILD_J = makeJoints({
  hips: [0, 0.385, 0], spine: [0, 0.45, 0], chest: [0, 0.525, 0], head: [0, 0.672, 0],
  armL: [0.122, 0.618, 0], foreL: [0.136, 0.502, 0], handL: [0.142, 0.392, 0],
  armR: [-0.122, 0.618, 0], foreR: [-0.136, 0.502, 0], handR: [-0.142, 0.392, 0],
  legL: [0.062, 0.385, 0], shinL: [0.066, 0.205, 0], legR: [-0.062, 0.385, 0], shinR: [-0.066, 0.205, 0],
  cape1: [0, 0.6, -0.08], cape2: [0, 0.4, -0.11], aux: [0, 0.955, -0.02], aux2: [0, 0.385, -0.09],
});
const CHILD_SWORD = restFrame(CHILD_J, CHILD_STYLE, B.handL), CHILD_SPOOL = restFrame(CHILD_J, CHILD_STYLE, B.handR);   // sword in the gesturing hand: 'talk' lifts it proudly upright

function child(b: MiniBuilder): void {
  const J = b.J, R = 1.28, SKIN = '#a87248', sk = skinOf(SKIN);
  const BLUE = cloth('#5b7cc8', '#8eaaea'), TROUS = cloth('#6a5638', '#8c7552'), HAIR = hairOf('#38220f', '#623e22'), SHOE = leather('#5a3d28', '#7a5438');
  const SOCK = cloth('#d9d2c0', '#f2eee2'), RED = cloth('#b8382c', '#dc5a44'), PALE = wood('#c29a5c', '#e6c888');
  for (const sx of [1, -1] as Side[]) {
    const S = sx > 0 ? J.shinL : J.shinR, bs = sx > 0 ? B.shinL : B.shinR, bl = sx > 0 ? B.legL : B.legR;
    const A = sx > 0 ? J.armL : J.armR, F = sx > 0 ? J.foreL : J.foreR, ba = sx > 0 ? B.armL : B.armR;
    b.leg(sx, { upper: TROUS, lower: sk, foot: SHOE, ra: 0.056, rb: 0.04, rc: 0.034, footLen: 0.15, footW: 0.084 });
    b.ball(bs, S, 0.047, sk, undefined, 14);
    b.cyl(bl, [S[0], S[1] + 0.036, S[2]], 0.054, 0.059, 0.044, cloth('#7a6644', '#9a8460'), undefined, 12);                // short trouser leg
    b.ball(bs, [S[0], 0.04, 0.088], [0.042, 0.036, 0.04], SHOE, undefined, 8);
    b.box(bs, [S[0], 0.009, S[2] + 0.036], [0.088, 0.016, 0.158], leather('#2e221b'), undefined, 0.006);
    if (sx > 0) { b.cap(bs, [S[0], 0.145, S[2]], [S[0], 0.062, S[2]], 0.038, 0.036, SOCK, 8); b.ring(bs, [S[0], 0.15, S[2]], 0.037, 0.006, RED); }  // one sock up…
    else { b.ring(bs, [S[0], 0.07, S[2]], 0.037, 0.013, SOCK); b.ring(bs, [S[0] - 0.003, 0.085, S[2] + 0.004], 0.034, 0.009, SOCK, [Math.PI / 2 + 0.2, 0, 0.1]);      // …one sock down
      b.ball(bs, [S[0] - 0.004, S[1] + 0.004, S[2] + 0.046], [0.017, 0.015, 0.008], matte('#8a2f24', { rough: 0.8 }), undefined, 7);                                 // scabbed knee
      b.ball(bs, [S[0] - 0.004, S[1] + 0.004, S[2] + 0.043], [0.023, 0.021, 0.008], matte('#c98a6c', { rough: 0.7 }), undefined, 7); }
    b.arm(sx, { upper: BLUE, lower: sk, hand: sk, ra: 0.043, rb: 0.034, rc: 0.03, fist: 0.9 });
    b.ball(sx > 0 ? B.foreL : B.foreR, F, 0.041, sk, undefined, 14);
    b.cyl(ba, [F[0] - sx * 0.003, F[1] + 0.03, F[2]], 0.044, 0.052, 0.04, BLUE, undefined, 12);                            // sleeve hem
    if (sx < 0) b.box(ba, [A[0] - 0.044, A[1] - 0.06, 0.004], [0.01, 0.04, 0.04], cloth('#c79a3e'), [0, 0, -0.1], 0.004);  // shoulder patch
  }
  // patched cornflower tunic, rope belt
  b.ball(B.hips, [0, 0.4, 0], [0.098, 0.066, 0.084], TROUS);
  b.cap(B.spine, [0, 0.42, 0], [0, 0.5, 0], 0.09, 0.094, BLUE, 12);
  b.ball(B.chest, [0, 0.563, 0.004], [0.11, 0.08, 0.087], BLUE, undefined, 16);
  const TS: [number, number][] = [[0.116, 0.318], [0.13, 0.324], [0.12, 0.375], [0.104, 0.425], [0.093, 0.452]];
  const to: BellOpts = { pleats: 7, depth: 0.045, zs: 0.86, range: [0.318, 0.452], seg: 28 }, tskin = skirtSkin(0.43, 0.32, 0.6);
  b.add(bell(TS, to), { ...BLUE, ao: 0.2, skin: tskin });
  b.ring(B.hips, [0, 0.44, 0], 0.097, 0.0095, wood('#b0925a', '#d4b87e'), [Math.PI / 2, 0, 0], [1, 0.87, 1]);
  b.ball(B.hips, [-0.04, 0.44, 0.082], 0.013, wood('#b0925a', '#d4b87e'), undefined, 7);
  b.cap(B.hips, [-0.042, 0.435, 0.086], [-0.056, 0.385, 0.098], 0.006, 0.007, wood('#b0925a', '#d4b87e'), 5); b.cap(B.hips, [-0.038, 0.435, 0.088], [-0.03, 0.395, 0.1], 0.006, 0.007, wood('#b0925a', '#d4b87e'), 5);
  { const q = onBell(TS, to, 0.55, 0.365, 0.004); b.box(B.hips, q, [0.046, 0.044, 0.008], { ...cloth('#b5583a', '#d07050'), skin: tskin }, [0, 0.55, 0.12], 0.003);
    for (const [dx, dy] of [[-0.02, 0.026], [0.02, 0.026], [-0.02, -0.026], [0.02, -0.026]]) b.box(B.hips, [q[0] + dx * 0.85, q[1] + dy, q[2] - dx * 0.5 + 0.004], [0.011, 0.004, 0.004], { ...matte('#f2eee2'), skin: tskin }, [0, 0.55, 0.8], 0.0015); }
  b.box(B.chest, [-0.048, 0.572, 0.083], [0.04, 0.04, 0.008], cloth('#d9b04a', '#f0cc6a'), [-0.1, -0.5, -0.1], 0.003);
  b.ring(B.chest, [0, 0.632, 0.004], 0.06, 0.012, SOCK, [Math.PI / 2 + 0.1, 0, 0], [1, 0.9, 1]);                           // undershirt collar
  { // slingshot stuck in the back of the belt
    const W = wood('#7a5a34', '#a07a48');
    b.cap(B.hips, [0.03, 0.4, -0.09], [0.034, 0.47, -0.094], 0.008, 0.008, W, 5); b.cap(B.hips, [0.034, 0.47, -0.094], [0.012, 0.515, -0.098], 0.007, 0.006, W, 5); b.cap(B.hips, [0.034, 0.47, -0.094], [0.06, 0.512, -0.098], 0.007, 0.006, W, 5);
    b.add(G.tube([[0.012, 0.515, -0.1], [0.036, 0.492, -0.108], [0.06, 0.512, -0.1]], 0.0035, 4, 4), { ...matte('#3a2a20'), bone: B.hips });
  }
  // head: big, freckled, gap-toothed
  const c = b.head({ skin: SKIN, eye: '#4a3018', brow: '#38220f', browTilt: -0.12, mouth: 'none', blush: '#cf7658', r: R, eyeScale: 1.12, nose: 0.85, jaw: 1.02 });
  b.ball(B.head, onFace(c, R, 0, -0.084, 1.02, -0.003), [0.03 * R, 0.021 * R, 0.008 * R], matte('#4a1c1c', { rough: 0.5 }), undefined, 10);
  for (const sx of [1, -1]) {
    b.box(B.head, onFace(c, R, sx * 0.0125, -0.072, 1.02, 0.003), [0.016 * R, 0.013 * R, 0.006 * R], matte('#fbf6ea'), undefined, 0.003);
    b.ball(B.head, [c[0] + sx * 0.127 * R, c[1] - 0.012 * R, c[2]], [0.026 * R, 0.038 * R, 0.03 * R], sk, undefined, 8);
    for (const [x, y] of [[0.028, -0.03], [0.047, -0.022], [0.064, -0.034], [0.044, -0.042]]) b.ball(B.head, onFace(c, R, sx * x, y, 1.02, 0.0004), 0.0046 * R, matte('#754528'), undefined, 5);
  }
  b.ball(B.head, onFace(c, R, 0, -0.024, 1.02, 0.0004), 0.0042 * R, matte('#754528'), undefined, 5);
  hairCap(b, c, R, -0.5, 1.55, HAIR);
  const tuft = (x: number, y: number, z: number, rx: number, rz: number, r: number, h: number): void => { b.geo(B.head, G.cone(r * R, h * R, 6), [c[0] + x * R, c[1] + y * R, c[2] + z * R], HAIR, [rx, 0, rz]); };
  tuft(-0.055, 0.082, 0.1, 2.0, 0.35, 0.034, 0.085); tuft(0.0, 0.094, 0.108, 1.9, 0.05, 0.036, 0.09); tuft(0.052, 0.086, 0.1, 2.0, -0.3, 0.032, 0.08);   // fringe
  tuft(-0.12, 0.06, 0.0, 0.1, 1.2, 0.04, 0.09); tuft(0.122, 0.05, -0.01, -0.1, -1.25, 0.04, 0.09); tuft(-0.1, 0.11, -0.03, 0, 0.75, 0.04, 0.085); tuft(0.09, 0.118, -0.02, 0.1, -0.6, 0.04, 0.09);
  tuft(0.0, 0.03, -0.14, -1.5, 0, 0.045, 0.09); tuft(-0.07, 0.07, -0.115, -1.0, 0.5, 0.042, 0.09); tuft(0.075, 0.06, -0.115, -1.05, -0.5, 0.042, 0.085); tuft(0.02, -0.03, -0.132, -2.0, 0.1, 0.04, 0.08);
  const cowSkin: Skin = (p) => { const t = sm(c[1] + 0.13 * R, c[1] + 0.2 * R, p.y); return [B.head, 1 - 0.85 * t, B.aux, 0.85 * t]; };
  b.add(G.tube([[c[0] + 0.01, c[1] + 0.11 * R, c[2] - 0.035], [c[0], c[1] + 0.165 * R, c[2] - 0.05], [c[0] + 0.022, c[1] + 0.205 * R, c[2] - 0.022], [c[0] + 0.05, c[1] + 0.2 * R, c[2] + 0.012]], (t) => 0.026 - 0.019 * t, 6, 5), { ...HAIR, skin: cowSkin }); // cowlick
  // wooden sword — when he's big he'll have a real one
  const hb = new MiniBuilder(J, 17), H = B.handL;
  hb.s.push(CHILD_SWORD.fist, [0.78, 0, -0.22]);
  hb.geo(H, G.extrude([[-0.019, 0], [0.019, 0], [0.017, 0.26], [0, 0.31], [-0.017, 0.26]], 0.013, 0.004), [0, 0.052, 0], PALE);
  hb.box(H, [0, 0.048, 0], [0.12, 0.024, 0.022], wood('#8a6234', '#b08648'), [0, 0, 0.06], 0.006);
  hb.cyl(H, [0, -0.004, 0], 0.013, 0.013, 0.1, wood('#8a6234', '#b08648'), undefined, 7);
  hb.ball(H, [0, -0.062, 0], 0.02, PALE, undefined, 8);
  hb.ring(H, [0, 0.03, 0], 0.016, 0.006, matte('#d9c9a0'));
  hb.box(H, [0.015, 0.17, 0], [0.01, 0.014, 0.016], wood('#8a6234'), [0, 0, 0.6], 0.003);                                   // a well-earned notch
  hb.cap(H, [0.03, 0.06, 0.006], [0.062, 0.012, 0.014], 0.009, 0.006, RED, 5); hb.cap(H, [0.03, 0.06, 0.006], [0.04, -0.008, 0.02], 0.009, 0.006, RED, 5); hb.ball(H, [0.03, 0.062, 0.006], 0.012, RED, undefined, 7); // lucky ribbon
  hb.s.pop();
  mergeHeld(b, hb, CHILD_SWORD.toBind);
  // the kite's gone, but he still has the string
  const sb = new MiniBuilder(J, 19), g = CHILD_SPOOL.fist, HL = B.handR, STR = matte('#efe6cf', { rough: 0.8 });
  sb.cap(HL, [g[0], g[1] - 0.03, g[2] + 0.004], [g[0] + 0.004, g[1] - 0.105, g[2] + 0.008], 0.0035, 0.0035, STR, 5);
  sb.cyl(HL, [g[0] + 0.004, g[1] - 0.135, g[2] + 0.008], 0.024, 0.024, 0.05, STR, [0, 0, Math.PI / 2], 10);
  for (const sx of [1, -1]) sb.cyl(HL, [g[0] + 0.004 + sx * 0.029, g[1] - 0.135, g[2] + 0.008], 0.034, 0.034, 0.009, wood('#8a6234', '#b08648'), [0, 0, Math.PI / 2], 12);
  sb.cyl(HL, [g[0] + 0.004, g[1] - 0.135, g[2] + 0.008], 0.008, 0.008, 0.09, wood('#6a4426'), [0, 0, Math.PI / 2], 6);
  sb.add(G.tube([[g[0], g[1] + 0.03, g[2] + 0.03], [g[0] + 0.012, g[1] + 0.05, g[2] + 0.07], [g[0] + 0.03, g[1] + 0.02, g[2] + 0.1], [g[0] + 0.036, g[1] - 0.03, g[2] + 0.11]], 0.0032, 4, 5), { ...STR, bone: HL });
  mergeHeld(b, sb, CHILD_SPOOL.toBind);
}

export const NPC_MINIS: MiniSpec[] = [
  {
    id: 'elder', scale: 0.86, base: 'npc', scenic: 'cobble', style: ELDER_STYLE, joints: ELDER_J, build: elder,
    light: { bone: B.handR, offset: heldOffset(ELDER_J, B.handR, ELDER_STAFF.toBind, ELDER_LANTERN), color: '#ffc477', intensity: 0.16, distance: 1.3 },
  },
  { id: 'innkeeper', scale: 0.95, base: 'npc', scenic: 'cobble', style: INN_STYLE, joints: INN_J, build: innkeeper },
  { id: 'merchant', scale: 0.9, base: 'npc', scenic: 'grass', style: HERB_STYLE, joints: HERB_J, build: merchant },
  { id: 'smith', scale: 0.98, base: 'npc', scenic: 'cobble', style: SMITH_STYLE, joints: SMITH_J, build: smith },
  { id: 'child', scale: 0.62, base: 'npc', scenic: 'grass', style: CHILD_STYLE, joints: CHILD_J, build: child },
];
