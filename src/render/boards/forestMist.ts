import * as THREE from 'three';
import type { RegionDef } from '../../engine/types';
import type { BoardContext, ObjectView, RegionView } from './context';
import { PAL } from '../kit/palette';
import { mulberry32, rrange, smooth } from '../kit/noise';
import { loopParticles, type LoopParticles } from '../kit/ambient';
import { mistPuff } from '../kit/textures';
import { Glide, groundGlow, practical } from './forestObjects';

/**
 * Fog of war for the Whisperwood: hidden regions lie under layered, slowly drifting ground mist. Revealing a
 * region draws the mist aside like a curtain, lets its objects surface and wakes the fireflies.
 */

let _veil: THREE.Texture | null = null;
/** soft-edged rectangle used to dim the ground under the mist */
function veilTexture(): THREE.Texture {
  if (_veil) return _veil;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d')!, img = x.createImageData(64, 64);
  for (let j = 0; j < 64; j++) for (let i = 0; i < 64; i++) {
    const u = Math.abs(i / 63 - 0.5) * 2, v = Math.abs(j / 63 - 0.5) * 2;
    const a = smooth(1, 0.62, u) * smooth(1, 0.62, v);
    const k = (j * 64 + i) * 4;
    img.data[k] = img.data[k + 1] = img.data[k + 2] = 255; img.data[k + 3] = a * 255;
  }
  x.putImageData(img, 0, 0);
  _veil = new THREE.CanvasTexture(c);
  return _veil;
}

interface Puff { mesh: THREE.Mesh; home: THREE.Vector3; ph: number; sp: number; scale: number; delay: number; layer: number }

const LOOK: Record<string, { fly: string; glow: string; light: string }> = {
  glade: { fly: '#aef7d0', glow: PAL.spirit, light: '#8fe8c8' },
  hollow: { fly: '#ffd78a', glow: PAL.gold, light: '#ffd9a0' },
};

class MistRegion implements RegionView {
  readonly id: string;
  revealed = false;
  private group = new THREE.Group();
  private puffs: Puff[] = [];
  private mats: THREE.MeshBasicMaterial[] = [];
  private base = [0.62, 0.52, 0.4];
  private dim: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private wisps: LoopParticles;
  private flies: LoopParticles;
  private pool: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private lamp: { set(k: number): void };
  private views: ObjectView[] = [];
  private p = new Glide(0);
  private dir = new THREE.Vector3();
  private surfaced = false;

