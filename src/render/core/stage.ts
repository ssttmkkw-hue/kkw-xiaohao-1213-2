import * as THREE from 'three';
import { PostPipeline } from './post';
import { ATMOSPHERES, lerpAtmosphere, type Atmosphere } from './atmosphere';
import { GLOBALS, tickMaterials } from '../kit/materials';

export type QualityPreset = 'performance' | 'balanced' | 'high' | 'ultra';
export interface QualityDef { pixelRatio: number; shadow: number; msaa: number; ao: boolean; aoSamples: number; bloom: boolean; dof: boolean; density: number; /** redraw the shadow map every n-th frame */ shadowEvery?: number }
export const QUALITY: Record<QualityPreset, QualityDef> = {
  performance: { pixelRatio: 0.8, shadow: 1024, msaa: 0, ao: false, aoSamples: 6, bloom: true, dof: false, density: 0.45, shadowEvery: 2 },
  balanced: { pixelRatio: 1.0, shadow: 2048, msaa: 2, ao: true, aoSamples: 6, bloom: true, dof: false, density: 0.7 },
  high: { pixelRatio: 1.5, shadow: 2048, msaa: 4, ao: true, aoSamples: 10, bloom: true, dof: true, density: 1 },
  ultra: { pixelRatio: 2.0, shadow: 4096, msaa: 4, ao: true, aoSamples: 16, bloom: true, dof: true, density: 1.25 },
};

/** Builds the small "cosy study" environment used for image-based lighting (no HDRI download). */
function buildEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const scene = new THREE.Scene();
  const geo = new THREE.SphereGeometry(20, 32, 16);
  const col = new Float32Array(geo.attributes.position.count * 3);
  const p = geo.attributes.position;
  const top = new THREE.Color('#1c2230'), mid = new THREE.Color('#3a2e26'), bot = new THREE.Color('#2a1c12'), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const t = p.getY(i) / 20;
    if (t > 0) c.copy(mid).lerp(top, Math.min(1, t * 1.4)); else c.copy(mid).lerp(bot, Math.min(1, -t * 1.6));
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  scene.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const panel = (color: string, intensity: number, pos: [number, number, number], size: [number, number]) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(size[0], size[1]), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), side: THREE.DoubleSide }));
    m.position.set(...pos); m.lookAt(0, 0, 0); scene.add(m);
  };
  panel('#ffd9a6', 9, [-7, 13, 5], [9, 9]);     // hanging lamp over the table
  panel('#9db8ff', 3.2, [15, 6, -6], [7, 10]);  // moonlit window
  panel('#ff9a50', 2.4, [-14, 1, -9], [6, 5]);  // hearth
  panel('#fff2dc', 1.4, [2, 3, 16], [16, 6]);   // soft front fill
  const pmrem = new THREE.PMREMGenerator(renderer);
  const tex = pmrem.fromScene(scene, 0.035).texture;
  pmrem.dispose();
  geo.dispose();
  return tex;
}

export class Stage {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(30, 1, 0.3, 220);
  post: PostPipeline;
  key = new THREE.DirectionalLight('#ffffff', 3);
  hemi = new THREE.HemisphereLight('#ffffff', '#444444', 0.7);
  fog = new THREE.FogExp2('#000000', 0.004);
  quality: QualityDef = QUALITY.high;
  qualityName: QualityPreset = 'high';
  time = 0;
  /** current blended atmosphere */
  atmo: Atmosphere = ATMOSPHERES.village_day;
  private atmoFrom: Atmosphere = ATMOSPHERES.village_day;
  private atmoTo: Atmosphere = ATMOSPHERES.village_day;
  private atmoT = 1; private atmoDur = 1;
  /** practical lights registered by boards: intensity is scaled by the atmosphere */
  practicals: { light: THREE.PointLight; base: number; flicker: number; phase: number }[] = [];
  private skyColorTop = new THREE.Color(); private skyColorBot = new THREE.Color();
  roomBackground = new THREE.Color('#0b0807');
  immersive = 0;
  private w = 0; private h = 0;

  constructor(public canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.autoClear = false;
    this.scene.fog = this.fog;
    this.scene.background = this.roomBackground.clone();
    this.scene.environment = buildEnvironment(this.renderer);
    this.key.castShadow = true;
    const sc = this.key.shadow.camera;
    sc.left = -15; sc.right = 15; sc.top = 13; sc.bottom = -13; sc.near = 1; sc.far = 80;
    this.key.shadow.bias = -0.0004; this.key.shadow.normalBias = 0.03; this.key.shadow.radius = 2.5;
    this.scene.add(this.key, this.key.target, this.hemi);
    this.post = new PostPipeline(this.renderer);
    this.setQuality('high');
    this.applyAtmosphere(this.atmo);
  }

