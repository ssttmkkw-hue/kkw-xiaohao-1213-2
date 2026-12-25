import { describe, expect, it } from 'vitest';
import {
  canInteract, createGame, evalCondition, getBoard, interactTile, objectInteractions, objectState, validateAction,
  type Action, type Effect, type GameEvent, type GameState, type Id,
} from '../src/engine';
import { act, arena, ARENA_CONTENT as A, fight, giveTurn, put, rejected, rig, setup } from './arena';

const types = (events: GameEvent[]): string[] => events.map((e) => e.type);
const qty = (state: GameState, item: Id): number => state.inventory.find((i) => i.item === item)?.qty ?? 0;
const gm = (state: GameState, ...effects: Effect[]): GameEvent[] => act(state, { type: 'gm', effects });
const cheb = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
/** walk the hero next to an object (while exploring) */
function goTo(state: GameState, hero: Id, objectId: Id): void {
  const t = interactTile(A, state, hero, objectId)!;
  const p = state.units[hero].pos;
  if (t.x !== p.x || t.y !== p.y) act(state, { type: 'explore', unitId: hero, to: t });
}
function looted(): GameState {
  const state = arena();
  goTo(state, 'knight', 'a_chest');
  act(state, { type: 'interact', unitId: 'knight', objectId: 'a_chest', interactionId: 'open' });
  return state;
}

describe('a new game', () => {
  it('places the party and reports it', () => {
    const { state, events } = createGame(A, { seed: 7 });
    expect(types(events).slice(0, 2)).toEqual(['chapter', 'boardEntered']);
    expect(events.filter((e) => e.type === 'unitSpawned')).toHaveLength(4);
    expect(state.party).toEqual(['knight', 'mage', 'ranger', 'cleric']);
    expect(state.mode).toBe('explore');
    expect(state.units.knight.pos).toEqual({ x: 2, y: 5 });
    expect(state.units.knight.hp).toBe(30);
    expect(getBoard(A, state).id).toBe('arena');
    expect(JSON.parse(JSON.stringify(state))).toEqual(state);          // plain JSON
    expect(state.units.mage.controller).toBe('player');
  });

  it('supports companion mode', () => {
    const { state } = createGame(A, { controlMode: 'companions', playerHeroId: 'ranger' });
    expect(state.playerHeroId).toBe('ranger');
    expect(state.units.ranger.controller).toBe('player');
    expect(state.units.knight.controller).toBe('ai');
    expect(rejected(state, { type: 'explore', unitId: 'knight', to: { x: 5, y: 5 } })).toMatch(/lead/);
    act(state, { type: 'setControl', mode: 'full' });
    expect(state.units.knight.controller).toBe('player');
    act(state, { type: 'setControl', mode: 'companions', heroId: 'mage' });
    expect(state.playerHeroId).toBe('mage');
    expect(state.units.ranger.controller).toBe('ai');
    expect(rejected(state, { type: 'setControl', mode: 'companions', heroId: 'g1' })).toMatch(/party/);
  });
});

