// The sea's look: deep blue offshore, turquoise over the sand, little moving waves that catch the sky,
// a glittering path under the sun (or the moon), foam lapping the beach. One small shader on the sea sheet
// that city.js builds (its `shore` attribute says how far each point is from the beach).
import * as THREE from 'three';

export function createSeaMaterial() {
  const uni = {
    uTime: { value: 0 }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color(1, 1, 1) },
    uTop: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uGlint: { value: 1 }, uNight: { value: 0 },
  };
  const material = new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide });
  material.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uni);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float shore;\nvarying float vShore;\nvarying vec3 vWP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvShore = shore;\nvWP = (modelMatrix * vec4(position, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uTime, uGlint, uNight;
        uniform vec3 uSunDir, uSunCol, uTop, uHor;
        varying float vShore;
        varying vec3 vWP;
        // wave height slopes: a few sines running in different directions (cheap, no textures)
        vec2 waveSlope(vec2 p, float t) {
          vec2 g = vec2(0.0);
          g += vec2(0.21, 0.07) * cos(p.x * 0.21 + p.y * 0.07 + t * 1.3);
          g += vec2(0.13, -0.17) * cos(p.x * 0.13 - p.y * 0.17 - t * 0.9);
          g += vec2(0.0, 0.31) * 0.5 * cos(p.y * 0.31 + t * 1.7);
          g += vec2(0.9, 0.6) * 0.12 * cos(p.x * 0.9 + p.y * 0.6 + t * 2.3);
          g += vec2(-0.7, 1.3) * 0.07 * cos(-p.x * 0.7 + p.y * 1.3 + t * 2.9);
          return g;
        }`)
      .replace('#include <color_fragment>', `
        vec2 vW = vWP.xz;
        float d = clamp(-vShore / 160.0, 0.0, 1.0);
        vec3 deep = vec3(0.02, 0.15, 0.34), mid = vec3(0.04, 0.33, 0.55), shallow = vec3(0.24, 0.66, 0.70);
        vec3 col = mix(shallow, mid, smoothstep(0.0, 0.18, d));
        col = mix(col, deep, smoothstep(0.15, 1.0, d));
        float w = sin(vW.x * 0.21 + vW.y * 0.07 + uTime * 1.3) + sin(vW.x * 0.13 - vW.y * 0.17 - uTime * 0.9) + sin(vW.y * 0.31 + uTime * 1.7) * 0.5;
        col *= 0.93 + w * 0.03;
        float lap = -vShore - 2.0 + sin(vW.y * 0.05 + uTime * 0.8) * 2.0 + sin(vW.y * 0.17 - uTime * 1.1);
        float foam = 1.0 - smoothstep(0.0, 2.6, abs(lap));
        foam += (1.0 - smoothstep(0.0, 1.0, abs(lap - 7.0 - sin(uTime * 0.6 + vW.y * 0.03) * 2.0))) * 0.45;
        foam = clamp(foam, 0.0, 1.0) * 0.85;
        col = mix(col, vec3(0.95, 0.97, 0.97), foam);
        diffuseColor.rgb = col;`)
      .replace('#include <opaque_fragment>', `
        {
          // reflections: the sky colour at a glancing angle, and the sun (or moon) glittering on the waves
          vec3 V = normalize(cameraPosition - vWP);
          float dist = length(cameraPosition - vWP);
          float fade = 1.0 - smoothstep(60.0, 600.0, dist);   // far away the little waves blur into a calm sheet
          vec2 g = waveSlope(vW, uTime) * (0.35 * fade + 0.05);
          vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
          vec3 R = reflect(-V, N);
          float fres = 0.03 + 0.97 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
          vec3 skyR = mix(uHor, uTop, pow(clamp(R.y, 0.0, 1.0), 0.55));
          float k = (1.0 - foam) * fres * 0.9;
          outgoingLight = mix(outgoingLight, skyR, k);
          float s = max(dot(R, uSunDir), 0.0);
          float glint = pow(s, 180.0) * 6.0 + pow(s, 24.0) * 0.25;
          // a sparkle that flickers wave by wave
          float sparkle = step(0.82, fract(sin(dot(floor(vW * 1.7 + vec2(uTime * 1.5, uTime)), vec2(12.9898, 78.233))) * 43758.5453));
          glint += pow(s, 60.0) * sparkle * 3.0 * fade;
          outgoingLight += uSunCol * glint * uGlint * (1.0 - foam);
        }
        #include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => 'tlv-sea';
  return { material, uniforms: uni };
}
