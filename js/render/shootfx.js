// Shooting you can see: bullet streaks, muzzle flashes that light the street, brass casings, impacts by material
// (sparks on metal, dust on plaster, splinters on wood, splashes in the sea, glass), bullet holes in walls and cars,
// flat tyres, the red aiming line an enemy shows before firing, spilt fuel and its fire, hydrant water columns,
// and the loose street furniture (sim/debris.js) as a couple of instanced meshes. Reads the world, never changes it.
import * as THREE from 'three';
import { BOX } from './models.js';
import { furniture, GEYSER } from '../sim/debris.js';

const TRACERS = 32, HOLES = 160, CARHOLES = 240, TELLS = 8, PUDDLES = 90, BOXES = 900, BALLS = 220, HYDRANTS = 60;
const rnd = (a) => (Math.random() - 0.5) * 2 * a;

// what each loose piece looks like: boxes [w, h, d, x, y, z, colour] around its centre (-1 colour = the piece's own)
const PARTS = {
  lamp: [[0.14, 7.2, 0.14, 0, 0, 0, 0x7d8288], [0.1, 0.08, 1.6, 0, 3.55, 0.8, 0x7d8288], [0.36, 0.2, 0.6, 0, 3.45, 1.6, 0x5a5f66], [0.28, 0.03, 0.5, 0, 3.34, 1.6, 0xfff3c4]],
  tlight: [[0.16, 5.6, 0.16, 0, 0, 0, 0x2d2f33], [0.4, 1.0, 0.34, 0, -0.2, 0.17, 0x1b1c1e], [0.64, 1.2, 0.04, 0, -0.2, 0.36, 0xf2c230], [0.18, 0.18, 0.05, 0, 0.08, 0.38, 0xe53935], [0.18, 0.18, 0.05, 0, -0.48, 0.38, 0x32c45a], [0.1, 0.1, 3, 0, 2.65, 1.5, 0x2d2f33]],
  bin: [[0.56, 0.7, 0.56, 0, 0.1, 0, 0x2f7d3a], [0.08, 0.3, 0.08, 0, -0.35, 0, 0x555555]],
  litter: [[0.18, 0.03, 0.22, 0, 0, 0, 0xf4f1e8]], can: [[0.08, 0.12, 0.08, 0, 0, 0, 0xc0392b]], paper: [[0.4, 0.02, 0.3, 0, 0, 0, 0xf0ede4]],
  bag: [[0.48, 0.46, 0.48, 0, 0, 0, 0x1c1c1c]],
  dumpster: [[1.2, 1.1, 1.5, 0, 0.1, 0, 0x2e7d32], [1.24, 0.08, 1.56, 0, 0.66, 0, 0x1f5f24]],
  bench: [[1.8, 0.06, 0.45, 0, 0, 0.02, 0x9a6a3f], [1.8, 0.35, 0.04, 0, 0.27, -0.24, 0x9a6a3f], [0.08, 0.45, 0.4, -0.75, -0.22, 0, 0x3a3d40], [0.08, 0.45, 0.4, 0.75, -0.22, 0, 0x3a3d40]],
  plank: [[1.8, 0.08, 0.24, 0, 0, 0, 0x9a6a3f]],
  post: [[0.1, 2.5, 0.1, 0, 0, 0, 0xb7bcc2]], roof: [[4.4, 0.15, 1.6, 0, 0, 0, 0xe9ecef]], pole: [[0.08, 2.9, 0.08, 0, 0, 0, 0x8a8f96], [0.64, 0.04, 0.64, 0, 1.3, 0, 0xf2c230]],
  glass: [[0.44, 0.025, 0.36, 0, 0, 0, 0x9fc7d9]],
  chair: [[0.4, 0.05, 0.4, 0, -0.02, 0, -1], [0.4, 0.5, 0.04, 0, 0.23, -0.2, -1], [0.36, 0.45, 0.03, 0, -0.25, 0.15, 0x333333], [0.36, 0.45, 0.03, 0, -0.25, -0.15, 0x333333]],
  table: [[0.8, 0.04, 0.8, 0, 0.35, 0, 0xf2f2ec], [0.1, 0.72, 0.1, 0, 0, 0, 0x444444], [0.5, 0.04, 0.5, 0, -0.35, 0, 0x444444]],
  umbrella: [[0.06, 2.4, 0.06, 0, -0.1, 0, 0xdddddd], [2.3, 0.12, 2.3, 0, 1.05, 0, -1], [1.4, 0.15, 1.4, 0, 1.16, 0, -1]],
  hydrant: [[0.3, 0.6, 0.3, 0, -0.1, 0, 0xc62828], [0.46, 0.1, 0.12, 0, 0.05, 0, 0xc62828]], cap: [[0.3, 0.3, 0.3, 0, 0, 0, 0xc62828], [0.2, 0.08, 0.2, 0, 0.18, 0, 0xd8d8d8]],
  crate: [[0.6, 0.4, 0.44, 0, 0, 0, 0xb08850], [0.5, 0.06, 0.36, 0, 0.21, 0, 0xf29b1d]],
  canopy: [[3, 0.06, 3.2, 0, 0, 0, -1]], stallpost: [[0.1, 2.6, 0.1, 0, 0, 0, 0x555555]], counter: [[1.6, 0.9, 2.8, 0, 0, 0, 0x8b6b45]],
  box: [[0.5, 0.4, 0.5, 0, 0, 0, 0xb98d5a]], rack: [[0.7, 1.2, 0.4, 0, 0, 0, 0x3a6ea5]],
};
const FRUIT = { melon: 0x3f8f3a, orange: 0xf29b1d, tomato: 0xd9362b, apple: 0x9ccf3a, pepper: 0xf2d21d };
const UMB = [0xd94f3d, 0x2f7a4c, 0xf6f1e6, 0x2c62b8, 0xe8a417, 0x8a2f4f], STALL = [0xd94f3d, 0x3d8fd9, 0xe8b23a, 0x4caf6a, 0xf08a4b, 0xffffff];
// what each material throws off when a bullet lands
const IMPACT = { metal: ['spark', 7, 6, 0.1], plaster: ['plaster', 5, 3, 0.09], wood: ['wood', 6, 3.5, 0.1], glass: ['glass', 7, 3, 0.08],
  water: ['water', 9, 2, 0.12], sand: ['sand', 6, 2.5, 0.1], dust: ['dust', 5, 2.5, 0.09], plastic: ['grey', 4, 3, 0.08], cloth: ['paper', 3, 2, 0.08],
  paper: ['paper', 4, 2, 0.08], cardboard: ['paper', 4, 2, 0.08], fruit: ['juice', 6, 2.5, 0.09], flesh: ['blood', 5, 2.5, 0.12] };