describe('exploration', () => {
  it('moves the leader and brings the party along', () => {
    const state = arena();
    const events = act(state, { type: 'explore', unitId: 'knight', to: { x: 7, y: 4 } });
    const moved = events.find((e) => e.type === 'partyMoved');
    if (!moved || moved.type !== 'partyMoved') throw new Error('no partyMoved');
    expect(moved.moves.map((m) => m.unitId).sort()).toEqual(['cleric', 'knight', 'mage', 'ranger']);
    expect(state.units.knight.pos).toEqual({ x: 7, y: 4 });
    const seen = new Set<string>();
    for (const m of moved.moves) {
      const u = state.units[m.unitId];
      expect(m.path[m.path.length - 1]).toEqual(u.pos);
      expect(cheb(u.pos, state.units.knight.pos)).toBeLessThanOrEqual(2);
      seen.add(`${u.pos.x},${u.pos.y}`);
    }
    expect(seen.size).toBe(4);
    expect(rejected(state, { type: 'explore', unitId: 'knight', to: { x: 0, y: 0 } })).toMatch(/cannot be entered/);
    expect(rejected(state, { type: 'explore', unitId: 'knight', to: { x: 9, y: 1 } })).toMatch(/revealed/);
    expect(rejected(state, { type: 'move', unitId: 'knight', to: { x: 3, y: 5 } })).toMatch(/combat/);
  });

  it('fires enter-tile triggers and stops the walk there', () => {
    const state = arena();
    act(state, { type: 'explore', unitId: 'knight', to: { x: 4, y: 7 } });
    expect(state.flags.snared).toBe(true);
    expect(state.firedTriggers).toContain('snare');
    act(state, { type: 'explore', unitId: 'knight', to: { x: 5, y: 6 } });
    act(state, { type: 'explore', unitId: 'knight', to: { x: 5, y: 9 } });        // the tripwire is on the way
    expect(state.units.knight.pos).toEqual({ x: 5, y: 8 });
    expect(qty(state, 'honey_cakes')).toBe(1);
    act(state, { type: 'explore', unitId: 'knight', to: { x: 5, y: 9 } });
    act(state, { type: 'explore', unitId: 'knight', to: { x: 5, y: 7 } });        // repeatable trigger
    expect(qty(state, 'honey_cakes')).toBe(2);
    expect(state.firedTriggers).not.toContain('tripwire');
  });

  it('keeps abilities for battle', () => {
    const state = arena();
    expect(rejected(state, { type: 'ability', unitId: 'cleric', abilityId: 'healing_light', targetId: 'knight' })).toMatch(/combat/);
    expect(rejected(state, { type: 'endTurn', unitId: 'knight' })).toBeTruthy();
  });
});

