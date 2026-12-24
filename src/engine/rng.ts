import type { DiceSpec, DieResult, DieType } from './types';

/** Anything carrying a mulberry32 state (GameState does). */
export interface RngHost { rng: number }

export function seedRng(seed: number): number {
  const s = (Math.floor(seed) >>> 0);
  return s === 0 ? 0x9e3779b9 : s;
}

/** mulberry32 — advances `host.rng` and returns a float in [0, 1). */
export function nextFloat(host: RngHost): number {
  const a = (host.rng + 0x6d2b79f5) >>> 0;
  host.rng = a;
  let t = a;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function rollDie(host: RngHost, sides: number): number {
  return 1 + Math.floor(nextFloat(host) * sides);
}

export function parseDice(spec: DiceSpec | string): { count: number; sides: number } {
  const m = /^(\d+)d(\d+)$/.exec(spec);
  if (!m) throw new Error(`Bad dice spec "${spec}"`);
  return { count: Number(m[1]), sides: Number(m[2]) };
}

export function rollDice(host: RngHost, spec: DiceSpec | string): DieResult[] {
  const { count, sides } = parseDice(spec);
  const out: DieResult[] = [];
  for (let i = 0; i < count; i++) out.push({ die: `d${sides}` as DieType, value: rollDie(host, sides) });
  return out;
}

export function sumDice(dice: DieResult[]): number {
  let s = 0;
  for (const d of dice) s += d.value;
  return s;
}

export function diceMin(spec: DiceSpec | string): number { return parseDice(spec).count; }
export function diceMax(spec: DiceSpec | string): number { const d = parseDice(spec); return d.count * d.sides; }
export function diceAvg(spec: DiceSpec | string): number { const d = parseDice(spec); return (d.count * (d.sides + 1)) / 2; }
