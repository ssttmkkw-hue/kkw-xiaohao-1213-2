import * as THREE from 'three';
import { G, Sculpt, type V3 } from '../kit/geo';
import { GLOBALS, glowMaterial, paintedUnique, type PaintedOpts } from '../kit/materials';
import { loopParticles, type LoopParticleOpts, type LoopParticles } from '../kit/ambient';
import { mulberry32, type Rng } from '../kit/noise';
import { PAL } from '../kit/palette';
import type { BoardContext, ObjectView } from './context';

/**
 * Crypt toolkit — the pieces that make the Forgotten Lantern Crypt a "room that assembles itself":
 *  - chamferBox      : cheap hand-hewn stone block (44 triangles) with per-corner chips
 *  - AnimSculpt      : a Sculpt whose parts carry a per-vertex animation unit (pivot, delay, kind)
 *  - assembling()    : painted material variant that plays the reveal in the vertex shader
 *                      (floor slabs flip in, wall blocks rise, props drop, cover plates peel away)
 *  - Burst / Flame   : one-shot particle puffs and animated fire tongues
 *  - CryptEnv        : services shared by the crypt's object factories (lights, glow pools, story hooks)
 */

// ───────────────────────── geometry ─────────────────────────
/** Box with chamfered edges; `chip` enlarges the chamfer on random corners so no two blocks match. */
export function chamferBox(w: number, h: number, d: number, c = 0.02, seed = 0, chip = 0): THREE.BufferGeometry {
  const r = mulberry32(seed * 7919 + 13);
  const hx = w / 2, hy = h / 2, hz = d / 2;
  const pos: number[] = [];
  for (let iz = 0; iz < 2; iz++) for (let iy = 0; iy < 2; iy++) for (let ix = 0; ix < 2; ix++) {
    let cc = Math.min(c, hx * 0.8, hy * 0.8, hz * 0.8);
    if (chip > 0 && r() < 0.38) cc = Math.min(cc * (1 + r() * chip), hx * 0.6, hy * 0.6, hz * 0.6);
    const sx = ix ? 1 : -1, sy = iy ? 1 : -1, sz = iz ? 1 : -1;
    pos.push(sx * hx, sy * (hy - cc), sz * (hz - cc));
    pos.push(sx * (hx - cc), sy * hy, sz * (hz - cc));
    pos.push(sx * (hx - cc), sy * (hy - cc), sz * hz);
  }
  const vi = (ix: number, iy: number, iz: number, t: number) => (ix + iy * 2 + iz * 4) * 3 + t;
  const faces: number[][] = [];
  const ring: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 1]];
  for (let s = 0; s < 2; s++) {
    faces.push(ring.map(([a, b]) => vi(s, a, b, 0)));
    faces.push(ring.map(([a, b]) => vi(a, s, b, 1)));
    faces.push(ring.map(([a, b]) => vi(a, b, s, 2)));
  }
  for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) {
    faces.push([vi(0, a, b, 1), vi(1, a, b, 1), vi(1, a, b, 2), vi(0, a, b, 2)]); // edges along x
    faces.push([vi(a, 0, b, 0), vi(a, 1, b, 0), vi(a, 1, b, 2), vi(a, 0, b, 2)]); // along y
    faces.push([vi(a, b, 0, 0), vi(a, b, 1, 0), vi(a, b, 1, 1), vi(a, b, 0, 1)]); // along z
  }
  for (let iz = 0; iz < 2; iz++) for (let iy = 0; iy < 2; iy++) for (let ix = 0; ix < 2; ix++) faces.push([vi(ix, iy, iz, 0), vi(ix, iy, iz, 1), vi(ix, iy, iz, 2)]);
  const idx: number[] = [];
  const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), N = new THREE.Vector3();
  const get = (i: number, o: THREE.Vector3) => o.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
  for (const f of faces) {
    get(f[0], A); get(f[1], B); get(f[2], C);
    N.copy(B).sub(A).cross(C.clone().sub(A));
    const out = N.dot(A.clone().add(B).add(C)) >= 0;
    const q = out ? f : [...f].reverse();
    for (let i = 1; i < q.length - 1; i++) idx.push(q[0], q[i], q[i + 1]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

/** flat ring segment lying on the floor (inlays, sigils, rune circles) */
export function ringGeo(r0: number, r1: number, seg = 40, a0 = 0, arc = Math.PI * 2): THREE.BufferGeometry {
  return new THREE.RingGeometry(r0, r1, seg, 1, a0, arc).rotateX(-Math.PI / 2);
}

// ───────────────────────── animated sculpt ─────────────────────────
export const ANIM = { slab: 0, wall: 1, prop: 2, cover: 3, still: 4 } as const;
/** flags for props: 1 = candle-flame flicker, 2 = hanging cloth / chain swaying along z, 3 = along x */
export const FLAG = { none: 0, flame: 1, swayZ: 2, swayX: 3 } as const;

export class AnimSculpt {
  readonly s: Sculpt;
  private units: number[] = [];
  /** time at which the last unit has finished */
  endTime = 0;
  constructor(seed = 1) { this.s = new Sculpt(seed); }
  /** everything added to the sculpt inside `fn` animates as one piece */
  unit(type: number, pivot: V3, delay: number, dur: number, fn: (s: Sculpt) => void, flag = 0): void {
    const from = this.s.vertexCount;
    fn(this.s);
    const to = this.s.vertexCount;
    if (to > from) { this.units.push(from, to, pivot[0], pivot[1], pivot[2], delay, dur, type, flag); this.endTime = Math.max(this.endTime, delay + dur); }
  }
  mesh(material: THREE.Material, name = ''): THREE.Mesh {
    const m = this.s.mesh(material, name);
    const n = m.geometry.attributes.position.count;
    const piv = new Float32Array(n * 3), an = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { an[i * 4 + 1] = 1; an[i * 4 + 2] = ANIM.still; }
    const u = this.units;
    for (let k = 0; k < u.length; k += 9) {
      for (let i = u[k]; i < u[k + 1]; i++) {
        piv[i * 3] = u[k + 2]; piv[i * 3 + 1] = u[k + 3]; piv[i * 3 + 2] = u[k + 4];
        an[i * 4] = u[k + 5]; an[i * 4 + 1] = u[k + 6]; an[i * 4 + 2] = u[k + 7]; an[i * 4 + 3] = u[k + 8];
      }
    }
    m.geometry.setAttribute('aPivot', new THREE.BufferAttribute(piv, 3));
    m.geometry.setAttribute('aAnim', new THREE.BufferAttribute(an, 4));
    return m;
  }
}

export interface Assembling { mat: THREE.MeshStandardMaterial; reveal: { value: number }; glow: { value: number } }

/** painted() + the reveal choreography. `reveal` is seconds since the room was opened (large = settled). */
export function assembling(o: PaintedOpts = {}): Assembling {
  const mat = paintedUnique(o);
  const base = mat.onBeforeCompile;
  const reveal = { value: 1e3 }, glow = { value: 1 };
  mat.onBeforeCompile = (sh, renderer) => {
    base.call(mat, sh, renderer);
    sh.uniforms.uReveal = reveal; sh.uniforms.uRGlow = glow;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec3 aPivot; attribute vec4 aAnim; uniform float uReveal;
        float cryptBounce(float k){ float n = 7.5625, d = 2.75;
          if (k < 1.0 / d) return n * k * k;
          if (k < 2.0 / d) { k -= 1.5 / d; return n * k * k + 0.75; }
          if (k < 2.5 / d) { k -= 2.25 / d; return n * k * k + 0.9375; }
          k -= 2.625 / d; return n * k * k + 0.984375; }`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          float cp = clamp((uReveal - aAnim.x) / max(aAnim.y, 0.001), 0.0, 1.0);
          float ct = aAnim.z;
          vec3 cq = transformed - aPivot;
          if (ct < 0.5) {
            if (cp < 1.0) {
              float e = 1.0 - pow(1.0 - cp, 3.0);
              float ang = (1.0 - e) * 3.14159265 * (aAnim.w < 1.5 ? 1.0 : -1.0);
              float c = cos(ang), s = sin(ang);
              if (mod(aAnim.w, 2.0) < 0.5) cq = vec3(cq.x, cq.y * c - cq.z * s, cq.y * s + cq.z * c);
              else cq = vec3(cq.x * c - cq.y * s, cq.x * s + cq.y * c, cq.z);
              cq *= smoothstep(0.0, 0.14, cp);
              cq.y += sin(cp * 3.14159265) * 0.24;
            }
          } else if (ct < 1.5) {
            if (cp < 1.0) {
              float k = cp - 1.0; float e = 1.0 + 2.70158 * k * k * k + 1.70158 * k * k;
              cq.y += (e - 1.0) * 0.85;
              cq *= step(0.0001, cp);
            }
          } else if (ct < 2.5) {
            if (cp < 1.0) {
              cq *= smoothstep(0.0, 0.22, cp);
              cq.y += (1.0 - cryptBounce(cp)) * 1.4;
            }
            if (aAnim.w > 0.5 && aAnim.w < 1.5) {
              float ph = aPivot.x * 31.0 + aPivot.z * 17.0;
              cq.xz *= 1.0 + sin(uTime * 13.0 + ph) * 0.2;
              cq.y *= 1.0 + sin(uTime * 9.0 + ph * 1.3) * 0.22 + sin(uTime * 23.0 + ph) * 0.08;
              cq.x += sin(uTime * 7.0 + ph) * 0.35 * max(cq.y, 0.0);
            } else if (aAnim.w > 1.5) {
              float hang = max(-cq.y, 0.0);
              float sw = (sin(uTime * 1.15 + aPivot.x * 2.3 + aPivot.z * 1.7) * 0.7 + sin(uTime * 2.3 + aPivot.x * 5.1 + cq.y * 5.0) * 0.3) * hang * 0.07;
              if (aAnim.w < 2.5) cq.z += sw; else cq.x += sw;
            }
          } else if (ct < 3.5) {
            cq *= 1.0 - smoothstep(0.15, 1.0, cp);
            cq.y -= cp * 0.3;
          }
          transformed = aPivot + cq;
        }`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uRGlow;')
      .replace('vMat.z * uGlowBoost', 'vMat.z * uGlowBoost * uRGlow');
  };
  const key = 'crypt-assemble:' + JSON.stringify(o);
  mat.customProgramCacheKey = () => key;
  return { mat, reveal, glow };
}

// ───────────────────────── particles & fire ─────────────────────────
/** One-shot particle puff (dust, sparks): a LoopParticles whose clock starts when fire() is called. */
export class Burst {
  readonly lp: LoopParticles;
  private start = { value: -1e4 };
  constructor(o: LoopParticleOpts, spread = 0.25) {
    this.lp = loopParticles(o);
    const m = this.lp.material;
    m.uniforms.uStart = this.start;
    m.vertexShader = m.vertexShader
      .replace('uniform float uTime,', 'uniform float uStart; uniform float uTime,')
      .replace('float age = fract(uTime / life + aPar.z);', `float age = clamp((uTime - uStart - aPar.z * ${spread.toFixed(3)}) / life, 0.0, 1.0);`);
    m.needsUpdate = true;
  }
  get points(): THREE.Points { return this.lp.points; }
  fire(): void { this.start.value = GLOBALS.uTime.value; }
}

/** grey stone-dust puff rising from a line on the floor (doors grinding, walls sinking) */
export function dustBurst(at: THREE.Vector3, w: number, d: number, count = 26, color = '#9a958c'): Burst {
  return new Burst({
    count, color, color2: '#c8c2b6', opacity: 0.5, grow: 3.4, sway: 0.1, swayFreq: 0.7, fadeIn: 0.08, fadeOut: 0.3, gravity: -0.05, seed: Math.floor(at.x * 31 + at.z * 17 + 99),
    spawn: (_i, r, p) => {
      p.origin.set(at.x + (r() - 0.5) * w, at.y + 0.03 + r() * 0.06, at.z + (r() - 0.5) * d);
      p.vel.set((r() - 0.5) * 0.35, 0.12 + r() * 0.3, (r() - 0.5) * 0.35); p.life = 1.3 + r() * 1.1; p.size = 0.1 + r() * 0.1;
    },
  }, 0.5);
}

/** bright sparks thrown outwards (seals breaking, levers, darts) */
export function sparkBurst(at: THREE.Vector3, color: string, color2: string, count = 30, speed = 1.2): Burst {
  return new Burst({
    count, color, color2, additive: true, opacity: 1, grow: 0.2, gravity: 2.2, fadeIn: 0.02, fadeOut: 0.5, seed: Math.floor(at.x * 13 + at.z * 7 + 5),
    spawn: (_i, r, p) => {
      const a = r() * Math.PI * 2, e = r() * 1.2 - 0.2;
      p.origin.copy(at);
      p.vel.set(Math.cos(a) * Math.cos(e) * speed * (0.4 + r()), Math.abs(Math.sin(e)) * speed * (0.6 + r()) + 0.3, Math.sin(a) * Math.cos(e) * speed * (0.4 + r()));
      p.life = 0.6 + r() * 0.7; p.size = 0.035 + r() * 0.035;
    },
  }, 0.08);
}

let flameGeo: THREE.BufferGeometry | null = null;
const FLAME_VS = /* glsl */`
  uniform float uTime, uSeed, uPower; varying float vH; varying float vRim;
  void main(){
    vec3 p = position; float h = p.y; vH = h; float w = h * h;
    p.x += (sin(uTime * 9.0 + uSeed + h * 6.0) * 0.10 + sin(uTime * 17.0 + uSeed * 2.3 + h * 11.0) * 0.05) * w;
    p.z += cos(uTime * 7.5 + uSeed * 1.7 + h * 5.0) * 0.10 * w;
    p.y *= 0.86 + 0.14 * sin(uTime * 11.0 + uSeed) + 0.06 * sin(uTime * 27.0 + uSeed * 3.1);
    p.xz *= mix(0.35, 1.0, uPower); p.y *= uPower;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vRim = abs(dot(normalize(normalMatrix * normal), normalize(-mv.xyz)));
    gl_Position = projectionMatrix * mv;
  }`;
const FLAME_FS = /* glsl */`
  uniform vec3 uHot, uMid, uCool; uniform float uPower, uGain; varying float vH; varying float vRim;
  void main(){
    vec3 c = mix(uHot, uMid, smoothstep(0.0, 0.4, vH)); c = mix(c, uCool, smoothstep(0.35, 1.0, vH));
    float a = (0.25 + 0.75 * vRim * vRim) * (1.0 - smoothstep(0.55, 1.0, vH));
    gl_FragColor = vec4(c * uGain * a * smoothstep(0.0, 0.2, uPower), 1.0);
  }`;

/** an animated tongue of fire (additive, HDR): unit height before `scale` */
export class Flame {
  readonly mesh: THREE.Mesh;
  private u: Record<string, { value: unknown }>;
  constructor(scale: number, o: { hot?: string; mid?: string; cool?: string; gain?: number; seed?: number; width?: number } = {}) {
    flameGeo ??= G.lathe([[0.0, 0], [0.2, 0.04], [0.3, 0.18], [0.26, 0.38], [0.15, 0.66], [0.05, 0.9], [0.0, 1]], 9);
    this.u = {
      uTime: GLOBALS.uTime, uSeed: { value: o.seed ?? Math.random() * 50 }, uPower: { value: 1 }, uGain: { value: o.gain ?? 3.2 },
      uHot: { value: new THREE.Color(o.hot ?? '#fff1c4') }, uMid: { value: new THREE.Color(o.mid ?? '#ffae3d') }, uCool: { value: new THREE.Color(o.cool ?? '#ff4a12') },
    };
    const m = new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: FLAME_VS, fragmentShader: FLAME_FS, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false });
    this.mesh = new THREE.Mesh(flameGeo, m);
    this.mesh.scale.set(scale * (o.width ?? 1), scale, scale * (o.width ?? 1));
    this.mesh.renderOrder = 4; this.mesh.frustumCulled = false;
  }
  set power(v: number) { this.u.uPower.value = v; this.mesh.visible = v > 0.01; }
  setColors(hot: string, mid: string, cool: string): void {
    (this.u.uHot.value as THREE.Color).set(hot); (this.u.uMid.value as THREE.Color).set(mid); (this.u.uCool.value as THREE.Color).set(cool);
  }
}

