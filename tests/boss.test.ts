import { describe, expect, it } from 'vitest';
import {
  canInteract, chooseAIAction, currentUnit, effectiveStats, objectInteractions, objectState, previewAbility,
  type GameEvent, type GameState, type Id, type StatusId,
} from '../src/engine';
import { abilityEvent, act, ARENA_CONTENT as A, giveTurn, hits, natural, put, rejected, rig, setup } from './arena';

const use = (unitId: Id, abilityId: Id, targetId?: Id, tile?: { x: number; y: number }) =>
  ({ type: 'ability' as const, unitId, abilityId, ...(targetId ? { targetId } : {}), ...(tile ? { tile } : {}) });
const sum = (dice: { value: number }[]): number => dice.reduce((a, d) => a + d.value, 0);
const status = (state: GameState, who: Id, id: StatusId) => state.units[who].statuses.find((s) => s.id === id);
const snuff = (state: GameState, hero: Id, pylon: Id): GameEvent[] => {
  giveTurn(state, hero);
  return act(state, { type: 'interact', unitId: hero, objectId: pylon, interactionId: 'snuff' });
};
/** boss in the middle, one hero beside each pylon, the knight toe to toe with it */
const bossFight = (seed = 1): GameState => setup('boss', 'knight', { knight: [5, 4], mage: [2, 2], ranger: [2, 6], cleric: [9, 7], boss: [6, 4] }, seed);

describe('runic ward', () => {
  it('turns aside 1 damage per burning pylon', () => {
    const state = bossFight();
    expect(previewAbility(A, state, 'knight', 'sword_strike', { targetId: 'boss' }).notes.some((n) => /Runic ward: −3/.test(n))).toBe(true);
    let ev = abilityEvent(rig(state, use('knight', 'sword_strike', 'boss'), hits));
    expect(ev.results[0].damage).toBe(Math.max(1, sum(ev.roll!.extra) + 3 - 3));
    expect(ev.results[0].notes).toContain('ward');
    expect(ev.results[0].affinity).toBe(1);
    const hp = state.units.boss.hp;
    const out = snuff(state, 'mage', 'p1');
    expect(out).toEqual(expect.arrayContaining([{ type: 'objectChanged', objectId: 'p1', from: 'active', to: 'dark' }]));
    expect(objectState(state, 'p1')).toBe('dark');
    expect(state.units.boss.hp).toBe(hp - 4);                    // 6 arcane − 2 pylons still burning
    expect(state.units.mage.ap).toBe(1);                         // an interaction costs 1 AP in battle
    state.units.boss.statuses = [];
    giveTurn(state, 'knight');
    ev = abilityEvent(rig(state, use('knight', 'sword_strike', 'boss'), hits));
    expect(ev.results[0].damage).toBe(Math.max(1, sum(ev.roll!.extra) + 3 - 2));
  });

  it('is ignored while the core is Exposed, which also widens the crit range', () => {
    const state = bossFight();
    const out = snuff(state, 'mage', 'p1');
    expect(out.some((e) => e.type === 'statusApplied' && e.unitId === 'boss' && e.status.id === 'exposed' && e.status.duration === 1)).toBe(true);
    giveTurn(state, 'knight');
    const p = previewAbility(A, state, 'knight', 'sword_strike', { targetId: 'boss' });
    expect(p.modifiers).toEqual(expect.arrayContaining([{ label: 'Core exposed', value: 3 }]));
    expect(p.critChance).toBe(20);
    expect(p.notes.some((n) => /ignored/.test(n))).toBe(true);
    const crit = abilityEvent(rig(state, use('knight', 'sword_strike', 'boss'), natural(17)));
    expect(crit.results[0]).toMatchObject({ hit: true, crit: true, damage: 2 * sum(crit.roll!.extra) + 3 });
    expect(crit.results[0].notes).not.toContain('ward');
  });

  it('a failed attempt on a pylon backfires', () => {
    const state = bossFight();
    giveTurn(state, 'mage');
    const pry = { type: 'interact' as const, unitId: 'mage', objectId: 'p1', interactionId: 'pry' };
    const fail = rig(state, pry, (e) => e.some((x) => x.type === 'check' && !x.roll.success));
    expect(fail.some((e) => e.type === 'hpChanged' && e.unitId === 'mage' && e.delta === -3)).toBe(true);
    expect(objectState(state, 'p1')).toBe('active');
    const ok = rig(state, pry, (e) => e.some((x) => x.type === 'check' && x.roll.success));
    const check = ok.find((e) => e.type === 'check');
    expect(check && check.type === 'check' && check.roll).toMatchObject({ kind: 'check', target: 10, modifier: 1 });
    expect(objectState(state, 'p1')).toBe('dark');
    expect(state.units.mage.ap).toBe(0);
    expect(rejected(state, pry)).toBeTruthy();
  });

  it('needs the hero beside the pylon and on their turn', () => {
    const state = bossFight();
    expect(canInteract(A, state, 'mage', 'p1')).toBe(false);                 // not the mage's turn
    expect(rejected(state, { type: 'interact', unitId: 'mage', objectId: 'p1', interactionId: 'snuff' })).toMatch(/turn/);
    expect(rejected(state, { type: 'interact', unitId: 'knight', objectId: 'p1', interactionId: 'snuff' })).toMatch(/too far/);
    giveTurn(state, 'mage');
    expect(canInteract(A, state, 'mage', 'p1')).toBe(true);
    expect(objectInteractions(A, state, 'p1').map((i) => i.id)).toEqual(['snuff', 'pry']);
    snuff(state, 'mage', 'p1');
    expect(objectInteractions(A, state, 'p1')).toEqual([]);
  });
});

