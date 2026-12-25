// Physical materials of the dice. One material instance per die on the table (they are tiny objects and the
// highlight flourish animates emissive values per die); textures and shader programs are shared.

import * as THREE from 'three';
import { type DieType } from './polyhedra';
import { DICE_STYLES, type DiceStyle } from './styles';
import { getDieTextures } from './textures';

export interface DieMaterial extends THREE.MeshPhysicalMaterial {
  userData: {
    /** inner light colour of the body (shader patch) */
    diceGlow: { value: THREE.Color };
    /** x: strength near face edges, y: strength at grazing angles */
    diceRim: { value: THREE.Vector2 };
    /** x: strength of environment light thrown back from inside the body, y: its blur */
    diceInner: { value: THREE.Vector2 };
    /** additive flash over the whole body (highlight flourish) */
    diceFlash: { value: THREE.Color };
    /** resting emissive of the numerals */
    baseEmissive: THREE.Color;
    baseEmissiveIntensity: number;
    style: DiceStyle;
  };
}

export function createDieMaterial(type: DieType, style: DiceStyle): DieMaterial {
  const def = DICE_STYLES[style];
  const tex = getDieTextures(type, style);
  const rmax = Math.max(def.roughness, def.inkRoughness);
  const mat = new THREE.MeshPhysicalMaterial({
    map: tex.map,
    normalMap: tex.normalMap,
    normalScale: new THREE.Vector2(def.normalScale, def.normalScale),
    roughnessMap: tex.ormMap,
    metalnessMap: tex.ormMap,
    roughness: rmax,
    metalness: def.inkMetal > 0 ? 1 : 0,
    emissiveMap: tex.emissiveMap,
    emissive: new THREE.Color(def.inkGlow),
    emissiveIntensity: def.inkGlowIntensity,
    clearcoat: def.clearcoat,
    clearcoatRoughness: def.clearcoatRoughness,
    sheen: def.sheen,
    sheenColor: new THREE.Color(def.sheenColor),
    sheenRoughness: def.sheenRoughness,
    iridescence: def.iridescence,
    iridescenceIOR: def.iridescenceIOR,
    iridescenceThicknessMinimum: def.iridescenceRange[0],
    iridescenceThicknessMaximum: def.iridescenceRange[1],
    specularIntensity: def.specularIntensity,
    specularColor: new THREE.Color(def.specularColor),
    ior: def.ior,
    envMapIntensity: def.envMapIntensity,
    vertexColors: true,
  }) as DieMaterial;
  mat.name = `die-${type}-${style}`;

  const glow = { value: new THREE.Color(def.glow) };
  const rim = { value: new THREE.Vector2(def.glowEdge, def.glowFresnel) };
  const inner = { value: new THREE.Vector2(def.inner, def.innerBlur) };
  const flash = { value: new THREE.Color(0, 0, 0) };
  mat.userData.diceGlow = glow;
  mat.userData.diceRim = rim;
  mat.userData.diceInner = inner;
  mat.userData.diceFlash = flash;
  mat.userData.baseEmissive = new THREE.Color(def.inkGlow);
  mat.userData.baseEmissiveIntensity = def.inkGlowIntensity;
  mat.userData.style = style;

  // Optional enhancement (classic WebGLRenderer): light that enters the body and comes back out of it — the
  // environment seen along the refracted view ray, mirrored upwards as if bounced off the die's far faces — which
  // shifts from face to face as the die tumbles, plus a faint constant glow and a uniform flash term.
  // Numerals are masked out. Without the patch the dice still render correctly, just a little flatter.
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uDiceGlow = glow;
    shader.uniforms.uDiceRim = rim;
    shader.uniforms.uDiceInner = inner;
    shader.uniforms.uDiceFlash = flash;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aEdge;\nvarying float vDiceEdge;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDiceEdge = aEdge;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying float vDiceEdge;\nuniform vec3 uDiceGlow;\nuniform vec2 uDiceRim;\nuniform vec2 uDiceInner;\nuniform vec3 uDiceFlash;',
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        {
          float dInk = 0.0;
          #ifdef USE_EMISSIVEMAP
            dInk = emissiveColor.r;
          #endif
          vec3 dView = normalize( vViewPosition );
          float dEdge = vDiceEdge * vDiceEdge;
          float dFres = pow( 1.0 - saturate( dot( normal, dView ) ), 2.5 );
          vec3 dLight = uDiceGlow * ( uDiceRim.x * dEdge * dEdge + uDiceRim.y * dFres );
          #if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_PMREM )
            vec3 dRay = refract( - dView, normal, 0.66 );
            dRay = transformDirectionByInverseViewMatrix( dRay, viewMatrix );
            dRay.y = abs( dRay.y );
            vec3 dEnv = textureLod( envMap, envMapRotation * dRay, roughnessToMip( uDiceInner.y ) ).rgb * envMapIntensity;
            dLight += uDiceGlow * dEnv * uDiceInner.x * ( 0.22 + 0.78 * dEdge ) * ( 1.0 - 0.5 * dFres );
          #endif
          totalEmissiveRadiance += dLight * ( 1.0 - dInk ) + uDiceFlash;
        }`,
      );
  };
  mat.customProgramCacheKey = () => 'tabletop-realms-die-v3';
  return mat;
}
