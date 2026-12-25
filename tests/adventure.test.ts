/**
 * Whole-adventure play-throughs with the scripted bot (`autoPlayStep`) and the balance report.
 * Run `npx vitest run tests/adventure.test.ts --silent=false` to see the win-rate table.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { AutoPlayOptions, Id } from '../src/engine';
import { playAdventure, type RunResult } from './helpers';

interface Tally { fights: number; wins: number; rounds: number; downed: number; outcomes: Record<string, number> }
interface Report { label: string; runs: number; completed: number; endings: Record<string, number>; actions: number; enc: Record<Id, Tally> }

/** Plays `n` adventures; every run must finish without a single rejected action. Only first attempts count as wins. */
function campaign(label: string, n: number, opts: AutoPlayOptions, seed0 = 1, limits: Parameters<typeof playAdventure>[2] = {}): Report {
  const rep: Report = { label, runs: n, completed: 0, endings: {}, actions: 0, enc: {} };
  for (let seed = seed0; seed < seed0 + n; seed++) {
    const r: RunResult = playAdventure(seed, opts, limits);
    if (r.illegal.length) throw new Error(`[${label}] seed ${seed}: illegal action ${r.illegal[0]}`);
    if (r.stuck) throw new Error(`[${label}] seed ${seed}: bot stuck on ${r.state.boardId} (${r.state.mode}); last log: ${r.state.log.slice(-2).map((l) => l.text).join(' | ')}`);
    if (!r.completed) throw new Error(`[${label}] seed ${seed}: adventure not completed (mode ${r.state.mode}, outcome ${String(r.state.outcome)})`);
    rep.completed++;
    rep.actions += r.actions;
    rep.endings[r.outcome!] = (rep.endings[r.outcome!] ?? 0) + 1;
    for (const e of r.encounters) {
      if (!e.firstTry) continue;
      const t = rep.enc[e.id] ?? (rep.enc[e.id] = { fights: 0, wins: 0, rounds: 0, downed: 0, outcomes: {} });
      t.fights++;
      if (e.outcome !== 'lost') t.wins++;
      t.rounds += e.rounds;
      t.downed += e.downed;
      t.outcomes[e.outcome] = (t.outcomes[e.outcome] ?? 0) + 1;
    }
  }
  return rep;
}
const rate = (rep: Report, enc: Id): number => Math.round((100 * rep.enc[enc].wins) / rep.enc[enc].fights);
function print(rep: Report): void {
  const lines = [`[${rep.label}] ${rep.completed}/${rep.runs} adventures completed · endings ${JSON.stringify(rep.endings)} · ${Math.round(rep.actions / rep.runs)} actions per run`];
  for (const id of Object.keys(rep.enc)) {
    const t = rep.enc[id];
    lines.push(`    ${id.padEnd(9)} first-try win ${String(rate(rep, id)).padStart(3)}%  (${t.fights} fights, ${(t.rounds / t.fights).toFixed(1)} rounds, ${(t.downed / t.fights).toFixed(2)} heroes downed)  ${JSON.stringify(t.outcomes)}`);
  }
  console.log(lines.join('\n'));
}

