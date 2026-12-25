/**
 * Generative score. Every track is written bar-by-bar in scale degrees, so the same eight-note
 * "Lantern theme" can be re-voiced modally across the whole game:
 *
 *   degrees  1 – 5 – 6 – 5 – 3 | 4 – 2 – 1          (0-based below: 0 4 5 4 2 | 3 1 0)
 *   rhythm   ♩   ♩   ♪  ♪  ♩  | ♩   ♩   𝅗𝅥
 *   D dorian D   A   B  A  F  | G   E   D            ← title (the raised 6th, B♮, is the "lantern" colour)
 *
 * village = G mixolydian in 6/8, forest = F lydian fragments, crypt = D phrygian (B♭, E♭) on slow bells,
 * combat = D dorian over a frame drum, boss = D aeolian with the ending turned upward, victory = D major,
 * festival = a D-major jig built on the same contour.
 *
 * Instruments are synthesised: Karplus-Strong lute/harp, bowed pads, FM bells, a breathy whistle,
 * soft brass, frame drum. Bars are scheduled by a look-ahead (`schedule(from, to)`), with small random
 * choices per bar/cycle so the music is authored but never an exact loop.
 */
import { Kit, V, hz, type Dest, type DrumKind } from './kit';
import type { Space } from './ambience';

export type MusicTrack = 'none' | 'title' | 'village' | 'forest' | 'crypt' | 'combat' | 'boss' | 'victory' | 'festival';

