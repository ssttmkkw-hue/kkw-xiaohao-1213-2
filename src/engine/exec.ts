/**
 * The executor: everything that MUTATES GameState lives here. Entry points are `createGame` and `dispatch`.
 * Rule maths / queries are in rules.ts, geometry in grid.ts.
 */
import type {
  AbilityDef, AbilityEffect, Action, CheckStat, ContentDB, DamageType, DispatchResult, Effect, EncounterDef, GameEvent,
  GameState, Id, InteractionDef, ItemDef, ObjectDef, RollResult, StatusId, StatusInstance, TargetResult, TriggerDef,
  TriggerWhen, UnitSelector, UnitState, Vec2, ZoneState, DieResult, LogEntry,
} from './types';
import { evalCondition, itemQty, objectState } from './conditions';
import {
  bfsSteps, cheb, canStop, dijkstra, DIRS, facingFromDelta, findObject, Grid, idx, inBounds, INF, makeGrid, pathFrom,
  refreshOcc, stepCost,
} from './grid';
import { rollDice, rollDie, seedRng, sumDice } from './rng';
import {
  abilityAreaTiles, abilityAvailability, attackProfile, checkModifierOf, checkModifiers, damageFlat, effStats,
  extraTargetsFor, findInterceptor, getStatus, hasPassive, hasStatus, hasTag, healFlat, heroes, isShiftAbility, mitigate,
  resolveInteraction, resolveNatural, resolveUse, ResolvedUse, standingHeroes, unitDef, unitsInArea,
} from './rules';
import { ORDERS, validateEffects, validateGmSituation } from './validate';

export const SAVE_VERSION = 1;
const LOG_CAP = 300;
/** hp a reassembled skeleton rises with */
const REASSEMBLE_HP = 6;
const PHASE_TEXT = "The Sentinel's core blazes — stone plates grind apart!";

interface Ctx {
  content: ContentDB;
  state: GameState;
  events: GameEvent[];
  /** effect lists to run once the current list has finished (combat victory scripts) */
  after: { effects: Effect[]; actor?: Id }[];
  /** the unit whose turn it was has been removed; the slot at turnIndex now holds a unit that has not started its turn */
  orphaned: boolean;
}

function newCtx(content: ContentDB, state: GameState): Ctx {
  return { content, state, events: [], after: [], orphaned: false };
}

function emit(ctx: Ctx, ev: GameEvent): void {
  ctx.state.eventSeq++;
  ctx.events.push(ev);
}

function log(ctx: Ctx, kind: LogEntry['kind'], text: string): void {
  const s = ctx.state;
  const seq = (s.log.length ? s.log[s.log.length - 1].seq : 0) + 1;
  const entry: LogEntry = { seq, kind, text, ev: s.eventSeq };
  if (s.combat && s.combat.round > 0) entry.round = s.combat.round;
  s.log.push(entry);
  if (s.log.length > LOG_CAP) s.log.splice(0, s.log.length - LOG_CAP);
}

const nm = (ctx: Ctx, u: UnitState): string => unitDef(ctx.content, u).name;
const statKey = (u: UnitState): Id => (u.team === 'heroes' ? u.id : u.defId);
const bump = (rec: Record<Id, number>, key: Id, n: number): void => { rec[key] = (rec[key] ?? 0) + n; };
const alive = (ctx: Ctx, u: UnitState): boolean => ctx.state.units[u.id] === u && !u.downed;
const copy = (p: Vec2): Vec2 => ({ x: p.x, y: p.y });

function blocked(state: GameState): boolean {
  return state.mode === 'dialogue' || state.mode === 'choice' || state.mode === 'ended';
}

// ───────────────────────────── statuses ─────────────────────────────
function removeStatus(unit: UnitState, id: StatusId): boolean {
  const i = unit.statuses.findIndex((s) => s.id === id);
  if (i < 0) return false;
  unit.statuses.splice(i, 1);
  return true;
}

function applyStatus(ctx: Ctx, unit: UnitState, id: StatusId, duration: number, potency: number | undefined, sourceId: Id | undefined): { applied?: StatusInstance; removed: StatusId[] } {
  const removed: StatusId[] = [];
  if (unit.downed || !ctx.state.units[unit.id]) return { removed };
  if (id === 'stunned' && hasTag(ctx.content, unit, 'boss')) { id = 'exposed'; duration = 1; }
  const def = ctx.content.statuses[id];
  for (const c of def?.cancels ?? []) if (removeStatus(unit, c)) removed.push(c);
  const pot = potency ?? (id === 'burning' ? 2 : 0);
  let inst = getStatus(unit, id);
  if (inst) {
    inst.duration = Math.max(inst.duration, duration);
    inst.potency = Math.max(inst.potency, pot);
  } else {
    inst = { id, duration, potency: pot };
    unit.statuses.push(inst);
  }
  if (sourceId) inst.sourceId = sourceId;
  return { applied: { ...inst }, removed };
}

/** apply + emit statusApplied / statusExpired (for sources that are not reported through a TargetResult) */
function applyStatusEv(ctx: Ctx, unit: UnitState, id: StatusId, duration: number, potency: number | undefined, sourceId: Id | undefined): void {
  const r = applyStatus(ctx, unit, id, duration, potency, sourceId);
  for (const rem of r.removed) emit(ctx, { type: 'statusExpired', unitId: unit.id, status: rem });
  if (r.applied) emit(ctx, { type: 'statusApplied', unitId: unit.id, status: r.applied });
}

// ───────────────────────────── damage / healing ─────────────────────────────
interface DamageOutcome { damage: number; absorbed: number; affinity: -1 | 0 | 1; downed: boolean; removed: StatusId[]; notes: string[] }

function dealDamage(ctx: Ctx, target: UnitState, raw: number, type: DamageType, sourceId: Id | undefined, nonLethal = false): DamageOutcome {
  const { content, state } = ctx;
  const out: DamageOutcome = { damage: 0, absorbed: 0, affinity: 0, downed: false, removed: [], notes: [] };
  if (raw <= 0 || !alive(ctx, target)) return out;
  const m = mitigate(content, state, target, raw, type);
  out.affinity = m.mult > 1 ? -1 : m.mult < 1 || m.ward > 0 ? 1 : 0;
  if (m.ward > 0) out.notes.push('ward');
  let amount = m.amount;
  const shield = getStatus(target, 'shielded');
  if (shield && shield.potency > 0) {
    const a = Math.min(shield.potency, amount);
    shield.potency -= a;
    amount -= a;
    out.absorbed = a;
    if (shield.potency <= 0) { removeStatus(target, 'shielded'); out.removed.push('shielded'); }
  }
  if (nonLethal) amount = Math.min(amount, Math.max(0, target.hp - 1));
  amount = Math.min(amount, target.hp);
  target.hp -= amount;
  out.damage = amount;
  if (amount > 0) {
    bump(state.stats.damageTaken, statKey(target), amount);
    const src = sourceId ? state.units[sourceId] : undefined;
    if (src) bump(state.stats.damageDealt, statKey(src), amount);
  }
  if (target.hp <= 0) {
    out.downed = true;
    const note = downUnit(ctx, target, sourceId, type);
    if (note) out.notes.push(note);
  } else if (hasPassive(content, target, 'phases') && !target.flags.phase && target.hp * 2 <= target.stats.maxHp) {
    target.flags.phase = 2;
    target.stats.move += 1;
    emit(ctx, { type: 'phase', unitId: target.id, phase: 2, text: PHASE_TEXT });
    applyStatusEv(ctx, target, 'shielded', 3, 10, target.id);
    log(ctx, 'combat', PHASE_TEXT);
  }
  return out;
}

function downUnit(ctx: Ctx, unit: UnitState, killerId: Id | undefined, type: DamageType): string | undefined {
  const { content, state } = ctx;
  unit.hp = 0;
  const ev: Extract<GameEvent, { type: 'unitDowned' }> = { type: 'unitDowned', unitId: unit.id };
  if (killerId) ev.killerId = killerId;
  if (unit.team === 'heroes') {
    unit.downed = true;
    unit.statuses = [];
    unit.ap = 0;
    unit.movesLeft = 0;
    state.stats.timesDowned++;
    emit(ctx, ev);
    log(ctx, 'combat', `${nm(ctx, unit)} falls!`);
    return undefined;
  }
  if (hasPassive(content, unit, 'reassemble') && !unit.flags.reassembled && type !== 'radiant' && type !== 'crush' && type !== 'fire') {
    unit.downed = true;
    unit.statuses = [];
    unit.ap = 0;
    unit.movesLeft = 0;
    emit(ctx, ev);
    log(ctx, 'combat', `${nm(ctx, unit)} collapses in a heap of bones… which begin to stir.`);
    return 'reassemble';
  }
  const killer = killerId ? state.units[killerId] : undefined;
  if (killer) bump(state.stats.kills, statKey(killer), 1);
  emit(ctx, ev);
  log(ctx, 'combat', `${nm(ctx, unit)} is destroyed.`);
  removeUnit(ctx, unit);
  return undefined;
}

function removeUnit(ctx: Ctx, unit: UnitState): void {
  const { state } = ctx;
  delete state.units[unit.id];
  emit(ctx, { type: 'unitRemoved', unitId: unit.id });
  for (const h of heroes(state)) if (h.focusTargetId === unit.id) delete h.focusTargetId;
  const c = state.combat;
  if (!c) return;
  const i = c.order.indexOf(unit.id);
  if (i >= 0) {
    c.order.splice(i, 1);
    if (i < c.turnIndex) c.turnIndex--;
    else if (i === c.turnIndex) ctx.orphaned = true;
  }
  for (let z = c.zones.length - 1; z >= 0; z--) {
    if (c.zones[z].ownerId === unit.id && c.zones[z].payload) {
      emit(ctx, { type: 'zoneExpired', zoneId: c.zones[z].id });
      c.zones.splice(z, 1);
    }
  }
}

function healUnit(ctx: Ctx, target: UnitState, amount: number, allowRevive: boolean, sourceId: Id | undefined): { healed: number; revived: boolean } {
  const { state } = ctx;
  if (!state.units[target.id] || amount <= 0) return { healed: 0, revived: false };
  const before = target.hp;
  let revived = false;
  if (target.downed) {
    if (!allowRevive || target.team !== 'heroes') return { healed: 0, revived: false };
    target.downed = false;
    target.hp = Math.min(target.stats.maxHp, Math.max(1, amount));
    revived = true;
    emit(ctx, { type: 'unitRevived', unitId: target.id, hp: target.hp });
    log(ctx, 'combat', `${nm(ctx, target)} is back on their feet.`);
  } else {
    target.hp = Math.min(target.stats.maxHp, target.hp + amount);
  }
  const healed = target.hp - before;
  const src = sourceId ? state.units[sourceId] : undefined;
  if (src && healed > 0) bump(state.stats.healingDone, statKey(src), healed);
  return { healed, revived };
}

