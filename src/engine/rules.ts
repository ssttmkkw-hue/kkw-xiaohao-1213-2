/**
 * Pure rule queries shared by the executor, the UI previews and the AI. Nothing in this file mutates state.
 */
import type {
  AbilityDef, CheckStat, ContentDB, DamageType, GameState, Id, InteractionDef, ObjectDef, StatusId, StatusInstance,
  UnitDef, UnitState, UnitStats, Vec2,
} from './types';
import { evalCondition, objectState } from './conditions';
import {
  bfsSteps, cheb, DIRS, findObject, Grid, idx, inBounds, INF, lineOfSight, objectFootprint, pathFrom, stepCost, traceLine,
} from './grid';
import { diceAvg, diceMax, diceMin } from './rng';

export function unitDef(content: ContentDB, unit: UnitState): UnitDef { return content.units[unit.defId]; }
export function getStatus(unit: UnitState, id: StatusId): StatusInstance | undefined {
  return unit.statuses.find((s) => s.id === id);
}
export function hasStatus(unit: UnitState, id: StatusId): boolean { return unit.statuses.some((s) => s.id === id); }
export function hasPassive(content: ContentDB, unit: UnitState, passive: Id): boolean {
  return !!unitDef(content, unit).passives?.includes(passive);
}
export function hasTag(content: ContentDB, unit: UnitState, tag: string): boolean {
  return unitDef(content, unit).tags.includes(tag);
}
export function isEnemy(a: UnitState, b: UnitState): boolean { return a.team !== b.team; }

export function heroes(state: GameState): UnitState[] {
  return state.party.map((id) => state.units[id]).filter((u): u is UnitState => !!u);
}
export function standingHeroes(state: GameState): UnitState[] { return heroes(state).filter((u) => !u.downed); }
export function enemyUnits(state: GameState): UnitState[] {
  return Object.values(state.units).filter((u) => u.team === 'enemies');
}
export function foesOf(state: GameState, unit: UnitState): UnitState[] {
  return Object.values(state.units).filter((u) => u.team !== unit.team && !u.downed);
}
export function alliesOf(state: GameState, unit: UnitState, includeSelf = false): UnitState[] {
  return Object.values(state.units).filter((u) => u.team === unit.team && !u.downed && (includeSelf || u.id !== unit.id));
}

/** Base stats (incl. equipment) with status modifiers applied: armor (Guarding +3, Blessed +1), move (Chilled, Slowed). */
export function effStats(unit: UnitState): UnitStats {
  const s: UnitStats = { ...unit.stats };
  if (hasStatus(unit, 'guarding')) s.armor += 3;
  if (hasStatus(unit, 'blessed')) s.armor += 1;
  let move = s.move;
  if (hasStatus(unit, 'chilled')) move = Math.ceil(move / 2);
  if (hasStatus(unit, 'slowed')) move = Math.max(1, move - 2);
  s.move = Math.max(0, move);
  return s;
}

// ───────────────────────────── checks ─────────────────────────────
const CHECK_STAT: Record<CheckStat, keyof UnitStats> = { might: 'might', arcana: 'magic', finesse: 'finesse', spirit: 'spirit' };
const CHECK_LABEL: Record<CheckStat, string> = { might: 'Might', arcana: 'Arcana', finesse: 'Finesse', spirit: 'Spirit' };

export function checkModifiers(content: ContentDB, unit: UnitState, stat: CheckStat): { label: string; value: number }[] {
  const mods = [{ label: CHECK_LABEL[stat], value: unit.stats[CHECK_STAT[stat]] }];
  if (hasStatus(unit, 'blessed')) mods.push({ label: 'Blessed', value: 2 });
  if (stat === 'finesse' && hasPassive(content, unit, 'keenEyes')) mods.push({ label: 'Keen Eyes', value: 2 });
  return mods;
}
export function checkModifierOf(content: ContentDB, unit: UnitState, stat: CheckStat): number {
  return checkModifiers(content, unit, stat).reduce((a, m) => a + m.value, 0);
}
/** chance (0..1) that a d20 + modifier check beats dc (nat 20 always passes, nat 1 always fails) */
export function checkChance(modifier: number, dc: number): number {
  let ok = 0;
  for (let n = 1; n <= 20; n++) if (n === 20 || (n !== 1 && n + modifier >= dc)) ok++;
  return ok / 20;
}

