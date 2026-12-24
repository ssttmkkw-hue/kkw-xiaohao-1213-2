// Rounded ("tumbled") die meshes: the sharp hull is shrunk and inflated again by a sphere of radius `bevel`
// (a Minkowski sum), which gives perfectly flat faces lying on the original face planes, cylindrical edge
// fillets and spherical corner patches — all with analytic normals, so the bevel never looks faceted.
// Every face owns one cell of a texture atlas; fillets borrow the plain margin of the neighbouring cell.

import * as THREE from 'three';
import { type DieShape, type DieType, type V3, getDieShape, v3 } from './polyhedra';

export interface AtlasLayout {
  cols: number;
  rows: number;
  /** cell size in pixels */
  cell: number;
  width: number;
  height: number;
  /** pixels per die-local unit */
  ppu: number;
  /** per face: frame origin (die-local, on the face plane), right and up axes, cell centre in pixels */
  frames: { origin: V3; right: V3; up: V3; cx: number; cy: number }[];
}

const GRID: Record<DieType, [number, number]> = { d4: [2, 2], d6: [3, 2], d8: [4, 2], d10: [5, 2], d12: [4, 3], d20: [5, 4] };
const CELL: Record<DieType, number> = { d4: 384, d6: 320, d8: 320, d10: 288, d12: 288, d20: 256 };
const BEVEL: Record<DieType, number> = { d4: 0.03, d6: 0.03, d8: 0.026, d10: 0.024, d12: 0.024, d20: 0.023 };
const ARC_SEGMENTS = 3; // per half fillet (6 across an edge)

const LAYOUTS = new Map<DieType, AtlasLayout>();

export function getAtlasLayout(type: DieType): AtlasLayout {
  const hit = LAYOUTS.get(type);
  if (hit) return hit;
  const shape = getDieShape(type);
  const [cols, rows] = GRID[type];
  const cell = CELL[type];
  const frames: AtlasLayout['frames'] = [];
  let maxHalf = 0;
  for (let f = 0; f < shape.faces.length; f++) {
    const n = shape.faceNormals[f];
    const up = shape.faceUps[f];
    const right = v3.cross(up, n);
    const c = shape.faceCenters[f];
    // centre the frame on the polygon's bounding box
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const vi of shape.faces[f]) {
      const d = v3.sub(shape.vertices[vi], c);
      const x = v3.dot(d, right), y = v3.dot(d, up);
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
    const origin = v3.add(c, v3.add(v3.scale(right, (minX + maxX) / 2), v3.scale(up, (minY + maxY) / 2)));
    maxHalf = Math.max(maxHalf, (maxX - minX) / 2, (maxY - minY) / 2);
    frames.push({ origin, right, up, cx: ((f % cols) + 0.5) * cell, cy: (Math.floor(f / cols) + 0.5) * cell });
  }
  const layout: AtlasLayout = { cols, rows, cell, width: cols * cell, height: rows * cell, ppu: (cell * 0.44) / maxHalf, frames };
  LAYOUTS.set(type, layout);
  return layout;
}

interface Builder {
  pos: number[];
  nrm: number[];
  uv: number[];
  edge: number[];
  idx: number[];
}

/** normalised wa*a + wb*b + wc*c — always evaluated the same way so shared borders match bit for bit */
function sph(a: V3, b: V3, c: V3, wa: number, wb: number, wc: number): V3 {
  const x = a[0] * wa + (b[0] * wb + c[0] * wc);
  const y = a[1] * wa + (b[1] * wb + c[1] * wc);
  const z = a[2] * wa + (b[2] * wb + c[2] * wc);
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
}

const ZERO: V3 = [0, 0, 0];

function arcDir(from: V3, to: V3, j: number, h: number): V3 {
  // commutative in (from, to) when mirrored: arcDir(a, b, j) === arcDir(b, a, h - j)
  const wa = (h - j) / h, wb = j / h;
  const lo = j * 2 <= h;
  return lo ? sph(ZERO, to, from, 0, wb, wa) : sph(ZERO, from, to, 0, wa, wb);
}

