import * as THREE from 'three';
import { paintedUnique, painted } from '../kit/materials';
import { softDisc } from '../kit/textures';
import type { V3 } from '../kit/geo';
import { Animator, ANIM_ALIAS, CLIPS, type Style } from './anim';
import { B, createRig, makeJoints, type Joints, type Rig } from './rig';
import { MiniBuilder, buildBase, type BaseKind } from './parts';

export interface MiniSpec {
  id: string;
  /** world height of a 1.0-tall figure */
  scale: number;
  base: BaseKind; baseRadius?: number; scenic?: 'cobble' | 'grass' | 'stone' | 'moss';
  style: Style;
  joints?: Partial<Joints>;
  build(b: MiniBuilder): void;
  /** a small practical light carried by the figure (staff crystal, lantern, ember eyes) */
  light?: { bone: number; offset: V3; color: string; intensity: number; distance: number };
  /** where projectiles / spell effects leave the figure */
  muzzle?: { bone: number; offset: V3 };
  /** no display base (ambient creatures) */
  noBase?: boolean;
}

export type MiniMode = 'living' | 'piece';
export interface MoveOpts { speed?: number; run?: boolean; onStep?: () => void; endBase?: string }

const geoCache = new Map<string, { geo: THREE.BufferGeometry; joints: Joints }>();
const baseCache = new Map<string, THREE.BufferGeometry>();
let ringGeo: THREE.RingGeometry | null = null;
const _v = new THREE.Vector3(), _m = new THREE.Matrix4();

function figureGeo(spec: MiniSpec): { geo: THREE.BufferGeometry; joints: Joints } {
  let g = geoCache.get(spec.id);
  if (!g) {
    const joints = makeJoints(spec.joints);
    const b = new MiniBuilder(joints, spec.id.length * 131 + spec.id.charCodeAt(0));
    spec.build(b);
    g = { geo: b.s.build(), joints };
    geoCache.set(spec.id, g);
  }
  return g;
}

/** A living miniature: display base + one skinned, procedurally animated figure. */
export class Mini {
  readonly group = new THREE.Group();
  readonly pivot = new THREE.Group();
  readonly figure: THREE.SkinnedMesh;
  readonly base: THREE.Mesh | null = null;
  readonly ring: THREE.Mesh;
  readonly rig: Rig;
  readonly anim: Animator;
  readonly light: THREE.PointLight | null = null;
  readonly material: THREE.MeshStandardMaterial;
  mode: MiniMode = 'living';
  facing = 0;
  private targetFacing = 0;
  private flashT = 0; private flashDur = 0.2; private flashColor = new THREE.Color();
  private ringColor = new THREE.Color('#ffd98a'); private ringOn = 0; private ringTarget = 0; private ringPulse = 0;
  private fade = 1; private fadeTarget = 1; private fadeRate = 0; private fadeDone: (() => void) | null = null;
  private pieceTilt = 0; private pieceHop = 0;
  private lookTarget: THREE.Vector3 | null = null;
  private lightBase = 0;
  /** multiplies every animation on this figure */
  speed = 1;

