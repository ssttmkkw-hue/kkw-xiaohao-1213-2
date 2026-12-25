/**
 * Generative ambience. A preset is a stack of layers; a layer is either a continuous bed (looped noise
 * or oscillators whose filters and gains wander on random schedules) or a sparse event source (a bird,
 * a drip, a far-off bell). Nothing is a fixed loop: every gust, chirp and drip is re-rolled.
 *
 * Layers are scheduled by `schedule(from, to)` so the same code runs under the live look-ahead timer
 * and in one shot inside an OfflineAudioContext.
 */
import { Kit, V, hz, type Dest, type NoiseColor } from './kit';

export type AmbiencePreset = 'none' | 'title' | 'village_day' | 'village_dusk' | 'village_festival' | 'forest' | 'crypt' | 'crypt_boss';
export type Space = 'open' | 'crypt';

interface Layer {
  schedule(from: number, to: number): void;
  stop(t: number): void;
}
type Factory = (k: Kit, d: Dest, t0: number) => Layer;

const bq = (k: Kit, type: BiquadFilterType, f: number, q: number): BiquadFilterNode => {
  const b = k.ctx.createBiquadFilter();
  b.type = type;
  b.frequency.value = f;
  b.Q.value = q;
  return b;
};
const gn = (k: Kit, g: number): GainNode => {
  const n = k.ctx.createGain();
  n.gain.value = g;
  return n;
};
const pn = (k: Kit, p: number): StereoPannerNode => {
  const n = k.ctx.createStereoPanner();
  n.pan.value = p;
  return n;
};

/** A layer driven by one self-rescheduling tick: `tick(t)` does its thing at `t` and returns the gap to the next. */
function ticker(start: number, tick: (t: number) => number, srcs: AudioScheduledSourceNode[] = []): Layer {
  let next = start;
  return {
    schedule(from, to) {
      if (next < from) next = from;
      let guard = 0;
      while (next < to && guard++ < 20000) next += Math.max(0.01, tick(next));
    },
    stop(t) {
      for (const s of srcs) {
        try { s.stop(t); } catch { /* not started / already stopped */ }
      }
    },
  };
}

function combine(...layers: Layer[]): Layer {
  return {
    schedule(from, to) { for (const l of layers) l.schedule(from, to); },
    stop(t) { for (const l of layers) l.stop(t); },
  };
}

// ───────────────────────────────────────────── beds ─────────────────────────────────────────────

/** Wind / breeze / leaves: two decorrelated filtered-noise channels with slow gusts. */
function wind(level: number, f0: number, o: { q?: number; hp?: number; color?: NoiseColor; lo?: number; gust?: [number, number] } = {}): Factory {
  return (k, d, t0) => {
    const srcs: AudioScheduledSourceNode[] = [];
    const chans = [-0.65, 0.65].map((pan) => {
      const src = k.noiseSrc(o.color ?? 'p');
      const bp = bq(k, 'bandpass', f0, o.q ?? 0.6);
      const g = gn(k, level * 0.6);
      let node: AudioNode = src;
      if (o.hp) {
        const h = bq(k, 'highpass', o.hp, 0.5);
        node.connect(h);
        node = h;
      }
      node.connect(bp);
      bp.connect(g);
      const p = pn(k, pan);
      g.connect(p);
      p.connect(d.dry);
      k.startNoise(src, t0);
      srcs.push(src);
      return { bp, g };
    });
    const gust = o.gust ?? [1.5, 4.5];
    return ticker(t0, (t) => {
      for (const c of chans) {
        const tau = k.r(0.8, 2.2);
        c.g.gain.setTargetAtTime(level * k.r(o.lo ?? 0.3, 1), t, tau);
        c.bp.frequency.setTargetAtTime(f0 * k.r(0.65, 1.7), t, tau);
      }
      return k.r(gust[0], gust[1]);
    }, srcs);
  };
}

