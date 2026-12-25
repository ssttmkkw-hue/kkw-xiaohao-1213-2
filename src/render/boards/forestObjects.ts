import * as THREE from 'three';
import type { ObjectKind } from '../../engine/types';
import type { Stage } from '../core/stage';
import { createMini } from '../minis';
import { BoardContext, facingToRot, type ObjectFactory, type ObjectView } from './context';
import { objectOrigin } from './interactives';
import { G, Sculpt, jitter, type V3 } from '../kit/geo';
import { painted } from '../kit/materials';
import { PAL } from '../kit/palette';
import { fbm, mulberry32, rpick, rrange, smooth } from '../kit/noise';
import { loopParticles, smoke } from '../kit/ambient';
import { softDisc } from '../kit/textures';
import { WW, blob, shrooms } from './forestFlora';

/**
 * Whisperwood interactives: the ransacked camp, the campfire, the broken Warden, the rime-frosted trail,
 * the frightened spirit, the moss-grown coffer and the Door Under the Hill. Every view changes visibly with state.
 */

// ───────────────────────── shared helpers ─────────────────────────
let _disc: THREE.Texture | null = null;
const disc = () => (_disc ??= softDisc(128, 2.2));
let _dot: THREE.Texture | null = null;
const dot = () => (_dot ??= softDisc(64, 1.6));

/** unlit HDR material: colour × k feeds the bloom directly */
function emissive(hex: string, k = 1, additive = false): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(k), toneMapped: false });
  if (additive) { m.transparent = true; m.blending = THREE.AdditiveBlending; m.depthWrite = false; }
  m.userData.base = new THREE.Color(hex);
  return m;
}
const setGlow = (m: THREE.MeshBasicMaterial, k: number) => { m.color.copy(m.userData.base as THREE.Color).multiplyScalar(k); };

/** flat additive pool of light on the ground */
export function groundGlow(color: string, radius: number, opacity = 0): THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, radius * 2), new THREE.MeshBasicMaterial({ map: disc(), color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false }));
  m.rotation.x = -Math.PI / 2; m.renderOrder = 3;
  return m;
}
/** camera-facing soft halo */
function halo(color: string, size: number, opacity = 0): THREE.Sprite {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: disc(), color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false }));
  s.scale.setScalar(size); s.renderOrder = 4;
  return s;
}

/** practical light whose base intensity can be dimmed by the object's state */
export function practical(ctx: BoardContext, color: string, intensity: number, distance: number, pos: THREE.Vector3, flicker: number, parent: THREE.Object3D): { light: THREE.PointLight; set(k: number): void } {
  const light = ctx.addLight(color, intensity, distance, pos, flicker, parent);
  const entry = ctx.stage.practicals[ctx.stage.practicals.length - 1];
  entry.base = 0; light.intensity = 0;
  return { light, set: (k) => { entry.base = intensity * k; } };
}

/** hover / "you can touch this" ring of light at the object's foot */
function highlighter(parent: THREE.Object3D, color: string, radius: number, y = 0.03): { set(on: boolean): void; update(dt: number, t: number): void; k: number } {
  const m = groundGlow(color, radius, 0);
  m.position.y = y; m.visible = false;
  parent.add(m);
  const h = {
    k: 0, target: 0,
    set(on: boolean) { h.target = on ? 1 : 0; },
    update(dt: number, t: number) {
      h.k += (h.target - h.k) * (1 - Math.exp(-dt * 9));
      m.visible = h.k > 0.01;
      if (m.visible) { m.material.opacity = h.k * (0.5 + 0.14 * Math.sin(t * 4.2)); m.scale.setScalar(1 + 0.06 * Math.sin(t * 4.2)); }
    },
  };
  return h;
}

/** one-shot particle burst (sparkles, dust, sparks) evaluated in the vertex shader */
class Burst {
  readonly points: THREE.Points;
  private mat: THREE.ShaderMaterial;
  private t = 1e3;
  private dur: number;
  constructor(private stage: Stage, n: number, o: { color: string; color2?: string; speed?: number; up?: number; gravity?: number; size?: number; dur?: number; radius?: number; seed?: number; additive?: boolean; opacity?: number }) {
    const r = mulberry32(o.seed ?? 5);
    const pos = new Float32Array(n * 3), vel = new Float32Array(n * 3), par = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      const a = r() * 6.283, e = r(), sp = (o.speed ?? 0.8) * (0.35 + 0.65 * r()), rad = (o.radius ?? 0.05) * r();
      pos.set([Math.cos(a) * rad, 0, Math.sin(a) * rad], i * 3);
      vel.set([Math.cos(a) * sp * (1 - e * 0.6), e * (o.up ?? 1) * sp + (o.up ?? 1) * 0.2, Math.sin(a) * sp * (1 - e * 0.6)], i * 3);
      par.set([(o.size ?? 0.05) * (0.6 + 0.8 * r()), 0.55 + 0.45 * r()], i * 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aVel', new THREE.BufferAttribute(vel, 3));
    g.setAttribute('aPar', new THREE.BufferAttribute(par, 2));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4);
    this.dur = o.dur ?? 1.2;
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: o.additive === false ? THREE.NormalBlending : THREE.AdditiveBlending,
      uniforms: { uT: { value: 0 }, uDur: { value: this.dur }, uGravity: { value: o.gravity ?? 1.2 }, uColor: { value: new THREE.Color(o.color) }, uColor2: { value: new THREE.Color(o.color2 ?? o.color) }, uScale: { value: 600 }, uMap: { value: dot() }, uOpacity: { value: o.opacity ?? 1 } },
      vertexShader: /* glsl */`
        attribute vec3 aVel; attribute vec2 aPar; uniform float uT, uDur, uGravity, uScale; varying float vA; varying float vMix;
        void main(){
          float age = clamp(uT / aPar.y, 0.0, 1.0); float t = age * aPar.y * uDur;
          vec3 p = position + aVel * t * (1.0 - age * 0.35); p.y -= 0.5 * uGravity * t * t;
          vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv;
          gl_PointSize = aPar.x * (1.0 - age * 0.5) * uScale / max(0.1, -mv.z);
          vA = (1.0 - age) * (1.0 - age) * smoothstep(0.0, 0.06, age); vMix = age;
        }`,
      fragmentShader: /* glsl */`
        uniform sampler2D uMap; uniform vec3 uColor, uColor2; uniform float uOpacity; varying float vA; varying float vMix;
        void main(){ float a = texture2D(uMap, gl_PointCoord).a * vA * uOpacity; if (a < 0.003) discard; gl_FragColor = vec4(mix(uColor, uColor2, vMix), a); }`,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false; this.points.visible = false; this.points.renderOrder = 6;
  }
  fire(): void { this.t = 0; this.points.visible = true; }
  update(dt: number): void {
    if (!this.points.visible) return;
    this.t += dt;
    this.mat.uniforms.uT.value = Math.min(1, this.t / this.dur);
    this.mat.uniforms.uScale.value = this.stage.renderer.domElement.height / (2 * Math.tan((this.stage.camera.fov * Math.PI) / 360));
    if (this.t >= this.dur) this.points.visible = false;
  }
}

const easeIO = (k: number) => k * k * (3 - 2 * k);
const easeBack = (k: number) => { const c = 1.70158; return 1 + (c + 1) * Math.pow(k - 1, 3) + c * Math.pow(k - 1, 2); };
/** scalar that glides to a target; `set(v, false)` jumps */
export class Glide {
  v: number; private from: number; private to: number; private t = 1; private dur = 1;
  constructor(v0: number) { this.v = this.from = this.to = v0; }
  set(target: number, animate: boolean, dur = 1): void { if (!animate) { this.v = this.from = this.to = target; this.t = 1; return; } this.from = this.v; this.to = target; this.t = 0; this.dur = dur; }
  update(dt: number): number { if (this.t < 1) { this.t = Math.min(1, this.t + dt / this.dur); this.v = this.from + (this.to - this.from) * this.t; } return this.v; }
  get moving(): boolean { return this.t < 1; }
}

// ───────────────────────── the abandoned camp ─────────────────────────
function canvasSheet(): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(1, 1, 14, 12);
  const P = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < P.count; i++) {
    const u = P.getX(i), v = P.getY(i) + 0.5;                    // v: 0 = standing end → 1 = collapsed end
    const ridge = 0.5 * (1 - smooth(0.12, 0.8, v)) + 0.06;
    const half = 0.33 + 0.13 * v;
    const a = Math.abs(u) * 2;
    const x = Math.sign(u) * half * Math.pow(a, 0.92) + (fbm(v * 5, u * 3, 7, 2) - 0.5) * 0.05 * v;
    let y = ridge * (1 - a) - Math.sin(a * Math.PI) * 0.1 * ridge;
    y += (fbm(u * 6 + 3, v * 6, 1, 2) - 0.5) * 0.11 * smooth(0.15, 0.7, v) * (1 - a * 0.5);
    y = Math.max(0.014 + fbm(u * 9, v * 9, 4, 2) * 0.02, y);
    P.setXYZ(i, x, y, 0.5 - v * 1.0 + Math.sin(u * 5) * 0.03 * v);
  }
  g.computeVertexNormals();
  return g;
}

