// The dice tray: an elongated octagon of dark walnut with mitred corners, a thin brass inlay and corner studs,
// low padded walls wrapped in stitched chestnut leather and a deep-green felt floor.
// Everything is procedural (canvas textures + swept profiles). Built around the origin, resting on y = 0.

import * as THREE from 'three';

export interface DiceTrayInfo {
  group: THREE.Group;
  /** centre of the felt floor in the group's local space */
  center: THREE.Vector3;
  innerWidth: number;
  innerDepth: number;
  floorY: number;
  /** length cut off each corner of the inner rectangle (the inner outline is an elongated octagon) */
  cornerCut: number;
  /** height of the padded wall above the felt */
  wallHeight: number;
  dispose(): void;
}

export const TRAY_INNER_WIDTH = 5.0;
export const TRAY_INNER_DEPTH = 3.4;
export const TRAY_CORNER_CUT = 0.55;
const FLOOR_Y = 0.14;
const WALL_ARC_Y = 0.47; // where the cushion starts to round over (above the felt)
const CUSHION_R = 0.085;
const LEATHER_T = CUSHION_R * 2;
const WOOD_W = 0.25;
const WOOD_TOP = FLOOR_Y + 0.44;

// ───────────────────────────── canvas helpers ─────────────────────────────

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('dice tray: 2d canvas unavailable');
  return [c, ctx];
}

function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function valueNoise(seed: number): (x: number, y: number, px: number, py: number) => number {
  const hash = (ix: number, iy: number): number => {
    let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
  return (x, y, px, py) => {
    const x0 = Math.floor(x), y0 = Math.floor(y);
    const fx = x - x0, fy = y - y0;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const xa = ((x0 % px) + px) % px, xb = (xa + 1) % px;
    const ya = ((y0 % py) + py) % py, yb = (ya + 1) % py;
    const a = hash(xa, ya), b = hash(xb, ya), c = hash(xa, yb), d = hash(xb, yb);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  };
}

/** height field (0..1, tiling) → tangent-space normal map canvas */
function normalFromHeight(height: Float32Array, w: number, h: number, strength: number): HTMLCanvasElement {
  const [c, ctx] = canvas(w, h);
  const img = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const xa = (x + w - 1) % w, xb = (x + 1) % w, ya = (y + h - 1) % h, yb = (y + 1) % h;
      const dx = (height[y * w + xb] - height[y * w + xa]) * strength;
      const dy = (height[yb * w + x] - height[ya * w + x]) * strength;
      const nx = -dx, ny = dy;
      const il = 1 / Math.sqrt(nx * nx + ny * ny + 1);
      const o = (y * w + x) * 4;
      img.data[o] = (nx * il * 0.5 + 0.5) * 255;
      img.data[o + 1] = (ny * il * 0.5 + 0.5) * 255;
      img.data[o + 2] = (il * 0.5 + 0.5) * 255;
      img.data[o + 3] = 255;
    }
  ctx.putImageData(img, 0, 0);
  return c;
}

function tex(c: HTMLCanvasElement, srgb: boolean, repeat = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.anisotropy = 8;
  return t;
}

// ───────────────────────────── materials ─────────────────────────────

