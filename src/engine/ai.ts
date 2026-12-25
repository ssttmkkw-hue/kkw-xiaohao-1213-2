/**
 * Deterministic tactical AI. `chooseAIAction` returns ONE legal action for the acting unit; the caller dispatches it
 * and asks again until it gets `endTurn`. No randomness, no state mutation.
 *
 * Every archetype (UnitDef.ai) shares the same machinery — enumerate (tile, ability, target) options, score them —
 * but differs in how it values targets, where it wants to stand and which special rules it follows:
 *   skirmisher  hunts soft / wounded heroes, darts in and out, throws javelins when it cannot reach, avoids guards
 *   chief       howls when the pack is around him, otherwise wades in
 *   brute       marches at the nearest hero, raises its ward when hurt
 *   caster      keeps 3-5 tiles away, pelts the softest target, rootsteps out of melee
 *   boss        tremor on cooldown, slams what is adjacent, lances the rest, stonewards when hurt, defends its pylons
 *   knight      engages, bodyguards the frailest ally, bashes chilled foes / into walls, guards threatened neighbours
 *   mage        bursts clusters and fire-weak foes, frosts approach lanes, shields the wounded, keeps its distance
 *   ranger      marks tough targets, pierces lines, multi-shots groups, steps away from melee, likes high ground
 *   cleric      revives and heals first, fields when several are hurt, blesses the frontliner, smites (undead first)
 */
import type { AbilityDef, Action, ContentDB, GameState, Id, ItemDef, UnitDef, UnitState, Vec2 } from './types';
import { evalCondition, objectState } from './conditions';
import {
  canStop, cheb, dijkstra, dijkstraMulti, Grid, idx, inBounds, INF, lineOfSight, makeGrid, PathMap, stepCost, traceLine,
} from './grid';
import { diceAvg } from './rng';
import {
  adjacentToObject, alliesOf, attackProfile, availableInteractions, checkChance, checkModifierOf, damageFlat, dashPath,
  effStats, expectedDamage, extraTargetsFor, findInterceptor, foesOf, getStatus, hasPassive, hasStatus, hasTag, healFlat,
  isDashAbility, isShiftAbility, mitigate, shiftDestinations, tileRevealed, unitDef,
} from './rules';

/** hard cap of actions per turn before the AI is forced to end its turn */
export const AI_MAX_ACTIONS = 8;

interface Spot { x: number; y: number; i: number; cost: number }
interface Option { score: number; action: Action; spot: Spot }

interface AI {
  content: ContentDB;
  state: GameState;
  g: Grid;
  unit: UnitState;
  def: UnitDef;
  role: UnitDef['ai'];
  hero: boolean;
  foes: UnitState[];
  allies: UnitState[];
  /** allies + self */
  team: UnitState[];
  spots: Spot[];
  here: Spot;
  /** walking distance to the nearest foe from every tile */
  nearFoe: PathMap;
  /** the hero a melee monster is hunting, and walking distances from it */
  prey?: UnitState;
  preyMap?: PathMap;
  /** tiles that will hurt at the start of a hostile turn (tremor) or chill (frost) */
  hazard: Float32Array;
  posMemo: Map<number, number>;
  /** ids of foes that fight in melee */
  melee: Set<Id>;
  player?: UnitState;
  guardPoint?: Vec2;
  frail?: UnitState;
  /** boss only: the hero most likely to put out the next pylon (set once the first one has gone dark) */
  wardThreat?: Id;
  /** set for the party's best pylon-breaker: walking distance to the nearest tile beside a burning pylon */
  pylonMap?: PathMap;
}

const truthy = (v: unknown): boolean => v !== undefined && v !== false && v !== 0 && v !== '';

