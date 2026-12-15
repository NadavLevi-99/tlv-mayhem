// Extra looks for the city that city.js builds, added from outside so city.js stays as it is:
//  - ambient occlusion baked into the vertex colours (dark wall feet, dark undersides of balconies and awnings,
//    lower floors a little darker than the sunlit tops), done once per chunk mesh, so it costs nothing per frame;
//  - lit windows at night (a random share per building), glowing shop fronts, brighter lamps;
//  - glass that reflects the sky and the sun; road paint and street-name plates that darken at night;
//  - a clear-coat shine on car paint.
import * as THREE from 'three';

// shared by every patched material, updated once per frame by gfx.js
export const LOOK = {
  uNightK: { value: 0 }, uGlow: { value: 1 }, uDim: { value: 1 }, uTop: { value: new THREE.Color() }, uHor: { value: new THREE.Color() },
  uKeyDir: { value: new THREE.Vector3(0, 1, 0) }, uKeyCol: { value: new THREE.Color() }, uSunGlint: { value: 1 },
};

const smooth = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

// darken vertex colours where little sky light gets in. Works on the non-indexed chunk meshes (one normal per face).
export function bakeAO(geo) {
  if (geo.userData.ao || !geo.attributes.color || !geo.attributes.normal || geo.index) return;
  geo.userData.ao = true;
  const P = geo.attributes.position.array, N = geo.attributes.normal.array, Cc = geo.attributes.color.array;
  for (let i = 0; i < P.length; i += 3) {
    const y = P[i + 1], ny = N[i + 1];
    let f = 1;
    if (ny < -0.5) f = y < 12 ? 0.58 : 0.7;                       // the underside of a balcony, an awning, a roof overhang
    else if (Math.abs(ny) < 0.35) {
      f = 0.66 + 0.34 * smooth(0, 3.4, y);                         // where the wall meets the street
      f *= 0.9 + 0.1 * smooth(2, 26, y);                           // low floors see less sky than the tops
    }
    if (f !== 1) { Cc[i] *= f; Cc[i + 1] *= f; Cc[i + 2] *= f; }
  }
  geo.attributes.color.needsUpdate = true;
}

function chain(material, key, patch) {
  const prev = material.onBeforeCompile, prevKey = material.customProgramCacheKey.bind(material);
  material.onBeforeCompile = (sh, r) => { if (prev) prev.call(material, sh, r); Object.assign(sh.uniforms, LOOK); patch(sh); };
  material.customProgramCacheKey = () => prevKey() + key;
  material.needsUpdate = true;
}

const HEAD = `
uniform float uNightK, uGlow, uDim, uSunGlint;
uniform vec3 uTop, uHor, uKeyDir, uKeyCol;
float lookHash(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
`;

// the textured walls (atlas): windows light up at night, shop fronts glow, glass reflects the sky
function patchAtlas(material) {
  chain(material, '+look', (sh) => {
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + HEAD)
      .replace('#include <opaque_fragment>', `
      {
        vec3 tx = sampledDiffuseColor.rgb;
        vec3 Nw = (vec4(normal, 0.0) * viewMatrix).xyz;
        float wall = 1.0 - smoothstep(0.4, 0.6, abs(Nw.y));
        float lum = dot(tx, vec3(0.3, 0.55, 0.15));
        float glass = smoothstep(0.03, 0.1, tx.b - tx.r) * (1.0 - smoothstep(0.45, 0.8, lum)) * wall;
        float shop = (1.0 - step(0.0003, abs(vCell.w - 0.08203))) * wall;
        // the sky and the sun mirrored in the glass
        vec3 Vv = normalize(vViewPosition);
        float fres = pow(1.0 - clamp(dot(normal, Vv), 0.0, 1.0), 3.0);
        vec3 Rw = (vec4(reflect(-Vv, normal), 0.0) * viewMatrix).xyz;
        vec3 env = mix(uHor, uTop, clamp(Rw.y * 1.6, 0.0, 1.0)) * (1.0 - uNightK * 0.6);
        env = mix(uHor * 0.45, env, smoothstep(-0.25, 0.05, Rw.y));
        float refl = glass * (1.0 - shop) * (0.16 + 0.5 * fres);
        outgoingLight = mix(outgoingLight, env, refl);
        outgoingLight += uKeyCol * pow(max(dot(Rw, uKeyDir), 0.0), 120.0) * 3.0 * glass * uSunGlint;
        if (uNightK > 0.001) {
          // about half the windows are lit, chosen per window tile and per building (its tint)
          vec2 tile = floor(vMapUv + 0.001);
          // the building's tint (its hue only: the baked shading darkens it unevenly) and the wall's facing tell buildings apart
          vec3 hue = floor(vColor / max(max(vColor.r, vColor.g), max(vColor.b, 0.01)) * 40.0 + 0.5);
          float wallId = dot(hue, vec3(1.0, 41.0, 1681.0)) + dot(floor(Nw * 3.0 + 0.5), vec3(7.0, 0.0, 13.0)) + floor(vCell.x * 97.0);
          float h = lookHash(vec3(tile, wallId));
          float on = step(0.52, h) * step(0.5, lookHash(vec3(tile.yx, h * 13.0)) + 0.35);
          vec3 lamp = h > 0.93 ? vec3(0.55, 0.7, 1.0) : mix(vec3(1.0, 0.62, 0.3), vec3(1.0, 0.82, 0.55), fract(h * 7.0));
          vec3 glow = glass * (1.0 - shop) * on * lamp * 1.4;
          glow += shop * tx * (0.25 + 1.2 * smoothstep(0.12, 0.45, lum));
          outgoingLight += glow * uNightK;
        }
      }
      #include <opaque_fragment>`);
  });
}
// plain Lambert walls and things (vertex colours only): nothing to add (their light follows the sun and sky)

