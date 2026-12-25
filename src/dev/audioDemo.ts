/**
 * Audio audition + verification page (dev/audio.html).
 *
 * Humans: click to audition every SFX / ambience / music track / voice.
 * Machines: `window.__audio.*` renders everything through OfflineAudioContexts and measures it
 * (see tools-free usage in docs: the headless verifier calls these functions through Playwright).
 */
import { AudioEngine, SFX_NAMES, SPEAKER_NAMES, type AmbiencePreset, type MusicTrack, type SfxName } from '../audio';
import { AudioGraph, type SfxOptions } from '../audio/graph';
import { SFX, SFX_ROLES } from '../audio/sfx';
import { SFX_TRIM } from '../audio/sfxTrim';
import { mulberry32 } from '../audio/kit';
import { AMBIENCE, ambienceDebug } from '../audio/ambience';
import { musicDebug, TRACKS as TRACK_DEFS } from '../audio/music';

const SR = 44100;
const AMBIENCES: AmbiencePreset[] = ['title', 'village_day', 'village_dusk', 'village_festival', 'forest', 'crypt', 'crypt_boss'];
const TRACKS: MusicTrack[] = ['title', 'village', 'forest', 'crypt', 'combat', 'boss', 'victory', 'festival'];

// ───────────────────────────────────────── analysis ─────────────────────────────────────────

interface Biquad { b0: number; b1: number; b2: number; a1: number; a2: number }

function kWeighting(sr: number): Biquad[] {
  const shelf = (): Biquad => {
    const f0 = 1681.974450955533, G = 3.999843853973347, Q = 0.7071752369554196;
    const A = Math.pow(10, G / 40), w0 = (2 * Math.PI * f0) / sr, al = Math.sin(w0) / (2 * Q), c = Math.cos(w0), sq = 2 * Math.sqrt(A) * al;
    const a0 = A + 1 - (A - 1) * c + sq;
    return {
      b0: (A * (A + 1 + (A - 1) * c + sq)) / a0, b1: (-2 * A * (A - 1 + (A + 1) * c)) / a0, b2: (A * (A + 1 + (A - 1) * c - sq)) / a0,
      a1: (2 * (A - 1 - (A + 1) * c)) / a0, a2: (A + 1 - (A - 1) * c - sq) / a0,
    };
  };
  const hp = (): Biquad => {
    const f0 = 38.13547087602444, Q = 0.5003270373238773;
    const w0 = (2 * Math.PI * f0) / sr, al = Math.sin(w0) / (2 * Q), c = Math.cos(w0), a0 = 1 + al;
    return { b0: (1 + c) / 2 / a0, b1: -(1 + c) / a0, b2: (1 + c) / 2 / a0, a1: (-2 * c) / a0, a2: (1 - al) / a0 };
  };
  return [shelf(), hp()];
}

function filt(x: Float32Array, q: Biquad): Float32Array {
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = q.b0 * x[i] + q.b1 * x1 + q.b2 * x2 - q.a1 * y1 - q.a2 * y2;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v;
  }
  return y;
}

/** 4th-order high-pass at 200 Hz: roughly what a laptop / phone speaker leaves of a sound. */
function smallSpeaker(x: Float32Array, sr: number): Float32Array {
  const w0 = (2 * Math.PI * 200) / sr, al = Math.sin(w0) / (2 * Math.SQRT1_2), c = Math.cos(w0), a0 = 1 + al;
  const q: Biquad = { b0: (1 + c) / 2 / a0, b1: -(1 + c) / a0, b2: (1 + c) / 2 / a0, a1: (-2 * c) / a0, a2: (1 - al) / a0 };
  return filt(filt(x, q), q);
}

/** K-weighted mean-square per window (summed over channels) → loudness in LUFS-like dB. */
function loudnessWindows(chsIn: Float32Array[], sr: number, winSec: number, hopSec: number, small = false): number[] {
  const kw = kWeighting(sr);
  const chs = small ? chsIn.map((c) => smallSpeaker(c, sr)) : chsIn;
  const w = chs.map((c) => filt(filt(c, kw[0]), kw[1]));
  const win = Math.max(1, Math.floor(winSec * sr)), hop = Math.max(1, Math.floor(hopSec * sr));
  const out: number[] = [];
  for (let s = 0; s + win <= w[0].length; s += hop) {
    let ms = 0;
    for (const c of w) {
      let e = 0;
      for (let i = s; i < s + win; i++) e += c[i] * c[i];
      ms += e / win;
    }
    out.push(-0.691 + 10 * Math.log10(ms + 1e-12));
  }
  return out;
}

