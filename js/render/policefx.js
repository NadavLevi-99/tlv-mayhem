// Police extras in 3D. The helicopter's searchlight at night: a pale cone from the helicopter to a bright pool on
// the ground that follows you while they see you (sim/heli.js h.spot). Spike strips across the road (sim/setpiece.js
// world.spikes) with flashing warning beacons at their ends. And the TAKEDOWN camera: for about a second after you
// wreck a police car the camera cuts to a low side view of the wreck (applyCam, after the normal camera).
// A few meshes made once; nothing per frame when nothing is happening.
import * as THREE from 'three';
import { sample } from './daynight.js';

const MAX_STRIPS = 3;
export const CUT_MS = 1000;   // how long the takedown camera holds (real time)

export function createPoliceFx(scene) {
  const coneGeo = new THREE.CylinderGeometry(0.35, 5, 1, 16, 1, true);
  coneGeo.translate(0, -0.5, 0);   // from the top down
  const cone = new THREE.Mesh(coneGeo, new THREE.MeshBasicMaterial({ color: 0xe8f0ff, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide, fog: false, blending: THREE.AdditiveBlending }));
  const pool = new THREE.Mesh(new THREE.CircleGeometry(5.5, 24), new THREE.MeshBasicMaterial({ color: 0xf2f6ff, transparent: true, opacity: 0.32, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
  pool.rotation.x = -Math.PI / 2;
  cone.visible = pool.visible = false;
  cone.frustumCulled = pool.frustumCulled = false;
  scene.add(cone, pool);
  const up = new THREE.Vector3(0, 1, 0), dir = new THREE.Vector3();

  // spike strips: a dark band with a row of metal teeth, and a beacon at each end (instanced: a few draw calls)
  const band = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.05, 0.42), new THREE.MeshLambertMaterial({ color: 0x1c1c1c }), MAX_STRIPS);
  const teethGeo = new THREE.ConeGeometry(0.06, 0.16, 4); teethGeo.translate(0, 0.1, 0);
  const TEETH = 24;
  const teeth = new THREE.InstancedMesh(teethGeo, new THREE.MeshLambertMaterial({ color: 0xc9ced6 }), MAX_STRIPS * TEETH);
  const beaconGeo = new THREE.CylinderGeometry(0.12, 0.2, 0.9, 8); beaconGeo.translate(0, 0.45, 0);
  const beacon = new THREE.InstancedMesh(beaconGeo, new THREE.MeshBasicMaterial({ color: 0xffffff }), MAX_STRIPS * 2);
  beacon.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_STRIPS * 2 * 3), 3);
  for (const m of [band, teeth, beacon]) { m.count = 0; m.frustumCulled = false; scene.add(m); }
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(1, 1, 1), E = new THREE.Euler();
  const RED = new THREE.Color(0xff2a1a), YEL = new THREE.Color(0xffc21a), OFF = new THREE.Color(0x3a2a10);

  function strips(world, now) {
    const list = world.spikes || [];
    const n = Math.min(MAX_STRIPS, list.length);
    band.count = n; teeth.count = n * TEETH; beacon.count = n * 2;
    if (!n) return;
    for (let i = 0; i < n; i++) {
      const s = list[i], across = s.yaw + Math.PI / 2, ax = Math.sin(across), az = Math.cos(across);
      Q.setFromEuler(E.set(0, across - Math.PI / 2, 0));
      P.set(s.x, 0.04, s.z); S.set(s.half * 2, 1, 1);
      band.setMatrixAt(i, M.compose(P, Q, S));
      S.set(1, 1, 1);
      for (let k = 0; k < TEETH; k++) {
        const o = (k / (TEETH - 1) - 0.5) * s.half * 2, row = k % 2 ? 0.1 : -0.1;
        P.set(s.x + ax * o + Math.sin(s.yaw) * row, 0.05, s.z + az * o + Math.cos(s.yaw) * row);
        teeth.setMatrixAt(i * TEETH + k, M.compose(P, Q, S));
      }
      const on = Math.floor(now * 5 + i) % 2 === 0;
      for (const [j, side] of [[0, -1], [1, 1]]) {
        P.set(s.x + ax * side * (s.half + 0.5), 0, s.z + az * side * (s.half + 0.5));
        beacon.setMatrixAt(i * 2 + j, M.compose(P, Q, S));
        beacon.setColorAt(i * 2 + j, on ? (j ? RED : YEL) : OFF);
      }
    }
    band.instanceMatrix.needsUpdate = teeth.instanceMatrix.needsUpdate = beacon.instanceMatrix.needsUpdate = true;
    beacon.instanceColor.needsUpdate = true;
  }

  // the takedown camera: watch for the event, hold a side view of the wreck for CUT_MS
  let cut = null;
  function watchCut(world) {
    for (const e of world.events) {
      if (e.type !== 'copTakedown' || !(e.near < 45)) continue;
      const p = world.player, side = Math.random() < 0.5 ? -1 : 1;
      // stand off to the side of the line from you to the wreck, low, looking at it
      const a = Math.atan2(e.x - p.x, e.z - p.z) + side * 1.25;
      cut = { id: e.id, until: performance.now() + CUT_MS, a, x: e.x, z: e.z };
    }
  }
  function applyCam(camera, world, aiming) {
    if (!cut) return false;
    if (performance.now() > cut.until || aiming || world.player.dead) { cut = null; return false; }
    const v = world.vehicles.find((q) => q.id === cut.id);
    const x = v ? v.x : cut.x, z = v ? v.z : cut.z, y = v ? (v.y || 0) : 0;
    camera.position.set(x + Math.sin(cut.a) * 9, 2.2 + y * 0.5, z + Math.cos(cut.a) * 9);
    camera.lookAt(x, 0.8 + y * 0.8, z);
    return true;
  }

  function update(world, hour) {
    const now = world.t;
    strips(world, now);
    watchCut(world);
    const h = world.heli, night = sample(hour).night;
    const on = !!(h && h.spot && !h.leaving && night > 0.15);
    cone.visible = pool.visible = on;
    if (!on) return;
    const sx = h.spot.x, sz = h.spot.z;
    dir.set(h.x - sx, h.y - 0.6, h.z - sz);
    const len = dir.length();
    cone.position.set(h.x, h.y - 0.6, h.z);
    cone.quaternion.setFromUnitVectors(up, dir.normalize());
    cone.scale.set(1, len, 1);
    cone.material.opacity = 0.1 * night;
    pool.position.set(sx, 0.09, sz);
    pool.material.opacity = 0.35 * night;
  }
  return { update, applyCam };
}
