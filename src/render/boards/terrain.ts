import * as THREE from 'three';
import type { TerrainKind } from '../../engine/types';
import { BoardContext, SLAB_BOTTOM, TABLE_Y } from './context';
import { G, Sculpt } from '../kit/geo';
import { painted, textured, GLOBALS } from '../kit/materials';
import { PAL } from '../kit/palette';
import { fbm, mulberry32, rrange, smooth, vnoise } from '../kit/noise';
import { waterNormals, woodPlanks } from '../kit/textures';

type RGB = [number, number, number];
const rgb = (hex: string): RGB => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

const C = {
  grass: rgb(PAL.grass), grassL: rgb(PAL.grassLight), grassD: rgb(PAL.grassDark), dry: rgb(PAL.grassDry),
  dirt: rgb(PAL.dirt), dirtD: rgb(PAL.dirtDark), dirtL: rgb(PAL.dirtLight), mud: rgb(PAL.mud), sand: rgb(PAL.sand),
  moss: rgb(PAL.moss), mossD: rgb(PAL.mossDeep), forest: rgb(PAL.forestFloor), forestD: rgb(PAL.forestDark), litter: rgb(PAL.leafLitter),
  stone: rgb(PAL.stone), stoneD: rgb(PAL.stoneDark), bed: rgb('#4f5a4a'), bedD: rgb('#2f3d3a'),
};

/** painted colour of the ground under a tile kind (before lighting) */
function groundColor(theme: string, kind: TerrainKind, wx: number, wz: number): RGB {
  const n = fbm(wx * 0.55, wz * 0.55, 3, 4), n2 = fbm(wx * 2.3 + 9, wz * 2.3 + 4, 1, 3);
  const forest = theme === 'forest';
  const grass = (): RGB => forest
    ? mix(mix(C.forestD, C.forest, n), mix(C.mossD, C.moss, n2), smooth(0.35, 0.7, n2) * 0.75)
    : mix(mix(C.grassD, C.grass, smooth(0.25, 0.6, n)), mix(C.grassL, C.dry, smooth(0.5, 0.9, n2)), smooth(0.45, 0.85, n) * 0.6);
  switch (kind) {
    case 'path': return forest ? mix(C.mud, C.dirtD, n2) : mix(mix(C.dirt, C.dirtL, n2), C.dirtD, smooth(0.6, 0.9, n) * 0.5);
    case 'cobble': case 'fountain': return mix(C.dirtD, C.mud, n2);
    case 'building': case 'stall': return mix(C.dirtD, C.dirt, n2 * 0.6);
    case 'water': case 'bridge': return mix(C.bedD, C.bed, n2);
    case 'shallows': return mix(C.bed, C.sand, 0.35 + n2 * 0.4);
    case 'garden': return mix(mix(C.mud, C.dirtD, n2), grass(), 0.35);
    case 'rough': return forest ? mix(C.litter, C.forestD, n2) : mix(C.dirtD, C.grassD, n2);
    case 'floor': case 'stairs': return mix(C.stoneD, C.stone, n2 * 0.6);
    case 'tree': return forest ? mix(C.forestD, C.litter, n2 * 0.5) : mix(C.grassD, C.dirtD, 0.25 + n2 * 0.2);
    case 'wall': return mix(C.stoneD, C.forestD, 0.5);
    default: return grass();
  }
}

