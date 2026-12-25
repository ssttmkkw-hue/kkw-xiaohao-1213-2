import * as THREE from 'three';
import { softDisc } from '../render/kit/textures';
import type { Mini } from '../render/minis';

/**
 * Combat & magic effects. Everything is built from a few physically-flavoured primitives — sparks that obey
 * gravity, ground rings, glowing motes, engraved magic circles, beams, projectiles with trails — so abilities
 * read clearly without drowning the diorama in particles.
 */
type Tween = { t: number; dur: number; fn: (k: number) => void; done?: () => void };
export interface SparkOpts { count?: number; color?: THREE.ColorRepresentation; color2?: THREE.ColorRepresentation; speed?: number; life?: number; gravity?: number; size?: number; spread?: number; up?: number; radius?: number; drag?: number }
export type CircleKind = 'arcane' | 'holy' | 'nature' | 'stone' | 'fire' | 'frost';
export type ProjectileKind = 'arrow' | 'javelin' | 'bolt' | 'fire' | 'thorn' | 'radiant' | 'frost';

const CIRCLE_COL: Record<CircleKind, string> = { arcane: '#9fd8ff', holy: '#ffe9b0', nature: '#a8f0b0', stone: '#c9a8ff', fire: '#ffb070', frost: '#bfeaff' };
const PCAP = 1600;
const circleTex = new Map<number, THREE.Texture>();

function magicCircleTexture(seed: number): THREE.Texture {
  let t = circleTex.get(seed); if (t) return t;
  const S = 512, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d')!; g.translate(S / 2, S / 2); g.strokeStyle = '#fff'; g.fillStyle = '#fff'; g.lineCap = 'round';
  let s = seed * 9301 + 49297; const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  const ring = (r: number, w: number, a = 1) => { g.globalAlpha = a; g.lineWidth = w; g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.stroke(); };
  ring(236, 5); ring(222, 1.5, 0.8); ring(176, 3); ring(96, 2, 0.9); ring(84, 1, 0.7);
  const n = 5 + (seed % 4);
  g.globalAlpha = 0.9; g.lineWidth = 2.5; g.beginPath();
  for (let i = 0; i <= n; i++) { const a = (i * (seed % 2 ? 2 : 3) / n) * Math.PI * 2 - Math.PI / 2; const x = Math.cos(a) * 176, y = Math.sin(a) * 176; if (i === 0) g.moveTo(x, y); else g.lineTo(x, y); }
  g.stroke();
  for (let i = 0; i < 24; i++) { // rune band
    const a = (i / 24) * Math.PI * 2; g.save(); g.rotate(a); g.translate(0, -199); g.lineWidth = 2.2; g.globalAlpha = 0.95; g.beginPath();
    const k = 2 + Math.floor(rnd() * 3); let x = (rnd() - 0.5) * 10, y = -9; g.moveTo(x, y);
    for (let j = 0; j < k; j++) { x = (rnd() - 0.5) * 14; y += 18 / k; g.lineTo(x, y); if (rnd() < 0.4) g.lineTo(x + (rnd() - 0.5) * 12, y - 4); }
    g.stroke(); g.restore();
  }
  for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2 - Math.PI / 2; g.globalAlpha = 1; g.beginPath(); g.arc(Math.cos(a) * 176, Math.sin(a) * 176, 8, 0, Math.PI * 2); g.fill(); }
  for (let i = 0; i < 48; i++) { const a = (i / 48) * Math.PI * 2; g.globalAlpha = 0.7; g.lineWidth = 1.5; g.beginPath(); g.moveTo(Math.cos(a) * 226, Math.sin(a) * 226); g.lineTo(Math.cos(a) * (i % 4 ? 232 : 240), Math.sin(a) * (i % 4 ? 232 : 240)); g.stroke(); }
  t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  circleTex.set(seed, t); return t;
}