describe('full adventure (auto-play)', () => {
  it('is completed by the bot on 24 seeds without one illegal action', () => {
    const rep = campaign('thorough party', 24, {}, 101);
    expect(rep.completed).toBe(24);
    expect(Object.keys(rep.enc).sort()).toEqual(['ambush', 'guards', 'sentinel']);
    for (const id of Object.keys(rep.enc)) expect(rep.enc[id].fights).toBe(24);
  }, 120000);

  it('visits every board, finds the secrets and brings the Lantern home', () => {
    const r = playAdventure(7);
    const s = r.state;
    expect(r.completed).toBe(true);
    expect(s.mode).toBe('ended');
    expect(['calmed', 'destroyed']).toContain(s.outcome);
    expect(Object.values(s.boards).every((b) => b.visited)).toBe(true);
    expect(s.boardId).toBe('village');
    expect(s.inventory.some((i) => i.item === 'forgotten_lantern')).toBe(false);     // set back on its shrine
    expect(s.flags.lanternRecovered).toBeTruthy();
    expect(s.objectives.length).toBeGreaterThan(3);
    expect(s.objectives.filter((o) => !o.done)).toEqual([]);
    expect(s.decisions.length).toBeGreaterThan(0);
    expect(s.secrets.length).toBeGreaterThan(1);
    expect(s.stats.rolls).toBeGreaterThan(40);
    expect(s.stats.turns).toBeGreaterThan(20);
    expect(s.combat).toBeUndefined();
  });

  it('both endings can be reached', () => {
    const endings = new Set<string>();
    for (let seed = 1; seed <= 40 && endings.size < 2; seed++) endings.add(playAdventure(seed).outcome!);
    expect([...endings].sort()).toEqual(['calmed', 'destroyed']);
    // a party that never learned about the pylons can only win by force
    expect(playAdventure(3, { skipLore: true }).outcome).toBe('destroyed');
  }, 120000);

  it.each([
    ['skipping the lore', { skipLore: true }],
    ['critical path only', { skipOptional: true }],
    ['speaking gently to the spirit', { spirit: 'gentle' }],
    ['searching the glade', { spirit: 'search' }],
    ['leaving the spirit alone', { spirit: 'leave' }],
  ] as [string, AutoPlayOptions][])('can also be finished %s', (label, opts) => {
    expect(campaign(label, 8, opts, 301).completed).toBe(8);
  }, 120000);

  it('works in companion mode with any hero as the player character', () => {
    for (const hero of ['knight', 'mage', 'ranger', 'cleric']) {
      const rep = campaign(`companions (${hero})`, 3, {}, 401, { controlMode: 'companions', playerHeroId: hero });
      expect(rep.completed).toBe(3);
    }
  }, 120000);

  it('the spirit decision changes the ambush', () => {
    const foes = (opts: AutoPlayOptions): number => {
      // count the enemies that take the field
      let n = 0;
      for (let seed = 1; seed <= 6; seed++) {
        const r = playAdventure(seed, opts, { stopAfter: 'ambush' });
        n += Object.keys(r.state.stats.damageTaken).filter((k) => k === 'thornling').length;
      }
      return n;
    };
    expect(foes({ spirit: 'befriend' })).toBe(0);            // honey cakes: no soured spirits join the raid
    expect(foes({ spirit: 'leave' })).toBeGreaterThan(0);    // an ignored spirit sours
  }, 60000);
});

describe('balance (first-try win rates, fully AI-controlled party)', () => {
  const N = 100;
  let thorough: Report, brute: Report, rushed: Report;
  beforeAll(() => {
    thorough = campaign('thorough: every side path, knows the pylon secret', N, {});
    brute = campaign('brute force: side paths but never learns the pylon secret', N, { skipLore: true });
    rushed = campaign('rushed: critical path only', N, { skipOptional: true });
    print(thorough);
    print(brute);
    print(rushed);
  }, 600000);

  it('the goblin ambush is won at least 85% of the time', () => {
    for (const rep of [thorough, brute, rushed]) expect(rate(rep, 'ambush')).toBeGreaterThanOrEqual(85);
  });

  it('the crypt guardians are beaten at least 85% of the time', () => {
    for (const rep of [thorough, brute, rushed]) expect(rate(rep, 'guards')).toBeGreaterThanOrEqual(85);
  });

  it('the Sentinel is dangerous: a party that only fights wins 60–85% of the time', () => {
    expect(rate(brute, 'sentinel')).toBeGreaterThanOrEqual(60);
    expect(rate(brute, 'sentinel')).toBeLessThanOrEqual(85);
    expect(rate(rushed, 'sentinel')).toBeGreaterThanOrEqual(55);
    expect(rate(rushed, 'sentinel')).toBeLessThanOrEqual(85);
    expect(brute.enc.sentinel.downed / brute.enc.sentinel.fights).toBeGreaterThan(1.5);
  });

  it('disrupting the pylons clearly helps', () => {
    expect(rate(thorough, 'sentinel')).toBeGreaterThanOrEqual(rate(brute, 'sentinel') + 10);
    expect(thorough.enc.sentinel.rounds).toBeLessThan(brute.enc.sentinel.rounds);
    expect(thorough.endings.calmed ?? 0).toBeGreaterThan(10);
    expect(thorough.endings.destroyed ?? 0).toBeGreaterThan(10);
    expect(brute.endings.calmed ?? 0).toBe(0);
  });
});