// ───────────────────────────── attack maths ─────────────────────────────
export interface AttackProfile {
  mods: { label: string; value: number }[];
  modifier: number;
  defence: number;
  /** natural roll from which the attack crits */
  critMin: number;
  /** auto-hit (unless natural 1) */
  sure: boolean;
  /** probabilities 0..1 */
  hit: number;
  crit: number;
}

export function attackProfile(g: Grid, attacker: UnitState, from: Vec2, target: UnitState, ability: AbilityDef): AttackProfile {
  const mods = [{ label: 'Accuracy', value: attacker.stats.accuracy }];
  if (hasStatus(attacker, 'blessed')) mods.push({ label: 'Blessed', value: 2 });
  if (g.elev[idx(g, from.x, from.y)] > g.elev[idx(g, target.pos.x, target.pos.y)]) mods.push({ label: 'High ground', value: 2 });
  if (hasStatus(target, 'marked')) mods.push({ label: 'Marked target', value: 3 });
  if (hasStatus(target, 'evasive')) mods.push({ label: 'Evasive target', value: -4 });
  const exposed = hasStatus(target, 'exposed');
  if (exposed) mods.push({ label: 'Core exposed', value: 3 });
  if (hasStatus(target, 'stunned')) mods.push({ label: 'Stunned target', value: 2 });
  const modifier = mods.reduce((a, m) => a + m.value, 0);
  const defence = 10 + effStats(target).armor;
  const critMin = exposed ? 17 : 20;
  const sure = ability.tags.includes('sureMarked') && hasStatus(target, 'marked');
  let hit = 0, crit = 0;
  for (let n = 1; n <= 20; n++) {
    const r = resolveNatural(n, modifier, defence, critMin, sure);
    if (r.hit) hit++;
    if (r.crit) crit++;
  }
  return { mods, modifier, defence, critMin, sure, hit: hit / 20, crit: crit / 20 };
}

export function resolveNatural(natural: number, modifier: number, defence: number, critMin: number, sure: boolean): { hit: boolean; crit: boolean } {
  if (natural === 1) return { hit: false, crit: false };
  if (natural === 20) return { hit: true, crit: true };
  const hit = sure || natural + modifier >= defence;
  return { hit, crit: hit && natural >= critMin };
}

/** number of rune pylons still burning on the current board */
export function activePylons(content: ContentDB, state: GameState): number {
  let n = 0;
  for (const o of content.boards[state.boardId].objects) {
    if (o.kind === 'pylon' && objectState(state, o.id, state.boardId) === 'active') n++;
  }
  return n;
}

/** Damage after resistance and runic ward (before shields). `raw` ≤ 0 → 0. */
export function mitigate(content: ContentDB, state: GameState, target: UnitState, raw: number, type: DamageType): { amount: number; mult: number; ward: number } {
  if (raw <= 0) return { amount: 0, mult: 1, ward: 0 };
  const mult = unitDef(content, target).resist?.[type] ?? 1;
  let amount = Math.max(1, Math.round(raw * mult));
  let ward = 0;
  if (hasPassive(content, target, 'runicWard') && !hasStatus(target, 'exposed')) {
    const pylons = activePylons(content, state);
    const reduced = Math.max(1, amount - pylons);
    ward = amount - reduced;
    amount = reduced;
  }
  return { amount, mult, ward };
}

function statValue(unit: UnitState, stat: 'might' | 'magic' | 'finesse' | 'spirit' | 'none'): number {
  return stat === 'none' ? 0 : unit.stats[stat];
}

export function damageFlat(attacker: UnitState, target: UnitState, ability: AbilityDef): number {
  const d = ability.damage;
  if (!d) return 0;
  return statValue(attacker, d.stat) + (d.bonus ?? 0) + (hasStatus(target, 'marked') ? 2 : 0);
}
export function healFlat(caster: UnitState, ability: AbilityDef): number {
  const h = ability.heal;
  if (!h) return 0;
  return statValue(caster, h.stat) + (h.bonus ?? 0);
}