export const SCALES = {
  dorian: [0, 2, 3, 5, 7, 9, 10],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  aeolian: [0, 2, 3, 5, 7, 8, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  major: [0, 2, 4, 5, 7, 9, 11],
};

/** scale degree (0-based, may be negative or > 6) → MIDI note */
export function deg(scale: number[], root: number, d: number): number {
  const o = Math.floor(d / 7);
  return root + 12 * o + scale[((d % 7) + 7) % 7];
}

/** [degree | null (rest), length in beats] */
export type Line = Array<[number | null, number]>;

/** The Lantern theme. */
export const LANTERN_MOTIF: Line = [[0, 1], [4, 1], [5, 0.5], [4, 0.5], [2, 1], [3, 1], [1, 1], [0, 2]];

const up = (l: Line, n: number): Line => l.map(([d, len]) => [d === null ? null : d + n, len]);

function eachNote(line: Line, fromBeat: number, toBeat: number, cb: (d: number, beat: number, len: number, idx: number) => void): void {
  let b = 0;
  for (let i = 0; i < line.length; i++) {
    const [d, len] = line[i];
    if (d !== null && b >= fromBeat - 1e-6 && b < toBeat - 1e-6) cb(d, b - fromBeat, len, i);
    b += len;
  }
}

/** Dev hook: mute every instrument strip but one, to balance the ensemble in isolation. */
export const musicDebug: { solo: string | null } = { solo: null };

/** The ensemble: one channel strip per instrument, all feeding the track's dry / reverb sends. */
class Band {
  readonly nodes: AudioNode[] = [];
  private sHarp: V;
  private sLute: V;
  private sPad: V;
  private sBell: V;
  private sFlute: V;
  private sBrass: V;
  private sDrum: V;
  private sPerc: V;

  constructor(readonly k: Kit, private dest: Dest) {
    this.sHarp = this.strip('harp', 1, 0.3, 0.15);
    this.sLute = this.strip('lute', 1, 0.16, -0.2, { peak: [220, 3, 1.2], lp: 4200 });
    this.sPad = this.strip('pad', 1, 0.35, 0, { lp: 950 });
    this.sBell = this.strip('bell', 1, 0.45, 0.25);
    this.sFlute = this.strip('flute', 1, 0.35, -0.1, { lp: 5000 });
    this.sBrass = this.strip('brass', 1, 0.3, 0.1);
    this.sDrum = this.strip('drum', 1, 0.1, 0);
    this.sPerc = this.strip('perc', 1, 0.12, 0.3);
  }

  private strip(name: string, gain: number, wet: number, pan: number, o: { lp?: number; peak?: [number, number, number] } = {}): V {
    const ctx = this.k.ctx;
    const g = ctx.createGain();
    g.gain.value = musicDebug.solo !== null && musicDebug.solo !== name ? 0 : gain;
    this.nodes.push(g);
    let tail: AudioNode = g;
    if (o.peak) {
      const pk = ctx.createBiquadFilter();
      pk.type = 'peaking';
      pk.frequency.value = o.peak[0];
      pk.gain.value = o.peak[1];
      pk.Q.value = o.peak[2];
      tail.connect(pk);
      tail = pk;
      this.nodes.push(pk);
    }
    if (o.lp) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = o.lp;
      lp.Q.value = 0.5;
      tail.connect(lp);
      tail = lp;
      this.nodes.push(lp);
    }
    if (pan) {
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      tail.connect(p);
      tail = p;
      this.nodes.push(p);
    }
    tail.connect(this.dest.dry);
    const w = ctx.createGain();
    w.gain.value = wet;
    tail.connect(w);
    w.connect(this.dest.wet);
    this.nodes.push(w);
    return new V(this.k, g, 0, 0.8, 1, false);
  }

  r(a = 0, b = 1): number {
    return this.k.r(a, b);
  }
  chance(p: number): boolean {
    return this.k.rand() < p;
  }
  /** a touch of human timing */
  private h(t: number): number {
    return t + this.k.r(0, 0.012);
  }
  private vel(v: number): number {
    return v * this.k.r(0.85, 1.08);
  }

  harp(t: number, m: number, vel = 1): void {
    this.sHarp.pluck(this.h(t), { f: hz(m), g: 0.7 * this.vel(vel), bright: vel > 0.6 ? 0.8 : 0.5 });
  }
  lute(t: number, m: number, vel = 1, dur?: number): void {
    this.sLute.pluck(this.h(t), { f: hz(m), g: 0.4 * this.vel(vel), bright: vel > 0.65 ? 0.5 : 0.2, d: dur });
  }
  /** soft bowed pad: two detuned saws per note under the strip's low-pass */
  pad(t: number, notes: number[], dur: number, vel = 1): void {
    const a = Math.min(1.4, dur * 0.35);
    for (const m of notes) {
      for (const det of [-7, 6]) {
        this.sPad.tone(t, { type: 'sawtooth', f: hz(m), det, g: 0.028 * vel, a, h: Math.max(0, dur - a), d: Math.min(3, 0.8 + dur * 0.4) });
      }
    }
  }
  bell(t: number, m: number, vel = 1, len = 1.8): void {
    this.sBell.fmBell(this.h(t), { f: hz(m), g: 0.28 * this.vel(vel), d: len, ratio: 3.5, idx: 1.1 });
  }
  /** breathy whistle / recorder */
  flute(t: number, m: number, dur: number, vel = 1): void {
    const tt = this.h(t);
    const f = hz(m);
    const g = 0.16 * this.vel(vel);
    const h = Math.max(0.02, dur - 0.12);
    this.sFlute.tone(tt, { f: f * 0.985, f2: f, ft: 0.05, g, a: 0.045, h, d: 0.2, vib: 13, vibRate: 5.2 });
    this.sFlute.tone(tt, { f: f * 2, g: g * 0.14, a: 0.06, h, d: 0.15 });
    this.sFlute.nz(tt, { c: 'p', g: g * 0.5, a: 0.03, h: h * 0.6, d: 0.15, f: f * 2, q: 3 });
  }
  brass(t: number, m: number, dur: number, vel = 1): void {
    const g = 0.11 * vel;
    for (const det of [-6, 5]) {
      this.sBrass.tone(t, { type: 'sawtooth', f: hz(m), det, g, a: 0.07, h: Math.max(0, dur - 0.1), d: 0.35, lp: 520, lp2: 1250, q: 0.8 });
    }
  }
  drum(t: number, kind: DrumKind, vel = 1): void {
    this.sDrum.drum(this.h(t) - 0.004, { k: kind, g: 0.42 * this.vel(vel) });
  }
  shaker(t: number, vel = 1): void {
    this.sPerc.nz(this.h(t), { g: 0.5 * this.vel(vel), a: 0.004, d: 0.045, hp: 5000, f: 8000, q: 0.7 });
  }
  jingle(t: number, vel = 1): void {
    const tt = this.h(t);
    this.sPerc.nz(tt, { g: 0.35 * vel, a: 0.002, d: 0.08, hp: 6000 });
    this.sPerc.tone(tt, { f: this.r(6000, 6600), g: 0.03 * vel, a: 0.001, d: 0.09 });
    this.sPerc.tone(tt, { f: this.r(7900, 8500), g: 0.02 * vel, a: 0.001, d: 0.07 });
  }
}

