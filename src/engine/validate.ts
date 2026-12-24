/**
 * Static validation of effect lists. Used by the `gm` action (the future AI Game Master entry point) and by the
 * content tests: every id must exist and every position must be legal before anything is executed.
 */
import type { CheckStat, CompanionOrder, Condition, ContentDB, DamageType, Effect, GameState, StatusId, UnitSelector } from './types';
import { findObject, makeGrid } from './grid';

const DAMAGE_TYPES: DamageType[] = ['slash', 'pierce', 'crush', 'arcane', 'fire', 'frost', 'radiant', 'nature'];
const CHECK_STATS: CheckStat[] = ['might', 'arcana', 'finesse', 'spirit'];
export const ORDERS: CompanionOrder[] = ['follow', 'defend', 'focus', 'stayBack', 'healFirst'];

const isStr = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isPrim = (v: unknown) => typeof v === 'string' || typeof v === 'boolean' || isNum(v);

export function validateCondition(content: ContentDB, cond: unknown, where: string): string | null {
  if (cond === undefined) return null;
  if (!cond || typeof cond !== 'object') return `${where}: condition must be an object`;
  const c = cond as Record<string, unknown>;
  if ('flag' in c) return isStr(c.flag) ? null : `${where}: flag must be a string`;
  if ('notFlag' in c) return isStr(c.notFlag) ? null : `${where}: notFlag must be a string`;
  if ('object' in c || 'objectNot' in c) {
    const id = ('object' in c ? c.object : c.objectNot) as unknown;
    if (!isStr(id) || !findObject(content, id)) return `${where}: unknown object "${String(id)}"`;
    return isStr(c.state) ? null : `${where}: object condition needs a state`;
  }
  if ('hasItem' in c) return isStr(c.hasItem) && content.items[c.hasItem] ? null : `${where}: unknown item "${String(c.hasItem)}"`;
  if ('inCombat' in c) return typeof c.inCombat === 'boolean' ? null : `${where}: inCombat must be boolean`;
  if ('all' in c || 'any' in c) {
    const list = ('all' in c ? c.all : c.any) as unknown;
    if (!Array.isArray(list)) return `${where}: all/any must be a list`;
    for (const sub of list) {
      const e = validateCondition(content, sub, where);
      if (e) return e;
    }
    return null;
  }
  return `${where}: unknown condition`;
}

function validateSelector(content: ContentDB, who: unknown, where: string): string | null {
  if (who === 'party' || who === 'actor' || who === 'enemies') return null;
  if (who && typeof who === 'object' && isStr((who as { def?: unknown }).def)) {
    return content.units[(who as { def: string }).def] ? null : `${where}: unknown unit "${(who as { def: string }).def}"`;
  }
  return `${where}: bad unit selector`;
}

/**
 * Returns null when every effect in the list (recursively) is well-formed and refers to existing content,
 * otherwise a human-readable error. `state` is used for position / situation checks (spawn tiles, encounters).
 */
export function validateEffects(content: ContentDB, state: GameState, effects: unknown, where = 'effects'): string | null {
  if (!Array.isArray(effects)) return `${where}: expected a list of effects`;
  for (let i = 0; i < effects.length; i++) {
    const err = validateEffect(content, state, effects[i], `${where}[${i}]`);
    if (err) return err;
  }
  return null;
}