/** Running water: band-passes that jump around quickly (the burble) plus little rising bubbles. */
function brook(level: number, bright: number, pan: number): Factory {
  return (k, d, t0) => {
    const src = k.noiseSrc('w');
    const hp = bq(k, 'highpass', 450, 0.5);
    const a = bq(k, 'bandpass', 1300, 2.2), b = bq(k, 'bandpass', 2700, 3.2), c = bq(k, 'bandpass', 620, 1.5);
    const ga = gn(k, 1), gb = gn(k, 0.6), gc = gn(k, 0.5);
    const sum = gn(k, level);
    const lp = bq(k, 'lowpass', bright, 0.5);
    const p = pn(k, pan);
    const w = gn(k, 0.08);
    src.connect(hp);
    hp.connect(a); a.connect(ga); ga.connect(sum);
    hp.connect(b); b.connect(gb); gb.connect(sum);
    hp.connect(c); c.connect(gc); gc.connect(sum);
    sum.connect(lp); lp.connect(p); p.connect(d.dry);
    p.connect(w); w.connect(d.wet);
    k.startNoise(src, t0);
    return ticker(t0, (t) => {
      a.frequency.setTargetAtTime(k.r(900, 2100), t, 0.03);
      b.frequency.setTargetAtTime(k.r(2000, 4300), t, 0.03);
      ga.gain.setTargetAtTime(k.r(0.5, 1), t, 0.05);
      if (k.rand() < 0.3) c.frequency.setTargetAtTime(k.r(400, 800), t, 0.05);
      if (k.rand() < 0.2) {
        k.spawn({ dry: lp, wet: d.wet }, t, { gain: level * k.r(0.25, 0.7) }, (v) => {
          const f = v.r(450, 1100);
          v.tone(0, { f, f2: f * v.r(1.3, 1.7), g: 0.5, a: 0.004, d: v.r(0.03, 0.06) });
        });
      }
      return k.r(0.05, 0.13);
    }, [src]);
  };
}

/** Hearth / campfire: a low roar that breathes, a flutter of flame, and Poisson crackles with rare pops. */
function hearth(level: number, o: { lp?: number; pan?: number } = {}): Factory {
  return (k, d, t0) => {
    const roar = k.noiseSrc('p');
    const rh = bq(k, 'highpass', 70, 0.5);
    const rl = bq(k, 'lowpass', 480, 0.5);
    const rg = gn(k, level * 0.09);
    const fl = k.noiseSrc('p');
    const fb = bq(k, 'bandpass', 1100, 0.7);
    const fg = gn(k, level * 0.07);
    const out = gn(k, 1);
    roar.connect(rh); rh.connect(rl); rl.connect(rg); rg.connect(out);
    fl.connect(fb); fb.connect(fg); fg.connect(out);
    let tail: AudioNode = out;
    if (o.lp) {
      const lp = bq(k, 'lowpass', o.lp, 0.5);
      tail.connect(lp);
      tail = lp;
    }
    if (o.pan) {
      const p = pn(k, o.pan);
      tail.connect(p);
      tail = p;
    }
    tail.connect(d.dry);
    const w = gn(k, 0.06);
    tail.connect(w);
    w.connect(d.wet);
    k.startNoise(roar, t0);
    k.startNoise(fl, t0);
    const breathe = ticker(t0, (t) => {
      rg.gain.setTargetAtTime(level * 0.09 * k.r(0.6, 1.2), t, 0.2);
      fg.gain.setTargetAtTime(level * 0.07 * k.r(0.3, 1.6), t, 0.08);
      fb.frequency.setTargetAtTime(k.r(800, 1500), t, 0.1);
      return k.r(0.15, 0.5);
    }, [roar, fl]);
    const crackle = ticker(t0 + 0.05, (t) => {
      k.spawn({ dry: out, wet: d.wet }, t, { gain: level }, (v) => {
        const u = v.r();
        v.nz(0, { g: 0.7 * u * u + 0.06, a: 0.0004, d: v.r(0.004, 0.02), f: v.r(1200, 5200), q: v.r(1, 3), pan: v.r(-0.5, 0.5) });
        if (v.r() < 0.07) v.knock(0, { m: 'wood', f: v.r(250, 700), g: 0.35, d: 0.03 });
      });
      return -Math.log(1 - k.rand() * 0.999) * 0.17 + 0.02;
    });
    return combine(breathe, crackle);
  };
}

