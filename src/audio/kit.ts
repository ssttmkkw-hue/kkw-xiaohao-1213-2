/**
 * Synthesis kit — every sound in Tabletop Realms is built from these primitives at runtime.
 *
 * Nothing here knows about the live AudioContext: a `Kit` wraps ANY `BaseAudioContext`, so the same
 * recipes render in real time and into an `OfflineAudioContext` (used by the dev/verification page).
 *
 * Invariant: every source node created here has a scheduled `stop()`, so finished voices can always be
 * collected. Only the persistent ambience beds (see ambience.ts) own sources that run until told to stop.
 */

export type Rng = () => number;
export type NoiseColor = 'w' | 'p' | 'b';
export type Material = 'wood' | 'felt' | 'stone' | 'metal' | 'bone' | 'glass';
export type BellKind = 'bell' | 'chime' | 'glass' | 'bowl' | 'coin';
export type DrumKind = 'dum' | 'tek' | 'tap' | 'low' | 'rim';

/** Small deterministic PRNG (used by the offline verifier so renders are repeatable). */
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

/** Total samples of pre-rendered struck sounds kept in memory (≈ 12 MB of float data). */
const STRUCK_BUDGET = 3_000_000;

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Snap a duration to a geometric grid (×1.25 steps from `base`) so cached renders can be shared. */
function quantStep(d: number, base: number): number {
  return base * Math.pow(1.25, Math.round(Math.log(Math.max(d, base) / base) / Math.log(1.25)));
}

/** Linear attack `a`, then a -60 dB exponential over `d`, then a 12 ms run-out to exact zero. */
function expEnv(t: number, a: number, d: number): number {
  if (t < a) return t / a;
  const u = t - a;
  if (u < d) return Math.pow(10, (-3 * u) / d);
  const v = u - d;
  return v < 0.012 ? 0.001 * (1 - v / 0.012) : 0;
}

/** Add one damped sine partial (same envelope as `expEnv`) using a two-multiply resonator — no per-sample sin/pow. */
function addDamped(y: Float32Array, sr: number, f: number, amp: number, a: number, d: number): void {
  const na = Math.max(1, Math.floor(a * sr)), nd = Math.max(1, Math.floor(d * sr)), nr = Math.floor(0.012 * sr);
  const n = Math.min(y.length, na + nd + nr);
  const w = (2 * Math.PI * f) / sr;
  const c2 = 2 * Math.cos(w);
  let s1 = 0, s2 = -Math.sin(w); // s[n] = sin(w n)
  const k = Math.pow(10, -3 / nd);
  let e = 1;
  for (let i = 0; i < n; i++) {
    let env: number;
    if (i < na) env = i / na;
    else if (i < na + nd) {
      env = e;
      e *= k;
    } else env = 0.001 * (1 - (i - na - nd) / nr);
    y[i] += amp * s1 * env;
    const s0 = c2 * s1 - s2;
    s2 = s1;
    s1 = s0;
  }
}

export const hz = (midi: number): number => 440 * Math.pow(2, (midi - 69) / 12);
export const clamp = (x: number, a: number, b: number): number => (x < a ? a : x > b ? b : x);

/** A running sub-mix: its output gain, when it falls silent, and every source feeding it. */
export interface Spawned {
  out: GainNode;
  end: number;
  srcs: AudioScheduledSourceNode[];
}

/** Fade a sub-mix out quickly and stop its sources, so a cut voice stops costing CPU. */
export function cutVoice(v: Spawned, now: number): void {
  try {
    v.out.gain.setTargetAtTime(0, now, 0.012);
  } catch { /* */ }
  for (const s of v.srcs) {
    try { s.stop(now + 0.07); } catch { /* already stopped */ }
  }
}

/** Where a group of voices goes: a dry node and a reverb-send node. */
export interface Dest {
  dry: AudioNode;
  wet: AudioNode;
}

interface MaterialDef {
  ratios: number[];
  gains: number[];
  decs: number[];
  d: number;
  click: { f: number; q: number; g: number; d: number; lp?: boolean };
}