interface TrackDef {
  /** beats per bar and tempo (beats per minute) — tempo may change per bar */
  beats: number;
  bpm(bar: number): number;
  space: Space;
  gain: number;
  /** schedule one bar starting at `t`; `bt` = seconds per beat */
  bar(b: Band, n: number, t: number, bt: number): void;
}

const { dorian: DOR, mixolydian: MIX, lydian: LYD, aeolian: AEO, phrygian: PHR, major: MAJ } = SCALES;

/** 8th-note arpeggio shape under a chord, in degrees relative to the chord root. */
const ARP = [-7, -3, 0, 2, 4, 2, 0, -3];

function patternDrums(b: Band, t: number, step: number, pat: string, vel = 1): void {
  for (let i = 0; i < pat.length; i++) {
    const c = pat[i];
    const tt = t + i * step;
    if (c === 'D') b.drum(tt, 'dum', 0.9 * vel);
    else if (c === 'T') b.drum(tt, 'tek', 0.6 * vel);
    else if (c === 't') b.drum(tt, 'tap', 0.4 * vel);
    else if (c === 'L') b.drum(tt, 'low', 1.0 * vel);
    else if (c === 'r') b.drum(tt, 'rim', 0.5 * vel);
  }
}

// ───────────────────────────── title: the Lantern theme, D dorian, wistful ─────────────────────────────

const TITLE_THEME: Line = [
  ...LANTERN_MOTIF,
  [4, 1], [6, 1], [4, 1], [2, 1], [3, 1], [5, 1], [7, 2],
  ...up(LANTERN_MOTIF, 7),
  [8, 1], [6, 1], [4, 2], [2, 1], [1, 1], [0, 2],
];
const TITLE_CHORDS: number[][] = [[0], [-1, 0], [2], [3], [0], [-1, 0], [4], [0], [0], [3], [0], [-1]];

const title: TrackDef = {
  beats: 4,
  bpm: () => 66,
  space: 'open',
  gain: 1.4,
  bar(b, n, t, bt) {
    const c = n % 12, cyc = Math.floor(n / 12);
    const ch = TITLE_CHORDS[c];
    const len = 4 / ch.length;
    ch.forEach((r, i) => {
      const t0 = t + i * len * bt;
      b.pad(t0, [deg(DOR, 50, r), deg(DOR, 50, r + 4), deg(DOR, 50, r + 9)], len * bt, 0.8);
      const steps = len * 2;
      for (let e = 0; e < steps; e++) {
        if (e % 2 === 1 && b.chance(c < 8 ? 0.25 : 0.1)) continue;
        b.lute(t0 + (e * bt) / 2, deg(DOR, 50, r + ARP[e]), e === 0 ? 0.6 : 0.38);
      }
    });
    if (c < 8) {
      const fluteLead = cyc % 2 === 1 && c < 4;
      eachNote(TITLE_THEME, c * 4, c * 4 + 4, (d, beat, l, idx) => {
        const tt = t + beat * bt;
        if (fluteLead) b.flute(tt, deg(DOR, 74, d), l * bt, 0.9);
        else b.harp(tt, deg(DOR, 62, d), 0.95);
        // second statement (an octave up) is doubled by bells on the head of the motif
        if (idx >= 15 && idx < 19) b.bell(tt, deg(DOR, 62, d), 0.45);
      });
    } else {
      if (c === 9 + (cyc % 2)) [0, 4, 5, 4].forEach((d, i) => b.bell(t + i * bt, deg(DOR, 86, d), 0.3));
      if (b.chance(0.5)) b.harp(t + b.r(1, 3) * bt, deg(DOR, 74, ch[0] + [0, 2, 4][Math.floor(b.r(0, 3)) % 3]), 0.4);
    }
  },
};