  constructor(private ctx: BoardContext, reg: RegionDef, texs: THREE.Texture[], index: number) {
    this.id = reg.id;
    const r = mulberry32(900 + index * 37);
    const { W, H } = ctx;
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9, area = 0;
    for (const q of reg.rects) { x0 = Math.min(x0, q.x - W / 2); x1 = Math.max(x1, q.x + q.w - W / 2); z0 = Math.min(z0, q.y - H / 2); z1 = Math.max(z1, q.y + q.h - H / 2); area += q.w * q.h; }
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, gy = ctx.heightAt(cx, cz);
    // the curtain is drawn away from the middle of the board
    this.dir.set(cx, 0, cz * 0.35).normalize();
    const look = LOOK[reg.id] ?? LOOK.glade;
    const cols = ['#5d7d78', '#779a92', '#9bb8af'];
    for (let l = 0; l < 3; l++) {
      const m = new THREE.MeshBasicMaterial({ map: texs[l % texs.length], color: cols[l], transparent: true, opacity: this.base[l], depthWrite: false, fog: false });
      this.mats.push(m);
      const n = Math.round(area * 0.62);
      for (let i = 0; i < n; i++) {
        const q = reg.rects[Math.floor(r() * reg.rects.length)];
        const px = q.x - W / 2 + r() * q.w, pz = q.y - H / 2 + r() * q.h;
        const sc = rrange(r, 2.3, 3.3);
        const mesh = new THREE.Mesh(PLANE, m);
        mesh.rotation.set(-Math.PI / 2 + rrange(r, -0.1, 0.1), 0, r() * 6.283);
        mesh.scale.setScalar(sc); mesh.renderOrder = 6 + l;
        const home = new THREE.Vector3(px, Math.max(gy, ctx.heightAt(px, pz)) + 0.2 + l * 0.2 + r() * 0.08, pz);
        mesh.position.copy(home);
        this.group.add(mesh);
        const along = ((px - cx) * this.dir.x + (pz - cz) * this.dir.z) / Math.max(1, Math.hypot(x1 - x0, z1 - z0) / 2);
        this.puffs.push({ mesh, home, ph: r() * 6.283, sp: rrange(r, 0.12, 0.26), scale: sc, delay: (0.5 - along * 0.5) * 0.3 + (2 - l) * 0.04, layer: l });
      }
    }
    this.dim = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0 + 1.5, z1 - z0 + 1.5), new THREE.MeshBasicMaterial({ map: veilTexture(), color: '#0b1614', transparent: true, opacity: 0.55, depthWrite: false, fog: false }));
    this.dim.rotation.x = -Math.PI / 2; this.dim.position.set(cx, gy + 0.1, cz); this.dim.renderOrder = 5;
    this.group.add(this.dim);
    this.wisps = loopParticles({
      count: Math.round(area * 1.1), color: '#b9d2c8', color2: '#dfeee6', texture: texs[1], opacity: 0.3, grow: 1.5, sway: 0.4, swayFreq: 0.25, fadeIn: 0.3, fadeOut: 0.5, seed: 300 + index,
      spawn: (_i, rr, p) => { const q = reg.rects[Math.floor(rr() * reg.rects.length)]; p.origin.set(q.x - W / 2 + rr() * q.w, gy + 0.3 + rr() * 0.5, q.y - H / 2 + rr() * q.h); p.vel.set((rr() - 0.5) * 0.06, 0.03 + rr() * 0.04, (rr() - 0.5) * 0.06); p.life = 7 + rr() * 5; p.size = 0.9 + rr() * 0.7; },
    });
    this.flies = loopParticles({
      count: Math.round(area * 1.5), color: look.fly, additive: true, opacity: 0, sway: 0.8, swayFreq: 0.7, blink: 1, grow: 1, fadeIn: 0.2, fadeOut: 0.7, seed: 400 + index,
      spawn: (_i, rr, p) => { const q = reg.rects[Math.floor(rr() * reg.rects.length)]; p.origin.set(q.x - W / 2 + rr() * q.w, gy + 0.2 + rr() * 1.1, q.y - H / 2 + rr() * q.h); p.vel.set((rr() - 0.5) * 0.1, (rr() - 0.4) * 0.05, (rr() - 0.5) * 0.1); p.life = 6 + rr() * 6; p.size = 0.06 + rr() * 0.05; },
    });
    this.pool = groundGlow(look.glow, Math.max(x1 - x0, z1 - z0) * 0.62, 0);
    this.pool.position.set(cx, gy + 0.05, cz);
    this.group.add(this.wisps.points, this.flies.points, this.pool);
    this.lamp = practical(ctx, look.light, 1.7, 6.5, new THREE.Vector3(cx, gy + 1.2, cz), 0.05, this.group);
    ctx.group.add(this.group);
    // everything standing inside the region stays hidden until the mist lifts
    for (const o of ctx.def.objects) {
      const inside = reg.rects.some((q) => o.pos.x >= q.x && o.pos.x < q.x + q.w && o.pos.y >= q.y && o.pos.y < q.y + q.h);
      const v = inside ? ctx.objects.get(o.id) : undefined;
      if (v) this.views.push(v);
    }
    this.veil(true, false);
    this.apply(0);
  }

  private veil(hidden: boolean, animate: boolean): void {
    for (const v of this.views) {
      const fn = v.group.userData.setVeil as ((h: boolean, a: boolean) => void) | undefined;
      if (fn) fn(hidden, animate); else v.group.visible = !hidden;
    }
    this.surfaced = !hidden;
  }

  reveal(animate: boolean): void {
    if (this.revealed) return;
    this.revealed = true;
    this.p.set(1, animate, 2.4);
    if (!animate) { this.veil(false, false); this.apply(0); }
  }

  private apply(t: number): void {
    const k = this.p.v;
    const done = k >= 1;
    for (const m of this.mats) m.visible = !done;
    this.dim.visible = !done; this.wisps.points.visible = !done;
    if (!done) {
      for (let l = 0; l < 3; l++) this.mats[l].opacity = this.base[l] * (1 - smooth(0.05 + (2 - l) * 0.06, 0.92, k));
      for (const f of this.puffs) {
        const q = smooth(f.delay, f.delay + 0.7, k), e = q * q * (3 - 2 * q);
        f.mesh.visible = e < 0.995;
        f.mesh.position.set(
          f.home.x + Math.sin(t * f.sp + f.ph) * 0.4 + this.dir.x * e * 2.6,
          f.home.y + Math.sin(t * f.sp * 0.7 + f.ph * 2) * 0.04 + e * (0.35 + f.layer * 0.2),
          f.home.z + Math.cos(t * f.sp * 0.8 + f.ph * 1.3) * 0.32 + this.dir.z * e * 2.6);
        f.mesh.rotation.z = f.ph + t * f.sp * 0.15 * (f.layer % 2 ? -1 : 1);
        f.mesh.scale.setScalar(f.scale * (1 + e * 0.5));
      }
      this.dim.material.opacity = 0.55 * (1 - smooth(0.1, 0.85, k));
      this.wisps.opacity = 0.3 * (1 - smooth(0, 0.6, k));
    }
    const wake = smooth(0.45, 1, k);
    this.flies.opacity = wake; this.flies.points.visible = wake > 0.01;
    this.pool.material.opacity = wake * (0.11 + Math.sin(t * 0.9 + this.dir.x) * 0.02); this.pool.visible = wake > 0.01;
    this.lamp.set(wake);
  }

  update(dt: number, time: number): void {
    this.p.update(dt);
    if (this.revealed && !this.surfaced && this.p.v > 0.22) this.veil(false, true);
    this.apply(time);
  }
}

