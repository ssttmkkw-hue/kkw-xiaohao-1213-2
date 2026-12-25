import * as THREE from 'three';
import type { Stage } from '../render/core/stage';
import { createMini, MINI_SPECS } from '../render/minis';

/** Renders a bust portrait of a miniature to a data URL (used by the HUD cards, turn track and dialogue). */
const cache = new Map<string, string>();
let rt: THREE.WebGLRenderTarget | null = null;
const SIZE = 192;

export function portraitOf(stage: Stage, model: string): string {
  const hit = cache.get(model); if (hit !== undefined) return hit;
  if (!MINI_SPECS[model]) { cache.set(model, ''); return ''; }
  let url = '';
  try {
    rt ??= new THREE.WebGLRenderTarget(SIZE, SIZE, { samples: 4, type: THREE.HalfFloatType, colorSpace: THREE.LinearSRGBColorSpace });
    const scene = new THREE.Scene(); scene.background = new THREE.Color('#1b1512');
    scene.environment = stage.scene.environment; scene.environmentIntensity = 0.45;
    const key = new THREE.DirectionalLight('#ffe2b8', 2.4); key.position.set(-1.2, 2.2, 2.4); scene.add(key);
    const rim = new THREE.DirectionalLight('#8fb4ff', 1.2); rim.position.set(1.8, 1.2, -2); scene.add(rim);
    scene.add(new THREE.HemisphereLight('#c8d4f0', '#40302a', 0.55));
    const mini = createMini(model, 0.11);
    mini.face(0.38, true); mini.ring.visible = false;
    for (let i = 0; i < 6; i++) mini.update(0.05, 0);
    scene.add(mini.group);
    const s = mini.spec.scale, float = mini.spec.style.float ?? 0;
    const headY = (0.79 + float) * s * (mini.spec.joints?.head ? mini.spec.joints.head[1] / 0.7 : 1) + 0.06;
    const cam = new THREE.PerspectiveCamera(24, 1, 0.1, 30);
    const d = 1.3 * s + 0.2;
    cam.position.set(0.12 * s, headY + 0.1 * s, d); cam.lookAt(0, headY - 0.05 * s, 0);
    const r = stage.renderer, prevRt = r.getRenderTarget(), prevTm = r.toneMapping;
    r.toneMapping = THREE.NoToneMapping;
    r.setRenderTarget(rt); r.clear(); r.render(scene, cam);
    const px = new Uint16Array(SIZE * SIZE * 4); r.readRenderTargetPixels(rt, 0, 0, SIZE, SIZE, px);
    r.setRenderTarget(prevRt); r.toneMapping = prevTm;
    const c = document.createElement('canvas'); c.width = c.height = SIZE; const g = c.getContext('2d')!; const img = g.createImageData(SIZE, SIZE);
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
      const si = ((SIZE - 1 - y) * SIZE + x) * 4, di = (y * SIZE + x) * 4;
      const vx = (x / SIZE - 0.5) * 2, vy = (y / SIZE - 0.5) * 2, vig = 1 - Math.min(1, (vx * vx + vy * vy) * 0.42);
      for (let k = 0; k < 3; k++) { let v = THREE.DataUtils.fromHalfFloat(px[si + k]) * 0.8; v = (v * (2.51 * v + 0.03)) / (v * (2.43 * v + 0.59) + 0.14); img.data[di + k] = Math.round(255 * Math.pow(Math.max(0, Math.min(1, v * vig)), 1 / 2.2)); }
      img.data[di + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    url = c.toDataURL('image/jpeg', 0.86);
    mini.dispose();
  } catch (e) { console.warn('portrait failed', model, e); }
  cache.set(model, url);
  return url;
}