// ───────────────────────────── village: G mixolydian, lilting 6/8 ─────────────────────────────

const VILLAGE_THEME: Line = [
  [0, 2], [4, 1], [5, 2], [4, 1],
  [2, 2], [3, 1], [1, 1], [0, 2],
  [4, 2], [5, 1], [7, 2], [5, 1],
  [4, 2], [2, 1], [4, 3],
  [0, 2], [4, 1], [5, 2], [4, 1],
  [2, 2], [3, 1], [1, 1], [0, 2],
  [7, 2], [6, 1], [5, 2], [4, 1],
  [2, 1], [3, 1], [1, 1], [0, 3],
];
const VILLAGE_CHORDS = [0, 0, 3, 4, 0, 0, -1, 3, 0, 3, 0, 4];

const village: TrackDef = {
  beats: 6,
  bpm: () => 188,
  space: 'open',
  gain: 1.0,
  bar(b, n, t, bt) {
    const c = n % 12, cyc = Math.floor(n / 12);
    const r = VILLAGE_CHORDS[c];
    const r2 = c === 7 ? 0 : r; // bar 8 turns home half-way through
    b.pad(t, [deg(MIX, 55, r), deg(MIX, 55, r + 4)], 6 * bt, 0.7);
    b.lute(t, deg(MIX, 43, r), 0.8);
    b.lute(t + 2 * bt, deg(MIX, 55, r), 0.4);
    b.lute(t + 2 * bt + 0.012, deg(MIX, 55, r + 4), 0.4);
    b.lute(t + 3 * bt, deg(MIX, 43, r2 + 4) - (r2 + 4 > 6 ? 12 : 0), 0.55);
    if (!b.chance(0.2)) {
      b.lute(t + 5 * bt, deg(MIX, 55, r2), 0.35);
      b.lute(t + 5 * bt + 0.012, deg(MIX, 55, r2 + 4), 0.35);
    }
    if (c < 8) {
      const fluteLead = cyc % 2 === 0;
      eachNote(VILLAGE_THEME, c * 6, c * 6 + 6, (d, beat, l) => {
        const tt = t + beat * bt;
        if (fluteLead) b.flute(tt, deg(MIX, 67, d), l * bt, 0.9);
        else b.harp(tt, deg(MIX, 67, d), 0.9);
        // second half: the other voice joins a third below
        if (c >= 4) {
          if (fluteLead) b.harp(tt, deg(MIX, 67, d - 2), 0.45);
          else b.flute(tt, deg(MIX, 67, d - 2), l * bt, 0.4);
        }
      });
    } else {
      if (c === 8) b.bell(t, deg(MIX, 79, 0), 0.35);
      for (let e = 0; e < 6; e++) {
        if (b.chance(0.4)) b.harp(t + e * bt, deg(MIX, 67, r + [0, 2, 4, 7][Math.floor(b.r(0, 4)) % 4]), 0.4);
      }
    }
  },
};

// ───────────────────────────── forest: F lydian, slow, fragments ─────────────────────────────

const FOREST_ROOTS = [0, -2, 1, 2];