function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ur = re[i + k], ui = im[i + k];
        const vr = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci;
        const vi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k] = ur + vr; im[i + k] = ui + vi;
        re[i + k + len / 2] = ur - vr; im[i + k + len / 2] = ui - vi;
        const nr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = nr;
      }
    }
  }
}

/** Power-weighted spectral centroid (Hz), Welch-averaged over the given range. */
function centroid(x: Float32Array, sr: number, from: number, to: number): number {
  const N = 4096;
  const re = new Float64Array(N), im = new Float64Array(N);
  const acc = new Float64Array(N / 2);
  let frames = 0;
  for (let s = from; s + N <= Math.max(to, from + N) && s + N <= x.length; s += N / 2) {
    for (let i = 0; i < N; i++) {
      re[i] = x[s + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
      im[i] = 0;
    }
    fft(re, im);
    for (let i = 1; i < N / 2; i++) acc[i] += re[i] * re[i] + im[i] * im[i];
    frames++;
  }
  if (!frames) return 0;
  let num = 0, den = 0;
  for (let i = 1; i < N / 2; i++) {
    num += ((i * sr) / N) * acc[i];
    den += acc[i];
  }
  return den > 0 ? num / den : 0;
}

export interface Stats {
  dur: number;
  peak: number;
  rms: number;
  /** max momentary loudness (100 ms windows), K-weighted dB */
  loud: number;
  /** the same after a 200 Hz high-pass (what survives on small speakers) */
  loudSmall: number;
  centroid: number;
  dc: number;
  endSilent: boolean;
  nan: boolean;
  /** largest level drop between adjacent 3 ms frames while still above -40 dBFS (dB) — a cut-off detector */
  maxDrop: number;
  startsClean: boolean;
}

function analyse(buf: AudioBuffer, t0 = 0): Stats {
  const L = buf.getChannelData(0), R = buf.numberOfChannels > 1 ? buf.getChannelData(1) : L;
  const n = L.length;
  const mono = new Float32Array(n);
  let peak = 0, nan = false, sum = 0, dc = 0;
  for (let i = 0; i < n; i++) {
    const l = L[i], r = R[i];
    if (!isFinite(l) || !isFinite(r)) nan = true;
    const a = Math.max(Math.abs(l), Math.abs(r));
    if (a > peak) peak = a;
    mono[i] = 0.5 * (l + r);
  }
  const s0 = Math.floor(t0 * SR);
  let last = s0;
  for (let i = n - 1; i >= s0; i--) {
    if (Math.abs(L[i]) > 1e-3 || Math.abs(R[i]) > 1e-3) { last = i; break; }
  }
  const active = Math.max(1, last - s0);
  for (let i = s0; i <= last; i++) {
    sum += 0.5 * (L[i] * L[i] + R[i] * R[i]);
    dc += mono[i];
  }
  let tail = 0;
  const tailN = Math.floor(0.1 * SR);
  for (let i = n - tailN; i < n; i++) tail += mono[i] * mono[i];
  const endSilent = Math.sqrt(tail / tailN) < 1e-4 && Math.abs(L[n - 1]) < 1e-4;
  // cut-off detector
  const fr = Math.floor(0.003 * SR);
  let prev = -200, maxDrop = 0;
  for (let s = s0; s + fr <= n; s += fr) {
    let e = 0;
    for (let i = s; i < s + fr; i++) e += mono[i] * mono[i];
    const db = 10 * Math.log10(e / fr + 1e-20);
    if (prev > -40 && prev - db > maxDrop) maxDrop = prev - db;
    prev = db;
  }
  const lw = loudnessWindows([L, R], SR, 0.1, 0.025);
  let loud = -120;
  for (const v of lw) if (v > loud) loud = v;
  let loudSmall = -120;
  for (const v of loudnessWindows([L, R], SR, 0.1, 0.025, true)) if (v > loudSmall) loudSmall = v;
  let startsClean = true;
  for (let i = 0; i < Math.min(n, Math.max(1, s0 - 64)); i++) if (Math.abs(mono[i]) > 1e-4) startsClean = false;
  return {
    dur: active / SR, peak, rms: Math.sqrt(sum / active), loud, loudSmall, centroid: centroid(mono, SR, s0, last), dc: dc / active,
    endSilent, nan, maxDrop, startsClean,
  };
}

// ───────────────────────────────────────── offline renders ─────────────────────────────────────────

async function renderSfxBuffer(name: SfxName, opts: SfxOptions, seed: number, extra: { trims?: Partial<Record<string, number>>; reverb?: boolean; len?: number } = {}): Promise<AudioBuffer> {
  const len = extra.len ?? 5;
  const ctx = new OfflineAudioContext(2, Math.floor(SR * len), SR);
  const g = new AudioGraph(ctx, { rand: mulberry32(seed), trims: extra.trims, reverb: extra.reverb });
  g.sfx(name, opts, 0.05);
  return ctx.startRendering();
}

async function renderSfx(name: SfxName, opts: SfxOptions = {}, seed = 1, extra: { trims?: Partial<Record<string, number>>; reverb?: boolean } = {}): Promise<Stats> {
  return analyse(await renderSfxBuffer(name, opts, seed, extra), 0.05);
}

interface SfxRow extends Stats {
  name: string;
  role: string;
  target: number;
  trim: number;
  dryMaxDrop: number;
  ok: boolean;
  issues: string[];
}

/** Measure every SFX (3 seeds each: mean loudness, worst peak) with the current trims. */
async function measureAll(trims?: Partial<Record<string, number>>, names: readonly SfxName[] = SFX_NAMES): Promise<SfxRow[]> {
  const rows: SfxRow[] = [];
  for (const name of names) {
    const role = SFX[name].role;
    const R = SFX_ROLES[role];
    const runs: Stats[] = [];
    for (const seed of [11, 23, 37]) runs.push(await renderSfx(name, {}, seed, { trims }));
    const dry = await renderSfx(name, {}, 11, { trims, reverb: false });
    const a = runs[0];
    const loud = 10 * Math.log10(runs.reduce((s, r) => s + Math.pow(10, r.loud / 10), 0) / runs.length);
    const loudSmall = 10 * Math.log10(runs.reduce((s, r) => s + Math.pow(10, r.loudSmall / 10), 0) / runs.length);
    const peak = Math.max(...runs.map((r) => r.peak));
    const issues: string[] = [];
    if (runs.some((r) => r.nan)) issues.push('NaN');
    if (peak > 0.98) issues.push('clips');
    if (!runs.every((r) => r.endSilent)) issues.push('tail not silent');
    if (dry.maxDrop > 40) issues.push('abrupt cut (' + dry.maxDrop.toFixed(0) + ' dB)');
    if (Math.abs(a.dc) > 0.01) issues.push('DC');
    if (!runs.every((r) => r.startsClean)) issues.push('pre-roll not silent');
    if (peak < 0.003) issues.push('inaudible');
    if (Math.abs(loud - R.lufs) > 2.5 && peak < R.peak * 0.97) issues.push('off target ' + (loud - R.lufs).toFixed(1) + ' dB');
    if (peak > R.peak * 1.12) issues.push('peak over role cap');
    if (loud - loudSmall > 9) issues.push('mostly sub-bass (' + (loud - loudSmall).toFixed(0) + ' dB lost on small speakers)');
    rows.push({
      ...a, loud, loudSmall, peak, name, role, target: R.lufs, trim: trims?.[name] ?? SFX_TRIM[name] ?? 1, dryMaxDrop: dry.maxDrop,
      rms: runs.reduce((s, r) => s + r.rms, 0) / runs.length, ok: issues.length === 0, issues,
    });
  }
  return rows;
}

/** Iteratively find per-sound gains that put each SFX on its role's loudness target (peak-capped). */
async function calibrate(iterations = 4): Promise<Record<string, number>> {
  const trims: Record<string, number> = {};
  for (const n of SFX_NAMES) trims[n] = 1;
  for (let it = 0; it < iterations; it++) {
    const rows = await measureAll(trims);
    for (const r of rows) {
      const R = SFX_ROLES[SFX[r.name as SfxName].role];
      let k = Math.pow(10, (R.lufs - r.loud) / 20);
      if (r.peak * k > R.peak) k = R.peak / r.peak;
      trims[r.name] = Math.min(8, Math.max(0.02, trims[r.name] * k));
    }
  }
  for (const n of SFX_NAMES) trims[n] = Math.round(trims[n] * 1000) / 1000;
  return trims;
}

interface BedStats {
  name: string;
  seconds: number;
  peak: number;
  rms: number;
  /** integrated (ungated) K-weighted loudness, and short-term (3 s) min / max */
  lufs: number;
  /** integrated loudness after a 200 Hz high-pass */
  lufsSmall: number;
  stMin: number;
  stMax: number;
  centroid: number;
  dc: number;
  nan: boolean;
  /** longest stretch (s) below -66 dBFS RMS (0.25 s windows), ignoring the first 0.5 s */
  longestGap: number;
  /** RMS of the last third over the first third */
  drift: number;
  ok: boolean;
  issues: string[];
}

function analyseBed(name: string, buf: AudioBuffer, seconds: number, isMusic: boolean): BedStats {
  const L = buf.getChannelData(0), R = buf.getChannelData(1);
  const n = L.length;
  const mono = new Float32Array(n);
  let peak = 0, nan = false, sum = 0, dc = 0;
  for (let i = 0; i < n; i++) {
    if (!isFinite(L[i]) || !isFinite(R[i])) nan = true;
    peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
    mono[i] = 0.5 * (L[i] + R[i]);
    sum += 0.5 * (L[i] * L[i] + R[i] * R[i]);
    dc += mono[i];
  }
  const win = Math.floor(0.25 * SR);
  let gap = 0, longest = 0;
  for (let s = Math.floor(0.5 * SR); s + win <= n; s += win) {
    let e = 0;
    for (let i = s; i < s + win; i++) e += mono[i] * mono[i];
    if (Math.sqrt(e / win) < 5e-4) {
      gap += 0.25;
      longest = Math.max(longest, gap);
    } else gap = 0;
  }
  const third = Math.floor(n / 3);
  let e1 = 0, e3 = 0;
  for (let i = 0; i < third; i++) e1 += mono[i] * mono[i];
  for (let i = n - third; i < n; i++) e3 += mono[i] * mono[i];
  const st = loudnessWindows([L, R], SR, 3, 1);
  const all = loudnessWindows([L, R], SR, n / SR - 0.01, n / SR);
  const allSmall = loudnessWindows([L, R], SR, n / SR - 0.01, n / SR, true);
  const stats: BedStats = {
    name, seconds, peak, rms: Math.sqrt(sum / n), lufs: all[0] ?? -120, lufsSmall: allSmall[0] ?? -120, stMin: Math.min(...st), stMax: Math.max(...st),
    centroid: centroid(mono, SR, 0, n), dc: dc / n, nan, longestGap: longest, drift: Math.sqrt(e3 / Math.max(e1, 1e-12)), ok: true, issues: [],
  };
  if (nan) stats.issues.push('NaN');
  if (peak > 0.98) stats.issues.push('clips');
  if (longest > (isMusic ? 2.5 : 1)) stats.issues.push('silence gap ' + longest.toFixed(1) + ' s');
  if (stats.drift > 2.5) stats.issues.push('level drifts up ×' + stats.drift.toFixed(1));
  if (stats.rms < 1e-3) stats.issues.push('near silent');
  if (Math.abs(stats.dc) > 0.005) stats.issues.push('DC');
  stats.ok = stats.issues.length === 0;
  return stats;
}

async function renderBed(kind: 'ambience' | 'music', name: string, seconds = 30, seed = 5, solo: number | string | null = null): Promise<BedStats> {
  const ctx = new OfflineAudioContext(2, Math.floor(SR * seconds), SR);
  const g = new AudioGraph(ctx, { rand: mulberry32(seed) });
  ambienceDebug.solo = typeof solo === 'number' ? solo : null;
  musicDebug.solo = typeof solo === 'string' ? solo : null;
  try {
    if (kind === 'ambience') g.setAmbience(name as AmbiencePreset, 0, 0);
    else g.setMusic(name as MusicTrack, 0, 0);
    g.pump(seconds + 1);
  } finally {
    ambienceDebug.solo = null;
    musicDebug.solo = null;
  }
  const buf = await ctx.startRendering();
  return analyseBed(kind + ':' + name + (solo !== null ? '[' + solo + ']' : ''), buf, seconds, kind === 'music');
}

/** Per-layer / per-instrument loudness, for balancing. */
async function layerLevels(kind: 'ambience' | 'music', name: string, seconds = 30): Promise<string[]> {
  const out: string[] = [];
  const solos: Array<number | string> = kind === 'ambience'
    ? AMBIENCE[name as Exclude<AmbiencePreset, 'none'>].layers.map((_, i) => i)
    : ['harp', 'lute', 'pad', 'bell', 'flute', 'brass', 'drum', 'perc'];
  for (const s of solos) {
    const r = await renderBed(kind, name, seconds, 5, s);
    if (r.rms < 1e-6) continue;
    out.push(`${r.name} lufs ${r.lufs.toFixed(1)} st ${r.stMin.toFixed(1)}..${r.stMax.toFixed(1)} peak ${r.peak.toFixed(3)} cent ${Math.round(r.centroid)}`);
  }
  return out;
}

/** Render one line per speaker and measure it. */
async function voiceLevels(text = 'Quiet village. Too quiet for a market day. Stay together?'): Promise<string[]> {
  const out: string[] = [];
  for (const sp of [...SPEAKER_NAMES, 'someone_unlisted']) {
    const ctx = new OfflineAudioContext(2, SR * 8, SR);
    const g = new AudioGraph(ctx, { rand: mulberry32(2) });
    g.voice(sp, text, 0.05);
    const st = analyse(await ctx.startRendering(), 0.05);
    out.push(`${sp.padEnd(16)} dur ${st.dur.toFixed(2)} loud ${st.loud.toFixed(1)} small ${st.loudSmall.toFixed(1)} peak ${st.peak.toFixed(3)} cent ${Math.round(st.centroid)} endSilent ${st.endSilent} nan ${st.nan} drop ${st.maxDrop.toFixed(0)}`);
  }
  return out;
}

/** Master-chain sanity: small-signal gain, and the ceiling under gross overload. */
async function chainTest(): Promise<{ smallSignalGainDb: number; overloadPeak: number; stackedStingsPeak: number }> {
  const run = async (amp: number): Promise<number> => {
    const ctx = new OfflineAudioContext(2, SR * 2, SR);
    const g = new AudioGraph(ctx, { volumes: { master: 1, sfx: 1 } });
    const o = ctx.createOscillator();
    o.frequency.value = 1000;
    const og = ctx.createGain();
    og.gain.value = amp;
    o.connect(og);
    // straight into the sfx bus (same path a voice takes)
    og.connect((g as unknown as { sfxDest: { dry: AudioNode } }).sfxDest.dry);
    o.start(0);
    const buf = await ctx.startRendering();
    const d = buf.getChannelData(0);
    let pk = 0;
    for (let i = SR; i < d.length; i++) pk = Math.max(pk, Math.abs(d[i]));
    return pk;
  };
  const small = await run(0.03);
  const over = await run(6);
  // every sting and huge sound at once, at full strength and double volume
  const ctx = new OfflineAudioContext(2, SR * 4, SR);
  const g = new AudioGraph(ctx, { rand: mulberry32(3), volumes: { master: 1, sfx: 1 } });
  for (const n of SFX_NAMES) {
    const role = SFX[n].role;
    if (role === 'sting' || role === 'huge' || role === 'impact') g.sfx(n, { strength: 1, volume: 2 }, 0.05);
  }
  const buf = await ctx.startRendering();
  let pk = 0;
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < d.length; i++) pk = Math.max(pk, Math.abs(d[i]));
  }
  return { smallSignalGainDb: 20 * Math.log10(small / 0.03), overloadPeak: over, stackedStingsPeak: pk };
}

