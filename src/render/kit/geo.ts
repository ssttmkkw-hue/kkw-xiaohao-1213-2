import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { fbm, mulberry32, vnoise, type Rng } from './noise';

/**
 * Sculpting toolkit.
 *  - `G.*`   : primitive + procedural shape generators (all return BufferGeometry around the origin)
 *  - deformers (displace / jitter / taper / bend)
 *  - `Sculpt`: accumulates coloured parts and bakes them into ONE merged geometry with per-vertex
 *              colour (zenithal "miniature painter" shading baked in), per-vertex material params
 *              (roughness / metalness / glow) and optional skinning weights.
 */

const _v = new THREE.Vector3();
const _n = new THREE.Vector3();

export type V3 = [number, number, number];

export const G = {
  box: (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d),
  /** box with rounded edges — the default "carved" block */
  rbox: (w: number, h: number, d: number, r = 0.03, seg = 2) => new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2, h / 2, d / 2)),
  cyl: (rTop: number, rBot: number, h: number, seg = 12, open = false) => new THREE.CylinderGeometry(rTop, rBot, h, seg, 1, open),
  cone: (r: number, h: number, seg = 10) => new THREE.ConeGeometry(r, h, seg),
  sphere: (r: number, ws = 14, hs = 10) => new THREE.SphereGeometry(r, ws, hs),
  ico: (r: number, detail = 1) => new THREE.IcosahedronGeometry(r, detail),
  torus: (R: number, r: number, radial = 8, tubular = 18, arc = Math.PI * 2) => new THREE.TorusGeometry(R, r, radial, tubular, arc),
  disc: (r: number, seg = 20) => new THREE.CircleGeometry(r, seg).rotateX(-Math.PI / 2),
  plane: (w: number, h: number, ws = 1, hs = 1) => new THREE.PlaneGeometry(w, h, ws, hs),

  /** surface of revolution from [radius, y] pairs (bottom → top) */
  lathe(profile: [number, number][], seg = 16): THREE.BufferGeometry {
    return new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(Math.max(r, 0.0001), y)), seg);
  },

  /** smooth tube through points with a radius that can vary along its length (t: 0..1) */
  tube(pts: V3[], radius: number | ((t: number) => number), radial = 7, perSeg = 5, caps = true): THREE.BufferGeometry {
    const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), false, 'centripetal', 0.5);
    const segs = Math.max(2, (pts.length - 1) * perSeg);
    const frames = curve.computeFrenetFrames(segs, false);
    const pos: number[] = [], idx: number[] = [];
    const rf = typeof radius === 'number' ? () => radius : radius;
    const P = new THREE.Vector3();
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      curve.getPointAt(t, P);
      const N = frames.normals[i], B = frames.binormals[i], r = rf(t);
      for (let j = 0; j < radial; j++) {
        const a = (j / radial) * Math.PI * 2, c = Math.cos(a) * r, s = Math.sin(a) * r;
        pos.push(P.x + N.x * c + B.x * s, P.y + N.y * c + B.y * s, P.z + N.z * c + B.z * s);
      }
    }
    for (let i = 0; i < segs; i++) {
      for (let j = 0; j < radial; j++) {
        const a = i * radial + j, b = i * radial + ((j + 1) % radial), c = a + radial, d = b + radial;
        idx.push(a, b, c, b, d, c); // outward-facing (binormal = tangent × normal)
      }
    }
    if (caps) {
      const s0 = pos.length / 3; curve.getPointAt(0, P); pos.push(P.x, P.y, P.z);
      for (let j = 0; j < radial; j++) idx.push(s0, (j + 1) % radial, j);
      const s1 = pos.length / 3; curve.getPointAt(1, P); pos.push(P.x, P.y, P.z);
      const o = segs * radial;
      for (let j = 0; j < radial; j++) idx.push(s1, o + j, o + ((j + 1) % radial));
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  },

  /** extrude a 2D outline ([x,y] pairs, CCW) along z, centred on z; optional bevel */
  extrude(outline: [number, number][], depth: number, bevel = 0, holes: [number, number][][] = []): THREE.BufferGeometry {
    const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
    for (const h of holes) shape.holes.push(new THREE.Path(h.map(([x, y]) => new THREE.Vector2(x, y))));
    const g = new THREE.ExtrudeGeometry(shape, {
      depth: depth - bevel * 2, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 8,
    });
    g.translate(0, 0, -(depth - bevel * 2) / 2);
    return g;
  },

  /** triangular prism (gable): width along x, height y, depth z; base centred at origin */
  prism(w: number, h: number, d: number): THREE.BufferGeometry {
    return G.extrude([[-w / 2, 0], [w / 2, 0], [0, h]], d);
  },

  /** hand-carved stone: noisy, faceted lump */
  stone(seed: number, w: number, h: number, d: number, detail = 1, rough = 0.22): THREE.BufferGeometry {
    const g = new THREE.IcosahedronGeometry(0.5, detail);
    displace(g, (p) => {
      const n = fbm(p.x * 2.1 + seed, p.y * 2.1 + seed * 1.7, p.z * 2.1 - seed, 3);
      const k = 1 + (n - 0.5) * 2 * rough;
      p.multiplyScalar(k);
      // flatten the underside a little so stones sit
      if (p.y < -0.28) p.y = -0.28 + (p.y + 0.28) * 0.35;
    });
    g.scale(w, h, d);
    return g;
  },

  /** slightly irregular plank / beam */
  plank(w: number, h: number, d: number, seed = 1, wobble = 0.012): THREE.BufferGeometry {
    const g = new RoundedBoxGeometry(w, h, d, 1, Math.min(0.012, w / 4, h / 4, d / 4));
    return jitter(g, wobble, seed, 3.1);
  },

  /** leaf / petal / blade: a pointed quad strip */
  blade(len: number, width: number, curl = 0.2, segs = 3): THREE.BufferGeometry {
    const pos: number[] = [], idx: number[] = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs, w = width * (1 - t * t) * 0.5, y = len * t, z = curl * len * t * t;
      pos.push(-w, y, z, w, y, z);
    }
    // wound so the lit (front) face is the upper side of a blade that curls towards +z
    for (let i = 0; i < segs; i++) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  },
};

