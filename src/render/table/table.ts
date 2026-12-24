import * as THREE from 'three';
import type { Stage } from '../core/stage';
import { TABLE_Y } from '../boards/context';
import { G, Sculpt, displace } from '../kit/geo';
import { glowMaterial, painted, textured } from '../kit/materials';
import { PAL } from '../kit/palette';
import { fbm, mulberry32, rrange } from '../kit/noise';
import { leather, parchment, softDisc, woodPlanks } from '../kit/textures';

/**
 * The physical gaming table that surrounds the diorama: walnut planks, leather-bound books, candles,
 * a hand-inked map, tankard, coin pouch, quill — tasteful, warm, and always secondary to the board.
 */
export interface TableView {
  group: THREE.Group;
  /** where the dice tray sits (centre of its floor) */
  trayAnchor: THREE.Vector3;
  /** centre of the row where hero cards are laid */
  cardRow: THREE.Vector3;
  update(dt: number, time: number): void;
  /** 0 = table visible, 1 = hidden (immersive miniature mode) */
  setImmersive(k: number): void;
}

export function buildTable(stage: Stage): TableView {
  const group = new THREE.Group(); group.name = 'table';
  const r = mulberry32(606);
  const TW = 48, TD = 32;

  // ── table top ──
  const wood = woodPlanks({ key: 'table', base: '#4b3423', dark: '#21140d', planks: 4, size: 1024, gloss: 0.42 });
  const topMat = textured(wood, { repeat: [9, 9], normalScale: 0.9 });
  topMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vTW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvTW = (modelMatrix * vec4(position, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vTW;')
      // the lamp above the table throws a pool of light: the far reaches of the table fall into warm shadow
      .replace('#include <color_fragment>', '#include <color_fragment>\nfloat pool = smoothstep(27.0, 11.0, length(vTW.xz * vec2(0.85, 1.15)));\ndiffuseColor.rgb *= mix(0.16, 1.0, pool);');
  };
  const top = new THREE.Mesh(G.rbox(TW, 1.4, TD, 0.18, 4), topMat);
  top.position.y = TABLE_Y - 0.7; top.receiveShadow = true;
  group.add(top);

  const s = new Sculpt(404);
  const lightPools: THREE.Mesh[] = [];
  const glowTex = softDisc(128, 2.0);
  const flames: { mesh: THREE.Mesh; light: THREE.PointLight; base: number; ph: number }[] = [];

  // ── candles ──
  const candle = (x: number, z: number, h: number, holder = true) => {
    s.push([x, TABLE_Y, z]);
    let y = 0;
    if (holder) {
      s.add(G.lathe([[0.34, 0], [0.36, 0.03], [0.2, 0.07], [0.08, 0.12], [0.07, 0.3], [0.12, 0.36], [0.22, 0.4], [0.24, 0.44], [0.12, 0.44]], 18), { color: PAL.brass, metal: 1, rough: 0.32, zen: 0.2 });
      y = 0.44;
    }
    s.add(G.cyl(0.1, 0.11, h, 12), { pos: [0, y + h / 2, 0], color: '#efe6d0', top: '#fff4dc', rough: 0.55, vary: 0.02 });
    for (let i = 0; i < 4; i++) { const a = r() * 6.28; s.add(G.sphere(0.03, 6, 5), { pos: [Math.cos(a) * 0.1, y + h * rrange(r, 0.4, 0.95), Math.sin(a) * 0.1], scale: [1, rrange(r, 1.5, 3), 1], color: '#f4ead4', rough: 0.5 }); }
    s.add(G.cyl(0.008, 0.008, 0.06, 4), { pos: [0, y + h + 0.03, 0], color: '#1a1410' });
    s.pop();
    const fg = G.lathe([[0.001, 0], [0.04, 0.04], [0.05, 0.09], [0.03, 0.17], [0.001, 0.26]], 10);
    const fm = new THREE.Mesh(fg, new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffd27a').multiplyScalar(3.4), toneMapped: false }));
    fm.position.set(x, TABLE_Y + y + h + 0.04, z);
    group.add(fm);
    const light = new THREE.PointLight(PAL.candle, 5.5, 16, 1.5);
    light.position.set(x, TABLE_Y + y + h + 0.3, z);
    group.add(light);
    flames.push({ mesh: fm, light, base: 5.5, ph: r() * 20 });
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(7, 7), glowMaterial(glowTex, PAL.candle, 0.22));
    pool.rotation.x = -Math.PI / 2; pool.position.set(x, TABLE_Y + 0.02, z); group.add(pool); lightPools.push(pool);
  };
  candle(-15.6, -9.6, 1.5); candle(-13.9, -10.6, 0.9); candle(15.8, -9.2, 1.2);

  // ── leather-bound books ──
  const book = (x: number, y: number, z: number, rot: number, w: number, d: number, h: number, cover: string, ribbon?: string) => {
    s.push([x, y, z], [0, rot, 0]);
    s.add(G.rbox(w, h, d, 0.04, 2), { pos: [0, h / 2, 0], color: cover, rough: 0.55, vary: 0.08, zen: 0.3 });
    s.add(G.rbox(w - 0.14, h - 0.1, d - 0.02, 0.01), { pos: [0.08, h / 2, 0.03], color: PAL.parchment, top: PAL.parchmentDark, rough: 0.95 });
    for (const dz of [-d * 0.3, 0, d * 0.3]) s.add(G.rbox(0.06, h + 0.03, 0.08, 0.02), { pos: [-w / 2 + 0.01, h / 2, dz], color: PAL.gold, metal: 1, rough: 0.35 });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) s.add(G.rbox(0.3, h + 0.02, 0.3, 0.03), { pos: [(sx * (w - 0.28)) / 2, h / 2, (sz * (d - 0.28)) / 2], color: PAL.brass, metal: 1, rough: 0.35, scale: [1, 1.0, 1] });
    s.add(G.lathe([[0.001, 0], [0.34, 0], [0.3, 0.02], [0.001, 0.04]], 8), { pos: [0.05, h, 0], color: PAL.gold, metal: 1, rough: 0.3 });
    if (ribbon) s.add(G.box(0.1, 0.012, 0.9), { pos: [0.3, h * 0.6, d / 2 + 0.3], rot: [0.25, 0.1, 0], color: ribbon, rough: 0.8 });
    s.pop();
  };
  book(-17.2, TABLE_Y, -5.6, 0.22, 3.4, 4.4, 0.62, PAL.leatherRed, PAL.clothGold);
  book(-17.0, TABLE_Y + 0.62, -5.5, -0.12, 3.0, 4.0, 0.5, PAL.clothForest);
  book(-17.3, TABLE_Y + 1.12, -5.7, 0.4, 2.5, 3.3, 0.42, PAL.clothNavy, PAL.clothRed);

  // ── tankard ──
  s.push([18.6, TABLE_Y, 9.4]);
  s.add(G.lathe([[0.5, 0], [0.52, 0.06], [0.46, 0.12], [0.44, 1.0], [0.48, 1.06], [0.5, 1.12], [0.44, 1.12], [0.42, 1.0]], 20), { color: PAL.woodWarm, top: PAL.woodLight, rough: 0.6 });
  for (const y of [0.2, 0.9]) s.add(G.torus(0.46, 0.035, 6, 24).rotateX(Math.PI / 2), { pos: [0, y, 0], color: PAL.brass, metal: 1, rough: 0.35 });
  s.add(G.torus(0.3, 0.06, 7, 14, Math.PI).rotateZ(-Math.PI / 2), { pos: [0.46, 0.56, 0], color: PAL.woodDark, rough: 0.6 });
  s.add(G.cyl(0.42, 0.42, 0.02, 20), { pos: [0, 0.98, 0], color: '#e8c070', rough: 0.3 });
  s.pop();

  // ── coin pouch and scattered coins ──
  s.push([-18.4, TABLE_Y, 8.2]);
  s.add(displace(G.sphere(0.7, 14, 10), (p) => { if (p.y < -0.3) p.y = -0.3 + (p.y + 0.3) * 0.2; p.multiplyScalar(1 + fbm(p.x * 3, p.y * 3, p.z * 3, 2) * 0.15); }), { pos: [0, 0.42, 0], scale: [1, 0.85, 0.95], color: PAL.leather, top: PAL.leatherLight, rough: 0.7 });
  s.add(G.cone(0.3, 0.3, 9).rotateX(Math.PI), { pos: [0, 1.06, 0], color: PAL.leather, rough: 0.7 });
  s.add(G.torus(0.14, 0.035, 5, 12).rotateX(Math.PI / 2), { pos: [0, 0.94, 0], color: PAL.clothGold, rough: 0.6 });
  for (let i = 0; i < 9; i++) { const a = rrange(r, -0.6, 1.9), d = rrange(r, 1.0, 2.2); s.add(G.cyl(0.17, 0.17, 0.035, 14), { pos: [Math.cos(a) * d, 0.02 + (i % 3 === 0 ? 0.035 : 0), Math.sin(a) * d], rot: [0, r() * 6, i === 4 ? 0.5 : 0], color: i % 4 === 0 ? PAL.silver : PAL.gold, metal: 1, rough: 0.28 }); }
  s.pop();

  // ── inkwell + quill ──
  s.push([15.2, TABLE_Y, -5.2]);
  s.add(G.lathe([[0.3, 0], [0.34, 0.1], [0.3, 0.34], [0.16, 0.42], [0.14, 0.5], [0.18, 0.54], [0.1, 0.54]], 14), { color: '#1c2430', rough: 0.15, metal: 0.2 });
  s.add(G.tube([[0.05, 0.5, 0], [0.5, 1.3, 0.2], [0.9, 2.1, 0.5]], (t) => 0.02 * (1 - t * 0.6), 5, 4), { color: PAL.clothWhite });
  for (let i = 0; i < 12; i++) { const t = 0.3 + (i / 12) * 0.7; s.add(G.blade(0.34 * (1 - Math.abs(t - 0.65)), 0.1, 0.1, 2), { pos: [0.05 + 0.85 * t, 0.5 + 1.6 * t, 0.5 * t * t], rot: [0.5, 0, -1.1 + (i % 2 ? 0 : 2.2)], color: PAL.clothWhite, top: '#c8d4e4', rough: 0.9 }); }
  s.pop();

  // ── rolled scroll with ribbon ──
  s.push([-13.2, TABLE_Y + 0.22, 10.8], [0, 0.5, 0]);
  s.add(G.cyl(0.22, 0.22, 3.2, 14).rotateZ(Math.PI / 2), { color: PAL.parchment, top: PAL.parchmentDark, rough: 0.9 });
  for (const sx of [-1, 1]) s.add(G.cyl(0.1, 0.1, 0.5, 10).rotateZ(Math.PI / 2), { pos: [sx * 1.7, 0, 0], color: PAL.woodDark, rough: 0.5 });
  s.add(G.torus(0.235, 0.04, 6, 14).rotateY(Math.PI / 2), { color: PAL.clothCrimson, rough: 0.7 });
  s.pop();

  // ── brass magnifier ──
  s.push([13.6, TABLE_Y + 0.06, 11.4], [0, -0.7, 0]);
  s.add(G.torus(0.6, 0.06, 8, 28).rotateX(Math.PI / 2), { color: PAL.brass, metal: 1, rough: 0.3 });
  s.add(G.cyl(0.58, 0.58, 0.03, 24), { color: '#cfe6f0', rough: 0.05, metal: 0.4 });
  s.add(G.cyl(0.07, 0.09, 1.2, 9).rotateZ(Math.PI / 2), { pos: [1.26, 0, 0], color: PAL.walnut, rough: 0.5 });
  s.pop();

  const props = s.mesh(painted({ grain: 0.14 }), 'table-props');
  group.add(props);

  // ── hand-inked map under the corner of the board ──
  const map = new THREE.Mesh(curledSheet(12, 8.4), new THREE.MeshStandardMaterial({ map: inkMap(), roughness: 0.92, side: THREE.DoubleSide }));
  map.position.set(-13.4, TABLE_Y + 0.03, 6.6); map.rotation.y = 0.32; map.receiveShadow = true; map.castShadow = true;
  group.add(map);
  // a strip of leather under the dice tray so it sits like an accessory, not a floating object
  const mat = new THREE.Mesh(G.rbox(7.4, 0.05, 5.6, 0.02, 2), textured(leather({ base: '#4a2f20', dark: '#2a1810' }), { repeat: [3, 2.2], roughness: 0.9 }));
  mat.position.set(16.6, TABLE_Y + 0.025, 2.6); mat.receiveShadow = true;
  group.add(mat);
  void parchment;

  // ── the room beyond: soft, far, out-of-focus warm lights ──
  const room = new THREE.Group();
  const bokeh = softDisc(128, 1.4, 0.3);
  const lights: [number, number, number, number, string, number][] = [
    [-34, 9, -48, 16, '#ff9a4a', 0.5], [-28, 4, -52, 22, '#ff7a30', 0.35], [30, 14, -55, 18, '#8aa6ff', 0.22], [36, 20, -50, 10, '#a8c0ff', 0.2],
    [4, 16, -60, 7, '#ffd9a0', 0.3], [-10, 22, -58, 5, '#ffe2b0', 0.25], [18, 7, -62, 6, '#ffc070', 0.22], [-46, 16, -30, 12, '#ffb060', 0.25], [48, 8, -28, 14, '#7f98e8', 0.16],
  ];
  for (const [x, y, z, sz, col, op] of lights) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(sz, sz), glowMaterial(bokeh, col, op));
    m.position.set(x, y, z); m.lookAt(0, 6, 20); room.add(m);
  }
  group.add(room);

  return {
    group,
    trayAnchor: new THREE.Vector3(16.6, TABLE_Y + 0.05, 2.6),
    cardRow: new THREE.Vector3(0, TABLE_Y + 0.02, 11.6),
    update: (_dt, t) => {
      for (const f of flames) {
        const k = 1 + Math.sin(t * 11 + f.ph) * 0.07 + Math.sin(t * 27 + f.ph * 2) * 0.05 + Math.sin(t * 3.3 + f.ph) * 0.06;
        f.light.intensity = f.base * k * (0.5 + stage.atmo.practicals * 0.5);
        f.mesh.scale.set(1 + Math.sin(t * 17 + f.ph) * 0.08, k, 1 + Math.cos(t * 13 + f.ph) * 0.08);
        f.mesh.rotation.z = Math.sin(t * 5 + f.ph) * 0.08;
      }
    },
    setImmersive: (k) => { group.visible = k < 0.98; },
  };
}

