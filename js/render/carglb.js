// Real low-poly car models (public/models/cars.glb, made offline by .work/cars/tools/build.mjs from free CC0 / CC-BY
// models: see public/models/CREDITS.md). They load in the background after the game starts; until then, or if the file
// cannot be loaded, the cars built in code (render/carmodels.js) are used and nobody notices.
// One model: a body (paint, trim, lamps and a simple inside: seats, dashboard, the driver), see-through tinted glass,
// four wheels that spin and steer, yellow number plates, and a ~500-triangle copy for cars further away (THREE.LOD).
// The paint, broken lamps, scuffed panels and the head / tail / brake lights are vertex colours: one cached colour
// buffer per look, the shapes themselves are shared. Lamps glow through a small patch of the body material
// (colour above 1 = light given off), so they light up at night and when braking without real lights.
import * as THREE from 'three';
import { wheelGeometry, plateMaterial, GLASS_MAT, GLASS_CRACKED } from './carmodels.js';
import { LOOK } from './citylook.js';

import { REAL, BIKES, realKey, pickModel as pick, fitScale } from './carfit.js';
export { REAL, realKey, fitScale };
export const pickModel = (key, id) => pick(key, id, (m) => !!models && !!models[m]);

let models = null, state = 'idle', version = 0;
export const carModelsVersion = () => version;
export const carModelsState = () => state;
// start loading (once); the game goes on with the built-in cars meanwhile
export function loadCarModels(delayMs = 1500) {
  if (state !== 'idle' || typeof window === 'undefined') return;
  if (/[?&]cars=(0|proc|box)\b/.test(window.location?.search || '')) { state = 'off'; return; }   // (?cars=0: the built-in cars only, for comparing)
  state = 'waiting';
  setTimeout(() => {
    state = 'loading';
    import('../../vendor/addons/GLTFLoader.js')
      .then(({ GLTFLoader }) => new GLTFLoader().loadAsync(new URL('../../models/cars.glb', import.meta.url).href))
      .then((gltf) => new Promise((done, fail) => {
        // one model per task, so the moment the file arrives is not one long freeze (each takes a few ms)
        const work = prepare(gltf);
        const next = () => { try { const r = work.next(); if (r.done) done(r.value); else setTimeout(next, 0); } catch (e) { fail(e); } };
        next();
      }))
      .then((m) => { models = m; state = 'ready'; version++; })
      .catch((e) => { state = 'failed'; console.warn('[cars] using the built-in cars:', e && e.message); });
  }, delayMs);
}

// ---- the body material: Lambert with vertex colours, and colours above 1 given off as light (lamps) ----
// (the colours are stored as bytes, a quarter of their value, so they can go up to 4)
export const CARMAT = new THREE.MeshLambertMaterial({ vertexColors: true });
CARMAT.onBeforeCompile = (sh) => {
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <color_fragment>', '#if defined( USE_COLOR )\n diffuseColor.rgb *= min( vColor * 4.0, vec3( 1.0 ) );\n#endif')
    .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n#if defined( USE_COLOR )\n totalEmissiveRadiance += max( vColor * 4.0 - 1.0, 0.0 );\n#endif');
};
CARMAT.customProgramCacheKey = () => 'carglow';

// the inside, in the model's own metres: seats, dashboard, wheel, the driver; a dark floor so the road never shows through
const SEAT = 0x2b2c30, DASH = 0x1a1b1d, SKIN = [0xf1c9a5, 0xd9a577, 0xb07a4f, 0x7a4f30], HAIR = [0x1f1a16, 0x3a2a1c, 0x101010, 0x8a6a4a];
function interiorBoxes(info) {
  const c = info.cabin, b = info.belt, w = Math.min(c.w, info.wid) * 0.5, dx = w * 0.45, z1 = c.z1;
  const out = [];
  const seatY = Math.max(0.35, b - 0.42), headTop = Math.min(info.roof - 0.1, b + 0.55);
  out.push(['floor', DASH, w * 1.8, 0.06, Math.max(0.5, z1 - c.z0 - 0.2), 0, seatY - 0.05, (z1 + c.z0) / 2]);
  out.push(['dash', DASH, w * 1.8, 0.2, 0.35, 0, b - 0.02, z1 - 0.32]);
  out.push(['dash', DASH, 0.32, 0.32, 0.05, dx, b + 0.05, z1 - 0.55]);   // the steering wheel, on the left
  for (const sx of [-1, 1]) {
    out.push(['seat', SEAT, 0.46, 0.14, 0.5, sx * dx, seatY + 0.07, z1 - 1.05]);
    out.push(['seat', SEAT, 0.46, Math.max(0.3, headTop - seatY - 0.2), 0.12, sx * dx, (seatY + headTop - 0.2) / 2 + 0.05, z1 - 1.32]);
  }
  if (z1 - 2.1 > c.z0 - 0.1 && info.len < 5) out.push(['seat', SEAT, w * 1.6, Math.max(0.3, headTop - seatY - 0.25), 0.14, 0, (seatY + headTop - 0.25) / 2 + 0.05, z1 - 2.05]);
  // the driver: a head with hair, shoulders
  out.push(['skin', 0, 0.19, 0.23, 0.21, dx, headTop - 0.17, z1 - 1.12], ['hair', 0, 0.2, 0.07, 0.22, dx, headTop - 0.04, z1 - 1.15]);
  out.push(['shirt', 0x445566, 0.44, 0.2, 0.24, dx, headTop - 0.38, z1 - 1.16]);
  return out;
}

