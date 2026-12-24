/**
 * TABLETOP REALMS — rules engine public API ("Lantern Rules").
 * Pure TypeScript: no rendering, DOM or audio imports. See docs/RULES.md for the rules themselves.
 */
import type {
  AbilityPreview, BoardDef, CheckStat, Condition, ContentDB, GameState, Id, InteractionDef, ReachableTile, TerrainDef,
  UnitState, UnitStats, Vec2,
} from './types';
import * as C from './conditions';
import {
  canStop, cheb, dijkstra, idx, inBounds, INF, lineOfSight, makeGrid, objectFootprint, pathCostOf, pathFrom,
  boardTerrain, boardElevation,
} from './grid';
import * as G from './grid';
import {
  abilityAreaTiles, abilityAvailability, attackProfile, availableInteractions, checkModifierOf, currentBoardObject,
  damageRange, effStats, extraTargetsFor, findInterceptor, hasStatus, healFlat, isShiftAbility, resolveInteraction, resolveUse,
  targetsFrom, unitDef, unitsInArea, activePylons, hasPassive,
} from './rules';
import { diceMax, diceMin } from './rng';

export * from './types';
export { createGame, dispatch, validateAction, serialize, deserialize, SAVE_VERSION } from './exec';
export { chooseAIAction } from './ai';
export { autoPlayStep } from './autoplay';
export type { AutoPlayOptions } from './autoplay';
export { validateEffects } from './validate';
export { LEVEL_HEIGHT, DIRS, cheb, boardTerrain, boardElevation, objectFootprint } from './grid';
export { checkChance } from './rules';

export function getBoard(content: ContentDB, state: GameState): BoardDef {
  return content.boards[state.boardId];
}

export function currentUnit(state: GameState): UnitState | undefined {
  const c = state.combat;
  if (!c || state.mode === 'ended') return undefined;
  return state.units[c.order[c.turnIndex]];
}

export function unitAt(state: GameState, x: number, y: number): UnitState | undefined {
  return G.unitAt(state, x, y);
}

export function evalCondition(content: ContentDB, state: GameState, cond: Condition | undefined): boolean {
  return C.evalCondition(content, state, cond);
}

export function objectState(state: GameState, objectId: Id, boardId?: Id): string {
  return C.objectState(state, objectId, boardId);
}

/** Terrain of a tile on the current board (void outside the board). */
export function terrainAt(content: ContentDB, state: GameState, x: number, y: number): TerrainDef {
  return boardTerrain(content.boards[state.boardId], x, y);
}

/** Elevation level (0-9) of a tile on the current board; multiply by LEVEL_HEIGHT for world units. */
export function tileElevation(content: ContentDB, state: GameState, x: number, y: number): number {
  return boardElevation(content.boards[state.boardId], x, y);
}

/** False for tiles inside a hidden region that has not been revealed yet (and for tiles off the board). */
export function isTileRevealed(content: ContentDB, state: GameState, x: number, y: number): boolean {
  const g = makeGrid(content, state);
  return inBounds(g, x, y) && g.revealed[idx(g, x, y)] === 1;
}

export function hasLineOfSight(content: ContentDB, state: GameState, a: Vec2, b: Vec2): boolean {
  const g = makeGrid(content, state);
  return lineOfSight(g, a.x, a.y, b.x, b.y);
}

/** Base stats (incl. equipment) with statuses applied (armor: Guarding/Blessed, move: Chilled/Slowed). */
export function effectiveStats(content: ContentDB, state: GameState, unitId: Id): UnitStats {
  const u = state.units[unitId];
  if (!u) throw new Error(`Unknown unit "${unitId}"`);
  return effStats(u);
}

export function checkModifier(content: ContentDB, state: GameState, unitId: Id, stat: CheckStat): number {
  const u = state.units[unitId];
  return u ? checkModifierOf(content, u, stat) : 0;
}

/**
 * Combat: tiles the unit can end a move on with its remaining movement (for the acting unit) or with a full move
 * (any other unit — useful for threat previews). Exploration: every revealed tile the hero can walk to.
 */