describe('boss traits', () => {
  it('cannot be moved or stunned: a shatter exposes the core instead', () => {
    const state = bossFight();
    act(state, { type: 'gm', effects: [{ type: 'status', who: 'enemies', status: 'chilled', duration: 2 }] });
    const ev = abilityEvent(rig(state, use('knight', 'shield_bash', 'boss'), hits));
    const r = ev.results[0];
    expect(r.knockback).toBeUndefined();
    expect(r.notes).toEqual(expect.arrayContaining(['immovable', 'shatter']));
    expect(r.statusesApplied).toMatchObject([{ id: 'exposed', duration: 1 }]);
    expect(status(state, 'boss', 'stunned')).toBeUndefined();
    expect(state.units.boss.pos).toEqual({ x: 6, y: 4 });
    expect(r.damage).toBe(Math.max(1, Math.round((sum(ev.roll!.extra) + 3) * 1.5) - 3));    // crush ×1.5, then the ward
  });

  it('enters phase 2 at half health: +1 move and a 10 point shield', () => {
    const state = bossFight();
    const boss = state.units.boss;
    const move = boss.stats.move;
    boss.hp = Math.floor(boss.stats.maxHp / 2) + 1;
    const events = rig(state, use('knight', 'sword_strike', 'boss'), hits);
    const phase = events.find((e) => e.type === 'phase');
    expect(phase).toMatchObject({ unitId: 'boss', phase: 2 });
    expect(events.indexOf(phase!)).toBeGreaterThan(events.findIndex((e) => e.type === 'ability'));
    expect(boss.flags.phase).toBe(2);
    expect(boss.stats.move).toBe(move + 1);
    expect(status(state, 'boss', 'shielded')).toMatchObject({ potency: 10, duration: 3 });
    giveTurn(state, 'knight');
    expect(rig(state, use('knight', 'sword_strike', 'boss'), hits).some((e) => e.type === 'phase')).toBe(false);   // only once
  });
});