function blankResult(unitId: Id): TargetResult {
  return { unitId, hit: true, crit: false, damage: 0, absorbed: 0, affinity: 0, healed: 0, revived: false, statusesApplied: [], statusesRemoved: [], downed: false, notes: [] };
}

function mergeDamage(res: TargetResult, d: DamageOutcome): void {
  res.damage += d.damage;
  res.absorbed += d.absorbed;
  if (d.affinity !== 0) res.affinity = d.affinity;
  for (const r of d.removed) if (!res.statusesRemoved.includes(r)) res.statusesRemoved.push(r);
  for (const n of d.notes) if (!res.notes.includes(n)) res.notes.push(n);
  if (d.downed) res.downed = true;
}

// ───────────────────────────── rolls ─────────────────────────────
function makeRoll(ctx: Ctx, kind: RollResult['kind'], label: string, roller: UnitState | undefined, natural: number, mods: { label: string; value: number }[], extra: DieResult[]): RollResult {
  const s = ctx.state;
  const modifier = mods.reduce((a, m) => a + m.value, 0);
  const roll: RollResult = { id: ++s.rollSeq, kind, label, natural, modifier, modifiers: mods, total: natural + modifier, crit: false, fumble: false, extra };
  if (roller) roll.rollerId = roller.id;
  s.stats.rolls++;
  return roll;
}

function rollCheck(ctx: Ctx, unit: UnitState, stat: CheckStat, dc: number, label: string): boolean {
  const { content, state } = ctx;
  const natural = rollDie(state, 20);
  const roll = makeRoll(ctx, 'check', label, unit, natural, checkModifiers(content, unit, stat), []);
  roll.target = dc;
  roll.crit = natural === 20;
  roll.fumble = natural === 1;
  roll.success = natural === 20 || (natural !== 1 && roll.total >= dc);
  if (roll.crit) state.stats.crits++;
  if (roll.fumble) state.stats.fumbles++;
  if (roll.success) state.stats.checksPassed++; else state.stats.checksFailed++;
  emit(ctx, { type: 'check', unitId: unit.id, roll, label });
  log(ctx, 'roll', `${nm(ctx, unit)} — ${label}: ${natural}${roll.modifier >= 0 ? '+' : ''}${roll.modifier} = ${roll.total} vs DC ${dc} — ${roll.success ? 'success' : 'failure'}.`);
  return roll.success;
}

// ───────────────────────────── zones & positions ─────────────────────────────
function zoneHostileTo(state: GameState, z: ZoneState, unit: UnitState): boolean {
  const owner = state.units[z.ownerId];
  const ownerTeam = owner ? owner.team : state.party.includes(z.ownerId) ? 'heroes' : 'enemies';
  return ownerTeam !== unit.team;
}

function inZone(z: ZoneState, p: Vec2): boolean {
  for (const t of z.tiles) if (t.x === p.x && t.y === p.y) return true;
  return false;
}

/** Chill a unit standing in a hostile frost zone. Returns true when it was newly chilled. */
function frostCheck(ctx: Ctx, unit: UnitState): boolean {
  const c = ctx.state.combat;
  if (!c || !alive(ctx, unit)) return false;
  for (const z of c.zones) {
    if (z.kind !== 'frost' || !inZone(z, unit.pos) || !zoneHostileTo(ctx.state, z, unit)) continue;
    const had = hasStatus(unit, 'chilled');
    const r = applyStatus(ctx, unit, 'chilled', 1, 0, z.ownerId);
    if (!had && r.applied) {
      for (const rem of r.removed) emit(ctx, { type: 'statusExpired', unitId: unit.id, status: rem });
      emit(ctx, { type: 'statusApplied', unitId: unit.id, status: r.applied });
    }
    return !had;
  }
  return false;
}

function place(unit: UnitState, to: Vec2, from?: Vec2): void {
  const f = from ?? unit.pos;
  if (f.x !== to.x || f.y !== to.y) unit.facing = facingFromDelta(to.x - f.x, to.y - f.y, unit.facing);
  unit.pos = { x: to.x, y: to.y };
}

function face(unit: UnitState, at: Vec2): void {
  if (at.x !== unit.pos.x || at.y !== unit.pos.y) unit.facing = facingFromDelta(at.x - unit.pos.x, at.y - unit.pos.y, unit.facing);
}

/** nearest tile to `pos` that is walkable, revealed and unoccupied (scan by growing Chebyshev rings) */
function nearestFree(g: Grid, pos: Vec2, taken?: Set<number>): Vec2 | null {
  for (let r = 0; r <= Math.max(g.w, g.h); r++) {
    for (let y = pos.y - r; y <= pos.y + r; y++) {
      for (let x = pos.x - r; x <= pos.x + r; x++) {
        if (Math.max(Math.abs(x - pos.x), Math.abs(y - pos.y)) !== r || !inBounds(g, x, y)) continue;
        const i = idx(g, x, y);
        if (g.walk[i] && !g.occ.has(i) && !taken?.has(i)) return { x, y };
      }
    }
  }
  return null;
}

// ───────────────────────────── abilities ─────────────────────────────
function bumpActs(unit: UnitState): void {
  unit.flags.acts = (typeof unit.flags.acts === 'number' ? unit.flags.acts : 0) + 1;
}

function execAbility(ctx: Ctx, unit: UnitState, use: ResolvedUse): void {
  const { content, state } = ctx;
  const ab = use.ability;
  unit.ap -= ab.apCost;
  if (ab.cooldown > 0) unit.cooldowns[ab.id] = ab.cooldown;
  bumpActs(unit);

  // everything that happens *because* of the ability is played back after the ability event itself
  const saved = ctx.events;
  ctx.events = [];
  const logMark = state.log.length ? state.log[state.log.length - 1].seq : -1;

  let casterPath: Vec2[] | undefined;
  if (use.casterPath) {
    casterPath = use.casterPath.map(copy);
    if (casterPath.length) {
      const last = casterPath[casterPath.length - 1];
      const before = casterPath.length > 1 ? casterPath[casterPath.length - 2] : unit.pos;
      place(unit, last, before);
      frostCheck(ctx, unit);
    }
  }
  const g = makeGrid(content, state);
  const from = unit.pos;
  const shift = isShiftAbility(ab);
  const area = shift ? [copy(use.tile)] : abilityAreaTiles(g, ab, from, use.tile);
  if (!shift) face(unit, use.tile);

  // ── who is affected ──
  let targets: UnitState[] = [];
  let interceptedFor: Id | undefined;
  if (ab.targeting === 'enemy' || ab.targeting === 'ally') {
    let t = use.primary!;
    const extras = extraTargetsFor(content, state, g, unit, from, ab, t);
    if (ab.targeting === 'enemy') {
      const guard = findInterceptor(state, unit, t, ab);
      if (guard) { interceptedFor = t.id; t = guard; }
    }
    targets = [t, ...extras];
  } else if (ab.area) {
    targets = unitsInArea(state, unit, ab, area);
  } else if (ab.targeting === 'self' && ab.heal) {
    targets = [unit];
  }

  // ── dice ──
  const attack = ab.roll === 'attack';
  const natural = attack ? rollDie(state, 20) : 0;
  const dice = ab.damage ? rollDice(state, ab.damage.dice) : ab.heal ? rollDice(state, ab.heal.dice) : [];
  const diceTotal = sumDice(dice);
  let roll: RollResult | undefined;
  const results: TargetResult[] = [];
  const pairs: { t: UnitState; res: TargetResult }[] = [];
  /** targets hit only because the ability cannot miss them (the roll alone would not have landed) */
  const sureHits = new Set<Id>();
  const heroRoller = unit.team === 'heroes';

  for (const t of targets) {
    const res = blankResult(t.id);
    if (interceptedFor && t === targets[0]) res.interceptedFor = interceptedFor;
    if (attack) {
      const p = attackProfile(g, unit, from, t, ab);
      const r = resolveNatural(natural, p.modifier, p.defence, p.critMin, p.sure);
      res.hit = r.hit;
      res.crit = r.crit;
      if (r.hit && !r.crit && p.sure && natural + p.modifier < p.defence) sureHits.add(t.id);
      if (!roll) {
        roll = makeRoll(ctx, 'attack', ab.name, unit, natural, p.mods, dice);
        roll.target = p.defence;
        roll.success = r.hit;
        roll.crit = r.crit;
        roll.fumble = natural === 1;
      }
    }
    if (ab.damage) {
      const flat = damageFlat(unit, t, ab);
      let raw = 0;
      if (res.hit) raw = (res.crit ? diceTotal * 2 : diceTotal) + flat;
      else if (ab.tags.includes('halfOnMiss')) raw = Math.max(1, Math.floor((diceTotal + flat) / 2));
      if (raw > 0) mergeDamage(res, dealDamage(ctx, t, raw, ab.damage.type, unit.id));
    }
    if (ab.heal && res.hit) {
      const h = healUnit(ctx, t, diceTotal + healFlat(unit, ab), ab.tags.includes('revive'), unit.id);
      res.healed = h.healed;
      res.revived = h.revived;
    }
    results.push(res);
    pairs.push({ t, res });
  }
  if (attack && !roll) {
    roll = makeRoll(ctx, 'attack', ab.name, unit, natural, [{ label: 'Accuracy', value: unit.stats.accuracy }], dice);
    roll.crit = natural === 20;
    roll.fumble = natural === 1;
  }
  if (roll && heroRoller) {
    if (roll.crit) state.stats.crits++;
    if (roll.fumble) state.stats.fumbles++;
  }

  // ── effects ──
  const selfResult = (): TargetResult => {
    let r = results.find((x) => x.unitId === unit.id);
    if (!r) { r = blankResult(unit.id); results.push(r); }
    return r;
  };
  const applyTo = (t: UnitState, res: TargetResult, e: Extract<AbilityEffect, { type: 'status' }>) => {
    const r = applyStatus(ctx, t, e.status, e.duration, e.potency, unit.id);
    if (r.applied) res.statusesApplied.push(r.applied);
    for (const rem of r.removed) if (!res.statusesRemoved.includes(rem)) res.statusesRemoved.push(rem);
  };
  let zone: ZoneState | undefined;
  let retreat = 0;
  let healLowest = 0;
  for (const e of ab.effects) {
    switch (e.type) {
      case 'status':
        if (e.to === 'self') {
          if (e.on === 'always' || pairs.some((p) => p.res.hit)) applyTo(unit, selfResult(), e);
        } else {
          for (const { t, res } of pairs) {
            if (!alive(ctx, t)) continue;
            if (e.on === 'hit' && !res.hit) continue;
            applyTo(t, res, e);
          }
        }
        break;
      case 'knockback':
        for (const { t, res } of pairs) {
          if (!res.hit || !alive(ctx, t) || t.team === unit.team) continue;
          doKnockback(ctx, g, unit, t, e, ab, res);
        }
        break;
      case 'zone': {
        zone = { id: `zone_${state.eventSeq}_${state.rollSeq}_${e.zone}`, kind: e.zone, tiles: area.map(copy), duration: e.duration, ownerId: unit.id };
        state.combat?.zones.push(zone);
        break;
      }
      case 'telegraph':
        zone = castTelegraph(ctx, g, unit, e);
        break;
      case 'retreat': retreat = e.distance; break;
      case 'healLowestAlly': healLowest = e.amount; break;
      case 'cleanse':
        for (const { t, res } of pairs) {
          for (const s of e.statuses) if (removeStatus(t, s) && !res.statusesRemoved.includes(s)) res.statusesRemoved.push(s);
        }
        break;
      case 'summon': {
        for (let n = 0; n < e.count; n++) {
          refreshOcc(g, state);
          const p = nearestFree(g, unit.pos);
          if (!p || !content.units[e.defId]) break;
          const su = spawnUnit(ctx, e.defId, uniqueUnitId(state, e.defId), p, 'summon', unit.team);
          state.combat?.order.push(su.id);
        }
        break;
      }
      case 'dash':
      case 'shift':
        break;
    }
  }
  for (const { t, res } of pairs) res.downed = !alive(ctx, t) && !res.revived;

  const buffered = ctx.events;
  ctx.events = saved;
  const ev: Extract<GameEvent, { type: 'ability' }> = { type: 'ability', unitId: unit.id, abilityId: ab.id, tile: copy(use.tile), area: zone && ab.effects.some((e) => e.type === 'telegraph') ? zone.tiles.map(copy) : area, results };
  if (use.primary && use.primary.id !== unit.id) ev.targetId = use.primary.id;
  if (roll) ev.roll = roll;
  if (casterPath) ev.casterPath = casterPath;
  if (zone) ev.zone = { ...zone, tiles: zone.tiles.map(copy) };
  emit(ctx, ev);
  for (const b of buffered) ctx.events.push(b);

  // ── log (the ability line goes before the lines its consequences produced) ──
  const caused = state.log.splice(logMark >= 0 ? state.log.findIndex((l) => l.seq === logMark) + 1 : 0);
  logAbility(ctx, unit, ab, roll, pairs, sureHits);
  for (const l of caused) { l.seq = state.log[state.log.length - 1].seq + 1; state.log.push(l); }

  // ── afterwards ──
  if (healLowest > 0 && alive(ctx, unit)) {
    let best: UnitState | undefined;
    for (const u of Object.values(state.units)) {
      if (u.team !== unit.team || u.downed || u.hp >= u.stats.maxHp) continue;
      if (!best || u.hp / u.stats.maxHp < best.hp / best.stats.maxHp) best = u;
    }
    if (best) {
      const h = healUnit(ctx, best, healLowest, false, unit.id);
      if (h.healed > 0) emit(ctx, { type: 'hpChanged', unitId: best.id, delta: h.healed, hp: best.hp, reason: ab.id });
    }
  }
  if (retreat > 0 && alive(ctx, unit) && use.primary) doRetreat(ctx, unit, use.primary.pos, retreat);
}