// ───────────────────────── deformers ─────────────────────────
/** Mutates each vertex. Welded vertices stay welded as long as `fn` is a pure function of position. */
export function displace<T extends THREE.BufferGeometry>(g: T, fn: (p: THREE.Vector3, i: number) => void, recomputeNormals = true): T {
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    _v.fromBufferAttribute(pos, i);
    fn(_v, i);
    pos.setXYZ(i, _v.x, _v.y, _v.z);
  }
  pos.needsUpdate = true;
  if (recomputeNormals) g.computeVertexNormals();
  return g;
}

export function jitter<T extends THREE.BufferGeometry>(g: T, amount: number, seed = 1, freq = 2.5): T {
  return displace(g, (p) => {
    p.x += (vnoise(p.x * freq + seed, p.y * freq, p.z * freq) - 0.5) * 2 * amount;
    p.y += (vnoise(p.x * freq, p.y * freq + seed * 1.3, p.z * freq + 7) - 0.5) * 2 * amount;
    p.z += (vnoise(p.x * freq + 3, p.y * freq, p.z * freq + seed * 0.7) - 0.5) * 2 * amount;
  });
}

/** scale x/z as a function of normalised height (0 bottom → 1 top) */
export function taper<T extends THREE.BufferGeometry>(g: T, fn: (t: number) => number | [number, number]): T {
  g.computeBoundingBox();
  const bb = g.boundingBox!, h = Math.max(1e-6, bb.max.y - bb.min.y);
  return displace(g, (p) => {
    const k = fn((p.y - bb.min.y) / h);
    if (typeof k === 'number') { p.x *= k; p.z *= k; } else { p.x *= k[0]; p.z *= k[1]; }
  });
}

/** bend around the z axis: vertices are rotated proportionally to their height */
export function bend<T extends THREE.BufferGeometry>(g: T, angle: number, axis: 'x' | 'z' = 'z'): T {
  g.computeBoundingBox();
  const bb = g.boundingBox!, h = Math.max(1e-6, bb.max.y - bb.min.y);
  return displace(g, (p) => {
    const t = (p.y - bb.min.y) / h, a = angle * t;
    const y = p.y - bb.min.y;
    if (axis === 'z') { const x = p.x; p.x = x * Math.cos(a) - y * Math.sin(a) * 0.5; p.y = bb.min.y + y * Math.cos(a * 0.5) + x * Math.sin(a); }
    else { const z = p.z; p.z = z * Math.cos(a) - y * Math.sin(a) * 0.5; p.y = bb.min.y + y * Math.cos(a * 0.5) + z * Math.sin(a); }
  });
}