// read the models out of the loaded file and add the inside to each body (a generator: one model per step)
function* prepare(gltf) {
  const out = {};
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return;
    const name = o.userData.name || o.name, i = name.lastIndexOf('_'), key = name.slice(0, i), part = name.slice(i + 1);
    (out[key] = out[key] || {})[part] = o.geometry;
    if (part === 'body0') out[key].info = o.userData;
  });
  const BOX = new THREE.BoxGeometry(1, 1, 1).toNonIndexed();
  for (const key of Object.keys(out)) {
    const m = out[key];
    if (!m.body0 || !m.info || !m.info.mats) { delete out[key]; continue; }
    const info = m.info;
    const mats = info.mats.map((q) => ({ role: q.role, color: new THREE.Color(q.color) }));
    const P = m.body0.attributes.position, N = m.body0.attributes.normal, M = m.body0.attributes._mat;
    const pos = Array.from(P.array), nor = Array.from(N.array), mat = Array.from(M.array);
    const bp = BOX.attributes.position, bn = BOX.attributes.normal, mx = new THREE.Matrix4(), v = new THREE.Vector3();
    for (const [role, color, w, h, d, x, y, z] of info.len < 5 && !info.bike ? interiorBoxes(info) : []) {
      let id = mats.findIndex((q) => q.role === role && (role === 'skin' || role === 'hair' || q.color.getHex() === new THREE.Color(color).getHex()));
      if (id < 0) { id = mats.length; mats.push({ role, color: new THREE.Color(color) }); }
      mx.makeScale(w, h, d).setPosition(x, y, z);
      for (let k = 0; k < bp.count; k++) {
        v.fromBufferAttribute(bp, k).applyMatrix4(mx); pos.push(v.x, v.y, v.z);
        nor.push(bn.getX(k), bn.getY(k), bn.getZ(k)); mat.push(id);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.computeBoundingSphere();
    m.base = { geo: g, mat: Uint8Array.from(mat) };
    if (m.body1) {
      m.body1.computeBoundingSphere();
      m.far = { geo: m.body1, mat: Uint8Array.from(m.body1.attributes._mat.array) };
    }
    if (m.glass) m.glass.computeBoundingSphere();
    m.mats = mats;
    m.wheel = wheelGeometry(Math.round(info.wheel.r * 100) / 100, Math.round(info.wheel.w * 100) / 100, 0xaeb3b9);
    yield;
  }
  return out;
}

// ---- colours ----
const LAMP = new THREE.Color(0xfff6dc), TAIL = new THREE.Color(0xa8141a), DEAD_LAMP = new THREE.Color(0x3c3b36), DEAD_TAIL = new THREE.Color(0x3a1414);
const SCUFF = new THREE.Color(0x4a4c4e), _c = new THREE.Color(), _p = new THREE.Color();
const looks = new Map();
// lamps: 0 off (parked), 1 on in daylight, 2 on at night, +2 braking
function colours(m, which, paint, dirt, dkey, lamps, seed, paint2 = null) {
  const key = [which, paint, paint2, dirt, dkey, lamps, seed % 4].join('|');
  const src = which === 'far' ? m.far : m.base;
  const cache = m.looks || (m.looks = new Map());
  let geo = cache.get(key);
  if (geo) return geo;
  const P = src.geo.attributes.position, n = P.count, col = new Uint8Array(n * 3);
  const f = +(dkey[0] || 0), r = +(dkey[1] || 0), half = m.info.len / 2;
  _p.setHex(paint).multiplyScalar(1 - dirt * 0.07);
  const night = lamps === 2 || lamps === 4, brake = lamps >= 3, on = lamps > 0;
  for (let i = 0; i < n; i++) {
    const q = m.mats[src.mat[i]];
    switch (q.role) {
      case 'paint': _c.copy(_p); break;
      case 'paint2': if (paint2 !== null) _c.setHex(paint2); else _c.copy(_p).multiplyScalar(0.82); break;
      case 'head': _c.copy(f >= 1 ? DEAD_LAMP : LAMP); if (on && f < 1) _c.addScalar(night ? 1.6 : 0.25); break;
      case 'tail': _c.copy(r >= 1 ? DEAD_TAIL : TAIL); if (on && r < 1) _c.r += brake ? 2.6 : night ? 0.9 : 0; break;
      case 'glass': _c.setHex(0x1d2a36); break;
      case 'skin': _c.setHex(SKIN[seed % 4]); break;
      case 'hair': _c.setHex(HAIR[(seed >> 2) % 4]); break;
      default: _c.copy(q.color);
    }
    // knocked panels: darker, then bare and scuffed, at the end that was hit
    if (q.role === 'paint' || q.role === 'paint2') {
      const z = P.getZ(i), hit = z > half - 0.95 ? f : z < -half + 0.95 ? r : 0;
      if (hit >= 2) _c.lerp(SCUFF, hit >= 3 ? 0.55 : 0.3);
    }
    col[i * 3] = Math.min(255, Math.round(_c.r * 63.75)); col[i * 3 + 1] = Math.min(255, Math.round(_c.g * 63.75)); col[i * 3 + 2] = Math.min(255, Math.round(_c.b * 63.75));
  }
  geo = new THREE.BufferGeometry();
  geo.setAttribute('position', src.geo.attributes.position);
  geo.setAttribute('normal', src.geo.attributes.normal);
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3, true));
  geo.boundingSphere = src.geo.boundingSphere;
  if (cache.size > 200) cache.clear();
  cache.set(key, geo);
  return geo;
}

