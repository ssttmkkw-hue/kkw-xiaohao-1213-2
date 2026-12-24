import * as THREE from 'three';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

/**
 * Hand-rolled post pipeline (keeps full control of cost per quality preset):
 *   scene → HDR MSAA target (+depth)
 *        → half-res ambient occlusion from depth (contact shadows under every miniature and eave)
 *        → composite (colour × AO)
 *        → bloom (controlled, HDR-thresholded: only lanterns / magic / windows glow)
 *        → final: tilt-shift depth of field, filmic tone map, grade, vignette, dither → screen
 */
export interface PostSettings { ao: boolean; aoSamples: number; bloom: boolean; dof: boolean; msaa: number }

const VERT = /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const AO_FRAG = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform sampler2D tDepth; uniform mat4 uInvProj; uniform mat4 uProj; uniform vec2 uRes; uniform float uRadius; uniform float uIntensity;
vec3 viewPos(vec2 uv){ float d = texture2D(tDepth, uv).x; vec4 c = vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0); vec4 v = uInvProj * c; return v.xyz / v.w; }
float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main(){
  float d0 = texture2D(tDepth, vUv).x;
  if (d0 >= 0.9999) { gl_FragColor = vec4(1.0); return; }
  vec3 p = viewPos(vUv);
  vec2 px = 1.0 / uRes;
  vec3 pr = viewPos(vUv + vec2(px.x, 0.0)), pl = viewPos(vUv - vec2(px.x, 0.0));
  vec3 pu = viewPos(vUv + vec2(0.0, px.y)), pd = viewPos(vUv - vec2(0.0, px.y));
  vec3 dx = abs(pr.z - p.z) < abs(p.z - pl.z) ? pr - p : p - pl;
  vec3 dy = abs(pu.z - p.z) < abs(p.z - pd.z) ? pu - p : p - pd;
  vec3 n = normalize(cross(dx, dy));
  float rot = ign(gl_FragCoord.xy) * 6.2831853;
  float occ = 0.0;
  float rView = uRadius;
  for (int i = 0; i < AO_SAMPLES; i++) {
    float fi = (float(i) + 0.5) / float(AO_SAMPLES);
    float a = rot + fi * 6.2831853 * 2.4;
    float r = sqrt(fi);
    // hemisphere sample around n
    vec3 t = normalize(cross(n, abs(n.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
    vec3 b = cross(n, t);
    vec3 dir = normalize(t * cos(a) * r + b * sin(a) * r + n * (0.25 + 0.75 * (1.0 - r)));
    vec3 sp = p + dir * rView * (0.25 + 0.75 * fi);
    vec4 c = uProj * vec4(sp, 1.0);
    vec2 suv = c.xy / c.w * 0.5 + 0.5;
    vec3 q = viewPos(suv);
    float range = smoothstep(0.0, 1.0, rView / (abs(p.z - q.z) + 1e-4));
    occ += (q.z >= sp.z + 0.02 ? 1.0 : 0.0) * range;
  }
  float ao = 1.0 - occ / float(AO_SAMPLES) * uIntensity;
  gl_FragColor = vec4(clamp(ao, 0.0, 1.0), d0, 0.0, 1.0);
}`;

const BLUR_FRAG = /* glsl */`
precision highp float;
varying vec2 vUv; uniform sampler2D tAO; uniform vec2 uDir;
void main(){
  vec2 c = texture2D(tAO, vUv).xy; float sum = c.x * 0.3, w = 0.3;
  for (int i = -3; i <= 3; i++) { if (i == 0) continue;
    vec2 s = texture2D(tAO, vUv + uDir * float(i) * 1.3).xy;
    float wd = (1.0 - abs(float(i)) / 4.5) * 0.2 * (1.0 - smoothstep(0.0, 0.0012, abs(s.y - c.y)));
    sum += s.x * wd; w += wd; }
  gl_FragColor = vec4(sum / w, c.y, 0.0, 1.0);
}`;

const COMP_FRAG = /* glsl */`
precision highp float;
varying vec2 vUv; uniform sampler2D tColor; uniform sampler2D tAO; uniform float uAO;
void main(){
  vec3 c = texture2D(tColor, vUv).rgb;
  float ao = mix(1.0, texture2D(tAO, vUv).x, uAO);
  // tinted AO: occlusion picks up a little warmth instead of dead grey
  vec3 aoCol = mix(vec3(0.16, 0.11, 0.10), vec3(1.0), ao);
  gl_FragColor = vec4(c * aoCol, 1.0);
}`;

const FINAL_FRAG = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform sampler2D tColor; uniform sampler2D tDepth;
uniform vec2 uRes; uniform float uNear; uniform float uFar;
uniform float uFocus; uniform float uAperture; uniform float uMaxBlur; uniform float uDof;
uniform float uExposure; uniform vec3 uTint; uniform float uSaturation; uniform float uContrast; uniform float uVignette; uniform float uFade;
float linDepth(float d){ float z = d * 2.0 - 1.0; return 2.0 * uNear * uFar / (uFar + uNear - z * (uFar - uNear)); }
float coc(float z){ return clamp((z - uFocus) / max(uFocus, 0.001) * uAperture, -1.0, 1.0); }
vec3 aces(vec3 x){ const float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14; return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0); }
vec3 toSRGB(vec3 c){ return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main(){
  vec3 col;
  #ifdef USE_DOF
  if (uDof > 0.001) {
    float z0 = linDepth(texture2D(tDepth, vUv).x);
    float c0 = coc(z0);
    float rad = abs(c0) * uMaxBlur * uDof;
    vec3 acc = texture2D(tColor, vUv).rgb; float wsum = 1.0;
    if (rad > 0.6) {
      float rot = hash(gl_FragCoord.xy) * 6.2831853;
      for (int i = 0; i < 20; i++) {
        float fi = (float(i) + 0.5) / 20.0;
        float a = rot + float(i) * 2.39996323; float r = sqrt(fi) * rad;
        vec2 o = vec2(cos(a), sin(a)) * r / uRes;
        float zs = linDepth(texture2D(tDepth, vUv + o).x);
        float cs = abs(coc(zs)) * uMaxBlur * uDof;
        // only gather samples that are themselves blurry enough to reach us, or are behind us
        float wgt = (zs > z0 ? 1.0 : smoothstep(r * 0.5 - 0.5, r * 0.5 + 0.5, cs)) ;
        acc += texture2D(tColor, vUv + o).rgb * wgt; wsum += wgt;
      }
    }
    col = acc / wsum;
  } else { col = texture2D(tColor, vUv).rgb; }
  #else
  col = texture2D(tColor, vUv).rgb;
  #endif
  col *= uExposure * uTint;
  col = aces(col);
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(l), col, uSaturation);
  col = (col - 0.5) * uContrast + 0.5;
  vec2 q = vUv - 0.5;
  float vig = smoothstep(0.85, 0.2, length(q * vec2(1.0, 0.82)));
  col *= mix(1.0 - uVignette, 1.0, vig);
  col = toSRGB(clamp(col, 0.0, 1.0));
  col += (hash(gl_FragCoord.xy + 0.37) - 0.5) / 255.0;
  col *= uFade;
  gl_FragColor = vec4(col, 1.0);
}`;

export class PostPipeline {
  private rtScene!: THREE.WebGLRenderTarget;
  private rtComp!: THREE.WebGLRenderTarget;
  private rtAO!: THREE.WebGLRenderTarget;
  private rtAO2!: THREE.WebGLRenderTarget;
  private aoMat: THREE.ShaderMaterial;
  private blurMat: THREE.ShaderMaterial;
  private compMat: THREE.ShaderMaterial;
  private finalMat: THREE.ShaderMaterial;
  private quad = new FullScreenQuad();
  private bloomPass: UnrealBloomPass;
  private white: THREE.DataTexture;
  private w = 2; private h = 2;
  settings: PostSettings = { ao: true, aoSamples: 10, bloom: true, dof: true, msaa: 4 };
  // live parameters
  focus = 20; aperture = 2.2; maxBlur = 9; dofAmount = 1;
  exposure = 1; tint = new THREE.Color('#ffffff'); saturation = 1; contrast = 1; vignette = 0.4; fade = 1;
  bloomStrength = 0.5; bloomThreshold = 0.9; bloomRadius = 0.55;
  aoRadius = 0.42; aoIntensity = 1.25;

  constructor(private renderer: THREE.WebGLRenderer) {
    this.white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    this.white.needsUpdate = true;
    this.aoMat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: AO_FRAG, depthTest: false, depthWrite: false, defines: { AO_SAMPLES: 10 },
      uniforms: { tDepth: { value: null }, uInvProj: { value: new THREE.Matrix4() }, uProj: { value: new THREE.Matrix4() }, uRes: { value: new THREE.Vector2() }, uRadius: { value: 0.4 }, uIntensity: { value: 1.2 } },
    });
    this.blurMat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: BLUR_FRAG, depthTest: false, depthWrite: false, uniforms: { tAO: { value: null }, uDir: { value: new THREE.Vector2() } } });
    this.compMat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: COMP_FRAG, depthTest: false, depthWrite: false, uniforms: { tColor: { value: null }, tAO: { value: this.white }, uAO: { value: 1 } } });
    this.finalMat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FINAL_FRAG, depthTest: false, depthWrite: false, defines: { USE_DOF: 1 },
      uniforms: {
        tColor: { value: null }, tDepth: { value: null }, uRes: { value: new THREE.Vector2() }, uNear: { value: 0.1 }, uFar: { value: 100 },
        uFocus: { value: 20 }, uAperture: { value: 2 }, uMaxBlur: { value: 8 }, uDof: { value: 1 },
        uExposure: { value: 1 }, uTint: { value: new THREE.Color() }, uSaturation: { value: 1 }, uContrast: { value: 1 }, uVignette: { value: 0.4 }, uFade: { value: 1 },
      },
    });
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.5, 0.5, 0.9);
    this.build(2, 2);
  }

  private build(w: number, h: number): void {
    this.rtScene?.dispose(); this.rtComp?.dispose(); this.rtAO?.dispose(); this.rtAO2?.dispose();
    this.w = w; this.h = h;
    const depth = new THREE.DepthTexture(w, h);
    depth.type = THREE.UnsignedIntType;
    this.rtScene = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: this.settings.msaa, depthTexture: depth, depthBuffer: true });
    this.rtComp = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false });
    const aw = Math.max(1, w >> 1), ah = Math.max(1, h >> 1);
    const aoOpts = { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter } as const;
    this.rtAO = new THREE.WebGLRenderTarget(aw, ah, aoOpts);
    this.rtAO2 = new THREE.WebGLRenderTarget(aw, ah, aoOpts);
    this.bloomPass.setSize(w >> 1, h >> 1);
  }

  setSize(w: number, h: number): void { if (w !== this.w || h !== this.h) this.build(Math.max(2, w), Math.max(2, h)); }

  applySettings(s: Partial<PostSettings>): void {
    const msaaChanged = s.msaa !== undefined && s.msaa !== this.settings.msaa;
    Object.assign(this.settings, s);
    if (this.aoMat.defines.AO_SAMPLES !== this.settings.aoSamples) { this.aoMat.defines.AO_SAMPLES = this.settings.aoSamples; this.aoMat.needsUpdate = true; }
    if (msaaChanged) this.build(this.w, this.h);
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera): void {
    const r = this.renderer, s = this.settings;
    r.setRenderTarget(this.rtScene);
    r.clear();
    r.render(scene, camera);
    const depthTex = this.rtScene.depthTexture!;
    if (s.ao) {
      const u = this.aoMat.uniforms;
      u.tDepth.value = depthTex; u.uProj.value.copy(camera.projectionMatrix); u.uInvProj.value.copy(camera.projectionMatrixInverse);
      u.uRes.value.set(this.rtAO.width, this.rtAO.height); u.uRadius.value = this.aoRadius; u.uIntensity.value = this.aoIntensity;
      this.quad.material = this.aoMat; r.setRenderTarget(this.rtAO); this.quad.render(r);
      this.quad.material = this.blurMat;
      this.blurMat.uniforms.tAO.value = this.rtAO.texture; this.blurMat.uniforms.uDir.value.set(1 / this.rtAO.width, 0);
      r.setRenderTarget(this.rtAO2); this.quad.render(r);
      this.blurMat.uniforms.tAO.value = this.rtAO2.texture; this.blurMat.uniforms.uDir.value.set(0, 1 / this.rtAO.height);
      r.setRenderTarget(this.rtAO); this.quad.render(r);
    }
    this.compMat.uniforms.tColor.value = this.rtScene.texture;
    this.compMat.uniforms.tAO.value = s.ao ? this.rtAO.texture : this.white;
    this.quad.material = this.compMat; r.setRenderTarget(this.rtComp); this.quad.render(r);
    if (s.bloom && this.bloomStrength > 0.01) {
      this.bloomPass.strength = this.bloomStrength; this.bloomPass.threshold = this.bloomThreshold; this.bloomPass.radius = this.bloomRadius;
      this.bloomPass.render(r, null as unknown as THREE.WebGLRenderTarget, this.rtComp, 0, false);
    }
    const f = this.finalMat.uniforms;
    f.tColor.value = this.rtComp.texture; f.tDepth.value = depthTex; f.uRes.value.set(this.w, this.h);
    f.uNear.value = camera.near; f.uFar.value = camera.far; f.uFocus.value = this.focus; f.uAperture.value = this.aperture;
    f.uMaxBlur.value = this.maxBlur * (this.h / 900); f.uDof.value = s.dof ? this.dofAmount : 0;
    f.uExposure.value = this.exposure; f.uTint.value.copy(this.tint); f.uSaturation.value = this.saturation; f.uContrast.value = this.contrast; f.uVignette.value = this.vignette; f.uFade.value = this.fade;
    this.quad.material = this.finalMat; r.setRenderTarget(null); this.quad.render(r);
  }

  dispose(): void { this.rtScene.dispose(); this.rtComp.dispose(); this.rtAO.dispose(); this.rtAO2.dispose(); this.bloomPass.dispose(); }
}