const tent: ObjectFactory = (def, ctx) => {
  const g = new THREE.Group();
  g.position.copy(objectOrigin(def, ctx)); g.rotation.y = facingToRot(def.facing) + 0.62; g.scale.setScalar(0.84);
  const s = new Sculpt(301), c = new Sculpt(302);
  const r = mulberry32(77);
  // weather-stained canvas, slumped over a snapped ridge pole
  c.add(canvasSheet(), { color: '#8f8468', top: '#cbbd98', rough: 0.95, zen: 0.5, vary: 0.1, ao: 0.1 });
  // a scout-teal pennant strip still tied along the standing ridge
  c.add(G.plane(0.07, 0.34, 1, 4).rotateX(-Math.PI / 2), { pos: [0, 0.545, 0.36], rot: [0.52, 0, 0], color: PAL.clothTeal, top: '#3f8f8f', rough: 0.9, zen: 0.3 });
  // standing A-frame at the mouth
  for (const sx of [-1, 1]) s.add(G.plank(0.035, 0.74, 0.035, 3 + sx, 0.006), { pos: [sx * 0.15, 0.33, 0.52], rot: [0, 0, sx * 0.44], color: PAL.woodGrey, top: PAL.woodPale, rough: 0.95, ao: 0.3 });
  s.add(G.torus(0.035, 0.012, 5, 10), { pos: [0, 0.6, 0.52], rot: [Math.PI / 2, 0, 0], color: PAL.linen, rough: 0.95 });
  // snapped ridge pole: one half still lashed, splintered end in the air
  s.add(G.plank(0.03, 0.56, 0.03, 9, 0.006), { pos: [0.005, 0.47, 0.27], rot: [1.08, 0, 0.02], color: PAL.woodGrey, top: PAL.woodPale, rough: 0.95 });
  s.add(G.cone(0.02, 0.09, 4), { pos: [0.01, 0.335, 0.0], rot: [-2.0, 0, 0], color: PAL.woodPale, flat: true, rough: 0.95 });
  // the fallen rear frame, splayed on the ground
  s.add(G.plank(0.035, 0.6, 0.035, 11, 0.006), { pos: [-0.2, 0.03, -0.5], rot: [Math.PI / 2, 0, 0.5], color: PAL.woodGrey, top: PAL.woodPale, rough: 0.95 });
  s.add(G.plank(0.035, 0.56, 0.035, 12, 0.006), { pos: [0.24, 0.035, -0.48], rot: [Math.PI / 2, 0, -0.9], color: PAL.woodGrey, top: PAL.woodPale, rough: 0.95 });
  // guy ropes and pegs
  for (const sx of [-1, 1]) {
    s.add(G.tube([[sx * 0.02, 0.58, 0.53], [sx * 0.24, 0.3, 0.57], [sx * 0.44, 0.03, 0.6]], 0.007, 4, 4), { color: PAL.linen, rough: 0.95 });
    s.add(G.cone(0.02, 0.1, 5), { pos: [sx * 0.44, 0.03, 0.6], rot: [Math.PI, 0, sx * 0.3], color: PAL.woodPale, rough: 0.95 });
  }
  // bedroll dragged half out of the tent
  s.push([0.47, 0, 0.12], [0, 0.5, 0]);
  s.add(G.cyl(0.062, 0.062, 0.3, 10).rotateZ(Math.PI / 2), { pos: [0, 0.062, 0], color: '#6c7a5a', top: '#8c9a74', rough: 0.95, zen: 0.5 });
  for (const x of [-0.09, 0.09]) s.add(G.torus(0.064, 0.009, 4, 12).rotateY(Math.PI / 2), { pos: [x, 0.062, 0], color: PAL.leatherDark, rough: 0.8 });
  s.add(jitter(G.rbox(0.3, 0.014, 0.26, 0.006, 1), 0.008, 5, 6), { pos: [0, 0.012, 0.17], rot: [0, 0, 0], color: '#6c7a5a', top: '#8c9a74', rough: 0.95 });
  s.pop();
  // cooking pot kicked over, ladle beside it
  s.push([0.36, 0, 0.56], [0.0, 0.3, 1.25]);
  s.add(G.lathe([[0.03, 0], [0.085, 0.025], [0.1, 0.08], [0.092, 0.14], [0.1, 0.15]], 12), { pos: [0, -0.03, 0], color: PAL.ironDark, top: PAL.iron, metal: 0.75, rough: 0.5, ao: 0.2 });
  s.add(G.cyl(0.088, 0.088, 0.006, 12), { pos: [0, 0.1, 0], color: '#15120f', rough: 1, vary: 0 });
  s.pop();
  s.add(G.tube([[0.16, 0.012, 0.62], [0.24, 0.02, 0.66]], 0.007, 4, 2), { color: PAL.woodPale, rough: 0.9 });
  // torn pack with its belongings shaken out
  s.push([-0.46, 0, 0.36], [0, -0.5, 0]);
  s.add(blob(0.12, 1, 14, 0.7, 0.35), { pos: [0, 0.07, 0], scale: [1, 1, 0.8], color: PAL.leather, top: PAL.leatherLight, rough: 0.75, zen: 0.45, ao: 0.3 });
  s.add(jitter(G.rbox(0.17, 0.012, 0.13, 0.005, 1), 0.01, 3, 8), { pos: [0.02, 0.135, 0.07], rot: [0.9, 0, 0.1], color: PAL.leatherDark, rough: 0.75 });
  s.add(G.torus(0.02, 0.006, 4, 8), { pos: [0.02, 0.1, 0.105], color: PAL.brass, metal: 0.8, rough: 0.4 });
  s.add(G.cyl(0.016, 0.016, 0.13, 6).rotateZ(Math.PI / 2), { pos: [0.1, 0.02, 0.2], rot: [0, 0.4, 0], color: PAL.parchment, rough: 0.9 });
  s.add(G.box(0.1, 0.004, 0.13), { pos: [-0.06, 0.012, 0.22], rot: [0, 0.7, 0.05], color: PAL.parchment, rough: 0.9, zen: 0.2 });
  s.add(G.box(0.09, 0.004, 0.11), { pos: [0.18, 0.012, 0.06], rot: [0, -0.3, -0.04], color: PAL.parchmentDark, rough: 0.9, zen: 0.2 });
  s.add(G.sphere(0.024, 7, 5), { pos: [-0.14, 0.024, 0.1], color: PAL.clothRed, rough: 0.5 });
  s.add(G.lathe([[0.02, 0], [0.026, 0.04], [0.028, 0.05]], 8), { pos: [0.03, 0.0, 0.26], rot: [1.3, 0, 0.4], color: PAL.steel, metal: 0.75, rough: 0.45 });
  s.pop();
  // a lost boot and a snapped arrow: somebody left in a hurry
  s.add(G.rbox(0.05, 0.035, 0.1, 0.014, 2), { pos: [-0.3, 0.02, 0.62], rot: [0, 0.8, 0], color: PAL.leatherDark, rough: 0.8 });
  s.add(G.cyl(0.026, 0.03, 0.08, 7), { pos: [-0.32, 0.05, 0.6], rot: [0.5, 0.8, 0], color: PAL.leatherDark, top: PAL.leather, rough: 0.8 });
  s.add(G.cyl(0.005, 0.005, 0.2, 4).rotateZ(Math.PI / 2), { pos: [0.06, 0.012, 0.7], rot: [0, 0.3 + r() * 0.2, 0], color: PAL.woodPale });
  s.add(G.cone(0.012, 0.03, 4).rotateZ(-Math.PI / 2), { pos: [0.165, 0.012, 0.665], rot: [0, 0.4, 0], color: PAL.steel, metal: 0.8, rough: 0.4 });
  g.add(s.mesh(painted()), c.mesh(painted({ doubleSide: true })));
  const hl = highlighter(g, PAL.lantern, 0.8);
  return {
    id: def.id, group: g, anchor: g.position.clone().add(new THREE.Vector3(0, 0.55, 0)),
    setState: () => {},
    setHighlight: (on) => hl.set(on),
    update: (dt, t) => hl.update(dt, t),
  };
};