/** The faint hush of a quiet room. */
function roomTone(level: number): Factory {
  return (k, d, t0) => {
    const a = k.noiseSrc('p');
    const al = bq(k, 'lowpass', 240, 0.5);
    const ag = gn(k, level);
    const b = k.noiseSrc('p');
    const bb = bq(k, 'bandpass', 320, 0.6);
    const bg = gn(k, level * 0.12);
    a.connect(al); al.connect(ag); ag.connect(d.dry);
    b.connect(bb); bb.connect(bg); bg.connect(d.dry);
    k.startNoise(a, t0);
    k.startNoise(b, t0);
    return ticker(t0, (t) => {
      ag.gain.setTargetAtTime(level * k.r(0.7, 1.1), t, 2);
      return k.r(3, 7);
    }, [a, b]);
  };
}

/** Crickets: a few persistent carriers, pulse-modulated, gated into chirp trains with their own rhythms. */
function crickets(level: number, n = 3): Factory {
  return (k, d, t0) => {
    const layers: Layer[] = [];
    for (let i = 0; i < n; i++) {
      const osc = k.ctx.createOscillator();
      osc.frequency.value = k.r(3900, 4900);
      const am = gn(k, 0.5);
      const lfo = k.ctx.createOscillator();
      lfo.frequency.value = k.r(26, 34);
      const lg = gn(k, 0.5);
      lfo.connect(lg);
      lg.connect(am.gain);
      const gate = gn(k, 0);
      const p = pn(k, k.r(-0.85, 0.85));
      osc.connect(am); am.connect(gate); gate.connect(p); p.connect(d.dry);
      osc.start(t0);
      lfo.start(t0);
      const lvl = level * k.r(0.35, 1) * 0.2;
      layers.push(ticker(t0 + k.r(0, 2.5), (t) => {
        const m = 2 + Math.floor(k.r(0, 4));
        const period = k.r(0.32, 0.5);
        const on = k.r(0.09, 0.14);
        for (let j = 0; j < m; j++) {
          gate.gain.setTargetAtTime(lvl, t + j * period, 0.008);
          gate.gain.setTargetAtTime(0, t + j * period + on, 0.012);
        }
        return m * period + k.r(0.4, 3.5);
      }, [osc, lfo]));
    }
    return combine(...layers);
  };
}

/** A warm, wordless crowd: formant-filtered noise "voices" with syllabic gain and little pauses. */
function murmur(level: number, n = 4): Factory {
  return (k, d, t0) => {
    const layers: Layer[] = [];
    for (let i = 0; i < n; i++) {
      const src = k.noiseSrc('p');
      const f1 = bq(k, 'bandpass', k.r(380, 650), 3.5);
      const f2 = bq(k, 'bandpass', k.r(1000, 1600), 4.5);
      const g2 = gn(k, 0.45);
      const syl = gn(k, 0);
      const lp = bq(k, 'lowpass', 2200, 0.5);
      const p = pn(k, k.r(-0.8, 0.8));
      src.connect(f1); f1.connect(syl);
      src.connect(f2); f2.connect(g2); g2.connect(syl);
      syl.connect(lp); lp.connect(p); p.connect(d.dry);
      const w = gn(k, 0.15);
      p.connect(w);
      w.connect(d.wet);
      k.startNoise(src, t0);
      const lvl = level * k.r(0.5, 1);
      const pitch = k.r(0.8, 1.25);
      layers.push(ticker(t0 + k.r(0, 1), (t) => {
        if (k.rand() < 0.12) {
          syl.gain.setTargetAtTime(0, t, 0.06);
          return k.r(0.4, 1.6);
        }
        const u = k.rand();
        syl.gain.setTargetAtTime(lvl * (0.15 + 0.85 * u * u), t, 0.035);
        if (k.rand() < 0.5) {
          f1.frequency.setTargetAtTime(k.r(320, 760) * pitch, t, 0.05);
          f2.frequency.setTargetAtTime(k.r(950, 1900) * pitch, t, 0.05);
        }
        return k.r(0.11, 0.28);
      }, [src]));
    }
    return combine(...layers);
  };
}

