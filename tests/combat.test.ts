import { describe, expect, it } from 'vitest';
import {
  abilityTargets, chooseAIAction, currentUnit, effectiveStats, previewAbility, validateAction,
  type GameEvent, type GameState, type Id, type TargetResult,
} from '../src/engine';
import { abilityEvent, act, arena, ARENA_CONTENT as A, fight, giveTurn, hits, misses, natural, put, rejected, rig, setup } from './arena';

const sum = (dice: { value: number }[]): number => dice.reduce((a, d) => a + d.value, 0);
const use = (unitId: Id, abilityId: Id, targetId?: Id, tile?: { x: number; y: number }) =>
  ({ type: 'ability' as const, unitId, abilityId, ...(targetId ? { targetId } : {}), ...(tile ? { tile } : {}) });
const first = (events: GameEvent[]): TargetResult => abilityEvent(events).results[0];
/** make a unit tough enough to survive a test's worth of blows */
const toughen = (state: GameState, id: Id, hp = 60): void => { state.units[id].stats.maxHp = hp; state.units[id].hp = hp; };
const status = (state: GameState, who: Id, id: string) => state.units[who].statuses.find((s) => s.id === id);
const gmStatus = (state: GameState, defId: Id, statusId: string, duration = 2, potency?: number): void => {
  act(state, { type: 'gm', effects: [{ type: 'status', who: { def: defId }, status: statusId as never, duration, ...(potency !== undefined ? { potency } : {}) }] });
};

describe('combat start and turn structure', () => {
  it('rolls initiative for everyone and starts round 1', () => {
    const state = arena(3);
    const events = fight(state, 'goblins');
    const started = events.find((e) => e.type === 'combatStarted');
    if (!started || started.type !== 'combatStarted') throw new Error('no combatStarted');
    expect(started.order).toHaveLength(7);
    expect(started.rolls).toHaveLength(7);
    expect(started.rolls.every((r) => r.kind === 'initiative' && r.total === r.natural + r.modifier)).toBe(true);
    const totals = started.order.map((id) => started.rolls.find((r) => r.rollerId === id)!.total);
    expect([...totals].sort((a, b) => b - a)).toEqual(totals);
    expect(state.mode).toBe('combat');
    expect(state.combat?.round).toBe(1);
    expect(events.some((e) => e.type === 'roundStarted' && e.round === 1)).toBe(true);
    const cur = currentUnit(state)!;
    expect(cur.id).toBe(started.order[0]);
    expect(cur.ap).toBe(2);
    expect(cur.movesLeft).toBe(effectiveStats(A, state, cur.id).move);
  });

  it('gives the surprising side +10 initiative', () => {
    const state = arena(5);
    const started = fight(state, 'ambushed').find((e) => e.type === 'combatStarted');
    if (!started || started.type !== 'combatStarted') throw new Error('no combatStarted');
    for (const r of started.rolls) {
      const hero = state.party.includes(r.rollerId!);
      expect(r.modifiers.some((m) => m.label === 'Surprise' && m.value === 10)).toBe(hero);
    }
    expect(state.combat?.surpriseSide).toBe('heroes');
  });

  it('spends AP, tracks cooldowns and hands the turn on', () => {
    const state = setup('duel', 'knight', { knight: [5, 5], g1: [6, 5] });
    toughen(state, 'g1');
    state.combat!.order = ['knight', 'g1'];
    state.combat!.turnIndex = 0;
    act(state, use('knight', 'shield_bash', 'g1'));
    expect(state.units.knight.ap).toBe(1);
    expect(state.units.knight.cooldowns.shield_bash).toBe(2);
    expect(rejected(state, use('knight', 'shield_bash', 'g1'))).toMatch(/recharging/);
    act(state, use('knight', 'guardian_stance'));
    expect(state.units.knight.ap).toBe(0);
    expect(rejected(state, use('knight', 'sword_strike', 'g1'))).toMatch(/action points/);
    let ev = act(state, { type: 'endTurn', unitId: 'knight' });
    expect(ev.map((e) => e.type)).toEqual(expect.arrayContaining(['turnEnded', 'turnStarted']));
    expect(currentUnit(state)?.id).toBe('g1');
    expect(rejected(state, { type: 'endTurn', unitId: 'knight' })).toMatch(/turn/);
    ev = act(state, { type: 'endTurn', unitId: 'g1' });
    expect(ev.some((e) => e.type === 'roundStarted' && e.round === 2)).toBe(true);
    expect(currentUnit(state)?.id).toBe('knight');
    expect(state.units.knight.ap).toBe(2);
    expect(state.units.knight.cooldowns.shield_bash).toBe(1);            // still recharging on the next turn
    expect(validateAction(A, state, use('knight', 'shield_bash', 'g1'))).toMatch(/recharging/);
    act(state, { type: 'endTurn', unitId: 'knight' });
    act(state, { type: 'endTurn', unitId: 'g1' });
    expect(state.units.knight.cooldowns.shield_bash).toBeUndefined();   // ready again two turns later
  });

  it('a 2 AP ability uses the whole turn', () => {
    const state = setup('duel', 'mage', { mage: [3, 5], g1: [6, 5] });
    toughen(state, 'g1');
    act(state, use('mage', 'fireburst', undefined, { x: 6, y: 5 }));
    expect(state.units.mage.ap).toBe(0);
    expect(rejected(state, use('mage', 'arcane_bolt', 'g1'))).toMatch(/action points/);
  });
});

