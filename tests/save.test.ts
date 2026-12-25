import { describe, expect, it } from 'vitest';
import {
  autoPlayStep, createGame, deserialize, dispatch, SAVE_VERSION, serialize,
  type Action, type GameEvent, type GameState,
} from '../src/engine';
import { CONTENT } from './helpers';

/** let the bot play until `until` holds (returns the state at that moment) */
function playUntil(seed: number, until: (s: GameState, steps: number) => boolean, max = 4000): GameState {
  const { state } = createGame(CONTENT, { seed });
  for (let n = 0; n < max; n++) {
    if (until(state, n)) return state;
    const action = autoPlayStep(CONTENT, state);
    if (!action) break;
    const r = dispatch(CONTENT, state, action);
    if (!r.ok) throw new Error(r.error);
  }
  throw new Error('the bot never reached the wanted situation');
}

/** play `steps` bot actions, recording what was sent and what came back */
function record(state: GameState, steps: number): { actions: Action[]; events: GameEvent[][] } {
  const actions: Action[] = [];
  const events: GameEvent[][] = [];
  for (let n = 0; n < steps && state.mode !== 'ended'; n++) {
    const action = autoPlayStep(CONTENT, state);
    if (!action) break;
    const r = dispatch(CONTENT, state, action);
    if (!r.ok) throw new Error(r.error);
    actions.push(action);
    events.push(r.events);
  }
  return { actions, events };
}

const situations: [string, (s: GameState, n: number) => boolean][] = [
  ['at the very start (intro dialogue open)', (_s, n) => n === 0],
  ['mid-exploration in the village', (s, n) => s.mode === 'explore' && n >= 12],
  ['mid-exploration in the forest', (s) => s.mode === 'explore' && s.boardId === 'forest' && s.inventory.length > 0],
  ['with a choice on screen', (s) => s.mode === 'choice'],
  ['mid-combat (ambush, round 2)', (s) => s.combat?.encounterId === 'ambush' && s.combat.round === 2],
  ['mid-combat (sentinel, tremor pending)', (s) => s.combat?.encounterId === 'sentinel' && s.combat.zones.some((z) => z.kind === 'tremor')],
  ['back in the village with the lantern', (s) => s.boardId === 'village' && s.chapter > 1 && s.mode === 'explore'],
];

describe('save / load', () => {
  it.each(situations)('round-trips %s', (_label, until) => {
    const state = playUntil(11, until);
    const json = serialize(state);
    expect(typeof json).toBe('string');
    const loaded = deserialize(json);
    expect(loaded).toEqual(state);
    expect(loaded).not.toBe(state);
    expect(serialize(loaded)).toBe(json);
    expect(loaded.version).toBe(SAVE_VERSION);
  });

  it.each(situations)('continues identically from a save made %s', (_label, until) => {
    const original = playUntil(23, until);
    const loaded = deserialize(serialize(original));
    const a = record(original, 80);
    expect(a.actions.length).toBeGreaterThan(0);
    // the loaded game is fed the very same actions (not re-planned) and must answer with the very same events
    a.actions.forEach((action, i) => {
      const r = dispatch(CONTENT, loaded, action);
      if (!r.ok) throw new Error(`step ${i}: ${r.error}`);
      expect(r.events).toEqual(a.events[i]);
    });
    expect(loaded).toEqual(original);
    // …and the bot, asked afresh, plans the same next move for both
    expect(autoPlayStep(CONTENT, loaded)).toEqual(autoPlayStep(CONTENT, original));
  }, 30000);

  it('rejects saves from another version, and garbage', () => {
    const { state } = createGame(CONTENT, { seed: 1 });
    const other = JSON.parse(serialize(state)) as { version: number };
    other.version = SAVE_VERSION + 1;
    expect(() => deserialize(JSON.stringify(other))).toThrow(/version/);
    expect(() => deserialize(JSON.stringify({ hello: 'world' }))).toThrow(/version/);
    expect(() => deserialize('null')).toThrow();
    expect(() => deserialize('not json')).toThrow();
  });
});

describe('determinism', () => {
  it('the same seed and actions give the same game, event for event', () => {
    const a = createGame(CONTENT, { seed: 99 });
    const b = createGame(CONTENT, { seed: 99 });
    expect(b.events).toEqual(a.events);
    const ra = record(a.state, 400);
    const rb = record(b.state, 400);
    expect(rb.actions).toEqual(ra.actions);
    expect(rb.events).toEqual(ra.events);
    expect(b.state).toEqual(a.state);
    expect(a.state.stats.rolls).toBeGreaterThan(10);
  }, 30000);

  it('different seeds roll different dice', () => {
    const rolls = (seed: number): number[] => {
      const { state } = createGame(CONTENT, { seed });
      const out: number[] = [];
      for (const evs of record(state, 150).events) {
        for (const e of evs) {
          if (e.type === 'check') out.push(e.roll.natural);
          if (e.type === 'combatStarted') for (const r of e.rolls) out.push(r.natural);
        }
      }
      return out;
    };
    expect(rolls(1)).not.toEqual(rolls(2));
    expect(rolls(1).every((n) => n >= 1 && n <= 20)).toBe(true);
  });

  it('roll ids and log sequence numbers only ever grow', () => {
    const { state } = createGame(CONTENT, { seed: 5 });
    const ids: number[] = [];
    for (const evs of record(state, 300).events) {
      for (const e of evs) {
        if (e.type === 'check') ids.push(e.roll.id);
        if (e.type === 'ability' && e.roll) ids.push(e.roll.id);
        if (e.type === 'combatStarted') for (const r of e.rolls) ids.push(r.id);
      }
    }
    expect(ids.length).toBeGreaterThan(5);
    expect(ids.every((id, i) => i === 0 || id > ids[i - 1])).toBe(true);
    expect(state.log.every((l, i) => i === 0 || l.seq > state.log[i - 1].seq)).toBe(true);
    expect(state.log.length).toBeLessThanOrEqual(300);
  });
});