function logAbility(ctx: Ctx, unit: UnitState, ab: AbilityDef, roll: RollResult | undefined, pairs: { t: UnitState; res: TargetResult }[], sureHits?: Set<Id>): void {
  const who = nm(ctx, unit);
  if (roll) {
    const head = `${who} — ${ab.name}: ${roll.natural}${roll.modifier >= 0 ? '+' : ''}${roll.modifier} = ${roll.total}${roll.target !== undefined ? ` vs ${roll.target}` : ''}`;
    if (!pairs.length) { log(ctx, 'roll', `${head} — nothing in the area.`); return; }
    const parts = pairs.map(({ t, res }) => {
      const tn = ctx.content.units[t.defId].name;
      if (!res.hit) return res.damage > 0 ? `${tn} is grazed for ${res.damage}` : `misses ${tn}`;
      const sure = sureHits?.has(t.id) ? ' (cannot miss)' : '';
      return `${res.crit ? 'CRITS' : 'hits'} ${tn}${sure} for ${res.damage}${res.absorbed ? ` (${res.absorbed} absorbed)` : ''}${res.downed ? ' — down!' : ''}`;
    });
    const body = parts.join('; ');
    log(ctx, 'roll', `${head} — ${body}${/[.!?]$/.test(body) ? '' : '.'}`);
    return;
  }
  const parts: string[] = [];
  for (const { t, res } of pairs) {
    const tn = ctx.content.units[t.defId].name;
    if (res.healed > 0) parts.push(`${tn} +${res.healed} hp${res.revived ? ' (revived)' : ''}`);
    else if (res.damage > 0) parts.push(`${tn} −${res.damage} hp`);
  }
  log(ctx, 'action', `${who} uses ${ab.name}${parts.length ? `: ${parts.join(', ')}` : ''}.`);
}

function doKnockback(ctx: Ctx, g: Grid, attacker: UnitState, t: UnitState, e: Extract<AbilityEffect, { type: 'knockback' }>, ab: AbilityDef, res: TargetResult): void {
  const { content, state } = ctx;
  const boss = hasTag(content, t, 'boss');
  let collided: 'wall' | 'unit' | null = null;
  if (boss) {
    res.notes.push('immovable');
  } else {
    const dx = Math.sign(t.pos.x - attacker.pos.x), dy = Math.sign(t.pos.y - attacker.pos.y);
    const path: Vec2[] = [];
    let other: UnitState | undefined;
    if (dx !== 0 || dy !== 0) {
      refreshOcc(g, state);
      let x = t.pos.x, y = t.pos.y;
      for (let s = 0; s < e.distance; s++) {
        const nx = x + dx, ny = y + dy;
        if (!inBounds(g, nx, ny) || !g.walk[idx(g, nx, ny)] || Math.abs(g.elev[idx(g, nx, ny)] - g.elev[idx(g, x, y)]) > 1) { collided = 'wall'; break; }
        const occ = g.occ.get(idx(g, nx, ny));
        if (occ && occ.id !== t.id) { collided = 'unit'; other = occ; break; }
        path.push({ x: nx, y: ny });
        x = nx; y = ny;
      }
    }
    const kb: NonNullable<TargetResult['knockback']> = { path, collided, collideDamage: 0 };
    if (path.length) {
      const keep = t.facing;
      place(t, path[path.length - 1]);
      t.facing = keep;
      refreshOcc(g, state);
      frostCheck(ctx, t);
    }
    if (collided) {
      const cd = sumDice(rollDice(state, e.collideDice));
      const d = dealDamage(ctx, t, cd, 'crush', attacker.id);
      kb.collideDamage = d.damage;
      for (const r of d.removed) if (!res.statusesRemoved.includes(r)) res.statusesRemoved.push(r);
      for (const n of d.notes) if (!res.notes.includes(n)) res.notes.push(n);
      if (other) {
        kb.otherId = other.id;
        kb.otherDamage = alive(ctx, other) ? dealDamage(ctx, other, Math.max(1, Math.floor(cd / 2)), 'crush', attacker.id).damage : 0;
      }
      res.notes.push('collision');
    }
    res.knockback = kb;
  }
  if ((collided || ab.tags.includes('shatter')) && alive(ctx, t) && hasStatus(t, 'chilled')) {
    removeStatus(t, 'chilled');
    if (!res.statusesRemoved.includes('chilled')) res.statusesRemoved.push('chilled');
    const r = applyStatus(ctx, t, 'stunned', 1, 0, attacker.id);
    if (r.applied) res.statusesApplied.push(r.applied);
    res.notes.push('shatter');
  }
}

function castTelegraph(ctx: Ctx, g: Grid, caster: UnitState, e: Extract<AbilityEffect, { type: 'telegraph' }>): ZoneState | undefined {
  const { state } = ctx;
  const c = state.combat;
  if (!c) return undefined;
  const pool = Object.values(state.units).filter((u) => u.team !== caster.team && !u.downed);
  const count = Math.min(pool.length, e.count + (caster.flags.phase === 2 ? 1 : 0));
  const picked: UnitState[] = [];
  for (let n = 0; n < count; n++) {
    const k = rollDie(state, pool.length) - 1;
    picked.push(pool[k]);
    pool.splice(k, 1);
  }
  const seen = new Set<number>();
  const tiles: Vec2[] = [];
  for (const u of picked) {
    for (let dy = -e.radius; dy <= e.radius; dy++) {
      for (let dx = -e.radius; dx <= e.radius; dx++) {
        if (e.pattern === 'cross' && dx !== 0 && dy !== 0) continue;
        const x = u.pos.x + dx, y = u.pos.y + dy;
        if (!inBounds(g, x, y)) continue;
        const i = idx(g, x, y);
        if (seen.has(i) || !g.revealed[i] || g.opaque[i]) continue;
        seen.add(i);
        tiles.push({ x, y });
      }
    }
  }
  const zone: ZoneState = { id: `zone_${state.eventSeq}_${state.rollSeq}_tremor`, kind: 'tremor', tiles, duration: 2, ownerId: caster.id, payload: { dice: e.dice, bonus: e.bonus } };
  if (e.status) zone.payload!.status = e.status;
  c.zones.push(zone);
  return zone;
}

function doRetreat(ctx: Ctx, unit: UnitState, away: Vec2, distance: number): void {
  const g = makeGrid(ctx.content, ctx.state);
  const pm = dijkstra(g, unit.pos.x, unit.pos.y, { mover: unit, maxCost: distance });
  const cur = cheb(unit.pos, away);
  let best = -1, bestD = cur, bestC = INF;
  for (let i = 0; i < pm.dist.length; i++) {
    const c = pm.dist[i];
    if (c >= INF || c === 0 || !canStop(g, i, unit)) continue;
    const d = cheb({ x: i % g.w, y: Math.floor(i / g.w) }, away);
    if (d > bestD || (d === bestD && best >= 0 && c < bestC)) { best = i; bestD = d; bestC = c; }
  }
  if (best < 0) return;
  const path = pathFrom(pm, best % g.w, Math.floor(best / g.w));
  if (!path || !path.length) return;
  place(unit, path[path.length - 1], path.length > 1 ? path[path.length - 2] : unit.pos);
  emit(ctx, { type: 'unitMoved', unitId: unit.id, path, mode: 'retreat' });
  frostCheck(ctx, unit);
}

// ───────────────────────────── units ─────────────────────────────
function uniqueUnitId(state: GameState, defId: Id): Id {
  for (let n = 1; ; n++) {
    const id = `${defId}_${n}`;
    if (!state.units[id]) return id;
  }
}