const campfire: ObjectFactory = (def, ctx) => {
  const g = new THREE.Group();
  g.position.copy(objectOrigin(def, ctx)); g.rotation.y = 0.3;
  const s = new Sculpt(311);
  const r = mulberry32(88);
  // ring of fire-blackened stones
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + rrange(r, -0.1, 0.1), sz = rrange(r, 0.11, 0.15);
    s.add(G.stone(i + 20, sz, sz * 0.75, sz * 0.9, 1, 0.2), { pos: [Math.cos(a) * 0.21, sz * 0.2, Math.sin(a) * 0.21], rot: [0, -a + rrange(r, -0.3, 0.3), 0], flat: true, color: rpick(r, [WW.stone, WW.stoneDark, PAL.stoneWarm]), top: i % 3 ? WW.stoneLight : '#4a4640', rough: 0.92, zen: 0.5, ao: 0.4, vary: 0.08 });
  }
  s.add(G.cyl(0.17, 0.19, 0.03, 12), { pos: [0, 0.012, 0], color: '#2a2622', top: '#56514a', rough: 1, vary: 0.15 });
  // charred logs leaning together + a couple fallen flat
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.3;
    s.add(G.cyl(0.022, 0.03, 0.27, 6), { pos: [Math.cos(a) * 0.065, 0.12, Math.sin(a) * 0.065], rot: [0, -a, 0.52], color: '#231a15', top: '#4a392b', rough: 1, vary: 0.12 });
  }
  s.add(G.cyl(0.028, 0.03, 0.26, 6).rotateZ(Math.PI / 2), { pos: [0.02, 0.04, 0.09], rot: [0, 0.4, 0], color: '#2a201a', top: '#5a4634', rough: 1 });
  // sitting log, spare firewood and a forked spit
  s.push([-0.06, 0, 0.43], [0, 0.12, 0]);
  s.add(G.cyl(0.07, 0.075, 0.52, 9).rotateZ(Math.PI / 2), { pos: [0, 0.065, 0], color: WW.bark, top: WW.barkWarm, rough: 0.95, vary: 0.12, ao: 0.2 });
  for (const sx of [-1, 1]) s.add(G.cyl(0.066, 0.066, 0.01, 9).rotateZ(Math.PI / 2), { pos: [sx * 0.262, 0.065, 0], color: PAL.woodLight, top: PAL.woodPale, rough: 0.9 });
  s.pop();
  for (let i = 0; i < 4; i++) s.add(G.cyl(0.026, 0.03, 0.24, 6).rotateX(Math.PI / 2), { pos: [0.4 + (i % 2) * 0.055 - 0.02, 0.03 + Math.floor(i / 2) * 0.05, -0.3 + (i % 2) * 0.02], rot: [0, 0.2 + r() * 0.2, 0], color: rpick(r, [WW.bark, WW.barkWarm]), top: PAL.woodLight, rough: 0.95 });
  for (const sx of [-1, 1]) {
    s.add(G.plank(0.02, 0.36, 0.02, 4 + sx, 0.004), { pos: [sx * 0.29, 0.17, -0.08], rot: [0, 0, sx * 0.08], color: PAL.woodGrey, top: PAL.woodPale, rough: 0.95 });
    s.add(G.plank(0.016, 0.07, 0.016, 6 + sx, 0.003), { pos: [sx * 0.29 + 0.02, 0.36, -0.08], rot: [0, 0, 0.6], color: PAL.woodGrey, rough: 0.95 });
  }
  g.add(s.mesh(painted()));

  // embers (emissive lumps between the logs)
  const emberMat = emissive(PAL.ember, 0);
  const es = new Sculpt(312);
  for (let i = 0; i < 9; i++) { const a = r() * 6.283, d = r() * 0.11; es.add(G.ico(rrange(r, 0.02, 0.035), 0), { pos: [Math.cos(a) * d, 0.035 + r() * 0.03, Math.sin(a) * d], rot: [r() * 3, r() * 3, 0], color: '#ffffff', glow: 1, vary: 0 }); }
  const embers = new THREE.Mesh(es.build(), emberMat);
  g.add(embers);
  // flame tongues: layered additive teardrops
  const flameGeo = G.lathe([[0.001, 0], [0.05, 0.035], [0.062, 0.1], [0.04, 0.2], [0.014, 0.29], [0.001, 0.34]], 8);
  const outerMat = emissive(PAL.ember, 1.5, true), innerMat = emissive(PAL.lanternHot, 2.2, true);
  outerMat.opacity = 0.85;
  const flames = new THREE.Group(); flames.position.y = 0.05;
  const tongues: { m: THREE.Mesh; ph: number; s: number; inner: boolean }[] = [];
  const spots: [number, number, number][] = [[0, 0, 1], [0.06, 0.03, 0.72], [-0.05, 0.05, 0.66], [0.01, -0.07, 0.6]];
  spots.forEach(([x, z, sc], i) => {
    const o = new THREE.Mesh(flameGeo, outerMat); o.position.set(x, 0, z); flames.add(o); tongues.push({ m: o, ph: i * 1.7, s: sc, inner: false });
    const n = new THREE.Mesh(flameGeo, innerMat); n.position.set(x, 0.012, z); flames.add(n); tongues.push({ m: n, ph: i * 1.7 + 0.6, s: sc * 0.55, inner: true });
  });
  flames.traverse((o) => { o.renderOrder = 4; });
  g.add(flames);
  const lick = loopParticles({
    count: 20, color: PAL.lanternHot, color2: PAL.ember, additive: true, opacity: 0, grow: 0.25, sway: 0.05, swayFreq: 3, fadeIn: 0.1, fadeOut: 0.5, seed: 41,
    spawn: (_i, rr, p) => { p.origin.set((rr() - 0.5) * 0.14, 0.1, (rr() - 0.5) * 0.14); p.vel.set((rr() - 0.5) * 0.06, 0.45 + rr() * 0.3, (rr() - 0.5) * 0.06); p.life = 0.55 + rr() * 0.4; p.size = 0.09 + rr() * 0.05; },
  });
  const sparks = loopParticles({
    count: 14, color: PAL.lanternHot, color2: PAL.ember, additive: true, opacity: 0, grow: 0.4, sway: 0.18, swayFreq: 1.8, seed: 42,
    spawn: (_i, rr, p) => { p.origin.set((rr() - 0.5) * 0.14, 0.2, (rr() - 0.5) * 0.14); p.vel.set((rr() - 0.5) * 0.12, 0.4 + rr() * 0.35, (rr() - 0.5) * 0.12); p.life = 1.6 + rr() * 1.2; p.size = 0.025 + rr() * 0.02; },
  });
  const plume = smoke(new THREE.Vector3(0, 0.42, 0), { count: 14, rise: 0.4, size: 0.2, opacity: 0.3, color: '#9a968c' });
  plume.opacity = 0;
  g.add(lick.points, sparks.points, plume.points);
  const pool = groundGlow(PAL.fire, 1.7, 0); pool.position.y = 0.035; g.add(pool);
  const lamp = practical(ctx, PAL.fire, 4.2, 6.5, new THREE.Vector3(0, 0.38, 0), 0.3, g);
  const ignite = new Burst(ctx.stage, 26, { color: PAL.lanternHot, color2: PAL.ember, speed: 0.9, up: 1.4, gravity: 1.6, size: 0.04, dur: 1.1, radius: 0.08, seed: 9 });
  ignite.points.position.y = 0.12; g.add(ignite.points);
  const hl = highlighter(g, PAL.lantern, 0.75);
  const heat = new Glide(0);
  const apply = (t: number) => {
    const h = heat.v;
    flames.visible = h > 0.01;
    for (const f of tongues) {
      const fl = 1 + Math.sin(t * 11 + f.ph) * 0.16 + Math.sin(t * 23 + f.ph * 2.1) * 0.09;
      f.m.scale.set(f.s * h * (1.05 - (fl - 1) * 0.5), f.s * h * fl * 1.05, f.s * h * (1.05 - (fl - 1) * 0.5));
      f.m.rotation.set(Math.sin(t * 7 + f.ph) * 0.1, t * (f.inner ? -1.3 : 0.9) + f.ph, Math.cos(t * 6 + f.ph) * 0.1);
    }
    setGlow(emberMat, h * (1.7 + Math.sin(t * 3.1) * 0.35));
    embers.visible = h > 0.01;
    lick.opacity = h * 0.75; sparks.opacity = h; plume.opacity = 0.3 * h;
    pool.material.opacity = h * (0.5 + Math.sin(t * 9.3) * 0.04 + Math.sin(t * 4.1) * 0.03);
    pool.visible = h > 0.01;
    lamp.set(h);
  };
  apply(0);
  return {
    id: def.id, group: g, anchor: g.position.clone().add(new THREE.Vector3(0, 0.5, 0)),
    setState(st, animate) {
      const lit = st === 'lit' || st === 'burning';
      if (animate && lit && heat.v < 0.5) ignite.fire();
      heat.set(lit ? 1 : 0, animate, lit ? 1.4 : 0.8);
    },
    update(dt, t) { heat.update(dt); apply(t); ignite.update(dt); hl.update(dt, t); },
    setHighlight: (on) => hl.set(on),
  };
};

