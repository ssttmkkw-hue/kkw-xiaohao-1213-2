import * as THREE from 'three';
import { G, jitter, taper, type PartOpts, type V3 } from '../kit/geo';
import { B } from './rig';
import type { MiniSpec } from './mini';
import type { MiniBuilder, Side } from './parts';

/**
 * The foes of the Lantern Realms: Goblin Raider, Grikk the Sigil-Snatcher, the Skeleton Guardian, the Thornling
 * (and its gentle twin, the shy forest spirit) and the Stonebound Sentinel. All original, all sculpted in code.
 */
type O = Omit<PartOpts, 'pos' | 'rot' | 'scale' | 'matrix'>;
const PI = Math.PI, sin = Math.sin, cos = Math.cos;
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const _Z = new THREE.Vector3(0, 0, 1), _Y = new THREE.Vector3(0, 1, 0);

// ───────────────────────── shared sculpting helpers ─────────────────────────
/** place `geo` with its local +Z (or +Y when `up`) along `dir`, at centre + dir·dist — for patches, studs, thorns, teeth */
function stick(b: MiniBuilder, bone: number, geo: THREE.BufferGeometry, c: V3, dir: V3, dist: number, o: O, scale: number | V3 = 1, up = false, spin = 0): void {
  const d = new THREE.Vector3(...dir).normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(up ? _Y : _Z, d);
  if (spin) q.multiply(new THREE.Quaternion().setFromAxisAngle(up ? _Y : _Z, spin));
  const sc = typeof scale === 'number' ? new THREE.Vector3(scale, scale, scale) : new THREE.Vector3(...scale);
  const m = new THREE.Matrix4().compose(new THREE.Vector3(c[0] + d.x * dist, c[1] + d.y * dist, c[2] + d.z * dist), q, sc);
  b.add(geo, { ...o, bone: o.skin ? undefined : bone, matrix: m });
}
/** direction from yaw (around +Y, 0 = +Z, + = towards +X) and pitch (up) */
const dirYP = (yaw: number, pitch: number): V3 => [sin(yaw) * cos(pitch), sin(pitch), cos(yaw) * cos(pitch)];
/** smooth tube through points, bound to one bone */
function tube(b: MiniBuilder, bone: number, pts: V3[], r: number | ((t: number) => number), o: O, radial = 6, perSeg = 4): void {
  b.add(G.tube(pts, r, radial, perSeg), { ...o, bone: o.skin ? undefined : bone });
}
/**
 * frame for things held in the right fist: outline x → +Z (along the weapon), outline y → −Y (towards the cutting
 * edge), extrusion depth → X. A forearm flexed upright then carries the edge facing forward.
 */
function heldM(h: V3, dz = 0, dy = 0): THREE.Matrix4 {
  return new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, -1, 0), new THREE.Vector3(1, 0, 0)).setPosition(h[0], h[1] + dy, h[2] + dz);
}
/** thrifty rounded box: the kit's default (seg 2) costs 900 verts — far too many for teeth, studs and straps */
function rb(w: number, h: number, d: number, r = 0.012, seg = 1): THREE.BufferGeometry {
  return Math.max(w, h, d) < 0.024 ? G.box(w, h, d) : G.rbox(w, h, d, r, seg);
}
function bx(b: MiniBuilder, bone: number, c: V3, size: V3, o: O & { skin?: PartOpts['skin'] }, rot?: V3, radius = 0.012): void {
  b.s.add(rb(size[0], size[1], size[2], radius), { ...o, bone: o.skin ? undefined : bone, pos: c, rot });
}
/** a hewn block: bevelled box with wandering faces (use with flat: true) */
function block(w: number, h: number, d: number, seed: number, chip = 0.012, bevel = 0.018): THREE.BufferGeometry {
  return jitter(G.rbox(w, h, d, bevel, 1), chip, seed, 9);
}
/** flat leaf, tip along +Y, face towards +Z */
function leafGeo(len: number, w: number, thick = 0.008): THREE.BufferGeometry {
  const pts: [number, number][] = [[0, 0], [w * 0.36, len * 0.18], [w * 0.5, len * 0.42], [w * 0.3, len * 0.78], [0, len], [-w * 0.3, len * 0.78], [-w * 0.5, len * 0.42], [-w * 0.36, len * 0.18]];
  return G.extrude(pts, thick, thick * 0.35);
}

/** a lumpy tuft of fur with a few locks hanging off it */
function fur(b: MiniBuilder, bone: number, c: V3, r: V3, seed: number, o: O, locks = 3): void {
  b.geo(bone, jitter(G.sphere(1, 10, 8), 0.2, seed, 2.3), c, o, [0, seed * 1.7, 0], r);
  for (let i = 0; i < locks; i++) {
    const a = seed * 2.1 + i * (PI * 2 / locks), d: V3 = [cos(a) * 0.8, -0.55, sin(a) * 0.8];
    stick(b, bone, G.cone(1, 1, 5), [c[0] + d[0] * r[0] * 0.6, c[1] + d[1] * r[1] * 0.6, c[2] + d[2] * r[2] * 0.6], d, r[1] * 0.5, o, [r[0] * 0.3, r[1] * 0.9, r[0] * 0.3], true);
  }
}

// ───────────────────────── goblin kin ─────────────────────────
const GSKIN: O = { color: '#75875a', top: '#9aa87a', rough: 0.62, zen: 0.3, vary: 0.03 };
const GSKIN_DK: O = { color: '#5d6e44', top: '#7a8a58', rough: 0.66, zen: 0.3, vary: 0.03 };
const GEAR_IN: O = { color: '#a87f62', top: '#c79a7a', rough: 0.6, zen: 0.2, vary: 0.02 };
const RAG: O = { color: '#5c1d20', top: '#822c28', rough: 0.78, zen: 0.5, vary: 0.06 };
const RAG_DK: O = { color: '#45171a', top: '#622222', rough: 0.8, zen: 0.5, vary: 0.06 };
const RUST: O = { color: '#8a5326', top: '#b77a3a', rough: 0.78, zen: 0.45, vary: 0.06 };
const HIDE: O = { color: '#553823', top: '#7a5434', rough: 0.72, zen: 0.4, vary: 0.05 };
const HIDE_DK: O = { color: '#3a2618', top: '#573a25', rough: 0.75, zen: 0.4, vary: 0.05 };
const BURLAP: O = { color: '#8f7a50', top: '#b8a473', rough: 0.85, zen: 0.45, vary: 0.07, ao: 0.25 };
const ROPE: O = { color: '#a8935e', top: '#cdb985', rough: 0.85, zen: 0.4, vary: 0.05 };
const BANDAGE: O = { color: '#b3a688', top: '#d8ceb2', rough: 0.82, zen: 0.4, vary: 0.06 };
const SCRAP: O = { color: '#5c6068', top: '#9da2aa', metal: 0.68, rough: 0.5, zen: 0.45, vary: 0.05 };
const SCRAP_DK: O = { color: '#3a3d44', top: '#62666e', metal: 0.65, rough: 0.55, zen: 0.4, vary: 0.05 };
const RUSTY: O = { color: '#7a4526', top: '#a0623a', metal: 0.35, rough: 0.7, zen: 0.3, vary: 0.08 };
const BRASS: O = { color: '#a37a30', top: '#e0bd68', metal: 0.78, rough: 0.44, zen: 0.45, vary: 0.02 };
const TOOTH: O = { color: '#d9cfae', top: '#f2ecd6', rough: 0.45, zen: 0.25, vary: 0.02 };
const DRAB: O = { color: '#5f4c36', top: '#8a7452', rough: 0.8, zen: 0.5, vary: 0.06 };
const WOODY: O = { color: '#5c4026', top: '#80603a', rough: 0.75, zen: 0.35, vary: 0.05 };

/** bat ear outline: root at the origin, sweeping out along +x to a high tip, one bite missing from the lower edge */
function earOutline(len: number, h: number, bite: boolean): [number, number][] {
  const p: [number, number][] = [[0, -0.36 * h], [0.24 * len, -0.56 * h]];
  if (bite) p.push([0.4 * len, -0.36 * h], [0.44 * len, -0.1 * h], [0.54 * len, -0.26 * h]); else p.push([0.46 * len, -0.34 * h]);
  p.push([0.76 * len, 0.2 * h], [len, h], [0.66 * len, 0.8 * h], [0.32 * len, 0.7 * h], [0, 0.44 * h]);
  return p;
}

interface GobHead { r: number; chief?: boolean; earLen: number; earUp: number }
/** A goblin head built from scratch: wide skull, lantern eyes, hooked nose, a grin with too many teeth. */
function gobHead(b: MiniBuilder, o: GobHead): { c: V3; P: (x: number, y: number, z: number) => V3 } {
  const r = o.r, c = b.headC, H = B.head, J = b.J;
  const P = (x: number, y: number, z: number): V3 => [c[0] + x * r, c[1] + y * r, c[2] + z * r];
  const jw = o.chief ? 1.1 : 1;
  b.cap(H, [c[0], J.head[1] - 0.03, c[2] - 0.016], [c[0], J.head[1] + 0.05, c[2] - 0.012], 0.052 * r, 0.05 * r, GSKIN_DK, 8);
  b.ball(H, P(0, 0.012, 0), [0.142 * r, 0.124 * r, 0.132 * r], GSKIN, undefined, 20);
  b.ball(H, P(0, -0.062, 0.028), [0.124 * r * jw, 0.084 * r, 0.11 * r], GSKIN, undefined, 18);
  for (const sx of [1, -1]) {
    b.ball(H, P(sx * 0.078, -0.048, 0.066), [0.05 * r, 0.044 * r, 0.046 * r], GSKIN, undefined, 10);                      // cheek
    // eyes: a dark rim, a lantern-yellow ball, an amber ring, a beady pupil and a catch-light
    b.ball(H, P(sx * 0.062, 0.0, 0.1), [0.047 * r, 0.049 * r, 0.02 * r], { color: '#3c4426', rough: 0.7, zen: 0.1, vary: 0 }, [0, sx * 0.4, 0], 12);
    b.ball(H, P(sx * 0.062, 0.0, 0.108), [0.04 * r, 0.042 * r, 0.02 * r], { color: '#f1c93a', top: '#ffe27a', rough: 0.3, zen: 0.1, vary: 0, glow: 0.12 }, [0, sx * 0.4, 0], 12);
    b.ball(H, P(sx * 0.064, -0.003, 0.12), [0.022 * r, 0.025 * r, 0.011 * r], { color: '#d97f18', rough: 0.3, zen: 0.05, vary: 0, glow: 0.05 }, [0, sx * 0.4, 0], 10);
    b.ball(H, P(sx * 0.066, -0.004, 0.126), [0.011 * r, 0.016 * r, 0.007 * r], { color: '#120c08', rough: 0.2, zen: 0, vary: 0 }, [0, sx * 0.4, 0], 8);
    b.ball(H, P(sx * 0.066 - 0.011, 0.008, 0.129), 0.0062 * r, { color: '#ffffff', rough: 0.2, zen: 0, vary: 0, glow: 0.25 }, undefined, 6);
    // heavy brow, scowling inwards
    b.cap(H, P(sx * 0.014, 0.036, 0.122), P(sx * 0.108, 0.066 + (o.chief ? 0.006 : 0), 0.082), 0.02 * r, 0.015 * r, GSKIN_DK, 8);
    b.ball(H, P(sx * 0.024, -0.04, 0.136), 0.019 * r, GSKIN, undefined, 8);                                              // nostril wing
    // ears: big, bat-like, the tips trailing on the aux bone
    const bite = sx < 0 || !!o.chief;
    const earSkin = (p: THREE.Vector3): [number, number, number, number] => { const t = clamp01((Math.abs(p.x - c[0]) - 0.15 * r) / (o.earLen * 0.8)) * 0.55; return [H, 1 - t, B.aux, t]; };
    const eo: V3 = P(sx * 0.116, 0.004, -0.006), rot: V3 = [0.1, sx * 0.5, sx * 0.1], sc: V3 = [sx, 1, 1], L = o.earLen, U = o.earUp;
    b.add(G.extrude(earOutline(L, U, bite), 0.03, 0.012), { ...GSKIN, pos: eo, rot, scale: sc, skin: earSkin });
    b.add(G.tube([[0, 0.4 * U, 0], [0.32 * L, 0.68 * U, 0.004], [0.66 * L, 0.78 * U, 0.004], [0.98 * L, 0.98 * U, 0]], (t) => 0.02 - 0.014 * t, 6, 3), { ...GSKIN_DK, pos: eo, rot, scale: sc, skin: earSkin });
    b.add(G.extrude(earOutline(L * 0.72, U * 0.62, false), 0.012, 0.004), { ...GEAR_IN, pos: [eo[0] + sx * 0.03 * r, eo[1] + 0.002, eo[2] + 0.012], rot, scale: sc, skin: earSkin });
  }
  // nose: long, drooping, with a ruddy tip
  b.cap(H, P(0, 0.004, 0.112), P(0, -0.046, 0.222), 0.027 * r, 0.018 * r, GSKIN, 8);
  b.ball(H, P(0, -0.052, 0.228), 0.022 * r, { ...GSKIN, color: '#8f8a55', top: '#b98f6a' }, undefined, 8);
  b.ball(H, P(0.014, -0.022, 0.19), 0.008 * r, GSKIN_DK, undefined, 6);                                                  // wart
  // the grin follows the curve of the jaw
  const ym = (f: number) => -0.086 + 0.05 * f * f + (o.chief ? 0.004 : 0.01) * f, span = 1.02;
  const mp = (f: number, out: number, dy = 0): V3 => { const a = f * span; return P(sin(a) * (0.118 * jw + out), ym(f) + dy, 0.03 + cos(a) * (0.104 + out)); };
  const mouth: V3[] = []; for (let i = 0; i <= 8; i++) mouth.push(mp(i / 4 - 1, 0));
  tube(b, H, mouth, (t) => (0.005 + 0.012 * Math.pow(sin(t * PI), 0.6)) * r, { color: '#3a1216', rough: 0.55, zen: 0.05, vary: 0 }, 6, 3);
  const teeth = o.chief ? [-0.42, -0.2, 0.0, 0.22, 0.44] : [-0.74, -0.52, -0.3, -0.1, 0.12, 0.33, 0.55, 0.76];
  teeth.forEach((f, i) => { const s = (i % 2 ? 0.8 : 1.1) * r; b.geo(H, G.cone(0.0085 * s, 0.024 * s, 5), mp(f, 0.01, 0.004), TOOTH, [PI + 0.15, 0, (i % 3 - 1) * 0.16]); });
  if (o.chief) {
    // tusks jutting from an underbite
    for (const sx of [1, -1]) tube(b, H, [mp(sx * 0.6, 0.0, -0.02), mp(sx * 0.66, 0.02, 0.008), mp(sx * 0.67, 0.03, 0.04)], (t) => (0.018 - 0.015 * t) * r, TOOTH, 6, 4);
    b.ball(H, P(0, -0.108, 0.1), [0.07 * r, 0.03 * r, 0.04 * r], GSKIN, undefined, 10);                                   // jutting lip
  } else {
    for (const f of [-0.42, 0.46]) b.geo(H, G.cone(0.009 * r, 0.028 * r, 5), mp(f, 0.008, -0.012), TOOTH, [0.12, 0, f * 0.2]);
  }
  b.ball(H, P(0, -0.128, 0.07), [0.04 * r * jw, 0.03 * r, 0.036 * r], GSKIN, undefined, 8);                               // chin
  return { c, P };
}

/** bandaged goblin foot: authored tipped toes-up so it sits flat in the crouched stance */
function gobFoot(b: MiniBuilder, sx: Side, ankle: V3, k: number, tilt: number, boot: O | null): void {
  const bs = sx > 0 ? B.shinL : B.shinR;
  b.s.push(ankle, [-tilt, sx * 0.1, 0]);
  b.ball(bs, [0, -0.012 * k, -0.022 * k], 0.04 * k, boot ?? BANDAGE, undefined, 10);                                       // heel
  b.ball(bs, [0, -0.02 * k, 0.05 * k], [0.052 * k, 0.034 * k, 0.078 * k], boot ?? BANDAGE, undefined, 12);                 // instep
  if (!boot) for (let i = 0; i < 3; i++) b.cap(bs, [-0.03 * k, -0.028 * k + i * 0.012 * k, 0.012 * k + i * 0.03 * k], [0.034 * k, -0.012 * k + i * 0.012 * k, 0.02 * k + i * 0.03 * k], 0.02 * k, 0.02 * k, { ...BANDAGE, color: i % 2 ? '#a3977a' : '#c2b698' }, 6);
  for (let i = -1; i <= 1; i++) {
    b.ball(bs, [i * 0.03 * k, -0.03 * k, (0.118 - Math.abs(i) * 0.012) * k], [0.021 * k, 0.02 * k, 0.027 * k], GSKIN, undefined, 8);  // toes
    b.geo(bs, G.cone(0.008 * k, 0.026 * k, 5), [i * 0.03 * k, -0.03 * k, (0.146 - Math.abs(i) * 0.012) * k], { color: '#2d2a22', rough: 0.5, zen: 0.2 }, [PI / 2 + 0.2, 0, 0]);
  }
  b.s.pop();
}

