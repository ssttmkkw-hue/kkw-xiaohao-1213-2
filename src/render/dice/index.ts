// Tabletop Realms — physically rolled dice.
//
// Honest results: the rules engine decides every value first. A throw is then simulated offline with cannon-es
// (see sim.ts), the face that really ended on top is read back, and the *visual* die is re-oriented inside its
// (perfectly symmetric) collision hull by a rotation from the die's own symmetry group so that the requested
// numeral sits on the face that landed — as if the die had simply been held differently before the throw.
// The recorded trajectory is then played back untouched.

import * as THREE from 'three';
import { disposeDieGeometries, getDieGeometry } from './geometry';
import { type DieMaterial, createDieMaterial } from './materials';
import {
  type DieShape, type DieType, type Q4, featureForValue, getDieShape, qAxisAngle, qFromTo, qMul, qRotate, symmetriesMapping, topFeature,
  valueOfFeature,
} from './polyhedra';
import { SIM_DT, type SimResult, type SimTray, bakeSymmetry, mulberry32, simulateThrow } from './sim';
import { DICE_STYLES, type DiceStyle } from './styles';
import { disposeDieTextures, getBlobTexture, getCrackTexture, getDieTextures, getHaloTexture } from './textures';
import { type DiceTrayInfo } from './tray';

export type { DieType } from './polyhedra';
export type { DiceStyle } from './styles';
export { DICE_STYLE_NAMES } from './styles';
export { createDiceTray, type DiceTrayInfo } from './tray';

export interface DieRequest {
  die: DieType;
  value: number;
  style?: DiceStyle;
}

export interface ThrowParams {
  /** world-space XZ direction and 0..1 power from a drag-release gesture */
  dir?: { x: number; z: number };
  power?: number;
}

export type DiceImpactKind = 'surface' | 'die' | 'wall';

/** NOTE: the same event object (and its `position` vector) is reused for every callback — copy what you keep. */
export interface DiceImpact {
  kind: DiceImpactKind;
  strength: number;
  position: THREE.Vector3;
}

export type DiceHighlight = 'crit' | 'fumble' | 'success' | 'fail' | 'none';

export interface DiceSystemOptions {
  parent: THREE.Object3D;
  tray: DiceTrayInfo;
  onImpact?: (e: DiceImpact) => void;
  /** seed of the (purely cosmetic) throw randomness; results never depend on it */
  seed?: number;
}

const IMPACT_KINDS: DiceImpactKind[] = ['surface', 'die', 'wall'];
const WINDUP = 0.17;
const QUICK = 0.35;
const HOLD_Y = 0.98;
const FADE = 0.26;

type State = 'idle' | 'held' | 'windup' | 'rolling' | 'quick' | 'settled';

interface Die {
  key: string;
  type: DieType;
  style: DiceStyle;
  shape: DieShape;
  /** value feature the rules asked for */
  feature: number;
  mesh: THREE.Mesh<THREE.BufferGeometry, DieMaterial>;
  shadow: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  fx: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  /** 0..1 pop-in */
  appear: number;
  // in-hand motion
  holdOffset: THREE.Vector3;
  holdAxis: THREE.Vector3;
  holdPhase: number;
  // wind-up start pose
  fromPos: THREE.Vector3;
  fromQuat: THREE.Quaternion;
  // settled pose
  restPos: THREE.Vector3;
  restQuat: THREE.Quaternion;
  // quick mode
  delay: number;
  landed: boolean;
  // highlight
  dim: number;
}

const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _m2 = new THREE.Matrix4();
const _sphere = new THREE.Sphere();
const _c = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);

const GOLD = new THREE.Color(0xffa028);
const HALO_GOLD = new THREE.Color(1.0, 0.4, 0.03);
const COLD = new THREE.Color(0x9fd4ff);
const WARM = new THREE.Color(0xffe0a0);

let flatGeo: THREE.PlaneGeometry | null = null;
function getFlatGeometry(): THREE.PlaneGeometry {
  if (!flatGeo) {
    flatGeo = new THREE.PlaneGeometry(1, 1);
    flatGeo.rotateX(-Math.PI / 2);
  }
  return flatGeo;
}