describe('interactions, checks, dialogue and choices', () => {
  it('lists what can be done and from where', () => {
    const state = arena();
    expect(objectInteractions(A, state, 'a_chest').map((i) => i.id)).toEqual(['open']);
    expect(objectInteractions(A, state, 'nope')).toEqual([]);
    expect(canInteract(A, state, 'knight', 'a_chest')).toBe(false);
    expect(rejected(state, { type: 'interact', unitId: 'knight', objectId: 'a_chest', interactionId: 'open' })).toMatch(/too far/);
    const tile = interactTile(A, state, 'knight', 'a_chest')!;
    expect(cheb(tile, { x: 4, y: 1 })).toBe(1);
    act(state, { type: 'explore', unitId: 'knight', to: tile });
    expect(canInteract(A, state, 'knight', 'a_chest')).toBe(true);
    expect(interactTile(A, state, 'knight', 'a_chest')).toEqual(state.units.knight.pos);
    expect(rejected(state, { type: 'interact', unitId: 'knight', objectId: 'a_chest', interactionId: 'smash' })).toMatch(/Unknown interaction/);
    act(state, { type: 'interact', unitId: 'knight', objectId: 'a_chest', interactionId: 'open' });
    expect(objectState(state, 'a_chest')).toBe('open');
    expect(rejected(state, { type: 'interact', unitId: 'knight', objectId: 'a_chest', interactionId: 'open' })).toMatch(/not possible/);
    expect(evalCondition(A, state, { all: [{ object: 'a_chest', state: 'open' }, { hasItem: 'moonwater' }, { notFlag: 'x' }, { inCombat: false }] })).toBe(true);
    expect(evalCondition(A, state, { any: [{ objectNot: 'a_chest', state: 'open' }, { flag: 'x' }] })).toBe(false);
  });

  it('rolls d20 + stat against the DC', () => {
    const state = arena();
    goTo(state, 'knight', 'a_lever');
    const pull: Action = { type: 'interact', unitId: 'knight', objectId: 'a_lever', interactionId: 'pull' };
    const fail = rig(state, pull, (e) => e.some((x) => x.type === 'check' && !x.roll.success && !x.roll.fumble));
    const roll = fail.find((e) => e.type === 'check');
    if (!roll || roll.type !== 'check') throw new Error('no check');
    expect(roll.roll).toMatchObject({ kind: 'check', modifier: 3, target: 10, rollerId: 'knight', success: false });
    expect(roll.roll.total).toBe(roll.roll.natural + 3);
    expect(roll.roll.total).toBeLessThan(10);
    expect(state.units.knight.hp).toBe(27);
    expect(state.flags.pulled).toBeUndefined();
    expect(state.stats.checksFailed).toBe(1);
    rig(state, pull, (e) => e.some((x) => x.type === 'check' && x.roll.success));
    expect(state.flags.pulled).toBe(true);
    expect(state.stats.checksPassed).toBe(1);
    // a natural 20 always passes, a natural 1 always fails
    state.units.knight.stats.might = -30;
    rig(state, pull, (e) => e.some((x) => x.type === 'check' && x.roll.natural === 20 && x.roll.success && x.roll.crit));
    state.units.knight.stats.might = 30;
    rig(state, pull, (e) => e.some((x) => x.type === 'check' && x.roll.natural === 1 && !x.roll.success && x.roll.fumble));
  });

  it('scripted harm never kills outside battle', () => {
    const state = arena();
    state.units.knight.hp = 2;
    gm(state, { type: 'damage', who: 'party', amount: 50, damageType: 'fire' });
    for (const h of state.party) expect(state.units[h]).toMatchObject({ hp: 1, downed: false });
    gm(state, { type: 'heal', who: 'party', amount: 'full' });
    expect(state.units.knight.hp).toBe(30);
    fight(state, 'duel');
    const events = gm(state, { type: 'damage', who: 'party', amount: 50, damageType: 'fire' });
    expect(events.some((e) => e.type === 'combatEnded' && e.outcome === 'lost')).toBe(true);
    expect(state.outcome).toBe('defeat');
  });

  it('walks through a conversation, parks the rest of the script and resumes after the choice', () => {
    const state = arena();
    goTo(state, 'knight', 'a_npc');
    let ev = act(state, { type: 'interact', unitId: 'knight', objectId: 'a_npc', interactionId: 'talk' });
    expect(types(ev)).toEqual(['interaction', 'dialogueStarted', 'dialogueLine']);
    expect(state.mode).toBe('dialogue');
    expect(state.dialogue).toEqual({ id: 'hello', line: 0 });
    expect(state.flags.talked).toBeUndefined();
    expect(state.pendingEffects).toHaveLength(1);
    expect(rejected(state, { type: 'explore', unitId: 'knight', to: { x: 5, y: 5 } })).toMatch(/exploring/);
    expect(rejected(state, { type: 'choose', index: 0 })).toMatch(/nothing to choose/);
    ev = act(state, { type: 'dialogueAdvance' });
    expect(ev).toEqual([{ type: 'dialogueLine', id: 'hello', line: 1 }]);
    ev = act(state, { type: 'dialogueAdvance' });
    expect(types(ev)).toEqual(['dialogueEnded', 'choiceOffered']);
    expect(state.mode).toBe('choice');
    expect(state.choice?.options).toHaveLength(3);
    expect(rejected(state, { type: 'dialogueAdvance' })).toMatch(/no conversation/);
    expect(rejected(state, { type: 'choose', index: 1 })).toMatch(/not available/);
    expect(rejected(state, { type: 'choose', index: 7 })).toMatch(/not one of the options/);
    expect(rejected(state, { type: 'choose', index: 0, unitId: 'nobody' })).toMatch(/hero/);
    ev = act(state, { type: 'choose', index: 0 });
    expect(ev[0]).toEqual({ type: 'choiceMade', index: 0, label: 'Plain' });
    expect(state.flags).toMatchObject({ choice: 'plain', talked: true });
    expect(state.mode).toBe('explore');
    expect(state.choice).toBeUndefined();
    expect(state.pendingEffects).toEqual([]);
    expect(state.pendingActorId).toBeUndefined();
  });

  it('lets the chosen hero make the check behind an option', () => {
    for (const want of ['passed', 'failed']) {
      const state = arena();
      gm(state, { type: 'giveItem', item: 'honey_cakes' });
      goTo(state, 'knight', 'a_npc');
      act(state, { type: 'interact', unitId: 'knight', objectId: 'a_npc', interactionId: 'talk' });
      act(state, { type: 'dialogueAdvance' });
      act(state, { type: 'dialogueAdvance' });
      expect(validateAction(A, state, { type: 'choose', index: 1 })).toBeNull();     // cakes in the pack now
      const ev = rig(state, { type: 'choose', index: 2, unitId: 'cleric' }, (_e, s) => s.flags.choice === want);
      const check = ev.find((e) => e.type === 'check');
      expect(check && check.type === 'check' && check.roll).toMatchObject({ rollerId: 'cleric', modifier: 4, target: 12, success: want === 'passed' });
      expect(state.flags.talked).toBe(true);
    }
  });
});