/** Crypt drone: a few very low partials beating slowly against each other over a sub-rumble. */
function drone(level: number): Factory {
  return (k, d, t0) => {
    const srcs: AudioScheduledSourceNode[] = [];
    const lp = bq(k, 'lowpass', 520, 0.5);
    lp.connect(d.dry);
    const w = gn(k, 0.25);
    lp.connect(w);
    w.connect(d.wet);
    const parts: Array<{ g: GainNode; base: number }> = [];
    const defs: Array<[number, number, OscillatorType, number, number]> = [
      [38, -4, 'triangle', 0.5, -0.3], [38, 5, 'triangle', 0.45, 0.3], [45, 3, 'sine', 0.3, -0.5], [50, -7, 'sine', 0.22, 0.5], [57, 4, 'sine', 0.14, 0.2], [62, -5, 'sine', 0.06, -0.2],
    ];
    for (const [m, det, type, base, pan] of defs) {
      const o = k.ctx.createOscillator();
      o.type = type;
      o.frequency.value = hz(m);
      o.detune.value = det;
      const g = gn(k, level * base * 0.5);
      const p = pn(k, pan);
      o.connect(g); g.connect(p); p.connect(lp);
      o.start(t0);
      srcs.push(o);
      parts.push({ g, base });
    }
    const rum = k.noiseSrc('b');
    const rl = bq(k, 'lowpass', 110, 0.5);
    const rg = gn(k, level * 0.5);
    rum.connect(rl); rl.connect(rg); rg.connect(d.dry);
    k.startNoise(rum, t0);
    srcs.push(rum);
    return ticker(t0, (t) => {
      for (const p of parts) p.g.gain.setTargetAtTime(level * p.base * k.r(0.35, 1), t, k.r(1.5, 3));
      rg.gain.setTargetAtTime(level * 0.5 * k.r(0.6, 1.1), t, 2);
      return k.r(2, 5);
    }, srcs);
  };
}

/** Faint moving air in stone passages. */
function air(level: number): Factory {
  return (k, d, t0) => {
    const srcs: AudioScheduledSourceNode[] = [];
    const chans = [-0.7, 0.7].map((pan) => {
      const src = k.noiseSrc('p');
      const lo = bq(k, 'bandpass', 260, 0.8);
      const hi = bq(k, 'bandpass', 900, 2.5);
      const hg = gn(k, 0.3);
      const g = gn(k, level * 0.6);
      const p = pn(k, pan);
      src.connect(lo); lo.connect(g);
      src.connect(hi); hi.connect(hg); hg.connect(g);
      g.connect(p); p.connect(d.dry);
      const w = gn(k, 0.3);
      p.connect(w);
      w.connect(d.wet);
      k.startNoise(src, t0);
      srcs.push(src);
      return { hi, g };
    });
    return ticker(t0, (t) => {
      for (const c of chans) {
        const tau = k.r(1, 2.5);
        c.g.gain.setTargetAtTime(level * k.r(0.3, 1), t, tau);
        c.hi.frequency.setTargetAtTime(k.r(600, 1400), t, tau);
      }
      return k.r(2, 5);
    }, srcs);
  };
}

/** Boss room: a rune hum that swells and ebbs like slow breathing. */
function runePulse(level: number): Factory {
  return (k, d, t0) => {
    const srcs: AudioScheduledSourceNode[] = [];
    const lp = bq(k, 'lowpass', 240, 1.2);
    const pulse = gn(k, level * 0.25);
    lp.connect(pulse);
    pulse.connect(d.dry);
    const w = gn(k, 0.3);
    pulse.connect(w);
    w.connect(d.wet);
    for (const [m, det, g] of [[38, -6, 0.5], [38, 7, 0.5], [45, 2, 0.3], [26, 0, 0.35]] as Array<[number, number, number]>) {
      const o = k.ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = hz(m);
      o.detune.value = det;
      const og = gn(k, g);
      o.connect(og);
      og.connect(lp);
      o.start(t0);
      srcs.push(o);
    }
    const glint = gn(k, 0);
    glint.connect(d.dry);
    glint.connect(w);
    for (const [f, g] of [[hz(74), 0.5], [hz(81), 0.3], [hz(86) * 1.003, 0.2]] as Array<[number, number]>) {
      const o = k.ctx.createOscillator();
      o.frequency.value = f;
      const og = gn(k, g);
      o.connect(og);
      og.connect(glint);
      o.start(t0);
      srcs.push(o);
    }
    return ticker(t0 + 0.3, (t) => {
      const period = k.r(1.55, 1.85);
      pulse.gain.setTargetAtTime(level, t, 0.16);
      pulse.gain.setTargetAtTime(level * 0.25, t + 0.5, 0.35);
      lp.frequency.setTargetAtTime(560, t, 0.14);
      lp.frequency.setTargetAtTime(230, t + 0.5, 0.3);
      glint.gain.setTargetAtTime(level * 0.035, t, 0.2);
      glint.gain.setTargetAtTime(0, t + 0.5, 0.3);
      return period;
    }, srcs);
  };
}