function easeOutCubic(x: number): number {
  const k = 1 - x;
  return 1 - k * k * k;
}
function easeOutBack(x: number): number {
  const c1 = 1.70158, c3 = c1 + 1;
  const k = x - 1;
  return 1 + c3 * k * k * k + c1 * k * k;
}
function smooth(x: number): number {
  const t = x < 0 ? 0 : x > 1 ? 1 : x;
  return t * t * (3 - 2 * t);
}

/** Generate the textures / geometry of the given dice ahead of time (avoids a hitch on the first roll). */
export async function preloadDice(types: DieType[] = ['d4', 'd6', 'd8', 'd10', 'd12', 'd20'], styles: DiceStyle[] = ['ivory']): Promise<void> {
  if (typeof document !== 'undefined' && document.fonts) {
    try {
      await document.fonts.load('700 40px Cinzel');
    } catch {
      /* fall back to the serif stack */
    }
  }
  for (const t of types)
    for (const s of styles) {
      getDieTextures(t, s);
      getDieGeometry(t, s, DICE_STYLES[s].coreTint);
    }
}

/** Free the module-level caches (textures, geometries). Call when the game shuts down. */
export function disposeDiceCaches(): void {
  disposeDieTextures();
  disposeDieGeometries();
  if (flatGeo) {
    flatGeo.dispose();
    flatGeo = null;
  }
}

export class DiceSystem {
  /** playback speed multiplier (dice animation speed setting) */
  speed = 1;

  private readonly parent: THREE.Object3D;
  private readonly tray: DiceTrayInfo;
  private readonly onImpact?: (e: DiceImpact) => void;
  private readonly root = new THREE.Group();
  private readonly simTray: SimTray;
  private readonly rnd: () => number;

  private state: State = 'idle';
  private dice: Die[] = [];
  private readonly fading: { die: Die; t: number }[] = [];
  private readonly pool = new Map<string, Die[]>();

  private time = 0;
  private clock = 0;
  private sim: SimResult | null = null;
  private impactCursor = 0;
  private resolve: (() => void) | null = null;

  private readonly heldCenter = new THREE.Vector3(0, HOLD_Y, 0.25);
  private readonly heldTarget = new THREE.Vector3(0, HOLD_Y, 0.25);
  /** tray-local point the quick-mode numerals are readable from */
  private readonly viewer = new THREE.Vector3(0, 4, 6);

  private hlKind: DiceHighlight = 'none';
  private hlTime = 0;
  private hlLanded = true;
  private hlMask: boolean[] | null = null;

  private readonly impact: DiceImpact = { kind: 'surface', strength: 0, position: new THREE.Vector3() };

  /** statistics of the last pre-simulation (for profiling / debugging) */
  lastSim = { ms: 0, attempts: 0, duration: 0, ok: true };

  constructor(opts: DiceSystemOptions) {
    this.parent = opts.parent;
    this.tray = opts.tray;
    this.onImpact = opts.onImpact;
    this.root.name = 'dice';
    this.root.matrixAutoUpdate = false;
    this.parent.add(this.root);
    const cut = opts.tray.cornerCut ?? 0;
    this.simTray = { halfW: opts.tray.innerWidth / 2, halfD: opts.tray.innerDepth / 2, cut, ceiling: 2.6, wallHeight: opts.tray.wallHeight ?? 0.555 };
    this.rnd = mulberry32(opts.seed ?? (Math.random() * 0xffffffff) >>> 0);
    this.syncRoot();
  }

  /** true while dice are being thrown / are tumbling / are popping in */
  get busy(): boolean {
    return this.state === 'windup' || this.state === 'rolling' || this.state === 'quick';
  }

  /** dice currently on (or above) the tray */
  get count(): number {
    return this.dice.length;
  }

  // ───────────────────────────── public api ─────────────────────────────