// unlit glowing bits (lamp heads, traffic lights, the crane's light): brighter at night so they bloom
function patchGlow(material) {
  chain(material, '+glow', (sh) => {
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + HEAD)
      .replace('#include <opaque_fragment>', 'outgoingLight *= uGlow;\n#include <opaque_fragment>');
  });
}
// unlit paint (road lines, street-name plates): it is not a light, so it darkens at night
function patchDim(material) {
  chain(material, '+dim', (sh) => {
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + HEAD)
      .replace('#include <opaque_fragment>', 'outgoingLight *= uDim;\n#include <opaque_fragment>');
  });
}

// car paint: a clear-coat reflection of the sky and a sharp highlight from the sun
export function patchPaint(material) {
  if (material.userData.look) return;
  material.userData.look = true;
  chain(material, '+paint', (sh) => {
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + HEAD)
      .replace('#include <opaque_fragment>', `
      {
        vec3 Vv = normalize(vViewPosition);
        float fres = pow(1.0 - clamp(dot(normal, Vv), 0.0, 1.0), 4.0);
        vec3 Rw = (vec4(reflect(-Vv, normal), 0.0) * viewMatrix).xyz;
        vec3 env = mix(uHor, uTop, clamp(Rw.y * 1.5, 0.0, 1.0)) * (1.0 - uNightK * 0.7);
        env = mix(vec3(0.05), env, smoothstep(-0.3, 0.05, Rw.y));
        outgoingLight = mix(outgoingLight, env, 0.05 + 0.4 * fres);
        outgoingLight += uKeyCol * (pow(max(dot(Rw, uKeyDir), 0.0), 90.0) * 2.5 + pow(max(dot(Rw, uKeyDir), 0.0), 12.0) * 0.08);
      }
      #include <opaque_fragment>`);
  });
}

// look at the city's meshes (new chunks appear as you move) and give each new one its bake and material patch
export function createCityLook(city) {
  const seen = new WeakSet();
  function patchMaterial(m, geo) {
    if (seen.has(m)) return;
    seen.add(m);
    if (m.isMeshLambertMaterial && m.map && geo.attributes.cell) patchAtlas(m);
    else if (m.isMeshBasicMaterial && m.vertexColors && !m.map && !m.polygonOffset) patchGlow(m);
    else if (m.isMeshBasicMaterial && (m.polygonOffset || m.map)) patchDim(m);
  }
  function update() {
    const list = city.children;
    for (let i = 0; i < list.length; i++) {
      const o = list[i];
      if (!o.isMesh || o.userData.lookDone) continue;
      o.userData.lookDone = true;
      if (o.material.isMeshLambertMaterial && !o.geometry.attributes.shore) bakeAO(o.geometry);
      patchMaterial(o.material, o.geometry);
    }
  }
  update();
  return { update };
}
