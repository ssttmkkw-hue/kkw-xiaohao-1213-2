import { describe, it } from 'vitest';
import { playAdventure, type RunResult } from './helpers';
import type { AutoPlayOptions } from '../src/engine';

function stats(label: string, n: number, opts: AutoPlayOptions) {
  const t0 = Date.now();
  const agg: Record<string, { n: number; win: number; rounds: number; downed: number; outcomes: Record<string, number> }> = {};
  let completed = 0, illegal = 0, stuck = 0, actions = 0;
  const endings: Record<string, number> = {};
  for (let seed = 1; seed <= n; seed++) {
    const r: RunResult = playAdventure(seed, opts);
    actions += r.actions;
    if (r.completed) { completed++; endings[r.outcome!] = (endings[r.outcome!] ?? 0) + 1; }
    if (r.illegal.length) { illegal++; console.log('ILLEGAL', seed, r.illegal[0]); }
    if (r.stuck) { stuck++; console.log('STUCK', seed, r.state.boardId, r.state.mode, r.state.log.slice(-3).map((l) => l.text)); }
    for (const e of r.encounters) {
      if (!e.firstTry) continue;
      const a = (agg[e.id] ??= { n: 0, win: 0, rounds: 0, downed: 0, outcomes: {} });
      a.n++;
      if (e.outcome !== 'lost') a.win++;
      a.rounds += e.rounds;
      a.downed += e.downed;
      a.outcomes[e.outcome] = (a.outcomes[e.outcome] ?? 0) + 1;
    }
  }
  const lines = Object.entries(agg).map(([id, a]) => `${id}: ${(100 * a.win / a.n).toFixed(0)}% (${a.n}) rounds ${(a.rounds / a.n).toFixed(1)} downed ${(a.downed / a.n).toFixed(2)} ${JSON.stringify(a.outcomes)}`);
  console.log(`[${label}] completed ${completed}/${n} illegal ${illegal} stuck ${stuck} endings ${JSON.stringify(endings)} avgActions ${(actions / n).toFixed(0)} ${Date.now() - t0}ms\n  ` + lines.join('\n  '));
}

describe('scratch', () => {
  it('plays', () => {
    stats('default', 100, {});
    stats('noLore', 100, { skipLore: true });
    stats('critical path', 100, { skipOptional: true });
    stats('soured', 100, { spirit: 'leave' });
  }, 600000);
});
