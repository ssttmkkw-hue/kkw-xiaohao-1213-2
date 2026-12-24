import * as THREE from 'three';

/** Lighting + mood preset. The stage cross-fades between these. */
export interface Atmosphere {
  keyColor: string; keyIntensity: number; keyDir: [number, number, number];
  hemiSky: string; hemiGround: string; hemiIntensity: number;
  fogColor: string; fogDensity: number;
  envIntensity: number; exposure: number;
  /** immersive-mode sky gradient (top, horizon) */
  sky: [string, string];
  /** emissive multiplier for windows / lanterns / runes */
  glow: number;
  /** multiplier on practical point lights placed by boards */
  practicals: number;
  bloom: number; bloomThreshold: number;
  wind: number;
  /** colour grade */
  tint: string; saturation: number; contrast: number; vignette: number;
  motes: 'pollen' | 'fireflies' | 'dust' | 'embers' | 'none';
  moteColor: string;
}

export const ATMOSPHERES: Record<string, Atmosphere> = {
  title: {
    keyColor: '#ffd9a8', keyIntensity: 2.3, keyDir: [-0.55, 1, 0.5], hemiSky: '#8fa3c8', hemiGround: '#3a2a1c', hemiIntensity: 0.55,
    fogColor: '#1a1412', fogDensity: 0.006, envIntensity: 0.7, exposure: 1.0, sky: ['#27384f', '#caa27a'], glow: 2.2, practicals: 1.0,
    bloom: 0.55, bloomThreshold: 0.9, wind: 0.7, tint: '#fff2e0', saturation: 1.06, contrast: 1.05, vignette: 0.55, motes: 'pollen', moteColor: '#ffe6b0',
  },
  village_day: {
    keyColor: '#ffe3b8', keyIntensity: 2.7, keyDir: [-0.5, 1, 0.55], hemiSky: '#a9c4e8', hemiGround: '#5a4a34', hemiIntensity: 0.7,
    fogColor: '#2a221c', fogDensity: 0.004, envIntensity: 0.85, exposure: 1.0, sky: ['#5f93c8', '#e6d5b0'], glow: 1.2, practicals: 0.45,
    bloom: 0.38, bloomThreshold: 1.0, wind: 1.0, tint: '#fff6e6', saturation: 0.96, contrast: 1.05, vignette: 0.42, motes: 'pollen', moteColor: '#fff0c0',
  },
  village_dusk: {
    keyColor: '#ff9d5c', keyIntensity: 2.3, keyDir: [-0.85, 0.42, 0.25], hemiSky: '#6a6aa8', hemiGround: '#3a2a2a', hemiIntensity: 0.6,
    fogColor: '#2a1a22', fogDensity: 0.008, envIntensity: 0.5, exposure: 1.02, sky: ['#3a3f7a', '#f0935a'], glow: 3.4, practicals: 1.3,
    bloom: 0.6, bloomThreshold: 0.9, wind: 0.6, tint: '#ffe8d6', saturation: 1.1, contrast: 1.06, vignette: 0.5, motes: 'fireflies', moteColor: '#ffd070',
  },
  village_festival: {
    keyColor: '#8fa8ff', keyIntensity: 0.95, keyDir: [0.4, 1, 0.35], hemiSky: '#3a4a8a', hemiGround: '#2a2030', hemiIntensity: 0.55,
    fogColor: '#141428', fogDensity: 0.008, envIntensity: 0.35, exposure: 1.08, sky: ['#0f1638', '#4a3a6a'], glow: 5.0, practicals: 2.0,
    bloom: 0.8, bloomThreshold: 0.85, wind: 0.5, tint: '#fff0dc', saturation: 1.12, contrast: 1.05, vignette: 0.55, motes: 'fireflies', moteColor: '#ffcf70',
  },
  forest_dusk: {
    keyColor: '#ffd6a0', keyIntensity: 1.9, keyDir: [0.7, 0.75, 0.3], hemiSky: '#5f8a8a', hemiGround: '#22301f', hemiIntensity: 0.6,
    fogColor: '#1c2a26', fogDensity: 0.016, envIntensity: 0.45, exposure: 1.02, sky: ['#27484a', '#9ab890'], glow: 3.0, practicals: 1.2,
    bloom: 0.62, bloomThreshold: 0.88, wind: 0.8, tint: '#eef8ec', saturation: 1.05, contrast: 1.06, vignette: 0.55, motes: 'fireflies', moteColor: '#b8ff9a',
  },
  crypt: {
    keyColor: '#7f97d8', keyIntensity: 0.75, keyDir: [0.25, 1, 0.3], hemiSky: '#3a4666', hemiGround: '#1a1820', hemiIntensity: 0.5,
    fogColor: '#0c0e16', fogDensity: 0.02, envIntensity: 0.3, exposure: 1.1, sky: ['#05060c', '#141a2a'], glow: 4.0, practicals: 1.9,
    bloom: 0.75, bloomThreshold: 0.85, wind: 0.0, tint: '#e8eeff', saturation: 1.0, contrast: 1.08, vignette: 0.62, motes: 'dust', moteColor: '#9fb8ff',
  },
  crypt_boss: {
    keyColor: '#6fb4ff', keyIntensity: 0.9, keyDir: [0.0, 1, 0.25], hemiSky: '#34507a', hemiGround: '#1a1820', hemiIntensity: 0.5,
    fogColor: '#0a1220', fogDensity: 0.02, envIntensity: 0.32, exposure: 1.1, sky: ['#04060e', '#10223a'], glow: 4.6, practicals: 2.1,
    bloom: 0.85, bloomThreshold: 0.82, wind: 0.0, tint: '#e4f0ff', saturation: 1.04, contrast: 1.1, vignette: 0.65, motes: 'embers', moteColor: '#7fd0ff',
  },
};

export function lerpAtmosphere(a: Atmosphere, b: Atmosphere, t: number): Atmosphere {
  const c = (x: string, y: string) => '#' + new THREE.Color(x).lerp(new THREE.Color(y), t).getHexString();
  const n = (x: number, y: number) => x + (y - x) * t;
  return {
    keyColor: c(a.keyColor, b.keyColor), keyIntensity: n(a.keyIntensity, b.keyIntensity),
    keyDir: [n(a.keyDir[0], b.keyDir[0]), n(a.keyDir[1], b.keyDir[1]), n(a.keyDir[2], b.keyDir[2])],
    hemiSky: c(a.hemiSky, b.hemiSky), hemiGround: c(a.hemiGround, b.hemiGround), hemiIntensity: n(a.hemiIntensity, b.hemiIntensity),
    fogColor: c(a.fogColor, b.fogColor), fogDensity: n(a.fogDensity, b.fogDensity),
    envIntensity: n(a.envIntensity, b.envIntensity), exposure: n(a.exposure, b.exposure),
    sky: [c(a.sky[0], b.sky[0]), c(a.sky[1], b.sky[1])], glow: n(a.glow, b.glow), practicals: n(a.practicals, b.practicals),
    bloom: n(a.bloom, b.bloom), bloomThreshold: n(a.bloomThreshold, b.bloomThreshold), wind: n(a.wind, b.wind),
    tint: c(a.tint, b.tint), saturation: n(a.saturation, b.saturation), contrast: n(a.contrast, b.contrast), vignette: n(a.vignette, b.vignette),
    motes: t < 0.5 ? a.motes : b.motes, moteColor: c(a.moteColor, b.moteColor),
  };
}