// ───────────────────────── Goblin Raider ─────────────────────────
function goblin(b: MiniBuilder): void {
  const J = b.J;
  // legs: short, bowed, wrapped
  for (const sx of [1, -1] as Side[]) {
    const L = sx > 0 ? J.legL : J.legR, S = sx > 0 ? J.shinL : J.shinR, bl = sx > 0 ? B.legL : B.legR, bs = sx > 0 ? B.shinL : B.shinR;
    const ank: V3 = [S[0] - sx * 0.012, 0.062, S[2] - 0.008];
    b.cap(bl, L, [S[0], S[1] + 0.012, S[2]], 0.058, 0.05, HIDE_DK);
    for (let i = 0; i < 5; i++) { const a = i * 1.26 + sx; bx(b, bl, [S[0] + cos(a) * 0.04, S[1] + 0.022 - (i % 2) * 0.014, S[2] + sin(a) * 0.04], [0.04, 0.04, 0.014], HIDE_DK, [0, -a + PI / 2, 0], 0.005); } // torn trouser hem
    b.ball(bs, S, 0.043, GSKIN_DK, undefined, 10);
    b.cap(bs, S, ank, 0.038, 0.03, GSKIN);
    for (let i = 0; i < 3; i++) b.ring(bs, [S[0] - sx * (0.004 + i * 0.003), 0.128 - i * 0.022, S[2] - 0.003 - i * 0.002], 0.034 - i * 0.002, 0.0095, { ...BANDAGE, color: i === 1 ? '#a3977a' : '#bdb193' }, [PI / 2 + (i - 1) * 0.16, 0, sx * 0.12]);
    gobFoot(b, sx, ank, 1, 0.3, null);
    if (sx > 0) bx(b, bl, [L[0] + 0.02, 0.24, 0.05], [0.05, 0.045, 0.012], RUST, [0.1, 0.5, 0.2], 0.004);                    // knee patch
  }
  // hips + ragged tunic skirt
  b.ball(B.hips, [0, 0.305, 0], [0.108, 0.07, 0.09], HIDE_DK);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * PI * 2 + 0.3, len = 0.085 + ((i * 7) % 4) * 0.016, x = sin(a) * 0.105, z = cos(a) * 0.088;
    bx(b, B.hips, [x, 0.335 - len / 2, z], [0.064, len, 0.014], i % 3 === 1 ? RAG_DK : RAG, [0.2 * cos(a), a, -0.2 * sin(a) + (i % 2 ? 0.08 : -0.06)], 0.006);
  }
  // torso: a rag-red tunic over a wiry frame
  b.cap(B.spine, [0, 0.335, 0.004], [0, 0.4, 0.008], 0.1, 0.104, DRAB, 14);
  b.ball(B.chest, [0, 0.488, 0.004], [0.124, 0.098, 0.1], DRAB, undefined, 18);
  b.ball(B.chest, [0, 0.545, -0.004], [0.1, 0.05, 0.082], RAG_DK, undefined, 14);                                        // collar
  stick(b, B.chest, rb(0.05, 0.046, 0.01, 0.004), [0, 0.488, 0.004], dirYP(0.5, -0.12), 0.106, { ...RUST, vary: 0.02 }, 1, false, 0.2);
  stick(b, B.chest, rb(0.036, 0.04, 0.01, 0.004), [0, 0.488, 0.004], dirYP(-0.75, 0.2), 0.108, { color: '#6c6a3a', top: '#8a8a50', rough: 0.8 }, 1, false, -0.3);
  for (let i = 0; i < 3; i++) bx(b, B.chest, [0.006 * (i % 2 ? 1 : -1), 0.535 - i * 0.026, 0.094 + i * 0.006 - (i === 0 ? 0.012 : 0)], [0.03, 0.006, 0.008], ROPE, [0, 0, i % 2 ? 0.5 : -0.5], 0.002); // lacing
  // bandolier: right shoulder to left hip
  b.ring(B.chest, [0, 0.47, 0.0], 0.118, 0.012, HIDE, [PI / 2 - 0.08, 0, 0.72], [0.96, 0.86, 1.34]);
  bx(b, B.chest, [-0.04, 0.513, 0.092], [0.03, 0.034, 0.012], BRASS, [0, -0.35, 0.72], 0.004);
  // rope belt with a knot, a pouch and a ring of somebody else's keys
  b.ring(B.spine, [0, 0.372, 0.004], 0.104, 0.011, ROPE, [PI / 2 + 0.06, 0, 0]);
  b.ring(B.spine, [0, 0.356, 0.004], 0.105, 0.01, { ...ROPE, color: '#96824f' }, [PI / 2 - 0.05, 0, 0.04]);
  b.ball(B.spine, [0.05, 0.366, 0.098], [0.022, 0.02, 0.016], ROPE, undefined, 8);
  b.cap(B.hips, [0.052, 0.358, 0.1], [0.062, 0.29, 0.112], 0.008, 0.01, ROPE, 6);
  b.cap(B.hips, [0.046, 0.358, 0.1], [0.034, 0.305, 0.114], 0.008, 0.01, ROPE, 6);
  b.ball(B.hips, [-0.1, 0.318, 0.05], [0.04, 0.046, 0.034], HIDE, undefined, 10);                                         // pouch
  b.ball(B.hips, [-0.106, 0.342, 0.058], [0.034, 0.018, 0.03], HIDE_DK, undefined, 8);
  b.ball(B.hips, [-0.118, 0.336, 0.082], 0.008, BRASS, undefined, 6);
  b.ring(B.hips, [0.112, 0.33, 0.03], 0.022, 0.0045, BRASS, [0, PI / 2 - 0.3, 0]);
  bx(b, B.hips, [0.118, 0.29, 0.04], [0.008, 0.05, 0.012], BRASS, [0, 0, 0.12], 0.003);
  bx(b, B.hips, [0.12, 0.296, 0.022], [0.008, 0.044, 0.012], BRASS, [0.3, 0, -0.1], 0.003);
  bx(b, B.hips, [0.122, 0.27, 0.046], [0.008, 0.012, 0.022], BRASS, [0, 0, 0.12], 0.002);
  // arms: long, wiry, big-knuckled
  for (const sx of [1, -1] as Side[]) {
    const A = sx > 0 ? J.armL : J.armR, F = sx > 0 ? J.foreL : J.foreR, Hn = sx > 0 ? J.handL : J.handR, ba = sx > 0 ? B.armL : B.armR, bf = sx > 0 ? B.foreL : B.foreR, bh = sx > 0 ? B.handL : B.handR;
    b.arm(sx, { upper: GSKIN, lower: GSKIN, hand: GSKIN, ra: 0.041, rb: 0.034, rc: 0.031, fist: 1.16 });
    b.ball(ba, [A[0], A[1] - 0.012, 0], [0.052, 0.046, 0.054], RAG_DK, undefined, 10);                                    // torn sleeve
    b.ball(bf, [F[0] + sx * 0.008, F[1], -0.012], 0.03, GSKIN_DK, undefined, 8);                                          // elbow
    for (let i = 0; i < 3; i++) b.ball(bh, [Hn[0] + (i - 1) * 0.022, Hn[1] - 0.05, Hn[2] + 0.046], 0.0145, GSKIN, undefined, 6); // knuckles
    if (sx > 0) {
      for (let i = 0; i < 3; i++) b.ring(bf, [F[0] + 0.004 + i * 0.002, F[1] - 0.045 - i * 0.026, 0], 0.035 - i * 0.0015, 0.009, { ...BANDAGE, color: i === 1 ? '#a3977a' : '#bdb193' }, [PI / 2 + (i - 1) * 0.2, 0, 0.08]);
    } else {
      b.cap(bf, [F[0] - 0.002, F[1] - 0.04, 0], [Hn[0], Hn[1] + 0.035, 0], 0.041, 0.037, HIDE);                           // leather bracer
      for (let i = 0; i < 2; i++) b.ring(bf, [F[0] - 0.003 - i * 0.004, F[1] - 0.05 - i * 0.05, 0], 0.042 - i * 0.003, 0.006, SCRAP_DK);
      bx(b, bf, [F[0] - 0.046, F[1] - 0.075, 0], [0.012, 0.07, 0.04], SCRAP, [0, 0, -0.04], 0.004);
    }
  }
  // left shoulder: a pot lid for a pauldron, knob and all — tied on with cord
  const lid = G.lathe([[0.096, -0.006], [0.094, 0.004], [0.074, 0.02], [0.044, 0.031], [0.0, 0.035]], 14);
  b.geo(B.chest, lid, [0.172, 0.566, 0.0], SCRAP, [0.06, 0, -0.72]);
  b.geo(B.chest, G.torus(0.094, 0.008, 5, 16), [0.168, 0.561, 0.0], SCRAP_DK, [PI / 2 + 0.06, -0.72, 0]);
  b.cyl(B.chest, [0.198, 0.6, 0.002], 0.01, 0.012, 0.022, SCRAP_DK, [0.06, 0, -0.72], 8);
  b.ball(B.chest, [0.207, 0.61, 0.002], [0.02, 0.012, 0.02], BRASS, [0, 0, -0.72], 8);
  b.ball(B.chest, [0.215, 0.555, 0.05], [0.03, 0.02, 0.012], RUSTY, [0.2, 0.6, -0.5], 6);                                 // rust bloom
  tube(b, B.chest, [[0.12, 0.6, 0.05], [0.09, 0.56, 0.085], [0.07, 0.5, 0.098]], 0.0065, ROPE, 5, 3);
  // right shoulder: a stitched hide spaulder
  b.ball(B.chest, [-0.166, 0.556, 0], [0.066, 0.04, 0.07], HIDE, [0, 0, 0.6], 10);
  b.ball(B.chest, [-0.182, 0.535, 0], [0.056, 0.034, 0.064], HIDE_DK, [0, 0, 0.85], 10);
  for (let i = -1; i <= 1; i++) bx(b, B.chest, [-0.17 - Math.abs(i) * 0.012, 0.582 - Math.abs(i) * 0.012, i * 0.04], [0.02, 0.006, 0.006], ROPE, [0, 0.4, 0.6], 0.002);
  // head
  const { c, P } = gobHead(b, { r: 1.16, earLen: 0.25, earUp: 0.1 });
  b.ring(B.head, [c[0] + 0.285, c[1] - 0.026, c[2] - 0.085], 0.017, 0.0045, BRASS, [0.2, 0.5, 0]);                         // a stolen ear-ring
  // patched rag hood: cap, rolled rim, drooping tail on the aux bone
  const hc: V3 = P(0, 0.016, -0.014), tiltH = -0.52, hr = 0.152 * 1.16;
  b.geo(B.head, new THREE.SphereGeometry(hr, 20, 12, 0, PI * 2, 0, 1.7), hc, { ...RAG, color: '#4e1a1c', top: '#702824' }, [tiltH, 0, 0]);
  b.geo(B.head, G.torus(hr * sin(1.7) + 0.002, 0.013, 6, 26), [hc[0], hc[1] + hr * cos(1.7) * cos(tiltH), hc[2] + hr * cos(1.7) * sin(tiltH)], RAG_DK, [PI / 2 + tiltH, 0, 0]);
  stick(b, B.head, rb(0.07, 0.06, 0.012, 0.005), hc, dirYP(0.75, 0.62), hr, { ...RUST, vary: 0.02 }, 1, false, 0.3);
  stick(b, B.head, rb(0.05, 0.05, 0.012, 0.005), hc, dirYP(-0.4, 0.8), hr, { color: '#6c6a3a', top: '#8c8c52', rough: 0.8 }, 1, false, -0.2);
  stick(b, B.head, rb(0.06, 0.044, 0.012, 0.005), hc, dirYP(PI + 0.5, 0.3), hr, HIDE, 1, false, 0.5);
  for (const [yw, pt] of [[0.5, 0.48], [0.98, 0.5], [-0.62, 0.68]] as [number, number][]) stick(b, B.head, rb(0.004, 0.02, 0.006, 0.001), hc, dirYP(yw, pt), hr + 0.006, { color: '#d8ccb0', rough: 0.8 }, 1, false, yw * 2); // stitches
  const tailSkin = (p: THREE.Vector3): [number, number, number, number] => { const t = clamp01((-p.z - 0.1) / 0.2) * 0.85; return [B.head, 1 - t, B.aux, t]; };
  b.add(G.tube([P(0, 0.11, -0.075), P(0, 0.135, -0.15), P(0.01, 0.105, -0.225), P(0.02, 0.03, -0.265), P(0.024, -0.04, -0.268)], (t) => 0.05 * (1 - t) * (1 - t) + 0.012, 8, 4), { ...RAG, skin: tailSkin });
  b.add(G.sphere(0.02, 8, 6), { ...ROPE, pos: P(0.024, -0.058, -0.268), skin: tailSkin });
  for (let i = 0; i < 4; i++) { const a = (i - 1.5) * 0.42; bx(b, B.head, P(sin(a) * 0.125, -0.105 - (i % 2) * 0.012, -0.095 - cos(a) * 0.03), [0.06, 0.075, 0.012], i % 2 ? RAG_DK : RAG, [-0.25, a, 0], 0.005); } // neck flap
  // loot sack slung on the back, jiggling on the cape bone
  const sackSkin = (p: THREE.Vector3): [number, number, number, number] => { const t = clamp01((0.6 - p.y) / 0.3) * 0.6; return [B.chest, 1 - t, B.cape1, t]; };
  b.add(G.sphere(1, 14, 10), { ...BURLAP, pos: [0.062, 0.44, -0.158], scale: [0.115, 0.12, 0.1], rot: [0.15, 0, 0.12], skin: sackSkin });
  b.add(G.sphere(1, 10, 8), { ...BURLAP, pos: [0.105, 0.39, -0.2], scale: [0.06, 0.06, 0.05], skin: sackSkin });
  b.add(G.cyl(0.032, 0.062, 0.07, 10), { ...BURLAP, pos: [0.05, 0.56, -0.142], rot: [0.2, 0, 0.1], skin: sackSkin });
  b.add(G.torus(0.036, 0.008, 5, 12), { ...ROPE, pos: [0.048, 0.588, -0.136], rot: [PI / 2 + 0.2, 0, 0.1], skin: sackSkin });
  b.add(G.cyl(0.05, 0.03, 0.03, 10), { ...BURLAP, pos: [0.046, 0.606, -0.132], rot: [0.2, 0, 0.1], skin: sackSkin });
  b.add(rb(0.07, 0.06, 0.012, 0.005), { ...RUST, pos: [0.12, 0.47, -0.235], rot: [0.1, PI - 0.5, 0.2], skin: sackSkin });
  b.add(rb(0.05, 0.05, 0.012, 0.005), { ...HIDE, pos: [-0.02, 0.4, -0.235], rot: [-0.2, PI + 0.5, -0.1], skin: sackSkin });
  b.add(G.cyl(0.026, 0.014, 0.04, 8), { ...BRASS, pos: [0.066, 0.635, -0.126], rot: [0.5, 0, -0.4], skin: sackSkin });       // a goblet poking out
  b.add(G.cyl(0.005, 0.005, 0.07, 5), { color: '#c9d2da', metal: 0.75, rough: 0.42, pos: [0.02, 0.64, -0.14], rot: [0.1, 0, 0.5], skin: sackSkin }); // spoon
  b.add(G.sphere(1, 6, 5), { color: '#c9d2da', metal: 0.75, rough: 0.42, pos: [0.003, 0.678, -0.143], scale: [0.012, 0.016, 0.006], rot: [0.1, 0, 0.5], skin: sackSkin });
  tube(b, B.chest, [[0.05, 0.585, -0.13], [0.085, 0.6, -0.06], [0.1, 0.585, 0.02], [0.09, 0.54, 0.075]], 0.0075, ROPE, 5, 3);   // sling cord
  // two javelins strapped across the back, leaning away so the hunch carries them clear of the head
  for (let i = 0; i < 2; i++) {
    const a: V3 = [0.075 - i * 0.04, 0.3, -0.105 - i * 0.012], e: V3 = [-0.25 - i * 0.045, 0.83 - i * 0.05, -0.27 + i * 0.012];
    const d = new THREE.Vector3(e[0] - a[0], e[1] - a[1], e[2] - a[2]), len = d.length(); d.normalize();
    const at = (t: number): V3 => [a[0] + d.x * len * t, a[1] + d.y * len * t, a[2] + d.z * len * t];
    b.cap(B.chest, a, e, 0.009, 0.008, WOODY, 6);
    stick(b, B.chest, G.cone(0.017, 0.07, 4), at(1), [d.x, d.y, d.z], 0.03, SCRAP, [1, 1, 0.5], true);
    stick(b, B.chest, G.cyl(0.012, 0.012, 0.03, 6), at(0.95), [d.x, d.y, d.z], 0, ROPE, 1, true);
    if (i === 0) b.add(G.tube([at(0.9), [e[0] + 0.03, e[1] - 0.08, e[2] - 0.03], [e[0] + 0.04, e[1] - 0.14, e[2] - 0.035]], (t) => 0.012 * (1 - t * 0.6), 5, 3), { ...RAG, skin: (p) => { const t = clamp01((e[1] - 0.05 - p.y) / 0.1) * 0.7; return [B.chest, 1 - t, B.cape1, t]; } });
  }
  b.cap(B.chest, [-0.095, 0.53, -0.165], [-0.055, 0.45, -0.14], 0.03, 0.032, HIDE, 8);                                    // javelin loop
  // crude notched chopper in the right fist: authored along +z, edge down
  b.s.push([J.handR[0], J.handR[1] - 0.03, J.handR[2] + 0.004], [0, -0.2, 0]);
  const h: V3 = [0, 0, 0];
  b.cyl(B.handR, [h[0], h[1], h[2] + 0.0], 0.013, 0.014, 0.12, WOODY, [PI / 2, 0, 0], 7);
  for (let i = 0; i < 3; i++) b.ring(B.handR, [h[0], h[1], h[2] - 0.045 + i * 0.012], 0.014, 0.006, RAG, [0, 0, 0]);
  b.ball(B.handR, [h[0], h[1], h[2] - 0.066], [0.018, 0.02, 0.014], SCRAP_DK, undefined, 6);
  bx(b, B.handR, [h[0], h[1] + 0.004, h[2] + 0.062], [0.024, 0.07, 0.016], SCRAP_DK, [0.1, 0, 0], 0.005);                  // bent-nail guard
  const blade: [number, number][] = [[0, -0.016], [0.2, -0.026], [0.285, -0.002], [0.262, 0.03], [0.21, 0.044], [0.19, 0.03], [0.172, 0.044], [0.11, 0.04], [0.094, 0.026], [0.078, 0.038], [0.02, 0.03], [0, 0.02]];
  b.add(G.extrude(blade, 0.014, 0.005), { ...SCRAP, bone: B.handR, matrix: heldM(h, 0.066) });
  b.add(G.extrude([[0.01, 0.022], [0.07, 0.03], [0.1, 0.03], [0.165, 0.036], [0.2, 0.036], [0.255, 0.024], [0.262, 0.03], [0.21, 0.044], [0.19, 0.03], [0.172, 0.044], [0.11, 0.04], [0.094, 0.026], [0.078, 0.038], [0.02, 0.03]], 0.0155, 0.003), { color: '#aab0b8', top: '#dfe4ea', metal: 0.8, rough: 0.42, zen: 0.3, vary: 0, bone: B.handR, matrix: heldM(h, 0.066) }); // ground edge
  b.ball(B.handR, [h[0], h[1] + 0.012, h[2] + 0.2], [0.0085, 0.016, 0.03], RUSTY, undefined, 6);
  b.ball(B.handR, [h[0], h[1] + 0.004, h[2] + 0.12], [0.0085, 0.01, 0.02], RUSTY, undefined, 6);
  b.s.pop();
}