function makeWalnut(): { mat: THREE.MeshPhysicalMaterial; textures: THREE.Texture[] } {
  const W = 1024, H = 512;
  const [c, ctx] = canvas(W, H);
  const img = ctx.createImageData(W, H);
  const height = new Float32Array(W * H);
  const [rc, rctx] = canvas(W, H);
  const rimg = rctx.createImageData(W, H);
  const n = valueNoise(77);
  const dark = [30, 16, 9], mid = [62, 35, 19], light = [92, 55, 30];
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const u = x / W, v = y / H;
      // long wavy growth bands along u, with a few cathedral swirls
      const warp = n(u * 3, v * 4, 3, 4) * 2 + n(u * 6, v * 9, 6, 9) * 0.6;
      const band = Math.sin((v * 17 + warp * 1.7) * Math.PI * 2) * 0.5 + 0.5;
      const fine = n(u * 48, v * 160, 48, 160);
      const streak = n(u * 10, v * 260, 10, 260);
      const blotch = n(u * 2, v * 3, 2, 3);
      let t = band * 0.34 + fine * 0.26 + blotch * 0.42;
      t = Math.min(1, Math.max(0, t));
      const pore = streak > 0.7 ? (streak - 0.7) / 0.3 : 0;
      const o = (y * W + x) * 4;
      for (let k = 0; k < 3; k++) {
        let col = dark[k] + (mid[k] - dark[k]) * Math.min(1, t * 1.5);
        col += (light[k] - col) * Math.max(0, t - 0.62) * 1.5;
        col *= 1 - pore * 0.45;
        img.data[o + k] = col;
      }
      img.data[o + 3] = 255;
      height[y * W + x] = band * 0.35 + fine * 0.2 - pore * 0.6;
      const rough = 0.62 + pore * 0.3 - band * 0.12;
      rimg.data[o] = 255;
      rimg.data[o + 1] = Math.min(255, rough * 255);
      rimg.data[o + 2] = 0;
      rimg.data[o + 3] = 255;
    }
  ctx.putImageData(img, 0, 0);
  rctx.putImageData(rimg, 0, 0);
  const map = tex(c, true), normalMap = tex(normalFromHeight(height, W, H, 1.6), false), roughnessMap = tex(rc, false);
  const mat = new THREE.MeshPhysicalMaterial({
    map, normalMap, roughnessMap, roughness: 0.78, metalness: 0,
    normalScale: new THREE.Vector2(0.55, 0.55),
    clearcoat: 0.22, clearcoatRoughness: 0.45, specularIntensity: 0.6, vertexColors: true,
  });
  mat.name = 'tray-walnut';
  return { mat, textures: [map, normalMap, roughnessMap] };
}

/** leather tile: u = 1 world unit along the wall, v = once across the wrapped profile */
function makeLeather(profileLength: number, stitchV: number[]): { mat: THREE.MeshPhysicalMaterial; textures: THREE.Texture[] } {
  const W = 512, H = 512;
  const [c, ctx] = canvas(W, H);
  const img = ctx.createImageData(W, H);
  const height = new Float32Array(W * H);
  const n = valueNoise(311);
  const base = [74, 34, 17], shade = [38, 16, 8], hi = [108, 56, 28];
  // pebble grain: cellular bumps from two offset noise lattices
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const a = n(x / 5.5, y / 5.5, 93, 93), b = n(x / 2.8 + 40, y / 2.8 + 7, 183, 183);
      const cells = Math.abs(a - 0.5) * 2;
      const hgt = Math.pow(cells, 0.6) * 0.7 + b * 0.3;
      const mott = n(x / 64, y / 64, 8, 8) * 0.6 + n(x / 23, y / 23, 22, 22) * 0.4;
      height[y * W + x] = hgt;
      const o = (y * W + x) * 4;
      for (let k = 0; k < 3; k++) {
        let col = shade[k] + (base[k] - shade[k]) * Math.min(1, hgt * 1.25);
        col += (hi[k] - col) * Math.max(0, mott - 0.55) * 0.7;
        col *= 0.86 + mott * 0.22;
        img.data[o + k] = col;
      }
      img.data[o + 3] = 255;
    }
  ctx.putImageData(img, 0, 0);
  // saddle stitching: waxed cream thread, slightly sunk into the hide
  const pxPerUnitV = H / profileLength;
  const stitchLen = 0.062, period = 0.1; // world units
  const per = Math.round(W * period), len = Math.round(W * stitchLen);
  for (const sv of stitchV) {
    const y = sv * pxPerUnitV;
    for (let x = 0; x < W; x += per) {
      const x0 = x + (per - len) / 2;
      // needle holes + shadowed channel
      ctx.fillStyle = 'rgba(20,9,3,0.75)';
      ctx.beginPath();
      ctx.arc(x0 - 1, y, 3.2, 0, Math.PI * 2);
      ctx.arc(x0 + len + 1, y, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(30,14,5,0.55)';
      ctx.lineWidth = 8;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x0, y + 1.5);
      ctx.lineTo(x0 + len, y + 1.5);
      ctx.stroke();
      // thread
      const g = ctx.createLinearGradient(0, y - 3, 0, y + 3);
      g.addColorStop(0, '#f1e2bd');
      g.addColorStop(0.55, '#d9c08c');
      g.addColorStop(1, '#8f744a');
      ctx.strokeStyle = g;
      ctx.lineWidth = 4.6;
      ctx.beginPath();
      ctx.moveTo(x0, y - 0.4);
      ctx.lineTo(x0 + len, y + 0.4);
      ctx.stroke();
      // raise the thread in the height field
      for (let dx = 0; dx < len; dx++)
        for (let dy = -3; dy <= 3; dy++) {
          const px = (Math.round(x0) + dx) % W, py = Math.round(y) + dy;
          if (py >= 0 && py < H) height[py * W + px] = 1.25 - Math.abs(dy) * 0.14;
        }
    }
  }
  const map = tex(c, true), normalMap = tex(normalFromHeight(height, W, H, 2.4), false);
  const mat = new THREE.MeshPhysicalMaterial({
    map, normalMap, roughness: 0.58, metalness: 0,
    normalScale: new THREE.Vector2(0.75, 0.75),
    sheen: 0.35, sheenColor: new THREE.Color(0xffb070), sheenRoughness: 0.5,
    clearcoat: 0.18, clearcoatRoughness: 0.5, vertexColors: true,
  });
  mat.name = 'tray-leather';
  return { mat, textures: [map, normalMap] };
}