const PLANE = new THREE.PlaneGeometry(1, 1);

/** creates a RegionView for every hidden region of the board */
export function buildRegions(ctx: BoardContext): void {
  const texs = [mistPuff(128, 3), mistPuff(128, 8), mistPuff(128, 15)];
  ctx.def.regions.forEach((reg, i) => { if (reg.hidden) ctx.regions.set(reg.id, new MistRegion(ctx, reg, texs, i)); });
}

let _shaft: THREE.Texture | null = null;
function shaftTexture(): THREE.Texture {
  if (_shaft) return _shaft;
  const c = document.createElement('canvas'); c.width = 64; c.height = 128;
  const x = c.getContext('2d')!, img = x.createImageData(64, 128);
  for (let j = 0; j < 128; j++) for (let i = 0; i < 64; i++) {
    const u = i / 63 - 0.5, v = 1 - j / 127;               // v: 0 = ground → 1 = canopy
    const streak = 0.72 + 0.28 * Math.sin(u * 37 + 1.3) * Math.sin(u * 13 + 0.4);
    const a = Math.pow(Math.max(0, 1 - Math.abs(u) * 2), 1.5) * smooth(0, 0.3, v) * smooth(1, 0.45, v) * streak;
    const k = (j * 64 + i) * 4;
    img.data[k] = img.data[k + 1] = img.data[k + 2] = 255; img.data[k + 3] = a * 255;
  }
  x.putImageData(img, 0, 0);
  _shaft = new THREE.CanvasTexture(c);
  return _shaft;
}

/** a few slanted shafts of late sunlight between the trunks, each landing in a soft dappled pool */
export function lightShafts(ctx: BoardContext, spots: [number, number, number][]): void {
  const mat = () => new THREE.MeshBasicMaterial({ map: shaftTexture(), color: '#ffdca6', transparent: true, opacity: 0.1, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false, side: THREE.DoubleSide });
  const items: { m: THREE.MeshBasicMaterial; pool: THREE.MeshBasicMaterial; ph: number }[] = [];
  spots.forEach(([x, z, w], i) => {
    const h = 3.6, y = ctx.heightAt(x, z);
    const g = new THREE.PlaneGeometry(w, h, 1, 1);
    g.translate(0, h / 2, 0);
    const P = g.attributes.position as THREE.BufferAttribute;
    for (let v = 0; v < P.count; v++) P.setX(v, P.getX(v) + P.getY(v) * 0.62);   // lean with the low sun in the east
    const m = mat();
    for (const ry of [0.25, -0.9]) { const mesh = new THREE.Mesh(g, m); mesh.position.set(x, y, z); mesh.rotation.y = ry; mesh.renderOrder = 4; ctx.group.add(mesh); }
    const pool = groundGlow('#ffd9a0', w * 1.25, 0.12);
    pool.position.set(x + 0.1, y + 0.04, z); pool.scale.set(1.5, 1, 1);
    ctx.group.add(pool);
    items.push({ m, pool: pool.material, ph: i * 1.9 });
  });
  ctx.onUpdate((_dt, t) => {
    for (const it of items) { const k = 0.8 + 0.2 * Math.sin(t * 0.45 + it.ph) + 0.06 * Math.sin(t * 1.7 + it.ph * 2); it.m.opacity = 0.085 * k; it.pool.opacity = 0.13 * k; }
  });
}