// ───────────────────────── Grikk, the Sigil-Snatcher ─────────────────────────
const FUR: O = { color: '#5e4e3e', top: '#96846a', rough: 0.95, zen: 0.55, vary: 0.12, ao: 0.2 };
const FUR_DK: O = { color: '#43362a', top: '#6e5e4a', rough: 0.95, zen: 0.5, vary: 0.12 };
const STOLEN: O = { color: '#7f8a9c', top: '#c5cdd8', metal: 0.7, rough: 0.46, zen: 0.5, vary: 0.03 };
const PAINT_R: O = { color: '#8e2a26', top: '#aa3a2c', rough: 0.6, zen: 0.2, vary: 0.02 };
const PAINT_W: O = { color: '#d9d2bc', top: '#f0ead6', rough: 0.6, zen: 0.2, vary: 0.02 };
/** distance from the centre of an ellipsoid to its surface along a direction */
const ellR = (d: V3, r: V3) => 1 / Math.sqrt((d[0] / r[0]) ** 2 + (d[1] / r[1]) ** 2 + (d[2] / r[2]) ** 2);

function chief(b: MiniBuilder): void {
  const J = b.J;
  for (const sx of [1, -1] as Side[]) {
    const L = sx > 0 ? J.legL : J.legR, S = sx > 0 ? J.shinL : J.shinR, bl = sx > 0 ? B.legL : B.legR, bs = sx > 0 ? B.shinL : B.shinR;
    const ank: V3 = [S[0] - sx * 0.012, 0.074, S[2] - 0.008];
    b.cap(bl, L, [S[0], S[1] + 0.012, S[2]], 0.078, 0.064, HIDE_DK);
    b.ball(bs, S, 0.056, GSKIN_DK, undefined, 10);
    b.cap(bs, S, ank, 0.05, 0.042, GSKIN);
    gobFoot(b, sx, ank, 1.22, 0.3, HIDE);
    for (let i = 0; i < 6; i++) { const a = (i / 6) * PI * 2; fur(b, bs, [ank[0] + cos(a) * 0.038, ank[1] + 0.026, ank[2] + sin(a) * 0.038 - 0.004], [0.03, 0.026, 0.03], i + sx, i % 2 ? FUR : FUR_DK, 2); } // fur cuff
    if (sx < 0) { // a greave hammered from somebody's breastplate
      b.cap(bs, [S[0] - 0.002, S[1] - 0.03, S[2] + 0.02], [ank[0], ank[1] + 0.04, ank[2] + 0.02], 0.046, 0.04, SCRAP, 8);
      for (let i = 0; i < 2; i++) b.ring(bs, [S[0] + 0.003, S[1] - 0.04 - i * 0.05, S[2] + 0.004], 0.051 - i * 0.004, 0.006, HIDE);
    } else for (let i = 0; i < 2; i++) b.ring(bs, [S[0] - 0.004 - i * 0.003, 0.15 - i * 0.026, S[2] - 0.004], 0.047 - i * 0.003, 0.0095, PAINT_R, [PI / 2 + i * 0.14, 0, 0.12]);
  }
  // hips, loincloth, the belt of trophies
  b.ball(B.hips, [0, 0.338, 0], [0.142, 0.086, 0.118], HIDE_DK);
  bx(b, B.hips, [0, 0.262, 0.118], [0.105, 0.17, 0.016], RAG, [0.16, 0, 0.03], 0.007);
  bx(b, B.hips, [0.012, 0.176, 0.134], [0.07, 0.03, 0.016], RAG_DK, [0.16, 0, -0.2], 0.006);
  bx(b, B.hips, [-0.03, 0.18, 0.132], [0.04, 0.04, 0.016], RAG, [0.16, 0, 0.3], 0.006);
  bx(b, B.hips, [0, 0.27, -0.118], [0.12, 0.15, 0.016], RAG_DK, [-0.14, 0, -0.04], 0.007);
  for (let i = 0; i < 8; i++) { const a = (i / 8) * PI * 2 + 0.4; if (Math.abs(sin(a)) < 0.45) continue; fur(b, B.hips, [sin(a) * 0.142, 0.308 - (i % 2) * 0.016, cos(a) * 0.11], [0.042, 0.05, 0.036], i + 11, i % 2 ? FUR : FUR_DK); }
  b.cyl(B.hips, [0, 0.366, 0.006], 0.152, 0.146, 0.05, HIDE, [0.06, 0, 0], 20);
  b.ring(B.hips, [0, 0.39, 0.006], 0.15, 0.006, HIDE_DK, [PI / 2 + 0.06, 0, 0]);
  bx(b, B.hips, [0, 0.364, 0.154], [0.076, 0.07, 0.02], BRASS, [0.06, 0, 0], 0.012);
  bx(b, B.hips, [0, 0.364, 0.162], [0.04, 0.036, 0.016], HIDE_DK, [0.06, 0, 0], 0.006);
  bx(b, B.hips, [0.006, 0.364, 0.168], [0.05, 0.01, 0.01], BRASS, [0.06, 0, 0], 0.003);
  // … a string of teeth, a small beast's skull, a fat stolen purse
  for (let i = 0; i < 4; i++) { const a = 0.52 + i * 0.2; b.geo(B.hips, G.cone(0.011, 0.04, 5), [sin(a) * 0.156, 0.326 - (i % 2) * 0.004, cos(a) * 0.15], TOOTH, [PI, 0, (i - 1.5) * 0.14]); }
  tube(b, B.hips, [[sin(0.42) * 0.156, 0.35, cos(0.42) * 0.153], [sin(0.8) * 0.158, 0.34, cos(0.8) * 0.15], [sin(1.24) * 0.158, 0.35, cos(1.24) * 0.146]], 0.004, ROPE, 4, 3);
  b.ball(B.hips, [0.152, 0.3, -0.02], [0.034, 0.036, 0.04], TOOTH, [0, 0.2, 0], 10);
  b.ball(B.hips, [0.16, 0.286, 0.022], [0.022, 0.02, 0.03], TOOTH, undefined, 8);
  for (const dz of [-0.012, 0.012]) b.ball(B.hips, [0.178, 0.306, -0.012 + dz * 1.6], [0.008, 0.011, 0.01], { color: '#1c1614', rough: 0.6, zen: 0 }, undefined, 6);
  b.cap(B.hips, [0.15, 0.345, -0.02], [0.152, 0.32, -0.02], 0.005, 0.005, ROPE, 4);
  b.ball(B.hips, [-0.15, 0.3, 0.036], [0.046, 0.054, 0.042], { color: '#5a3a66', top: '#7d5590', rough: 0.75, zen: 0.45 }, undefined, 10); // a purse of good cloth
  b.ball(B.hips, [-0.154, 0.346, 0.038], [0.03, 0.014, 0.028], { color: '#4a2f55', rough: 0.75 }, undefined, 8);
  b.ring(B.hips, [-0.153, 0.338, 0.038], 0.026, 0.005, BRASS);
  b.ball(B.hips, [-0.186, 0.305, 0.06], 0.012, BRASS, undefined, 6);
  // pot belly and chest: bare, painted
  const bc: V3 = [0, 0.448, 0.03], br: V3 = [0.168, 0.128, 0.152];
  b.ball(B.spine, bc, br, { ...GSKIN, top: '#a4b086' }, undefined, 22);
  b.ball(B.spine, [0, 0.42, 0.178], [0.012, 0.014, 0.008], GSKIN_DK, undefined, 6);                                        // navel
  for (let i = 0; i < 3; i++) { const d = dirYP(0.62 + i * 0.2, 0.22 - i * 0.05); stick(b, B.spine, rb(0.014, 0.085 - i * 0.012, 0.006, 0.003), bc, d, ellR(d, br) - 0.001, PAINT_R, 1, false, -0.25); } // claw-stripes
  { const d = dirYP(-0.72, -0.05); stick(b, B.spine, G.torus(0.026, 0.006, 4, 12), bc, d, ellR(d, br) - 0.002, PAINT_W, [1, 1, 0.5]); stick(b, B.spine, G.sphere(0.008, 6, 5), bc, d, ellR(d, br), PAINT_W, [1, 1, 0.5]); }
  b.ball(B.chest, [0, 0.558, 0.004], [0.176, 0.105, 0.128], GSKIN, undefined, 20);
  for (const sx of [1, -1]) b.ball(B.chest, [sx * 0.07, 0.552, 0.092], [0.07, 0.05, 0.04], GSKIN, [0.1, sx * 0.3, 0], 10);     // chest slabs
  // harness straps crossing under the amulet
  b.ring(B.chest, [0, 0.53, 0.004], 0.158, 0.013, HIDE, [PI / 2 - 0.05, 0, 0.6], [1.02, 0.86, 1.26]);
  b.ring(B.chest, [0, 0.53, 0.004], 0.158, 0.013, HIDE_DK, [PI / 2 - 0.05, 0, -0.6], [1.02, 0.86, 1.26]);
  // the Sigil: a brass amulet he should not have, glowing faintly
  const am: V3 = [0, 0.535, 0.146];
  for (const sx of [1, -1]) tube(b, B.chest, [[sx * 0.085, 0.655, 0.03], [sx * 0.07, 0.61, 0.1], [sx * 0.03, 0.565, 0.136], [sx * 0.008, am[1] + 0.04, am[2]]], 0.0055, BRASS, 5, 3);
  b.cyl(B.chest, am, 0.054, 0.054, 0.014, BRASS, [PI / 2 - 0.1, 0, 0], 8);
  b.geo(B.chest, G.torus(0.053, 0.008, 5, 8), [am[0], am[1], am[2] + 0.005], BRASS, [-0.1, 0, PI / 8]);
  b.cyl(B.chest, [am[0], am[1], am[2] + 0.006], 0.041, 0.041, 0.008, { color: '#3d2c14', rough: 0.6, metal: 0.4, zen: 0.1 }, [PI / 2 - 0.1, 0, 0], 8);
  const SIG: O = { color: '#ffd27a', rough: 0.35, glow: 0.5, vary: 0 };
  bx(b, B.chest, [am[0], am[1], am[2] + 0.011], [0.03, 0.03, 0.006], SIG, [-0.1, 0, PI / 4], 0.002);
  for (let i = 0; i < 4; i++) { const a = i * PI / 2; bx(b, B.chest, [am[0] + cos(a) * 0.03, am[1] + sin(a) * 0.03, am[2] + 0.011 - sin(a) * 0.003], [0.012, 0.004, 0.005], SIG, [-0.1, 0, a], 0.0015); }
  b.ball(B.chest, [am[0], am[1] + 0.05, am[2] - 0.004], 0.01, BRASS, undefined, 6);
  // arms: thick, painted, greedy hands
  for (const sx of [1, -1] as Side[]) {
    const A = sx > 0 ? J.armL : J.armR, F = sx > 0 ? J.foreL : J.foreR, Hn = sx > 0 ? J.handL : J.handR, ba = sx > 0 ? B.armL : B.armR, bf = sx > 0 ? B.foreL : B.foreR, bh = sx > 0 ? B.handL : B.handR;
    b.arm(sx, { upper: GSKIN, lower: GSKIN, hand: GSKIN, ra: 0.06, rb: 0.051, rc: 0.046, fist: 1.42 });
    b.ball(bf, [F[0] + sx * 0.012, F[1], -0.016], 0.04, GSKIN_DK, undefined, 8);
    for (let i = 0; i < 3; i++) b.ball(bh, [Hn[0] + (i - 1) * 0.028, Hn[1] - 0.058, Hn[2] + 0.058], 0.018, GSKIN, undefined, 6);
    b.ring(ba, [A[0] + sx * 0.008, A[1] - 0.07, 0], 0.057, 0.008, PAINT_R, [PI / 2, 0, sx * 0.12]);
    b.ring(ba, [A[0] + sx * 0.011, A[1] - 0.092, 0], 0.055, 0.006, PAINT_W, [PI / 2, 0, sx * 0.12]);
    if (sx > 0) { // spiked scrap bracer
      b.cap(bf, [F[0] + 0.002, F[1] - 0.04, 0], [Hn[0], Hn[1] + 0.04, 0], 0.058, 0.053, SCRAP_DK);
      for (let i = 0; i < 2; i++) b.ring(bf, [F[0] + 0.004 + i * 0.005, F[1] - 0.05 - i * 0.055, 0], 0.059 - i * 0.003, 0.007, SCRAP);
      for (let i = 0; i < 3; i++) b.geo(bf, G.cone(0.014, 0.045, 5), [F[0] + 0.07 - i * 0.002, F[1] - 0.05 - i * 0.03, (i - 1) * 0.012], SCRAP, [0, 0, -PI / 2]);
    } else { // hide wrap and two ladies' bangles
      b.cap(bf, [F[0] - 0.002, F[1] - 0.05, 0], [Hn[0], Hn[1] + 0.07, 0], 0.056, 0.052, HIDE);
      b.ring(bf, [Hn[0], Hn[1] + 0.05, 0], 0.052, 0.007, BRASS, [PI / 2 + 0.1, 0, 0]);
      b.ring(bf, [Hn[0], Hn[1] + 0.034, 0], 0.051, 0.006, { ...STOLEN, color: '#aab4c2' }, [PI / 2 - 0.12, 0, 0.1]);
    }
  }
  // right shoulder: a spiked iron plate; left: the cloak's fur piles up
  b.ball(B.chest, [-0.214, 0.64, 0], [0.09, 0.056, 0.094], SCRAP, [0, 0, 0.5], 12);
  b.ball(B.chest, [-0.238, 0.606, 0], [0.074, 0.046, 0.084], SCRAP_DK, [0, 0, 0.8], 12);
  for (let i = -1; i <= 1; i++) stick(b, B.chest, G.cone(0.018, 0.07, 5), [-0.214, 0.64, 0], [-0.45 - 0.1 * Math.abs(i), 0.8, i * 0.55], 0.075, SCRAP, 1, true);
  // cloak: ragged, crimson-black, with a mangy fur collar
  b.cape({ color: '#2a1416', lining: '#43201e', yTop: 0.66, yBot: 0.09, wTop: 0.38, wBot: 0.54, zTop: -0.15, zBot: -0.28, folds: 3, ragged: 0.04 });
  for (let i = 0; i < 12; i++) {
    const t = i / 11, a = PI * 0.5 + (t - 0.5) * PI * 1.56, x = cos(a) * 0.205, z = -sin(a) * 0.15 + 0.012, left = x > 0.06;
    fur(b, B.chest, [x, 0.655 + (left ? 0.018 : 0) - Math.abs(t - 0.5) * 0.05, z], [left ? 0.07 : 0.058, left ? 0.056 : 0.046, 0.064], i * 3 + 1, i % 2 ? FUR : FUR_DK, 4);
  }
  for (let i = 0; i < 4; i++) fur(b, B.chest, [0.19 + (i % 2) * 0.04, 0.665 - (i >> 1) * 0.05, -0.05 + (i % 2) * 0.07 + (i >> 1) * 0.02], [0.06, 0.05, 0.06], i + 40, i % 2 ? FUR_DK : FUR, 3);
  // head, war-paint, nose ring
  const { c, P } = gobHead(b, { r: 1.1, chief: true, earLen: 0.2, earUp: 0.08 });
  for (const sx of [1, -1]) {
    b.cap(B.head, P(sx * 0.05, -0.04, 0.115), P(sx * 0.118, -0.036, 0.06), 0.008, 0.006, PAINT_R, 5);
    b.cap(B.head, P(sx * 0.06, -0.062, 0.112), P(sx * 0.116, -0.062, 0.062), 0.007, 0.005, PAINT_W, 5);
  }
  b.ring(B.head, P(0, -0.07, 0.226), 0.018, 0.0045, BRASS, [0, 0, 0]);
  b.ring(B.head, [c[0] - 0.235, c[1] - 0.03, c[2] - 0.1], 0.02, 0.005, BRASS, [0.2, -0.5, 0]);
  // the helmet he did not pay for: a knight's sallet, far too big, dented, with a horn lashed on
  const hc: V3 = P(0, 0.05, -0.008), hr = 0.172 * 1.1, tH = -0.24, roll = 0.13;
  b.geo(B.head, new THREE.SphereGeometry(hr, 22, 12, 0, PI * 2, 0, 1.62), hc, STOLEN, [tH, 0, roll]);
  const rim = (k: number): V3 => { const ax = new THREE.Vector3(0, 1, 0).applyEuler(new THREE.Euler(tH, 0, roll)); return [hc[0] + ax.x * k, hc[1] + ax.y * k, hc[2] + ax.z * k]; };
  b.geo(B.head, G.torus(hr * sin(1.62) + 0.001, 0.0115, 6, 28), rim(hr * cos(1.62)), BRASS, [PI / 2 + tH, 0, 0]);
  b.geo(B.head, G.torus(hr * sin(1.2), 0.006, 5, 24), rim(hr * cos(1.2)), { ...STOLEN, color: '#69738a' }, [PI / 2 + tH, 0, 0]);
  bx(b, B.head, rim(hr * 0.985), [0.02, 0.04, 0.24], BRASS, [tH, 0, roll], 0.008);                                              // crest fin
  stick(b, B.head, G.sphere(1, 10, 8), hc, dirYP(-0.9, 0.55), hr - 0.004, { color: '#4b5464', rough: 0.6, metal: 0.5, zen: 0.2 }, [0.05, 0.04, 0.008]); // dent
  stick(b, B.head, rb(0.07, 0.05, 0.01, 0.004), hc, dirYP(-2.4, 0.5), hr - 0.001, SCRAP_DK, 1, false, 0.3);                // riveted patch
  for (let i = 0; i < 5; i++) stick(b, B.head, G.sphere(0.009, 6, 5), hc, dirYP(-1.3 + i * 0.65, 0.14), hr, BRASS);
  tube(b, B.head, [P(0.14, 0.085, -0.01), P(0.215, 0.1, -0.005), P(0.262, 0.155, 0.005), P(0.262, 0.235, 0.02)], (t) => 0.036 - 0.03 * t, { color: '#6e5a40', top: '#d6c8a2', rough: 0.55, zen: 0.3, vary: 0.04 }, 7, 4);
  b.ring(B.head, P(0.165, 0.09, -0.008), 0.034, 0.008, ROPE, [0, PI / 2, 0.15]);
  b.ring(B.head, P(0.182, 0.092, -0.008), 0.032, 0.007, ROPE, [0, PI / 2, 0.3]);
  b.cyl(B.head, P(-0.165, 0.09, -0.01), 0.022, 0.03, 0.03, { color: '#6e5a40', top: '#b8a888', rough: 0.6 }, [0, 0, PI / 2 + 0.15], 7); // the other horn snapped off
  // …with the price tag still on it
  const tagSkin = (p: THREE.Vector3): [number, number, number, number] => { const t = clamp01((c[1] + 0.1 - p.y) / 0.1) * 0.8; return [B.head, 1 - t, B.aux, t]; };
  b.add(G.tube([P(0.235, 0.125, 0.012), P(0.243, 0.06, 0.03), P(0.24, 0.012, 0.036)], 0.0035, 4, 3), { ...ROPE, skin: tagSkin });
  b.add(rb(0.05, 0.062, 0.006, 0.002), { color: '#d9c9a0', top: '#efe4c4', rough: 0.8, zen: 0.3, vary: 0.03, pos: P(0.238, -0.022, 0.038), rot: [0.1, 0.25, 0.12], skin: tagSkin });
  for (let i = 0; i < 2; i++) b.add(rb(0.026 - i * 0.008, 0.005, 0.004, 0.001), { color: '#5a4630', rough: 0.8, vary: 0, pos: P(0.2385, -0.022 - i * 0.014, 0.0425), rot: [0.1, 0.25, 0.12], skin: tagSkin });
  // a ragged crimson crest trailing from the fin
  const crestSkin = (p: THREE.Vector3): [number, number, number, number] => { const t = clamp01((-(p.z - c[2]) - 0.1) / 0.2) * 0.85; return [B.head, 1 - t, B.aux, t]; };
  b.add(G.tube([P(0, 0.2, -0.07), P(0, 0.225, -0.15), P(0.01, 0.17, -0.24), P(0.02, 0.07, -0.285), P(0.02, -0.02, -0.28)], (t) => 0.016 + 0.022 * sin(t * PI) * (1 - t * 0.4), 7, 4), { ...RAG, vary: 0.08, skin: crestSkin });
  // heavy cleaver in the right fist: haft along +z, edge down
  b.s.push([J.handR[0], J.handR[1] - 0.034, J.handR[2] + 0.004], [0, -0.22, 0]);
  const h: V3 = [0, 0, 0];
  b.cyl(B.handR, [h[0], h[1], h[2] + 0.04], 0.017, 0.019, 0.24, WOODY, [PI / 2, 0, 0], 7);
  b.ball(B.handR, [h[0], h[1], h[2] - 0.086], [0.026, 0.026, 0.02], SCRAP_DK, undefined, 8);
  for (let i = 0; i < 2; i++) b.ring(B.handR, [h[0], h[1], h[2] + 0.085 + i * 0.05], 0.021, 0.007, i ? ROPE : HIDE, [0, 0, 0]);
  const cl: [number, number][] = [[0.07, -0.04], [0.34, -0.055], [0.39, -0.03], [0.395, 0.075], [0.365, 0.112], [0.29, 0.118], [0.272, 0.094], [0.252, 0.116], [0.16, 0.108], [0.118, 0.07], [0.112, 0.022], [0.07, 0.018]];
  const hole: [number, number][] = []; for (let i = 0; i < 8; i++) hole.push([0.345 + cos(i * PI / 4) * 0.017, -0.012 + sin(i * PI / 4) * 0.017]);
  b.add(G.extrude(cl, 0.022, 0.007, [hole]), { ...SCRAP, bone: B.handR, matrix: heldM(h, 0.03) });
  b.add(G.extrude([[0.13, 0.078], [0.2, 0.092], [0.38, 0.086], [0.395, 0.075], [0.365, 0.112], [0.29, 0.118], [0.272, 0.094], [0.252, 0.116], [0.16, 0.108], [0.118, 0.07]], 0.0235, 0.004), { color: '#b3b9c2', top: '#e4e8ee', metal: 0.8, rough: 0.42, zen: 0.3, vary: 0, bone: B.handR, matrix: heldM(h, 0.03) });
  bx(b, B.handR, [h[0], h[1] + 0.03, h[2] + 0.24], [0.026, 0.02, 0.2], SCRAP_DK, undefined, 0.006);                             // spine bar
  for (const [dy, dz, k] of [[-0.03, 0.19, 1], [-0.06, 0.3, 0.8], [0.0, 0.36, 0.7]] as V3[]) b.ball(B.handR, [h[0], h[1] + dy, h[2] + dz], [0.0125, 0.02 * k, 0.03 * k], RUSTY, undefined, 6);
  b.s.pop();
}