export function chooseAIAction(content: ContentDB, state: GameState, unitId?: Id): Action {
  if (state.mode === 'dialogue') return { type: 'dialogueAdvance' };
  if (state.mode === 'choice' && state.choice) {
    const i = state.choice.options.findIndex((o) => evalCondition(content, state, o.when));
    return { type: 'choose', index: Math.max(0, i) };
  }
  const c = state.combat;
  const id = unitId ?? (c ? c.order[c.turnIndex] : state.playerHeroId);
  const end: Action = { type: 'endTurn', unitId: id };
  const unit = state.units[id];
  if (!c || state.mode !== 'combat' || !unit || unit.downed || c.order[c.turnIndex] !== id) return end;
  if (typeof unit.flags.acts === 'number' && unit.flags.acts >= AI_MAX_ACTIONS) return end;
  const ai = build(content, state, unit);
  if (!ai.foes.length) return end;

  const opts: Option[] = [];
  for (const abId of ai.def.abilities) {
    const ab = content.abilities[abId];
    if (!ab || unit.ap < ab.apCost || (unit.cooldowns[ab.id] ?? 0) > 0) continue;
    scoreAbility(ai, ab, opts);
  }
  if (ai.hero) {
    pylonOptions(ai, opts);
    itemOptions(ai, opts);
  }
  let best: Option | undefined;
  for (const o of opts) if (!best || o.score > best.score) best = o;
  if (best) {
    if (best.spot.i !== ai.here.i) return { type: 'move', unitId: id, to: { x: best.spot.x, y: best.spot.y } };
    return best.action;
  }
  // nothing useful to do with AP: take the best position and end the turn
  let spot = ai.here;
  let score = posScore(ai, ai.here) - ai.hazard[ai.here.i];
  const base = score;
  for (const sp of ai.spots) {
    const s = posScore(ai, sp) - ai.hazard[sp.i] - 0.1 * sp.cost;
    if (s > score && s > base + 0.5) { score = s; spot = sp; }
  }
  if (spot.i !== ai.here.i) return { type: 'move', unitId: id, to: { x: spot.x, y: spot.y } };
  return end;
}

// ───────────────────────────── set-up ─────────────────────────────
function build(content: ContentDB, state: GameState, unit: UnitState): AI {
  const g = makeGrid(content, state);
  const def = unitDef(content, unit);
  const foes = foesOf(state, unit).filter((f) => tileRevealed(g, f.pos.x, f.pos.y));
  const allies = alliesOf(state, unit);
  const here: Spot = { x: unit.pos.x, y: unit.pos.y, i: idx(g, unit.pos.x, unit.pos.y), cost: 0 };
  const spots: Spot[] = [here];
  if (unit.movesLeft > 0) {
    const pm = dijkstra(g, unit.pos.x, unit.pos.y, { mover: unit, maxCost: unit.movesLeft });
    for (let i = 0; i < pm.dist.length; i++) {
      const d = pm.dist[i];
      if (d >= INF || d === 0 || d > unit.movesLeft || !canStop(g, i, unit)) continue;
      spots.push({ x: i % g.w, y: Math.floor(i / g.w), i, cost: d });
    }
  }
  const hazard = new Float32Array(g.w * g.h);
  for (const z of state.combat?.zones ?? []) {
    const owner = state.units[z.ownerId];
    const ownerTeam = owner ? owner.team : state.party.includes(z.ownerId) ? 'heroes' : 'enemies';
    if (ownerTeam === unit.team) continue;
    const w = z.kind === 'tremor' ? 25 : hasStatus(unit, 'chilled') ? 0.5 : 3;
    for (const t of z.tiles) hazard[idx(g, t.x, t.y)] = Math.max(hazard[idx(g, t.x, t.y)], w);
  }
  const ai: AI = {
    content, state, g, unit, def, role: def.ai, hero: unit.team === 'heroes', foes, allies, team: [...allies, unit], spots, here,
    nearFoe: dijkstraMulti(g, foes.map((f) => idx(g, f.pos.x, f.pos.y))), hazard, posMemo: new Map(), melee: new Set(),
  };
  for (const f of foes) {
    if (unitDef(content, f).abilities.some((id) => content.abilities[id]?.targeting === 'enemy' && content.abilities[id].range <= 1)) ai.melee.add(f.id);
  }
  if (ai.role === 'boss' && hasPassive(content, unit, 'runicWard')) {
    // once a pylon has gone dark the keeper knows what the intruders are doing, and hunts whoever is nearest the next one
    const pylons = g.board.objects.filter((o) => o.kind === 'pylon');
    const lit = pylons.filter((o) => objectState(state, o.id, state.boardId) === 'active');
    if (lit.length && lit.length < pylons.length) {
      let bestD = INF;
      for (const f of foes) {
        for (const o of lit) {
          const d = cheb(f.pos, o.pos);
          if (d < bestD) { bestD = d; ai.wardThreat = f.id; }
        }
      }
    }
  }
  if (ai.hero) {
    const pl = state.units[state.playerHeroId];
    if (pl && !pl.downed) ai.player = pl;
    // whoever is best at unbinding pylons makes that their job for the fight
    if (pylonsMatter(ai)) {
      let breaker: UnitState | undefined, bestChance = 0.5;
      for (const h of ai.team) {
        if (h.downed || h.order === 'defend' || h.order === 'stayBack') continue;
        if (unit.controller === 'ai' && h.controller !== 'ai') continue;   // companions do not volunteer the player
        const ch = pylonChance(ai, h);
        if (ch > bestChance || (ch === bestChance && breaker && state.party.indexOf(h.id) < state.party.indexOf(breaker.id))) { bestChance = ch; breaker = h; }
      }
      if (breaker && breaker.id === unit.id) {
        const starts: number[] = [];
        for (const o of g.board.objects) {
          if (o.kind !== 'pylon' || objectState(state, o.id, state.boardId) !== 'active') continue;
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
            const x = o.pos.x + dx, y = o.pos.y + dy;
            if (inBounds(g, x, y) && g.walk[idx(g, x, y)]) starts.push(idx(g, x, y));
          }
        }
        if (starts.length) ai.pylonMap = dijkstraMulti(g, starts);
      }
    }
    // the knight bodyguards whoever is frailest
    let frail: UnitState | undefined;
    for (const a of allies) if (!frail || a.hp + a.stats.armor < frail.hp + frail.stats.armor) frail = a;
    if (frail && foes.length) {
      ai.frail = frail;
      let threat = foes[0];
      for (const f of foes) if (cheb(f.pos, frail.pos) < cheb(threat.pos, frail.pos)) threat = f;
      ai.guardPoint = { x: Math.round((frail.pos.x + threat.pos.x) / 2), y: Math.round((frail.pos.y + threat.pos.y) / 2) };
    }
  } else if (foes.length && (ai.role === 'skirmisher' || ai.role === 'chief' || ai.role === 'brute' || ai.role === 'boss')) {
    const from = dijkstra(g, unit.pos.x, unit.pos.y, { mover: unit });
    let best: UnitState | undefined, bestScore = Infinity;
    for (const f of foes) {
      // walking distance to the cheapest tile next to this hero
      let d = INF;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const x = f.pos.x + dx, y = f.pos.y + dy;
        if ((dx || dy) && inBounds(g, x, y)) d = Math.min(d, from.dist[idx(g, x, y)]);
      }
      if (cheb(unit.pos, f.pos) <= 1) d = 0;
      const walk = d >= INF ? 60 + cheb(unit.pos, f.pos) : d;
      let s = walk;
      if (ai.role === 'skirmisher') s = walk * 0.8 + (10 + effStats(f).armor) + f.hp * 0.3;
      if (ai.role === 'boss') s = walk - (f.id === ai.wardThreat || nearActivePylon(ai, f.pos) ? 8 : 0) - (1 - f.hp / f.stats.maxHp) * 2;
      if (s < bestScore) { bestScore = s; best = f; }
    }
    if (best) {
      ai.prey = best;
      ai.preyMap = dijkstra(g, best.pos.x, best.pos.y);
    }
  }
  return ai;
}