// ---- signs and liveries (canvas pictures, shared) ----
const pics = {};
function pic(name, w, h, paint, lit = false) {
  if (pics[name]) return pics[name];
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  paint(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  pics[name] = lit ? new THREE.MeshBasicMaterial({ map: t, transparent: true }) : new THREE.MeshLambertMaterial({ map: t, transparent: true, alphaTest: 0.05 });
  return pics[name];
}
// the Israeli police side: a blue band with a thin yellow line under it and the word משטרה
const policeSide = (flip) => pic('policeSide' + (flip ? 'L' : 'R'), 512, 64, (x, w, h) => {
  x.fillStyle = '#1d4fb0'; x.fillRect(0, 6, w, 40);
  x.fillStyle = '#f2c417'; x.fillRect(0, 50, w, 8);
  x.fillStyle = '#ffffff'; x.font = 'bold 34px Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.direction = 'rtl';
  x.fillText('משטרה', w * (flip ? 0.4 : 0.6), 27);
});
const taxiSign = () => pic('taxi', 128, 48, (x, w, h) => {
  x.fillStyle = '#f5c518'; x.fillRect(0, 0, w, h);
  x.strokeStyle = '#222'; x.lineWidth = 4; x.strokeRect(2, 2, w - 4, h - 4);
  x.fillStyle = '#111'; x.font = 'bold 30px Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.direction = 'rtl';
  x.fillText('מונית', w / 2, h / 2 + 2);
}, true);
const PLANE = new THREE.PlaneGeometry(1, 1), CUBE = new THREE.BoxGeometry(1, 1, 1);
const plainMats = new Map();
const plain = (c, basic) => { const k = c + (basic ? 'b' : ''); if (!plainMats.has(k)) plainMats.set(k, basic ? new THREE.MeshBasicMaterial({ color: c }) : new THREE.MeshLambertMaterial({ color: c })); return plainMats.get(k); };
function decal(parent, material, w, h, x, y, z, ry) {
  const m = new THREE.Mesh(PLANE, material);
  m.scale.set(w, h, 1); m.position.set(x, y, z); m.rotation.y = ry;
  parent.add(m);
  return m;
}
function block(parent, color, w, h, d, x, y, z, basic = false) {
  const m = new THREE.Mesh(CUBE, plain(color, basic));
  m.scale.set(w, h, d); m.position.set(x, y, z);
  parent.add(m);
  return m;
}

// Build a real car into the vehicle group g (made by render/models.js makeVehicle): its body group (on springs) gets the
// LOD body, the group itself the wheels. Returns false when there is no model for it (then the built-in body is used).
export function makeRealCar(g, v, shape, paint) {
  const key = realKey(v.type, shape), which = pickModel(key, v.id);
  if (!which) return false;
  const m = models[which], info = m.info, u = g.userData, body = u.body, e = REAL[key];
  if (e.paint) paint = e.paint;
  const paint2 = e.paint2 ?? null;
  const { sx, sy, sz, L } = fitScale(info, key, v.T);
  const seed = Math.abs(v.id | 0), dirt = seed % 3;
  const lod = new THREE.LOD();
  lod.scale.set(sx, sy, sz);
  const hi = new THREE.Group(), lo = new THREE.Group();
  const shell = new THREE.Mesh(colours(m, 'base', paint, dirt, '', 0, seed, paint2), CARMAT);
  const glass = new THREE.Mesh(m.glass, GLASS_MAT);
  glass.renderOrder = 1;
  hi.add(shell, glass);
  const far = new THREE.Mesh(m.far ? colours(m, 'far', paint, dirt, '', 0, seed, paint2) : shell.geometry, CARMAT);
  lo.add(far);
  lod.addLevel(hi, 0, 0.08);
  lod.addLevel(lo, v.type === 'police' ? 40 : v.type === 'bus' ? 45 : 30, 0.08);
  body.add(lod);
  for (const o of [shell, far]) o.castShadow = o.receiveShadow = true;
  // plates: front and back, a little proud of the bumper (in the near copy only)
  const pm = plateMaterial(v.id), pw = 0.52 / sx, ph = 0.12 / sy;
  const plates = [decal(hi, pm, pw, ph, 0, info.plateF[0], info.plateF[1] + 0.012 / sz, 0), decal(hi, pm, pw, ph, 0, info.plateR[0], info.plateR[1] - 0.012 / sz, Math.PI)];
  // wheels: the model's track and axles, our own wheel (spins, steers, goes flat)
  u.wheels = []; u.wheelR = info.wheel.r * sy * 2;
  const wr = (sy + sz) / 2;
  for (const z of info.wheel.axles || [info.wheel.zf, info.wheel.zr]) for (const s of [-1, 1]) {
    const w = new THREE.Mesh(m.wheel, CARMAT_WHEEL);
    w.rotation.order = 'YXZ';
    w.scale.set(1, wr, wr);
    w.position.set(s * info.wheel.x * sx, info.wheel.r * wr, z * sz);
    w.userData.front = z === (info.wheel.axles || [info.wheel.zf])[0];
    w.castShadow = true;
    g.add(w); u.wheels.push(w);
  }
  const roofY = info.roof * sy, roofZ = info.roofZ * sz;
  if (v.type === 'taxi') {
    // the yellow roof sign of an Israeli taxi
    block(body, 0xf5c518, 0.62, 0.24, 0.28, 0, roofY + 0.12, roofZ);
    const s = taxiSign();
    decal(body, s, 0.6, 0.22, 0, roofY + 0.12, roofZ + 0.145, 0);
    decal(body, s, 0.6, 0.22, 0, roofY + 0.12, roofZ - 0.145, Math.PI);
  }
  if (v.type === 'police') {
    // blue band and yellow line along both sides with the word, the light bar on the roof
    const st = info.stripe, sl = info.len * 0.6, sz0 = (info.wheel.zf + info.wheel.zr) / 2;
    decal(hi, policeSide(false), sl, 0.32 / sy, st.x + 0.008, st.y, sz0, Math.PI / 2);
    decal(hi, policeSide(true), sl, 0.32 / sy, -st.x - 0.008, st.y, sz0, -Math.PI / 2);
    block(body, 0x2b2b2b, Math.min(1.2, info.roofW * sx * 0.8), 0.06, 0.3, 0, roofY + 0.03, roofZ);
    u.lightA = block(body, 0x2a5bff, 0.5, 0.13, 0.24, -0.27, roofY + 0.12, roofZ, true);
    u.lightB = block(body, 0xff2a2a, 0.5, 0.13, 0.24, 0.27, roofY + 0.12, roofZ, true);
  }
  Object.assign(u, { real: which, realKey: key, lod, shell, glass, farMesh: far, decals: plates, L, paintHex: paint, paint2, dkey: '', lamps: 0, seed, dirt, loft: false });
  // everything on the body stays put on it (the body itself moves on its springs): no matrix work for them every frame
  for (const c of body.children) c.traverse((o) => { o.updateMatrix(); o.matrixAutoUpdate = false; });
  return true;
}
export const CARMAT_WHEEL = new THREE.MeshLambertMaterial({ vertexColors: true });   // (render/wheels.js draws these wheels together)

// a city scooter (the delivery mopeds): the model, two wheels in line, often a delivery box on the back.
// Returns false when the model is not there (the built-in one is drawn).
const BIKE_PAINT = [0xc0392b, 0xf2f2ee, 0x9fd8c8, 0x1f2023, 0x2b4f8a, 0xd8d0b8];
export function makeRealBike(g, v) {
  const m = models && models[BIKES.moped];
  if (!m) return false;
  const info = m.info, u = g.userData, body = u.body, seed = Math.abs(v.id | 0);
  const sz = (v.T.len * 0.95) / info.len, sx = (v.T.wid * 0.9) / info.wid, sy = (sx + sz) / 2;
  const paint = BIKE_PAINT[seed % BIKE_PAINT.length];
  const shell = new THREE.Mesh(colours(m, 'base', paint, 0, '', 0, 0), CARMAT);
  shell.scale.set(sx, sy, sz);
  shell.castShadow = shell.receiveShadow = true;
  body.add(shell);
  if (seed % 3 !== 2) block(body, [0xf08a1e, 0x2a9fd6, 0xe9e4d8][seed % 3 === 0 ? 0 : 1 + (seed >> 2) % 2], 0.44, 0.42, 0.4, 0, info.height * sy * 0.62 + 0.22, -info.len * sz * 0.5 + 0.17);   // the delivery box
  u.wheels = []; u.wheelR = info.wheel.r * sy * 2;
  const geo = wheelGeometry(Math.round(info.wheel.r * sy * 100) / 100, 0.1, 0x9a9da2);
  for (const z of info.wheel.axles) {
    const w = new THREE.Mesh(geo, CARMAT_WHEEL);
    w.rotation.order = 'YXZ'; w.position.set(0, info.wheel.r * sy, z * sz); w.userData.front = z > 0;
    w.castShadow = true;
    g.add(w); u.wheels.push(w);
  }
  Object.assign(u, { real: 'vespa', shell, farMesh: null, paintHex: paint, paint2: null, dkey: '', lamps: 0, seed: 0, dirt: 0 });
  return true;
}

// every frame (render/drive.js through models.js damageBody): damage look, lamps on / braking
export function updateRealCar(g, v, dkey) {
  const u = g.userData, m = models && models[u.real];
  if (!m) return;
  // lights: on when somebody drives it; braking when it slows hard or waits in traffic
  const now = performance.now(), sp = Math.abs(v.speed || 0), dt = Math.max(0.008, (now - (u.lastT || now - 16)) / 1000);
  const decel = ((u.lastSp ?? sp) - sp) / dt;   // m/s each second
  u.lastSp = sp; u.lastT = now;
  const driven = !!v.driver;
  if (driven && ((decel > 4.5 && sp > 0.5) || (sp < 0.4 && v.driver === 'ai'))) u.brakeUntil = now + 300;
  const night = (LOOK.uNightK?.value || 0) > 0.3;
  const lamps = !driven ? 0 : (night ? 2 : 1) + (now < (u.brakeUntil || 0) ? 2 : 0);
  if (dkey === u.dkey && lamps === u.lamps) return;
  const glassChange = dkey.includes('g') !== (u.dkey || '').includes('g') || u.dkey === undefined;
  const farChange = dkey !== u.dkey;
  u.dkey = dkey; u.lamps = lamps;
  u.shell.geometry = colours(m, 'base', u.paintHex, u.dirt, dkey, lamps, u.seed, u.paint2);
  if (farChange && m.far && u.farMesh) u.farMesh.geometry = colours(m, 'far', u.paintHex, u.dirt, dkey, 0, u.seed, u.paint2);
  if (glassChange && u.glass) u.glass.material = dkey.includes('g') ? GLASS_CRACKED : GLASS_MAT;
}
