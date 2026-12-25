import { describe, expect, it } from 'vitest';
import {
  findPath, hasLineOfSight, isTileRevealed, LEVEL_HEIGHT, pathCost, reachableTiles, terrainAt, tileElevation, unitAt,
  type GameState, type ReachableTile,
} from '../src/engine';
import { act, arena, ARENA_CONTENT as A, giveTurn, put, rejected, setup } from './arena';

const at = (tiles: ReachableTile[], x: number, y: number): ReachableTile | undefined => tiles.find((t) => t.x === x && t.y === y);
const reach = (state: GameState, id: string) => reachableTiles(A, state, id);

describe('board queries', () => {
  it('reports terrain, elevation and occupants', () => {
    const state = arena();
    expect(LEVEL_HEIGHT).toBe(0.3);
    expect(terrainAt(A, state, 3, 2).kind).toBe('rough');
    expect(terrainAt(A, state, 0, 0).walkable).toBe(false);
    expect(terrainAt(A, state, -4, 99).kind).toBe('void');
    expect(tileElevation(A, state, 9, 6)).toBe(2);
    expect(tileElevation(A, state, 8, 6)).toBe(1);
    expect(unitAt(state, 2, 5)?.id).toBe('knight');
    expect(unitAt(state, 5, 5)).toBeUndefined();
  });

  it('hides tiles of unrevealed regions', () => {
    const state = arena();
    expect(isTileRevealed(A, state, 9, 1)).toBe(false);
    expect(isTileRevealed(A, state, 8, 1)).toBe(true);
    expect(findPath(A, state, 'knight', { x: 9, y: 1 })).toBeNull();
    act(state, { type: 'gm', effects: [{ type: 'reveal', region: 'vault' }] });
    expect(isTileRevealed(A, state, 9, 1)).toBe(true);
    expect(findPath(A, state, 'knight', { x: 9, y: 1 })).not.toBeNull();
  });
});

describe('pathfinding', () => {
  it('charges 2 for difficult terrain', () => {
    const state = setup('duel', 'knight', { knight: [2, 3] });
    const r = reach(state, 'knight');
    expect(at(r, 3, 3)?.cost).toBe(1);
    expect(at(r, 3, 2)?.cost).toBe(2);          // rough
    expect(at(r, 4, 4)?.cost).toBe(3);          // one step + shallows
    expect(at(r, 4, 3)?.cost).toBe(2);
    expect(at(r, 6, 3)?.cost).toBe(4);
    expect(at(r, 7, 3)).toBeUndefined();        // 5 away, the knight moves 4
    expect(r.every((t) => t.cost <= 4 && t.cost > 0)).toBe(true);
  });

  it('charges +1 to climb, nothing to descend, and refuses cliffs', () => {
    const state = setup('duel', 'knight', { knight: [7, 6] });
    const r = reach(state, 'knight');
    expect(at(r, 8, 6)?.cost).toBe(2);          // onto the stairs (level 1)
    expect(at(r, 9, 6)?.cost).toBe(4);          // and up to level 2
    put(state, 'knight', 9, 7);
    giveTurn(state, 'knight');
    const up = findPath(A, state, 'knight', { x: 9, y: 6 })!;   // straight north is a 2-level cliff
    expect(up).toEqual([{ x: 8, y: 6 }, { x: 9, y: 6 }]);
    expect(pathCost(A, state, 'knight', up)).toBe(4);
    expect(pathCost(A, state, 'knight', [{ x: 9, y: 6 }])).toBe(-1);
    put(state, 'knight', 9, 6);
    giveTurn(state, 'knight');
    const down = findPath(A, state, 'knight', { x: 9, y: 7 })!;
    expect(down).toHaveLength(2);
    expect(pathCost(A, state, 'knight', down)).toBe(2);
  });

  it('never cuts corners around blocking terrain', () => {
    const state = setup('duel', 'knight', { knight: [5, 2] });
    const path = findPath(A, state, 'knight', { x: 6, y: 1 })!;   // the pillar at (6,2) is in the way of the diagonal
    expect(path).toEqual([{ x: 5, y: 1 }, { x: 6, y: 1 }]);
    expect(findPath(A, state, 'knight', { x: 6, y: 2 })).toBeNull();
  });

  it('returns paths without the start tile and with the destination', () => {
    const state = setup('duel', 'knight', { knight: [2, 3] });
    const path = findPath(A, state, 'knight', { x: 5, y: 3 })!;
    expect(path).toHaveLength(3);
    expect(path[0]).not.toEqual({ x: 2, y: 3 });
    expect(path[path.length - 1]).toEqual({ x: 5, y: 3 });
    expect(findPath(A, state, 'knight', { x: 2, y: 3 })).toEqual([]);
    expect(findPath(A, state, 'knight', { x: 40, y: 3 })).toBeNull();
  });

  it('lets allies be walked through but not stopped on, and enemies block', () => {
    const state = setup('duel', 'knight', { knight: [5, 7], mage: [5, 8] });
    let r = reach(state, 'knight');
    expect(at(r, 5, 8)).toBeUndefined();        // ally stands there
    expect(at(r, 5, 9)?.cost).toBe(2);          // but can be passed
    expect(rejected(state, { type: 'move', unitId: 'knight', to: { x: 5, y: 8 } })).toMatch(/occupied/);
    put(state, 'mage', 2, 6);
    put(state, 'g1', 5, 8);
    r = reach(state, 'knight');
    expect(at(r, 5, 9)).toBeUndefined();        // the goblin plugs the corridor
    expect(findPath(A, state, 'knight', { x: 5, y: 9 })).toBeNull();
  });

  it('spends movement and enforces the budget', () => {
    const state = setup('duel', 'knight', { knight: [2, 3] });
    expect(rejected(state, { type: 'move', unitId: 'knight', to: { x: 7, y: 3 } })).toMatch(/Not enough movement/);
    const ev = act(state, { type: 'move', unitId: 'knight', to: { x: 5, y: 3 } });
    const moved = ev.find((e) => e.type === 'unitMoved');
    expect(moved && moved.type === 'unitMoved' && moved.path).toEqual([{ x: 3, y: 3 }, { x: 4, y: 3 }, { x: 5, y: 3 }]);
    expect(state.units.knight.pos).toEqual({ x: 5, y: 3 });
    expect(state.units.knight.movesLeft).toBe(1);
    expect(state.units.knight.ap).toBe(2);        // moving is free of AP
    expect(reach(state, 'knight').every((t) => t.cost === 1)).toBe(true);
    expect(rejected(state, { type: 'move', unitId: 'knight', to: { x: 7, y: 3 } })).toMatch(/Not enough movement/);
  });

  it('shows a full move for units that are not acting, and everything while exploring', () => {
    const state = setup('duel', 'knight', { knight: [2, 3] });
    expect(reach(state, 'g1').some((t) => t.cost === 6)).toBe(true);      // goblins move 6
    expect(reach(state, 'g1').every((t) => t.cost <= 6)).toBe(true);
    const free = arena();
    expect(reach(free, 'knight').some((t) => t.x === 10 && t.y === 1)).toBe(false);   // hidden vault
    expect(reach(free, 'knight').some((t) => t.x === 10 && t.y === 4)).toBe(true);
  });
});