function makeFelt(outline: [number, number][]): { mat: THREE.MeshPhysicalMaterial; textures: THREE.Texture[] } {
  // unique colour map over the whole floor (soft occlusion towards the walls, a little wear in the middle)
  const W = 1024, H = Math.round((1024 * TRAY_INNER_DEPTH) / TRAY_INNER_WIDTH);
  const [c, ctx] = canvas(W, H);
  const img = ctx.createImageData(W, H);
  const n = valueNoise(5);
  const rnd = lcg(99);
  const base = [22, 46, 39];
  const toPx = (p: [number, number]): [number, number] => [(p[0] / TRAY_INNER_WIDTH + 0.5) * W, (p[1] / TRAY_INNER_DEPTH + 0.5) * H];
  const pts = outline.map(toPx);
  const distToWall = (x: number, y: number): number => {
    let best = Infinity;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      const abx = b[0] - a[0], aby = b[1] - a[1];
      const t = Math.max(0, Math.min(1, ((x - a[0]) * abx + (y - a[1]) * aby) / (abx * abx + aby * aby)));
      best = Math.min(best, Math.hypot(x - a[0] - abx * t, y - a[1] - aby * t));
    }
    return best;
  };
  const pxPerUnit = W / TRAY_INNER_WIDTH;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const d = distToWall(x, y) / pxPerUnit; // world units from the wall
      const ao = 0.62 + 0.38 * Math.min(1, Math.pow(d / 0.42, 0.6));
      const cloud = n(x / 90, y / 90, 64, 64) * 0.6 + n(x / 31, y / 31, 64, 64) * 0.4;
      const fibre = n(x / 1.6, y / 1.6, 4096, 4096);
      const k = ao * (0.9 + cloud * 0.16) * (0.9 + fibre * 0.2);
      const o = (y * W + x) * 4;
      img.data[o] = base[0] * k;
      img.data[o + 1] = base[1] * k;
      img.data[o + 2] = base[2] * k;
      img.data[o + 3] = 255;
    }
  ctx.putImageData(img, 0, 0);
  // stray lighter fibres
  ctx.lineCap = 'round';
  for (let i = 0; i < 2600; i++) {
    const x = rnd() * W, y = rnd() * H, a = rnd() * Math.PI * 2, l = 2 + rnd() * 5;
    ctx.strokeStyle = rnd() < 0.5 ? `rgba(96,150,126,${0.05 + rnd() * 0.09})` : `rgba(8,20,16,${0.06 + rnd() * 0.1})`;
    ctx.lineWidth = 0.6 + rnd() * 0.5;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    ctx.stroke();
  }
  // tiling fibre normal map
  const S = 256;
  const hgt = new Float32Array(S * S);
  const n2 = valueNoise(17);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) hgt[y * S + x] = n2(x / 1.3, y / 1.3, 197, 197) * 0.6 + n2(x / 3.1 + 9, y / 3.1, 83, 83) * 0.4;
  const map = tex(c, true, false);
  const normalMap = tex(normalFromHeight(hgt, S, S, 2.2), false);
  normalMap.repeat.set(9, 9 * (TRAY_INNER_DEPTH / TRAY_INNER_WIDTH));
  const mat = new THREE.MeshPhysicalMaterial({
    map, normalMap, roughness: 1, metalness: 0,
    normalScale: new THREE.Vector2(0.5, 0.5),
    sheen: 0.55, sheenColor: new THREE.Color(0x3f7a66), sheenRoughness: 0.9,
    specularIntensity: 0.15,
  });
  mat.name = 'tray-felt';
  return { mat, textures: [map, normalMap] };
}