// ───────────────────────── shared services ─────────────────────────
export interface LightHandle { light: THREE.PointLight; set(base: number): void }
export interface PoolHandle { mesh: THREE.Mesh; set(strength: number): void }

/** Story state shared between object views so the room reacts as a whole. */
export interface CryptHooks {
  seals: { crystal: boolean; iron: boolean };
  onSeal: ((which: 'crystal' | 'iron', on: boolean, animate: boolean) => void)[];
  pylons: Map<string, boolean>;
  onPylon: ((id: string, active: boolean, animate: boolean) => void)[];
  onBrazier: ((id: string, lit: boolean, animate: boolean) => void)[];
  onChest: ((open: boolean, animate: boolean) => void)[];
  onLantern: ((present: boolean, animate: boolean) => void)[];
}

export interface CryptEnv {
  ctx: BoardContext;
  hooks: CryptHooks;
  /** returns the 0..1 "lights up" ramp of the region that owns this tile */
  lightAt(x: number, y: number): () => number;
  light(color: THREE.ColorRepresentation, distance: number, pos: THREE.Vector3, flicker?: number): LightHandle;
  pool(pos: THREE.Vector3, radius: number, color: THREE.ColorRepresentation): PoolHandle;
  /** height of the masonry on a wall tile (0 when it is not a built wall) */
  wallHeight(x: number, y: number): number;
  /** lay one tile-wide section of crypt masonry (used by the secret wall so it is indistinguishable) */
  masonry(s: Sculpt, h: number, seed: number): void;
  add(o: THREE.Object3D): void;
}

