import * as THREE from 'three';
import type { BoardDef } from '../../engine/types';
import type { Stage } from '../core/stage';
import { BoardContext, type BoardView } from './context';
import { buildGrass, buildSlab, buildWater } from './terrain';
import { buildObjects } from './interactives';
import { G, Sculpt, type V3 } from '../kit/geo';
import { GLOBALS, painted } from '../kit/materials';
import { PAL } from '../kit/palette';
import { mulberry32, rpick, rrange, vnoise } from '../kit/noise';
import { loopParticles, motes } from '../kit/ambient';
import { LEAF_RAMPS, WW, blob, boulder, fallenLog, shrooms, snag, strand, stump, toadstools, waystone, whisperPine, whisperTree } from './forestFlora';
import { cliffs, ferns, flagstones, forestGround, installForest, leafLitter, logBridge, roadStones, stairs } from './forestTerrain';
import { FOREST_FACTORIES, groundGlow } from './forestObjects';
import { buildRegions, lightShafts } from './forestMist';

type TreeKind = 'whisper' | 'pine' | 'snag' | 'stump' | 'stumplog' | 'chop' | 'sapling' | 'thicket';
/**
 * Hand-placed exceptions. The table camera looks north at ~40°, so anything tall hides the tiles behind it:
 * trees standing south of places the player must read stay low, narrow, bare — or become a thicket.
 */
const TREE_OVERRIDES: Record<string, [TreeKind, number]> = {
  '2,7': ['stumplog', 0], '3,6': ['snag', 1.9], '4,4': ['thicket', 0], '5,13': ['chop', 0], '13,13': ['thicket', 0], '5,15': ['stump', 0], '12,15': ['sapling', 1.25],
  '18,5': ['stump', 0], '16,5': ['thicket', 0], '17,7': ['whisper', 1.35], '16,3': ['stump', 0], '14,4': ['thicket', 0], '15,4': ['snag', 2.1],
  '2,10': ['whisper', 2.7], '1,11': ['pine', 1.9], '0,4': ['pine', 3.0], '0,3': ['whisper', 3.2], '0,6': ['pine', 2.5], '19,7': ['pine', 2.0], '19,5': ['pine', 2.8], '19,4': ['whisper', 2.9],
  '19,10': ['pine', 2.0], '19,12': ['whisper', 1.7], '0,12': ['whisper', 1.8],
  '16,14': ['pine', 1.5], '17,14': ['whisper', 1.4], '3,15': ['pine', 1.4], '14,15': ['whisper', 1.3],
};