export function reachableTiles(content: ContentDB, state: GameState, unitId: Id): ReachableTile[] {
  const unit = state.units[unitId];
  if (!unit || unit.downed) return [];
  const g = makeGrid(content, state);
  const out: ReachableTile[] = [];
  if (state.combat) {
    const budget = state.combat.order[state.combat.turnIndex] === unit.id ? unit.movesLeft : effStats(unit).move;
    const pm = dijkstra(g, unit.pos.x, unit.pos.y, { mover: unit, maxCost: budget });
    for (let i = 0; i < pm.dist.length; i++) {
      const d = pm.dist[i];
      if (d >= INF || d === 0 || d > budget || !canStop(g, i, unit)) continue;
      out.push({ x: i % g.w, y: Math.floor(i / g.w), cost: d });
    }
    return out;
  }
  const pm = dijkstra(g, unit.pos.x, unit.pos.y);
  for (let i = 0; i < pm.dist.length; i++) {
    const d = pm.dist[i];
    if (d >= INF || d === 0) continue;
    out.push({ x: i % g.w, y: Math.floor(i / g.w), cost: d });
  }
  return out;
}

/**
 * Cheapest legal path (start excluded, destination included) or null. In combat units block as usual and the
 * destination must be free; the remaining movement is NOT considered — compare `pathCost` with `movesLeft`.
 */
export function findPath(content: ContentDB, state: GameState, unitId: Id, to: Vec2): Vec2[] | null {
  const unit = state.units[unitId];
  if (!unit) return null;
  const g = makeGrid(content, state);
  if (!inBounds(g, to.x, to.y)) return null;
  const i = idx(g, to.x, to.y);
  if (!g.walk[i]) return null;
  if (to.x === unit.pos.x && to.y === unit.pos.y) return [];
  if (state.combat) {
    if (!canStop(g, i, unit)) return null;
    return pathFrom(dijkstra(g, unit.pos.x, unit.pos.y, { mover: unit }), to.x, to.y);
  }
  return pathFrom(dijkstra(g, unit.pos.x, unit.pos.y), to.x, to.y);
}

/** Movement cost of a path for this unit (-1 when a step is illegal). */
export function pathCost(content: ContentDB, state: GameState, unitId: Id, path: Vec2[]): number {
  const unit = state.units[unitId];
  if (!unit) return -1;
  return pathCostOf(makeGrid(content, state), unit.pos.x, unit.pos.y, path);
}

/** rangeTiles = everything in range (overlay); tiles / unitIds = legal targets right now (AP & cooldown not checked). */
export function abilityTargets(content: ContentDB, state: GameState, unitId: Id, abilityId: Id): { rangeTiles: Vec2[]; tiles: Vec2[]; unitIds: Id[] } {
  const unit = state.units[unitId];
  const ab = content.abilities[abilityId];
  if (!unit || !ab || unit.downed) return { rangeTiles: [], tiles: [], unitIds: [] };
  return targetsFrom(content, state, makeGrid(content, state), unit, unit.pos, ab);
}