const MATERIALS: Record<Material, MaterialDef> = {
  wood: { ratios: [1, 2.42, 4.6], gains: [1, 0.45, 0.18], decs: [1, 0.6, 0.35], d: 0.07, click: { f: 1900, q: 1.2, g: 0.5, d: 0.012 } },
  felt: { ratios: [1, 1.7], gains: [1, 0.25], decs: [1, 0.5], d: 0.06, click: { f: 520, q: 0.7, g: 0.5, d: 0.02, lp: true } },
  stone: { ratios: [1, 1.83, 2.94, 4.37], gains: [1, 0.55, 0.35, 0.2], decs: [1, 0.7, 0.5, 0.3], d: 0.06, click: { f: 2800, q: 0.8, g: 0.6, d: 0.015 } },
  metal: { ratios: [1, 1.58, 2.41, 3.37, 5.08], gains: [1, 0.6, 0.5, 0.3, 0.2], decs: [1, 0.85, 0.7, 0.5, 0.35], d: 0.3, click: { f: 5000, q: 0.8, g: 0.4, d: 0.008 } },
  bone: { ratios: [1, 2.26, 3.9], gains: [1, 0.5, 0.2], decs: [1, 0.6, 0.3], d: 0.03, click: { f: 3200, q: 1.5, g: 0.6, d: 0.006 } },
  glass: { ratios: [1, 2.32, 4.25, 6.63], gains: [1, 0.5, 0.3, 0.15], decs: [1, 0.7, 0.45, 0.3], d: 0.2, click: { f: 6000, q: 0.8, g: 0.35, d: 0.005 } },
};

/** [frequency ratio, gain, decay multiplier] */
const BELLS: Record<BellKind, Array<[number, number, number]>> = {
  bell: [[0.5, 0.18, 1.2], [1, 1, 1], [2, 0.5, 0.7], [2.4, 0.22, 0.55], [3, 0.2, 0.45], [4.5, 0.09, 0.3]],
  chime: [[1, 1, 1], [2.76, 0.35, 0.5], [5.4, 0.14, 0.28]],
  glass: [[1, 1, 1], [2.32, 0.4, 0.6], [4.25, 0.18, 0.35]],
  bowl: [[1, 1, 1], [1.004, 0.5, 1], [2.71, 0.3, 0.7], [5.15, 0.1, 0.4]],
  coin: [[1, 1, 1], [1.48, 0.7, 0.8], [2.63, 0.4, 0.5], [4.07, 0.2, 0.3]],
};

export interface ToneO {
  f: number;
  /** glide target (exponential), reached at `ft` seconds after onset (default: end of note) */
  f2?: number;
  ft?: number;
  type?: OscillatorType;
  g: number;
  /** attack / hold / decay, seconds. Decay is a -60 dB exponential unless `lin`. */
  a?: number;
  h?: number;
  d: number;
  lin?: boolean;
  det?: number;
  /** vibrato depth in cents + rate in Hz */
  vib?: number;
  vibRate?: number;
  /** amplitude tremolo rate (Hz) and depth 0..1 */
  trem?: number;
  tremDepth?: number;
  /** optional lowpass (glides to lp2) */
  lp?: number;
  lp2?: number;
  q?: number;
  pan?: number;
}

export interface NzO {
  c?: NoiseColor;
  g: number;
  a?: number;
  h?: number;
  d: number;
  lin?: boolean;
  /** main filter (bandpass by default); glides f → fm (at end of attack) → f2 (at end) */
  ft?: BiquadFilterType;
  f?: number;
  fm?: number;
  f2?: number;
  q?: number;
  hp?: number;
  trem?: number;
  tremDepth?: number;
  pan?: number;
}

export interface VoxO {
  f: number;
  fm?: number;
  f2?: number;
  d: number;
  a?: number;
  g: number;
  type?: OscillatorType;
  /** formants: [frequency, Q, gain] */
  forms: Array<[number, number, number]>;
  /** roughness: frequency-jitter LFO rate (Hz) and depth (cents) */
  jit?: number;
  jitDepth?: number;
  vib?: number;
  vibRate?: number;
  pan?: number;
}

export class Kit {
  readonly ctx: BaseAudioContext;
  readonly sr: number;
  rand: Rng;
  private noiseBufs: Partial<Record<NoiseColor, AudioBuffer>> = {};
  private plucks = new Map<string, { buf: AudioBuffer; f0: number }>();
  private struckCache = new Map<string, AudioBuffer>();
  private struckSamples = 0;
  private reapList: Array<{ nodes: AudioNode[]; end: number }> = [];

  constructor(ctx: BaseAudioContext, rand: Rng = Math.random) {
    this.ctx = ctx;
    this.sr = ctx.sampleRate;
    this.rand = rand;
  }

  r(a = 0, b = 1): number {
    return a + (b - a) * this.rand();
  }