const forest: TrackDef = {
  beats: 4,
  bpm: () => 54,
  space: 'open',
  gain: 1.55,
  bar(b, n, t, bt) {
    const c = n % 8;
    const r = FOREST_ROOTS[Math.floor(c / 2)];
    if (c % 2 === 0) {
      b.pad(t, [deg(LYD, 41, r), deg(LYD, 53, r), deg(LYD, 53, r + 4), deg(LYD, 53, r + 9)], 8 * bt, 0.75);
      if (b.chance(0.25)) b.flute(t + bt, deg(LYD, 77, b.chance(0.5) ? 4 : 1), 3 * bt, 0.45);
    }
    if (b.chance(0.62)) {
      const root = b.chance(0.5) ? 65 : 77;
      const pick = b.r();
      if (pick < 0.4) [0, 4, 5, 4].forEach((d, i) => b.harp(t + i * bt, deg(LYD, root, d), 0.6)); // motif head
      else if (pick < 0.7) [3, 1, 0].forEach((d, i) => b.harp(t + (1 + i) * bt, deg(LYD, root, d), 0.55)); // motif tail, through the ♯4
      else [0, 2, 4, 7].forEach((d, i) => b.harp(t + (2 + i * 0.5) * bt, deg(LYD, 65, r + d), 0.45));
    }
    if (b.chance(0.32)) b.bell(t + 2.5 * bt, deg(LYD, 77, b.chance(0.6) ? 3 : 6), 0.5, 2.4);
  },
};

// ───────────────────────────── crypt: D phrygian, suspended, slow bells ─────────────────────────────

const crypt: TrackDef = {
  beats: 4,
  bpm: () => 44,
  space: 'crypt',
  gain: 1.15,
  bar(b, n, t, bt) {
    const c = n % 8;
    b.pad(t, [38, 45], 4 * bt + 1.5, 1);
    if (n % 4 === 3) b.pad(t + bt, [51], 3 * bt, 0.5); // E♭ leaning on the D
    // the motif, darkened (B♭, E♭) and stretched across slow bells
    const tolls: Record<number, Array<[number, number]>> = { 0: [[0, 0], [4, 2]], 1: [[5, 0], [4, 2]], 4: [[2, 0], [3, 2]], 5: [[1, 0], [0, 2]] };
    const hit = tolls[c];
    if (hit) for (const [d, beat] of hit) b.bell(t + beat * bt, deg(PHR, 50, d), 0.75, 4.5);
    if (c === 2) b.lute(t + bt, 38, 0.9);
    if (c === 6) {
      b.lute(t + bt, 38, 0.9);
      b.lute(t + 2.5 * bt, 45, 0.6);
    }
    if ((c === 3 || c === 7) && b.chance(0.7)) b.bell(t + b.r(0, 3) * bt, b.chance(0.5) ? 81 : 86, 0.22, 3);
  },
};

// ───────────────────────────── combat: D dorian, frame drum, driving but light ─────────────────────────────

const COMBAT_PROG = [0, 0, 6, 6, 0, 0, 3, 4];
const OST = [-7, -3, 0, -3, 2, -3, 0, -3];

const combat: TrackDef = {
  beats: 4,
  bpm: () => 126,
  space: 'open',
  gain: 1.12,
  bar(b, n, t, bt) {
    const c = n % 8, cyc = Math.floor(n / 8);
    const r = COMBAT_PROG[c];
    const s16 = bt / 4;
    patternDrums(b, t, s16, c % 4 === 3 ? 'D..tT.tD..D.TtTT' : b.chance(0.3) ? 'D..tT..D.tD.T.t.' : 'D..tT.tD..D.T.t.');
    for (let e = 0; e < 8; e++) {
      const acc = e === 0 || e === 3 || e === 6;
      b.lute(t + (e * bt) / 2, deg(DOR, 50, r + OST[e]), acc ? 0.85 : 0.5, 0.3);
      b.shaker(t + (e * bt) / 2, e % 2 === 1 ? 0.8 : 0.35);
    }
    if (c % 2 === 0) b.pad(t, [deg(DOR, 38, r), deg(DOR, 38, r + 4)], 8 * bt, 0.8);
    if (c === 4 || c === 5) {
      eachNote(LANTERN_MOTIF, (c - 4) * 4, (c - 4) * 4 + 4, (d, beat) => {
        b.harp(t + beat * bt, deg(DOR, 74, d), 0.95);
        b.bell(t + beat * bt, deg(DOR, 74, d), 0.35, 0.9);
      });
    }
    if ((c === 0 || c === 1) && cyc % 2 === 1) {
      eachNote(LANTERN_MOTIF, c * 4, c * 4 + 4, (d, beat, l) => b.brass(t + beat * bt, deg(DOR, 50, d), l * bt * 0.9, 0.8));
    }
    if (c === 2 && cyc % 2 === 0) [4, 5, 7].forEach((d, i) => b.bell(t + i * bt, deg(DOR, 74, d), 0.4, 1));
    if (c === 7) for (let i = 0; i < 8; i++) b.harp(t + (8 + i) * s16, deg(DOR, 62, i), 0.5 + i * 0.05);
  },
};