/** dice_hit must scale with strength and must not repeat itself exactly. */
async function diceVariation(): Promise<Record<string, unknown>> {
  const byStrength: Record<string, { peak: number; loud: number; centroid: number }> = {};
  for (const s of [0.1, 0.4, 0.7, 1]) {
    const st = await renderSfx('dice_hit', { strength: s }, 11);
    byStrength['s' + s] = { peak: st.peak, loud: st.loud, centroid: st.centroid };
  }
  // several hits in a row from ONE generator, as a tumbling die would trigger them
  const ctx = new OfflineAudioContext(2, SR * 3, SR);
  const g = new AudioGraph(ctx, { rand: mulberry32(99) });
  const times = [0.1, 0.5, 0.9, 1.3, 1.7, 2.1];
  for (const t of times) g.sfx('dice_hit', { strength: 0.7 }, t);
  const buf = await ctx.startRendering();
  const mono = buf.getChannelData(0);
  const segs = times.map((t) => mono.slice(Math.floor(t * SR), Math.floor((t + 0.35) * SR)));
  const cents = segs.map((s) => centroid(s, SR, 0, s.length));
  const peaks = segs.map((s) => s.reduce((m, v) => Math.max(m, Math.abs(v)), 0));
  // normalised correlation between consecutive hits (1 = identical waveform)
  const corr: number[] = [];
  for (let i = 1; i < segs.length; i++) {
    let ab = 0, aa = 0, bb = 0;
    for (let j = 0; j < Math.min(segs[i].length, segs[i - 1].length); j++) {
      ab += segs[i][j] * segs[i - 1][j];
      aa += segs[i][j] * segs[i][j];
      bb += segs[i - 1][j] * segs[i - 1][j];
    }
    corr.push(ab / Math.sqrt(aa * bb + 1e-20));
  }
  return { byStrength, sameStrengthCentroids: cents, sameStrengthPeaks: peaks, consecutiveCorrelation: corr };
}

