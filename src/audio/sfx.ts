/**
 * SFX recipes. Each recipe paints one sound into a voice builder (`V`) — no assets, all synthesis.
 * Palette: wood, felt, brass, parchment, small bells, plucked strings. Nothing harsh, nothing bleepy.
 *
 * Loudness is NOT tuned by ear in here: every recipe is written at a comfortable raw level and the
 * verification page (dev/audio.html) measures each one and produces `SFX_TRIM` (sfxTrim.ts) so that
 * each sound lands on the loudness target of its role.
 */
import { V, hz } from './kit';
import { SFX_TRIM } from './sfxTrim';

export const SFX_NAMES = [
  'ui_hover', 'ui_click', 'ui_open', 'ui_close', 'ui_deny', 'select', 'card_flip', 'card_slide', 'page_turn', 'coin',
  'dice_shake', 'dice_hit', 'dice_dice', 'dice_settle', 'roll_success', 'roll_fail', 'crit', 'fumble',
  'step_grass', 'step_stone', 'step_wood', 'step_water', 'piece_lift', 'piece_set',
  'sword_swing', 'sword_hit', 'shield_bash', 'shield_block', 'bow_draw', 'arrow_release', 'arrow_hit', 'javelin_throw',
  'magic_charge', 'arcane_bolt', 'arcane_hit', 'fire_cast', 'fire_burst', 'frost_cast', 'frost_crackle', 'barrier', 'heal', 'bless', 'radiant', 'restore',
  'hit_flesh', 'hit_armor', 'miss_whoosh', 'downed', 'revive', 'knockback_thud', 'shatter',
  'goblin_grunt', 'goblin_die', 'goblin_howl', 'bones_rattle', 'bones_collapse', 'bones_rise', 'spirit_chime', 'spirit_thorn', 'spirit_die',
  'stone_step', 'stone_slam', 'stone_grind', 'rune_hum', 'tremor_warn', 'tremor_erupt', 'sentinel_wake', 'sentinel_die', 'sentinel_calm', 'rune_lance',
  'door_open', 'gate_open', 'secret_open', 'chest_open', 'lever', 'crystal_activate', 'pylon_down', 'trap_darts', 'campfire_light', 'brazier_light', 'splash',
  'item_get', 'objective_new', 'objective_done', 'chapter', 'reveal_mist', 'reveal_room', 'turn_player', 'turn_enemy', 'combat_start', 'victory_sting', 'defeat_sting', 'lantern_restore',
] as const;

export type SfxName = (typeof SFX_NAMES)[number];

/**
 * Roles give each sound its place in the mix. `lufs` is the target momentary loudness (K-weighted,
 * dBFS, measured after the master chain at default volumes); `peak` caps the sample peak for the role.
 * `prio` decides who survives when the voice cap is hit (higher wins).
 */
export type SfxRole =
  | 'ui_soft' | 'ui' | 'step' | 'small' | 'dice' | 'light' | 'cast' | 'creature' | 'world'
  | 'notify' | 'hit' | 'impact' | 'sting' | 'huge';

export const SFX_ROLES: Record<SfxRole, { lufs: number; peak: number; prio: number }> = {
  ui_soft: { lufs: -40, peak: 0.1, prio: 0 },
  ui: { lufs: -33, peak: 0.2, prio: 1 },
  step: { lufs: -31, peak: 0.25, prio: 0 },
  small: { lufs: -29, peak: 0.3, prio: 1 },
  dice: { lufs: -24, peak: 0.45, prio: 2 },
  light: { lufs: -27, peak: 0.35, prio: 1 },
  cast: { lufs: -24, peak: 0.45, prio: 2 },
  creature: { lufs: -24, peak: 0.45, prio: 2 },
  world: { lufs: -25, peak: 0.45, prio: 2 },
  notify: { lufs: -24, peak: 0.45, prio: 3 },
  hit: { lufs: -21, peak: 0.6, prio: 2 },
  impact: { lufs: -19, peak: 0.7, prio: 3 },
  sting: { lufs: -17, peak: 0.8, prio: 4 },
  huge: { lufs: -16, peak: 0.85, prio: 4 },
};

export interface SfxDef {
  fn: (v: V) => void;
  role: SfxRole;
  /** reverb send 0..1 */
  rev: number;
  /** how much the music ducks (0..1) while this plays */
  duck?: number;
  /** minimum seconds between two triggers of this sound (rapid repeats are merged) */
  gap?: number;
}

const D4 = 62, A4 = 69, B4 = 71, D5 = 74, Fs5 = 78, A5 = 81, D6 = 86;

function sparkles(v: V, n: number, t0: number, t1: number, fLo: number, fHi: number, g: number): void {
  for (let i = 0; i < n; i++) {
    v.bell(v.r(t0, t1), { f: v.r(fLo, fHi), g: g * v.r(0.4, 1), d: v.r(0.12, 0.3), k: 'glass', pan: v.r(-0.7, 0.7) });
  }
}

function crackles(v: V, n: number, t0: number, t1: number, g: number): void {
  for (let i = 0; i < n; i++) {
    const u = v.r();
    v.nz(v.r(t0, t1), { g: g * u * u + g * 0.1, a: 0.0005, d: v.r(0.005, 0.018), f: v.r(1300, 5200), q: v.r(1, 3), pan: v.r(-0.4, 0.4) });
  }
}

function grind(v: V, dt: number, len: number, g: number): void {
  v.nz(dt, { c: 'p', g: 0.9 * g, a: 0.1, h: len * 0.5, d: len * 0.4, hp: 130, f: 340, f2: 250, q: 1.1, trem: 27, tremDepth: 0.7 });
  v.nz(dt, { c: 'p', g: 0.25 * g, a: 0.1, h: len * 0.5, d: len * 0.35, f: 1300, f2: 900, q: 1.5, trem: 41, tremDepth: 0.8 });
  v.tone(dt, { type: 'triangle', f: 62, f2: 52, g: 0.22 * g, a: 0.1, h: len * 0.45, d: len * 0.4 });
  v.creak(dt + 0.05, { f: 22, f2: 16, d: len * 0.85, g: 0.12 * g, bp: 700, bp2: 1100, q: 6 });
}