function makeUnit(content: ContentDB, defId: Id, id: Id, pos: Vec2): UnitState {
  const def = content.units[defId];
  return {
    id, defId, team: def.team, pos: copy(pos), facing: 0, hp: def.stats.maxHp, stats: { ...def.stats }, ap: 0, movesLeft: 0,
    cooldowns: {}, statuses: [], downed: false, controller: def.team === 'heroes' ? 'player' : 'ai', order: 'follow', flags: {},
  };
}

function spawnUnit(ctx: Ctx, defId: Id, id: Id, pos: Vec2, reason: 'encounter' | 'summon' | 'party', team?: UnitState['team']): UnitState {
  const u = makeUnit(ctx.content, defId, id, pos);
  if (team) u.team = team;
  if (u.team !== 'heroes') u.controller = 'ai';
  ctx.state.units[id] = u;
  emit(ctx, { type: 'unitSpawned', unitId: id, reason });
  return u;
}

function applyControl(state: GameState): void {
  for (const h of heroes(state)) {
    h.controller = state.controlMode === 'companions' && h.id !== state.playerHeroId ? 'ai' : 'player';
  }
}

// ───────────────────────────── combat flow ─────────────────────────────
function startEncounter(ctx: Ctx, id: Id, actor: Id | undefined): void {
  const { content, state } = ctx;
  const enc = content.scenario.encounters.find((e) => e.id === id);
  if (!enc || state.combat || enc.board !== state.boardId) {
    log(ctx, 'system', `Encounter "${id}" could not start here.`);
    return;
  }
  const g = makeGrid(content, state);
  const party = standingHeroes(state);
  const cx = party.reduce((a, u) => a + u.pos.x, 0) / Math.max(1, party.length);
  const cy = party.reduce((a, u) => a + u.pos.y, 0) / Math.max(1, party.length);
  for (const e of enc.enemies) {
    if (!evalCondition(content, state, e.when) || !content.units[e.defId]) continue;
    const uid = e.id ?? uniqueUnitId(state, e.defId);
    if (state.units[uid]) continue;
    refreshOcc(g, state);
    const pos = nearestFree(g, e.pos);
    if (!pos) continue;
    const u = spawnUnit(ctx, e.defId, uid, pos, 'encounter');
    u.facing = facingFromDelta(Math.round(cx - pos.x), Math.round(cy - pos.y), 0);
    for (const s of e.statuses ?? []) applyStatus(ctx, u, s.status, s.duration, s.potency, undefined);
  }
  applyControl(state);
  const surprise = enc.surprise && evalCondition(content, state, enc.surprise.when) ? enc.surprise.side : undefined;
  const rolls: RollResult[] = [];
  const entries: { u: UnitState; total: number; init: number; seq: number }[] = [];
  let seq = 0;
  for (const u of Object.values(state.units)) {
    u.ap = 0;
    u.movesLeft = 0;
    u.cooldowns = {};
    delete u.flags.acts;
    if (u.downed) { entries.push({ u, total: -99, init: 0, seq: seq++ }); continue; }
    const natural = rollDie(state, 20);
    const mods = [{ label: 'Initiative', value: u.stats.initiative }];
    if (surprise === u.team) mods.push({ label: 'Surprise', value: 10 });
    const roll = makeRoll(ctx, 'initiative', 'Initiative', u, natural, mods, []);
    rolls.push(roll);
    entries.push({ u, total: roll.total, init: u.stats.initiative, seq: seq++ });
  }
  entries.sort((a, b) => b.total - a.total
    || (a.u.team === b.u.team ? 0 : a.u.team === 'heroes' ? -1 : 1)
    || b.init - a.init || a.seq - b.seq);
  state.combat = { encounterId: enc.id, round: 0, order: entries.map((e) => e.u.id), turnIndex: 0, zones: [] };
  if (surprise) state.combat.surpriseSide = surprise;
  state.mode = 'combat';
  emit(ctx, { type: 'combatStarted', encounterId: enc.id, order: [...state.combat.order], rolls, music: enc.music });
  log(ctx, 'combat', `Battle is joined: ${enc.name}.${surprise === 'heroes' ? ' The party has the drop on them!' : ''}`);
  runEffects(ctx, enc.onStart ?? [], actor);
}

function encounterOf(ctx: Ctx): EncounterDef | undefined {
  const c = ctx.state.combat;
  return c ? ctx.content.scenario.encounters.find((e) => e.id === c.encounterId) : undefined;
}

function altWinHolds(ctx: Ctx): boolean {
  const enc = encounterOf(ctx);
  return !!enc?.altWin && evalCondition(ctx.content, ctx.state, enc.altWin.when);
}

/** Ends the fight if a victory / defeat condition holds. Returns true when it ended. */
function tryEndCombat(ctx: Ctx): boolean {
  const { state } = ctx;
  const c = state.combat;
  if (!c || state.mode === 'ended') return false;
  const enc = encounterOf(ctx);
  if (enc?.altWin && evalCondition(ctx.content, state, enc.altWin.when)) { winCombat(ctx, enc, enc.altWin.outcome, enc.altWin.effects); return true; }
  if (!Object.values(state.units).some((u) => u.team === 'enemies')) { winCombat(ctx, enc, 'won', enc?.onWin ?? []); return true; }
  if (!heroes(state).some((u) => !u.downed)) {
    emit(ctx, { type: 'combatEnded', encounterId: c.encounterId, outcome: 'lost' });
    log(ctx, 'combat', 'The party has fallen.');
    state.mode = 'ended';
    state.outcome = 'defeat';
    state.pendingEffects = [];
    ctx.after.length = 0;
    return true;
  }
  return false;
}

function winCombat(ctx: Ctx, enc: EncounterDef | undefined, outcome: string, effects: Effect[]): void {
  const { state } = ctx;
  const c = state.combat!;
  emit(ctx, { type: 'combatEnded', encounterId: c.encounterId, outcome });
  log(ctx, 'combat', outcome === 'won' ? 'Victory!' : `The battle ends: ${outcome}.`);
  for (const z of c.zones) emit(ctx, { type: 'zoneExpired', zoneId: z.id });
  c.zones = [];
  delete state.combat;
  ctx.orphaned = false;
  for (const u of Object.values(state.units)) {
    if (u.team !== 'enemies') continue;
    delete state.units[u.id];
    emit(ctx, { type: 'unitRemoved', unitId: u.id });
  }
  for (const h of heroes(state)) {
    for (const s of h.statuses) emit(ctx, { type: 'statusExpired', unitId: h.id, status: s.id });
    h.statuses = [];
    h.cooldowns = {};
    h.ap = 0;
    h.movesLeft = 0;
    delete h.flags.acts;
    delete h.focusTargetId;
    if (h.downed) {
      h.downed = false;
      h.hp = Math.max(1, Math.ceil(h.stats.maxHp * 0.25));
      emit(ctx, { type: 'unitRevived', unitId: h.id, hp: h.hp });
    }
  }
  state.mode = 'explore';
  const actor = state.playerHeroId;
  ctx.after.push({ effects, actor });
  if (enc) {
    for (const t of ctx.content.scenario.triggers) {
      if (t.when.type !== 'encounterWon' || t.when.id !== enc.id) continue;
      if (!triggerArmed(ctx, t)) continue;
      if (t.once) state.firedTriggers.push(t.id);
      ctx.after.push({ effects: t.effects, actor });
    }
  }
}

function endOfTurnBookkeeping(ctx: Ctx, unit: UnitState): void {
  for (let i = unit.statuses.length - 1; i >= 0; i--) {
    const s = unit.statuses[i];
    if (s.id === 'guarding' || s.id === 'evasive') continue;
    s.duration -= 1;
    if (s.duration <= 0) {
      unit.statuses.splice(i, 1);
      emit(ctx, { type: 'statusExpired', unitId: unit.id, status: s.id });
    }
  }
}

function resolveDelayedZones(ctx: Ctx, owner: UnitState): void {
  const { state } = ctx;
  const c = state.combat!;
  for (let zi = 0; zi < c.zones.length; zi++) {
    const z = c.zones[zi];
    if (z.ownerId !== owner.id || !z.payload) continue;
    c.zones.splice(zi, 1);
    zi--;
    const raw = sumDice(rollDice(state, z.payload.dice)) + z.payload.bonus;
    const saved = ctx.events;
    ctx.events = [];
    const results: TargetResult[] = [];
    for (const u of Object.values(state.units)) {
      if (u.team === owner.team || u.downed || !inZone(z, u.pos)) continue;
      const res = blankResult(u.id);
      mergeDamage(res, dealDamage(ctx, u, raw, 'crush', owner.id));
      if (z.payload.status && alive(ctx, u)) {
        const r = applyStatus(ctx, u, z.payload.status, 1, undefined, owner.id);
        if (r.applied) res.statusesApplied.push(r.applied);
        for (const rem of r.removed) res.statusesRemoved.push(rem);
      }
      res.downed = !alive(ctx, u);
      results.push(res);
    }
    const buffered = ctx.events;
    ctx.events = saved;
    emit(ctx, { type: 'zoneTriggered', zone: z, results });
    for (const b of buffered) ctx.events.push(b);
    log(ctx, 'combat', results.length
      ? `The tremor runes erupt: ${results.map((r) => `${nm(ctx, state.units[r.unitId] ?? owner)} −${r.damage}`).join(', ')}.`
      : 'The tremor runes erupt — and catch no one.');
    if (alive(ctx, owner)) {
      applyStatusEv(ctx, owner, 'exposed', 2, 0, owner.id);
      log(ctx, 'combat', `${nm(ctx, owner)}'s core is exposed!`);
    }
  }
}