/** A minute of "gameplay": ambience + music + voices + clustered SFX, to check the mix as a whole. */
async function renderMix(seconds = 30): Promise<BedStats & { musicAlone: number }> {
  const ctx = new OfflineAudioContext(2, Math.floor(SR * seconds), SR);
  const g = new AudioGraph(ctx, { rand: mulberry32(8) });
  g.setAmbience('forest', 0, 0);
  g.setMusic('combat', 0, 0);
  g.pump(seconds + 1);
  const rnd = mulberry32(4);
  const names = SFX_NAMES;
  for (let t = 1; t < seconds - 3; t += 0.35 + rnd() * 0.5) {
    g.sfx(names[Math.floor(rnd() * names.length)], { position: { x: rnd() * 20 - 10, y: 0, z: rnd() * 16 - 8 }, strength: 0.5 + rnd() * 0.5 }, t);
  }
  g.setListener({ x: 0, y: 14, z: 16 }, { x: 0, y: -0.6, z: -0.8 });
  g.voice('knight', 'Stay together. Shields up, and watch the treeline!', 6);
  g.voice('mage', 'Oh, I like this place already.', 14);
  const buf = await ctx.startRendering();
  const st = analyseBed('mix:forest+combat+sfx', buf, seconds, false);
  const m = await renderBed('music', 'combat', 10);
  return { ...st, musicAlone: m.lufs };
}

