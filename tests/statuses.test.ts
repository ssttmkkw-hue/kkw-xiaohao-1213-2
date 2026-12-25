import { describe, expect, it } from 'vitest';
import { checkModifier, currentUnit, effectiveStats, type GameEvent, type GameState, type Id, type StatusId } from '../src/engine';
import { abilityEvent, act, ARENA_CONTENT as A, giveTurn, hits, put, rig, setup } from './arena';

const use = (unitId: Id, abilityId: Id, targetId?: Id, tile?: { x: number; y: number }) =>
  ({ type: 'ability' as const, unitId, abilityId, ...(targetId ? { targetId } : {}), ...(tile ? { tile } : {}) });
const status = (state: GameState, who: Id, id: StatusId) => state.units[who].statuses.find((s) => s.id === id);
const give = (state: GameState, defId: Id, id: StatusId, duration: number, potency?: number): GameEvent[] =>
  act(state, { type: 'gm', effects: [{ type: 'status', who: { def: defId }, status: id, duration, ...(potency !== undefined ? { potency } : {}) }] });
const toughen = (state: GameState, id: Id, hp = 60): void => { state.units[id].stats.maxHp = hp; state.units[id].hp = hp; };
const end = (state: GameState, id: Id): GameEvent[] => act(state, { type: 'endTurn', unitId: id });
/** a duel where only the knight and the goblin take turns */
function duel(positions: Record<Id, [number, number]> = { knight: [3, 3], g1: [8, 6] }): GameState {
  const state = setup('duel', 'knight', positions);
  state.combat!.order = ['knight', 'g1'];
  state.combat!.turnIndex = 0;
  return state;
}

describe('Burning', () => {
  it('ticks at the start of the turn and wears off at its end', () => {
    const state = duel();
    give(state, 'goblin', 'burning', 2, 2);
    let ev = end(state, 'knight');
    expect(ev).toEqual(expect.arrayContaining([{ type: 'statusTick', unitId: 'g1', status: 'burning', damage: 2, downed: false }]));
    expect(ev.findIndex((e) => e.type === 'turnStarted' && e.unitId === 'g1')).toBeLessThan(ev.findIndex((e) => e.type === 'statusTick'));
    expect(state.units.g1.hp).toBe(8);
    ev = end(state, 'g1');
    expect(status(state, 'g1', 'burning')?.duration).toBe(1);
    end(state, 'knight');
    expect(state.units.g1.hp).toBe(6);
    ev = end(state, 'g1');
    expect(ev).toEqual(expect.arrayContaining([{ type: 'statusExpired', unitId: 'g1', status: 'burning' }]));
    expect(status(state, 'g1', 'burning')).toBeUndefined();
    end(state, 'knight');
    expect(state.units.g1.hp).toBe(6);
  });

  it('can finish a foe (and the fight)', () => {
    const state = duel();
    give(state, 'goblin', 'burning', 2, 2);
    state.units.g1.hp = 2;
    const ev = end(state, 'knight');
    expect(ev).toEqual(expect.arrayContaining([{ type: 'statusTick', unitId: 'g1', status: 'burning', damage: 2, downed: true }]));
    expect(ev.some((e) => e.type === 'combatEnded' && e.outcome === 'won')).toBe(true);
    expect(state.units.g1).toBeUndefined();
  });

  it('and Chilled cancel each other', () => {
    const state = duel();
    give(state, 'goblin', 'chilled', 2);
    let ev = give(state, 'goblin', 'burning', 2);
    expect(ev).toEqual(expect.arrayContaining([{ type: 'statusExpired', unitId: 'g1', status: 'chilled' }]));
    expect(state.units.g1.statuses.map((s) => s.id)).toEqual(['burning']);
    expect(status(state, 'g1', 'burning')?.potency).toBe(2);       // default burn
    ev = give(state, 'goblin', 'chilled', 2);
    expect(state.units.g1.statuses.map((s) => s.id)).toEqual(['chilled']);
  });
});

