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
const flat = (color: string, x: Partial<O> = {}): O => ({ color, rough: 0.6, zen: 0.1, vary: 0, ...x });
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
function drape(pts: V3[], width: number, th = 0.012, nv = 12): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), false, 'centripetal', 0.5);
  const P = new THREE.Vector3(), T = new THREE.Vector3();
  return sheet(3, nv, th, (u, v, out, n) => {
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
  b.geo(B.head, G.tube(pts, (o.th ?? 0.0052) * r, 5, 3), [0, 0, 0], flat(o.color, { rough: 0.5 }));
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
    b.box(B.head, [c[0] + sx * 0.062, c[1] - 0.052, c[2] + 0.1], [0.006, 0.03, 0.006], flat('#6a4330'), [0.1, sx * 0.4, sx * 0.35], 0.002);   // smile lines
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

export const NPC_MINIS: MiniSpec[] = [
  {
    id: 'elder', scale: 0.86, base: 'npc', scenic: 'cobble', style: ELDER_STYLE, joints: ELDER_J, build: elder,
    light: { bone: B.handR, offset: heldOffset(ELDER_J, B.handR, ELDER_STAFF.toBind, ELDER_LANTERN), color: '#ffc477', intensity: 0.16, distance: 1.3 },
  },
];