let poolTex: THREE.Texture | null = null;
export function makePool(parent: THREE.Object3D, pos: THREE.Vector3, radius: number, color: THREE.ColorRepresentation, tex: THREE.Texture): PoolHandle {
  poolTex = tex;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, radius * 2), glowMaterial(tex, color, 0));
  m.rotation.x = -Math.PI / 2; m.position.copy(pos); m.renderOrder = 3;
  parent.add(m);
  return { mesh: m, set: (v) => { (m.material as THREE.MeshBasicMaterial).opacity = v; m.visible = v > 0.004; } };
}
export const lastPoolTexture = () => poolTex;

export function makeLight(ctx: BoardContext, color: THREE.ColorRepresentation, distance: number, pos: THREE.Vector3, flicker = 0.14): LightHandle {
  const l = ctx.addLight(color, 0, distance, pos, flicker);
  const entry = ctx.stage.practicals[ctx.stage.practicals.length - 1];
  return { light: l, set: (b) => { entry.base = b; } };
}

/** warm rim used by setHighlight(): eases in and out, shared by every crypt object */
export class Highlight {
  private k = 0; private target = 0;
  constructor(private mats: THREE.MeshStandardMaterial[], private color = new THREE.Color(0.22, 0.16, 0.06)) {}
  set = (on: boolean): void => { this.target = on ? 1 : 0; };
  update(dt: number, time: number): void {
    if (this.k === this.target && this.k === 0) return;
    this.k += (this.target - this.k) * Math.min(1, dt * 8);
    if (Math.abs(this.k - this.target) < 0.004) this.k = this.target;
    const f = this.k * (0.75 + 0.25 * Math.sin(time * 4.2));
    for (const m of this.mats) m.emissive.copy(this.color).multiplyScalar(f);
  }
}