describe('attack rolls', () => {
  it('hit on d20 + accuracy ≥ 10 + armor', () => {
    const state = setup('duel', 'knight', { knight: [5, 5], g1: [6, 5] });
    toughen(state, 'g1');
    const miss = abilityEvent(rig(state, use('knight', 'sword_strike', 'g1'), natural(5)));   // 5 + 5 = 10 < 11
    expect(miss.roll).toMatchObject({ kind: 'attack', natural: 5, modifier: 5, total: 10, target: 11, success: false, crit: false, fumble: false });
    expect(miss.roll!.modifiers).toEqual([{ label: 'Accuracy', value: 5 }]);
    expect(miss.results[0]).toMatchObject({ unitId: 'g1', hit: false, damage: 0 });
    expect(state.units.g1.hp).toBe(60);
    const hit = abilityEvent(rig(state, use('knight', 'sword_strike', 'g1'), natural(6)));    // 6 + 5 = 11
    expect(hit.roll).toMatchObject({ natural: 6, total: 11, success: true });
    expect(hit.roll!.extra).toHaveLength(1);
    expect(hit.roll!.extra[0].die).toBe('d8');
    expect(hit.results[0].damage).toBe(sum(hit.roll!.extra) + 3);                              // 1d8 + Might 3
    expect(state.units.g1.hp).toBe(60 - hit.results[0].damage);
    expect(state.stats.damageDealt.knight).toBe(hit.results[0].damage);
    expect(state.stats.damageTaken.goblin).toBe(hit.results[0].damage);
  });

  it('natural 20 always crits (double dice), natural 1 always misses', () => {
    const state = setup('duel', 'knight', { knight: [5, 5], g1: [6, 5] });
    toughen(state, 'g1');
    state.units.g1.stats.armor = 40;
    const crit = abilityEvent(rig(state, use('knight', 'sword_strike', 'g1'), natural(20)));
    expect(crit.roll).toMatchObject({ success: true, crit: true });
    expect(crit.results[0]).toMatchObject({ hit: true, crit: true, damage: 2 * sum(crit.roll!.extra) + 3 });
    expect(state.stats.crits).toBe(1);
    state.units.g1.stats.armor = 0;
    state.units.knight.stats.accuracy = 40;
    giveTurn(state, 'knight');
    const fumble = abilityEvent(rig(state, use('knight', 'sword_strike', 'g1'), natural(1)));
    expect(fumble.roll).toMatchObject({ success: false, fumble: true });
    expect(fumble.results[0].hit).toBe(false);
    expect(state.stats.fumbles).toBe(1);
  });

  it('lists every situational modifier in the preview and applies it to the roll', () => {
    const state = setup('duel', 'knight', { knight: [5, 5], g1: [6, 5] });
    toughen(state, 'g1');
    const preview = (who: Id, ability: Id) => previewAbility(A, state, who, ability, { targetId: 'g1' });
    expect(preview('knight', 'sword_strike')).toMatchObject({ valid: true, hitChance: 75, critChance: 5, apCost: 1, damage: { min: 4, max: 11, type: 'slash' } });
    gmStatus(state, 'goblin', 'marked');
    let p = preview('knight', 'sword_strike');
    expect(p.modifiers).toEqual(expect.arrayContaining([{ label: 'Marked target', value: 3 }]));
    expect(p.hitChance).toBe(90);
    expect(p.damage).toMatchObject({ min: 6, max: 13 });                 // +2 damage against a Marked foe
    gmStatus(state, 'goblin', 'evasive', 1);
    p = preview('knight', 'sword_strike');
    expect(p.modifiers).toEqual(expect.arrayContaining([{ label: 'Evasive target', value: -4 }]));
    expect(p.hitChance).toBe(70);
    gmStatus(state, 'goblin', 'stunned', 1);
    expect(preview('knight', 'sword_strike').hitChance).toBe(80);
    gmStatus(state, 'knight', 'blessed', 3);
    expect(preview('knight', 'sword_strike').modifiers).toEqual(expect.arrayContaining([{ label: 'Blessed', value: 2 }]));
    expect(preview('knight', 'sword_strike').hitChance).toBe(90);
    gmStatus(state, 'goblin', 'guarding', 1);
    gmStatus(state, 'goblin', 'blessed', 1);
    expect(effectiveStats(A, state, 'g1').armor).toBe(1 + 3 + 1);
    expect(preview('knight', 'sword_strike').hitChance).toBe(70);
    const ev = abilityEvent(rig(state, use('knight', 'sword_strike', 'g1'), hits));
    expect(ev.roll!.modifier).toBe(5 + 2 + 3 - 4 + 2);
    expect(ev.roll!.target).toBe(15);
  });

  it('rewards high ground with +2', () => {
    const state = setup('duel', 'ranger', { ranger: [9, 5], g1: [6, 5] });
    expect(previewAbility(A, state, 'ranger', 'precision_shot', { targetId: 'g1' }).modifiers).toEqual(expect.arrayContaining([{ label: 'High ground', value: 2 }]));
    put(state, 'ranger', 3, 5);
    expect(previewAbility(A, state, 'ranger', 'precision_shot', { targetId: 'g1' }).modifiers.some((m) => m.label === 'High ground')).toBe(false);
    put(state, 'g1', 9, 5);
    expect(previewAbility(A, state, 'ranger', 'precision_shot', { targetId: 'g1' }).modifiers.some((m) => m.label === 'High ground')).toBe(false);
  });

  it('Arcane Bolt cannot miss a Marked target (except on a natural 1)', () => {
    const state = setup('duel', 'mage', { mage: [3, 5], g1: [6, 5] });
    toughen(state, 'g1');
    state.units.mage.stats.accuracy = -30;
    gmStatus(state, 'goblin', 'marked', 3);
    expect(previewAbility(A, state, 'mage', 'arcane_bolt', { targetId: 'g1' }).hitChance).toBe(95);
    expect(first(rig(state, use('mage', 'arcane_bolt', 'g1'), natural(2))).hit).toBe(true);
    // the chronicle explains a hit whose total is below the defence…
    expect(state.log[state.log.length - 1].text).toMatch(/hits .*\(cannot miss\) for \d+/);
    expect(first(rig(state, use('mage', 'arcane_bolt', 'g1'), natural(1))).hit).toBe(false);
    // …and says nothing of the kind when the roll would have landed anyway
    state.units.mage.stats.accuracy = 30;
    giveTurn(state, 'mage');
    expect(first(rig(state, use('mage', 'arcane_bolt', 'g1'), natural(10))).hit).toBe(true);
    expect(state.log[state.log.length - 1].text).not.toMatch(/cannot miss/);
  });

  it('applies resistances and vulnerabilities', () => {
    const state = setup('bones', 'ranger', { ranger: [3, 5], cleric: [3, 6], s1: [6, 5] });
    toughen(state, 's1');
    const shot = abilityEvent(rig(state, use('ranger', 'precision_shot', 's1'), hits));
    expect(shot.results[0].damage).toBe(Math.max(1, Math.round((sum(shot.roll!.extra) + 4) * 0.5)));   // pierce ×0.5
    expect(shot.results[0].affinity).toBe(1);
    giveTurn(state, 'cleric');
    state.units.s1.statuses = [];                                 // (the shot Marked it: that would add +2)
    const hp = state.units.s1.hp;
    const ray = abilityEvent(rig(state, use('cleric', 'radiant_strike', 's1'), hits));
    expect(ray.results[0].damage).toBe(Math.round((sum(ray.roll!.extra) + 3) * 1.5));                    // radiant ×1.5
    expect(ray.results[0].affinity).toBe(-1);
    expect(state.units.s1.hp).toBe(hp - ray.results[0].damage);
  });

  it('Fireburst burns on a hit and still singes on a miss', () => {
    const state = setup('goblins', 'mage', { mage: [3, 3], g1: [6, 3], g2: [7, 3], g3: [10, 7] });
    for (const g of ['g1', 'g2', 'g3']) toughen(state, g);
    const miss = abilityEvent(rig(state, use('mage', 'fireburst', undefined, { x: 6, y: 3 }), (e) => abilityEvent(e).results.every((r) => !r.hit) && abilityEvent(e).roll!.natural > 1));
    expect(miss.area).toHaveLength(8);                          // 3×3 minus the pillar
    expect(miss.results.map((r) => r.unitId).sort()).toEqual(['g1', 'g2']);
    for (const r of miss.results) {
      expect(r.damage).toBe(Math.max(1, Math.floor((sum(miss.roll!.extra) + 4) / 2)));
      expect(r.statusesApplied).toHaveLength(0);
    }
    giveTurn(state, 'mage');
    const hit = abilityEvent(rig(state, use('mage', 'fireburst', undefined, { x: 6, y: 3 }), (e) => abilityEvent(e).results.every((r) => r.hit && !r.crit)));
    for (const r of hit.results) {
      expect(r.damage).toBe(sum(hit.roll!.extra) + 4);
      expect(r.statusesApplied).toMatchObject([{ id: 'burning', duration: 2, potency: 2 }]);
    }
    expect(status(state, 'g1', 'burning')).toBeTruthy();
    expect(state.units.mage.pos).toEqual({ x: 3, y: 3 });
  });

  it('Multi-shot strikes up to three foes with one roll; Piercing Arrow skewers a line', () => {
    const state = setup('goblins', 'ranger', { ranger: [3, 5], g1: [6, 5], g2: [7, 5], g3: [6, 7] });
    for (const g of ['g1', 'g2', 'g3']) toughen(state, g);
    const volley = abilityEvent(rig(state, use('ranger', 'multi_shot', 'g1'), hits));
    expect(volley.results.map((r) => r.unitId).sort()).toEqual(['g1', 'g2', 'g3']);
    expect(volley.results.every((r) => r.hit && r.damage === sum(volley.roll!.extra) + 4)).toBe(true);
    expect(state.units.ranger.ap).toBe(0);
    giveTurn(state, 'ranger');
    const line = abilityEvent(rig(state, use('ranger', 'piercing_arrow', undefined, { x: 4, y: 5 }), hits));
    expect(line.results.map((r) => r.unitId).sort()).toEqual(['g1', 'g2']);
    expect(line.area[0]).toEqual({ x: 4, y: 5 });
    expect(line.area).toHaveLength(7);
    expect(rejected(state, use('ranger', 'piercing_arrow', undefined, { x: 3, y: 5 }))).toBeTruthy();
  });

  it('reports legal targets', () => {
    const state = setup('goblins', 'knight', { knight: [5, 5], g1: [6, 5], g2: [8, 5], g3: [9, 2] });
    expect(abilityTargets(A, state, 'knight', 'sword_strike').unitIds).toEqual(['g1']);
    expect(abilityTargets(A, state, 'knight', 'guardian_stance').unitIds).toEqual(['knight']);
    const bolt = abilityTargets(A, state, 'mage', 'arcane_bolt');
    expect(bolt.unitIds).toContain('g1');
    expect(bolt.rangeTiles.length).toBeGreaterThan(bolt.tiles.length);
    expect(abilityTargets(A, state, 'cleric', 'healing_light').unitIds.sort()).toEqual(['cleric', 'knight', 'mage', 'ranger']);
    expect(previewAbility(A, state, 'knight', 'sword_strike', { targetId: 'g2' })).toMatchObject({ valid: false, reason: expect.stringMatching(/range/) });
    expect(previewAbility(A, state, 'mage', 'arcane_bolt', { targetId: 'g1' })).toMatchObject({ valid: false, reason: expect.stringMatching(/turn/) });
  });
});