// ───────────────────────────── boss: D aeolian, heavy 3+3+2, the motif turned urgent ─────────────────────────────

const BOSS_OST = [0, 0, 4, 0, 0, 5, 4, 0];
const BOSS_URGENT: Line = [[0, 0.5], [4, 0.5], [5, 0.5], [4, 0.5], [2, 1], [null, 1], [2, 0.5], [6, 0.5], [7, 0.5], [6, 0.5], [4, 1], [null, 1]];
const BOSS_FULL: Line = [[0, 1], [4, 1], [5, 0.5], [4, 0.5], [2, 1], [3, 1], [4, 1], [7, 2]];

const boss: TrackDef = {
  beats: 4,
  bpm: () => 138,
  space: 'crypt',
  gain: 0.92,
  bar(b, n, t, bt) {
    const c = n % 8;
    const sh = c >= 6 ? 1 : 0; // ♭II tension for the last two bars of each phrase
    const s16 = bt / 4;
    patternDrums(b, t, s16, c % 4 === 3 ? 'L..t..L.t.T.LLLL' : 'L..t..L.t.T.L.T.');
    if (c % 2 === 0) {
      b.brass(t, 38 + sh, 8 * bt * 0.95, 0.9);
      b.brass(t, 45 + sh, 8 * bt * 0.95, 0.6);
    }
    for (let e = 0; e < 8; e++) {
      const acc = e === 0 || e === 3 || e === 6;
      const m = deg(AEO, 50, BOSS_OST[e]) + sh;
      b.lute(t + (e * bt) / 2, m, acc ? 0.9 : 0.5, 0.25);
      if (acc) b.lute(t + (e * bt) / 2, m - 12, 0.7, 0.3);
    }
    if (c === 0 && n > 0) b.bell(t, 50, 0.8, 3.5);
    if (c === 2 || c === 3) {
      eachNote(BOSS_URGENT, (c - 2) * 4, (c - 2) * 4 + 4, (d, beat, l) => {
        b.bell(t + beat * bt, deg(AEO, 74, d), 0.5, 0.7);
        b.brass(t + beat * bt, deg(AEO, 62, d), l * bt * 0.85, 0.7);
      });
    }
    if (c === 4 || c === 5) {
      eachNote(BOSS_FULL, (c - 4) * 4, (c - 4) * 4 + 4, (d, beat, l) => {
        b.brass(t + beat * bt, deg(AEO, 62, d), l * bt * 0.9, 1);
        b.harp(t + beat * bt, deg(AEO, 74, d), 0.85);
      });
    }
    if (c === 6) b.bell(t, 75, 0.5, 2);
    if (c === 7) for (let i = 0; i < 8; i++) b.drum(t + (8 + i) * s16, 'tap', 0.3 + i * 0.08);
  },
};

// ───────────────────────────── victory: fanfare, then the theme at rest in D major ─────────────────────────────

const FANFARE: Line = [[0, 0.5], [4, 0.5], [5, 0.25], [4, 0.25], [2, 1.5], [3, 0.5], [4, 0.5]];
const CALM: Line = [
  ...LANTERN_MOTIF,
  [4, 1], [5, 1], [7, 2], [5, 1], [4, 1], [2, 2],
  ...up(LANTERN_MOTIF, 7),
  [4, 1], [3, 1], [1, 2], [0, 4],
];
const CALM_CHORDS = [0, 3, 0, 4, 0, 3, 4, 0];

