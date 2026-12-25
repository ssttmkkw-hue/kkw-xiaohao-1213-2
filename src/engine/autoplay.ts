/**
 * A scripted "bot player" that can finish the whole V0.1 adventure through `dispatch` alone. It is used by the test
 * suite (full play-throughs, balance measurements) and doubles as a demo / attract mode driver.
 *
 * It knows the authored scenario (object + interaction ids below) but only ever proposes actions the engine accepts:
 * every interaction is looked up through the public queries first.
 */
import type { Action, CheckStat, ContentDB, GameState, Id, InteractionDef, UnitState, Vec2 } from './types';
import { evalCondition, itemQty, objectState } from './conditions';
import { chooseAIAction } from './ai';
import { cheb, dijkstra, idx, inBounds, INF, makeGrid, objectFootprint, pathFrom, type Grid } from './grid';
import { adjacentToObject, availableInteractions, checkModifierOf, currentBoardObject, standingHeroes } from './rules';

export interface AutoPlayOptions {
  /** never read the Warden lore (statue inscription, tablet): the party does not learn the pylon unbinding */
  skipLore?: boolean;
  /** skip every optional errand, secret and side room: the critical path only */
  skipOptional?: boolean;
  /** how to handle the frightened spirit (default 'befriend': honey cakes if carried, else speak gently) */
  spirit?: 'befriend' | 'gentle' | 'search' | 'leave';
}

type Step =
  | { do: 'interact'; object: Id; interaction: Id; optional?: boolean; lore?: boolean; when?: (s: GameState) => boolean }
  | { do: 'trigger'; trigger: Id; optional?: boolean; when?: (s: GameState) => boolean };

const flag = (s: GameState, f: string): boolean => { const v = s.flags[f]; return v !== undefined && v !== false && v !== 0 && v !== ''; };
const fired = (s: GameState, t: Id): boolean => s.firedTriggers.includes(t);
const hurt = (s: GameState, ratio: number): boolean => standingHeroes(s).some((h) => h.hp < h.stats.maxHp * ratio);

/** The adventure's to-do list, per board, in the order a thorough player would tackle it. */
const SCRIPT: Record<Id, Step[]> = {
  village: [
    { do: 'interact', object: 'maren', interaction: 'talk' },
    { do: 'interact', object: 'shrine', interaction: 'place' },
    { do: 'interact', object: 'shrine', interaction: 'examine', optional: true },
    { do: 'interact', object: 'fountain', interaction: 'wish', optional: true },
    { do: 'interact', object: 'bram', interaction: 'talk', optional: true },
    { do: 'interact', object: 'odile', interaction: 'talk', optional: true },
    { do: 'interact', object: 'hilda', interaction: 'talk', optional: true },
    { do: 'interact', object: 'anvil', interaction: 'heave', optional: true },
    { do: 'interact', object: 'kite', interaction: 'free', optional: true },
    { do: 'trigger', trigger: 'village_leave', when: (s) => flag(s, 'questAccepted') && !flag(s, 'lanternRecovered') },
  ],
  forest: [
    { do: 'interact', object: 'f_campfire', interaction: 'search', optional: true },
    { do: 'interact', object: 'f_statue', interaction: 'study', optional: true, lore: true },
    { do: 'trigger', trigger: 'glade_reveal', optional: true },
    { do: 'interact', object: 'f_spirit', interaction: 'approach', optional: true, when: (s) => !flag(s, 'spirit') },
    { do: 'interact', object: 'f_chest', interaction: 'open', optional: true },
    { do: 'interact', object: 'f_statue', interaction: 'restore', optional: true, when: (s) => !s.boards.forest.revealed.includes('hollow') && !hurt(s, 0.6) },
    { do: 'trigger', trigger: 'ambush' },
    { do: 'interact', object: 'f_campfire', interaction: 'rest', when: (s) => fired(s, 'ambush') && hurt(s, 0.85) },
    { do: 'interact', object: 'f_gate', interaction: 'unlock' },
    { do: 'trigger', trigger: 'forest_exit' },
  ],
  crypt: [
    { do: 'interact', object: 'c_door_entry', interaction: 'open' },
    { do: 'interact', object: 'c_brazier_w', interaction: 'light', optional: true },
    { do: 'interact', object: 'c_brazier_e', interaction: 'light', optional: true },
    { do: 'interact', object: 'c_door_west', interaction: 'open' },
    { do: 'interact', object: 'c_trap', interaction: 'disarm' },
    { do: 'interact', object: 'c_crystal', interaction: 'attune' },
    { do: 'interact', object: 'c_saint', interaction: 'turn', optional: true },
    { do: 'interact', object: 'c_chest', interaction: 'open', optional: true },
    { do: 'interact', object: 'c_tablet', interaction: 'read', optional: true, lore: true },
    { do: 'interact', object: 'c_door_east', interaction: 'open' },
    { do: 'trigger', trigger: 'guards' },
    { do: 'interact', object: 'c_lever', interaction: 'pull' },
    { do: 'trigger', trigger: 'sentinel' },
    { do: 'interact', object: 'c_pedestal', interaction: 'take' },
  ],
};