export type CryptFactory = (def: import('../../engine/types').ObjectDef, env: CryptEnv) => ObjectView | null;

// ───────────────────────── small sculpt helpers ─────────────────────────
export const rr = (r: Rng, a: number, b: number) => a + (b - a) * r();
export const METAL = { iron: { color: PAL.ironDark, metal: 0.75, rough: 0.5 }, brass: { color: PAL.brass, metal: 0.78, rough: 0.44 }, bronze: { color: PAL.bronze, metal: 0.72, rough: 0.48 }, gold: { color: PAL.gold, metal: 0.8, rough: 0.42 } } as const;

/** a hanging chain of alternating links from a to b with a catenary sag */
export function chain(s: Sculpt, a: V3, b: V3, sag = 0.2, link = 0.045, opts: { color?: string; metal?: number; rough?: number } = {}): void {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
  const len = A.distanceTo(B) + sag * 1.2;
  const n = Math.max(3, Math.round(len / (link * 1.25)));
  const P = new THREE.Vector3(), Q = new THREE.Vector3(), R = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  const at = (t: number, o: THREE.Vector3) => o.lerpVectors(A, B, t).setY(A.y + (B.y - A.y) * t - Math.sin(t * Math.PI) * sag);
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    at(t, P); at(Math.max(0, t - 0.01), Q); at(Math.min(1, t + 0.01), R);
    const tan = R.sub(Q).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(UP, tan).multiply(new THREE.Quaternion().setFromAxisAngle(UP, i % 2 ? Math.PI / 2 : 0));
    const m = new THREE.Matrix4().compose(P, q, new THREE.Vector3(0.72, 1.3, 0.72));
    s.add(G.torus(link * 0.5, link * 0.17, 4, 7), { matrix: m, color: opts.color ?? PAL.ironDark, metal: opts.metal ?? 0.75, rough: opts.rough ?? 0.5, vary: 0.04 });
  }
}