const CHIEF_JOINTS = {
  hips: [0, 0.33, 0], spine: [0, 0.395, 0], chest: [0, 0.49, 0], head: [0, 0.65, 0.012],
  armL: [0.2, 0.61, 0], foreL: [0.228, 0.45, 0], handL: [0.238, 0.3, 0],
  armR: [-0.2, 0.61, 0], foreR: [-0.228, 0.45, 0], handR: [-0.238, 0.3, 0],
  legL: [0.1, 0.33, 0], shinL: [0.136, 0.186, 0.012], legR: [-0.1, 0.33, 0], shinR: [-0.136, 0.186, 0.012],
  cape1: [0, 0.63, -0.12], cape2: [0, 0.38, -0.2], aux: [0, 1.04, -0.03], aux2: [0, 0.33, -0.12],
} satisfies Partial<Record<keyof typeof B, V3>>;

// ───────────────────────── Skeleton Guardian, Warden of the Vigil ─────────────────────────
const BONE: O = { color: '#b3a686', top: '#e8dfc4', rough: 0.58, zen: 0.42, ao: 0.18, vary: 0.04 };
const BONE_DK: O = { color: '#8a7f62', top: '#b8ad8e', rough: 0.65, zen: 0.35, vary: 0.04 };
const VOID: O = { color: '#14161b', rough: 0.9, zen: 0.05, vary: 0 };
const BRONZE: O = { color: '#4d4430', top: '#7d7250', metal: 0.66, rough: 0.56, zen: 0.45, vary: 0.05 };
const BRONZE_DK: O = { color: '#3d331e', top: '#5f5330', metal: 0.65, rough: 0.55, zen: 0.4, vary: 0.05 };
const VERD: O = { color: '#3d7668', top: '#74ad9a', metal: 0.25, rough: 0.72, zen: 0.4, vary: 0.08 };
const TEAL: O = { color: '#1c4a50', top: '#2f6a6c', rough: 0.8, zen: 0.5, ao: 0.3, vary: 0.07 };
const TEAL_DK: O = { color: '#173e44', top: '#265a5e', rough: 0.82, zen: 0.5, ao: 0.3, vary: 0.07 };
const EMBER: O = { color: '#4fe0cc', rough: 0.3, glow: 0.9, vary: 0 };

/** a hanging strip of cloth: path(t) gives [y, z] from top (t = 0) to hem (t = 1); the hem is tattered */
function strip(b: MiniBuilder, o: { x: number; w0: number; w1: number; path: (t: number) => [number, number]; rag?: number; yaw?: number; thick?: number; seed?: number }, opts: O): void {
  const g = new THREE.BoxGeometry(1, 1, o.thick ?? 0.012, 6, 10, 1), sd = o.seed ?? 0;
  const pos = g.attributes.position as THREE.BufferAttribute, v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const t = 0.5 - v.y, [y, z] = o.path(t), w = o.w0 + (o.w1 - o.w0) * t;
    const rag = (o.rag ?? 0) * (sin(v.x * 23 + sd) * 0.6 + sin(v.x * 9 + sd * 2) * 0.4 - 0.3) * clamp01((t - 0.86) * 8);
    v.set(v.x * w * (1 - 0.12 * sin(t * 9 + sd)), y + rag, z + sin(v.x * PI * 3 + sd) * 0.007 * (0.3 + t) + v.z);
    if (o.yaw) v.applyAxisAngle(_Y, o.yaw);
    pos.setXYZ(i, v.x + o.x, v.y, v.z);
  }
  g.computeVertexNormals();
  b.add(g, opts);
}
/** corroded round shield outline with a bite out of the rim */
function roundBitten(r: number, n = 22): [number, number][] {
  const pts: [number, number][] = [];
  for (let i = 0; i < n; i++) { const a = (i / n) * PI * 2; let k = 1; const d = Math.abs(a - 5.2); if (d < 0.36) k = 0.72 + 0.28 * (d / 0.36) + 0.05 * sin(a * 31); pts.push([cos(a) * r * k, sin(a) * r * k]); }
  return pts;
}