/** Next action of the scripted player, or null when the adventure has ended (or the bot is stuck). */
export function autoPlayStep(content: ContentDB, state: GameState, opts: AutoPlayOptions = {}): Action | null {
  if (state.mode === 'ended') return null;
  if (state.mode === 'dialogue') return { type: 'dialogueAdvance' };
  if (state.mode === 'choice') return pickChoice(content, state, opts);
  if (state.mode === 'combat') return chooseAIAction(content, state);
  return exploreStep(content, state, opts);
}

function bestHero(content: ContentDB, state: GameState, stat: CheckStat | undefined, among = standingHeroes(state)): Id | undefined {
  if (!among.length) return undefined;
  if (!stat) return among.find((h) => h.id === state.playerHeroId)?.id ?? among[0].id;
  let best = among[0];
  for (const h of among) if (checkModifierOf(content, h, stat) > checkModifierOf(content, best, stat)) best = h;
  return best.id;
}

function pickChoice(content: ContentDB, state: GameState, opts: AutoPlayOptions): Action | null {
  const ch = state.choice;
  if (!ch) return null;
  const open = ch.options.map((o, i) => ({ o, i })).filter((x) => evalCondition(content, state, x.o.when));
  if (!open.length) return null;
  let pick = open.find((x) => x.o.when !== undefined) ?? open[0];   // a conditional option is the special one (e.g. the honey cakes)
  if (ch.speaker === 'f_spirit') {
    const mode = opts.spirit ?? 'befriend';
    if (mode === 'gentle') pick = open[0];
    else if (mode === 'search') pick = open.find((x) => x.o.check?.stat === 'finesse') ?? pick;
    else if (mode === 'leave') pick = open[open.length - 1];
  }
  const action: Action = { type: 'choose', index: pick.i };
  const hero = bestHero(content, state, pick.o.check?.stat);
  if (hero) action.unitId = hero;
  return action;
}

function leaderId(state: GameState, preferred: Id): Id {
  return state.controlMode === 'companions' ? state.playerHeroId : preferred;
}

function exploreStep(content: ContentDB, state: GameState, opts: AutoPlayOptions): Action | null {
  const g = makeGrid(content, state);
  const party = standingHeroes(state);
  if (!party.length) return null;

  // patch up between fights with whatever the party carries (free while exploring)
  if (state.boardId !== 'village' || flag(state, 'lanternRecovered')) {
    const camp = currentBoardObject(content, state, 'f_campfire');
    const canRest = !!camp && fired(state, 'ambush') && availableInteractions(content, state, g, camp).some((i) => i.id === 'rest');
    if (!canRest) {
      // most wounded first; a tonic mends ~8, moonwater ~16 — do not waste them on scratches
      for (const h of [...party].sort((a, b) => a.hp / a.stats.maxHp - b.hp / b.stats.maxHp)) {
        const missing = h.stats.maxHp - h.hp;
        const item = missing >= 14 && itemQty(state, 'moonwater') > 0 && itemQty(state, 'healing_potion') === 0 ? 'moonwater'
          : missing >= 8 && itemQty(state, 'healing_potion') > 0 ? 'healing_potion'
          : missing >= 14 && itemQty(state, 'moonwater') > 0 ? 'moonwater' : undefined;
        if (item) return { type: 'useItem', unitId: h.id, itemId: item, targetId: h.id };
      }
    }
  }

  for (const step of SCRIPT[state.boardId] ?? []) {
    if (step.optional && opts.skipOptional) continue;
    if (step.do === 'interact') {
      if (step.lore && opts.skipLore) continue;
      if (step.when && !step.when(state)) continue;
      const act = interactStep(content, state, step.object, step.interaction);
      if (act) return act;
    } else {
      if (step.when && !step.when(state)) continue;
      const act = triggerStep(content, state, step.trigger);
      if (act) return act;
    }
  }
  return null;
}

/** Tiles of armed enterTiles triggers other than `allow` — the bot walks around what it is not ready to set off. */
function armedTiles(content: ContentDB, state: GameState, g: Grid, allow?: Id): Uint8Array {
  const mask = new Uint8Array(g.w * g.h);
  for (const t of content.scenario.triggers) {
    if (t.id === allow || t.when.type !== 'enterTiles' || t.when.board !== state.boardId) continue;
    if (t.once && state.firedTriggers.includes(t.id)) continue;
    if (!evalCondition(content, state, t.condition)) continue;
    for (const r of t.when.rects) {
      for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) if (inBounds(g, x, y)) mask[idx(g, x, y)] = 1;
    }
  }
  return mask;
}

/**
 * An explore action that brings `leader` towards the nearest of `goals` (tile indices) without crossing other armed
 * triggers when a clean route exists. The engine walks the shortest path to whatever tile is clicked, so a detour is
 * taken as a series of shorter hops.
 */