// ───────────────────────── the broken Warden ─────────────────────────
const statue: ObjectFactory = (def, ctx) => {
  const g = new THREE.Group();
  // turned a little towards the table edge so the face and lantern-arm read from the player's side
  g.position.copy(objectOrigin(def, ctx)); g.rotation.y = facingToRot(def.facing) + 0.5;
  const s = new Sculpt(321), f = new Sculpt(322);
  const r = mulberry32(99);
  const ST = '#7f8078', STL = '#a9a898', STD = '#565850';
  // stepped plinth with a bronze inscription band
  s.add(jitter(G.rbox(0.66, 0.14, 0.66, 0.025, 2), 0.012, 3, 4), { pos: [0, 0.06, 0], flat: true, color: STD, top: ST, rough: 0.92, zen: 0.5, ao: 0.3, vary: 0.08 });
  s.add(jitter(G.rbox(0.52, 0.3, 0.52, 0.025, 2), 0.01, 4, 4), { pos: [0, 0.27, 0], flat: true, color: ST, top: STL, rough: 0.9, zen: 0.5, ao: 0.25, vary: 0.08 });
  s.add(G.rbox(0.58, 0.05, 0.58, 0.02, 2), { pos: [0, 0.44, 0], flat: true, color: STL, rough: 0.9, zen: 0.5, vary: 0.06 });
  for (const [x, z, ry] of [[0, 0.262, 0], [0.262, 0, Math.PI / 2], [-0.262, 0, -Math.PI / 2]] as [number, number, number][]) s.add(G.rbox(0.4, 0.15, 0.012, 0.005, 1), { pos: [x, 0.28, z], rot: [0, ry, 0], color: PAL.bronze, top: PAL.brass, metal: 0.72, rough: 0.44, zen: 0.25 });
  const PT = 0.465;   // top of the plinth
  // robed figure
  s.add(G.lathe([[0.215, 0], [0.19, 0.12], [0.15, 0.36], [0.125, 0.52], [0.15, 0.6], [0.11, 0.66]], 10), { pos: [0, PT, 0], color: STD, top: STL, rough: 0.9, zen: 0.5, ao: 0.35, vary: 0.08 });
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2 + 0.3; s.add(G.tube([[Math.cos(a) * 0.205, PT + 0.01, Math.sin(a) * 0.205], [Math.cos(a) * 0.165, PT + 0.28, Math.sin(a) * 0.165], [Math.cos(a) * 0.132, PT + 0.5, Math.sin(a) * 0.132]], (t) => 0.024 * (1 - t * 0.5), 5, 3), { color: ST, top: STL, rough: 0.9, zen: 0.5 }); }
  s.add(G.rbox(0.36, 0.15, 0.2, 0.06, 3), { pos: [0, PT + 0.62, 0], color: ST, top: STL, rough: 0.9, zen: 0.5, vary: 0.06 });
  s.add(G.torus(0.1, 0.03, 6, 12).rotateX(Math.PI / 2), { pos: [0, PT + 0.69, 0], color: STL, rough: 0.9, zen: 0.5 });
  // hooded head with a shadowed face
  s.add(G.sphere(0.092, 12, 9), { pos: [0, PT + 0.8, 0.01], scale: [1, 1.08, 1], color: ST, top: STL, rough: 0.9, zen: 0.5 });
  s.add(G.lathe([[0.1, 0], [0.118, 0.07], [0.105, 0.15], [0.06, 0.21], [0.005, 0.235]], 10), { pos: [0, PT + 0.72, -0.012], color: ST, top: STL, rough: 0.9, zen: 0.5, vary: 0.06 });
  s.add(G.sphere(0.07, 10, 7), { pos: [0, PT + 0.79, 0.045], scale: [0.95, 1.05, 0.6], color: '#2e3030', rough: 1, zen: 0.1, vary: 0 });
  s.add(G.box(0.07, 0.012, 0.012), { pos: [0, PT + 0.805, 0.088], color: STL, rough: 0.9, zen: 0.2 });
  s.add(G.box(0.014, 0.06, 0.014), { pos: [0, PT + 0.78, 0.09], color: STL, rough: 0.9, zen: 0.2 });
  // left arm resting on a grounded greatsword
  s.add(G.tube([[-0.18, PT + 0.63, 0], [-0.21, PT + 0.5, 0.08], [-0.08, PT + 0.42, 0.19], [-0.01, PT + 0.43, 0.2]], (t) => 0.05 * (1 - t * 0.3), 6, 4), { color: ST, top: STL, rough: 0.9, zen: 0.5 });
  s.add(G.rbox(0.05, 0.46, 0.018, 0.006, 1), { pos: [0, PT + 0.2, 0.215], color: STL, rough: 0.85, zen: 0.4 });
  s.add(G.rbox(0.2, 0.03, 0.035, 0.01, 1), { pos: [0, PT + 0.435, 0.215], color: ST, rough: 0.85 });
  s.add(G.cyl(0.016, 0.016, 0.1, 6), { pos: [0, PT + 0.5, 0.215], color: ST, rough: 0.85 });
  s.add(G.sphere(0.026, 7, 5), { pos: [0, PT + 0.56, 0.215], color: PAL.bronze, metal: 0.7, rough: 0.45 });
  // the broken right shoulder and rubble at the foot
  s.add(G.stone(5, 0.13, 0.12, 0.13, 1, 0.4), { pos: [0.19, PT + 0.62, 0], flat: true, color: STL, rough: 0.95, zen: 0.5 });
  for (let i = 0; i < 5; i++) { const a = -0.4 + i * 0.5, d = rrange(r, 0.36, 0.44), sz = rrange(r, 0.05, 0.1); s.add(G.stone(30 + i, sz, sz * 0.7, sz, 1, 0.35), { pos: [Math.cos(a) * d, sz * 0.2, Math.sin(a) * d], rot: [0, r() * 6, 0], flat: true, color: rpick(r, [ST, STL, STD]), rough: 0.95, zen: 0.5 }); }
  // moss and a creeper
  f.add(blob(0.11, 1, 3, 0.4, 0.4), { pos: [-0.14, PT + 0.7, -0.04], color: WW.mossDeep, top: WW.moss, rough: 1, zen: 0.5 });
  f.add(blob(0.07, 1, 4, 0.4, 0.4), { pos: [0.02, PT + 0.94, -0.03], color: WW.mossDeep, top: WW.moss, rough: 1, zen: 0.5 });
  f.add(blob(0.16, 1, 5, 0.35, 0.4), { pos: [-0.24, 0.47, -0.2], color: WW.mossDeep, top: WW.moss, rough: 1, zen: 0.5 });
  f.add(blob(0.2, 1, 6, 0.35, 0.4), { pos: [0.28, 0.12, -0.26], color: WW.mossDeep, top: WW.moss, rough: 1, zen: 0.5 });
  f.add(blob(0.15, 1, 7, 0.35, 0.4), { pos: [-0.33, 0.1, 0.22], color: WW.mossDeep, top: WW.moss, rough: 1, zen: 0.5 });
  s.add(G.tube([[-0.3, 0, -0.33], [-0.27, 0.2, -0.27], [-0.2, 0.42, -0.27], [-0.14, PT + 0.2, -0.17], [-0.1, PT + 0.45, -0.13]], 0.012, 4, 4), { color: WW.barkDark, rough: 0.95 });
  for (let i = 0; i < 7; i++) f.add(blob(0.035, 0, i, 0.5, 0.2), { pos: [-0.29 + i * 0.03, 0.12 + i * 0.13, -0.3 + i * 0.027], color: WW.tealMid, top: WW.tealLight, rough: 0.9, zen: 0.5 });
  g.add(s.mesh(painted()), f.mesh(painted()));

  // Warden-script on the bronze band: unlit glyph strokes that wake when the statue is made whole
  const runeMat = emissive(WW.rune, 0.35);
  const rs = new Sculpt(323);
  for (const [bx, bz, ry] of [[0, 0.27, 0], [0.27, 0, Math.PI / 2], [-0.27, 0, -Math.PI / 2]] as [number, number, number][]) {
    rs.push([bx, 0.28, bz], [0, ry, 0]);
    for (let i = 0; i < 7; i++) {
      const x = -0.165 + i * 0.055, k = (i * 7 + Math.round(ry * 3) + 9) % 4;
      rs.add(G.box(0.008, k === 1 ? 0.05 : 0.085, 0.006), { pos: [x, k === 1 ? 0.015 : 0, 0], color: '#ffffff', glow: 1, vary: 0 });
      if (k !== 2) rs.add(G.box(0.008, 0.04, 0.006), { pos: [x + 0.012, k === 0 ? 0.022 : -0.02, 0], rot: [0, 0, k === 3 ? 0.9 : -0.9], color: '#ffffff', glow: 1, vary: 0 });
      if (k === 2) rs.add(G.box(0.03, 0.008, 0.006), { pos: [x, -0.03, 0], color: '#ffffff', glow: 1, vary: 0 });
    }
    rs.pop();
  }
  g.add(new THREE.Mesh(rs.build(), runeMat));

  // the lantern-arm: a separate piece that lies in the grass until it is lifted home
  const arm = new THREE.Group();
  const as = new Sculpt(324);
  as.add(G.tube([[0, 0, 0], [0.11, 0.07, 0.04], [0.16, 0.2, 0.1], [0.165, 0.33, 0.14]], (t) => 0.052 * (1 - t * 0.28), 7, 4), { color: ST, top: STL, rough: 0.9, zen: 0.5, vary: 0.06 });
  as.add(G.rbox(0.07, 0.06, 0.07, 0.02, 2), { pos: [0.165, 0.36, 0.145], color: STL, rough: 0.9, zen: 0.5 });
  as.add(G.stone(8, 0.1, 0.08, 0.1, 1, 0.4), { pos: [0.0, 0.0, 0.0], flat: true, color: STL, rough: 0.95 });
  // stone lantern hanging from the fist
  as.add(G.cyl(0.006, 0.006, 0.06, 4), { pos: [0.165, 0.3, 0.2], color: STD });
  as.add(G.cone(0.062, 0.05, 6), { pos: [0.165, 0.265, 0.2], color: ST, top: STL, flat: true, rough: 0.9 });
  as.add(G.cyl(0.05, 0.05, 0.016, 6), { pos: [0.165, 0.135, 0.2], color: ST, flat: true, rough: 0.9 });
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; as.add(G.box(0.01, 0.1, 0.01), { pos: [0.165 + Math.cos(a) * 0.044, 0.19, 0.2 + Math.sin(a) * 0.044], color: STD, rough: 0.9 }); }
  arm.add(as.mesh(painted()));
  const flameMat = emissive(PAL.lantern, 0);
  const flame = new THREE.Mesh(new THREE.OctahedronGeometry(0.03, 1), flameMat);
  flame.position.set(0.165, 0.19, 0.2); flame.scale.set(1, 1.5, 1); arm.add(flame);
  const glow = halo(PAL.lantern, 0.55, 0); glow.position.copy(flame.position); arm.add(glow);
  // moss that has crept over the fallen arm
  const armMoss = new Sculpt(325);
  armMoss.add(blob(0.07, 1, 11, 0.45, 0.4), { pos: [0.1, 0.1, 0.02], color: WW.mossDeep, top: WW.moss, rough: 1, zen: 0.5 });
  armMoss.add(blob(0.055, 1, 12, 0.45, 0.4), { pos: [0.17, 0.27, 0.16], color: WW.mossDeep, top: WW.moss, rough: 1, zen: 0.5 });
  const mossMesh = armMoss.mesh(painted()); arm.add(mossMesh);
  g.add(arm);
  const home = new THREE.Vector3(0.2, PT + 0.63, 0.0), homeQ = new THREE.Quaternion();
  const down = new THREE.Vector3(0.3, 0.07, 0.34), downQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(-1.42, 0.5, 0.9));
  const lamp = practical(ctx, PAL.lantern, 3.2, 6, new THREE.Vector3(0.36, PT + 0.85, 0.2), 0.1, g);
  const pool = groundGlow(PAL.lantern, 1.6, 0); pool.position.y = 0.04; g.add(pool);
  const dust = new Burst(ctx.stage, 18, { color: '#b9b3a2', speed: 0.5, up: 0.5, gravity: 0.8, size: 0.09, dur: 1.2, additive: false, opacity: 0.5, seed: 3 });
  dust.points.position.copy(home); g.add(dust.points);
  const kindle = new Burst(ctx.stage, 30, { color: PAL.lanternHot, color2: PAL.lantern, speed: 0.8, up: 0.9, gravity: 0.5, size: 0.05, dur: 1.6, seed: 4 });
  kindle.points.position.set(0.36, PT + 0.82, 0.2); g.add(kindle.points);
  const hl = highlighter(g, WW.rune, 0.85);
  const p = new Glide(0);   // 0 = broken … 1 = restored
  let dusted = true, kindled = true;
  const apply = (t: number) => {
    const k = p.v;
    const lift = easeIO(smooth(0, 0.62, k)), seat = smooth(0.62, 0.74, k), lit = smooth(0.74, 1, k);
    arm.position.lerpVectors(down, home, lift);
    arm.position.y += Math.sin(lift * Math.PI) * 0.28 + (1 - seat) * lift * (0.05 + Math.sin(t * 5) * 0.012);
    arm.quaternion.slerpQuaternions(downQ, homeQ, easeIO(smooth(0.1, 0.62, k)));
    mossMesh.scale.setScalar(Math.max(0.001, 1 - smooth(0.02, 0.3, k)));
    mossMesh.visible = k < 0.3;
    setGlow(runeMat, 0.35 + smooth(0, 0.5, k) * 1.4 + lit * 1.3 * (0.9 + Math.sin(t * 2.2) * 0.1));
    runeMat.color.lerp(_gold.set(PAL.lantern).multiplyScalar(2.6), lit * 0.75);
    setGlow(flameMat, lit * 3.2 * (0.92 + Math.sin(t * 6.3) * 0.08));
    flame.visible = lit > 0.01; flame.scale.set(lit, 1.5 * lit, lit);
    (glow.material as THREE.SpriteMaterial).opacity = lit * 0.5; glow.visible = lit > 0.01;
    pool.material.opacity = lit * 0.42; pool.visible = lit > 0.01;
    lamp.set(lit);
    if (!dusted && k > 0.64) { dusted = true; dust.fire(); }
    if (!kindled && k > 0.78) { kindled = true; kindle.fire(); }
  };
  apply(0);
  return {
    id: def.id, group: g, anchor: g.position.clone().add(new THREE.Vector3(0, 1.25, 0)),
    setState(st, animate) {
      const whole = st === 'restored' || st === 'awake' || st === 'awakened' || st === 'lit';
      if (animate && whole && p.v < 0.5) { dusted = false; kindled = false; }
      p.set(whole ? 1 : 0, animate, whole ? 3.0 : 1.2);
    },
    update(dt, t) { p.update(dt); apply(t); dust.update(dt); kindle.update(dt); hl.update(dt, t); },
    setHighlight: (on) => hl.set(on),
  };
};
const _gold = new THREE.Color();

