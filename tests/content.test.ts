import { describe, expect, it } from 'vitest';
import { CONTENT, HERO_IDS } from '../src/content';
import {
  boardElevation, boardTerrain, createGame, objectFootprint, validateEffects,
  type BoardDef, type Condition, type ContentDB, type Effect, type GameState, type Id, type ObjectDef, type Rect, type Vec2,
} from '../src/engine';
import { dijkstra, idx, INF, makeGrid } from '../src/engine/grid';
import { parseDice } from '../src/engine/rng';
import { validateCondition } from '../src/engine/validate';

const C: ContentDB = CONTENT;
const boards = Object.values(C.boards);
const sc = C.scenario;

/** every authored effect list with a label saying where it lives */
function effectLists(): { where: string; effects: Effect[] }[] {
  const out: { where: string; effects: Effect[] }[] = [{ where: 'startEffects', effects: sc.startEffects }];
  for (const t of sc.triggers) out.push({ where: `trigger ${t.id}`, effects: t.effects });
  for (const e of sc.encounters) {
    out.push({ where: `encounter ${e.id}.onWin`, effects: e.onWin });
    if (e.onStart) out.push({ where: `encounter ${e.id}.onStart`, effects: e.onStart });
    if (e.altWin) out.push({ where: `encounter ${e.id}.altWin`, effects: e.altWin.effects });
  }
  for (const d of sc.dialogues) if (d.then) out.push({ where: `dialogue ${d.id}.then`, effects: d.then });
  for (const b of boards) {
    for (const o of b.objects) {
      for (const i of o.interactions ?? []) {
        out.push({ where: `${b.id}/${o.id}/${i.id}`, effects: i.effects });
        if (i.failEffects) out.push({ where: `${b.id}/${o.id}/${i.id} (fail)`, effects: i.failEffects });
      }
    }
  }
  return out;
}
function walk(effects: Effect[], visit: (e: Effect) => void): void {
  for (const e of effects) {
    visit(e);
    if (e.type === 'check') { walk(e.success, visit); walk(e.fail, visit); }
    else if (e.type === 'if') { walk(e.then, visit); walk(e.else ?? [], visit); }
    else if (e.type === 'choice') for (const o of e.options) walk(o.effects, visit);
  }
}
function allEffects(): Effect[] {
  const out: Effect[] = [];
  for (const l of effectLists()) walk(l.effects, (e) => out.push(e));
  return out;
}
function conditions(): { where: string; cond: Condition }[] {
  const out: { where: string; cond: Condition }[] = [];
  for (const t of sc.triggers) if (t.condition) out.push({ where: `trigger ${t.id}`, cond: t.condition });
  for (const e of sc.encounters) {
    for (const en of e.enemies) if (en.when) out.push({ where: `encounter ${e.id}/${en.id ?? en.defId}`, cond: en.when });
    if (e.surprise?.when) out.push({ where: `encounter ${e.id}.surprise`, cond: e.surprise.when });
    if (e.altWin) out.push({ where: `encounter ${e.id}.altWin`, cond: e.altWin.when });
  }
  for (const b of boards) {
    for (const o of b.objects) {
      if (o.visibleWhen) out.push({ where: `${b.id}/${o.id}.visibleWhen`, cond: o.visibleWhen });
      for (const i of o.interactions ?? []) if (i.when) out.push({ where: `${b.id}/${o.id}/${i.id}`, cond: i.when });
    }
  }
  for (const e of allEffects()) {
    if (e.type === 'if') out.push({ where: 'if effect', cond: e.when });
    if (e.type === 'choice') for (const o of e.options) if (o.when) out.push({ where: `choice "${o.label}"`, cond: o.when });
  }
  return out;
}
const inBoard = (b: BoardDef, p: Vec2): boolean => Number.isInteger(p.x) && Number.isInteger(p.y) && p.x >= 0 && p.y >= 0 && p.x < b.width && p.y < b.height;
const rectTiles = (r: Rect): Vec2[] => {
  const out: Vec2[] = [];
  for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) out.push({ x, y });
  return out;
};

