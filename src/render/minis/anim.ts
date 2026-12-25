import { B, K, Kq, Pose, type Rig } from './rig';

/**
 * Procedural animation for living miniatures. No baked keyframes: every clip is a small pose function built from
 * anticipation → action → follow-through envelopes, so one library drives every figure and each figure's `Style`
 * (stance, weapon, weight, nervousness) changes how it carries itself.
 */
export type Stance = 'knight' | 'mage' | 'ranger' | 'cleric' | 'goblin' | 'chief' | 'skeleton' | 'spirit' | 'sentinel' | 'elder' | 'villager' | 'smith' | 'child';
export interface Style {
  stance: Stance;
  /** 0 nimble … 1 ponderous: slows gestures, deepens footfalls */
  heavy?: number;
  /** 0 calm … 1 twitchy */
  nervous?: number;
  /** hover height in figure units (spirits) */
  float?: number;
  shield?: boolean;
  /** phase offset so a crowd never moves in unison */
  seed?: number;
}

export type ClipFn = (p: Pose, t: number, s: Style, u: number) => void;
export interface ClipDef {
  dur: number; loop?: boolean; fn: ClipFn;
  /** [u, name] cues: 'hit' | 'cast' | 'release' | 'step' | 'impact' … */
  events?: [number, string][];
  /** when finished keep this looping clip as the new base */
  then?: string;
  in?: number; out?: number;
}

const { hips, spine, chest, head, armL, foreL, handL, armR, foreR, handR, legL, shinL, legR, shinR, cape1, cape2, aux, aux2 } = B;
const sin = Math.sin, cos = Math.cos, PI = Math.PI;

// ───────────────────────────── rest stances ─────────────────────────────
export function rest(p: Pose, s: Style): void {
  switch (s.stance) {
    case 'knight':
      p.set(legL, -0.1, 0.12, 0.09).set(legR, 0.1, -0.1, -0.09).set(shinL, 0.06).set(shinR, 0.1);
      p.set(chest, -0.06, 0.1, 0).set(spine, 0, 0.08, 0);
      p.set(armR, -0.05, 0, -0.34).set(foreR, -0.95, -0.3, 0).set(handR, 0.1, 0, -0.25);
      p.set(armL, -0.3, 0, 0.2).set(foreL, -0.15, -1.0, -1.05);
      p.set(head, 0, -0.1, 0);
      break;
    case 'mage':
      p.set(legL, 0.02, 0.06, 0.05).set(legR, -0.03, -0.05, -0.05);
      p.set(chest, 0.02, -0.06, 0).set(head, 0.04, 0.08, 0.03);
      p.set(armR, -0.42, 0, -0.16).set(foreR, -1.12, 0, 0);
      p.set(armL, -0.1, 0, 0.14).set(foreL, -0.75, -0.3, 0).set(handL, -0.2, 0, 0);
      break;
    case 'ranger':
      p.set(legL, -0.16, 0.2, 0.1).set(legR, 0.14, -0.15, -0.1).set(shinL, 0.14).set(shinR, 0.18);
      p.move(0, -0.012, 0);
      p.set(hips, 0, 0.12, 0).set(chest, 0.04, 0.12, -0.03).set(head, -0.03, -0.24, 0);
      p.set(armL, -0.2, 0, 0.14).set(foreL, -0.5, 0, 0);
      p.set(armR, 0.08, 0, -0.2).set(foreR, -0.55, 0, 0);
      break;
    case 'cleric':
      p.set(legL, 0, 0.05, 0.04).set(legR, 0, -0.05, -0.04);
      p.set(chest, 0.03, 0, 0).set(head, 0.06, 0, 0);
      p.set(armR, -0.3, 0, -0.14).set(foreR, -1.1, 0, 0);
      p.set(armL, -0.35, 0, 0.12).set(foreL, -1.0, -0.45, 0);
      break;
    case 'goblin': case 'chief':
      p.move(0, -0.035, 0);
      p.set(legL, -0.5, 0.25, 0.16).set(legR, -0.42, -0.25, -0.16).set(shinL, 0.8).set(shinR, 0.75);
      p.set(spine, 0.26, 0, 0).set(chest, 0.2, 0, 0).set(head, -0.4, 0, 0);
      p.set(armR, -0.3, -0.2, -0.36).set(foreR, -0.9, 0, 0);
      p.set(armL, -0.2, 0, 0.36).set(foreL, -1.0, 0, 0);
      if (s.stance === 'chief') { p.add(spine, -0.14).add(chest, -0.1).add(head, 0.2); }
      break;
    case 'skeleton':
      p.set(legL, 0, 0.08, 0.07).set(legR, 0, -0.08, -0.07);
      p.set(spine, 0.08, 0, 0).set(chest, 0.06, 0, 0.03).set(head, 0.05, 0, -0.06);
      p.set(armR, -0.12, -0.2, -0.2).set(foreR, -0.6, 0, 0);
      p.set(armL, -0.25, -0.2, 0.2).set(foreL, -0.9, -0.9, 0);
      break;
    case 'spirit':
      p.set(legL, 0.25, 0, 0.05).set(legR, 0.35, 0, -0.05).set(shinL, 0.3).set(shinR, 0.4);
      p.set(spine, 0.1, 0, 0).set(head, -0.08, 0, 0);
      p.set(armL, 0.1, 0, 0.5).set(foreL, -0.5, 0, 0).set(armR, 0.1, 0, -0.5).set(foreR, -0.5, 0, 0);
      break;
    case 'sentinel':
      p.set(legL, -0.06, 0.1, 0.14).set(legR, 0.04, -0.1, -0.14).set(shinL, 0.08).set(shinR, 0.08);
      p.set(spine, 0.1, 0, 0).set(chest, 0.08, 0, 0).set(head, 0.08, 0, 0);
      p.set(armL, -0.08, 0, 0.3).set(foreL, -0.35, 0, 0).set(armR, -0.08, 0, -0.3).set(foreR, -0.35, 0, 0);
      break;
    case 'elder':
      p.set(spine, 0.16, 0, 0).set(chest, 0.12, 0, 0).set(head, -0.16, 0, 0);
      p.set(armR, -0.5, 0, -0.1).set(foreR, -1.05, 0, 0);
      p.set(armL, 0.05, 0, 0.08).set(foreL, -0.4, 0, 0);
      break;
    case 'smith':
      p.set(legL, 0, 0.12, 0.12).set(legR, 0, -0.12, -0.12);
      p.set(chest, -0.05, 0, 0);
      p.set(armR, -0.1, 0, -0.3).set(foreR, -0.75, 0, 0);
      p.set(armL, 0.1, 0, 0.45).set(foreL, -1.3, -0.9, 0);
      break;
    case 'child':
      p.set(legL, 0, 0.1, 0.06).set(legR, 0, -0.1, -0.06);
      p.set(head, -0.1, 0, 0);
      p.set(armL, 0, 0, 0.25).set(foreL, -0.3, 0, 0).set(armR, 0, 0, -0.25).set(foreR, -0.3, 0, 0);
      break;
    default: // villager
      p.set(legL, 0, 0.06, 0.05).set(legR, 0, -0.06, -0.05);
      p.set(armL, 0, 0, 0.12).set(foreL, -0.35, 0, 0).set(armR, 0, 0, -0.12).set(foreR, -0.35, 0, 0);
  }
  p.set(cape1, 0.1, 0, 0).set(cape2, 0.06, 0, 0);
}

