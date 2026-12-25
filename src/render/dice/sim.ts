// Offline dice throw simulation (cannon-es, fixed timestep). Everything happens in tray-local space:
// origin = centre of the felt floor, +Y up, the tray's inner outline is an elongated octagon.
// The whole throw is recorded (position + quaternion per step, plus impact events) so it can be
// played back later; the landed face is read from the final pose. No three.js / DOM in here.

import { Body, ContactMaterial, ConvexPolyhedron, GSSolver, Material, NaiveBroadphase, Plane, Vec3, World } from 'cannon-es';
import { type DieShape, type DieType, type Q4, getDieShape, qFromTo, qMul, topFeature } from './polyhedra';

export const SIM_DT = 1 / 120;
/** tunables (exported so the feel can be tuned from tests / dev tools) */
export const SIM_TUNING = {
  gravity: 34,
  feltFriction: 0.26, feltRestitution: 0.54,
  // cannon bounds friction by μ·m·g regardless of the normal force, so wall friction would let dice
  // "stick" leaning against a wall: keep walls and die-die contacts (nearly) frictionless
  wallFriction: 0, wallRestitution: 0.8,
  dieFriction: 0.03, dieRestitution: 0.5,
  linearDamping: 0.01, angularDamping: 0.015,
  speedMin: 5.2, speedRange: 5.3,
  rollMin: 20, rollRange: 16, rollJitter: 6, spinJitter: 12,
  startHeight: 0.86, tossUp: -1.3, tossUpRange: -1.5,
  /** how far above the rim a die's centre may be while touching the (invisible part of the) wall */
  rimMargin: 0.12,
};
const MAX_TIME = 3.0;
const MAX_STEPS = Math.ceil(MAX_TIME / SIM_DT);
const SETTLE_FRAMES = 10;
const TAIL_FRAMES = 10;
const STUCK_FRAMES = 20;
const WINDOW_FRAMES = 24;

export interface SimTray {
  halfW: number;
  halfD: number;
  /** corner chamfer length measured along each side (0 = plain rectangle) */
  cut: number;
  /** invisible ceiling height above the felt */
  ceiling: number;
  /** height of the visible wall above the felt; a die that touches the invisible wall above it is rejected */
  wallHeight: number;
}

export interface SimThrow {
  /** tray-local throw direction (need not be normalised) */
  dirX: number;
  dirZ: number;
  /** 0..1 */
  power: number;
  seed: number;
  /** tray-local point above which the dice are "held" before the throw */
  originX: number;
  originZ: number;
}

export const IMPACT_SURFACE = 0;
export const IMPACT_DIE = 1;
export const IMPACT_WALL = 2;

export interface SimResult {
  ok: boolean;
  /** number of throws simulated until an acceptable one was found */
  attempts: number;
  /** comma-separated reasons of the rejected attempts (diagnostics) */
  rejects: string;
  count: number;
  /** recorded frames (frame f is the state at time f * SIM_DT) */
  frames: number;
  duration: number;
  /** frames * count * 3 */
  pos: Float32Array;
  /** frames * count * 4 (x, y, z, w) */
  quat: Float32Array;
  /** per die: index of the value feature that ended on top */
  landed: number[];
  impactCount: number;
  impactTime: Float32Array;
  impactKind: Uint8Array;
  impactStrength: Float32Array;
  /** impactCount * 3 */
  impactPos: Float32Array;
}

// ───────────────────────────── deterministic rng ─────────────────────────────

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ───────────────────────────── world (cached) ─────────────────────────────

interface SimWorld {
  key: string;
  world: World;
  dieMat: Material;
  statics: Body[];
  pool: Map<DieType, Body[]>;
  active: Body[];
}

let cached: SimWorld | null = null;

const KIND_OF_STATIC = new Map<number, number>();

function addPlane(sw: SimWorld, mat: Material, nx: number, ny: number, nz: number, px: number, py: number, pz: number, kind: number): void {
  const b = new Body({ mass: 0, material: mat, type: Body.STATIC });
  b.addShape(new Plane());
  b.quaternion.setFromVectors(new Vec3(0, 0, 1), new Vec3(nx, ny, nz));
  b.position.set(px, py, pz);
  sw.world.addBody(b);
  sw.statics.push(b);
  KIND_OF_STATIC.set(b.id, kind);
}

