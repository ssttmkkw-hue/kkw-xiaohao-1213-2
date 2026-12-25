// Pure polyhedron maths for the dice: hull vertices, faces, numeral layout, value features
// and the rotational symmetry group of every die. No three.js / DOM here so it can be unit-tested in node.

export type DieType = 'd4' | 'd6' | 'd8' | 'd10' | 'd12' | 'd20';

export type V3 = [number, number, number];
/** quaternion as [x, y, z, w] */
export type Q4 = [number, number, number, number];

export interface FaceLabel {
  /** numeral shown (0..20). d10 shows 0 for the "ten" face. */
  value: number;
  /** anchor point on the (sharp) face plane, die-local */
  pos: V3;
  /** unit vector in the face plane pointing to the top of the numeral */
  up: V3;
  /** cap height of the numeral in die-local units */
  size: number;
}

export interface DieShape {
  type: DieType;
  /** sharp convex hull (also the collision hull) */
  vertices: V3[];
  /** vertex loops, counter-clockwise seen from outside */
  faces: number[][];
  faceNormals: V3[];
  /** face polygon centroid (on the face plane) */
  faceCenters: V3[];
  /** unit "up" of the face frame used for UVs / numerals */
  faceUps: V3[];
  /** numerals engraved on every face (one, or three for the d4) */
  faceLabels: FaceLabel[][];
  /** centre → face plane distance (identical for all faces: every die here is isohedral) */
  inradius: number;
  circumradius: number;
  /**
   * Result features. `values[i]` is the rolled value when `valueDirs[i]` points straight up.
   * For every die but the d4 these are the face normals; for the d4 they are the vertex directions.
   */
  valueDirs: V3[];
  values: number[];
  /** all proper rotations mapping the hull onto itself */
  symmetries: Q4[];
  /** principal inertia factors (multiply by mass) — invariant under `symmetries` */
  inertia: V3;
}

// ───────────────────────────── small vector helpers ─────────────────────────────