function exploreToward(content: ContentDB, state: GameState, g: Grid, leader: UnitState, goals: number[], allow?: Id): Action | null {
  const here = idx(g, leader.pos.x, leader.pos.y);
  const mask = armedTiles(content, state, g, allow);
  const pm = dijkstra(g, leader.pos.x, leader.pos.y);
  const nearest = (map: { dist: Int32Array }): number => {
    let tile = -1;
    for (const i of goals) {
      if (i === here || map.dist[i] >= INF) continue;
      if (tile < 0 || map.dist[i] < map.dist[tile] || (map.dist[i] === map.dist[tile] && i < tile)) tile = i;
    }
    return tile;
  };
  const at = (i: number): Vec2 => ({ x: i % g.w, y: Math.floor(i / g.w) });
  const clean = makeGrid(content, state);
  for (let i = 0; i < mask.length; i++) if (mask[i] && i !== here) clean.walk[i] = 0;
  const pmClean = dijkstra(clean, leader.pos.x, leader.pos.y);
  const goal = nearest(pmClean);
  if (goal < 0) {
    const any = nearest(pm);
    return any < 0 ? null : { type: 'explore', unitId: leader.id, to: at(any) };
  }
  const route = pathFrom(pmClean, goal % g.w, Math.floor(goal / g.w)) ?? [];
  for (let k = route.length - 1; k >= 0; k--) {
    const direct = pathFrom(pm, route[k].x, route[k].y);
    if (direct && direct.every((p) => !mask[idx(g, p.x, p.y)])) return { type: 'explore', unitId: leader.id, to: route[k] };
  }
  return { type: 'explore', unitId: leader.id, to: at(goal) };
}

/** Walk to the object and use the interaction with whoever is best at its check. Null when it is not available. */
function interactStep(content: ContentDB, state: GameState, objectId: Id, interactionId: Id): Action | null {
  const obj = currentBoardObject(content, state, objectId);
  if (!obj) return null;
  const g = makeGrid(content, state);
  const inter: InteractionDef | undefined = availableInteractions(content, state, g, obj).find((i) => i.id === interactionId);
  if (!inter) return null;
  const party = standingHeroes(state);
  const best = bestHero(content, state, inter.check?.stat)!;
  const adjacent = party.filter((h) => adjacentToObject(obj, h.pos));
  const interact = (unitId: Id): Action => ({ type: 'interact', unitId, objectId, interactionId });
  if (adjacent.some((h) => h.id === best)) return interact(best);
  if (state.controlMode === 'companions' && adjacent.length) return interact(bestHero(content, state, inter.check?.stat, adjacent)!);
  const leader = state.units[leaderId(state, best)];
  const goals: number[] = [];
  for (const t of objectFootprint(obj)) {
    for (let y = t.y - 1; y <= t.y + 1; y++) {
      for (let x = t.x - 1; x <= t.x + 1; x++) if (inBounds(g, x, y)) goals.push(idx(g, x, y));
    }
  }
  return exploreToward(content, state, g, leader, goals) ?? (adjacent.length ? interact(bestHero(content, state, inter.check?.stat, adjacent)!) : null);
}

/** Walk onto the nearest tile of an armed enterTiles trigger. Null when it has fired, is not armed or is out of reach. */
function triggerStep(content: ContentDB, state: GameState, triggerId: Id): Action | null {
  const t = content.scenario.triggers.find((x) => x.id === triggerId);
  if (!t || t.when.type !== 'enterTiles' || t.when.board !== state.boardId) return null;
  if (t.once && state.firedTriggers.includes(t.id)) return null;
  if (!evalCondition(content, state, t.condition)) return null;
  const g = makeGrid(content, state);
  const leader = state.units[leaderId(state, state.playerHeroId)] ?? standingHeroes(state)[0];
  if (!leader || leader.downed) return null;
  const goals: number[] = [];
  let inside = false;
  for (const r of t.when.rects) {
    for (let y = r.y; y < r.y + r.h; y++) {
      for (let x = r.x; x < r.x + r.w; x++) {
        if (!inBounds(g, x, y)) continue;
        if (x === leader.pos.x && y === leader.pos.y) inside = true;
        else goals.push(idx(g, x, y));
      }
    }
  }
  const go = exploreToward(content, state, g, leader, goals, t.id);
  if (go) return go;
  if (inside) {
    // standing on a one-tile trigger: step off so it can be entered again
    const pm = dijkstra(g, leader.pos.x, leader.pos.y);
    let out: Vec2 | undefined;
    for (let i = 0; i < pm.dist.length; i++) {
      if (pm.dist[i] >= INF || pm.dist[i] === 0) continue;
      const p = { x: i % g.w, y: Math.floor(i / g.w) };
      if (!out || pm.dist[i] < pm.dist[idx(g, out.x, out.y)]) out = p;
    }
    if (out && cheb(out, leader.pos) >= 1) return { type: 'explore', unitId: leader.id, to: out };
  }
  return null;
}

export { objectState };
