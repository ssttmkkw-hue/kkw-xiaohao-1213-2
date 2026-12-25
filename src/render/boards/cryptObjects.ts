import * as THREE from 'three';
import type { ObjectDef, ObjectKind } from '../../engine/types';
import { facingToRot, type ObjectView } from './context';
import { Tween, easeInOut, easeOutBack, easeOutBounce, objectOrigin } from './interactives';
import { G, Sculpt, type V3 } from '../kit/geo';
import { glowMaterial, paintedUnique } from '../kit/materials';
import { PAL } from '../kit/palette';
import { loopParticles } from '../kit/ambient';
import { softDisc } from '../kit/textures';
import { mulberry32 } from '../kit/noise';
import { Burst, Flame, Highlight, METAL, chain, chamferBox, dustBurst, lanternSigil, ringGeo, rr, sparkBurst, type CryptEnv, type CryptFactory } from './cryptKit';

/**
 * Interactive furniture of the Forgotten Lantern Crypt. Every view changes visibly with its state and
 * animates the change when asked: doors grind, braziers catch, the great door's seals wake and break,
 * the trap spits darts, sarcophagi slide open, pylons gutter, and the Forgotten Lantern leaves its dais.
 */
export const CRYPT_FACTORIES: Partial<Record<ObjectKind, CryptFactory>> = {};

const UP = new THREE.Vector3(0, 1, 0);
const STONE = { color: '#8a8f9b', top: '#9ba0ab', rough: 0.86, flat: true, vary: 0.05, zen: 0.4 } as const;
const PALE = { color: '#a3a7b0', top: '#b6bac2', rough: 0.84, flat: true, vary: 0.05, zen: 0.4 } as const;
const IRON = METAL.iron, BRASS = METAL.brass, BRONZE = METAL.bronze, GOLD = METAL.gold;
let halo: THREE.Texture | null = null;

function scaffold(def: ObjectDef, env: CryptEnv) {
  const g = new THREE.Group();
  g.position.copy(objectOrigin(def, env.ctx)); g.rotation.y = facingToRot(def.facing);
  const mat = paintedUnique();
  const hl = new Highlight([mat]);
  const tw = new Tween();
  const lit = env.lightAt(def.pos.x, def.pos.y);
  const world = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyAxisAngle(UP, g.rotation.y).add(g.position);
  const part = (s: Sculpt, parent: THREE.Object3D = g, m: THREE.Material = mat) => { const mesh = s.mesh(m); parent.add(mesh); return mesh; };
  const view = (anchorY: number, setState: (s: string, animate: boolean) => void, update: (dt: number, t: number) => void): ObjectView => ({
    id: def.id, group: g, anchor: g.position.clone().add(new THREE.Vector3(0, anchorY, 0)), setState,
    update: (dt, t) => { tw.update(dt); hl.update(dt, t); update(dt, t); },
    setHighlight: hl.set,
  });
  return { g, mat, hl, tw, lit, world, part, view };
}
/** sculpt in a vertical plane: the lantern sigil standing on a wall / door face (z = outward) */
function sigilUpright(s: Sculpt, at: V3, size: number, rotY: number, o: { color: string; metal?: number; rough?: number; glow?: number; thick?: number }): void {
  s.push(at, [0, rotY, 0]); s.push([0, 0, 0], [Math.PI / 2, 0, 0]);
  lanternSigil(s, [0, 0, 0], size, o);
  s.pop(); s.pop();
}
const seedOf = (id: string) => { let h = 7; for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) % 9973; return h; };

// ───────────────────────── doors ─────────────────────────
CRYPT_FACTORIES.door = (def, env) => {
  const k = scaffold(def, env); const { g } = k;
  const double = (def.size?.w ?? 1) >= 2, stone = /stone/i.test(def.name);
  const fixed = new Sculpt(seedOf(def.id));
  let pose: (o: number, shake: number) => void;
  let dur = 1.6;
  const bursts: Burst[] = [];
  // brass lantern plates set into the tops of the jambs: the "this opens" tell, readable from straight above
  const jx = double ? 1.3 : 0.72;
  for (const sx of [-1, 1]) {
    const world = k.world(sx * (double ? 1.5 : 1), 0, 0), t = env.ctx.tileAt(world.x, world.z);
    const jh = env.wallHeight(t.x, t.y) || 0.5, y = jh - g.position.y + 0.055;
    fixed.add(chamferBox(0.34, 0.03, 0.34, 0.01, 3), { pos: [sx * jx, y, 0], color: '#3c3f4a', rough: 0.7, flat: true });
    fixed.add(ringGeo(0.125, 0.15, 20), { pos: [sx * jx, y + 0.017, 0], ...BRASS });
    lanternSigil(fixed, [sx * jx, y + 0.018, 0.01], 0.2, { color: PAL.goldBright, glow: 0.1 });
  }
  if (double) {
    // ── the Bronze Doors: two heavy leaves that swing inwards ──
    const H = 0.8;
    const leaves = [-1, 1].map((sx) => {
      const lg = new THREE.Group(); lg.position.set(sx * 0.93, 0, 0);
      const s = new Sculpt(seedOf(def.id) + (sx > 0 ? 1 : 2)), u = -sx;
      s.add(chamferBox(0.9, H, 0.07, 0.012, 2), { pos: [u * 0.46, H / 2 + 0.012, 0], color: '#7b5c33', top: '#8f7442', metal: 0.7, rough: 0.52, flat: true, vary: 0.05 });
      for (const y of [0.05, H - 0.03]) s.add(G.box(0.9, 0.07, 0.092), { pos: [u * 0.46, y + 0.012, 0], ...BRASS });
      for (const x of [0.04, 0.88]) s.add(G.box(0.06, H, 0.09), { pos: [u * x, H / 2 + 0.012, 0], ...BRASS });
      for (const [px, py] of [[0.3, 0.24], [0.3, 0.58]] as [number, number][]) for (const fz of [-1, 1]) s.add(chamferBox(0.36, 0.26, 0.02, 0.012, 5), { pos: [u * px, py + 0.012, fz * 0.034], color: '#5b4326', metal: 0.7, rough: 0.55, flat: true });
      for (const fz of [-1, 1]) {
        s.add(G.torus(0.24, 0.024, 5, 14, Math.PI).rotateZ(sx < 0 ? Math.PI / 2 : -Math.PI / 2), { pos: [u * 0.9, 0.42, fz * 0.045], ...GOLD });
        s.add(G.torus(0.13, 0.016, 5, 12, Math.PI).rotateZ(sx < 0 ? Math.PI / 2 : -Math.PI / 2), { pos: [u * 0.9, 0.42, fz * 0.045], color: PAL.verdigris, metal: 0.6, rough: 0.55 });
        for (let i = 0; i < 5; i++) s.add(G.ico(0.02, 0), { pos: [u * (0.1 + i * 0.16), H - 0.02, fz * 0.05], ...GOLD, flat: true });
        for (let i = 0; i < 5; i++) s.add(G.ico(0.02, 0), { pos: [u * (0.1 + i * 0.16), 0.065, fz * 0.05], ...GOLD, flat: true });
      }
      s.add(G.torus(0.05, 0.012, 5, 10), { pos: [u * 0.7, 0.4, 0.062], ...IRON });
      s.add(G.cyl(0.022, 0.022, H + 0.06, 7), { pos: [0, H / 2 + 0.01, 0], ...IRON });
      k.part(s, lg); g.add(lg);
      return lg;
    });
    fixed.add(G.box(1.84, 0.014, 0.12), { pos: [0, 0.005, 0], color: '#6f5a34', metal: 0.7, rough: 0.5 });
    pose = (o) => { leaves[0].rotation.y = o * 1.58; leaves[1].rotation.y = -o * 1.58; };
    bursts.push(dustBurst(k.world(0, 0, -0.4), 1.7, 0.7, 30));
    dur = 1.7;
  } else if (stone) {
    // ── the Stone Door: a slab that sinks into the threshold until its brass cap lies flush ──
    const slab = new THREE.Group();
    const s = new Sculpt(seedOf(def.id));
    s.add(chamferBox(0.8, 0.86, 0.2, 0.03, 4, 2), { pos: [0, 0.43, 0], ...PALE });
    s.add(G.box(0.82, 0.04, 0.22), { pos: [0, 0.855, 0], ...BRASS });
    s.add(G.box(0.82, 0.05, 0.215), { pos: [0, 0.1, 0], color: '#6c717e', rough: 0.85 });
    for (const fz of [-1, 1]) {
      sigilUpright(s, [0, 0.5, fz * 0.103], 0.34, fz > 0 ? 0 : Math.PI, { color: PAL.goldBright, glow: 0.16, thick: 0.012 });
      for (const sx of [-1, 1]) s.add(G.torus(0.04, 0.01, 5, 9), { pos: [sx * 0.27, 0.3, fz * 0.112], ...IRON });
    }
    k.part(s, slab); g.add(slab);
    fixed.add(G.box(0.86, 0.008, 0.26), { pos: [0, 0.002, 0], color: '#22252e', rough: 0.9, vary: 0 });
    pose = (o, shake) => { slab.position.set(shake, -0.858 * o, 0); };
    bursts.push(dustBurst(k.world(0, 0, 0.16), 0.3, 0.8, 16), dustBurst(k.world(0, 0, -0.16), 0.3, 0.8, 16));
    dur = 2.1;
  } else {
    // ── the Iron-Bound Door: oak planks, iron straps, swings into the room beyond ──
    const lg = new THREE.Group(); lg.position.set(0.39, 0, 0);
    const s = new Sculpt(seedOf(def.id)), H = 0.8;
    for (let i = 0; i < 4; i++) s.add(G.plank(0.185, H, 0.055, i + 3), { pos: [-0.095 - i * 0.19, H / 2 + 0.012, 0], color: '#4c3524', top: '#63462d', rough: 0.85, vary: 0.08 });
    for (const y of [0.13, 0.42, 0.7]) {
      s.add(G.box(0.76, 0.055, 0.075), { pos: [-0.38, y, 0], ...IRON });
      for (let i = 0; i < 4; i++) for (const fz of [-1, 1]) s.add(G.ico(0.016, 0), { pos: [-0.1 - i * 0.19, y, fz * 0.04], color: PAL.iron, metal: 0.75, rough: 0.45, flat: true });
    }
    for (const fz of [-1, 1]) {
      s.add(G.torus(0.045, 0.011, 5, 10), { pos: [-0.64, 0.4, fz * 0.045], ...BRASS });
      s.add(G.box(0.16, 0.13, 0.012), { pos: [-0.38, 0.57, fz * 0.03], color: '#15120f', rough: 0.9, vary: 0 });
      for (let i = 0; i < 3; i++) s.add(G.cyl(0.007, 0.007, 0.13, 5), { pos: [-0.43 + i * 0.05, 0.57, fz * 0.034], ...IRON });
    }
    s.add(G.cyl(0.02, 0.02, H + 0.05, 7), { pos: [0, H / 2 + 0.01, 0], ...IRON });
    k.part(s, lg); g.add(lg);
    fixed.add(G.box(0.8, 0.012, 0.1), { pos: [0, 0.004, 0], color: '#3a332c', rough: 0.8 });
    pose = (o) => { lg.rotation.y = o * 1.6; };
    bursts.push(dustBurst(k.world(-0.1, 0, 0.35), 0.6, 0.6, 16));
    dur = 1.3;
  }
  k.part(fixed);
  for (const b of bursts) env.add(b.points);
  let open = 0;
  pose(0, 0);
  return k.view(0.6, (st, animate) => {
    const target = st === 'open' ? 1 : 0;
    if (!animate) { open = target; pose(open, 0); return; }
    const from = open;
    if (target !== from) for (const b of bursts) b.fire();
    k.tw.add(dur, (t) => {
      const e = easeInOut(t), settle = Math.sin(Math.min(1, Math.max(0, (t - 0.72) / 0.28)) * Math.PI) * 0.03;
      open = from + (target - from) * (e + (stone ? 0 : settle));
      pose(open, Math.sin(t * 90) * 0.006 * Math.sin(t * Math.PI));
    }, (t) => t, () => { open = target; pose(open, 0); });
  }, () => {});
};