/** Begins the turn of the unit at turnIndex, skipping units that cannot act, until someone can (or the fight is over). */
function runTurnStart(ctx: Ctx): void {
  const { state } = ctx;
  for (let guard = 0; guard < 500; guard++) {
    const c = state.combat;
    if (!c || blocked(state)) return;
    if (combatShouldEnd(ctx)) return;
    if (c.turnIndex >= c.order.length) {
      // end of round
      for (let zi = c.zones.length - 1; zi >= 0; zi--) {
        const z = c.zones[zi];
        if (z.payload) continue;
        z.duration -= 1;
        if (z.duration <= 0) {
          c.zones.splice(zi, 1);
          emit(ctx, { type: 'zoneExpired', zoneId: z.id });
        }
      }
      c.round++;
      c.turnIndex = 0;
      emit(ctx, { type: 'roundStarted', round: c.round });
      continue;
    }
    const unit = state.units[c.order[c.turnIndex]];
    if (!unit) { c.order.splice(c.turnIndex, 1); continue; }
    if (unit.downed && unit.team === 'heroes') { c.turnIndex++; continue; }
    emit(ctx, { type: 'turnStarted', unitId: unit.id, round: c.round });
    ctx.orphaned = false;
    let ap = 2;
    if (unit.downed) {
      // a collapsed skeleton knits itself back together
      unit.downed = false;
      unit.hp = Math.min(unit.stats.maxHp, REASSEMBLE_HP);
      unit.flags.reassembled = true;
      ap = 1;
      emit(ctx, { type: 'unitReassembled', unitId: unit.id, hp: unit.hp });
      log(ctx, 'combat', `${nm(ctx, unit)} reassembles!`);
    }
    resolveDelayedZones(ctx, unit);
    if (combatShouldEnd(ctx)) return;
    const burn = getStatus(unit, 'burning');
    if (burn && alive(ctx, unit)) {
      const saved = ctx.events;
      ctx.events = [];
      const d = dealDamage(ctx, unit, Math.max(1, burn.potency), 'fire', burn.sourceId);
      const buffered = ctx.events;
      ctx.events = saved;
      emit(ctx, { type: 'statusTick', unitId: unit.id, status: 'burning', damage: d.damage, downed: d.downed });
      for (const b of buffered) ctx.events.push(b);
      log(ctx, 'combat', `${nm(ctx, unit)} burns for ${d.damage}.`);
    }
    if (ctx.orphaned) { ctx.orphaned = false; continue; }   // burned away: the next unit now sits at turnIndex
    if (unit.downed) { c.turnIndex++; continue; }
    for (const s of ['guarding', 'evasive'] as const) {
      if (removeStatus(unit, s)) emit(ctx, { type: 'statusExpired', unitId: unit.id, status: s });
    }
    frostCheck(ctx, unit);
    unit.flags.acts = 0;
    if (hasStatus(unit, 'stunned')) {
      unit.ap = 0;
      unit.movesLeft = 0;
      emit(ctx, { type: 'turnSkipped', unitId: unit.id, reason: 'stunned' });
      log(ctx, 'combat', `${nm(ctx, unit)} is stunned and loses the turn.`);
      endOfTurnBookkeeping(ctx, unit);
      emit(ctx, { type: 'turnEnded', unitId: unit.id });
      c.turnIndex++;
      continue;
    }
    unit.ap = ap;
    unit.movesLeft = effStats(unit).move;
    for (const k of Object.keys(unit.cooldowns)) {
      unit.cooldowns[k] -= 1;
      if (unit.cooldowns[k] <= 0) delete unit.cooldowns[k];
    }
    state.stats.turns++;
    return;
  }
}

function combatShouldEnd(ctx: Ctx): boolean {
  const { state } = ctx;
  if (!state.combat) return true;
  if (altWinHolds(ctx)) return true;
  if (!Object.values(state.units).some((u) => u.team === 'enemies')) return true;
  return !heroes(state).some((u) => !u.downed);
}

/** Drives everything that must happen after an action: queued scripts, victory checks, turn hand-over. */
function settle(ctx: Ctx): void {
  const { state } = ctx;
  for (let i = 0; i < 200; i++) {
    if (state.mode === 'ended') { ctx.after.length = 0; return; }
    if (state.mode === 'dialogue' || state.mode === 'choice') {
      for (const a of ctx.after) queuePending(state, a.effects, a.actor);
      ctx.after.length = 0;
      return;
    }
    if (ctx.after.length) {
      const a = ctx.after.shift()!;
      runEffects(ctx, a.effects, a.actor);
      continue;
    }
    const c = state.combat;
    if (!c) return;
    if (tryEndCombat(ctx)) continue;
    if (c.round === 0) {
      c.round = 1;
      c.turnIndex = 0;
      emit(ctx, { type: 'roundStarted', round: 1 });
      runTurnStart(ctx);
      continue;
    }
    if (ctx.orphaned) { ctx.orphaned = false; runTurnStart(ctx); continue; }
    const cur = state.units[c.order[c.turnIndex]];
    if (!cur) { runTurnStart(ctx); continue; }
    if (cur.downed) {
      emit(ctx, { type: 'turnEnded', unitId: cur.id });
      c.turnIndex++;
      runTurnStart(ctx);
      continue;
    }
    return;
  }
}

// ───────────────────────────── triggers ─────────────────────────────
function triggerArmed(ctx: Ctx, t: TriggerDef): boolean {
  if (t.once && ctx.state.firedTriggers.includes(t.id)) return false;
  return evalCondition(ctx.content, ctx.state, t.condition);
}

function inRects(rects: { x: number; y: number; w: number; h: number }[], p: Vec2): boolean {
  for (const r of rects) if (p.x >= r.x && p.y >= r.y && p.x < r.x + r.w && p.y < r.y + r.h) return true;
  return false;
}

function enterTriggersAt(ctx: Ctx, tile: Vec2): TriggerDef[] {
  const { content, state } = ctx;
  const inCombat = !!state.combat;
  return content.scenario.triggers.filter((t) => {
    if (t.when.type !== 'enterTiles' || t.when.board !== state.boardId) return false;
    if (!inRects(t.when.rects, tile) || !triggerArmed(ctx, t)) return false;
    if (inCombat && t.effects.some((e) => e.type === 'startEncounter' || e.type === 'travel')) return false;
    return true;
  });
}

function fireTrigger(ctx: Ctx, t: TriggerDef, actor: Id | undefined): void {
  if (!triggerArmed(ctx, t)) return;
  if (t.once) ctx.state.firedTriggers.push(t.id);
  runEffects(ctx, t.effects, actor);
}

function fireEventTriggers(ctx: Ctx, match: (w: TriggerWhen) => boolean, actor: Id | undefined): void {
  for (const t of ctx.content.scenario.triggers) {
    if (t.when.type === 'enterTiles' || !match(t.when)) continue;
    fireTrigger(ctx, t, actor);
  }
}

// ───────────────────────────── effects ─────────────────────────────
function queuePending(state: GameState, effects: Effect[], actor: Id | undefined): void {
  if (!effects.length) return;
  for (const e of effects) state.pendingEffects.push(e);
  if (actor) state.pendingActorId = actor;
}

/**
 * Runs effects in order. When a dialogue / choice opens, everything not yet run is parked in state.pendingEffects.
 * Returns true when the list was interrupted.
 */
function runEffects(ctx: Ctx, effects: Effect[], actor: Id | undefined): boolean {
  const { state } = ctx;
  for (let i = 0; i < effects.length; i++) {
    if (state.mode === 'ended') return true;
    if (blocked(state)) {
      queuePending(state, effects.slice(i), actor);
      return true;
    }
    runEffect(ctx, effects[i], actor);
    // alternative victory is checked after every single effect
    if (state.combat && state.mode === 'combat' && altWinHolds(ctx)) tryEndCombat(ctx);
  }
  return blocked(state);
}

function selectUnits(ctx: Ctx, who: UnitSelector, actor: Id | undefined): UnitState[] {
  const { state } = ctx;
  if (who === 'party') return heroes(state);
  if (who === 'actor') { const a = actor ? state.units[actor] : undefined; return a ? [a] : []; }
  if (who === 'enemies') return Object.values(state.units).filter((u) => u.team === 'enemies');
  return Object.values(state.units).filter((u) => u.defId === who.def);
}

function setBaseMode(state: GameState): void {
  state.mode = state.combat ? 'combat' : 'explore';
}

function openDialogue(ctx: Ctx, id: Id, actor: Id | undefined): void {
  const { content, state } = ctx;
  const d = content.scenario.dialogues.find((x) => x.id === id);
  if (!d) return;
  emit(ctx, { type: 'dialogueStarted', id });
  if (!d.lines.length) {
    emit(ctx, { type: 'dialogueEnded', id });
    runEffects(ctx, d.then ?? [], actor);
    return;
  }
  state.resumeMode = state.mode;
  state.mode = 'dialogue';
  state.dialogue = { id, line: 0 };
  if (actor) state.pendingActorId = actor;
  emit(ctx, { type: 'dialogueLine', id, line: 0 });
  const l = d.lines[0];
  log(ctx, 'story', `${speakerName(ctx, l.speaker)}: ${l.text}`);
}

function speakerName(ctx: Ctx, speaker: Id): string {
  if (speaker === 'narrator') return 'Narrator';
  const u = ctx.content.units[speaker] ?? (ctx.state.units[speaker] ? ctx.content.units[ctx.state.units[speaker].defId] : undefined);
  if (u) return u.name;
  return findObject(ctx.content, speaker)?.obj.name ?? speaker;
}

function giveItem(ctx: Ctx, item: Id, qty: number): void {
  const { content, state } = ctx;
  const def = content.items[item];
  if (!def || qty <= 0) return;
  const e = state.inventory.find((i) => i.item === item);
  if (e) e.qty += qty; else state.inventory.push({ item, qty });
  emit(ctx, { type: 'itemGained', item, qty });
  log(ctx, 'loot', `Gained ${def.name}${qty > 1 ? ` ×${qty}` : ''}.`);
  if (def.equip) applyEquip(ctx, def, qty);
}

function applyEquip(ctx: Ctx, def: ItemDef, times: number): void {
  const { state } = ctx;
  const eq = def.equip!;
  const targets = eq.who === 'party' ? heroes(state) : eq.who.map((id) => state.units[id]).filter((u): u is UnitState => !!u);
  for (const u of targets) {
    for (const k of Object.keys(eq.stats) as (keyof UnitState['stats'])[]) {
      const v = (eq.stats[k] ?? 0) * times;
      u.stats[k] += v;
      if (k === 'maxHp') {
        if (v > 0 && !u.downed) u.hp += v;
        u.hp = Math.min(u.hp, u.stats.maxHp);
      }
    }
  }
}