describe('movement abilities', () => {
  it('Heroic Charge dashes in a straight line, strikes, drives back and Marks', () => {
    const state = setup('duel', 'knight', { knight: [2, 3], g1: [6, 3] });
    toughen(state, 'g1');
    const ev = abilityEvent(rig(state, use('knight', 'heroic_charge', 'g1'), hits));
    expect(ev.casterPath).toEqual([{ x: 3, y: 3 }, { x: 4, y: 3 }, { x: 5, y: 3 }]);
    expect(state.units.knight.pos).toEqual({ x: 5, y: 3 });
    expect(ev.results[0].knockback).toMatchObject({ path: [{ x: 7, y: 3 }], collided: null });
    expect(state.units.g1.pos).toEqual({ x: 7, y: 3 });
    expect(ev.results[0].statusesApplied).toMatchObject([{ id: 'marked', duration: 2 }]);
    expect(ev.results[0].damage).toBe(sum(ev.roll!.extra) + 3 + 1);
    expect(state.units.knight.ap).toBe(0);
    expect(state.units.knight.movesLeft).toBe(4);            // the dash is not walking
  });

  it('needs a clear straight line to charge', () => {
    const state = setup('duel', 'knight', { knight: [2, 3], g1: [6, 4], mage: [4, 5] });
    expect(rejected(state, use('knight', 'heroic_charge', 'g1'))).toMatch(/straight line/);
    put(state, 'g1', 6, 7);
    put(state, 'knight', 2, 3);
    put(state, 'mage', 4, 5);                                 // an ally stands on the diagonal
    expect(rejected(state, use('knight', 'heroic_charge', 'g1'))).toMatch(/straight line/);
    put(state, 'mage', 1, 1);
    expect(validateAction(A, state, use('knight', 'heroic_charge', 'g1'))).toBeNull();
  });

  it('Evasive Step slips up to 3 tiles and makes the ranger hard to hit', () => {
    const state = setup('duel', 'ranger', { ranger: [3, 3], g1: [6, 5] });
    expect(rejected(state, use('ranger', 'evasive_step', undefined, { x: 7, y: 3 }))).toMatch(/range/);
    const ev = abilityEvent(act(state, use('ranger', 'evasive_step', undefined, { x: 3, y: 6 })));
    expect(ev.casterPath?.[ev.casterPath.length - 1]).toEqual({ x: 3, y: 6 });
    expect(state.units.ranger.pos).toEqual({ x: 3, y: 6 });
    expect(state.units.ranger.ap).toBe(1);
    expect(state.units.ranger.movesLeft).toBe(6);
    expect(status(state, 'ranger', 'evasive')).toBeTruthy();
    giveTurn(state, 'g1');
    put(state, 'g1', 4, 6);
    expect(previewAbility(A, state, 'g1', 'gob_stab', { targetId: 'ranger' }).modifiers).toEqual(expect.arrayContaining([{ label: 'Evasive target', value: -4 }]));
  });

  it('goblins stab and scamper away', () => {
    const state = setup('duel', 'g1', { knight: [5, 5], g1: [6, 5] });
    const events = act(state, use('g1', 'gob_stab', 'knight'));
    const moved = events.find((e) => e.type === 'unitMoved');
    if (!moved || moved.type !== 'unitMoved') throw new Error('goblin did not retreat');
    expect(moved.mode).toBe('retreat');
    expect(moved.path.length).toBeLessThanOrEqual(2);
    const p = state.units.g1.pos;
    expect(Math.max(Math.abs(p.x - 5), Math.abs(p.y - 5))).toBe(3);
    expect(events.findIndex((e) => e.type === 'ability')).toBeLessThan(events.indexOf(moved));
  });
});