/** the party knows the unbinding and something on the board is still warded by pylons */
function pylonsMatter(ai: AI): boolean {
  return truthy(ai.state.flags.knowsPylons) && ai.foes.some((f) => hasPassive(ai.content, f, 'runicWard'));
}

/** best success chance this hero has on any burning pylon */
function pylonChance(ai: AI, h: UnitState): number {
  let best = 0;
  for (const obj of ai.g.board.objects) {
    if (obj.kind !== 'pylon' || objectState(ai.state, obj.id, ai.state.boardId) !== 'active') continue;
    for (const inter of availableInteractions(ai.content, ai.state, ai.g, obj)) {
      if (inter.check) best = Math.max(best, checkChance(checkModifierOf(ai.content, h, inter.check.stat), inter.check.dc));
    }
    break;
  }
  return best;
}

function nearActivePylon(ai: AI, p: Vec2): boolean {
  for (const o of ai.g.board.objects) {
    if (o.kind === 'pylon' && objectState(ai.state, o.id, ai.state.boardId) === 'active' && adjacentToObject(o, p)) return true;
  }
  return false;
}

function seesFoeWithin(ai: AI, p: Vec2, range: number): boolean {
  for (const f of ai.foes) {
    if (cheb(p, f.pos) <= range && lineOfSight(ai.g, p.x, p.y, f.pos.x, f.pos.y)) return true;
  }
  return false;
}

