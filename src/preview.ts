/**
 * Asset / board preview harness (development tool + screenshot target).
 *   preview.html?board=village&cam=tabletop|tactical|close&atmo=village_day&q=high&dof=1&t=3&table=1
 *   preview.html?board=village&pos=x,y,z&look=x,y,z
 *   preview.html?mini=knight&anim=idle&t=0.5          (miniature turntable; see render/minis)
 */
import '@fontsource/cinzel/700.css';
import '@fontsource/cormorant-garamond/600-italic.css';
import * as THREE from 'three';
import { Stage, type QualityPreset } from './render/core/stage';
import { buildTable } from './render/table/table';
import { CONTENT } from './content';
import { resizeLoopParticles } from './render/kit/ambient';
import type { BoardView } from './render/boards/context';

const q = new URLSearchParams(location.search);
const num = (k: string, d: number) => (q.has(k) ? +q.get(k)! : d);
const vec = (k: string, d: [number, number, number]) => (q.has(k) ? (q.get(k)!.split(',').map(Number) as [number, number, number]) : d);

async function main() {
  await document.fonts.load('700 40px Cinzel'); await document.fonts.load('italic 600 30px "Cormorant Garamond"');
  const stage = new Stage(document.getElementById('c') as HTMLCanvasElement);
  stage.setQuality((q.get('q') as QualityPreset) ?? 'high');
  const table = q.get('table') === '0' ? null : buildTable(stage);
  if (table) stage.scene.add(table.group);
  let board: BoardView | null = null;
  const boardId = q.get('board');
  const miniId = q.get('mini');
  if (boardId) {
    const builders = await import('./render/boards');
    board = builders.buildBoard(CONTENT.boards[boardId], stage);
    stage.scene.add(board.group);
    stage.setAtmosphere(q.get('atmo') ?? CONTENT.boards[boardId].atmosphere, 0);
    if (q.get('reveal') === '1') for (const r of board.regions.values()) r.reveal(false);
    const st = q.get('state');
    if (st) for (const kv of st.split(',')) { const [id, s] = kv.split(':'); board.objects.get(id)?.setState(s, false); }
  } else stage.setAtmosphere(q.get('atmo') ?? 'title', 0);
  let miniUpdate: ((dt: number, t: number) => void) | null = null;
  if (miniId) {
    const m = await import('./render/minis/preview');
    miniUpdate = m.setupMiniPreview(stage, q);
  }
  const cams: Record<string, { pos: [number, number, number]; look: [number, number, number] }> = {
    tabletop: { pos: [0, 21, 27], look: [0, -0.6, 1.2] },
    tactical: { pos: [0, 24, 12.5], look: [0, 0, 0.6] },
    close: { pos: [-2.5, 2.2, 3.2], look: [-1, 0.5, -2] },
    hero: { pos: [9, 9, 15], look: [-1, 0.2, -1] },
  };
  const cam = cams[q.get('cam') ?? 'tabletop'] ?? cams.tabletop;
  const pos = vec('pos', cam.pos), look = vec('look', cam.look);
  stage.camera.fov = num('fov', 30);
  if (!miniId || q.has('pos')) {
    stage.camera.position.set(...pos); stage.camera.lookAt(...look);
    stage.post.focus = new THREE.Vector3(...pos).distanceTo(new THREE.Vector3(...look));
    stage.post.dofAmount = num('dof', 1); stage.post.aperture = num('ap', 2.2);
  }
  const onResize = () => { stage.resize(); resizeLoopParticles(stage.renderer.domElement.height, stage.camera.fov); };
  addEventListener('resize', onResize); onResize();
  // advance simulated time so particles / animations are mid-flight in screenshots
  const pre = num('t', 2), step = 1 / 30;
  for (let t = 0; t < pre; t += step) { stage.update(step); board?.update(step, stage.time); table?.update(step, stage.time); miniUpdate?.(step, stage.time); }
  let frames = 0, last = performance.now();
  const live = q.get('live') === '1';
  const loop = () => {
    const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (live || frames < 3) { stage.update(live ? dt : 0.016); board?.update(live ? dt : 0.016, stage.time); table?.update(dt, stage.time); miniUpdate?.(live ? dt : 0.016, stage.time); }
    stage.render();
    if (++frames === 3) (window as unknown as { __ready: boolean }).__ready = true;
    if (live || frames < 4) requestAnimationFrame(loop);
  };
  loop();
  (window as unknown as { __stage: Stage }).__stage = stage;
}
main().catch((e) => { console.error(e); document.body.insertAdjacentHTML('beforeend', `<pre style="color:#f88;position:fixed;top:0;left:0">${String(e?.stack ?? e)}</pre>`); });