describe('Chilled and Slowed', () => {
  it('reduce movement', () => {
    const state = duel();
    expect(effectiveStats(A, state, 'g1').move).toBe(6);
    give(state, 'goblin', 'chilled', 2);
    expect(effectiveStats(A, state, 'g1').move).toBe(3);
    give(state, 'goblin', 'slowed', 2);
    expect(effectiveStats(A, state, 'g1').move).toBe(1);             // half, then −2
    state.units.g1.statuses = [];
    give(state, 'goblin', 'slowed', 2);
    expect(effectiveStats(A, state, 'g1').move).toBe(4);
    give(state, 'knight', 'slowed', 2);
    give(state, 'knight', 'chilled', 2);
    expect(effectiveStats(A, state, 'knight').move).toBe(1);         // never below 1
    end(state, 'knight');
    expect(currentUnit(state)).toMatchObject({ id: 'g1', movesLeft: 4 });
  });

  it('re-applying a status keeps the longer duration', () => {
    const state = duel();
    give(state, 'goblin', 'slowed', 3);
    give(state, 'goblin', 'slowed', 1);
    expect(status(state, 'g1', 'slowed')?.duration).toBe(3);
    expect(state.units.g1.statuses).toHaveLength(1);
  });
});

describe('Stunned', () => {
  it('costs exactly one turn', () => {
    const state = duel();
    give(state, 'goblin', 'stunned', 1);
    const ev = end(state, 'knight');
    const types = ev.map((e) => e.type);
    expect(ev).toEqual(expect.arrayContaining([{ type: 'turnSkipped', unitId: 'g1', reason: 'stunned' }]));
    expect(types.indexOf('turnSkipped')).toBeLessThan(types.lastIndexOf('turnStarted'));
    expect(currentUnit(state)?.id).toBe('knight');
    expect(state.combat?.round).toBe(2);
    expect(status(state, 'g1', 'stunned')).toBeUndefined();
    end(state, 'knight');
    expect(currentUnit(state)).toMatchObject({ id: 'g1', ap: 2 });
  });
});

describe('Shielded', () => {
  it('soaks damage until the barrier is spent', () => {
    const state = setup('duel', 'mage', { mage: [3, 3], knight: [5, 5], g1: [6, 5] });
    const cast = abilityEvent(act(state, use('mage', 'arcane_barrier', 'knight')));
    expect(cast.results[0].statusesApplied).toMatchObject([{ id: 'shielded', duration: 3, potency: 8 }]);
    state.units.g1.stats.might = 0;
    giveTurn(state, 'g1');
    const a = abilityEvent(rig(state, use('g1', 'gob_stab', 'knight'), hits)).results[0];
    expect(a.damage).toBe(0);
    expect(a.absorbed).toBeGreaterThan(0);
    expect(state.units.knight.hp).toBe(30);
    expect(status(state, 'knight', 'shielded')?.potency).toBe(8 - a.absorbed);
    state.units.g1.stats.might = 20;
    put(state, 'g1', 6, 5);
    put(state, 'knight', 5, 5);
    giveTurn(state, 'g1');
    const left = status(state, 'knight', 'shielded')!.potency;
    const ev = abilityEvent(rig(state, use('g1', 'gob_stab', 'knight'), hits));
    const b = ev.results[0];
    expect(b.absorbed).toBe(left);
    expect(b.damage).toBe(ev.roll!.extra[0].value + 20 - left);
    expect(b.statusesRemoved).toContain('shielded');
    expect(status(state, 'knight', 'shielded')).toBeUndefined();
  });
});

describe('Blessed', () => {
  it('adds +2 to attacks and checks and +1 armor for 3 of the target\'s turns', () => {
    const state = setup('duel', 'cleric', { cleric: [3, 3], knight: [5, 5], g1: [8, 6] });
    state.combat!.order = ['cleric', 'knight'];
    state.combat!.turnIndex = 0;
    expect(checkModifier(A, state, 'knight', 'might')).toBe(3);
    act(state, use('cleric', 'protective_blessing', 'knight'));
    expect(checkModifier(A, state, 'knight', 'might')).toBe(5);
    expect(checkModifier(A, state, 'ranger', 'finesse')).toBe(6);      // Finesse 4 + Keen Eyes 2
    expect(effectiveStats(A, state, 'knight').armor).toBe(6);
    for (let turn = 3; turn >= 1; turn--) {
      expect(status(state, 'knight', 'blessed')?.duration).toBe(turn);
      end(state, 'cleric');
      end(state, 'knight');
    }
    expect(status(state, 'knight', 'blessed')).toBeUndefined();
    expect(effectiveStats(A, state, 'knight').armor).toBe(5);
  });
});