describe('knockback', () => {
  it('pushes the target straight back', () => {
    const state = setup('duel', 'knight', { knight: [5, 5], g1: [6, 5] });
    toughen(state, 'g1');
    const r = first(rig(state, use('knight', 'shield_bash', 'g1'), hits));
    expect(r.knockback).toEqual({ path: [{ x: 7, y: 5 }, { x: 8, y: 5 }], collided: null, collideDamage: 0 });
    expect(state.units.g1.pos).toEqual({ x: 8, y: 5 });
    expect(r.notes).not.toContain('collision');
  });

  it('hurts when the target hits a wall or a ledge', () => {
    const state = setup('duel', 'knight', { knight: [9, 3], g1: [10, 3] });
    toughen(state, 'g1');
    let ev = abilityEvent(rig(state, use('knight', 'shield_bash', 'g1'), hits));
    let r = ev.results[0];
    expect(r.knockback).toMatchObject({ path: [], collided: 'wall' });
    expect(r.knockback!.collideDamage).toBeGreaterThanOrEqual(1);
    expect(r.knockback!.collideDamage).toBeLessThanOrEqual(6);
    expect(r.notes).toContain('collision');
    expect(r.damage).toBe(sum(ev.roll!.extra) + 3);           // the blow itself…
    expect(state.units.g1.hp).toBe(60 - r.damage - r.knockback!.collideDamage);   // …and the collision, reported separately
    // a two-level ledge behaves like a wall
    put(state, 'knight', 7, 5);
    put(state, 'g1', 8, 5);
    giveTurn(state, 'knight');
    ev = abilityEvent(rig(state, use('knight', 'shield_bash', 'g1'), hits));
    r = ev.results[0];
    expect(r.knockback).toMatchObject({ path: [], collided: 'wall' });
    expect(state.units.g1.pos).toEqual({ x: 8, y: 5 });
  });

  it('damages both units when the target is thrown into another', () => {
    const state = setup('goblins', 'knight', { knight: [5, 5], g1: [6, 5], g2: [8, 5] });
    toughen(state, 'g1');
    toughen(state, 'g2');
    const r = first(rig(state, use('knight', 'shield_bash', 'g1'), hits));
    expect(r.knockback).toMatchObject({ path: [{ x: 7, y: 5 }], collided: 'unit', otherId: 'g2' });
    const kb = r.knockback!;
    expect(kb.otherDamage).toBeGreaterThanOrEqual(1);
    expect(kb.collideDamage).toBeGreaterThanOrEqual(kb.otherDamage!);
    expect(state.units.g2.hp).toBe(60 - kb.otherDamage!);
    expect(state.units.g1.pos).toEqual({ x: 7, y: 5 });
  });

  it('shatters Chilled targets: Shield Bash always, other knockbacks on collision', () => {
    const state = setup('duel', 'knight', { knight: [5, 5], g1: [6, 5] });
    toughen(state, 'g1');
    gmStatus(state, 'goblin', 'chilled', 2);
    let r = first(rig(state, use('knight', 'shield_bash', 'g1'), hits));
    expect(r.knockback?.collided).toBeNull();
    expect(r.notes).toContain('shatter');
    expect(r.statusesRemoved).toContain('chilled');
    expect(r.statusesApplied).toMatchObject([{ id: 'stunned', duration: 1 }]);
    expect(status(state, 'g1', 'chilled')).toBeUndefined();
    expect(status(state, 'g1', 'stunned')).toBeTruthy();
    // Heroic Charge only shatters when the foe is driven into something
    state.units.g1.statuses = [];
    gmStatus(state, 'goblin', 'chilled', 2);
    put(state, 'knight', 6, 4);
    put(state, 'g1', 10, 4);
    giveTurn(state, 'knight');
    r = first(rig(state, use('knight', 'heroic_charge', 'g1'), hits));
    expect(r.knockback?.collided).toBe('wall');
    expect(r.notes).toEqual(expect.arrayContaining(['collision', 'shatter']));
    state.units.g1.statuses = [];
    gmStatus(state, 'goblin', 'chilled', 2);
    put(state, 'knight', 2, 3);
    put(state, 'g1', 6, 3);
    giveTurn(state, 'knight');
    r = first(rig(state, use('knight', 'heroic_charge', 'g1'), hits));
    expect(r.knockback?.collided).toBeNull();
    expect(r.notes).not.toContain('shatter');
    expect(status(state, 'g1', 'chilled')).toBeTruthy();
  });

  it('does nothing on a miss', () => {
    const state = setup('duel', 'knight', { knight: [5, 5], g1: [6, 5] });
    const r = first(rig(state, use('knight', 'shield_bash', 'g1'), misses));
    expect(r.knockback).toBeUndefined();
    expect(state.units.g1.pos).toEqual({ x: 6, y: 5 });
  });
});