/** How much this unit likes standing on a tile (hazards excluded). Higher is better. */
function posScore(ai: AI, sp: Spot): number {
  const memo = ai.posMemo.get(sp.i);
  if (memo !== undefined) return memo;
  const { unit, g, foes } = ai;
  let dF = 99;
  for (const f of foes) dF = Math.min(dF, cheb(sp, f.pos));
  const walkNear = ai.nearFoe.dist[sp.i] >= INF ? 40 : ai.nearFoe.dist[sp.i];
  // how many melee foes could be on top of this tile after their next move (ranged heroes care)
  const threats = (): number => {
    let n = 0;
    for (const f of foes) if (ai.melee.has(f.id) && cheb(sp, f.pos) <= effStats(f).move + 1) n++;
    return n;
  };
  const approach = (): number => {
    if (!ai.prey || !ai.preyMap) return 0;
    const d = ai.preyMap.dist[sp.i];
    return d >= INF ? 10 + 2 * cheb(sp, ai.prey.pos) : Math.max(0, d - 1);
  };
  let s = 0;
  switch (ai.role) {
    case 'skirmisher':
      s -= 0.6 * approach();
      if (unit.ap === 0 && dF <= 1) s -= 2;            // once its stabs are spent it skitters out of reach
      for (const f of foes) if (cheb(sp, f.pos) <= 1 && hasStatus(f, 'guarding')) s -= 3;
      break;
    case 'chief':
    case 'brute':
    case 'boss':
      s -= 0.6 * approach();
      break;
    case 'caster':
      if (dF < 3) s -= 3 * (3 - dF);
      else if (dF > 5) s -= 1.2 * (dF - 5);
      if (seesFoeWithin(ai, sp, 5)) s += 1.5;
      break;
    case 'knight':
      s -= 0.5 * Math.max(0, walkNear - 1);
      if (ai.guardPoint) s -= 0.4 * cheb(sp, ai.guardPoint);
      break;
    case 'mage': {
      if (dF < 3) s -= 4 * (3 - dF);
      s -= 1.6 * threats();
      if (seesFoeWithin(ai, sp, 6)) s += 2; else s -= 0.5 * Math.max(0, walkNear - 5);
      let dA = 99;
      for (const a of ai.allies) dA = Math.min(dA, cheb(sp, a.pos));
      if (dA < 99) s -= 0.15 * Math.max(0, dA - 3);
      break;
    }
    case 'ranger': {
      if (dF < 3) s -= 3 * (3 - dF);
      s -= 1.2 * threats();
      if (seesFoeWithin(ai, sp, 7)) s += 2; else s -= 0.5 * Math.max(0, walkNear - 6);
      const e = g.elev[sp.i];
      if (foes.some((f) => g.elev[idx(g, f.pos.x, f.pos.y)] < e && cheb(sp, f.pos) <= 7)) s += 2;   // high ground
      break;
    }
    case 'cleric': {
      if (dF < 2) s -= 3 * (2 - dF);
      s -= 1.2 * threats();
      let near = 0;
      for (const a of ai.allies) if (cheb(sp, a.pos) <= 5 && lineOfSight(g, sp.x, sp.y, a.pos.x, a.pos.y)) near++;
      s += 0.6 * near;
      if (seesFoeWithin(ai, sp, 5)) s += 1; else s -= 0.4 * Math.max(0, walkNear - 5);
      break;
    }
  }
  if (ai.pylonMap) {
    const d = ai.pylonMap.dist[sp.i];
    s -= 0.9 * (d >= INF ? 30 : d);
  }
  if (ai.hero) {
    const pl = ai.player;
    if (unit.order === 'defend' && pl && pl.id !== unit.id) s -= 3 * Math.max(0, cheb(sp, pl.pos) - 2);
    if (unit.order === 'stayBack') s -= 4 * Math.max(0, 4 - dF);
    if (unit.order === 'follow' && pl && pl.id !== unit.id) s -= 0.2 * Math.max(0, cheb(sp, pl.pos) - 6);
  }
  ai.posMemo.set(sp.i, s);
  return s;
}

/** Can the unit still step off a hazardous tile after walking to `sp`? */
function canEscape(ai: AI, sp: Spot): boolean {
  const left = ai.unit.movesLeft - sp.cost;
  if (left <= 0) return false;
  const { g } = ai;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const x = sp.x + dx, y = sp.y + dy;
      const c = stepCost(g, sp.x, sp.y, x, y);
      if (c < 0 || c > left) continue;
      const i = idx(g, x, y);
      if (ai.hazard[i] < 5 && canStop(g, i, ai.unit)) return true;
    }
  }
  return false;
}

function push(ai: AI, out: Option[], sp: Spot, value: number, apCost: number, action: Action): void {
  if (!(value > 0)) return;
  const hz = ai.hazard[sp.i];
  const haz = hz <= 0 ? 0 : hz * (canEscape(ai, sp) ? 0.1 : 1);
  out.push({ score: value / Math.max(1, apCost) + 0.3 * posScore(ai, sp) - haz - 0.12 * sp.cost, action, spot: sp });
}

// ───────────────────────────── target values ─────────────────────────────
function prio(ai: AI, t: UnitState): number {
  const { unit } = ai;
  let w = 1 + 0.4 * (1 - t.hp / t.stats.maxHp);
  if (ai.hero) {
    if (ai.role === 'cleric' && hasTag(ai.content, t, 'undead')) w *= 1.3;
    if (ai.role === 'mage' && hasStatus(t, 'marked')) w *= 1.25;
    if (ai.role === 'knight' && ai.frail && cheb(t.pos, ai.frail.pos) <= 2) w *= 1.3;
    if (unit.order === 'focus' && unit.focusTargetId === t.id) w *= 3;
    if (unit.order === 'defend' && ai.player && cheb(t.pos, ai.player.pos) <= 2) w *= 1.6;
  } else {
    if (ai.role === 'skirmisher' || ai.role === 'caster') w += Math.max(0, 16 - (10 + effStats(t).armor)) * 0.08;
    if (ai.role === 'boss' && (t.id === ai.wardThreat || nearActivePylon(ai, t.pos))) w *= 1.8;   // it defends its threads
  }
  return w;
}