export function createShootFx(scene, effects, getVehMesh, sharp) {
  const puff = effects.puff;
  const M = new THREE.Matrix4(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), C = new THREE.Color();
  const M2 = new THREE.Matrix4(), V = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), FWD = new THREE.Vector3(0, 0, 1);
  const inst = (geo, material, n, shadow = false) => {
    const m = new THREE.InstancedMesh(geo, material, n);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.setColorAt(0, C.setHex(0xffffff)); m.instanceColor.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false; m.count = 0; m.castShadow = shadow && sharp; m.receiveShadow = sharp;
    scene.add(m);
    return m;
  };
  const tracerM = inst(BOX, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false, fog: false }), TRACERS);
  const holeM = inst(BOX, new THREE.MeshLambertMaterial({ color: 0xffffff }), HOLES);
  const carHoleM = inst(BOX, new THREE.MeshBasicMaterial({ color: 0xffffff }), CARHOLES);
  const tellM = inst(BOX, new THREE.MeshBasicMaterial({ color: 0xff2a1a, transparent: true, opacity: 0.6, depthWrite: false, fog: false }), TELLS * 2);
  const fuelM = inst(BOX, new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, opacity: 0.75, depthWrite: false }), PUDDLES);
  const boxM = inst(BOX, new THREE.MeshLambertMaterial({ color: 0xffffff }), BOXES, true);
  const ballM = inst(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshLambertMaterial({ color: 0xffffff }), BALLS, true);
  const hydM = inst(BOX, new THREE.MeshLambertMaterial({ color: 0xffffff }), HYDRANTS * 3, true);
  // muzzle flash: a star of two crossed sheets, and one light (always in the scene so the shaders never change)
  const flashGeo = new THREE.PlaneGeometry(1, 1);
  const flashMat = new THREE.MeshBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false });
  const flashes = [];
  for (let i = 0; i < 6; i++) {
    const g = new THREE.Group(), a = new THREE.Mesh(flashGeo, flashMat), b = new THREE.Mesh(flashGeo, flashMat), c = new THREE.Mesh(flashGeo, flashMat);
    b.rotation.z = Math.PI / 2; c.rotation.y = Math.PI / 2;
    g.add(a, b, c); g.visible = false; scene.add(g); flashes.push({ g, t: 9 });
  }
  let flashNext = 0;
  const light = new THREE.PointLight(0xffc060, 0, 14, 1.8);
  scene.add(light);
  let lightT = 9;
  // water from a broken hydrant
  const colGeo = new THREE.CylinderGeometry(0.3, 0.6, 1, 8, 1, true).translate(0, 0.5, 0);
  const cols = [];
  for (let i = 0; i < 4; i++) {
    const m = new THREE.Mesh(colGeo, new THREE.MeshBasicMaterial({ color: 0xeaf6ff, transparent: true, opacity: 0.72, depthWrite: false }));
    m.visible = false; scene.add(m); cols.push(m);
  }
  // an enemy grenade on the ground: a red ring that pulses where it will go off
  const ringGeo = new THREE.RingGeometry(0.85, 1, 28).rotateX(-Math.PI / 2);
  const nadeRings = [];
  for (let i = 0; i < 3; i++) {
    const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xff2a1a, transparent: true, opacity: 0.8, depthWrite: false, fog: false }));
    m.visible = false; m.renderOrder = 3; scene.add(m); nadeRings.push(m);
  }
  const holes = [];
  let holeNext = 0;
  const seenShot = new WeakSet();

  // where the player's gun barrel is
  function muzzleOf(p, yaw, pitch) {
    const s = Math.sin(yaw), c = Math.cos(yaw), y = (p.inVehicle ? (p.inVehicle.y || 0) + 1.35 : (p.y || 0) + 1.38);
    return [p.x + s * 0.75 - c * 0.22, y + Math.sin(pitch) * 0.6, p.z + c * 0.75 + s * 0.22];
  }
  function flashAt(x, y, z, yaw, size) {
    const f = flashes[flashNext++ % flashes.length];
    f.t = 0; f.g.visible = true; f.g.position.set(x, y, z); f.g.rotation.set(0, yaw, Math.random() * 3); f.size = size;
    light.position.set(x, y + 0.2, z); lightT = 0; light.userData.max = size * 2.2;
  }

  function onEvent(ev, world, now, p, nearP) {
    switch (ev.type) {
      case 'shot': case 'shotgun': {
        if (Math.hypot(ev.x - p.x, ev.z - p.z) > 1) break;
        const yaw = ev.yaw ?? world.camYaw, pitch = ev.pitch ?? (p.aimPitch || 0), m = muzzleOf(p, yaw, pitch);
        const big = ev.type === 'shotgun' ? 1.5 : ev.w === 'minigun' ? 0.9 : ev.w === 'smg' ? 0.8 : ev.w === 'rifle' ? 1.1 : 1;
        flashAt(m[0], m[1], m[2], yaw, big);
        // brass out of the right side
        const s = Math.sin(yaw), c = Math.cos(yaw);
        puff('brass', m[0] - s * 0.4, m[1] + 0.05, m[2] - c * 0.4, -c * (2 + Math.random()) + rnd(0.6), 2 + Math.random() * 1.5, s * (2 + Math.random()) + rnd(0.6), 0.9, 0.05);
        if (ev.type === 'shotgun') for (let i = 0; i < 4; i++) puff('grey', m[0], m[1], m[2], s * 3 + rnd(1), 0.5, c * 3 + rnd(1), 0.6, 0.25);
        break;
      }
      case 'copshot': {
        const who = world.peds.find((q) => q.id === ev.by) || world.vehicles.find((v) => v.id === ev.by);
        const x = who ? who.x : ev.x, z = who ? who.z : ev.z, yaw = Math.atan2(p.x - x, p.z - z);
        flashAt(x + Math.sin(yaw) * 0.6, who && who.T ? 1.4 : 1.35, z + Math.cos(yaw) * 0.6, yaw, 0.8);
        break;
      }
      case 'impact': {
        if (!nearP) break;
        const fx = IMPACT[ev.mat] || IMPACT.dust, y = Math.max(0.05, ev.y);
        // the bits fly back off the surface
        let nx = -(ev.dx || 0), ny = -(ev.dy || 0), nz = -(ev.dz || 0);
        if (ev.nx !== undefined) { nx = ev.nx; nz = ev.nz; ny = 0.2; }
        if (ev.kind === 'ground' || ev.kind === 'water') { ny = 1; nx *= 0.3; nz *= 0.3; }
        const [kind, n, sp, sz] = fx;
        for (let i = 0; i < n; i++) puff(kind, ev.x, y, ev.z, nx * sp + rnd(sp * 0.6), ny * sp + Math.random() * sp * (ev.mat === 'water' ? 2 : 0.8), nz * sp + rnd(sp * 0.6), 0.3 + Math.random() * 0.4, sz);
        if (ev.mat === 'plaster' || ev.mat === 'dust' || ev.mat === 'sand') puff('dust', ev.x + nx * 0.1, y, ev.z + nz * 0.1, nx * 0.8, 0.6, nz * 0.8, 0.9, 0.35);
        if (ev.mat === 'metal' && Math.random() < 0.5) puff('hot', ev.x, y, ev.z, nx * 2, 1, nz * 2, 0.08, 0.15);
        if (ev.kind === 'wall' && ev.mat !== 'glass') {
          const k = holeNext++ % HOLES;
          holes[k] = { x: ev.x + ev.nx * 0.012, y, z: ev.z + ev.nz * 0.012, yaw: Math.atan2(ev.nx, ev.nz), t: now, s: ev.w === 'shotgun' ? 0.06 : 0.09 };
        }
        break;
      }
      case 'whiz': {
        // a warning shot lands beside you: a kick of dust (and you hear it crack past)
        if (ev.mx !== undefined) for (let i = 0; i < 4; i++) puff('dust', ev.mx, 0.1, ev.mz, rnd(1), 1 + Math.random() * 1.5, rnd(1), 0.5, 0.12);
        break;
      }
      case 'bullethit': {
        if (!nearP) break;
        const n = ev.zone === 'head' ? 12 : ev.w === 'minigun' || ev.w === 'smg' ? 4 : 6;
        for (let i = 0; i < n; i++) puff('blood', ev.x, ev.y, ev.z, ev.ux * 3 + rnd(1.5), 0.5 + Math.random() * 2, ev.uz * 3 + rnd(1.5), 0.5, ev.zone === 'head' ? 0.13 : 0.11);
        break;
      }
      case 'sparks': for (let i = 0; i < 14; i++) puff('spark', ev.x, (ev.y || 0.3) + Math.random() * 0.4, ev.z, rnd(5), 2 + Math.random() * 5, rnd(5), 0.4 + Math.random() * 0.3, 0.09); break;
      case 'furnbreak': {
        const kind = ev.mat === 'glass' ? 'glass' : ev.mat === 'wood' ? 'wood' : ev.mat === 'metal' ? 'spark' : 'grey';
        for (let i = 0; i < 8; i++) puff(kind, ev.x, 0.3 + Math.random(), ev.z, rnd(4), 2 + Math.random() * 4, rnd(4), 0.6, 0.1);
        puff('dust', ev.x, 0.2, ev.z, rnd(1), 0.6, rnd(1), 1, 0.5);
        break;
      }
      case 'furnglass': for (let i = 0; i < 16; i++) puff('glass', ev.x + rnd(1.6), (ev.y || 1.2) + rnd(0.8), ev.z + rnd(1.6), rnd(3), 1 + Math.random() * 2, rnd(3), 0.8, 0.09); break;
      case 'glass': if (ev.id !== undefined && nearP) for (let i = 0; i < 10; i++) puff('glass', ev.x, ev.y || 1.2, ev.z, rnd(3), 1 + Math.random() * 2, rnd(3), 0.7, 0.07); break;
      case 'squash': {
        for (let i = 0; i < 10; i++) puff(ev.kind === 'melon' ? 'melon' : 'juice', ev.x, 0.2, ev.z, rnd(4), 1 + Math.random() * 3, rnd(4), 0.6, 0.12);
        effects.mark(ev.x, ev.z, 0.7, 0.5, Math.random() * 3, ev.kind === 'melon' ? 0xc0304a : 0xd06a1a, now, 40);
        break;
      }
      case 'tyre': for (let i = 0; i < 6; i++) puff('dark', ev.x, 0.4, ev.z, rnd(2), 1 + Math.random(), rnd(2), 0.7, 0.18); break;
      case 'leak': for (let i = 0; i < 4; i++) puff('dark', ev.x, 0.4, ev.z, rnd(1), -1, rnd(1), 0.5, 0.08); break;
      default:
    }
  }

  function setBox(mesh, i, px, py, pz, q, sx, sy, sz, hex) {
    M.compose(P.set(px, py, pz), q, S.set(sx, sy, sz));
    mesh.setMatrixAt(i, M); mesh.setColorAt(i, C.setHex(hex));
  }

  let hydT = 0, hydList = [];
  function update(world, now, dt, nearFn) {
    const p = world.player;
    for (const ev of world.events) onEvent(ev, world, now, p, nearFn(ev, 90));

    // bullet streaks: a short bright dash racing along each shot
    let n = 0;
    for (let i = world.shots.length - 1; i >= 0 && n < TRACERS; i--) {
      const s = world.shots[i], age = now - s.t;
      const ay = s.ay ?? s.fromY ?? 1.3, by = s.by ?? 1.3;
      const dx = s.bx - s.ax, dy = by - ay, dz = s.bz - s.az, len = Math.hypot(dx, dy, dz);
      if (len < 0.5 || age < 0 || age > 0.12) continue;
      const dur = Math.max(0.035, len / 320), k0 = Math.min(1, age / dur), dash = Math.min(len, 4.5) / len;
      if (k0 >= 1 && age > dur + 0.02) continue;
      const k1 = Math.max(0, k0 - dash), km = (k0 + k1) / 2, L = Math.max(0.3, (k0 - k1) * len);
      V.set(dx, dy, dz).normalize(); Q.setFromUnitVectors(FWD, V);
      setBox(tracerM, n++, s.ax + dx * km, ay + dy * km, s.az + dz * km, Q, 0.035, 0.035, L, s.enemy ? 0xff7a4a : 0xfff0a0);
    }
    tracerM.count = n; tracerM.instanceMatrix.needsUpdate = true; tracerM.instanceColor.needsUpdate = true;

    // flashes and their light
    for (const f of flashes) {
      if (f.t > 0.06) { f.g.visible = false; continue; }
      f.t += dt; f.g.scale.setScalar(f.size * (0.25 + Math.random() * 0.2)); f.g.rotation.z += 1;
    }
    lightT += dt;
    light.intensity = lightT < 0.06 ? (light.userData.max || 2) * 25 * (1 - lightT / 0.06) : 0;

    // holes in the walls (they fade after a minute)
    n = 0;
    for (const h of holes) {
      if (!h || now - h.t > 60 || Math.abs(h.x - p.x) > 90 || Math.abs(h.z - p.z) > 90) continue;
      Q.setFromAxisAngle(UP, h.yaw);
      setBox(holeM, n++, h.x, h.y, h.z, Q, h.s, h.s, 0.02, 0x1c1a18);
    }
    holeM.count = n; holeM.instanceMatrix.needsUpdate = true; holeM.instanceColor.needsUpdate = true;

    // holes in cars, flat tyres
    n = 0;
    for (const v of world.vehicles) {
      if (!v.holes && !v.flat) continue;
      const o = getVehMesh(v.id);
      if (!o || !o.visible) continue;
      if (v.flat && o.userData.wheels) o.userData.wheels.forEach((w, i) => { const b = w.userData.size ?? (w.userData.size = w.scale.y), f = (v.flat[i] ? 0.7 : 1) * b; if (w.scale.y !== f) { w.scale.y = f; w.scale.z = f; } });   // (relative to the wheel's own size: the real car models' wheels are scaled)
      if (!v.holes) continue;
      o.updateMatrixWorld();
      for (const h of v.holes) {
        if (n >= CARHOLES) break;
        // a ring of bare bright metal round a black hole
        const ax = h[3];
        for (const [k, sz, col] of [[1.008, 0.11, 0xc9cdd2], [1.02, 0.06, 0x0c0c0c]]) {
          if (n >= CARHOLES) break;
          M2.compose(P.set(h[0] * (ax === 0 ? k : 1), h[1] * (ax === 1 ? k : 1), h[2] * (ax === 2 ? k : 1)), Q.identity(), S.set(ax === 0 ? 0.004 : sz, ax === 1 ? 0.004 : sz, ax === 2 ? 0.004 : sz));
          M.multiplyMatrices(o.matrixWorld, M2);
          carHoleM.setMatrixAt(n, M); carHoleM.setColorAt(n++, C.setHex(col));
        }
      }
    }
    carHoleM.count = n; carHoleM.instanceMatrix.needsUpdate = true; if (carHoleM.instanceColor) carHoleM.instanceColor.needsUpdate = true;

    // the tell: a red aiming line from an enemy who is about to fire, and a glint at the gun
    n = 0;
    const tell = (x, y, z, from, until) => {
      if (n >= TELLS * 2) return;
      const tx = p.x, ty = (p.inVehicle ? 1 : (p.y || 0) + 1.2), tz = p.z;
      const dx = tx - x, dy = ty - y, dz = tz - z, len = Math.hypot(dx, dy, dz);
      if (len < 1 || len > 60) return;
      const k = Math.min(1, (now - from) / Math.max(0.1, until - from));
      V.set(dx, dy, dz).normalize(); Q.setFromUnitVectors(FWD, V);
      const L = len * (0.35 + 0.6 * k);
      setBox(tellM, n++, x + V.x * L / 2, y + V.y * L / 2, z + V.z * L / 2, Q, 0.025 + 0.02 * k, 0.025 + 0.02 * k, L, 0xff2a1a);
      Q.identity();
      const g = 0.18 + 0.25 * k * (0.7 + 0.3 * Math.sin(now * 40));
      setBox(tellM, n++, x + V.x * 0.5, y, z + V.z * 0.5, Q, g, g, g, 0xffe0c0);
    };
    for (const e of world.peds) if (e.tellT && e.tellT > now && e.state !== 'dead' && nearFn(e, 70)) tell(e.x, (e.y || 0) + 1.35, e.z, e.tellFrom ?? now - 0.5, e.tellT);
    for (const v of world.vehicles) if (v.tellT && v.tellT > now && !v.dead && nearFn(v, 70)) tell(v.x, (v.y || 0) + 1.45, v.z, v.tellFrom ?? now - 0.5, v.tellT);
    tellM.count = n; tellM.instanceMatrix.needsUpdate = true; tellM.instanceColor.needsUpdate = true;

    // enemy grenades on the ground: a pulsing red ring the size of the blast
    let nr = 0;
    for (const g of world.projectiles) {
      if (!g.enemy || nr >= nadeRings.length) continue;
      const m = nadeRings[nr++], landed = g.t >= 1;
      const x = landed ? g.x : g.tx ?? g.x, z = landed ? g.z : g.tz ?? g.z;
      m.visible = true; m.position.set(x, 0.06, z);
      m.scale.setScalar(6 * (landed ? 1 : 0.6) * (0.92 + 0.08 * Math.sin(now * 18)));
      m.material.opacity = landed ? 0.55 + 0.35 * (Math.sin(now * 20) > 0 ? 1 : 0) : 0.35;
    }
    for (let i = nr; i < nadeRings.length; i++) nadeRings[i].visible = false;

    // spilt fuel: dark rainbow puddles; burning ones are fire
    n = 0;
    for (const f of world.fuel || []) {
      if (!nearFn(f, 100) || n >= PUDDLES) continue;
      Q.setFromAxisAngle(UP, f.id);
      setBox(fuelM, n++, f.x, 0.035, f.z, Q, 0.9, 0.01, 0.7, f.burnT !== null ? 0x2a1608 : 0x24262e);
      if (f.burnT !== null && Math.random() < 0.6) puff(Math.random() < 0.5 ? 'fire' : 'hot', f.x + rnd(0.3), 0.15, f.z + rnd(0.3), rnd(0.3), 1.5 + Math.random() * 1.5, rnd(0.3), 0.45, 0.35);
    }
    fuelM.count = n; fuelM.instanceMatrix.needsUpdate = true; fuelM.instanceColor.needsUpdate = true;

    // hydrant water columns
    const gs = world.geysers || [];
    cols.forEach((m, i) => {
      const g = gs[i];
      if (!g || !nearFn(g, 150)) { m.visible = false; return; }
      const left = g.until - now, h = GEYSER.height * Math.min(1, (now - g.t0) * 4) * Math.min(1, left / 3) * (0.9 + 0.1 * Math.sin(now * 13));
      m.visible = h > 0.2; m.position.set(g.x, 0, g.z); m.scale.set(1 + 0.1 * Math.sin(now * 17), h, 1 + 0.1 * Math.cos(now * 15));
      for (let k = 0; k < 3; k++) puff('water', g.x + rnd(0.3), h * (0.6 + Math.random() * 0.4), g.z + rnd(0.3), rnd(3), 1 + Math.random() * 3, rnd(3), 0.9, 0.16);
      if (Math.random() < 0.5) puff('water', g.x + rnd(1.5), 0.1, g.z + rnd(1.5), rnd(1), 0.5, rnd(1), 0.5, 0.2);
    });

    // loose furniture and fruit
    let nb = 0, ns = 0;
    for (const b of world.debris || []) {
      if (!nearFn(b, 140)) continue;
      Q.set(b.q[0], b.q[1], b.q[2], b.q[3]);
      if (b.r) {
        if (ns >= BALLS) continue;
        const vr = b.r * 1.5; M.compose(P.set(b.x, Math.max(b.y, vr * 0.8), b.z), Q, S.set(vr, b.kind === 'melon' ? vr * 0.85 : vr, vr));
        ballM.setMatrixAt(ns, M); ballM.setColorAt(ns++, C.setHex(FRUIT[b.kind] || 0xffffff));
        continue;
      }
      const parts = PARTS[b.kind] || PARTS.box;
      const own = b.kind === 'umbrella' ? UMB[(b.col || 0) % 6] : b.kind === 'canopy' ? STALL[(b.col || 0) % 6] : b.kind === 'chair' ? 0x6b4a2f : b.col || 0x888888;
      M2.compose(P.set(b.x, b.y, b.z), Q, S.set(1, 1, 1));
      for (const q of parts) {
        if (nb >= BOXES) break;
        M.makeScale(q[0], q[1], q[2]); M.setPosition(q[3], q[4], q[5]);
        M.premultiply(M2);
        boxM.setMatrixAt(nb, M); boxM.setColorAt(nb++, C.setHex(q[6] < 0 ? own : q[6]));
      }
    }
    boxM.count = nb; boxM.instanceMatrix.needsUpdate = true; boxM.instanceColor.needsUpdate = true;
    ballM.count = ns; ballM.instanceMatrix.needsUpdate = true; ballM.instanceColor.needsUpdate = true;

    // standing fire hydrants made up here when the map has none of its own (the city draws real ones)
    hydT -= dt;
    if (hydT <= 0) {
      hydT = 0.5;
      hydList = [];
      for (const f of furniture(world).all) if (f.type === 'hydrant' && !f.broken && f.src && (f.src.made || !f.src.type) && Math.abs(f.x - p.x) < 110 && Math.abs(f.z - p.z) < 110) { hydList.push(f); if (hydList.length >= HYDRANTS) break; }
    }
    n = 0; Q.identity();
    for (const f of hydList) {
      if (f.broken) continue;
      setBox(hydM, n++, f.x, 0.3, f.z, Q, 0.3, 0.6, 0.3, 0xc62828);
      setBox(hydM, n++, f.x, 0.42, f.z, Q, 0.5, 0.1, 0.12, 0xc62828);
      setBox(hydM, n++, f.x, 0.66, f.z, Q, 0.22, 0.12, 0.22, 0xd8d8d8);
    }
    hydM.count = n; hydM.instanceMatrix.needsUpdate = true; hydM.instanceColor.needsUpdate = true;
  }

  // the player holds the gun up at the aim (aiming, or just fired), both hands on the long ones
  function posePlayer(mesh, p, now) {
    const u = mesh.userData;
    if (!u.armR) return;
    if (u.aimZ) { u.armL.rotation.z = 0; u.aimZ = false; }
    if (p.inVehicle || p.dead || p.downT > 0) return;
    const gun = ['pistol', 'smg', 'rifle', 'shotgun', 'minigun', 'flame', 'rocket'].includes(p.weapon);
    // up at the aim: aiming, just fired, or facing a locked enemy (p.faceYaw)
    if (!gun || !(p.aiming || Number.isFinite(p.faceYaw) || now - (p.fireT ?? -9) < 0.9)) return;
    const pitch = (p.lock && !p.aiming ? p.lock.pitch : (p.aimPitch || 0)) + (p.recoilP || 0) * 0.8;
    u.armR.rotation.x = -Math.PI / 2 - pitch;
    if (p.weapon !== 'pistol' || p.aiming) { u.armL.rotation.x = -Math.PI / 2 - pitch + 0.15; u.armL.rotation.z = -0.45; }
    if (p.weapon === 'rocket') u.armR.rotation.x = -Math.PI + 0.3;
  }

  return { update, posePlayer };
}