// ───────────────────────── rime-frosted footprints ─────────────────────────
/** the trail of prints, relative to the trace's tile centre (x, z): it wanders north along the old road towards the Door */
export const TRACE_LINE: readonly (readonly [number, number])[] = [[0.16, 0.62], [0.08, 0.3], [-0.06, 0], [-0.02, -0.4], [0.12, -0.85], [0.3, -1.3], [0.42, -1.8]];

const trace: ObjectFactory = (def, ctx) => {
  const g = new THREE.Group();
  const o = objectOrigin(def, ctx);
  g.position.copy(o);
  const r = mulberry32(55);
  const yAt = (x: number, z: number) => ctx.heightAt(o.x + x, o.z + z) - o.y;
  // the trail wanders north along the old road towards the Door
  const line = TRACE_LINE;
  const curve = new THREE.CatmullRomCurve3(line.map(([x, z]) => new THREE.Vector3(x, 0, z)));
  const prints = new Sculpt(331), frost = new Sculpt(332);
  const n = 15, places: THREE.Vector3[] = [];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1), c = curve.getPointAt(t), tan = curve.getTangentAt(t);
    const side = i % 2 ? 1 : -1, px = c.x - tan.z * side * 0.055, pz = c.z + tan.x * side * 0.055;
    const yaw = Math.atan2(tan.x, tan.z) + side * 0.25 + rrange(r, -0.15, 0.15);
    const fade = 1 - smooth(0.3, 1, t) * 0.78;
    const py = yAt(px, pz) + 0.014;
    places.push(new THREE.Vector3(px, py, pz));
    const col = new THREE.Color('#6fcdf5').multiplyScalar(fade);
    prints.push([px, py, pz], [0, yaw, 0]);
    // small clawed foot: heel pad + three toes ending in claw points (the print heads towards +z)
    const S = 1.45;
    prints.add(G.cyl(0.02 * S, 0.02 * S, 0.004, 8), { scale: [1, 1, 1.25], color: col, glow: 1, vary: 0 });
    for (const [tx, ta] of [[-0.022 * S, -0.5], [0, 0], [0.022 * S, 0.5]] as [number, number][]) {
      prints.add(G.cyl(0.008 * S, 0.008 * S, 0.004, 6), { pos: [tx, 0, 0.036 * S - Math.abs(tx) * 0.3], scale: [1, 1, 1.9], rot: [0, ta, 0], color: col, glow: 1, vary: 0 });
      prints.add(G.cone(0.005 * S, 0.02 * S, 4).rotateX(Math.PI / 2), { pos: [tx * 1.5, 0, 0.062 * S - Math.abs(tx) * 0.2], rot: [0, ta, 0], color: col, glow: 1, vary: 0 });
    }
    prints.pop();
    // hoar-frost needles rimming each print (they never melt)
    const needles = t < 0.5 ? 5 : 3;
    for (let k = 0; k < needles; k++) {
      const a = r() * 6.283, d = rrange(r, 0.075, 0.1), h = rrange(r, 0.014, 0.034) * (0.5 + fade * 0.5);
      frost.add(G.cone(0.006, h, 4), { pos: [px + Math.cos(a) * d, py + h / 2 - 0.006, pz + Math.sin(a) * d], rot: [Math.cos(a) * 0.5, 0, -Math.sin(a) * 0.5], color: '#8fbdd2', top: '#d4ecf6', rough: 0.25, metal: 0.1, glow: 0.06 * fade, zen: 0.2, vary: 0.05 });
    }
    frost.add(G.cyl(0.082, 0.092, 0.004, 9), { pos: [px, py - 0.006, pz], color: '#3f5f72', top: '#587f92', rough: 0.3, zen: 0.3, vary: 0.05 });
  }
  const printMat = emissive('#ffffff', 1);
  printMat.vertexColors = true;
  const printMesh = new THREE.Mesh(prints.build(), printMat);
  const frostMesh = frost.mesh(painted()); frostMesh.castShadow = false;
  g.add(frostMesh, printMesh);
  // cold light pooling along the trail + wisps and a few warm lantern-motes lifting off it
  const pools = [places[2], places[7], places[12]].map((p, i) => { const m = groundGlow(PAL.frostDeep, [0.62, 0.5, 0.4][i], 0.3); m.position.set(p.x, p.y + 0.012, p.z); g.add(m); return m; });
  const wisps = loopParticles({
    count: 18, color: PAL.frost, color2: '#ffffff', additive: true, opacity: 0.8, grow: 0.3, sway: 0.07, swayFreq: 1.1, fadeIn: 0.25, fadeOut: 0.55, seed: 61,
    spawn: (i, rr, p) => { const c = places[Math.floor(rr() * rr() * n) % n]; p.origin.set(c.x + (rr() - 0.5) * 0.08, c.y + 0.01, c.z + (rr() - 0.5) * 0.08); p.vel.set((rr() - 0.5) * 0.03, 0.09 + rr() * 0.1, (rr() - 0.5) * 0.03); p.life = 2.2 + rr() * 1.6; p.size = 0.03 + rr() * 0.025; void i; },
  });
  const motes = loopParticles({
    count: 6, color: PAL.lanternHot, color2: PAL.lantern, additive: true, opacity: 0.9, grow: 0.5, sway: 0.12, swayFreq: 0.8, fadeIn: 0.3, fadeOut: 0.6, seed: 62, blink: 0.4,
    spawn: (_i, rr, p) => { const c = places[Math.floor(rr() * 8)]; p.origin.set(c.x, c.y + 0.03, c.z); p.vel.set((rr() - 0.5) * 0.04, 0.12 + rr() * 0.08, (rr() - 0.5) * 0.04); p.life = 3.5 + rr() * 2; p.size = 0.028 + rr() * 0.015; },
  });
  g.add(wisps.points, motes.points);
  const flare = new Burst(ctx.stage, 22, { color: '#ffffff', color2: PAL.frost, speed: 0.45, up: 0.9, gravity: 0.2, size: 0.045, dur: 1.5, radius: 0.25, seed: 6 });
  flare.points.position.set(0, 0.03, 0); g.add(flare.points);
  const level = new Glide(1);
  let hot = 0, hotTarget = 0;
  return {
    id: def.id, group: g, anchor: o.clone().add(new THREE.Vector3(0, 0.3, 0)),
    setState(st, animate) {
      const bright = st === 'examined' || st === 'used' || st === 'active' || st === 'bright';
      const faded = st === 'faded' || st === 'gone' || st === 'spent';
      if (animate && bright) flare.fire();
      level.set(bright ? 1.45 : faded ? 0.25 : 1, animate, 0.8);
    },
    update(dt, t) {
      level.update(dt); flare.update(dt);
      hot += (hotTarget - hot) * (1 - Math.exp(-dt * 8));
      const k = level.v * (0.82 + 0.18 * Math.sin(t * 1.7)) + hot * 0.7;
      printMat.color.setScalar(0.95 * k);
      pools.forEach((m, i) => { m.material.opacity = (0.17 - i * 0.035) * k * (0.85 + 0.15 * Math.sin(t * 1.3 + i * 1.9)); });
      wisps.opacity = Math.min(1, 0.7 * k); motes.opacity = Math.min(1, 0.8 * level.v);
    },
    setHighlight: (on) => { hotTarget = on ? 1 : 0; },
  };
};

// ───────────────────────── the frightened spirit ─────────────────────────
const spirit: ObjectFactory = (def, ctx) => {
  const wrap = new THREE.Group();   // identity transform: the miniature keeps world coordinates for the presenter
  const o = objectOrigin(def, ctx);
  let seed = 0; for (const ch of def.id) seed = (seed * 31 + ch.charCodeAt(0)) % 997;
  const mini = createMini('forest_spirit', seed / 997);
  mini.setPosition(o).face(facingToRot(def.facing), true);
  wrap.add(mini.group);
  const pool = groundGlow(PAL.spirit, 0.95, 0); pool.position.set(o.x, o.y + 0.03, o.z); wrap.add(pool);
  const motes = loopParticles({
    count: 16, color: PAL.spirit, color2: '#e8fff6', additive: true, opacity: 0, grow: 0.5, sway: 0.2, swayFreq: 0.9, fadeIn: 0.3, fadeOut: 0.6, blink: 0.5, seed: 71,
    spawn: (_i, rr, p) => { const a = rr() * 6.283, d = 0.15 + rr() * 0.3; p.origin.set(o.x + Math.cos(a) * d, o.y + 0.08 + rr() * 0.3, o.z + Math.sin(a) * d); p.vel.set(-Math.sin(a) * 0.06, 0.08 + rr() * 0.1, Math.cos(a) * 0.06); p.life = 3 + rr() * 2.5; p.size = 0.03 + rr() * 0.025; },
  });
  wrap.add(motes.points);
  const flee = new Burst(ctx.stage, 28, { color: '#e8fff6', color2: PAL.spirit, speed: 0.9, up: 1.2, gravity: -0.3, size: 0.05, dur: 1.3, radius: 0.15, seed: 8 });
  flee.points.position.set(o.x, o.y + 0.35, o.z); wrap.add(flee.points);
  const aura = new Glide(0.45);
  let state = def.state, veiled = false;
  const isGone = () => state === 'gone' || state === 'soured' || state === 'fled';
  const apply = (animate: boolean) => {
    const gone = isGone();
    void mini.fadeTo(gone || veiled ? 0 : 1, animate ? (gone ? 0.9 : 0.8) : 0.001);
    if (!gone) mini.setBase(state === 'afraid' ? 'cower' : state === 'talk' ? 'talk' : state === 'cheer' ? 'cheer' : 'idle', 0.35);
    aura.set(gone || veiled ? 0 : state === 'calm' ? 1 : 0.45, animate, 0.9);
  };
  wrap.userData.setVeil = (hidden: boolean, animate: boolean) => { veiled = hidden; apply(animate); };
  const view: ObjectView = {
    id: def.id, group: wrap, anchor: o.clone().add(new THREE.Vector3(0, mini.height, 0)), mini,
    setState(st, animate) {
      const was = isGone();
      state = st;
      if (animate && isGone() && !was && !veiled) flee.fire();
      apply(animate);
    },
    update(dt, t) {
      mini.update(dt, t); aura.update(dt); flee.update(dt);
      pool.material.opacity = aura.v * (0.3 + 0.06 * Math.sin(t * 2.1)); pool.visible = aura.v > 0.01;
      motes.opacity = aura.v;
    },
    setHighlight: (on) => mini.setRing(on ? PAL.spirit : null, 0.5),
  };
  return view;
};

