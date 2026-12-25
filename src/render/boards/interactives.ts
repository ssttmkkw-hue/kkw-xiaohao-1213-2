import * as THREE from 'three';
import { createMini } from '../minis';
import type { ObjectKind } from '../../engine/types';
import { BoardContext, facingToRot, type ObjectFactory, type ObjectView } from './context';
import { G, Sculpt } from '../kit/geo';
import { painted } from '../kit/materials';
import { PAL } from '../kit/palette';
import { barrel, crate, noticeBoard } from './props';
import { lanternBody } from './buildings';
import { loopParticles } from '../kit/ambient';

/**
 * Interactive object views. Each factory sculpts the object and returns an ObjectView whose setState()
 * plays a visible change in the 3D world (doors swing, chests open, lanterns kindle…).
 * Board-specific kinds register themselves in OBJECT_FACTORIES.
 */
export const OBJECT_FACTORIES: Partial<Record<ObjectKind, ObjectFactory>> = {};

/** tiny tween helper for object animations */
export class Tween {
  private items: { t: number; dur: number; fn: (k: number) => void; ease: (k: number) => number; done?: () => void }[] = [];
  add(dur: number, fn: (k: number) => void, ease: (k: number) => number = easeInOut, done?: () => void): void { this.items.push({ t: 0, dur, fn, ease, done }); }
  update(dt: number): void {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.t = Math.min(it.dur, it.t + dt);
      it.fn(it.ease(it.t / it.dur));
      if (it.t >= it.dur) { this.items.splice(i, 1); it.done?.(); }
    }
  }
  get active(): boolean { return this.items.length > 0; }
}
export const easeInOut = (k: number) => k * k * (3 - 2 * k);
export const easeOutBack = (k: number) => { const c = 1.70158; return 1 + (c + 1) * Math.pow(k - 1, 3) + c * Math.pow(k - 1, 2); };
export const easeOutBounce = (k: number) => { const n = 7.5625, d = 2.75; if (k < 1 / d) return n * k * k; if (k < 2 / d) return n * (k -= 1.5 / d) * k + 0.75; if (k < 2.5 / d) return n * (k -= 2.25 / d) * k + 0.9375; return n * (k -= 2.625 / d) * k + 0.984375; };

/** footprint centre of an object in world space (ground level) */
export function objectOrigin(def: { pos: { x: number; y: number }; size?: { w: number; h: number } }, ctx: BoardContext): THREE.Vector3 {
  const w = def.size?.w ?? 1, h = def.size?.h ?? 1;
  const x = ctx.wx(def.pos.x) + (w - 1) / 2, z = ctx.wz(def.pos.y) + (h - 1) / 2;
  const y = ctx.def.theme === 'crypt' ? ctx.tileTop(def.pos.x, def.pos.y) : ctx.heightAt(x, z);
  return new THREE.Vector3(x, y, z);
}

export function simpleView(id: string, group: THREE.Group, anchorY = 0.5, setState: (s: string, animate: boolean) => void = () => {}, update?: (dt: number, t: number) => void): ObjectView {
  return { id, group, anchor: group.position.clone().add(new THREE.Vector3(0, anchorY, 0)), setState, update };
}

/** static sculpted prop as an object view */
function staticProp(build: (s: Sculpt) => void, anchorY = 0.4): ObjectFactory {
  return (def, ctx) => {
    const g = new THREE.Group();
    g.position.copy(objectOrigin(def, ctx)); g.rotation.y = facingToRot(def.facing);
    const s = new Sculpt(def.id.length * 7 + def.pos.x);
    build(s);
    g.add(s.mesh(painted()));
    return simpleView(def.id, g, anchorY);
  };
}

OBJECT_FACTORIES.barrel = staticProp((s) => barrel(s, [0, 0, 0], 1.1, 3));
OBJECT_FACTORIES.crate = staticProp((s) => { crate(s, [-0.1, 0, 0.05], 0.36, 1, 0.2); crate(s, [0.2, 0, -0.15], 0.28, 2, -0.4); crate(s, [-0.05, 0.36, 0.02], 0.26, 3, 0.7); });
OBJECT_FACTORIES.sign = staticProp((s) => noticeBoard(s, [0, 0, 0], 0), 0.7);
OBJECT_FACTORIES.fountain = (def, ctx) => { const g = new THREE.Group(); g.position.copy(objectOrigin(def, ctx)); return simpleView(def.id, g, 1.2); };