/** Expected hp removed from `target` by one use of `ability` from `from` (shields ignored). */
export function expectedDamage(content: ContentDB, state: GameState, g: Grid, attacker: UnitState, from: Vec2, target: UnitState, ability: AbilityDef): number {
  const d = ability.damage;
  if (!d) return 0;
  const flat = damageFlat(attacker, target, ability);
  const avg = diceAvg(d.dice);
  const base = mitigate(content, state, target, avg + flat, d.type).amount;
  if (ability.roll !== 'attack') return base;
  const p = attackProfile(g, attacker, from, target, ability);
  const critDmg = mitigate(content, state, target, 2 * avg + flat, d.type).amount;
  let ev = (p.hit - p.crit) * base + p.crit * critDmg;
  if (ability.tags.includes('halfOnMiss')) {
    ev += (1 - p.hit) * mitigate(content, state, target, Math.max(1, Math.floor((avg + flat) / 2)), d.type).amount;
  }
  return ev;
}

// ───────────────────────────── targeting ─────────────────────────────
export function tileRevealed(g: Grid, x: number, y: number): boolean {
  return inBounds(g, x, y) && g.revealed[idx(g, x, y)] === 1;
}

/** A guarding ally adjacent to `target` who takes the blow instead (single-target, non-area attacks only). */
export function findInterceptor(state: GameState, attacker: UnitState, target: UnitState, ability: AbilityDef): UnitState | undefined {
  if (ability.targeting !== 'enemy' || ability.area || ability.extraTargets || !ability.damage) return undefined;
  if (!isEnemy(attacker, target)) return undefined;
  for (const id of Object.keys(state.units)) {
    const u = state.units[id];
    if (u.id === target.id || u.team !== target.team || u.downed) continue;
    if (!hasStatus(u, 'guarding')) continue;
    if (cheb(u.pos, target.pos) <= 1) return u;
  }
  return undefined;
}

/** Tiles a dash from `from` covers to end adjacent to `target` (may be empty when already adjacent); null when illegal. */
export function dashPath(g: Grid, unit: UnitState, from: Vec2, target: UnitState, range: number): Vec2[] | null {
  const dx = target.pos.x - from.x, dy = target.pos.y - from.y;
  const dist = Math.max(Math.abs(dx), Math.abs(dy));
  if (dist === 0 || dist > range) return null;
  if (!(dx === 0 || dy === 0 || Math.abs(dx) === Math.abs(dy))) return null;
  const sx = Math.sign(dx), sy = Math.sign(dy);
  const path: Vec2[] = [];
  let x = from.x, y = from.y;
  for (let i = 1; i < dist; i++) {
    const nx = x + sx, ny = y + sy;
    if (stepCost(g, x, y, nx, ny) < 0) return null;
    const occ = g.occ.get(idx(g, nx, ny));
    if (occ && occ.id !== unit.id) return null;
    path.push({ x: nx, y: ny });
    x = nx; y = ny;
  }
  return path;
}

/** Tiles covered by an ability aimed at `tile` by a caster standing on `from`. */
export function abilityAreaTiles(g: Grid, ability: AbilityDef, from: Vec2, tile: Vec2): Vec2[] {
  const a = ability.area;
  if (!a) return [{ x: tile.x, y: tile.y }];
  if (a.shape === 'line') return traceLine(g, from, tile, a.radius);
  const c = a.shape === 'self' ? from : tile;
  const out: Vec2[] = [];
  for (let y = c.y - a.radius; y <= c.y + a.radius; y++) {
    for (let x = c.x - a.radius; x <= c.x + a.radius; x++) {
      if (!inBounds(g, x, y)) continue;
      const i = idx(g, x, y);
      if (!g.revealed[i] || g.opaque[i]) continue;
      out.push({ x, y });
    }
  }
  return out;
}

function onTiles(tiles: Vec2[], p: Vec2): boolean {
  for (const t of tiles) if (t.x === p.x && t.y === p.y) return true;
  return false;
}

/** Who an area/self ability touches: enemies of the caster when it deals damage, allies otherwise. */
export function unitsInArea(state: GameState, caster: UnitState, ability: AbilityDef, tiles: Vec2[]): UnitState[] {
  const hostile = !!ability.damage;
  const revive = ability.tags.includes('revive');
  const out: UnitState[] = [];
  for (const id of Object.keys(state.units)) {
    const u = state.units[id];
    if (hostile ? u.team === caster.team : u.team !== caster.team) continue;
    if (u.downed && !(revive && !hostile && u.team === 'heroes')) continue;
    if (onTiles(tiles, u.pos)) out.push(u);
  }
  return out;
}

