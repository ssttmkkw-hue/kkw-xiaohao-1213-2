/**
 * A small hand-built test board ("the arena") that reuses the real units / abilities / statuses / items but gives
 * the rules tests full control over geometry and encounters.
 *
 *      x: 0 1 2 3 4 5 6 7 8 9 A B
 *   y0    # # # # # # # # # # # #
 *   y1    # . . . . . . . . . . #      (9..10, 1..2) = hidden region "vault"
 *   y2    # . . r . . P . . . . #      r = rough (cost 2), P = pillar (blocks sight)
 *   y3    # . . . . . . . D . . #      D = door object (closed: blocks movement + sight)
 *   y4    # . . . ~ . . . . . . #      ~ = shallows (cost 2)
 *   y5    # . . . . . . . . 2 2 #      digits = elevation (stairs at 8,6 are level 1)
 *   y6    # . . . . . . . 1 2 2 #
 *   y7    # . . . . . . . . . . #
 *   y8    # # # # # . # # # # # #      (5,8)-(5,9) = dead-end corridor, one tile wide
 *   y9    # # # # # . # # # # # #
 *   y10   # # # # # # # # # # # #
 *
 * Heroes start at knight (2,5), mage (2,6), ranger (1,5), cleric (1,6).
 */
import { CONTENT } from '../src/content';
import {
  createGame, deserialize, dispatch, effectiveStats, serialize,
  type Action, type BoardDef, type ContentDB, type Effect, type GameEvent, type GameState, type Id, type ObjectDef, type ScenarioDef,
} from '../src/engine';

const snuff: Effect[] = [
  { type: 'damage', who: { def: 'sentinel' }, amount: 6, damageType: 'arcane' },
  { type: 'status', who: { def: 'sentinel' }, status: 'exposed', duration: 1 },
];
const pylon = (id: Id, x: number, y: number): ObjectDef => ({
  id, kind: 'pylon', name: 'Test Pylon', pos: { x, y }, state: 'active',
  interactions: [
    { id: 'snuff', label: 'Snuff the pylon', when: { object: id, state: 'active' }, effects: [{ type: 'setObject', object: id, state: 'dark' }, ...snuff] },
    { id: 'pry', label: 'Pry at the pylon', when: { object: id, state: 'active' }, check: { stat: 'finesse', dc: 10, label: 'Pry the keystone' },
      effects: [{ type: 'setObject', object: id, state: 'dark' }, ...snuff], failEffects: [{ type: 'damage', who: 'actor', amount: 3, damageType: 'arcane' }] },
  ],
});

const ARENA: BoardDef = {
  id: 'arena', name: 'The Arena', subtitle: 'Rules test board', theme: 'crypt',
  width: 12, height: 11,
  tiles: [
    '############',
    '#..........#',
    '#..r..P....#',
    '#..........#',
    '#...~......#',
    '#..........#',
    '#.......^..#',
    '#..........#',
    '#####.######',
    '#####.######',
    '############',
  ],
  elevation: [
    '000000000000',
    '000000000000',
    '000000000000',
    '000000000000',
    '000000000000',
    '000000000220',
    '000000001220',
    '000000000000',
    '000000000000',
    '000000000000',
    '000000000000',
  ],
  legend: CONTENT.boards.village.legend,
  regions: [{ id: 'vault', name: 'The Vault', rects: [{ x: 9, y: 1, w: 2, h: 2 }], hidden: true }],
  spawns: { start: [{ x: 2, y: 5 }, { x: 2, y: 6 }, { x: 1, y: 5 }, { x: 1, y: 6 }] },
  atmosphere: 'crypt',
  objects: [
    { id: 'a_door', kind: 'door', name: 'Test Door', pos: { x: 8, y: 3 }, state: 'closed', blocksWhen: ['closed'], blocksSightWhen: ['closed'],
      interactions: [{ id: 'open', label: 'Open the door', when: { object: 'a_door', state: 'closed' }, effects: [{ type: 'setObject', object: 'a_door', state: 'open' }] }] },
    pylon('p1', 1, 1), pylon('p2', 1, 7), pylon('p3', 10, 7),
    { id: 'a_chest', kind: 'chest', name: 'Test Chest', pos: { x: 4, y: 1 }, state: 'closed',
      interactions: [{ id: 'open', label: 'Open the chest', when: { object: 'a_chest', state: 'closed' },
        effects: [
          { type: 'setObject', object: 'a_chest', state: 'open' },
          { type: 'giveItem', item: 'healing_potion', qty: 2 }, { type: 'giveItem', item: 'moonwater' }, { type: 'giveItem', item: 'fire_scroll' },
          { type: 'giveItem', item: 'kite_charm' }, { type: 'giveItem', item: 'whetstone' }, { type: 'giveItem', item: 'warden_bracer' },
        ] }] },
    { id: 'a_lever', kind: 'lever', name: 'Test Lever', pos: { x: 1, y: 3 }, state: 'up',
      interactions: [{ id: 'pull', label: 'Heave the lever', check: { stat: 'might', dc: 10, label: 'Heave the lever' },
        effects: [{ type: 'setFlag', flag: 'pulled', value: true }], failEffects: [{ type: 'damage', who: 'actor', amount: 3, damageType: 'crush' }] }] },
    { id: 'a_npc', kind: 'npc', name: 'Test Villager', pos: { x: 3, y: 7 }, state: 'idle',
      interactions: [{ id: 'talk', label: 'Talk', effects: [{ type: 'dialogue', id: 'hello' }, { type: 'setFlag', flag: 'talked', value: true }] }] },
  ],
};