function getWorld(tray: SimTray): SimWorld {
  const T = SIM_TUNING;
  const key = `${tray.halfW}|${tray.halfD}|${tray.cut}|${tray.ceiling}|${JSON.stringify(T)}`;
  if (cached && cached.key === key) return cached;
  const world = new World({ gravity: new Vec3(0, -T.gravity, 0) });
  world.broadphase = new NaiveBroadphase();
  world.allowSleep = false;
  const solver = new GSSolver();
  solver.iterations = 10;
  solver.tolerance = 1e-5;
  world.solver = solver;
  world.defaultContactMaterial.contactEquationStiffness = 5e6;
  world.defaultContactMaterial.contactEquationRelaxation = 3;

  const dieMat = new Material('die');
  const feltMat = new Material('felt');
  const wallMat = new Material('wall');
  const mk = (a: Material, b: Material, friction: number, restitution: number) => {
    const cm = new ContactMaterial(a, b, { friction, restitution, contactEquationStiffness: 5e6, contactEquationRelaxation: 3, frictionEquationStiffness: 5e6, frictionEquationRelaxation: 3 });
    world.addContactMaterial(cm);
  };
  mk(dieMat, feltMat, T.feltFriction, T.feltRestitution);
  mk(dieMat, wallMat, T.wallFriction, T.wallRestitution);
  mk(dieMat, dieMat, T.dieFriction, T.dieRestitution);

  const sw: SimWorld = { key, world, dieMat, statics: [], pool: new Map(), active: [] };
  const { halfW: a, halfD: b, cut: c } = tray;
  addPlane(sw, feltMat, 0, 1, 0, 0, 0, 0, IMPACT_SURFACE);
  addPlane(sw, wallMat, 0, -1, 0, 0, tray.ceiling, 0, IMPACT_WALL);
  addPlane(sw, wallMat, -1, 0, 0, a, 0, 0, IMPACT_WALL);
  addPlane(sw, wallMat, 1, 0, 0, -a, 0, 0, IMPACT_WALL);
  addPlane(sw, wallMat, 0, 0, -1, 0, 0, b, IMPACT_WALL);
  addPlane(sw, wallMat, 0, 0, 1, 0, 0, -b, IMPACT_WALL);
  if (c > 1e-4) {
    const s = Math.SQRT1_2;
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        // chamfer through (sx*(a-c), sz*b) and (sx*a, sz*(b-c))
        addPlane(sw, wallMat, -sx * s, 0, -sz * s, sx * (a - c / 2), 0, sz * (b - c / 2), IMPACT_WALL);
      }
  }
  cached = sw;
  return sw;
}

function makeDieBody(sw: SimWorld, shape: DieShape): Body {
  const hull = new ConvexPolyhedron({
    vertices: shape.vertices.map((v) => new Vec3(v[0], v[1], v[2])),
    faces: shape.faces.map((f) => f.slice()),
  });
  const body = new Body({ mass: 1, material: sw.dieMat, linearDamping: SIM_TUNING.linearDamping, angularDamping: SIM_TUNING.angularDamping });
  body.addShape(hull);
  body.allowSleep = false;
  // exact, symmetry-invariant inertia (cannon would otherwise use the hull's bounding box)
  body.inertia.set(shape.inertia[0], shape.inertia[1], shape.inertia[2]);
  body.invInertia.set(1 / shape.inertia[0], 1 / shape.inertia[1], 1 / shape.inertia[2]);
  (body as unknown as { __shape: DieShape }).__shape = shape;
  return body;
}

function acquireBodies(sw: SimWorld, dice: readonly DieType[]): Body[] {
  for (const b of sw.active) sw.world.removeBody(b);
  sw.active.length = 0;
  const used = new Map<DieType, number>();
  for (const t of dice) {
    let list = sw.pool.get(t);
    if (!list) {
      list = [];
      sw.pool.set(t, list);
    }
    const k = used.get(t) ?? 0;
    used.set(t, k + 1);
    if (!list[k]) list[k] = makeDieBody(sw, getDieShape(t));
    sw.active.push(list[k]);
    sw.world.addBody(list[k]);
  }
  return sw.active;
}