// ───────────────────────────── swept profile geometry ─────────────────────────────

type P2 = { o: number; y: number };

function outlinePoints(halfW: number, halfD: number, cut: number): [number, number][] {
  const a = halfW, b = halfD, c = cut;
  return [[a - c, b], [a, b - c], [a, -b + c], [a - c, -b], [-a + c, -b], [-a, -b + c], [-a, b - c], [-a + c, b]];
}

function sideNormals(outline: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < outline.length; i++) {
    const p = outline[i], q = outline[(i + 1) % outline.length];
    let nx = q[1] - p[1], nz = -(q[0] - p[0]);
    const l = Math.hypot(nx, nz);
    nx /= l;
    nz /= l;
    // outward = away from the origin
    const mx = (p[0] + q[0]) / 2, mz = (p[1] + q[1]) / 2;
    if (nx * mx + nz * mz < 0) {
      nx = -nx;
      nz = -nz;
    }
    out.push([nx, nz]);
  }
  return out;
}

function offsetOutline(outline: [number, number][], normals: [number, number][], o: number): [number, number][] {
  const n = outline.length;
  return outline.map((p, i) => {
    const a = normals[(i + n - 1) % n], b = normals[i];
    const k = o / (1 + a[0] * b[0] + a[1] * b[1]);
    return [p[0] + (a[0] + b[0]) * k, p[1] + (a[1] + b[1]) * k] as [number, number];
  });
}

/**
 * Sweep smooth profile runs around the outline with mitred corners.
 * u follows each side (world units * uScale, so grain is cut diagonally at the mitres), v follows the profile.
 */
function sweep(outline: [number, number][], runs: P2[][], uScale: number, vScale: number, seed: number, tintRange: number, vJitter = true): THREE.BufferGeometry {
  const normals = sideNormals(outline);
  const n = outline.length;
  const pos: number[] = [], nrm: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
  const rnd = lcg(seed);
  const cache = new Map<number, [number, number][]>();
  const ring = (o: number) => {
    let r = cache.get(o);
    if (!r) {
      r = offsetOutline(outline, normals, o);
      cache.set(o, r);
    }
    return r;
  };
  let vBase = 0;
  const runStart: number[] = [];
  for (const run of runs) {
    runStart.push(vBase);
    for (let k = 1; k < run.length; k++) vBase += Math.hypot(run[k].o - run[k - 1].o, run[k].y - run[k - 1].y);
  }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const sn = normals[i];
    const dirX = outline[j][0] - outline[i][0], dirZ = outline[j][1] - outline[i][1];
    const dl = Math.hypot(dirX, dirZ);
    const tx = dirX / dl, tz = dirZ / dl;
    const midX = (outline[i][0] + outline[j][0]) / 2, midZ = (outline[i][1] + outline[j][1]) / 2;
    const uOff = rnd() * 7, vOff = vJitter ? rnd() * 3 : 0;
    const tint = 1 - tintRange / 2 + rnd() * tintRange;
    runs.forEach((run, ri) => {
      let v = runStart[ri];
      const first = pos.length / 3;
      for (let k = 0; k < run.length; k++) {
        if (k > 0) v += Math.hypot(run[k].o - run[k - 1].o, run[k].y - run[k - 1].y);
        // smooth profile normal
        const a = run[Math.max(0, k - 1)], b = run[Math.min(run.length - 1, k + 1)];
        let to = b.o - a.o, ty = b.y - a.y;
        const tl = Math.hypot(to, ty) || 1;
        to /= tl;
        ty /= tl;
        const no = -ty, ny = to;
        const r = ring(run[k].o);
        for (const c of [i, j]) {
          const x = r[c][0], z = r[c][1];
          pos.push(x, run[k].y, z);
          nrm.push(sn[0] * no, ny, sn[1] * no);
          uv.push((((x - midX) * tx + (z - midZ) * tz) + uOff) * uScale, (v + vOff) * vScale);
          col.push(tint, tint, tint);
        }
      }
      for (let k = 0; k + 1 < run.length; k++) {
        const a0 = first + k * 2, b0 = a0 + 1, a1 = a0 + 2, b1 = a0 + 3;
        // orient the quad to agree with the intended normal
        const ax = pos[a0 * 3], ay = pos[a0 * 3 + 1], az = pos[a0 * 3 + 2];
        const e1x = pos[b0 * 3] - ax, e1y = pos[b0 * 3 + 1] - ay, e1z = pos[b0 * 3 + 2] - az;
        const e2x = pos[a1 * 3] - ax, e2y = pos[a1 * 3 + 1] - ay, e2z = pos[a1 * 3 + 2] - az;
        const gx = e1y * e2z - e1z * e2y, gy = e1z * e2x - e1x * e2z, gz = e1x * e2y - e1y * e2x;
        const mxn = nrm[a0 * 3] + nrm[a1 * 3], myn = nrm[a0 * 3 + 1] + nrm[a1 * 3 + 1], mzn = nrm[a0 * 3 + 2] + nrm[a1 * 3 + 2];
        if (gx * mxn + gy * myn + gz * mzn >= 0) idx.push(a0, b0, a1, b0, b1, a1);
        else idx.push(a0, a1, b0, b0, a1, b1);
      }
    });
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}