function simulateKnock(ai: AI, from: Vec2, t: UnitState, distance: number): 'wall' | 'unit' | null {
  const { g } = ai;
  const dx = Math.sign(t.pos.x - from.x), dy = Math.sign(t.pos.y - from.y);
  if (!dx && !dy) return null;
  let x = t.pos.x, y = t.pos.y;
  for (let s = 0; s < distance; s++) {
    const nx = x + dx, ny = y + dy;
    if (!inBounds(g, nx, ny) || !g.walk[idx(g, nx, ny)] || Math.abs(g.elev[idx(g, nx, ny)] - g.elev[idx(g, x, y)]) > 1) return 'wall';
    const occ = g.occ.get(idx(g, nx, ny));
    if (occ && occ.id !== t.id && occ.id !== ai.unit.id) return 'unit';
    x = nx; y = ny;
  }
  return null;
}

/** Value of a single-target attack (plus any extra targets) made from `sp`. */
function strikeValue(ai: AI, ab: AbilityDef, sp: Spot, target: UnitState): number {
  const { content, state, g, unit } = ai;
  const guard = findInterceptor(state, unit, target, ab);
  const t = guard ?? target;
  const p = attackProfile(g, unit, sp, t, ab);
  const ev = expectedDamage(content, state, g, unit, sp, t, ab);
  let v = ev * prio(ai, t) * (guard ? 0.8 : 1);
  const hitDmg = ab.damage ? mitigate(content, state, t, diceAvg(ab.damage.dice) + damageFlat(unit, t, ab), ab.damage.type).amount : 0;
  const shield = getStatus(t, 'shielded')?.potency ?? 0;
  if (hitDmg >= t.hp + shield) v += p.hit * 4;
  if (ab.extraTargets) {
    const extras = extraTargetsFor(content, state, g, unit, sp, ab, target);
    for (const e of extras) v += expectedDamage(content, state, g, unit, sp, e, ab) * prio(ai, e);
    if (!extras.length) v *= 0.5;
  }
  for (const e of ab.effects) {
    if (e.type === 'status' && e.to === 'target' && !hasStatus(t, e.status)) {
      if (e.status === 'marked' && t.hp > hitDmg && ai.allies.length) v += p.hit * (1.5 + Math.min(4, t.hp / 8));
      else if (e.status === 'slowed') v += p.hit * 1.2;
      else if (e.status === 'burning') v += p.hit * 2;
    } else if (e.type === 'knockback') {
      if (hasTag(content, t, 'boss')) {
        if (hasStatus(t, 'chilled') && ab.tags.includes('shatter')) v += p.hit * 6;   // cracks the core open
      } else {
        const hit = simulateKnock(ai, sp, t, e.distance);
        if (hit) v += p.hit * (diceAvg(e.collideDice) * (unitDef(content, t).resist?.crush ?? 1) + (hit === 'unit' ? 1.5 : 0));
        if (hasStatus(t, 'chilled') && (hit || ab.tags.includes('shatter'))) v += p.hit * 7;
        else if (!hit) v += 0.3;
      }
    }
  }
  if (ab.range > 1 && (ai.role === 'skirmisher' || ai.role === 'chief' || ai.role === 'brute')) v *= 0.75;   // melee at heart
  if (ai.role === 'skirmisher' && ab.range <= 1 && ai.allies.some((a) => cheb(a.pos, t.pos) <= 1)) v += 1.2;   // flank
  return v;
}

// ───────────────────────────── ability shapes ─────────────────────────────
function scoreAbility(ai: AI, ab: AbilityDef, out: Option[]): void {
  switch (ab.targeting) {
    case 'enemy': scoreStrike(ai, ab, out); break;
    case 'tile':
      if (isShiftAbility(ab)) scoreShift(ai, ab, out);
      else if (ab.area?.shape === 'line') scoreLine(ai, ab, out);
      else scoreBurst(ai, ab, out);
      break;
    case 'ally': scoreAlly(ai, ab, out); break;
    case 'self': scoreSelf(ai, ab, out); break;
  }
}