// ───────────────────────────── one attempt ─────────────────────────────

/** flatter dice shed energy faster: they are tossed a little livelier so every die gets a satisfying roll */
const ENERGY: Record<DieType, number> = { d4: 1.3, d6: 1.22, d8: 1.25, d10: 1.1, d12: 0.95, d20: 1 };

const _prevV: number[] = [];
const _lastImpact: number[] = [];
const _snap: number[] = [];

/** resting flat on the felt: centre at inradius height and a value feature pointing straight up */
function isFlat(b: Body): boolean {
  const shape = (b as unknown as { __shape: DieShape }).__shape;
  if (Math.abs(b.position.y - shape.inradius) > 0.012) return false;
  const q = b.quaternion;
  // world up in die-local space
  const ux = 2 * (q.x * q.y + q.w * q.z), uy = 1 - 2 * (q.x * q.x + q.z * q.z), uz = 2 * (q.y * q.z - q.w * q.x);
  const dirs = shape.valueDirs;
  for (let i = 0; i < dirs.length; i++) if (dirs[i][0] * ux + dirs[i][1] * uy + dirs[i][2] * uz > 0.9985) return true;
  return false;
}

function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

function randomQuat(rnd: () => number): Q4 {
  // uniform random rotation (Shoemake)
  const u1 = rnd(), u2 = rnd() * Math.PI * 2, u3 = rnd() * Math.PI * 2;
  const a = Math.sqrt(1 - u1), b = Math.sqrt(u1);
  return [a * Math.sin(u2), a * Math.cos(u2), b * Math.sin(u3), b * Math.cos(u3)];
}

/** tray-local start slot offsets (side, back, up) for die i of n */
function slot(i: number, n: number): [number, number, number] {
  if (n === 1) return [0, 0, 0];
  const row = Math.floor(i / 2);
  const inRow = Math.min(2, n - row * 2);
  const side = inRow === 1 ? 0 : (i % 2 === 0 ? -0.33 : 0.33);
  return [side, row * 0.6, row * 0.28];
}

interface Attempt {
  ok: boolean;
  frames: number;
  landed: number[];
  /** why the attempt was rejected ('' when ok) */
  why: string;
}

function insideTray(tray: SimTray, x: number, z: number, margin: number): boolean {
  const a = tray.halfW - margin, b = tray.halfD - margin;
  if (Math.abs(x) > a || Math.abs(z) > b) return false;
  return Math.abs(x) + Math.abs(z) <= tray.halfW + tray.halfD - tray.cut - margin * Math.SQRT2;
}

/** distance from a tray-local point to the nearest wall plane */
function wallDistance(tray: SimTray, x: number, z: number): number {
  const ax = Math.abs(x), az = Math.abs(z);
  return Math.min(tray.halfW - ax, tray.halfD - az, (tray.halfW + tray.halfD - tray.cut - ax - az) * Math.SQRT1_2);
}

/** pull a point inside the octagon (with margin) by moving it towards the centre */
function pullInside(tray: SimTray, x: number, z: number, margin: number): [number, number] {
  let k = 1;
  for (let i = 0; i < 24 && !insideTray(tray, x * k, z * k, margin); i++) k *= 0.92;
  return [x * k, z * k];
}