// ───────────────────────── brazier ─────────────────────────
CRYPT_FACTORIES.brazier = (def, env) => {
  const k = scaffold(def, env); const { g } = k;
  const s = new Sculpt(seedOf(def.id));
  s.add(chamferBox(0.5, 0.06, 0.5, 0.02, 1), { pos: [0, 0.03, 0], ...STONE });
  for (let i = 0; i < 3; i++) {
    const a = i * 2.094 + 0.5, c = Math.cos(a), z = Math.sin(a);
    s.add(G.tube([[c * 0.21, 0.06, z * 0.21], [c * 0.13, 0.26, z * 0.13], [c * 0.16, 0.46, z * 0.16]], 0.018, 5, 4), { ...IRON });
    s.add(G.ico(0.028, 0), { pos: [c * 0.21, 0.075, z * 0.21], ...IRON, flat: true });
  }
  s.add(G.torus(0.135, 0.012, 5, 14).rotateX(Math.PI / 2), { pos: [0, 0.26, 0], ...IRON });
  s.add(G.lathe([[0.03, 0.42], [0.15, 0.45], [0.24, 0.54], [0.275, 0.63], [0.25, 0.635], [0.2, 0.57], [0.04, 0.53]], 12), { color: '#2f3238', metal: 0.75, rough: 0.52, vary: 0.04 });
  s.add(G.torus(0.265, 0.018, 6, 18).rotateX(Math.PI / 2), { pos: [0, 0.632, 0], ...BRASS });
  for (let i = 0; i < 3; i++) { const a = i * 2.094 + 1.55; sigilUpright(s, [Math.cos(a) * 0.235, 0.545, Math.sin(a) * 0.235], 0.1, Math.PI / 2 - a, { color: PAL.goldBright, thick: 0.01 }); }
  const rnd = mulberry32(seedOf(def.id));
  for (let i = 0; i < 10; i++) s.add(G.ico(rr(rnd, 0.04, 0.06), 0), { pos: [rr(rnd, -0.15, 0.15), 0.585 + rnd() * 0.02, rr(rnd, -0.15, 0.15)], rot: [rnd() * 3, rnd() * 3, 0], color: '#1e1a1a', rough: 0.95, flat: true, vary: 0.2 });
  k.part(s);
  const emberMat = paintedUnique();
  const es = new Sculpt(3);
  for (let i = 0; i < 8; i++) es.add(G.ico(rr(rnd, 0.03, 0.05), 0), { pos: [rr(rnd, -0.13, 0.13), 0.6 + rnd() * 0.025, rr(rnd, -0.13, 0.13)], rot: [rnd() * 3, rnd() * 3, 0], color: '#2a1a14', rough: 0.9, flat: true });
  k.part(es, g, emberMat);
  const fc = { hot: '#ffd58a', mid: '#ff9428', cool: '#e2360c' };
  const flames = [new Flame(0.72, { seed: 1, gain: 1.25, width: 0.6, ...fc }), new Flame(0.48, { seed: 4, gain: 1.05, width: 0.62, ...fc }), new Flame(0.42, { seed: 9, gain: 1.05, width: 0.62, ...fc })];
  flames[0].mesh.position.set(0, 0.58, 0); flames[1].mesh.position.set(-0.1, 0.58, 0.06); flames[2].mesh.position.set(0.09, 0.58, -0.07);
  for (const f of flames) g.add(f.mesh);
  const top = k.world(0, 0.75, 0);
  const light = env.light(PAL.fire, 7.5, k.world(0, 1.15, 0), 0.3);
  const pool = env.pool(k.world(0, 0.02, 0), 2.1, PAL.fire);
  const embers = loopParticles({
    count: 18, color: PAL.lanternHot, color2: PAL.ember, additive: true, opacity: 0, sway: 0.14, swayFreq: 2, grow: 0.3, seed: seedOf(def.id),
    spawn: (_i, r, p) => { p.origin.set(top.x + (r() - 0.5) * 0.3, top.y - 0.1, top.z + (r() - 0.5) * 0.3); p.vel.set((r() - 0.5) * 0.12, 0.4 + r() * 0.4, (r() - 0.5) * 0.12); p.life = 1.3 + r(); p.size = 0.03 + r() * 0.025; },
  });
  const smoke = loopParticles({
    count: 9, color: '#55504a', color2: '#8a847c', opacity: 0, grow: 3, sway: 0.2, swayFreq: 0.5, fadeIn: 0.15, fadeOut: 0.3, seed: seedOf(def.id) + 1,
    spawn: (_i, r, p) => { p.origin.set(top.x, top.y + 0.35, top.z); p.vel.set((r() - 0.5) * 0.08, 0.3 + r() * 0.15, (r() - 0.5) * 0.08); p.life = 3.5 + r() * 2; p.size = 0.2 + r() * 0.1; },
  });
  const sparks = sparkBurst(top, PAL.lanternHot, PAL.ember, 26, 1.0);
  env.add(embers.points); env.add(smoke.points); env.add(sparks.points);
  let fire = 0;
  return k.view(0.8, (st, animate) => {
    const target = st === 'lit' ? 1 : 0;
    for (const f of env.hooks.onBrazier) f(def.id, target > 0, animate);
    if (!animate) { fire = target; return; }
    const from = fire;
    if (target > from) sparks.fire();
    k.tw.add(target ? 1.5 : 0.8, (t) => { fire = Math.max(0, from + (target - from) * t); }, target ? easeOutBack : easeInOut);
  }, (_dt, t) => {
    const L = k.lit(), fl = 0.9 + Math.sin(t * 11.3) * 0.06 + Math.sin(t * 5.1) * 0.04;
    for (const f of flames) f.power = Math.min(1.15, fire) * fl * (L > 0.02 ? 1 : 0);
    emberMat.emissive.setRGB(1.1 * fire * fl, 0.28 * fire * fl, 0.04 * fire);
    light.set(3.3 * fire * L); pool.set(0.36 * Math.min(1, fire) * L * fl);
    embers.opacity = Math.min(1, fire) * L; smoke.opacity = 0.2 * Math.min(1, fire) * L;
  });
};