describe('content: catalogue', () => {
  it('has four heroes with four abilities each', () => {
    expect([...HERO_IDS]).toEqual(['knight', 'mage', 'ranger', 'cleric']);
    for (const id of HERO_IDS) {
      const u = C.units[id];
      expect(u.team).toBe('heroes');
      expect(u.abilities).toHaveLength(4);
      expect(u.stats.maxHp).toBeGreaterThan(0);
    }
  });

  it('units reference existing abilities and keys match ids', () => {
    for (const [key, u] of Object.entries(C.units)) {
      expect(u.id).toBe(key);
      expect(u.abilities.length).toBeGreaterThan(0);
      for (const a of u.abilities) expect(C.abilities[a], `${u.id} → ${a}`).toBeDefined();
      for (const s of Object.values(u.stats)) expect(Number.isFinite(s)).toBe(true);
      expect(u.stats.move).toBeGreaterThan(0);
    }
    for (const [key, a] of Object.entries(C.abilities)) expect(a.id).toBe(key);
    for (const [key, i] of Object.entries(C.items)) expect(i.id).toBe(key);
    for (const [key, s] of Object.entries(C.statuses)) expect(s.id).toBe(key);
  });

  it('abilities are well formed', () => {
    for (const a of Object.values(C.abilities)) {
      expect(a.apCost, a.id).toBeGreaterThanOrEqual(1);
      expect(a.apCost, a.id).toBeLessThanOrEqual(2);
      expect(a.cooldown, a.id).toBeGreaterThanOrEqual(0);
      expect(a.range, a.id).toBeGreaterThanOrEqual(0);
      if (a.damage) expect(() => parseDice(a.damage!.dice), a.id).not.toThrow();
      if (a.heal) expect(() => parseDice(a.heal!.dice), a.id).not.toThrow();
      if (a.targeting === 'self') expect(a.range, a.id).toBe(0);
      if (a.roll === 'attack') expect(a.damage, `${a.id} rolls to hit but deals no damage`).toBeDefined();
      for (const e of a.effects) {
        if (e.type === 'status') expect(C.statuses[e.status], `${a.id} → ${e.status}`).toBeDefined();
        if (e.type === 'cleanse') for (const s of e.statuses) expect(C.statuses[s], `${a.id} → ${s}`).toBeDefined();
        if (e.type === 'knockback') expect(() => parseDice(e.collideDice), a.id).not.toThrow();
        if (e.type === 'telegraph') {
          expect(() => parseDice(e.dice), a.id).not.toThrow();
          if (e.status) expect(C.statuses[e.status]).toBeDefined();
        }
        if (e.type === 'summon') expect(C.units[e.defId], `${a.id} → ${e.defId}`).toBeDefined();
      }
    }
  });

  it('items are well formed', () => {
    for (const i of Object.values(C.items)) {
      for (const e of i.use?.effects ?? []) {
        if (e.type !== 'status') expect(() => parseDice(e.dice), i.id).not.toThrow();
        if (e.type === 'status') expect(C.statuses[e.status], i.id).toBeDefined();
        if (e.type === 'damageArea' && e.status) expect(C.statuses[e.status], i.id).toBeDefined();
      }
      if (i.equip && i.equip.who !== 'party') for (const h of i.equip.who) expect(C.units[h]?.team, `${i.id} → ${h}`).toBe('heroes');
      if (i.kind === 'consumable') expect(i.use, i.id).toBeDefined();
    }
    for (const s of Object.values(C.statuses)) for (const c of s.cancels ?? []) expect(C.statuses[c]).toBeDefined();
  });
});