describe('items and equipment', () => {
  it('equipment applies at once to the right heroes', () => {
    const state = looted();
    expect(qty(state, 'healing_potion')).toBe(2);
    expect(state.units.knight.stats).toMatchObject({ might: 4, finesse: 2, armor: 6 });     // whetstone + bracer
    expect(state.units.ranger.stats).toMatchObject({ might: 2, finesse: 5, armor: 3 });
    expect(state.units.mage.stats).toMatchObject({ might: 0, finesse: 1, armor: 2 });       // bracer only
    expect(rejected(state, { type: 'useItem', unitId: 'knight', itemId: 'whetstone' })).toMatch(/cannot be used/);
    gm(state, { type: 'takeItem', item: 'whetstone' });
    expect(state.units.knight.stats).toMatchObject({ might: 3, finesse: 1, armor: 6 });
  });

  it('potions heal freely while exploring and are used up', () => {
    const state = looted();
    state.units.mage.hp = 3;
    const ev = act(state, { type: 'useItem', unitId: 'knight', itemId: 'healing_potion', targetId: 'mage' });
    const used = ev.find((e) => e.type === 'itemUsed');
    if (!used || used.type !== 'itemUsed') throw new Error('no itemUsed');
    expect(used.results[0].healed).toBeGreaterThanOrEqual(5);                // 2d4 + 3
    expect(used.results[0].healed).toBeLessThanOrEqual(11);
    expect(state.units.mage.hp).toBe(3 + used.results[0].healed);
    expect(qty(state, 'healing_potion')).toBe(1);
    act(state, { type: 'useItem', unitId: 'knight', itemId: 'healing_potion' });     // defaults to the user
    expect(qty(state, 'healing_potion')).toBe(0);
    expect(state.inventory.some((i) => i.item === 'healing_potion')).toBe(false);
    expect(rejected(state, { type: 'useItem', unitId: 'knight', itemId: 'healing_potion' })).toMatch(/no /);
    expect(rejected(state, { type: 'useItem', unitId: 'knight', itemId: 'fire_scroll', tile: { x: 5, y: 5 } })).toMatch(/battle/);
    expect(rejected(state, { type: 'useItem', unitId: 'knight', itemId: 'bogus' })).toMatch(/Unknown item/);
  });

  it('cost 1 AP in battle, need reach, and can raise the fallen', () => {
    const state = looted();
    fight(state, 'duel');
    put(state, 'knight', 3, 3); put(state, 'mage', 4, 3); put(state, 'cleric', 9, 7); put(state, 'g1', 6, 6);
    state.units.mage.hp = 0;
    state.units.mage.downed = true;
    expect(rejected(state, { type: 'useItem', unitId: 'mage', itemId: 'healing_potion' })).toBeTruthy();
    giveTurn(state, 'knight');
    expect(rejected(state, { type: 'useItem', unitId: 'knight', itemId: 'healing_potion', targetId: 'cleric' })).toMatch(/reach/);
    expect(rejected(state, { type: 'useItem', unitId: 'knight', itemId: 'kite_charm', targetId: 'mage' })).toMatch(/fallen/);
    const ev = act(state, { type: 'useItem', unitId: 'knight', itemId: 'healing_potion', targetId: 'mage' });
    expect(ev.some((e) => e.type === 'unitRevived' && e.unitId === 'mage')).toBe(true);
    expect(state.units.mage.downed).toBe(false);
    expect(state.units.mage.hp).toBeGreaterThanOrEqual(5);
    expect(state.units.knight.ap).toBe(1);
    act(state, { type: 'useItem', unitId: 'knight', itemId: 'kite_charm', targetId: 'mage' });
    expect(state.units.mage.statuses).toMatchObject([{ id: 'shielded', potency: 6, duration: 3 }]);
    expect(state.units.knight.ap).toBe(0);
    expect(rejected(state, { type: 'useItem', unitId: 'knight', itemId: 'moonwater' })).toMatch(/action points/);
  });

  it('the fire scroll scorches an area', () => {
    const state = looted();
    fight(state, 'goblins');
    put(state, 'knight', 3, 5); put(state, 'g1', 6, 5); put(state, 'g2', 7, 5); put(state, 'g3', 6, 7);
    for (const g of ['g1', 'g2', 'g3']) { state.units[g].stats.maxHp = 60; state.units[g].hp = 60; }
    giveTurn(state, 'knight');
    expect(rejected(state, { type: 'useItem', unitId: 'knight', itemId: 'fire_scroll', tile: { x: 10, y: 5 } })).toMatch(/range/);
    const ev = act(state, { type: 'useItem', unitId: 'knight', itemId: 'fire_scroll', tile: { x: 6, y: 5 } });
    const used = ev.find((e) => e.type === 'itemUsed');
    if (!used || used.type !== 'itemUsed') throw new Error('no itemUsed');
    expect(used.results.map((r) => r.unitId).sort()).toEqual(['g1', 'g2']);
    for (const r of used.results) {
      expect(r.damage).toBeGreaterThanOrEqual(4);
      expect(r.damage).toBeLessThanOrEqual(14);
      expect(r.statusesApplied).toMatchObject([{ id: 'burning' }]);
    }
    expect(state.units.g3.hp).toBe(60);
    expect(qty(state, 'fire_scroll')).toBe(0);
  });
});