// ───────────────────────────── base loops ─────────────────────────────
const idle: ClipFn = (p, t, s) => {
  const ph = (s.seed ?? 0) * 7.3, h = s.heavy ?? 0.3, n = s.nervous ?? 0;
  const br = sin(t * (1.9 - h * 0.7) + ph);                       // breathing
  const sway = sin(t * 0.55 + ph * 1.7), sway2 = sin(t * 0.37 + ph);
  p.add(chest, -0.025 * br - 0.01, 0, 0).add(spine, 0.012 * br, 0, 0);
  p.add(armL, 0, 0, 0.018 * br).add(armR, 0, 0, -0.018 * br);
  p.add(hips, 0, 0.03 * sway2, 0.02 * sway).add(spine, 0, 0, -0.02 * sway).move(0.006 * sway, -0.003 * (1 - br) * 0.5, 0);
  p.add(head, 0.02 * sin(t * 0.8 + ph), 0.1 * sin(t * 0.31 + ph * 2) + 0.05 * sin(t * 0.73), 0.015 * sway);
  p.add(cape1, 0.03 * sin(t * 1.1 + ph), 0, 0.02 * sway).add(cape2, 0.05 * sin(t * 1.3 + ph + 1), 0, 0.03 * sin(t * 0.9));
  p.add(aux, 0.05 * sin(t * 1.4 + ph), 0, 0.06 * sin(t * 1.0 + ph)).add(aux2, 0.05 * sin(t * 1.2 + ph), 0, 0.04 * sin(t * 0.8));
  // personality fidgets on a slow cycle
  const cyc = ((t + ph * 3) % 11) / 11;
  const f1 = K(cyc, 0.08, 0, 0.16, 1, 0.3, 1, 0.38, 0), f2 = K(cyc, 0.55, 0, 0.62, 1, 0.76, 1, 0.84, 0);
  switch (s.stance) {
    case 'knight': // scans the horizon, then settles the shield and rolls the sword wrist
      p.add(head, 0, 0.55 * f1 - 0.45 * f2, 0).add(chest, 0, 0.12 * f1 - 0.1 * f2, 0);
      p.add(foreL, -0.18 * f2, 0, 0).add(armL, -0.1 * f2, 0, 0.06 * f2);
      p.add(handR, 0, 0.35 * f1 * sin(t * 3), 0).add(foreR, -0.12 * f1, 0, 0);
      break;
    case 'mage': // studies the staff's crystal, then traces a sigil with the free hand
      p.add(head, -0.2 * f1, -0.35 * f1, 0).add(foreR, -0.12 * f1, 0, 0);
      p.to(armL, -0.9, 0, 0.25, f2).to(foreL, -1.0 + 0.2 * sin(t * 4), -0.4 + 0.25 * cos(t * 4), 0, f2);
      p.add(head, 0.12 * f2, 0.25 * f2, 0);
      break;
    case 'ranger': // shades the eyes and looks far off; rocks on the balls of the feet
      p.to(armR, -1.9, 0, -0.5, f1).to(foreR, -1.9, 0.6, 0, f1).add(head, -0.08 * f1, 0.5 * f1, 0).add(chest, 0, 0.2 * f1, 0);
      p.move(0, 0.008 * f2 * sin(t * 5), 0).add(head, 0, -0.5 * f2, 0.05 * f2);
      break;
    case 'cleric': // bows the head over the lantern in a brief prayer
      p.add(head, 0.3 * f1, 0, 0).to(armL, -0.75, -0.3, 0.1, f1).to(foreL, -1.35, -0.6, 0, f1).add(chest, 0.06 * f1, 0, 0);
      p.add(head, -0.12 * f2, 0.3 * f2, 0);
      break;
    case 'goblin': case 'chief': { // twitchy: darting glances, shifting weight, a little hop
      const j = sin(t * 9 + ph) * 0.5 + sin(t * 13.7 + ph * 2) * 0.5;
      const snap = Math.round(sin(t * 1.3 + ph) * 1.4) / 1.4;
      p.add(head, 0.05 * j * n, 0.55 * snap, 0.1 * snap).move(0, 0.012 * Math.abs(sin(t * 3.1 + ph)) * (0.4 + n), 0);
      p.add(armR, 0.08 * j, 0, 0).add(foreR, 0.2 * sin(t * 2.3 + ph), 0, 0).add(spine, 0.05 * sin(t * 2.1 + ph), 0.1 * snap, 0);
      break;
    }
    case 'skeleton': { // rigid, with a slow creaking sway and the odd head-tick
      const tick = K(cyc, 0.4, 0, 0.42, 1, 0.5, 1, 0.52, 0);
      p.add(spine, 0, 0, 0.04 * sin(t * 0.6 + ph)).add(head, 0, 0.3 * tick, -0.2 * tick).add(foreR, 0.06 * sin(t * 0.9), 0, 0);
      break;
    }
    case 'spirit': // weightless: drifting arms and a curious tilt
      p.add(armL, 0.2 * sin(t * 1.1 + ph), 0, 0.2 * sin(t * 0.9 + ph)).add(armR, 0.2 * sin(t * 1.1 + ph + 2), 0, -0.2 * sin(t * 0.9 + ph + 1));
      p.add(head, 0, 0.3 * f1, 0.25 * f1 - 0.2 * f2).add(legL, 0.1 * sin(t * 1.3), 0, 0).add(legR, 0.1 * sin(t * 1.3 + 1.5), 0, 0);
      break;
    case 'sentinel': // almost still; a slow grinding turn of the head
      p.add(head, 0, 0.35 * f1 - 0.35 * f2, 0).add(chest, 0, 0.06 * f1 - 0.06 * f2, 0);
      break;
    case 'smith': p.add(foreL, 0, 0, 0).add(head, 0.05 * f1, 0.3 * f2, 0); break;
    case 'child': // can't stand still
      p.move(0, 0.02 * Math.abs(sin(t * 2.6 + ph)), 0).add(head, -0.1 * f1, 0.5 * sin(t * 0.9 + ph), 0);
      p.add(armL, 0.3 * sin(t * 2.6 + ph), 0, 0.1).add(armR, -0.3 * sin(t * 2.6 + ph), 0, -0.1);
      break;
    case 'elder': p.add(head, 0.06 * f1, 0.25 * f2, 0).add(foreR, 0.03 * br, 0, 0); break;
    default: p.add(head, 0, 0.3 * f1 - 0.3 * f2, 0);
  }
  if (s.float) p.move(0, s.float + 0.025 * sin(t * 1.6 + ph), 0);
};