function skeleton(b: MiniBuilder): void {
  const J = b.J;
  // ── legs
  for (const sx of [1, -1] as Side[]) {
    const L = sx > 0 ? J.legL : J.legR, S = sx > 0 ? J.shinL : J.shinR, bl = sx > 0 ? B.legL : B.legR, bs = sx > 0 ? B.shinL : B.shinR;
    b.ball(bl, [L[0], L[1], 0], 0.027, BONE, undefined, 10);
    b.cap(bl, [L[0] + sx * 0.012, L[1] - 0.012, 0], [S[0], S[1] + 0.012, 0.004], 0.0215, 0.019, BONE, 8);
    for (const dx of [-0.014, 0.014]) b.ball(bl, [S[0] + dx, S[1] + 0.012, 0.0], [0.019, 0.022, 0.024], BONE, undefined, 8);
    b.ball(bs, [S[0], S[1] + 0.002, 0.024], [0.017, 0.02, 0.012], BONE_DK, undefined, 8);                                     // kneecap
    b.ball(bs, [S[0], S[1] - 0.012, 0.002], [0.026, 0.018, 0.024], BONE, undefined, 8);
    b.cap(bs, [S[0] - sx * 0.004, S[1] - 0.014, 0.006], [S[0] - sx * 0.003, 0.066, 0.004], 0.019, 0.015, BONE, 8);            // tibia
    b.cap(bs, [S[0] + sx * 0.02, S[1] - 0.022, -0.008], [S[0] + sx * 0.016, 0.066, -0.006], 0.0085, 0.008, BONE_DK, 6);        // fibula
    b.ball(bs, [S[0], 0.056, 0], [0.024, 0.018, 0.022], BONE, undefined, 8);
    b.ball(bs, [S[0], 0.024, -0.03], [0.02, 0.022, 0.026], BONE, undefined, 8);                                               // heel
    b.ball(bs, [S[0], 0.032, 0.016], [0.03, 0.022, 0.036], BONE, undefined, 8);
    for (let i = 0; i < 4; i++) {
      const x0 = S[0] + (i - 1.5) * 0.013 * sx, x1 = S[0] + (i - 1.5) * 0.021 * sx, z1 = 0.108 - Math.abs(i - 1.2) * 0.008;
      b.cap(bs, [x0, 0.026, 0.04], [x1, 0.013, z1 - 0.03], 0.0085, 0.0075, BONE, 5);
      b.cap(bs, [x1, 0.012, z1 - 0.022], [x1, 0.009, z1], 0.0075, 0.006, BONE_DK, 5);
    }
    if (sx > 0) { // one greave survives
      b.cap(bs, [S[0], S[1] - 0.035, 0.012], [S[0], 0.085, 0.01], 0.032, 0.027, BRONZE, 10);
      b.ring(bs, [S[0], S[1] - 0.04, 0.008], 0.033, 0.006, VERD);
      b.ring(bs, [S[0], 0.082, 0.006], 0.029, 0.006, VERD);
      b.ball(bs, [S[0], S[1] - 0.018, 0.03], [0.026, 0.03, 0.016], BRONZE_DK, undefined, 8);
      stick(b, bs, G.sphere(1, 8, 6), [S[0], 0.13, 0.01], dirYP(0.5, 0.1), 0.028, VERD, [0.016, 0.03, 0.004]);
    }
  }
  // ── pelvis
  bx(b, B.hips, [0, 0.412, -0.034], [0.05, 0.07, 0.03], BONE, [0.2, 0, 0], 0.012);
  for (const sx of [1, -1]) {
    b.ball(B.hips, [sx * 0.068, 0.428, -0.008], [0.056, 0.046, 0.017], BONE, [0.35, sx * 0.55, sx * 0.3], 12);                 // iliac wing
    b.ball(B.hips, [sx * 0.074, 0.4, 0.002], 0.031, BONE_DK, undefined, 8);
    b.cap(B.hips, [sx * 0.06, 0.392, 0.012], [sx * 0.018, 0.366, 0.036], 0.013, 0.012, BONE, 6);
  }
  b.ball(B.hips, [0, 0.366, 0.04], [0.02, 0.016, 0.014], BONE_DK, undefined, 6);
  // ── spine: a column of knuckled vertebrae
  for (let i = 0; i < 9; i++) {
    const y = 0.44 + i * 0.031, z = -0.034 + 0.014 * sin((i / 8) * PI), bone = y < 0.47 ? B.hips : y < 0.56 ? B.spine : B.chest;
    b.cyl(bone, [0, y, z], 0.019, 0.021, 0.02, BONE, undefined, 8);
    bx(b, bone, [0, y, z - 0.024], [0.01, 0.014, 0.026], BONE_DK, [0.5, 0, 0], 0.004);
  }
  for (let i = 0; i < 3; i++) b.cyl(B.head, [0, 0.712 + i * 0.026, -0.014 + i * 0.004], 0.017, 0.018, 0.018, BONE, undefined, 8);
  // ── ribcage: five pairs curving from the spine to the breastbone
  const ribs: [number, number, number, number][] = [[0.672, 0.094, 0.07, 1], [0.642, 0.114, 0.088, 1], [0.611, 0.122, 0.094, 1], [0.58, 0.116, 0.086, 1], [0.55, 0.102, 0.07, 0.72]];
  for (const [y, w, d, full] of ribs) for (const sx of [1, -1]) {
    const pts: V3[] = [[sx * 0.012, y, -0.03], [sx * w * 0.72, y + 0.008, -0.05], [sx * w, y - 0.008, 0.002], [sx * w * 0.74, y - 0.026, d * 0.84]];
    if (full === 1) pts.push([sx * 0.02, y - 0.036, d]);
    tube(b, B.chest, pts, (t) => 0.0115 - 0.003 * t, BONE, 6, 4);
  }
  bx(b, B.chest, [0, 0.612, 0.089], [0.036, 0.11, 0.016], BONE, [-0.12, 0, 0], 0.007);                                         // breastbone
  b.ball(B.chest, [0, 0.672, 0.074], [0.026, 0.016, 0.014], BONE, undefined, 8);
  for (const sx of [1, -1]) {
    tube(b, B.chest, [[sx * 0.014, 0.676, 0.072], [sx * 0.075, 0.694, 0.045], [sx * 0.142, 0.682, 0.004]], 0.0105, BONE, 6, 4); // collarbone
    b.ball(B.chest, [sx * 0.082, 0.636, -0.066], [0.027, 0.042, 0.009], BONE_DK, [0.15, -sx * 0.35, sx * 0.3], 10);           // shoulder blade
  }
  // ── arms
  for (const sx of [1, -1] as Side[]) {
    const A = sx > 0 ? J.armL : J.armR, F = sx > 0 ? J.foreL : J.foreR, Hn = sx > 0 ? J.handL : J.handR, ba = sx > 0 ? B.armL : B.armR, bf = sx > 0 ? B.foreL : B.foreR, bh = sx > 0 ? B.handL : B.handR;
    b.ball(ba, A, 0.026, BONE, undefined, 10);
    b.cap(ba, A, [F[0], F[1] + 0.008, 0], 0.0195, 0.0165, BONE, 8);
    b.ball(bf, [F[0], F[1], -0.004], [0.022, 0.02, 0.026], BONE_DK, undefined, 8);
    b.cap(bf, [F[0] - sx * 0.01, F[1] - 0.01, 0.004], [Hn[0] - sx * 0.012, Hn[1] + 0.012, 0.004], 0.011, 0.0105, BONE, 6);
    b.cap(bf, [F[0] + sx * 0.011, F[1] - 0.014, -0.004], [Hn[0] + sx * 0.011, Hn[1] + 0.012, 0], 0.0095, 0.011, BONE, 6);
    b.ball(bh, [Hn[0], Hn[1] + 0.002, 0.002], [0.023, 0.014, 0.02], BONE_DK, undefined, 8);
    b.ball(bh, [Hn[0], Hn[1] - 0.016, 0.004], [0.022, 0.018, 0.03], BONE, undefined, 8);                                      // palm
    for (let i = 0; i < 4; i++) b.geo(bh, G.torus(0.0225, 0.0072, 5, 9, PI * 1.25), [Hn[0], Hn[1] - 0.03, -0.019 + i * 0.0155], BONE, [0, 0, sx > 0 ? PI * 1.05 : PI * 0.7]);
    b.geo(bh, G.torus(0.023, 0.0075, 5, 7, PI * 0.8), [Hn[0], Hn[1] - 0.03, 0.043], BONE_DK, [0, 0, sx > 0 ? -PI * 0.1 : PI * 0.3]);
  }
  // remnant vambrace on the sword arm
  b.cap(B.foreR, [J.foreR[0], J.foreR[1] - 0.035, 0], [J.handR[0], J.handR[1] + 0.045, 0], 0.03, 0.027, BRONZE, 10);
  b.ring(B.foreR, [J.foreR[0], J.foreR[1] - 0.036, 0], 0.031, 0.006, VERD);
  b.ring(B.foreR, [J.handR[0], J.handR[1] + 0.04, 0], 0.028, 0.006, BRONZE_DK);
  // ── the old order's colours: collar, a tattered tabard strip, a rag of cloak
  const clothSkin = (p: THREE.Vector3): [number, number, number, number] => p.y >= 0.56 ? [B.chest, 1, B.spine, 0] : p.y >= 0.47 ? [B.chest, (p.y - 0.47) / 0.09, B.spine, 1 - (p.y - 0.47) / 0.09] : [B.spine, clamp01((p.y - 0.4) / 0.07), B.hips, 1 - clamp01((p.y - 0.4) / 0.07)];
  b.ring(B.chest, [0, 0.694, 0.004], 0.072, 0.02, TEAL, [PI / 2 + 0.16, 0, 0], [1.3, 1.05, 0.9]);
  strip(b, { x: 0.034, w0: 0.1, w1: 0.086, rag: 0.05, seed: 1.3, path: (t) => [0.7 - t * 0.37, 0.07 + 0.042 * sin(clamp01(t * 2.2) * PI * 0.5) - 0.03 * t * t] }, { ...TEAL, skin: clothSkin });
  bx(b, B.chest, [0.036, 0.612, 0.119], [0.03, 0.03, 0.006], { color: '#8fc2b6', top: '#b5dcd0', rough: 0.7, vary: 0.02 }, [-0.1, 0, PI / 4], 0.002); // the vigil's lozenge, faded
  b.cyl(B.chest, [0.036, 0.572, 0.117], 0.007, 0.007, 0.03, { color: '#8fc2b6', rough: 0.7, vary: 0.02 }, [-0.05, 0, 0], 5);
  strip(b, { x: -0.03, w0: 0.07, w1: 0.05, rag: 0.05, seed: 4.1, yaw: PI, path: (t) => [0.69 - t * 0.2, 0.062 + 0.03 * sin(t * PI * 0.5)] }, { ...TEAL_DK, bone: B.chest });
  b.cape({ color: '#173e44', lining: '#2a6266', yTop: 0.69, yBot: 0.26, wTop: 0.25, wBot: 0.31, zTop: -0.075, zBot: -0.14, folds: 3, ragged: 0.06 });
  // belt riding the hip bones, with rags that trail on the aux2 bone
  b.ring(B.hips, [0, 0.452, -0.004], 0.082, 0.012, HIDE_DK, [PI / 2 + 0.1, 0, 0.05], [1.1, 0.82, 1]);
  bx(b, B.hips, [-0.012, 0.444, 0.066], [0.036, 0.034, 0.012], BRONZE, [0.1, 0, 0.05], 0.005);
  bx(b, B.hips, [-0.012, 0.444, 0.07], [0.016, 0.016, 0.012], VERD, [0.1, 0, 0.05], 0.004);
  const ragSkin = (p: THREE.Vector3): [number, number, number, number] => { const t = clamp01((0.43 - p.y) / 0.18) * 0.8; return [B.hips, 1 - t, B.aux2, t]; };
  strip(b, { x: 0, w0: 0.075, w1: 0.06, rag: 0.05, seed: 2.2, yaw: PI - 0.5, path: (t) => [0.45 - t * 0.22, 0.082 + 0.02 * t] }, { ...TEAL, skin: ragSkin });
  strip(b, { x: 0, w0: 0.06, w1: 0.04, rag: 0.04, seed: 5.2, yaw: PI + 0.75, path: (t) => [0.45 - t * 0.15, 0.084 + 0.016 * t] }, { ...TEAL_DK, skin: ragSkin });
  strip(b, { x: 0, w0: 0.05, w1: 0.04, rag: 0.04, seed: 7.7, yaw: -1.35, path: (t) => [0.45 - t * 0.13, 0.088 + 0.01 * t] }, { ...TEAL_DK, bone: B.hips });
  // ── skull
  const c = b.headC, H = B.head;
  const P = (x: number, y: number, z: number): V3 => [c[0] + x, c[1] + y, c[2] + z];
  b.ball(H, P(0, 0.014, -0.008), [0.11, 0.108, 0.12], BONE, undefined, 20);
  b.ball(H, P(0, -0.046, 0.036), [0.074, 0.058, 0.072], BONE, undefined, 14);                                                  // muzzle
  for (const sx of [1, -1]) {
    b.ball(H, P(sx * 0.07, -0.032, 0.05), [0.03, 0.02, 0.04], BONE, [0, sx * 0.3, 0], 8);                                      // cheekbone
    b.cap(H, P(sx * 0.016, 0.034, 0.1), P(sx * 0.086, 0.038, 0.06), 0.017, 0.014, BONE, 8);                                    // brow
    b.ball(H, P(sx * 0.044, 0.0, 0.09), [0.033, 0.035, 0.024], VOID, [0, sx * 0.25, 0], 12);                                   // socket
    b.ball(H, P(sx * 0.043, -0.003, 0.107), 0.0088, EMBER, undefined, 8);                                                      // cold ember
    b.ball(H, P(sx * 0.1, -0.006, 0.0), [0.014, 0.034, 0.04], BONE_DK, undefined, 8);                                          // temple hollow
    b.cap(H, P(sx * 0.044, -0.124, 0.05), P(sx * 0.074, -0.06, -0.008), 0.013, 0.014, BONE, 6);                                // jaw ramus
    b.cap(H, P(sx * 0.044, -0.124, 0.05), P(0, -0.132, 0.082), 0.013, 0.016, BONE, 6);
  }
  b.geo(H, G.cone(0.017, 0.036, 3), P(0, -0.04, 0.104), VOID, [-0.1, PI, 0], [1, 1, 0.4]);                                     // nasal cavity
  b.ball(H, P(0, -0.096, 0.044), [0.052, 0.02, 0.046], VOID, undefined, 8);
  b.ball(H, P(0, -0.134, 0.082), [0.034, 0.018, 0.022], BONE, undefined, 8);                                                   // chin
  for (let i = 0; i < 7; i++) {
    const a = (i - 3) * 0.2, x = sin(a) * 0.064, z = 0.036 + cos(a) * 0.07;
    if (i !== 5) bx(b, H, P(x, -0.086, z), [0.0145, 0.022, 0.011], TOOTH, [0, a, 0], 0.004);
    if (i !== 1) bx(b, H, P(x * 0.95, -0.112, z - 0.004), [0.0135, 0.018, 0.01], TOOTH, [0, a, 0], 0.004);
  }
  tube(b, H, [P(0.03, 0.1, 0.07), P(0.045, 0.07, 0.092), P(0.036, 0.05, 0.103), P(0.05, 0.036, 0.1)], 0.003, { color: '#5a5240', rough: 0.8, vary: 0 }, 4, 2); // old crack
  // open bronze helm of the Vigil, green with age; one cheek-plate left
  const hc: V3 = P(0, 0.022, -0.01), hr = 0.127, tH = -0.2, th = 1.42;
  b.geo(H, new THREE.SphereGeometry(hr, 20, 12, 0, PI * 2, 0, th), hc, BRONZE, [tH, 0, 0]);
  b.geo(H, G.torus(hr * sin(th) + 0.001, 0.0105, 6, 26), [hc[0], hc[1] + hr * cos(th) * cos(tH), hc[2] + hr * cos(th) * sin(tH)], VERD, [PI / 2 + tH, 0, 0]);
  bx(b, H, [hc[0], hc[1] + hr * cos(tH) - 0.004, hc[2] + hr * sin(tH)], [0.016, 0.03, 0.2], BRONZE_DK, [tH, 0, 0], 0.007);     // crest ridge
  bx(b, H, P(-0.108, -0.04, 0.022), [0.014, 0.1, 0.075], BRONZE, [0, 0.1, -0.08], 0.009);
  bx(b, H, P(-0.113, -0.085, 0.022), [0.012, 0.016, 0.076], VERD, [0, 0.1, -0.08], 0.004);
  bx(b, H, P(0.106, 0.012, 0.02), [0.016, 0.024, 0.03], BRONZE_DK, undefined, 0.005);                                          // the other hinge, empty
  const PATINA: O = { color: '#44685a', top: '#6a9482', metal: 0.3, rough: 0.72, zen: 0.4, vary: 0.1 };
  const hd = (yw: number, pt: number): V3 => new THREE.Vector3(...dirYP(yw, pt)).applyEuler(new THREE.Euler(tH, 0, 0)).toArray() as V3;
  b.geo(H, G.torus(hr * sin(0.95) + 0.001, 0.005, 4, 24), [hc[0], hc[1] + hr * cos(0.95) * cos(tH), hc[2] + hr * cos(0.95) * sin(tH)], PATINA, [PI / 2 + tH, 0, 0]);
  for (const [yw, pt, sw, sh] of [[0.8, 0.3, 0.03, 0.028], [0.45, 0.22, 0.016, 0.022], [-0.6, 0.34, 0.026, 0.034], [-1.3, 0.2, 0.02, 0.018], [2.3, 0.3, 0.034, 0.03], [3.3, 0.22, 0.02, 0.026], [-2.2, 0.3, 0.024, 0.03], [1.5, 0.24, 0.022, 0.02], [0.2, 0.95, 0.028, 0.02], [-0.9, 0.8, 0.018, 0.024]] as [number, number, number, number][]) stick(b, H, jitter(G.sphere(1, 8, 6), 0.25, yw * 7, 2.5), hc, hd(yw, pt), hr - 0.003, PATINA, [sw, sh, 0.006]);
  for (let i = 0; i < 6; i++) stick(b, H, G.sphere(0.007, 6, 5), hc, hd(i * 1.05 + 0.4, 0.1), hr, BRONZE_DK);
  b.add(G.tube([[0, c[1] + 0.145, -0.06], [0, c[1] + 0.165, -0.12], [0.006, c[1] + 0.12, -0.18], [0.01, c[1] + 0.04, -0.2], [0.012, c[1] - 0.03, -0.19]], (t) => 0.012 + 0.018 * sin(t * PI) * (1 - 0.5 * t), 6, 4), { ...TEAL, skin: (p) => { const t = clamp01((-p.z - 0.07) / 0.14) * 0.85; return [H, 1 - t, B.aux, t]; } });
  // one pauldron, on the sword shoulder
  b.ball(B.chest, [-0.172, 0.702, 0], [0.084, 0.058, 0.088], BRONZE, [0, 0, 0.35], 14);
  b.ball(B.chest, [-0.194, 0.672, 0], [0.07, 0.046, 0.08], BRONZE_DK, [0, 0, 0.6], 12);
  b.ring(B.chest, [-0.164, 0.695, 0], 0.083, 0.008, VERD, [PI / 2, 0, 0], [0.98, 1.02, 0.5]);
  stick(b, B.chest, G.sphere(1, 8, 6), [-0.172, 0.702, 0], [-0.3, 0.8, 0.5], 0.058, VERD, [0.03, 0.022, 0.005]);
  // ── corroded round shield strapped to the left forearm
  const sh: V3 = [J.foreL[0] + 0.062, 0.455, 0.0];
  const shM = (dx: number) => new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0)).setPosition(sh[0] + dx, sh[1], sh[2]);
  b.add(G.extrude(roundBitten(0.168), 0.022, 0.007), { ...BRONZE, bone: B.foreL, matrix: shM(0) });
  b.add(G.extrude(roundBitten(0.14), 0.02, 0.005), { color: '#27565a', top: '#3d7f7c', rough: 0.7, zen: 0.45, vary: 0.08, bone: B.foreL, matrix: shM(0.01) });
  for (const dz of [-0.07, -0.002, 0.066]) bx(b, B.foreL, [sh[0] + 0.019, sh[1] + (dz > 0 ? 0.01 : 0), sh[2] + dz], [0.006, dz > 0 ? 0.2 : 0.25, 0.006], { color: '#143236', rough: 0.9, vary: 0 }, undefined, 0.002);
  b.ball(B.foreL, [sh[0] + 0.02, sh[1], sh[2]], [0.026, 0.048, 0.048], BRONZE, undefined, 12);                                  // boss
  b.cyl(B.foreL, [sh[0] + 0.02, sh[1], sh[2]], 0.062, 0.066, 0.01, VERD, [0, 0, -PI / 2], 14);
  b.ball(B.foreL, [sh[0] + 0.044, sh[1], sh[2]], 0.012, BRONZE_DK, undefined, 6);
  for (let i = 0; i < 9; i++) { const a = i * (PI * 2 / 9) + 0.2; if (Math.abs(a - 1.6 - PI * 1.15) < 0.4) continue; b.ball(B.foreL, [sh[0] + 0.013, sh[1] + sin(a) * 0.154, sh[2] + cos(a) * 0.154], 0.0095, i % 3 ? BRONZE_DK : VERD, undefined, 6); }
  for (const [dy, dz, k] of [[0.08, 0.06, 1], [-0.07, -0.08, 0.8], [0.03, -0.1, 0.7]] as V3[]) b.ball(B.foreL, [sh[0] + 0.02, sh[1] + dy, sh[2] + dz], [0.005, 0.03 * k, 0.024 * k], { color: '#6fae9c', rough: 0.8, vary: 0.05 }, undefined, 6); // flaking paint
  b.cap(B.foreL, [sh[0] + 0.02, sh[1] + 0.07, sh[2] - 0.05], [sh[0] + 0.09, sh[1] + 0.1, sh[2] - 0.065], 0.006, 0.006, WOODY, 5);    // a broken arrow, still lodged
  bx(b, B.foreL, [sh[0] - 0.03, sh[1] + 0.03, sh[2] - 0.05], [0.05, 0.02, 0.014], HIDE_DK, undefined, 0.004);                     // enarmes
  bx(b, B.foreL, [sh[0] - 0.03, sh[1] - 0.06, sh[2] + 0.03], [0.05, 0.02, 0.014], HIDE_DK, undefined, 0.004);
  // ── notched bronze falchion: grip along +z, edge down
  b.s.push([J.handR[0], J.handR[1] - 0.03, J.handR[2] + 0.004], [0, -0.3, 0]);
  const h: V3 = [0, 0, 0];
  b.cyl(B.handR, [0, 0, 0.004], 0.0115, 0.0125, 0.11, HIDE_DK, [PI / 2, 0, 0], 7);
  b.ball(B.handR, [0, 0, -0.062], [0.02, 0.022, 0.018], BRONZE, undefined, 8);
  bx(b, B.handR, [0, 0.004, 0.064], [0.028, 0.09, 0.02], BRONZE, [0.12, 0, 0], 0.007);
  b.ball(B.handR, [0, 0.052, 0.07], 0.013, VERD, undefined, 6);
  const fal: [number, number][] = [[0, -0.017], [0.27, -0.022], [0.325, -0.046], [0.43, 0.004], [0.4, 0.044], [0.33, 0.062], [0.262, 0.06], [0.246, 0.042], [0.228, 0.058], [0.13, 0.048], [0.114, 0.032], [0.096, 0.044], [0, 0.03]];
  b.add(G.extrude(fal, 0.013, 0.0045), { ...BRONZE, bone: B.handR, matrix: heldM(h, 0.07) });
  b.add(G.extrude([[0.02, 0.026], [0.1, 0.034], [0.22, 0.046], [0.32, 0.05], [0.4, 0.03], [0.43, 0.004], [0.4, 0.044], [0.33, 0.062], [0.262, 0.06], [0.246, 0.042], [0.228, 0.058], [0.13, 0.048], [0.114, 0.032], [0.096, 0.044], [0, 0.03]], 0.0145, 0.003), { color: '#b09a5c', top: '#e2d49a', metal: 0.78, rough: 0.42, zen: 0.3, vary: 0, bone: B.handR, matrix: heldM(h, 0.07) });
  for (const [dy, dz, k] of [[0.006, 0.2, 1], [-0.02, 0.33, 1.1], [0.012, 0.42, 0.7], [-0.004, 0.11, 0.6]] as V3[]) b.ball(B.handR, [0, dy, dz], [0.0082, 0.014 * k, 0.03 * k], VERD, undefined, 6);
  b.s.pop();
}