  /** dice appear hovering above the tray ("in hand"), slowly tumbling, ready to be thrown */
  prepare(dice: DieRequest[]): void {
    this.clear(this.dice.length > 0);
    this.syncRoot();
    this.spawn(dice);
    const n = this.dice.length;
    this.heldCenter.set(0, HOLD_Y, Math.min(0.25, this.simTray.halfD * 0.2));
    this.heldTarget.copy(this.heldCenter);
    for (let i = 0; i < n; i++) {
      const d = this.dice[i];
      if (n === 1) d.holdOffset.set(0, 0, 0);
      else {
        const r = n === 2 ? 0.36 : n === 3 ? 0.42 : 0.3 + 0.07 * n;
        const a = (i / n) * Math.PI * 2 + (n === 2 ? 0 : Math.PI / 2) + (n === 4 ? Math.PI / 4 : 0);
        d.holdOffset.set(Math.cos(a) * r, (i % 2) * 0.08, Math.sin(a) * r * 0.8);
      }
      d.holdAxis.set(this.rnd() - 0.5, this.rnd() - 0.5, this.rnd() - 0.5).normalize();
      d.holdPhase = this.rnd() * Math.PI * 2;
      const q = d.mesh.quaternion;
      q.set(this.rnd() - 0.5, this.rnd() - 0.5, this.rnd() - 0.5, this.rnd() - 0.5).normalize();
      d.appear = 0;
      d.mesh.scale.setScalar(0.001);
    }
    this.state = 'held';
    this.updateHeld(0);
  }

  /** true if the ray hits one of the held dice (for drag-to-throw) */
  hitTestHeld(raycaster: THREE.Raycaster): boolean {
    if (this.state !== 'held') return false;
    this.root.updateWorldMatrix(true, false);
    for (const d of this.dice) {
      _sphere.center.copy(d.mesh.position).applyMatrix4(this.root.matrixWorld);
      _sphere.radius = d.shape.circumradius * 1.55;
      if (raycaster.ray.intersectsSphere(_sphere)) return true;
    }
    return false;
  }

  /** optional: while dragging, let the held dice follow a world-space point (clamped to the tray) */
  moveHeld(worldPoint: THREE.Vector3): void {
    if (this.state !== 'held') return;
    this.root.updateWorldMatrix(true, false);
    _v.copy(worldPoint);
    this.root.worldToLocal(_v);
    const mx = this.simTray.halfW - 0.7, mz = this.simTray.halfD - 0.6;
    this.heldTarget.set(Math.max(-mx, Math.min(mx, _v.x)), HOLD_Y, Math.max(-mz, Math.min(mz, _v.z)));
  }

  /** optional: world-space eye position; quick-mode dice turn their numerals to be read from there */
  setViewer(worldPosition: THREE.Vector3): void {
    this.root.updateWorldMatrix(true, false);
    this.viewer.copy(worldPosition);
    this.root.worldToLocal(this.viewer);
  }

  /** throws the prepared dice; resolves when all have settled and show their values */
  release(params?: ThrowParams): Promise<void> {
    if (this.state !== 'held' || this.dice.length === 0) return Promise.resolve();
    this.syncRoot();
    // world-space gesture → tray-local direction
    let dx = 0, dz = -1;
    if (params?.dir && Math.hypot(params.dir.x, params.dir.z) > 1e-4) {
      this.root.updateWorldMatrix(true, false);
      _m.copy(this.root.matrixWorld).invert();
      _v.set(params.dir.x, 0, params.dir.z).transformDirection(_m);
      dx = _v.x;
      dz = _v.z;
    } else {
      // default: a gentle throw away from the viewer's side, never quite the same
      const a = (this.rnd() - 0.5) * 0.7;
      dx = Math.sin(a);
      dz = -Math.cos(a);
    }
    const power = params?.power !== undefined ? Math.max(0, Math.min(1, params.power)) : 0.5 + this.rnd() * 0.25;

    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    const sim = simulateThrow(this.dice.map((d) => d.type), this.simTray, {
      dirX: dx, dirZ: dz, power, seed: (this.rnd() * 0xffffffff) >>> 0, originX: this.heldCenter.x, originZ: this.heldCenter.z,
    });
    this.lastSim.ms = typeof performance !== 'undefined' ? performance.now() - t0 : 0;
    this.lastSim.attempts = sim.attempts;
    this.lastSim.duration = sim.duration;
    this.lastSim.ok = sim.ok;
    if (!sim.ok) {
      // practically unreachable; never show a wrong value — fall back to the quick presentation
      return this.quickInPlace();
    }
    for (let i = 0; i < this.dice.length; i++) {
      const d = this.dice[i];
      // the die "was held differently": pick a symmetry carrying the wanted numeral onto the landed face
      const options = symmetriesMapping(d.shape, d.feature, sim.landed[i]);
      const g = options[Math.floor(this.rnd() * options.length) % options.length];
      bakeSymmetry(sim, i, g);
      d.fromPos.copy(d.mesh.position);
      d.fromQuat.copy(d.mesh.quaternion);
      const lp = ((sim.frames - 1) * sim.count + i) * 3, lq = ((sim.frames - 1) * sim.count + i) * 4;
      d.restPos.set(sim.pos[lp], sim.pos[lp + 1], sim.pos[lp + 2]);
      d.restQuat.set(sim.quat[lq], sim.quat[lq + 1], sim.quat[lq + 2], sim.quat[lq + 3]);
    }
    this.sim = sim;
    this.impactCursor = 0;
    this.time = -WINDUP;
    this.state = 'windup';
    return new Promise<void>((res) => {
      this.resolve = res;
    });
  }

