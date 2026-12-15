// Lights of the city after dark, all faked (no real lights, so they cost almost nothing):
// pools of light under the street lamps, halos round the lamp heads, car headlights with a beam on the road,
// red tail lights, police light bars. On medium and high one real point light flashes red and blue on the
// surroundings near a police car (and flares orange with explosions).
import * as THREE from 'three';

function radialTexture(stops, size = 64) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const x = cv.getContext('2d'), g = x.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [o, c] of stops) g.addColorStop(o, c);
  x.fillStyle = g; x.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function beamTexture() {
  const cv = document.createElement('canvas');
  cv.width = 64; cv.height = 128;
  const x = cv.getContext('2d');
  for (let y = 0; y < 128; y++) {
    const along = y / 127, spread = 0.18 + along * 0.82;      // narrow at the car, wide far ahead
    const fall = Math.pow(1 - along, 1.4) * Math.min(1, along * 6 + 0.25);
    const g = x.createLinearGradient(0, 0, 64, 0);
    const a = (v) => `rgba(255,255,255,${(v * fall).toFixed(3)})`;
    g.addColorStop(0, a(0)); g.addColorStop(0.5 - spread / 2, a(0)); g.addColorStop(0.5 - spread / 4, a(0.7)); g.addColorStop(0.5, a(1));
    g.addColorStop(0.5 + spread / 4, a(0.7)); g.addColorStop(0.5 + spread / 2, a(0)); g.addColorStop(1, a(0));
    x.fillStyle = g; x.fillRect(0, y, 64, 1);
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function additive(map, count, flat) {
  const geo = new THREE.PlaneGeometry(1, 1);
  if (flat) geo.rotateX(-Math.PI / 2);
  const m = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: true, polygonOffset: flat, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }), count);
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  m.setColorAt(0, new THREE.Color());
  m.instanceColor.setUsage(THREE.DynamicDrawUsage);
  m.frustumCulled = false;
  m.count = 0;
  m.renderOrder = 5;
  return m;
}

