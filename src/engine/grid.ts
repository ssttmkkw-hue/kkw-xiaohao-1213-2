import type { BoardDef, ContentDB, GameState, Id, ObjectDef, TerrainDef, UnitState, Vec2 } from './types';
import { evalCondition } from './conditions';

/** World height of one elevation level. */
export const LEVEL_HEIGHT = 0.3;

/** 8 directions indexed by facing: 0 = +y (south), then clockwise seen from above (S, SW, W, NW, N, NE, E, SE). */
export const DIRS: readonly (readonly [number, number])[] = [
  [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1], [1, 0], [1, 1],
];
/** neighbour visiting order: orthogonal first so equal-cost paths look natural */
const STEP_ORDER = [0, 2, 4, 6, 1, 3, 5, 7];
const VOID: TerrainDef = { kind: 'void', walkable: false, cost: 1, blocksSight: true };
export const INF = 1e9;

export function cheb(a: Vec2, b: Vec2): number {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
}
export function sameTile(a: Vec2, b: Vec2): boolean { return a.x === b.x && a.y === b.y; }

export function facingFromDelta(dx: number, dy: number, fallback = 0): number {
  const sx = Math.sign(dx), sy = Math.sign(dy);
  for (let i = 0; i < 8; i++) if (DIRS[i][0] === sx && DIRS[i][1] === sy) return i;
  return fallback;
}

// ───────────────────────────── static board data ─────────────────────────────
interface BoardStatic {
  walk: Uint8Array;
  cost: Uint8Array;
  elev: Uint8Array;
  opaque: Uint8Array;
  /** per tile: indices into board.regions containing it (undefined = none) */
  regionsAt: (number[] | undefined)[];
}
const staticCache = new WeakMap<BoardDef, BoardStatic>();

export function boardTerrain(board: BoardDef, x: number, y: number): TerrainDef {
  if (x < 0 || y < 0 || x >= board.width || y >= board.height) return VOID;
  const row = board.tiles[y];
  const ch = row !== undefined ? row[x] : undefined;
  return (ch !== undefined && board.legend[ch]) || VOID;
}
export function boardElevation(board: BoardDef, x: number, y: number): number {
  if (x < 0 || y < 0 || x >= board.width || y >= board.height) return 0;
  const row = board.elevation[y];
  const n = row !== undefined ? Number(row[x]) : 0;
  return Number.isFinite(n) ? n : 0;
}

function staticOf(board: BoardDef): BoardStatic {
  let s = staticCache.get(board);
  if (s) return s;
  const n = board.width * board.height;
  s = { walk: new Uint8Array(n), cost: new Uint8Array(n), elev: new Uint8Array(n), opaque: new Uint8Array(n), regionsAt: new Array(n) };
  for (let y = 0; y < board.height; y++) {
    for (let x = 0; x < board.width; x++) {
      const i = y * board.width + x;
      const t = boardTerrain(board, x, y);
      s.walk[i] = t.walkable ? 1 : 0;
      s.cost[i] = Math.max(1, t.cost);
      s.opaque[i] = t.blocksSight ? 1 : 0;
      s.elev[i] = boardElevation(board, x, y);
    }
  }
  board.regions.forEach((r, ri) => {
    for (const rc of r.rects) {
      for (let y = rc.y; y < rc.y + rc.h; y++) {
        for (let x = rc.x; x < rc.x + rc.w; x++) {
          if (x < 0 || y < 0 || x >= board.width || y >= board.height) continue;
          const i = y * board.width + x;
          (s!.regionsAt[i] ??= []).push(ri);
        }
      }
    }
  });
  staticCache.set(board, s);
  return s;
}

// ───────────────────────────── objects ─────────────────────────────
export function objectFootprint(obj: ObjectDef): Vec2[] {
  const w = obj.size?.w ?? 1, h = obj.size?.h ?? 1;
  const out: Vec2[] = [];
  for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) out.push({ x: obj.pos.x + dx, y: obj.pos.y + dy });
  return out;
}