// ───────────────────────── Thornling / shy forest spirit ─────────────────────────
/** a leaf growing from `base` along `dir`, its face turned towards `up`; `bend` droops the tip */
function leafAt(b: MiniBuilder, bone: number, base: V3, dir: V3, len: number, w: number, o: O, bend = 0.18, roll = 0, up: V3 = [0, 1, 0]): void {
  const y = new THREE.Vector3(...dir).normalize(), u = new THREE.Vector3(...up);
  const z = u.clone().addScaledVector(y, -u.dot(y)); if (z.lengthSq() < 1e-4) z.set(0, 0, 1); z.normalize();
  const x = new THREE.Vector3().crossVectors(y, z);
  const m = new THREE.Matrix4().makeBasis(x, y, z).setPosition(...base);
  if (roll) m.multiply(new THREE.Matrix4().makeRotationY(roll));
  const g = leafGeo(len, w, 0.009), pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) { const t = pos.getY(i) / len; pos.setZ(i, pos.getZ(i) - bend * len * t * t + 0.25 * w * (1 - Math.pow(Math.abs(pos.getX(i)) / (w * 0.5), 2)) * 0.2); }
  g.computeVertexNormals();
  b.add(g, { ...o, bone: o.skin ? undefined : bone, matrix: m });
}
/** strands of root twisted round each other from p0 to p1 */
function twist(b: MiniBuilder, bone: number, p0: V3, p1: V3, r0: number, r1: number, off: number, turns: number, phase: number, o: O, strands = 2): void {
  const a = new THREE.Vector3(...p0), d = new THREE.Vector3(...p1).sub(a), len = d.length(); d.normalize();
  const u = new THREE.Vector3(1, 0, 0).addScaledVector(d, -d.x).normalize(), v = new THREE.Vector3().crossVectors(d, u);
  for (let k = 0; k < strands; k++) {
    const pts: V3[] = [];
    for (let i = 0; i <= 6; i++) { const t = i / 6, ang = phase + k * (PI * 2 / strands) + t * turns * PI * 2, rr = off * (1 - 0.25 * t) * (0.55 + 0.45 * sin(t * PI)); pts.push([a.x + d.x * len * t + (u.x * cos(ang) + v.x * sin(ang)) * rr, a.y + d.y * len * t + (u.y * cos(ang) + v.y * sin(ang)) * rr, a.z + d.z * len * t + (u.z * cos(ang) + v.z * sin(ang)) * rr]); }
    tube(b, bone, pts, (t) => r0 + (r1 - r0) * t, k % 2 ? { ...o, vary: 0.1 } : o, 6, 3);
  }
}

function sprite(b: MiniBuilder, gentle: boolean): void {
  const J = b.J;
  const BARK: O = gentle ? { color: '#664f38', top: '#94795a', rough: 0.85, zen: 0.45, vary: 0.08 } : { color: '#46352a', top: '#6c5642', rough: 0.85, zen: 0.45, vary: 0.08 };
  const BARK_DK: O = gentle ? { color: '#4b3a2a', top: '#705840', rough: 0.88, zen: 0.4, vary: 0.08 } : { color: '#2e221b', top: '#4a382c', rough: 0.88, zen: 0.4, vary: 0.08 };
  const MASK: O = gentle ? { color: '#cfc2a2', top: '#f1e9d2', rough: 0.7, zen: 0.3, vary: 0.03 } : { color: '#a09274', top: '#d0c3a0', rough: 0.7, zen: 0.3, vary: 0.03 };
  const LEAF: O[] = gentle
    ? [{ color: '#547a3a', top: '#8eae56', rough: 0.75, zen: 0.45, vary: 0.08 }, { color: '#6c8c40', top: '#a8bf62', rough: 0.75, zen: 0.45, vary: 0.08 }, { color: '#b08a3c', top: '#dcb85c', rough: 0.75, zen: 0.45, vary: 0.06 }]
    : [{ color: '#2c4a36', top: '#4a7450', rough: 0.75, zen: 0.45, vary: 0.08 }, { color: '#33584c', top: '#55806a', rough: 0.75, zen: 0.45, vary: 0.08 }, { color: '#6a2a20', top: '#8f3c28', rough: 0.75, zen: 0.45, vary: 0.06 }];
  const MOSS: O = gentle ? { color: '#5c7e3a', top: '#94b05a', rough: 0.95, zen: 0.5, vary: 0.12 } : { color: '#3f5c32', top: '#6a8a4c', rough: 0.95, zen: 0.5, vary: 0.12 };
  const THORN: O = { color: '#2c1a14', top: '#8e3a28', rough: 0.55, zen: 0.3, vary: 0.04 };
  const GLOW: O = { color: gentle ? '#7fe6c6' : '#58dccb', rough: 0.3, glow: gentle ? 0.9 : 1.1, vary: 0 };
  const EYE: O = { color: gentle ? '#62d8c0' : '#3fc6bd', top: gentle ? '#9af0d8' : '#7ce8dc', rough: 0.3, glow: gentle ? 0.3 : 0.4, vary: 0 };
  const HOLLOW: O = { color: '#1a1512', rough: 0.9, zen: 0.05, vary: 0 };
  const lf = (i: number) => LEAF[i % 5 === 3 ? 2 : i % 2];
  const thorn = (bone: number, c: V3, dir: V3, len: number, r = 0.012) => { if (!gentle) stick(b, bone, G.cone(r, len, 5), c, dir, len * 0.4, THORN, 1, true); };

  // ── legs: roots that never quite reach the ground
  for (const sx of [1, -1] as Side[]) {
    const L = sx > 0 ? J.legL : J.legR, S = sx > 0 ? J.shinL : J.shinR, bl = sx > 0 ? B.legL : B.legR, bs = sx > 0 ? B.shinL : B.shinR;
    twist(b, bl, L, [S[0], S[1] + 0.006, S[2]], 0.021, 0.017, 0.013, 0.8, sx, BARK);
    b.ball(bs, S, [0.026, 0.024, 0.026], BARK_DK, undefined, 8);
    tube(b, bs, [[S[0], S[1], S[2]], [S[0] + sx * 0.006, 0.14, 0.012], [S[0] + sx * 0.004, 0.07, 0.02], [S[0], 0.03, 0.055], [S[0] - sx * 0.004, 0.035, 0.092]], (t) => 0.02 - 0.016 * t, BARK, 6, 4);
    tube(b, bs, [[S[0] + sx * 0.008, 0.11, 0.01], [S[0] + sx * 0.03, 0.075, 0.0], [S[0] + sx * 0.036, 0.04, 0.012]], (t) => 0.008 - 0.006 * t, BARK_DK, 5, 3);
    tube(b, bs, [[S[0] - sx * 0.004, 0.09, 0.012], [S[0] - sx * 0.02, 0.06, -0.012], [S[0] - sx * 0.016, 0.028, -0.02]], (t) => 0.007 - 0.005 * t, BARK_DK, 5, 3);
    leafAt(b, bs, [S[0] + sx * 0.012, S[1] - 0.01, 0.01], [sx * 0.8, -0.3, 0.5], 0.06, 0.036, lf(sx > 0 ? 0 : 1), 0.2);
  }
  // ── hips: a knot of root with a kilt of leaves and a tail of rootlets
  b.ball(B.hips, [0, 0.365, 0], [0.074, 0.058, 0.064], BARK, undefined, 12);
  for (let i = 0; i < 7; i++) { const a = (i / 7) * PI * 2 + 0.2; leafAt(b, B.hips, [sin(a) * 0.05, 0.385, cos(a) * 0.044], [sin(a) * 0.55, -0.82, cos(a) * 0.55], 0.1 + (i % 3) * 0.014, 0.058, lf(i + 1), 0.12, 0, [sin(a), 0.4, cos(a)]); }
  const tailSkin = (p: THREE.Vector3): [number, number, number, number] => { const t = clamp01((0.34 - p.y) / 0.2) * 0.85; return [B.hips, 1 - t, B.aux2, t]; };
  for (let i = 0; i < 3; i++) { const x = (i - 1) * 0.026; b.add(G.tube([[x, 0.345, -0.03], [x * 1.4, 0.27, -0.06 - i * 0.01], [x * 1.2 + 0.01, 0.19, -0.05 - (i % 2) * 0.03], [x * 2, 0.12 + i * 0.016, -0.075]], (t) => 0.012 - 0.0095 * t, 5, 4), { ...(i === 1 ? BARK : BARK_DK), skin: tailSkin }); }
  fur(b, B.hips, [-0.06, 0.39, -0.03], [0.036, 0.026, 0.036], 3, MOSS, 2);
  // ── torso: a twist of trunk with the seed-heart glowing in a hollow
  b.cap(B.spine, [0, 0.385, 0], [0, 0.47, 0], 0.058, 0.066, BARK, 12);
  b.ball(B.chest, [0, 0.528, 0.0], [0.092, 0.078, 0.078], BARK, undefined, 14);
  twist(b, B.spine, [0, 0.36, 0], [0, 0.5, 0], 0.016, 0.013, 0.078, 0.55, 0.4, BARK_DK, 3);
  const sd: V3 = [0, 0.528, 0.064];
  b.ball(B.chest, [sd[0], sd[1], sd[2] - 0.002], [0.047, 0.052, 0.026], HOLLOW, undefined, 12);
  b.ball(B.chest, [sd[0], sd[1], sd[2] + 0.012], [0.021, 0.029, 0.018], GLOW, undefined, 10);
  b.ball(B.chest, [sd[0] - 0.006, sd[1] + 0.01, sd[2] + 0.026], 0.006, { color: '#f2fffb', rough: 0.3, glow: 1.2, vary: 0 }, undefined, 6);
  b.geo(B.chest, G.torus(0.05, 0.011, 6, 14), [sd[0], sd[1], sd[2] + 0.004], BARK_DK, [0, 0, 0.3], [0.98, 1.08, 1]);
  tube(b, B.chest, [[-0.045, sd[1] + 0.04, sd[2] + 0.006], [-0.012, sd[1] + 0.008, sd[2] + 0.034], [0.04, sd[1] - 0.045, sd[2] + 0.008]], 0.006, BARK, 5, 3);
  tube(b, B.chest, [[0.046, sd[1] + 0.03, sd[2] + 0.006], [0.02, sd[1] - 0.004, sd[2] + 0.033], [-0.03, sd[1] - 0.05, sd[2] + 0.008]], 0.0055, BARK_DK, 5, 3);
  // ── leafy mantle in two tiers
  const mSkin = (p: THREE.Vector3): [number, number, number, number] => { const t = p.z < -0.02 ? clamp01((Math.hypot(p.x, p.z) - 0.08) / 0.1) * 0.6 : 0; return [B.chest, 1 - t, B.cape1, t]; };
  for (let i = 0; i < 9; i++) { const a = (i / 9) * PI * 2 + 0.35, front = cos(a) > 0.5; leafAt(b, B.chest, [sin(a) * 0.045, 0.6, cos(a) * 0.04 - 0.005], [sin(a) * 0.8, front ? -0.42 : -0.6, cos(a) * 0.8], front ? 0.1 : 0.15, 0.085, { ...lf(i), skin: mSkin }, 0.3); }
  for (let i = 0; i < 7; i++) { const a = (i / 7) * PI * 2; leafAt(b, B.chest, [sin(a) * 0.03, 0.622, cos(a) * 0.028 - 0.005], [sin(a) * 0.86, -0.22, cos(a) * 0.86], 0.09, 0.065, { ...lf(i + 2), skin: mSkin }, 0.28); }
  for (const sx of [1, -1]) { fur(b, B.chest, [sx * 0.105, 0.6, -0.01], [0.04, 0.03, 0.042], 5 + sx, MOSS, 2); thorn(B.chest, [sx * 0.12, 0.6, 0.0], [sx * 0.7, 0.7, 0.1], 0.07, 0.014); thorn(B.chest, [sx * 0.1, 0.6, -0.04], [sx * 0.5, 0.6, -0.6], 0.055); }
  for (let i = 0; i < 3; i++) thorn(i === 2 ? B.chest : B.spine, [0, 0.42 + i * 0.055, -0.06 - (i === 2 ? 0.012 : 0)], [0.1 * (i - 1), 0.45, -0.9], 0.05);
  // ── arms: twisted roots ending in twig fingers
  for (const sx of [1, -1] as Side[]) {
    const A = sx > 0 ? J.armL : J.armR, F = sx > 0 ? J.foreL : J.foreR, Hn = sx > 0 ? J.handL : J.handR, ba = sx > 0 ? B.armL : B.armR, bf = sx > 0 ? B.foreL : B.foreR, bh = sx > 0 ? B.handL : B.handR;
    b.ball(ba, A, 0.03, BARK_DK, undefined, 8);
    twist(b, ba, A, [F[0], F[1] + 0.004, F[2]], 0.018, 0.015, 0.011, 0.9, sx * 1.3, BARK);
    b.ball(bf, F, [0.024, 0.022, 0.024], BARK_DK, undefined, 8);
    twist(b, bf, F, [Hn[0], Hn[1] + 0.012, Hn[2]], 0.015, 0.0125, 0.009, 0.8, sx * 0.5, BARK);
    leafAt(b, bf, [F[0] + sx * 0.012, F[1] - 0.004, -0.008], [sx * 0.6, 0.3, -0.7], 0.065, 0.04, lf(sx > 0 ? 2 : 0), 0.2);
    thorn(bf, [F[0] + sx * 0.012, F[1] - 0.045, 0], [sx * 0.9, 0.35, -0.2], 0.05);
    thorn(bf, [F[0] + sx * 0.012, F[1] - 0.085, 0], [sx * 0.9, 0.3, 0.25], 0.04, 0.01);
    b.ball(bh, [Hn[0], Hn[1] - 0.006, Hn[2]], [0.022, 0.024, 0.022], BARK, undefined, 8);
    const fl = gentle ? 0.05 : 0.075;
    for (let i = 0; i < 3; i++) {
      const dx = (i - 1) * 0.02, dz = i === 1 ? 0.012 : -0.004;
      tube(b, bh, [[Hn[0] + dx * 0.5, Hn[1] - 0.016, Hn[2] + dz], [Hn[0] + dx * 1.2, Hn[1] - 0.016 - fl * 0.55, Hn[2] + dz + 0.012], [Hn[0] + dx * 1.3, Hn[1] - 0.016 - fl, Hn[2] + dz + 0.03]], (t) => 0.0095 - (gentle ? 0.004 : 0.008) * t, BARK_DK, 5, 3);
      if (gentle && i !== 1) b.ball(bh, [Hn[0] + dx * 1.3, Hn[1] - 0.018 - fl, Hn[2] + dz + 0.032], 0.0085, LEAF[1], undefined, 6);
    }
    tube(b, bh, [[Hn[0] - sx * 0.012, Hn[1] - 0.006, Hn[2] + 0.012], [Hn[0] - sx * 0.03, Hn[1] - 0.03, Hn[2] + 0.03]], (t) => 0.008 - 0.005 * t, BARK_DK, 5, 3);
  }
  // ── head: a hood of dark bark around a pale mask with lantern eyes
  const c = b.headC, H = B.head;
  const P = (x: number, y: number, z: number): V3 => [c[0] + x, c[1] + y, c[2] + z];
  b.cap(H, [0, J.head[1] - 0.03, 0], [0, J.head[1] + 0.03, 0.004], 0.03, 0.032, BARK_DK, 8);
  b.ball(H, P(0, 0.012, -0.022), [0.134, 0.13, 0.126], BARK, undefined, 18);
  b.ball(H, P(0, -0.004, 0.026), [0.116, 0.118, 0.104], MASK, undefined, 20);
  b.ball(H, P(0, -0.092, 0.052), [0.05, 0.04, 0.05], MASK, undefined, 10);                                                    // little chin
  b.geo(H, G.torus(0.118, 0.016, 6, 22), P(0, 0.0, 0.01), BARK_DK, [0.06, 0, 0], [1, 1.04, 1]);                               // hood rim
  for (const sx of [1, -1]) {
    const tilt = gentle ? sx * 0.12 : -sx * 0.34;
    b.ball(H, P(sx * 0.05, -0.01, 0.107), [0.04, gentle ? 0.045 : 0.042, 0.016], HOLLOW, [0, sx * 0.32, tilt], 12);
    b.ball(H, P(sx * 0.05, -0.011, 0.114), [0.031, gentle ? 0.037 : 0.032, 0.013], EYE, [0, sx * 0.32, tilt], 12);
    b.ball(H, P(sx * 0.052, -0.014, 0.123), [0.014, gentle ? 0.018 : 0.015, 0.007], { ...GLOW, color: '#b8fff2', glow: 0.75 }, [0, sx * 0.32, tilt], 8);
    b.ball(H, P(sx * 0.05 - 0.012, 0.004, 0.126), 0.006, { color: '#ffffff', rough: 0.3, glow: 0.6, vary: 0 }, undefined, 6);
    // twig brows carry the mood: knotted and low for the Thornling, lifted and anxious for the shy one
    if (gentle) tube(b, H, [P(sx * 0.02, 0.05, 0.118), P(sx * 0.05, 0.052, 0.112), P(sx * 0.085, 0.036, 0.094)], (t) => 0.008 - 0.004 * t, BARK_DK, 5, 3);
    else { tube(b, H, [P(sx * 0.012, 0.016, 0.128), P(sx * 0.05, 0.04, 0.118), P(sx * 0.098, 0.066, 0.09)], (t) => 0.0085 + 0.004 * t, BARK_DK, 5, 3); thorn(H, P(sx * 0.098, 0.066, 0.09), [sx * 0.6, 0.75, 0.2], 0.04, 0.009); }
    b.ball(H, P(sx * 0.074, -0.056, 0.088), [0.02, 0.012, 0.008], gentle ? { color: '#d99a86', rough: 0.7, zen: 0.1, vary: 0 } : LEAF[1], [0, sx * 0.6, sx * 0.3], 8);  // cheek mark
  }
  b.ball(H, P(0, -0.04, 0.128), [0.011, 0.009, 0.008], BARK, undefined, 6);                                                   // a knot for a nose
  if (gentle) b.ball(H, P(0, -0.072, 0.118), [0.011, 0.012, 0.006], { color: '#4a3526', rough: 0.6, zen: 0, vary: 0 }, undefined, 8);
  else tube(b, H, [P(-0.028, -0.082, 0.108), P(-0.012, -0.07, 0.117), P(0, -0.077, 0.118), P(0.012, -0.07, 0.117), P(0.028, -0.082, 0.108)], 0.0042, { color: '#2e2018', rough: 0.6, zen: 0, vary: 0 }, 4, 2);
  tube(b, H, [P(0.008, 0.108, 0.088), P(0.0, 0.07, 0.118), P(0.01, 0.045, 0.124)], 0.003, { color: '#6e6046', rough: 0.8, vary: 0 }, 4, 2);    // grain
  tube(b, H, [P(-0.06, 0.1, 0.07), P(-0.07, 0.07, 0.092)], 0.003, { color: '#6e6046', rough: 0.8, vary: 0 }, 4, 2);
  // ── crown: antler twigs, leaves and moss, swaying on the aux bone
  const cSkin = (p: THREE.Vector3): [number, number, number, number] => { const t = clamp01((p.y - c[1] - 0.1) / 0.22) * 0.7; return [H, 1 - t, B.aux, t]; };
  const CB: O = { ...BARK_DK, skin: cSkin };
  fur(b, H, P(0, 0.118, -0.03), [0.085, 0.04, 0.08], 9, MOSS, 4);
  for (const sx of [1, -1]) {
    const k = sx > 0 ? 1 : 0.86;
    const a0 = P(sx * 0.062, 0.1, -0.02), a1 = P(sx * 0.11, 0.165 * k, -0.034), a2 = P(sx * 0.138, 0.245 * k, -0.024), a3 = P(sx * 0.118, 0.31 * k, 0.0);
    b.add(G.tube([a0, a1, a2, a3], (t) => 0.019 - 0.014 * t, 6, 4), CB);
    b.add(G.tube([a1, P(sx * 0.176, 0.19 * k, -0.05), P(sx * 0.214, 0.25 * k, -0.04)], (t) => 0.012 - 0.008 * t, 5, 3), CB);
    b.add(G.tube([a2, P(sx * 0.1, 0.275 * k, -0.05), P(sx * 0.068, 0.315 * k, -0.046)], (t) => 0.009 - 0.006 * t, 5, 3), CB);
    leafAt(b, H, P(sx * 0.214, 0.25 * k, -0.04), [sx * 0.8, 0.5, 0.1], 0.075, 0.046, { ...lf(sx > 0 ? 3 : 1), skin: cSkin }, 0.2, 0, [0, 0.3, 1]);
    leafAt(b, H, a3, [sx * 0.2, 0.9, 0.3], 0.07, 0.042, { ...lf(sx > 0 ? 0 : 3), skin: cSkin }, 0.2, 0, [0, 0, 1]);
    leafAt(b, H, a2, [sx * 0.9, 0.2, 0.4], 0.06, 0.038, { ...lf(1), skin: cSkin }, 0.2, 0, [0, 0.4, 1]);
    leafAt(b, H, P(sx * 0.068, 0.315 * k, -0.046), [-sx * 0.5, 0.8, -0.2], 0.055, 0.034, { ...lf(4), skin: cSkin }, 0.2, 0, [0, 0, 1]);
    if (!gentle) { stick(b, H, G.cone(0.009, 0.04, 5), a1, [sx * 0.2, 0.6, 0.75], 0.022, { ...THORN, skin: cSkin }, 1, true); stick(b, H, G.cone(0.008, 0.036, 5), a2, [-sx * 0.8, 0.4, 0.4], 0.018, { ...THORN, skin: cSkin }, 1, true); }
    else b.add(G.sphere(0.011, 6, 5), { color: '#f3dbe4', top: '#fff2f6', rough: 0.6, vary: 0.02, pos: [a3[0] + sx * 0.004, a3[1] + 0.012, a3[2]], skin: cSkin });
  }
  for (let i = 0; i < 5; i++) { const a = PI + (i - 2) * 0.42; leafAt(b, H, P(sin(a) * 0.09, 0.07, cos(a) * 0.1 - 0.02), [sin(a) * 0.5, -0.75, cos(a) * 0.5], 0.12 + (i % 2) * 0.02, 0.066, { ...lf(i + 2), skin: (p) => { const t = clamp01((c[1] + 0.04 - p.y) / 0.12) * 0.5; return [H, 1 - t, B.aux, t]; } }, 0.16, 0, [sin(a), 0.5, cos(a)]); } // leaf-hair down the back
  for (let i = 0; i < 3; i++) { const a = (i - 1) * 0.55; leafAt(b, H, P(sin(a) * 0.05, 0.128, 0.03), [sin(a) * 0.6, 0.62, 0.5], 0.07, 0.044, { ...lf(i), skin: cSkin }, 0.3, 0, [0, 0.2, 1]); }
  if (gentle) { // one small flower tucked by the left antler
    const fc = P(0.082, 0.128, 0.05);
    for (let i = 0; i < 5; i++) { const a = (i / 5) * PI * 2; b.ball(H, [fc[0] + cos(a) * 0.02, fc[1] + sin(a) * 0.02, fc[2] + 0.002], [0.014, 0.014, 0.006], { color: '#f0d3de', top: '#fff0f5', rough: 0.6, vary: 0.02 }, [0.2, 0.3, a], 8); }
    b.ball(H, [fc[0], fc[1], fc[2] + 0.007], 0.0095, { color: '#f0c24a', rough: 0.5, glow: 0.3, vary: 0 }, undefined, 8);
  }
}

