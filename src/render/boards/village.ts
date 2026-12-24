import * as THREE from 'three';
import type { BoardDef } from '../../engine/types';
import type { Stage } from '../core/stage';
import { BoardContext, type BoardView } from './context';
import { buildCobbles, buildGrass, buildGround, buildSlab, buildWater } from './terrain';
import { buildHouse, hangingSign, type HouseSpec } from './buildings';
import { barrel, bench, bush, cart, crate, fence, flowers, fountain, hayBale, lampPost, rock, sack, stall, stoneBridge, tree, woodpile } from './props';
import { G, Sculpt } from '../kit/geo';
import { glowMaterial, painted, GLOBALS } from '../kit/materials';
import { PAL } from '../kit/palette';
import { mulberry32, rrange } from '../kit/noise';
import { loopParticles, motes, smoke } from '../kit/ambient';
import { softDisc, waterNormals } from '../kit/textures';
import { buildObjects } from './interactives';

/** Board A — Lanternbrook Village: a hand-composed diorama dressed over the logical map. */
export function buildVillage(def: BoardDef, stage: Stage): BoardView {
  const ctx = new BoardContext(def, stage, 101);
  ctx.relief = 0.04;
  const solid = new Sculpt(1), foliage = new Sculpt(2), cloth = new Sculpt(3);
  const r = mulberry32(2024);
  const glowTex = softDisc(128, 2.2);
  const pools: THREE.Mesh[] = [];
  const pool = (p: THREE.Vector3, radius: number, color: string, strength = 0.5) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, radius * 2), glowMaterial(glowTex, color, strength));
    m.rotation.x = -Math.PI / 2; m.position.set(p.x, ctx.heightAt(p.x, p.z) + 0.03, p.z); m.renderOrder = 3;
    m.userData.base = strength;
    ctx.group.add(m); pools.push(m);
  };

  // bridge first: its deck defines the walkable height over the river
  const bridgeAt = new THREE.Vector3(ctx.wx(8) + 0.5, 0, ctx.wz(12) + 0.5);
  const span = 2.7;
  const deckY = stoneBridge(solid, [bridgeAt.x, 0, bridgeAt.z], 1.9, span, 0.17);
  ctx.bridgeHeight = (_x, y) => deckY((ctx.wz(y) - (bridgeAt.z - span / 2)) / span) + 0.03;

  buildGround(ctx);
  buildSlab(ctx);
  buildWater(ctx, -0.13, [0.55, 0.06]);
  buildCobbles(ctx, ['cobble'], solid);
  buildGrass(ctx, { count: 3000 });

  // ── buildings ──
  const place = (spec: HouseSpec, x: number, z: number, opts: { smoke?: boolean; lights?: number } = {}) => {
    const h = buildHouse(spec);
    const y = ctx.heightAt(x, z) - 0.04;
    solid.merge(h.sculpt, [x, y, z]);
    if (h.chimneyTop && opts.smoke !== false) ctx.group.add(smoke(h.chimneyTop.clone().add(new THREE.Vector3(x, y, z))).points);
    for (const l of h.lanterns) { const p = l.clone().add(new THREE.Vector3(x, y, z)); ctx.addLight(PAL.lantern, 2.2, 4.5, p, 0.14); pool(p, 1.3, PAL.lantern, 0.5); }
    for (const w of h.windows) if (w.glow > 0.3 && w.pos.y < 1.0) pool(w.pos.clone().add(new THREE.Vector3(x, 0, z)), 0.75, PAL.candle, 0.28 * w.glow);
    return h;
  };
  // The Gilded Wick — two-storey inn
  const innX = ctx.wx(2) + 0.5, innZ = ctx.wz(3);
  place({
    w: 3.7, d: 2.6, floors: 2, plaster: PAL.plasterWarm, roof: [PAL.roofRed, PAL.roofRust, PAL.roofOrange, PAL.roofRed], ridge: 'x', pitchDeg: 51, bracing: 'x', seed: 11,
    door: { side: 's', u: 0.135, color: PAL.clothTeal, lantern: true, awning: true },
    chimney: { x: -1.25, z: -0.5 },
    windows: [
      { side: 's', u: -0.3, floor: 0, w: 0.42, box: true, glow: 1.1 }, { side: 's', u: 0.38, floor: 0, w: 0.26, glow: 0.9 },
      { side: 's', u: -0.33, floor: 1, glow: 1.2, box: true }, { side: 's', u: 0.0, floor: 1, glow: 0.0 }, { side: 's', u: 0.33, floor: 1, glow: 0.8, box: true },
      { side: 'e', u: -0.22, floor: 0, glow: 1.0 }, { side: 'e', u: 0.22, floor: 0, glow: 0.7 }, { side: 'e', u: 0, floor: 1, w: 0.36, glow: 1.0, box: true },
      { side: 'w', u: 0, floor: 1, glow: 0.6 }, { side: 'w', u: 0.2, floor: 0, glow: 0.0 }, { side: 'n', u: -0.25, floor: 1, glow: 0.9 }, { side: 'n', u: 0.25, floor: 1, glow: 0.0 }, { side: 'n', u: 0.1, floor: 0, glow: 0.7 },
    ],
  }, innX, innZ);
  hangingSign(solid, [innX + 1.86, 1.15, innZ + 0.95], Math.PI / 2, 'inn', r);
  // Maren's cottage
  const cotX = ctx.wx(15), cotZ = ctx.wz(2) + 0.5;
  place({
    w: 2.6, d: 1.7, floors: 1, floorH: 0.86, plaster: PAL.plaster, roof: [PAL.roofBlue, PAL.slate, PAL.slateLight, PAL.roofTeal], ridge: 'x', pitchDeg: 54, seed: 23,
    door: { side: 's', u: 0, color: PAL.clothRed, lantern: true },
    chimney: { x: 0.85, z: -0.2 },
    windows: [{ side: 's', u: -0.33, floor: 0, box: true, glow: 1.0, shutters: PAL.clothRed }, { side: 's', u: 0.33, floor: 0, box: true, glow: 0.8, shutters: PAL.clothRed }, { side: 'e', u: 0, floor: 0, glow: 0.9, shutters: PAL.clothRed }, { side: 'w', u: 0, floor: 0, glow: 0.0, shutters: PAL.clothRed }, { side: 'n', u: 0, floor: 0, glow: 0.6, shutters: PAL.clothRed }],
  }, cotX, cotZ);
  // Emberhand smithy — stone-heavy, dark roof
  const smX = ctx.wx(17), smZ = ctx.wz(6);
  place({
    w: 2.5, d: 2.6, floors: 1, stoneH: 0.62, floorH: 0.6, plaster: PAL.plasterShade, timber: PAL.walnutDeep, roof: [PAL.roofPlum, PAL.slateDark, PAL.slate, PAL.roofPlum], ridge: 'z', pitchDeg: 46, seed: 37,
    door: { side: 'w', u: 0.0, color: PAL.woodDark, w: 0.5 },
    chimney: { x: 0.7, z: -0.8, w: 0.46 },
    windows: [{ side: 'w', u: -0.33, floor: 0, glow: 1.3, shutters: null }, { side: 's', u: 0, floor: 0, glow: 1.2, shutters: null }, { side: 'n', u: 0, floor: 0, glow: 0.4, shutters: null }, { side: 'e', u: 0.2, floor: 0, glow: 0.9, shutters: null }],
  }, smX, smZ);
  hangingSign(solid, [smX - 1.27, 1.0, smZ - 0.85], -Math.PI / 2, 'smith', r);
  // open-air forge against the smithy's west wall
  {
    const fx = smX - 1.42, fz = smZ + 0.82, fy = ctx.heightAt(fx, fz);
    solid.push([fx, fy, fz]);
    for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; solid.add(G.stone(i + 60, 0.2, 0.3, 0.16, 1, 0.14), { pos: [Math.cos(a) * 0.2, 0.14, Math.sin(a) * 0.2], rot: [0, -a, 0], flat: true, color: [PAL.stoneDark, PAL.stone, PAL.slateDark][i % 3], rough: 0.9 }); }
    solid.add(G.cyl(0.17, 0.17, 0.05, 10), { pos: [0, 0.27, 0], color: PAL.ember, top: PAL.lanternHot, glow: 2.4, rough: 0.6, vary: 0.2 });
    for (let i = 0; i < 6; i++) solid.add(G.ico(0.045, 0), { pos: [(r() - 0.5) * 0.22, 0.3, (r() - 0.5) * 0.22], flat: true, color: i % 2 ? PAL.ember : '#2a1a14', glow: i % 2 ? 1.6 : 0, rough: 0.8 });
    solid.pop();
    const fp = new THREE.Vector3(fx, fy + 0.5, fz);
    ctx.addLight(PAL.ember, 3.0, 4.2, fp, 0.3); pool(fp, 1.2, PAL.ember, 0.55);
    ctx.group.add(loopParticles({ count: 14, color: PAL.lanternHot, color2: PAL.ember, additive: true, opacity: 0.9, sway: 0.12, swayFreq: 2, grow: 0.3, spawn: (_i, rr, p) => { p.origin.set(fx + (rr() - 0.5) * 0.2, fy + 0.3, fz + (rr() - 0.5) * 0.2); p.vel.set((rr() - 0.5) * 0.1, 0.35 + rr() * 0.3, (rr() - 0.5) * 0.1); p.life = 1.4 + rr(); p.size = 0.03 + rr() * 0.02; } }).points);
    // quench trough + tool rack
    solid.add(G.rbox(0.5, 0.2, 0.24, 0.02), { pos: [smX - 1.4, ctx.heightAt(smX - 1.4, smZ - 0.9) + 0.1, smZ - 0.95], color: PAL.woodDark, top: PAL.wood, rough: 0.9 });
    solid.add(G.box(0.44, 0.02, 0.18), { pos: [smX - 1.4, ctx.heightAt(smX - 1.4, smZ - 0.9) + 0.19, smZ - 0.95], color: '#2a5060', rough: 0.08, metal: 0.3 });
  }

  // ── fountain (2×2) ──
  const fx = ctx.wx(8) + 0.5, fz = ctx.wz(5) + 0.5, fy = ctx.heightAt(fx, fz);
  const fl = fountain(solid, [fx, fy, fz]);
  {
    const wmat = new THREE.MeshPhysicalMaterial({ color: PAL.water, roughness: 0.06, transparent: true, opacity: 0.82, normalMap: waterNormals(), normalScale: new THREE.Vector2(0.25, 0.25), clearcoat: 1, envMapIntensity: 1.5 });
    const basin = new THREE.Mesh(G.disc(0.78, 28), wmat); basin.position.set(fx, fl.basinY, fz); ctx.group.add(basin);
    const bowl = new THREE.Mesh(G.disc(0.36, 18), wmat); bowl.position.set(fx, fl.bowlY, fz); ctx.group.add(bowl);
    ctx.onUpdate((_dt, t) => { wmat.normalMap!.offset.set(t * 0.03, t * 0.021); });
    wmat.normalMap!.wrapS = wmat.normalMap!.wrapT = THREE.RepeatWrapping;
    ctx.group.add(loopParticles({
      count: 90, color: '#eafaff', opacity: 0.75, gravity: 3.4, grow: 0.6, fadeIn: 0.05, fadeOut: 0.8, seed: 5,
      spawn: (i, rr, p) => { const a = (Math.floor(rr() * 6) / 6) * Math.PI * 2 + (rr() - 0.5) * 0.3; p.origin.set(fx + Math.cos(a) * 0.37, fl.bowlY + 0.01, fz + Math.sin(a) * 0.37); p.vel.set(Math.cos(a) * 0.28, 0.12, Math.sin(a) * 0.28); p.life = 0.52 + rr() * 0.06; p.size = 0.05 + rr() * 0.03; void i; },
    }).points);
    ctx.group.add(loopParticles({
      count: 26, color: '#ffffff', opacity: 0.6, gravity: 2.2, grow: 0.7, fadeIn: 0.1, fadeOut: 0.7, seed: 6,
      spawn: (_i, rr, p) => { const a = rr() * Math.PI * 2; p.origin.set(fx, fl.topY + 0.02, fz); p.vel.set(Math.cos(a) * 0.14, 0.55 + rr() * 0.2, Math.sin(a) * 0.14); p.life = 0.75; p.size = 0.04; },
    }).points);
    ctx.addLight(PAL.lantern, 1.4, 3.6, new THREE.Vector3(fx, fl.topY + 0.3, fz), 0.1);
  }

  // ── market stalls, fences, lamp posts ──
  stall(solid, cloth, [ctx.wx(1) + 0.5, ctx.heightAt(ctx.wx(1) + 0.5, ctx.wz(7)), ctx.wz(7)], Math.PI / 2 + 0.06, 1, [PAL.clothRed, PAL.clothWhite], 'fruit');
  stall(solid, cloth, [ctx.wx(1) + 0.5, ctx.heightAt(ctx.wx(1) + 0.5, ctx.wz(9)), ctx.wz(9)], Math.PI / 2 - 0.05, 2, [PAL.clothTeal, PAL.clothGold], 'herbs');
  fence(solid, [ctx.wx(16) - 0.5, ctx.heightAt(ctx.wx(16) - 0.5, ctx.wz(8)), ctx.wz(8)], [ctx.wx(17) + 0.5, ctx.heightAt(ctx.wx(17) + 0.5, ctx.wz(8)), ctx.wz(8)], 4);
  fence(solid, [ctx.wx(17) + 0.5, ctx.heightAt(ctx.wx(17) + 0.5, ctx.wz(8)), ctx.wz(8)], [ctx.wx(18) + 0.5, ctx.heightAt(ctx.wx(18) + 0.5, ctx.wz(8) + 0.1), ctx.wz(8) + 0.1], 5);
  const posts: [number, number, number][] = [[5.5, 2.5, 0.8], [12.5, 3.5, 2.4], [5.5, 8.5, 0.3], [12.5, 8.5, 3.0], [7.5, 11.4, 0.5], [10.5, 14.5, 3.6]];
  posts.forEach(([tx, ty, rot], i) => {
    const x = tx - ctx.W / 2, z = ty - ctx.H / 2;
    const lp = lampPost(solid, [x, ctx.heightAt(x, z), z], rot);
    if (i < 4) ctx.addLight(PAL.lantern, 2.4, 5.0, lp, 0.12);
    pool(lp, 1.5, PAL.lantern, 0.5);
  });

  // ── prop clusters on blocked 'rock' tiles ──
  const at = (tx: number, ty: number, dx = 0, dz = 0): [number, number, number] => { const x = ctx.wx(tx) + dx, z = ctx.wz(ty) + dz; return [x, ctx.heightAt(x, z), z]; };
  barrel(solid, at(5, 2, -0.18, -0.12), 1.05, 1); barrel(solid, at(5, 2, 0.2, 0.1), 0.95, 2, false); crate(solid, at(5, 2, -0.1, 0.3), 0.3, 3, 0.4); sack(solid, at(5, 2, 0.25, -0.3), 4);
  woodpile(solid, at(13, 2, 0.12, 0.05), Math.PI / 2, 5); hayBale(solid, at(13, 2, -0.2, 0.3), 0.5); hayBale(solid, at(13, 2, -0.15, -0.28), 1.3);
  cart(solid, at(0, 8, 0, 0), -0.5);
  bench(solid, at(5, 6, -0.38, 0.0), Math.PI / 2);
  woodpile(solid, [innX - 1.95, ctx.heightAt(innX - 1.95, innZ + 0.4), innZ + 0.4], 0, 7);
  barrel(solid, [innX + 1.2, ctx.heightAt(innX + 1.2, innZ + 1.42), innZ + 1.42], 0.9, 9);
  crate(solid, [smX + 0.6, ctx.heightAt(smX + 0.6, smZ + 1.45), smZ + 1.45], 0.28, 5, 0.3);

  // ── trees, shrubs, flowers ──
  let seed = 1;
  for (let y = 0; y < ctx.H; y++) for (let x = 0; x < ctx.W; x++) {
    const k = ctx.kind(x, y), wx = ctx.wx(x), wz = ctx.wz(y);
    if (k === 'tree') {
      const jx = (r() - 0.5) * 0.3, jz = (r() - 0.5) * 0.3;
      const autumn = (x + y * 3) % 7 === 0;
      tree(solid, foliage, [wx + jx, ctx.heightAt(wx + jx, wz + jz), wz + jz], { seed: seed++, leaf: autumn ? [PAL.leafGold, PAL.leafAutumn, PAL.leafLight] : (x + y) % 3 === 0 ? [PAL.leafTeal, PAL.leaf, PAL.leafDark] : undefined, height: rrange(r, 1.9, 2.9) });
      if (r() < 0.6) bush(foliage, [wx + 0.3, ctx.heightAt(wx + 0.3, wz - 0.3), wz - 0.3], 0.2, seed++);
      if (r() < 0.4) rock(solid, [wx - 0.32, ctx.heightAt(wx - 0.32, wz + 0.3), wz + 0.3], 0.16, seed++);
    } else if (k === 'garden') {
      for (let i = 0; i < 5; i++) { const dx = (r() - 0.5) * 0.8, dz = (r() - 0.5) * 0.8; flowers(foliage, [wx + dx, ctx.heightAt(wx + dx, wz + dz), wz + dz], seed++, undefined, 3); }
    } else if (k === 'ground' && r() < 0.1) {
      // flowers hugging tile corners so miniatures never stand on them
      const dx = (r() < 0.5 ? -0.42 : 0.42), dz = (r() < 0.5 ? -0.42 : 0.42);
      flowers(foliage, [wx + dx, ctx.heightAt(wx + dx, wz + dz), wz + dz], seed++, undefined, 3);
    }
  }
  // river dressing: reeds and stones along the banks
  for (let i = 0; i < 46; i++) {
    const x = (r() - 0.5) * ctx.W, z = ctx.wz(12) + rrange(r, -1.2, 1.9);
    const h = ctx.heightAt(x, z);
    const t = ctx.tileAt(x, z); const kk = ctx.kind(t.x, t.y);
    if (kk === 'bridge' || kk === 'path') continue;
    if (h > -0.34 && h < -0.06) {
      if (r() < 0.5) rock(solid, [x, h - 0.03, z], rrange(r, 0.08, 0.2), seed++, [PAL.stone, PAL.stoneLight, PAL.stoneBlue], false);
      else for (let b = 0; b < 5; b++) foliage.add(G.blade(rrange(r, 0.25, 0.42), 0.03, 0.25, 3), { pos: [x + (r() - 0.5) * 0.12, h, z + (r() - 0.5) * 0.12], rot: [0, r() * 6, 0], color: PAL.leafDark, top: PAL.leafLight });
    }
  }
  // stepping stones through the ford
  for (let y = 12; y <= 13; y++) for (let x = 14; x <= 16; x++) if (ctx.kind(x, y) === 'shallows') {
    for (let i = 0; i < 2; i++) { const px = ctx.wx(x) + (r() - 0.5) * 0.5, pz = ctx.wz(y) + (r() - 0.5) * 0.5; solid.add(G.stone(seed++, 0.36, 0.14, 0.3, 1, 0.14), { pos: [px, -0.15, pz], rot: [0, r() * 6, 0], flat: true, color: [PAL.stoneLight, PAL.stone, PAL.stoneBlue][i % 3], rough: 0.6 }); }
  }

  ctx.group.add(solid.mesh(painted(), 'village-solid'));
  ctx.group.add(foliage.mesh(painted({ wind: 0.018 }), 'village-foliage'));
  ctx.group.add(cloth.mesh(painted({ doubleSide: true }), 'village-cloth'));

  // ── life: motes, butterflies, falling leaves ──
  const moteSets = {
    pollen: motes('pollen', '#fff0c0', ctx.W, ctx.H, 110),
    fireflies: motes('fireflies', '#ffd070', ctx.W, ctx.H, 70),
  };
  ctx.group.add(moteSets.pollen.points, moteSets.fireflies.points);
  ctx.group.add(loopParticles({
    count: 14, color: PAL.leafGold, color2: PAL.leafAutumn, opacity: 0.9, sway: 0.5, swayFreq: 1.4, grow: 1, fadeIn: 0.1, fadeOut: 0.9, seed: 9,
    spawn: (_i, rr, p) => { p.origin.set((rr() - 0.5) * ctx.W, 2.2 + rr(), (rr() - 0.5) * ctx.H); p.vel.set(0.25, -0.3, 0.05); p.life = 7 + rr() * 4; p.size = 0.05; },
  }).points);
  const flies = butterflies(ctx, 5);
  ctx.onUpdate((dt, t) => {
    const a = stage.atmo;
    moteSets.pollen.opacity = a.motes === 'pollen' ? 0.55 : 0;
    moteSets.fireflies.opacity = a.motes === 'fireflies' ? 1 : 0;
    const k = Math.min(1, Math.max(0, (GLOBALS.uGlowBoost.value - 1) / 2.4));
    for (const m of pools) (m.material as THREE.MeshBasicMaterial).opacity = m.userData.base * (0.1 + 0.9 * k);
    flies.visible = a.motes === 'pollen';
    flies.userData.tick(dt, t);
  });

  buildObjects(ctx);
  return ctx.view();
}