/** Board B — Whisperwood Forest: the old road, the stream, the terrace of the Door Under the Hill. */
export function buildForest(def: BoardDef, stage: Stage): BoardView {
  const ctx = new BoardContext(def, stage, 202);
  ctx.relief = 0.05;
  const info = installForest(ctx);
  const ground = (x: number, z: number) => ctx.heightAt(x, z);
  const at = (x: number, z: number, lift = 0): V3 => [x, ctx.heightAt(x, z) + lift, z];
  const solid = new Sculpt(21), foliage = new Sculpt(22), hang = new Sculpt(23);
  const r = mulberry32(4711);
  const { W, H } = ctx;
  /** world position of the NW corner of tile (x, y): where four tiles meet, clear of every tile centre */
  const corner = (x: number, y: number, dx = 0, dz = 0): [number, number] => [x - W / 2 + dx, y - H / 2 + dz];
  const glowSpots: { x: number; z: number; color: string; r: number }[] = [];
  const glowShrooms = (x: number, z: number, seed: number, color: string = WW.shroomCyan, n = 6, scale = 1.15) => {
    shrooms(solid, at(x, z), seed, color, n, scale, 1.5, ground);
    glowSpots.push({ x, z, color, r: 0.5 * scale });
  };

  // ── terrain ──
  logBridge(ctx, solid, foliage);
  forestGround(ctx, info);
  buildSlab(ctx);
  buildWater(ctx, -0.13, [0.42, 0.05]);
  buildGrass(ctx, { count: 1200, kinds: ['ground', 'garden', 'tree', 'rock', 'rough'], colors: [WW.moss, WW.mossLight, WW.oliveLight, WW.tealLight, WW.sage, WW.tealMid], height: 0.55 });
  cliffs(ctx, info, solid, foliage, hang);
  stairs(ctx, info, solid, foliage);
  flagstones(ctx, solid, foliage);
  roadStones(ctx, solid);

  // ── the trees of the Whisperwood ──
  let seed = 1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (ctx.kind(x, y) !== 'tree') continue;
    const hsh = vnoise(x * 7.31 + 1.7, y * 5.13 + 3.3), hs2 = vnoise(x * 3.7 + 11, y * 9.1 + 5);
    const edge = x === 0 || x === W - 1;
    let kind: TreeKind, h: number;
    const ov = TREE_OVERRIDES[`${x},${y}`];
    if (ov) [kind, h] = ov;
    else if (y <= 1) { kind = hsh < 0.3 ? 'pine' : 'whisper'; h = 3.3 + hs2 * 0.8; }
    else if (y === 2) { kind = hsh < 0.3 ? 'pine' : 'whisper'; h = 2.8 + hs2 * 0.6; }
    else if (y <= 12) { kind = hsh < 0.4 ? 'pine' : 'whisper'; h = edge ? 2.5 + hs2 * 0.6 : 2.0 + hs2 * 0.4; }
    else if (y === 13) { kind = hsh < 0.45 ? 'pine' : 'whisper'; h = 1.7 + hs2 * 0.3; }
    else if (y === 14) { kind = hsh < 0.5 ? 'pine' : 'whisper'; h = 1.45 + hs2 * 0.3; }
    else { kind = hsh < 0.55 ? 'pine' : 'whisper'; h = 1.25 + hs2 * 0.25; }
    const jx = (r() - 0.5) * 0.28, jz = (r() - 0.5) * 0.28;
    const wx = ctx.wx(x) + jx, wz = ctx.wz(y) + jz, p = at(wx, wz);
    const sd = seed++;
    switch (kind) {
      case 'whisper': {
        const accent = hsh > 0.7 ? ([[WW.amber, WW.gold], [WW.rust, WW.amber]] as const)[sd % 2] : null;
        whisperTree(solid, foliage, hang, p, { height: h, seed: sd, accent, leaf: LEAF_RAMPS[hs2 < 0.42 ? 0 : hs2 < 0.6 ? 1 : 2], ground, clear: info.clear });
        break;
      }
      case 'sapling':
        whisperTree(solid, foliage, hang, p, { height: h, seed: sd, spread: 0.8, leaf: [WW.olive, WW.oliveLight, WW.amber, WW.gold], moss: 0, twist: false, ground, clear: info.clear, trunk: WW.barkWarm });
        break;
      case 'thicket': {
        // a bramble-choked boulder: clearly impassable, low enough to see over
        boulder(solid, foliage, at(wx + 0.05, wz - 0.06), 0.3, sd);
        for (let i = 0; i < 5; i++) {
          const a = i * 1.26 + r() * 0.5, d = rrange(r, 0.16, 0.26), bx = ctx.wx(x) + Math.cos(a) * d, bz = ctx.wz(y) + Math.sin(a) * d, br = rrange(r, 0.19, 0.25);
          const ramp = LEAF_RAMPS[(sd + i) % 3];
          foliage.add(blob(br, 2, sd * 9 + i, 0.75, 0.6), { pos: [bx, ground(bx, bz) + br * 0.55, bz], color: ramp[0], top: ramp[2], rough: 0.92, zen: 0.5, ao: 0.4, vary: 0.04 });
        }
        for (let i = 0; i < 5; i++) { const a = r() * 6.283, d = rrange(r, 0.1, 0.36); hang.add(G.blade(rrange(r, 0.3, 0.5), 0.035, 0.3, 3), { pos: [wx + Math.cos(a) * d, ground(wx, wz) + 0.2, wz + Math.sin(a) * d], rot: [0, r() * 6, 0], color: WW.barkWarm, top: WW.amber, rough: 0.9 }); }
        toadstools(solid, at(wx - 0.3, wz + 0.3), sd, 3, ground);
        break;
      }
      case 'pine': whisperPine(solid, foliage, p, { height: h * 1.08, seed: sd, ground, clear: info.clear }); break;
      case 'snag': snag(solid, hang, p, { height: h, seed: sd, ground, clear: info.clear, fungus: WW.shroomAmber }); break;
      case 'stump': stump(solid, foliage, p, { r: 0.27, h: 0.34, seed: sd, ground, clear: info.clear }); break;
      case 'stumplog': {
        stump(solid, foliage, at(wx - 0.2, wz - 0.12), { r: 0.25, h: 0.36, seed: sd, ground, clear: info.clear });
        fallenLog(solid, foliage, at(wx + 0.18, wz + 0.22), 0.25, 0.8, 0.13, sd);
        break;
      }
      case 'chop': {
        // the scouts' chopping block: a clean-cut stump, an axe left standing in it, split logs around
        stump(solid, foliage, p, { r: 0.26, h: 0.3, seed: sd, ground, clear: info.clear, cut: true });
        solid.add(G.plank(0.022, 0.4, 0.022, 3, 0.004), { pos: [wx + 0.05, p[1] + 0.47, wz], rot: [0.1, 0, -0.5], color: PAL.woodLight, top: PAL.woodPale, rough: 0.9 });
        solid.add(G.extrude([[0, 0.05], [0.1, 0.07], [0.12, -0.06], [0, -0.03]], 0.02, 0.004), { pos: [wx - 0.03, p[1] + 0.34, wz], rot: [0, 0, 1.07], color: PAL.steel, top: PAL.steelBright, metal: 0.75, rough: 0.42 });
        for (let i = 0; i < 6; i++) { const a = 0.6 + i * 0.9, d = rrange(r, 0.3, 0.42); solid.add(G.cyl(0.035, 0.04, 0.2, 5), { pos: [wx + Math.cos(a) * d, ground(wx + Math.cos(a) * d, wz + Math.sin(a) * d) + 0.03, wz + Math.sin(a) * d], rot: [Math.PI / 2, 0, r() * 3], scale: [1, 1, 0.6], color: WW.barkWarm, top: PAL.woodPale, rough: 0.95, vary: 0.1 }); }
        break;
      }
    }
    // undergrowth at the foot: mushrooms, toadstools, a boulder shoulder
    const a = r() * 6.283, d = rrange(r, 0.3, 0.42), ux = wx + Math.cos(a) * d, uz = wz + Math.sin(a) * d;
    if (info.clear(ux, uz, 0.42)) {
      const roll = r();
      if (roll < 0.22) glowShrooms(ux, uz, sd, hsh > 0.75 ? WW.shroomAmber : WW.shroomCyan, 5, 1);
      else if (roll < 0.36) toadstools(solid, at(ux, uz), sd, 3, ground);
      else if (roll < 0.52) boulder(solid, foliage, at(ux, uz), rrange(r, 0.14, 0.22), sd);
    }
  }
  // the hill over the Door carries its own old growth; their roots pour down the rock
  const hillTree = (tx: number, kind: 'whisper' | 'pine', h: number, sd: number) => {
    const wx = tx - W / 2 + 0.5, wz = -H / 2 + 0.42;
    if (kind === 'pine') whisperPine(solid, foliage, at(wx, wz, -0.05), { height: h, seed: sd, ground, clear: info.clear });
    else whisperTree(solid, foliage, hang, at(wx, wz, -0.05), { height: h, seed: sd, ground, clear: info.clear, accent: sd % 2 ? [WW.amber, WW.gold] : null, lean: 0.12 });
  };
  hillTree(4.7, 'pine', 2.6, 301); hillTree(6.5, 'whisper', 2.5, 302); hillTree(10.6, 'whisper', 3.0, 303); hillTree(12.6, 'pine', 2.4, 304);
  for (let i = 0; i < 26; i++) {
    const wx = rrange(r, -5.9, 3.9), wz = rrange(r, -7.95, -6.1), t = ctx.tileAt(wx, wz);
    if (!info.isWall(t.x, t.y) || ground(wx, wz) < 1.3) continue;
    foliage.add(blob(rrange(r, 0.22, 0.4), 1, 500 + i, 0.4, 0.45), { pos: [wx, ground(wx, wz) + 0.02, wz], color: WW.mossDeep, top: r() < 0.3 ? WW.oliveLight : WW.moss, rough: 1, zen: 0.5, vary: 0.05 });
  }

  // ── blocked 'rock' tiles: each one a small landmark ──
  const rockAt = (tx: number, ty: number, dx = 0, dz = 0) => at(ctx.wx(tx) + dx, ctx.wz(ty) + dz);
  // (4,2) terrace corner: a toppled Warden pillar among boulders
  boulder(solid, foliage, rockAt(4, 2, 0.05, 0.05), 0.5, 61);
  for (let i = 0; i < 3; i++) solid.add(G.cyl(0.15, 0.16, 0.26, 9), { pos: [ctx.wx(4) - 0.22 + i * 0.25, ground(ctx.wx(4), ctx.wz(2)) + 0.15 + (i === 1 ? 0.02 : 0), ctx.wz(2) + 0.3 - i * 0.07], rot: [Math.PI / 2 - 0.1, 0.5 + i * 0.12, 0], flat: true, color: WW.stoneLight, top: WW.stone, rough: 0.9, zen: 0.5, ao: 0.25, vary: 0.08 });
  // (15,2) great mossy boulder guarding the way to the hollow
  boulder(solid, foliage, rockAt(15, 2), 0.62, 62);
  glowShrooms(ctx.wx(15) - 0.36, ctx.wz(2) + 0.34, 63, WW.shroomCyan, 7, 1.25);
  // (11,4) a waystone of the old road + its fallen twin
  waystone(solid, foliage, rockAt(11, 4, -0.08, 0.05), { h: 1.15, w: 0.4, seed: 64, glyph: 2, rotY: -0.25, lean: 0.06 });
  boulder(solid, foliage, rockAt(11, 4, 0.26, -0.22), 0.26, 65);
  // (14,7) boulders with a rune-scratched face
  boulder(solid, foliage, rockAt(14, 7), 0.52, 66);
  waystone(solid, foliage, rockAt(14, 7, -0.3, 0.28), { h: 0.5, w: 0.24, seed: 67, glyph: 1, rotY: 0.3, lean: -0.16 });
  // (17,10) on the knoll: the Warden's second marker, leaning, beside the statue
  waystone(solid, foliage, rockAt(17, 10, 0, 0.05), { h: 1.0, w: 0.36, seed: 68, glyph: 0, rotY: 0.2, lean: -0.1 });
  boulder(solid, foliage, rockAt(17, 10, -0.3, -0.2), 0.3, 69);
  glowShrooms(ctx.wx(17) + 0.34, ctx.wz(10) + 0.3, 70, WW.shroomAmber, 5, 1);

  // ── dressing that straddles tile corners (never a walkable tile centre) ──
  const logs: [number, number, number, number, number][] = [[6, 7, 0.5, 0.56, 0.1], [12, 7, -0.45, 0.54, 0.09], [4, 14, 1.2, 0.56, 0.1], [16, 8, 0.2, 0.52, 0.09], [12, 13, 2.3, 0.5, 0.085], [7, 12, -0.9, 0.54, 0.09]];
  logs.forEach(([cx, cy, rot, len, rad], i) => { const [x, z] = corner(cx, cy); fallenLog(solid, foliage, at(x, z), rot, len, rad, 80 + i); if (i % 2 === 0) glowShrooms(x - Math.sin(rot) * 0.14, z - Math.cos(rot) * 0.14, 90 + i, i % 4 ? WW.shroomCyan : WW.shroomAmber, 4, 0.9); });
  for (const [cx, cy, sd] of [[2, 12, 1], [15, 6, 2], [11, 11, 3], [18, 9, 4]] as const) { const [x, z] = corner(cx, cy); stump(solid, foliage, at(x, z), { r: 0.16, h: 0.2, seed: 100 + sd, ground, clear: info.clear }); }
  // small waystones pacing the old road
  for (const [cx, cy, gl, dx] of [[9, 12, 1, -0.1], [11, 14, 2, 0.1], [10, 8, 0, 0.12], [7, 5, 1, -0.06], [13, 11, 2, -0.1]] as const) {
    const [x, z] = corner(cx, cy, dx, 0);
    waystone(solid, foliage, at(x, z), { h: 0.46, w: 0.19, seed: 110 + cx, glyph: gl, rotY: rrange(r, -0.3, 0.3), glow: 0.5 });
  }
  // pebbles and small stones
  for (let i = 0; i < 70; i++) {
    const x = (r() - 0.5) * W, z = (r() - 0.5) * H, t = ctx.tileAt(x, z), k = ctx.kind(t.x, t.y);
    if (!info.clear(x, z, 0.42) || k === 'water' || k === 'bridge' || k === 'wall' || k === 'floor' || k === 'stairs') continue;
    const sz = rrange(r, 0.06, 0.14);
    solid.add(G.stone(700 + i, sz * rrange(r, 1, 1.5), sz * 0.7, sz, 1, 0.24), { pos: [x, ground(x, z) + sz * 0.12, z], rot: [0, r() * 6, 0], flat: true, color: rpick(r, [WW.stone, WW.stoneDark, PAL.stoneBlue, WW.stoneWarm]), top: r() < 0.3 ? WW.moss : WW.stoneLight, rough: 0.92, zen: 0.5, vary: 0.08 });
  }
  // ── the stream: bank stones, reeds, mid-stream boulders, stepping stones at the ford ──
  for (let i = 0; i < 90; i++) {
    const x = (r() - 0.5) * W, z = rrange(r, -1.3, 2.3), h = ground(x, z);
    const t = ctx.tileAt(x, z), k = ctx.kind(t.x, t.y);
    if (k === 'bridge' || k === 'path' || !info.clear(x, z, 0.44)) continue;
    if (h > -0.36 && h < -0.05) {
      if (r() < 0.55) solid.add(G.stone(800 + i, rrange(r, 0.12, 0.3), rrange(r, 0.1, 0.18), rrange(r, 0.12, 0.26), 1, 0.2), { pos: [x, h + 0.02, z], rot: [0, r() * 6, 0], flat: true, color: rpick(r, [WW.stone, WW.stoneLight, PAL.stoneBlue, WW.stoneDark]), top: h > -0.16 ? WW.moss : undefined, rough: 0.7, zen: 0.5, vary: 0.08 });
      else if (h > -0.22) for (let b = 0; b < 5; b++) hang.add(G.blade(rrange(r, 0.24, 0.42), 0.03, 0.22, 3), { pos: [x + (r() - 0.5) * 0.12, h, z + (r() - 0.5) * 0.12], rot: [0, r() * 6, 0], color: PAL.leafDark, top: WW.sage, rough: 0.9 });
    }
  }
  for (const [tx, ty, dx, dz, sz] of [[2, 8, 0.1, 0.05, 0.42], [5, 8, -0.2, -0.1, 0.3], [11, 9, 0.1, 0.1, 0.36], [16, 9, -0.1, 0, 0.44], [18, 9, 0.2, 0.1, 0.28]] as const) {
    const x = ctx.wx(tx) + dx, z = ctx.wz(ty) + dz;
    solid.add(G.stone(tx * 13, sz * 1.2, sz * 0.8, sz, 2, 0.26), { pos: [x, -0.2, z], rot: [0, tx, 0], flat: true, color: tx % 2 ? WW.stone : WW.stoneDark, top: WW.moss, rough: 0.8, zen: 0.5, ao: 0.4, vary: 0.08 });
    foliage.add(blob(sz * 0.42, 1, tx, 0.36, 0.45), { pos: [x, -0.2 + sz * 0.36, z], color: WW.mossDeep, top: WW.moss, rough: 1, zen: 0.5 });
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (ctx.kind(x, y) === 'shallows') {
    for (const [cx, cz] of [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5], [0, -0.5]] as const) {
      if (r() < 0.45) continue;
      const px = ctx.wx(x) + cx + rrange(r, -0.08, 0.08), pz = ctx.wz(y) + cz + rrange(r, -0.08, 0.08);
      if (ground(px, pz) > -0.1) continue;
      solid.add(G.stone(x * 31 + y * 7 + cx * 3 + cz * 5, rrange(r, 0.26, 0.38), 0.15, rrange(r, 0.22, 0.32), 1, 0.14), { pos: [px, -0.155, pz], rot: [0, r() * 6, 0], flat: true, color: rpick(r, [WW.stoneLight, WW.stone, PAL.stoneBlue]), rough: 0.6, zen: 0.5, vary: 0.08 });
    }
  }
  // ── the Hushed Glade: a fairy ring of spirit-caps and pale blossoms ──
  {
    const gx = ctx.wx(1) + 0.5, gz = ctx.wz(4) + 0.5;
    for (let i = 0; i < 11; i++) {
      const a = (i / 11) * Math.PI * 2 + 0.2, x = gx + Math.cos(a) * 1.42, z = gz + Math.sin(a) * 1.28;
      if (!info.clear(x, z, 0.4) || ctx.kind(ctx.tileAt(x, z).x, ctx.tileAt(x, z).y) === 'tree') continue;
      shrooms(solid, at(x, z), 200 + i, i % 3 ? WW.shroomCyan : WW.shroomBlue, 3, 0.95, 1.5, ground);
    }
    glowSpots.push({ x: gx, z: gz, color: WW.shroomCyan, r: 1.5 });
  }
  // ── the Mossy Hollow: cushions of moss, amber caps, broken Warden kerb-stones ──
  {
    const hx = ctx.wx(17) + 0.5, hz = ctx.wz(4);
    for (let i = 0; i < 16; i++) {
      const x = hx + rrange(r, -1.5, 1.5), z = hz + rrange(r, -1.8, 1.6);
      if (!info.clear(x, z, 0.43)) continue;
      foliage.add(blob(rrange(r, 0.14, 0.26), 1, 600 + i, 0.36, 0.45), { pos: [x, ground(x, z) + 0.01, z], color: WW.mossDeep, top: r() < 0.4 ? WW.oliveLight : WW.moss, rough: 1, zen: 0.5, vary: 0.05 });
      if (i % 4 === 0) shrooms(solid, at(x + 0.12, z + 0.1), 620 + i, WW.shroomAmber, 4, 0.9, 1.4, ground);
    }
    for (const [cx, cy] of [[17, 4], [19, 4], [18, 5], [17, 6]] as const) { const [x, z] = corner(cx, cy); solid.add(G.stone(cx * 7 + cy, 0.26, 0.2, 0.2, 1, 0.14), { pos: [x, ground(x, z) + 0.05, z], rot: [0, cx, 0.1], flat: true, color: WW.stoneLight, top: WW.moss, rough: 0.9, zen: 0.5, vary: 0.08 }); }
  }
  // ── gardens: low spirit-blossoms (walkable, so nothing taller than a boot) ──
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (ctx.kind(x, y) === 'garden') {
    for (let i = 0; i < 9; i++) {
      const a = r() * 6.283, d = rrange(r, 0.2, 0.48), fx = ctx.wx(x) + Math.cos(a) * d, fz = ctx.wz(y) + Math.sin(a) * d, fy = ground(fx, fz), h = rrange(r, 0.05, 0.1);
      foliage.add(G.cyl(0.005, 0.006, h, 4), { pos: [fx, fy + h / 2, fz], color: PAL.leafDark });
      foliage.add(G.ico(0.024, 0), { pos: [fx, fy + h + 0.008, fz], scale: [1, 0.6, 1], color: i % 3 ? '#dff4ee' : '#bfe9ff', glow: i % 3 ? 0.25 : 0.5, flat: true, rough: 0.6, vary: 0 });
    }
  }
  // lichen beards on the bridge rail and the camp tree's lowest bough
  for (let i = 0; i < 4; i++) hang.add(strand(rrange(r, 0.1, 0.18), 0.04, 0.02, i), { pos: [ctx.wx(13) + 0.5, 0.42 - i * 0.02, ctx.wz(9) - 0.5 + i * 0.3], color: WW.mossPale, top: WW.mossHang, rough: 0.95, zen: 0.3 });

  ctx.group.add(solid.mesh(painted(), 'forest-solid'));
  ctx.group.add(foliage.mesh(painted({ wind: 0.016 }), 'forest-foliage'));
  const hangMesh = hang.mesh(painted({ wind: 0.016, doubleSide: true, noFlip: true }), 'forest-hanging');
  hangMesh.castShadow = false;
  ctx.group.add(hangMesh);
  ferns(ctx, info);
  leafLitter(ctx, info);

  // ── living details ──
  // the dusk key leaves the under-canopy almost black: a soft teal sky-fill and a cool back-rim keep the floor readable
  const fill = new THREE.HemisphereLight('#9fd0cc', '#46503c', 0.55);
  fill.name = 'forest-fill';
  ctx.group.add(fill);
  const rim = new THREE.DirectionalLight('#8fb8d8', 0.4);
  rim.position.set(-6, 9, 5); rim.target.position.set(0, 0, 0); rim.castShadow = false; rim.name = 'forest-rim';
  ctx.group.add(rim, rim.target);
  const fireflies = motes('fireflies', '#c8ff9a', W, H, 80);
  ctx.group.add(fireflies.points);
  ctx.group.add(loopParticles({
    count: 18, color: WW.gold, color2: WW.rust, opacity: 0.9, sway: 0.55, swayFreq: 1.3, grow: 1, fadeIn: 0.1, fadeOut: 0.9, seed: 19,
    spawn: (_i, rr, p) => { p.origin.set((rr() - 0.5) * W, 2.4 + rr() * 1.4, (rr() - 0.5) * H); p.vel.set(-0.22, -0.28, 0.06); p.life = 8 + rr() * 5; p.size = 0.05; },
  }).points);
  lightShafts(ctx, [[-5.4, -0.9, 0.9], [2.6, 0.3, 1.1], [5.4, 4.6, 0.8], [-3.2, 4.6, 1.0], [-0.6, -2.6, 0.8]]);
  // breathing glow under the brightest mushroom colonies
  const pools = glowSpots.map((g, i) => {
    const m = groundGlow(g.color, g.r, 0.2);
    m.position.set(g.x, ground(g.x, g.z) + 0.03, g.z);
    m.userData.ph = i * 1.37; m.userData.base = g.r > 1 ? 0.1 : 0.24;
    ctx.group.add(m);
    return m;
  });
  // two cool practicals so the spirit-caps actually light their surroundings
  const lit = glowSpots.filter((g) => g.color === WW.shroomCyan && g.r < 1).sort((a, b) => Math.abs(a.x) - Math.abs(b.x));
  for (const g of [lit[0], lit[lit.length - 1]]) if (g) ctx.addLight('#7fe8d8', 1.3, 3.2, new THREE.Vector3(g.x, ground(g.x, g.z) + 0.3, g.z), 0.06);
  ctx.onUpdate((_dt, t) => {
    fireflies.opacity = stage.atmo.motes === 'fireflies' ? 1 : 0.35;
    const k = Math.min(1, Math.max(0, (GLOBALS.uGlowBoost.value - 1) / 2));
    for (const m of pools) m.material.opacity = m.userData.base * (0.25 + 0.75 * k) * (0.72 + 0.28 * Math.sin(t * 1.1 + m.userData.ph));
  });

  buildObjects(ctx, [], FOREST_FACTORIES);
  buildRegions(ctx);
  return ctx.view();
}