/** Dump the notes a track would play (first `bars` bars) without making sound — for checking the writing. */
function scoreDump(track: Exclude<MusicTrack, 'none'>, bars = 8, seed = 5): string[] {
  const def = TRACK_DEFS[track];
  const rnd = mulberry32(seed);
  const NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
  const nn = (m: number): string => NAMES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1);
  const out: string[] = [];
  for (let n = 0; n < bars; n++) {
    const bt = 60 / def.bpm(n);
    const ev: Array<[number, string]> = [];
    const rec = (inst: string) => (t: number, m: number | number[] | string): void => {
      ev.push([t / bt, inst + ':' + (Array.isArray(m) ? m.map(nn).join('+') : typeof m === 'number' ? nn(m) : m)]);
    };
    const fake = {
      harp: rec('harp'), lute: rec('lute'), pad: rec('pad'), bell: rec('bell'), flute: rec('flute'), brass: rec('brass'), drum: rec('drum'),
      shaker: (): void => undefined, jingle: (): void => undefined,
      r: (a = 0, b = 1): number => a + (b - a) * rnd(), chance: (p: number): boolean => rnd() < p,
    };
    (def.bar as unknown as (b: unknown, n: number, t: number, bt: number) => void)(fake, n, 0, bt);
    ev.sort((x, y) => x[0] - y[0]);
    const pick = (inst: string): string => ev.filter((e) => e[1].startsWith(inst + ':')).map((e) => e[0].toFixed(2).replace(/\.?0+$/, '') + '=' + e[1].slice(inst.length + 1)).join(' ');
    out.push(`bar ${n} | ` + ['harp', 'flute', 'brass', 'bell', 'lute', 'pad'].map((i) => (pick(i) ? i + ' ' + pick(i) : '')).filter(Boolean).join(' | '));
  }
  return out;
}