export function createNightLights(scene, map) {
  const soft = radialTexture([[0, 'rgba(255,255,255,1)'], [0.35, 'rgba(255,255,255,.45)'], [1, 'rgba(255,255,255,0)']]);
  const halo = radialTexture([[0, 'rgba(255,255,255,1)'], [0.12, 'rgba(255,255,255,.8)'], [0.3, 'rgba(255,255,255,.18)'], [1, 'rgba(255,255,255,0)']]);
  const pools = additive(soft, 220, true), heads = additive(halo, 420, false), beams = additive(beamTexture(), 60, true);
  scene.add(pools, heads, beams);

  // the street lamps' heads, filed in a grid so the near ones are found fast
  const lamps = [], grid = new Map(), G = 60;
  for (const s of map.street || []) {
    if (s.type !== 'lamp') continue;
    const x = s.x + Math.sin(s.yaw) * 1.6, z = s.z + Math.cos(s.yaw) * 1.6;
    const k = Math.floor(x / G) + ',' + Math.floor(z / G);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(lamps.length);
    lamps.push({ x, z, y: 6.7 });
  }
  let near = [], lastScan = -1e9, scanX = 1e9, scanZ = 1e9;
  function scan(px, pz) {
    near = [];
    const r = 150, gx0 = Math.floor((px - r) / G), gx1 = Math.floor((px + r) / G), gz0 = Math.floor((pz - r) / G), gz1 = Math.floor((pz + r) / G);
    for (let gx = gx0; gx <= gx1; gx++) for (let gz = gz0; gz <= gz1; gz++) {
      const list = grid.get(gx + ',' + gz);
      if (list) for (const i of list) { const l = lamps[i], d = Math.hypot(l.x - px, l.z - pz); if (d < r) near.push([d, l]); }
    }
    near.sort((a, b) => a[0] - b[0]);
    if (near.length > 200) near.length = 200;
    scanX = px; scanZ = pz;
  }

  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), pos = new THREE.Vector3(), scl = new THREE.Vector3(), col = new THREE.Color();
  const put = (mesh, i, x, y, z, yaw, sx, sz, r, g, b) => {
    const flat = mesh !== heads;
    e.set(0, yaw, 0); q.setFromEuler(e); pos.set(x, y, z); scl.set(sx, flat ? 1 : sz, flat ? sz : 1);
    m4.compose(pos, q, scl); mesh.setMatrixAt(i, m4); col.setRGB(r, g, b); mesh.setColorAt(i, col);
  };

  // one real light for the police light bars and explosions (only on medium and high)
  const flash = new THREE.PointLight(0xff3020, 0, 26, 1.6);
  let flashOn = false, boomT = -1, boom = null;
  const seen = new Set();
  function useFlash(on) {
    if (on === flashOn) return;
    flashOn = on;
    if (on) scene.add(flash); else scene.remove(flash);
  }

  function update(world, cam, night, now) {
    const p = world.player;
    // street lamps
    if (night > 0.02) {
      if (Math.hypot(p.x - scanX, p.z - scanZ) > 12 || now - lastScan > 2) { scan(p.x, p.z); lastScan = now; }
      let n = 0, h = 0;
      for (const [d, l] of near) {
        const fade = night * (1 - Math.max(0, (d - 90) / 60));
        if (fade <= 0.01) continue;
        if (n < 220) put(pools, n++, l.x, 0.07, l.z, 0, 11, 11, 0.55 * fade, 0.42 * fade, 0.26 * fade);
        if (h < 420) put(heads, h++, l.x, l.y - 0.1, l.z, Math.atan2(cam.position.x - l.x, cam.position.z - l.z), 2.6, 2.6, 1.6 * fade, 1.35 * fade, 0.95 * fade);
      }
      pools.count = n; heads.count = h;
      // vehicles: headlights, tail lights, beams, police bars
      let b = 0;
      for (const v of world.vehicles) {
        if (v.dead || Math.abs(v.x - p.x) > 120 || Math.abs(v.z - p.z) > 120) continue;
        if (!v.driver && v !== p.inVehicle) continue;   // parked cars are dark
        const T = v.T || {}, len = (T.len || 4.2) * 0.5, wid = (T.wid || 1.9) * 0.5, y = (v.y || 0);
        const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw), rx = fz, rz = -fx;
        const two = !(v.type === 'moped' || v.type === 'scooter' || v.type === 'bicycle');
        const ly = y + (v.type === 'bus' ? 1.0 : two ? 0.75 : 1.0);
        const face = (x, z) => Math.atan2(cam.position.x - x, cam.position.z - z);
        for (const s of two ? [-1, 1] : [0]) {
          const hx = v.x + fx * len + rx * s * (wid - 0.3), hz = v.z + fz * len + rz * s * (wid - 0.3);
          if (h < 420) put(heads, h++, hx + fx * 0.1, ly, hz + fz * 0.1, face(hx, hz), 1.5, 1.5, 1.5 * night, 1.4 * night, 1.15 * night);
          const tx = v.x - fx * len + rx * s * (wid - 0.25), tz = v.z - fz * len + rz * s * (wid - 0.25);
          if (h < 420) put(heads, h++, tx - fx * 0.1, ly + 0.05, tz - fz * 0.1, face(tx, tz), 0.9, 0.9, 1.3 * night, 0.06 * night, 0.04 * night);
        }
        if (b < 60 && y < 0.5) put(beams, b++, v.x + fx * (len + 7), 0.08, v.z + fz * (len + 7), v.yaw, two ? 7 : 3.5, 14, 0.5 * night, 0.47 * night, 0.4 * night);
        if ((v.driver === 'cop' || v.driver === 'block') && v.type === 'police') {
          const blue = Math.floor(now * 6) % 2 === 0, top = y + 1.75;
          if (h < 420) put(heads, h++, v.x, top, v.z, face(v.x, v.z), 3.2, 3.2, blue ? 0.15 : 2.2 * night, 0.1, blue ? 2.4 * night : 0.1);
        }
      }
      heads.count = h; beams.count = b;
    } else { pools.count = heads.count = beams.count = 0; }
    for (const m of [pools, heads, beams]) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }

    // the real light: an explosion's flare first, else the nearest flashing police car
    if (flashOn) {
      for (const ex of world.explosions) {
        if (seen.has(ex.id)) continue;
        seen.add(ex.id);
        if (Math.hypot(ex.x - p.x, ex.z - p.z) < 90) { boom = ex; boomT = now; }
      }
      if (seen.size > 200) seen.clear();
      const age = now - boomT;
      if (boom && age < 0.7) {
        flash.position.set(boom.x, (boom.y || 0) + 3, boom.z);
        flash.color.setRGB(1, 0.55, 0.2);
        flash.distance = 40;
        flash.intensity = 150 * (1 - age / 0.7) * (0.4 + night * 0.6);
      } else {
        let best = null, bd = 60;
        for (const v of world.vehicles) {
          if (v.dead || v.type !== 'police' || (v.driver !== 'cop' && v.driver !== 'block')) continue;
          const d = Math.hypot(v.x - p.x, v.z - p.z);
          if (d < bd) { bd = d; best = v; }
        }
        if (best && night > 0.05) {
          const blue = Math.floor(now * 6) % 2 === 0;
          flash.position.set(best.x, (best.y || 0) + 2.4, best.z);
          flash.color.setRGB(blue ? 0.15 : 1, 0.12, blue ? 1 : 0.1);
          flash.distance = 24;
          flash.intensity = 30 * night;
        } else flash.intensity = 0;
      }
    }
  }
  return { update, useFlash };
}