export function isShiftAbility(a: AbilityDef): boolean { return a.effects.some((e) => e.type === 'shift'); }
export function isDashAbility(a: AbilityDef): boolean { return a.effects.some((e) => e.type === 'dash'); }

/** Legal destination tiles for a shift ability cast from `from` → map tileIndex → path (teleports: [dest]). */
export function shiftDestinations(g: Grid, unit: UnitState, from: Vec2, ability: AbilityDef): Map<number, Vec2[]> {
  const out = new Map<number, Vec2[]>();
  if (ability.tags.includes('teleport')) {
    for (let y = from.y - ability.range; y <= from.y + ability.range; y++) {
      for (let x = from.x - ability.range; x <= from.x + ability.range; x++) {
        if (!inBounds(g, x, y) || (x === from.x && y === from.y)) continue;
        const i = idx(g, x, y);
        if (!g.walk[i] || g.occ.has(i)) continue;
        out.set(i, [{ x, y }]);
      }
    }
    return out;
  }
  const pm = bfsSteps(g, from.x, from.y, { mover: unit, maxSteps: ability.range });
  for (let i = 0; i < pm.dist.length; i++) {
    if (pm.dist[i] >= INF || pm.dist[i] === 0 || pm.dist[i] > ability.range) continue;
    if (g.occ.has(i)) continue;
    const p = pathFrom(pm, i % g.w, Math.floor(i / g.w));
    if (p) out.set(i, p);
  }
  return out;
}

export interface AbilityTargets { rangeTiles: Vec2[]; tiles: Vec2[]; unitIds: Id[] }

/** Everything `unit` could aim `ability` at if it stood on `from` (AP / cooldown are NOT checked here). */
export function targetsFrom(content: ContentDB, state: GameState, g: Grid, unit: UnitState, from: Vec2, ability: AbilityDef): AbilityTargets {
  const rangeTiles: Vec2[] = [];
  const tiles: Vec2[] = [];
  const unitIds: Id[] = [];
  const r = ability.range;
  const sees = (x: number, y: number) => !ability.needsLos || lineOfSight(g, from.x, from.y, x, y);
  for (let y = from.y - r; y <= from.y + r; y++) {
    for (let x = from.x - r; x <= from.x + r; x++) {
      if (!inBounds(g, x, y)) continue;
      const i = idx(g, x, y);
      if (!g.revealed[i] || g.opaque[i]) continue;
      if (sees(x, y)) rangeTiles.push({ x, y });
    }
  }
  const inReach = (u: UnitState) => cheb(from, u.pos) <= r && tileRevealed(g, u.pos.x, u.pos.y) && sees(u.pos.x, u.pos.y);
  switch (ability.targeting) {
    case 'self':
      unitIds.push(unit.id);
      tiles.push({ ...from });
      break;
    case 'enemy': {
      const dash = isDashAbility(ability);
      for (const id of Object.keys(state.units)) {
        const u = state.units[id];
        if (u.downed || u.team === unit.team || !inReach(u)) continue;
        if (dash && !dashPath(g, unit, from, u, r)) continue;
        unitIds.push(u.id);
        tiles.push({ ...u.pos });
      }
      break;
    }
    case 'ally': {
      const revive = ability.tags.includes('revive');
      for (const id of Object.keys(state.units)) {
        const u = state.units[id];
        if (u.team !== unit.team) continue;
        if (u.downed && !(revive && u.team === 'heroes')) continue;
        if (u.id !== unit.id && !inReach(u)) continue;
        unitIds.push(u.id);
        tiles.push(u.id === unit.id ? { ...from } : { ...u.pos });
      }
      break;
    }
    case 'tile': {
      if (isShiftAbility(ability)) {
        for (const i of shiftDestinations(g, unit, from, ability).keys()) tiles.push({ x: i % g.w, y: Math.floor(i / g.w) });
      } else if (ability.area?.shape === 'line') {
        for (const t of rangeTiles) if (!(t.x === from.x && t.y === from.y)) tiles.push(t);
      } else {
        for (const t of rangeTiles) tiles.push(t);
      }
      break;
    }
  }
  return { rangeTiles, tiles, unitIds };
}

