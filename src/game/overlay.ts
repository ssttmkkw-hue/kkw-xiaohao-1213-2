import * as THREE from 'three';
import type { BoardView } from '../render/boards/context';

/**
 * Tactical tile overlays: soft, glowing markings that sit just above the diorama's surface — movement range,
 * path, ability range, area of effect, hover, hazards. Deliberately quiet: the board must stay beautiful.
 */
export type TileStyle = 'fill' | 'ring' | 'bracket' | 'dot' | 'hazard' | 'grid';
const STYLE_ID: Record<TileStyle, number> = { fill: 0, ring: 1, bracket: 2, dot: 3, hazard: 4, grid: 5 };
export interface LayerSpec { tiles: { x: number; y: number }[]; color: string; alpha?: number; style?: TileStyle; pulse?: number; lift?: number }

const MAX = 700;
const VERT = `
attribute vec4 iColor; attribute vec3 iStyle;
varying vec2 vUv; varying vec4 vColor; varying vec3 vStyle;
void main() { vUv = uv; vColor = iColor; vStyle = iStyle; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`;
const FRAG = `
uniform float uTime; uniform float uBoost;
varying vec2 vUv; varying vec4 vColor; varying vec3 vStyle;
float box(vec2 p, vec2 b, float r) { vec2 d = abs(p) - b + r; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r; }
void main() {
  vec2 p = vUv - 0.5;
  float d = box(p, vec2(0.455), 0.1);
  float inside = smoothstep(0.012, -0.012, d);
  float edge = smoothstep(0.05, 0.0, abs(d + 0.03));
  float a = 0.0;
  int st = int(vStyle.x + 0.5);
  float pulse = 0.82 + 0.18 * sin(uTime * (2.0 + vStyle.y * 3.0) + vStyle.z);
  if (st == 0) a = inside * (0.3 + 0.25 * smoothstep(0.2, 0.5, length(p) * 1.2)) + edge * 0.55;
  else if (st == 1) a = edge * 1.0 + inside * 0.1;
  else if (st == 2) { vec2 q = abs(p); float corner = step(0.27, q.x) * step(0.27, q.y); a = edge * corner * 1.2 + inside * 0.07; }
  else if (st == 3) { float c = smoothstep(0.15, 0.1, length(p)); float halo = smoothstep(0.26, 0.1, length(p)) * 0.3; a = c * 0.95 + halo; }
  else if (st == 4) { float s = step(0.5, fract((p.x + p.y) * 4.0 - uTime * 0.5)); a = inside * (0.2 + 0.35 * s) + edge * 0.8; pulse = 0.7 + 0.3 * sin(uTime * 6.0); }
  else { a = smoothstep(0.02, 0.0, abs(d + 0.012)) * 0.6; pulse = 1.0; }
  a *= vColor.a * pulse * uBoost;
  if (a < 0.004) discard;
  gl_FragColor = vec4(vColor.rgb * (1.0 + 0.6 * edge), a);
}`;

export class TileOverlay {
  readonly mesh: THREE.InstancedMesh;
  private layers = new Map<string, LayerSpec>();
  private order: string[] = [];
  private dirty = false;
  private readonly iColor: THREE.InstancedBufferAttribute; private readonly iStyle: THREE.InstancedBufferAttribute;
  private readonly mat: THREE.ShaderMaterial;
  private board: BoardView | null = null;

  constructor() {
    const g = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.iColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
    this.iStyle = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
    g.setAttribute('iColor', this.iColor); g.setAttribute('iStyle', this.iStyle);
    this.mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { uTime: { value: 0 }, uBoost: { value: 1 } }, transparent: true, depthWrite: false, blending: THREE.NormalBlending, toneMapped: false, fog: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.mesh = new THREE.InstancedMesh(g, this.mat, MAX);
    this.mesh.count = 0; this.mesh.frustumCulled = false; this.mesh.renderOrder = 2; this.mesh.name = 'tileOverlay';
  }
  setBoard(board: BoardView | null): void { this.board = board; this.layers.clear(); this.order = []; this.dirty = true; }
  set highContrast(on: boolean) { this.mat.uniforms.uBoost.value = on ? 1.7 : 1; }

  set(name: string, spec: LayerSpec | null): void {
    if (!spec || !spec.tiles.length) { if (this.layers.delete(name)) { this.order = this.order.filter((n) => n !== name); this.dirty = true; } return; }
    if (!this.layers.has(name)) this.order.push(name);
    this.layers.set(name, spec); this.dirty = true;
  }
  clear(prefix = ''): void { for (const n of [...this.layers.keys()]) if (n.startsWith(prefix)) this.set(n, null); }

  update(_dt: number, time: number): void {
    this.mat.uniforms.uTime.value = time;
    if (!this.dirty) return;
    this.dirty = false;
    const b = this.board; let n = 0;
    if (b) {
      const m = new THREE.Matrix4(), p = new THREE.Vector3(), c = new THREE.Color();
      let li = 0;
      for (const name of this.order) {
        const L = this.layers.get(name)!; c.set(L.color); li++;
        for (const t of L.tiles) {
          if (n >= MAX) break;
          b.ctx.tileWorld(t.x, t.y, p);
          m.makeTranslation(p.x, p.y + 0.022 + li * 0.004 + (L.lift ?? 0), p.z);
          this.mesh.setMatrixAt(n, m);
          this.iColor.setXYZW(n, c.r, c.g, c.b, L.alpha ?? 0.6);
          this.iStyle.setXYZ(n, STYLE_ID[L.style ?? 'fill'], L.pulse ?? 0, (t.x * 0.9 + t.y * 0.7));
          n++;
        }
      }
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true; this.iColor.needsUpdate = true; this.iStyle.needsUpdate = true;
  }
}