function matchesState(rule: string[] | 'always' | 'never', s: string): boolean {
  if (rule === 'always') return true;
  if (rule === 'never') return false;
  return rule.includes(s);
}

export function findObject(content: ContentDB, objectId: Id): { board: BoardDef; obj: ObjectDef } | undefined {
  for (const b of Object.values(content.boards)) {
    const obj = b.objects.find((o) => o.id === objectId);
    if (obj) return { board: b, obj };
  }
  return undefined;
}

// ───────────────────────────── dynamic grid ─────────────────────────────
/** A snapshot of everything that affects movement / sight on one board. Cheap to build; never stored in state. */
export interface Grid {
  board: BoardDef;
  w: number;
  h: number;
  /** terrain walkable AND revealed AND not blocked by an object */
  walk: Uint8Array;
  cost: Uint8Array;
  elev: Uint8Array;
  /** blocks line of sight (terrain, object, or unrevealed) */
  opaque: Uint8Array;
  revealed: Uint8Array;
  /** tile index → unit standing there (downed units included) */
  occ: Map<number, UnitState>;
}

export function makeGrid(content: ContentDB, state: GameState, boardId: Id = state.boardId): Grid {
  const board = content.boards[boardId];
  const st = staticOf(board);
  const rt = state.boards[boardId];
  const n = board.width * board.height;
  const walk = new Uint8Array(n), opaque = new Uint8Array(n), revealed = new Uint8Array(n);
  const regionOpen = board.regions.map((r) => !r.hidden || (rt ? rt.revealed.includes(r.id) : false));
  for (let i = 0; i < n; i++) {
    const regs = st.regionsAt[i];
    let rev = 1;
    if (regs) {
      rev = 0;
      for (const ri of regs) if (regionOpen[ri]) { rev = 1; break; }
    }
    revealed[i] = rev;
    walk[i] = st.walk[i] && rev ? 1 : 0;
    opaque[i] = st.opaque[i] || !rev ? 1 : 0;
  }
  for (const obj of board.objects) {
    if (obj.visibleWhen && !evalCondition(content, state, obj.visibleWhen)) continue;
    const s = rt?.objects[obj.id]?.state ?? obj.state;
    const blocks = matchesState(obj.blocksWhen ?? 'always', s);
    const sight = matchesState(obj.blocksSightWhen ?? 'never', s);
    if (!blocks && !sight) continue;
    for (const t of objectFootprint(obj)) {
      if (t.x < 0 || t.y < 0 || t.x >= board.width || t.y >= board.height) continue;
      const i = t.y * board.width + t.x;
      if (blocks) walk[i] = 0;
      if (sight) opaque[i] = 1;
    }
  }
  const g: Grid = { board, w: board.width, h: board.height, walk, cost: st.cost, elev: st.elev, opaque, revealed, occ: new Map() };
  if (boardId === state.boardId) refreshOcc(g, state);
  return g;
}

export function refreshOcc(g: Grid, state: GameState): void {
  g.occ.clear();
  for (const id of Object.keys(state.units)) {
    const u = state.units[id];
    g.occ.set(u.pos.y * g.w + u.pos.x, u);
  }
}

export function inBounds(g: { w: number; h: number }, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < g.w && y < g.h;
}
export function idx(g: { w: number }, x: number, y: number): number { return y * g.w + x; }

/** Cost of stepping from (x,y) to the neighbouring (nx,ny), or -1 when the step is illegal. Units are NOT considered. */
export function stepCost(g: Grid, x: number, y: number, nx: number, ny: number): number {
  if (nx < 0 || ny < 0 || nx >= g.w || ny >= g.h) return -1;
  const n = ny * g.w + nx;
  if (!g.walk[n]) return -1;
  const c = y * g.w + x;
  const de = g.elev[n] - g.elev[c];
  if (de > 1 || de < -1) return -1;
  if (nx !== x && ny !== y) {
    // no corner cutting
    if (!g.walk[y * g.w + nx] || !g.walk[ny * g.w + x]) return -1;
  }
  return g.cost[n] + (de === 1 ? 1 : 0);
}

