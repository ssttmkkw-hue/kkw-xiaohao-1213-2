import * as THREE from 'three';
import type { Stage } from '../render/core/stage';

export type CameraModeName = 'tabletop' | 'tactical' | 'immersive';

interface ModeDef { pitch: number; dist: number; minDist: number; maxDist: number; minPitch: number; maxPitch: number; dof: number; aperture: number; follow: number }
const MODES: Record<CameraModeName, ModeDef> = {
  /** the whole diorama on its table, dice tray in view — the "sitting at the table" camera */
  tabletop: { pitch: 0.68, dist: 37, minDist: 24, maxDist: 46, minPitch: 0.42, maxPitch: 1.0, dof: 1, aperture: 2.0, follow: 0 },
  /** steep, clear, low depth of field — the planning camera */
  tactical: { pitch: 1.08, dist: 25, minDist: 11, maxDist: 34, minPitch: 0.8, maxPitch: 1.45, dof: 0.18, aperture: 1.2, follow: 0.35 },
  /** down among the miniatures */
  immersive: { pitch: 0.34, dist: 7.5, minDist: 3.6, maxDist: 13, minPitch: 0.1, maxPitch: 0.85, dof: 1.25, aperture: 3.2, follow: 1 },
};
const TABLETOP_HOME = new THREE.Vector3(2.6, -0.4, 1.1);

export interface Shot { target: THREE.Vector3; yaw?: number; pitch?: number; dist?: number; seconds?: number; hold?: number }

/** Orbit / pan / zoom camera with three authored modes, smooth transitions, cinematic shots and shake. */
export class CameraRig {
  mode: CameraModeName = 'tabletop';
  readonly target = new THREE.Vector3().copy(TABLETOP_HOME);
  readonly goal = { target: new THREE.Vector3().copy(TABLETOP_HOME), yaw: 0, pitch: MODES.tabletop.pitch, dist: MODES.tabletop.dist };
  yaw = 0; pitch = MODES.tabletop.pitch; dist = MODES.tabletop.dist;
  /** damping rate (higher = snappier) */
  rate = 5;
  shakeEnabled = true; reducedMotion = false;
  private shakeAmt = 0; private shakeT = 0;
  private shot: { saved: { target: THREE.Vector3; yaw: number; pitch: number; dist: number; rate: number }; t: number; dur: number; resolve: () => void } | null = null;
  private keys = new Set<string>();
  private dofK = 1; private apertureK = 2;
  private readonly raycaster = new THREE.Raycaster();
  private followObj: THREE.Object3D | null = null;
  bounds = { x: 12, z: 10 };
  onModeChanged: ((m: CameraModeName) => void) | null = null;

  constructor(readonly stage: Stage, readonly dom: HTMLElement) {
    addEventListener('keydown', (e) => { if (!(e.target instanceof HTMLInputElement)) this.keys.add(e.code); });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    this.apply(1);
  }

  get inShot(): boolean { return !!this.shot; }

  setMode(mode: CameraModeName, focus?: THREE.Vector3, instant = false): void {
    const m = MODES[mode];
    this.mode = mode;
    this.goal.pitch = m.pitch; this.goal.dist = m.dist;
    if (mode === 'tabletop') { this.goal.target.copy(TABLETOP_HOME); this.goal.yaw = 0; }
    else if (focus) this.goal.target.set(focus.x, focus.y, focus.z);
    else if (this.goal.target.distanceTo(TABLETOP_HOME) < 0.01) this.goal.target.set(0, 0, 0.5);
    this.clampGoal();
    if (instant) { this.target.copy(this.goal.target); this.yaw = this.goal.yaw; this.pitch = this.goal.pitch; this.dist = this.goal.dist; }
    this.onModeChanged?.(mode);
  }
  /** gently bring a point into view (strength depends on the mode: tabletop barely moves, immersive follows) */
  focus(p: THREE.Vector3, force = false): void {
    if (this.shot) return;
    const f = force ? 1 : MODES[this.mode].follow;
    if (f <= 0) return;
    if (this.mode === 'tactical' && !force) {
      // only move when the point is far from the centre of view
      const d = Math.hypot(p.x - this.goal.target.x, p.z - this.goal.target.z);
      if (d < this.goal.dist * 0.16) return;
    }
    this.goal.target.lerp(new THREE.Vector3(p.x, p.y, p.z), f);
    this.clampGoal();
  }
  follow(obj: THREE.Object3D | null): void { this.followObj = obj; }

  orbit(dx: number, dy: number): void {
    if (this.shot) return;
    const m = MODES[this.mode];
    this.goal.yaw -= dx * 0.005;
    this.goal.pitch = THREE.MathUtils.clamp(this.goal.pitch + dy * 0.004, m.minPitch, m.maxPitch);
  }
  pan(dx: number, dy: number): void {
    if (this.shot) return;
    const s = this.dist * 0.0011;
    const c = Math.cos(this.yaw), sn = Math.sin(this.yaw);
    this.goal.target.x -= (dx * c + dy * sn) * s;
    this.goal.target.z -= (-dx * sn + dy * c) * s;
    this.clampGoal();
  }
  zoom(delta: number): void {
    if (this.shot) return;
    const m = MODES[this.mode];
    this.goal.dist = THREE.MathUtils.clamp(this.goal.dist * Math.exp(delta * 0.0011), m.minDist, m.maxDist);
  }
  private clampGoal(): void {
    this.goal.target.x = THREE.MathUtils.clamp(this.goal.target.x, -this.bounds.x, this.bounds.x);
    this.goal.target.z = THREE.MathUtils.clamp(this.goal.target.z, -this.bounds.z, this.bounds.z);
    this.goal.target.y = THREE.MathUtils.clamp(this.goal.target.y, -1, 2);
  }