// ───────────────────────────────────────── live engine tests ─────────────────────────────────────────

const errors: string[] = [];
window.addEventListener('error', (e) => errors.push('error: ' + e.message));
window.addEventListener('unhandledrejection', (e) => errors.push('rejection: ' + String(e.reason)));

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Everything must be a silent no-op before unlock, and with Web Audio missing altogether. */
async function safetyTest(): Promise<{ preUnlockOk: boolean; noWebAudioOk: boolean; detail: string }> {
  let detail = '';
  let preUnlockOk = true;
  try {
    const e = new AudioEngine();
    e.sfx('ui_click');
    e.sfx('dice_hit', { position: { x: 1, y: 0, z: 2 }, strength: 0.5 });
    e.setAmbience('forest');
    e.setMusic('title', 1);
    e.voice('knight', 'Hello there.');
    e.stopVoice();
    e.setVolumes({ master: 0.5, music: 2 });
    e.setListener({ x: 0, y: 10, z: 10 }, { x: 0, y: -1, z: -1 });
    e.suspend();
    e.resume();
    if (e.ready) preUnlockOk = false;
    e.dispose();
    e.sfx('ui_click');
    await e.unlock();
  } catch (err) {
    preUnlockOk = false;
    detail += 'pre-unlock threw: ' + String(err) + '; ';
  }
  let noWebAudioOk = true;
  const w = window as unknown as Record<string, unknown>;
  const saved = { a: w.AudioContext, b: w.webkitAudioContext };
  try {
    w.AudioContext = undefined;
    w.webkitAudioContext = undefined;
    const e = new AudioEngine();
    await e.unlock();
    e.sfx('crit');
    e.setAmbience('crypt');
    e.setMusic('boss');
    e.voice('pip', 'You GOT it!');
    e.setListener({ x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: -1 });
    e.setVolumes({ sfx: 0.3 });
    e.suspend();
    e.resume();
    if (e.ready) noWebAudioOk = false;
    e.dispose();
  } catch (err) {
    noWebAudioOk = false;
    detail += 'no-web-audio threw: ' + String(err) + '; ';
  } finally {
    w.AudioContext = saved.a;
    w.webkitAudioContext = saved.b;
  }
  return { preUnlockOk, noWebAudioOk, detail };
}