// ──────────────────────────────────────────── events ────────────────────────────────────────────

type Call = (v: V) => void;

const CALLS: Record<string, Call> = {
  tit: (v) => {
    const p = v.r(0.9, 1.12);
    const n = 2 + Math.floor(v.r(0, 3));
    for (let i = 0; i < n; i++) {
      v.tone(i * 0.26, { f: 4300 * p, f2: 3900 * p, g: 0.2, a: 0.008, d: 0.07 });
      v.tone(i * 0.26 + 0.11, { f: 3300 * p, g: 0.2, a: 0.008, d: 0.09 });
    }
  },
  warble: (v) => {
    const n = 5 + Math.floor(v.r(0, 5));
    let t = 0;
    for (let i = 0; i < n; i++) {
      const f = v.r(2600, 5200);
      v.tone(t, { f, f2: f * v.r(0.75, 1.3), g: 0.16, a: 0.006, d: v.r(0.035, 0.07) });
      t += v.r(0.06, 0.11);
    }
  },
  robin: (v) => {
    const n = 3 + Math.floor(v.r(0, 4));
    let t = 0;
    const base = v.r(2100, 2700);
    for (let i = 0; i < n; i++) {
      const f = base * Math.pow(2, Math.floor(v.r(0, 6)) / 12 * 1.5);
      v.tone(t, { f, f2: f * v.r(0.92, 1.08), g: 0.18, a: 0.015, d: v.r(0.1, 0.2), vib: 30, vibRate: v.r(18, 28) });
      t += v.r(0.14, 0.3);
    }
  },
  dove: (v) => {
    const f = v.r(470, 560);
    const pat: Array<[number, number]> = [[0, 0.16], [0.42, 0.1], [0.6, 0.3]];
    for (const [dt, len] of pat) v.tone(dt, { f, f2: f * 0.93, g: 0.25, a: 0.06, h: len * 0.5, d: len, lp: 1200 });
  },
  cuckoo: (v) => {
    const p = v.r(0.96, 1.04);
    v.tone(0, { f: 660 * p, f2: 650 * p, g: 0.22, a: 0.03, h: 0.08, d: 0.18 });
    v.tone(0.36, { f: 523 * p, f2: 515 * p, g: 0.22, a: 0.03, h: 0.1, d: 0.28 });
  },
  owl: (v) => {
    const f = v.r(330, 390);
    const pat: Array<[number, number]> = [[0, 0.35], [0.7, 0.2], [0.95, 0.45]];
    for (const [dt, len] of pat) v.tone(dt, { f, f2: f * 0.92, g: 0.3, a: 0.05, h: len * 0.3, d: len, lp: 900 });
  },
};

/** One-shot events from a pool of calls, re-rolled each time (pan, distance, pitch, phrase). */
function events(level: number, calls: Call[], gap: [number, number], first: [number, number], o: { wet?: number; reply?: number; lp?: number; panW?: number } = {}): Factory {
  return (k, d, t0) =>
    ticker(t0 + k.r(first[0], first[1]), (t) => {
      const call = calls[Math.floor(k.rand() * calls.length) % calls.length];
      const via = o.lp ? bq(k, 'lowpass', o.lp, 0.5) : undefined;
      const pw = o.panW ?? 0.85;
      k.spawn(d, t, { gain: level * k.r(0.3, 1), pan: via ? undefined : k.r(-pw, pw), wet: o.wet ?? 0.25, via }, call);
      return k.rand() < (o.reply ?? 0) ? k.r(0.5, 1.4) : k.r(gap[0], gap[1]);
    });
}