const R: Record<SfxName, SfxDef> = {
  // ───────────────────────────── UI: felt, wood, parchment, a little brass ─────────────────────────────
  ui_hover: {
    role: 'ui_soft', rev: 0, gap: 0.03,
    fn: (v) => {
      v.nz(0, { g: 0.25, a: 0.002, d: 0.018, f: 2600, q: 1.5 });
      v.tone(0, { f: 1250 * v.r(0.97, 1.03), g: 0.12, a: 0.002, d: 0.03 });
    },
  },
  ui_click: {
    role: 'ui', rev: 0.02, gap: 0.03,
    fn: (v) => {
      v.knock(0, { m: 'wood', f: 820 * v.r(0.97, 1.03), g: 0.5, d: 0.035 });
      v.tone(0.004, { f: 2400, g: 0.05, a: 0.001, d: 0.03 });
    },
  },
  ui_open: {
    role: 'ui', rev: 0.08,
    fn: (v) => {
      v.nz(0, { c: 'p', g: 0.3, a: 0.05, d: 0.16, f: 2200, f2: 4800, q: 0.9 });
      v.pluck(0.03, { f: hz(D5), g: 0.35, bright: 0.6 });
      v.pluck(0.11, { f: hz(A5), g: 0.3, bright: 0.6 });
    },
  },
  ui_close: {
    role: 'ui', rev: 0.06,
    fn: (v) => {
      v.nz(0, { c: 'p', g: 0.28, a: 0.02, d: 0.14, f: 4200, f2: 1800, q: 0.9 });
      v.pluck(0.02, { f: hz(A5), g: 0.26, bright: 0.5 });
      v.pluck(0.09, { f: hz(D5), g: 0.3, bright: 0.5 });
      v.knock(0.15, { m: 'felt', f: 160, g: 0.25 });
    },
  },
  ui_deny: {
    role: 'ui', rev: 0.02,
    fn: (v) => {
      v.knock(0, { m: 'wood', f: 250, g: 0.5, d: 0.06, bright: 0.6 });
      v.knock(0.11, { m: 'wood', f: 196, g: 0.45, d: 0.07, bright: 0.6 });
      v.tone(0, { f: 125, g: 0.1, a: 0.003, d: 0.07 });
    },
  },
  select: {
    role: 'ui', rev: 0.08, gap: 0.04,
    fn: (v) => {
      v.pluck(0, { f: hz(76), g: 0.4, bright: 0.8 });
      v.bell(0, { f: hz(88), g: 0.1, d: 0.35, k: 'chime' });
    },
  },
  card_flip: {
    role: 'ui', rev: 0.03,
    fn: (v) => {
      v.nz(0, { g: 0.4, a: 0.002, d: 0.035, f: 3200, q: 0.7, hp: 1500 });
      v.nz(0.045, { c: 'p', g: 0.35, a: 0.004, d: 0.06, f: 900, q: 0.8 });
      v.knock(0.05, { m: 'felt', f: 210, g: 0.2 });
    },
  },
  card_slide: {
    role: 'ui', rev: 0.02,
    fn: (v) => {
      v.nz(0, { c: 'p', g: 0.35, a: 0.05, d: 0.14, f: 1700 * v.r(0.9, 1.1), f2: 3600, q: 0.8 });
    },
  },
  page_turn: {
    role: 'ui', rev: 0.05,
    fn: (v) => {
      v.nz(0, { c: 'p', g: 0.3, a: 0.07, d: 0.2, f: 1800, f2: 4500, q: 0.7 });
      for (let i = 0; i < 4; i++) v.nz(0.05 + i * 0.045 + v.r(0, 0.015), { g: 0.18 * v.r(0.4, 1), a: 0.004, d: 0.03, f: v.r(3000, 5500), q: 1.2 });
      v.nz(0.27, { c: 'p', g: 0.3, a: 0.005, d: 0.07, f: 700, q: 0.7 });
    },
  },
  coin: {
    role: 'small', rev: 0.1,
    fn: (v) => {
      const f = 3100 * v.r(0.94, 1.06);
      v.bell(0, { f, g: 0.35, d: 0.5, k: 'coin' });
      v.nz(0, { g: 0.2, a: 0.001, d: 0.01, hp: 4000 });
      v.bell(0.085, { f: f * 1.03, g: 0.18, d: 0.35, k: 'coin' });
      v.bell(0.15, { f: f * 0.985, g: 0.09, d: 0.25, k: 'coin' });
    },
  },

  // ───────────────────────────────────────────── Dice ─────────────────────────────────────────────
  dice_shake: {
    role: 'small', rev: 0.03,
    fn: (v) => {
      const n = 6 + Math.floor(v.r(0, 3));
      let t = 0;
      for (let i = 0; i < n; i++) {
        v.knock(t + v.r(0, 0.012), { m: 'bone', f: 1500 * v.r(0.75, 1.3), g: 0.3 * v.r(0.5, 1), d: 0.03, bright: 0.6, pan: v.r(-0.2, 0.2) });
        t += v.r(0.045, 0.08);
      }
      v.nz(0, { c: 'p', g: 0.12, a: 0.05, d: 0.35, ft: 'lowpass', f: 900 });
    },
  },
  dice_hit: {
    role: 'dice', rev: 0.05, gap: 0.012,
    fn: (v) => {
      // A die landing on felt-over-wood. Strength opens the tone up, and every call is re-voiced:
      // `c` is how the die lands (0 = flat on a face: soft thud … 1 = on a corner: bright tick),
      // and the thud, the tray and the die itself are each tuned independently.
      const s = v.s;
      const c = v.r();
      const pT = v.r(0.8, 1.22), pK = v.r(0.78, 1.28), pD = v.r(0.75, 1.3);
      const br = 0.5 + 0.75 * s;
      v.tone(0, { f: 150 * pT, f2: 95 * pT, g: 0.5 * (0.35 + 0.65 * s) * (1.15 - 0.6 * c), a: 0.001, d: 0.07 });
      v.knock(v.r(0, 0.003), { m: 'wood', f: 470 * pK * (0.9 + 0.3 * s), g: (0.45 * s + 0.08) * v.r(0.7, 1.1), d: 0.05, bright: br });
      v.knock(v.r(0, 0.002), { m: 'bone', f: 1700 * pD * (0.85 + 0.3 * c), g: (0.22 * s + 0.03) * (0.45 + 0.9 * c), d: 0.022, bright: br });
      v.nz(0, { g: (0.25 * s * s + 0.02) * (0.5 + c), a: 0.0005, d: 0.012 + 0.01 * s, hp: 2500, ft: 'lowpass', f: 4200 * br, q: 0.8 });
      v.nz(0, { c: 'p', g: 0.15, a: 0.002, d: 0.05, ft: 'lowpass', f: 500 + 600 * s });
      // now and then the die rocks over an edge: a second, softer tick right behind the first
      if (v.r() < 0.3) v.knock(v.r(0.03, 0.06), { m: 'bone', f: 1900 * pD, g: (0.1 * s + 0.02) * v.r(0.5, 1), d: 0.018, bright: br });
    },
  },
  dice_dice: {
    role: 'small', rev: 0.04, gap: 0.012,
    fn: (v) => {
      const p = v.r(0.8, 1.25);
      v.knock(0, { m: 'bone', f: 2300 * p, g: 0.5, d: 0.028, bright: 0.7 + 0.5 * v.s });
      v.tone(0, { f: 700 * p, g: 0.15, a: 0.001, d: 0.02 });
    },
  },
  dice_settle: {
    role: 'small', rev: 0.04,
    fn: (v) => {
      const taps: Array<[number, number]> = [[0, 0.45], [0.07, 0.3], [0.12, 0.2], [0.155, 0.12]];
      for (const [dt, g] of taps) {
        v.knock(dt, { m: 'wood', f: 520 * v.r(0.9, 1.1), g, d: 0.04, bright: 0.8 });
        v.tone(dt, { f: 140, f2: 100, g: g * 0.6, a: 0.001, d: 0.05 });
      }
    },
  },
  roll_success: {
    role: 'notify', rev: 0.15, duck: 0.15,
    fn: (v) => {
      v.pluck(0, { f: hz(D5), g: 0.5, bright: 0.8 });
      v.pluck(0.09, { f: hz(A5), g: 0.5, bright: 0.8 });
      v.bell(0.09, { f: hz(93), g: 0.14, d: 0.7, k: 'chime' });
    },
  },
  roll_fail: {
    role: 'notify', rev: 0.08, duck: 0.1,
    fn: (v) => {
      v.pluck(0, { f: hz(65), g: 0.5, bright: 0.2, d: 0.25 });
      v.pluck(0.13, { f: hz(D4), g: 0.45, bright: 0.2, d: 0.4 });
      v.knock(0.13, { m: 'felt', f: 120, g: 0.3 });
    },
  },
  crit: {
    role: 'sting', rev: 0.25, duck: 0.45,
    fn: (v) => {
      v.tone(0, { f: 120, f2: 60, g: 0.5, a: 0.002, d: 0.25 });
      v.nz(0, { g: 0.3, a: 0.002, d: 0.12, hp: 5000 });
      [D5, A5, D6, 90].forEach((m, i) => {
        v.bell(i * 0.055, { f: hz(m), g: 0.3, d: 0.9 - 0.1 * i, k: 'bell' });
        v.pluck(i * 0.055, { f: hz(m), g: 0.35, bright: 1 });
      });
      sparkles(v, 8, 0.15, 0.7, 2500, 6000, 0.05);
      v.nz(0.1, { g: 0.08, a: 0.2, d: 0.6, hp: 6000 });
    },
  },
  fumble: {
    role: 'notify', rev: 0.08, duck: 0.2,
    fn: (v) => {
      v.pluck(0, { f: hz(57), g: 0.5, bright: 0.3, d: 0.3 });
      v.tone(0.02, { type: 'triangle', f: 220, f2: 98, g: 0.3, a: 0.02, d: 0.45, vib: 25, vibRate: 7, lp: 900 });
      v.knock(0.4, { m: 'wood', f: 140, g: 0.5, d: 0.08 });
      v.knock(0.47, { m: 'bone', f: 900, g: 0.2 });
    },
  },

  // ───────────────────────────────────── Movement & miniatures ─────────────────────────────────────
  step_grass: {
    role: 'step', rev: 0.03, gap: 0.04,
    fn: (v) => {
      v.nz(0, { c: 'p', g: 0.4, a: 0.012, d: 0.08, f: 1500 * v.r(0.8, 1.25), q: 0.7 });
      v.nz(0.02, { g: 0.12, a: 0.01, d: 0.05, hp: 3500 });
      v.tone(0, { f: 85, f2: 60, g: 0.25, a: 0.004, d: 0.06 });
    },
  },
  step_stone: {
    role: 'step', rev: 0.1, gap: 0.04,
    fn: (v) => {
      v.knock(0, { m: 'stone', f: 330 * v.r(0.85, 1.15), g: 0.4, d: 0.04 });
      v.nz(0.005, { g: 0.15, a: 0.002, d: 0.03, f: 3500, q: 0.8 });
      v.tone(0, { f: 110, f2: 70, g: 0.3, a: 0.002, d: 0.05 });
    },
  },
  step_wood: {
    role: 'step', rev: 0.05, gap: 0.04,
    fn: (v) => {
      v.knock(0, { m: 'wood', f: 210 * v.r(0.85, 1.15), g: 0.55, d: 0.07 });
      v.tone(0, { f: 95, f2: 70, g: 0.3, a: 0.002, d: 0.08 });
      v.nz(0, { g: 0.1, a: 0.001, d: 0.015, f: 2200, q: 1 });
    },
  },
  step_water: {
    role: 'step', rev: 0.08, gap: 0.04,
    fn: (v) => {
      v.nz(0, { c: 'p', g: 0.4, a: 0.008, d: 0.13, f: 1600 * v.r(0.8, 1.2), f2: 600, q: 0.8 });
      for (let i = 0; i < 3; i++) {
        const f = v.r(500, 1000);
        v.tone(0.03 + i * v.r(0.02, 0.045), { f, f2: f * 1.6, g: 0.15, a: 0.004, d: 0.04 });
      }
      v.tone(0, { f: 90, f2: 60, g: 0.2, a: 0.004, d: 0.06 });
    },
  },
  piece_lift: {
    role: 'small', rev: 0.03,
    fn: (v) => {
      v.nz(0, { c: 'p', g: 0.25, a: 0.03, d: 0.07, f: 900, f2: 2600, q: 0.8 });
      v.knock(0, { m: 'wood', f: 900 * v.r(0.95, 1.05), g: 0.2, d: 0.025 });
    },
  },
  piece_set: {
    role: 'small', rev: 0.05,
    fn: (v) => {
      v.knock(0, { m: 'wood', f: 290 * v.r(0.92, 1.08), g: 0.5, d: 0.055 });
      v.knock(0, { m: 'felt', f: 130, g: 0.45 });
      v.nz(0, { g: 0.08, a: 0.001, d: 0.012, f: 2600, q: 1 });
    },
  },

  // ───────────────────────────────────────── Martial combat ─────────────────────────────────────────
  sword_swing: {
    role: 'light', rev: 0.08,
    fn: (v) => {
      v.nz(0, { c: 'p', g: 0.5, a: 0.09, d: 0.16, f: 700, fm: 2600 * (0.8 + 0.4 * v.s), f2: 1100, q: 1.1 });
      v.nz(0.03, { g: 0.12, a: 0.08, d: 0.1, hp: 5000 });
      v.tone(0.05, { f: 5200, g: 0.02, a: 0.05, d: 0.12 });
    },
  },
  sword_hit: {
    role: 'hit', rev: 0.12, duck: 0.15,
    fn: (v) => {
      const p = v.r(0.92, 1.08);
      v.knock(0, { m: 'metal', f: 1250 * p, g: 0.4, d: 0.3 });
      v.knock(0.003, { m: 'metal', f: 1870 * p, g: 0.2, d: 0.22 });
      v.nz(0, { g: 0.4, a: 0.0005, d: 0.03, hp: 2500 });
      v.tone(0, { f: 160, f2: 80, g: 0.35, a: 0.001, d: 0.09 });
    },
  },
  shield_bash: {
    role: 'hit', rev: 0.1, duck: 0.15,
    fn: (v) => {
      v.tone(0, { f: 130, f2: 55, g: 0.6, a: 0.002, d: 0.2 });
      v.knock(0, { m: 'wood', f: 230, g: 0.5, d: 0.09 });
      v.knock(0.004, { m: 'metal', f: 640, g: 0.2, d: 0.15 });
      v.nz(0, { c: 'p', g: 0.4, a: 0.001, d: 0.06, ft: 'lowpass', f: 1800 });
    },
  },
  shield_block: {
    role: 'hit', rev: 0.1, duck: 0.1,
    fn: (v) => {
      v.knock(0, { m: 'metal', f: 560 * v.r(0.93, 1.07), g: 0.45, d: 0.16 });
      v.knock(0, { m: 'wood', f: 200, g: 0.45, d: 0.07 });
      v.nz(0, { g: 0.3, a: 0.0005, d: 0.02, hp: 1800 });
      v.tone(0, { f: 120, f2: 75, g: 0.3, a: 0.001, d: 0.08 });
    },
  },
  bow_draw: {
    role: 'light', rev: 0.04,
    fn: (v) => {
      v.creak(0, { f: 38, f2: 74, d: 0.42, g: 0.4, bp: 1100, bp2: 1700, q: 9 });
      v.nz(0, { c: 'p', g: 0.06, a: 0.2, d: 0.25, f: 1500, f2: 2600, q: 2 });
    },
  },
  arrow_release: {
    role: 'light', rev: 0.08,
    fn: (v) => {
      v.pluck(0, { f: 147 * v.r(0.95, 1.05), g: 0.6, bright: 0.9, d: 0.18 });
      v.nz(0, { g: 0.3, a: 0.004, d: 0.14, f: 2500, f2: 6000, q: 1.5 });
      v.tone(0, { f: 300, f2: 180, g: 0.15, a: 0.001, d: 0.05 });
    },
  },
  arrow_hit: {
    role: 'hit', rev: 0.08,
    fn: (v) => {
      v.knock(0, { m: 'wood', f: 360 * v.r(0.9, 1.1), g: 0.55, d: 0.06 });
      v.nz(0, { g: 0.2, a: 0.0005, d: 0.015, hp: 2000 });
      v.tone(0.01, { f: 210, g: 0.18, a: 0.004, d: 0.22, trem: 31, tremDepth: 0.9 });
    },
  },
  javelin_throw: {
    role: 'light', rev: 0.08,
    fn: (v) => {
      v.nz(0, { c: 'p', g: 0.5, a: 0.12, d: 0.2, f: 450, fm: 1500, f2: 700, q: 1 });
      v.nz(0.02, { g: 0.1, a: 0.1, d: 0.12, hp: 4000 });
      v.tone(0, { f: 95, f2: 70, g: 0.2, a: 0.01, d: 0.08 });
    },
  },

  // ───────────────────────────────────────────── Magic ─────────────────────────────────────────────
  magic_charge: {
    role: 'cast', rev: 0.25,
    fn: (v) => {
      [0, 7, 12].forEach((st, i) => {
        const f = 330 * Math.pow(2, st / 12);
        v.tone(i * 0.04, { f, f2: f * 1.5, g: 0.14, a: 0.5, d: 0.35, trem: 9 + i * 2, tremDepth: 0.5 });
      });
      v.nz(0, { c: 'p', g: 0.15, a: 0.6, d: 0.25, f: 1800, f2: 6500, q: 2.5 });
      for (let i = 0; i < 6; i++) v.bell(0.15 + i * 0.1 * v.r(0.7, 1.2), { f: v.r(2000, 5000), g: 0.04 * (i / 6 + 0.3), d: 0.2, k: 'glass', pan: v.r(-0.6, 0.6) });
    },
  },
  arcane_bolt: {
    role: 'cast', rev: 0.2,
    fn: (v) => {
      // a breath of air with glass in it — deliberately not a pitched "zap"
      v.nz(0, { c: 'p', g: 0.5, a: 0.03, d: 0.24, f: 3200, f2: 1300, q: 1.3 });
      v.nz(0, { g: 0.12, a: 0.02, d: 0.14, hp: 5000 });
      v.bell(0, { f: hz(93) * v.r(0.98, 1.02), g: 0.16, d: 0.3, k: 'glass' });
      v.bell(0.03, { f: hz(100) * v.r(0.98, 1.02), g: 0.1, d: 0.22, k: 'glass' });
      v.tone(0, { f: hz(93), f2: hz(90), g: 0.07, a: 0.01, d: 0.24, trem: 29, tremDepth: 0.7 });
    },
  },
  arcane_hit: {
    role: 'impact', rev: 0.25, duck: 0.25,
    fn: (v) => {
      v.tone(0, { f: 140, f2: 60, g: 0.5, a: 0.002, d: 0.22 });
      v.nz(0, { g: 0.4, a: 0.001, d: 0.12, f: 2600, f2: 900, q: 0.8 });
      [1, 1.26, 1.5, 1.89].forEach((m, i) => v.bell(i * 0.012, { f: 880 * m * v.r(0.99, 1.01), g: 0.2, d: 0.6, k: 'glass', pan: v.r(-0.5, 0.5) }));
      for (let i = 0; i < 5; i++) v.bell(0.06 + i * 0.05, { f: (2800 - i * 300) * v.r(0.95, 1.05), g: 0.06, d: 0.2, k: 'glass' });
    },
  },
  fire_cast: {
    role: 'cast', rev: 0.12,
    fn: (v) => {
      v.nz(0, { c: 'p', g: 0.8, a: 0.18, d: 0.35, hp: 90, ft: 'lowpass', f: 300, fm: 2200, f2: 500, trem: 23, tremDepth: 0.45 });
      v.nz(0.02, { c: 'p', g: 0.25, a: 0.15, d: 0.3, f: 1500, f2: 3500, q: 0.8, trem: 31, tremDepth: 0.6 });
      v.tone(0, { f: 70, f2: 120, g: 0.2, a: 0.15, d: 0.3 });
    },
  },
  fire_burst: {
    role: 'impact', rev: 0.2, duck: 0.3,
    fn: (v) => {
      v.tone(0, { f: 100, f2: 46, g: 0.5, a: 0.003, d: 0.4 });
      v.nz(0, { c: 'p', g: 0.9, a: 0.004, d: 0.7, hp: 70, ft: 'lowpass', f: 3200, f2: 300, trem: 19, tremDepth: 0.3 });
      v.nz(0, { c: 'p', g: 0.35, a: 0.002, d: 0.25, f: 1800, f2: 600, q: 0.7 });
      crackles(v, 8, 0.12, 0.7, 0.12);
    },
  },
  frost_cast: {
    role: 'cast', rev: 0.25,
    fn: (v) => {
      v.nz(0, { g: 0.22, a: 0.2, d: 0.3, hp: 4500, f: 7000, q: 0.8 });
      for (let i = 0; i < 6; i++) v.bell(i * 0.055 + v.r(0, 0.02), { f: hz(96 - i * 2 - Math.floor(v.r(0, 2))), g: 0.1, d: 0.3, k: 'glass', pan: v.r(-0.6, 0.6) });
      v.tone(0, { f: 1800, f2: 2600, g: 0.05, a: 0.2, d: 0.3, trem: 14, tremDepth: 0.6 });
    },
  },
  frost_crackle: {
    role: 'cast', rev: 0.18,
    fn: (v) => {
      const n = 11;
      for (let i = 0; i < n; i++) {
        const dt = 0.45 * Math.pow(i / n, 0.7) + v.r(0, 0.02);
        v.nz(dt, { g: 0.25 * v.r(0.4, 1), a: 0.0004, d: v.r(0.006, 0.014), hp: 3000, f: 6000, q: 0.8, pan: v.r(-0.5, 0.5) });
        v.bell(dt, { f: v.r(3000, 7000), g: 0.05 * v.r(0.3, 1), d: 0.08, k: 'glass' });
      }
      v.creak(0, { f: 60, f2: 35, d: 0.35, g: 0.12, bp: 2400, bp2: 3900, q: 12 });
    },
  },
  barrier: {
    role: 'cast', rev: 0.25,
    fn: (v) => {
      v.bell(0, { f: hz(A4), g: 0.18, d: 0.9, k: 'bowl' });
      [57, 64, 69].forEach((m, i) => v.tone(0, { f: hz(m), g: 0.2 - 0.04 * i, a: 0.18, h: 0.25, d: 0.6, type: 'triangle', lp: 1400, trem: 5.5, tremDepth: 0.25, det: (i - 1) * 6 }));
      v.nz(0, { c: 'p', g: 0.12, a: 0.15, d: 0.5, f: 2400, fm: 4200, f2: 1800, q: 2 });
    },
  },
  heal: {
    role: 'cast', rev: 0.3, duck: 0.15,
    fn: (v) => {
      [D5, Fs5, A5, D6].forEach((m, i) => v.pluck(i * 0.085, { f: hz(m), g: 0.45, bright: 0.7, pan: (i - 1.5) * 0.2 }));
      [D4, A4, D5].forEach((m, i) => v.tone(0.05, { f: hz(m), g: 0.11, a: 0.3, h: 0.15, d: 0.7, type: 'triangle', lp: 1600, det: (i - 1) * 5 }));
      v.bell(0.34, { f: hz(93), g: 0.08, d: 0.8, k: 'chime' });
      v.nz(0.1, { g: 0.05, a: 0.3, d: 0.5, hp: 6000 });
    },
  },
  bless: {
    role: 'cast', rev: 0.35, duck: 0.15,
    fn: (v) => {
      v.bell(0, { f: hz(D5), g: 0.3, d: 1.4, k: 'bell' });
      v.bell(0.02, { f: hz(A5), g: 0.18, d: 1.2, k: 'bell' });
      [D4, A4, D5, Fs5].forEach((m) => v.vox(0.03, { f: hz(m), d: 1.0, a: 0.25, g: 0.07, forms: [[600, 5, 1], [1040, 6, 0.5], [2600, 6, 0.25]], vib: 12, vibRate: 5.2 }));
    },
  },
  radiant: {
    role: 'impact', rev: 0.3, duck: 0.3,
    fn: (v) => {
      [D4, 66, A4, D5, Fs5, A5].forEach((m, i) => v.pluck(i * 0.033, { f: hz(m), g: 0.3 + i * 0.03, bright: 0.9, pan: -0.3 + i * 0.12 }));
      v.bell(0.2, { f: hz(D6), g: 0.35, d: 1.1, k: 'bell' });
      v.bell(0.2, { f: hz(93), g: 0.15, d: 0.8, k: 'chime' });
      v.nz(0.15, { g: 0.25, a: 0.06, d: 0.5, hp: 5000 });
      v.tone(0.2, { f: 110, f2: 70, g: 0.3, a: 0.003, d: 0.2 });
      sparkles(v, 6, 0.25, 0.8, 2500, 6000, 0.05);
    },
  },
  restore: {
    role: 'cast', rev: 0.3, duck: 0.15,
    fn: (v) => {
      [D6, A5, Fs5, D5].forEach((m, i) => v.bell(i * 0.06, { f: hz(m), g: 0.14, d: 0.35, k: 'glass' }));
      [D5, Fs5, A5, D6, 90].forEach((m, i) => v.pluck(0.28 + i * 0.06, { f: hz(m), g: 0.38, bright: 0.8 }));
      for (let i = 0; i < 5; i++) {
        const f = 500 + i * 120;
        v.tone(0.1 + i * 0.07, { f, f2: f * 1.7, g: 0.1, a: 0.005, d: 0.05 });
      }
    },
  },

  // ───────────────────────────────────── Hits, misses, falling ─────────────────────────────────────
  hit_flesh: {
    role: 'hit', rev: 0.06, duck: 0.1,
    fn: (v) => {
      const p = v.r(0.9, 1.1);
      v.tone(0, { f: 180 * p, f2: 90, g: 0.45, a: 0.002, d: 0.1 });
      v.tone(0, { f: 430 * p, f2: 220, g: 0.2, a: 0.001, d: 0.05 });
      v.nz(0, { c: 'p', g: 0.75, a: 0.001, d: 0.055, ft: 'lowpass', f: 1400 + 800 * v.s });
      v.nz(0, { g: 0.12, a: 0.0005, d: 0.012, f: 2600, q: 1 });
    },
  },
  hit_armor: {
    role: 'hit', rev: 0.1, duck: 0.1,
    fn: (v) => {
      v.knock(0, { m: 'metal', f: 820 * v.r(0.9, 1.1), g: 0.35, d: 0.14 });
      v.tone(0, { f: 140, f2: 70, g: 0.5, a: 0.002, d: 0.1 });
      v.nz(0, { g: 0.35, a: 0.0005, d: 0.025, hp: 2000 });
      v.knock(0.03, { m: 'metal', f: 1900 * v.r(0.9, 1.1), g: 0.08, d: 0.08 });
    },
  },
  miss_whoosh: {
    role: 'light', rev: 0.06,
    fn: (v) => {
      v.nz(0, { c: 'p', g: 0.4, a: 0.07, d: 0.12, f: 1200, fm: 3400, f2: 1800, q: 1.2 });
      v.nz(0, { g: 0.08, a: 0.06, d: 0.08, hp: 6000 });
    },
  },
  downed: {
    role: 'impact', rev: 0.15, duck: 0.35,
    fn: (v) => {
      v.tone(0, { f: 110, f2: 45, g: 0.6, a: 0.003, d: 0.3 });
      v.nz(0, { c: 'p', g: 0.4, a: 0.002, d: 0.1, ft: 'lowpass', f: 900 });
      for (let i = 0; i < 3; i++) v.knock(0.05 + i * 0.06, { m: 'metal', f: 900 * v.r(0.7, 1.3), g: 0.1, d: 0.08 });
      v.pluck(0.18, { f: hz(53), g: 0.45, bright: 0.2 });
      v.pluck(0.42, { f: hz(50), g: 0.45, bright: 0.2 });
    },
  },
  revive: {
    role: 'notify', rev: 0.3, duck: 0.3,
    fn: (v) => {
      v.tone(0, { f: hz(50), f2: hz(62), ft: 0.5, g: 0.25, a: 0.3, d: 0.6, type: 'triangle', lp: 1200 });
      [D4, 66, A4, D5].forEach((m, i) => v.pluck(0.25 + i * 0.09, { f: hz(m), g: 0.42, bright: 0.7 }));
      v.bell(0.6, { f: hz(D6), g: 0.2, d: 1, k: 'bell' });
      v.nz(0.2, { g: 0.08, a: 0.3, d: 0.4, hp: 5000 });
    },
  },
  knockback_thud: {
    role: 'hit', rev: 0.1, duck: 0.15,
    fn: (v) => {
      v.tone(0, { f: 120, f2: 55, g: 0.5, a: 0.002, d: 0.22 });
      v.nz(0, { c: 'p', g: 0.8, a: 0.002, d: 0.1, ft: 'lowpass', f: 1300 });
      v.nz(0.08, { c: 'p', g: 0.3, a: 0.03, d: 0.2, f: 900, f2: 500, q: 0.8 });
      v.knock(0, { m: 'wood', f: 210, g: 0.55, d: 0.08 });
      v.knock(0.003, { m: 'wood', f: 480, g: 0.2, d: 0.05 });
    },
  },
  shatter: {
    role: 'impact', rev: 0.2, duck: 0.2,
    fn: (v) => {
      v.nz(0, { g: 0.5, a: 0.0005, d: 0.09, hp: 3000 });
      for (let i = 0; i < 14; i++) {
        const u = v.r();
        v.bell(u * u * 0.45, { f: v.r(1800, 7000), g: 0.14 * v.r(0.3, 1), d: v.r(0.1, 0.4), k: 'glass', pan: v.r(-0.7, 0.7) });
      }
      v.tone(0, { f: 200, f2: 90, g: 0.3, a: 0.001, d: 0.08 });
      sparkles(v, 5, 0.3, 0.8, 3000, 7000, 0.04);
    },
  },

  // ─────────────────────────────────────────── Creatures ───────────────────────────────────────────
  goblin_grunt: {
    role: 'creature', rev: 0.08,
    fn: (v) => {
      const p = v.r(0.9, 1.15);
      v.vox(0, { f: 170 * p, f2: 120 * p, d: 0.16, a: 0.015, g: 0.5, forms: [[750, 6, 1], [1250, 8, 0.7], [2700, 8, 0.25]], jit: 55, jitDepth: 60 });
      v.nz(0, { c: 'p', g: 0.1, a: 0.01, d: 0.1, f: 1500, q: 2 });
    },
  },
  goblin_die: {
    role: 'creature', rev: 0.12, duck: 0.1,
    fn: (v) => {
      v.vox(0, { f: 340, fm: 420, f2: 110, d: 0.5, a: 0.02, g: 0.5, forms: [[850, 5, 1], [1400, 7, 0.7], [2900, 8, 0.2]], jit: 48, jitDepth: 80, vib: 30, vibRate: 11 });
      v.nz(0.3, { c: 'p', g: 0.15, a: 0.05, d: 0.25, f: 1200, f2: 500, q: 1.5 });
      v.tone(0.5, { f: 100, f2: 50, g: 0.35, a: 0.003, d: 0.15 });
    },
  },
  goblin_howl: {
    role: 'creature', rev: 0.25, duck: 0.15,
    fn: (v) => {
      v.vox(0, { f: 230, fm: 470, f2: 330, d: 0.9, a: 0.06, g: 0.45, forms: [[700, 5, 1], [1150, 7, 0.8], [2500, 8, 0.25]], jit: 40, jitDepth: 40, vib: 45, vibRate: 8.5 });
      v.vox(0.07, { f: 300, fm: 620, f2: 420, d: 0.8, a: 0.08, g: 0.15, forms: [[900, 5, 1], [1500, 7, 0.6]], jit: 52, jitDepth: 50, vib: 50, vibRate: 9.5 });
    },
  },
  bones_rattle: {
    role: 'creature', rev: 0.1,
    fn: (v) => {
      const n = 7 + Math.floor(v.r(0, 3));
      for (let i = 0; i < n; i++) v.knock(i * 0.04 + v.r(0, 0.025), { m: 'bone', f: 1100 * v.r(0.7, 1.9), g: 0.4 * v.r(0.4, 1), d: 0.03, pan: v.r(-0.3, 0.3) });
    },
  },
  bones_collapse: {
    role: 'creature', rev: 0.12, duck: 0.1,
    fn: (v) => {
      for (let i = 0; i < 16; i++) {
        const u = i / 16;
        v.knock(u * u * 0.1 + u * 0.6 + v.r(0, 0.03), { m: 'bone', f: (1900 - 900 * u) * v.r(0.75, 1.3), g: 0.4 * (1 - 0.5 * u) * v.r(0.5, 1), d: 0.035, pan: v.r(-0.4, 0.4) });
      }
      v.tone(0.62, { f: 110, f2: 55, g: 0.4, a: 0.003, d: 0.15 });
      v.knock(0.64, { m: 'wood', f: 240, g: 0.3 });
    },
  },
  bones_rise: {
    role: 'creature', rev: 0.2, duck: 0.1,
    fn: (v) => {
      v.tone(0, { f: 98, f2: 147, g: 0.2, a: 0.5, d: 0.4, type: 'triangle', lp: 700, trem: 6, tremDepth: 0.4 });
      v.nz(0, { c: 'p', g: 0.1, a: 0.5, d: 0.3, f: 600, f2: 1800, q: 3 });
      for (let i = 0; i < 12; i++) {
        const u = i / 12;
        v.knock(0.8 * Math.sqrt(u) + v.r(0, 0.02), { m: 'bone', f: (900 + 1100 * u) * v.r(0.8, 1.25), g: 0.35 * (0.5 + 0.5 * u), d: 0.03, pan: v.r(-0.4, 0.4) });
      }
      v.knock(0.85, { m: 'bone', f: 1500, g: 0.5, d: 0.04 });
    },
  },
  spirit_chime: {
    role: 'creature', rev: 0.35,
    fn: (v) => {
      const p = v.r(0.97, 1.03);
      v.bell(0, { f: hz(88) * p, g: 0.25, d: 0.9, k: 'glass' });
      v.bell(0.11, { f: hz(95) * p, g: 0.2, d: 1.0, k: 'glass' });
      v.bell(0.2, { f: hz(100) * p, g: 0.1, d: 0.8, k: 'glass' });
      v.nz(0, { g: 0.06, a: 0.1, d: 0.4, hp: 6000 });
      v.tone(0, { f: hz(76) * p, g: 0.06, a: 0.1, d: 0.7, vib: 15, vibRate: 5 });
    },
  },
  spirit_thorn: {
    role: 'cast', rev: 0.15,
    fn: (v) => {
      v.nz(0, { c: 'p', g: 0.35, a: 0.03, d: 0.1, f: 2400, f2: 5200, q: 2 });
      v.bell(0.07, { f: hz(98) * v.r(0.97, 1.03), g: 0.08, d: 0.15, k: 'glass' });
      v.knock(0.08, { m: 'glass', f: 2100 * v.r(0.9, 1.1), g: 0.35, d: 0.15 });
      v.knock(0.085, { m: 'wood', f: 500, g: 0.25, d: 0.04 });
    },
  },
  spirit_die: {
    role: 'creature', rev: 0.4, duck: 0.1,
    fn: (v) => {
      [100, 95, 91, 88, 83].forEach((m, i) => v.bell(i * 0.1, { f: hz(m), g: 0.18 * (1 - i * 0.12), d: 0.6, k: 'glass', pan: v.r(-0.5, 0.5) }));
      v.tone(0, { f: hz(88), f2: hz(69), g: 0.1, a: 0.05, d: 0.8, vib: 35, vibRate: 6 });
      v.nz(0, { g: 0.12, a: 0.1, d: 0.8, hp: 4000, ft: 'lowpass', f: 8000, f2: 3000 });
    },
  },

  // ─────────────────────────────────────── The stone Sentinel ───────────────────────────────────────
  stone_step: {
    role: 'hit', rev: 0.2, duck: 0.1,
    fn: (v) => {
      v.tone(0, { f: 82, f2: 46, g: 0.55, a: 0.003, d: 0.26 });
      v.knock(0, { m: 'stone', f: 170 * v.r(0.9, 1.1), g: 0.6, d: 0.11 });
      v.knock(0.004, { m: 'stone', f: 410 * v.r(0.9, 1.1), g: 0.3, d: 0.06 });
      v.nz(0, { c: 'p', g: 0.5, a: 0.002, d: 0.09, ft: 'lowpass', f: 900 });
      for (let i = 0; i < 4; i++) v.nz(v.r(0.04, 0.19), { g: 0.06 * v.r(0.3, 1), a: 0.001, d: 0.015, f: v.r(2500, 4500), q: 1.5 });
    },
  },
  stone_slam: {
    role: 'huge', rev: 0.3, duck: 0.5,
    fn: (v) => {
      v.tone(0, { f: 74, f2: 34, g: 0.7, a: 0.003, d: 0.55 });
      v.tone(0, { f: 150, f2: 70, g: 0.4, a: 0.002, d: 0.25 });
      v.nz(0, { c: 'p', g: 0.9, a: 0.002, d: 0.3, ft: 'lowpass', f: 1400, f2: 220 });
      v.knock(0, { m: 'stone', f: 210, g: 0.7, d: 0.15 });
      v.knock(0.004, { m: 'stone', f: 520, g: 0.3, d: 0.08 });
      for (let i = 0; i < 10; i++) v.knock(v.r(0.1, 0.7), { m: 'stone', f: v.r(500, 2000), g: 0.16 * v.r(0.3, 1), d: 0.04, pan: v.r(-0.6, 0.6) });
      v.nz(0.05, { c: 'p', g: 0.15, a: 0.05, d: 0.5, f: 1500, f2: 600, q: 0.6 });
    },
  },
  stone_grind: {
    role: 'world', rev: 0.25,
    fn: (v) => grind(v, 0, 0.9, 1),
  },
  rune_hum: {
    role: 'cast', rev: 0.3,
    fn: (v) => {
      [0, 7, 12].forEach((st, i) => v.tone(0, { type: 'sawtooth', f: 82.4 * Math.pow(2, st / 12), det: (i - 1) * 7, g: 0.2 - 0.04 * i, a: 0.35, h: 0.3, d: 0.6, lp: 420, lp2: 700, trem: 5, tremDepth: 0.3 }));
      v.tone(0.1, { f: 1318, g: 0.03, a: 0.3, h: 0.2, d: 0.5, trem: 5, tremDepth: 0.8 });
      v.tone(0.1, { f: 1976, g: 0.015, a: 0.3, h: 0.2, d: 0.5, trem: 7.5, tremDepth: 0.8 });
    },
  },
  tremor_warn: {
    role: 'world', rev: 0.25, duck: 0.2,
    fn: (v) => {
      v.nz(0, { c: 'b', g: 0.5, a: 0.6, h: 0.2, d: 0.45, ft: 'lowpass', f: 110, f2: 200, trem: 8, tremDepth: 0.5 });
      v.nz(0, { c: 'p', g: 0.9, a: 0.6, h: 0.2, d: 0.4, hp: 150, f: 260, f2: 380, q: 0.9, trem: 8, tremDepth: 0.6 });
      v.tone(0, { type: 'triangle', f: 46, f2: 70, g: 0.3, a: 0.6, h: 0.2, d: 0.4, trem: 8, tremDepth: 0.4 });
      for (let i = 0; i < 8; i++) {
        const u = i / 8;
        v.knock(0.2 + 0.9 * u + v.r(0, 0.05), { m: 'stone', f: v.r(900, 2700), g: 0.1 + 0.12 * u, d: 0.03, pan: v.r(-0.6, 0.6) });
      }
    },
  },
  tremor_erupt: {
    role: 'huge', rev: 0.3, duck: 0.5,
    fn: (v) => {
      v.tone(0, { f: 76, f2: 32, g: 0.7, a: 0.003, d: 0.75 });
      v.nz(0, { c: 'p', g: 0.9, a: 0.003, d: 0.7, ft: 'lowpass', f: 1800, f2: 200 });
      v.nz(0, { c: 'p', g: 0.4, a: 0.002, d: 0.3, f: 1500, f2: 500, q: 0.6 });
      for (let i = 0; i < 14; i++) {
        const u = v.r();
        v.knock(u * u * 0.7, { m: 'stone', f: v.r(260, 1560), g: 0.3 * v.r(0.3, 1), d: 0.06, pan: v.r(-0.7, 0.7) });
      }
      v.nz(0.1, { c: 'p', g: 0.12, a: 0.1, d: 0.7, f: 2500, f2: 800, q: 0.5 });
    },
  },
  sentinel_wake: {
    role: 'sting', rev: 0.4, duck: 0.5,
    fn: (v) => {
      v.vox(0, { f: 44, fm: 52, f2: 68, d: 1.5, a: 0.5, g: 0.5, forms: [[180, 4, 1], [420, 5, 0.6], [900, 6, 0.2]], jit: 17, jitDepth: 50 });
      v.nz(0.1, { c: 'p', g: 0.7, a: 0.3, h: 0.5, d: 0.5, hp: 120, f: 300, q: 1.1, trem: 23, tremDepth: 0.7 });
      v.tone(0, { type: 'triangle', f: 46, f2: 62, g: 0.28, a: 0.6, h: 0.4, d: 0.6 });
      [D4, A4, D5].forEach((m, i) => v.bell(0.9 + i * 0.18, { f: hz(m + 12), g: 0.08, d: 0.9, k: 'bowl' }));
      v.knock(1.45, { m: 'stone', f: 150, g: 0.4, d: 0.12 });
      v.tone(1.45, { f: 70, f2: 38, g: 0.5, a: 0.003, d: 0.3 });
    },
  },
  sentinel_die: {
    role: 'huge', rev: 0.4, duck: 0.6,
    fn: (v) => {
      v.vox(0, { f: 72, f2: 28, d: 1.6, a: 0.08, g: 0.6, forms: [[200, 4, 1], [460, 5, 0.6], [950, 6, 0.2]], jit: 14, jitDepth: 70 });
      v.tone(0, { type: 'sawtooth', f: 165, f2: 41, g: 0.15, a: 0.05, d: 1.5, lp: 600, lp2: 200, trem: 9, tremDepth: 0.5 });
      for (let i = 0; i < 6; i++) v.knock(v.r(0, 0.8), { m: 'stone', f: v.r(700, 2200), g: 0.2 * v.r(0.4, 1), d: 0.05, pan: v.r(-0.5, 0.5) });
      for (let i = 0; i < 18; i++) v.knock(v.r(0.5, 1.7), { m: 'stone', f: v.r(240, 1500), g: 0.26 * v.r(0.3, 1), d: 0.07, pan: v.r(-0.7, 0.7) });
      v.tone(1.5, { f: 70, f2: 34, g: 0.6, a: 0.003, d: 0.65 });
      v.knock(1.5, { m: 'stone', f: 190, g: 0.5, d: 0.16 });
      v.nz(1.5, { c: 'p', g: 0.8, a: 0.003, d: 0.5, ft: 'lowpass', f: 1400, f2: 220 });
      v.nz(1.55, { c: 'p', g: 0.12, a: 0.1, d: 0.9, f: 2200, f2: 700, q: 0.5 });
    },
  },
  sentinel_calm: {
    role: 'notify', rev: 0.45, duck: 0.4,
    fn: (v) => {
      // the rune hum settles onto an open fifth and answers with the head of the Lantern theme
      [38, 45, 50].forEach((m, i) => v.tone(0, { type: 'triangle', f: hz(m), g: 0.22 - 0.04 * i, a: 0.5, h: 0.9, d: 1.2, lp: 600 }));
      [D4, A4, B4, A4].forEach((m, i) => v.bell(0.35 + i * 0.3, { f: hz(m + 12), g: 0.13, d: 1.4, k: 'bowl' }));
      v.nz(0.2, { g: 0.03, a: 0.6, d: 1.2, hp: 6000 });
    },
  },
  rune_lance: {
    role: 'impact', rev: 0.3, duck: 0.3,
    fn: (v) => {
      v.tone(0, { type: 'sawtooth', f: 294, f2: 220, g: 0.2, a: 0.01, d: 0.4, lp: 1800, lp2: 500, trem: 47, tremDepth: 0.6 });
      v.nz(0, { c: 'p', g: 0.5, a: 0.02, d: 0.32, f: 2400, f2: 800, q: 1.2, trem: 47, tremDepth: 0.5 });
      v.nz(0, { g: 0.1, a: 0.01, d: 0.15, hp: 4500 });
      v.knock(0.02, { m: 'stone', f: 300, g: 0.3, d: 0.12 });
      v.bell(0, { f: hz(D5), g: 0.12, d: 0.6, k: 'bowl' });
      v.tone(0, { f: 90, f2: 50, g: 0.4, a: 0.004, d: 0.2 });
    },
  },

  // ─────────────────────────────────────── World interactions ───────────────────────────────────────
  door_open: {
    role: 'world', rev: 0.12,
    fn: (v) => {
      v.knock(0, { m: 'metal', f: 1400, g: 0.12, d: 0.04 });
      v.knock(0.01, { m: 'wood', f: 260, g: 0.3, d: 0.05 });
      v.creak(0.06, { f: 34, fm: 58, f2: 30, d: 0.55, g: 0.4, bp: 620, bp2: 1480, q: 8 });
      v.knock(0.66, { m: 'wood', f: 150, g: 0.3, d: 0.09 });
    },
  },
  gate_open: {
    role: 'world', rev: 0.2, duck: 0.15,
    fn: (v) => {
      for (let i = 0; i < 9; i++) v.knock(i * 0.085 + v.r(0, 0.03), { m: 'metal', f: 1700 * v.r(0.7, 1.3), g: 0.2 * v.r(0.5, 1), d: 0.06, pan: v.r(-0.3, 0.3) });
      v.creak(0.1, { f: 22, fm: 36, f2: 20, d: 1.0, g: 0.6, bp: 520, bp2: 1150, q: 7 });
      v.nz(0.1, { c: 'p', g: 0.5, a: 0.2, h: 0.4, d: 0.4, hp: 100, f: 240, q: 1, trem: 19, tremDepth: 0.6 });
      v.knock(1.12, { m: 'wood', f: 150, g: 0.6, d: 0.14 });
      v.knock(1.123, { m: 'wood', f: 330, g: 0.3, d: 0.08 });
      v.tone(1.12, { f: 90, f2: 50, g: 0.35, a: 0.003, d: 0.22 });
    },
  },
  secret_open: {
    role: 'notify', rev: 0.35, duck: 0.3,
    fn: (v) => {
      grind(v, 0, 0.8, 0.8);
      v.knock(0.85, { m: 'stone', f: 140, g: 0.35, d: 0.12 });
      [D5, A5, 83].forEach((m, i) => v.bell(0.55 + i * 0.16, { f: hz(m), g: 0.14, d: 1.2, k: 'bowl' }));
      v.nz(0.5, { c: 'p', g: 0.06, a: 0.3, d: 0.6, f: 900, f2: 2400, q: 1.5 });
    },
  },
  chest_open: {
    role: 'world', rev: 0.15, duck: 0.15,
    fn: (v) => {
      v.knock(0, { m: 'metal', f: 1500, g: 0.2, d: 0.05 });
      v.knock(0.05, { m: 'metal', f: 1100, g: 0.15, d: 0.05 });
      v.creak(0.1, { f: 40, f2: 66, d: 0.32, g: 0.3, bp: 800, bp2: 1700, q: 8 });
      v.knock(0.42, { m: 'wood', f: 200, g: 0.3, d: 0.07 });
      [D6, 90, 93].forEach((m, i) => v.bell(0.4 + i * 0.07, { f: hz(m), g: 0.09, d: 0.6, k: 'chime' }));
      v.nz(0.38, { g: 0.05, a: 0.1, d: 0.4, hp: 6500 });
    },
  },
  lever: {
    role: 'world', rev: 0.12,
    fn: (v) => {
      for (let i = 0; i < 3; i++) {
        v.knock(i * 0.06, { m: 'wood', f: 700 * v.r(0.9, 1.1), g: 0.25, d: 0.03 });
        v.knock(i * 0.06, { m: 'metal', f: 2200 * v.r(0.9, 1.1), g: 0.06, d: 0.04 });
      }
      v.knock(0.2, { m: 'metal', f: 420, g: 0.3, d: 0.12 });
      v.knock(0.2, { m: 'wood', f: 150, g: 0.5, d: 0.09 });
      v.tone(0.2, { f: 90, f2: 60, g: 0.3, a: 0.002, d: 0.1 });
    },
  },
  crystal_activate: {
    role: 'notify', rev: 0.4, duck: 0.25,
    fn: (v) => {
      [76, 83, 88].forEach((m, i) => {
        v.bell(i * 0.08, { f: hz(m), g: 0.2, d: 1.4, k: 'bowl' });
        v.tone(i * 0.08, { f: hz(m), g: 0.05, a: 0.3, h: 0.3, d: 0.8, trem: 6 + i, tremDepth: 0.5 });
      });
      v.tone(0, { f: hz(76), f2: hz(88), ft: 0.5, g: 0.05, a: 0.15, d: 0.6 });
      sparkles(v, 6, 0.2, 0.9, 2500, 6000, 0.04);
      v.nz(0, { g: 0.06, a: 0.3, d: 0.6, hp: 7000 });
    },
  },
  pylon_down: {
    role: 'impact', rev: 0.3, duck: 0.3,
    fn: (v) => {
      // a singing crystal losing its note: the tone sags an octave and gutters out
      v.tone(0, { f: hz(76), f2: hz(64), g: 0.22, a: 0.01, d: 0.9, trem: 9, tremDepth: 0.6 });
      v.tone(0, { f: hz(83), f2: hz(71), g: 0.09, a: 0.01, d: 0.7, trem: 13, tremDepth: 0.6 });
      v.bell(0, { f: hz(76), g: 0.18, d: 0.5, k: 'bowl' });
      v.knock(0.1, { m: 'stone', f: 260, g: 0.35, d: 0.1 });
      for (let i = 0; i < 6; i++) v.bell(v.r(0.1, 0.5), { f: v.r(2000, 5000), g: 0.06, d: 0.15, k: 'glass', pan: v.r(-0.6, 0.6) });
      v.tone(0.75, { f: 80, f2: 40, g: 0.4, a: 0.004, d: 0.25 });
    },
  },
  trap_darts: {
    role: 'world', rev: 0.12, duck: 0.15,
    fn: (v) => {
      v.knock(0, { m: 'metal', f: 900, g: 0.3, d: 0.05 });
      v.knock(0, { m: 'wood', f: 300, g: 0.3, d: 0.04 });
      for (let i = 0; i < 3; i++) {
        const dt = 0.07 + i * 0.055;
        const pan = (i - 1) * 0.4;
        v.nz(dt, { g: 0.3, a: 0.01, d: 0.06, f: 3500, f2: 6500, q: 2.5, pan });
        v.knock(dt + 0.11, { m: 'wood', f: 420 * v.r(0.85, 1.2), g: 0.3, d: 0.04, pan });
      }
    },
  },
  campfire_light: {
    role: 'world', rev: 0.1,
    fn: (v) => {
      for (const dt of [0, 0.13]) {
        v.nz(dt, { g: 0.3, a: 0.0005, d: 0.02, hp: 3500 });
        v.knock(dt, { m: 'stone', f: 1900 * v.r(0.9, 1.1), g: 0.15, d: 0.03 });
      }
      v.nz(0.26, { c: 'p', g: 0.8, a: 0.12, d: 0.5, hp: 90, ft: 'lowpass', f: 250, fm: 1400, f2: 400, trem: 17, tremDepth: 0.4 });
      crackles(v, 9, 0.35, 1.1, 0.14);
    },
  },
  brazier_light: {
    role: 'world', rev: 0.25, duck: 0.15,
    fn: (v) => {
      v.tone(0.02, { f: 60, f2: 95, g: 0.3, a: 0.1, d: 0.4 });
      v.nz(0, { c: 'p', g: 0.9, a: 0.1, d: 0.7, hp: 80, ft: 'lowpass', f: 250, fm: 1900, f2: 350, trem: 15, tremDepth: 0.4 });
      v.knock(0, { m: 'metal', f: 300, g: 0.12, d: 0.6 });
      crackles(v, 10, 0.2, 1.1, 0.14);
    },
  },
  splash: {
    role: 'world', rev: 0.12,
    fn: (v) => {
      v.nz(0, { c: 'p', g: 0.6, a: 0.006, d: 0.35, f: 1100, f2: 500, q: 0.6 });
      v.nz(0, { g: 0.25, a: 0.004, d: 0.2, hp: 3000 });
      v.tone(0, { f: 120, f2: 60, g: 0.4, a: 0.004, d: 0.12 });
      for (let i = 0; i < 7; i++) {
        const f = v.r(700, 2000);
        v.tone(v.r(0.15, 0.65), { f, f2: f * 1.5, g: 0.07, a: 0.003, d: 0.04, pan: v.r(-0.5, 0.5) });
      }
    },
  },

  // ─────────────────────────────────── Notifications & story beats ───────────────────────────────────
  item_get: {
    role: 'notify', rev: 0.2, duck: 0.2,
    fn: (v) => {
      v.pluck(0, { f: hz(A4), g: 0.45, bright: 0.8 });
      v.pluck(0.1, { f: hz(D5), g: 0.5, bright: 0.8 });
      v.pluck(0.2, { f: hz(Fs5), g: 0.45, bright: 0.8 });
      v.bell(0.2, { f: hz(90), g: 0.12, d: 0.8, k: 'chime' });
    },
  },
  objective_new: {
    role: 'notify', rev: 0.2, duck: 0.2,
    fn: (v) => {
      v.nz(0, { c: 'p', g: 0.2, a: 0.05, d: 0.15, f: 2000, f2: 4200, q: 0.8 });
      [D5, A5, 83].forEach((m, i) => v.pluck(0.08 + i * 0.13, { f: hz(m), g: 0.45, bright: 0.7 }));
      v.bell(0.34, { f: hz(95), g: 0.07, d: 0.7, k: 'chime' });
    },
  },
  objective_done: {
    role: 'notify', rev: 0.25, duck: 0.3,
    fn: (v) => {
      [A4, D5, Fs5, A5].forEach((m, i) => v.pluck(i * 0.09, { f: hz(m), g: 0.45, bright: 0.8 }));
      v.bell(0.27, { f: hz(D6), g: 0.2, d: 1.1, k: 'bell' });
      v.bell(0.27, { f: hz(93), g: 0.08, d: 0.8, k: 'chime' });
      [D4, 66, A4].forEach((m) => v.tone(0.2, { f: hz(m), g: 0.06, a: 0.2, h: 0.2, d: 0.7, type: 'triangle', lp: 1500 }));
    },
  },
  chapter: {
    role: 'sting', rev: 0.35, duck: 0.6,
    fn: (v) => {
      v.nz(0, { c: 'p', g: 0.3, a: 0.08, d: 0.25, f: 1600, f2: 4200, q: 0.7 });
      v.drum(0.25, { k: 'low', g: 0.6 });
      const times = [0, 0.32, 0.64, 0.8, 0.96];
      [D4, A4, B4, A4, 65].forEach((m, i) => {
        v.pluck(0.3 + times[i], { f: hz(m), g: 0.5, bright: 0.7 });
        v.pluck(0.3 + times[i], { f: hz(m - 12), g: 0.25, bright: 0.4 });
        if (i === 0 || i === 1 || i === 4) v.bell(0.3 + times[i], { f: hz(m + 12), g: 0.12, d: 1.2, k: 'bell' });
      });
      [50, 57, 65].forEach((m, i) => v.tone(0.25, { f: hz(m), g: 0.1, a: 0.5, h: 0.9, d: 1.2, type: 'triangle', lp: 1200, det: (i - 1) * 5 }));
    },
  },
  reveal_mist: {
    role: 'world', rev: 0.3, duck: 0.15,
    fn: (v) => {
      v.nz(0, { c: 'p', g: 0.4, a: 0.5, d: 0.8, f: 500, fm: 2800, f2: 1200, q: 0.8 });
      v.nz(0.2, { g: 0.08, a: 0.5, d: 0.6, hp: 5000 });
      [A5, D6, 88, 93].forEach((m, i) => v.bell(0.3 + i * 0.12, { f: hz(m), g: 0.06, d: 0.8, k: 'glass', pan: v.r(-0.6, 0.6) }));
    },
  },
  reveal_room: {
    role: 'notify', rev: 0.4, duck: 0.3,
    fn: (v) => {
      v.nz(0, { c: 'p', g: 0.6, a: 0.05, d: 0.4, hp: 120, f: 320, q: 1.1, trem: 25, tremDepth: 0.6 });
      v.tone(0.15, { f: 98, f2: 73, g: 0.35, a: 0.15, d: 0.8 });
      v.tone(0.15, { type: 'triangle', f: 147, g: 0.3, a: 0.2, d: 0.7 });
      v.bell(0.4, { f: hz(D5), g: 0.2, d: 1.4, k: 'bowl' });
      v.bell(0.55, { f: hz(A5), g: 0.15, d: 1.4, k: 'bowl' });
      v.nz(0.2, { c: 'p', g: 0.1, a: 0.3, d: 0.7, f: 800, f2: 2000, q: 1 });
    },
  },
  turn_player: {
    role: 'notify', rev: 0.2,
    fn: (v) => {
      v.bell(0, { f: hz(A5), g: 0.25, d: 0.6, k: 'chime' });
      v.bell(0.1, { f: hz(D6), g: 0.3, d: 0.8, k: 'chime' });
      v.pluck(0, { f: hz(A4), g: 0.25, bright: 0.6 });
    },
  },
  turn_enemy: {
    role: 'notify', rev: 0.25,
    fn: (v) => {
      v.drum(0, { k: 'low', g: 0.5 });
      v.pluck(0.02, { f: hz(38), g: 0.5, bright: 0.3 });
      v.bell(0.05, { f: hz(53), g: 0.15, d: 0.8, k: 'bell' });
      v.bell(0.2, { f: hz(51), g: 0.12, d: 0.9, k: 'bell' });
    },
  },
  combat_start: {
    role: 'sting', rev: 0.3, duck: 0.6,
    fn: (v) => {
      v.drum(0, { k: 'dum', g: 0.6 });
      v.drum(0.16, { k: 'dum', g: 0.5 });
      v.drum(0.32, { k: 'low', g: 0.9 });
      v.nz(0.3, { g: 0.2, a: 0.02, d: 0.35, f: 5000, f2: 7500, q: 4 });
      v.knock(0.3, { m: 'metal', f: 2100, g: 0.12, d: 0.4 });
      [38, 45, 50, 53].forEach((m, i) => v.tone(0.3, { type: 'sawtooth', f: hz(m), g: 0.16, a: 0.08, h: 0.3, d: 0.6, lp: 700, lp2: 1500, det: (i - 1.5) * 4 }));
      [D4, A4, B4, A4].forEach((m, i) => v.pluck(0.34 + i * 0.11, { f: hz(m), g: 0.4, bright: 0.9 }));
    },
  },
  victory_sting: {
    role: 'sting', rev: 0.35, duck: 0.7,
    fn: (v) => {
      const brass = (dt: number, m: number, len: number, g: number): void => {
        v.tone(dt, { type: 'sawtooth', f: hz(m), g, a: 0.03, h: len, d: 0.35, lp: 900, lp2: 2000, det: -5 });
        v.tone(dt, { type: 'sawtooth', f: hz(m), g: g * 0.8, a: 0.03, h: len, d: 0.35, lp: 900, lp2: 1800, det: 6 });
      };
      brass(0, D4, 0.08, 0.14);
      brass(0.15, A4, 0.08, 0.14);
      brass(0.3, D5, 0.08, 0.14);
      [50, 57, D4, 66, A4, Fs5].forEach((m) => brass(0.45, m, 0.7, 0.075));
      v.drum(0, { k: 'dum', g: 0.5 });
      v.drum(0.15, { k: 'dum', g: 0.5 });
      v.drum(0.3, { k: 'dum', g: 0.55 });
      v.drum(0.45, { k: 'low', g: 0.8 });
      v.bell(0.45, { f: hz(D6), g: 0.2, d: 1.4, k: 'bell' });
      v.bell(0.47, { f: hz(93), g: 0.1, d: 1.1, k: 'chime' });
      [D4, 64, 66, 67, A4, B4, 73, D5, Fs5, A5, D6].forEach((m, i) => v.pluck(0.45 + i * 0.035, { f: hz(m), g: 0.3, bright: 0.9, pan: -0.5 + i * 0.1 }));
      v.nz(0.45, { g: 0.06, a: 0.1, d: 0.9, hp: 6000 });
    },
  },
  defeat_sting: {
    role: 'sting', rev: 0.4, duck: 0.7,
    fn: (v) => {
      v.drum(0, { k: 'low', g: 0.7 });
      [A4, 65, 64, D4].forEach((m, i) => v.pluck(i * 0.35, { f: hz(m), g: 0.5, bright: 0.3 }));
      v.pluck(1.4, { f: hz(50), g: 0.55, bright: 0.3 });
      v.pluck(1.42, { f: hz(45), g: 0.45, bright: 0.2 });
      [38, 45, 53].forEach((m, i) => v.tone(0, { f: hz(m), g: 0.12, a: 0.3, h: 1.0, d: 1.2, type: 'triangle', lp: 500, det: (i - 1) * 5 }));
      v.bell(1.4, { f: hz(D4), g: 0.12, d: 1.6, k: 'bell' });
    },
  },
  lantern_restore: {
    role: 'sting', rev: 0.4, duck: 0.7,
    fn: (v) => {
      // the Lantern catches: a soft whoomph of flame, then its theme (major) on bells and harp
      v.nz(0, { c: 'p', g: 0.55, a: 0.15, d: 0.6, hp: 90, ft: 'lowpass', f: 250, fm: 1500, f2: 400, trem: 14, tremDepth: 0.35 });
      [50, 57, D4, 66, A4].forEach((m, i) => v.tone(0.1, { f: hz(m), g: 0.09, a: 0.5, h: 1.2, d: 1.3, type: 'triangle', lp: 1800, det: (i - 2) * 4 }));
      const notes = [D5, A5, 83, A5, Fs5, D6];
      const times = [0, 0.28, 0.56, 0.7, 0.84, 1.26];
      notes.forEach((m, i) => {
        v.bell(0.3 + times[i], { f: hz(m), g: i === 5 ? 0.24 : 0.16, d: i === 5 ? 1.8 : 1.1, k: 'bell' });
        v.pluck(0.3 + times[i], { f: hz(m - 12), g: 0.3, bright: 0.7 });
      });
      v.bell(1.56, { f: hz(98), g: 0.06, d: 1.2, k: 'chime' });
      v.nz(0.3, { g: 0.05, a: 0.8, d: 1.4, hp: 6000 });
      sparkles(v, 8, 0.5, 2.0, 2500, 6500, 0.035);
    },
  },
};

export const SFX: Record<SfxName, SfxDef> = R;

/** Calibrated gain for a sound (role-normalised). */
export function sfxTrim(name: SfxName): number {
  return SFX_TRIM[name] ?? 1;
}