function gait(p: Pose, t: number, s: Style, cycle: number, A: number, lean: number): void {
  const h = s.heavy ?? 0.3;
  const ph = (t / cycle) * PI * 2 + (s.seed ?? 0) * 3;
  const f = sin(ph), c = cos(ph);
  if (s.float) { // spirits glide: trailing legs, forward lean
    p.set(legL, 0.5 + 0.1 * f, 0, 0.05).set(legR, 0.6 - 0.1 * f, 0, -0.05).set(shinL, 0.4).set(shinR, 0.5);
    p.add(spine, 0.25, 0, 0).add(head, -0.2, 0, 0).add(armL, 0.5, 0, 0.3).add(armR, 0.5, 0, -0.3);
    p.move(0, s.float + 0.03 * sin(ph * 0.5), 0);
    return;
  }
  const crouch = s.stance === 'goblin' || s.stance === 'chief' ? 0.25 : 0;
  p.set(legL, -A * f - crouch, 0, 0.04).set(legR, A * f - crouch, 0, -0.04);
  p.set(shinL, 0.12 + Math.max(0, c) * (0.9 + crouch) + crouch * 1.2).set(shinR, 0.12 + Math.max(0, -c) * (0.9 + crouch) + crouch * 1.2);
  p.move(0, -0.014 - 0.02 * h + 0.022 * Math.abs(c) - crouch * 0.06, 0);
  p.add(hips, 0, -0.14 * f, 0.03 * c).add(spine, lean, 0.1 * f, 0).add(chest, lean * 0.5, 0.14 * f, 0).add(head, -lean * 0.8, -0.1 * f, 0);
  // arms counter-swing, damped for the arm carrying a weapon / shield / staff
  const sw = A * 0.75;
  const carryR = s.stance === 'mage' || s.stance === 'cleric' || s.stance === 'elder' ? 0.25 : 0.7;
  const carryL = s.shield || s.stance === 'cleric' ? 0.3 : 0.8;
  p.add(armL, sw * f * carryL, 0, 0).add(armR, -sw * f * carryR, 0, 0);
  if (carryL > 0.5) p.add(foreL, -0.25 - 0.2 * f, 0, 0);
  p.add(cape1, 0.25 + 0.08 * c, 0, 0.05 * f).add(cape2, 0.3 + 0.12 * sin(ph - 0.8), 0, 0.08 * f);
  p.add(aux, 0.2 + 0.1 * c, 0, 0.1 * f).add(aux2, 0.25 + 0.1 * c, 0, 0.1 * f);
}
const walk: ClipFn = (p, t, s) => (s.stance === 'elder' ? gait(p, t, s, 0.6, 0.36, 0.05) : gait(p, t, s, 0.5 + (s.heavy ?? 0.3) * 0.3, 0.62 - (s.heavy ?? 0.3) * 0.2, 0.1));
const run: ClipFn = (p, t, s) => gait(p, t, s, 0.36 + (s.heavy ?? 0.3) * 0.2, 0.85, 0.24);

const guardIdle: ClipFn = (p, t, s) => {
  idle(p, t, s, 0);
  p.move(0, -0.035, 0).to(legL, -0.45, 0.2, 0.12, 0.9).to(shinL, 0.5, 0, 0, 0.9).to(legR, 0.3, -0.2, -0.14, 0.9).to(shinR, 0.45, 0, 0, 0.9);
  p.to(armL, -0.75, 0, 0.1, 0.95).to(foreL, -0.1, -1.5, -1.45, 0.95).to(spine, 0.12, 0.15, 0, 0.8);
  p.to(armR, 0.2, 0, -0.35, 0.8).to(foreR, -1.3, 0, 0, 0.8);
};
const downed: ClipFn = (p, t) => {
  p.reset(); p.move(0, -0.33, 0.02);
  p.set(hips, 1.35, 0.15, 0.1).set(spine, 0.12, 0, 0).set(chest, 0.1, 0, 0).set(head, -0.2 + 0.01 * sin(t * 1.2), 0.7, 0);
  p.set(legL, -1.15, 0.2, 0.2).set(shinL, 0.5).set(legR, -1.35, -0.1, -0.15).set(shinR, 0.2);
  p.set(armL, -2.6, 0, 0.5).set(foreL, -0.5, 0, 0).set(armR, -2.1, 0, -0.75).set(foreR, -0.6, 0, 0).set(handR, 0.3, 0, 0);
  p.set(cape1, -0.5, 0, 0).set(cape2, -0.3, 0, 0);
};
const dormant: ClipFn = (p) => { // the Sentinel as a kneeling statue
  p.reset(); p.move(0, -0.135, 0);
  p.set(legL, -1.45, 0, 0.15).set(shinL, 1.5).set(legR, 0.1, 0, -0.15).set(shinR, 1.36);
  p.set(spine, 0.25, 0, 0).set(chest, 0.2, 0, 0).set(head, 0.45, 0, 0);
  p.set(armL, -0.5, 0, 0.25).set(foreL, -0.9, -0.3, 0).set(armR, -0.5, 0, -0.25).set(foreR, -0.9, 0.3, 0);
};
const cower: ClipFn = (p, t, s) => {
  idle(p, t, s, 0);
  const sh = sin(t * 17) * 0.02;
  p.move(0, -0.05, -0.02).to(spine, 0.45, 0, 0, 1).to(head, 0.25 + sh, 0.2 * sin(t * 1.3), 0, 1);
  p.to(armL, -1.5, -0.5, 0.2, 1).to(foreL, -1.9, 0, 0, 1).to(armR, -1.5, 0.5, -0.2, 1).to(foreR, -1.9, 0, 0, 1);
  p.add(legL, -0.4, 0, 0).add(legR, -0.4, 0, 0).add(shinL, 0.7).add(shinR, 0.7);
};
const talk: ClipFn = (p, t, s) => {
  idle(p, t, s, 0);
  const g = sin(t * 2.4 + (s.seed ?? 0)), g2 = sin(t * 3.3 + 1);
  p.to(armL, -0.55 + 0.15 * g, 0, 0.3, 0.8).to(foreL, -1.1 + 0.3 * g2, -0.4, 0, 0.8).add(head, 0.06 * g2, 0.1 * g, 0);
};
const cheer: ClipFn = (p, t, s) => {
  idle(p, t, s, 0);
  const b = Math.abs(sin(t * 4.2 + (s.seed ?? 0) * 5));
  p.move(0, 0.04 * b, 0).to(armL, -2.7, 0, 0.5, 0.9).to(foreL, -0.4 - 0.3 * b, 0, 0, 0.9);
  // townsfolk carry things in the right hand (tankard, basket, lantern pole): they raise a toast instead of flinging it overhead
  if (s.stance === 'villager' || s.stance === 'elder' || s.stance === 'child') p.to(armR, -1.0 - 0.15 * b, 0, -0.3, 0.7).to(foreR, -1.1, 0, 0, 0.7);
  else p.to(armR, -2.7, 0, -0.5, 0.7).to(foreR, -0.4 - 0.3 * b, 0, 0, 0.7);
  p.add(head, -0.2, 0, 0);
};
const work: ClipFn = (p, t, s) => { // smith hammering at the anvil
  idle(p, t, s, 0);
  const u = (t % 1.3) / 1.3, up = K(u, 0, 0, 0.45, 1, 0.55, 1, 0.66, 0);
  p.to(armR, -2.2, 0, -0.3, up).to(foreR, -1.5, 0, 0, up).to(armR, -0.6, 0, -0.1, 1 - up).to(foreR, -0.75, 0, 0, 1 - up).to(handR, 0.4, 0, 0, 1 - up);
  p.add(spine, 0.25 - 0.3 * up, 0, 0).add(head, 0.15, 0, 0);
  p.to(armL, -0.9, -0.3, 0.2, 1).to(foreL, -0.7, -0.4, 0, 1);
};