// ───────────────────────── the moss-grown coffer ─────────────────────────
const chest: ObjectFactory = (def, ctx) => {
  const g = new THREE.Group();
  g.position.copy(objectOrigin(def, ctx)); g.rotation.y = facingToRot(def.facing) + 0.75;
  const s = new Sculpt(341), f = new Sculpt(342);
  const W = 0.52, D = 0.34, BH = 0.25;
  // body: dark oak staves, bronze corner straps, a brass lock plate that catches the eye
  s.add(G.rbox(W, BH, D, 0.02, 2), { pos: [0, BH / 2 + 0.03, 0], color: PAL.woodDark, top: PAL.wood, rough: 0.88, ao: 0.3, vary: 0.08 });
  for (let i = 0; i < 5; i++) s.add(G.box(0.004, BH - 0.04, 0.004), { pos: [-W / 2 + 0.07 + i * 0.095, BH / 2 + 0.03, D / 2 + 0.001], color: '#20140c', rough: 1 });
  for (const sx of [-1, 1]) {
    s.add(G.rbox(0.05, BH + 0.01, D + 0.014, 0.008, 1), { pos: [sx * (W / 2 - 0.045), BH / 2 + 0.03, 0], color: PAL.bronze, top: PAL.brass, metal: 0.75, rough: 0.42 });
    for (const sz of [-1, 1]) s.add(G.sphere(0.028, 7, 5), { pos: [sx * (W / 2 - 0.045), 0.02, sz * (D / 2 - 0.03)], color: PAL.bronze, metal: 0.75, rough: 0.45 });
    for (const y of [0.09, 0.22]) s.add(G.sphere(0.011, 6, 4), { pos: [sx * (W / 2 - 0.045), y, D / 2 + 0.008], color: PAL.goldBright, metal: 0.85, rough: 0.3 });
  }
  s.add(G.rbox(0.1, 0.11, 0.018, 0.012, 2), { pos: [0, BH - 0.01, D / 2 + 0.006], color: PAL.brass, top: PAL.goldBright, metal: 0.85, rough: 0.32 });
  s.add(G.torus(0.02, 0.006, 5, 12), { pos: [0, BH - 0.005, D / 2 + 0.018], color: PAL.goldBright, metal: 0.9, rough: 0.28 });
  s.add(G.extrude([[0, 0.014], [0.008, 0], [0, -0.012], [-0.008, 0]], 0.008), { pos: [0, BH - 0.005, D / 2 + 0.018], color: PAL.lanternHot, glow: 0.5, vary: 0 });
  // dark interior + the hoard
  s.add(G.box(W - 0.06, 0.01, D - 0.06), { pos: [0, BH + 0.02, 0], color: '#150e09', rough: 1, vary: 0 });
  s.add(blob(0.16, 1, 21, 0.3, 0.3), { pos: [0.02, BH + 0.02, 0], scale: [1.2, 1, 0.75], color: PAL.gold, top: PAL.goldBright, metal: 0.85, rough: 0.34, zen: 0.3, vary: 0.05 });
  const cr = mulberry32(5);
  for (let i = 0; i < 9; i++) s.add(G.cyl(0.02, 0.02, 0.006, 8), { pos: [rrange(cr, -0.17, 0.19), BH + 0.055 + cr() * 0.02, rrange(cr, -0.09, 0.09)], rot: [rrange(cr, -0.5, 0.5), 0, rrange(cr, -0.5, 0.5)], color: PAL.goldBright, metal: 0.9, rough: 0.28, vary: 0.05 });
  s.add(G.cyl(0.022, 0.022, 0.2, 8).rotateZ(Math.PI / 2), { pos: [-0.06, BH + 0.07, -0.05], rot: [0, 0.4, 0.12], color: PAL.parchment, rough: 0.85 });
  s.add(G.torus(0.024, 0.006, 4, 10).rotateY(Math.PI / 2), { pos: [-0.06, BH + 0.07, -0.05], rot: [0, 0.4, 0.12], color: PAL.clothRed, rough: 0.6 });
  s.add(G.lathe([[0.018, 0], [0.03, 0.02], [0.03, 0.05], [0.012, 0.07], [0.012, 0.09]], 8), { pos: [0.15, BH + 0.03, 0.02], color: '#c8463c', top: '#ff8a70', glow: 0.35, rough: 0.2, vary: 0 });
  // the forest has been claiming it: moss, a gripping root, luminous caps at its foot
  f.add(blob(0.15, 1, 31, 0.35, 0.4), { pos: [-0.27, 0.07, 0.1], color: WW.mossDeep, top: WW.moss, rough: 1, zen: 0.5 });
  f.add(blob(0.13, 1, 32, 0.35, 0.4), { pos: [0.26, 0.06, -0.14], color: WW.mossDeep, top: WW.moss, rough: 1, zen: 0.5 });
  f.add(blob(0.09, 1, 33, 0.4, 0.4), { pos: [-0.2, BH * 0.7, -0.16], color: WW.mossDeep, top: WW.moss, rough: 1, zen: 0.5 });
  s.add(G.tube([[-0.42, -0.02, -0.25], [-0.3, 0.1, -0.2], [-0.27, 0.2, -0.05], [-0.3, 0.06, 0.12], [-0.4, -0.02, 0.24]], (t) => 0.028 * (1 - Math.abs(t - 0.5) * 0.9), 5, 4), { color: WW.bark, top: WW.barkPale, rough: 0.95 });
  shrooms(s, [0.32, 0, 0.18], 12, WW.shroomAmber, 4, 0.9, 1.3);
  shrooms(s, [-0.3, 0, 0.26], 13, WW.shroomCyan, 3, 0.8, 1.3);
  g.add(s.mesh(painted()), f.mesh(painted()));
  // lid on a back hinge
  const lid = new THREE.Group(); lid.position.set(0, BH + 0.03, -D / 2);
  const ls = new Sculpt(343), lf = new Sculpt(344);
  const arc: [number, number][] = [];
  for (let i = 0; i <= 8; i++) { const a = (i / 8) * Math.PI; arc.push([Math.cos(a) * (D / 2), Math.sin(a) * 0.13]); }
  ls.add(G.extrude(arc, W, 0.01).rotateY(Math.PI / 2), { pos: [0, 0, D / 2], color: PAL.wood, top: PAL.woodWarm, rough: 0.88, zen: 0.45, vary: 0.08 });
  const band: [number, number][] = [];
  for (let i = 0; i <= 8; i++) { const a = (i / 8) * Math.PI; band.push([Math.cos(a) * (D / 2 + 0.008), Math.sin(a) * 0.14]); }
  for (const x of [-(W / 2 - 0.045), 0, W / 2 - 0.045]) ls.add(G.extrude(band, 0.05).rotateY(Math.PI / 2), { pos: [x, 0, D / 2], color: PAL.bronze, top: PAL.brass, metal: 0.75, rough: 0.42 });
  ls.add(G.rbox(0.07, 0.05, 0.02, 0.008, 1), { pos: [0, 0.015, D + 0.008], color: PAL.brass, top: PAL.goldBright, metal: 0.85, rough: 0.32 });
  lf.add(blob(0.13, 1, 41, 0.3, 0.45), { pos: [0.1, 0.12, D / 2 - 0.03], color: WW.mossDeep, top: WW.moss, rough: 1, zen: 0.5 });
  lf.add(blob(0.09, 1, 42, 0.3, 0.45), { pos: [-0.16, 0.1, D / 2 + 0.06], color: WW.mossDeep, top: WW.moss, rough: 1, zen: 0.5 });
  lid.add(ls.mesh(painted()), lf.mesh(painted()));
  g.add(lid);
  const glint = halo(PAL.goldBright, 0.6, 0); glint.position.set(0, BH + 0.14, 0); g.add(glint);
  const pool = groundGlow(PAL.gold, 0.8, 0); pool.position.y = 0.035; g.add(pool);
  const sparkle = new Burst(ctx.stage, 34, { color: '#fff6d0', color2: PAL.goldBright, speed: 0.75, up: 1.5, gravity: 0.9, size: 0.05, dur: 1.5, radius: 0.14, seed: 12 });
  sparkle.points.position.set(0, BH + 0.08, 0); g.add(sparkle.points);
  const twinkle = loopParticles({
    count: 7, color: '#fff6d0', color2: PAL.goldBright, additive: true, opacity: 0, grow: 0.3, sway: 0.03, fadeIn: 0.3, fadeOut: 0.5, blink: 0.8, seed: 81,
    spawn: (_i, rr, p) => { p.origin.set((rr() - 0.5) * 0.36, BH + 0.08, (rr() - 0.5) * 0.2); p.vel.set(0, 0.07 + rr() * 0.06, 0); p.life = 1.6 + rr(); p.size = 0.03 + rr() * 0.02; },
  });
  g.add(twinkle.points);
  const hl = highlighter(g, PAL.goldBright, 0.7);
  const open = new Glide(0);
  let ang = 0, vel = 0;
  return {
    id: def.id, group: g, anchor: g.position.clone().add(new THREE.Vector3(0, 0.5, 0)),
    setState(st, animate) {
      const o = st === 'open' || st === 'opened' || st === 'looted' || st === 'empty';
      if (animate && o && open.v < 0.5) sparkle.fire();
      open.set(o ? 1 : 0, animate, 0.9);
      if (!animate) { ang = o ? 1 : 0; vel = 0; }
    },
    update(dt, t) {
      open.update(dt);
      // springy lid: overshoots and settles
      const target = open.v > 0.02 ? (open.moving ? easeBack(open.v) : open.v) : 0;
      vel += ((target - ang) * 90 - vel * 11) * Math.min(dt, 0.05); ang += vel * Math.min(dt, 0.05);
      if (!open.moving && Math.abs(target - ang) < 0.001) ang = target;
      lid.rotation.x = -1.9 * ang;
      const k = smooth(0.2, 1, open.v);
      (glint.material as THREE.SpriteMaterial).opacity = k * (0.34 + 0.08 * Math.sin(t * 3.3)); glint.visible = k > 0.01;
      pool.material.opacity = k * 0.22; pool.visible = k > 0.01;
      twinkle.opacity = k;
      sparkle.update(dt); hl.update(dt, t);
    },
    setHighlight: (on) => hl.set(on),
  };
};