/** Run the real engine and throw everything at it. */
let keptEngine: AudioEngine | null = null;

async function liveStorm(seconds = 10, keep = false, perTick = 6): Promise<Record<string, unknown>> {
  const before = errors.length;
  const e = new AudioEngine();
  e.setAmbience('village_day');
  e.setMusic('village');
  await e.unlock();
  await e.unlock();
  const samples: Array<Record<string, unknown>> = [];
  const t0 = performance.now();
  let fired = 0, i = 0;
  const lines: Array<[string, string]> = [
    ['knight', 'Quiet village. Too quiet for a market day. Stay together.'],
    ['pip', 'You GOT it! Here — have the lucky ribbon off the tail.'],
    ['sentinel', 'Who wakes the Warden?'],
    ['f_spirit', 'Follow, follow, quickly now!'],
    ['narrator', 'The north road gives up after a mile and becomes a path.'],
    ['goblin_chief', 'Mine! Shiny is MINE, tall-folk!'],
    ['somebody_unknown', 'An unlisted speaker still gets a voice?'],
  ];
  const ambs: AmbiencePreset[] = ['village_dusk', 'forest', 'crypt', 'crypt_boss', 'village_festival', 'title', 'none', 'village_day'];
  const mus: MusicTrack[] = ['forest', 'combat', 'boss', 'victory', 'festival', 'crypt', 'none', 'title'];
  let nextSwitch = 1200, sw = 0, nextVoice = 400, vi = 0, nextSample = 0;
  let maxVoices = 0, acc = 0;
  const audioStart = e.stats()?.time ?? 0;
  while (performance.now() - t0 < seconds * 1000) {
    const el = performance.now() - t0;
    // perTick sounds every ~16 ms (6 ≈ 370 triggers / second)
    acc += perTick;
    for (let k = 0; acc >= 1; k++, acc--) {
      const name = SFX_NAMES[(i * 7 + k * 13) % SFX_NAMES.length];
      e.sfx(name, {
        position: i % 3 === 0 ? undefined : { x: Math.sin(i) * 14, y: 0.3, z: Math.cos(i * 1.7) * 10 },
        strength: (i % 10) / 10, pitch: 0.8 + (i % 5) * 0.1, volume: 0.6, delay: (k % 3) * 0.02,
      });
      fired++;
      i++;
    }
    e.setListener({ x: Math.sin(el / 900) * 12, y: 12, z: 16 + Math.cos(el / 700) * 4 }, { x: -Math.sin(el / 900) * 0.5, y: -0.6, z: -0.8 });
    if (el > nextSwitch) {
      e.setAmbience(ambs[sw % ambs.length], sw % 2 ? 0.2 : 1.2);
      e.setMusic(mus[sw % mus.length], sw % 2 ? 0.3 : 1);
      sw++;
      nextSwitch += 1100;
    }
    if (el > nextVoice) {
      const [sp, tx] = lines[vi % lines.length];
      e.voice(sp, tx);
      if (vi % 3 === 2) setTimeout(() => e.stopVoice(), 150);
      vi++;
      nextVoice += 650;
    }
    if (el > nextSample) {
      const s = e.stats();
      if (s) {
        maxVoices = Math.max(maxVoices, s.sfxVoices);
        samples.push({ t: +(el / 1000).toFixed(1), voices: s.sfxVoices, reaps: s.pendingReaps, dying: s.dying, time: +s.time.toFixed(2) });
      }
      nextSample += 1000;
    }
    await sleep(16);
  }
  const atEnd = e.stats();
  const wall = (performance.now() - t0) / 1000;
  const audioAdvance = (atEnd?.time ?? 0) - audioStart;
  // pause / resume
  e.suspend();
  await sleep(300);
  const pausedState = e.stats()?.state;
  const tPaused = e.stats()?.time ?? 0;
  await sleep(300);
  const frozen = Math.abs((e.stats()?.time ?? 0) - tPaused) < 0.05;
  e.resume();
  await sleep(400);
  const resumedState = e.stats()?.state;
  // let everything ring out
  e.setAmbience('none', 0.3);
  e.setMusic('none', 0.3);
  await sleep(7000);
  const settled = e.stats();
  if (keep) {
    keptEngine = e;
  } else {
    e.dispose();
    e.sfx('ui_click');
  }
  return {
    fired, perSecond: Math.round(fired / wall), maxVoices, realtimeRatio: +(audioAdvance / wall).toFixed(3), samples, atEnd, settled, pausedState, frozen, resumedState,
    errors: errors.slice(before),
  };
}