describe('Marked', () => {
  it('is applied by Precision Shot on a hit only', () => {
    const state = setup('duel', 'ranger', { ranger: [3, 5], g1: [6, 5] });
    toughen(state, 'g1');
    const miss = abilityEvent(rig(state, use('ranger', 'precision_shot', 'g1'), (e) => !abilityEvent(e).results[0].hit)).results[0];
    expect(miss.statusesApplied).toHaveLength(0);
    const hit = abilityEvent(rig(state, use('ranger', 'precision_shot', 'g1'), hits)).results[0];
    expect(hit.statusesApplied).toMatchObject([{ id: 'marked', duration: 2, sourceId: 'ranger' }]);
  });
});

describe('Frost Field', () => {
  it('chills foes in the area and lingers for two rounds', () => {
    const state = setup('goblins', 'mage', { mage: [3, 3], knight: [5, 6], g1: [6, 5], g2: [7, 5], g3: [10, 1] });
    state.combat!.order = ['mage', 'g3'];
    state.combat!.turnIndex = 0;
    for (const g of ['g1', 'g2', 'g3']) toughen(state, g);
    const ev = abilityEvent(act(state, use('mage', 'frost_field', undefined, { x: 6, y: 5 })));
    expect(ev.zone).toMatchObject({ kind: 'frost', duration: 2, ownerId: 'mage' });
    expect(ev.zone!.tiles).toHaveLength(9);
    expect(ev.roll).toBeUndefined();
    expect(ev.results.map((r) => r.unitId).sort()).toEqual(['g1', 'g2']);       // not the knight standing in it
    for (const r of ev.results) {
      expect(r.damage).toBeGreaterThanOrEqual(1);
      expect(r.damage).toBeLessThanOrEqual(4);
      expect(r.statusesApplied).toMatchObject([{ id: 'chilled', duration: 2 }]);
    }
    expect(status(state, 'knight', 'chilled')).toBeUndefined();
    expect(state.combat!.zones).toHaveLength(1);
    end(state, 'mage');
    let over = end(state, 'g3');                                   // end of round 1
    expect(state.combat!.zones[0].duration).toBe(1);
    expect(over.some((e) => e.type === 'zoneExpired')).toBe(false);
    end(state, 'mage');
    over = end(state, 'g3');                                       // end of round 2
    expect(over).toEqual(expect.arrayContaining([{ type: 'zoneExpired', zoneId: ev.zone!.id }]));
    expect(state.combat!.zones).toHaveLength(0);
  });

  it('bites units that walk in: Chilled at once, remaining movement halved', () => {
    const state = setup('goblins', 'mage', { mage: [3, 3], g1: [10, 1], g2: [10, 2], g3: [9, 7] });
    act(state, use('mage', 'frost_field', undefined, { x: 6, y: 6 }));
    giveTurn(state, 'g3');
    const ev = act(state, { type: 'move', unitId: 'g3', to: { x: 4, y: 7 } });   // 5 tiles away, the goblin has 6
    const moved = ev.find((e) => e.type === 'unitMoved');
    if (!moved || moved.type !== 'unitMoved') throw new Error('no move');
    expect(moved.path).toHaveLength(4);
    expect(state.units.g3.pos.x).toBe(5);
    expect(state.units.g3.movesLeft).toBe(0);
    expect(status(state, 'g3', 'chilled')).toBeTruthy();
    expect(ev.findIndex((e) => e.type === 'statusApplied')).toBeGreaterThan(ev.indexOf(moved));
  });

  it('re-chills foes that start their turn inside', () => {
    const state = setup('duel', 'mage', { mage: [3, 3], g1: [6, 6] });
    state.combat!.order = ['mage', 'g1'];
    state.combat!.turnIndex = 0;
    toughen(state, 'g1');
    act(state, use('mage', 'frost_field', undefined, { x: 6, y: 6 }));
    state.units.g1.statuses = [];
    const ev = end(state, 'mage');
    expect(ev.some((e) => e.type === 'statusApplied' && e.unitId === 'g1' && e.status.id === 'chilled')).toBe(true);
    expect(currentUnit(state)).toMatchObject({ id: 'g1', movesLeft: 3 });
  });
});