/** Sculpted outdoor ground: one height-field mesh with soft painterly transitions between tile kinds. */
export function buildGround(ctx: BoardContext, res = 5): THREE.Mesh {
  const { W, H } = ctx;
  const nx = W * res + 1, nz = H * res + 1;
  const pos = new Float32Array(nx * nz * 3), col = new Float32Array(nx * nz * 3), mat = new Float32Array(nx * nz * 3);
  const idx: number[] = [];
  const theme = ctx.def.theme;
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const wx = i / res - W / 2, wz = j / res - H / 2;
      const k = (j * nx + i) * 3;
      const h = ctx.heightAt(wx, wz);
      pos[k] = wx; pos[k + 1] = h; pos[k + 2] = wz;
      // 4 jittered taps → soft organic borders between terrain kinds
      let r = 0, g = 0, b = 0;
      for (let s = 0; s < 4; s++) {
        const jx = (vnoise(wx * 3.1 + s * 5.3, wz * 3.1) - 0.5) * 0.46 + (s % 2 ? 0.11 : -0.11);
        const jz = (vnoise(wx * 3.1, wz * 3.1 + s * 7.9) - 0.5) * 0.46 + (s > 1 ? 0.11 : -0.11);
        const t = ctx.tileAt(wx + jx, wz + jz);
        const kind = ctx.kind(Math.min(W - 1, Math.max(0, t.x)), Math.min(H - 1, Math.max(0, t.y)));
        const c = groundColor(theme, kind, wx, wz);
        r += c[0]; g += c[1]; b += c[2];
      }
      // damp, darker banks close to the waterline
      const wet = smooth(-0.02, -0.2, h);
      const shade = 1 - wet * 0.35;
      col[k] = r / 4 * shade; col[k + 1] = g / 4 * shade; col[k + 2] = b / 4 * shade;
      mat[k] = 0.95 - wet * 0.45; mat[k + 1] = 0; mat[k + 2] = 0;
    }
  }
  for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aMat', new THREE.BufferAttribute(mat, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, painted({ grain: 0.3, grainScale: 1.1 }));
  mesh.receiveShadow = true; mesh.castShadow = true; mesh.name = 'ground';
  ctx.group.add(mesh);
  ctx.pickMeshes.push(mesh);
  return mesh;
}