const SPIRIT_JOINTS = {
  hips: [0, 0.36, 0], spine: [0, 0.42, 0], chest: [0, 0.5, 0], head: [0, 0.62, 0],
  armL: [0.122, 0.585, 0], foreL: [0.148, 0.462, 0], handL: [0.158, 0.34, 0],
  armR: [-0.122, 0.585, 0], foreR: [-0.148, 0.462, 0], handR: [-0.158, 0.34, 0],
  legL: [0.052, 0.36, 0], shinL: [0.058, 0.222, 0], legR: [-0.052, 0.36, 0], shinR: [-0.058, 0.222, 0],
  cape1: [0, 0.6, -0.07], cape2: [0, 0.44, -0.12], aux: [0, 1.0, -0.02], aux2: [0, 0.35, -0.04],
} satisfies Partial<Record<keyof typeof B, V3>>;

// ───────────────────────── The Stonebound Sentinel, Last Keeper of the Lantern ─────────────────────────
const GRAN: O = { color: '#646873', top: '#989ca6', rough: 0.9, flat: true, zen: 0.5, ao: 0.28, vary: 0.1 };
const GRAN_DK: O = { color: '#474b56', top: '#6b6f7a', rough: 0.92, flat: true, zen: 0.5, ao: 0.28, vary: 0.1 };
const GRAN_LT: O = { color: '#7c7f88', top: '#b2b4ba', rough: 0.88, flat: true, zen: 0.5, ao: 0.22, vary: 0.08 };
const OLDBRASS: O = { color: '#6a5730', top: '#a58e50', metal: 0.72, rough: 0.5, zen: 0.45, vary: 0.05 };
const OLDBRASS_DK: O = { color: '#4a3e24', top: '#75643a', metal: 0.68, rough: 0.55, zen: 0.4, vary: 0.05 };
const SEAM: O = { color: '#9670f2', rough: 0.4, glow: 1.3, vary: 0 };
const SEAM_HOT: O = { color: '#b9a0ff', rough: 0.4, glow: 1.5, vary: 0 };
const CORE: O = { color: '#dccdff', rough: 0.3, glow: 2.2, vary: 0 };
const CRACK: O = { color: '#25272e', rough: 0.95, zen: 0.05, vary: 0 };
const STMOSS: O = { color: '#4a6436', top: '#7c9450', rough: 0.95, zen: 0.5, vary: 0.12 };
const BANNER: O = { color: '#3d3358', top: '#5f5284', rough: 0.82, zen: 0.5, ao: 0.3, vary: 0.07 };