// ───────────────────────── Sculpt ─────────────────────────
export interface PartOpts {
  pos?: V3;
  /** euler XYZ in radians */
  rot?: V3;
  scale?: number | V3;
  matrix?: THREE.Matrix4;
  color: THREE.ColorRepresentation;
  /** gradient towards this colour at the top of the part */
  top?: THREE.ColorRepresentation;
  rough?: number;
  metal?: number;
  /** emissive strength (multiplies the vertex colour, HDR allowed) */
  glow?: number;
  /** faceted shading (stones, carved wood) */
  flat?: boolean;
  /** zenithal highlight strength baked into vertex colour (0..1), default 0.32 */
  zen?: number;
  /** darken towards the bottom of the part (grime / wash), 0..1 */
  ao?: number;
  /** random value variation per part, default 0.05 */
  vary?: number;
  /** rigid skinning: all vertices follow this bone index */
  bone?: number;
  /** per-vertex skinning: return up to two (boneIndex, weight) pairs for a point in sculpt space */
  skin?: (p: THREE.Vector3) => [number, number, number, number];
}

interface Chunk { pos: Float32Array; nrm: Float32Array; col: Float32Array; mat: Float32Array; idx: Uint32Array; si?: Uint16Array; sw?: Float32Array }

export class Sculpt {
  private chunks: Chunk[] = [];
  private rng: Rng;
  private stack: THREE.Matrix4[] = [];
  private cur = new THREE.Matrix4();
  vertexCount = 0;
  constructor(seed = 1) { this.rng = mulberry32(seed); }

  get random(): Rng { return this.rng; }