export class Vfx {
  readonly group = new THREE.Group();
  private tweens: Tween[] = [];
  private readonly glow: THREE.Texture;
  // particle pool
  private readonly pPos = new Float32Array(PCAP * 3); private readonly pVel = new Float32Array(PCAP * 3);
  private readonly pCol = new Float32Array(PCAP * 3); private readonly pData = new Float32Array(PCAP * 4); // life, maxLife, size, gravity
  private readonly pDrag = new Float32Array(PCAP);
  private pHead = 0;
  private readonly points: THREE.Points;
  private readonly pMat: THREE.ShaderMaterial;
  private emitters = new Set<(dt: number, time: number) => void>();
  speed = 1;

  constructor() {
    this.group.name = 'vfx';
    this.glow = softDisc(128, 2.0);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pPos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.pCol, 3));
    g.setAttribute('aData', new THREE.BufferAttribute(this.pData, 4));
    this.pMat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 600 } },
      vertexShader: `attribute vec4 aData; varying vec3 vC; varying float vA;
        uniform float uScale;
        void main() { vC = color; float k = clamp(aData.x / max(aData.y, 0.001), 0.0, 1.0); vA = smoothstep(0.0, 0.25, k) * (aData.x > 0.0 ? 1.0 : 0.0);
          vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = aData.z * (0.45 + 0.55 * k) * uScale / max(0.1, -mv.z); }`,
      fragmentShader: `varying vec3 vC; varying float vA;
        void main() { vec2 p = gl_PointCoord - 0.5; float d = length(p); float a = smoothstep(0.5, 0.05, d); a *= a; if (a * vA < 0.01) discard; gl_FragColor = vec4(vC * (1.0 + a), a * vA); }`,
      vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false,
    });
    this.points = new THREE.Points(g, this.pMat); this.points.frustumCulled = false; this.points.renderOrder = 6;
    this.group.add(this.points);
  }
  /** call on resize so sparks keep their apparent size */
  setViewport(heightPx: number, fovDeg: number): void { this.pMat.uniforms.uScale.value = heightPx / (2 * Math.tan((fovDeg * Math.PI) / 360)); }

  tween(dur: number, fn: (k: number) => void): Promise<void> { return new Promise((done) => this.tweens.push({ t: 0, dur: Number.isFinite(dur) ? Math.max(0.001, dur) : 0.001, fn, done })); }
  wait(sec: number): Promise<void> { return this.tween(sec, () => {}); }

  sparks(pos: THREE.Vector3, o: SparkOpts = {}): void {
    const n = o.count ?? 14, c1 = new THREE.Color(o.color ?? '#ffd9a0'), c2 = new THREE.Color(o.color2 ?? o.color ?? '#ffd9a0'), c = new THREE.Color();
    const sp = o.speed ?? 2, life = o.life ?? 0.6, spread = o.spread ?? 1, up = o.up ?? 1, rad = o.radius ?? 0.05;
    for (let i = 0; i < n; i++) {
      const j = this.pHead; this.pHead = (this.pHead + 1) % PCAP;
      const a = Math.random() * Math.PI * 2, e = (Math.random() - 0.2) * spread, v = sp * (0.45 + Math.random() * 0.75);
      const rr = Math.sqrt(Math.random()) * rad;
      this.pPos[j * 3] = pos.x + Math.cos(a) * rr; this.pPos[j * 3 + 1] = pos.y + Math.random() * rad * 0.5; this.pPos[j * 3 + 2] = pos.z + Math.sin(a) * rr;
      this.pVel[j * 3] = Math.cos(a) * Math.cos(e) * v * spread; this.pVel[j * 3 + 1] = (Math.sin(e) * 0.6 + up * 0.6) * v; this.pVel[j * 3 + 2] = Math.sin(a) * Math.cos(e) * v * spread;
      c.copy(c1).lerp(c2, Math.random());
      this.pCol[j * 3] = c.r; this.pCol[j * 3 + 1] = c.g; this.pCol[j * 3 + 2] = c.b;
      const l = life * (0.6 + Math.random() * 0.7);
      this.pData[j * 4] = l; this.pData[j * 4 + 1] = l; this.pData[j * 4 + 2] = (o.size ?? 0.09) * (0.6 + Math.random() * 0.8); this.pData[j * 4 + 3] = o.gravity ?? 3;
      this.pDrag[j] = o.drag ?? 1.2;
    }
  }
  flash(pos: THREE.Vector3, color: THREE.ColorRepresentation, size = 1, dur = 0.3): void {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false }));
    s.position.copy(pos); s.renderOrder = 7; this.group.add(s);
    void this.tween(dur, (k) => { const e = 1 - (1 - k) * (1 - k); s.scale.setScalar(size * (0.4 + e * 0.9)); s.material.opacity = (1 - k) * (1 - k) * 1.6; }).then(() => { s.removeFromParent(); s.material.dispose(); });
  }
  ring(pos: THREE.Vector3, color: THREE.ColorRepresentation, r0 = 0.2, r1 = 1.4, dur = 0.5, thick = 0.14): void {
    const m = new THREE.Mesh(new THREE.RingGeometry(1 - thick, 1, 56).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false, side: THREE.DoubleSide }));
    m.position.copy(pos); m.position.y += 0.03; m.renderOrder = 5; this.group.add(m);
    void this.tween(dur, (k) => { const e = 1 - Math.pow(1 - k, 3); m.scale.setScalar(r0 + (r1 - r0) * e); m.material.opacity = (1 - k) * 1.4; }).then(() => { m.removeFromParent(); m.geometry.dispose(); m.material.dispose(); });
  }
  /** an engraved circle of light on the ground that draws itself, turns, and fades */
  circle(pos: THREE.Vector3, kind: CircleKind, radius = 1, dur = 1.2, hold = 0): { dispose(): void; mesh: THREE.Mesh } {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: magicCircleTexture(Object.keys(CIRCLE_COL).indexOf(kind) + 1), color: CIRCLE_COL[kind], transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false, side: THREE.DoubleSide }));
    m.position.copy(pos); m.position.y += 0.035; m.renderOrder = 4; this.group.add(m);
    let alive = true, life = 0;
    const tick = (dt: number) => { life += dt; m.rotation.y += dt * 0.7; const fin = Math.min(1, life / 0.25); m.scale.setScalar(radius * (0.7 + 0.3 * (1 - Math.pow(1 - fin, 3)))); if (alive) m.material.opacity = fin * (hold ? 0.75 + 0.2 * Math.sin(life * 4) : 1.25); };
    this.emitters.add(tick);
    const dispose = () => { if (!alive) return; alive = false; const o0 = m.material.opacity; void this.tween(0.4, (k) => { m.material.opacity = o0 * (1 - k); }).then(() => { this.emitters.delete(tick); m.removeFromParent(); m.geometry.dispose(); m.material.dispose(); }); };
    if (!hold) void this.wait(dur).then(dispose);
    return { dispose, mesh: m };
  }
  pillar(pos: THREE.Vector3, color: THREE.ColorRepresentation, height = 2.2, radius = 0.4, dur = 0.9): void {
    const geo = new THREE.CylinderGeometry(radius, radius * 0.8, height, 20, 1, true); geo.translate(0, height / 2, 0);
    const m = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(color) }, uA: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'uniform vec3 uColor; uniform float uA; varying vec2 vUv; void main(){ float a = pow(1.0 - vUv.y, 1.6) * uA; gl_FragColor = vec4(uColor * 1.6, a); }',
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, fog: false,
    }));
    m.position.copy(pos); m.renderOrder = 5; this.group.add(m);
    void this.tween(dur, (k) => { m.material.uniforms.uA.value = Math.sin(Math.min(1, k * 1.15) * Math.PI) * 0.85; m.scale.set(1 + k * 0.25, 0.6 + k * 0.5, 1 + k * 0.25); }).then(() => { m.removeFromParent(); geo.dispose(); m.material.dispose(); });
  }
  beam(a: THREE.Vector3, b: THREE.Vector3, color: THREE.ColorRepresentation, width = 0.16, dur = 0.45): void {
    const len = a.distanceTo(b), geo = new THREE.CylinderGeometry(1, 1, 1, 10, 1, true); geo.rotateX(Math.PI / 2);
    const mk = (w: number, c: THREE.ColorRepresentation, o: number) => { const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false })); m.position.copy(a).lerp(b, 0.5); m.lookAt(b); m.scale.set(w, w, len); m.renderOrder = 6; this.group.add(m); return m; };
    const core = mk(width * 0.35, '#ffffff', 1), halo = mk(width, color, 0.7);
    void this.tween(dur, (k) => { const f = k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85; core.scale.x = core.scale.y = width * 0.35 * (0.3 + f); halo.scale.x = halo.scale.y = width * (0.5 + f * 0.8); core.material.opacity = f; halo.material.opacity = f * 0.7; })
      .then(() => { core.removeFromParent(); halo.removeFromParent(); geo.dispose(); core.material.dispose(); halo.material.dispose(); });
    this.flash(b, color, 1.6, 0.4); this.sparks(b, { color, count: 18, speed: 3, life: 0.5 });
  }
  /** fly something from a to b; resolves on impact */
  projectile(kind: ProjectileKind, from: THREE.Vector3, to: THREE.Vector3, o: { speed?: number; arc?: number } = {}): Promise<void> {
    if (!Number.isFinite(from.x + from.y + from.z)) from = to.clone().setY(to.y + 1);
    const dist = from.distanceTo(to), speed = o.speed ?? (kind === 'arrow' ? 17 : kind === 'javelin' ? 12 : 11), dur = Math.max(0.12, dist / speed) / this.speed;
    const arc = o.arc ?? (kind === 'arrow' ? 0.035 * dist : kind === 'javelin' ? 0.09 * dist : 0.02 * dist);
    const obj = new THREE.Group(); obj.renderOrder = 6;
    const cols: Record<ProjectileKind, [string, string]> = { arrow: ['#e8d9b0', '#fff2cc'], javelin: ['#b89468', '#e8d9b0'], bolt: ['#8fd0ff', '#e0f4ff'], fire: ['#ff8a3c', '#ffe08a'], thorn: ['#8fd890', '#e6ffd0'], radiant: ['#ffe6a0', '#ffffff'], frost: ['#a8e4ff', '#ffffff'] };
    const [c1, c2] = cols[kind];
    if (kind === 'arrow' || kind === 'javelin') {
      const L = kind === 'arrow' ? 0.55 : 0.85, r = kind === 'arrow' ? 0.012 : 0.022;
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(r, r, L, 6).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: kind === 'arrow' ? '#c9a876' : '#7a5a3a', roughness: 0.7 }));
      const head = new THREE.Mesh(new THREE.ConeGeometry(r * 3, 0.1, 6).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#c8ced8', metalness: 0.7, roughness: 0.4 })); head.position.z = L / 2 + 0.04;
      obj.add(shaft, head);
      if (kind === 'arrow') for (let i = 0; i < 3; i++) { const f = new THREE.Mesh(new THREE.PlaneGeometry(0.05, 0.12), new THREE.MeshStandardMaterial({ color: '#b5483a', side: THREE.DoubleSide, roughness: 0.8 })); f.rotation.set(Math.PI / 2, 0, (i / 3) * Math.PI * 2); f.position.z = -L / 2 + 0.06; obj.add(f); }
      obj.traverse((m) => { (m as THREE.Mesh).castShadow = true; });
    } else {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color: c1, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false }));
      s.scale.setScalar(kind === 'fire' ? 0.9 : 0.6); const core = new THREE.Mesh(new THREE.SphereGeometry(kind === 'thorn' ? 0.05 : 0.08, 10, 8), new THREE.MeshBasicMaterial({ color: c2, toneMapped: false }));
      obj.add(s, core);
    }
    this.group.add(obj);
    const p = new THREE.Vector3(), prev = from.clone();
    return this.tween(dur, (k) => {
      p.lerpVectors(from, to, k); p.y += Math.sin(k * Math.PI) * arc;
      obj.position.copy(p); if (p.distanceToSquared(prev) > 1e-6) obj.lookAt(p.clone().add(p.clone().sub(prev)));
      prev.copy(p);
      if (kind !== 'arrow' && kind !== 'javelin') this.sparks(p, { count: kind === 'fire' ? 3 : 2, color: c1, color2: c2, speed: 0.5, life: 0.35, gravity: kind === 'fire' ? -1 : 0.5, size: kind === 'fire' ? 0.16 : 0.1, up: 0.2 });
    }).then(() => { obj.removeFromParent(); obj.traverse((m) => { const mm = m as THREE.Mesh; mm.geometry?.dispose(); (mm.material as THREE.Material | undefined)?.dispose?.(); }); });
  }
  /** a fresnel shield bubble parented to an object */
  bubble(parent: THREE.Object3D, color: THREE.ColorRepresentation, radius = 0.55, y = 0.5): { dispose(): void } {
    const m = new THREE.Mesh(new THREE.SphereGeometry(radius, 28, 18), new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(color) }, uA: { value: 0 }, uTime: { value: 0 } },
      vertexShader: 'varying vec3 vN; varying vec3 vV; varying vec3 vP; void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); vP = position; gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'uniform vec3 uColor; uniform float uA; uniform float uTime; varying vec3 vN; varying vec3 vV; varying vec3 vP; void main(){ float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.4); float band = 0.5 + 0.5 * sin(vP.y * 22.0 - uTime * 3.0); gl_FragColor = vec4(uColor * (1.2 + band * 0.5), (f * 0.9 + 0.05 + band * 0.04) * uA); }',
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false,
    }));
    m.position.y = y; m.renderOrder = 5; parent.add(m);
    let alive = true, a = 0;
    const tick = (dt: number, time: number) => { a += ((alive ? 1 : 0) - a) * (1 - Math.exp(-dt * 6)); m.material.uniforms.uA.value = a; m.material.uniforms.uTime.value = time; m.scale.setScalar(0.9 + 0.1 * a); if (!alive && a < 0.02) { this.emitters.delete(tick); m.removeFromParent(); m.geometry.dispose(); m.material.dispose(); } };
    this.emitters.add(tick);
    return { dispose: () => { alive = false; } };
  }
  /** register a per-frame emitter; returns its disposer */
  emitter(fn: (dt: number, time: number) => void): () => void { this.emitters.add(fn); return () => this.emitters.delete(fn); }
  sprite(color: THREE.ColorRepresentation, size: number): THREE.Sprite {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false }));
    s.scale.setScalar(size); s.renderOrder = 6; return s;
  }

  update(dtRaw: number, time: number): void {
    const dt = dtRaw * this.speed;
    for (let i = this.tweens.length - 1; i >= 0; i--) {
      const tw = this.tweens[i]; tw.t += dt; const k = Math.min(1, tw.t / tw.dur);
      try { tw.fn(k); } catch (e) { console.error('vfx tween', e); tw.t = tw.dur; }
      if (tw.t >= tw.dur) { this.tweens.splice(this.tweens.indexOf(tw), 1); tw.done?.(); }
    }
    for (const e of this.emitters) e(dt, time);
    const P = this.pPos, V = this.pVel, D = this.pData;
    for (let j = 0; j < PCAP; j++) {
      if (D[j * 4] <= 0) continue;
      D[j * 4] -= dt;
      if (D[j * 4] <= 0) { D[j * 4] = 0; P[j * 3 + 1] = -999; continue; }
      const dr = Math.exp(-dt * this.pDrag[j]);
      V[j * 3] *= dr; V[j * 3 + 2] *= dr; V[j * 3 + 1] = V[j * 3 + 1] * dr - D[j * 4 + 3] * dt;
      P[j * 3] += V[j * 3] * dt; P[j * 3 + 1] += V[j * 3 + 1] * dt; P[j * 3 + 2] += V[j * 3 + 2] * dt;
    }
    const g = this.points.geometry;
    (g.attributes.position as THREE.BufferAttribute).needsUpdate = true; (g.attributes.color as THREE.BufferAttribute).needsUpdate = true; (g.attributes.aData as THREE.BufferAttribute).needsUpdate = true;
  }
}