function sentinel(b: MiniBuilder): void {
  const J = b.J;
  let seed = 1;
  /** a hewn granite block; `tp` tapers x/z from bottom (tp[0]) to top (tp[1]) */
  const blk = (bone: number, c: V3, size: V3, o: O = GRAN, rot?: V3, tp?: [number, number], chip = 0.011): void => {
    let g = block(size[0], size[1], size[2], seed++ * 1.37, chip, Math.min(0.02, size[0] * 0.16, size[1] * 0.16, size[2] * 0.16));
    if (tp) g = taper(g, (t) => tp[0] + (tp[1] - tp[0]) * t);
    b.geo(bone, g, c, o, rot);
  };
  const band = (bone: number, c: V3, size: V3, rot?: V3, o: O = OLDBRASS): void => { bx(b, bone, c, size, o, rot, 0.006); };
  const stud = (bone: number, c: V3, r = 0.014): void => { b.ball(bone, c, r, OLDBRASS, undefined, 6); };
  const crack = (bone: number, pts: V3[]): void => tube(b, bone, pts, 0.0038, CRACK, 4, 2);
  const moss = (bone: number, c: V3, r: V3, sd: number): void => fur(b, bone, c, r, sd, STMOSS, 3);

  // ── legs: pillars
  for (const sx of [1, -1] as Side[]) {
    const L = sx > 0 ? J.legL : J.legR, S = sx > 0 ? J.shinL : J.shinR, bl = sx > 0 ? B.legL : B.legR, bs = sx > 0 ? B.shinL : B.shinR;
    blk(bl, [L[0] + sx * 0.006, 0.305, 0], [0.15, 0.155, 0.16], GRAN, [0, sx * 0.08, 0], [0.9, 1.04]);
    band(bl, [L[0] + sx * 0.006, 0.345, 0], [0.166, 0.026, 0.172], [0, sx * 0.08, 0]);
    b.geo(bs, G.stone(21 + sx, 0.125, 0.1, 0.13, 1, 0.12), S, GRAN_DK);                                                          // knee joint
    b.geo(bs, G.torus(0.061, 0.0042, 4, 12), [S[0], S[1] + 0.006, S[2]], SEAM, [PI / 2, 0, 0], [1, 1.04, 1]);
    blk(bs, [S[0], S[1] + 0.004, 0.07], [0.1, 0.085, 0.05], GRAN_LT, [0.1, 0, 0]);                                              // kneecap
    stud(bs, [S[0], S[1] + 0.008, 0.098], 0.017);
    blk(bs, [S[0], 0.126, 0.004], [0.15, 0.13, 0.165], GRAN_DK, [0, sx * 0.05, 0], [1.14, 0.9]);
    band(bs, [S[0], 0.09, 0.004], [0.176, 0.026, 0.19], [0, sx * 0.05, 0]);
    blk(bs, [S[0], 0.034, 0.03], [0.19, 0.068, 0.25], GRAN, [0, sx * 0.05, 0]);
    for (let i = -1; i <= 1; i++) blk(bs, [S[0] + i * 0.062, 0.028, 0.165], [0.056, 0.05, 0.05], GRAN_LT, [0, i * 0.12, 0], undefined, 0.006);
    band(bs, [S[0], 0.064, 0.08], [0.196, 0.02, 0.05], [0.1, sx * 0.05, 0], OLDBRASS_DK);
    // a rune on the shin
    bx(b, bs, [S[0], 0.145, 0.086], [0.005, 0.05, 0.007], SEAM, undefined, 0.002);
    bx(b, bs, [S[0] + 0.012, 0.158, 0.085], [0.024, 0.005, 0.007], SEAM, [0, 0, 0.6], 0.002);
    crack(bl, [[L[0] + sx * 0.05, 0.37, 0.084], [L[0] + sx * 0.03, 0.33, 0.086], [L[0] + sx * 0.045, 0.3, 0.086], [L[0] + sx * 0.02, 0.26, 0.084]]);
  }
  moss(B.shinL, [J.shinL[0] + 0.03, 0.072, 0.1], [0.06, 0.02, 0.05], 2);
  moss(B.shinR, [J.shinR[0] - 0.05, 0.072, -0.03], [0.05, 0.02, 0.06], 5);
  // ── pelvis, belt, the tablet of the oath
  blk(B.hips, [0, 0.405, 0], [0.3, 0.1, 0.2], GRAN_DK, undefined, [0.9, 1.02]);
  band(B.hips, [0, 0.432, 0], [0.318, 0.034, 0.218]);
  for (const sx of [1, -1]) stud(B.hips, [sx * 0.1, 0.432, 0.112]);
  blk(B.hips, [0, 0.335, 0.108], [0.118, 0.175, 0.036], GRAN_LT, [0.08, 0, 0], [0.8, 1.02], 0.007);
  band(B.hips, [0, 0.41, 0.118], [0.13, 0.03, 0.03], [0.08, 0, 0]);
  bx(b, B.hips, [0, 0.318, 0.127], [0.005, 0.07, 0.006], SEAM, [0.08, 0, 0], 0.002);
  for (let i = 0; i < 4; i++) { const a = PI / 4 + i * PI / 2; bx(b, B.hips, [cos(a) * 0.017, 0.384 + sin(a) * 0.017, 0.133 + sin(a) * 0.0014], [0.03, 0.005, 0.006], SEAM, [0.08, 0, a + PI / 2], 0.002); }
  // a length of broken chain at the hip, trailing on the aux2 bone
  const chSkin = (p: THREE.Vector3): [number, number, number, number] => { const t = clamp01((0.41 - p.y) / 0.16) * 0.85; return [B.hips, 1 - t, B.aux2, t]; };
  for (let i = 0; i < 5; i++) b.add(G.torus(0.02, 0.0065, 5, 10), { ...OLDBRASS_DK, pos: [-0.166, 0.405 - i * 0.032, -0.03], rot: [0, i % 2 ? PI / 2 : 0.2, 0], skin: chSkin });
  // ── waist: a narrow block floating on the violet fire inside
  bx(b, B.spine, [0, 0.482, 0], [0.2, 0.08, 0.14], SEAM, undefined, 0.006);
  blk(B.spine, [0, 0.482, 0], [0.235, 0.07, 0.17], GRAN);
  // ── chest: one great keystone with a rune-carved plate and the core
  blk(B.chest, [0, 0.632, -0.005], [0.42, 0.215, 0.25], GRAN, undefined, [0.72, 1.0], 0.012);
  blk(B.chest, [0, 0.69, -0.115], [0.3, 0.15, 0.1], GRAN_DK, [-0.15, 0, 0]);                                                    // back hump
  blk(B.chest, [0, 0.64, 0.118], [0.235, 0.17, 0.034], GRAN_LT, [-0.04, 0, 0], [0.82, 1.0], 0.007);
  const core: V3 = [0, 0.645, 0.134];
  b.cyl(B.chest, core, 0.058, 0.058, 0.02, OLDBRASS, [PI / 2, 0, 0], 8);
  b.geo(B.chest, G.torus(0.056, 0.012, 5, 8), [core[0], core[1], core[2] + 0.008], OLDBRASS, [0, 0, PI / 8]);
  b.cyl(B.chest, [core[0], core[1], core[2] + 0.008], 0.043, 0.043, 0.012, { color: '#3a2f5c', rough: 0.6, zen: 0.1, vary: 0 }, [PI / 2, 0, 0], 8);
  b.ball(B.chest, [core[0], core[1], core[2] + 0.01], [0.021, 0.021, 0.012], CORE, undefined, 12);
  for (let i = 0; i < 4; i++) { const a = PI / 4 + i * PI / 2; stud(B.chest, [core[0] + cos(a) * 0.058, core[1] + sin(a) * 0.058, core[2] + 0.016], 0.009); }
  // rune seams running out from the core
  for (const sx of [1, -1]) {
    bx(b, B.chest, [sx * 0.088, 0.645, 0.137], [0.04, 0.0048, 0.006], SEAM_HOT, undefined, 0.002);
    bx(b, B.chest, [sx * 0.104, 0.662, 0.137], [0.0048, 0.034, 0.006], SEAM, undefined, 0.002);
    bx(b, B.chest, [sx * 0.05, 0.585, 0.134], [0.0048, 0.04, 0.006], SEAM, [0, 0, sx * 0.5], 0.002);
    bx(b, B.chest, [sx * 0.048, 0.706, 0.137], [0.03, 0.0048, 0.006], SEAM, [0, 0, sx * 0.6], 0.002);
    // tarnished brass straps binding the keystone
    band(B.chest, [sx * 0.158, 0.636, 0.118], [0.036, 0.235, 0.02], [0.02, 0, sx * 0.3]);
    band(B.chest, [sx * 0.165, 0.636, -0.128], [0.036, 0.235, 0.02], [-0.02, 0, sx * 0.3], OLDBRASS_DK);
    stud(B.chest, [sx * 0.186, 0.72, 0.13]); stud(B.chest, [sx * 0.128, 0.552, 0.118]);
    // collar stones: the head sits low between them, like a helm in a gorget
    blk(B.chest, [sx * 0.118, 0.768, -0.012], [0.1, 0.075, 0.2], GRAN_DK, [0, 0, -sx * 0.22]);
    bx(b, B.chest, [sx * 0.203, 0.632, 0.0], [0.008, 0.0055, 0.2], SEAM, [0, 0, sx * 0.28], 0.002);                                // side seams
  }
  blk(B.chest, [0, 0.775, -0.1], [0.2, 0.08, 0.07], GRAN);
  bx(b, B.chest, [0, 0.528, 0.092], [0.2, 0.0055, 0.008], SEAM, undefined, 0.002);
  crack(B.chest, [[0.07, 0.72, 0.136], [0.085, 0.69, 0.138], [0.075, 0.665, 0.139], [0.094, 0.63, 0.137]]);
  crack(B.chest, [[-0.14, 0.74, -0.145], [-0.1, 0.7, -0.165], [-0.115, 0.66, -0.168], [-0.07, 0.63, -0.166]]);
  moss(B.chest, [0.09, 0.772, -0.13], [0.07, 0.022, 0.05], 3);
  moss(B.chest, [-0.14, 0.806, -0.02], [0.045, 0.02, 0.07], 7);
  // ── the lantern-yoke: a broken brass halo that once carried the light
  const hy: V3 = [0, 0.83, -0.125];
  b.geo(B.chest, G.torus(0.148, 0.0125, 6, 20, PI * 1.02), hy, OLDBRASS, [0.08, 0, -0.12]);
  b.geo(B.chest, G.torus(0.148, 0.0125, 6, 6, PI * 0.2), hy, OLDBRASS_DK, [0.08, 0, PI * 1.02 + 0.2]);
  for (let i = 0; i < 5; i++) { const a = -0.12 + 0.2 + i * 0.68; stick(b, B.chest, G.cone(0.012, 0.05, 4), [hy[0] + cos(a) * 0.148, hy[1] + sin(a) * 0.148, hy[2] - sin(a) * 0.012], [cos(a), sin(a), 0], 0.03, OLDBRASS, 1, true); }
  b.cap(B.chest, [0.1, 0.76, -0.13], [0.135, 0.8, -0.128], 0.014, 0.012, OLDBRASS_DK, 6);
  b.cap(B.chest, [-0.1, 0.76, -0.13], [-0.135, 0.79, -0.128], 0.014, 0.012, OLDBRASS_DK, 6);
  // ── head: a small helm-block with sorrowing eyes
  const hd: V3 = [J.head[0], J.head[1] + 0.058, J.head[2] + 0.016], H = B.head;
  const P = (x: number, y: number, z: number): V3 => [hd[0] + x, hd[1] + y, hd[2] + z];
  blk(H, hd, [0.15, 0.135, 0.155], GRAN_LT, undefined, [1.04, 0.84], 0.008);
  blk(H, P(0, 0.03, 0.07), [0.158, 0.034, 0.045], GRAN_DK, [0.2, 0, 0], undefined, 0.006);                                     // brow
  bx(b, H, P(0, -0.002, 0.074), [0.118, 0.036, 0.012], CRACK, undefined, 0.004);                                               // visor shadow
  for (const sx of [1, -1]) {
    bx(b, H, P(sx * 0.031, -0.003, 0.08), [0.04, 0.01, 0.008], SEAM_HOT, [0, 0, -sx * 0.3], 0.003);                          // eyes, outer corners lowered
    bx(b, H, P(sx * 0.079, -0.02, 0.03), [0.014, 0.075, 0.08], OLDBRASS, [0, 0, -sx * 0.06], 0.006);                             // cheek plates
    stud(H, P(sx * 0.088, 0.0, 0.05), 0.008);
  }
  blk(H, P(0, -0.046, 0.066), [0.098, 0.05, 0.04], GRAN, [-0.12, 0, 0], [0.8, 1.0], 0.005);                                     // jaw guard
  for (let i = -1; i <= 1; i++) bx(b, H, P(i * 0.026, -0.046, 0.088), [0.006, 0.034, 0.006], CRACK, [-0.12, 0, 0], 0.002);     // breath slots
  band(H, P(0, 0.052, 0), [0.15, 0.02, 0.152]);
  bx(b, H, P(0, 0.076, -0.01), [0.02, 0.036, 0.11], OLDBRASS, [-0.1, 0, 0], 0.006);
  bx(b, H, P(0, 0.066, 0.068), [0.03, 0.03, 0.016], OLDBRASS, [0, 0, PI / 4], 0.004);
  tube(b, H, [P(0.04, -0.012, 0.08), P(0.046, -0.03, 0.081), P(0.04, -0.045, 0.086), P(0.048, -0.064, 0.084)], 0.0024, SEAM, 4, 2);     // a crack below the left eye, leaking light like a tear
  moss(H, P(-0.03, 0.068, -0.04), [0.04, 0.016, 0.04], 4);
  // ── arms: boulders for shoulders, pillars for forearms, fists like quarried stone
  for (const sx of [1, -1] as Side[]) {
    const A = sx > 0 ? J.armL : J.armR, F = sx > 0 ? J.foreL : J.foreR, Hn = sx > 0 ? J.handL : J.handR, ba = sx > 0 ? B.armL : B.armR, bf = sx > 0 ? B.foreL : B.foreR, bh = sx > 0 ? B.handL : B.handR;
    b.geo(ba, G.stone(sx > 0 ? 3 : 8, 0.28, 0.245, 0.275, 1, 0.16), [A[0] + sx * 0.022, A[1] + 0.018, 0], GRAN);
    b.geo(ba, G.torus(0.126, 0.014, 5, 12, PI), [A[0] + sx * 0.075, A[1] + 0.012, 0], OLDBRASS, [0, PI / 2, 0], [1.04, 0.96, 1]);      // strap over the boulder
    for (const dz of [-0.128, 0.128]) stud(ba, [A[0] + sx * 0.075, A[1] + 0.02, dz], 0.018);
    blk(ba, [A[0] + sx * 0.04, A[1] + 0.112, 0], [0.15, 0.04, 0.17], GRAN_LT, [0, 0, -sx * 0.16], undefined, 0.008);              // cap-stone
    blk(ba, [(A[0] + F[0]) / 2 + sx * 0.004, 0.585, 0], [0.122, 0.115, 0.128], GRAN_DK);
    b.geo(bf, G.stone(31 + sx, 0.112, 0.1, 0.116, 1, 0.12), F, GRAN_DK);                                                         // elbow joint
    b.geo(bf, G.torus(0.054, 0.004, 4, 12), [F[0], F[1] + 0.004, F[2]], SEAM, [PI / 2, 0, 0]);
    blk(bf, [F[0] + sx * 0.006, 0.405, 0], [0.165, 0.185, 0.175], GRAN, [0, sx * 0.06, 0], [1.14, 0.86]);
    band(bf, [F[0] + sx * 0.006, 0.455, 0], [0.168, 0.028, 0.178], [0, sx * 0.06, 0]);
    band(bf, [F[0] + sx * 0.006, 0.345, 0], [0.196, 0.03, 0.206], [0, sx * 0.06, 0]);
    const ox = F[0] + sx * 0.094;
    bx(b, bf, [ox, 0.402, 0.0], [0.007, 0.06, 0.005], SEAM, [0, 0, -sx * 0.06], 0.002);
    bx(b, bf, [ox, 0.416, 0.016], [0.007, 0.005, 0.03], SEAM, [0.5, 0, -sx * 0.06], 0.002);
    bx(b, bf, [ox, 0.388, -0.014], [0.007, 0.005, 0.026], SEAM, [-0.5, 0, -sx * 0.06], 0.002);
    b.geo(bh, G.stone(sx > 0 ? 12 : 17, 0.2, 0.175, 0.215, 1, 0.14), [Hn[0], Hn[1] - 0.05, 0.012], GRAN_DK);
    for (let i = 0; i < 4; i++) blk(bh, [Hn[0] + (i - 1.5) * 0.047, Hn[1] - 0.098, 0.088], [0.043, 0.056, 0.056], GRAN, [0.2, 0, 0], undefined, 0.005);
    blk(bh, [Hn[0] - sx * 0.088, Hn[1] - 0.05, 0.06], [0.05, 0.07, 0.07], GRAN_LT, [0, sx * 0.3, 0], undefined, 0.005);            // thumb
    band(bh, [Hn[0], Hn[1] - 0.012, 0.008], [0.2, 0.026, 0.21], undefined, OLDBRASS_DK);
    crack(ba, [[A[0] + sx * 0.1, A[1] + 0.08, 0.105], [A[0] + sx * 0.085, A[1] + 0.04, 0.128], [A[0] + sx * 0.1, A[1], 0.13], [A[0] + sx * 0.08, A[1] - 0.04, 0.122]]);
  }
  moss(B.armL, [J.armL[0] + 0.07, J.armL[1] + 0.135, -0.04], [0.06, 0.022, 0.06], 1);
  moss(B.armR, [J.armR[0] - 0.02, J.armR[1] + 0.14, 0.04], [0.05, 0.02, 0.05], 6);
  moss(B.foreL, [J.foreL[0] + 0.03, 0.475, -0.07], [0.05, 0.02, 0.04], 8);
  // a shackle and its broken chain on the right forearm
  for (let i = 0; i < 4; i++) b.geo(B.foreR, G.torus(0.021, 0.007, 5, 10), [J.foreR[0] - 0.112, 0.34 - i * 0.034, 0.03], OLDBRASS_DK, [0, i % 2 ? PI / 2 : 0.15, 0]);
  // ── the vigil's banners, torn, hung from a brass rod across the back
  band(B.chest, [0, 0.755, -0.172], [0.36, 0.022, 0.022]);
  for (const sx of [1, -1]) b.ball(B.chest, [sx * 0.186, 0.755, -0.172], 0.018, OLDBRASS, undefined, 8);
  const c1 = J.cape1[1], c2 = J.cape2[1];
  const banSkin = (p: THREE.Vector3): [number, number, number, number] => {
    if (p.y >= c1) return [B.chest, 1, B.cape1, 0];
    if (p.y >= c2) { const t = (c1 - p.y) / (c1 - c2); return [B.chest, Math.max(0, 0.5 - t), B.cape1, 0.5 + t]; }
    const t = clamp01((c2 - p.y) / 0.2); return [B.cape1, 1 - t * 0.85, B.cape2, t * 0.85];
  };
  strip(b, { x: 0.092, w0: 0.125, w1: 0.105, rag: 0.07, seed: 3.1, yaw: PI, thick: 0.014, path: (t) => [0.752 - t * 0.5, 0.176 + 0.07 * t] }, { ...BANNER, skin: banSkin });
  strip(b, { x: -0.092, w0: 0.125, w1: 0.09, rag: 0.08, seed: 6.4, yaw: PI, thick: 0.014, path: (t) => [0.752 - t * 0.3, 0.176 + 0.04 * t] }, { ...BANNER, color: '#352c4e', skin: banSkin });
  b.add(rb(0.05, 0.05, 0.008, 0.003), { ...OLDBRASS, pos: [0.092, 0.6, -0.212], rot: [0.14, 0, PI / 4], skin: banSkin });        // the lantern lozenge, in brass thread
  b.add(rb(0.008, 0.07, 0.008, 0.003), { ...OLDBRASS, pos: [0.092, 0.52, -0.224], rot: [0.14, 0, 0], skin: banSkin });
}

const SENTINEL_JOINTS = {
  hips: [0, 0.39, 0], spine: [0, 0.455, 0], chest: [0, 0.55, 0], head: [0, 0.755, 0.03],
  armL: [0.25, 0.7, 0], foreL: [0.285, 0.5, 0], handL: [0.295, 0.31, 0],
  armR: [-0.25, 0.7, 0], foreR: [-0.285, 0.5, 0], handR: [-0.295, 0.31, 0],
  legL: [0.115, 0.39, 0], shinL: [0.125, 0.21, 0], legR: [-0.115, 0.39, 0], shinR: [-0.125, 0.21, 0],
  cape1: [0, 0.7, -0.17], cape2: [0, 0.46, -0.22], aux2: [0, 0.39, -0.1],
} satisfies Partial<Record<keyof typeof B, V3>>;

const GOBLIN_JOINTS = {
  hips: [0, 0.3, 0], spine: [0, 0.355, 0], chest: [0, 0.435, 0], head: [0, 0.572, 0.008],
  armL: [0.15, 0.535, 0], foreL: [0.176, 0.39, 0], handL: [0.186, 0.25, 0],
  armR: [-0.15, 0.535, 0], foreR: [-0.176, 0.39, 0], handR: [-0.186, 0.25, 0],
  legL: [0.082, 0.3, 0], shinL: [0.118, 0.168, 0.012], legR: [-0.082, 0.3, 0], shinR: [-0.118, 0.168, 0.012],
  cape1: [0, 0.56, -0.1], cape2: [0, 0.34, -0.15], aux: [0, 0.93, -0.02], aux2: [0, 0.3, -0.1],
} satisfies Partial<Record<keyof typeof B, V3>>;

export const ENEMY_MINIS: MiniSpec[] = [
  { id: 'goblin', scale: 0.7, base: 'enemy', scenic: 'grass', style: { stance: 'goblin', heavy: 0.05, nervous: 0.9 }, joints: GOBLIN_JOINTS, build: goblin, muzzle: { bone: B.handR, offset: [0, -0.03, 0.3] } },
  { id: 'goblin_chief', scale: 0.84, base: 'enemy', scenic: 'grass', style: { stance: 'chief', heavy: 0.45, nervous: 0.4 }, joints: CHIEF_JOINTS, build: chief, muzzle: { bone: B.handR, offset: [0, -0.03, 0.36] } },
  { id: 'skeleton', scale: 0.92, base: 'enemy', scenic: 'stone', style: { stance: 'skeleton', heavy: 0.5, shield: true }, build: skeleton, light: { bone: B.head, offset: [0, 0.12, 0.12], color: '#62e0cc', intensity: 0.16, distance: 1.1 }, muzzle: { bone: B.handR, offset: [0, -0.03, 0.4] } },
  { id: 'spirit', scale: 0.7, base: 'spirit', scenic: 'moss', style: { stance: 'spirit', float: 0.12, heavy: 0.05 }, joints: SPIRIT_JOINTS, build: (b) => sprite(b, false), light: { bone: B.chest, offset: [0, -0.08, 0.32], color: '#7fe8c8', intensity: 0.45, distance: 1.8 }, muzzle: { bone: B.handR, offset: [0, -0.06, 0.04] } },
  { id: 'forest_spirit', scale: 0.66, base: 'spirit', scenic: 'moss', style: { stance: 'spirit', float: 0.12, heavy: 0.05, nervous: 0.5 }, joints: SPIRIT_JOINTS, build: (b) => sprite(b, true), light: { bone: B.chest, offset: [0, -0.08, 0.32], color: '#a4f7de', intensity: 0.36, distance: 1.7 }, muzzle: { bone: B.handR, offset: [0, -0.06, 0.04] } },
  { id: 'sentinel', scale: 1.75, base: 'boss', baseRadius: 0.78, scenic: 'stone', style: { stance: 'sentinel', heavy: 1 }, joints: SENTINEL_JOINTS, build: sentinel, light: { bone: B.chest, offset: [0, 0.095, 0.1], color: '#b48cff', intensity: 1.6, distance: 4 }, muzzle: { bone: B.chest, offset: [0, 0.095, 0.18] } },
];