export interface MoveRules {
  /** the moving unit (allies are passable, enemies block). Omit to ignore units entirely. */
  mover?: UnitState;
  maxCost?: number;
}

export interface PathMap {
  w: number;
  dist: Int32Array;
  prev: Int32Array;
}

function unitBlocks(g: Grid, i: number, mover: UnitState | undefined): boolean {
  if (!mover) return false;
  const u = g.occ.get(i);
  if (!u || u.id === mover.id) return false;
  if (u.downed) return false;
  return u.team !== mover.team;
}

/** May `mover` end a move on tile i? (no other unit there) */
export function canStop(g: Grid, i: number, mover: UnitState | undefined): boolean {
  if (!g.walk[i]) return false;
  if (!mover) return true;
  const u = g.occ.get(i);
  return !u || u.id === mover.id;
}

/** Dijkstra over the 8-neighbourhood with terrain cost, elevation and unit blocking. */
export function dijkstra(g: Grid, sx: number, sy: number, rules: MoveRules = {}): PathMap {
  return dijkstraMulti(g, [sy * g.w + sx], rules);
}

/** Multi-source variant: distance to the nearest of several start tiles (given as tile indices). */
export function dijkstraMulti(g: Grid, starts: number[], rules: MoveRules = {}): PathMap {
  const n = g.w * g.h;
  const dist = new Int32Array(n).fill(INF);
  const key = new Int32Array(n).fill(INF);
  const prev = new Int32Array(n).fill(-1);
  const max = rules.maxCost ?? INF;
  const hk: number[] = [];
  const hi: number[] = [];
  for (const start of starts) {
    dist[start] = 0;
    key[start] = 0;
    hk.push(0);
    hi.push(start);
  }
  // binary heap of [key, index]
  const push = (k: number, i: number) => {
    let c = hk.length;
    hk.push(k); hi.push(i);
    while (c > 0) {
      const p = (c - 1) >> 1;
      if (hk[p] <= k) break;
      hk[c] = hk[p]; hi[c] = hi[p];
      c = p;
    }
    hk[c] = k; hi[c] = i;
  };
  const pop = (): number => {
    const top = hi[0];
    const k = hk.pop()!;
    const i = hi.pop()!;
    const len = hk.length;
    if (len > 0) {
      let c = 0;
      for (;;) {
        let l = 2 * c + 1;
        if (l >= len) break;
        if (l + 1 < len && hk[l + 1] < hk[l]) l++;
        if (hk[l] >= k) break;
        hk[c] = hk[l]; hi[c] = hi[l];
        c = l;
      }
      hk[c] = k; hi[c] = i;
    }
    return top;
  };
  while (hk.length) {
    const topKey = hk[0];
    const cur = pop();
    if (topKey > key[cur]) continue;
    const cx = cur % g.w, cy = (cur - cx) / g.w;
    for (const d of STEP_ORDER) {
      const nx = cx + DIRS[d][0], ny = cy + DIRS[d][1];
      const sc = stepCost(g, cx, cy, nx, ny);
      if (sc < 0) continue;
      const ni = ny * g.w + nx;
      if (unitBlocks(g, ni, rules.mover)) continue;
      const nd = dist[cur] + sc;
      if (nd > max) continue;
      // tie-break: fewer diagonal steps
      const nk = key[cur] + sc * 64 + (d & 1);
      if (nk < key[ni]) {
        key[ni] = nk;
        dist[ni] = nd;
        prev[ni] = cur;
        push(nk, ni);
      }
    }
  }
  return { w: g.w, dist, prev };
}

/** Path from the PathMap's origin to (x,y): excludes the start tile, includes the destination. */
export function pathFrom(pm: PathMap, x: number, y: number): Vec2[] | null {
  let i = y * pm.w + x;
  if (pm.dist[i] >= INF) return null;
  const out: Vec2[] = [];
  while (pm.prev[i] !== -1) {
    out.push({ x: i % pm.w, y: Math.floor(i / pm.w) });
    i = pm.prev[i];
  }
  out.reverse();
  return out;
}