// ───────────────────────────── actions ─────────────────────────────
/** horizontal sword cut */
const slash: ClipFn = (p, _t, s, u) => {
  const a = K(u, 0, 0, 0.3, 1, 0.42, 0), b = Kq(u, 0.3, 0, 0.42, 1) * K(u, 0.42, 1, 0.62, 1, 1, 0), f = K(u, 0.42, 0, 0.55, 1, 0.8, 0.4, 1, 0);
  const h = 1 + (s.heavy ?? 0.3) * 0.3;
  p.to(chest, -0.1, -0.7, 0, a).to(spine, -0.12, -0.3, 0, a).to(armR, -1.9 * h, 0, -1.1, a).to(foreR, -1.5, 0, 0, a).to(handR, 0.6, 0, 0, a);
  p.to(chest, 0.2, 0.75, 0, b).to(spine, 0.22, 0.3, 0, b).to(armR, -1.25, 0, 0.75, b).to(foreR, -0.25, 0, 0, b).to(handR, 1.2, 0, 0, b);
  p.move(0, -0.03 * (a + f), 0.02 * -a + 0.09 * b);
  p.add(legL, -0.35 * b + 0.1 * a, 0, 0).add(shinL, 0.35 * b).add(legR, 0.3 * b, 0, 0).add(head, 0, 0.3 * a - 0.3 * b, 0);
  p.add(cape1, 0.4 * f, 0, 0.2 * b).add(cape2, 0.5 * f, 0, 0.3 * b);
};
/** two-handed overhead chop */
const overhead: ClipFn = (p, _t, _s, u) => {
  const a = K(u, 0, 0, 0.34, 1, 0.45, 0), b = Kq(u, 0.34, 0, 0.45, 1) * K(u, 0.45, 1, 0.66, 1, 1, 0);
  p.to(armR, -2.9, 0, -0.25, a).to(foreR, -1.3, 0, 0, a).to(armL, -2.7, 0, 0.3, a * 0.8).to(foreL, -1.2, 0, 0, a * 0.8);
  p.to(spine, -0.3, 0, 0, a).to(chest, -0.2, 0, 0, a).move(0, 0.03 * a, -0.02 * a);
  p.to(armR, -0.95, 0, 0.1, b).to(foreR, -0.2, 0, 0, b).to(handR, 1.3, 0, 0, b).to(armL, -1.0, 0, 0.1, b * 0.8).to(foreL, -0.4, 0, 0, b * 0.8);
  p.to(spine, 0.42, 0, 0, b).to(chest, 0.25, 0, 0, b).move(0, -0.06 * b, 0.07 * b);
  p.add(legL, -0.4 * b, 0, 0).add(shinL, 0.55 * b).add(legR, 0.25 * b, 0, 0).add(shinR, 0.3 * b).add(head, -0.3 * b + 0.2 * a, 0, 0);
};
/** quick low thrust */
const stab: ClipFn = (p, _t, _s, u) => {
  const a = K(u, 0, 0, 0.28, 1, 0.38, 0), b = Kq(u, 0.28, 0, 0.38, 1) * K(u, 0.38, 1, 0.55, 1, 1, 0);
  p.to(armR, 0.7, 0, -0.4, a).to(foreR, -1.9, 0, 0, a).to(chest, 0, -0.5, 0, a).move(0, -0.02 * a, -0.03 * a);
  p.to(armR, -1.35, 0, 0.15, b).to(foreR, -0.15, 0, 0, b).to(handR, 1.35, 0, 0, b).to(chest, 0.15, 0.45, 0, b).move(0, -0.03 * b, 0.11 * b);
  p.add(legL, -0.5 * b, 0, 0).add(shinL, 0.4 * b).add(legR, 0.35 * b, 0, 0);
};
/** shield bash: the whole body goes through the shield arm */
const bash: ClipFn = (p, _t, _s, u) => {
  const a = K(u, 0, 0, 0.3, 1, 0.42, 0), b = Kq(u, 0.3, 0, 0.42, 1) * K(u, 0.42, 1, 0.6, 1, 1, 0);
  p.to(armL, 0.35, 0, 0.3, a).to(foreL, -0.2, -1.5, -1.5, a).to(chest, 0, 0.55, 0, a).to(spine, -0.05, 0.25, 0, a).move(0, -0.04 * a, -0.04 * a);
  p.to(armL, -1.3, 0, 0.0, b).to(foreL, -0.1, -1.5, -1.3, b).to(chest, 0.2, -0.5, 0, b).to(spine, 0.25, -0.2, 0, b).move(0, -0.03 * b, 0.13 * b);
  p.add(legL, -0.55 * b, 0, 0).add(shinL, 0.5 * b).add(legR, 0.4 * b, 0, 0).add(armR, 0.5 * b, 0, -0.2 * b);
};
/** two-fisted ground slam (Sentinel) */
const slam: ClipFn = (p, _t, _s, u) => {
  const a = K(u, 0, 0, 0.42, 1, 0.52, 0), b = Kq(u, 0.42, 0, 0.52, 1) * K(u, 0.52, 1, 0.75, 1, 1, 0);
  p.to(armL, -3.0, 0, 0.35, a).to(foreL, -0.7, 0, 0, a).to(armR, -3.0, 0, -0.35, a).to(foreR, -0.7, 0, 0, a);
  p.to(spine, -0.35, 0, 0, a).to(chest, -0.25, 0, 0, a).to(head, -0.2, 0, 0, a).move(0, 0.03 * a, 0);
  p.to(armL, -1.0, 0, 0.1, b).to(foreL, -0.15, 0, 0, b).to(armR, -1.0, 0, -0.1, b).to(foreR, -0.15, 0, 0, b);
  p.to(spine, 0.6, 0, 0, b).to(chest, 0.35, 0, 0, b).to(head, -0.5, 0, 0, b).move(0, -0.1 * b, 0.05 * b);
  p.add(legL, -0.5 * b, 0, 0.1 * b).add(shinL, 0.8 * b).add(legR, -0.5 * b, 0, -0.1 * b).add(shinR, 0.8 * b);
};
const stomp: ClipFn = (p, _t, _s, u) => {
  const a = K(u, 0, 0, 0.4, 1, 0.5, 0), b = Kq(u, 0.4, 0, 0.5, 1) * K(u, 0.5, 1, 0.75, 1, 1, 0);
  p.to(legR, -1.3, 0, -0.2, a).to(shinR, 1.4, 0, 0, a).to(spine, -0.15, 0, 0.1, a).to(armL, -0.6, 0, 0.9, a).to(armR, -0.6, 0, -0.9, a);
  p.to(legR, -0.35, 0, -0.25, b).to(shinR, 0.5, 0, 0, b).to(spine, 0.3, 0, 0, b).to(armL, 0.3, 0, 0.7, b).to(armR, 0.3, 0, -0.7, b).move(0, -0.07 * b, 0.03 * b);
  p.add(legL, 0, 0, 0.1).add(shinL, 0.4 * b);
};
/** bow shot: nock → draw → hold → loose */
function bowPose(p: Pose, draw: number, aim: number, loose: number): void {
  p.to(hips, 0, -0.75, 0, aim).to(chest, 0, -0.35, 0, aim).to(head, 0, 1.0, -0.05, aim);
  p.to(legL, -0.2, 0.2, 0.2, aim).to(legR, 0.15, -0.1, -0.22, aim);
  p.to(armL, -1.5, 0.1, 1.2, aim).to(foreL, -0.12, 0, 0, aim).to(handL, 0, 0, 0, aim);
  p.to(armR, -1.45, 0.3, 0.55, aim * (1 - draw)).to(foreR, -1.3, 0, 0, aim * (1 - draw));
  p.to(armR, -1.5, 0.2, -0.65, aim * draw).to(foreR, -2.25, 0, 0, aim * draw);
  p.to(armR, -1.35, 0.2, -1.5, loose).to(foreR, -0.9, 0, 0, loose).add(chest, 0, -0.06 * loose, 0);
}
const shot: ClipFn = (p, _t, _s, u) => {
  const aim = K(u, 0, 0, 0.22, 1, 0.78, 1, 1, 0), draw = K(u, 0.2, 0, 0.5, 1, 0.58, 1, 0.6, 0), loose = K(u, 0.58, 0, 0.62, 1, 0.8, 1, 1, 0);
  bowPose(p, Math.max(draw, loose * 0), aim, loose);
};
const multishot: ClipFn = (p, _t, _s, u) => {
  const aim = K(u, 0, 0, 0.14, 1, 0.88, 1, 1, 0);
  const cyc = (v: number) => K(u, v, 0, v + 0.13, 1, v + 0.16, 1, v + 0.18, 0);
  const draw = Math.max(cyc(0.12), cyc(0.36), cyc(0.6));
  const loose = Math.max(K(u, 0.28, 0, 0.3, 1, 0.36, 0), K(u, 0.52, 0, 0.54, 1, 0.6, 0), K(u, 0.76, 0, 0.78, 1, 0.9, 1, 1, 0));
  bowPose(p, draw, aim, loose * 0.8);
  p.add(hips, 0, 0.25 * sin(u * PI) * (u - 0.5), 0);
};
const throwClip: ClipFn = (p, _t, _s, u) => {
  const a = K(u, 0, 0, 0.36, 1, 0.46, 0), b = Kq(u, 0.36, 0, 0.46, 1) * K(u, 0.46, 1, 0.65, 1, 1, 0);
  p.to(armR, -2.6, 0, -0.6, a).to(foreR, -1.6, 0, 0, a).to(chest, -0.15, -0.6, 0, a).to(armL, -1.2, 0, 0.3, a).move(0, 0, -0.04 * a);
  p.to(armR, -1.1, 0, 0.3, b).to(foreR, -0.15, 0, 0, b).to(chest, 0.3, 0.5, 0, b).to(armL, 0.4, 0, 0.3, b).move(0, -0.03 * b, 0.08 * b);
  p.add(legL, -0.45 * b, 0, 0).add(shinL, 0.4 * b).add(legR, 0.3 * b + 0.2 * a, 0, 0);
};
/** staff / hand thrust forward — bolts and lances */
const castForward: ClipFn = (p, t, _s, u) => {
  const a = K(u, 0, 0, 0.36, 1, 0.48, 0), b = Kq(u, 0.36, 0, 0.48, 1) * K(u, 0.48, 1, 0.7, 1, 1, 0);
  p.to(armR, 0.35, 0, -0.4, a).to(foreR, -1.5, 0, 0, a).to(chest, -0.1, -0.45, 0, a).to(armL, -0.9, 0, 0.5, a).to(foreL, -1.2, -0.5, 0, a).move(0, 0.015 * a, -0.03 * a);
  p.add(handR, 0, 0, 0.25 * a * sin(t * 22));
  p.to(armR, -1.5, 0, 0.1, b).to(foreR, -0.35, 0, 0, b).to(chest, 0.16, 0.35, 0, b).to(armL, 0.3, 0, 0.6, b).to(foreL, -0.5, 0, 0, b).move(0, -0.02 * b, 0.06 * b);
  p.add(legL, -0.3 * b, 0, 0).add(shinL, 0.25 * b).add(head, 0.05 * b - 0.1 * a, 0, 0);
  p.add(cape1, 0.4 * b, 0, 0).add(cape2, 0.6 * b, 0, 0).add(aux, 0.3 * b - 0.2 * a, 0, 0);
};
/** staff raised high, then brought down — bursts and big spells */
const castUp: ClipFn = (p, t, _s, u) => {
  const a = K(u, 0, 0, 0.42, 1, 0.54, 0), b = Kq(u, 0.42, 0, 0.54, 1) * K(u, 0.54, 1, 0.74, 1, 1, 0);
  p.to(armR, -2.75, 0, -0.3, a).to(foreR, -0.35, 0, 0, a).to(handR, 1.3, 0, 0, a).to(armL, -2.3, 0, 0.7, a).to(foreL, -0.7, 0, 0, a);
  p.to(spine, -0.2, 0, 0, a).to(head, -0.4, 0, 0, a).move(0, 0.03 * a + 0.006 * a * sin(t * 30), 0);
  p.to(armR, -1.2, 0, 0, b).to(foreR, -0.5, 0, 0, b).to(armL, -1.1, 0, 0.3, b).to(foreL, -0.4, 0, 0, b);
  p.to(spine, 0.32, 0, 0, b).to(head, -0.1, 0, 0, b).move(0, -0.05 * b, 0.04 * b);
  p.add(legL, -0.2 * b, 0, 0.1 * b).add(shinL, 0.4 * b).add(legR, 0, 0, -0.1 * b).add(shinR, 0.3 * b);
  p.add(cape1, -0.2 * a + 0.5 * b, 0, 0).add(cape2, -0.3 * a + 0.7 * b, 0, 0).add(aux, -0.3 * a + 0.3 * b, 0, 0);
};
/** low sweeping arc — fields laid on the ground */
const castSweep: ClipFn = (p, _t, _s, u) => {
  const a = K(u, 0, 0, 0.32, 1, 0.42, 0), b = K(u, 0.32, 0, 0.66, 1, 0.8, 1, 1, 0), w = K(u, 0.32, 0, 0.66, 1);
  p.to(armR, -0.9, 0, 0.8, a).to(foreR, -1.3, 0, 0, a).to(chest, 0.1, 0.7, 0, a).move(0, -0.03 * a, 0);
  p.to(armR, -1.15, 0, 0.6 - 1.7 * w, b).to(foreR, -0.3, 0, 0, b).to(chest, 0.2, 0.6 - 1.2 * w, 0, b).to(spine, 0.2, 0, 0, b).move(0, -0.05 * b, 0.03 * b);
  p.to(armL, -0.3, 0, 0.9, b).to(foreL, -0.6, 0, 0, b).add(legL, -0.2 * b, 0, 0.12 * b).add(shinL, 0.4 * b).add(shinR, 0.35 * b).add(legR, -0.1 * b, 0, -0.12 * b);
  p.add(cape1, 0.2 * b, 0, 0.3 * (w - 0.5) * b).add(cape2, 0.3 * b, 0, 0.5 * (w - 0.5) * b);
};
/** gentle upward offering — heals, blessings, barriers */
const castGentle: ClipFn = (p, t, _s, u) => {
  const a = K(u, 0, 0, 0.3, 1, 0.4, 0.6, 0.5, 0), b = K(u, 0.3, 0, 0.5, 1, 0.78, 1, 1, 0);
  p.to(armL, -0.5, -0.3, 0.2, a).to(foreL, -1.7, -0.6, 0, a).to(head, 0.25, 0, 0, a).to(spine, 0.1, 0, 0, a);
  p.to(armL, -2.2, -0.2, 0.55, b).to(foreL, -0.55, -0.2, 0, b).to(handL, -0.5, 0, 0, b).to(head, -0.3, 0.1, 0, b).to(spine, -0.1, 0, 0, b).to(chest, -0.1, 0, 0, b);
  p.to(armR, -0.6, 0, -0.45, b * 0.8).to(foreR, -1.0, 0, 0, b * 0.8).move(0, 0.02 * b + 0.004 * b * sin(t * 6), 0);
  p.add(cape1, -0.1 * b, 0, 0).add(aux, -0.2 * b, 0, 0);
};
/** kneel and plant — fields of restoration, stone wards */
const castGround: ClipFn = (p, _t, _s, u) => {
  const a = K(u, 0, 0, 0.3, 1, 0.42, 0.3, 0.5, 0), b = K(u, 0.3, 0, 0.48, 1, 0.78, 1, 1, 0);
  p.to(armR, -2.4, 0, -0.2, a).to(foreR, -0.6, 0, 0, a).move(0, 0.02 * a, 0);
  p.move(0, -0.13 * b, 0.02 * b).to(legL, -1.2, 0, 0.12, b).to(shinL, 1.35, 0, 0, b).to(legR, 0.15, 0, -0.1, b).to(shinR, 1.3, 0, 0, b);
  p.to(spine, 0.25, 0, 0, b).to(head, 0.25, 0, 0, b).to(armR, -1.15, 0, 0.1, b).to(foreR, -0.7, 0, 0, b).to(armL, -0.6, 0, 0.9, b).to(foreL, -0.5, 0, 0, b);
};
const howl: ClipFn = (p, t, _s, u) => {
  const a = K(u, 0, 0, 0.25, 1, 0.35, 0), b = K(u, 0.25, 0, 0.4, 1, 0.8, 1, 1, 0), sh = sin(t * 40) * 0.03 * b;
  p.to(spine, 0.35, 0, 0, a).to(armL, -0.4, 0, 0.3, a).to(armR, -0.4, 0, -0.3, a).move(0, -0.04 * a, 0);
  p.to(spine, -0.3, 0, 0, b).to(chest, -0.25, 0, 0, b).to(head, -0.55 + sh, 0, 0, b).move(0, 0.03 * b, 0);
  p.to(armL, -0.7, 0, 1.3, b).to(foreL, -1.0 + sh, 0, 0, b).to(armR, -2.6, 0, -0.5, b).to(foreR, -0.5 + sh, 0, 0, b);
};
const guardUp: ClipFn = (p, t, s, u) => { const w = K(u, 0, 0, 0.5, 1.15, 0.75, 1); const q = new Pose().copy(p); guardIdle(q, t, s, 0); p.lerp(q, Math.min(1.15, w)); };
/** evasive hop / dodge roll feel */
const step: ClipFn = (p, _t, _s, u) => {
  const a = K(u, 0, 0, 0.2, 1, 0.3, 0), air = K(u, 0.2, 0, 0.4, 1, 0.65, 1, 0.8, 0), land = K(u, 0.7, 0, 0.82, 1, 1, 0);
  p.move(0, -0.07 * a + 0.12 * sin(K(u, 0.2, 0, 0.8, 1) * PI) - 0.06 * land, 0);
  p.add(legL, -0.5 * a - 0.9 * air - 0.4 * land, 0, 0).add(shinL, 0.9 * a + 1.3 * air + 0.7 * land).add(legR, -0.4 * a - 0.5 * air - 0.3 * land, 0, 0).add(shinR, 0.8 * a + 1.5 * air + 0.6 * land);
  p.add(spine, 0.3 * a + 0.25 * air + 0.3 * land, 0, 0).add(armL, 0.4 * air, 0, 0.6 * air).add(armR, 0.5 * air, 0, -0.5 * air);
  p.add(cape1, 0.6 * air, 0, 0).add(cape2, 0.8 * air, 0, 0).add(aux, 0.5 * air, 0, 0).add(aux2, 0.5 * air, 0, 0);
};
const dodge: ClipFn = (p, _t, _s, u) => {
  const a = K(u, 0, 0, 0.3, 1, 0.6, 1, 1, 0);
  p.move(0.07 * a, -0.03 * a, -0.05 * a).add(spine, -0.15 * a, 0, -0.35 * a).add(chest, 0, -0.3 * a, -0.2 * a).add(head, 0, 0.3 * a, 0.2 * a);
  p.add(legL, 0, 0, 0.25 * a).add(shinL, 0.4 * a).add(armL, 0, 0, 0.5 * a).add(armR, 0.3 * a, 0, -0.3 * a);
};
const block: ClipFn = (p, t, s, u) => {
  const a = K(u, 0, 0, 0.22, 1, 0.6, 1, 1, 0), jolt = K(u, 0.25, 0, 0.32, 1, 0.6, 0);
  if (s.shield) { const q = new Pose().copy(p); guardIdle(q, t, s, 0); p.lerp(q, a); p.move(0, 0, -0.04 * jolt).add(spine, -0.1 * jolt, 0, 0); }
  else { p.to(armR, -1.3, 0, 0.5, a).to(foreR, -1.5, 0, 0, a).to(armL, -1.2, 0, -0.2, a * 0.7).to(foreL, -1.4, 0, 0, a * 0.7).move(0, -0.02 * a, -0.05 * jolt).add(spine, -0.12 * jolt, 0, 0); }
};
const hit: ClipFn = (p, t, _s, u) => {
  const a = K(u, 0, 0, 0.14, 1, 0.45, 0.5, 1, 0), sh = sin(t * 45) * 0.03 * (1 - u);
  p.move(sh, -0.02 * a, -0.07 * a).add(spine, -0.3 * a, 0.15 * a, 0).add(chest, -0.25 * a, 0.25 * a, 0).add(head, 0.35 * a, -0.2 * a, 0.1 * a);
  p.add(armL, 0.35 * a, 0, 0.45 * a).add(armR, 0.3 * a, 0, -0.4 * a).add(legR, 0.25 * a, 0, 0).add(shinL, 0.25 * a);
  p.squash = 1 - 0.05 * K(u, 0, 0, 0.1, 1, 0.3, 0);
};
const stagger: ClipFn = (p, t, _s, u) => {
  const a = K(u, 0, 0, 0.1, 1, 0.7, 1, 1, 0), w = sin(t * 7) * a;
  p.move(0.03 * w, -0.04 * a, -0.06 * a).add(spine, -0.2 * a + 0.1 * w, 0, 0.2 * w).add(head, 0.3 * a, 0.3 * w, 0.25 * w);
  p.add(armL, 0.2, 0, 0.7 * a).add(armR, 0.2, 0, -0.7 * a).add(foreL, 0.5 * a).add(foreR, 0.5 * a).add(shinL, 0.3 * a).add(shinR, 0.2 * a);
};
const defeat: ClipFn = (p, t, s, u) => {
  const a = K(u, 0, 0, 0.18, 1, 0.4, 1, 0.5, 0), kneel = K(u, 0.22, 0, 0.5, 1, 0.7, 1, 0.85, 0), fall = Kq(u, 0.6, 0, 0.9, 1);
  p.add(spine, -0.35 * a, 0, 0.1 * a).add(head, 0.4 * a, 0, 0).add(armL, 0.3 * a, 0, 0.7 * a).add(armR, 0.3 * a, 0, -0.7 * a).move(0, 0, -0.05 * a);
  p.move(0, -0.2 * kneel, 0).add(legL, -0.7 * kneel, 0, 0).add(shinL, 1.7 * kneel).add(legR, -0.5 * kneel, 0, 0).add(shinR, 1.7 * kneel).add(spine, 0.4 * kneel, 0, 0).add(head, 0.4 * kneel, 0, 0);
  if (fall > 0) { const q = new Pose(); downed(q, t, s, 0); p.lerp(q, fall); }
  p.squash = 1 - 0.04 * K(u, 0.88, 0, 0.93, 1, 1, 0);
};
const revive: ClipFn = (p, t, s, u) => {
  const q = new Pose(); downed(q, t, s, 0);
  const w = 1 - K(u, 0.1, 0, 0.75, 1), kneel = K(u, 0.1, 0, 0.5, 1, 0.75, 0.6, 1, 0);
  p.move(0, -0.15 * kneel, 0).add(legL, -0.9 * kneel, 0, 0).add(shinL, 1.4 * kneel).add(shinR, 1.2 * kneel).add(spine, 0.3 * kneel, 0, 0);
  p.lerp(q, w);
};
const victory: ClipFn = (p, t, s, u) => {
  const a = K(u, 0, 0, 0.12, 1, 0.22, 0), b = K(u, 0.14, 0, 0.3, 1, 0.82, 1, 1, 0), pulse = sin(t * 6) * b;
  p.move(0, -0.04 * a + 0.02 * b, 0);
  switch (s.stance) {
    case 'knight': // sword raised in salute, shield squared
      p.to(armR, -2.85, 0, -0.25, b).to(foreR, -0.3, 0, 0, b).to(handR, 1.55, 0, 0, b).to(chest, -0.2, 0, 0, b).to(head, -0.3, 0, 0, b); break;
    case 'mage': // staff aloft, free hand flourishing
      p.to(armR, -2.4, 0, -0.5, b).to(foreR, -0.5, 0, 0, b).to(handR, 1.1, 0, 0, b).to(armL, -1.0, 0, 1.0, b).to(foreL, -0.8 + 0.2 * pulse, 0, 0, b).to(head, -0.25, 0.2, 0, b); break;
    case 'ranger': // bow pumped overhead with a little hop
      p.to(armL, -2.8, 0, 0.4, b).to(foreL, -0.3 - 0.2 * pulse, 0, 0, b).to(armR, -0.6, 0, -1.1, b).to(foreR, -1.6, 0, 0, b).move(0, 0.03 * Math.abs(pulse), 0).to(head, -0.2, -0.2, 0, b); break;
    case 'cleric': // lantern lifted, head bowed in thanks
      p.to(armL, -2.3, -0.2, 0.4, b).to(foreL, -0.5, -0.2, 0, b).to(head, 0.2, 0, 0, b).to(armR, -0.5, 0, -0.3, b); break;
    default:
      p.to(armL, -2.7, 0, 0.5, b).to(foreL, -0.4 - 0.2 * pulse, 0, 0, b).to(armR, -2.7, 0, -0.5, b).to(foreR, -0.4 - 0.2 * pulse, 0, 0, b).move(0, 0.03 * Math.abs(pulse), 0);
  }
};
const select: ClipFn = (p, _t, _s, u) => {
  const a = K(u, 0, 0, 0.25, 1, 0.5, 0.4, 1, 0);
  p.move(0, 0.025 * sin(K(u, 0, 0, 0.5, 1) * PI), 0).add(chest, -0.14 * a, 0, 0).add(head, -0.14 * a, 0, 0).add(foreR, -0.3 * a, 0, 0).add(armR, -0.15 * a, 0, 0).add(armL, -0.1 * a, 0, 0.1 * a);
  p.squash = 1 + 0.04 * K(u, 0, 0, 0.2, 1, 0.5, 0);
};
const interact: ClipFn = (p, _t, _s, u) => {
  const a = K(u, 0, 0, 0.35, 1, 0.65, 1, 1, 0), w = sin(K(u, 0.3, 0, 0.7, 1) * PI * 2) * 0.12;
  p.to(armL, -1.3, -0.2, 0.15, a).to(foreL, -0.6 + w, -0.3, 0, a).to(spine, 0.25, -0.12, 0, a).to(head, 0.2, 0, 0, a).move(0, -0.03 * a, 0.03 * a);
  p.add(legL, -0.2 * a, 0, 0).add(shinL, 0.3 * a).add(shinR, 0.25 * a);
};
const awaken: ClipFn = (p, t, s, u) => {
  const q = new Pose(); dormant(q, t, s, 0);
  const w = 1 - K(u, 0.25, 0, 0.8, 1), sh = sin(t * 38) * 0.012 * K(u, 0, 0, 0.1, 1, 0.5, 1, 0.7, 0);
  const roar = K(u, 0.7, 0, 0.82, 1, 0.94, 1, 1, 0);
  p.to(armL, -0.4, 0, 1.0, roar).to(armR, -0.4, 0, -1.0, roar).to(chest, -0.2, 0, 0, roar).to(head, -0.3, 0, 0, roar);
  p.lerp(q, w); p.move(sh, 0, sh * 0.5);
};
const fear: ClipFn = (p, t, _s, u) => { const a = K(u, 0, 0, 0.2, 1, 0.8, 1, 1, 0); p.move(0, 0.02 * a, -0.05 * a).add(spine, -0.2 * a, 0, 0).add(armL, -0.9 * a, 0, 0.6 * a).add(armR, -0.9 * a, 0, -0.6 * a).add(foreL, -1.2 * a).add(foreR, -1.2 * a).add(head, 0, sin(t * 25) * 0.05 * a, 0); };
const nod: ClipFn = (p, _t, _s, u) => { p.add(head, 0.3 * sin(K(u, 0, 0, 1, 1) * PI * 2) * (1 - u) + 0.1 * sin(u * PI), 0, 0).add(chest, 0.05 * sin(u * PI), 0, 0); };