/** The other enemies a multi-shot also strikes: in range + LOS of the caster, nearest to the primary first. */
export function extraTargetsFor(content: ContentDB, state: GameState, g: Grid, unit: UnitState, from: Vec2, ability: AbilityDef, primary: UnitState): UnitState[] {
  const n = ability.extraTargets ?? 0;
  if (n <= 0) return [];
  const pool = Object.values(state.units).filter((u) => u.id !== primary.id && !u.downed && u.team !== unit.team
    && cheb(from, u.pos) <= ability.range && tileRevealed(g, u.pos.x, u.pos.y)
    && (!ability.needsLos || lineOfSight(g, from.x, from.y, u.pos.x, u.pos.y)));
  pool.sort((a, b) => cheb(a.pos, primary.pos) - cheb(b.pos, primary.pos) || (a.id < b.id ? -1 : 1));
  return pool.slice(0, n);
}

export interface ResolvedUse {
  ability: AbilityDef;
  /** aimed tile (target position, chosen tile or the caster's own tile) */
  tile: Vec2;
  /** originally chosen unit (before any guardian intercept) */
  primary?: UnitState;
  casterPath?: Vec2[];
  casterMode?: 'dash' | 'shift' | 'teleport';
}

/** Validates the *target* of an ability use. Returns an error message or the resolved use. */
export function resolveUse(content: ContentDB, state: GameState, g: Grid, unit: UnitState, ability: AbilityDef, targetId: Id | undefined, tile: Vec2 | undefined): ResolvedUse | string {
  const from = unit.pos;
  switch (ability.targeting) {
    case 'self':
      return { ability, tile: { ...from }, primary: unit };
    case 'enemy':
    case 'ally': {
      let t = targetId ? state.units[targetId] : undefined;
      if (!t && tile) t = g.occ.get(idx(g, tile.x, tile.y));
      if (!t) return 'Choose a target.';
      if (ability.targeting === 'enemy') {
        if (t.team === unit.team) return `${ability.name} must target an enemy.`;
        if (t.downed) return 'That target is already down.';
      } else {
        if (t.team !== unit.team) return `${ability.name} must target an ally.`;
        if (t.downed && !(ability.tags.includes('revive') && t.team === 'heroes')) return 'That ally is down — only a reviving ability can help.';
      }
      if (t.id !== unit.id) {
        if (!tileRevealed(g, t.pos.x, t.pos.y)) return 'Target is not visible.';
        if (cheb(from, t.pos) > ability.range) return 'Target is out of range.';
        if (ability.needsLos && !lineOfSight(g, from.x, from.y, t.pos.x, t.pos.y)) return 'No line of sight to the target.';
      } else if (ability.targeting === 'enemy') return 'Choose a target.';
      if (isDashAbility(ability)) {
        const p = dashPath(g, unit, from, t, ability.range);
        if (!p) return 'The charge needs a clear straight line to the target.';
        return { ability, tile: { ...t.pos }, primary: t, casterPath: p, casterMode: 'dash' };
      }
      return { ability, tile: { ...t.pos }, primary: t };
    }
    case 'tile': {
      if (!tile) return 'Choose a tile.';
      if (!inBounds(g, tile.x, tile.y) || !Number.isInteger(tile.x) || !Number.isInteger(tile.y)) return 'That tile is off the board.';
      const i = idx(g, tile.x, tile.y);
      if (!g.revealed[i]) return 'That tile has not been revealed.';
      if (cheb(from, tile) > ability.range) return 'That tile is out of range.';
      if (isShiftAbility(ability)) {
        const p = shiftDestinations(g, unit, from, ability).get(i);
        if (!p) return 'Cannot move there.';
        return { ability, tile: { ...tile }, casterPath: p, casterMode: ability.tags.includes('teleport') ? 'teleport' : 'shift' };
      }
      if (g.opaque[i]) return 'That tile cannot be targeted.';
      if (ability.area?.shape === 'line') {
        if (tile.x === from.x && tile.y === from.y) return 'Choose a direction.';
        return { ability, tile: { ...tile } };
      }
      if (ability.needsLos && !lineOfSight(g, from.x, from.y, tile.x, tile.y)) return 'No line of sight to that tile.';
      return { ability, tile: { ...tile } };
    }
  }
}

