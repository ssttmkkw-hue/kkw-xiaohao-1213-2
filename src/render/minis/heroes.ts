import * as THREE from 'three';
import { G, displace, type V3 } from '../kit/geo';
import { B } from './rig';
import type { MiniSpec } from './mini';
import type { MiniBuilder, Side } from './parts';

const STEEL = { color: '#8f99aa', top: '#cfd6e0', metal: 0.7, rough: 0.46, zen: 0.5, vary: 0.03 };
const STEEL_DK = { color: '#566070', top: '#8a94a4', metal: 0.65, rough: 0.5, zen: 0.4, vary: 0.03 };
const GOLD = { color: '#b0822f', top: '#e8c670', metal: 0.8, rough: 0.42, zen: 0.45, vary: 0.02 };
const MAIL = { color: '#3b4252', top: '#566074', metal: 0.4, rough: 0.6, zen: 0.4, vary: 0.06 };
const LEATHER = { color: '#5a3a24', top: '#7a5234', rough: 0.7, zen: 0.4, vary: 0.05 };
const SKIN = '#e6b48e';

/** heater-shield outline, pointing down */
function heater(w: number, h: number): [number, number][] {
  const pts: [number, number][] = [[-w / 2, h * 0.5], [-w / 2, h * 0.05]];
  for (let i = 1; i <= 6; i++) { const t = i / 6; pts.push([-w / 2 * Math.cos(t * Math.PI / 2), h * 0.05 - (h * 0.55) * Math.sin(t * Math.PI / 2)]); }
  for (let i = 5; i >= 0; i--) { const t = i / 6; pts.push([w / 2 * Math.cos(t * Math.PI / 2), h * 0.05 - (h * 0.55) * Math.sin(t * Math.PI / 2)]); }
  pts.push([w / 2, h * 0.5]);
  return pts.reverse();
}
/** sword blade outline along +y */
function bladeOutline(len: number, w: number): [number, number][] {
  return [[-w / 2, 0], [w / 2, 0], [w * 0.42, len * 0.8], [0, len], [-w * 0.42, len * 0.8]];
}