describe('Tremor Runes', () => {
  const spread = (seed: number): GameState => {
    const state = setup('boss', 'boss', { knight: [2, 3], mage: [4, 6], ranger: [8, 1], cleric: [10, 4], boss: [6, 4] }, seed);
    state.combat!.order = ['boss', 'knight', 'mage', 'ranger', 'cleric'];
    state.combat!.turnIndex = 0;
    for (const h of state.party) { state.units[h].stats.maxHp = 80; state.units[h].hp = 80; }
    return state;
  };
  const marked = (state: GameState): Id[] => {
    const z = state.combat!.zones.find((x) => x.kind === 'tremor')!;
    return state.party.filter((h) => z.tiles.some((t) => t.x === state.units[h].pos.x && t.y === state.units[h].pos.y));
  };

  it('telegraphs crosses under two heroes, erupts a turn later and exposes the core', () => {
    const state = spread(4);
    const cast = abilityEvent(act(state, use('boss', 'sent_tremor')));
    expect(cast.zone).toMatchObject({ kind: 'tremor', ownerId: 'boss', payload: { dice: A.abilities.sent_tremor.effects[0].type === 'telegraph' ? A.abilities.sent_tremor.effects[0].dice : '', bonus: 2, status: 'slowed' } });
    expect(cast.area).toEqual(cast.zone!.tiles);
    expect(cast.results.every((r) => r.damage === 0)).toBe(true);
    const targets = marked(state);
    expect(targets).toHaveLength(2);
    expect(state.units.boss.cooldowns.sent_tremor).toBe(2);
    // one hero steps out of the runes, the other stays
    const [stays, flees] = targets;
    let boom: GameEvent[] = [];
    act(state, { type: 'endTurn', unitId: 'boss' });
    for (const h of ['knight', 'mage', 'ranger', 'cleric']) {
      expect(currentUnit(state)?.id).toBe(h);
      if (h === flees) {
        const safe = [[6, 7], [7, 7], [6, 6]].map(([x, y]) => ({ x, y })).find((t) => !state.combat!.zones[0].tiles.some((z) => z.x === t.x && z.y === t.y))!;
        put(state, h, safe.x, safe.y);
      }
      boom = act(state, { type: 'endTurn', unitId: h });
    }
    const erupt = boom.find((e) => e.type === 'zoneTriggered');
    if (!erupt || erupt.type !== 'zoneTriggered') throw new Error('the runes did not erupt');
    expect(boom.findIndex((e) => e.type === 'turnStarted' && e.unitId === 'boss')).toBeLessThan(boom.indexOf(erupt));
    expect(erupt.results.map((r) => r.unitId)).toEqual([stays]);
    const r = erupt.results[0];
    expect(r.damage).toBeGreaterThanOrEqual(4);
    expect(r.damage).toBeLessThanOrEqual(22);
    expect(state.units[stays].hp).toBe(80 - r.damage);
    expect(r.statusesApplied).toMatchObject([{ id: 'slowed', duration: 1 }]);
    expect(state.units[flees].hp).toBe(80);
    expect(status(state, 'boss', 'exposed')).toMatchObject({ duration: 2 });
    expect(boom.some((e) => e.type === 'statusApplied' && e.unitId === 'boss' && e.status.id === 'exposed')).toBe(true);
    expect(state.combat!.zones).toHaveLength(0);
    expect(currentUnit(state)).toMatchObject({ id: 'boss', ap: 2 });
  });

  it('marks a third hero in phase 2', () => {
    const state = spread(9);
    state.units.boss.flags.phase = 2;
    act(state, use('boss', 'sent_tremor'));
    expect(marked(state)).toHaveLength(3);
  });

  it('fizzles if the Sentinel falls first', () => {
    const state = spread(2);
    act(state, use('boss', 'sent_tremor'));
    state.units.boss.hp = 1;
    state.units.boss.statuses.push({ id: 'exposed', duration: 2, potency: 0 });
    put(state, 'knight', 5, 4);
    act(state, { type: 'endTurn', unitId: 'boss' });
    const events = rig(state, use('knight', 'sword_strike', 'boss'), hits);
    expect(events.some((e) => e.type === 'zoneExpired')).toBe(true);
    expect(events.some((e) => e.type === 'combatEnded' && e.outcome === 'won')).toBe(true);
    expect(state.flags.ending).toBe('destroyed');
  });
});

describe('calming the Sentinel', () => {
  it('ends the fight the moment the last pylon goes dark', () => {
    const state = bossFight();
    snuff(state, 'mage', 'p1');
    snuff(state, 'ranger', 'p2');
    expect(state.mode).toBe('combat');
    const events = snuff(state, 'cleric', 'p3');
    expect(events).toEqual(expect.arrayContaining([{ type: 'combatEnded', encounterId: 'boss', outcome: 'calmed' }]));
    expect(events.some((e) => e.type === 'unitRemoved' && e.unitId === 'boss')).toBe(true);
    expect(events.some((e) => e.type === 'unitDowned')).toBe(false);
    expect(state.combat).toBeUndefined();
    expect(state.mode).toBe('explore');
    expect(state.flags.ending).toBe('calmed');
    expect(state.units.boss).toBeUndefined();
    expect(state.stats.kills.cleric ?? 0).toBe(0);
  });

  it('companions who know the secret go for the pylons', () => {
    const state = bossFight();
    giveTurn(state, 'ranger');
    expect(chooseAIAction(A, state, 'ranger').type).not.toBe('interact');
    state.flags.knowsPylons = true;
    expect(chooseAIAction(A, state, 'ranger')).toMatchObject({ type: 'interact', unitId: 'ranger', objectId: 'p2' });
    expect(effectiveStats(A, state, 'boss').armor).toBe(A.units.sentinel.stats.armor);
  });
});