  constructor(readonly spec: MiniSpec, seed = Math.random()) {
    const { geo, joints } = figureGeo(spec);
    this.rig = createRig(joints);
    this.material = paintedUnique({ grain: 0.16, grainScale: 6 });
    this.figure = new THREE.SkinnedMesh(geo, this.material);
    this.figure.add(this.rig.bones[0]);
    this.figure.bind(this.rig.skeleton, new THREE.Matrix4());
    this.figure.castShadow = true; this.figure.receiveShadow = true; this.figure.frustumCulled = false;
    this.figure.scale.setScalar(spec.scale);
    const r = spec.baseRadius ?? 0.36;
    let baseH = 0;
    if (!spec.noBase) {
      const key = `${spec.base}:${r}:${spec.scenic ?? 'cobble'}`;
      let bg = baseCache.get(key);
      if (!bg) { bg = buildBase(spec.base, r, spec.scenic ?? 'cobble', key.length).build(); baseCache.set(key, bg); }
      this.base = new THREE.Mesh(bg, painted({ grain: 0.14, grainScale: 5 }));
      this.base.castShadow = true; this.base.receiveShadow = true;
      this.pivot.add(this.base);
      baseH = 0.075 * 0.7 + 0.01;
    }
    this.figure.position.y = baseH;
    this.pivot.add(this.figure);
    this.group.add(this.pivot);
    ringGeo ??= new THREE.RingGeometry(0.8, 1.0, 48).rotateX(-Math.PI / 2) as THREE.RingGeometry;
    this.ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: this.ringColor, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false, side: THREE.DoubleSide }));
    this.ring.scale.setScalar(r * 1.32); this.ring.position.y = 0.012; this.ring.visible = false; this.ring.renderOrder = 3;
    this.group.add(this.ring);
    this.anim = new Animator(this.rig, { ...spec.style, seed });
    if (spec.light) {
      this.light = new THREE.PointLight(spec.light.color, spec.light.intensity, spec.light.distance, 1.6);
      this.light.position.set(...spec.light.offset);
      this.rig.bones[spec.light.bone].add(this.light);
      this.lightBase = spec.light.intensity;
    }
    void softDisc;
  }

  get height(): number { return this.spec.scale * ((this.spec.joints?.aux?.[1] ?? 1.0) + (this.spec.style.float ?? 0)) + 0.06; }
  get position(): THREE.Vector3 { return this.group.position; }

  setPosition(p: THREE.Vector3 | V3): this { if (Array.isArray(p)) this.group.position.set(...p); else this.group.position.copy(p); return this; }
  /** face a world-space point or an absolute yaw (0 = +z) */
  face(target: THREE.Vector3 | number, instant = false): this {
    const yaw = typeof target === 'number' ? target : Math.atan2(target.x - this.group.position.x, target.z - this.group.position.z);
    if (typeof target !== 'number' && Math.hypot(target.x - this.group.position.x, target.z - this.group.position.z) < 1e-3) return this;
    this.targetFacing = yaw;
    if (instant) { this.facing = yaw; this.pivot.rotation.y = yaw; }
    return this;
  }
  lookAt(world: THREE.Vector3 | null): void { this.lookTarget = world ? world.clone() : null; }

  /** play a clip by clip name or ability `anim` key. In Physical Piece mode this becomes a hand-moved nudge. */
  play(name: string, opts: { speed?: number; onEvent?: (name: string) => void } = {}): Promise<void> {
    const clip = CLIPS[name] ? name : ANIM_ALIAS[name] ?? name;
    const def = CLIPS[clip];
    if (!def) return Promise.resolve();
    if (this.mode === 'piece') {
      if (def.loop) return Promise.resolve();
      const events = def.events ?? [];
      return new Promise((resolve) => {
        const dur = Math.min(0.6, def.dur * 0.6) / (opts.speed ?? 1);
        const strong = /slash|overhead|stab|bash|slam|stomp|hit|stagger|defeat/.test(clip);
        this.pieceTilt = clip === 'defeat' ? 3 : strong ? 1 : 0.45; this.pieceHop = strong ? 0.6 : 1;
        if (clip === 'defeat') this.pieceDown = true;
        if (clip === 'revive') { this.pieceDown = false; }
        events.forEach(([u, n]) => setTimeout(() => opts.onEvent?.(n), dur * u * 1000));
        setTimeout(resolve, dur * 1000);
      });
    }
    return this.anim.play(clip, { ...opts, speed: (opts.speed ?? 1) });
  }
  private pieceDown = false; private pieceDownT = 0;
  setBase(name: string, fade = 0.2): void { if (name === 'idle' || name === 'guardIdle' || this.mode === 'living') this.anim.setBase(name, fade); if (name !== 'downed') this.pieceDown = false; }

  setMode(mode: MiniMode): void {
    this.mode = mode;
    if (mode === 'piece') { this.anim.stop(); if (this.anim.baseClip !== 'idle' && this.anim.baseClip !== 'guardIdle' && this.anim.baseClip !== 'dormant') { this.pieceDown = this.anim.baseClip === 'downed'; this.anim.setBase('idle', 0.01); } }
    else if (this.pieceDown) { this.anim.setBase('downed', 0.01); this.pieceDown = false; }
  }

  /** walk / run along world-space waypoints (tile centres). Resolves on arrival. */
  async moveAlong(points: THREE.Vector3[], opts: MoveOpts = {}): Promise<void> {
    if (!points.length) return;
    const living = this.mode === 'living';
    const speed = (opts.speed ?? (opts.run ? 4.6 : 3.0)) * (living ? 1 : 1.15);
    const prevBase = this.anim.baseClip === 'walk' || this.anim.baseClip === 'run' ? 'idle' : this.anim.baseClip;
    if (living) this.anim.setBase(opts.run ? 'run' : 'walk', 0.15);
    let stepAcc = 0;
    for (const to of points) {
      const from = this.group.position.clone();
      const dist = Math.hypot(to.x - from.x, to.z - from.z), dy = to.y - from.y;
      if (dist < 1e-4 && Math.abs(dy) < 1e-4) continue;
      this.face(to);
      const dur = Math.max(0.08, dist / speed) * (Math.abs(dy) > 0.05 ? 1.25 : 1);
      await this.tween(dur, (k) => {
        const e = living ? k : k * k * (3 - 2 * k);
        this.group.position.lerpVectors(from, to, e);
        const hop = living ? (Math.abs(dy) > 0.05 ? 0.12 : 0) : 0.2;
        this.group.position.y = from.y + dy * e + Math.sin(e * Math.PI) * hop;
        if (!living) this.pivot.rotation.x = Math.sin(e * Math.PI) * 0.12;
      }, (dt) => { stepAcc += dt * speed; if (stepAcc > 0.55) { stepAcc = 0; opts.onStep?.(); } });
      if (!living) { this.pivot.rotation.x = 0; opts.onStep?.(); }
    }
    if (living) this.anim.setBase(opts.endBase ?? prevBase, 0.2);
  }
  /** quick straight dash (charges, knockbacks, evasive steps) */
  async dash(to: THREE.Vector3, dur = 0.25, arc = 0): Promise<void> {
    const from = this.group.position.clone();
    await this.tween(dur, (k) => { const e = 1 - (1 - k) * (1 - k); this.group.position.lerpVectors(from, to, e); this.group.position.y += Math.sin(e * Math.PI) * arc; });
  }
  private tweens: { t: number; dur: number; fn: (k: number) => void; tick?: (dt: number) => void; done: () => void }[] = [];
  private tween(dur: number, fn: (k: number) => void, tick?: (dt: number) => void): Promise<void> {
    return new Promise((done) => this.tweens.push({ t: 0, dur, fn, tick, done }));
  }

  // ───────── presentation helpers ─────────
  setRing(color: THREE.ColorRepresentation | null, pulse = 0): void {
    if (color === null) { this.ringTarget = 0; return; }
    this.ringColor.set(color); this.ringTarget = 1; this.ringPulse = pulse;
  }
  flash(color: THREE.ColorRepresentation = '#ffffff', dur = 0.22): void { this.flashColor.set(color); this.flashT = dur; this.flashDur = dur; this.anim.impulse(0.6); }
  fadeTo(alpha: number, dur = 0.6): Promise<void> {
    this.fadeTarget = alpha; this.fadeRate = Math.abs(alpha - this.fade) / Math.max(0.001, dur);
    this.fadeDone?.(); this.fadeDone = null;
    if (this.fade === alpha) return Promise.resolve();
    return new Promise((res) => { this.fadeDone = res; });
  }
  /** world position of a named anchor */
  anchor(which: 'head' | 'chest' | 'muzzle' | 'handR' | 'handL' | 'over' | 'feet', out = new THREE.Vector3()): THREE.Vector3 {
    if (which === 'feet') return out.copy(this.group.position);
    if (which === 'over') return out.copy(this.group.position).add(_v.set(0, this.height + 0.12, 0));
    let bone = B.chest as number, off: V3 = [0, 0.04, 0];
    if (which === 'head') { bone = B.head; off = [0, 0.12, 0]; }
    else if (which === 'handR') { bone = B.handR; off = [0, -0.03, 0]; }
    else if (which === 'handL') { bone = B.handL; off = [0, -0.03, 0]; }
    else if (which === 'muzzle') { bone = this.spec.muzzle?.bone ?? B.handR; off = this.spec.muzzle?.offset ?? [0, -0.03, 0.1]; }
    this.group.updateMatrixWorld(true);
    return out.set(...off).applyMatrix4(_m.copy(this.rig.bones[bone].matrixWorld));
  }

  update(dt: number, time: number): void {
    const d = dt * this.speed;
    // facing
    let df = this.targetFacing - this.facing;
    while (df > Math.PI) df -= Math.PI * 2; while (df < -Math.PI) df += Math.PI * 2;
    this.facing += df * (1 - Math.exp(-d * 12));
    this.pivot.rotation.y = this.facing;
    // tweens
    for (let i = this.tweens.length - 1; i >= 0; i--) {
      const tw = this.tweens[i]; tw.t += d; tw.tick?.(d);
      const k = Number.isFinite(tw.dur) && tw.dur > 0 ? Math.min(1, tw.t / tw.dur) : 1; tw.fn(k);
      if (k >= 1) { this.tweens.splice(i, 1); tw.done(); }
    }
    // head tracking
    if (this.lookTarget && this.mode === 'living') {
      _v.copy(this.lookTarget).sub(this.group.position);
      let yaw = Math.atan2(_v.x, _v.z) - this.facing;
      while (yaw > Math.PI) yaw -= Math.PI * 2; while (yaw < -Math.PI) yaw += Math.PI * 2;
      const far = Math.abs(yaw) > 1.9;
      this.anim.lookYaw = far ? 0 : THREE.MathUtils.clamp(yaw, -1.1, 1.1);
      this.anim.lookPitch = far ? 0 : THREE.MathUtils.clamp(-Math.atan2(_v.y - this.height * 0.2, Math.hypot(_v.x, _v.z)) * 0.6, -0.4, 0.4);
    } else { this.anim.lookYaw = 0; this.anim.lookPitch = 0; }
    // animation
    if (this.mode === 'living') { this.anim.frozen = false; this.anim.update(d); }
    else {
      // physical piece: a static sculpt that is nudged, tipped and hopped by an unseen hand
      if (!this.anim.frozen) { this.anim.update(0); this.anim.frozen = true; }
      this.pieceTilt *= Math.exp(-d * 7); this.pieceHop *= Math.exp(-d * 6);
      this.pieceDownT += ((this.pieceDown ? 1 : 0) - this.pieceDownT) * (1 - Math.exp(-d * 9));
      const wob = Math.sin(time * 26) * this.pieceTilt * 0.12;
      this.pivot.rotation.z = wob + this.pieceDownT * 1.45;
      this.pivot.position.y = Math.abs(Math.sin(time * 13)) * this.pieceTilt * 0.05 * this.pieceHop + this.pieceDownT * 0.12;
    }
    if (this.mode === 'living' && (this.pivot.rotation.z !== 0 || this.pivot.position.y !== 0)) { this.pivot.rotation.z = 0; this.pivot.position.y = 0; this.pivot.rotation.x = 0; }
    // hit flash
    if (this.flashT > 0) { this.flashT = Math.max(0, this.flashT - dt); const k = this.flashT / this.flashDur; this.material.emissive.copy(this.flashColor).multiplyScalar(k * k * 0.9); }
    else if (this.material.emissive.r + this.material.emissive.g + this.material.emissive.b > 0) this.material.emissive.setScalar(0);
    // fade
    if (this.fade !== this.fadeTarget) {
      const s = Math.sign(this.fadeTarget - this.fade); this.fade += s * this.fadeRate * dt;
      if ((s > 0 && this.fade >= this.fadeTarget) || (s < 0 && this.fade <= this.fadeTarget)) { this.fade = this.fadeTarget; this.fadeDone?.(); this.fadeDone = null; }
      const tr = this.fade < 0.999;
      if (this.material.transparent !== tr) { this.material.transparent = tr; this.material.needsUpdate = true; }
      this.material.opacity = this.fade; this.figure.castShadow = this.fade > 0.5;
      this.group.visible = this.fade > 0.003;
    }
    // ring
    this.ringOn += (this.ringTarget - this.ringOn) * (1 - Math.exp(-dt * 10));
    const rm = this.ring.material as THREE.MeshBasicMaterial;
    this.ring.visible = this.ringOn > 0.01;
    if (this.ring.visible) { rm.color.copy(this.ringColor); rm.opacity = this.ringOn * (0.75 + 0.25 * Math.sin(time * (3 + this.ringPulse * 4))) * (0.7 + this.ringPulse * 0.3); this.ring.rotation.y = time * 0.4; }
    if (this.light) this.light.intensity = this.lightBase * (0.85 + 0.15 * Math.sin(time * 3.1 + this.facing)) * this.fade;
  }

  dispose(): void { this.group.removeFromParent(); this.material.dispose(); (this.ring.material as THREE.Material).dispose(); this.rig.skeleton.dispose(); }
}