/** Breadth-first step counts (each step = 1 regardless of terrain cost) honouring the same passability rules. */
export function bfsSteps(g: Grid, sx: number, sy: number, rules: MoveRules & { maxSteps?: number } = {}): PathMap {
  const n = g.w * g.h;
  const dist = new Int32Array(n).fill(INF);
  const prev = new Int32Array(n).fill(-1);
  const max = rules.maxSteps ?? INF;
  const start = sy * g.w + sx;
  dist[start] = 0;
  const queue = [start];
  for (let q = 0; q < queue.length; q++) {
    const cur = queue[q];
    if (dist[cur] >= max) continue;
    const cx = cur % g.w, cy = (cur - cx) / g.w;
    for (const d of STEP_ORDER) {
      const nx = cx + DIRS[d][0], ny = cy + DIRS[d][1];
      if (stepCost(g, cx, cy, nx, ny) < 0) continue;
      const ni = ny * g.w + nx;
      if (dist[ni] < INF) continue;
      if (unitBlocks(g, ni, rules.mover)) continue;
      dist[ni] = dist[cur] + 1;
      prev[ni] = cur;
      queue.push(ni);
    }
  }
  return { w: g.w, dist, prev };
}

/** Movement cost of walking `path` from (sx,sy); -1 if any step is illegal. */
export function pathCostOf(g: Grid, sx: number, sy: number, path: Vec2[]): number {
  let x = sx, y = sy, total = 0;
  for (const p of path) {
    if (Math.abs(p.x - x) > 1 || Math.abs(p.y - y) > 1) return -1;
    const c = stepCost(g, x, y, p.x, p.y);
    if (c < 0) return -1;
    total += c;
    x = p.x; y = p.y;
  }
  return total;
}

// ───────────────────────────── line of sight ─────────────────────────────
/**
 * Supercover line between tile centres. Blocked when any tile the line passes through (endpoints excluded) is opaque.
 * A line passing exactly through a tile corner is only blocked when both tiles flanking the corner are opaque.
 */
export function lineOfSight(g: Grid, ax: number, ay: number, bx: number, by: number): boolean {
  if (!inBounds(g, ax, ay) || !inBounds(g, bx, by)) return false;
  if (!g.revealed[ay * g.w + ax] || !g.revealed[by * g.w + bx]) return false;
  const nx = Math.abs(bx - ax), ny = Math.abs(by - ay);
  const sx = bx > ax ? 1 : -1, sy = by > ay ? 1 : -1;
  let x = ax, y = ay;
  for (let ix = 0, iy = 0; ix < nx || iy < ny;) {
    const decision = (1 + 2 * ix) * ny - (1 + 2 * iy) * nx;
    if (decision === 0) {
      if (g.opaque[y * g.w + (x + sx)] && g.opaque[(y + sy) * g.w + x]) return false;
      x += sx; y += sy; ix++; iy++;
    } else if (decision < 0) {
      x += sx; ix++;
    } else {
      y += sy; iy++;
    }
    if (x === bx && y === by) return true;
    if (g.opaque[y * g.w + x]) return false;
  }
  return true;
}

/** Tiles on the ray from `from` through `through`, up to `length` tiles, stopping before the first sight blocker. */
export function traceLine(g: Grid, from: Vec2, through: Vec2, length: number): Vec2[] {
  const dx = through.x - from.x, dy = through.y - from.y;
  const m = Math.max(Math.abs(dx), Math.abs(dy));
  const out: Vec2[] = [];
  if (m === 0) return out;
  const rnd = (v: number) => Math.sign(v) * Math.floor(Math.abs(v) + 0.5);
  for (let i = 1; i <= length; i++) {
    const x = from.x + rnd((i * dx) / m), y = from.y + rnd((i * dy) / m);
    if (!inBounds(g, x, y)) break;
    if (g.opaque[y * g.w + x]) break;
    out.push({ x, y });
  }
  return out;
}

export function unitAt(state: GameState, x: number, y: number): UnitState | undefined {
  for (const id of Object.keys(state.units)) {
    const u = state.units[id];
    if (u.pos.x === x && u.pos.y === y) return u;
  }
  return undefined;
}