function buildGeometry(shape: DieShape, layout: AtlasLayout, bevel: number): THREE.BufferGeometry {
  const b: Builder = { pos: [], nrm: [], uv: [], edge: [], idx: [] };
  const s = (shape.inradius - bevel) / shape.inradius;
  const P = shape.vertices.map((v) => v3.scale(v, s));
  const N = shape.faceNormals;
  const h = ARC_SEGMENTS;

  const push = (base: V3, dir: V3, face: number, edge: number): number => {
    const x = base[0] + dir[0] * bevel, y = base[1] + dir[1] * bevel, z = base[2] + dir[2] * bevel;
    const fr = layout.frames[face];
    const dx = x - fr.origin[0], dy = y - fr.origin[1], dz = z - fr.origin[2];
    const u = fr.cx + (dx * fr.right[0] + dy * fr.right[1] + dz * fr.right[2]) * layout.ppu;
    const v = fr.cy - (dx * fr.up[0] + dy * fr.up[1] + dz * fr.up[2]) * layout.ppu;
    b.pos.push(x, y, z);
    b.nrm.push(dir[0], dir[1], dir[2]);
    b.uv.push(u / layout.width, 1 - v / layout.height);
    b.edge.push(edge);
    return b.pos.length / 3 - 1;
  };

  // flat faces (fan from the centre; the centre carries edge = 0 for the "depth" gradient)
  for (let f = 0; f < shape.faces.length; f++) {
    const nf = arcDir(N[f], N[f], 0, h);
    const centre = push(v3.scale(shape.faceCenters[f], s), nf, f, 0);
    const ring = shape.faces[f].map((vi) => push(P[vi], nf, f, 1));
    for (let i = 0; i < ring.length; i++) b.idx.push(centre, ring[i], ring[(i + 1) % ring.length]);
  }

  // edge fillets
  const edgeFaces = new Map<string, { a: number; b: number; f1: number; f2: number }>();
  for (let f = 0; f < shape.faces.length; f++) {
    const loop = shape.faces[f];
    for (let i = 0; i < loop.length; i++) {
      const a = loop[i], c = loop[(i + 1) % loop.length];
      const key = a < c ? `${a}_${c}` : `${c}_${a}`;
      const e = edgeFaces.get(key);
      if (e) e.f2 = f;
      else edgeFaces.set(key, { a, b: c, f1: f, f2: -1 });
    }
  }
  edgeFaces.forEach((e) => {
    const n1 = N[e.f1], n2 = N[e.f2];
    const m = v3.norm(v3.add(n1, n2));
    for (let half = 0; half < 2; half++) {
      const from = half === 0 ? n1 : m, to = half === 0 ? m : n2;
      const face = half === 0 ? e.f1 : e.f2;
      let prevA = -1, prevB = -1;
      for (let j = 0; j <= h; j++) {
        const d = half === 0 ? arcDir(from, to, j, h) : arcDir(to, from, h - j, h);
        const ia = push(P[e.a], d, face, 1), ib = push(P[e.b], d, face, 1);
        if (j > 0) b.idx.push(prevA, ia, ib, prevA, ib, prevB);
        prevA = ia;
        prevB = ib;
      }
    }
  });

  // corner patches
  for (let vi = 0; vi < shape.vertices.length; vi++) {
    const c = v3.norm(shape.vertices[vi]);
    let e1 = v3.cross(c, [0.31, 0.77, 0.55]);
    e1 = v3.norm(e1);
    const e2 = v3.cross(c, e1);
    const around: { f: number; a: number }[] = [];
    for (let f = 0; f < shape.faces.length; f++) {
      if (!shape.faces[f].includes(vi)) continue;
      around.push({ f, a: Math.atan2(v3.dot(N[f], e2), v3.dot(N[f], e1)) });
    }
    around.sort((x, y) => x.a - y.a);
    for (let k = 0; k < around.length; k++) {
      const fa = around[k].f, fb = around[(k + 1) % around.length].f;
      const na = N[fa], nb = N[fb];
      const m = v3.norm(v3.add(na, nb));
      // two sub-triangles (c, na, m) and (c, m, nb), each textured by its own face
      for (let half = 0; half < 2; half++) {
        const B = half === 0 ? na : m, C = half === 0 ? m : nb;
        const face = half === 0 ? fa : fb;
        const grid: number[][] = [];
        for (let i = 0; i <= h; i++) {
          grid.push([]);
          for (let j = 0; i + j <= h; j++) {
            const wa = (h - i - j) / h;
            let d: V3;
            if (wa === 0) {
              // rim of the patch: must reproduce the fillet rows exactly
              d = half === 0 ? arcDir(B, C, j, h) : arcDir(C, B, h - j, h);
            } else {
              d = sph(c, B, C, wa, i / h, j / h);
            }
            grid[i].push(push(P[vi], d, face, 1));
          }
        }
        for (let i = 0; i < h; i++)
          for (let j = 0; i + j < h; j++) {
            b.idx.push(grid[i][j], grid[i + 1][j], grid[i][j + 1]);
            if (i + j + 1 < h) b.idx.push(grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]);
          }
      }
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
  g.setAttribute('aEdge', new THREE.Float32BufferAttribute(b.edge, 1));
  g.setIndex(b.idx);
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}

const BASE = new Map<DieType, THREE.BufferGeometry>();
const TINTED = new Map<string, THREE.BufferGeometry>();

function baseGeometry(type: DieType): THREE.BufferGeometry {
  let g = BASE.get(type);
  if (!g) {
    g = buildGeometry(getDieShape(type), getAtlasLayout(type), BEVEL[type]);
    BASE.set(type, g);
  }
  return g;
}

/**
 * Geometry for a die. `coreTint` (linear rgb) is baked as a vertex colour at the face centres fading to white at
 * the edges — a cheap stand-in for light travelling through more material in the middle of a face.
 * Position / normal / uv buffers are shared between all tints of one die type.
 */
export function getDieGeometry(type: DieType, tintKey: string, coreTint: readonly [number, number, number]): THREE.BufferGeometry {
  const key = `${type}|${tintKey}`;
  let g = TINTED.get(key);
  if (g) return g;
  const base = baseGeometry(type);
  g = new THREE.BufferGeometry();
  g.setAttribute('position', base.getAttribute('position'));
  g.setAttribute('normal', base.getAttribute('normal'));
  g.setAttribute('uv', base.getAttribute('uv'));
  g.setAttribute('aEdge', base.getAttribute('aEdge'));
  g.setIndex(base.getIndex());
  const edge = base.getAttribute('aEdge');
  const col = new Float32Array(edge.count * 3);
  for (let i = 0; i < edge.count; i++) {
    const e = edge.getX(i);
    col[i * 3] = coreTint[0] + (1 - coreTint[0]) * e;
    col[i * 3 + 1] = coreTint[1] + (1 - coreTint[1]) * e;
    col[i * 3 + 2] = coreTint[2] + (1 - coreTint[2]) * e;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.boundingSphere = base.boundingSphere!.clone();
  g.boundingBox = base.boundingBox!.clone();
  TINTED.set(key, g);
  return g;
}

export function disposeDieGeometries(): void {
  TINTED.forEach((g) => g.dispose());
  BASE.forEach((g) => g.dispose());
  TINTED.clear();
  BASE.clear();
}