function scoreStrike(ai: AI, ab: AbilityDef, out: Option[]): void {
  const { g, unit } = ai;
  const dash = isDashAbility(ab);
  for (const sp of dash ? [ai.here] : ai.spots) {
    for (const t of ai.foes) {
      const d = cheb(sp, t.pos);
      if (d > ab.range || d === 0) continue;
      if (ab.needsLos && !lineOfSight(g, sp.x, sp.y, t.pos.x, t.pos.y)) continue;
      let v: number;
      if (dash) {
        const path = dashPath(g, unit, sp, t, ab.range);
        if (!path) continue;
        const end: Spot = path.length ? { x: path[path.length - 1].x, y: path[path.length - 1].y, i: idx(g, path[path.length - 1].x, path[path.length - 1].y), cost: 0 } : sp;
        v = strikeValue(ai, ab, end, t);
        // a charge is for closing the gap: walking up and striking twice is better when that is possible
        const walkable = ai.spots.some((s) => cheb(s, t.pos) <= 1);
        v = walkable ? v * 0.6 : v + 2;
      } else {
        v = strikeValue(ai, ab, sp, t);
      }
      push(ai, out, sp, v, ab.apCost, { type: 'ability', unitId: unit.id, abilityId: ab.id, targetId: t.id });
    }
  }
}

function scoreBurst(ai: AI, ab: AbilityDef, out: Option[]): void {
  const { content, state, g, unit, foes } = ai;
  const r = ab.area?.radius ?? 0;
  const zone = ab.effects.some((e) => e.type === 'zone');
  const centres = new Map<number, number>();
  for (const f of foes) {
    for (let y = f.pos.y - r; y <= f.pos.y + r; y++) {
      for (let x = f.pos.x - r; x <= f.pos.x + r; x++) {
        if (!inBounds(g, x, y)) continue;
        const i = idx(g, x, y);
        if (centres.has(i) || !g.revealed[i] || g.opaque[i]) continue;
        const victims = foes.filter((v) => cheb(v.pos, { x, y }) <= r);
        let value = 0;
        let special = false;
        for (const v of victims) {
          const ev = expectedDamage(content, state, g, unit, unit.pos, v, ab);
          value += ev * prio(ai, v);
          const mult = ab.damage ? unitDef(content, v).resist?.[ab.damage.type] ?? 1 : 1;
          if (mult > 1) special = true;
          for (const e of ab.effects) {
            if (e.type !== 'status' || e.to !== 'target') continue;
            if (e.status === 'burning' && !hasStatus(v, 'burning')) value += 2.5 * mult;
            if (e.status === 'chilled') {
              const engaged = ai.team.some((a) => cheb(a.pos, v.pos) <= 1);
              const melee = unitDef(content, v).abilities.every((id) => (content.abilities[id]?.range ?? 0) <= 1 || content.abilities[id]?.targeting === 'self') || hasTag(content, v, 'boss');
              if (hasStatus(v, 'chilled')) value += 0.3;
              else if (hasTag(content, v, 'boss')) { value += 3.5; special = true; }
              else if (melee && !engaged) { value += 3; special = true; }   // an approach lane
              else value += 1;
            }
          }
        }
        // only worth the action on a cluster, or on a foe that really hates it
        if (victims.length < 2 && !special) value = 0;
        if (zone && victims.length < 2 && !special) value = 0;
        centres.set(i, value);
      }
    }
  }
  const ranked = [...centres.entries()].filter((e) => e[1] > 0).sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 6);
  for (const [i, value] of ranked) {
    const tile = { x: i % g.w, y: Math.floor(i / g.w) };
    for (const sp of ai.spots) {
      if (cheb(sp, tile) > ab.range) continue;
      if (ab.needsLos && !lineOfSight(g, sp.x, sp.y, tile.x, tile.y)) continue;
      push(ai, out, sp, value, ab.apCost, { type: 'ability', unitId: unit.id, abilityId: ab.id, tile });
    }
  }
}

function scoreLine(ai: AI, ab: AbilityDef, out: Option[]): void {
  const { content, state, g, unit, foes } = ai;
  const len = ab.area?.radius ?? ab.range;
  for (const sp of ai.spots) {
    for (const t of foes) {
      const d = cheb(sp, t.pos);
      if (d === 0 || d > ab.range) continue;
      const tiles = traceLine(g, sp, t.pos, len);
      const victims = foes.filter((f) => tiles.some((p) => p.x === f.pos.x && p.y === f.pos.y));
      if (victims.length < 2) continue;
      let v = 0;
      for (const f of victims) v += expectedDamage(content, state, g, unit, sp, f, ab) * prio(ai, f);
      push(ai, out, sp, v, ab.apCost, { type: 'ability', unitId: unit.id, abilityId: ab.id, tile: { x: t.pos.x, y: t.pos.y } });
    }
  }
}