/** a few butterflies wandering between the flower beds */
function butterflies(ctx: BoardContext, n: number): THREE.Group {
  const g = new THREE.Group();
  const r = mulberry32(31);
  const wing = new THREE.BufferGeometry();
  wing.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0.07, 0.02, 0.05, 0.06, 0, -0.045, 0, 0, 0, 0.06, 0, -0.045, 0.02, -0.01, -0.07], 3));
  wing.computeVertexNormals();
  const list: { root: THREE.Group; l: THREE.Mesh; rr: THREE.Mesh; c: THREE.Vector3; ph: number; rad: number }[] = [];
  const cols = ['#f2c84a', '#e8785a', '#f4f0e0', '#8ab6f0', '#e9a0c8'];
  for (let i = 0; i < n; i++) {
    const mat = new THREE.MeshStandardMaterial({ color: cols[i % cols.length], side: THREE.DoubleSide, roughness: 0.7 });
    const root = new THREE.Group(), l = new THREE.Mesh(wing, mat), rr = new THREE.Mesh(wing, mat);
    rr.scale.x = -1; root.add(l, rr); g.add(root);
    list.push({ root, l, rr, c: new THREE.Vector3((r() - 0.5) * ctx.W * 0.8, 0.5 + r() * 0.5, (r() - 0.5) * ctx.H * 0.8), ph: r() * 10, rad: 0.8 + r() * 1.5 });
  }
  g.userData.tick = (_dt: number, t: number) => {
    for (const b of list) {
      const a = t * 0.35 + b.ph;
      b.root.position.set(b.c.x + Math.cos(a) * b.rad + Math.sin(a * 2.3) * 0.3, b.c.y + Math.sin(a * 3.1) * 0.2, b.c.z + Math.sin(a * 1.3) * b.rad);
      b.root.rotation.y = -a * 1.3 + Math.PI / 2;
      const f = Math.sin(t * 22 + b.ph) * 0.9;
      b.l.rotation.z = f; b.rr.rotation.z = -f;
    }
  };
  ctx.group.add(g);
  return g;
}