describe('illegal actions', () => {
  it('are rejected with a reason and leave the state untouched', () => {
    const state = setup('goblins', 'knight', { knight: [5, 5], mage: [4, 6], g1: [6, 5], g2: [9, 5], g3: [6, 7] });
    const bad: [Action, RegExp][] = [
      [{ type: 'move', unitId: 'mage', to: { x: 4, y: 5 } }, /turn/],
      [{ type: 'move', unitId: 'ghost', to: { x: 4, y: 5 } }, /Unknown unit/],
      [{ type: 'move', unitId: 'knight', to: { x: 5, y: 5 } }, /Already there/],
      [{ type: 'move', unitId: 'knight', to: { x: 6, y: 5 } }, /occupied/],
      [{ type: 'move', unitId: 'knight', to: { x: 5, y: 0 } }, /cannot be entered/],
      [{ type: 'move', unitId: 'knight', to: { x: 50, y: 5 } }, /off the board/],
      [{ type: 'move', unitId: 'knight', to: { x: 1.5, y: 5 } as never }, /tile/],
      [{ type: 'move', unitId: 'knight', to: { x: 10, y: 1 } }, /revealed/],
      [{ type: 'move', unitId: 'knight', to: { x: 10, y: 4 } }, /Not enough movement/],
      [{ type: 'explore', unitId: 'knight', to: { x: 4, y: 5 } }, /exploring/],
      [{ type: 'ability', unitId: 'knight', abilityId: 'nope', targetId: 'g1' }, /Unknown ability/],
      [{ type: 'ability', unitId: 'knight', abilityId: 'arcane_bolt', targetId: 'g1' }, /does not know/],
      [{ type: 'ability', unitId: 'knight', abilityId: 'sword_strike' }, /Choose a target/],
      [{ type: 'ability', unitId: 'knight', abilityId: 'sword_strike', targetId: 'g2' }, /out of range/],
      [{ type: 'ability', unitId: 'knight', abilityId: 'sword_strike', targetId: 'mage' }, /enemy/],
      [{ type: 'ability', unitId: 'mage', abilityId: 'arcane_bolt', targetId: 'g1' }, /turn/],
      [{ type: 'endTurn', unitId: 'g1' }, /turn/],
      [{ type: 'interact', unitId: 'knight', objectId: 'a_chest', interactionId: 'open' }, /too far/],
      [{ type: 'interact', unitId: 'g1', objectId: 'a_chest', interactionId: 'open' }, /heroes/],
      [{ type: 'useItem', unitId: 'knight', itemId: 'healing_potion' }, /no /],
      [{ type: 'dialogueAdvance' }, /conversation/],
      [{ type: 'choose', index: 0 }, /nothing to choose/],
      [{ type: 'setOrder', unitId: 'mage', order: 'dance' as never }, /Unknown order/],
      [{ type: 'setControl', mode: 'solo' as never }, /control mode/],
      [{ type: 'teleport' } as never, /Unknown action type/],
      [null as never, /Malformed/],
    ];
    for (const [action, why] of bad) expect(rejected(state, action), JSON.stringify(action)).toMatch(why);
    state.units.knight.ap = 0;
    expect(rejected(state, { type: 'ability', unitId: 'knight', abilityId: 'sword_strike', targetId: 'g1' })).toMatch(/action points/);
    state.units.knight.ap = 2;
    state.units.knight.downed = true;
    expect(rejected(state, { type: 'ability', unitId: 'knight', abilityId: 'sword_strike', targetId: 'g1' })).toMatch(/down/);
  });
});