export const CLIPS: Record<string, ClipDef> = {
  idle: { dur: 1, loop: true, fn: idle }, walk: { dur: 1, loop: true, fn: walk }, run: { dur: 1, loop: true, fn: run },
  guardIdle: { dur: 1, loop: true, fn: guardIdle }, downed: { dur: 1, loop: true, fn: downed }, dormant: { dur: 1, loop: true, fn: dormant },
  cower: { dur: 1, loop: true, fn: cower }, talk: { dur: 1, loop: true, fn: talk }, cheer: { dur: 1, loop: true, fn: cheer }, work: { dur: 1, loop: true, fn: work },
  slash: { dur: 0.95, fn: slash, events: [[0.4, 'hit']] },
  overhead: { dur: 1.05, fn: overhead, events: [[0.44, 'hit']] },
  stab: { dur: 0.7, fn: stab, events: [[0.37, 'hit']] },
  bash: { dur: 0.9, fn: bash, events: [[0.41, 'hit']] },
  slam: { dur: 1.5, fn: slam, events: [[0.52, 'hit']] },
  stomp: { dur: 1.4, fn: stomp, events: [[0.5, 'hit']] },
  shot: { dur: 1.15, fn: shot, events: [[0.2, 'nock'], [0.59, 'release']] },
  multishot: { dur: 1.7, fn: multishot, events: [[0.29, 'release'], [0.53, 'release'], [0.77, 'release']] },
  throw: { dur: 0.95, fn: throwClip, events: [[0.44, 'release']] },
  castForward: { dur: 1.1, fn: castForward, events: [[0.08, 'charge'], [0.47, 'cast']] },
  castUp: { dur: 1.4, fn: castUp, events: [[0.08, 'charge'], [0.53, 'cast']] },
  castSweep: { dur: 1.3, fn: castSweep, events: [[0.08, 'charge'], [0.5, 'cast']] },
  castGentle: { dur: 1.4, fn: castGentle, events: [[0.08, 'charge'], [0.5, 'cast']] },
  castGround: { dur: 1.5, fn: castGround, events: [[0.08, 'charge'], [0.48, 'cast']] },
  howl: { dur: 1.4, fn: howl, events: [[0.38, 'cast']] },
  guardUp: { dur: 0.6, fn: guardUp, then: 'guardIdle', events: [[0.45, 'cast']], out: 0.01 },
  step: { dur: 0.7, fn: step, events: [[0.2, 'jump'], [0.8, 'land']] },
  dodge: { dur: 0.55, fn: dodge }, block: { dur: 0.6, fn: block, events: [[0.28, 'clang']] },
  hit: { dur: 0.5, fn: hit, in: 0.04 }, stagger: { dur: 1.0, fn: stagger, in: 0.05 },
  defeat: { dur: 1.5, fn: defeat, then: 'downed', events: [[0.9, 'thud']], in: 0.05, out: 0.01 },
  revive: { dur: 1.3, fn: revive, in: 0.01 },
  victory: { dur: 2.4, fn: victory }, select: { dur: 0.5, fn: select, in: 0.05 }, interact: { dur: 1.0, fn: interact, events: [[0.5, 'use']] },
  awaken: { dur: 2.8, fn: awaken, in: 0.01, events: [[0.72, 'roar']] }, fear: { dur: 0.9, fn: fear }, nod: { dur: 0.8, fn: nod },
};
/** ability `anim` keys (content) → clips */
export const ANIM_ALIAS: Record<string, string> = {
  slash: 'slash', bash: 'bash', guard: 'guardUp', charge: 'slash', cleave: 'overhead', stab: 'stab', throw: 'throw', howl: 'howl',
  bolt: 'castForward', fireburst: 'castUp', frost: 'castSweep', barrier: 'castGentle',
  shot: 'shot', pierce: 'shot', multishot: 'multishot', step: 'step',
  heal: 'castGentle', bless: 'castGentle', radiant: 'overhead', restore: 'castGround',
  thorns: 'castForward', rootstep: 'castGround', slam: 'slam', lance: 'castForward', tremor: 'stomp', stoneward: 'castGround',
};