describe('content: boards', () => {
  it.each(boards.map((b) => [b.id, b] as const))('%s: rows, legend and elevation line up', (_id, b) => {
    expect(b.tiles).toHaveLength(b.height);
    expect(b.elevation).toHaveLength(b.height);
    b.tiles.forEach((row, y) => {
      expect(row.length, `${b.id} tiles row ${y}`).toBe(b.width);
      for (const ch of row) expect(b.legend[ch], `${b.id} row ${y}: legend key "${ch}"`).toBeDefined();
    });
    b.elevation.forEach((row, y) => {
      expect(row.length, `${b.id} elevation row ${y}`).toBe(b.width);
      expect(/^[0-9]+$/.test(row), `${b.id} elevation row ${y}`).toBe(true);
    });
  });

  it.each(boards.map((b) => [b.id, b] as const))('%s: objects, regions and spawns sit on the board', (_id, b) => {
    const ids = new Set<Id>();
    for (const o of b.objects) {
      expect(ids.has(o.id), `duplicate object id ${o.id}`).toBe(false);
      ids.add(o.id);
      for (const t of objectFootprint(o)) expect(inBoard(b, t), `${o.id} at ${t.x},${t.y}`).toBe(true);
      const iids = (o.interactions ?? []).map((i) => i.id);
      expect(new Set(iids).size, `${o.id} interaction ids`).toBe(iids.length);
    }
    const rids = b.regions.map((r) => r.id);
    expect(new Set(rids).size).toBe(rids.length);
    for (const r of b.regions) for (const rect of r.rects) for (const t of [rectTiles(rect)[0], rectTiles(rect).slice(-1)[0]]) expect(inBoard(b, t), `region ${r.id}`).toBe(true);
    expect(Object.keys(b.spawns).length).toBeGreaterThan(0);
    for (const [name, tiles] of Object.entries(b.spawns)) {
      expect(tiles.length, `${b.id}.${name} needs a tile per hero`).toBeGreaterThanOrEqual(4);
      const seen = new Set<string>();
      for (const t of tiles) {
        expect(inBoard(b, t), `spawn ${name}`).toBe(true);
        expect(boardTerrain(b, t.x, t.y).walkable, `spawn ${name} ${t.x},${t.y} must be walkable`).toBe(true);
        expect(b.objects.some((o) => (o.blocksWhen ?? 'always') !== 'never' && objectFootprint(o).some((f) => f.x === t.x && f.y === t.y)), `spawn ${name} ${t.x},${t.y} is under an object`).toBe(false);
        seen.add(`${t.x},${t.y}`);
      }
      expect(seen.size).toBe(tiles.length);
    }
  });

  it('object ids are unique across the whole adventure', () => {
    const all = boards.flatMap((b) => b.objects.map((o) => o.id));
    expect(new Set(all).size).toBe(all.length);
    const regions = boards.flatMap((b) => b.regions.map((r) => r.id));
    expect(new Set(regions).size).toBe(regions.length);
  });
});