const distantBell: Call = (v) => {
  const n = 1 + Math.floor(v.r(0, 3));
  for (let i = 0; i < n; i++) v.bell(i * 2.3, { f: hz(57), g: 0.5, d: 3, k: 'bell' });
};
const distantHammer: Call = (v) => {
  const n = 3 + Math.floor(v.r(0, 3));
  const f = v.r(1500, 1900);
  let t = 0;
  for (let i = 0; i < n; i++) {
    v.knock(t, { m: 'metal', f: f * v.r(0.98, 1.02), g: 0.5 * v.r(0.7, 1), d: 0.12 });
    t += i % 2 === 0 ? v.r(0.4, 0.46) : v.r(0.2, 0.26);
  }
};
const drip: Call = (v) => {
  const f = v.r(900, 2300);
  v.tone(0, { f, f2: f * 1.35, ft: 0.02, g: 0.5, a: 0.001, d: v.r(0.05, 0.12) });
  v.tone(0, { f: f * 0.42, g: 0.15, a: 0.002, d: 0.05 });
  if (v.r() < 0.3) {
    const f2 = f * v.r(1.1, 1.5);
    v.tone(v.r(0.09, 0.2), { f: f2, f2: f2 * 1.3, ft: 0.02, g: 0.25, a: 0.001, d: 0.06 });
  }
};
const stoneSettle: Call = (v) => {
  v.tone(0, { f: v.r(60, 100), f2: 45, g: 0.6, a: 0.01, d: 0.3 });
  v.knock(0, { m: 'stone', f: v.r(120, 220), g: 0.3, d: 0.1 });
  const n = 2 + Math.floor(v.r(0, 5));
  for (let i = 0; i < n; i++) v.knock(v.r(0.1, 0.9), { m: 'stone', f: v.r(900, 2600), g: 0.08 * v.r(0.3, 1), d: 0.03 });
};
const woodKnock: Call = (v) => {
  if (v.r() < 0.6) {
    const n = 7 + Math.floor(v.r(0, 6));
    const rate = v.r(0.05, 0.065);
    const f = v.r(700, 1100);
    for (let i = 0; i < n; i++) v.knock(i * rate, { m: 'wood', f, g: 0.4 * (1 - (0.5 * i) / n), d: 0.03 });
  } else {
    v.knock(0, { m: 'wood', f: v.r(180, 320), g: 0.6, d: 0.09 });
    if (v.r() < 0.5) v.knock(v.r(0.15, 0.4), { m: 'wood', f: v.r(250, 500), g: 0.3, d: 0.06 });
  }
};
/** High, slow-blooming tones on the lydian colour notes — the Whisperwood's "something is listening". */
const shimmer: Call = (v) => {
  const pool = [76, 81, 83, 84, 88];
  const n = 2 + Math.floor(v.r(0, 2));
  for (let i = 0; i < n; i++) {
    const m = pool[Math.floor(v.r(0, pool.length)) % pool.length];
    v.tone(v.r(0, 0.6), { f: hz(m), g: 0.3, a: v.r(1.2, 2.2), h: 0.3, d: v.r(2, 3.5), det: v.r(-6, 6), trem: v.r(0.3, 0.9), tremDepth: 0.4, pan: v.r(-0.6, 0.6) });
  }
};
const festChime: Call = (v) => {
  const pool = [74, 76, 78, 81, 83, 86];
  const n = 1 + Math.floor(v.r(0, 3));
  for (let i = 0; i < n; i++) v.bell(i * v.r(0.12, 0.22), { f: hz(pool[Math.floor(v.r(0, pool.length)) % pool.length]), g: 0.4, d: 0.9, k: 'chime' });
};
const clink: Call = (v) => {
  v.knock(0, { m: 'glass', f: v.r(2400, 4000), g: 0.4, d: 0.12 });
  if (v.r() < 0.4) v.knock(v.r(0.08, 0.16), { m: 'glass', f: v.r(2400, 4000), g: 0.25, d: 0.1 });
};

// ──────────────────────────────────────────── presets ────────────────────────────────────────────

interface PresetDef {
  space: Space;
  gain: number;
  layers: Factory[];
}

const DUSK: Factory[] = [
  crickets(0.4, 3),
  wind(0.15, 420),
  brook(0.16, 2600, 0.4),
  hearth(0.3, { lp: 1900, pan: -0.45 }),
  events(0.65, [CALLS.dove, CALLS.robin], [9, 20], [4, 12]),
  events(0.6, [CALLS.owl], [25, 50], [10, 22], { wet: 0.5 }),
];

const CRYPT: Factory[] = [
  drone(0.1),
  air(0.16),
  events(0.5, [drip], [1.2, 5], [0.5, 2.5], { wet: 1.4 }),
  events(0.9, [stoneSettle], [16, 38], [5, 15], { wet: 1 }),
];