  /** prepare + release with a nice default throw */
  roll(dice: DieRequest[], params?: ThrowParams): Promise<void> {
    this.prepare(dice);
    return this.release(params);
  }

  /** quick mode: dice just drop/pop in already showing the result (≈0.35 s) */
  quick(dice: DieRequest[]): Promise<void> {
    this.clear(this.dice.length > 0);
    this.syncRoot();
    this.spawn(dice);
    for (const d of this.dice) {
      d.appear = 0;
      d.mesh.scale.setScalar(0.001);
    }
    return this.quickInPlace();
  }

  /** glow / pulse on the settled dice (optionally only some of them, by index) */
  highlight(kind: DiceHighlight, indices?: number[]): void {
    this.hlKind = kind;
    this.hlTime = 0;
    this.hlLanded = false;
    this.hlMask = indices ? this.dice.map((_, i) => indices.includes(i)) : null;
    if (kind === 'none') {
      for (const d of this.dice) this.resetLook(d);
    }
  }

  clear(fade = false): void {
    const res = this.resolve;
    this.resolve = null;
    for (const d of this.dice) {
      if (fade) this.fading.push({ die: d, t: 0 });
      else this.recycle(d);
    }
    this.dice = [];
    this.sim = null;
    this.state = 'idle';
    this.hlKind = 'none';
    this.hlMask = null;
    if (res) res();
  }

  /** values currently shown on top of the dice, read back from the meshes (for tests / assertions) */
  readTopValues(): number[] {
    return this.dice.map((d) => {
      const q = d.mesh.quaternion;
      return valueOfFeature(d.shape, topFeature(d.shape, q.x, q.y, q.z, q.w)[0]);
    });
  }

  /** call every frame */
  update(dt: number): void {
    if (this.dice.length === 0 && this.fading.length === 0) return;
    this.clock += dt;
    this.syncRoot();

    switch (this.state) {
      case 'held':
        this.updateHeld(dt);
        break;
      case 'windup':
      case 'rolling':
        this.updateRoll(dt * this.speed);
        break;
      case 'quick':
        this.updateQuick(dt * Math.max(1, this.speed));
        break;
      case 'settled':
        if (this.hlKind !== 'none') this.updateHighlight(dt);
        break;
      default:
        break;
    }

    for (let i = 0; i < this.dice.length; i++) this.updateShadow(this.dice[i], 1);

    for (let i = this.fading.length - 1; i >= 0; i--) {
      const f = this.fading[i];
      f.t += dt;
      const k = f.t / FADE;
      if (k >= 1) {
        this.recycle(f.die);
        this.fading.splice(i, 1);
        continue;
      }
      const s = 1 - k * k;
      f.die.mesh.scale.setScalar(Math.max(0.001, s));
      f.die.mesh.position.y += dt * 0.5;
      f.die.fx.visible = false;
      this.updateShadow(f.die, s);
    }
  }

  dispose(): void {
    this.clear(false);
    for (const f of this.fading) this.recycle(f.die);
    this.fading.length = 0;
    this.pool.forEach((list) => {
      for (const d of list) {
        d.mesh.material.dispose();
        d.shadow.material.dispose();
        d.fx.material.dispose();
      }
    });
    this.pool.clear();
    this.parent.remove(this.root);
  }

  // ───────────────────────────── internals ─────────────────────────────

  private syncRoot(): void {
    const tray = this.tray;
    tray.group.updateWorldMatrix(true, false);
    this.parent.updateWorldMatrix(true, false);
    _m.copy(this.parent.matrixWorld).invert().multiply(tray.group.matrixWorld);
    _m2.makeTranslation(tray.center.x, tray.floorY, tray.center.z);
    this.root.matrix.multiplyMatrices(_m, _m2);
    this.root.matrixWorldNeedsUpdate = true;
  }