// ───────────────────────── the Great Door ─────────────────────────
CRYPT_FACTORIES.gate = (def, env) => {
  const k = scaffold(def, env); const { g } = k;
  const HH = 1.26, D = 0.3;
  const gemMat = { crystal: paintedUnique(), iron: paintedUnique() };
  const halves = [-1, 1].map((sx) => {
    const hg = new THREE.Group();
    const s = new Sculpt(seedOf(def.id) + sx + 5);
    s.add(chamferBox(0.975, HH, D, 0.03, 7 + sx, 1.5), { pos: [sx * 0.495, HH / 2 + 0.005, 0], ...PALE, color: '#8c919d', top: '#a2a7b1' });
    for (const y of [0.13, 0.9]) s.add(G.box(0.98, 0.075, D + 0.03), { pos: [sx * 0.495, y, 0], ...BRONZE });
    s.add(G.box(0.055, HH, D + 0.035), { pos: [sx * 0.03, HH / 2, 0], ...BRASS });
    s.add(G.box(0.98, 0.17, D + 0.045), { pos: [sx * 0.495, HH - 0.085, 0], color: '#4f4130', metal: 0.7, rough: 0.52 });
    for (const fz of [-1, 1]) {
      // half of the great lantern seal
      s.add(new THREE.CylinderGeometry(0.36, 0.36, 0.05, 18, 1, false, sx > 0 ? 0 : Math.PI, Math.PI).rotateX(Math.PI / 2), { pos: [sx * 0.006, 0.52, fz * (D / 2 + 0.018)], ...BRASS, flat: true });
      s.add(G.torus(0.3, 0.02, 5, 14, Math.PI).rotateZ(sx < 0 ? Math.PI / 2 : -Math.PI / 2), { pos: [sx * 0.01, 0.52, fz * (D / 2 + 0.046)], ...GOLD });
      s.add(G.torus(0.17, 0.015, 5, 12, Math.PI).rotateZ(sx < 0 ? Math.PI / 2 : -Math.PI / 2), { pos: [sx * 0.01, 0.52, fz * (D / 2 + 0.046)], color: '#5d4a2a', metal: 0.7, rough: 0.5 });
      for (let i = 0; i < 3; i++) { const a = (i + 0.5) / 3 * Math.PI; s.add(G.ico(0.022, 0), { pos: [sx * Math.sin(a) * 0.235, 0.52 - Math.cos(a) * 0.235, fz * (D / 2 + 0.05)], ...GOLD, flat: true }); }
      s.add(G.torus(0.1, 0.018, 5, 14), { pos: [sx * 0.5, HH - 0.085, fz * (D / 2 + 0.03)], ...BRASS });
      for (const dx of [0.14, 0.86]) s.add(G.ico(0.024, 0), { pos: [sx * dx, HH - 0.085, fz * (D / 2 + 0.03)], ...BRASS, flat: true });
    }
    k.part(s, hg);
    // the seal set into this half's header: crystal on the west, iron on the east
    const gs = new Sculpt(11 + sx);
    for (const fz of [-1, 1]) {
      if (sx < 0) gs.add(G.ico(0.075, 0), { pos: [-0.5, HH - 0.085, fz * (D / 2 + 0.04)], scale: [1, 1.15, 0.55], color: '#8aa0b8', top: '#c6d8ea', rough: 0.25, flat: true, vary: 0 });
      else {
        gs.add(G.cyl(0.078, 0.078, 0.03, 8).rotateX(Math.PI / 2), { pos: [0.5, HH - 0.085, fz * (D / 2 + 0.035)], color: '#3a3d44', metal: 0.75, rough: 0.5, flat: true });
        gs.add(G.box(0.02, 0.09, 0.012), { pos: [0.5, HH - 0.085, fz * (D / 2 + 0.052)], color: '#191a1e', rough: 0.6, vary: 0 });
        gs.add(G.box(0.09, 0.02, 0.012), { pos: [0.5, HH - 0.085, fz * (D / 2 + 0.052)], color: '#191a1e', rough: 0.6, vary: 0 });
      }
    }
    k.part(gs, hg, sx < 0 ? gemMat.crystal : gemMat.iron);
    g.add(hg);
    return hg;
  });
  const fixed = new Sculpt(4);
  fixed.add(G.box(1.96, 0.012, 0.36), { pos: [0, 0.004, 0], color: '#5e4d2e', metal: 0.7, rough: 0.52 });
  for (const z of [-0.11, 0.11]) fixed.add(G.box(1.96, 0.014, 0.03), { pos: [0, 0.006, z], color: '#1c1d22', rough: 0.8, vary: 0 });
  k.part(fixed);
  // the seam of light between the halves
  const seamMat = new THREE.MeshBasicMaterial({ color: '#ffd27a', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const seam = new THREE.Mesh(new THREE.PlaneGeometry(0.09, HH - 0.2), seamMat); seam.position.set(0, HH / 2, D / 2 + 0.075); seam.renderOrder = 4; g.add(seam);
  const seam2 = seam.clone(); seam2.position.z = -(D / 2 + 0.075); g.add(seam2);
  const pool = env.pool(k.world(0, 0.03, 0.55), 1.6, '#ffc970');
  const sparks = sparkBurst(k.world(0, 0.55, 0.25), PAL.lanternHot, PAL.gold, 44, 1.6);
  const dust = [dustBurst(k.world(-0.6, 0, 0.2), 1.0, 0.5, 22), dustBurst(k.world(0.6, 0, 0.2), 1.0, 0.5, 22), dustBurst(k.world(0, 1.2, 0), 1.9, 0.3, 14)];
  env.add(sparks.points); for (const d of dust) env.add(d.points);
  const seal = { crystal: 0, iron: 0 };
  let open = 0, flash = 0;
  env.hooks.onSeal.push((which, on, animate) => {
    const target = on ? 1 : 0, from = seal[which];
    if (!animate) { seal[which] = target; return; }
    k.tw.add(1.4, (t) => { seal[which] = from + (target - from) * t; }, easeOutBack);
  });
  const pose = (o: number, shake: number) => { halves[0].position.set(-0.985 * o + shake, 0, 0); halves[1].position.set(0.985 * o - shake, 0, 0); };
  return k.view(0.9, (st, animate) => {
    const target = st === 'open' ? 1 : 0;
    if (!animate) { open = target; flash = 0; pose(open, 0); return; }
    if (target === open) return;
    if (!target) { k.tw.add(1.8, (t) => { open = 1 - t; pose(open, 0); }); return; }
    // the seal breaks: light floods the seam, then the halves grind apart
    sparks.fire();
    k.tw.add(0.7, (t) => { flash = Math.sin(t * Math.PI * 0.5) * 1.6; pose(0, Math.sin(t * 80) * 0.004); }, (t) => t, () => {
      for (const d of dust) d.fire();
      k.tw.add(2.6, (t) => { open = easeInOut(t); flash = 1.6 * (1 - t); pose(open, Math.sin(t * 75) * 0.007 * Math.sin(t * Math.PI)); }, (t) => t, () => { open = 1; flash = 0; pose(1, 0); });
    });
  }, (_dt, t) => {
    const L = k.lit(), pulse = 0.8 + 0.2 * Math.sin(t * 2.4);
    gemMat.crystal.emissive.setRGB(0.25 * seal.crystal * pulse, 0.75 * seal.crystal * pulse, 1.5 * seal.crystal * pulse);
    gemMat.iron.emissive.setRGB(1.5 * seal.iron * pulse, 0.42 * seal.iron * pulse, 0.08 * seal.iron);
    const glow = Math.min(2, (seal.crystal + seal.iron) * 0.22 * (1 - open) * pulse + flash) * L;
    seamMat.opacity = Math.min(0.55, glow * 0.5); seam.scale.x = seam2.scale.x = 1 + open * 3 + flash * 0.5; seam.visible = seam2.visible = glow > 0.01;
    pool.set(Math.min(0.6, glow * 0.4));
  });
};

// ───────────────────────── dart trap ─────────────────────────
CRYPT_FACTORIES.trap = (def, env) => {
  const k = scaffold(def, env); const { g } = k;
  const rnd = mulberry32(seedOf(def.id));
  const plateG = new THREE.Group();
  const ps = new Sculpt(9);
  ps.add(chamferBox(0.6, 0.03, 0.6, 0.008, 3, 2), { pos: [0, 0.0, 0], color: '#878890', rough: 0.8, flat: true, vary: 0.04, zen: 0.3 });
  k.part(ps, plateG); g.add(plateG);
  // rune ring (additive, driven by state)
  const runeMat = new THREE.MeshBasicMaterial({ color: '#ff5a3c', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
  const runeGeo = new Sculpt(2);
  runeGeo.add(ringGeo(0.345, 0.365, 36), { pos: [0, 0.006, 0], color: '#ffffff' });
  runeGeo.add(ringGeo(0.43, 0.44, 36), { pos: [0, 0.006, 0], color: '#ffffff' });
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.39, c = Math.cos(a) * 0.398, z = Math.sin(a) * 0.398;
    runeGeo.add(G.box(0.05, 0.002, 0.012), { pos: [c, 0.006, z], rot: [0, -a + 0.6, 0], color: '#ffffff' });
    runeGeo.add(G.box(0.05, 0.002, 0.012), { pos: [c, 0.006, z], rot: [0, -a - 0.6, 0], color: '#ffffff' });
  }
  const runes = new THREE.Mesh(runeGeo.build(), runeMat); runes.renderOrder = 3; g.add(runes);
  // dull engraving that remains once the trap is known (disarmed / sprung)
  const dullMat = paintedUnique();
  const ds = new Sculpt(3);
  ds.add(ringGeo(0.345, 0.365, 36), { pos: [0, 0.004, 0], color: '#3b3f4a', rough: 0.7, vary: 0 });
  ds.add(ringGeo(0.43, 0.44, 36), { pos: [0, 0.004, 0], color: '#3b3f4a', rough: 0.7, vary: 0 });
  const dull = k.part(ds, g, dullMat); dull.castShadow = false;
  // dart slots in the wall to the north, wedge, darts
  const extra = new Sculpt(4);
  const wallZ = -1.5;
  extra.add(chamferBox(0.34, 0.2, 0.03, 0.01, 2), { pos: [0, 0.36, wallZ + 0.012], ...BRONZE, flat: true });
  for (let i = 0; i < 3; i++) extra.add(G.cyl(0.022, 0.022, 0.012, 8).rotateX(Math.PI / 2), { pos: [-0.1 + i * 0.1, 0.36, wallZ + 0.03], color: '#0e0d0c', rough: 0.9, vary: 0 });
  const slots = k.part(extra);
  const ws = new Sculpt(5);
  ws.add(G.extrude([[0, 0], [0.16, 0], [0, 0.05]], 0.06), { pos: [0.24, 0.0, 0.3], rot: [0, 0.6, 0], ...IRON });
  ws.add(G.rbox(0.03, 0.03, 0.12, 0.006), { pos: [0.27, 0.03, 0.25], rot: [0.3, 0.6, 0], color: PAL.woodPale, rough: 0.8 });
  const wedge = k.part(ws);
  const dartGeo = new Sculpt(6);
  dartGeo.add(G.cyl(0.008, 0.008, 0.2, 5).rotateX(Math.PI / 2), { color: '#3a3026', rough: 0.7 });
  dartGeo.add(G.cone(0.016, 0.06, 5).rotateX(Math.PI / 2), { pos: [0, 0, 0.12], ...METAL.iron, color: PAL.steel });
  for (const rz of [0, Math.PI / 2]) dartGeo.add(G.box(0.04, 0.002, 0.06), { pos: [0, 0, -0.09], rot: [0, 0, rz], color: PAL.clothCrimson, rough: 0.8 });
  const dg = dartGeo.build();
  const darts = Array.from({ length: 6 }, (_, i) => {
    const m = new THREE.Mesh(dg, k.mat); m.castShadow = true; m.visible = false; g.add(m);
    const sx = -0.1 + (i % 3) * 0.1 + rr(rnd, -0.02, 0.02);
    // three bury themselves in the far wall, three skitter into the floor at the tile edges
    const wallHit = i < 3;
    const end = wallHit ? new THREE.Vector3(sx + rr(rnd, -0.12, 0.12), rr(rnd, 0.16, 0.36), 1.44) : new THREE.Vector3((i - 4) * 0.34 + rr(rnd, -0.03, 0.03), 0.03, rr(rnd, 0.36, 0.47) * (i === 4 ? -1 : 1));
    return { m, from: new THREE.Vector3(sx, 0.36, wallZ + 0.1), end, wallHit, delay: i * 0.07 };
  });
  const sparks = sparkBurst(k.world(0, 0.2, 1.4), '#ffe2a6', '#c9d2da', 16, 0.8);
  env.add(sparks.points);
  let glow = 0, known = 0, sunk = 0, state = 'hidden';
  const place = (d: typeof darts[number], t: number) => {
    d.m.visible = t > 0;
    d.m.position.lerpVectors(d.from, d.end, Math.min(1, t));
    if (d.wallHit) d.m.rotation.set(-0.08, 0, 0); else d.m.rotation.set(0.5 + 0.5 * Math.min(1, t), d.end.x * 0.8, 0);
  };
  const apply = () => {
    plateG.position.y = -0.011 - sunk * 0.022; wedge.visible = state === 'disarmed';
    slots.visible = state !== 'hidden'; dull.visible = known > 0.5 && state !== 'revealed';
  };
  return k.view(0.25, (st, animate) => {
    state = st;
    const tGlow = st === 'revealed' ? 1 : 0, tKnown = st === 'hidden' ? 0 : 1, tSunk = st === 'sprung' ? 1 : st === 'disarmed' ? 0.25 : 0;
    const fired = st === 'sprung';
    if (!animate) { glow = tGlow; known = tKnown; sunk = tSunk; for (const d of darts) place(d, fired ? 1 : 0); apply(); return; }
    const g0 = glow, s0 = sunk; known = tKnown;
    k.tw.add(fired ? 0.12 : 0.7, (t) => { glow = g0 + (tGlow - g0) * t; sunk = s0 + (tSunk - s0) * t; apply(); });
    if (fired) {
      sparks.fire();
      k.tw.add(0.75, (t) => { for (const d of darts) place(d, Math.max(0, (t * 0.75 - d.delay) / 0.16)); }, (t) => t);
    } else for (const d of darts) place(d, 0);
    apply();
  }, (_dt, t) => {
    const L = k.lit();
    runeMat.opacity = glow * (0.55 + 0.45 * Math.sin(t * 5.5)) * L; runes.visible = runeMat.opacity > 0.01;
  });
};

// ───────────────────────── Seal of Crystal ─────────────────────────
CRYPT_FACTORIES.crystal = (def, env) => {
  const k = scaffold(def, env); const { g } = k;
  const s = new Sculpt(seedOf(def.id));
  s.add(chamferBox(0.56, 0.1, 0.56, 0.025, 1, 2), { pos: [0, 0.05, 0], ...STONE });
  s.add(G.cyl(0.2, 0.24, 0.12, 8), { pos: [0, 0.16, 0], ...PALE });
  s.add(G.torus(0.215, 0.014, 5, 16).rotateX(Math.PI / 2), { pos: [0, 0.22, 0], ...BRASS });
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2 + 0.78, c = Math.cos(a), z = Math.sin(a);
    s.add(G.tube([[c * 0.19, 0.2, z * 0.19], [c * 0.24, 0.36, z * 0.24], [c * 0.17, 0.52, z * 0.17], [c * 0.1, 0.58, z * 0.1]], (t) => 0.02 - t * 0.012, 5, 4), { ...BRASS });
  }
  lanternSigil(s, [0, 0.104, 0.2], 0.12, { color: PAL.goldBright });
  k.part(s);
  const cMat = paintedUnique();
  const spin = new THREE.Group(); spin.position.set(0, 0.24, 0); g.add(spin);
  const cs = new Sculpt(8);
  const shard = (x: number, z: number, h: number, w: number, lean: number, yaw: number) => {
    cs.push([x, 0, z], [lean, yaw, 0]);
    cs.add(G.cyl(w, w * 0.8, h, 6), { pos: [0, h / 2, 0], color: '#93a0bf', top: '#c8d6f2', rough: 0.22, flat: true, vary: 0.04, zen: 0.5 });
    cs.add(G.cone(w, h * 0.32, 6), { pos: [0, h + h * 0.16, 0], color: '#d2def5', rough: 0.2, flat: true, vary: 0.03, zen: 0.5 });
    cs.pop();
  };
  shard(0, 0, 0.52, 0.085, 0, 0); shard(0.09, 0.03, 0.3, 0.05, 0.3, 1.2); shard(-0.08, 0.05, 0.26, 0.045, 0.34, -1.9); shard(-0.02, -0.09, 0.22, 0.04, 0.3, 3.3); shard(0.05, -0.07, 0.16, 0.03, 0.42, 2.2);
  k.part(cs, spin, cMat);
  halo ??= softDisc(128, 2.2);
  const aura = new THREE.Sprite(new THREE.SpriteMaterial({ map: halo, color: PAL.rune, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  aura.position.set(0, 0.62, 0); aura.scale.setScalar(1.3); g.add(aura);
  const light = env.light(PAL.rune, 6.5, k.world(0, 0.95, 0.15), 0.08);
  const pool = env.pool(k.world(0, 0.02, 0), 1.5, PAL.rune);
  const c0 = k.world(0, 0.5, 0);
  const sparkle = loopParticles({
    count: 20, color: PAL.runeHot, color2: PAL.rune, additive: true, opacity: 0, sway: 0.25, swayFreq: 1.1, grow: 0.4, blink: 0.6, seed: 71,
    spawn: (_i, r, p) => { const a = r() * 6.28; p.origin.set(c0.x + Math.cos(a) * 0.22, c0.y - 0.2 + r() * 0.3, c0.z + Math.sin(a) * 0.22); p.vel.set(Math.cos(a) * 0.05, 0.18 + r() * 0.2, Math.sin(a) * 0.05); p.life = 2.2 + r() * 1.6; p.size = 0.03 + r() * 0.03; },
  });
  const burst = sparkBurst(c0, PAL.runeHot, PAL.rune, 30, 1.1);
  env.add(sparkle.points); env.add(burst.points);
  let on = 0, angle = 0;
  return k.view(0.7, (st, animate) => {
    const target = st === 'active' ? 1 : 0;
    env.hooks.seals.crystal = target > 0;
    for (const f of env.hooks.onSeal) f('crystal', target > 0, animate);
    if (!animate) { on = target; return; }
    const from = on; if (target > from) burst.fire();
    k.tw.add(1.6, (t) => { on = from + (target - from) * t; }, easeOutBack);
  }, (dt, t) => {
    const L = k.lit(), pulse = 0.85 + 0.15 * Math.sin(t * 2.1), o = Math.max(0, on);
    angle += dt * (0.08 + o * 0.55);
    spin.rotation.y = angle; spin.position.y = 0.24 + o * (0.05 + Math.sin(t * 1.3) * 0.02);
    cMat.color.setScalar(0.5 + 0.5 * Math.min(1, o));
    cMat.emissive.setRGB((0.015 + 0.13 * o) * pulse, (0.03 + 0.42 * o) * pulse, (0.06 + 0.85 * o) * pulse);
    aura.material.opacity = 0.2 * Math.min(1, o) * pulse * L;
    light.set((0.35 + 2.6 * o) * L * pulse); pool.set((0.05 + 0.38 * Math.min(1, o)) * L); sparkle.opacity = Math.min(1, o) * L;
  });
};

// ───────────────────────── the kneeling Warden ─────────────────────────
CRYPT_FACTORIES.statue = (def, env) => {
  const k = scaffold(def, env); const { g } = k;
  const s = new Sculpt(seedOf(def.id));
  s.add(G.cyl(0.37, 0.4, 0.09, 10), { pos: [0, 0.045, 0], ...STONE });
  s.add(G.cyl(0.31, 0.33, 0.08, 10), { pos: [0, 0.13, 0], ...PALE });
  s.add(G.torus(0.335, 0.013, 5, 20).rotateX(Math.PI / 2), { pos: [0, 0.092, 0], ...BRASS });
  // old turning scratches in the flagstones
  for (const [a0, arc, rad] of [[0.3, 1.2, 0.44], [2.3, 1.5, 0.455], [4.4, 0.9, 0.435]] as [number, number, number][]) s.add(ringGeo(rad, rad + 0.012, 20, a0, arc), { pos: [0, 0.004, 0], color: '#2c2f38', rough: 0.6, vary: 0 });
  k.part(s);
  const fig = new THREE.Group(); fig.position.y = 0.17; g.add(fig);
  const f = new Sculpt(seedOf(def.id) + 3);
  const robe = { color: '#8d929e', top: '#aab0ba', rough: 0.86, vary: 0.04, zen: 0.5 } as const;
  f.add(G.cyl(0.27, 0.28, 0.04, 10), { pos: [0, 0.02, 0], ...STONE });
  f.add(G.lathe([[0.22, 0], [0.21, 0.08], [0.16, 0.22], [0.13, 0.3]], 10), { pos: [0, 0.04, -0.02], scale: [1, 1, 1.2], ...robe, ao: 0.3 });
  f.add(G.rbox(0.11, 0.13, 0.2, 0.04), { pos: [0.09, 0.2, 0.12], rot: [-0.25, 0, 0], ...robe });      // raised knee
  f.add(G.rbox(0.1, 0.2, 0.1, 0.035), { pos: [0.09, 0.14, 0.2], ...robe });
  f.add(G.lathe([[0.13, 0], [0.15, 0.1], [0.16, 0.2], [0.1, 0.29]], 10), { pos: [0, 0.32, -0.02], rot: [0.16, 0, 0], ...robe });
  f.add(G.sphere(0.17, 10, 7), { pos: [0, 0.57, -0.01], scale: [1.05, 0.5, 0.78], ...robe });           // mantle
  f.add(G.sphere(0.082, 10, 8), { pos: [0, 0.675, 0.04], color: '#a2a7b1', rough: 0.8, zen: 0.5 });     // bowed head
  f.add(G.sphere(0.1, 10, 8), { pos: [0, 0.69, 0.0], scale: [1, 1.05, 1.1], ...robe });                 // hood
  f.add(G.cone(0.085, 0.13, 8), { pos: [0, 0.73, -0.08], rot: [-1.1, 0, 0], ...robe });
  for (const sx of [-1, 1]) {
    f.add(G.tube([[sx * 0.15, 0.56, 0], [sx * 0.17, 0.44, 0.08], [sx * 0.08, 0.4, 0.2]], 0.038, 6, 4), { ...robe });
    f.add(G.sphere(0.034, 7, 6), { pos: [sx * 0.055, 0.4, 0.215], color: '#a2a7b1', rough: 0.8 });
  }
  f.add(G.rbox(0.36, 0.5, 0.05, 0.02), { pos: [0, 0.34, -0.17], rot: [0.12, 0, 0], ...robe, color: '#7f8490' }); // cloak fall
  f.add(G.ico(0.05, 0), { pos: [-0.12, 0.6, -0.04], scale: [1, 0.4, 1], color: PAL.stoneMoss, rough: 0.95, flat: true });
  f.add(G.ico(0.04, 0), { pos: [0.1, 0.33, -0.16], scale: [1, 0.5, 0.6], color: PAL.stoneMoss, rough: 0.95, flat: true });
  k.part(f, fig);
  // the stone lantern it holds: wakes when the statue finds its true facing
  const lampMat = paintedUnique();
  const ls = new Sculpt(2);
  ls.add(G.cyl(0.04, 0.05, 0.1, 4), { pos: [0, 0.4, 0.23], rot: [0, Math.PI / 4, 0], color: '#c9c2a8', rough: 0.5, flat: true, vary: 0 });
  k.part(ls, fig, lampMat);
  const cap = new Sculpt(2);
  cap.add(G.cone(0.066, 0.05, 4), { pos: [0, 0.475, 0.23], rot: [0, Math.PI / 4, 0], ...BRASS, flat: true });
  cap.add(G.cyl(0.055, 0.055, 0.016, 4), { pos: [0, 0.345, 0.23], rot: [0, Math.PI / 4, 0], ...BRASS, flat: true });
  k.part(cap, fig);
  const dust = dustBurst(k.world(0, 0.1, 0), 0.8, 0.8, 22);
  env.add(dust.points);
  let turn = 0;
  const pose = (shake = 0) => { fig.rotation.y = turn * Math.PI / 2 + shake; };
  return k.view(0.8, (st, animate) => {
    const target = st === 'turned' ? 1 : 0;
    if (!animate) { turn = target; pose(); return; }
    const from = turn; if (from !== target) dust.fire();
    // three heaves, each grinding a little further
    k.tw.add(2.4, (t) => { const seg = Math.min(2, Math.floor(t * 3)), u = t * 3 - seg; turn = from + (target - from) * (seg + easeInOut(Math.min(1, u * 1.25))) / 3; pose(Math.sin(t * 120) * 0.006 * (u < 0.8 ? 1 : 0)); }, (t) => t, () => { turn = target; pose(); });
  }, (_dt, t) => {
    const o = Math.max(0, turn - 0.6) / 0.4;
    lampMat.emissive.setRGB(1.3 * o, 0.85 * o, 0.3 * o).multiplyScalar(0.85 + 0.15 * Math.sin(t * 3));
  });
};

// ───────────────────────── the hidden passage ─────────────────────────
CRYPT_FACTORIES.secretWall = (def, env) => {
  const k = scaffold(def, env); const { g } = k;
  const hN = env.wallHeight(def.pos.x - 1, def.pos.y) || env.wallHeight(def.pos.x + 1, def.pos.y) || 0.5;
  const h = hN - g.position.y + 0.06;
  const wall = new THREE.Group();
  const s = new Sculpt(seedOf(def.id));
  s.push([0, -g.position.y + 0.02, 0]);
  env.masonry(s, h + g.position.y - 0.08, seedOf(def.id));
  s.pop();
  k.part(s, wall); g.add(wall);
  const dust = [dustBurst(k.world(0, 0, 0.5), 1.0, 0.25, 20), dustBurst(k.world(0, 0, -0.5), 1.0, 0.25, 20)];
  for (const d of dust) env.add(d.points);
  let open = 0;
  const pose = (shake = 0) => { wall.position.set(shake, -(h + 0.04) * open, 0); wall.visible = open < 0.995; };
  return k.view(0.4, (st, animate) => {
    const target = st === 'open' ? 1 : 0;
    if (!animate) { open = target; pose(); return; }
    const from = open; if (from !== target) for (const d of dust) d.fire();
    k.tw.add(2.2, (t) => { open = from + (target - from) * easeInOut(t); pose(Math.sin(t * 85) * 0.007 * Math.sin(t * Math.PI)); }, (t) => t, () => { open = target; pose(); });
  }, () => {});
};

// ───────────────────────── reliquary chest ─────────────────────────
CRYPT_FACTORIES.chest = (def, env) => {
  const k = scaffold(def, env); const { g } = k;
  const wood = { color: '#4e2f1d', top: '#6b452a', rough: 0.8, vary: 0.06 } as const;
  const s = new Sculpt(seedOf(def.id));
  s.add(chamferBox(0.58, 0.23, 0.38, 0.02, 2), { pos: [0, 0.155, 0], ...wood, flat: true });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) s.add(G.sphere(0.035, 7, 6), { pos: [sx * 0.24, 0.035, sz * 0.14], ...BRASS });
  for (const x of [-0.22, 0, 0.22]) s.add(G.box(0.05, 0.245, 0.395), { pos: [x, 0.155, 0], ...BRASS });
  s.add(G.box(0.6, 0.03, 0.4), { pos: [0, 0.055, 0], ...BRASS });
  s.add(chamferBox(0.13, 0.13, 0.03, 0.012, 3), { pos: [0, 0.2, 0.195], ...GOLD, flat: true });
  sigilUpright(s, [0, 0.2, 0.212], 0.1, 0, { color: '#4a3210', metal: 0.5, thick: 0.008 });
  for (const sx of [-1, 1]) s.add(G.torus(0.04, 0.01, 5, 9).rotateY(Math.PI / 2), { pos: [sx * 0.3, 0.17, 0], ...IRON });
  s.add(G.box(0.54, 0.012, 0.34), { pos: [0, 0.262, 0], color: '#5a1a22', rough: 0.9, vary: 0.03 });
  k.part(s);
  const lid = new THREE.Group(); lid.position.set(0, 0.272, -0.19); g.add(lid);
  const l = new Sculpt(seedOf(def.id) + 1);
  l.add(new THREE.CylinderGeometry(0.19, 0.19, 0.58, 10, 1, false, 0, Math.PI).rotateZ(Math.PI / 2), { pos: [0, 0, 0.19], scale: [1, 0.72, 1], ...wood });
  for (const x of [-0.22, 0, 0.22]) l.add(G.torus(0.193, 0.016, 5, 10, Math.PI).rotateY(Math.PI / 2), { pos: [x, 0, 0.19], scale: [1, 0.72, 1], ...BRASS });
  for (const x of [-0.29, 0.29]) l.add(G.torus(0.185, 0.018, 5, 10, Math.PI).rotateY(Math.PI / 2), { pos: [x, 0, 0.19], scale: [1, 0.72, 1], ...BRASS });
  l.add(G.box(0.56, 0.014, 0.36), { pos: [0, 0.007, 0.19], color: '#5a1a22', rough: 0.9, vary: 0.03 });
  l.add(G.box(0.09, 0.06, 0.03), { pos: [0, 0.01, 0.385], ...GOLD });
  k.part(l, lid);
  const tMat = paintedUnique();
  const ts = new Sculpt(6), rnd = mulberry32(5);
  ts.add(G.sphere(0.2, 10, 6), { pos: [0, 0.235, 0], scale: [1.2, 0.36, 0.72], color: '#c9a04a', top: '#f2d37a', metal: 0.8, rough: 0.42 });
  for (let i = 0; i < 12; i++) ts.add(G.cyl(0.024, 0.024, 0.007, 7), { pos: [rr(rnd, -0.2, 0.2), 0.3 + rnd() * 0.012, rr(rnd, -0.1, 0.1)], rot: [rr(rnd, -0.5, 0.5), 0, rr(rnd, -0.5, 0.5)], ...GOLD });
  ts.add(G.ico(0.03, 0), { pos: [0.1, 0.315, 0.02], color: '#58c8ff', rough: 0.2, flat: true });
  ts.add(G.ico(0.024, 0), { pos: [-0.12, 0.31, -0.03], color: '#c8405a', rough: 0.2, flat: true });
  ts.add(G.lathe([[0.02, 0], [0.035, 0.04], [0.03, 0.1], [0.012, 0.13], [0.018, 0.16]], 7), { pos: [-0.03, 0.29, -0.04], rot: [0.5, 0, 0.3], color: '#9fd8e8', rough: 0.2, vary: 0 }); // moonwater phial
  const treasure = k.part(ts, g, tMat);
  const c0 = k.world(0, 0.35, 0);
  const sparkle = loopParticles({
    count: 14, color: PAL.goldBright, color2: PAL.lantern, additive: true, opacity: 0, sway: 0.2, swayFreq: 1, grow: 0.5, blink: 0.7, seed: 31,
    spawn: (_i, r, p) => { p.origin.set(c0.x + (r() - 0.5) * 0.4, c0.y, c0.z + (r() - 0.5) * 0.24); p.vel.set(0, 0.16 + r() * 0.2, 0); p.life = 2 + r() * 1.5; p.size = 0.03 + r() * 0.025; },
  });
  const burst = sparkBurst(c0, PAL.goldBright, PAL.lantern, 26, 0.9);
  const pool = env.pool(k.world(0, 0.02, 0), 1.2, PAL.lantern);
  env.add(sparkle.points); env.add(burst.points);
  let open = 0;
  const pose = () => { lid.rotation.x = -1.28 * open; treasure.visible = open > 0.02; };
  pose();
  return k.view(0.5, (st, animate) => {
    const target = st === 'open' ? 1 : 0;
    for (const f of env.hooks.onChest) f(target > 0, animate);
    if (!animate) { open = target; pose(); return; }
    const from = open; if (target > from) burst.fire();
    k.tw.add(0.9, (t) => { open = from + (target - from) * t; pose(); }, target ? easeOutBack : easeInOut);
  }, (_dt, t) => {
    const L = k.lit(), o = Math.min(1, Math.max(0, open));
    tMat.emissive.setRGB(0.5 * o, 0.34 * o, 0.1 * o).multiplyScalar(0.9 + 0.1 * Math.sin(t * 3.1));
    sparkle.opacity = o * L; pool.set(0.42 * o * L);
  });
};

// ───────────────────────── the Wardens' Tablet ─────────────────────────
CRYPT_FACTORIES.book = (def, env) => {
  const k = scaffold(def, env); const { g } = k;
  const s = new Sculpt(seedOf(def.id));
  s.add(chamferBox(0.66, 0.1, 0.3, 0.025, 1, 2), { pos: [0, 0.05, 0], ...STONE });
  s.add(chamferBox(0.56, 0.06, 0.22, 0.02, 2, 2), { pos: [0, 0.125, 0], ...PALE });
  s.push([0, 0.15, -0.02], [-0.1, 0, 0]);
  s.add(G.extrude([[-0.24, 0], [0.24, 0], [0.24, 0.5], [0.17, 0.62], [0, 0.67], [-0.17, 0.62], [-0.24, 0.5]], 0.1, 0.015), { color: '#9da2ac', top: '#b9bdc5', rough: 0.84, flat: true, vary: 0.05, zen: 0.4 });
  s.add(G.torus(0.075, 0.012, 5, 14), { pos: [0, 0.545, 0.052], ...BRASS });
  sigilUpright(s, [0, 0.545, 0.056], 0.09, 0, { color: PAL.goldBright, glow: 0.12, thick: 0.008 });
  for (const sx of [-1, 1]) s.add(G.ico(0.018, 0), { pos: [sx * 0.2, 0.05, 0.052], ...BRASS, flat: true });
  s.pop();
  s.add(G.ico(0.06, 0), { pos: [-0.24, 0.11, 0.1], scale: [1, 0.4, 0.8], color: PAL.stoneMoss, rough: 0.95, flat: true });
  for (const [x, hh] of [[0.24, 0.07], [0.29, 0.045]] as [number, number][]) s.add(G.cyl(0.018, 0.022, hh, 7), { pos: [x, 0.1 + hh / 2, 0.1], color: PAL.clothWhite, rough: 0.6 });
  k.part(s);
  // lines of Warden-script
  const scriptMat = paintedUnique();
  const sc = new Sculpt(7), rnd = mulberry32(seedOf(def.id));
  sc.push([0, 0.15, -0.02], [-0.1, 0, 0]);
  for (let row = 0; row < 7; row++) {
    let x = -0.19; const y = 0.44 - row * 0.056;
    while (x < 0.17) { const w = rr(rnd, 0.025, 0.07); if (x + w > 0.19) break; sc.add(G.box(w, 0.016, 0.006), { pos: [x + w / 2, y, 0.052], color: '#5d6680', rough: 0.5, vary: 0 }); x += w + 0.018; }
  }
  sc.pop();
  const script = k.part(sc, g, scriptMat); script.castShadow = false;
  const pool = env.pool(k.world(0, 0.02, 0.3), 0.9, PAL.arcane);
  let read = 0;
  return k.view(0.6, (st, animate) => {
    const target = st === 'read' ? 1 : 0;
    if (!animate) { read = target; return; }
    const from = read; k.tw.add(1.2, (t) => { read = from + (target - from) * t; });
  }, (_dt, t) => {
    const L = k.lit(), p = 0.75 + 0.25 * Math.sin(t * 1.7);
    scriptMat.emissive.setRGB((0.1 + 0.9 * read) * p, (0.2 + 0.5 * read) * p, (0.55 - 0.4 * read) * p).multiplyScalar(L);
    pool.set((0.12 + 0.1 * read) * L * p);
  });
};

// ───────────────────────── sarcophagi ─────────────────────────
CRYPT_FACTORIES.sarcophagus = (def, env) => {
  const k = scaffold(def, env); const { g } = k;
  const s = new Sculpt(seedOf(def.id));
  s.add(chamferBox(0.6, 0.07, 0.98, 0.02, 1, 2), { pos: [0, 0.035, 0], ...STONE, color: '#7b808c' });
  s.add(chamferBox(0.5, 0.27, 0.9, 0.025, 2, 1.5), { pos: [0, 0.2, 0], ...STONE });
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 3; i++) s.add(chamferBox(0.014, 0.15, 0.22, 0.005, 3), { pos: [sx * 0.252, 0.2, -0.29 + i * 0.29], color: '#646976', rough: 0.9, flat: true });
    for (const sz of [-1, 1]) s.add(chamferBox(0.07, 0.29, 0.07, 0.012, 4), { pos: [sx * 0.235, 0.205, sz * 0.435], ...PALE });
  }
  s.add(G.cyl(0.085, 0.085, 0.02, 10).rotateX(Math.PI / 2), { pos: [0, 0.2, 0.456], ...BRASS });
  sigilUpright(s, [0, 0.2, 0.468], 0.1, 0, { color: '#3a2c14', metal: 0.4, thick: 0.008 });
  // the open grave: a dark bed with what sleeps there (hidden inside the lid until it slides away)
  s.add(G.box(0.4, 0.008, 0.8), { pos: [0, 0.338, 0], color: '#1c1917', rough: 1, zen: 0.1, vary: 0.03 });
  s.add(G.sphere(0.048, 8, 6), { pos: [0, 0.36, -0.27], scale: [1, 0.7, 1.1], color: '#cfc5ac', rough: 0.75 });
  for (let i = 0; i < 4; i++) s.add(G.box(0.17 - i * 0.015, 0.014, 0.016), { pos: [0, 0.349, -0.17 + i * 0.045], color: '#cfc5ac', rough: 0.75 });
  for (const sx of [-1, 1]) { s.add(G.box(0.02, 0.014, 0.2), { pos: [sx * 0.045, 0.349, 0.12], color: '#c4baa2', rough: 0.75 }); s.add(G.box(0.018, 0.014, 0.16), { pos: [sx * 0.1, 0.349, -0.08], rot: [0, sx * 0.25, 0], color: '#c4baa2', rough: 0.75 }); }
  k.part(s);
  const lid = new THREE.Group(); lid.position.set(0, 0.335, 0); g.add(lid);
  const l = new Sculpt(seedOf(def.id) + 1);
  l.add(chamferBox(0.56, 0.075, 0.96, 0.022, 5, 2), { pos: [0, 0.038, 0], ...PALE });
  l.add(chamferBox(0.36, 0.04, 0.8, 0.02, 6, 1), { pos: [0, 0.09, 0], ...STONE });
  // effigy of a Warden at rest, a lantern on the breast
  const eff = { color: '#989da8', top: '#b4b8c1', rough: 0.85, vary: 0.04, zen: 0.5 } as const;
  l.add(G.sphere(0.13, 10, 7), { pos: [0, 0.125, 0.04], scale: [1, 0.42, 2.5], ...eff });
  l.add(G.sphere(0.058, 9, 7), { pos: [0, 0.15, -0.31], ...eff });
  l.add(G.rbox(0.2, 0.03, 0.14, 0.012), { pos: [0, 0.115, -0.33], ...eff, color: '#868b97' });
  l.add(G.cyl(0.03, 0.036, 0.06, 4), { pos: [0, 0.19, -0.08], rot: [0, Math.PI / 4, 0], ...BRASS, flat: true });
  l.add(G.cone(0.045, 0.035, 4), { pos: [0, 0.236, -0.08], rot: [0, Math.PI / 4, 0], ...BRASS, flat: true });
  for (const sx of [-1, 1]) l.add(G.box(0.02, 0.08, 0.9), { pos: [sx * 0.27, 0.04, 0], ...BRONZE });
  k.part(l, lid);
  const ghostMat = new THREE.MeshBasicMaterial({ color: '#7fc8ff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
  const ghost = new THREE.Mesh(new THREE.PlaneGeometry(0.38, 0.78), ghostMat); ghost.rotation.x = -Math.PI / 2; ghost.position.y = 0.37; ghost.renderOrder = 3; g.add(ghost);
  const side = new THREE.Vector3(1, 0, 0).applyAxisAngle(UP, g.rotation.y).z >= 0 ? 1 : -1;
  const dust = dustBurst(k.world(side * 0.2, 0.36, 0), 0.4, 0.9, 20);
  env.add(dust.points);
  let open = 0;
  const pose = (shake = 0) => { lid.position.set(side * 0.3 * open + shake, 0.335 - 0.085 * Math.max(0, open - 0.55) / 0.45, 0); lid.rotation.z = -side * 0.5 * Math.max(0, open - 0.5) / 0.5; lid.rotation.y = side * 0.09 * open; };
  pose();
  return k.view(0.5, (st, animate) => {
    const target = st === 'open' ? 1 : 0;
    if (!animate) { open = target; pose(); return; }
    const from = open; if (from !== target) dust.fire();
    k.tw.add(1.5, (t) => { const seg = Math.min(1, Math.floor(t * 2)), u = t * 2 - seg; open = from + (target - from) * (seg + (seg ? easeOutBounce(u) : easeInOut(u))) / 2; pose(seg ? 0 : Math.sin(t * 110) * 0.005); }, (t) => t, () => { open = target; pose(); });
  }, (_dt, t) => { ghostMat.opacity = Math.max(0, open) * 0.07 * (0.7 + 0.3 * Math.sin(t * 1.9 + g.position.x)) * k.lit(); ghost.visible = ghostMat.opacity > 0.01; });
};

// ───────────────────────── Seal of Iron (lever) ─────────────────────────
CRYPT_FACTORIES.lever = (def, env) => {
  const k = scaffold(def, env); const { g } = k;
  const s = new Sculpt(seedOf(def.id));
  s.add(chamferBox(0.5, 0.18, 0.4, 0.03, 1, 2), { pos: [0, 0.09, 0], ...STONE });
  s.add(chamferBox(0.3, 0.22, 0.24, 0.02, 2), { pos: [0, 0.29, 0], color: '#33363d', metal: 0.75, rough: 0.52, flat: true });
  s.add(G.box(0.24, 0.17, 0.014), { pos: [0, 0.3, 0.123], ...BRASS });
  s.add(G.box(0.05, 0.12, 0.016), { pos: [0, 0.32, 0.126], color: '#111214', rough: 0.9, vary: 0 });
  s.add(G.torus(0.2, 0.014, 5, 14, Math.PI), { pos: [0, 0.36, -0.02], ...BRASS });
  for (const sx of [-1, 1]) for (const y of [0.22, 0.38]) s.add(G.ico(0.016, 0), { pos: [sx * 0.1, y, 0.132], ...IRON, flat: true });
  s.add(G.cyl(0.085, 0.085, 0.025, 10).rotateX(Math.PI / 2), { pos: [0, 0.095, 0.205], color: '#3a3d44', metal: 0.75, rough: 0.5, flat: true });
  chain(s, [0.22, 0.34, -0.06], [0.3, 0.02, -0.14], 0.02, 0.04);
  k.part(s);
  const runeMat = paintedUnique();
  const rs = new Sculpt(3);
  rs.add(G.box(0.02, 0.1, 0.01), { pos: [0, 0.095, 0.221], color: '#1c1d21', rough: 0.6, vary: 0 });
  rs.add(G.box(0.1, 0.02, 0.01), { pos: [0, 0.095, 0.221], color: '#1c1d21', rough: 0.6, vary: 0 });
  rs.add(G.torus(0.06, 0.007, 4, 14), { pos: [0, 0.095, 0.221], color: '#1c1d21', rough: 0.6, vary: 0 });
  k.part(rs, g, runeMat);
  const arm = new THREE.Group(); arm.position.set(0, 0.34, 0.03); g.add(arm);
  const a = new Sculpt(4);
  a.add(G.cyl(0.02, 0.026, 0.46, 7), { pos: [0, 0.23, 0], ...IRON });
  a.add(G.cyl(0.03, 0.03, 0.14, 8), { pos: [0, 0.37, 0], color: PAL.leatherRed, rough: 0.7 });
  a.add(G.sphere(0.052, 10, 8), { pos: [0, 0.48, 0], ...BRASS });
  a.add(G.cyl(0.05, 0.05, 0.07, 10).rotateX(Math.PI / 2), { pos: [0, 0, 0], ...BRASS });
  k.part(a, arm);
  const sparks = sparkBurst(k.world(0, 0.36, 0.1), PAL.lanternHot, PAL.ember, 22, 1.0);
  env.add(sparks.points);
  let down = 0, seal = 0;
  const pose = () => { arm.rotation.z = 0.62 - 1.24 * down; };
  pose();
  return k.view(0.6, (st, animate) => {
    const target = st === 'down' ? 1 : 0;
    env.hooks.seals.iron = target > 0;
    for (const f of env.hooks.onSeal) f('iron', target > 0, animate);
    if (!animate) { down = target; seal = target; pose(); return; }
    const from = down, s0 = seal;
    k.tw.add(0.55, (t) => { down = from + (target - from) * t; pose(); }, easeOutBounce, () => { if (target) sparks.fire(); });
    k.tw.add(1.3, (t) => { seal = s0 + (target - s0) * t; });
  }, (_dt, t) => { const p = (0.85 + 0.15 * Math.sin(t * 2.6)) * seal; runeMat.emissive.setRGB(1.7 * p, 0.5 * p, 0.1 * p); });
};

// ───────────────────────── rune pylons ─────────────────────────
CRYPT_FACTORIES.pylon = (def, env) => {
  const k = scaffold(def, env); const { g } = k;
  const granite = { color: '#6f7482', top: '#888d99', rough: 0.86, flat: true, vary: 0.05, zen: 0.42 } as const;
  const s = new Sculpt(seedOf(def.id));
  s.add(chamferBox(0.56, 0.1, 0.56, 0.025, 1, 2), { pos: [0, 0.05, 0], ...granite });
  s.add(chamferBox(0.44, 0.09, 0.44, 0.02, 2, 2), { pos: [0, 0.145, 0], ...granite, color: '#7b808d' });
  s.add(G.box(0.46, 0.025, 0.46), { pos: [0, 0.1, 0], color: PAL.bronze, metal: 0.72, rough: 0.5 });
  s.add(G.cyl(0.165, 0.2, 0.46, 4), { pos: [0, 0.42, 0], rot: [0, Math.PI / 4, 0], ...granite });
  k.part(s);
  const topG = new THREE.Group(); topG.position.set(0, 0.65, 0); g.add(topG);
  const us = new Sculpt(seedOf(def.id) + 1);
  us.add(G.cyl(0.13, 0.165, 0.46, 4), { pos: [0, 0.23, 0], rot: [0, Math.PI / 4, 0], ...granite });
  us.add(chamferBox(0.26, 0.05, 0.26, 0.012, 3), { pos: [0, 0.48, 0], color: PAL.bronze, metal: 0.72, rough: 0.5, flat: true });
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + 0.78, c = Math.cos(a), z = Math.sin(a); us.add(G.tube([[c * 0.13, 0.5, z * 0.13], [c * 0.17, 0.6, z * 0.17], [c * 0.11, 0.7, z * 0.11]], (t) => 0.018 - t * 0.01, 5, 4), { color: PAL.bronze, metal: 0.72, rough: 0.5 }); }
  k.part(us, topG);
  // runes: carved strokes on all four faces (their own material so they can burn or go dark)
  const runeMat = new THREE.MeshBasicMaterial({ color: '#a060ff' });
  const rnd = mulberry32(seedOf(def.id) + 9);
  const strokes = (sc: Sculpt, y0: number, y1: number, r0: number, r1: number, oy: number) => {
    for (let f = 0; f < 4; f++) {
      sc.push([0, 0, 0], [0, f * Math.PI / 2, 0]);
      for (let i = 0; i < 3; i++) {
        const y = y0 + (i + 0.5) / 3 * (y1 - y0), ap = (r0 + (r1 - r0) * (y - y0) / (y1 - y0)) * 0.7071 + 0.003;
        const kind = Math.floor(rnd() * 4);
        const st = (dx: number, dy: number, w: number, hh: number, rot = 0) => sc.add(G.box(w, hh, 0.006), { pos: [dx, y + dy - oy, ap], rot: [0.075, 0, rot], color: '#ffffff', vary: 0, zen: 0 });
        st(0, 0, 0.014, 0.1);
        if (kind === 0) { st(0.025, 0.02, 0.05, 0.012, 0.6); st(-0.025, -0.02, 0.05, 0.012, 0.6); }
        else if (kind === 1) { st(0, 0.035, 0.07, 0.012); st(0.02, -0.02, 0.04, 0.012, -0.7); }
        else if (kind === 2) { st(0.03, 0, 0.012, 0.06); st(0.015, 0.03, 0.04, 0.012); st(0.015, -0.03, 0.04, 0.012); }
        else { st(-0.02, 0.02, 0.05, 0.012, -0.7); st(0.02, 0.02, 0.05, 0.012, 0.7); }
      }
      sc.pop();
    }
  };
  const r1s = new Sculpt(1), r2s = new Sculpt(2);
  strokes(r1s, 0.22, 0.63, 0.2, 0.165, 0); strokes(r2s, 0.67, 1.08, 0.165, 0.13, 0.65);
  g.add(new THREE.Mesh(r1s.build(), runeMat)); topG.add(new THREE.Mesh(r2s.build(), runeMat));
  // floating keystone
  const keyMat = paintedUnique();
  const key = new THREE.Group(); topG.add(key);
  const ks = new Sculpt(5);
  ks.add(G.ico(0.085, 0), { scale: [0.8, 1.35, 0.8], color: '#8f78c8', top: '#c9b8f5', rough: 0.25, flat: true, vary: 0.03 });
  k.part(ks, key, keyMat);
  halo ??= softDisc(128, 2.2);
  const aura = new THREE.Sprite(new THREE.SpriteMaterial({ map: halo, color: '#a070ff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  aura.scale.setScalar(0.9); key.add(aura);
  const tip = k.world(0, 1.42, 0);
  const light = env.light('#9b6bff', 5.5, k.world(0, 1.35, 0), 0.06);
  const pool = env.pool(k.world(0, 0.02, 0), 1.35, '#9060ff');
  const motes = loopParticles({
    count: 16, color: '#d0b0ff', color2: '#7a4cff', additive: true, opacity: 0, sway: 0.12, swayFreq: 1.3, grow: 0.3, seed: seedOf(def.id),
    spawn: (_i, r, p) => { const f = Math.floor(r() * 4) * Math.PI / 2, d = 0.15; p.origin.set(tip.x + Math.cos(f) * d, tip.y - 1.2 + r() * 0.3, tip.z + Math.sin(f) * d); p.vel.set(0, 0.3 + r() * 0.25, 0); p.life = 2.4 + r() * 1.4; p.size = 0.025 + r() * 0.025; },
  });
  const smoke = dustBurst(tip, 0.2, 0.2, 14, '#6a6480');
  const chips = dustBurst(k.world(0, 0.6, 0), 0.5, 0.5, 18);
  env.add(motes.points); env.add(smoke.points); env.add(chips.points);
  let power = 1, broken = 0, state = 'active';
  const pose = () => {
    topG.rotation.z = 0.42 * broken; topG.position.set(0.05 * broken, 0.65 - 0.03 * broken, 0); topG.rotation.x = -0.12 * broken;
  };
  return k.view(0.9, (st, animate) => {
    const active = st === 'active', smashed = st === 'shattered' || st === 'toppled' || st === 'broken';
    const was = state; state = st;
    env.hooks.pylons.set(def.id, active);
    for (const f of env.hooks.onPylon) f(def.id, active, animate);
    const target = active ? 1 : 0, bt = smashed ? 1 : 0;
    if (!animate) { power = target; broken = bt; pose(); return; }
    const p0 = power, b0 = broken;
    if (!active && was === 'active') smoke.fire();
    // gutter: the runes stutter before they fail
    k.tw.add(active ? 1.2 : 1.5, (t) => { power = active ? p0 + (1 - p0) * t : p0 * (1 - t) * (0.55 + 0.45 * Math.sin(t * 46)); }, (t) => t, () => { power = target; });
    if (bt !== b0) { if (bt) chips.fire(); k.tw.add(0.8, (t) => { broken = b0 + (bt - b0) * t; pose(); }, easeOutBounce); }
  }, (dt, t) => {
    const L = k.lit(), p = Math.max(0, power), pulse = 0.82 + 0.18 * Math.sin(t * 2.3 + g.position.x);
    runeMat.color.setRGB(0.05 + 0.62 * p * pulse, 0.045 + 0.24 * p * pulse, 0.075 + 1.9 * p * pulse);
    keyMat.emissive.setRGB(0.5 * p * pulse, 0.26 * p * pulse, 1.25 * p * pulse);
    keyMat.color.setScalar(0.45 + 0.55 * p);
    // the keystone floats while the pylon burns, and settles askew in the claws when it fails
    key.position.set(0.03 * (1 - p), 0.6 + p * (0.17 + Math.sin(t * 1.5 + g.position.x) * 0.025), 0);
    key.rotation.set(0.5 * (1 - p), key.rotation.y + dt * p * 0.9, 0.35 * (1 - p));
    aura.material.opacity = 0.42 * p * pulse * L;
    light.set(2.5 * p * L * pulse); pool.set(0.36 * p * L * pulse); motes.opacity = p * L;
  });
};

// ───────────────────────── the Lantern Dais ─────────────────────────
CRYPT_FACTORIES.pedestal = (def, env) => {
  const k = scaffold(def, env); const { g } = k;
  const marble = { color: '#96989e', top: '#a6a8ad', rough: 0.82, flat: true, vary: 0.04, zen: 0.42 } as const;
  const s = new Sculpt(seedOf(def.id));
  s.add(chamferBox(1.56, 0.1, 0.74, 0.025, 1, 1.5), { pos: [0, 0.05, 0], ...marble, color: '#8b8d94' });
  s.add(chamferBox(1.16, 0.1, 0.58, 0.022, 2, 1.5), { pos: [0, 0.15, 0], ...marble });
  s.add(G.box(1.18, 0.022, 0.6), { pos: [0, 0.105, 0], ...BRASS });
  s.add(G.lathe([[0.26, 0], [0.22, 0.04], [0.16, 0.1], [0.14, 0.3], [0.18, 0.36], [0.24, 0.4], [0.22, 0.44], [0.05, 0.45]], 8), { pos: [0, 0.2, 0], ...marble });
  s.add(G.torus(0.165, 0.014, 5, 16).rotateX(Math.PI / 2), { pos: [0, 0.31, 0], ...BRASS });
  sigilUpright(s, [0, 0.15, 0.293], 0.085, 0, { color: PAL.goldBright, glow: 0.1, thick: 0.008 });
  // brass cradle
  s.add(G.torus(0.16, 0.018, 6, 18).rotateX(Math.PI / 2), { pos: [0, 0.655, 0], ...BRASS });
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + 0.78, c = Math.cos(a), z = Math.sin(a); s.add(G.tube([[c * 0.15, 0.65, z * 0.15], [c * 0.21, 0.72, z * 0.21], [c * 0.17, 0.82, z * 0.17], [c * 0.12, 0.86, z * 0.12]], (t) => 0.02 - t * 0.012, 5, 4), { ...BRASS }); }
  // flanking iron stanchions, chained to the cradle: the Wardens bound their light in place
  for (const sx of [-1, 1]) {
    s.add(G.cyl(0.05, 0.065, 0.05, 8), { pos: [sx * 0.64, 0.125, 0], ...IRON });
    s.add(G.cyl(0.018, 0.022, 0.8, 6), { pos: [sx * 0.64, 0.5, 0], ...IRON });
    s.add(G.tube([[sx * 0.64, 0.9, 0], [sx * 0.64, 0.98, 0], [sx * 0.58, 1.02, 0], [sx * 0.54, 0.97, 0]], 0.012, 5, 4), { ...IRON });
    s.add(G.sphere(0.03, 8, 6), { pos: [sx * 0.64, 0.9, 0], ...BRASS });
    chain(s, [sx * 0.55, 0.96, 0], [sx * 0.17, 0.67, 0], 0.1, 0.04);
    for (const [dx, hh] of [[0.0, 0.07], [0.06, 0.05]] as [number, number][]) s.add(G.cyl(0.016, 0.02, hh, 6), { pos: [sx * (0.42 + dx), 0.2 + hh / 2, 0.16], color: PAL.clothWhite, rough: 0.6 });
  }
  k.part(s);

  // ── the Forgotten Lantern ──
  const lan = new THREE.Group(); lan.position.set(0, 1.0, 0); g.add(lan);
  const lanMat = paintedUnique();
  const b = new Sculpt(31);
  const brass = { color: '#c29a4c', metal: 0.8, rough: 0.42, vary: 0.03 } as const, dark = { color: '#7a5a2c', metal: 0.75, rough: 0.48, vary: 0.03 } as const;
  b.add(G.cone(0.03, 0.08, 6), { pos: [0, -0.215, 0], rot: [Math.PI, 0, 0], ...brass });
  b.add(G.sphere(0.022, 7, 6), { pos: [0, -0.262, 0], ...GOLD });
  b.add(G.cyl(0.115, 0.085, 0.035, 6), { pos: [0, -0.158, 0], ...dark, flat: true });
  b.add(G.cyl(0.122, 0.122, 0.014, 6), { pos: [0, -0.136, 0], ...brass, flat: true });
  for (let i = 0; i < 6; i++) {
    const a = i * Math.PI / 3 + Math.PI / 6, c = Math.cos(a) * 0.094, z = Math.sin(a) * 0.094;
    b.add(G.cyl(0.0085, 0.0085, 0.26, 5), { pos: [c, 0, z], ...brass });
    b.add(G.sphere(0.014, 6, 5), { pos: [c, 0.13, z], ...GOLD });
    // filigree: a little pointed arch and a cross-bar across every pane
    const a2 = i * Math.PI / 3, m = new THREE.Matrix4().makeRotationY(-a2 + Math.PI / 2).setPosition(Math.cos(a2) * 0.081, 0, Math.sin(a2) * 0.081);
    b.add(G.torus(0.045, 0.005, 4, 8, Math.PI), { matrix: m.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.055, 0)), ...brass });
    b.add(G.box(0.095, 0.007, 0.006), { matrix: m.clone().multiply(new THREE.Matrix4().makeTranslation(0, -0.07, 0)), ...brass });
    b.add(G.box(0.006, 0.05, 0.006), { matrix: m.clone().multiply(new THREE.Matrix4().makeTranslation(0, -0.1, 0)), ...brass });
    // roof rib
    b.add(G.tube([[c * 1.42, 0.135, z * 1.42], [c * 0.8, 0.19, z * 0.8], [c * 0.22, 0.255, z * 0.22]], 0.007, 4, 3), { ...GOLD });
  }
  b.add(G.cyl(0.142, 0.128, 0.018, 6), { pos: [0, 0.135, 0], ...brass, flat: true });
  b.add(G.cone(0.135, 0.12, 6), { pos: [0, 0.2, 0], ...dark, flat: true });
  b.add(G.sphere(0.026, 8, 6), { pos: [0, 0.268, 0], ...GOLD });
  b.add(G.torus(0.036, 0.008, 5, 12), { pos: [0, 0.325, 0], ...brass });
  for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3 + Math.PI / 6; b.add(G.cone(0.012, 0.035, 4), { pos: [Math.cos(a) * 0.132, 0.105, Math.sin(a) * 0.132], rot: [Math.PI, 0, 0], ...GOLD }); }
  k.part(b, lan, lanMat);
  const mkGlass = (c: string, c2: string) => { const gs = new Sculpt(1); gs.add(G.cyl(0.086, 0.086, 0.25, 6), { color: c, top: c2, glow: 0.42, rough: 0.3, vary: 0 }); const m = gs.mesh(paintedUnique()); m.castShadow = false; lan.add(m); return m; };
  const glassGold = mkGlass('#ffb648', '#ffe2a0'), glassBlue = mkGlass('#58a8ff', '#c8ecff');
  halo ??= softDisc(128, 2.2);
  const haloMat = new THREE.SpriteMaterial({ map: halo, color: PAL.lantern, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false });
  const aura = new THREE.Sprite(haloMat); aura.scale.setScalar(1.9); lan.add(aura);
  const c0 = k.world(0, 1.0, 0);
  const light = env.light(PAL.lantern, 10, k.world(0, 1.75, 0.3), 0.07);
  const pool = env.pool(k.world(0, 0.03, 0.2), 2.6, PAL.lantern);
  const motes = loopParticles({
    count: 26, color: PAL.lanternHot, color2: PAL.lantern, additive: true, opacity: 0, sway: 0.3, swayFreq: 0.9, grow: 0.5, blink: 0.4, seed: 17,
    spawn: (_i, r, p) => { const a = r() * 6.28, d = 0.2 + r() * 0.35; p.origin.set(c0.x + Math.cos(a) * d, c0.y - 0.25 + r() * 0.4, c0.z + Math.sin(a) * d); p.vel.set(-Math.sin(a) * 0.12, 0.08 + r() * 0.14, Math.cos(a) * 0.12); p.life = 3 + r() * 2.5; p.size = 0.025 + r() * 0.03; },
  });
  const burst = sparkBurst(c0, PAL.lanternHot, PAL.lantern, 40, 1.2);
  env.add(motes.points); env.add(burst.points);
  let present = 1, cold = 0, lift = 0;
  const colGold = new THREE.Color(PAL.lantern), colBlue = new THREE.Color('#78b8ff'), col = new THREE.Color();
  return k.view(1.05, (st, animate) => {
    const here = !(st === 'empty' || st === 'taken'), tCold = st === 'restless' ? 1 : 0;
    for (const f of env.hooks.onLantern) f(here, animate);
    if (!animate) { present = here ? 1 : 0; cold = tCold; lift = 0; return; }
    const p0 = present, c1 = cold;
    k.tw.add(1.2, (t) => { cold = c1 + (tCold - c1) * t; });
    if (here && p0 < 1) k.tw.add(1.2, (t) => { present = p0 + (1 - p0) * t; lift = 0.5 * (1 - t); }, easeOutBack);
    else if (!here && p0 > 0) { burst.fire(); k.tw.add(1.5, (t) => { lift = easeInOut(Math.min(1, t * 1.4)) * 0.55; present = p0 * (1 - Math.max(0, (t - 0.45) / 0.55)); }, (t) => t, () => { present = 0; }); }
  }, (dt, t) => {
    const L = k.lit(), p = Math.max(0, present);
    // restless: a quick, uneasy flutter; calm: a slow breath
    const flick = cold > 0.5 ? 0.72 + 0.2 * Math.sin(t * 9.1) + 0.12 * Math.sin(t * 23.7) : 0.92 + 0.08 * Math.sin(t * 1.9);
    lan.visible = p > 0.01; lan.scale.setScalar(Math.max(0.001, Math.min(1, p * 1.2)));
    lan.position.y = 1.0 + lift + Math.sin(t * 1.1) * 0.022; lan.rotation.y += dt * 0.35;
    glassBlue.visible = cold > 0.5; glassGold.visible = !glassBlue.visible;
    col.copy(colGold).lerp(colBlue, cold);
    light.light.color.copy(col); haloMat.color.copy(col);
    (pool.mesh.material as THREE.MeshBasicMaterial).color.copy(col);
    haloMat.opacity = 0.11 * p * flick * L;
    light.set(3.4 * p * flick * L); pool.set(0.34 * p * flick * L); motes.opacity = p * L;
  });
};