function runEffect(ctx: Ctx, e: Effect, actor: Id | undefined): void {
  const { content, state } = ctx;
  switch (e.type) {
    case 'dialogue':
      openDialogue(ctx, e.id, actor);
      break;
    case 'bark': {
      const unitId = e.speaker === 'actor' ? actor ?? state.playerHeroId : e.speaker;
      emit(ctx, { type: 'bark', unitId, text: e.text });
      log(ctx, 'story', `${speakerName(ctx, unitId)}: ${e.text}`);
      break;
    }
    case 'narrate':
      emit(ctx, { type: 'narrate', text: e.text });
      log(ctx, 'story', e.text);
      break;
    case 'setFlag':
      state.flags[e.flag] = e.value;
      fireEventTriggers(ctx, (w) => w.type === 'flagSet' && w.flag === e.flag && (w.equals === undefined || w.equals === e.value), actor);
      break;
    case 'setObject': {
      const found = findObject(content, e.object);
      if (!found) break;
      const rt = state.boards[found.board.id];
      const cur = rt.objects[e.object] ?? (rt.objects[e.object] = { state: found.obj.state });
      if (cur.state === e.state) break;
      const from = cur.state;
      cur.state = e.state;
      emit(ctx, { type: 'objectChanged', objectId: e.object, from, to: e.state });
      break;
    }
    case 'reveal': {
      const here = content.boards[state.boardId].regions.some((r) => r.id === e.region);
      const boardId = here ? state.boardId : Object.values(content.boards).find((b) => b.regions.some((r) => r.id === e.region))?.id;
      if (!boardId) break;
      const rt = state.boards[boardId];
      if (rt.revealed.includes(e.region)) break;
      rt.revealed.push(e.region);
      emit(ctx, { type: 'regionRevealed', regionId: e.region });
      const name = content.boards[boardId].regions.find((r) => r.id === e.region)?.name;
      if (name) log(ctx, 'story', `Revealed: ${name}.`);
      fireEventTriggers(ctx, (w) => w.type === 'regionRevealed' && w.region === e.region, actor);
      break;
    }
    case 'giveItem':
      giveItem(ctx, e.item, e.qty ?? 1);
      break;
    case 'takeItem': {
      const entry = state.inventory.find((i) => i.item === e.item);
      if (!entry) break;
      const n = Math.min(entry.qty, e.qty ?? 1);
      entry.qty -= n;
      if (entry.qty <= 0) state.inventory.splice(state.inventory.indexOf(entry), 1);
      const def = content.items[e.item];
      if (def?.equip) applyEquip(ctx, def, -n);
      emit(ctx, { type: 'itemLost', item: e.item, qty: n });
      break;
    }
    case 'objective': {
      const o = state.objectives.find((x) => x.id === e.id);
      if (o) {
        const was = o.done, said = o.text;
        if (e.text !== undefined) o.text = e.text;
        if (e.done !== undefined) o.done = e.done;
        if (o.done !== was || o.text !== said) emit(ctx, { type: 'objective', id: o.id, text: o.text, done: o.done });
      } else if (e.text !== undefined) {
        const n = { id: e.id, text: e.text, done: e.done ?? false };
        state.objectives.push(n);
        emit(ctx, { type: 'objective', ...n });
        log(ctx, 'story', `New objective: ${e.text}`);
      }
      break;
    }
    case 'startEncounter':
      startEncounter(ctx, e.id, actor);
      break;
    case 'travel':
      travel(ctx, e.board, e.spawn, e.chapter, actor);
      break;
    case 'heal':
      for (const u of selectUnits(ctx, e.who, actor)) {
        const amount = e.amount === 'full' ? u.stats.maxHp : e.amount;
        const h = healUnit(ctx, u, amount, !!e.revive, undefined);
        if (h.healed > 0) emit(ctx, { type: 'hpChanged', unitId: u.id, delta: h.healed, hp: u.hp, reason: 'heal' });
      }
      break;
    case 'damage':
      for (const u of selectUnits(ctx, e.who, actor)) {
        if (u.downed) continue;
        const saved = ctx.events;
        ctx.events = [];
        // scripted harm never kills a hero outside battle
        const d = dealDamage(ctx, u, e.amount, e.damageType, undefined, u.team === 'heroes' && !state.combat);
        const buffered = ctx.events;
        ctx.events = saved;
        if (d.damage > 0 || d.absorbed > 0) emit(ctx, { type: 'hpChanged', unitId: u.id, delta: -d.damage, hp: u.hp, reason: e.damageType });
        for (const b of buffered) ctx.events.push(b);
        if (d.damage > 0) log(ctx, 'combat', `${nm(ctx, u)} takes ${d.damage} ${e.damageType} damage.`);
      }
      break;
    case 'status':
      for (const u of selectUnits(ctx, e.who, actor)) applyStatusEv(ctx, u, e.status, e.duration, e.potency, undefined);
      break;
    case 'check': {
      let roller = e.who === 'actor' && actor ? state.units[actor] : undefined;
      if (!roller || roller.downed) {
        for (const h of standingHeroes(state)) {
          if (!roller || roller.downed || checkModifierOf(content, h, e.stat) > checkModifierOf(content, roller, e.stat)) roller = h;
        }
      }
      if (!roller) break;
      const ok = rollCheck(ctx, roller, e.stat, e.dc, e.label);
      runEffects(ctx, ok ? e.success : e.fail, roller.id);
      break;
    }
    case 'choice': {
      state.resumeMode = state.mode;
      state.mode = 'choice';
      state.choice = { prompt: e.prompt, options: e.options };
      if (e.speaker !== undefined) state.choice.speaker = e.speaker;
      if (actor) state.pendingActorId = actor;
      emit(ctx, { type: 'choiceOffered', prompt: e.prompt });
      break;
    }
    case 'spawn': {
      if (!content.units[e.defId] || content.units[e.defId].team !== 'enemies') break;
      const g = makeGrid(content, state);
      const pos = nearestFree(g, e.pos);
      if (!pos) break;
      const id = e.id && !state.units[e.id] ? e.id : uniqueUnitId(state, e.defId);
      const u = spawnUnit(ctx, e.defId, id, pos, state.combat ? 'encounter' : 'summon');
      if (state.combat) state.combat.order.push(u.id);
      break;
    }
    case 'atmosphere':
      emit(ctx, { type: 'atmosphere', preset: e.preset });
      break;
    case 'decision': {
      const d = state.decisions.find((x) => x.id === e.id);
      if (d) d.text = e.text; else state.decisions.push({ id: e.id, text: e.text });
      emit(ctx, { type: 'decision', id: e.id, text: e.text });
      log(ctx, 'story', e.text);
      break;
    }
    case 'secret':
      if (!state.secrets.some((x) => x.id === e.id)) {
        state.secrets.push({ id: e.id, text: e.text });
        emit(ctx, { type: 'secret', id: e.id, text: e.text });
        log(ctx, 'story', `Secret: ${e.text}`);
      }
      break;
    case 'if':
      runEffects(ctx, evalCondition(content, state, e.when) ? e.then : e.else ?? [], actor);
      break;
    case 'complete':
      state.mode = 'ended';
      state.outcome = e.outcome;
      state.pendingEffects = [];
      delete state.pendingActorId;
      emit(ctx, { type: 'adventureComplete', outcome: e.outcome });
      log(ctx, 'story', 'The adventure is complete.');
      break;
  }
}

function travel(ctx: Ctx, boardId: Id, spawn: string, chapter: number | undefined, actor: Id | undefined): void {
  const { content, state } = ctx;
  const board = content.boards[boardId];
  if (!board) return;
  if (state.combat) {
    emit(ctx, { type: 'combatEnded', encounterId: state.combat.encounterId, outcome: 'fled' });
    delete state.combat;
  }
  for (const u of Object.values(state.units)) {
    if (u.team === 'heroes') continue;
    delete state.units[u.id];
    emit(ctx, { type: 'unitRemoved', unitId: u.id });
  }
  state.boardId = boardId;
  state.boards[boardId].visited = true;
  state.mode = 'explore';
  for (const h of heroes(state)) h.pos = { x: -1, y: -1 };
  const g = makeGrid(content, state);
  g.occ.clear();
  const tiles = board.spawns[spawn] ?? [];
  heroes(state).forEach((h, i) => {
    const want = tiles[i] ?? tiles[0] ?? { x: 0, y: 0 };
    const pos = nearestFree(g, want) ?? want;
    h.pos = copy(pos);
    h.facing = 4;
    g.occ.set(idx(g, pos.x, pos.y), h);
  });
  if (chapter !== undefined && chapter !== state.chapter) {
    state.chapter = chapter;
    const ch = content.scenario.chapters.find((c) => c.id === chapter);
    emit(ctx, { type: 'chapter', chapter, title: ch?.title ?? '', subtitle: ch?.subtitle ?? '' });
  }
  emit(ctx, { type: 'boardEntered', boardId, spawn, chapter: state.chapter });
  log(ctx, 'story', `The party arrives at ${board.name}.`);
  fireEventTriggers(ctx, (w) => w.type === 'boardEntered' && w.board === boardId, actor);
}

// ───────────────────────────── createGame ─────────────────────────────
export function createGame(content: ContentDB, opts: { seed?: number; controlMode?: 'full' | 'companions'; playerHeroId?: Id } = {}): { state: GameState; events: GameEvent[] } {
  const sc = content.scenario;
  const party = Object.values(content.units).filter((u) => u.team === 'heroes').map((u) => u.id);
  const boards: GameState['boards'] = {};
  for (const b of Object.values(content.boards)) {
    const objects: Record<Id, { state: string }> = {};
    for (const o of b.objects) objects[o.id] = { state: o.state };
    boards[b.id] = { revealed: b.regions.filter((r) => !r.hidden).map((r) => r.id), objects, visited: false };
  }
  const playerHeroId = opts.playerHeroId && party.includes(opts.playerHeroId) ? opts.playerHeroId : party[0];
  const state: GameState = {
    version: SAVE_VERSION,
    scenarioId: sc.id,
    rng: seedRng(opts.seed ?? 1),
    rollSeq: 0,
    eventSeq: 0,
    mode: 'explore',
    chapter: sc.chapters[0]?.id ?? 1,
    boardId: sc.startBoard,
    boards,
    units: {},
    party,
    controlMode: opts.controlMode ?? 'full',
    playerHeroId,
    inventory: [],
    flags: {},
    objectives: [],
    firedTriggers: [],
    pendingEffects: [],
    resumeMode: 'explore',
    decisions: [],
    secrets: [],
    log: [],
    stats: { damageDealt: {}, damageTaken: {}, healingDone: {}, kills: {}, crits: 0, fumbles: 0, rolls: 0, turns: 0, checksPassed: 0, checksFailed: 0, timesDowned: 0 },
  };
  const ctx = newCtx(content, state);
  const board = content.boards[sc.startBoard];
  boards[board.id].visited = true;
  const g = makeGrid(content, state);
  const tiles = board.spawns[sc.startSpawn] ?? [];
  party.forEach((id, i) => {
    const want = tiles[i] ?? tiles[0] ?? { x: 0, y: 0 };
    const pos = nearestFree(g, want) ?? want;
    const u = makeUnit(content, id, id, pos);
    u.facing = 4;
    state.units[id] = u;
    g.occ.set(idx(g, pos.x, pos.y), u);
  });
  applyControl(state);
  const ch = sc.chapters.find((c) => c.id === state.chapter);
  if (ch) emit(ctx, { type: 'chapter', chapter: ch.id, title: ch.title, subtitle: ch.subtitle });
  emit(ctx, { type: 'boardEntered', boardId: board.id, spawn: sc.startSpawn, chapter: state.chapter });
  for (const id of party) emit(ctx, { type: 'unitSpawned', unitId: id, reason: 'party' });
  runEffects(ctx, sc.startEffects, playerHeroId);
  fireEventTriggers(ctx, (w) => w.type === 'boardEntered' && w.board === board.id, playerHeroId);
  settle(ctx);
  return { state, events: ctx.events };
}

// ───────────────────────────── actions ─────────────────────────────
function isCurrent(state: GameState, unitId: Id): boolean {
  return !!state.combat && state.combat.order[state.combat.turnIndex] === unitId;
}

function validTile(t: unknown): t is Vec2 {
  return !!t && Number.isInteger((t as Vec2).x) && Number.isInteger((t as Vec2).y);
}