export function previewAbility(content: ContentDB, state: GameState, unitId: Id, abilityId: Id, target: { targetId?: Id; tile?: Vec2 }): AbilityPreview {
  const unit = state.units[unitId];
  const ab = content.abilities[abilityId];
  const out: AbilityPreview = { valid: false, modifiers: [], area: [], affected: [], notes: [], apCost: ab?.apCost ?? 0 };
  if (!unit || !ab) { out.reason = 'Unknown unit or ability.'; return out; }
  const g = makeGrid(content, state);
  const use = resolveUse(content, state, g, unit, ab, target.targetId, target.tile);
  if (typeof use === 'string') { out.reason = use; return out; }
  const avail = abilityAvailability(content, state, unit, ab);
  if (avail) out.reason = avail; else out.valid = true;

  const from = use.casterPath && use.casterPath.length ? use.casterPath[use.casterPath.length - 1] : unit.pos;
  const shift = isShiftAbility(ab);
  out.area = shift ? [{ ...use.tile }] : abilityAreaTiles(g, ab, from, use.tile);
  let targets: UnitState[] = [];
  if (ab.targeting === 'enemy' || ab.targeting === 'ally') {
    let t = use.primary!;
    const extras = extraTargetsFor(content, state, g, unit, from, ab, t);
    if (ab.targeting === 'enemy') {
      const guard = findInterceptor(state, unit, t, ab);
      if (guard) { out.notes.push(`${unitDef(content, guard).name} is guarding and will intercept`); t = guard; }
    }
    targets = [t, ...extras];
  } else if (ab.area) {
    targets = unitsInArea(state, unit, ab, out.area);
  } else if (ab.targeting === 'self') {
    targets = [unit];
  }
  out.affected = targets.map((t) => t.id);
  const primary = targets[0];
  if (ab.roll === 'attack' && primary) {
    const p = attackProfile(g, unit, from, primary, ab);
    out.hitChance = Math.round(p.hit * 100);
    out.critChance = Math.round(p.crit * 100);
    out.modifiers = [...p.mods, { label: `vs Defence ${p.defence}`, value: 0 }];
    if (p.sure) out.notes.push('Cannot miss a Marked target');
    if (p.critMin < 20) out.notes.push(`Core exposed: critical hit on ${p.critMin}+`);
  }
  if (ab.damage) {
    if (primary) {
      const r = damageRange(content, state, unit, primary, ab)!;
      out.damage = { min: r.min, max: r.max, type: ab.damage.type };
      const mult = unitDef(content, primary).resist?.[ab.damage.type] ?? 1;
      if (mult < 1) out.notes.push(`${unitDef(content, primary).name} resists ${ab.damage.type}`);
      if (mult > 1) out.notes.push(`${unitDef(content, primary).name} is vulnerable to ${ab.damage.type}`);
      if (hasStatus(primary, 'marked')) out.notes.push('Marked: +2 damage');
      if (hasPassive(content, primary, 'runicWard')) {
        const n = activePylons(content, state);
        if (hasStatus(primary, 'exposed')) out.notes.push('Runic ward ignored while the core is exposed');
        else if (n > 0) out.notes.push(`Runic ward: −${n} damage (${n} pylon${n > 1 ? 's' : ''} burning)`);
      }
      if (hasStatus(primary, 'shielded')) out.notes.push('Target is shielded');
    } else {
      const flat = ab.damage.stat === 'none' ? 0 : unit.stats[ab.damage.stat];
      out.damage = { min: diceMin(ab.damage.dice) + flat + (ab.damage.bonus ?? 0), max: diceMax(ab.damage.dice) + flat + (ab.damage.bonus ?? 0), type: ab.damage.type };
    }
    if (ab.tags.includes('halfOnMiss')) out.notes.push('Half damage on a miss');
  }
  if (ab.heal) {
    const flat = healFlat(unit, ab);
    out.heal = { min: diceMin(ab.heal.dice) + flat, max: diceMax(ab.heal.dice) + flat };
    if (primary?.downed) out.notes.push('Raises the fallen ally');
  }
  if (use.casterMode === 'dash') out.notes.push('Charges to the target');
  return out;
}

/** Interactions of an object whose `when` currently holds (empty when the object is hidden / on another board). */
export function objectInteractions(content: ContentDB, state: GameState, objectId: Id, _unitId?: Id): InteractionDef[] {
  const obj = currentBoardObject(content, state, objectId);
  if (!obj) return [];
  return availableInteractions(content, state, makeGrid(content, state), obj);
}

/** Could this hero use (some interaction of) the object right now? Adjacency, turn and AP are all checked. */
export function canInteract(content: ContentDB, state: GameState, unitId: Id, objectId: Id): boolean {
  const r = resolveInteraction(content, state, makeGrid(content, state), unitId, objectId, undefined);
  return typeof r !== 'string' && r.list.length > 0;
}

/**
 * Nearest tile (by walking cost) from which the hero could interact with the object — the hero's own tile when
 * already adjacent, null when unreachable. While exploring, tiles held by other heroes count as free (the party
 * reshuffles); in combat the tile must be unoccupied and the move budget is ignored.
 */
export function interactTile(content: ContentDB, state: GameState, unitId: Id, objectId: Id): Vec2 | null {
  const unit = state.units[unitId];
  const obj = currentBoardObject(content, state, objectId);
  if (!unit || !obj) return null;
  const g = makeGrid(content, state);
  const foot = objectFootprint(obj);
  const near = (p: Vec2) => foot.some((t) => cheb(t, p) <= 1);
  if (near(unit.pos)) return { ...unit.pos };
  const combat = !!state.combat;
  const pm = dijkstra(g, unit.pos.x, unit.pos.y, combat ? { mover: unit } : {});
  let best = -1;
  for (const t of foot) {
    for (let y = t.y - 1; y <= t.y + 1; y++) {
      for (let x = t.x - 1; x <= t.x + 1; x++) {
        if (!inBounds(g, x, y)) continue;
        const i = idx(g, x, y);
        if (pm.dist[i] >= INF || (combat && !canStop(g, i, unit))) continue;
        if (best < 0 || pm.dist[i] < pm.dist[best] || (pm.dist[i] === pm.dist[best] && i < best)) best = i;
      }
    }
  }
  return best < 0 ? null : { x: best % g.w, y: Math.floor(best / g.w) };
}