describe('game-master actions', () => {
  it('run validated effects', () => {
    const state = arena();
    const ev = gm(state,
      { type: 'narrate', text: 'A cold wind.' },
      { type: 'giveItem', item: 'moonwater', qty: 2 },
      { type: 'objective', id: 'o1', text: 'Test the engine' },
      { type: 'setFlag', flag: 'omen', value: 3 },
      { type: 'if', when: { flag: 'omen', equals: 3 }, then: [{ type: 'reveal', region: 'vault' }], else: [{ type: 'setFlag', flag: 'never', value: true }] },
      { type: 'decision', id: 'd1', text: 'Decided.' },
      { type: 'secret', id: 's1', text: 'Found.' },
      { type: 'atmosphere', preset: 'storm' },
      { type: 'bark', speaker: 'mage', text: 'Hm.' },
      { type: 'status', who: 'party', status: 'blessed', duration: 2 },
    );
    expect(types(ev)).toEqual(expect.arrayContaining(['narrate', 'itemGained', 'objective', 'regionRevealed', 'decision', 'secret', 'atmosphere', 'bark', 'statusApplied']));
    expect(qty(state, 'moonwater')).toBe(2);
    expect(state.objectives).toEqual([{ id: 'o1', text: 'Test the engine', done: false }]);
    gm(state, { type: 'objective', id: 'o1', done: true });
    expect(state.objectives[0].done).toBe(true);
    expect(state.flags.never).toBeUndefined();
    expect(state.decisions).toEqual([{ id: 'd1', text: 'Decided.' }]);
    expect(state.secrets).toEqual([{ id: 's1', text: 'Found.' }]);
    expect(state.log.some((l) => l.text === 'A cold wind.')).toBe(true);
    expect(state.log.every((l, i) => i === 0 || l.seq > state.log[i - 1].seq)).toBe(true);
  });

  it('can add reinforcements mid-fight and end the adventure', () => {
    const state = setup('duel', 'knight');
    const ev = gm(state, { type: 'spawn', defId: 'skeleton', pos: { x: 7, y: 2 }, id: 'extra' });
    expect(ev).toEqual(expect.arrayContaining([{ type: 'unitSpawned', unitId: 'extra', reason: 'encounter' }]));
    expect(state.units.extra.pos).toEqual({ x: 7, y: 2 });
    expect(state.combat!.order).toContain('extra');
    const done = gm(state, { type: 'complete', outcome: 'test' });
    expect(done).toEqual(expect.arrayContaining([{ type: 'adventureComplete', outcome: 'test' }]));
    expect(state.mode).toBe('ended');
    expect(rejected(state, { type: 'gm', effects: [{ type: 'narrate', text: 'too late' }] })).toMatch(/ended/);
  });

  it('refuse anything that does not check out', () => {
    const state = arena();
    const bad: [Effect, RegExp][] = [
      [{ type: 'giveItem', item: 'excalibur' }, /unknown item/],
      [{ type: 'giveItem', item: 'moonwater', qty: -1 }, /qty/],
      [{ type: 'setObject', object: 'nowhere', state: 'open' }, /unknown object/],
      [{ type: 'reveal', region: 'atlantis' }, /region/],
      [{ type: 'dialogue', id: 'missing' }, /dialogue/],
      [{ type: 'startEncounter', id: 'dragon' }, /unknown encounter/],
      [{ type: 'travel', board: 'moon', spawn: 'start' }, /unknown board/],
      [{ type: 'travel', board: 'arena', spawn: 'roof' }, /no spawn/],
      [{ type: 'status', who: 'party', status: 'sleepy' as never, duration: 1 }, /unknown status/],
      [{ type: 'status', who: 'party', status: 'blessed', duration: 0 }, /duration/],
      [{ type: 'damage', who: 'party', amount: 3, damageType: 'psychic' as never }, /damage type/],
      [{ type: 'damage', who: 'party', amount: -3, damageType: 'fire' }, /non-negative/],
      [{ type: 'heal', who: { def: 'unicorn' }, amount: 3 }, /selector|unknown/i],
      [{ type: 'spawn', defId: 'dragon', pos: { x: 5, y: 5 } }, /unknown unit/],
      [{ type: 'spawn', defId: 'knight', pos: { x: 5, y: 5 } }, /enemy units/],
      [{ type: 'spawn', defId: 'goblin', pos: { x: 55, y: 5 } }, /off the board/],
      [{ type: 'spawn', defId: 'goblin', pos: { x: 0, y: 0 } }, /walkable/],
      [{ type: 'spawn', defId: 'goblin', pos: { x: 2, y: 5 } }, /occupied/],
      [{ type: 'spawn', defId: 'goblin', pos: { x: 10, y: 1 } }, /walkable/],          // hidden region
      [{ type: 'check', stat: 'luck' as never, dc: 10, label: 'x', who: 'best', success: [], fail: [] }, /check stat/],
      [{ type: 'choice', prompt: 'p', options: [] }, /at least one option/],
      [{ type: 'if', when: { hasItem: 'excalibur' }, then: [] }, /item/],
      [{ type: 'if', when: { inCombat: true }, then: [{ type: 'giveItem', item: 'excalibur' }] }, /unknown item/],
      [{ type: 'check', stat: 'might', dc: 10, label: 'x', who: 'best', success: [], fail: [{ type: 'setObject', object: 'nowhere', state: 'x' }] }, /unknown object/],
      [{ type: 'choice', prompt: 'p', options: [{ label: 'a', effects: [{ type: 'reveal', region: 'atlantis' }] }] }, /region/],
      [{ type: 'explode' } as never, /unknown effect type/],
    ];
    for (const [effect, why] of bad) expect(rejected(state, { type: 'gm', effects: [effect] }), JSON.stringify(effect)).toMatch(why);
    expect(rejected(state, { type: 'gm', effects: 'boom' as never })).toMatch(/list/);
    // one bad effect spoils the whole batch: nothing is applied
    expect(rejected(state, { type: 'gm', effects: [{ type: 'setFlag', flag: 'a', value: 1 }, { type: 'giveItem', item: 'excalibur' }] })).toMatch(/unknown item/);
    expect(state.flags.a).toBeUndefined();
    fight(state, 'duel');
    expect(rejected(state, { type: 'gm', effects: [{ type: 'startEncounter', id: 'bones' }] })).toMatch(/already/);
  });
});