/** Checks whose turn it is, AP and cooldown. Returns an error message or null. */
export function abilityAvailability(content: ContentDB, state: GameState, unit: UnitState, ability: AbilityDef): string | null {
  if (state.mode !== 'combat' || !state.combat) return 'Abilities can only be used in combat.';
  if (unit.downed) return `${unitDef(content, unit).name} is down.`;
  if (state.combat.order[state.combat.turnIndex] !== unit.id) return `It is not ${unitDef(content, unit).name}'s turn.`;
  if (!unitDef(content, unit).abilities.includes(ability.id)) return `${unitDef(content, unit).name} does not know ${ability.name}.`;
  if ((unit.cooldowns[ability.id] ?? 0) > 0) return `${ability.name} is recharging (${unit.cooldowns[ability.id]}).`;
  if (unit.ap < ability.apCost) return `Not enough action points for ${ability.name}.`;
  return null;
}

// ───────────────────────────── objects & interactions ─────────────────────────────
export function objectVisible(content: ContentDB, state: GameState, g: Grid, obj: ObjectDef): boolean {
  if (obj.visibleWhen && !evalCondition(content, state, obj.visibleWhen)) return false;
  for (const t of objectFootprint(obj)) if (tileRevealed(g, t.x, t.y)) return true;
  return false;
}

export function availableInteractions(content: ContentDB, state: GameState, g: Grid, obj: ObjectDef): InteractionDef[] {
  if (!objectVisible(content, state, g, obj)) return [];
  return (obj.interactions ?? []).filter((i) => evalCondition(content, state, i.when));
}

export function adjacentToObject(obj: ObjectDef, pos: Vec2): boolean {
  for (const t of objectFootprint(obj)) if (cheb(t, pos) <= 1) return true;
  return false;
}

export function currentBoardObject(content: ContentDB, state: GameState, objectId: Id): ObjectDef | undefined {
  return content.boards[state.boardId].objects.find((o) => o.id === objectId);
}

/** Shared validation for the `interact` action. Returns an error or the interaction. */
export function resolveInteraction(content: ContentDB, state: GameState, g: Grid, unitId: Id, objectId: Id, interactionId: Id | undefined): string | { obj: ObjectDef; inter: InteractionDef | undefined; list: InteractionDef[] } {
  if (state.mode !== 'explore' && state.mode !== 'combat') return 'You cannot interact right now.';
  const unit = state.units[unitId];
  if (!unit || unit.team !== 'heroes') return 'Only heroes can interact with the world.';
  if (unit.downed) return `${unitDef(content, unit).name} is down.`;
  const obj = currentBoardObject(content, state, objectId);
  if (!obj) return `There is no "${objectId}" here.`;
  if (!objectVisible(content, state, g, obj)) return 'Nothing to interact with there.';
  if (!adjacentToObject(obj, unit.pos)) return `${unitDef(content, unit).name} is too far from ${obj.name}.`;
  const list = availableInteractions(content, state, g, obj);
  const inter = interactionId === undefined ? undefined : list.find((i) => i.id === interactionId);
  if (interactionId !== undefined && !inter) {
    return (obj.interactions ?? []).some((i) => i.id === interactionId) ? 'That is not possible right now.' : `Unknown interaction "${interactionId}".`;
  }
  if (state.mode === 'combat') {
    if (!state.combat || state.combat.order[state.combat.turnIndex] !== unit.id) return `It is not ${unitDef(content, unit).name}'s turn.`;
    const need = inter ? inter.apCost ?? 1 : list.length ? Math.min(...list.map((i) => i.apCost ?? 1)) : 1;
    if (unit.ap < need) return 'Not enough action points.';
  }
  return { obj, inter, list };
}

// ───────────────────────────── preview helpers ─────────────────────────────
export function damageRange(content: ContentDB, state: GameState, attacker: UnitState, target: UnitState, ability: AbilityDef): { min: number; max: number } | undefined {
  const d = ability.damage;
  if (!d) return undefined;
  const flat = damageFlat(attacker, target, ability);
  return {
    min: mitigate(content, state, target, diceMin(d.dice) + flat, d.type).amount,
    max: mitigate(content, state, target, diceMax(d.dice) + flat, d.type).amount,
  };
}

export { DIRS, findObject };