interface Playing { def: ClipDef; name: string; t: number; fired: number; speed: number; resolve?: () => void; onEvent?: (name: string) => void }

export class Animator {
  private pose = new Pose(); private tmp = new Pose(); private tmp2 = new Pose();
  private base = 'idle'; private baseT = Math.random() * 10;
  private prevBase: string | null = null; private prevT = 0; private fade = 1; private fadeDur = 0.2;
  private action: Playing | null = null;
  /** head look-at, in figure-local yaw / pitch (radians) */
  lookYaw = 0; lookPitch = 0; private curYaw = 0; private curPitch = 0;
  /** additive flinch spring */
  private flinch = 0; private flinchV = 0;
  frozen = false;
  constructor(readonly rig: Rig, readonly style: Style) { this.sample(0); }

  get baseClip(): string { return this.base; }
  get busy(): boolean { return !!this.action; }

  setBase(name: string, fade = 0.2): void {
    if (name === this.base || !CLIPS[name]) return;
    this.prevBase = this.base; this.prevT = this.baseT; this.base = name; this.fade = 0; this.fadeDur = Math.max(0.001, fade);
  }
  /** play a one-shot; resolves when it ends (or is replaced) */
  play(name: string, opts: { speed?: number; onEvent?: (name: string) => void } = {}): Promise<void> {
    const def = CLIPS[name];
    if (!def) return Promise.resolve();
    if (def.loop) { this.setBase(name); return Promise.resolve(); }
    this.action?.resolve?.();
    return new Promise((resolve) => { this.action = { def, name, t: 0, fired: 0, speed: opts.speed ?? 1, resolve, onEvent: opts.onEvent }; });
  }
  stop(): void { this.action?.resolve?.(); this.action = null; }
  impulse(v = 1): void { this.flinchV += 6 * v; }