describe('guardian intercept', () => {
  it('a Guarding knight takes blows aimed at adjacent allies', () => {
    const state = setup('duel', 'knight', { knight: [3, 5], mage: [3, 6], g1: [4, 7] });
    act(state, use('knight', 'guardian_stance'));
    expect(effectiveStats(A, state, 'knight').armor).toBe(8);
    giveTurn(state, 'g1');
    const p = previewAbility(A, state, 'g1', 'gob_stab', { targetId: 'mage' });
    expect(p.notes.some((n) => /intercept/.test(n))).toBe(true);
    expect(p.affected).toEqual(['knight']);
    const mageHp = state.units.mage.hp;
    const ev = abilityEvent(rig(state, use('g1', 'gob_stab', 'mage'), hits));
    expect(ev.targetId).toBe('mage');
    expect(ev.results[0]).toMatchObject({ unitId: 'knight', interceptedFor: 'mage', hit: true });
    expect(ev.roll!.target).toBe(18);
    expect(state.units.mage.hp).toBe(mageHp);
    expect(state.units.knight.hp).toBe(30 - ev.results[0].damage);
  });

  it('does not reach allies further away, and ends when the knight acts again', () => {
    const state = setup('duel', 'knight', { knight: [3, 3], mage: [3, 6], g1: [4, 7] });
    act(state, use('knight', 'guardian_stance'));
    giveTurn(state, 'g1');
    const ev = abilityEvent(rig(state, use('g1', 'gob_stab', 'mage'), hits));
    expect(ev.results[0]).toMatchObject({ unitId: 'mage' });
    expect(ev.results[0].interceptedFor).toBeUndefined();
    // Guarding lasts until the knight's next turn begins
    state.combat!.order = ['g1', 'knight'];
    state.combat!.turnIndex = 0;
    const events = act(state, { type: 'endTurn', unitId: 'g1' });
    expect(events.some((e) => e.type === 'statusExpired' && e.unitId === 'knight' && e.status === 'guarding')).toBe(true);
    expect(effectiveStats(A, state, 'knight').armor).toBe(5);
  });
});