export const AMBIENCE: Record<Exclude<AmbiencePreset, 'none'>, PresetDef> = {
  title: { space: 'open', gain: 1.5, layers: [hearth(0.9), roomTone(0.06)] },
  village_day: {
    space: 'open', gain: 1,
    layers: [
      wind(0.18, 500),
      brook(0.16, 2800, 0.4),
      events(0.9, [CALLS.tit, CALLS.warble, CALLS.robin], [2.5, 7], [0.8, 3], { reply: 0.25 }),
      events(0.2, [distantBell], [25, 50], [6, 14], { wet: 0.9, lp: 1800 }),
      events(0.35, [distantHammer], [25, 50], [12, 25], { wet: 0.7, lp: 2400 }),
    ],
  },
  village_dusk: { space: 'open', gain: 1, layers: DUSK },
  village_festival: {
    space: 'open', gain: 1,
    layers: [
      ...DUSK,
      murmur(0.6, 4),
      events(0.4, [festChime], [3, 9], [1, 4], { wet: 0.4 }),
      events(0.6, [clink], [4, 11], [2, 6], { wet: 0.2 }),
    ],
  },
  forest: {
    space: 'open', gain: 1,
    layers: [
      wind(0.12, 3800, { hp: 2000, q: 0.5, lo: 0.15, gust: [1.2, 3.5] }),
      wind(0.15, 380),
      brook(0.19, 4500, -0.35),
      events(0.8, [CALLS.robin, CALLS.dove, CALLS.cuckoo, CALLS.warble], [5, 13], [1.5, 5], { wet: 0.45 }),
      events(0.6, [woodKnock], [14, 30], [6, 16], { wet: 0.6 }),
      events(0.5, [CALLS.owl], [30, 60], [10, 24], { wet: 0.6 }),
      events(0.14, [shimmer], [7, 15], [2, 6], { wet: 0.6, panW: 0.3 }),
    ],
  },
  crypt: { space: 'crypt', gain: 1, layers: CRYPT },
  crypt_boss: { space: 'crypt', gain: 1, layers: [...CRYPT, runePulse(0.12)] },
};

/** Dev hook: render a single layer of a preset (index into its layer list) to balance it in isolation. */
export const ambienceDebug: { solo: number | null } = { solo: null };

/** A running preset: owns its fade gains and its layers. */
export class AmbienceGroup {
  readonly space: Space;
  private dry: GainNode;
  private wet: GainNode;
  private layers: Layer[];
  private dead = false;

  constructor(private k: Kit, readonly preset: Exclude<AmbiencePreset, 'none'>, busDry: AudioNode, busWet: AudioNode, t0: number, fade: number) {
    const def = AMBIENCE[preset];
    this.space = def.space;
    const ctx = k.ctx;
    this.dry = ctx.createGain();
    this.wet = ctx.createGain();
    for (const g of [this.dry, this.wet]) {
      if (fade > 0.01) {
        g.gain.setValueAtTime(0, t0);
        g.gain.setTargetAtTime(def.gain, t0, fade / 3.5);
      } else {
        g.gain.value = def.gain;
      }
    }
    this.dry.connect(busDry);
    this.wet.connect(busWet);
    const d: Dest = { dry: this.dry, wet: this.wet };
    this.layers = def.layers.filter((_, i) => ambienceDebug.solo === null || ambienceDebug.solo === i).map((f) => f(k, d, t0));
  }

  schedule(from: number, to: number): void {
    if (this.dead) return;
    for (const l of this.layers) l.schedule(from, to);
  }

  /** Fade out; returns the time at which `dispose()` may be called. */
  release(t: number, fade: number): number {
    const tau = Math.max(0.01, fade / 3.5);
    this.dry.gain.setTargetAtTime(0, t, tau);
    this.wet.gain.setTargetAtTime(0, t, tau);
    const end = t + tau * 7 + 0.1;
    for (const l of this.layers) l.stop(end);
    this.dead = true;
    return end;
  }

  dispose(): void {
    this.dead = true;
    for (const l of this.layers) l.stop(0);
    try { this.dry.disconnect(); } catch { /* */ }
    try { this.wet.disconnect(); } catch { /* */ }
  }
}