  /** Loop-safe mono noise buffers (≈4.7 s; long enough that filtered loops are not recognisable). */
  noise(color: NoiseColor): AudioBuffer {
    const hit = this.noiseBufs[color];
    if (hit) return hit;
    const n = Math.floor(this.sr * 4.7);
    const xf = Math.floor(this.sr * 0.06);
    const m = n + xf;
    const tmp = new Float32Array(m);
    const rnd = mulberry32(color === 'w' ? 101 : color === 'p' ? 202 : 303);
    if (color === 'w') {
      for (let i = 0; i < m; i++) tmp[i] = rnd() * 2 - 1;
    } else if (color === 'p') {
      // Paul Kellet's economy pink filter
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < m; i++) {
        const w = rnd() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.969 * b2 + w * 0.153852;
        b3 = 0.8665 * b3 + w * 0.3104856;
        b4 = 0.55 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.016898;
        tmp[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
        b6 = w * 0.115926;
      }
    } else {
      let last = 0;
      for (let i = 0; i < m; i++) {
        const w = rnd() * 2 - 1;
        last = (last + 0.02 * w) / 1.02;
        tmp[i] = last * 3.5;
      }
    }
    let mean = 0;
    for (let i = 0; i < m; i++) mean += tmp[i];
    mean /= m;
    // every colour is normalised to the same RMS (0.3) so recipe gains mean the same thing for each
    let ms = 0;
    for (let i = 0; i < m; i++) {
      tmp[i] -= mean;
      ms += tmp[i] * tmp[i];
    }
    const norm = 0.3 / Math.sqrt(ms / m + 1e-12);
    const buf = this.ctx.createBuffer(1, n, this.sr);
    const d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = clamp(tmp[i] * norm, -1, 1);
    // seamless loop: the head is cross-faded with the material that naturally follows the tail
    for (let i = 0; i < xf; i++) {
      const u = i / xf;
      d[i] = clamp((tmp[i] * Math.sqrt(u) + tmp[n + i] * Math.sqrt(1 - u)) * norm, -1, 1);
    }
    this.noiseBufs[color] = buf;
    return buf;
  }

  /** A looping noise source (not started). Start it with a random offset via `startNoise`. */
  noiseSrc(color: NoiseColor): AudioBufferSourceNode {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise(color);
    src.loop = true;
    return src;
  }

  startNoise(src: AudioBufferSourceNode, t: number): void {
    const dur = src.buffer ? src.buffer.duration : 1;
    src.start(t, this.rand() * (dur - 0.1));
  }