  /** a framed cinematic shot; resolves after seconds + hold, then the camera returns to where the player had it */
  cinematic(s: Shot): Promise<void> {
    if (this.shot) this.endShot();
    const saved = { target: this.goal.target.clone(), yaw: this.goal.yaw, pitch: this.goal.pitch, dist: this.goal.dist, rate: this.rate };
    this.goal.target.copy(s.target);
    if (s.yaw !== undefined) this.goal.yaw = s.yaw;
    if (s.pitch !== undefined) this.goal.pitch = s.pitch;
    if (s.dist !== undefined) this.goal.dist = s.dist;
    const sec = (s.seconds ?? 1.4) * (this.reducedMotion ? 0.6 : 1);
    this.rate = this.reducedMotion ? 9 : 3.2 / Math.max(0.5, sec);
    return new Promise((resolve) => { this.shot = { saved, t: 0, dur: sec + (s.hold ?? 0.8), resolve }; });
  }
  endShot(): void {
    const sh = this.shot; if (!sh) return;
    this.shot = null;
    this.goal.target.copy(sh.saved.target); this.goal.yaw = sh.saved.yaw; this.goal.pitch = sh.saved.pitch; this.goal.dist = sh.saved.dist; this.rate = 5;
    sh.resolve();
  }
  shake(amount: number): void { if (this.shakeEnabled && !this.reducedMotion) this.shakeAmt = Math.min(1.2, this.shakeAmt + amount); }

  ray(clientX: number, clientY: number): THREE.Raycaster {
    const r = this.dom.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.stage.camera);
    return this.raycaster;
  }
  /** world → client pixels; z > 1 means behind the camera */
  project(p: THREE.Vector3, out = new THREE.Vector3()): THREE.Vector3 {
    const r = this.dom.getBoundingClientRect();
    out.copy(p).project(this.stage.camera);
    out.x = r.left + (out.x * 0.5 + 0.5) * r.width; out.y = r.top + (-out.y * 0.5 + 0.5) * r.height;
    return out;
  }

  update(dt: number): void {
    // keyboard: WASD / arrows pan, Z / X rotate, R / F tilt, − / = zoom  (E, Q, 1–4, Space… belong to the interface)
    const k = this.keys, sp = 620 * dt;
    if (!this.shot) {
      let px = 0, py = 0;
      if (k.has('KeyA') || k.has('ArrowLeft')) px += sp; if (k.has('KeyD') || k.has('ArrowRight')) px -= sp;
      if (k.has('KeyW') || k.has('ArrowUp')) py += sp; if (k.has('KeyS') || k.has('ArrowDown')) py -= sp;
      if (px || py) { if (this.mode === 'tabletop') this.setMode('tactical'); this.pan(px, py); }
      if (k.has('KeyZ')) this.orbit(-260 * dt, 0); if (k.has('KeyX')) this.orbit(260 * dt, 0);
      if (k.has('KeyR')) this.orbit(0, 160 * dt); if (k.has('KeyF')) this.orbit(0, -160 * dt);
      if (k.has('Minus') || k.has('NumpadSubtract')) this.zoom(900 * dt); if (k.has('Equal') || k.has('NumpadAdd')) this.zoom(-900 * dt);
      if (this.followObj && MODES[this.mode].follow >= 1) { this.goal.target.lerp(this.followObj.position, 1 - Math.exp(-dt * 3)); this.clampGoal(); }
    } else {
      this.shot.t += dt;
      if (this.shot.t >= this.shot.dur) this.endShot();
    }
    this.apply(1 - Math.exp(-dt * this.rate));
    this.shakeT += dt; this.shakeAmt *= Math.exp(-dt * 7);
  }

  private apply(a: number): void {
    this.target.lerp(this.goal.target, a);
    let dy = this.goal.yaw - this.yaw; while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2;
    this.yaw += dy * a; this.pitch += (this.goal.pitch - this.pitch) * a; this.dist += (this.goal.dist - this.dist) * a;
    const cam = this.stage.camera, cp = Math.cos(this.pitch);
    cam.position.set(this.target.x + Math.sin(this.yaw) * cp * this.dist, this.target.y + Math.sin(this.pitch) * this.dist, this.target.z + Math.cos(this.yaw) * cp * this.dist);
    if (this.shakeAmt > 0.002) {
      const s = this.shakeAmt * 0.12, t = this.shakeT * 41;
      cam.position.x += Math.sin(t) * s; cam.position.y += Math.sin(t * 1.3 + 1) * s; cam.position.z += Math.sin(t * 0.7 + 2) * s;
    }
    cam.lookAt(this.target);
    const m = MODES[this.mode];
    this.dofK += (m.dof - this.dofK) * a; this.apertureK += (m.aperture - this.apertureK) * a;
    const post = this.stage.post;
    post.focus = this.dist; post.dofAmount = this.dofK; post.aperture = this.apertureK;
  }
}
