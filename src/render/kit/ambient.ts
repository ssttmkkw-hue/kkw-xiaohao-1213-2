import * as THREE from 'three';
import { GLOBALS } from './materials';
import { softDisc } from './textures';
import { mulberry32, type Rng } from './noise';

/**
 * Stateless looping particles: every particle's whole life is a pure function of time, evaluated in the
 * vertex shader. Zero CPU per frame — used for chimney smoke, pollen motes, fireflies, fountain spray,
 * falling leaves, torch embers and dust.
 */
export interface LoopParticleOpts {
  count: number;
  /** fill one particle: origin, velocity (units/sec), life (sec), size (world units) */
  spawn: (i: number, r: Rng, out: { origin: THREE.Vector3; vel: THREE.Vector3; life: number; size: number }) => void;
  color: THREE.ColorRepresentation;
  color2?: THREE.ColorRepresentation;
  texture?: THREE.Texture;
  additive?: boolean;
  opacity?: number;
  gravity?: number;
  /** sideways wander amplitude (world units) */
  sway?: number;
  swayFreq?: number;
  /** size multiplier at end of life */
  grow?: number;
  fadeIn?: number;
  fadeOut?: number;
  /** firefly-style blinking 0..1 */
  blink?: number;
  seed?: number;
  depthTest?: boolean;
}

let defaultDisc: THREE.Texture | null = null;

export class LoopParticles {
  readonly points: THREE.Points;
  readonly material: THREE.ShaderMaterial;
  constructor(o: LoopParticleOpts) {
    const r = mulberry32(o.seed ?? 1234);
    const n = o.count;
    const origin = new Float32Array(n * 3), vel = new Float32Array(n * 3), par = new Float32Array(n * 4);
    const tmp = { origin: new THREE.Vector3(), vel: new THREE.Vector3(), life: 1, size: 0.1 };
    for (let i = 0; i < n; i++) {
      tmp.origin.set(0, 0, 0); tmp.vel.set(0, 0, 0); tmp.life = 1; tmp.size = 0.1;
      o.spawn(i, r, tmp);
      origin.set([tmp.origin.x, tmp.origin.y, tmp.origin.z], i * 3);
      vel.set([tmp.vel.x, tmp.vel.y, tmp.vel.z], i * 3);
      par.set([tmp.life, tmp.size, r(), r()], i * 4);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(origin, 3));
    g.setAttribute('aVel', new THREE.BufferAttribute(vel, 3));
    g.setAttribute('aPar', new THREE.BufferAttribute(par, 4));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4);
    defaultDisc ??= softDisc(64, 1.6);
    this.material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, depthTest: o.depthTest ?? true,
      blending: o.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: {
        uTime: GLOBALS.uTime, uMap: { value: o.texture ?? defaultDisc }, uColor: { value: new THREE.Color(o.color) }, uColor2: { value: new THREE.Color(o.color2 ?? o.color) },
        uOpacity: { value: o.opacity ?? 1 }, uGravity: { value: o.gravity ?? 0 }, uSway: { value: o.sway ?? 0 }, uSwayFreq: { value: o.swayFreq ?? 1 },
        uGrow: { value: o.grow ?? 1 }, uFadeIn: { value: o.fadeIn ?? 0.15 }, uFadeOut: { value: o.fadeOut ?? 0.6 }, uBlink: { value: o.blink ?? 0 }, uScale: { value: 600 },
      },
      vertexShader: /* glsl */`
        attribute vec3 aVel; attribute vec4 aPar;
        uniform float uTime, uGravity, uSway, uSwayFreq, uGrow, uFadeIn, uFadeOut, uBlink, uScale;
        varying float vAlpha; varying float vMix;
        void main(){
          float life = aPar.x; float age = fract(uTime / life + aPar.z); float t = age * life;
          vec3 p = position + aVel * t; p.y -= 0.5 * uGravity * t * t;
          float ph = aPar.w * 6.2831;
          p.x += sin(uTime * uSwayFreq + ph) * uSway * age; p.z += cos(uTime * uSwayFreq * 0.8 + ph * 1.7) * uSway * age;
          p.y += sin(uTime * uSwayFreq * 0.6 + ph * 2.3) * uSway * 0.4 * age;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = aPar.y * mix(1.0, uGrow, age) * uScale / max(0.1, -mv.z);
          float a = smoothstep(0.0, uFadeIn, age) * (1.0 - smoothstep(uFadeOut, 1.0, age));
          a *= mix(1.0, pow(max(0.0, sin(uTime * (1.5 + aPar.w * 2.0) + ph * 3.0)), 3.0), uBlink);
          vAlpha = a; vMix = age;
        }`,
      fragmentShader: /* glsl */`
        uniform sampler2D uMap; uniform vec3 uColor, uColor2; uniform float uOpacity;
        varying float vAlpha; varying float vMix;
        void main(){
          float a = texture2D(uMap, gl_PointCoord).a * vAlpha * uOpacity;
          if (a < 0.003) discard;
          gl_FragColor = vec4(mix(uColor, uColor2, vMix), a);
        }`,
    });
    this.points = new THREE.Points(g, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
  }
  /** call on resize: converts world size to pixels */
  setViewport(heightPx: number, fovDeg: number): void { this.material.uniforms.uScale.value = heightPx / (2 * Math.tan((fovDeg * Math.PI) / 360)); }
  set opacity(v: number) { this.material.uniforms.uOpacity.value = v; }
  dispose(): void { this.points.geometry.dispose(); this.material.dispose(); }
}