  /**
   * Karplus-Strong plucked string, rendered once per (semitone, brightness bucket) and cached.
   * Returns the buffer and its true fundamental so callers can fine-tune with playbackRate.
   */
  pluckBuf(midi: number, bright: number): { buf: AudioBuffer; f0: number } {
    const bucket = bright > 0.66 ? 2 : bright > 0.33 ? 1 : 0;
    const m = clamp(Math.round(midi), 24, 108);
    const key = m + ':' + bucket;
    const hit = this.plucks.get(key);
    if (hit) {
      // refresh LRU position
      this.plucks.delete(key);
      this.plucks.set(key, hit);
      return hit;
    }
    const sr = this.sr;
    const f = hz(m);
    const N = Math.max(2, Math.round(sr / f - 0.5));
    const f0 = sr / (N + 0.5);
    const t60 = clamp(2.6 * Math.pow(200 / f, 0.45), 0.7, 3.6);
    const dur = Math.min(2.4, t60 * 0.85);
    const len = Math.floor(sr * dur);
    const buf = this.ctx.createBuffer(1, len, sr);
    const y = buf.getChannelData(0);
    const rnd = mulberry32(7919 * m + bucket);
    // excitation: one period of noise, softened for darker plucks, with a pick-position comb
    const ex = new Float32Array(N);
    for (let i = 0; i < N; i++) ex[i] = rnd() * 2 - 1;
    const passes = bucket === 2 ? 0 : bucket === 1 ? 2 : 5;
    for (let p = 0; p < passes; p++) {
      let prev = ex[N - 1];
      for (let i = 0; i < N; i++) {
        const cur = ex[i];
        ex[i] = 0.5 * (cur + prev);
        prev = cur;
      }
    }
    const pick = Math.max(1, Math.round(N * 0.17));
    const ex2 = new Float32Array(N);
    let mean = 0;
    for (let i = 0; i < N; i++) {
      ex2[i] = ex[i] - 0.55 * ex[(i - pick + N) % N];
      mean += ex2[i];
    }
    mean /= N;
    for (let i = 0; i < N && i < len; i++) y[i] = ex2[i] - mean;
    const loss = Math.pow(10, (-3 * N) / (sr * t60));
    for (let i = N; i < len; i++) y[i] = loss * 0.5 * (y[i - N] + (i - N - 1 >= 0 ? y[i - N - 1] : 0));
    // gentle onset (2 ms) so the pluck has a soft fingertip rather than a digital edge; fade tail
    const on = Math.floor(sr * 0.002);
    for (let i = 0; i < on && i < len; i++) y[i] *= i / on;
    const fade = Math.floor(len * 0.25);
    for (let i = 0; i < fade; i++) {
      const u = i / fade;
      y[len - fade + i] *= (1 - u) * (1 - u);
    }
    let peak = 1e-6;
    for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(y[i]));
    const sc = 0.9 / peak;
    for (let i = 0; i < len; i++) y[i] *= sc;
    const out = { buf, f0 };
    this.plucks.set(key, out);
    if (this.plucks.size > 72) {
      const first = this.plucks.keys().next();
      if (!first.done) this.plucks.delete(first.value);
    }
    return out;
  }

  /** LRU cache (bounded by total samples) for pre-rendered struck sounds. */
  private struck(key: string, make: () => Float32Array): AudioBuffer {
    const hit = this.struckCache.get(key);
    if (hit) {
      this.struckCache.delete(key);
      this.struckCache.set(key, hit);
      return hit;
    }
    const data = make();
    const buf = this.ctx.createBuffer(1, data.length, this.sr);
    buf.getChannelData(0).set(data);
    this.struckCache.set(key, buf);
    this.struckSamples += data.length;
    while (this.struckSamples > STRUCK_BUDGET && this.struckCache.size > 1) {
      const first = this.struckCache.entries().next();
      if (first.done) break;
      this.struckSamples -= first.value[1].length;
      this.struckCache.delete(first.value[0]);
    }
    return buf;
  }

  /**
   * A struck object (a few damped modes + a contact click), rendered once per
   * (material, quarter-octave, decay step, brightness step, variant) and re-pitched on playback.
   * One buffer source instead of a dozen oscillators: debris and rattles stay cheap.
   */
  knockBuf(m: Material, f: number, d: number, bright: number): { buf: AudioBuffer; rate: number } {
    const M = MATERIALS[m];
    const fb = Math.pow(2, Math.round(Math.log2(clamp(f, 30, 12000)) * 4) / 4);
    const dq = quantStep(d, 0.012);
    const brq = Math.round(clamp(bright, 0.25, 1.5) * 4) / 4;
    const variant = Math.floor(this.rand() * 3) % 3;
    const key = `k|${m}|${fb.toFixed(1)}|${dq.toFixed(4)}|${brq}|${variant}`;
    const sr = this.sr;
    const buf = this.struck(key, () => {
      const rnd = mulberry32(hashStr(key));
      const c = M.click;
      const len = Math.floor(sr * (Math.max(dq, c.d) + 0.03));
      const y = new Float32Array(len);
      for (let i = 0; i < M.ratios.length; i++) {
        const fi = fb * M.ratios[i] * (0.985 + 0.03 * rnd());
        if (fi > 14000) continue;
        const amp = M.gains[i] * (i === 0 ? 1 : Math.pow(brq, i * 0.8));
        addDamped(y, sr, fi, amp, 0.001, Math.max(0.012, dq * M.decs[i]));
      }
      // contact click: a short burst of filtered noise
      const cf = clamp(c.f * brq, 60, 16000);
      const w0 = (2 * Math.PI * cf) / sr, al = Math.sin(w0) / (2 * c.q), cs = Math.cos(w0), a0 = 1 + al;
      const b0 = c.lp ? (1 - cs) / 2 / a0 : al / a0, b1 = c.lp ? (1 - cs) / a0 : 0, b2 = c.lp ? (1 - cs) / 2 / a0 : -al / a0;
      const a1 = (-2 * cs) / a0, a2 = (1 - al) / a0;
      let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
      const cn = Math.min(len, Math.floor(sr * (c.d + 0.02)));
      const cg = c.g * brq * 0.3; // noise buffers sit at 0.3 RMS
      for (let i = 0; i < cn; i++) {
        const x = (rnd() * 2 - 1) * 1.732;
        const v = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
        x2 = x1; x1 = x; y2 = y1; y1 = v;
        y[i] += v * cg * expEnv(i / sr, 0.0006, c.d);
      }
      return y;
    });
    return { buf, rate: f / fb };
  }

  /** Additive bell / chime / glass / bowl, pre-rendered per (kind, quarter-octave, decay step). */
  bellBuf(kind: BellKind, f: number, d: number): { buf: AudioBuffer; rate: number } {
    const parts = BELLS[kind];
    const fb = Math.pow(2, Math.round(Math.log2(clamp(f, 30, 12000)) * 4) / 4);
    const dq = quantStep(d, 0.03);
    const key = `b|${kind}|${fb.toFixed(1)}|${dq.toFixed(3)}`;
    const sr = this.sr;
    const buf = this.struck(key, () => {
      let longest = 0;
      for (const p of parts) longest = Math.max(longest, p[2]);
      const y = new Float32Array(Math.floor(sr * (Math.min(4, dq * longest) + 0.03)));
      for (const [ratio, gain, dec] of parts) {
        if (fb * ratio > 13500) continue;
        addDamped(y, sr, fb * ratio, gain, 0.002, Math.max(0.03, dq * dec));
      }
      return y;
    });
    return { buf, rate: f / fb };
  }

  /** Generated stereo impulse response: sparse early reflections + a darkening diffuse tail. */
  reverbIR(kind: 'open' | 'crypt'): AudioBuffer {
    const sr = this.sr;
    const P = kind === 'open'
      ? { dur: 1.7, t60: 1.25, pre: 0.012, bright: 7000, dark: 1600, early: 7, earlyGain: 0.5 }
      : { dur: 4.2, t60: 3.7, pre: 0.028, bright: 4200, dark: 520, early: 11, earlyGain: 0.75 };
    const len = Math.floor(sr * P.dur);
    const buf = this.ctx.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      const rnd = mulberry32((kind === 'open' ? 5000 : 9000) + ch * 77);
      const pre = Math.floor(sr * P.pre);
      let lp = 0;
      for (let i = pre; i < len; i++) {
        const t = (i - pre) / sr;
        const env = Math.exp((-6.91 * t) / P.t60) * Math.min(1, t / 0.02);
        const fc = P.dark + (P.bright - P.dark) * Math.exp(-t / (P.t60 * 0.33));
        const a = 1 - Math.exp((-2 * Math.PI * fc) / sr);
        lp += a * ((rnd() * 2 - 1) - lp);
        d[i] = lp * env;
      }
      for (let e = 0; e < P.early; e++) {
        const t = P.pre + 0.004 + rnd() * (kind === 'open' ? 0.05 : 0.11);
        const i = Math.floor(t * sr);
        if (i < len) d[i] += (rnd() > 0.5 ? 1 : -1) * P.earlyGain * (1 - e / (P.early + 2)) * 0.6;
      }
      // fade the last 8% to exact zero
      const fade = Math.floor(len * 0.08);
      for (let i = 0; i < fade; i++) d[len - fade + i] *= 1 - i / fade;
    }
    return buf;
  }

  /**
   * Run a recipe into a fresh sub-mix (gain [→ pan] → dest.dry, plus a reverb send), and register the
   * sub-mix for disconnection once the recipe's last source has stopped.
   */
  spawn(
    dest: Dest,
    t: number,
    o: { gain: number; pan?: number; wet?: number; s?: number; pitch?: number; via?: AudioNode },
    fn: (v: V) => void,
  ): Spawned {
    const ctx = this.ctx;
    const out = ctx.createGain();
    out.gain.value = o.gain;
    const nodes: AudioNode[] = [out];
    let tail: AudioNode = out;
    if (o.via) {
      tail.connect(o.via);
      tail = o.via;
      nodes.push(o.via);
    } else if (o.pan !== undefined && Math.abs(o.pan) > 0.01) {
      const p = ctx.createStereoPanner();
      p.pan.value = clamp(o.pan, -1, 1);
      tail.connect(p);
      tail = p;
      nodes.push(p);
    }
    tail.connect(dest.dry);
    if (o.wet && o.wet > 0) {
      // the send is taken after pan / via, so distance filtering and placement carry into the reverb
      const w = ctx.createGain();
      w.gain.value = o.wet;
      tail.connect(w);
      w.connect(dest.wet);
      nodes.push(w);
    }
    const v = new V(this, out, t, o.s ?? 0.8, o.pitch ?? 1);
    fn(v);
    const end = Math.max(v.end, t) + 0.08;
    this.reapList.push({ nodes, end });
    return { out, end, srcs: v.srcs };
  }

  /** Register arbitrary nodes for disconnection at `end`. */
  reap(nodes: AudioNode[], end: number): void {
    this.reapList.push({ nodes, end });
  }

  /** Disconnect sub-mixes whose sources have finished. Cheap; call a few times a second. */
  sweep(now: number): number {
    const list = this.reapList;
    let w = 0;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (e.end < now) {
        for (const n of e.nodes) {
          try { n.disconnect(); } catch { /* already gone */ }
        }
      } else {
        list[w++] = e;
      }
    }
    list.length = w;
    return w;
  }

  get pending(): number {
    return this.reapList.length;
  }

  get pluckCacheSize(): number {
    return this.plucks.size;
  }
}