function arc(cx: number, cy: number, r: number, a0: number, a1: number, steps: number): P2[] {
  const out: P2[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = a0 + ((a1 - a0) * i) / steps;
    out.push({ o: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
  }
  return out;
}

function runLength(run: P2[]): number {
  let l = 0;
  for (let k = 1; k < run.length; k++) l += Math.hypot(run[k].o - run[k - 1].o, run[k].y - run[k - 1].y);
  return l;
}

// ───────────────────────────── assembly ─────────────────────────────

export function createDiceTray(): DiceTrayInfo {
  const group = new THREE.Group();
  group.name = 'dice-tray';
  const halfW = TRAY_INNER_WIDTH / 2, halfD = TRAY_INNER_DEPTH / 2;
  const outline = outlinePoints(halfW, halfD, TRAY_CORNER_CUT);
  const disposables: { dispose(): void }[] = [];

  // felt floor (tucked a little under the cushions)
  const felt = makeFelt(outline);
  const floorOutline = offsetOutline(outline, sideNormals(outline), 0.03);
  const shape = new THREE.Shape(floorOutline.map((p) => new THREE.Vector2(p[0], -p[1])));
  const floorGeo = new THREE.ShapeGeometry(shape);
  floorGeo.rotateX(-Math.PI / 2);
  {
    const p = floorGeo.getAttribute('position'), uvA = floorGeo.getAttribute('uv');
    for (let i = 0; i < p.count; i++) uvA.setXY(i, p.getX(i) / TRAY_INNER_WIDTH + 0.5, 0.5 - p.getZ(i) / TRAY_INNER_DEPTH);
  }
  const floor = new THREE.Mesh(floorGeo, felt.mat);
  floor.position.y = FLOOR_Y;
  floor.receiveShadow = true;
  floor.name = 'tray-felt';
  group.add(floor);

  // padded leather wall: a gently bulging inner face, rolled over the top, tucked against the wood
  const yArc = FLOOR_Y + WALL_ARC_Y;
  const cushion: P2[] = [
    { o: 0.012, y: FLOOR_Y - 0.02 },
    { o: 0.009, y: FLOOR_Y + 0.03 },
    { o: 0.003, y: FLOOR_Y + 0.12 },
    { o: 0.0, y: FLOOR_Y + 0.22 },
    { o: 0.0, y: FLOOR_Y + 0.38 },
    ...arc(CUSHION_R, yArc, CUSHION_R, Math.PI, 0, 12).map((p) => ({ o: p.o, y: p.y })),
    { o: LEATHER_T, y: WOOD_TOP + 0.03 },
    { o: LEATHER_T + 0.004, y: WOOD_TOP - 0.01 },
  ];
  const cushionLen = runLength(cushion);
  // stitch rows: just below the roll on the inside, and along the wood on the outside
  const stitchInner = runLength(cushion.slice(0, 5)) - 0.012;
  const stitchOuter = cushionLen - 0.03;
  const leather = makeLeather(cushionLen, [stitchInner, stitchOuter]);
  // v runs top-down in the canvas, hence the negative scale
  const leatherGeo = sweep(outline, [cushion], 1, -1 / cushionLen, 3, 0.1, false);
  const leatherMesh = new THREE.Mesh(leatherGeo, leather.mat);
  leatherMesh.castShadow = true;
  leatherMesh.receiveShadow = true;
  leatherMesh.name = 'tray-leather';
  group.add(leatherMesh);

  // walnut frame: flat top, eased outer edge, small plinth
  const o0 = LEATHER_T, o1 = LEATHER_T + WOOD_W;
  const er = 0.035;
  const woodTop: P2[] = [
    { o: o0, y: WOOD_TOP },
    { o: o1 - er, y: WOOD_TOP },
    ...arc(o1 - er, WOOD_TOP - er, er, Math.PI / 2, 0, 6).slice(1),
    { o: o1, y: 0.115 },
  ];
  const plinth: P2[] = [
    { o: o1, y: 0.115 },
    ...arc(o1, 0.085, 0.03, Math.PI / 2, 0, 4).slice(1).map((p) => ({ o: p.o, y: p.y })),
    { o: o1 + 0.03, y: 0 },
  ];
  const walnut = makeWalnut();
  const woodGeo = sweep(outline, [woodTop, plinth], 0.42, 1.25, 11, 0.22);
  const woodMesh = new THREE.Mesh(woodGeo, walnut.mat);
  woodMesh.castShadow = true;
  woodMesh.receiveShadow = true;
  woodMesh.name = 'tray-walnut';
  group.add(woodMesh);

  // brass: a hairline inlay around the top and a domed stud at every mitre
  const brass = new THREE.MeshStandardMaterial({ color: 0xc8a04e, metalness: 1, roughness: 0.3 });
  brass.name = 'tray-brass';
  const inlayO = o0 + WOOD_W * 0.66;
  const inlay: P2[] = [
    { o: inlayO - 0.011, y: WOOD_TOP - 0.001 },
    { o: inlayO - 0.008, y: WOOD_TOP + 0.0025 },
    { o: inlayO + 0.008, y: WOOD_TOP + 0.0025 },
    { o: inlayO + 0.011, y: WOOD_TOP - 0.001 },
  ];
  const inlayMesh = new THREE.Mesh(sweep(outline, [inlay], 1, 1, 5, 0), brass);
  inlayMesh.receiveShadow = true;
  inlayMesh.name = 'tray-inlay';
  group.add(inlayMesh);

  const studO = o0 + WOOD_W * 0.33;
  const studs = offsetOutline(outline, sideNormals(outline), studO);
  const dome = new THREE.SphereGeometry(0.04, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2);
  dome.scale(1, 0.62, 1);
  const collar = new THREE.CylinderGeometry(0.05, 0.053, 0.007, 24);
  const studMesh = new THREE.InstancedMesh(dome, brass, studs.length);
  const collarMesh = new THREE.InstancedMesh(collar, brass, studs.length);
  const m = new THREE.Matrix4();
  studs.forEach((p, i) => {
    m.makeTranslation(p[0], WOOD_TOP + 0.006, p[1]);
    studMesh.setMatrixAt(i, m);
    m.makeTranslation(p[0], WOOD_TOP + 0.0035, p[1]);
    collarMesh.setMatrixAt(i, m);
  });
  studMesh.castShadow = true;
  studMesh.name = 'tray-studs';
  collarMesh.name = 'tray-stud-collars';
  group.add(studMesh, collarMesh);

  disposables.push(floorGeo, leatherGeo, woodGeo, inlayMesh.geometry, dome, collar, brass, felt.mat, leather.mat, walnut.mat, ...felt.textures, ...leather.textures, ...walnut.textures);

  return {
    group,
    center: new THREE.Vector3(0, FLOOR_Y, 0),
    innerWidth: TRAY_INNER_WIDTH,
    innerDepth: TRAY_INNER_DEPTH,
    floorY: FLOOR_Y,
    cornerCut: TRAY_CORNER_CUT,
    wallHeight: WALL_ARC_Y + CUSHION_R,
    dispose: () => disposables.forEach((d) => d.dispose()),
  };
}