function curledSheet(w: number, d: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, d, 24, 16).rotateX(-Math.PI / 2);
  return displace(g, (p) => {
    const ex = Math.max(0, Math.abs(p.x) - w * 0.42), ez = Math.max(0, Math.abs(p.z) - d * 0.4);
    p.y += ex * ex * 0.9 + ez * ez * 0.7 + fbm(p.x * 0.6, p.z * 0.6, 0, 2) * 0.04;
  });
}

/** The map of the Lantern Realms, drawn in ink on parchment. */
function inkMap(): THREE.CanvasTexture {
  const W = 1024, H = 720;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  const base = parchment({ key: 'mapParch', size: 256 }).map.image as HTMLCanvasElement;
  g.drawImage(base, 0, 0, W, H);
  const r = mulberry32(99);
  g.strokeStyle = 'rgba(52,36,20,0.85)'; g.fillStyle = 'rgba(52,36,20,0.85)'; g.lineCap = 'round'; g.lineJoin = 'round';
  // border
  g.lineWidth = 3; g.strokeRect(26, 26, W - 52, H - 52); g.lineWidth = 1; g.strokeRect(34, 34, W - 68, H - 68);
  // river
  g.lineWidth = 5; g.strokeStyle = 'rgba(60,90,110,0.7)'; g.beginPath(); g.moveTo(40, 470);
  for (let x = 40; x < W - 40; x += 30) g.lineTo(x, 470 + Math.sin(x * 0.012) * 50 + Math.sin(x * 0.04) * 12);
  g.stroke();
  g.strokeStyle = 'rgba(52,36,20,0.85)';
  // road
  g.setLineDash([10, 8]); g.lineWidth = 2.5; g.beginPath(); g.moveTo(300, 600); g.bezierCurveTo(330, 480, 420, 420, 520, 330); g.bezierCurveTo(600, 260, 690, 250, 790, 170); g.stroke(); g.setLineDash([]);
  // village
  const house = (x: number, y: number, s: number) => { g.lineWidth = 2; g.strokeRect(x, y, s, s * 0.7); g.beginPath(); g.moveTo(x - 3, y); g.lineTo(x + s / 2, y - s * 0.55); g.lineTo(x + s + 3, y); g.stroke(); };
  house(270, 560, 34); house(315, 585, 26); house(240, 600, 24); house(330, 545, 22);
  // forest
  for (let i = 0; i < 70; i++) { const x = 430 + r() * 300, y = 230 + r() * 190; g.lineWidth = 1.6; g.beginPath(); g.arc(x, y, 9 + r() * 6, Math.PI * 0.9, Math.PI * 2.1); g.stroke(); g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 12); g.stroke(); }
  // hill + crypt door
  g.lineWidth = 2.5; g.beginPath(); g.moveTo(720, 200); g.quadraticCurveTo(800, 90, 890, 200); g.stroke();
  g.beginPath(); g.arc(805, 186, 14, Math.PI, 0); g.lineTo(819, 200); g.lineTo(791, 200); g.closePath(); g.fill();
  // mountains
  for (let i = 0; i < 6; i++) { const x = 90 + i * 62, y = 190 - (i % 2) * 22; g.beginPath(); g.moveTo(x - 40, y + 50); g.lineTo(x, y - 30); g.lineTo(x + 40, y + 50); g.stroke(); g.beginPath(); g.moveTo(x, y - 30); g.lineTo(x + 8, y + 5); g.stroke(); }
  // compass rose
  g.save(); g.translate(880, 560); g.lineWidth = 1.6; g.beginPath(); g.arc(0, 0, 52, 0, Math.PI * 2); g.stroke();
  for (let i = 0; i < 8; i++) { g.rotate(Math.PI / 4); g.beginPath(); g.moveTo(0, 0); g.lineTo(i % 2 ? 9 : 14, i % 2 ? -26 : -60); g.lineTo(0, i % 2 ? -34 : -70); g.closePath(); if (i % 2) g.stroke(); else g.fill(); }
  g.restore();
  g.font = 'italic 600 30px "Cormorant Garamond", Georgia, serif'; g.textAlign = 'center';
  g.fillText('Lanternbrook', 300, 668); g.fillText('The Whisperwood', 580, 216); g.fillText('The Door Under the Hill', 805, 72 + 0);
  g.font = '700 44px "Cinzel", Georgia, serif'; g.fillText('THE  LANTERN  REALMS', W / 2 - 120, 98);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