describe('going down, getting up', () => {
  it('heroes at 0 hp are downed, skip their turns and can be raised', () => {
    const state = setup('duel', 'g1', { knight: [5, 5], g1: [6, 5], cleric: [3, 5] });
    state.units.knight.hp = 1;
    state.combat!.order = ['g1', 'knight', 'cleric'];
    state.combat!.turnIndex = 0;
    const events = rig(state, use('g1', 'gob_stab', 'knight'), hits);
    expect(first(events).downed).toBe(true);
    expect(events.some((e) => e.type === 'unitDowned' && e.unitId === 'knight' && e.killerId === 'g1')).toBe(true);
    expect(state.units.knight).toMatchObject({ downed: true, hp: 0, statuses: [] });
    expect(state.stats.timesDowned).toBe(1);
    const next = act(state, { type: 'endTurn', unitId: 'g1' });
    expect(next.some((e) => e.type === 'turnStarted' && e.unitId === 'knight')).toBe(false);   // downed heroes are skipped
    expect(currentUnit(state)?.id).toBe('cleric');
    expect(rejected(state, use('cleric', 'protective_blessing', 'knight'))).toMatch(/down/);
    const heal = abilityEvent(act(state, use('cleric', 'healing_light', 'knight')));
    expect(heal.results[0]).toMatchObject({ unitId: 'knight', revived: true });
    expect(heal.results[0].healed).toBe(sum(heal.roll?.extra ?? []) || state.units.knight.hp);
    expect(state.units.knight.downed).toBe(false);
    expect(state.units.knight.hp).toBeGreaterThanOrEqual(5);    // 1d8 + Spirit 4
    expect(state.stats.healingDone.cleric).toBe(state.units.knight.hp);
  });

  it('Radiant Strike mends the most wounded ally for 2', () => {
    const state = setup('duel', 'cleric', { cleric: [3, 5], g1: [6, 5] });
    toughen(state, 'g1');
    state.units.mage.hp = 5;
    state.units.knight.hp = 20;
    const events = act(state, use('cleric', 'radiant_strike', 'g1'));
    expect(state.units.mage.hp).toBe(7);
    expect(state.units.knight.hp).toBe(20);
    expect(events.some((e) => e.type === 'hpChanged' && e.unitId === 'mage' && e.delta === 2)).toBe(true);
  });

  it('Restorative Field heals and cleanses allies within 2 tiles', () => {
    const state = setup('duel', 'cleric', { cleric: [3, 5], knight: [5, 5], mage: [3, 7], ranger: [8, 1], g1: [10, 1] });
    for (const h of ['knight', 'mage', 'ranger', 'cleric']) state.units[h].hp = 5;
    act(state, { type: 'gm', effects: [{ type: 'status', who: 'party', status: 'slowed', duration: 3 }, { type: 'status', who: 'party', status: 'burning', duration: 3 }] });
    const ev = abilityEvent(act(state, use('cleric', 'restorative_field')));
    expect(ev.results.map((r) => r.unitId).sort()).toEqual(['cleric', 'knight', 'mage']);
    for (const r of ev.results) {
      expect(r.healed).toBeGreaterThanOrEqual(5);
      expect(r.statusesRemoved.sort()).toEqual(['burning', 'slowed']);
    }
    expect(state.units.ranger.hp).toBe(5);
    expect(status(state, 'ranger', 'slowed')).toBeTruthy();
    expect(state.units.knight.statuses).toHaveLength(0);
  });

  it('winning revives the fallen at a quarter health and runs the victory script', () => {
    const state = setup('duel', 'knight', { knight: [5, 5], g1: [6, 5] });
    state.units.g1.hp = 1;
    state.units.mage.hp = 0;
    state.units.mage.downed = true;
    const events = rig(state, use('knight', 'sword_strike', 'g1'), hits);
    expect(events.some((e) => e.type === 'unitDowned' && e.unitId === 'g1')).toBe(true);
    expect(events.some((e) => e.type === 'unitRemoved' && e.unitId === 'g1')).toBe(true);
    expect(events.some((e) => e.type === 'combatEnded' && e.outcome === 'won')).toBe(true);
    expect(events.findIndex((e) => e.type === 'ability')).toBeLessThan(events.findIndex((e) => e.type === 'combatEnded'));
    expect(state.combat).toBeUndefined();
    expect(state.mode).toBe('explore');
    expect(state.units.g1).toBeUndefined();
    expect(state.units.mage).toMatchObject({ downed: false, hp: 5 });      // ceil(18 × 25%)
    expect(state.flags).toMatchObject({ won: 'duel', duelWon: true });
    expect(state.stats.kills.knight).toBe(1);
    expect(state.units.knight.cooldowns).toEqual({});
  });

  it('the adventure ends in defeat when every hero is down', () => {
    const state = setup('duel', 'g1', { knight: [5, 5], g1: [6, 5] });
    for (const h of ['mage', 'ranger', 'cleric']) { state.units[h].hp = 0; state.units[h].downed = true; }
    state.units.knight.hp = 1;
    const events = rig(state, use('g1', 'gob_stab', 'knight'), hits);
    expect(events.some((e) => e.type === 'combatEnded' && e.outcome === 'lost')).toBe(true);
    expect(state.mode).toBe('ended');
    expect(state.outcome).toBe('defeat');
    expect(rejected(state, { type: 'endTurn', unitId: 'g1' })).toMatch(/ended/);
    expect(validateAction(A, state, chooseAIAction(A, state))).toMatch(/ended/);
  });
});