/**
 * A voice builder: all times are relative to `t0`, all frequencies are multiplied by `pitch`,
 * and `end` tracks when the last source stops.
 */
export class V {
  end: number;
  /** every source this voice has started (so the voice can be cut); null = not tracked (long-lived strips) */
  srcs: AudioScheduledSourceNode[];
  private track: boolean;

  constructor(
    readonly k: Kit,
    readonly out: AudioNode,
    readonly t0: number,
    /** strength 0..1 */
    readonly s: number = 0.8,
    readonly pitch: number = 1,
    track = true,
  ) {
    this.end = t0;
    this.srcs = [];
    this.track = track;
  }

  private own(src: AudioScheduledSourceNode): void {
    if (this.track) this.srcs.push(src);
  }

  r(a = 0, b = 1): number {
    return this.k.r(a, b);
  }

  private mark(t: number): void {
    if (t > this.end) this.end = t;
  }

  private env(p: AudioParam, t: number, peak: number, a: number, h: number, d: number, lin?: boolean): number {
    const pk = Math.max(1e-5, peak);
    p.setValueAtTime(0, t);
    p.linearRampToValueAtTime(pk, t + a);
    if (h > 0) p.setValueAtTime(pk, t + a + h);
    if (lin) {
      p.linearRampToValueAtTime(0, t + a + h + d);
      return t + a + h + d + 0.005;
    }
    p.exponentialRampToValueAtTime(pk * 0.001, t + a + h + d);
    p.linearRampToValueAtTime(0, t + a + h + d + 0.012);
    return t + a + h + d + 0.02;
  }

