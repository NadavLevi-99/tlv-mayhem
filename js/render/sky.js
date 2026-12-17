// The sky dome: a gradient that follows the time of day, a bright sun with its glow, a moon, stars and
// slow-moving clouds, all worked out in one small shader (no textures).
import * as THREE from 'three';

const VERT = /* glsl */`
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww;   // on the far plane: drawn last, only where nothing else is (render order below)
}`;

const FRAG = /* glsl */`
uniform vec3 uTop, uHor, uSunCol, uSunDir, uMoonDir;
uniform float uNight, uSun, uTime, uCloud;
varying vec3 vDir;
float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i), hash2(i + vec2(1, 0)), f.x), mix(hash2(i + vec2(0, 1)), hash2(i + vec2(1, 1)), f.x), f.y);
}
void main() {
  vec3 d = normalize(vDir);
  float up = clamp(d.y, 0.0, 1.0);
  vec3 col = mix(uHor, uTop, pow(up, 0.55));
  if (d.y < 0.0) col = mix(uHor, uHor * 0.82, clamp(-d.y * 6.0, 0.0, 1.0));   // below the horizon: the haze
  float s = max(dot(d, uSunDir), 0.0);
  // the warm band where the sun meets the sea, strongest at sunset
  float low = 1.0 - smoothstep(-0.05, 0.35, uSunDir.y);
  col += uSunCol * pow(s, 3.0) * exp(-max(d.y, 0.0) * 5.0) * 0.55 * low * uSun;
  col += uSunCol * (pow(s, 24.0) * 0.45 + pow(s, 300.0) * 2.0) * uSun;
  col += uSunCol * smoothstep(0.99955, 0.99975, s) * 14.0 * uSun * step(-0.02, d.y);   // the disc (bright enough to glow)
  // stars and the moon
  if (uNight > 0.01) {
    vec3 sp = d * 260.0, cell = floor(sp);
    float h = hash(cell);
    float tw = 0.65 + 0.35 * sin(uTime * (2.0 + h * 5.0) + h * 40.0);
    float star = step(0.9965, h) * (1.0 - smoothstep(0.08, 0.32, length(fract(sp) - 0.5))) * tw;
    col += vec3(0.9, 0.93, 1.0) * star * uNight * smoothstep(0.02, 0.2, d.y) * 1.6;
    float m = dot(d, uMoonDir);
    vec3 mcol = vec3(0.93, 0.94, 0.88) * (0.85 + 0.15 * hash(floor(d * 900.0)));
    float disc = smoothstep(0.99905, 0.9993, m);
    // a crescent shadow: another disc slightly offset
    float bite = smoothstep(0.99905, 0.9993, dot(d, normalize(uMoonDir + vec3(0.012, 0.006, 0.0))));
    col = mix(col, mcol * 2.2, disc * (1.0 - bite * 0.85) * uNight);
    col += vec3(0.55, 0.62, 0.8) * pow(max(m, 0.0), 60.0) * 0.22 * uNight;
  }
#ifdef CLOUDS
  // clouds on a flat layer high above, drifting from the sea
  if (d.y > 0.0) {
    vec2 uv = d.xz / (d.y + 0.08) * 1.6 + vec2(uTime * 0.012, uTime * 0.004);
    float n = noise(uv) * 0.55;
  #if CLOUDS > 1
    n += noise(uv * 2.3 + 7.1) * 0.28;
  #endif
  #if CLOUDS > 2
    n += noise(uv * 5.1 + 3.7) * 0.14;
  #endif
    float c = smoothstep(1.0 - uCloud, 1.05 - uCloud * 0.6, n) * smoothstep(0.0, 0.25, d.y);
    vec3 lit = mix(vec3(1.0), uSunCol, 0.35 + low * 0.5) * (0.55 + 0.6 * uSun) + uSunCol * pow(s, 6.0) * 0.8 * uSun;
    vec3 cc = mix(lit, uTop * 1.6 + vec3(0.03), uNight * 0.85);
    cc *= mix(1.0, 0.82, smoothstep(0.4, 0.9, n));
    col = mix(col, cc, c * 0.85);
  }
#endif
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function createSky() {
  const uniforms = {
    uTop: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uSunCol: { value: new THREE.Color() },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uMoonDir: { value: new THREE.Vector3(0, -1, 0) },
    uNight: { value: 0 }, uSun: { value: 1 }, uTime: { value: 0 }, uCloud: { value: 0.42 },
  };
  const material = new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: FRAG, side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(500, 32, 16), material);
  mesh.frustumCulled = false;
  // drawn after everything solid, at the farthest depth: the cloud shader then only runs for the sky you can actually
  // see between the buildings, not for the whole screen (that cost a few ms a frame on laptop graphics)
  mesh.renderOrder = 1e6;
  let clouds = -1;
  return {
    mesh, uniforms,
    setClouds(n) {
      if (n === clouds) return;
      clouds = n;
      material.defines = n > 0 ? { CLOUDS: n } : {};
      material.needsUpdate = true;
    },
  };
}