const victory: TrackDef = {
  beats: 4,
  bpm: (n) => (n < 2 ? 112 : 63),
  space: 'open',
  gain: 1.1,
  bar(b, n, t, bt) {
    if (n === 0) {
      eachNote(FANFARE, 0, 4, (d, beat, l) => {
        b.brass(t + beat * bt, deg(MAJ, 62, d), l * bt * 0.9, 1.1);
        b.harp(t + beat * bt, deg(MAJ, 74, d), 0.8);
      });
      b.drum(t, 'dum', 0.9);
      b.drum(t + 0.5 * bt, 'dum', 0.8);
      b.drum(t + bt, 'dum', 0.9);
      for (let i = 0; i < 8; i++) b.drum(t + (3 + i / 8) * bt, 'tap', 0.3 + i * 0.09);
      return;
    }
    if (n === 1) {
      [50, 57, 62, 66, 69].forEach((m) => b.brass(t, m, 3.4 * bt, 0.75));
      b.brass(t, 74, 3.4 * bt, 1);
      b.drum(t, 'low', 1);
      b.bell(t, 86, 0.7, 2.6);
      b.bell(t + 0.02, 93, 0.35, 2.2);
      [62, 64, 66, 67, 69, 71, 73, 74, 76, 78, 81, 86].forEach((m, i) => b.harp(t + i * 0.034, m, 0.55));
      b.pad(t, [38, 50, 57, 66], 4 * bt, 1);
      return;
    }
    const c = (n - 2) % 8;
    const r = CALM_CHORDS[c];
    b.pad(t, [deg(MAJ, 50, r), deg(MAJ, 50, r + 4), deg(MAJ, 50, r + 9)], 4 * bt, 0.85);
    for (let e = 0; e < 8; e++) {
      if (e % 2 === 1 && b.chance(0.3)) continue;
      b.lute(t + (e * bt) / 2, deg(MAJ, 50, r + ARP[e]), e === 0 ? 0.75 : 0.45);
    }
    eachNote(CALM, c * 4, c * 4 + 4, (d, beat, _l, idx) => {
      b.harp(t + beat * bt, deg(MAJ, 62, d), 0.9);
      if (idx >= 14 && idx < 18) b.bell(t + beat * bt, deg(MAJ, 62, d), 0.4);
    });
    if (c === 7) b.bell(t, 86, 0.3, 3);
  },
};

// ───────────────────────────── festival: a jig on the theme's contour, D major ─────────────────────────────

const N_ = null;
const JIG: Array<Array<number | null>> = [
  [0, 4, 4, 5, 4, 2], [3, 1, 1, 0, N_, 0], [0, 4, 4, 5, 4, 2], [3, 4, 5, 4, N_, N_],
  [0, 4, 4, 5, 4, 2], [3, 1, 1, 0, N_, 0], [2, 3, 4, 5, 4, 2], [1, 0, 1, 0, N_, N_],
  [7, 7, 4, 5, 4, 2], [3, 3, 1, 2, N_, 0], [7, 7, 4, 5, 7, 8], [9, 8, 7, 5, N_, N_],
  [7, 7, 4, 5, 4, 2], [3, 3, 1, 2, N_, 0], [0, 4, 4, 5, 4, 2], [3, 1, 1, 0, N_, N_],
];
const JIG_CHORDS = [0, 4, 0, 4, 0, 4, 0, 0, 0, 3, 0, 4, 0, 3, 0, 0, 0, 3, 4, 0];