  private route(node: AudioNode, pan?: number): void {
    if (pan !== undefined && Math.abs(pan) > 0.01) {
      const p = this.k.ctx.createStereoPanner();
      p.pan.value = clamp(pan, -1, 1);
      node.connect(p);
      p.connect(this.out);
    } else {
      node.connect(this.out);
    }
  }

  private tremolo(input: AudioNode, t: number, end: number, rate: number, depth: number): AudioNode {
    const ctx = this.k.ctx;
    const g = ctx.createGain();
    g.gain.value = 1 - depth / 2;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = rate * this.r(0.92, 1.08);
    const lg = ctx.createGain();
    lg.gain.value = depth / 2;
    lfo.connect(lg);
    lg.connect(g.gain);
    lfo.start(t);
    lfo.stop(end);
    this.own(lfo);
    input.connect(g);
    return g;
  }

  tone(dt: number, o: ToneO): void {
    const ctx = this.k.ctx;
    const t = this.t0 + Math.max(0, dt);
    const a = o.a ?? 0.005, h = o.h ?? 0, d = o.d;
    const osc = ctx.createOscillator();
    osc.type = o.type ?? 'sine';
    const f = Math.max(8, o.f * this.pitch);
    osc.frequency.setValueAtTime(f, t);
    if (o.f2 !== undefined) osc.frequency.exponentialRampToValueAtTime(Math.max(8, o.f2 * this.pitch), t + (o.ft ?? a + h + d));
    if (o.det) osc.detune.value = o.det;
    const g = ctx.createGain();
    const end = this.env(g.gain, t, o.g, a, h, d, o.lin);
    if (o.vib) {
      const lfo = ctx.createOscillator();
      lfo.frequency.value = o.vibRate ?? 5.5;
      const lg = ctx.createGain();
      lg.gain.value = o.vib;
      lfo.connect(lg);
      lg.connect(osc.detune);
      lfo.start(t);
      lfo.stop(end);
      this.own(lfo);
    }
    let node: AudioNode = osc;
    if (o.lp) {
      const fl = ctx.createBiquadFilter();
      fl.type = 'lowpass';
      fl.Q.value = o.q ?? 0.7;
      fl.frequency.setValueAtTime(o.lp, t);
      if (o.lp2) fl.frequency.exponentialRampToValueAtTime(o.lp2, t + a + h + d);
      node.connect(fl);
      node = fl;
    }
    node.connect(g);
    node = g;
    if (o.trem) node = this.tremolo(node, t, end, o.trem, o.tremDepth ?? 0.5);
    this.route(node, o.pan);
    osc.start(t);
    osc.stop(end);
    this.own(osc);
    this.mark(end);
  }

  nz(dt: number, o: NzO): void {
    const ctx = this.k.ctx;
    const t = this.t0 + Math.max(0, dt);
    const a = o.a ?? 0.003, h = o.h ?? 0, d = o.d;
    const src = this.k.noiseSrc(o.c ?? 'w');
    const g = ctx.createGain();
    const end = this.env(g.gain, t, o.g, a, h, d, o.lin);
    let node: AudioNode = src;
    if (o.hp) {
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = o.hp;
      hp.Q.value = 0.5;
      node.connect(hp);
      node = hp;
    }
    if (o.f) {
      const fl = ctx.createBiquadFilter();
      fl.type = o.ft ?? 'bandpass';
      fl.Q.value = o.q ?? 1;
      const p = this.pitch;
      fl.frequency.setValueAtTime(clamp(o.f * p, 20, 18000), t);
      if (o.fm !== undefined) fl.frequency.exponentialRampToValueAtTime(clamp(o.fm * p, 20, 18000), t + a);
      if (o.f2 !== undefined) fl.frequency.exponentialRampToValueAtTime(clamp(o.f2 * p, 20, 18000), t + a + h + d);
      node.connect(fl);
      node = fl;
    }
    node.connect(g);
    node = g;
    if (o.trem) node = this.tremolo(node, t, end, o.trem, o.tremDepth ?? 0.5);
    this.route(node, o.pan);
    this.k.startNoise(src, t);
    src.stop(end);
    this.own(src);
    this.mark(end);
  }