  update(dt: number): void {
    if (this.frozen) return;
    this.baseT += dt;
    if (this.prevBase) { this.prevT += dt; this.fade += dt / this.fadeDur; if (this.fade >= 1) this.prevBase = null; }
    const a = this.action;
    if (a) {
      const before = a.t / a.def.dur;
      a.t += dt * a.speed;
      const u = a.t / a.def.dur;
      for (const [eu, name] of a.def.events ?? []) if (eu > before && eu <= u) a.onEvent?.(name);
      if (u >= 1) {
        if (a.def.then) { this.base = a.def.then; this.prevBase = null; this.baseT = 0; }
        this.action = null; a.resolve?.();
      }
    }
    // springs
    // integrated in small fixed steps: a long frame (fast-forward, a background tab) must never blow the spring up
    if (dt > 0.6) { this.flinch = 0; this.flinchV = 0; }
    else for (let rem = dt; rem > 1e-6; rem -= 1 / 120) { const h = Math.min(rem, 1 / 120); this.flinchV += (-this.flinch * 120 - this.flinchV * 14) * h; this.flinch += this.flinchV * h; }
    if (!Number.isFinite(this.flinch) || !Number.isFinite(this.flinchV)) { this.flinch = 0; this.flinchV = 0; }
    const k = 1 - Math.exp(-dt * 7);
    this.curYaw += (this.lookYaw - this.curYaw) * k; this.curPitch += (this.lookPitch - this.curPitch) * k;
    this.sample(dt);
  }