// ── The Lantern Shrine: empty and cold → the Lantern returns and every lamp answers ──
OBJECT_FACTORIES.shrine = (def, ctx) => {
  const g = new THREE.Group();
  g.position.copy(objectOrigin(def, ctx)); g.rotation.y = facingToRot(def.facing);
  const s = new Sculpt(77);
  // stepped stone plinth
  s.add(G.cyl(0.4, 0.44, 0.1, 8), { pos: [0, 0.05, 0], color: PAL.stone, flat: true, rough: 0.9 });
  s.add(G.cyl(0.3, 0.34, 0.1, 8), { pos: [0, 0.15, 0], color: PAL.stoneLight, flat: true, rough: 0.9 });
  s.add(G.lathe([[0.2, 0], [0.16, 0.05], [0.13, 0.32], [0.17, 0.38], [0.2, 0.42], [0.12, 0.44]], 8), { pos: [0, 0.2, 0], color: PAL.stoneWarm, top: PAL.stoneLight, flat: true, rough: 0.85 });
  // wrought-iron arch with a hook
  s.add(G.tube([[-0.19, 0.6, 0], [-0.24, 1.0, 0], [-0.12, 1.32, 0], [0, 1.4, 0], [0.12, 1.32, 0], [0.24, 1.0, 0], [0.19, 0.6, 0]], 0.022, 6, 5), { color: PAL.ironDark, metal: 0.9, rough: 0.45 });
  for (const sx of [-1, 1]) s.add(G.tube([[sx * 0.24, 1.0, 0], [sx * 0.34, 1.1, 0], [sx * 0.3, 1.22, 0], [sx * 0.22, 1.16, 0]], 0.012, 5, 4), { color: PAL.ironDark, metal: 0.9, rough: 0.45 });
  s.add(G.torus(0.03, 0.008, 5, 10), { pos: [0, 1.36, 0], color: PAL.brass, metal: 1, rough: 0.3 });
  // old offerings: candles & a ribbon
  for (const [x, z, h] of [[-0.24, 0.2, 0.07], [0.26, 0.16, 0.1], [0.1, 0.3, 0.06]] as [number, number, number][]) s.add(G.cyl(0.022, 0.026, h, 7), { pos: [x, 0.2 + h / 2, z], color: PAL.clothWhite, rough: 0.6 });
  g.add(s.mesh(painted()));
  // the Lantern itself (hidden until returned)
  const lg = new THREE.Group(); lg.position.set(0, 1.14, 0);
  const ls = new Sculpt(78);
  lanternBody(ls, [0, 0, 0], 2.6, 4.2);
  ls.add(G.cyl(0.004, 0.004, 0.12, 4), { pos: [0, 0.3, 0], color: PAL.brass, metal: 1 });
  lg.add(ls.mesh(painted()));
  g.add(lg);
  const light = new THREE.PointLight(PAL.lantern, 0, 14, 1.4);
  light.position.set(0, 1.15, 0); g.add(light);
  const sparks = loopParticles({
    count: 40, color: PAL.lanternHot, color2: PAL.lantern, additive: true, sway: 0.5, swayFreq: 0.8, grow: 0.4,
    spawn: (_i, r, p) => { const a = r() * 6.28; p.origin.set(Math.cos(a) * 0.1, 1.1, Math.sin(a) * 0.1); p.vel.set(Math.cos(a) * 0.25, 0.35 + r() * 0.4, Math.sin(a) * 0.25); p.life = 3 + r() * 2; p.size = 0.04 + r() * 0.03; },
  });
  g.add(sparks.points);
  const tw = new Tween();
  let lit = 0;
  const apply = () => { lg.visible = lit > 0.001; lg.scale.setScalar(Math.max(0.001, lit)); light.intensity = lit * 9 * (0.92 + Math.sin(performance.now() * 0.004) * 0.08); sparks.opacity = lit; };
  apply();
  return {
    id: def.id, group: g, anchor: g.position.clone().add(new THREE.Vector3(0, 1.15, 0)),
    setState: (st, animate) => {
      const target = st === 'lit' ? 1 : 0;
      if (!animate) { lit = target; apply(); return; }
      const from = lit;
      tw.add(2.2, (k) => { lit = from + (target - from) * k; }, easeOutBack);
    },
    update: (dt) => { tw.update(dt); apply(); },
  };
};