  /** Karplus-Strong pluck. `d` damps the string after that many seconds (a muted / stopped note). */
  pluck(dt: number, o: { f: number; g: number; bright?: number; d?: number; pan?: number }): void {
    const ctx = this.k.ctx;
    const t = this.t0 + Math.max(0, dt);
    const f = o.f * this.pitch;
    const midi = 69 + 12 * Math.log2(f / 440);
    const { buf, f0 } = this.k.pluckBuf(midi, o.bright ?? 0.5);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const rate = f / f0;
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.setValueAtTime(Math.max(1e-5, o.g), t);
    const natural = buf.duration / rate;
    let end = t + natural;
    if (o.d !== undefined && o.d < natural - 0.1) {
      g.gain.setTargetAtTime(0, t + o.d, 0.035);
      end = t + o.d + 0.25;
      g.gain.setValueAtTime(0, end - 0.004);
    }
    src.connect(g);
    this.route(g, o.pan);
    src.start(t);
    src.stop(end);
    this.own(src);
    this.mark(end);
  }

  /** Additive bell / chime / glass (pre-rendered). `d` is the -60 dB time of the fundamental. */
  bell(dt: number, o: { f: number; g: number; d: number; k?: BellKind; pan?: number }): void {
    const f = clamp(o.f * this.pitch, 30, 12000);
    const { buf, rate } = this.k.bellBuf(o.k ?? 'bell', f, o.d);
    this.playBuf(dt, buf, rate, o.g, o.pan);
  }

  private playBuf(dt: number, buf: AudioBuffer, rate: number, gain: number, pan?: number): void {
    const ctx = this.k.ctx;
    const t = this.t0 + Math.max(0, dt);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.value = gain;
    src.connect(g);
    this.route(g, pan);
    const end = t + buf.duration / rate + 0.01;
    src.start(t);
    src.stop(end);
    this.own(src);
    this.mark(end);
  }

  /** Two-operator FM bell — a cheaper bell for music lines. */
  fmBell(dt: number, o: { f: number; g: number; d: number; ratio?: number; idx?: number; pan?: number }): void {
    const ctx = this.k.ctx;
    const t = this.t0 + Math.max(0, dt);
    const f = o.f * this.pitch;
    const car = ctx.createOscillator();
    car.frequency.value = f;
    const mod = ctx.createOscillator();
    mod.frequency.value = f * (o.ratio ?? 3.5);
    const mg = ctx.createGain();
    const depth = f * (o.idx ?? 1.6);
    mg.gain.setValueAtTime(depth, t);
    mg.gain.exponentialRampToValueAtTime(Math.max(0.01, depth * 0.02), t + o.d * 0.6);
    mod.connect(mg);
    mg.connect(car.frequency);
    const g = ctx.createGain();
    const end = this.env(g.gain, t, o.g, 0.003, 0, o.d);
    car.connect(g);
    this.route(g, o.pan);
    car.start(t);
    mod.start(t);
    car.stop(end);
    mod.stop(end);
    this.own(car);
    this.own(mod);
    this.mark(end);
  }

  /** A struck object: a few damped modes plus a contact click, coloured by material (pre-rendered). */
  knock(dt: number, o: { m: Material; f: number; g: number; d?: number; bright?: number; pan?: number }): void {
    const f = clamp(o.f * this.pitch, 30, 12000);
    const { buf, rate } = this.k.knockBuf(o.m, f, o.d ?? MATERIALS[o.m].d, o.bright ?? 1);
    this.playBuf(dt, buf, rate, o.g, o.pan);
  }

  /** Formant "voice": a buzzy source through parallel band-passes (creatures, choir, stylised speech). */
  vox(dt: number, o: VoxO): void {
    const ctx = this.k.ctx;
    const t = this.t0 + Math.max(0, dt);
    const a = o.a ?? 0.02;
    const d = o.d;
    const end = t + a + d + 0.03;
    const osc = ctx.createOscillator();
    osc.type = o.type ?? 'sawtooth';
    const p = this.pitch;
    osc.frequency.setValueAtTime(Math.max(8, o.f * p), t);
    if (o.fm !== undefined) osc.frequency.exponentialRampToValueAtTime(Math.max(8, o.fm * p), t + a + d * 0.3);
    if (o.f2 !== undefined) osc.frequency.exponentialRampToValueAtTime(Math.max(8, o.f2 * p), t + a + d);
    const addLfo = (rate: number, cents: number, type: OscillatorType): void => {
      const lfo = ctx.createOscillator();
      lfo.type = type;
      lfo.frequency.value = rate;
      const lg = ctx.createGain();
      lg.gain.value = cents;
      lfo.connect(lg);
      lg.connect(osc.detune);
      lfo.start(t);
      lfo.stop(end);
      this.own(lfo);
    };
    if (o.jit) addLfo(o.jit * this.r(0.9, 1.1), o.jitDepth ?? 40, 'triangle');
    if (o.vib) addLfo(o.vibRate ?? 5.5, o.vib, 'sine');
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(Math.max(1e-5, o.g), t + a);
    g.gain.setTargetAtTime(0, t + a + d * 0.35, d * 0.22);
    g.gain.linearRampToValueAtTime(0, end - 0.005);
    for (const [ff, q, fg] of o.forms) {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = ff;
      bp.Q.value = q;
      const bg = ctx.createGain();
      bg.gain.value = fg;
      osc.connect(bp);
      bp.connect(bg);
      bg.connect(g);
    }
    this.route(g, o.pan);
    osc.start(t);
    osc.stop(end);
    this.own(osc);
    this.mark(end);
  }