  private evalBase(name: string, t: number, out: Pose): void {
    out.reset();
    if (name !== 'downed' && name !== 'dormant') rest(out, this.style);
    CLIPS[name].fn(out, t, this.style, 0);
  }
  private sample(_dt: number): void {
    const p = this.pose;
    this.evalBase(this.base, this.baseT, p);
    if (this.prevBase) { this.evalBase(this.prevBase, this.prevT, this.tmp); const w = this.fade * this.fade * (3 - 2 * this.fade); this.tmp.lerp(p, w); p.copy(this.tmp); }
    const a = this.action;
    if (a) {
      const q = this.tmp2; q.reset(); rest(q, this.style);
      if (this.style.float) q.move(0, this.style.float, 0);
      const u = Math.min(1, a.t / a.def.dur);
      a.def.fn(q, a.t, this.style, u);
      const tin = a.def.in ?? 0.12, tout = a.def.out ?? 0.18, rem = a.def.dur - a.t;
      const w = Math.min(1, a.t / tin) * Math.min(1, Math.max(0, rem) / tout);
      p.lerp(q, w * w * (3 - 2 * w));
    }
    const live = this.base !== 'downed' && this.base !== 'dormant';
    if (live) {
      p.add(B.head, this.curPitch * 0.7, this.curYaw * 0.65, 0).add(B.chest, this.curPitch * 0.2, this.curYaw * 0.25, 0);
      p.add(B.spine, -this.flinch * 0.5, 0, 0).add(B.head, this.flinch * 0.4, 0, 0);
    }
    p.apply(this.rig);
  }
}
void hips; void handL; void aux2; void cape1; void cape2; void aux;