function runAttempt(
  sw: SimWorld, bodies: Body[], tray: SimTray, thr: SimThrow, seed: number,
  pos: Float32Array, quat: Float32Array,
  imp: { n: number; t: Float32Array; kind: Uint8Array; str: Float32Array; pos: Float32Array },
  allowNudge: boolean,
): Attempt {
  const rnd = mulberry32(seed);
  let nudges = 0;
  // Over the time budget a cocked die is no longer a reason to start over: the tray gets a light "tap"
  // (a small physical impulse on the dice that are not lying flat) and the same simulation carries on.
  const nudge = (): boolean => {
    if (!allowNudge || nudges >= 4) return false;
    nudges++;
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      if (isFlat(b)) continue;
      // push away from the closest neighbour if it leans on one, otherwise back towards the middle
      let ax = -b.position.x, az = -b.position.z, near = 0.62;
      for (let j = 0; j < bodies.length; j++) {
        if (j === i) continue;
        const ox = b.position.x - bodies[j].position.x, oz = b.position.z - bodies[j].position.z;
        const d = Math.hypot(ox, oz);
        if (d < near) {
          near = d;
          ax = ox;
          az = oz;
        }
      }
      const l = Math.hypot(ax, az) || 1;
      b.velocity.set((ax / l) * 1.2 + (rnd() - 0.5) * 0.8, 1.7 + rnd() * 0.6, (az / l) * 1.2 + (rnd() - 0.5) * 0.8);
      b.angularVelocity.set((rnd() - 0.5) * 9, (rnd() - 0.5) * 5, (rnd() - 0.5) * 9);
    }
    return true;
  };
  const n = bodies.length;
  let dl = Math.hypot(thr.dirX, thr.dirZ);
  let dx = thr.dirX, dz = thr.dirZ;
  if (dl < 1e-5) {
    dx = 0;
    dz = -1;
    dl = 1;
  }
  dx /= dl;
  dz /= dl;
  const power = clamp(thr.power, 0, 1);
  // side vector (perpendicular in XZ)
  const sx = -dz, sz = dx;
  const pull = 0.45 + 0.55 * power;
  const rows = Math.ceil(n / 2);
  let [cx, cz] = pullInside(tray, thr.originX - dx * pull, thr.originZ - dz * pull, 0.62);
  // keep the back rows inside as well
  if (rows > 1) {
    const back = (rows - 1) * 0.6;
    const [bx, bz] = pullInside(tray, cx - dx * back, cz - dz * back, 0.62);
    cx = bx + dx * back;
    cz = bz + dz * back;
  }
  const T = SIM_TUNING;
  const speed = T.speedMin + T.speedRange * power;

  for (let i = 0; i < n; i++) {
    const b = bodies[i];
    const [so, bo, uo] = slot(i, n);
    const jx = (rnd() - 0.5) * 0.08, jz = (rnd() - 0.5) * 0.08;
    b.position.set(cx + sx * so - dx * bo + jx, T.startHeight + uo + rnd() * 0.12, cz + sz * so - dz * bo + jz);
    const q = randomQuat(rnd);
    b.quaternion.set(q[0], q[1], q[2], q[3]);
    const shape = (b as unknown as { __shape: DieShape }).__shape;
    const e = ENERGY[shape.type];
    // fan the dice out a little so they do not finish in a huddle
    const yaw = (rnd() - 0.5) * 0.4 + (n > 1 ? so * 0.7 + (rnd() - 0.5) * 0.3 : 0);
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    const vx = dx * cy - dz * sy, vz = dx * sy + dz * cy;
    const sp = speed * (0.86 + rnd() * 0.28);
    b.velocity.set(vx * sp, T.tossUp + rnd() * T.tossUpRange, vz * sp);
    // forward tumble (axis = up × dir) plus a random spin
    const roll = (T.rollMin + T.rollRange * power + rnd() * T.rollJitter) * e;
    b.angularVelocity.set(
      vz * roll + (rnd() - 0.5) * T.spinJitter,
      (rnd() - 0.5) * T.spinJitter * 1.2,
      -vx * roll + (rnd() - 0.5) * T.spinJitter,
    );
    b.force.set(0, 0, 0);
    b.torque.set(0, 0, 0);
    b.previousPosition.copy(b.position);
    b.interpolatedPosition.copy(b.position);
    b.previousQuaternion.copy(b.quaternion);
    b.interpolatedQuaternion.copy(b.quaternion);
    b.initPosition.copy(b.position);
    b.initQuaternion.copy(b.quaternion);
    b.aabbNeedsUpdate = true;
    b.updateInertiaWorld(true);
    _lastImpact[i] = -1;
  }
  // forget contacts of the previous throw
  sw.world.collisionMatrix.reset();
  sw.world.collisionMatrixPrevious.reset();
  imp.n = 0;

  const world = sw.world;
  const g = T.gravity;
  let calm = 0, stuck = 0, creep = 0;
  let frame = 0;
  const record = () => {
    for (let i = 0; i < n; i++) {
      const b = bodies[i];
      const p = (frame * n + i) * 3, q = (frame * n + i) * 4;
      pos[p] = b.position.x;
      pos[p + 1] = b.position.y;
      pos[p + 2] = b.position.z;
      quat[q] = b.quaternion.x;
      quat[q + 1] = b.quaternion.y;
      quat[q + 2] = b.quaternion.z;
      quat[q + 3] = b.quaternion.w;
    }
    frame++;
  };
  record();

  const impactThreshold = 1.5;
  const overTop = tray.wallHeight + SIM_TUNING.rimMargin;
  const maxImp = imp.t.length;
  for (let step = 1; step <= MAX_STEPS; step++) {
    for (let i = 0; i < n; i++) {
      const v = bodies[i].velocity;
      _prevV[i * 3] = v.x;
      _prevV[i * 3 + 1] = v.y;
      _prevV[i * 3 + 2] = v.z;
    }
    world.step(SIM_DT);
    const time = step * SIM_DT;
    let allStill = true, allFlat = true;
    for (let i = 0; i < n; i++) {
      const b = bodies[i];
      const v = b.velocity, w = b.angularVelocity;
      // velocity change not explained by gravity = contact impulse this step
      const ix = v.x - _prevV[i * 3], iy = v.y - _prevV[i * 3 + 1] + g * SIM_DT, iz = v.z - _prevV[i * 3 + 2];
      const mag = Math.hypot(ix, iy, iz);
      if (mag > impactThreshold && time - _lastImpact[i] > 0.035 && imp.n < maxImp) {
        // classify by the contact whose normal best explains the impulse
        let kind = IMPACT_SURFACE, best = -1, px = b.position.x, py = b.position.y, pz = b.position.z, other = -1;
        const contacts = world.contacts;
        for (let c = 0; c < contacts.length; c++) {
          const ce = contacts[c];
          let o: Body, rx: number, ry: number, rz: number;
          if (ce.bi === b) {
            o = ce.bj;
            rx = ce.ri.x;
            ry = ce.ri.y;
            rz = ce.ri.z;
          } else if (ce.bj === b) {
            o = ce.bi;
            rx = ce.rj.x;
            ry = ce.rj.y;
            rz = ce.rj.z;
          } else continue;
          const al = Math.abs(ce.ni.x * ix + ce.ni.y * iy + ce.ni.z * iz);
          if (al > best) {
            best = al;
            const k = KIND_OF_STATIC.get(o.id);
            kind = k === undefined ? IMPACT_DIE : k;
            other = k === undefined ? bodies.indexOf(o) : -1;
            px = b.position.x + rx;
            py = b.position.y + ry;
            pz = b.position.z + rz;
          }
        }
        // a die-die knock is reported once (by the lower index, unless the partner stays silent)
        const skip = kind === IMPACT_DIE && other >= 0 && other < i && Math.abs(_lastImpact[other] - time) < 1e-6;
        if (!skip) {
          const k = imp.n++;
          imp.t[k] = time;
          imp.kind[k] = kind;
          const s = clamp((mag - impactThreshold) / 8.5, 0, 1);
          imp.str[k] = Math.pow(s, 0.75);
          imp.pos[k * 3] = px;
          imp.pos[k * 3 + 1] = py;
          imp.pos[k * 3 + 2] = pz;
        }
        _lastImpact[i] = time;
      }
      if (v.x * v.x + v.y * v.y + v.z * v.z > 0.0036 || w.x * w.x + w.y * w.y + w.z * w.z > 0.09) allStill = false;
      else if (!isFlat(b)) allFlat = false;
      if (b.position.y < -0.5 || Math.abs(b.position.x) > tray.halfW + 0.5 || Math.abs(b.position.z) > tray.halfD + 0.5) {
        return { ok: false, frames: frame, landed: [], why: 'escaped' };
      }
      // would have flown over the rim: it only stayed in because of the invisible containment wall
      if (b.position.y > overTop && wallDistance(tray, b.position.x, b.position.z) < b.boundingRadius + 0.015) {
        return { ok: false, frames: frame, landed: [], why: 'escaped' };
      }
    }
    record();
    // slow is not enough (a die can come to rest leaning on a wall or on another die): it must lie flat
    calm = allStill && allFlat ? calm + 1 : 0;
    stuck = allStill && !allFlat ? stuck + 1 : 0;
    if (calm >= SETTLE_FRAMES) break;
    if (stuck >= STUCK_FRAMES) {
      if (!nudge()) return { ok: false, frames: frame, landed: [], why: 'cocked' };
      stuck = 0;
    }
    // solver jitter can keep a wedged die formally "moving": also compare poses over a longer window
    if (step % WINDOW_FRAMES === 0) {
      let stable = true, creeping = true, flat = true;
      for (let i = 0; i < n; i++) {
        const b = bodies[i];
        const o = i * 7;
        const dp = Math.abs(b.position.x - _snap[o]) + Math.abs(b.position.y - _snap[o + 1]) + Math.abs(b.position.z - _snap[o + 2]);
        const dq = Math.abs(b.quaternion.x * _snap[o + 3] + b.quaternion.y * _snap[o + 4] + b.quaternion.z * _snap[o + 5] + b.quaternion.w * _snap[o + 6]);
        if (dp > 0.006 || dq < 0.99998) stable = false;
        if (dp > 0.03 || dq < 0.9996) creeping = false;
        if (!isFlat(b)) flat = false;
        _snap[o] = b.position.x;
        _snap[o + 1] = b.position.y;
        _snap[o + 2] = b.position.z;
        _snap[o + 3] = b.quaternion.x;
        _snap[o + 4] = b.quaternion.y;
        _snap[o + 5] = b.quaternion.z;
        _snap[o + 6] = b.quaternion.w;
      }
      // "creeping": barely moving for two windows in a row without lying flat (a die slowly sliding off another)
      creep = creeping && !flat && step > WINDOW_FRAMES ? creep + 1 : 0;
      if (step > WINDOW_FRAMES && (stable || creep >= 2)) {
        if (flat) {
          calm = SETTLE_FRAMES;
          break;
        }
        if (!nudge()) return { ok: false, frames: frame, landed: [], why: 'cocked' };
        stuck = 0;
        creep = 0;
      }
    }
  }
  if (calm < SETTLE_FRAMES) return { ok: false, frames: frame, landed: [], why: 'timeout' };

  // read the result; reject cocked / stacked dice
  const landed: number[] = [];
  const last = frame - 1;
  for (let i = 0; i < n; i++) {
    const shape = (bodies[i] as unknown as { __shape: DieShape }).__shape;
    const q = (last * n + i) * 4, p = (last * n + i) * 3;
    const [feat, cos] = topFeature(shape, quat[q], quat[q + 1], quat[q + 2], quat[q + 3]);
    if (cos < 0.996) return { ok: false, frames: frame, landed: [], why: 'cocked' };
    if (Math.abs(pos[p + 1] - shape.inradius) > 0.02) return { ok: false, frames: frame, landed: [], why: 'stacked' };
    landed.push(feat);
  }

  // a few extra frames easing each die onto its mathematically exact rest pose (sub-degree correction)
  for (let k = 1; k <= TAIL_FRAMES; k++) {
    const e = k / TAIL_FRAMES;
    const s = e * e * (3 - 2 * e);
    for (let i = 0; i < n; i++) {
      const shape = (bodies[i] as unknown as { __shape: DieShape }).__shape;
      const q = (last * n + i) * 4, p = (last * n + i) * 3;
      const q0: Q4 = [quat[q], quat[q + 1], quat[q + 2], quat[q + 3]];
      // world direction of the landed feature → +Y
      const d = shape.valueDirs[landed[i]];
      const x = q0[0], y = q0[1], z = q0[2], w = q0[3];
      const tx = 2 * (y * d[2] - z * d[1]), ty = 2 * (z * d[0] - x * d[2]), tz = 2 * (x * d[1] - y * d[0]);
      const wd: [number, number, number] = [d[0] + w * tx + (y * tz - z * ty), d[1] + w * ty + (z * tx - x * tz), d[2] + w * tz + (x * ty - y * tx)];
      const fix = qFromTo(wd, [0, 1, 0]);
      // scale the tiny correction by s (nlerp against identity)
      const fx = fix[0] * s, fy = fix[1] * s, fz = fix[2] * s, fw = 1 + (fix[3] - 1) * s;
      const fl = Math.hypot(fx, fy, fz, fw);
      const r = qMul([fx / fl, fy / fl, fz / fl, fw / fl], q0);
      const fq = (frame * n + i) * 4, fp = (frame * n + i) * 3;
      quat[fq] = r[0];
      quat[fq + 1] = r[1];
      quat[fq + 2] = r[2];
      quat[fq + 3] = r[3];
      pos[fp] = pos[p];
      pos[fp + 1] = pos[p + 1] + (shape.inradius - pos[p + 1]) * s;
      pos[fp + 2] = pos[p + 2];
    }
    frame++;
  }
  return { ok: true, frames: frame, landed, why: '' };
}