// ───────────────────────── persistent status dressing ─────────────────────────
export type StatusHandle = { dispose(): void };
export function attachStatus(vfx: Vfx, mini: Mini, status: string): StatusHandle {
  const g = mini.group, h = mini.height;
  const ringMesh = (color: string, r: number, y: number, thick = 0.1, opacity = 0.8) => {
    const m = new THREE.Mesh(new THREE.RingGeometry(1 - thick, 1, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false, side: THREE.DoubleSide }));
    m.scale.setScalar(r); m.position.y = y; m.renderOrder = 4; g.add(m); return m;
  };
  const objs: THREE.Object3D[] = []; let stop: () => void = () => {}; let bubble: { dispose(): void } | null = null;
  const p = new THREE.Vector3();
  switch (status) {
    case 'burning': { let acc = 0; stop = vfx.emitter((dt) => { acc += dt; if (acc > 0.07) { acc = 0; mini.anchor('chest', p); p.y -= 0.1; vfx.sparks(p, { count: 2, color: '#ff7a2a', color2: '#ffd46a', speed: 0.6, life: 0.55, gravity: -2.2, size: 0.16, radius: 0.16, up: 0.6 }); } }); break; }
    case 'chilled': case 'slowed': { const r = ringMesh(status === 'chilled' ? '#9fdcff' : '#b9a6ff', 0.5, 0.03, 0.22, 0.55); objs.push(r); let acc = 0; stop = vfx.emitter((dt, t) => { r.rotation.y = -t * 0.5; acc += dt; if (status === 'chilled' && acc > 0.25) { acc = 0; vfx.sparks(p.copy(g.position).setY(g.position.y + 0.1), { count: 1, color: '#d8f4ff', speed: 0.3, life: 0.9, gravity: -0.3, size: 0.08, radius: 0.35, up: 0.5 }); } }); break; }
    case 'shielded': bubble = vfx.bubble(g, '#8fd4ff', Math.max(0.5, h * 0.62), h * 0.5); break;
    case 'blessed': { const r = ringMesh('#ffe7a8', 0.2, h + 0.08, 0.2, 0.95); objs.push(r); stop = vfx.emitter((_dt, t) => { r.position.y = h + 0.08 + Math.sin(t * 2) * 0.02; r.rotation.y = t; }); break; }
    case 'marked': { const s = vfx.sprite('#ff5a3c', 0.34); s.position.y = h + 0.22; g.add(s); objs.push(s); const r = ringMesh('#ff7a4c', 0.18, h + 0.22, 0.25, 0.95); r.rotation.x = Math.PI / 2; objs.push(r); stop = vfx.emitter((_dt, t) => { r.rotation.z = t * 2; s.scale.setScalar(0.3 + 0.06 * Math.sin(t * 6)); }); break; }
    case 'guarding': { const r = ringMesh('#6fa8ff', 0.56, 0.035, 0.12, 0.85); objs.push(r); stop = vfx.emitter((_dt, t) => { r.rotation.y = t * 0.8; r.scale.setScalar(0.56 + 0.02 * Math.sin(t * 3)); }); break; }
    case 'stunned': { const stars = [0, 1, 2].map(() => { const s = vfx.sprite('#fff3a8', 0.16); g.add(s); objs.push(s); return s; }); stop = vfx.emitter((_dt, t) => stars.forEach((s, i) => { const a = t * 4 + (i * Math.PI * 2) / 3; s.position.set(Math.cos(a) * 0.2, h + 0.12 + Math.sin(a * 2) * 0.02, Math.sin(a) * 0.2); })); break; }
    case 'evasive': { const r = ringMesh('#9ff0d0', 0.48, 0.03, 0.08, 0.6); objs.push(r); stop = vfx.emitter((_dt, t) => { r.scale.setScalar(0.42 + 0.1 * ((t * 1.5) % 1)); (r.material as THREE.MeshBasicMaterial).opacity = 0.7 * (1 - ((t * 1.5) % 1)); }); break; }
    case 'exposed': { const s = vfx.sprite('#d8a8ff', 0.7); s.position.y = h * 0.55; g.add(s); objs.push(s); stop = vfx.emitter((_dt, t) => { s.scale.setScalar(0.6 + 0.25 * Math.sin(t * 7)); }); break; }
  }
  return { dispose() { stop(); bubble?.dispose(); for (const o of objs) { o.removeFromParent(); const m = o as THREE.Mesh; m.geometry?.dispose?.(); (m.material as THREE.Material)?.dispose?.(); } } };
}