// ── Hilda's bellows + anvil ──
OBJECT_FACTORIES.anvil = (def, ctx) => {
  const g = new THREE.Group();
  g.position.copy(objectOrigin(def, ctx));
  const s = new Sculpt(81);
  // anvil on a stump
  s.add(G.cyl(0.17, 0.2, 0.26, 9), { pos: [0.18, 0.13, 0.1], color: PAL.bark, top: PAL.woodPale, rough: 0.95, flat: true });
  s.add(G.rbox(0.3, 0.07, 0.14, 0.015), { pos: [0.18, 0.4, 0.1], color: PAL.ironDark, metal: 0.9, rough: 0.4 });
  s.add(G.rbox(0.14, 0.09, 0.1, 0.015), { pos: [0.18, 0.31, 0.1], color: PAL.ironDark, metal: 0.9, rough: 0.5 });
  s.add(G.cone(0.05, 0.16, 8).rotateZ(-Math.PI / 2), { pos: [0.4, 0.4, 0.1], color: PAL.ironDark, metal: 0.9, rough: 0.4 });
  s.add(G.rbox(0.035, 0.035, 0.26, 0.008), { pos: [0.12, 0.46, 0.08], rot: [0, 0.5, 0.1], color: PAL.woodPale });
  s.add(G.rbox(0.07, 0.06, 0.1, 0.01), { pos: [0.06, 0.47, 0.18], rot: [0, 0.5, 0], color: PAL.steel, metal: 1, rough: 0.35 });
  // bellows frame
  s.add(G.plank(0.05, 0.5, 0.05, 1), { pos: [-0.25, 0.25, -0.2], color: PAL.woodDark });
  s.add(G.plank(0.05, 0.5, 0.05, 2), { pos: [-0.25, 0.25, 0.12], color: PAL.woodDark });
  g.add(s.mesh(painted()));
  const bl = new THREE.Group(); bl.position.set(-0.25, 0.42, -0.04);
  const bs = new Sculpt(82);
  bs.add(G.extrude([[-0.02, -0.14], [0.34, -0.03], [0.34, 0.03], [-0.02, 0.14]], 0.05, 0.008).rotateX(Math.PI / 2), { pos: [0.02, 0.04, 0], color: PAL.woodWarm, top: PAL.woodLight });
  bs.add(G.extrude([[-0.02, -0.13], [0.32, -0.03], [0.32, 0.03], [-0.02, 0.13]], 0.07, 0.008).rotateX(Math.PI / 2), { pos: [0.02, -0.02, 0], color: PAL.leather, rough: 0.7 });
  bs.add(G.extrude([[-0.02, -0.14], [0.34, -0.03], [0.34, 0.03], [-0.02, 0.14]], 0.05, 0.008).rotateX(Math.PI / 2), { pos: [0.02, -0.08, 0], color: PAL.woodWarm });
  bs.add(G.plank(0.4, 0.03, 0.03, 3), { pos: [-0.2, 0.08, 0], rot: [0, 0, 0.25], color: PAL.woodPale });
  bl.add(bs.mesh(painted()));
  g.add(bl);
  let working = false;
  return {
    id: def.id, group: g, anchor: g.position.clone().add(new THREE.Vector3(0, 0.5, 0)),
    setState: (st) => { working = st === 'working'; },
    update: (_dt, t) => { bl.rotation.z = working ? Math.sin(t * 3.2) * 0.16 : 0.1; bl.scale.y = working ? 1 + Math.sin(t * 3.2) * 0.25 : 0.8; },
  };
};