describe('content: scenario', () => {
  const { state } = createGame(C, { seed: 1 });

  it('starts somewhere real', () => {
    expect(C.boards[sc.startBoard]).toBeDefined();
    expect(C.boards[sc.startBoard].spawns[sc.startSpawn]).toBeDefined();
    expect(sc.chapters.length).toBeGreaterThan(0);
    const dids = sc.dialogues.map((d) => d.id);
    expect(new Set(dids).size).toBe(dids.length);
    const tids = sc.triggers.map((t) => t.id);
    expect(new Set(tids).size).toBe(tids.length);
    const eids = sc.encounters.map((e) => e.id);
    expect(new Set(eids).size).toBe(eids.length);
  });

  it('every effect list passes the engine validator', () => {
    for (const l of effectLists()) expect(validateEffects(C, state, l.effects, l.where), l.where).toBeNull();
  });

  it('every condition references things that exist', () => {
    for (const c of conditions()) expect(validateCondition(C, c.cond, c.where), c.where).toBeNull();
  });

  it('flags that are read are also written somewhere', () => {
    const written = new Set<string>();
    for (const e of allEffects()) if (e.type === 'setFlag') written.add(e.flag);
    const read = new Set<string>();
    const scan = (c: Condition): void => {
      if ('flag' in c) read.add(c.flag);
      else if ('notFlag' in c) read.add(c.notFlag);
      else if ('all' in c) c.all.forEach(scan);
      else if ('any' in c) c.any.forEach(scan);
    };
    for (const c of conditions()) scan(c.cond);
    for (const t of sc.triggers) if (t.when.type === 'flagSet') read.add(t.when.flag);
    for (const f of read) expect(written.has(f), `flag "${f}" is read but never set`).toBe(true);
  });

  it('object states that are tested can actually occur', () => {
    const states = new Map<Id, Set<string>>();
    for (const b of boards) for (const o of b.objects) states.set(o.id, new Set([o.state]));
    for (const e of allEffects()) if (e.type === 'setObject') states.get(e.object)?.add(e.state);
    const scan = (c: Condition, where: string): void => {
      if ('object' in c) expect(states.get(c.object)?.has(c.state), `${where}: ${c.object} is never "${c.state}"`).toBe(true);
      else if ('all' in c) c.all.forEach((x) => scan(x, where));
      else if ('any' in c) c.any.forEach((x) => scan(x, where));
    };
    for (const c of conditions()) scan(c.cond, c.where);
    for (const b of boards) {
      for (const o of b.objects) {
        for (const list of [o.blocksWhen, o.blocksSightWhen]) {
          if (Array.isArray(list)) for (const s of list) expect(states.get(o.id)!.has(s), `${o.id} never is "${s}"`).toBe(true);
        }
      }
    }
  });

  it('dialogue speakers are units, objects or the narrator', () => {
    const objects = new Set(boards.flatMap((b) => b.objects.map((o) => o.id)));
    for (const d of sc.dialogues) {
      expect(d.lines.length, d.id).toBeGreaterThan(0);
      for (const l of d.lines) {
        expect(l.speaker === 'narrator' || !!C.units[l.speaker] || objects.has(l.speaker), `${d.id}: speaker "${l.speaker}"`).toBe(true);
        expect(l.text.length).toBeGreaterThan(0);
      }
    }
  });

  it('triggers and encounters point at legal places', () => {
    for (const t of sc.triggers) {
      const w = t.when;
      if (w.type === 'enterTiles') {
        const b = C.boards[w.board];
        expect(b, `trigger ${t.id}`).toBeDefined();
        const tiles = w.rects.flatMap(rectTiles);
        for (const p of tiles) expect(inBoard(b, p), `trigger ${t.id} ${p.x},${p.y}`).toBe(true);
        expect(tiles.some((p) => boardTerrain(b, p.x, p.y).walkable), `trigger ${t.id} has no walkable tile`).toBe(true);
      } else if (w.type === 'boardEntered') expect(C.boards[w.board], `trigger ${t.id}`).toBeDefined();
      else if (w.type === 'encounterWon') expect(sc.encounters.some((e) => e.id === w.id), `trigger ${t.id}`).toBe(true);
      else if (w.type === 'regionRevealed') expect(boards.some((b) => b.regions.some((r) => r.id === w.region)), `trigger ${t.id}`).toBe(true);
    }
    for (const e of sc.encounters) {
      const b = C.boards[e.board];
      expect(b, `encounter ${e.id}`).toBeDefined();
      expect(e.enemies.length).toBeGreaterThan(0);
      for (const en of e.enemies) {
        expect(C.units[en.defId]?.team, `${e.id}: ${en.defId}`).toBe('enemies');
        expect(inBoard(b, en.pos), `${e.id}: ${en.id ?? en.defId}`).toBe(true);
        expect(boardTerrain(b, en.pos.x, en.pos.y).walkable, `${e.id}: ${en.id ?? en.defId} at ${en.pos.x},${en.pos.y} must be walkable`).toBe(true);
        expect(b.objects.some((o) => objectFootprint(o).some((f) => f.x === en.pos.x && f.y === en.pos.y)), `${e.id}: ${en.id ?? en.defId} is placed on an object`).toBe(false);
        for (const s of en.statuses ?? []) expect(C.statuses[s.status]).toBeDefined();
      }
      // some trigger or script must start it
      expect(allEffects().some((x) => x.type === 'startEncounter' && x.id === e.id), `encounter ${e.id} is never started`).toBe(true);
    }
    const ends = allEffects().filter((x) => x.type === 'complete');
    expect(ends.length).toBeGreaterThan(0);
  });

  it('the sentinel can be calmed: its altWin pylons exist and can be darkened', () => {
    const boss = sc.encounters.find((e) => e.id === 'sentinel')!;
    expect(boss.altWin?.outcome).toBe('calmed');
    const pylons = C.boards[boss.board].objects.filter((o) => o.kind === 'pylon');
    expect(pylons).toHaveLength(3);
    for (const p of pylons) {
      expect(p.state).toBe('active');
      const darkens = (p.interactions ?? []).filter((i) => i.effects.some((e) => e.type === 'setObject' && e.object === p.id && e.state === 'dark'));
      expect(darkens.length, p.id).toBeGreaterThan(0);
    }
  });
});