/** Pure validation. Returns an error message, or null when the action may be executed. */
export function validateAction(content: ContentDB, state: GameState, action: Action): string | null {
  if (!action || typeof action !== 'object') return 'Malformed action.';
  if (state.mode === 'ended') return 'The adventure has ended.';
  switch (action.type) {
    case 'move': {
      if (state.mode !== 'combat' || !state.combat) return 'Tactical movement is only possible in combat.';
      const unit = state.units[action.unitId];
      if (!unit) return `Unknown unit "${action.unitId}".`;
      if (!isCurrent(state, unit.id)) return `It is not ${content.units[unit.defId].name}'s turn.`;
      if (unit.downed) return `${content.units[unit.defId].name} is down.`;
      if (!validTile(action.to)) return 'Choose a tile.';
      const g = makeGrid(content, state);
      if (!inBounds(g, action.to.x, action.to.y)) return 'That tile is off the board.';
      if (action.to.x === unit.pos.x && action.to.y === unit.pos.y) return 'Already there.';
      const i = idx(g, action.to.x, action.to.y);
      if (!g.revealed[i]) return 'That tile has not been revealed.';
      if (!g.walk[i]) return 'That tile cannot be entered.';
      if (!canStop(g, i, unit)) return 'That tile is occupied.';
      const pm = dijkstra(g, unit.pos.x, unit.pos.y, { mover: unit });
      if (pm.dist[i] >= INF) return 'There is no path to that tile.';
      if (pm.dist[i] > unit.movesLeft) return `Not enough movement (needs ${pm.dist[i]}, has ${unit.movesLeft}).`;
      return null;
    }
    case 'explore': {
      if (state.mode !== 'explore') return 'The party can only roam freely while exploring.';
      const unit = state.units[action.unitId];
      if (!unit || unit.team !== 'heroes') return 'Only heroes can lead the party.';
      if (unit.downed) return `${content.units[unit.defId].name} is down.`;
      if (state.controlMode === 'companions' && unit.id !== state.playerHeroId) return `${content.units[unit.defId].name} follows your hero's lead.`;
      if (!validTile(action.to)) return 'Choose a tile.';
      const g = makeGrid(content, state);
      if (!inBounds(g, action.to.x, action.to.y)) return 'That tile is off the board.';
      if (action.to.x === unit.pos.x && action.to.y === unit.pos.y) return 'Already there.';
      const i = idx(g, action.to.x, action.to.y);
      if (!g.revealed[i]) return 'That tile has not been revealed.';
      if (!g.walk[i]) return 'That tile cannot be entered.';
      const pm = dijkstra(g, unit.pos.x, unit.pos.y);
      if (pm.dist[i] >= INF) return 'There is no path to that tile.';
      return null;
    }
    case 'ability': {
      const unit = state.units[action.unitId];
      if (!unit) return `Unknown unit "${action.unitId}".`;
      const ab = content.abilities[action.abilityId];
      if (!ab) return `Unknown ability "${action.abilityId}".`;
      const av = abilityAvailability(content, state, unit, ab);
      if (av) return av;
      if (action.tile !== undefined && !validTile(action.tile)) return 'Choose a tile.';
      const use = resolveUse(content, state, makeGrid(content, state), unit, ab, action.targetId, action.tile);
      return typeof use === 'string' ? use : null;
    }
    case 'endTurn': {
      if (state.mode !== 'combat' || !state.combat) return 'There is no turn to end.';
      if (!isCurrent(state, action.unitId)) return 'It is not that unit\'s turn.';
      return null;
    }
    case 'interact': {
      const r = resolveInteraction(content, state, makeGrid(content, state), action.unitId, action.objectId, action.interactionId);
      if (typeof r === 'string') return r;
      return r.inter ? null : 'Choose an interaction.';
    }
    case 'useItem': {
      const r = resolveItemUse(content, state, action);
      return typeof r === 'string' ? r : null;
    }
    case 'dialogueAdvance':
      return state.mode === 'dialogue' && state.dialogue ? null : 'There is no conversation to continue.';
    case 'choose': {
      if (state.mode !== 'choice' || !state.choice) return 'There is nothing to choose.';
      const o = state.choice.options[action.index];
      if (!Number.isInteger(action.index) || !o) return 'That is not one of the options.';
      if (!evalCondition(content, state, o.when)) return 'That option is not available.';
      if (action.unitId !== undefined) {
        const u = state.units[action.unitId];
        if (!u || u.team !== 'heroes') return 'Only a hero can make this choice.';
        if (u.downed) return `${content.units[u.defId].name} is down.`;
      }
      return null;
    }
    case 'setOrder': {
      const u = state.units[action.unitId];
      if (!u || u.team !== 'heroes') return 'Orders can only be given to heroes.';
      if (!ORDERS.includes(action.order)) return `Unknown order "${String(action.order)}".`;
      if (action.focusTargetId !== undefined) {
        const t = state.units[action.focusTargetId];
        if (!t || t.team === 'heroes') return 'Focus needs an enemy target.';
      }
      return null;
    }
    case 'setControl': {
      if (action.mode !== 'full' && action.mode !== 'companions') return 'Unknown control mode.';
      if (action.heroId !== undefined && !state.party.includes(action.heroId)) return `"${action.heroId}" is not in the party.`;
      return null;
    }
    case 'gm': {
      const err = validateEffects(content, state, action.effects, 'gm.effects');
      if (err) return err;
      return validateGmSituation(content, state, action.effects, 'gm.effects');
    }
    default:
      return `Unknown action type "${String((action as { type?: unknown }).type)}".`;
  }
}

interface ItemUse { unit: UnitState; item: ItemDef; target?: UnitState; tile?: Vec2 }

function resolveItemUse(content: ContentDB, state: GameState, action: Extract<Action, { type: 'useItem' }>): string | ItemUse {
  if (state.mode !== 'explore' && state.mode !== 'combat') return 'Items cannot be used right now.';
  const unit = state.units[action.unitId];
  if (!unit || unit.team !== 'heroes') return 'Only heroes can use items.';
  if (unit.downed) return `${content.units[unit.defId].name} is down.`;
  const item = content.items[action.itemId];
  if (!item) return `Unknown item "${action.itemId}".`;
  if (itemQty(state, item.id) <= 0) return `The party has no ${item.name}.`;
  if (!item.use) return `${item.name} cannot be used.`;
  const combat = state.mode === 'combat';
  if (combat) {
    if (!isCurrent(state, unit.id)) return `It is not ${content.units[unit.defId].name}'s turn.`;
    if (unit.ap < item.use.apCost) return 'Not enough action points.';
  }
  const use = item.use;
  if (use.target === 'enemyTile') {
    if (!combat) return `${item.name} can only be used in battle.`;
    if (!validTile(action.tile)) return 'Choose a tile.';
    const g = makeGrid(content, state);
    const t = action.tile;
    if (!inBounds(g, t.x, t.y)) return 'That tile is off the board.';
    const i = idx(g, t.x, t.y);
    if (!g.revealed[i] || g.opaque[i]) return 'That tile cannot be targeted.';
    if (cheb(unit.pos, t) > use.range) return 'That tile is out of range.';
    return { unit, item, tile: copy(t) };
  }
  let target = unit;
  if (use.target === 'ally' && action.targetId !== undefined) {
    const t = state.units[action.targetId];
    if (!t || t.team !== 'heroes') return 'Choose an ally.';
    target = t;
  }
  if (target.downed && !use.effects.some((e) => e.type === 'heal' && e.revive)) return `${item.name} cannot rouse a fallen ally.`;
  if (combat && target.id !== unit.id && cheb(unit.pos, target.pos) > use.range) return 'That ally is out of reach.';
  return { unit, item, target };
}

function execUseItem(ctx: Ctx, u: ItemUse): void {
  const { content, state } = ctx;
  const { unit, item } = u;
  const use = item.use!;
  if (state.mode === 'combat') { unit.ap -= use.apCost; bumpActs(unit); }
  const entry = state.inventory.find((i) => i.item === item.id)!;
  entry.qty -= 1;
  if (entry.qty <= 0) state.inventory.splice(state.inventory.indexOf(entry), 1);
  const saved = ctx.events;
  ctx.events = [];
  const results: TargetResult[] = [];
  const resFor = (id: Id): TargetResult => {
    let r = results.find((x) => x.unitId === id);
    if (!r) { r = blankResult(id); results.push(r); }
    return r;
  };
  for (const e of use.effects) {
    if (e.type === 'heal' && u.target) {
      const res = resFor(u.target.id);
      const h = healUnit(ctx, u.target, sumDice(rollDice(state, e.dice)) + e.bonus, !!e.revive, unit.id);
      res.healed += h.healed;
      if (h.revived) res.revived = true;
    } else if (e.type === 'status' && u.target) {
      const res = resFor(u.target.id);
      const r = applyStatus(ctx, u.target, e.status, e.duration, e.potency, unit.id);
      if (r.applied) res.statusesApplied.push(r.applied);
      for (const rem of r.removed) res.statusesRemoved.push(rem);
    } else if (e.type === 'damageArea' && u.tile) {
      const raw = sumDice(rollDice(state, e.dice)) + e.bonus;
      for (const t of Object.values(state.units)) {
        if (t.team === unit.team || t.downed || cheb(t.pos, u.tile) > e.radius) continue;
        const res = resFor(t.id);
        mergeDamage(res, dealDamage(ctx, t, raw, e.damageType, unit.id));
        if (e.status && alive(ctx, t)) {
          const r = applyStatus(ctx, t, e.status, 2, undefined, unit.id);
          if (r.applied) res.statusesApplied.push(r.applied);
          for (const rem of r.removed) res.statusesRemoved.push(rem);
        }
        res.downed = !alive(ctx, t);
      }
    }
  }
  const buffered = ctx.events;
  ctx.events = saved;
  const ev: Extract<GameEvent, { type: 'itemUsed' }> = { type: 'itemUsed', unitId: unit.id, item: item.id, results };
  if (u.target) ev.targetId = u.target.id;
  if (u.tile) ev.tile = copy(u.tile);
  emit(ctx, ev);
  for (const b of buffered) ctx.events.push(b);
  const notes: string[] = [];
  for (const r of results) {
    const t = state.units[r.unitId]; if (!t) continue;
    if (r.healed > 0) notes.push(`${nm(ctx, t)} +${r.healed} hp${r.revived ? ' (revived)' : ''}`);
    else if (r.damage > 0) notes.push(`${nm(ctx, t)} −${r.damage} hp${r.downed ? ' — down!' : ''}`);
  }
  const outcome = notes.join(', ');
  log(ctx, 'action', `${nm(ctx, unit)} uses ${item.name}${u.target && u.target.id !== unit.id ? ` on ${nm(ctx, u.target)}` : ''}${outcome ? `: ${outcome}` : ''}${/[.!?]$/.test(outcome) ? '' : '.'}`);
}

