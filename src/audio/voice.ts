/**
 * Stylised "voices": no speech, just a short run of soft, vowel-coloured syllable blips whose pitch,
 * pace and timbre belong to the speaker. Syllables are derived from the text (vowel groups choose the
 * formants, punctuation makes pauses, "?" lifts the ending, CAPITALS lean in), so the same line always
 * sounds the same and a long line takes longer to say.
 */
import { Kit, V, hz, clamp, type Dest, type Spawned } from './kit';

interface SpeakerDef {
  kind: 'vox' | 'chime' | 'harp';
  /** base pitch (Hz), random-ish pitch range (semitones), syllables per second, syllable length (s) */
  f0: number;
  range: number;
  rate: number;
  dur: number;
  g: number;
  /** formant scale (vocal-tract size), formant Q, utterance low-pass, reverb send */
  form: number;
  q: number;
  lp: number;
  wet: number;
  att?: number;
  jit?: number;
  jitDepth?: number;
  vib?: number;
  /** melodic habit: lilt = slow sine over syllables, bounce = alternate up/down */
  lilt?: number;
  bounce?: number;
  /** fall within a syllable (ratio) */
  fall?: number;
  stone?: boolean;
}

const SPEAKERS: Record<string, SpeakerDef> = {
  knight: { kind: 'vox', f0: 108, range: 2, rate: 6.4, dur: 0.095, g: 0.494, form: 0.9, q: 5, lp: 2600, wet: 0.08, fall: 0.94 },
  mage: { kind: 'vox', f0: 238, range: 5, rate: 9.6, dur: 0.058, g: 0.383, form: 1.15, q: 5, lp: 4200, wet: 0.1, fall: 1.04 },
  ranger: { kind: 'vox', f0: 186, range: 3, rate: 7.6, dur: 0.08, g: 0.445, form: 1.05, q: 5, lp: 3400, wet: 0.08, lilt: 2.6, fall: 0.97 },
  cleric: { kind: 'vox', f0: 206, range: 2.5, rate: 6.4, dur: 0.105, g: 0.362, form: 1.08, q: 4, lp: 2300, wet: 0.14, att: 0.025, fall: 0.97 },
  maren: { kind: 'vox', f0: 172, range: 2.5, rate: 5.4, dur: 0.11, g: 0.325, form: 1.06, q: 4, lp: 2200, wet: 0.12, att: 0.025, vib: 28, fall: 0.95 },
  bram: { kind: 'vox', f0: 94, range: 3, rate: 7.0, dur: 0.09, g: 0.474, form: 0.84, q: 5, lp: 2500, wet: 0.08, bounce: 1.8, fall: 0.96 },
  hilda: { kind: 'vox', f0: 150, range: 1.8, rate: 6.8, dur: 0.085, g: 0.357, form: 0.95, q: 6, lp: 2800, wet: 0.06, jit: 46, jitDepth: 55, fall: 0.92 },
  odile: { kind: 'vox', f0: 196, range: 1.4, rate: 7.4, dur: 0.05, g: 0.567, form: 1.1, q: 7, lp: 3000, wet: 0.04, fall: 0.98 },
  pip: { kind: 'vox', f0: 385, range: 7, rate: 11, dur: 0.045, g: 0.214, form: 1.32, q: 5, lp: 5000, wet: 0.08, fall: 1.06 },
  goblin_chief: { kind: 'vox', f0: 142, range: 5, rate: 8.2, dur: 0.075, g: 0.697, form: 1.22, q: 9, lp: 3600, wet: 0.08, jit: 62, jitDepth: 75, fall: 0.9 },
  sentinel: { kind: 'vox', f0: 52, range: 1, rate: 3.0, dur: 0.24, g: 0.505, form: 0.52, q: 4, lp: 1400, wet: 0.5, att: 0.04, jit: 15, jitDepth: 35, fall: 0.93, stone: true },
  f_spirit: { kind: 'chime', f0: hz(86), range: 0, rate: 7, dur: 0.35, g: 0.098, form: 1, q: 1, lp: 9000, wet: 0.45 },
  narrator: { kind: 'harp', f0: hz(62), range: 0, rate: 1, dur: 1, g: 0.129, form: 1, q: 1, lp: 6000, wet: 0.3 },
};

export const SPEAKER_NAMES = Object.keys(SPEAKERS);

/** [F1, F2, F3] for the five vowels */
const FORMANTS: Record<string, [number, number, number]> = {
  a: [730, 1090, 2440],
  e: [530, 1840, 2480],
  i: [300, 2200, 2900],
  o: [570, 840, 2410],
  u: [340, 900, 2240],
};