/** the Lantern Vigil's mark: a little lantern silhouette in flat inlay strips (x right, z towards the viewer), centred on `at` */
export function lanternSigil(s: Sculpt, at: V3, size: number, opt: { color: string; metal?: number; rough?: number; glow?: number; thick?: number }): void {
  const [x, y, z] = at, k = size, t = opt.thick ?? 0.006;
  const o = { color: opt.color, metal: opt.metal ?? 0.78, rough: opt.rough ?? 0.44, glow: opt.glow ?? 0, vary: 0, zen: 0.15 };
  const bar = (x0: number, z0: number, x1: number, z1: number, w = 0.05) => {
    const dx = x1 - x0, dz = z1 - z0, len = Math.hypot(dx, dz);
    s.add(G.box(len * k + w * k * 0.5, t, w * k), { pos: [x + (x0 + x1) / 2 * k, y, z + (z0 + z1) / 2 * k], rot: [0, -Math.atan2(dz, dx), 0], ...o });
  };
  // body (hexagonal lantern), cap, ring and flame
  bar(-0.26, -0.18, 0.26, -0.18); bar(-0.32, 0.36, 0.32, 0.36); bar(-0.26, -0.18, -0.32, 0.36); bar(0.26, -0.18, 0.32, 0.36);
  bar(-0.34, -0.2, 0, -0.46); bar(0.34, -0.2, 0, -0.46); bar(-0.2, 0.46, 0.2, 0.46, 0.07);
  s.add(ringGeo(0.07 * k, 0.11 * k, 12), { pos: [x, y, z - 0.58 * k], ...o });
  s.add(G.cyl(0.07 * k, 0.1 * k, t, 6), { pos: [x, y, z + 0.16 * k], ...o });
  bar(0, 0.1, 0, -0.08, 0.07);
}

