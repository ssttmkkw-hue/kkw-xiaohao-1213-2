/** Deterministic noise + RNG helpers used by every procedural asset. */

export type Rng = () => number;

export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const rrange = (r: Rng, a: number, b: number) => a + (b - a) * r();
export const rpick = <T>(r: Rng, arr: readonly T[]): T => arr[Math.floor(r() * arr.length) % arr.length];
export const rsign = (r: Rng) => (r() < 0.5 ? -1 : 1);

function hashInt(x: number, y: number, z: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647 - 1640531535);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** 3D value noise in [0,1]. `period` > 0 makes it tile on x/y/z with that period (integer lattice units). */
export function vnoise(x: number, y: number, z = 0, period = 0): number {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const u = fade(xf), v = fade(yf), w = fade(zf);
  const p = period;
  const m = (n: number) => (p > 0 ? ((n % p) + p) % p : n);
  const x0 = m(xi), x1 = m(xi + 1), y0 = m(yi), y1 = m(yi + 1), z0 = m(zi), z1 = m(zi + 1);
  return lerp(
    lerp(lerp(hashInt(x0, y0, z0), hashInt(x1, y0, z0), u), lerp(hashInt(x0, y1, z0), hashInt(x1, y1, z0), u), v),
    lerp(lerp(hashInt(x0, y0, z1), hashInt(x1, y0, z1), u), lerp(hashInt(x0, y1, z1), hashInt(x1, y1, z1), u), v),
    w,
  );
}

/** Fractal noise in ~[0,1]. */
export function fbm(x: number, y: number, z = 0, octaves = 4, period = 0, gain = 0.5, lac = 2): number {
  let amp = 0.5, sum = 0, norm = 0, f = 1;
  for (let i = 0; i < octaves; i++) {
    sum += amp * vnoise(x * f, y * f, z * f + i * 17.13, period > 0 ? period * f : 0);
    norm += amp;
    amp *= gain;
    f *= lac;
  }
  return sum / norm;
}

/** Worley / cellular noise: returns [F1, F2, cellHash] for tiling stone & cobble patterns. */
export function worley(x: number, y: number, period = 0, jitter = 0.9): [number, number, number] {
  const xi = Math.floor(x), yi = Math.floor(y);
  let f1 = 9, f2 = 9, id = 0;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const cx = xi + dx, cy = yi + dy;
      const hx = period > 0 ? ((cx % period) + period) % period : cx;
      const hy = period > 0 ? ((cy % period) + period) % period : cy;
      const px = cx + 0.5 + (hashInt(hx, hy, 11) - 0.5) * jitter;
      const py = cy + 0.5 + (hashInt(hx, hy, 23) - 0.5) * jitter;
      const d = Math.hypot(px - x, py - y);
      if (d < f1) { f2 = f1; f1 = d; id = hashInt(hx, hy, 37); } else if (d < f2) f2 = d;
    }
  }
  return [f1, f2, id];
}

export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const smooth = (a: number, b: number, v: number) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
export { lerp };