function scoreShift(ai: AI, ab: AbilityDef, out: Option[]): void {
  const { g, unit, foes } = ai;
  if (!foes.some((f) => cheb(unit.pos, f.pos) <= 1)) return;   // only to slip out of melee
  const cur = posScore(ai, ai.here) - ai.hazard[ai.here.i];
  let best = -1, bestS = -Infinity;
  for (const i of shiftDestinations(g, unit, unit.pos, ab).keys()) {
    const s = posScore(ai, { x: i % g.w, y: Math.floor(i / g.w), i, cost: 0 }) - ai.hazard[i];
    if (s > bestS || (s === bestS && i < best)) { bestS = s; best = i; }
  }
  if (best < 0 || bestS - cur <= 0.5) return;
  const value = (ai.role === 'caster' ? 6 : 4) + Math.min(4, (bestS - cur) * 0.5);
  push(ai, out, ai.here, value, ab.apCost, { type: 'ability', unitId: unit.id, abilityId: ab.id, tile: { x: best % g.w, y: Math.floor(best / g.w) } });
}

function healThreshold(ai: AI): number { return ai.unit.order === 'healFirst' ? 0.75 : 0.5; }

function someoneNeedsHealing(ai: AI): boolean {
  const th = healThreshold(ai);
  for (const u of Object.values(ai.state.units)) {
    if (u.team !== ai.unit.team) continue;
    if (u.downed ? u.team === 'heroes' : u.hp / u.stats.maxHp < th) return true;
  }
  return false;
}

function scoreAlly(ai: AI, ab: AbilityDef, out: Option[]): void {
  const { state, g, unit, foes } = ai;
  const revive = ab.tags.includes('revive');
  const th = healThreshold(ai);
  for (const t of Object.values(state.units)) {
    if (t.team !== unit.team) continue;
    if (t.downed && !(revive && t.team === 'heroes')) continue;
    const ratio = t.hp / t.stats.maxHp;
    let v = 0;
    if (ab.heal) {
      if (t.downed) v = 16;
      else if (ratio < th) v = Math.min(diceAvg(ab.heal.dice) + healFlat(unit, ab), t.stats.maxHp - t.hp) * (1.2 + (1 - ratio));
    } else {
      for (const e of ab.effects) {
        if (e.type !== 'status' || e.to !== 'target' || t.downed || hasStatus(t, e.status)) continue;
        const threatened = foes.some((f) => cheb(f.pos, t.pos) <= 6);
        if (e.status === 'shielded') {
          if (ratio < 0.5 && threatened) v = 6 + 6 * (1 - ratio);
        } else if (e.status === 'blessed') {
          // on the frontliner, when nobody needs healing
          if (someoneNeedsHealing(ai) || !threatened) continue;
          let front = ai.team[0];
          for (const a of ai.team) {
            if (unitDef(ai.content, a).ai === 'knight') { front = a; break; }
            if (ai.nearFoe.dist[idx(g, a.pos.x, a.pos.y)] < ai.nearFoe.dist[idx(g, front.pos.x, front.pos.y)]) front = a;
          }
          if (front.id === t.id) v = 5;
        } else {
          v = 3;
        }
      }
    }
    if (v <= 0) continue;
    const action: Action = { type: 'ability', unitId: unit.id, abilityId: ab.id, targetId: t.id };
    if (t.id === unit.id) { push(ai, out, ai.here, v, ab.apCost, action); continue; }
    for (const sp of ai.spots) {
      if (cheb(sp, t.pos) > ab.range) continue;
      if (ab.needsLos && !lineOfSight(g, sp.x, sp.y, t.pos.x, t.pos.y)) continue;
      push(ai, out, sp, v, ab.apCost, action);
    }
  }
}