describe('content: reachability', () => {
  /** A board with every region revealed and every door / gate / wall in a state that lets the party through. */
  function opened(b: BoardDef): GameState {
    const { state } = createGame(C, { seed: 1 });
    const settable = new Map<Id, string[]>();
    for (const e of allEffects()) if (e.type === 'setObject') settable.set(e.object, [...(settable.get(e.object) ?? []), e.state]);
    const rt = state.boards[b.id];
    rt.revealed = b.regions.map((r) => r.id);
    for (const o of b.objects) {
      if (!Array.isArray(o.blocksWhen) || !o.blocksWhen.includes(o.state)) continue;
      const free = (settable.get(o.id) ?? []).find((s) => !(o.blocksWhen as string[]).includes(s));
      expect(free, `${o.id} blocks the way and nothing ever opens it`).toBeDefined();
      rt.objects[o.id] = { state: free! };
    }
    return state;
  }
  const near = (o: ObjectDef): Vec2[] => objectFootprint(o).flatMap((t) => rectTiles({ x: t.x - 1, y: t.y - 1, w: 3, h: 3 }));

  it.each(boards.map((b) => [b.id, b] as const))('%s: spawns, objects, triggers and enemies are all connected', (_id, b) => {
    const state = opened(b);
    const g = makeGrid(C, state, b.id);
    const start = Object.values(b.spawns)[0][0];
    const pm = dijkstra(g, start.x, start.y);
    const ok = (p: Vec2): boolean => inBoard(b, p) && pm.dist[idx(g, p.x, p.y)] < INF;
    for (const [name, tiles] of Object.entries(b.spawns)) for (const t of tiles) expect(ok(t), `spawn ${name} ${t.x},${t.y}`).toBe(true);
    for (const o of b.objects) {
      if (!(o.interactions ?? []).length) continue;
      expect(near(o).some(ok), `${o.id} cannot be reached`).toBe(true);
    }
    for (const t of sc.triggers) {
      if (t.when.type === 'enterTiles' && t.when.board === b.id) expect(t.when.rects.flatMap(rectTiles).some(ok), `trigger ${t.id} cannot be reached`).toBe(true);
    }
    for (const e of sc.encounters) {
      if (e.board !== b.id) continue;
      for (const en of e.enemies) expect(ok(en.pos), `${e.id}: ${en.id ?? en.defId} is walled in`).toBe(true);
    }
    // nothing walkable is stranded behind scenery (catches map typos)
    let stranded = 0;
    for (let y = 0; y < b.height; y++) for (let x = 0; x < b.width; x++) if (g.walk[idx(g, x, y)] && !ok({ x, y })) stranded++;
    expect(stranded, `${b.id}: walkable tiles cut off from the start`).toBeLessThanOrEqual(6);
    expect(boardElevation(b, start.x, start.y)).toBeGreaterThanOrEqual(0);
  });

  it('boards are linked by travel effects in both directions where the story needs it', () => {
    const travels = allEffects().filter((e): e is Extract<Effect, { type: 'travel' }> => e.type === 'travel');
    for (const t of travels) {
      expect(C.boards[t.board], `travel → ${t.board}`).toBeDefined();
      expect(C.boards[t.board].spawns[t.spawn], `travel → ${t.board}.${t.spawn}`).toBeDefined();
      if (t.chapter !== undefined) expect(sc.chapters.some((c) => c.id === t.chapter)).toBe(true);
    }
    for (const b of boards) expect(b.id === sc.startBoard || travels.some((t) => t.board === b.id), `nothing leads to ${b.id}`).toBe(true);
  });
});