// ───────────────────────── Ser Garrick, the Dawnshield Knight ─────────────────────────
function knight(b: MiniBuilder): void {
  const J = b.J, BLUE = { color: '#27407f', top: '#4f72c4', rough: 0.7, zen: 0.5, vary: 0.04 };
  for (const sx of [1, -1] as Side[]) {
    const L = sx > 0 ? J.legL : J.legR, S = sx > 0 ? J.shinL : J.shinR, bl = sx > 0 ? B.legL : B.legR, bs = sx > 0 ? B.shinL : B.shinR;
    b.leg(sx, { upper: MAIL, lower: STEEL, foot: STEEL, ra: 0.064, rb: 0.052, rc: 0.046, footLen: 0.16, footW: 0.09 });
    b.cap(bl, [L[0] + sx * 0.008, 0.365, 0.016], [S[0] + sx * 0.006, 0.26, 0.018], 0.062, 0.054, STEEL);          // cuisse
    b.ball(bs, [S[0], S[1] + 0.005, 0.022], [0.052, 0.056, 0.05], STEEL);                                          // knee cop
    b.ball(bs, [S[0], S[1] + 0.005, 0.068], 0.017, GOLD, undefined, 8);
    b.ring(bs, [S[0], 0.185, 0.002], 0.052, 0.009, GOLD);
    b.ball(bs, [S[0], 0.036, 0.105], [0.044, 0.034, 0.04], STEEL, undefined, 8);                                   // toe cap
    b.box(bs, [S[0], 0.012, 0.03], [0.096, 0.02, 0.17], STEEL_DK, undefined, 0.008);                               // sole
    const A = sx > 0 ? J.armL : J.armR, F = sx > 0 ? J.foreL : J.foreR, Hn = sx > 0 ? J.handL : J.handR, ba = sx > 0 ? B.armL : B.armR, bf = sx > 0 ? B.foreL : B.foreR;
    b.arm(sx, { upper: MAIL, lower: STEEL, hand: STEEL_DK, ra: 0.052, rb: 0.047, rc: 0.043, fist: 1.08 });
    b.ball(bf, [F[0] + sx * 0.012, F[1], -0.006], [0.046, 0.05, 0.05], STEEL);                                     // elbow cop
    b.ring(bf, [Hn[0], Hn[1] + 0.03, 0], 0.044, 0.008, GOLD);
    b.cap(ba, [A[0] + sx * 0.004, A[1] - 0.05, 0], [F[0], F[1] + 0.03, 0], 0.056, 0.05, STEEL_DK);                // rerebrace
    // pauldrons: two lames + gold rim, riding on the chest so they never fold under the arm
    b.ball(B.chest, [sx * 0.178, 0.7, 0], [0.09, 0.062, 0.092], STEEL, [0, 0, -sx * 0.35]);
    b.ball(B.chest, [sx * 0.2, 0.668, 0], [0.074, 0.05, 0.084], STEEL_DK, [0, 0, -sx * 0.6]);
    b.ring(B.chest, [sx * 0.168, 0.692, 0], 0.088, 0.0085, GOLD, [Math.PI / 2, 0, 0], [0.98, 1.02, 0.5]);
    b.ball(B.chest, [sx * 0.185, 0.735, 0.03], 0.014, GOLD, undefined, 8);
  }
  // hips, belt, tassets
  b.ball(B.hips, [0, 0.415, 0], [0.118, 0.075, 0.09], MAIL);
  b.cyl(B.hips, [0, 0.452, 0], 0.116, 0.12, 0.04, LEATHER, undefined, 18);
  b.box(B.hips, [0, 0.452, 0.118], [0.05, 0.046, 0.016], GOLD, undefined, 0.008);
  for (let i = 0; i < 7; i++) {
    const a = (i - 3) * 0.5, x = Math.sin(a) * 0.118, z = Math.cos(a) * 0.105;
    if (i === 3) continue;
    b.box(B.hips, [x, 0.385, z], [0.066, 0.115, 0.018], STEEL, [0.22 * Math.cos(a), a, 0], 0.012);
    b.box(B.hips, [x * 1.04, 0.334, z * 1.06], [0.068, 0.014, 0.02], GOLD, [0.22 * Math.cos(a), a, 0], 0.006);
  }
  b.box(B.hips, [0, 0.345, 0.118], [0.08, 0.2, 0.014], BLUE, [0.1, 0, 0], 0.006);                                  // tabard tail
  b.box(B.hips, [0, 0.252, 0.128], [0.082, 0.016, 0.016], GOLD, [0.1, 0, 0], 0.005);
  // torso
  b.cap(B.spine, [0, 0.44, 0], [0, 0.54, 0], 0.104, 0.118, MAIL, 14);
  b.ball(B.chest, [0, 0.6, 0.012], [0.142, 0.108, 0.108], STEEL, undefined, 18);
  b.ball(B.chest, [0, 0.555, 0.016], [0.126, 0.07, 0.1], STEEL_DK, undefined, 16);
  b.ring(B.chest, [0, 0.535, 0.008], 0.117, 0.0095, GOLD, [Math.PI / 2, 0, 0], [1.02, 0.86, 1]);
  b.box(B.chest, [0, 0.605, 0.112], [0.1, 0.12, 0.02], BLUE, [-0.12, 0, 0], 0.01);                                 // tabard chest
  b.cyl(B.chest, [0, 0.612, 0.128], 0.03, 0.03, 0.012, GOLD, [Math.PI / 2 - 0.12, 0, 0], 12);                      // dawn sigil
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; b.box(B.chest, [Math.cos(a) * 0.042, 0.612 + Math.sin(a) * 0.042, 0.126 - Math.sin(a) * 0.005], [0.016, 0.007, 0.008], GOLD, [-0.12, 0, a], 0.003); }
  b.cyl(B.chest, [0, 0.69, 0.002], 0.066, 0.082, 0.045, STEEL, undefined, 14);                                     // gorget
  b.ring(B.chest, [0, 0.712, 0.002], 0.066, 0.007, GOLD);
  // head: weathered face in an open sallet
  const c = b.head({ skin: SKIN, eye: '#3f5d8a', brow: '#5a3c26', mouth: 'line', browTilt: -0.2, blush: '#d99a80', jaw: 1.06 });
  b.ball(B.head, [c[0], c[1] - 0.075, c[2] + 0.03], [0.09, 0.06, 0.085], { color: '#5a3c26', rough: 0.85, zen: 0.3, vary: 0.08 }); // beard
  b.box(B.head, [c[0], c[1] - 0.058, c[2] + 0.112], [0.06, 0.016, 0.02], { color: '#5a3c26', rough: 0.85 }, [0.2, 0, 0], 0.007);   // moustache
  const helm = new THREE.SphereGeometry(0.139, 20, 12, 0, Math.PI * 2, 0, 1.72);
  b.geo(B.head, helm, [c[0], c[1] + 0.012, c[2] - 0.014], STEEL, [-0.3, 0, 0]);
  b.geo(B.head, G.torus(0.1375, 0.0095, 6, 28), [c[0], c[1] + 0.012 - 0.0205 * Math.cos(-0.3) , c[2] - 0.014 + 0.0205 * Math.sin(-0.3)], GOLD, [Math.PI / 2 - 0.3, 0, 0]);
  for (const sx of [1, -1]) b.box(B.head, [c[0] + sx * 0.118, c[1] - 0.05, c[2] + 0.012], [0.02, 0.1, 0.085], STEEL, [0, 0, sx * 0.1], 0.012);
  b.box(B.head, [c[0], c[1] + 0.105, c[2] - 0.03], [0.018, 0.09, 0.2], GOLD, [-0.3, 0, 0], 0.008);                 // crest fin
  // plume, skinned so it trails
  const plume = G.tube([[0, 0.99, -0.02], [0, 1.06, -0.07], [0, 1.03, -0.17], [0, 0.93, -0.23], [0, 0.8, -0.24]], (t) => 0.028 + 0.03 * Math.sin(t * Math.PI) , 8, 5);
  b.add(plume, { color: '#27407f', top: '#5f86e0', rough: 0.8, zen: 0.5, vary: 0.08, skin: (p) => { const t = THREE.MathUtils.clamp((-p.z - 0.04) / 0.2, 0, 1); return [B.head, 1 - t * 0.8, B.aux, t * 0.8]; } });
  // cape
  b.cape({ color: '#22386f', lining: '#3d5cab', hem: '#c9a04a', yTop: 0.7, yBot: 0.12, wTop: 0.3, wBot: 0.42 });
  for (const sx of [1, -1]) b.cyl(B.chest, [sx * 0.11, 0.705, -0.05], 0.022, 0.022, 0.014, GOLD, [Math.PI / 2 - 0.5, 0, 0], 10);
  // shield strapped across the left forearm: its long axis is authored along +z so a forearm held across the body carries it upright
  const sh: V3 = [J.foreL[0] + 0.07, 0.455, 0.0];
  const shM = (dx: number, dy = 0, dz = 0) => new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0)).setPosition(sh[0] + dx, sh[1] + dy, sh[2] + dz);
  b.add(G.extrude(heater(0.3, 0.4), 0.024, 0.008), { ...GOLD, bone: B.foreL, matrix: shM(0) });
  b.add(G.extrude(heater(0.255, 0.352), 0.02, 0.006), { color: '#27407f', top: '#4a6cc0', rough: 0.5, zen: 0.45, vary: 0.04, bone: B.foreL, matrix: shM(0.012, 0, 0.004) });
  b.cyl(B.foreL, [sh[0] + 0.028, sh[1], sh[2] + 0.03], 0.046, 0.05, 0.016, GOLD, [0, 0, -Math.PI / 2], 14);      // sun boss
  b.ball(B.foreL, [sh[0] + 0.036, sh[1], sh[2] + 0.03], [0.014, 0.03, 0.03], { color: '#ffe9a8', rough: 0.3, glow: 0.35 }, undefined, 10);
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; b.box(B.foreL, [sh[0] + 0.026, sh[1] + Math.sin(a) * 0.078, sh[2] + 0.03 + Math.cos(a) * 0.078], [0.008, 0.036, 0.013], GOLD, [-a, 0, 0], 0.004); }
  // longsword in the right hand: authored along +z so a flexed forearm carries it upright
  const h: V3 = [J.handR[0], J.handR[1] - 0.03, J.handR[2] + 0.004];
  b.cyl(B.handR, [h[0], h[1], h[2] + 0.005], 0.014, 0.014, 0.12, { color: '#2a3f7a', rough: 0.6 }, [Math.PI / 2, 0, 0], 8);
  b.ball(B.handR, [h[0], h[1], h[2] - 0.07], 0.026, GOLD, undefined, 10);
  b.box(B.handR, [h[0], h[1], h[2] + 0.068], [0.15, 0.026, 0.026], GOLD, undefined, 0.01);
  for (const sx of [1, -1]) b.ball(B.handR, [h[0] + sx * 0.078, h[1], h[2] + 0.068], 0.017, GOLD, undefined, 8);
  b.geo(B.handR, G.extrude(bladeOutline(0.5, 0.05), 0.012, 0.0045), [h[0], h[1], h[2] + 0.08], { color: '#c6ced8', top: '#f4f7fb', metal: 0.92, rough: 0.2, zen: 0.3, vary: 0 }, [Math.PI / 2, 0, 0]);
  b.box(B.handR, [h[0], h[1], h[2] + 0.27], [0.012, 0.016, 0.32], { color: '#8d97a6', metal: 0.9, rough: 0.3, zen: 0.2 }, undefined, 0.004);
  void displace;
}

export const HERO_MINIS: MiniSpec[] = [
  { id: 'knight', scale: 0.92, base: 'hero', scenic: 'cobble', style: { stance: 'knight', heavy: 0.55, shield: true }, build: knight, muzzle: { bone: B.handR, offset: [0, -0.03, 0.4] } },
];