/** The physical diorama base: soil cross-section skirt, embedded stones, wooden plinth with brass corners and a nameplate. */
export function buildSlab(ctx: BoardContext, opts: { stoneSides?: boolean; topAt?: (wx: number, wz: number) => number } = {}): void {
  const { W, H } = ctx;
  const hw = W / 2, hd = H / 2;
  const topAt = opts.topAt ?? ((x: number, z: number) => ctx.heightAt(x, z));
  const res = 5;
  // ── skirt (cross-section of earth) ──
  const pos: number[] = [], nrm: number[] = [], col: number[] = [], mat: number[] = [], idx: number[] = [];
  const soilTop = new THREE.Color(opts.stoneSides ? PAL.cryptDark : PAL.mud), soilMid = new THREE.Color(opts.stoneSides ? PAL.cryptStone : PAL.dirtDark), soilLow = new THREE.Color(opts.stoneSides ? PAL.cryptDark : PAL.stoneDark);
  const c = new THREE.Color();
  const side = (x0: number, z0: number, x1: number, z1: number, nxn: number, nzn: number) => {
    const len = Math.hypot(x1 - x0, z1 - z0), n = Math.round(len * res);
    const rows = 5;
    const base = pos.length / 3;
    for (let i = 0; i <= n; i++) {
      const t = i / n, x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t;
      const top = topAt(x - nxn * 0.001, z - nzn * 0.001);
      for (let r = 0; r <= rows; r++) {
        const tr = r / rows, y = top + (SLAB_BOTTOM - top) * tr;
        const bulge = Math.sin(tr * Math.PI) * 0.02 + (vnoise(x * 3 + z * 3, y * 6) - 0.5) * 0.03;
        pos.push(x + nxn * bulge, y, z + nzn * bulge);
        nrm.push(nxn, 0.05, nzn);
        const depth = top - y;
        const band = vnoise((x + z) * 0.6, y * 9 + vnoise(x + z, 3) * 2);
        c.copy(soilTop).lerp(soilMid, smooth(0.03, 0.2, depth + (band - 0.5) * 0.1)).lerp(soilLow, smooth(0.25, 0.6, depth + (band - 0.5) * 0.25));
        const f = 0.78 + band * 0.35;
        col.push(c.r * f, c.g * f, c.b * f);
        mat.push(0.95, 0, 0);
      }
    }
    for (let i = 0; i < n; i++) for (let r = 0; r < rows; r++) {
      const a = base + i * (rows + 1) + r, b = a + 1, d = a + rows + 1, e = d + 1;
      idx.push(a, b, d, b, e, d);
    }
  };
  side(-hw, hd, hw, hd, 0, 1);    // south (front)
  side(hw, hd, hw, -hd, 1, 0);    // east
  side(hw, -hd, -hw, -hd, 0, -1); // north
  side(-hw, -hd, -hw, hd, -1, 0); // west
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  sg.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  sg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  sg.setAttribute('aMat', new THREE.Float32BufferAttribute(mat, 3));
  sg.setIndex(idx);
  const skirt = new THREE.Mesh(sg, painted({ grain: 0.35, grainScale: 2.4 }));
  skirt.castShadow = true; skirt.receiveShadow = true;
  ctx.group.add(skirt);

  // ── stones embedded in the cross-section ──
  const s = new Sculpt(91);
  const r = mulberry32(ctx.def.id.length * 131 + 5);
  const stones = opts.stoneSides ? 110 : 70;
  for (let i = 0; i < stones; i++) {
    const edge = Math.floor(r() * 4), t = r();
    let x = 0, z = 0;
    if (edge === 0) { x = -hw + t * W; z = hd; } else if (edge === 1) { x = hw; z = hd - t * H; } else if (edge === 2) { x = hw - t * W; z = -hd; } else { x = -hw; z = -hd + t * H; }
    const top = topAt(x * 0.999, z * 0.999);
    const y = top - rrange(r, 0.08, Math.max(0.1, top - SLAB_BOTTOM - 0.05));
    if (y < SLAB_BOTTOM + 0.04) continue;
    const sz = rrange(r, 0.06, 0.15);
    if (y < SLAB_BOTTOM + 0.12) continue;
    s.add(G.stone(i * 3.3, sz * rrange(r, 1, 1.8), sz, sz * rrange(r, 1, 1.6), 1), {
      pos: [x, y, z], rot: [r() * 3, r() * 3, r() * 3], flat: true,
      color: opts.stoneSides ? [PAL.cryptStone, PAL.cryptLight, PAL.cryptDark][i % 3] : [PAL.stoneDark, PAL.stoneWarm, PAL.stoneDark, PAL.stone][i % 4], rough: 0.9,
    });
  }
  ctx.group.add(s.mesh(painted(), 'slab-stones'));

  // ── wooden plinth ──
  const wood = woodPlanks({ key: 'plinth', base: '#5a3520', dark: '#2a160c', planks: 1, gloss: 0.38 });
  const lip = 0.42, y0 = TABLE_Y, y1 = SLAB_BOTTOM;
  const plinth = new THREE.Group();
  const beam = (len: number, x: number, z: number, rotY: number) => {
    const g = G.rbox(len, y1 - y0, lip + 0.12, 0.05, 3);
    const m = new THREE.Mesh(g, textured(wood, { repeat: [len / 3.5, 1], normalScale: 0.8 }));
    m.position.set(x, (y0 + y1) / 2, z); m.rotation.y = rotY; m.castShadow = true; m.receiveShadow = true;
    plinth.add(m);
    // top bead moulding
    const bead = new THREE.Mesh(G.rbox(len - 0.1, 0.07, lip + 0.02, 0.03, 2), textured(wood, { repeat: [len / 3.5, 0.2], color: '#c9a070', normalScale: 0.6 }));
    bead.position.set(x, y1 + 0.02, z); bead.rotation.y = rotY; bead.castShadow = true; bead.receiveShadow = true;
    plinth.add(bead);
  };
  const off = lip / 2 - 0.06;
  beam(W + lip * 2, 0, hd + off, 0); beam(W + lip * 2, 0, -hd - off, 0);
  beam(H + lip * 2, hw + off, 0, Math.PI / 2); beam(H + lip * 2, -hw - off, 0, Math.PI / 2);
  // dark inset floor of the plinth (visible through nothing, but closes the volume)
  const under = new THREE.Mesh(new THREE.BoxGeometry(W, 0.1, H), new THREE.MeshStandardMaterial({ color: '#1a120c', roughness: 1 }));
  under.position.y = y1 - 0.06; plinth.add(under);
  ctx.group.add(plinth);

  // ── brass corner brackets + nameplate ──
  const b = new Sculpt(17);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x = sx * (hw + off), z = sz * (hd + off);
    b.add(G.rbox(lip + 0.22, y1 - y0 + 0.06, lip + 0.22, 0.04, 2), { pos: [x, (y0 + y1) / 2 + 0.01, z], color: PAL.brass, metal: 1, rough: 0.34, zen: 0.2 });
    b.add(G.sphere(0.055, 10, 8), { pos: [x + sx * 0.06, y1 - 0.12, z + sz * (lip / 2 + 0.1)], color: PAL.goldBright, metal: 1, rough: 0.25 });
    b.add(G.sphere(0.055, 10, 8), { pos: [x + sx * (lip / 2 + 0.1), y1 - 0.12, z + sz * 0.06], color: PAL.goldBright, metal: 1, rough: 0.25 });
    b.add(G.sphere(0.055, 10, 8), { pos: [x + sx * 0.06, y0 + 0.12, z + sz * (lip / 2 + 0.1)], color: PAL.goldBright, metal: 1, rough: 0.25 });
    b.add(G.sphere(0.055, 10, 8), { pos: [x + sx * (lip / 2 + 0.1), y0 + 0.12, z + sz * 0.06], color: PAL.goldBright, metal: 1, rough: 0.25 });
  }
  b.add(G.rbox(4.6, 0.34, 0.05, 0.02, 2), { pos: [0, (y0 + y1) / 2, hd + lip + 0.02], color: PAL.brass, metal: 1, rough: 0.3, zen: 0.15 });
  ctx.group.add(b.mesh(painted({ grain: 0.1 }), 'plinth-brass'));
  ctx.group.add(nameplate(ctx.def.name, new THREE.Vector3(0, (y0 + y1) / 2, hd + lip + 0.05)));
}