function execMove(ctx: Ctx, unit: UnitState, to: Vec2): void {
  const { content, state } = ctx;
  const g = makeGrid(content, state);
  const pm = dijkstra(g, unit.pos.x, unit.pos.y, { mover: unit });
  const full = pathFrom(pm, to.x, to.y) ?? [];
  const start = copy(unit.pos);
  const zones = state.combat?.zones ?? [];
  const saved = ctx.events;
  ctx.events = [];
  let remaining = unit.movesLeft;
  let x = start.x, y = start.y;
  const walked: { p: Vec2; rem: number }[] = [];
  for (const p of full) {
    const c = stepCost(g, x, y, p.x, p.y);
    if (c < 0 || c > remaining) break;
    remaining -= c;
    x = p.x; y = p.y;
    // walking into hostile frost bites immediately: the rest of this turn's movement is halved
    if (!hasStatus(unit, 'chilled') && zones.some((z) => z.kind === 'frost' && inZone(z, p) && zoneHostileTo(state, z, unit))) {
      unit.pos = copy(p);
      if (frostCheck(ctx, unit)) remaining = Math.floor(remaining / 2);
    }
    walked.push({ p, rem: remaining });
  }
  // a walk cut short by frost never ends on an occupied tile
  let n = walked.length;
  while (n > 0 && !canStop(g, idx(g, walked[n - 1].p.x, walked[n - 1].p.y), unit)) n--;
  const frostEvents = ctx.events;
  ctx.events = saved;
  unit.pos = start;
  unit.movesLeft = Math.max(0, Math.min(remaining, n > 0 ? walked[n - 1].rem : remaining));
  bumpActs(unit);
  if (n === 0) {
    for (const b of frostEvents) ctx.events.push(b);
    return;
  }
  const path = walked.slice(0, n).map((w) => copy(w.p));
  place(unit, path[n - 1], n > 1 ? path[n - 2] : start);
  emit(ctx, { type: 'unitMoved', unitId: unit.id, path, mode: 'walk' });
  for (const b of frostEvents) ctx.events.push(b);
  if (unit.team === 'heroes') {
    for (const p of path) {
      for (const t of enterTriggersAt(ctx, p)) fireTrigger(ctx, t, unit.id);
      if (blocked(state)) break;
    }
  }
}

function execExplore(ctx: Ctx, leader: UnitState, to: Vec2): void {
  const { content, state } = ctx;
  const g = makeGrid(content, state);
  const pm = dijkstra(g, leader.pos.x, leader.pos.y);
  let path = pathFrom(pm, to.x, to.y) ?? [];
  let fired: TriggerDef[] = [];
  let halted: TriggerDef | undefined;
  for (let i = 0; i < path.length; i++) {
    const trig = enterTriggersAt(ctx, path[i]);
    if (!trig.length) continue;
    // a danger the party already knows about is not walked into: stop on the tile before it
    halted = trig.find((t) => t.halt && evalCondition(content, state, t.halt.when));
    if (halted) path = path.slice(0, i); else { path = path.slice(0, i + 1); fired = trig; }
    break;
  }
  const warn = (): void => { if (halted?.halt) { emit(ctx, { type: 'narrate', text: halted.halt.text }); log(ctx, 'story', halted.halt.text); } };
  if (!path.length) { warn(); return; }
  const origin = copy(leader.pos);
  const dest = path[path.length - 1];
  const followers = heroes(state).filter((h) => h.id !== leader.id && !h.downed);
  const moves: { unitId: Id; path: Vec2[] }[] = [{ unitId: leader.id, path: path.map(copy) }];

  // candidate tiles around the destination, nearest first, trailing behind the leader
  const steps = bfsSteps(g, dest.x, dest.y);
  const armedTiles = (p: Vec2) => content.scenario.triggers.some((t) => t.when.type === 'enterTiles' && t.when.board === state.boardId && inRects(t.when.rects, p) && triggerArmed(ctx, t));
  const cands: { i: number; d: number; back: number; armed: boolean }[] = [];
  for (let i = 0; i < steps.dist.length; i++) {
    const d = steps.dist[i];
    if (d >= INF || d === 0 || d > 6) continue;
    const p = { x: i % g.w, y: Math.floor(i / g.w) };
    cands.push({ i, d, back: cheb(p, origin), armed: armedTiles(p) });
  }
  cands.sort((a, b) => Number(a.armed) - Number(b.armed) || a.d - b.d || a.back - b.back || a.i - b.i);
  const pool = cands.slice(0, followers.length);
  const taken = new Set<number>();
  for (const f of followers) {
    let best = -1, bestD = INF;
    for (const c of pool) {
      if (taken.has(c.i)) continue;
      const d = cheb(f.pos, { x: c.i % g.w, y: Math.floor(c.i / g.w) });
      if (d < bestD) { bestD = d; best = c.i; }
    }
    if (best < 0) continue;
    taken.add(best);
    const target = { x: best % g.w, y: Math.floor(best / g.w) };
    if (target.x === f.pos.x && target.y === f.pos.y) continue;
    const fpm = dijkstra(g, f.pos.x, f.pos.y);
    const fp = pathFrom(fpm, target.x, target.y) ?? [target];
    moves.push({ unitId: f.id, path: fp.map(copy) });
    place(f, target, fp.length > 1 ? fp[fp.length - 2] : f.pos);
  }
  place(leader, dest, path.length > 1 ? path[path.length - 2] : origin);
  emit(ctx, { type: 'partyMoved', moves });
  for (const t of fired) fireTrigger(ctx, t, leader.id);
  warn();
}

function execInteract(ctx: Ctx, unit: UnitState, obj: ObjectDef, inter: InteractionDef): void {
  const { state } = ctx;
  if (state.mode === 'combat') { unit.ap -= inter.apCost ?? 1; bumpActs(unit); }
  face(unit, obj.pos);
  emit(ctx, { type: 'interaction', unitId: unit.id, objectId: obj.id, interactionId: inter.id });
  log(ctx, 'action', `${nm(ctx, unit)}: ${inter.label}.`);
  if (inter.check) {
    const ok = rollCheck(ctx, unit, inter.check.stat, inter.check.dc, inter.check.label);
    runEffects(ctx, ok ? inter.effects : inter.failEffects ?? [], unit.id);
  } else {
    runEffects(ctx, inter.effects, unit.id);
  }
}

function resumeAfterPause(ctx: Ctx, first: Effect[], actor: Id | undefined): void {
  const { state } = ctx;
  state.mode = state.resumeMode === 'combat' && state.combat ? 'combat' : state.combat ? 'combat' : 'explore';
  const pending = state.pendingEffects;
  state.pendingEffects = [];
  const who = actor ?? state.pendingActorId ?? state.playerHeroId;
  delete state.pendingActorId;
  runEffects(ctx, [...first, ...pending], who);
}

function execute(ctx: Ctx, action: Action): void {
  const { content, state } = ctx;
  switch (action.type) {
    case 'move':
      execMove(ctx, state.units[action.unitId], action.to);
      break;
    case 'explore':
      execExplore(ctx, state.units[action.unitId], action.to);
      break;
    case 'ability': {
      const unit = state.units[action.unitId];
      const use = resolveUse(content, state, makeGrid(content, state), unit, content.abilities[action.abilityId], action.targetId, action.tile);
      if (typeof use !== 'string') execAbility(ctx, unit, use);
      break;
    }
    case 'endTurn': {
      const unit = state.units[action.unitId];
      endOfTurnBookkeeping(ctx, unit);
      emit(ctx, { type: 'turnEnded', unitId: unit.id });
      state.combat!.turnIndex++;
      runTurnStart(ctx);
      break;
    }
    case 'interact': {
      const r = resolveInteraction(content, state, makeGrid(content, state), action.unitId, action.objectId, action.interactionId);
      if (typeof r !== 'string' && r.inter) execInteract(ctx, state.units[action.unitId], r.obj, r.inter);
      break;
    }
    case 'useItem': {
      const r = resolveItemUse(content, state, action);
      if (typeof r !== 'string') execUseItem(ctx, r);
      break;
    }
    case 'dialogueAdvance': {
      const dlg = state.dialogue!;
      const def = content.scenario.dialogues.find((d) => d.id === dlg.id);
      if (def && dlg.line + 1 < def.lines.length) {
        dlg.line++;
        emit(ctx, { type: 'dialogueLine', id: dlg.id, line: dlg.line });
        const l = def.lines[dlg.line];
        log(ctx, 'story', `${speakerName(ctx, l.speaker)}: ${l.text}`);
        break;
      }
      delete state.dialogue;
      emit(ctx, { type: 'dialogueEnded', id: dlg.id });
      resumeAfterPause(ctx, def?.then ?? [], undefined);
      break;
    }
    case 'choose': {
      const ch = state.choice!;
      const o = ch.options[action.index];
      delete state.choice;
      emit(ctx, { type: 'choiceMade', index: action.index, label: o.label });
      log(ctx, 'story', `Chose: ${o.label}`);
      const actor = action.unitId ?? state.playerHeroId;
      delete state.pendingActorId;
      resumeAfterPause(ctx, o.effects, actor);
      break;
    }
    case 'setOrder': {
      const u = state.units[action.unitId];
      u.order = action.order;
      if (action.focusTargetId !== undefined) u.focusTargetId = action.focusTargetId;
      else if (action.order !== 'focus') delete u.focusTargetId;
      emit(ctx, { type: 'orderChanged', unitId: u.id, order: u.order });
      break;
    }
    case 'setControl':
      state.controlMode = action.mode;
      if (action.heroId !== undefined) state.playerHeroId = action.heroId;
      applyControl(state);
      break;
    case 'gm':
      if (state.mode === 'dialogue' || state.mode === 'choice') queuePending(state, action.effects, undefined);
      else runEffects(ctx, action.effects, state.playerHeroId);
      break;
  }
}

/**
 * The only way to change a game. Validates first; an illegal action leaves the state untouched.
 * On success the state is mutated in place and the events are returned in playback order.
 */
export function dispatch(content: ContentDB, state: GameState, action: Action): DispatchResult {
  const error = validateAction(content, state, action);
  if (error) return { ok: false, error };
  const ctx = newCtx(content, state);
  execute(ctx, action);
  settle(ctx);
  return { ok: true, events: ctx.events };
}

// ───────────────────────────── save / load ─────────────────────────────
export function serialize(state: GameState): string {
  return JSON.stringify(state);
}

export function deserialize(json: string): GameState {
  const data = JSON.parse(json) as GameState;
  if (!data || typeof data !== 'object' || data.version !== SAVE_VERSION) {
    throw new Error(`Unsupported save version: ${String((data as { version?: unknown } | null)?.version)} (expected ${SAVE_VERSION})`);
  }
  return data;
}

export { objectState, DIRS };