  /** push a transform: everything added until pop() is placed relative to it */
  push(pos: V3 = [0, 0, 0], rot: V3 = [0, 0, 0], scale: number | V3 = 1): this {
    this.stack.push(this.cur.clone());
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(...pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)),
      typeof scale === 'number' ? new THREE.Vector3(scale, scale, scale) : new THREE.Vector3(...scale));
    this.cur.multiply(m);
    return this;
  }
  pop(): this { this.cur = this.stack.pop() ?? new THREE.Matrix4(); return this; }

  add(geo: THREE.BufferGeometry, o: PartOpts): this {
    let g = geo;
    if (o.flat) { g = geo.index ? geo.toNonIndexed() : geo.clone(); g.computeVertexNormals(); }
    const m = new THREE.Matrix4();
    if (o.matrix) m.copy(o.matrix);
    else {
      const sc = o.scale === undefined ? new THREE.Vector3(1, 1, 1) : typeof o.scale === 'number' ? new THREE.Vector3(o.scale, o.scale, o.scale) : new THREE.Vector3(...o.scale);
      m.compose(new THREE.Vector3(...(o.pos ?? [0, 0, 0])), new THREE.Quaternion().setFromEuler(new THREE.Euler(...(o.rot ?? [0, 0, 0]))), sc);
    }
    m.premultiply(this.cur);
    const nm = new THREE.Matrix3().getNormalMatrix(m);
    const flip = m.determinant() < 0;
    const P = g.attributes.position as THREE.BufferAttribute;
    if (!g.attributes.normal) g.computeVertexNormals();
    const N = g.attributes.normal as THREE.BufferAttribute;
    const n = P.count;
    const pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3), col = new Float32Array(n * 3), mat = new Float32Array(n * 3);
    let minY = Infinity, maxY = -Infinity;
    for (let i = 0; i < n; i++) {
      _v.fromBufferAttribute(P, i).applyMatrix4(m);
      pos[i * 3] = _v.x; pos[i * 3 + 1] = _v.y; pos[i * 3 + 2] = _v.z;
      if (_v.y < minY) minY = _v.y; if (_v.y > maxY) maxY = _v.y;
      _n.fromBufferAttribute(N, i).applyMatrix3(nm).normalize();
      if (flip) _n.negate();
      nrm[i * 3] = _n.x; nrm[i * 3 + 1] = _n.y; nrm[i * 3 + 2] = _n.z;
    }
    const base = new THREE.Color(o.color), top = o.top !== undefined ? new THREE.Color(o.top) : null;
    const zen = o.zen ?? 0.32, ao = o.ao ?? 0, vary = o.vary ?? 0.05;
    const partShift = 1 + (this.rng() - 0.5) * 2 * vary;
    const hSpan = Math.max(1e-5, maxY - minY);
    const rough = o.rough ?? 0.82, metal = o.metal ?? 0, glow = o.glow ?? 0;
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const ty = (pos[i * 3 + 1] - minY) / hSpan;
      c.copy(base);
      if (top) c.lerp(top, ty);
      const ny = nrm[i * 3 + 1];
      let f = glow > 0 ? 1 : (1 - zen) + (zen * 1.35) * (ny * 0.5 + 0.5);
      f *= 1 - ao * (1 - ty) * (1 - ty);
      f *= partShift;
      if (vary > 0) f *= 1 + (vnoise(pos[i * 3] * 9.1, pos[i * 3 + 1] * 9.1, pos[i * 3 + 2] * 9.1) - 0.5) * vary * 1.2;
      col[i * 3] = c.r * f; col[i * 3 + 1] = c.g * f; col[i * 3 + 2] = c.b * f;
      mat[i * 3] = rough; mat[i * 3 + 1] = metal; mat[i * 3 + 2] = glow;
    }
    let idx: Uint32Array;
    if (g.index) {
      idx = new Uint32Array(g.index.count);
      for (let i = 0; i < idx.length; i++) idx[i] = g.index.getX(i);
    } else {
      idx = new Uint32Array(n);
      for (let i = 0; i < n; i++) idx[i] = i;
    }
    if (flip) for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
    const chunk: Chunk = { pos, nrm, col, mat, idx };
    if (o.bone !== undefined || o.skin) {
      const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) {
        if (o.skin) {
          _v.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
          const [b0, w0, b1, w1] = o.skin(_v);
          const s = w0 + w1 || 1;
          si[i * 4] = b0; sw[i * 4] = w0 / s; si[i * 4 + 1] = b1; sw[i * 4 + 1] = w1 / s;
        } else { si[i * 4] = o.bone!; sw[i * 4] = 1; }
      }
      chunk.si = si; chunk.sw = sw;
    }
    this.chunks.push(chunk);
    this.vertexCount += n;
    if (o.flat) g.dispose();
    return this;
  }

  /** append another sculpt (already baked parts) with a transform */
  merge(other: Sculpt, pos: V3 = [0, 0, 0], rotY = 0, scale = 1): this {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(...pos), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY), new THREE.Vector3(scale, scale, scale));
    m.premultiply(this.cur);
    const nm = new THREE.Matrix3().getNormalMatrix(m);
    for (const ch of other.chunks) {
      const pos2 = new Float32Array(ch.pos.length), nrm2 = new Float32Array(ch.nrm.length);
      for (let i = 0; i < ch.pos.length; i += 3) {
        _v.set(ch.pos[i], ch.pos[i + 1], ch.pos[i + 2]).applyMatrix4(m);
        pos2[i] = _v.x; pos2[i + 1] = _v.y; pos2[i + 2] = _v.z;
        _n.set(ch.nrm[i], ch.nrm[i + 1], ch.nrm[i + 2]).applyMatrix3(nm).normalize();
        nrm2[i] = _n.x; nrm2[i + 1] = _n.y; nrm2[i + 2] = _n.z;
      }
      this.chunks.push({ ...ch, pos: pos2, nrm: nrm2 });
      this.vertexCount += ch.pos.length / 3;
    }
    return this;
  }

  get empty(): boolean { return this.chunks.length === 0; }

  build(): THREE.BufferGeometry {
    let nv = 0, ni = 0, skinned = false;
    for (const c of this.chunks) { nv += c.pos.length / 3; ni += c.idx.length; if (c.si) skinned = true; }
    const pos = new Float32Array(nv * 3), nrm = new Float32Array(nv * 3), col = new Float32Array(nv * 3), mat = new Float32Array(nv * 3);
    const idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
    const si = skinned ? new Uint16Array(nv * 4) : null, sw = skinned ? new Float32Array(nv * 4) : null;
    let vo = 0, io = 0;
    for (const c of this.chunks) {
      pos.set(c.pos, vo * 3); nrm.set(c.nrm, vo * 3); col.set(c.col, vo * 3); mat.set(c.mat, vo * 3);
      if (si && sw) {
        if (c.si && c.sw) { si.set(c.si, vo * 4); sw.set(c.sw, vo * 4); }
        else for (let i = 0; i < c.pos.length / 3; i++) sw[(vo + i) * 4] = 1;
      }
      for (let i = 0; i < c.idx.length; i++) idx[io + i] = c.idx[i] + vo;
      vo += c.pos.length / 3; io += c.idx.length;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aMat', new THREE.BufferAttribute(mat, 3));
    if (si && sw) {
      g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
      g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    }
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }

  /** build a static mesh with shadows enabled */
  mesh(material: THREE.Material, name = ''): THREE.Mesh {
    const m = new THREE.Mesh(this.build(), material);
    m.castShadow = true; m.receiveShadow = true; m.name = name;
    return m;
  }
}