export const v3 = {
  add: (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  scale: (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s],
  dot: (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: (a: V3): number => Math.hypot(a[0], a[1], a[2]),
  norm: (a: V3): V3 => {
    const l = Math.hypot(a[0], a[1], a[2]) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
  },
  lerp: (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
};

export function qMul(a: Q4, b: Q4): Q4 {
  const [ax, ay, az, aw] = a;
  const [bx, by, bz, bw] = b;
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
}

export function qRotate(q: Q4, v: V3): V3 {
  const [x, y, z, w] = q;
  const [vx, vy, vz] = v;
  // t = 2 * cross(q.xyz, v)
  const tx = 2 * (y * vz - z * vy);
  const ty = 2 * (z * vx - x * vz);
  const tz = 2 * (x * vy - y * vx);
  return [vx + w * tx + (y * tz - z * ty), vy + w * ty + (z * tx - x * tz), vz + w * tz + (x * ty - y * tx)];
}

export function qFromBasis(x: V3, y: V3, z: V3): Q4 {
  // columns x,y,z of a rotation matrix → quaternion
  const m00 = x[0], m10 = x[1], m20 = x[2];
  const m01 = y[0], m11 = y[1], m21 = y[2];
  const m02 = z[0], m12 = z[1], m22 = z[2];
  const tr = m00 + m11 + m22;
  let q: Q4;
  if (tr > 0) {
    const s = 0.5 / Math.sqrt(tr + 1);
    q = [(m21 - m12) * s, (m02 - m20) * s, (m10 - m01) * s, 0.25 / s];
  } else if (m00 > m11 && m00 > m22) {
    const s = 2 * Math.sqrt(1 + m00 - m11 - m22);
    q = [0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s];
  } else if (m11 > m22) {
    const s = 2 * Math.sqrt(1 + m11 - m00 - m22);
    q = [(m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s];
  } else {
    const s = 2 * Math.sqrt(1 + m22 - m00 - m11);
    q = [(m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s];
  }
  const l = Math.hypot(q[0], q[1], q[2], q[3]);
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}

/** shortest-arc rotation taking unit vector a to unit vector b */
export function qFromTo(a: V3, b: V3): Q4 {
  const d = v3.dot(a, b);
  if (d < -0.999999) {
    let axis = v3.cross([1, 0, 0], a);
    if (v3.len(axis) < 1e-4) axis = v3.cross([0, 1, 0], a);
    axis = v3.norm(axis);
    return [axis[0], axis[1], axis[2], 0];
  }
  const c = v3.cross(a, b);
  const q: Q4 = [c[0], c[1], c[2], 1 + d];
  const l = Math.hypot(q[0], q[1], q[2], q[3]);
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}

export function qAxisAngle(axis: V3, angle: number): Q4 {
  const s = Math.sin(angle / 2);
  return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(angle / 2)];
}

// ───────────────────────────── hull → faces ─────────────────────────────

function buildFaces(verts: V3[]): number[][] {
  const faces: number[][] = [];
  const seen = new Set<string>();
  const n = verts.length;
  const scale = Math.max(...verts.map((v) => v3.len(v)));
  const eps = scale * 1e-5;
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++)
      for (let k = j + 1; k < n; k++) {
        let nrm = v3.cross(v3.sub(verts[j], verts[i]), v3.sub(verts[k], verts[i]));
        if (v3.len(nrm) < scale * scale * 1e-6) continue;
        nrm = v3.norm(nrm);
        let d = v3.dot(nrm, verts[i]);
        if (d < 0) {
          nrm = v3.scale(nrm, -1);
          d = -d;
        }
        const on: number[] = [];
        let outside = false;
        for (let m = 0; m < n; m++) {
          const s = v3.dot(nrm, verts[m]) - d;
          if (s > eps) {
            outside = true;
            break;
          }
          if (s > -eps) on.push(m);
        }
        if (outside) continue;
        const key = on.slice().sort((a, b) => a - b).join(',');
        if (seen.has(key)) continue;
        seen.add(key);
        // order counter-clockwise around the outward normal
        let c: V3 = [0, 0, 0];
        for (const m of on) c = v3.add(c, verts[m]);
        c = v3.scale(c, 1 / on.length);
        const e1 = v3.norm(v3.sub(verts[on[0]], c));
        const e2 = v3.cross(nrm, e1);
        const ang = new Map<number, number>();
        for (const m of on) {
          const p = v3.sub(verts[m], c);
          ang.set(m, Math.atan2(v3.dot(p, e2), v3.dot(p, e1)));
        }
        on.sort((a, b) => ang.get(a)! - ang.get(b)!);
        faces.push(on);
      }
  return faces;
}

function faceNormal(verts: V3[], face: number[]): V3 {
  const a = verts[face[0]], b = verts[face[1]], c = verts[face[2]];
  return v3.norm(v3.cross(v3.sub(b, a), v3.sub(c, a)));
}

function faceCentroid(verts: V3[], face: number[]): V3 {
  let c: V3 = [0, 0, 0];
  for (const m of face) c = v3.add(c, verts[m]);
  return v3.scale(c, 1 / face.length);
}

/** area centroid of a planar polygon */
function polygonAreaCentroid(verts: V3[], face: number[]): V3 {
  const o = verts[face[0]];
  let area = 0;
  let c: V3 = [0, 0, 0];
  for (let i = 1; i + 1 < face.length; i++) {
    const a = verts[face[i]], b = verts[face[i + 1]];
    const w = v3.len(v3.cross(v3.sub(a, o), v3.sub(b, o))) / 2;
    area += w;
    c = v3.add(c, v3.scale(v3.add(v3.add(o, a), b), w / 3));
  }
  return v3.scale(c, 1 / area);
}

/** smallest distance from p (on the face plane) to the edges of the face */
function distToEdges(verts: V3[], face: number[], p: V3): number {
  let best = Infinity;
  for (let i = 0; i < face.length; i++) {
    const a = verts[face[i]], b = verts[face[(i + 1) % face.length]];
    const ab = v3.sub(b, a);
    const t = Math.max(0, Math.min(1, v3.dot(v3.sub(p, a), ab) / v3.dot(ab, ab)));
    best = Math.min(best, v3.len(v3.sub(p, v3.add(a, v3.scale(ab, t)))));
  }
  return best;
}

function projectToPlane(v: V3, n: V3): V3 {
  return v3.sub(v, v3.scale(n, v3.dot(v, n)));
}

// ───────────────────────────── symmetry group ─────────────────────────────

function computeSymmetries(verts: V3[], faces: number[][], normals: V3[], centers: V3[]): Q4[] {
  const R = Math.max(...verts.map((v) => v3.len(v)));
  const tol = R * 1e-3;
  const mapsHull = (q: Q4): boolean => {
    for (const v of verts) {
      const r = qRotate(q, v);
      let ok = false;
      for (const w of verts) {
        if (Math.abs(r[0] - w[0]) < tol && Math.abs(r[1] - w[1]) < tol && Math.abs(r[2] - w[2]) < tol) {
          ok = true;
          break;
        }
      }
      if (!ok) return false;
    }
    return true;
  };
  const n0 = normals[0];
  const a0 = v3.norm(projectToPlane(v3.sub(verts[faces[0][0]], centers[0]), n0));
  const b0 = v3.cross(n0, a0);
  // inverse of basis 0 (transpose) as rows
  const out: Q4[] = [];
  for (let f = 0; f < faces.length; f++) {
    const nf = normals[f];
    for (const vi of faces[f]) {
      const af = v3.norm(projectToPlane(v3.sub(verts[vi], centers[f]), nf));
      const bf = v3.cross(nf, af);
      // R = Bf * B0^T ; columns of R: R*ex etc.
      const col = (k: 0 | 1 | 2): V3 => [
        af[0] * a0[k] + bf[0] * b0[k] + nf[0] * n0[k],
        af[1] * a0[k] + bf[1] * b0[k] + nf[1] * n0[k],
        af[2] * a0[k] + bf[2] * b0[k] + nf[2] * n0[k],
      ];
      const q = qFromBasis(col(0), col(1), col(2));
      if (!mapsHull(q)) continue;
      let dup = false;
      for (const o of out) {
        const d = Math.abs(o[0] * q[0] + o[1] * q[1] + o[2] * q[2] + o[3] * q[3]);
        if (d > 1 - 1e-6) {
          dup = true;
          break;
        }
      }
      if (!dup) out.push(q);
    }
  }
  return out;
}

// ───────────────────────────── per-die definitions ─────────────────────────────

const PHI = (1 + Math.sqrt(5)) / 2;

function scaleTo(verts: V3[], circumradius: number): V3[] {
  const R = Math.max(...verts.map((v) => v3.len(v)));
  return verts.map((v) => v3.scale(v, circumradius / R));
}

/** Standard d20 numbering (opposites sum to 21), given as face adjacency. */
const D20_ADJ: Record<number, number[]> = {
  1: [7, 13, 19], 2: [12, 18, 20], 3: [16, 17, 19], 4: [11, 14, 18], 5: [13, 15, 18],
  6: [9, 14, 16], 7: [1, 15, 17], 8: [10, 16, 20], 9: [6, 11, 19], 10: [8, 12, 17],
  11: [4, 9, 13], 12: [2, 10, 15], 13: [1, 5, 11], 14: [4, 6, 20], 15: [5, 7, 12],
  16: [3, 6, 8], 17: [3, 7, 10], 18: [2, 4, 5], 19: [1, 3, 9], 20: [2, 8, 14],
};

function faceAdjacency(faces: number[][]): boolean[][] {
  const n = faces.length;
  const adj: boolean[][] = [];
  for (let i = 0; i < n; i++) {
    adj.push([]);
    for (let j = 0; j < n; j++) {
      let shared = 0;
      for (const v of faces[i]) if (faces[j].includes(v)) shared++;
      adj[i].push(i !== j && shared >= 2);
    }
  }
  return adj;
}

/** embed a numbering given by adjacency onto the faces; returns value per face or null */
function embedNumbering(faces: number[][], target: Record<number, number[]>): number[] | null {
  const n = faces.length;
  const adj = faceAdjacency(faces);
  // BFS order over the target graph
  const order: number[] = [1];
  for (let i = 0; i < order.length; i++) for (const w of target[order[i]]) if (!order.includes(w)) order.push(w);
  if (order.length !== n) return null;
  const faceOf = new Map<number, number>();
  const used = new Array<boolean>(n).fill(false);
  const place = (k: number): boolean => {
    if (k === order.length) return true;
    const v = order[k];
    for (let f = 0; f < n; f++) {
      if (used[f]) continue;
      let ok = true;
      for (const w of target[v]) {
        const fw = faceOf.get(w);
        if (fw !== undefined && !adj[f][fw]) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      used[f] = true;
      faceOf.set(v, f);
      if (place(k + 1)) return true;
      used[f] = false;
      faceOf.delete(v);
    }
    return false;
  };
  if (!place(0)) return null;
  const out = new Array<number>(n).fill(0);
  faceOf.forEach((f, v) => (out[f] = v));
  return out;
}

function oppositeFace(normals: V3[], f: number): number {
  let best = -1, bd = Infinity;
  for (let i = 0; i < normals.length; i++) {
    const d = v3.dot(normals[i], normals[f]);
    if (d < bd) {
      bd = d;
      best = i;
    }
  }
  return best;
}

/** upper faces sorted by azimuth get `upper[i]`; their opposites get total - upper[i] */
function numberByHemisphere(normals: V3[], upper: number[], total: number, axisTieBreak: V3 = [0.013, 1, 0.007]): number[] {
  const n = normals.length;
  const axis = v3.norm(axisTieBreak);
  const idx = normals.map((_, i) => i).filter((i) => v3.dot(normals[i], axis) > 0);
  // sort: highest along the axis first (rounded), then by azimuth
  idx.sort((a, b) => {
    const ha = Math.round(v3.dot(normals[a], axis) * 20), hb = Math.round(v3.dot(normals[b], axis) * 20);
    if (ha !== hb) return hb - ha;
    return Math.atan2(normals[a][2], normals[a][0]) - Math.atan2(normals[b][2], normals[b][0]);
  });
  const out = new Array<number>(n).fill(-1);
  idx.forEach((f, k) => {
    out[f] = upper[k];
    out[oppositeFace(normals, f)] = total - upper[k];
  });
  return out;
}

function pickUpVertex(verts: V3[], face: number[], normal: V3, center: V3, prefer: (v: V3) => number): V3 {
  let best = face[0], bs = -Infinity;
  for (const vi of face) {
    const s = prefer(verts[vi]);
    if (s > bs + 1e-6) {
      bs = s;
      best = vi;
    }
  }
  return v3.norm(projectToPlane(v3.sub(verts[best], center), normal));
}

function buildShape(type: DieType): DieShape {
  let vertices: V3[] = [];
  switch (type) {
    case 'd4':
      vertices = scaleTo([[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]], 0.265);
      break;
    case 'd6': {
      const h = 0.148;
      for (const x of [-h, h]) for (const y of [-h, h]) for (const z of [-h, h]) vertices.push([x, y, z]);
      break;
    }
    case 'd8':
      vertices = scaleTo([[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]], 0.232);
      break;
    case 'd10': {
      const r = 0.212, h = 0.245;
      const c = h * Math.tan(Math.PI / 10) ** 2; // planarity condition of the kite faces
      vertices.push([0, h, 0], [0, -h, 0]);
      for (let k = 0; k < 10; k++) {
        const a = (k * Math.PI) / 5;
        vertices.push([Math.cos(a) * r, k % 2 === 0 ? c : -c, Math.sin(a) * r]);
      }
      break;
    }
    case 'd12': {
      const raw: V3[] = [];
      for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) raw.push([x, y, z]);
      for (const a of [-1, 1]) for (const b of [-1, 1]) {
        raw.push([0, a / PHI, b * PHI], [a / PHI, b * PHI, 0], [a * PHI, 0, b / PHI]);
      }
      vertices = scaleTo(raw, 0.222);
      break;
    }
    case 'd20': {
      const raw: V3[] = [];
      for (const a of [-1, 1]) for (const b of [-1, 1]) {
        raw.push([0, a, b * PHI], [a, b * PHI, 0], [a * PHI, 0, b]);
      }
      vertices = scaleTo(raw, 0.232);
      break;
    }
  }

  const faces = buildFaces(vertices);
  const faceNormals = faces.map((f) => faceNormal(vertices, f));
  const faceCenters = faces.map((f) => faceCentroid(vertices, f));
  const inradius = v3.dot(faceNormals[0], faceCenters[0]);
  const circumradius = Math.max(...vertices.map((v) => v3.len(v)));

  let faceValues: number[] = [];
  const faceUps: V3[] = [];
  const faceLabels: FaceLabel[][] = [];
  let valueDirs: V3[] = faceNormals;
  let values: number[] = [];

  const hemiUp = (f: number) => (v: V3) => (faceNormals[f][1] >= -1e-6 ? v[1] : -v[1]);

  switch (type) {
    case 'd4': {
      // value i+1 lives at vertex i; a face shows the numbers of its three corners, each upright towards its corner
      valueDirs = vertices.map((v) => v3.norm(v));
      values = [1, 2, 3, 4];
      for (let f = 0; f < faces.length; f++) {
        const n = faceNormals[f], c = faceCenters[f];
        faceUps.push(v3.norm(projectToPlane(v3.sub(vertices[faces[f][0]], c), n)));
        const rho = distToEdges(vertices, faces[f], c);
        faceLabels.push(
          faces[f].map((vi) => {
            const up = v3.norm(v3.sub(vertices[vi], c));
            return { value: vi + 1, pos: v3.add(c, v3.scale(up, rho * 0.78)), up, size: rho * 0.56 };
          }),
        );
      }
      break;
    }
    case 'd6': {
      // 1-2-3 counter-clockwise around their shared corner, opposites sum to 7
      faceValues = faceNormals.map((n) => {
        if (n[1] > 0.5) return 1;
        if (n[1] < -0.5) return 6;
        if (n[2] > 0.5) return 2;
        if (n[2] < -0.5) return 5;
        return n[0] > 0.5 ? 3 : 4;
      });
      for (let f = 0; f < faces.length; f++) {
        const n = faceNormals[f];
        faceUps.push(Math.abs(n[1]) > 0.5 ? [0, 0, -1] : [0, 1, 0]);
      }
      break;
    }
    case 'd8': {
      const table: Record<string, number> = {
        '+++': 1, '-++': 6, '-+-': 4, '++-': 7,
        '---': 8, '+--': 3, '+-+': 5, '--+': 2,
      };
      const s = (x: number) => (x > 0 ? '+' : '-');
      faceValues = faceNormals.map((n) => table[s(n[0]) + s(n[1]) + s(n[2])]);
      for (let f = 0; f < faces.length; f++) faceUps.push(pickUpVertex(vertices, faces[f], faceNormals[f], faceCenters[f], hemiUp(f)));
      break;
    }
    case 'd10': {
      // odd numbers around one apex, even around the other; opposites sum to 9 ("0" reads as ten)
      faceValues = numberByHemisphere(faceNormals, [1, 7, 3, 9, 5], 9, [0, 1, 0]);
      for (let f = 0; f < faces.length; f++) faceUps.push(pickUpVertex(vertices, faces[f], faceNormals[f], faceCenters[f], hemiUp(f)));
      break;
    }
    case 'd12': {
      faceValues = numberByHemisphere(faceNormals, [1, 11, 3, 9, 8, 7], 13, v3.norm(faceNormals[0]));
      const axis = faceNormals[faceValues.indexOf(1)];
      for (let f = 0; f < faces.length; f++) {
        const sgn = v3.dot(faceNormals[f], axis) >= -1e-6 ? 1 : -1;
        // tie-break direction keeps the choice deterministic on the two polar faces
        const tb: V3 = [0.31, 0.17, 0.11];
        faceUps.push(pickUpVertex(vertices, faces[f], faceNormals[f], faceCenters[f], (v) => sgn * v3.dot(v, axis) + 1e-3 * v3.dot(v, tb)));
      }
      break;
    }
    case 'd20': {
      const emb = embedNumbering(faces, D20_ADJ);
      faceValues = emb ?? numberByHemisphere(faceNormals, [1, 13, 5, 19, 7, 15, 3, 17, 9, 11], 21);
      for (let f = 0; f < faces.length; f++) {
        const tb: V3 = [0.13, 0, 0.07];
        faceUps.push(pickUpVertex(vertices, faces[f], faceNormals[f], faceCenters[f], (v) => hemiUp(f)(v) + 1e-3 * v3.dot(v, tb)));
      }
      break;
    }
  }

  if (type !== 'd4') {
    values = faceValues;
    for (let f = 0; f < faces.length; f++) {
      const up = faceUps[f];
      let pos = faceCenters[f];
      let k = 1;
      if (type === 'd10') {
        // optical centre of the kite sits a little towards the blunt (equator) corner
        pos = v3.add(polygonAreaCentroid(vertices, faces[f]), v3.scale(up, -0.012));
        k = 0.98;
      } else if (type === 'd8') {
        pos = v3.add(pos, v3.scale(up, -0.014));
        k = 0.95;
      } else if (type === 'd20') {
        pos = v3.add(pos, v3.scale(up, -0.008));
        k = 0.95;
      } else if (type === 'd12') {
        k = 0.92;
      } else if (type === 'd6') {
        k = 1.02;
      }
      const rho = distToEdges(vertices, faces[f], pos);
      faceLabels.push([{ value: faceValues[f], pos, up, size: rho * k }]);
    }
  }

  const symmetries = computeSymmetries(vertices, faces, faceNormals, faceCenters);

  // inertia: solid-ish body, kept exactly invariant under the symmetry group
  const rEff = (inradius + circumradius) / 2;
  let inertia: V3 = [0.4 * rEff * rEff, 0.4 * rEff * rEff, 0.4 * rEff * rEff];
  if (type === 'd10') inertia = [0.4 * rEff * rEff, 0.34 * rEff * rEff, 0.4 * rEff * rEff];

  return { type, vertices, faces, faceNormals, faceCenters, faceUps, faceLabels, inradius, circumradius, valueDirs, values, symmetries, inertia };
}

const SHAPES = new Map<DieType, DieShape>();

export function getDieShape(type: DieType): DieShape {
  let s = SHAPES.get(type);
  if (!s) {
    s = buildShape(type);
    SHAPES.set(type, s);
  }
  return s;
}

export const DIE_SIDES: Record<DieType, number> = { d4: 4, d6: 6, d8: 8, d10: 10, d12: 12, d20: 20 };

/** index into shape.values / shape.valueDirs for a requested roll value (d10: 10 and 0 are the same face) */
export function featureForValue(shape: DieShape, value: number): number {
  let v = Math.round(value);
  if (shape.type === 'd10') {
    v = ((v % 10) + 10) % 10;
  }
  const i = shape.values.indexOf(v);
  if (i < 0) throw new Error(`dice: ${shape.type} has no face ${value}`);
  return i;
}

/** the value shown by a feature (d10 "0" reports 10) */
export function valueOfFeature(shape: DieShape, feature: number): number {
  const v = shape.values[feature];
  return shape.type === 'd10' && v === 0 ? 10 : v;
}

/** feature whose direction, rotated by q, points most upwards (+Y). Returns [index, cosine]. */
export function topFeature(shape: DieShape, qx: number, qy: number, qz: number, qw: number): [number, number] {
  // world up expressed in die-local space = conj(q) * up
  const ux = 2 * (qx * qy + qw * qz);
  const uy = 1 - 2 * (qx * qx + qz * qz);
  const uz = 2 * (qy * qz - qw * qx);
  let best = 0, bd = -Infinity;
  const dirs = shape.valueDirs;
  for (let i = 0; i < dirs.length; i++) {
    const d = dirs[i][0] * ux + dirs[i][1] * uy + dirs[i][2] * uz;
    if (d > bd) {
      bd = d;
      best = i;
    }
  }
  return [best, bd];
}

/**
 * All symmetry rotations g with g·dir[from] = dir[to]. Applying g to the visual mesh (relative to the
 * physics body) makes the face carrying `from` sit exactly where the hull's `to` face is.
 */
export function symmetriesMapping(shape: DieShape, from: number, to: number): Q4[] {
  const out: Q4[] = [];
  const target = shape.valueDirs[to];
  for (const g of shape.symmetries) {
    const r = qRotate(g, shape.valueDirs[from]);
    if (v3.dot(r, target) > 0.9995) out.push(g);
  }
  return out;
}