describe('skeleton reassembly', () => {
  it('collapses once, stands back up with 6 hp and 1 AP, then stays down', () => {
    const state = setup('bones', 'knight', { knight: [5, 5], s1: [6, 5] });
    state.combat!.order = ['knight', 's1'];
    state.combat!.turnIndex = 0;
    state.units.s1.hp = 1;
    let events = rig(state, use('knight', 'sword_strike', 's1'), hits);
    expect(first(events)).toMatchObject({ downed: true });
    expect(first(events).notes).toContain('reassemble');
    expect(state.units.s1).toMatchObject({ downed: true, hp: 0 });
    expect(state.combat).toBeDefined();                        // the fight is not over
    expect(validateAction(A, state, use('knight', 'sword_strike', 's1'))).toMatch(/down/);
    events = act(state, { type: 'endTurn', unitId: 'knight' });
    expect(events.some((e) => e.type === 'unitReassembled' && e.unitId === 's1' && e.hp === 6)).toBe(true);
    expect(state.units.s1).toMatchObject({ downed: false, hp: 6, ap: 1 });
    expect(state.units.s1.flags.reassembled).toBe(true);
    act(state, { type: 'endTurn', unitId: 's1' });
    state.units.s1.hp = 1;
    events = rig(state, use('knight', 'sword_strike', 's1'), hits);
    expect(state.units.s1).toBeUndefined();
    expect(events.some((e) => e.type === 'combatEnded' && e.outcome === 'won')).toBe(true);
  });

  it.each([
    ['radiant', 'cleric', 'radiant_strike'],
    ['crush', 'knight', 'shield_bash'],
    ['fire', 'mage', 'fireburst'],
  ])('is destroyed outright by %s damage', (_type, hero, ability) => {
    const state = setup('bones', hero, { [hero]: [5, 5], s1: [6, 5] });
    state.units.s1.hp = 1;
    const action = ability === 'fireburst' ? use(hero, ability, undefined, { x: 6, y: 5 }) : use(hero, ability, 's1');
    const events = rig(state, action, (e) => abilityEvent(e).results[0].hit);
    expect(state.units.s1).toBeUndefined();
    expect(events.some((e) => e.type === 'unitReassembled')).toBe(false);
    expect(events.some((e) => e.type === 'combatEnded' && e.outcome === 'won')).toBe(true);
  });
});