  setQuality(name: QualityPreset): void {
    this.qualityName = name; this.quality = QUALITY[name];
    const q = this.quality;
    this.key.shadow.mapSize.set(q.shadow, q.shadow);
    this.key.shadow.map?.dispose(); (this.key.shadow as unknown as { map: unknown }).map = null;
    this.post.applySettings({ ao: q.ao, aoSamples: q.aoSamples, bloom: q.bloom, dof: q.dof, msaa: q.msaa });
    this.w = 0; this.resize(); this.shadowTick = 0;
  }

  resize(): void {
    const cw = this.canvas.clientWidth || window.innerWidth, ch = this.canvas.clientHeight || window.innerHeight;
    const pr = Math.min(window.devicePixelRatio || 1, 2) * this.quality.pixelRatio;
    const w = Math.max(2, Math.floor(cw * Math.min(pr, 2))), h = Math.max(2, Math.floor(ch * Math.min(pr, 2)));
    if (w === this.w && h === this.h) return;
    this.w = w; this.h = h;
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(w, h, false);
    this.post.setSize(w, h);
    this.camera.aspect = cw / ch;
    this.camera.updateProjectionMatrix();
  }

  setAtmosphere(name: string, seconds = 2.5): void {
    const to = ATMOSPHERES[name];
    if (!to) return;
    this.atmoFrom = this.atmo; this.atmoTo = to; this.atmoT = seconds <= 0 ? 1 : 0; this.atmoDur = Math.max(0.01, seconds);
    if (seconds <= 0) this.applyAtmosphere(to);
  }

  addPractical(light: THREE.PointLight, flicker = 0.12): void {
    this.practicals.push({ light, base: light.intensity, flicker, phase: Math.random() * 100 });
  }
  clearPracticals(): void { this.practicals.length = 0; }

  private applyAtmosphere(a: Atmosphere): void {
    this.atmo = a;
    this.key.color.set(a.keyColor); this.key.intensity = a.keyIntensity;
    const d = new THREE.Vector3(...a.keyDir).normalize().multiplyScalar(40);
    this.key.position.copy(d); this.key.target.position.set(0, 0, 0);
    this.hemi.color.set(a.hemiSky); this.hemi.groundColor.set(a.hemiGround); this.hemi.intensity = a.hemiIntensity;
    this.fog.color.set(a.fogColor); this.fog.density = a.fogDensity;
    this.scene.environmentIntensity = a.envIntensity;
    this.post.exposure = a.exposure; this.post.tint.set(a.tint); this.post.saturation = a.saturation; this.post.contrast = a.contrast; this.post.vignette = a.vignette;
    this.post.bloomStrength = a.bloom; this.post.bloomThreshold = a.bloomThreshold;
    GLOBALS.uGlowBoost.value = a.glow; GLOBALS.uWind.value = a.wind;
    this.skyColorTop.set(a.sky[0]); this.skyColorBot.set(a.sky[1]);
  }

  update(dt: number): void {
    this.time += dt;
    tickMaterials(this.time);
    if (this.atmoT < 1) {
      this.atmoT = Math.min(1, this.atmoT + dt / this.atmoDur);
      const t = this.atmoT * this.atmoT * (3 - 2 * this.atmoT);
      this.applyAtmosphere(this.atmoT >= 1 ? this.atmoTo : lerpAtmosphere(this.atmoFrom, this.atmoTo, t));
    }
    for (const p of this.practicals) {
      const f = 1 + (Math.sin(this.time * 9.3 + p.phase) * 0.5 + Math.sin(this.time * 23.1 + p.phase * 1.7) * 0.3 + Math.sin(this.time * 4.1 + p.phase * 0.3) * 0.2) * p.flicker;
      p.light.intensity = p.base * this.atmo.practicals * f;
    }
    // room background ↔ immersive sky
    const bg = this.scene.background as THREE.Color;
    bg.copy(this.roomBackground).lerp(this.skyColorBot, this.immersive * 0.85);
  }

  private shadowTick = 0;
  render(): void {
    const n = this.quality.shadowEvery ?? 1, sm = this.renderer.shadowMap;
    if (n > 1) { sm.autoUpdate = false; if (this.shadowTick++ % n === 0) sm.needsUpdate = true; } else sm.autoUpdate = true;
    this.post.render(this.scene, this.camera);
  }
}