// ───────────────────────────── public entry ─────────────────────────────

const MAX_IMPACTS = 256;

/**
 * Simulate a throw until every die settles flat on the felt. Deterministic for a given input.
 * Tries up to `maxAttempts` different initial conditions (derived from the seed); after `budgetMs` of work
 * a cocked die no longer triggers a new throw but gets tapped flat inside the running simulation.
 */
export function simulateThrow(dice: readonly DieType[], tray: SimTray, thr: SimThrow, maxAttempts = 10, budgetMs = 12): SimResult {
  const sw = getWorld(tray);
  const bodies = acquireBodies(sw, dice);
  const n = bodies.length;
  const cap = MAX_STEPS + 2 + TAIL_FRAMES;
  const pos = new Float32Array(cap * n * 3);
  const quat = new Float32Array(cap * n * 4);
  const imp = {
    n: 0,
    t: new Float32Array(MAX_IMPACTS),
    kind: new Uint8Array(MAX_IMPACTS),
    str: new Float32Array(MAX_IMPACTS),
    pos: new Float32Array(MAX_IMPACTS * 3),
  };
  let att: Attempt = { ok: false, frames: 0, landed: [], why: 'none' };
  let rejects = '';
  let attempts = 0;
  const now = typeof performance !== 'undefined' ? () => performance.now() : () => 0;
  const t0 = now();
  for (; attempts < maxAttempts; ) {
    const seed = (thr.seed + Math.imul(attempts, 0x9e3779b1)) >>> 0;
    attempts++;
    // normally a cocked die means "throw again"; once the budget is spent (or on the last try) settle it in place
    const overBudget = now() - t0 > budgetMs || attempts === maxAttempts;
    att = runAttempt(sw, bodies, tray, thr, seed, pos, quat, imp, overBudget);
    if (att.ok) break;
    rejects += (rejects ? ',' : '') + att.why;
  }
  return {
    ok: att.ok,
    attempts,
    rejects,
    count: n,
    frames: att.frames,
    duration: (att.frames - 1) * SIM_DT,
    pos,
    quat,
    landed: att.landed,
    impactCount: imp.n,
    impactTime: imp.t,
    impactKind: imp.kind,
    impactStrength: imp.str,
    impactPos: imp.pos,
  };
}

/** Right-multiply every recorded quaternion of die `index` by g (the visual "was held differently"). */
export function bakeSymmetry(result: SimResult, index: number, g: Q4): void {
  const { quat, frames, count } = result;
  const [gx, gy, gz, gw] = g;
  for (let f = 0; f < frames; f++) {
    const o = (f * count + index) * 4;
    const ax = quat[o], ay = quat[o + 1], az = quat[o + 2], aw = quat[o + 3];
    quat[o] = aw * gx + ax * gw + ay * gz - az * gy;
    quat[o + 1] = aw * gy - ax * gz + ay * gw + az * gx;
    quat[o + 2] = aw * gz + ax * gy - ay * gx + az * gw;
    quat[o + 3] = aw * gw - ax * gx - ay * gy - az * gz;
  }
}
