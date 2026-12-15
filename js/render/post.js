// Post-processing for medium and high quality, written small instead of pulling in three.js add-ons:
// the scene is drawn into a high-range picture, bright parts (sun, lamps, lit windows, fire) bleed into a soft
// glow (bloom: a few half-size blurred copies), then one pass does exposure, filmic tone mapping (ACES),
// colour grading by time of day, a light vignette and the sRGB output; FXAA smooths edges when MSAA is off.
import * as THREE from 'three';

const VERT = /* glsl */`
varying vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const PREFILTER = /* glsl */`
uniform sampler2D tSrc; uniform vec2 uPx; uniform float uThreshold, uKnee, uExposure;
varying vec2 vUv;
vec3 pick(vec2 uv) {
  vec3 c = texture2D(tSrc, uv).rgb * uExposure;
  float br = max(c.r, max(c.g, c.b));
  float soft = clamp(br - uThreshold + uKnee, 0.0, 2.0 * uKnee);
  soft = soft * soft / (4.0 * uKnee + 1e-4);
  float w = max(soft, br - uThreshold) / max(br, 1e-4);
  return min(c * w, vec3(30.0));
}
void main() {
  vec3 c = pick(vUv + uPx * vec2(-1.0, -1.0)) + pick(vUv + uPx * vec2(1.0, -1.0)) + pick(vUv + uPx * vec2(-1.0, 1.0)) + pick(vUv + uPx * vec2(1.0, 1.0));
  gl_FragColor = vec4(c * 0.25, 1.0);
}`;

const DOWN = /* glsl */`
uniform sampler2D tSrc; uniform vec2 uPx;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(tSrc, vUv).rgb * 0.5;
  c += texture2D(tSrc, vUv + uPx * vec2(-1.0, -1.0)).rgb * 0.125;
  c += texture2D(tSrc, vUv + uPx * vec2(1.0, -1.0)).rgb * 0.125;
  c += texture2D(tSrc, vUv + uPx * vec2(-1.0, 1.0)).rgb * 0.125;
  c += texture2D(tSrc, vUv + uPx * vec2(1.0, 1.0)).rgb * 0.125;
  gl_FragColor = vec4(c, 1.0);
}`;

const UP = /* glsl */`
uniform sampler2D tSrc; uniform vec2 uPx; uniform float uWeight;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(tSrc, vUv).rgb * 4.0;
  c += (texture2D(tSrc, vUv + vec2(uPx.x, 0.0)).rgb + texture2D(tSrc, vUv - vec2(uPx.x, 0.0)).rgb + texture2D(tSrc, vUv + vec2(0.0, uPx.y)).rgb + texture2D(tSrc, vUv - vec2(0.0, uPx.y)).rgb) * 2.0;
  c += texture2D(tSrc, vUv + uPx).rgb + texture2D(tSrc, vUv - uPx).rgb + texture2D(tSrc, vUv + vec2(uPx.x, -uPx.y)).rgb + texture2D(tSrc, vUv + vec2(-uPx.x, uPx.y)).rgb;
  gl_FragColor = vec4(c / 16.0 * uWeight, 1.0);
}`;

const FINAL = /* glsl */`
uniform sampler2D tScene, tBloom;
uniform float uExposure, uBloom, uSat, uCon, uWarm, uVig, uTime;
uniform vec3 uLift;
varying vec2 vUv;
// ACES filmic curve as three.js does it (Stephen Hill's fit)
vec3 rrtOdt(vec3 v) { vec3 a = v * (v + 0.0245786) - 0.000090537; vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081; return a / b; }
vec3 aces(vec3 c) {
  const mat3 inM = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
  const mat3 outM = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
  c = outM * rrtOdt(inM * (c / 0.6));
  return clamp(c, 0.0, 1.0);
}
vec3 toSRGB(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
void main() {
  vec3 c = texture2D(tScene, vUv).rgb * uExposure;
  c += texture2D(tBloom, vUv).rgb * uBloom;
  c = aces(c);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, uSat);
  c *= vec3(1.0 + uWarm * 0.06, 1.0 + uWarm * 0.01, 1.0 - uWarm * 0.07);   // warm (sunset) or cool (night) balance
  c += uLift * (1.0 - l);                                                   // a tint in the shadows
  c = toSRGB(clamp(c, 0.0, 1.0));
  c = (c - 0.5) * uCon + 0.5;
  vec2 q = vUv - 0.5;
  c *= 1.0 - uVig * smoothstep(0.25, 0.85, dot(q, q) * 2.2);
  c += (fract(sin(dot(gl_FragCoord.xy + uTime, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;   // dither: no banding in the sky
  gl_FragColor = vec4(c, 1.0);
}`;

const FXAA = /* glsl */`
uniform sampler2D tSrc; uniform vec2 uPx;
varying vec2 vUv;
float lum(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
void main() {
  vec3 nw = texture2D(tSrc, vUv + vec2(-1.0, -1.0) * uPx).rgb, ne = texture2D(tSrc, vUv + vec2(1.0, -1.0) * uPx).rgb;
  vec3 sw = texture2D(tSrc, vUv + vec2(-1.0, 1.0) * uPx).rgb, se = texture2D(tSrc, vUv + vec2(1.0, 1.0) * uPx).rgb;
  vec3 m = texture2D(tSrc, vUv).rgb;
  float lnw = lum(nw), lne = lum(ne), lsw = lum(sw), lse = lum(se), lm = lum(m);
  float lo = min(lm, min(min(lnw, lne), min(lsw, lse))), hi = max(lm, max(max(lnw, lne), max(lsw, lse)));
  if (hi - lo < max(0.04, hi * 0.12)) { gl_FragColor = vec4(m, 1.0); return; }   // flat area: leave it
  vec2 dir = vec2(-((lnw + lne) - (lsw + lse)), (lnw + lsw) - (lne + lse));
  float reduce = max((lnw + lne + lsw + lse) * 0.03125, 1.0 / 128.0);
  dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + reduce), -8.0, 8.0) * uPx;
  vec3 a = 0.5 * (texture2D(tSrc, vUv - dir / 6.0).rgb + texture2D(tSrc, vUv + dir / 6.0).rgb);
  vec3 b = a * 0.5 + 0.25 * (texture2D(tSrc, vUv - dir * 0.5).rgb + texture2D(tSrc, vUv + dir * 0.5).rgb);
  float lb = lum(b);
  gl_FragColor = vec4((lb < lo || lb > hi) ? a : b, 1.0);
}`;

export function createPost(renderer) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const quad = new THREE.Mesh(geo);
  quad.frustumCulled = false;
  const ocam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const shader = (frag, uniforms, extra = {}) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false, ...extra });
  const pre = shader(PREFILTER, { tSrc: { value: null }, uPx: { value: new THREE.Vector2() }, uThreshold: { value: 1 }, uKnee: { value: 0.5 }, uExposure: { value: 1 } });
  const down = shader(DOWN, { tSrc: { value: null }, uPx: { value: new THREE.Vector2() } });
  const up = shader(UP, { tSrc: { value: null }, uPx: { value: new THREE.Vector2() }, uWeight: { value: 1 } }, { blending: THREE.AdditiveBlending, transparent: true });
  const fin = shader(FINAL, {
    tScene: { value: null }, tBloom: { value: null }, uExposure: { value: 1 }, uBloom: { value: 0.4 }, uSat: { value: 1 }, uCon: { value: 1 },
    uWarm: { value: 0 }, uVig: { value: 0.25 }, uLift: { value: new THREE.Vector3() }, uTime: { value: 0 },
  });
  const fxaa = shader(FXAA, { tSrc: { value: null }, uPx: { value: new THREE.Vector2() } });

  const hdr = { type: THREE.HalfFloatType, depthBuffer: false };
  let sceneRT = null, ldrRT = null, mips = [], cfg = { levels: 0, msaa: false, fxaa: false }, W = 0, H = 0;
  function build() {
    for (const rt of [sceneRT, ldrRT, ...mips]) if (rt) rt.dispose();
    sceneRT = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: cfg.msaa ? 4 : 0 });
    ldrRT = cfg.fxaa ? new THREE.WebGLRenderTarget(W, H, { depthBuffer: false }) : null;
    mips = [];
    let w = W, h = H;
    for (let i = 0; i < cfg.levels; i++) {
      w = Math.max(1, w >> 1); h = Math.max(1, h >> 1);
      const rt = new THREE.WebGLRenderTarget(w, h, hdr);
      rt.texture.minFilter = rt.texture.magFilter = THREE.LinearFilter;
      mips.push(rt);
    }
  }
  function configure(c) {
    if (c.levels === cfg.levels && c.msaa === cfg.msaa && c.fxaa === cfg.fxaa) return;
    cfg = { ...c };
    if (W) build();
  }
  function setSize(w, h) {
    if (w === W && h === H) return;
    W = w; H = h;
    build();
  }
  const pass = (material, target) => { quad.material = material; renderer.setRenderTarget(target); renderer.render(quad, ocam); };

  // grade: { exposure, bloom, threshold, sat, con, warm, vig, lift: [r,g,b] }
  function render(scene, camera, grade, time) {
    renderer.setRenderTarget(sceneRT);
    renderer.render(scene, camera);
    const auto = renderer.autoClear;
    if (mips.length) {
      pre.uniforms.tSrc.value = sceneRT.texture;
      pre.uniforms.uPx.value.set(0.5 / W, 0.5 / H);
      pre.uniforms.uThreshold.value = grade.threshold;
      pre.uniforms.uExposure.value = grade.exposure;
      pass(pre, mips[0]);
      for (let i = 1; i < mips.length; i++) {
        down.uniforms.tSrc.value = mips[i - 1].texture;
        down.uniforms.uPx.value.set(1 / mips[i - 1].width, 1 / mips[i - 1].height);
        pass(down, mips[i]);
      }
      // blur back up, each level adding onto the one above it
      renderer.autoClear = false;
      for (let i = mips.length - 1; i > 0; i--) {
        up.uniforms.tSrc.value = mips[i].texture;
        up.uniforms.uPx.value.set(1 / mips[i].width, 1 / mips[i].height);
        up.uniforms.uWeight.value = 0.85;
        pass(up, mips[i - 1]);
      }
      renderer.autoClear = auto;
    }
    const u = fin.uniforms;
    u.tScene.value = sceneRT.texture;
    u.tBloom.value = mips.length ? mips[0].texture : null;
    u.uExposure.value = grade.exposure; u.uBloom.value = mips.length ? grade.bloom : 0;
    u.uSat.value = grade.sat; u.uCon.value = grade.con; u.uWarm.value = grade.warm; u.uVig.value = grade.vig;
    u.uLift.value.set(...grade.lift); u.uTime.value = time % 100;
    if (ldrRT) {
      pass(fin, ldrRT);
      fxaa.uniforms.tSrc.value = ldrRT.texture;
      fxaa.uniforms.uPx.value.set(1 / W, 1 / H);
      pass(fxaa, null);
    } else pass(fin, null);
  }
  function dispose() { for (const rt of [sceneRT, ldrRT, ...mips]) if (rt) rt.dispose(); sceneRT = ldrRT = null; mips = []; W = H = 0; cfg = { levels: 0, msaa: false, fxaa: false }; }
  return { configure, setSize, render, dispose };
}