  /** Stick-slip creak (bow limbs, hinges, ice): a slow pulse train ringing two narrow resonances. */
  creak(dt: number, o: { f: number; fm?: number; f2: number; d: number; g: number; bp: number; bp2?: number; q?: number; pan?: number }): void {
    const ctx = this.k.ctx;
    const t = this.t0 + Math.max(0, dt);
    const end = t + o.d + 0.03;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(o.f, t);
    if (o.fm !== undefined) osc.frequency.exponentialRampToValueAtTime(o.fm, t + o.d * 0.45);
    osc.frequency.exponentialRampToValueAtTime(o.f2, t + o.d);
    // irregular slips
    const lfo = ctx.createOscillator();
    lfo.type = 'triangle';
    lfo.frequency.value = this.r(5, 9);
    const lg = ctx.createGain();
    lg.gain.value = 180;
    lfo.connect(lg);
    lg.connect(osc.detune);
    lfo.start(t);
    lfo.stop(end);
    this.own(lfo);
    this.own(osc);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(Math.max(1e-5, o.g), t + Math.min(0.05, o.d * 0.2));
    g.gain.setValueAtTime(Math.max(1e-5, o.g), t + o.d * 0.7);
    g.gain.linearRampToValueAtTime(0, t + o.d);
    const q = o.q ?? 8;
    for (const [ff, gg] of [[o.bp, 1], [o.bp2 ?? o.bp * 1.9, 0.6]] as Array<[number, number]>) {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = ff * this.pitch;
      bp.Q.value = q;
      const bg = ctx.createGain();
      bg.gain.value = gg;
      osc.connect(bp);
      bp.connect(bg);
      bg.connect(g);
    }
    this.route(g, o.pan);
    osc.start(t);
    osc.stop(end);
    this.mark(end);
  }

  /** Hand percussion: frame-drum "dum" / "tek" / ghost "tap", a heavy low drum, and a rim tick. */
  drum(dt: number, o: { k: DrumKind; g: number; pan?: number }): void {
    const g = o.g;
    const p = this.r(0.97, 1.03);
    switch (o.k) {
      case 'dum':
        this.tone(dt, { f: 130 * p, f2: 74 * p, ft: 0.09, g: g * 0.85, a: 0.002, d: 0.3, pan: o.pan });
        this.tone(dt, { f: 262 * p, f2: 170 * p, ft: 0.06, g: g * 0.28, a: 0.001, d: 0.12, pan: o.pan });
        this.nz(dt, { c: 'p', g: g * 0.45, a: 0.001, d: 0.05, ft: 'lowpass', f: 1400, pan: o.pan });
        break;
      case 'tek':
        this.nz(dt, { g: g * 0.5, a: 0.0008, d: 0.05, f: 2300 * p, q: 1.3, pan: o.pan });
        this.tone(dt, { f: 540 * p, f2: 400 * p, g: g * 0.3, a: 0.001, d: 0.06, pan: o.pan });
        break;
      case 'tap':
        this.nz(dt, { c: 'p', g: g * 0.4, a: 0.001, d: 0.03, f: 1500 * p, q: 1.2, pan: o.pan });
        this.tone(dt, { f: 320 * p, g: g * 0.15, a: 0.001, d: 0.04, pan: o.pan });
        break;
      case 'low':
        this.tone(dt, { f: 94 * p, f2: 48 * p, ft: 0.16, g: g * 0.9, a: 0.003, d: 0.55, pan: o.pan });
        this.tone(dt, { f: 190 * p, f2: 108 * p, ft: 0.08, g: g * 0.32, a: 0.002, d: 0.2, pan: o.pan });
        this.nz(dt, { c: 'p', g: g * 0.5, a: 0.002, d: 0.08, ft: 'lowpass', f: 900, pan: o.pan });
        break;
      case 'rim':
        this.knock(dt, { m: 'wood', f: 880 * p, g: g * 0.5, d: 0.03, pan: o.pan });
        break;
    }
  }
}