describe('the AI', () => {
  it('only ever proposes legal actions and finishes its fights', () => {
    for (const enc of ['goblins', 'ambushed', 'bones', 'thorns', 'boss']) {
      for (let seed = 1; seed <= 6; seed++) {
        const state = arena(seed);
        fight(state, enc);
        let n = 0;
        while (state.mode === 'combat') {
          const action = chooseAIAction(A, state);
          if (!action) throw new Error(`${enc}/${seed}: AI had no action`);
          const err = validateAction(A, state, action);
          if (err) throw new Error(`${enc}/${seed}: illegal AI action ${JSON.stringify(action)} — ${err}`);
          act(state, action);
          if (++n > 3000) throw new Error(`${enc}/${seed}: fight did not finish`);
        }
        expect(['explore', 'ended']).toContain(state.mode);
      }
    }
  });

  it('never takes more than 8 actions in one turn', () => {
    const state = arena(2);
    fight(state, 'goblins');
    let turn = '', count = 0;
    for (let n = 0; n < 400 && state.mode === 'combat'; n++) {
      const id = `${state.combat!.round}:${currentUnit(state)!.id}`;
      if (id !== turn) { turn = id; count = 0; }
      const action = chooseAIAction(A, state)!;
      if (action.type !== 'endTurn') count++;
      expect(count).toBeLessThanOrEqual(8);
      act(state, action);
    }
  });

  it('ends the turn for units that are not up, and honours the focus order', () => {
    const state = setup('goblins', 'ranger', { ranger: [3, 5], g1: [6, 5], g2: [7, 5], g3: [6, 7] });
    expect(chooseAIAction(A, state, 'knight')).toEqual({ type: 'endTurn', unitId: 'knight' });
    const ev = act(state, { type: 'setOrder', unitId: 'ranger', order: 'focus', focusTargetId: 'g3' });
    expect(ev).toEqual([{ type: 'orderChanged', unitId: 'ranger', order: 'focus' }]);
    for (let n = 0; n < 8; n++) {
      const action = chooseAIAction(A, state, 'ranger')!;
      if (action.type === 'endTurn') break;
      if (action.type === 'ability' && action.targetId) expect(action.targetId).toBe('g3');
      act(state, action);
    }
    expect(rejected(state, { type: 'setOrder', unitId: 'g1', order: 'follow' })).toMatch(/heroes/);
    expect(rejected(state, { type: 'setOrder', unitId: 'mage', order: 'focus', focusTargetId: 'knight' })).toMatch(/enemy/);
  });
});