describe('line of sight', () => {
  it('is blocked by pillars, closed doors and fog', () => {
    const state = arena();
    expect(hasLineOfSight(A, state, { x: 4, y: 1 }, { x: 8, y: 1 })).toBe(true);
    expect(hasLineOfSight(A, state, { x: 4, y: 2 }, { x: 8, y: 2 })).toBe(false);   // pillar at (6,2)
    expect(hasLineOfSight(A, state, { x: 5, y: 1 }, { x: 7, y: 3 })).toBe(false);   // diagonal through the pillar
    expect(hasLineOfSight(A, state, { x: 5, y: 2 }, { x: 6, y: 2 })).toBe(true);    // endpoints never block
    expect(hasLineOfSight(A, state, { x: 7, y: 3 }, { x: 9, y: 3 })).toBe(false);   // closed door at (8,3)
    expect(hasLineOfSight(A, state, { x: 8, y: 1 }, { x: 9, y: 1 })).toBe(false);   // unrevealed
    expect(hasLineOfSight(A, state, { x: 2, y: 5 }, { x: 10, y: 7 })).toBe(true);
  });

  it('opens up when the door does', () => {
    const state = arena();
    act(state, { type: 'explore', unitId: 'knight', to: { x: 7, y: 3 } });
    expect(findPath(A, state, 'knight', { x: 8, y: 3 })).toBeNull();
    act(state, { type: 'interact', unitId: 'knight', objectId: 'a_door', interactionId: 'open' });
    expect(hasLineOfSight(A, state, { x: 7, y: 3 }, { x: 9, y: 3 })).toBe(true);
    expect(findPath(A, state, 'knight', { x: 8, y: 3 })).toEqual([{ x: 8, y: 3 }]);
  });

  it('gates ranged abilities', () => {
    const state = setup('duel', 'ranger', { ranger: [4, 2], g1: [8, 2] });
    expect(rejected(state, { type: 'ability', unitId: 'ranger', abilityId: 'precision_shot', targetId: 'g1' })).toMatch(/line of sight/);
    put(state, 'g1', 8, 1);
    put(state, 'ranger', 4, 1);
    expect(act(state, { type: 'ability', unitId: 'ranger', abilityId: 'precision_shot', targetId: 'g1' }).some((e) => e.type === 'ability')).toBe(true);
  });
});