interface Syl {
  vowel: string;
  /** extra pause after this syllable, in syllable units */
  pause: number;
  stress: boolean;
  loud: boolean;
  /** position within its sentence 0..1, and how close to a question's end (0 none, 1 last, 0.5 second to last) */
  pos: number;
  rise: number;
  h: number;
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function syllabify(text: string, max: number): Syl[] {
  const out: Syl[] = [];
  const tokens = text.match(/[A-Za-zÀ-ÿ']+|[.,;:!?—…-]+/g) ?? [];
  let sentStart = 0;
  const closeSentence = (question: boolean): void => {
    const n = out.length - sentStart;
    for (let i = sentStart; i < out.length; i++) {
      out[i].pos = n > 1 ? (i - sentStart) / (n - 1) : 0;
      if (question) out[i].rise = i === out.length - 1 ? 1 : i === out.length - 2 ? 0.5 : 0;
    }
    sentStart = out.length;
  };
  for (const tok of tokens) {
    if (out.length >= max) break;
    if (/^[A-Za-zÀ-ÿ']/.test(tok)) {
      const groups = tok.match(/[aeiouyAEIOUY]+/g) ?? ['e'];
      const loud = tok.length > 1 && tok === tok.toUpperCase();
      const n = Math.min(groups.length, 4);
      for (let i = 0; i < n && out.length < max; i++) {
        let vw = groups[i][0].toLowerCase();
        if (vw === 'y') vw = 'i';
        out.push({ vowel: vw, pause: 0, stress: i === 0, loud, pos: 0, rise: 0, h: hash(tok + i) });
      }
      if (out.length) out[out.length - 1].pause += 0.45;
    } else if (out.length) {
      const last = out[out.length - 1];
      if (/[.!?…]/.test(tok)) {
        last.pause += 2.6;
        closeSentence(tok.includes('?'));
      } else {
        last.pause += 1.5;
      }
    }
  }
  closeSentence(false);
  return out;
}

/** Stable, distinct voice for a speaker the table does not know. */
function fallbackSpeaker(name: string): SpeakerDef {
  const h = hash(name);
  const u = (h % 1000) / 1000;
  const w = ((h >>> 10) % 1000) / 1000;
  return { kind: 'vox', f0: 110 + u * 170, range: 2 + w * 3, rate: 6 + w * 3, dur: 0.08, g: 0.31, form: 0.9 + u * 0.3, q: 5, lp: 3000, wet: 0.08, fall: 0.95 };
}

/**
 * Speak a line. Returns the utterance's output gain (so it can be cut short) and its end time.
 */
export function speak(k: Kit, dest: Dest, t: number, speaker: string, text: string): Spawned {
  const sp = SPEAKERS[speaker] ?? fallbackSpeaker(speaker);
  const lp = k.ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = sp.lp;
  lp.Q.value = 0.5;

  return k.spawn(dest, t, { gain: 1, wet: sp.wet, via: lp }, (v: V) => {
    if (sp.kind === 'harp') {
      // narrator: one soft page-and-harp gesture, no blips
      v.nz(0, { c: 'p', g: 0.1, a: 0.06, d: 0.2, f: 2000, f2: 4200, q: 0.8 });
      [62, 69, 74].forEach((m, i) => v.pluck(0.05 + i * 0.07, { f: hz(m), g: sp.g * (1 - i * 0.12), bright: 0.5 }));
      return;
    }
    const syl = syllabify(text, 44);
    const step = 1 / sp.rate;
    let dt = 0;
    // "a short run": a line never chatters on for more than a few seconds (the slow Sentinel gets longer)
    const cap = sp.stone ? 6 : 4.5;
    for (let i = 0; i < syl.length && dt < cap; i++) {
      const s = syl[i];
      const rnd = (s.h % 2000) / 1000 - 1; // -1..1, stable per syllable
      let semi = 1.5 - 3.5 * s.pos + rnd * sp.range * 0.5 + (s.stress ? 0.8 : 0) + s.rise * 5;
      if (sp.lilt) semi += Math.sin(i * 1.25) * sp.lilt;
      if (sp.bounce) semi += (i % 2 === 0 ? 1 : -1) * sp.bounce;
      if (s.loud) semi += 2;
      const gain = sp.g * (s.loud ? 1.25 : 1) * (s.stress ? 1 : 0.85);
      if (sp.kind === 'chime') {
        const pent = [0, 2, 5, 7, 9, 12, 14];
        const m = pent[(s.h >>> 3) % pent.length] + (s.rise > 0 ? 2 : 0);
        v.bell(dt, { f: sp.f0 * Math.pow(2, m / 12), g: gain, d: sp.dur * (s.stress ? 1.2 : 0.8), k: 'glass', pan: rnd * 0.4 });
      } else {
        const f = sp.f0 * Math.pow(2, semi / 12);
        const F = FORMANTS[s.vowel] ?? FORMANTS.e;
        const fall = s.rise > 0 ? 1.08 : sp.fall ?? 0.96;
        v.vox(dt, {
          f, f2: f * fall, d: sp.dur * (s.stress ? 1.15 : 0.95), a: sp.att ?? 0.012, g: gain,
          forms: [[F[0] * sp.form, sp.q, 1], [F[1] * sp.form, sp.q * 1.2, 0.55], [F[2] * sp.form, sp.q * 1.2, 0.2]],
          jit: sp.jit, jitDepth: sp.jitDepth, vib: sp.vib, vibRate: 6,
        });
        // a little chest under the formants so low voices read as warm rather than thin
        v.tone(dt, { f, f2: f * fall, g: gain * 0.12, a: sp.att ?? 0.012, d: sp.dur, type: 'triangle' });
        if (sp.stone) v.knock(dt, { m: 'stone', f: clamp(120 + rnd * 30, 80, 200), g: gain * 0.12, d: 0.08 });
      }
      dt += step * (1 + s.pause);
    }
  });
}