  private acquire(type: DieType, style: DiceStyle): Die {
    const key = `${type}|${style}`;
    const list = this.pool.get(key);
    let d = list && list.length > 0 ? list.pop()! : null;
    if (!d) {
      const shape = getDieShape(type);
      const def = DICE_STYLES[style];
      const mesh = new THREE.Mesh(getDieGeometry(type, style, def.coreTint), createDieMaterial(type, style));
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.name = `die-${type}`;
      const shadow = new THREE.Mesh(
        getFlatGeometry(),
        new THREE.MeshBasicMaterial({ map: getBlobTexture(), color: 0x000000, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }),
      );
      shadow.renderOrder = 1;
      shadow.name = 'die-contact-shadow';
      const fx = new THREE.Mesh(
        getFlatGeometry(),
        new THREE.MeshBasicMaterial({ map: getHaloTexture(), color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
      );
      fx.renderOrder = 2;
      fx.visible = false;
      fx.name = 'die-highlight';
      d = {
        key, type, style, shape, feature: 0, mesh, shadow, fx, appear: 0,
        holdOffset: new THREE.Vector3(), holdAxis: new THREE.Vector3(0, 1, 0), holdPhase: 0,
        fromPos: new THREE.Vector3(), fromQuat: new THREE.Quaternion(),
        restPos: new THREE.Vector3(), restQuat: new THREE.Quaternion(),
        delay: 0, landed: false, dim: 1,
      };
    }
    this.resetLook(d);
    d.mesh.scale.setScalar(1);
    d.landed = false;
    this.root.add(d.shadow, d.fx, d.mesh);
    return d;
  }

  private recycle(d: Die): void {
    this.root.remove(d.mesh, d.shadow, d.fx);
    let list = this.pool.get(d.key);
    if (!list) {
      list = [];
      this.pool.set(d.key, list);
    }
    list.push(d);
  }

  private spawn(requests: DieRequest[]): void {
    for (const r of requests) {
      const d = this.acquire(r.die, r.style ?? 'ivory');
      d.feature = featureForValue(d.shape, r.value);
      this.dice.push(d);
    }
  }

  private resetLook(d: Die): void {
    const u = d.mesh.material.userData;
    d.mesh.material.emissive.copy(u.baseEmissive);
    d.mesh.material.emissiveIntensity = u.baseEmissiveIntensity;
    d.mesh.material.color.setScalar(1);
    u.diceFlash.value.setRGB(0, 0, 0);
    d.dim = 1;
    d.fx.visible = false;
    d.fx.material.opacity = 0;
  }

  private updateShadow(d: Die, fade: number): void {
    const p = d.mesh.position;
    const h = Math.max(0, p.y - d.shape.inradius);
    const r = d.shape.circumradius * (2.25 + h * 1.6) * d.mesh.scale.x;
    d.shadow.position.set(p.x, 0.004, p.z);
    d.shadow.scale.set(r, 1, r);
    d.shadow.material.opacity = (0.5 * fade) / (1 + h * 3.2);
  }

  private updateHeld(dt: number): void {
    const k = 1 - Math.exp(-dt * 14);
    this.heldCenter.lerp(this.heldTarget, k);
    for (let i = 0; i < this.dice.length; i++) {
      const d = this.dice[i];
      d.appear = Math.min(1, d.appear + dt / 0.28);
      d.mesh.scale.setScalar(Math.max(0.001, easeOutBack(d.appear)));
      const bob = Math.sin(this.clock * 1.7 + d.holdPhase) * 0.045;
      d.mesh.position.set(
        this.heldCenter.x + d.holdOffset.x + Math.sin(this.clock * 0.9 + d.holdPhase * 2) * 0.02,
        this.heldCenter.y + d.holdOffset.y + bob,
        this.heldCenter.z + d.holdOffset.z,
      );
      // slow, slightly precessing tumble
      _v.copy(d.holdAxis);
      _v.x += Math.sin(this.clock * 0.6 + d.holdPhase) * 0.5;
      _v.z += Math.cos(this.clock * 0.47 + d.holdPhase) * 0.5;
      _v.normalize();
      _q.setFromAxisAngle(_v, dt * 1.25);
      d.mesh.quaternion.premultiply(_q).normalize();
    }
  }

  private updateRoll(dt: number): void {
    const sim = this.sim;
    if (!sim) return;
    this.time += dt;
    const n = sim.count;
    if (this.time < 0) {
      // wind-up: the hand draws back and flicks; the dice turn to the pose the throw starts from
      const e = 1 - -this.time / WINDUP;
      const s = smooth(e);
      for (let i = 0; i < n; i++) {
        const d = this.dice[i];
        _v.set(sim.pos[i * 3], sim.pos[i * 3 + 1], sim.pos[i * 3 + 2]);
        d.mesh.position.lerpVectors(d.fromPos, _v, s);
        d.mesh.position.y += Math.sin(e * Math.PI) * 0.07;
        _q.set(sim.quat[i * 4], sim.quat[i * 4 + 1], sim.quat[i * 4 + 2], sim.quat[i * 4 + 3]);
        d.mesh.quaternion.slerpQuaternions(d.fromQuat, _q, s);
        d.appear = Math.min(1, d.appear + dt / 0.12);
        d.mesh.scale.setScalar(Math.max(0.001, easeOutCubic(d.appear)));
      }
      return;
    }
    this.state = 'rolling';
    const f = this.time / SIM_DT;
    const last = sim.frames - 1;
    const done = f >= last;
    const i0 = done ? last : Math.floor(f);
    const i1 = i0 < last ? i0 + 1 : last;
    const a = done ? 0 : f - i0;
    const pos = sim.pos, quat = sim.quat;
    for (let i = 0; i < n; i++) {
      const d = this.dice[i];
      const p0 = (i0 * n + i) * 3, p1 = (i1 * n + i) * 3;
      d.mesh.position.set(pos[p0] + (pos[p1] - pos[p0]) * a, pos[p0 + 1] + (pos[p1 + 1] - pos[p0 + 1]) * a, pos[p0 + 2] + (pos[p1 + 2] - pos[p0 + 2]) * a);
      const q0 = (i0 * n + i) * 4, q1 = (i1 * n + i) * 4;
      let bx = quat[q1], by = quat[q1 + 1], bz = quat[q1 + 2], bw = quat[q1 + 3];
      const ax = quat[q0], ay = quat[q0 + 1], az = quat[q0 + 2], aw = quat[q0 + 3];
      if (ax * bx + ay * by + az * bz + aw * bw < 0) {
        bx = -bx;
        by = -by;
        bz = -bz;
        bw = -bw;
      }
      d.mesh.quaternion.set(ax + (bx - ax) * a, ay + (by - ay) * a, az + (bz - az) * a, aw + (bw - aw) * a).normalize();
      if (d.appear < 1) {
        d.appear = 1;
        d.mesh.scale.setScalar(1);
      }
    }
    // contact events recorded by the simulation
    const cb = this.onImpact;
    while (this.impactCursor < sim.impactCount && sim.impactTime[this.impactCursor] <= this.time) {
      const k = this.impactCursor++;
      if (cb) {
        const e = this.impact;
        e.kind = IMPACT_KINDS[sim.impactKind[k]];
        e.strength = sim.impactStrength[k];
        e.position.set(sim.impactPos[k * 3], sim.impactPos[k * 3 + 1], sim.impactPos[k * 3 + 2]).applyMatrix4(this.root.matrixWorld);
        cb(e);
      }
    }
    if (done) this.finish();
  }

  private finish(): void {
    for (const d of this.dice) {
      d.mesh.position.copy(d.restPos);
      d.mesh.quaternion.copy(d.restQuat);
      d.mesh.scale.setScalar(1);
      d.appear = 1;
    }
    this.state = 'settled';
    this.sim = null;
    const res = this.resolve;
    this.resolve = null;
    if (res) res();
  }

  /** lay the current dice out on the felt already showing their values, then pop them in */
  private quickInPlace(): Promise<void> {
    const n = this.dice.length;
    const cols = n <= 3 ? n : Math.ceil(n / 2);
    const rows = Math.ceil(n / cols);
    const spacing = 0.66;
    for (let i = 0; i < n; i++) {
      const d = this.dice[i];
      const row = Math.floor(i / cols), col = i % cols;
      const inRow = row === rows - 1 ? n - row * cols : cols;
      const x = (col - (inRow - 1) / 2) * spacing + (this.rnd() - 0.5) * 0.12;
      const z = (row - (rows - 1) / 2) * spacing + (this.rnd() - 0.5) * 0.12;
      d.restPos.set(x, d.shape.inradius, z);
      // wanted feature straight up, numeral readable from the viewer (its top pointing away from them)
      const dir = d.shape.valueDirs[d.feature];
      let q: Q4 = qFromTo(dir, [0, 1, 0]);
      const faceUp = d.type === 'd4' ? null : d.shape.faceUps[d.feature];
      let yaw = (this.rnd() - 0.5) * (faceUp ? 0.5 : Math.PI * 2);
      if (faceUp) {
        // after q the numeral's up vector lies in the XZ plane: turn it to point away from the viewer
        const u = qRotate(q, faceUp);
        yaw += Math.atan2(x - this.viewer.x, z - this.viewer.z) - Math.atan2(u[0], u[2]);
      }
      q = qMul(qAxisAngle([0, 1, 0], yaw), q);
      d.restQuat.set(q[0], q[1], q[2], q[3]);
      d.delay = i * 0.045;
      d.landed = false;
      d.appear = 0;
    }
    this.time = 0;
    this.state = 'quick';
    this.updateQuick(0);
    return new Promise<void>((res) => {
      this.resolve = res;
    });
  }

  private updateQuick(dt: number): void {
    this.time += dt;
    let allDone = true;
    for (let i = 0; i < this.dice.length; i++) {
      const d = this.dice[i];
      const dur = QUICK - 0.045 * (this.dice.length - 1) * 0.5;
      const e = Math.max(0, Math.min(1, (this.time - d.delay) / Math.max(0.18, dur)));
      if (e < 1) allDone = false;
      // drop with one small bounce
      const fall = e < 0.62 ? 1 - (e / 0.62) * (e / 0.62) : 0;
      const b = e >= 0.62 ? Math.sin(((e - 0.62) / 0.38) * Math.PI) * 0.045 : 0;
      d.mesh.position.set(d.restPos.x, d.restPos.y + fall * 0.55 + b, d.restPos.z);
      // a pure yaw unwinding to the rest pose keeps the shown face on top the whole time
      _q.setFromAxisAngle(UP, (1 - easeOutCubic(e)) * -1.4);
      d.mesh.quaternion.copy(d.restQuat).premultiply(_q);
      d.appear = e;
      d.mesh.scale.setScalar(Math.max(0.001, 0.55 + 0.45 * easeOutBack(Math.min(1, e * 1.6))));
      if (!d.landed && e >= 0.62) {
        d.landed = true;
        if (this.onImpact) {
          const ev = this.impact;
          ev.kind = 'surface';
          ev.strength = 0.32;
          ev.position.copy(d.restPos).applyMatrix4(this.root.matrixWorld);
          this.onImpact(ev);
        }
      }
    }
    if (allDone) this.finish();
  }

  private updateHighlight(dt: number): void {
    this.hlTime += dt;
    const t = this.hlTime;
    const kind = this.hlKind;
    const cb = this.onImpact;
    for (let i = 0; i < this.dice.length; i++) {
      if (this.hlMask && !this.hlMask[i]) continue;
      const d = this.dice[i];
      const mat = d.mesh.material;
      const u = mat.userData;
      const size = d.shape.circumradius;
      if (kind === 'crit') {
        // rise, hang in a golden flare, settle back with a soft tap
        const D = 1.05;
        const e = Math.min(1, t / D);
        const up = smooth(e / 0.28), down = smooth((e - 0.62) / 0.3);
        const lift = (up - down) * 0.19 + (e > 0.92 ? Math.sin(((e - 0.92) / 0.08) * Math.PI) * 0.012 : 0);
        d.mesh.position.set(d.restPos.x, d.restPos.y + lift, d.restPos.z);
        _q.setFromAxisAngle(UP, Math.sin(smooth(e) * Math.PI) * 0.5);
        d.mesh.quaternion.copy(d.restQuat).premultiply(_q);
        const flare = Math.exp(-Math.pow((e - 0.3) / 0.2, 2));
        const glow = flare * 3.4 + smooth(e / 0.2) * 0.95;
        this.setEmissive(d, GOLD, glow, Math.min(1, glow));
        u.diceFlash.value.copy(GOLD).multiplyScalar(flare * 0.07);
        d.fx.visible = e < 1;
        d.fx.material.map = getHaloTexture();
        d.fx.material.color.copy(HALO_GOLD);
        d.fx.material.opacity = (1 - e) * (1 - e) * smooth(e / 0.12);
        const s = size * (2.2 + easeOutCubic(e) * 5.5);
        d.fx.position.set(d.restPos.x, 0.008, d.restPos.z);
        d.fx.scale.set(s, 1, s);
        d.fx.rotation.y = e * 0.8;
        if (!this.hlLanded && e >= 0.92) {
          if (cb) {
            const ev = this.impact;
            ev.kind = 'surface';
            ev.strength = 0.22;
            ev.position.copy(d.restPos).applyMatrix4(this.root.matrixWorld);
            cb(ev);
          }
        }
        if (e >= 1) {
          d.mesh.position.copy(d.restPos);
          d.mesh.quaternion.copy(d.restQuat);
        }
      } else if (kind === 'fumble') {
        // a cold flash, a shudder, frost cracks on the felt — then the die sits there dimmed
        const D = 0.9;
        const e = Math.min(1, t / D);
        const flash = Math.exp(-t / 0.07);
        const shake = Math.exp(-t / 0.12) * 0.022;
        d.mesh.position.set(d.restPos.x + Math.sin(t * 95) * shake, d.restPos.y, d.restPos.z + Math.cos(t * 83) * shake);
        d.mesh.quaternion.copy(d.restQuat);
        this.setEmissive(d, COLD, flash * 3, Math.min(1, flash * 1.5 + smooth(e / 0.4)));
        u.diceFlash.value.copy(COLD).multiplyScalar(flash * 0.16);
        d.dim = 1 - 0.5 * smooth(e / 0.5);
        mat.color.setRGB(d.dim * 0.92, d.dim * 0.97, d.dim * 1.04);
        d.fx.visible = e < 1;
        d.fx.material.map = getCrackTexture();
        d.fx.material.color.copy(COLD);
        d.fx.material.opacity = Math.pow(1 - e, 1.5) * 0.95;
        const s = size * (4.2 + e * 0.9);
        d.fx.position.set(d.restPos.x, 0.008, d.restPos.z);
        d.fx.scale.set(s, 1, s);
        d.fx.rotation.y = d.holdPhase;
        if (e >= 1) d.mesh.position.copy(d.restPos);
      } else if (kind === 'success') {
        const e = Math.min(1, t / 0.6);
        const pulse = Math.sin(Math.min(1, e / 0.7) * Math.PI);
        const glow = pulse * 1.5 + smooth(e / 0.3) * 0.4;
        this.setEmissive(d, WARM, glow, Math.min(1, glow * 1.2));
        u.diceFlash.value.copy(WARM).multiplyScalar(pulse * 0.03);
        d.fx.visible = e < 1;
        d.fx.material.map = getHaloTexture();
        d.fx.material.color.copy(WARM);
        d.fx.material.opacity = (1 - e) * smooth(e / 0.15) * 0.45;
        const s = size * (2.2 + easeOutCubic(e) * 2.6);
        d.fx.position.set(d.restPos.x, 0.008, d.restPos.z);
        d.fx.scale.set(s, 1, s);
      } else if (kind === 'fail') {
        const e = Math.min(1, t / 0.6);
        d.dim = 1 - 0.32 * smooth(e);
        mat.color.setScalar(d.dim);
        this.setEmissive(d, COLD, 0, smooth(e) * 0.6);
      }
    }
    if (kind === 'crit' && t / 1.05 >= 0.92) this.hlLanded = true;
    const total = kind === 'crit' ? 1.05 : kind === 'fumble' ? 0.9 : 0.6;
    if (t >= total) {
      for (const d of this.dice) d.fx.visible = false;
      // keep the final look (residual glow / dimming) until the dice are cleared
      this.hlKind = 'none';
      this.hlMask = null;
    }
  }

  /** numerals' emissive = mix(resting glow, colour * intensity, k) */
  private setEmissive(d: Die, color: THREE.Color, intensity: number, k: number): void {
    const mat = d.mesh.material;
    const u = mat.userData;
    _c.copy(u.baseEmissive).multiplyScalar(u.baseEmissiveIntensity * (1 - k));
    mat.emissive.setRGB(_c.r + color.r * intensity * k, _c.g + color.g * intensity * k, _c.b + color.b * intensity * k);
    mat.emissiveIntensity = 1;
  }
}