const SCENARIO: ScenarioDef = {
  id: 'arena', title: 'Arena', startBoard: 'arena', startSpawn: 'start',
  chapters: [{ id: 1, title: 'Arena', subtitle: 'Rules tests' }],
  startEffects: [],
  triggers: [
    { id: 'snare', once: true, when: { type: 'enterTiles', board: 'arena', rects: [{ x: 4, y: 7, w: 1, h: 1 }] }, effects: [{ type: 'setFlag', flag: 'snared', value: true }] },
    { id: 'tripwire', once: false, when: { type: 'enterTiles', board: 'arena', rects: [{ x: 5, y: 8, w: 1, h: 1 }] }, effects: [{ type: 'giveItem', item: 'honey_cakes' }] },
    { id: 'duel_won', once: true, when: { type: 'encounterWon', id: 'duel' }, effects: [{ type: 'setFlag', flag: 'duelWon', value: true }] },
  ],
  dialogues: [{
    id: 'hello',
    lines: [{ speaker: 'a_npc', text: 'Hello.' }, { speaker: 'knight', text: 'Well met.' }],
    then: [{
      type: 'choice', prompt: 'Pick one.', options: [
        { label: 'Plain', effects: [{ type: 'setFlag', flag: 'choice', value: 'plain' }] },
        { label: 'Needs cakes', when: { hasItem: 'honey_cakes' }, effects: [{ type: 'takeItem', item: 'honey_cakes' }, { type: 'setFlag', flag: 'choice', value: 'cakes' }] },
        { label: 'Checked', check: { stat: 'spirit', dc: 12 },
          effects: [{ type: 'check', stat: 'spirit', dc: 12, label: 'Test check', who: 'actor', success: [{ type: 'setFlag', flag: 'choice', value: 'passed' }], fail: [{ type: 'setFlag', flag: 'choice', value: 'failed' }] }] },
      ],
    }],
  }],
  encounters: [
    { id: 'duel', name: 'Duel', board: 'arena', music: 'combat', enemies: [{ defId: 'goblin', pos: { x: 6, y: 5 }, id: 'g1' }], onWin: [{ type: 'setFlag', flag: 'won', value: 'duel' }] },
    { id: 'goblins', name: 'Goblins', board: 'arena', music: 'combat', onWin: [],
      enemies: [{ defId: 'goblin', pos: { x: 6, y: 5 }, id: 'g1' }, { defId: 'goblin', pos: { x: 7, y: 5 }, id: 'g2' }, { defId: 'goblin', pos: { x: 6, y: 7 }, id: 'g3' }] },
    { id: 'ambushed', name: 'Surprise', board: 'arena', music: 'combat', onWin: [], surprise: { side: 'heroes' },
      enemies: [{ defId: 'goblin', pos: { x: 6, y: 5 }, id: 'g1' }, { defId: 'goblin_chief', pos: { x: 7, y: 5 }, id: 'chief' }] },
    { id: 'bones', name: 'Bones', board: 'arena', music: 'combat', onWin: [], enemies: [{ defId: 'skeleton', pos: { x: 6, y: 5 }, id: 's1' }] },
    { id: 'thorns', name: 'Thorns', board: 'arena', music: 'combat', onWin: [], enemies: [{ defId: 'thornling', pos: { x: 6, y: 5 }, id: 't1' }] },
    { id: 'boss', name: 'Boss', board: 'arena', music: 'boss', enemies: [{ defId: 'sentinel', pos: { x: 6, y: 4 }, id: 'boss' }],
      onWin: [{ type: 'setFlag', flag: 'ending', value: 'destroyed' }],
      altWin: { when: { all: [{ object: 'p1', state: 'dark' }, { object: 'p2', state: 'dark' }, { object: 'p3', state: 'dark' }] }, outcome: 'calmed', effects: [{ type: 'setFlag', flag: 'ending', value: 'calmed' }] } },
  ],
};