// ───────────────────────── the Door Under the Hill ─────────────────────────
function beamTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 64; c.height = 128;
  const x = c.getContext('2d')!;
  const img = x.createImageData(64, 128);
  for (let j = 0; j < 128; j++) for (let i = 0; i < 64; i++) {
    const u = i / 63 - 0.5, v = j / 127;                    // v: 0 = at the door → 1 = far end of the spill
    const spread = 0.22 + v * 0.28;
    const a = Math.exp(-(u * u) / (spread * spread * 0.5)) * Math.pow(1 - v, 1.6) * smooth(0.5, 0.36, Math.abs(u));
    const k = (j * 64 + i) * 4;
    img.data[k] = img.data[k + 1] = img.data[k + 2] = 255; img.data[k + 3] = Math.min(255, a * 255);
  }
  x.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const gate: ObjectFactory = (def, ctx) => {
  const g = new THREE.Group();
  const o = objectOrigin(def, ctx);
  g.position.copy(o);
  const wHalf = (def.size?.w ?? 2) / 2;      // doorway half-width
  const DZ = -0.31, DH = 1.42;               // door plane (local z) and leaf height
  const s = new Sculpt(351), f = new Sculpt(352);
  const r = mulberry32(123);
  const ST = '#74766f', STL = '#9c9c8e', STD = '#4c4f4b';
  // jambs: stacked dressed blocks
  for (const sx of [-1, 1]) {
    let y = 0;
    for (let i = 0; i < 4; i++) {
      const h = [0.46, 0.4, 0.42, 0.36][i];
      s.add(jitter(G.rbox(0.3 + (i % 2) * 0.04, h - 0.015, 0.4 + ((i + 1) % 2) * 0.04, 0.03, 2), 0.014, i + sx * 9, 3.3), { pos: [sx * (wHalf + 0.17), y + h / 2 - 0.02, DZ + 0.02], flat: true, color: i % 2 ? ST : STD, top: STL, rough: 0.92, zen: 0.5, ao: 0.25, vary: 0.08 });
      y += h;
    }
    // buttress boulders hiding the cut of the hill
    s.add(G.stone(40 + sx, 0.5, 0.75, 0.46, 2, 0.24), { pos: [sx * (wHalf + 0.45), 0.25, DZ + 0.2], rot: [0, sx * 0.4, 0], flat: true, color: WW.stoneDark, top: WW.moss, rough: 0.92, zen: 0.5, ao: 0.35, vary: 0.08 });
    s.add(G.stone(44 + sx, 0.36, 0.42, 0.34, 2, 0.24), { pos: [sx * (wHalf + 0.3), 0.12, DZ + 0.5], rot: [0, sx * 1.1, 0], flat: true, color: WW.stone, top: WW.moss, rough: 0.92, zen: 0.5, ao: 0.35, vary: 0.08 });
  }
  // lintel with a carved band and keystone
  s.add(jitter(G.rbox(wHalf * 2 + 0.86, 0.32, 0.48, 0.035, 2), 0.016, 77, 2.6), { pos: [0, DH + 0.36, DZ + 0.03], flat: true, color: ST, top: STL, rough: 0.92, zen: 0.5, ao: 0.2, vary: 0.08 });
  s.add(G.rbox(wHalf * 2 + 0.2, 0.085, 0.03, 0.01, 1), { pos: [0, DH + 0.33, DZ + 0.275], color: PAL.bronze, top: PAL.brass, metal: 0.7, rough: 0.45 });
  s.add(jitter(G.extrude([[-0.17, 0.2], [0.17, 0.2], [0.11, -0.2], [-0.11, -0.2]], 0.1, 0.012), 0.008, 5, 4), { pos: [0, DH + 0.37, DZ + 0.29], flat: true, color: STL, rough: 0.9, zen: 0.4 });
  // the hill closes over the door: boulders, turf and ferny moss
  for (let i = 0; i < 6; i++) {
    const x = -wHalf - 0.25 + (i / 5) * (wHalf * 2 + 0.5) + rrange(r, -0.08, 0.08), sz = rrange(r, 0.62, 0.85);
    s.add(G.stone(60 + i, sz, sz * 0.72, 0.56, 2, 0.26), { pos: [x, DH + 0.66 + rrange(r, -0.04, 0.1) + (1 - Math.abs(i - 2.5) / 2.5) * 0.12, DZ - 0.06], rot: [0, r() * 6, 0], flat: true, color: rpick(r, [WW.stone, WW.stoneDark, PAL.stoneMoss]), top: WW.mossDeep, rough: 0.92, zen: 0.5, ao: 0.3, vary: 0.08 });
    f.add(blob(rrange(r, 0.3, 0.42), 2, 60 + i, 0.42, 0.45), { pos: [x + rrange(r, -0.1, 0.1), DH + 0.98 + (1 - Math.abs(i - 2.5) / 2.5) * 0.14, DZ - 0.1], color: WW.mossDeep, top: WW.moss, rough: 1, zen: 0.5, vary: 0.05 });
  }
  // threshold slab
  s.add(jitter(G.rbox(wHalf * 2 + 0.1, 0.08, 0.34, 0.02, 1), 0.01, 8, 4), { pos: [0, -0.022, DZ + 0.06], flat: true, color: STL, rough: 0.9, zen: 0.5, vary: 0.06 });
  // the passage beyond: black throat and the first steps down
  s.add(G.box(wHalf * 2, DH + 0.1, 0.02), { pos: [0, DH / 2, DZ - 0.16], color: '#0a0c12', rough: 1, zen: 0, vary: 0 });
  for (let i = 0; i < 2; i++) s.add(G.box(wHalf * 2, 0.1, 0.07), { pos: [0, -0.04 - i * 0.1, DZ - 0.05 - i * 0.065], color: STD, top: ST, rough: 0.95, zen: 0.5, vary: 0.05 });
  g.add(s.mesh(painted()), f.mesh(painted()));
  // carved band glyphs over the door (faint) and the sigil socket
  const bandMat = emissive(WW.rune, 0.4);
  const bs = new Sculpt(353);
  for (let i = 0; i < 15; i++) {
    const x = -wHalf + 0.06 + i * ((wHalf * 2 - 0.12) / 14), k = (i * 5 + 2) % 4;
    if (Math.abs(x) < 0.2) continue;
    bs.add(G.box(0.009, k === 1 ? 0.03 : 0.055, 0.006), { pos: [x, DH + 0.33 + (k === 1 ? 0.01 : 0), DZ + 0.292], color: '#ffffff', glow: 1, vary: 0 });
    if (k !== 2) bs.add(G.box(0.009, 0.03, 0.006), { pos: [x + 0.014, DH + 0.33 + (k === 0 ? 0.012 : -0.012), DZ + 0.292], rot: [0, 0, k === 3 ? 0.9 : -0.9], color: '#ffffff', glow: 1, vary: 0 });
  }
  g.add(new THREE.Mesh(bs.build(), bandMat));

  // door leaves
  const leaves: THREE.Group[] = [];
  for (const sx of [-1, 1]) {
    const leaf = new THREE.Group(); leaf.position.set(sx * (wHalf - 0.02), 0, DZ);
    const d = new Sculpt(360 + sx);
    const LW = wHalf - 0.03, dir = -sx;       // leaf extends from the hinge towards the centre
    d.add(jitter(G.rbox(LW, DH, 0.11, 0.02, 2), 0.008, 20 + sx, 3), { pos: [dir * LW / 2, DH / 2, 0], flat: true, color: STD, top: ST, rough: 0.9, zen: 0.5, ao: 0.25, vary: 0.08 });
    // raised stone panels
    for (const [py, ph] of [[0.33, 0.44], [1.0, 0.62]] as [number, number][]) d.add(G.rbox(LW - 0.26, ph, 0.03, 0.02, 2), { pos: [dir * (LW / 2 - 0.02), py, 0.055], color: ST, top: STL, rough: 0.9, zen: 0.5, vary: 0.06 });
    // verdigris-bronze straps with studs, and a ring pull
    for (const y of [0.1, 0.63, 1.32]) {
      d.add(G.rbox(LW - 0.04, 0.07, 0.022, 0.008, 1), { pos: [dir * LW / 2, y, 0.066], color: PAL.bronze, top: PAL.verdigris, metal: 0.7, rough: 0.48 });
      for (let i = 0; i < 4; i++) d.add(G.sphere(0.016, 6, 4), { pos: [dir * (0.1 + i * (LW - 0.2) / 3), y, 0.08], color: PAL.brass, metal: 0.85, rough: 0.35 });
    }
    d.add(G.torus(0.05, 0.012, 5, 12), { pos: [dir * (LW - 0.2), 0.78, 0.085], rot: [0.25, 0, 0], color: PAL.brass, metal: 0.85, rough: 0.35 });
    // half of the sigil socket on the meeting edge
    const half: [number, number][] = [];
    for (let i = 0; i <= 10; i++) { const a = -Math.PI / 2 + (i / 10) * Math.PI; half.push([Math.cos(a) * 0.15, Math.sin(a) * 0.15]); }
    d.add(G.extrude(half, 0.03, 0.006).rotateY(dir > 0 ? Math.PI : 0), { pos: [dir * LW, 1.0, 0.07], color: PAL.bronze, top: PAL.brass, metal: 0.8, rough: 0.4 });
    leaf.add(d.mesh(painted()));
    g.add(leaf); leaves.push(leaf);
  }
  // the sigil: a flame within a ring, set where the leaves meet
  const sigil = new THREE.Group(); sigil.position.set(0, 1.0, DZ + 0.092);
  const sigMat = emissive(PAL.lantern, 0.5);
  const ss = new Sculpt(355);
  ss.add(G.torus(0.105, 0.012, 5, 20), { color: '#ffffff', glow: 1, vary: 0 });
  ss.add(G.extrude([[0, 0.075], [0.035, 0.0], [0.02, -0.05], [0, -0.062], [-0.02, -0.05], [-0.035, 0.0]], 0.014), { color: '#ffffff', glow: 1, vary: 0 });
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; ss.add(G.box(0.008, 0.022, 0.008), { pos: [Math.cos(a) * 0.135, Math.sin(a) * 0.135, 0], rot: [0, 0, a - Math.PI / 2], color: '#ffffff', glow: 1, vary: 0 }); }
  sigil.add(new THREE.Mesh(ss.build(), sigMat));
  const sigHalo = halo(PAL.lantern, 0.6, 0.0); sigHalo.position.z = 0.03; sigil.add(sigHalo);
  g.add(sigil);

  // binding roots: two curtains gripping the leaves from the upper corners, and creepers over the doorstep
  const rootSets: { grp: THREE.Group; from: THREE.Vector3; rot: number }[] = [];
  const mkRoots = (anchor: V3, paths: V3[][], seed: number, rot: number) => {
    const grp = new THREE.Group(); grp.position.set(...anchor);
    const rs = new Sculpt(seed);
    paths.forEach((pts, i) => {
      const rel = pts.map((p) => [p[0] - anchor[0], p[1] - anchor[1], p[2] - anchor[2]] as V3);
      rs.add(G.tube(rel, (t) => (0.055 - i * 0.006) * (1.05 - t * 0.8), 6, 5), { color: WW.bark, top: WW.barkPale, rough: 0.95, vary: 0.12, ao: 0.2 });
    });
    grp.add(rs.mesh(painted()));
    g.add(grp); rootSets.push({ grp, from: grp.position.clone(), rot });
  };
  const zf = DZ + 0.11;
  mkRoots([-wHalf - 0.2, DH + 0.5, DZ + 0.2], [
    [[-wHalf - 0.2, DH + 0.5, DZ + 0.2], [-wHalf + 0.1, DH + 0.1, zf + 0.06], [-0.5, 1.0, zf + 0.03], [-0.12, 0.62, zf + 0.04], [0.3, 0.3, zf + 0.05], [0.55, 0.02, zf + 0.16]],
    [[-wHalf - 0.2, DH + 0.5, DZ + 0.2], [-wHalf + 0.02, DH - 0.2, zf + 0.08], [-0.72, 0.7, zf + 0.04], [-0.62, 0.2, zf + 0.07], [-0.4, -0.02, zf + 0.3]],
    [[-wHalf - 0.2, DH + 0.5, DZ + 0.2], [-0.6, DH + 0.12, zf + 0.1], [-0.1, DH - 0.12, zf + 0.04], [0.32, DH - 0.4, zf + 0.04]],
  ], 356, 0.5);
  mkRoots([wHalf + 0.2, DH + 0.5, DZ + 0.2], [
    [[wHalf + 0.2, DH + 0.5, DZ + 0.2], [wHalf - 0.12, DH + 0.02, zf + 0.06], [0.56, 1.12, zf + 0.05], [0.2, 0.84, zf + 0.08], [-0.26, 0.46, zf + 0.09], [-0.62, 0.12, zf + 0.1]],
    [[wHalf + 0.2, DH + 0.5, DZ + 0.2], [wHalf - 0.04, DH - 0.3, zf + 0.08], [0.8, 0.6, zf + 0.04], [0.74, 0.1, zf + 0.12], [0.5, -0.02, zf + 0.42]],
    [[wHalf + 0.2, DH + 0.5, DZ + 0.2], [0.5, DH + 0.16, zf + 0.12], [0.06, DH + 0.02, zf + 0.06], [-0.3, DH - 0.24, zf + 0.04]],
  ], 357, -0.5);
  // creepers sprawled over the doorstep tiles (so the sealed threshold reads as blocked)
  mkRoots([0, -0.06, DZ + 0.1], [
    [[-0.9, 0.0, DZ + 0.12], [-0.6, 0.06, DZ + 0.42], [-0.72, 0.05, DZ + 0.8], [-0.42, 0.0, DZ + 1.08]],
    [[0.86, 0.0, DZ + 0.12], [0.5, 0.07, DZ + 0.36], [0.6, 0.05, DZ + 0.7], [0.28, 0.06, DZ + 0.88], [0.34, 0.0, DZ + 1.16]],
    [[0.1, 0.0, DZ + 0.12], [-0.08, 0.07, DZ + 0.34], [0.06, 0.05, DZ + 0.62], [-0.16, 0.0, DZ + 0.84]],
    [[-0.3, 0.0, DZ + 0.12], [-0.34, 0.06, DZ + 0.3], [-0.14, 0.0, DZ + 0.5]],
  ], 358, 0);

  // what waits inside: cold light spilling out over the forecourt
  const inner = new THREE.Mesh(new THREE.PlaneGeometry(wHalf * 2 - 0.04, DH), new THREE.MeshBasicMaterial({ color: new THREE.Color('#8ec4ff'), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, map: disc() }));
  inner.position.set(0, DH * 0.42, DZ - 0.12); inner.scale.set(1.5, 1.6, 1); inner.renderOrder = 3; g.add(inner);
  const spill = new THREE.Mesh(new THREE.PlaneGeometry(2.9, 3.2), new THREE.MeshBasicMaterial({ map: beamTexture(), color: '#9fd0ff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false }));
  spill.rotation.x = -Math.PI / 2; spill.position.set(0, 0.045, DZ + 1.6); spill.renderOrder = 3; g.add(spill);
  const lamp = practical(ctx, '#9cc8ff', 5.5, 7, new THREE.Vector3(0, 0.8, DZ + 0.5), 0.06, g);
  const dust = new Burst(ctx.stage, 40, { color: '#c9c2ae', speed: 0.5, up: -0.2, gravity: 1.1, size: 0.1, dur: 2.0, radius: 0.9, additive: false, opacity: 0.45, seed: 21 });
  dust.points.position.set(0, DH + 0.1, DZ + 0.15); g.add(dust.points);
  const motes = loopParticles({
    count: 22, color: '#cfe6ff', color2: PAL.lanternHot, additive: true, opacity: 0, grow: 0.6, sway: 0.2, swayFreq: 0.6, fadeIn: 0.2, fadeOut: 0.6, seed: 91,
    spawn: (_i, rr, p) => { p.origin.set((rr() - 0.5) * 1.5, 0.1 + rr() * 1.1, DZ - 0.05); p.vel.set((rr() - 0.5) * 0.1, 0.02 + rr() * 0.06, 0.22 + rr() * 0.25); p.life = 4 + rr() * 3; p.size = 0.025 + rr() * 0.025; },
  });
  g.add(motes.points);
  const p = new Glide(0);   // 0 = locked … 1 = open
  let hot = 0, hotTarget = 0, dusted = true;
  const apply = (t: number) => {
    const k = p.v;
    const turn = smooth(0, 0.3, k), flare = smooth(0, 0.22, k) * (1 - smooth(0.42, 0.62, k));
    const draw = easeIO(smooth(0.14, 0.5, k)), swing = easeIO(smooth(0.42, 1, k)), light = smooth(0.46, 1, k);
    sigil.rotation.z = -turn * Math.PI;
    sigil.visible = k < 0.62;
    sigil.scale.setScalar(1 + flare * 0.25);
    setGlow(sigMat, 0.5 + hot * 0.9 + Math.sin(t * 2.0) * 0.08 + flare * 3.2);
    (sigHalo.material as THREE.SpriteMaterial).opacity = Math.min(1, 0.1 + hot * 0.25 + flare * 0.8);
    setGlow(bandMat, 0.4 + turn * 1.2 + light * 0.6);
    rootSets.forEach((rs, i) => {
      const d = easeIO(smooth(0, 1, draw * 1.15 - (i === 2 ? 0 : 0.12)));
      rs.grp.visible = d < 0.995;
      if (i < 2) { rs.grp.scale.set(1 - d * 0.97, 1 - d * 0.97, 1 - d * 0.9); rs.grp.rotation.z = rs.rot * d; }
      else { rs.grp.scale.set(1, 1 - d * 0.6, 1 - d * 0.97); rs.grp.position.y = rs.from.y - d * 0.16; }
    });
    const jud = swing > 0 && swing < 1 ? Math.sin(t * 31) * 0.004 * (1 - swing) : 0;
    leaves[0].rotation.y = -1.6 * swing + jud; leaves[1].rotation.y = 1.6 * swing - jud;
    inner.material.opacity = light * 0.6; inner.visible = light > 0.01;
    spill.material.opacity = light * (0.3 + Math.sin(t * 1.1) * 0.02); spill.visible = light > 0.01;
    motes.opacity = light * 0.9;
    lamp.set(light);
    if (!dusted && k > 0.42) { dusted = true; dust.fire(); }
  };
  apply(0);
  return {
    id: def.id, group: g, anchor: o.clone().add(new THREE.Vector3(0, 1.05, DZ + 0.2)),
    setState(st, animate) {
      const open = st === 'open' || st === 'opened' || st === 'unlocked';
      if (animate && open && p.v < 0.5) dusted = false;
      p.set(open ? 1 : 0, animate, open ? 4.2 : 1.6);
    },
    update(dt, t) { p.update(dt); hot += (hotTarget - hot) * (1 - Math.exp(-dt * 8)); apply(t); dust.update(dt); },
    setHighlight: (on) => { hotTarget = on ? 1 : 0; },
  };
};

/** forest-specific factories, passed to buildObjects() as `extra` */
export const FOREST_FACTORIES: Partial<Record<ObjectKind, ObjectFactory>> = { tent, campfire, statue, trace, spirit, chest, gate };