function scoreSelf(ai: AI, ab: AbilityDef, out: Option[]): void {
  const { unit, foes } = ai;
  const action: Action = { type: 'ability', unitId: unit.id, abilityId: ab.id };
  const dF = foes.reduce((m, f) => Math.min(m, cheb(unit.pos, f.pos)), 99);
  if (ab.area?.shape === 'self') {
    const r = ab.area.radius;
    if (ab.heal) {
      // restorative field: worth it when at least two nearby allies are hurt
      const amount = diceAvg(ab.heal.dice) + healFlat(unit, ab);
      const cleanse = ab.effects.find((e) => e.type === 'cleanse');
      for (const sp of ai.spots) {
        let n = 0, v = 0;
        for (const a of ai.team) {
          const pos = a.id === unit.id ? sp : a.pos;
          if (cheb(sp, pos) > r) continue;
          const missing = a.stats.maxHp - a.hp;
          if (missing >= 4) { n++; v += Math.min(amount, missing); }
          if (cleanse && cleanse.type === 'cleanse') for (const s of cleanse.statuses) if (hasStatus(a, s)) v += 1.5;
        }
        if (n >= 2) push(ai, out, sp, v, ab.apCost, action);
      }
      return;
    }
    // a rallying howl: only with the pack around and a fight at hand
    const buff = ab.effects.find((e) => e.type === 'status' && e.to === 'target');
    if (buff && buff.type === 'status') {
      const n = ai.allies.filter((a) => cheb(a.pos, unit.pos) <= r && !hasStatus(a, buff.status)).length;
      if (n >= 2 && dF <= 8) push(ai, out, ai.here, 6 + 1.5 * n, ab.apCost, action);
    }
    return;
  }
  for (const e of ab.effects) {
    if (e.type === 'telegraph') {
      // the boss's signature: always, as soon as it is off cooldown and heroes are near
      if (dF <= 6) push(ai, out, ai.here, 40, ab.apCost, action);
    } else if (e.type === 'status' && e.to === 'self' && !hasStatus(unit, e.status)) {
      if (e.status === 'shielded') {
        if (unit.hp < unit.stats.maxHp * 0.6) push(ai, out, ai.here, 25, ab.apCost, action);
      } else if (e.status === 'guarding') {
        if (ai.role === 'knight') {
          // stand next to threatened allies and take their blows
          for (const sp of ai.spots) {
            let v = 0;
            for (const a of ai.allies) {
              if (cheb(sp, a.pos) > 1 || !foes.some((f) => cheb(f.pos, a.pos) <= 6)) continue;
              v += 1.5 + (a.hp < a.stats.maxHp * 0.5 ? 1.5 : 0);
            }
            if (v > 0) push(ai, out, sp, 3 + v, ab.apCost, action);
          }
        } else if (unit.hp <= unit.stats.maxHp * 0.5 && dF <= 2) {
          push(ai, out, ai.here, 5, ab.apCost, action);     // hurt: shield up
        }
      } else {
        push(ai, out, ai.here, 2, ab.apCost, action);
      }
    }
  }
}

// ───────────────────────────── heroes: pylons & items ─────────────────────────────
function pylonOptions(ai: AI, out: Option[]): void {
  const { content, state, g, unit } = ai;
  if (!pylonsMatter(ai)) return;
  for (const obj of g.board.objects) {
    if (obj.kind !== 'pylon' || objectState(state, obj.id, state.boardId) !== 'active') continue;
    let best: { id: Id; chance: number; ap: number } | undefined;
    for (const inter of availableInteractions(content, state, g, obj)) {
      if (!inter.check) continue;
      const ap = inter.apCost ?? 1;
      if (ap > unit.ap) continue;
      const chance = checkChance(checkModifierOf(content, unit, inter.check.stat), inter.check.dc);
      if (!best || chance > best.chance) best = { id: inter.id, chance, ap };
    }
    if (!best || best.chance < 0.5) continue;
    for (const sp of ai.spots) {
      if (!adjacentToObject(obj, sp)) continue;
      push(ai, out, sp, (5 + 9 * best.chance) * best.ap, best.ap, { type: 'interact', unitId: unit.id, objectId: obj.id, interactionId: best.id });
    }
  }
}

const RARITY: Record<ItemDef['rarity'], number> = { common: 0, uncommon: 1, rare: 2, relic: 3 };

function itemOptions(ai: AI, out: Option[]): void {
  const { content, state, unit } = ai;
  const healers = state.inventory
    .map((e) => content.items[e.item])
    .filter((it): it is ItemDef => !!it && !!it.use && it.use.target === 'ally' && it.use.apCost <= unit.ap && it.use.effects.some((e) => e.type === 'heal'))
    .sort((a, b) => RARITY[a.rarity] - RARITY[b.rarity] || (a.id < b.id ? -1 : 1));
  if (!healers.length) return;
  for (const t of Object.values(state.units)) {
    if (t.team !== unit.team) continue;
    const ratio = t.hp / t.stats.maxHp;
    let v = 0;
    // companions only dip into the shared satchel when ordered to ("Heal first")
    if (unit.order !== 'healFirst') continue;
    if (t.downed) v = 13;                                          // get them back up
    else if (ratio < 0.4) v = 10;
    if (v <= 0) continue;
    const item = healers.find((it) => !t.downed || it.use!.effects.some((e) => e.type === 'heal' && e.revive));
    if (!item) continue;
    const use = item.use!;
    const action: Action = { type: 'useItem', unitId: unit.id, itemId: item.id, targetId: t.id };
    if (t.id === unit.id) { push(ai, out, ai.here, v * use.apCost, use.apCost, action); continue; }
    for (const sp of ai.spots) {
      if (cheb(sp, t.pos) > use.range) continue;
      push(ai, out, sp, v * use.apCost, use.apCost, action);
    }
  }
}
