import * as THREE from 'three';
import type { V3 } from '../kit/geo';

/**
 * One shared humanoid rig for every miniature (heroes, villagers, goblins, skeletons, spirits, the Sentinel).
 * Figures are authored in "figure space": ~1.0 tall, standing on y = 0, FACING +Z, arms hanging straight down.
 * The figure's LEFT side is +X (shield arm), its RIGHT side is −X (weapon arm).
 *
 * Rotation conventions (Euler XYZ, radians) used by every pose function:
 *   limbs  : −x swings forward / raises, +x swings back.  Left limb +z = outward, right limb −z = outward.
 *   torso  : +x leans forward, +y turns to the figure's left, +z tilts towards the figure's right (−X).
 *   elbows : −x flexes.   knees: +x flexes.
 */
export const B = {
  root: 0, hips: 1, spine: 2, chest: 3, head: 4,
  armL: 5, foreL: 6, handL: 7,
  armR: 8, foreR: 9, handR: 10,
  legL: 11, shinL: 12, legR: 13, shinR: 14,
  cape1: 15, cape2: 16,
  /** on the head: plume / hat tip / hair tail / antlers */
  aux: 17,
  /** on the hips: tail / skirt back / quiver tassel */
  aux2: 18,
} as const;
export type BoneName = keyof typeof B;
export const BONE_COUNT = 19;
const PARENT: number[] = [-1, 0, 1, 2, 3, 3, 5, 6, 3, 8, 9, 1, 11, 1, 13, 3, 15, 4, 1];

export type Joints = Record<BoneName, V3>;

export const DEFAULT_JOINTS: Joints = {
  root: [0, 0, 0], hips: [0, 0.4, 0], spine: [0, 0.47, 0], chest: [0, 0.56, 0], head: [0, 0.7, 0],
  armL: [0.155, 0.665, 0], foreL: [0.17, 0.525, 0], handL: [0.175, 0.39, 0],
  armR: [-0.155, 0.665, 0], foreR: [-0.17, 0.525, 0], handR: [-0.175, 0.39, 0],
  legL: [0.075, 0.4, 0], shinL: [0.08, 0.215, 0], legR: [-0.075, 0.4, 0], shinR: [-0.08, 0.215, 0],
  cape1: [0, 0.65, -0.09], cape2: [0, 0.4, -0.13],
  aux: [0, 0.95, 0], aux2: [0, 0.4, -0.1],
};

export function makeJoints(over: Partial<Joints> = {}): Joints {
  const j = {} as Joints;
  for (const k of Object.keys(DEFAULT_JOINTS) as BoneName[]) j[k] = [...(over[k] ?? DEFAULT_JOINTS[k])] as V3;
  return j;
}

export interface Rig { bones: THREE.Bone[]; skeleton: THREE.Skeleton; joints: Joints; rest: THREE.Vector3[] }

export function createRig(joints: Joints): Rig {
  const names = Object.keys(B) as BoneName[];
  const bones: THREE.Bone[] = [], rest: THREE.Vector3[] = [];
  for (let i = 0; i < BONE_COUNT; i++) {
    const b = new THREE.Bone(); b.name = names[i];
    const p = joints[names[i]], par = PARENT[i] >= 0 ? joints[names[PARENT[i]]] : [0, 0, 0];
    b.position.set(p[0] - par[0], p[1] - par[1], p[2] - par[2]);
    rest.push(b.position.clone());
    bones.push(b);
    if (PARENT[i] >= 0) bones[PARENT[i]].add(b);
  }
  bones[0].updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);
  return { bones, skeleton, joints, rest };
}

/** A pose: euler XYZ per bone + a root offset (figure units) + a whole-figure squash. */
export class Pose {
  r = new Float32Array(BONE_COUNT * 3);
  /** hips translation offset */
  off = new Float32Array(3);
  /** extra yaw of the whole figure (radians) and vertical squash (1 = none) */
  yaw = 0; squash = 1;
  reset(): this { this.r.fill(0); this.off.fill(0); this.yaw = 0; this.squash = 1; return this; }
  set(b: number, x: number, y = 0, z = 0): this { const i = b * 3; this.r[i] = x; this.r[i + 1] = y; this.r[i + 2] = z; return this; }
  add(b: number, x: number, y = 0, z = 0): this { const i = b * 3; this.r[i] += x; this.r[i + 1] += y; this.r[i + 2] += z; return this; }
  /** blend this bone towards an absolute target by weight w */
  to(b: number, x: number, y: number, z: number, w: number): this {
    if (w <= 0) return this;
    const i = b * 3; this.r[i] += (x - this.r[i]) * w; this.r[i + 1] += (y - this.r[i + 1]) * w; this.r[i + 2] += (z - this.r[i + 2]) * w; return this;
  }
  move(x: number, y: number, z: number, w = 1): this { this.off[0] += x * w; this.off[1] += y * w; this.off[2] += z * w; return this; }
  copy(o: Pose): this { this.r.set(o.r); this.off.set(o.off); this.yaw = o.yaw; this.squash = o.squash; return this; }
  lerp(o: Pose, w: number): this {
    if (w <= 0) return this;
    if (w >= 1) return this.copy(o);
    for (let i = 0; i < this.r.length; i++) this.r[i] += (o.r[i] - this.r[i]) * w;
    for (let i = 0; i < 3; i++) this.off[i] += (o.off[i] - this.off[i]) * w;
    this.yaw += (o.yaw - this.yaw) * w; this.squash += (o.squash - this.squash) * w;
    return this;
  }
  apply(rig: Rig): void {
    const { bones, rest } = rig;
    for (let i = 0; i < BONE_COUNT; i++) bones[i].rotation.set(this.r[i * 3], this.r[i * 3 + 1], this.r[i * 3 + 2]);
    bones[B.hips].position.set(rest[B.hips].x + this.off[0], rest[B.hips].y + this.off[1], rest[B.hips].z + this.off[2]);
    bones[B.root].rotation.y += this.yaw;
    bones[B.root].scale.set(1 + (1 - this.squash) * 0.5, this.squash, 1 + (1 - this.squash) * 0.5);
  }
}

/** Piecewise smooth keyframe curve: K(u, t0, v0, t1, v1, ...). Clamps outside the first / last key. */
export function K(u: number, ...kv: number[]): number {
  if (u <= kv[0]) return kv[1];
  for (let i = 2; i < kv.length; i += 2) {
    if (u <= kv[i]) {
      const t = (u - kv[i - 2]) / (kv[i] - kv[i - 2] || 1e-6), s = t * t * (3 - 2 * t);
      return kv[i - 1] + (kv[i + 1] - kv[i - 1]) * s;
    }
  }
  return kv[kv.length - 1];
}
/** like K but with an ease-in (accelerating) segment shape — for strikes */
export function Kq(u: number, ...kv: number[]): number {
  if (u <= kv[0]) return kv[1];
  for (let i = 2; i < kv.length; i += 2) {
    if (u <= kv[i]) { const t = (u - kv[i - 2]) / (kv[i] - kv[i - 2] || 1e-6); return kv[i - 1] + (kv[i + 1] - kv[i - 1]) * t * t; }
  }
  return kv[kv.length - 1];
}
