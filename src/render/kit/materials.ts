import * as THREE from 'three';
import { paintGrain } from './textures';

/**
 * Shared material library. The signature look of the Lantern Realms — a hand-painted collectible miniature —
 * comes from `painted()`: vertex colours (with zenithal shading baked by Sculpt), per-vertex roughness / metalness /
 * glow, plus a triplanar "brush grain" that breaks up flat colour exactly like thinned paint over primer.
 */
export const GLOBALS = {
  uTime: { value: 0 },
  uWind: { value: 1 },
  uGrain: { value: null as THREE.Texture | null },
  uGlowBoost: { value: 1 },
};

export function tickMaterials(time: number): void { GLOBALS.uTime.value = time; }

export interface PaintedOpts {
  /** foliage sway driven by height above `windBase` */
  wind?: number;
  doubleSide?: boolean;
  grain?: number;
  grainScale?: number;
  /** cloth ripple (capes, banners): amplitude */
  cloth?: number;
  transparent?: boolean;
  envIntensity?: number;
  /** double-sided foliage: light back faces with the authored normal instead of flipping it (soft flock look) */
  noFlip?: boolean;
}

const paintedCache = new Map<string, THREE.MeshStandardMaterial>();

export function painted(o: PaintedOpts = {}): THREE.MeshStandardMaterial {
  const key = JSON.stringify(o);
  const hit = paintedCache.get(key);
  if (hit) return hit;
  const m = makePainted(o, key);
  paintedCache.set(key, m);
  return m;
}
/** A private instance (own emissive / opacity) that still shares the compiled program — used per miniature. */
export function paintedUnique(o: PaintedOpts = {}): THREE.MeshStandardMaterial { return makePainted(o, JSON.stringify(o)); }

function makePainted(o: PaintedOpts, key: string): THREE.MeshStandardMaterial {
  if (!GLOBALS.uGrain.value) GLOBALS.uGrain.value = paintGrain(256);
  const m = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.8, metalness: 0,
    side: o.doubleSide ? THREE.DoubleSide : THREE.FrontSide,
    transparent: !!o.transparent,
    envMapIntensity: o.envIntensity ?? 1,
  });
  const wind = o.wind ?? 0, cloth = o.cloth ?? 0, grain = o.grain ?? 0.22, gscale = o.grainScale ?? 1.7;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = GLOBALS.uTime;
    sh.uniforms.uWind = GLOBALS.uWind;
    sh.uniforms.uGrain = GLOBALS.uGrain;
    sh.uniforms.uGlowBoost = GLOBALS.uGlowBoost;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec3 aMat;
        varying vec3 vMat; varying vec3 vObjPos; varying vec3 vObjN;
        uniform float uTime; uniform float uWind;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vMat = aMat; vObjPos = position; vObjN = normal;
        ${wind > 0 ? `{
          vec4 wp0 = modelMatrix * vec4(position, 1.0);
          float h = max(position.y, 0.0);
          float ph = wp0.x * 0.9 + wp0.z * 0.7;
          float sway = sin(uTime * 1.3 + ph) * 0.6 + sin(uTime * 2.7 + ph * 1.7) * 0.25 + sin(uTime * 5.1 + ph * 3.1 + position.y * 4.0) * 0.12;
          transformed.x += sway * h * ${wind.toFixed(4)} * uWind;
          transformed.z += cos(uTime * 1.1 + ph * 1.3) * h * ${(wind * 0.6).toFixed(4)} * uWind;
        }` : ''}
        ${cloth > 0 ? `{
          float k = clamp(-position.y * 1.2 + 0.2, 0.0, 1.0);
          transformed.z += sin(uTime * 2.6 + position.y * 9.0 + position.x * 6.0) * ${cloth.toFixed(4)} * k;
          transformed.x += sin(uTime * 1.9 + position.y * 7.0) * ${(cloth * 0.5).toFixed(4)} * k;
        }` : ''}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vMat; varying vec3 vObjPos; varying vec3 vObjN;
        uniform sampler2D uGrain; uniform float uGlowBoost;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 bw = pow(abs(normalize(vObjN)), vec3(4.0)); bw /= (bw.x + bw.y + bw.z);
        float gr = texture2D(uGrain, vObjPos.yz * ${gscale.toFixed(3)}).r * bw.x + texture2D(uGrain, vObjPos.xz * ${gscale.toFixed(3)}).r * bw.y + texture2D(uGrain, vObjPos.xy * ${gscale.toFixed(3)}).r * bw.z;
        diffuseColor.rgb *= mix(1.0 - ${grain.toFixed(3)}, 1.0 + ${(grain * 0.55).toFixed(3)}, smoothstep(0.05, 0.5, gr));`)
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
        ${o.noFlip ? 'normal = normalize(vNormal); nonPerturbedNormal = normal;' : ''}`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = clamp(vMat.x + (gr - 0.25) * 0.18, 0.04, 1.0);`)
      .replace('#include <metalnessmap_fragment>', `float metalnessFactor = vMat.y;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += vColor.rgb * vMat.z * uGlowBoost;`);
  };
  m.customProgramCacheKey = () => 'painted:' + key;
  return m;
}

/** Simple textured PBR material from a TexSet. */
export function textured(set: { map: THREE.Texture; normalMap: THREE.Texture; roughnessMap: THREE.Texture }, o: { repeat?: [number, number]; color?: THREE.ColorRepresentation; metalness?: number; normalScale?: number; roughness?: number } = {}): THREE.MeshStandardMaterial {
  const clone = (t: THREE.Texture) => { const c = t.clone(); c.repeat.set(...(o.repeat ?? [1, 1])); c.needsUpdate = true; return c; };
  return new THREE.MeshStandardMaterial({
    map: clone(set.map), normalMap: clone(set.normalMap), roughnessMap: clone(set.roughnessMap),
    color: o.color ?? 0xffffff, metalness: o.metalness ?? 0, roughness: o.roughness ?? 1,
    normalScale: new THREE.Vector2(o.normalScale ?? 1, o.normalScale ?? 1),
  });
}

/** Additive glow material for sprites / light pools. */
export function glowMaterial(tex: THREE.Texture, color: THREE.ColorRepresentation, opacity = 1): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ map: tex, color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false });
}