const festival: TrackDef = {
  beats: 6,
  bpm: () => 336,
  space: 'open',
  gain: 0.9,
  bar(b, n, t, bt) {
    const c = n % 20, cyc = Math.floor(n / 20);
    const r = JIG_CHORDS[c];
    // hand drum + tambourine
    b.drum(t, 'dum', 0.85);
    b.drum(t + 2 * bt, 'tap', 0.4);
    b.drum(t + 3 * bt, 'tek', 0.65);
    if (b.chance(0.5)) b.drum(t + 4 * bt, 'tap', 0.3);
    b.drum(t + 5 * bt, 'tap', 0.45);
    b.jingle(t + 3 * bt, 0.9);
    b.shaker(t + 2 * bt, 0.6);
    b.shaker(t + 5 * bt, 0.7);
    // lute: bass, strum, bass, strum
    const bass = deg(MAJ, 38, r);
    b.lute(t, bass, 0.85, 0.4);
    b.lute(t + 3 * bt, deg(MAJ, 38, r + 4) - (r + 4 > 6 ? 12 : 0), 0.6, 0.4);
    for (const e of [2, 5]) {
      [0, 4, 7].forEach((d, i) => b.lute(t + e * bt + i * 0.011, deg(MAJ, 50, r + d), e === 5 ? 0.45 : 0.35, 0.22));
    }
    if (c < 16) {
      const bar = JIG[c];
      for (let e = 0; e < 6; e++) {
        const d = bar[e];
        if (d === null) continue;
        let len = 1;
        while (e + len < 6 && bar[e + len] === null) len++;
        b.flute(t + e * bt, deg(MAJ, 74, d), len * bt * 0.92, 0.95);
        if (c >= 8 || cyc % 2 === 1) b.harp(t + e * bt, deg(MAJ, 62, d), 0.6);
      }
    } else {
      if (c === 16) b.bell(t, 86, 0.45);
      for (let e = 0; e < 6; e++) if (b.chance(0.45)) b.harp(t + e * bt, deg(MAJ, 62, r + [0, 2, 4, 7][Math.floor(b.r(0, 4)) % 4]), 0.5);
      if (c === 19) for (let e = 0; e < 6; e++) b.drum(t + e * bt, 'tek', 0.35 + e * 0.08);
    }
  },
};

export const TRACKS: Record<Exclude<MusicTrack, 'none'>, TrackDef> = { title, village, forest, crypt, combat, boss, victory, festival };

/** A playing track: owns its fade gains and ensemble; bars are produced on demand by `schedule`. */
export class MusicPlayer {
  readonly space: Space;
  private dry: GainNode;
  private wet: GainNode;
  private band: Band;
  private def: TrackDef;
  private barN = 0;
  private nextBar: number;
  private dead = false;

  constructor(k: Kit, readonly track: Exclude<MusicTrack, 'none'>, busDry: AudioNode, busWet: AudioNode, t0: number, fade: number) {
    this.def = TRACKS[track];
    this.space = this.def.space;
    const ctx = k.ctx;
    this.dry = ctx.createGain();
    this.wet = ctx.createGain();
    for (const g of [this.dry, this.wet]) {
      if (fade > 0.01) {
        g.gain.setValueAtTime(0, t0);
        g.gain.setTargetAtTime(this.def.gain, t0, fade / 3.5);
      } else {
        g.gain.value = this.def.gain;
      }
    }
    this.dry.connect(busDry);
    this.wet.connect(busWet);
    this.band = new Band(k, { dry: this.dry, wet: this.wet });
    // let the outgoing track clear a little before the first downbeat
    this.nextBar = t0 + 0.06 + Math.min(0.7, fade * 0.3);
  }

  schedule(from: number, to: number): void {
    if (this.dead) return;
    if (this.nextBar < from) this.nextBar = from + 0.03;
    let guard = 0;
    while (this.nextBar < to && guard++ < 2000) {
      const bt = 60 / this.def.bpm(this.barN);
      this.def.bar(this.band, this.barN, this.nextBar, bt);
      this.nextBar += bt * this.def.beats;
      this.barN++;
    }
  }

  release(t: number, fade: number): number {
    const tau = Math.max(0.01, fade / 3.5);
    this.dry.gain.setTargetAtTime(0, t, tau);
    this.wet.gain.setTargetAtTime(0, t, tau);
    this.dead = true;
    return t + tau * 7 + 0.1;
  }

  dispose(): void {
    this.dead = true;
    for (const n of this.band.nodes) {
      try { n.disconnect(); } catch { /* */ }
    }
    try { this.dry.disconnect(); } catch { /* */ }
    try { this.wet.disconnect(); } catch { /* */ }
  }
}
