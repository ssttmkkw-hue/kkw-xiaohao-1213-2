import { describe, expect, it } from 'vitest';
import { createGame, dispatch, objectInteractions, objectState, type GameState } from '../src/engine';
import { CONTENT } from '../src/content';

/** the party standing in the Hall of Whispers, east of the dart trap, with the hall revealed */
function inTheHall(): GameState {
  const { state } = createGame(CONTENT, { seed: 11, controlMode: 'full', playerHeroId: 'knight' });
  for (let i = 0; i < 20 && state.mode === 'dialogue'; i++) dispatch(CONTENT, state, { type: 'dialogueAdvance' });
  expect(dispatch(CONTENT, state, { type: 'gm', effects: [{ type: 'travel', board: 'crypt', spawn: 'start', chapter: 3 }] }).ok).toBe(true);
  for (let i = 0; i < 20 && state.mode === 'dialogue'; i++) dispatch(CONTENT, state, { type: 'dialogueAdvance' });
  const r = dispatch(CONTENT, state, { type: 'gm', effects: [{ type: 'setObject', object: 'c_door_entry', state: 'open' }, { type: 'reveal', region: 'gallery' }, { type: 'reveal', region: 'west' }, { type: 'setObject', object: 'c_door_west', state: 'open' }] });
  expect(r.ok, r.ok ? '' : r.error).toBe(true);
  expect(state.mode).toBe('explore');
  const at: Record<string, [number, number]> = { knight: [6, 9], mage: [7, 9], ranger: [8, 9], cleric: [9, 9] };
  for (const id of state.party) state.units[id].pos = { x: at[id][0], y: at[id][1] };
  return state;
}

describe('the dart trap in the Hall of Whispers', () => {
  it('springs on a party that never noticed it', () => {
    const state = inTheHall();
    const hp = state.units.knight.hp;
    const r = dispatch(CONTENT, state, { type: 'explore', unitId: 'knight', to: { x: 2, y: 9 } });
    expect(r.ok, r.ok ? '' : r.error).toBe(true);
    expect(state.units.knight.pos.x).toBe(3);
    expect(state.units.knight.hp).toBe(hp - 5);
    expect(objectState(state, 'c_trap')).toBe('sprung');
  });

  it('is not walked into once it has been spotted: the party stops short and is told why', () => {
    const state = inTheHall();
    dispatch(CONTENT, state, { type: 'gm', effects: [{ type: 'setObject', object: 'c_trap', state: 'revealed' }] });
    const hp = state.units.knight.hp;
    const r = dispatch(CONTENT, state, { type: 'explore', unitId: 'knight', to: { x: 2, y: 9 } });
    expect(r.ok, r.ok ? '' : r.error).toBe(true);
    if (!r.ok) return;
    expect(state.units.knight.pos.x).toBe(4);
    expect(state.units.knight.hp).toBe(hp);
    expect(objectState(state, 'c_trap')).toBe('revealed');
    expect(r.events.some((e) => e.type === 'narrate' && /Disarm/.test(e.text))).toBe(true);
    // standing next to it and clicking past it again changes nothing, and still explains itself
    const again = dispatch(CONTENT, state, { type: 'explore', unitId: 'knight', to: { x: 2, y: 9 } });
    expect(again.ok).toBe(true);
    expect(state.units.knight.pos.x).toBe(4);
    expect(state.units.knight.hp).toBe(hp);
    // once the plate is jammed the way is open
    dispatch(CONTENT, state, { type: 'gm', effects: [{ type: 'setObject', object: 'c_trap', state: 'disarmed' }] });
    dispatch(CONTENT, state, { type: 'explore', unitId: 'knight', to: { x: 2, y: 9 } });
    expect(state.units.knight.pos).toEqual({ x: 2, y: 9 });
    expect(state.units.knight.hp).toBe(hp);
  });
});

describe('the empty shrine', () => {
  it('can be examined while the Lantern is missing, but not while it is being carried home', () => {
    const { state } = createGame(CONTENT, { seed: 3, controlMode: 'full', playerHeroId: 'knight' });
    for (let i = 0; i < 20 && state.mode === 'dialogue'; i++) dispatch(CONTENT, state, { type: 'dialogueAdvance' });
    const offered = (): string[] => objectInteractions(CONTENT, state, 'shrine', 'knight').map((i) => i.id);
    dispatch(CONTENT, state, { type: 'gm', effects: [{ type: 'setFlag', flag: 'questAccepted', value: true }] });
    expect(offered()).toContain('examine');
    dispatch(CONTENT, state, { type: 'gm', effects: [{ type: 'setFlag', flag: 'lanternRecovered', value: true }, { type: 'giveItem', item: 'forgotten_lantern' }] });
    expect(offered()).not.toContain('examine');
    expect(offered()).toContain('place');
  });
});