// ───────────────────────────────────────── audition UI ─────────────────────────────────────────

const engine = new AudioEngine();
const $ = <T extends HTMLElement>(sel: string): T => document.querySelector(sel) as T;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, parent?: HTMLElement): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  Object.assign(e, props);
  parent?.appendChild(e);
  return e;
}

function buildUi(): void {
  const root = $('#app');
  const top = el('div', { className: 'row' }, root);
  const unlock = el('button', { textContent: '▶ Enable audio', className: 'primary' }, top);
  const status = el('span', { textContent: ' locked', className: 'dim' }, top);
  unlock.onclick = async () => {
    await engine.unlock();
    status.textContent = engine.ready ? ' ready' : ' unavailable';
  };
  const mk = (label: string, opts: string[], on: (v: string) => void): void => {
    const lab = el('label', { textContent: label + ' ' }, top);
    const sel = el('select', {}, lab);
    for (const o of ['none', ...opts]) el('option', { value: o, textContent: o }, sel);
    sel.onchange = () => { void engine.unlock(); on(sel.value); };
  };
  mk('Ambience', AMBIENCES, (v) => engine.setAmbience(v as AmbiencePreset));
  mk('Music', TRACKS, (v) => engine.setMusic(v as MusicTrack));
  for (const key of ['master', 'sfx', 'music', 'ambience', 'voice'] as const) {
    const lab = el('label', { textContent: key + ' ' }, top);
    const r = el('input', { type: 'range', min: '0', max: '1', step: '0.01', value: '0.8' }, lab);
    r.oninput = () => engine.setVolumes({ [key]: +r.value });
  }
  const strength = el('input', { type: 'range', min: '0', max: '1', step: '0.05', value: '0.8' }, el('label', { textContent: 'strength ' }, top));

  const groups = new Map<string, HTMLElement>();
  const sfxBox = el('div', { className: 'groups' }, root);
  for (const name of SFX_NAMES) {
    const role = SFX[name].role;
    let box = groups.get(role);
    if (!box) {
      const wrap = el('fieldset', {}, sfxBox);
      el('legend', { textContent: role + '  (' + SFX_ROLES[role].lufs + ' dB)' }, wrap);
      box = wrap;
      groups.set(role, box);
    }
    const b = el('button', { textContent: name }, box);
    b.onclick = () => { void engine.unlock().then(() => engine.sfx(name, { strength: +strength.value })); };
  }
  const voices = el('fieldset', {}, root);
  el('legend', { textContent: 'voices' }, voices);
  const text = el('input', { type: 'text', value: 'Quiet village. Too quiet for a market day. Stay together?', size: 60 }, voices);
  el('br', {}, voices);
  for (const sp of SPEAKER_NAMES) {
    const b = el('button', { textContent: sp }, voices);
    b.onclick = () => { void engine.unlock().then(() => engine.voice(sp, text.value)); };
  }
  const vr = el('fieldset', {}, root);
  el('legend', { textContent: 'verification (offline renders)' }, vr);
  const run = el('button', { textContent: 'Measure all SFX' }, vr);
  const out = el('pre', { id: 'report' }, vr);
  run.onclick = async () => {
    out.textContent = 'rendering…';
    const rows = await measureAll();
    out.textContent = ['name                 role      target   loud   peak    rms    dur  centroid  issues']
      .concat(rows.map((r) => [r.name.padEnd(20), r.role.padEnd(9), String(r.target).padStart(6), r.loud.toFixed(1).padStart(6), r.peak.toFixed(3).padStart(6),
        r.rms.toFixed(3).padStart(6), r.dur.toFixed(2).padStart(6), r.centroid.toFixed(0).padStart(8), ' ' + r.issues.join(', ')].join(' ')))
      .join('\n');
  };
}

buildUi();

/** After liveStorm(…, true): run the kept engine with ambience + music only (steady-state leak check). */
function keptPlay(ambience: AmbiencePreset, music: MusicTrack): unknown {
  keptEngine?.setAmbience(ambience, 0.5);
  keptEngine?.setMusic(music, 0.5);
  return keptEngine?.stats() ?? null;
}
function keptStats(): unknown {
  return keptEngine?.stats() ?? null;
}
function keptDispose(): void {
  keptEngine?.dispose();
  keptEngine = null;
}

const api = { voiceLevels, keptPlay, keptStats, keptDispose, renderSfx, measureAll, calibrate, renderBed, layerLevels, scoreDump, chainTest, diceVariation, renderMix, safetyTest, liveStorm, errors, AMBIENCES, TRACKS, SFX_NAMES, engine };
(window as unknown as { __audio: typeof api; __ready: boolean }).__audio = api;
(window as unknown as { __ready: boolean }).__ready = true;
