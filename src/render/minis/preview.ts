import * as THREE from 'three';
import type { Stage } from '../core/stage';
import { createMini, MINI_SPECS, type Mini } from './index';
import { CLIPS } from './anim';

/**
 * Miniature preview (dev + screenshots):
 *   preview.html?mini=knight&table=0                         turntable, idle
 *   preview.html?mini=knight&clips=slash,bash,shot&u=0.4     contact sheet: one figure per clip, frozen at u
 *   preview.html?mini=knight&clip=slash&us=0.1,0.3,0.42,0.6  one clip at several moments
 *   preview.html?mini=all                                    the whole collection in a row
 *   &yaw=0.5 &mode=piece &live=1
 */
export function setupMiniPreview(stage: Stage, q: URLSearchParams): (dt: number, t: number) => void {
  const id = q.get('mini') ?? 'knight';
  const ids = id === 'all' ? Object.keys(MINI_SPECS) : id.split(',');
  const clips = q.get('clips')?.split(',') ?? null;
  const us = q.get('us')?.split(',').map(Number) ?? null;
  const u0 = q.has('u') ? +q.get('u')! : 0.42;
  const yaw = q.has('yaw') ? +q.get('yaw')! : 0.45;
  const minis: Mini[] = [];
  const shots: { id: string; clip: string; u: number }[] = [];
  if (us) for (const u of us) shots.push({ id: ids[0], clip: q.get('clip') ?? 'slash', u });
  else if (clips) for (const c of clips) shots.push({ id: ids[0], clip: c, u: u0 });
  else for (const i of ids) shots.push({ id: i, clip: q.get('clip') ?? 'idle', u: u0 });
  const n = shots.length, spacing = q.has('gap') ? +q.get('gap')! : 1.15;
  const ground = new THREE.Mesh(new THREE.CircleGeometry(Math.max(3, n * 0.8), 48).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#6f6a62', roughness: 0.95 }));
  ground.receiveShadow = true; stage.scene.add(ground);
  shots.forEach((s, i) => {
    const m = createMini(s.id, i * 0.37);
    m.setPosition([(i - (n - 1) / 2) * spacing, 0, 0]).face(yaw, true);
    if (q.get('mode') === 'piece') m.setMode('piece');
    stage.scene.add(m.group); minis.push(m);
    const def = CLIPS[s.clip];
    if (def?.loop) { m.setBase(s.clip, 0.001); for (let k = 0; k < 40; k++) m.update(s.u * 6 / 40, 0); }
    else if (def) { void m.play(s.clip); const steps = 60; for (let k = 0; k < steps; k++) m.update((def.dur * s.u) / steps, 0); }
    if (!q.get('live')) m.speed = 0;
  });
  const span = (n - 1) * spacing;
  const dist = q.has('dist') ? +q.get('dist')! : Math.max(3.1, span * 1.25 + 2.2);
  const h = q.has('camh') ? +q.get('camh')! : 1.15;
  if (!q.has('pos')) { stage.camera.position.set(0, h, dist); stage.camera.lookAt(0, q.has('looky') ? +q.get('looky')! : 0.48, 0); }
  stage.post.focus = dist; stage.post.dofAmount = 0.35;
  stage.setAtmosphere(q.get('atmo') ?? 'village_day', 0);
  const live = q.get('live') === '1';
  let loopT = 0;
  return (dt, t) => {
    if (live && clips) { loopT += dt; if (loopT > 2.2) { loopT = 0; minis.forEach((m, i) => void m.play(shots[i].clip)); } }
    for (const m of minis) m.update(dt, t);
  };
}
