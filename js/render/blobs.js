// Soft dark patches on the ground under people, cars and trees: the cheap stand-in for real shadows on low
// quality and in the retro look. One instanced mesh, refilled each frame with what is near you.
import * as THREE from 'three';

const MAX = 360;

export function createBlobs(scene, map) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const x = cv.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(0,0,0,.55)'); g.addColorStop(0.55, 'rgba(0,0,0,.35)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(cv);
  const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, color: 0x1a1f2e, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 }), MAX);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.count = 0;
  mesh.renderOrder = 2;
  scene.add(mesh);

  const trees = map.buildings.filter((b) => b.tree);
  let nearTrees = [], scanX = 1e9, scanZ = 1e9;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), pos = new THREE.Vector3(), scl = new THREE.Vector3();
  let n = 0;
  const put = (px, pz, yaw, w, d) => {
    if (n >= MAX) return;
    e.set(0, yaw, 0); q.setFromEuler(e); pos.set(px, 0.06, pz); scl.set(w, 1, d);
    m4.compose(pos, q, scl); mesh.setMatrixAt(n++, m4);
  };

  function update(world, on, strength = 1) {
    mesh.visible = on && strength > 0.02;
    if (!mesh.visible) return;
    mesh.material.opacity = strength;
    const p = world.player;
    if (Math.hypot(p.x - scanX, p.z - scanZ) > 15) {
      scanX = p.x; scanZ = p.z;
      nearTrees = trees.filter((t) => Math.abs(t.x - p.x) < 90 && Math.abs(t.z - p.z) < 90);
    }
    n = 0;
    if (!p.inVehicle) put(p.x, p.z, 0, 1.1 / (1 + (p.y || 0) * 0.3), 1.1 / (1 + (p.y || 0) * 0.3));
    for (const v of world.vehicles) {
      if (Math.abs(v.x - p.x) > 80 || Math.abs(v.z - p.z) > 80 || (v.y || 0) > 2) continue;
      const T = v.T || {}, k = 1 / (1 + (v.y || 0) * 0.4);
      put(v.x, v.z, v.yaw, ((T.wid || 1.9) + 0.6) * k, ((T.len || 4.2) + 0.8) * k);
    }
    for (const q2 of world.peds) {
      if (Math.abs(q2.x - p.x) > 55 || Math.abs(q2.z - p.z) > 55) continue;
      const k = 1 / (1 + Math.max(0, q2.y || 0) * 0.4);
      put(q2.x, q2.z, 0, 1.0 * k, 1.0 * k);
    }
    for (const t of nearTrees) { const r = Math.max(2.5, (t.w || 4) * 0.9); put(t.x + 0.8, t.z + 0.5, 0, r, r); }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
  }
  return { update };
}