function validateEffect(content: ContentDB, state: GameState, effect: unknown, where: string): string | null {
  if (!effect || typeof effect !== 'object') return `${where}: effect must be an object`;
  const e = effect as Effect & Record<string, unknown>;
  const sc = content.scenario;
  switch (e.type) {
    case 'dialogue':
      return sc.dialogues.some((d) => d.id === e.id) ? null : `${where}: unknown dialogue "${String(e.id)}"`;
    case 'bark': {
      if (!isStr(e.text)) return `${where}: bark needs text`;
      if (e.speaker === 'actor') return null;
      if (isStr(e.speaker) && (content.units[e.speaker] || state.units[e.speaker] || findObject(content, e.speaker))) return null;
      return `${where}: unknown speaker "${String(e.speaker)}"`;
    }
    case 'narrate':
      return isStr(e.text) ? null : `${where}: narrate needs text`;
    case 'setFlag':
      return isStr(e.flag) && isPrim(e.value) ? null : `${where}: setFlag needs a flag name and a primitive value`;
    case 'setObject':
      if (!isStr(e.object) || !findObject(content, e.object)) return `${where}: unknown object "${String(e.object)}"`;
      return isStr(e.state) ? null : `${where}: setObject needs a state`;
    case 'reveal':
      return Object.values(content.boards).some((b) => b.regions.some((r) => r.id === e.region)) ? null : `${where}: unknown region "${String(e.region)}"`;
    case 'giveItem':
    case 'takeItem':
      if (!isStr(e.item) || !content.items[e.item]) return `${where}: unknown item "${String(e.item)}"`;
      if (e.qty !== undefined && !(Number.isInteger(e.qty) && e.qty > 0)) return `${where}: qty must be a positive integer`;
      return null;
    case 'objective':
      if (!isStr(e.id)) return `${where}: objective needs an id`;
      if (!state.objectives.some((o) => o.id === e.id) && !isStr(e.text) && !e.done) return `${where}: a new objective needs text`;
      return null;
    case 'startEncounter': {
      const enc = sc.encounters.find((x) => x.id === e.id);
      if (!enc) return `${where}: unknown encounter "${String(e.id)}"`;
      return null;
    }
    case 'travel': {
      const b = isStr(e.board) ? content.boards[e.board] : undefined;
      if (!b) return `${where}: unknown board "${String(e.board)}"`;
      if (!isStr(e.spawn) || !b.spawns[e.spawn]?.length) return `${where}: board "${e.board}" has no spawn "${String(e.spawn)}"`;
      if (e.chapter !== undefined && !sc.chapters.some((c) => c.id === e.chapter)) return `${where}: unknown chapter ${String(e.chapter)}`;
      return null;
    }
    case 'heal':
      if (!(e.amount === 'full' || (isNum(e.amount) && e.amount >= 0))) return `${where}: heal amount must be a number or "full"`;
      return validateSelector(content, e.who, where);
    case 'damage':
      if (!(isNum(e.amount) && e.amount >= 0)) return `${where}: damage amount must be a non-negative number`;
      if (!DAMAGE_TYPES.includes(e.damageType)) return `${where}: unknown damage type "${String(e.damageType)}"`;
      return validateSelector(content, e.who, where);
    case 'status':
      if (!content.statuses[e.status as StatusId]) return `${where}: unknown status "${String(e.status)}"`;
      if (!(Number.isInteger(e.duration) && e.duration >= 1)) return `${where}: status duration must be ≥ 1`;
      if (e.potency !== undefined && !isNum(e.potency)) return `${where}: potency must be a number`;
      return validateSelector(content, e.who, where);
    case 'check':
      if (!CHECK_STATS.includes(e.stat)) return `${where}: unknown check stat "${String(e.stat)}"`;
      if (!isNum(e.dc)) return `${where}: check needs a dc`;
      if (!isStr(e.label)) return `${where}: check needs a label`;
      if (e.who !== 'actor' && e.who !== 'best') return `${where}: check.who must be "actor" or "best"`;
      return validateEffects(content, state, e.success, `${where}.success`) ?? validateEffects(content, state, e.fail, `${where}.fail`);
    case 'choice': {
      if (!isStr(e.prompt)) return `${where}: choice needs a prompt`;
      if (!Array.isArray(e.options) || e.options.length === 0) return `${where}: choice needs at least one option`;
      for (let i = 0; i < e.options.length; i++) {
        const o = e.options[i];
        if (!o || !isStr(o.label)) return `${where}.options[${i}]: option needs a label`;
        const ce = validateCondition(content, o.when, `${where}.options[${i}].when`);
        if (ce) return ce;
        if (o.check && (!CHECK_STATS.includes(o.check.stat) || !isNum(o.check.dc))) return `${where}.options[${i}]: bad check badge`;
        const ee = validateEffects(content, state, o.effects, `${where}.options[${i}].effects`);
        if (ee) return ee;
      }
      return null;
    }
    case 'spawn': {
      const def = isStr(e.defId) ? content.units[e.defId] : undefined;
      if (!def) return `${where}: unknown unit "${String(e.defId)}"`;
      if (def.team !== 'enemies') return `${where}: only enemy units can be spawned`;
      const p = e.pos;
      if (!p || !Number.isInteger(p.x) || !Number.isInteger(p.y)) return `${where}: spawn needs an integer position`;
      const g = makeGrid(content, state);
      if (p.x < 0 || p.y < 0 || p.x >= g.w || p.y >= g.h) return `${where}: spawn position (${p.x},${p.y}) is off the board`;
      const i = p.y * g.w + p.x;
      if (!g.walk[i]) return `${where}: spawn position (${p.x},${p.y}) is not a free, revealed, walkable tile`;
      if (g.occ.has(i)) return `${where}: spawn position (${p.x},${p.y}) is occupied`;
      if (e.id !== undefined && (!isStr(e.id) || state.units[e.id])) return `${where}: unit id "${String(e.id)}" is already in use`;
      return null;
    }
    case 'atmosphere':
      return isStr(e.preset) ? null : `${where}: atmosphere needs a preset`;
    case 'decision':
    case 'secret':
      return isStr(e.id) && isStr(e.text) ? null : `${where}: ${e.type} needs an id and text`;
    case 'if':
      return validateCondition(content, e.when, `${where}.when`)
        ?? (e.when === undefined ? `${where}: if needs a condition` : null)
        ?? validateEffects(content, state, e.then, `${where}.then`)
        ?? (e.else === undefined ? null : validateEffects(content, state, e.else, `${where}.else`));
    case 'complete':
      return isStr(e.outcome) ? null : `${where}: complete needs an outcome`;
    default:
      return `${where}: unknown effect type "${String((e as { type?: unknown }).type)}"`;
  }
}

/** Extra situation checks applied to GM-issued effects only (authored scripts are trusted to sequence correctly). */
export function validateGmSituation(content: ContentDB, state: GameState, effects: Effect[], where = 'effects'): string | null {
  for (let i = 0; i < effects.length; i++) {
    const e = effects[i];
    const w = `${where}[${i}]`;
    if (e.type === 'startEncounter') {
      if (state.combat) return `${w}: a battle is already under way`;
      const enc = content.scenario.encounters.find((x) => x.id === e.id)!;
      if (enc.board !== state.boardId) return `${w}: encounter "${e.id}" belongs to board "${enc.board}"`;
    }
    if (e.type === 'reveal' && !content.boards[state.boardId].regions.some((r) => r.id === e.region)) {
      return `${w}: region "${e.region}" is not on the current board`;
    }
    let nested: string | null = null;
    if (e.type === 'if') nested = validateGmSituation(content, state, e.then, `${w}.then`) ?? (e.else ? validateGmSituation(content, state, e.else, `${w}.else`) : null);
    if (e.type === 'check') nested = validateGmSituation(content, state, e.success, `${w}.success`) ?? validateGmSituation(content, state, e.fail, `${w}.fail`);
    if (e.type === 'choice') for (const o of e.options) nested = nested ?? validateGmSituation(content, state, o.effects, `${w}.options`);
    if (nested) return nested;
  }
  return null;
}

export type { UnitSelector, Condition };