function nameplate(text: string, at: THREE.Vector3): THREE.Mesh {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 80;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, 1024, 80);
  g.font = '700 46px "Cinzel", "Times New Roman", serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = 'rgba(40,24,8,0.92)';
  g.fillText(text.toUpperCase().split('').join('\u200a'), 512, 43);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 0.34), new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: 0.5, metalness: 0.3, depthWrite: false }));
  m.position.copy(at);
  return m;
}

/** Animated resin-style water covering every water / shallows / bridge tile, with shoreline foam. */
export function buildWater(ctx: BoardContext, level = -0.13, flow: [number, number] = [0.5, 0.08]): THREE.Mesh | null {
  const { W, H } = ctx;
  const isWater = (x: number, y: number) => { const k = ctx.kind(x, y); return k === 'water' || k === 'shallows' || k === 'bridge'; };
  const res = 3;
  const pos: number[] = [], shore: number[] = [], idx: number[] = [];
  const vmap = new Map<string, number>();
  const vert = (i: number, j: number): number => {
    const key = i + ':' + j;
    let v = vmap.get(key);
    if (v !== undefined) return v;
    const wx = i / res - W / 2, wz = j / res - H / 2;
    v = pos.length / 3;
    pos.push(wx, level, wz);
    // depth of the bed below the surface → 0 at the bank, 1 in the channel
    shore.push(smooth(0.0, 0.26, level - ctx.heightAt(wx, wz)));
    vmap.set(key, v);
    return v;
  };
  let any = false;
  for (let y = -1; y <= H; y++) for (let x = -1; x <= W; x++) {
    // include a one-tile margin around water so banks are covered where the bed dips
    let near = false;
    for (let dy = -1; dy <= 1 && !near; dy++) for (let dx = -1; dx <= 1; dx++) if (ctx.inBounds(x + dx, y + dy) && isWater(x + dx, y + dy)) { near = true; break; }
    if (!near || !ctx.inBounds(x, y)) continue;
    any = true;
    for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) {
      const a = vert(x * res + i, y * res + j), b = vert(x * res + i + 1, y * res + j), c = vert(x * res + i, y * res + j + 1), d = vert(x * res + i + 1, y * res + j + 1);
      idx.push(a, c, b, b, c, d);
    }
  }
  if (!any) return null;
  // resin faces where the river leaves the board
  const edgeQuad = (x0: number, z0: number, x1: number, z1: number) => {
    const b0 = Math.min(level - 0.02, ctx.heightAt(x0 * 0.999, z0 * 0.999)), b1 = Math.min(level - 0.02, ctx.heightAt(x1 * 0.999, z1 * 0.999));
    const v = pos.length / 3;
    pos.push(x0, level, z0, x1, level, z1, x0, b0, z0, x1, b1, z1);
    shore.push(1, 1, 1, 1);
    idx.push(v, v + 2, v + 1, v + 1, v + 2, v + 3, v, v + 1, v + 2, v + 1, v + 3, v + 2);
  };
  for (let x = 0; x < W; x++) {
    if (isWater(x, H - 1)) edgeQuad(x - W / 2, H / 2, x + 1 - W / 2, H / 2);
    if (isWater(x, 0)) edgeQuad(x - W / 2, -H / 2, x + 1 - W / 2, -H / 2);
  }
  for (let y = 0; y < H; y++) {
    if (isWater(0, y)) edgeQuad(-W / 2, y - H / 2, -W / 2, y + 1 - H / 2);
    if (isWater(W - 1, y)) edgeQuad(W / 2, y - H / 2, W / 2, y + 1 - H / 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aShore', new THREE.Float32BufferAttribute(shore, 1));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const nmap = waterNormals(256);
  const m = new THREE.MeshPhysicalMaterial({
    color: PAL.water, roughness: 0.08, metalness: 0, transparent: true, opacity: 0.9, normalMap: nmap, normalScale: new THREE.Vector2(0.35, 0.35),
    clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 1.4,
  });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = GLOBALS.uTime;
    sh.uniforms.uFlow = { value: new THREE.Vector2(...flow) };
    sh.uniforms.uDeep = { value: new THREE.Color(PAL.waterDeep) };
    sh.uniforms.uFoam = { value: new THREE.Color(PAL.foam) };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aShore; varying float vShore; varying vec3 vWP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvShore = aShore; vWP = (modelMatrix * vec4(position, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vShore; varying vec3 vWP; uniform float uTime; uniform vec2 uFlow; uniform vec3 uDeep; uniform vec3 uFoam;')
      .replace('#include <normal_fragment_maps>', `
        vec2 wuv = vWP.xz * 0.32;
        vec3 n1 = texture2D(normalMap, wuv + uFlow * uTime * 0.11).xyz * 2.0 - 1.0;
        vec3 n2 = texture2D(normalMap, wuv * 1.7 - uFlow.yx * uTime * 0.07 + 0.37).xyz * 2.0 - 1.0;
        vec3 mapN = normalize(vec3((n1.xy + n2.xy) * normalScale, 1.6));
        normal = normalize(tbn * mapN);`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb = mix(diffuseColor.rgb * 1.25, uDeep, smoothstep(0.15, 1.0, vShore));
        float fl = texture2D(normalMap, vWP.xz * 0.9 + uFlow * uTime * 0.25).x;
        float foam = smoothstep(0.3, 0.06, vShore + (fl - 0.5) * 0.3) * smoothstep(0.0, 0.05, vShore) * 0.6;
        float streak = smoothstep(0.78, 0.9, texture2D(normalMap, vec2(vWP.x * 0.35 - uTime * 0.09, vWP.z * 1.6)).y) * smoothstep(0.5, 1.0, vShore) * 0.35;
        diffuseColor.rgb = mix(diffuseColor.rgb, uFoam, clamp(foam * 0.85 + streak, 0.0, 1.0));
        diffuseColor.a = mix(0.35, 0.88, smoothstep(0.0, 0.8, vShore)) + foam * 0.4;`);
  };
  const mesh = new THREE.Mesh(geo, m);
  mesh.receiveShadow = true; mesh.name = 'water'; mesh.renderOrder = 2;
  ctx.group.add(mesh);
  return mesh;
}

/** Instanced grass tufts with wind. `allow(kind)` decides which tiles grow grass. */
export function buildGrass(ctx: BoardContext, opts: { count?: number; kinds?: TerrainKind[]; colors?: string[]; height?: number } = {}): THREE.InstancedMesh {
  const kinds = new Set<TerrainKind>(opts.kinds ?? ['ground', 'garden', 'tree', 'rock', 'fence']);
  const colors = (opts.colors ?? [PAL.grass, PAL.grassLight, PAL.grassDark, PAL.grassDry, PAL.leafLight]).map((c) => new THREE.Color(c));
  const count = Math.round((opts.count ?? 2200) * ctx.stage.quality.density);
  const tuft = new Sculpt(5);
  const tr = mulberry32(11);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + tr() * 0.6, lean = rrange(tr, 0.15, 0.5);
    tuft.add(G.blade(rrange(tr, 0.09, 0.17) * (opts.height ?? 1), 0.05, lean, 3), { pos: [Math.cos(a) * 0.035, 0, Math.sin(a) * 0.035], rot: [0, -a + Math.PI / 2, 0], color: '#a8a8a8', top: '#ffffff', rough: 0.9, zen: 0, vary: 0.06 });
  }
  const tuftGeo = tuft.build();
  // blades borrow the ground's upward normal so they shade like soft flock, not like dark spikes
  { const nrm = tuftGeo.attributes.normal as THREE.BufferAttribute; for (let i = 0; i < nrm.count; i++) nrm.setXYZ(i, nrm.getX(i) * 0.25, 1, nrm.getZ(i) * 0.25); }
  const mat = painted({ wind: 0.22, doubleSide: true, grain: 0.1, noFlip: true });
  const mesh = new THREE.InstancedMesh(tuftGeo, mat, count);
  const r = mulberry32(ctx.def.id.length * 977 + 3);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  let n = 0, guard = 0;
  while (n < count && guard++ < count * 30) {
    const wx = (r() - 0.5) * ctx.W, wz = (r() - 0.5) * ctx.H;
    const t = ctx.tileAt(wx, wz);
    const k = ctx.kind(t.x, t.y);
    if (!kinds.has(k)) continue;
    // keep clear of neighbouring paths / cobbles so borders stay crisp-ish, and cluster in patches
    const patch = fbm(wx * 0.7 + 5, wz * 0.7 + 9, 0, 3);
    if (patch < 0.38 && r() > 0.25) continue;
    const h = ctx.heightAt(wx, wz);
    if (h < -0.05) continue;
    p.set(wx, h - 0.01, wz); q.setFromAxisAngle(up, r() * Math.PI * 2);
    const s = rrange(r, 0.7, 1.5) * (0.7 + patch * 0.7);
    sc.set(s, s * rrange(r, 0.8, 1.3), s);
    mesh.setMatrixAt(n, m4.compose(p, q, sc));
    const c = colors[Math.floor(r() * colors.length)].clone().multiplyScalar(rrange(r, 0.8, 1.1));
    mesh.setColorAt(n, c);
    n++;
  }
  mesh.count = n;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.receiveShadow = true; mesh.castShadow = false; mesh.name = 'grass';
  mesh.frustumCulled = false;
  ctx.group.add(mesh);
  return mesh;
}

/** Individually set cobblestones on every tile of the given kinds. */
export function buildCobbles(ctx: BoardContext, kinds: TerrainKind[] = ['cobble', 'fountain'], into?: Sculpt, palette: string[] = [PAL.stone, PAL.stoneWarm, PAL.stoneLight, PAL.stoneBlue, PAL.stoneDark]): Sculpt {
  const s = into ?? new Sculpt(33);
  const r = mulberry32(4242);
  const set = new Set(kinds);
  for (let y = 0; y < ctx.H; y++) for (let x = 0; x < ctx.W; x++) {
    if (!set.has(ctx.kind(x, y))) continue;
    const n = 3;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const wx = ctx.wx(x) - 0.5 + (i + 0.5 + (j % 2 ? 0.22 : -0.1) + (r() - 0.5) * 0.25) / n;
      const wz = ctx.wz(y) - 0.5 + (j + 0.5 + (r() - 0.5) * 0.25) / n;
      const sz = rrange(r, 0.27, 0.36);
      s.add(G.stone(x * 31 + y * 17 + i * 5 + j * 3, sz, 0.11, sz * rrange(r, 0.8, 1.1), 1, 0.16), {
        pos: [wx, ctx.heightAt(wx, wz) + 0.012, wz], rot: [0, r() * Math.PI, 0], flat: true,
        color: palette[Math.floor(r() * palette.length)], rough: 0.78, vary: 0.12, zen: 0.4,
      });
    }
  }
  return s;
}