/** registry so the stage can keep point sizes correct on resize */
export const ALL_LOOP_PARTICLES = new Set<LoopParticles>();
export function loopParticles(o: LoopParticleOpts): LoopParticles { const p = new LoopParticles(o); ALL_LOOP_PARTICLES.add(p); return p; }
export function resizeLoopParticles(heightPx: number, fovDeg: number): void { for (const p of ALL_LOOP_PARTICLES) p.setViewport(heightPx, fovDeg); }

/** chimney / campfire smoke column */
export function smoke(at: THREE.Vector3, o: { count?: number; rise?: number; size?: number; color?: string; opacity?: number } = {}): LoopParticles {
  return loopParticles({
    count: o.count ?? 16, color: o.color ?? '#b9b2a8', color2: '#e8e2d8', opacity: o.opacity ?? 0.34, grow: 3.2, sway: 0.22, swayFreq: 0.5, fadeIn: 0.12, fadeOut: 0.35,
    spawn: (_i, r, p) => { p.origin.copy(at).add(new THREE.Vector3((r() - 0.5) * 0.05, 0, (r() - 0.5) * 0.05)); p.vel.set(0.1 + r() * 0.08, (o.rise ?? 0.42) * (0.8 + r() * 0.4), 0.03); p.life = 4.5 + r() * 2; p.size = (o.size ?? 0.26) * (0.8 + r() * 0.5); },
  });
}

/** drifting motes over the whole board (pollen / dust / fireflies / embers) */
export function motes(kind: 'pollen' | 'fireflies' | 'dust' | 'embers', color: string, w: number, d: number, count = 90): LoopParticles {
  const ff = kind === 'fireflies', em = kind === 'embers';
  return loopParticles({
    count, color, additive: true, opacity: ff ? 1 : em ? 0.9 : 0.55, sway: ff ? 0.9 : 0.5, swayFreq: ff ? 0.7 : 0.35, blink: ff ? 1 : 0, grow: 1, fadeIn: 0.2, fadeOut: 0.7, seed: 77,
    spawn: (_i, r, p) => {
      p.origin.set((r() - 0.5) * w, 0.2 + r() * (ff ? 1.4 : 3.2), (r() - 0.5) * d);
      p.vel.set((r() - 0.5) * 0.12, em ? 0.1 + r() * 0.1 : (r() - 0.3) * 0.05, (r() - 0.5) * 0.12);
      p.life = 7 + r() * 8; p.size = ff ? 0.07 + r() * 0.05 : 0.03 + r() * 0.035;
    },
  });
}