// ── Pip's kite, snagged in the elm ──
OBJECT_FACTORIES.kite = (def, ctx) => {
  const g = new THREE.Group();
  const o = objectOrigin(def, ctx);
  g.position.set(o.x - 0.35, o.y, o.z + 0.3);
  const k = new THREE.Group(); k.position.set(0, 1.75, 0); k.rotation.set(0.5, 0.6, 0.35);
  const s = new Sculpt(88);
  s.add(G.extrude([[0, 0.24], [0.15, 0.04], [0, -0.2], [-0.15, 0.04]], 0.008), { color: PAL.clothRed, top: '#e8563a', rough: 0.8, zen: 0.2 });
  s.add(G.box(0.012, 0.44, 0.012), { pos: [0, 0.02, 0.008], color: PAL.woodPale });
  s.add(G.box(0.3, 0.012, 0.012), { pos: [0, 0.04, 0.008], color: PAL.woodPale });
  for (let i = 0; i < 4; i++) s.add(G.extrude([[0, 0.03], [0.03, 0], [0, -0.03], [-0.03, 0]], 0.006), { pos: [Math.sin(i * 1.4) * 0.05, -0.28 - i * 0.09, 0], color: i % 2 ? PAL.goldBright : PAL.clothWhite, zen: 0.2 });
  k.add(s.mesh(painted({ doubleSide: true })));
  g.add(k);
  const tw = new Tween();
  let state = 'stuck';
  return {
    id: def.id, group: g, anchor: g.position.clone().add(new THREE.Vector3(0, 1.75, 0)),
    setState: (st, animate) => {
      state = st;
      if (st === 'stuck') return;
      const land = new THREE.Vector3(-0.5, 0.12, 0.6);
      if (!animate) { k.position.copy(land); k.rotation.set(-1.4, 0.3, 0); return; }
      const from = k.position.clone();
      tw.add(1.6, (kk) => { k.position.lerpVectors(from, land, kk); k.position.x += Math.sin(kk * 9) * 0.15 * (1 - kk); k.rotation.set(0.5 - 1.9 * kk, 0.6 + Math.sin(kk * 7) * 0.5, 0.35 * (1 - kk)); });
    },
    update: (dt, t) => { tw.update(dt); if (state === 'stuck') { k.rotation.z = 0.35 + Math.sin(t * 2.1) * 0.08; k.rotation.x = 0.5 + Math.sin(t * 1.3) * 0.05; } },
  };
};

/** Instantiate every object of the board through the registry and register the views on the context. */
// ───────────── villagers & other standing figures ─────────────
OBJECT_FACTORIES.npc = (def, ctx) => {
  const model = String(def.props?.model ?? 'villager');
  let seed = 0; for (const ch of def.id) seed = (seed * 31 + ch.charCodeAt(0)) % 997;
  const mini = createMini(model, seed / 997);
  const o = objectOrigin(def, ctx);
  // purely visual staging offset (in tiles) so a figure can lean in to their work without changing the rules footprint
  o.x += Number(def.props?.offsetX ?? 0); o.z += Number(def.props?.offsetY ?? 0);
  mini.setPosition(o).face(facingToRot(def.facing), true);
  const home = model === 'smith' ? 'work' : 'idle';
  const view: ObjectView = {
    id: def.id, group: mini.group, anchor: o.clone().add(new THREE.Vector3(0, mini.height, 0)), mini,
    setState(state, animate) {
      if (state === 'gone') { void mini.fadeTo(0, animate ? 0.8 : 0.001); return; }
      void mini.fadeTo(1, animate ? 0.5 : 0.001);
      mini.setBase(state === 'talk' ? 'talk' : state === 'cheer' || state === 'festival' ? 'cheer' : home, 0.3);
    },
    update(dt, time) { mini.update(dt, time); },
  };
  return view;
};

export function buildObjects(ctx: BoardContext, skip: ObjectKind[] = [], extra: Partial<Record<ObjectKind, ObjectFactory>> = {}): void {
  for (const def of ctx.def.objects) {
    if (skip.includes(def.kind)) continue;
    const f = extra[def.kind] ?? OBJECT_FACTORIES[def.kind];
    if (!f) continue;
    const view = f(def, ctx);
    if (!view) continue;
    view.group.name = `obj:${def.id}`;
    view.group.userData.objectId = def.id;
    ctx.group.add(view.group);
    ctx.objects.set(def.id, view);
    view.setState(def.state, false);
  }
}