export const ARENA_CONTENT: ContentDB = { ...CONTENT, boards: { arena: ARENA }, scenario: SCENARIO };
const A = ARENA_CONTENT;

export function arena(seed = 1, opts: { controlMode?: 'full' | 'companions'; playerHeroId?: Id } = {}): GameState {
  return createGame(A, { seed, ...opts }).state;
}

/** dispatch on the arena; throws when the engine rejects the action */
export function act(state: GameState, action: Action): GameEvent[] {
  const r = dispatch(A, state, action);
  if (!r.ok) throw new Error(`Illegal action ${JSON.stringify(action)}: ${r.error}`);
  return r.events;
}

/** error message of an action the engine must reject; also asserts that the state was left untouched */
export function rejected(state: GameState, action: Action, content: ContentDB = A): string {
  const before = serialize(state);
  const r = dispatch(content, state, action);
  if (r.ok) throw new Error(`Expected ${JSON.stringify(action)} to be rejected`);
  if (serialize(state) !== before) throw new Error(`Rejected action ${JSON.stringify(action)} changed the state`);
  return r.error;
}

/** start an arena encounter through the GM action */
export function fight(state: GameState, encounterId: Id): GameEvent[] {
  return act(state, { type: 'gm', effects: [{ type: 'startEncounter', id: encounterId }] });
}

export function put(state: GameState, unitId: Id, x: number, y: number): void {
  state.units[unitId].pos = { x, y };
}

/** Test hook: make it `unitId`'s turn with a fresh allotment (no start-of-turn rules are run). */
export function giveTurn(state: GameState, unitId: Id, ap = 2): void {
  const c = state.combat!;
  c.turnIndex = c.order.indexOf(unitId);
  if (c.turnIndex < 0) throw new Error(`${unitId} is not in the initiative order`);
  const u = state.units[unitId];
  u.ap = ap;
  u.movesLeft = effectiveStats(A, state, unitId).move;
  u.cooldowns = {};
}

/** arena fight with the heroes placed as given and `actor` ready to act */
export function setup(encounterId: Id, actor: Id, positions: Record<Id, [number, number]> = {}, seed = 1): GameState {
  const state = arena(seed);
  fight(state, encounterId);
  for (const id of Object.keys(positions)) put(state, id, positions[id][0], positions[id][1]);
  giveTurn(state, actor);
  return state;
}

/**
 * Loaded dice for tests: searches RNG states until dispatching `action` satisfies `want`, then performs it for real.
 * (The engine's only source of randomness is state.rng, so this is fully deterministic.)
 */
export function rig(state: GameState, action: Action, want: (events: GameEvent[], after: GameState) => boolean, tries = 4000): GameEvent[] {
  const base = serialize(state);
  for (let k = 1; k <= tries; k++) {
    const rng = Math.imul(k, 0x9e3779b1) >>> 0;
    const probe = deserialize(base);
    probe.rng = rng;
    const r = dispatch(A, probe, action);
    if (!r.ok) throw new Error(`Illegal action ${JSON.stringify(action)}: ${r.error}`);
    if (want(r.events, probe)) {
      state.rng = rng;
      return act(state, action);
    }
  }
  throw new Error(`No RNG state within ${tries} tries produced the wanted outcome for ${JSON.stringify(action)}`);
}

export type AbilityEvent = Extract<GameEvent, { type: 'ability' }>;
export function abilityEvent(events: GameEvent[]): AbilityEvent {
  const ev = events.find((e) => e.type === 'ability');
  if (!ev || ev.type !== 'ability') throw new Error('no ability event');
  return ev;
}
export const natural = (n: number) => (events: GameEvent[]): boolean => abilityEvent(events).roll?.natural === n;
export const hits = (events: GameEvent[]): boolean => { const r = abilityEvent(events).roll; return !!r && !!r.success && !r.crit; };
export const misses = (events: GameEvent[]): boolean => { const r = abilityEvent(events).roll; return !!r && !r.success && !r.fumble; };