// ───────────────────────── room dressing API ─────────────────────────
/** What the crypt builder hands to the set dresser: every call attaches the piece to a room so it assembles with it. */
export interface Dresser {
  ctx: BoardContext;
  env: CryptEnv;
  r: Rng;
  wx(x: number): number; wz(y: number): number;
  /** floor height of a tile */
  top(x: number, y: number): number;
  /** a prop that drops into the room late in the reveal (pivot = where it lands) */
  prop(room: string, pivot: V3, fn: (s: Sculpt) => void, flag?: number): void;
  /** masonry that rises with the walls */
  rise(room: string, pivot: V3, fn: (s: Sculpt) => void): void;
  /** flat floor inlay that flips in with the flagstones */
  inlay(room: string, pivot: V3, fn: (s: Sculpt) => void): void;
  /** double-sided cloth (banners, cobwebs); flag = FLAG.swayZ / swayX to let it move */
  cloth(room: string, pivot: V3, fn: (s: Sculpt) => void, flag?: number): void;
  /** a small emissive candle flame that flickers */
  flame(room: string, at: V3, size?: number, color?: string): void;
  /** practical light / glow pool that fades up when the room is revealed */
  light(room: string, color: THREE.ColorRepresentation, base: number, distance: number, pos: V3, flicker?: number): LightHandle;
  pool(room: string, pos: V3, radius: number, color: THREE.ColorRepresentation, base: number): PoolHandle;
  /** any other object that should only exist while the room is visible; `fade(k)` receives the room's light ramp */
  extra(room: string, obj: THREE.Object3D, fade?: (k: number, time: number) => void): void;
  wallHeight(x: number, y: number): number;
}
