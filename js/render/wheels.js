// All the real car models' wheels drawn together: one instanced mesh per wheel shape, instead of one draw call per
// wheel (four per car, ~100 a frame in traffic). The wheel objects on each car stay where they were (render/drive.js
// still spins and steers them, a flat tyre still sags): they just are not drawn themselves any more (a layer the
// camera does not see), and their place is copied into the shared mesh every frame. A burnt-out car's wheels (another
// material) are drawn the old way.
import * as THREE from 'three';
import { CARMAT_WHEEL } from './carglb.js';

const HIDDEN = 30;   // the layer the wheel objects move to: the camera and the sun's shadow camera only see layer 0

export function createWheels(scene, sharp) {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });   // (its own copy: one program for instancing)
  const sets = new Map();   // wheel geometry -> { mesh, n }
  const M = new THREE.Matrix4();
  function setFor(geo) {
    let e = sets.get(geo);
    if (e && e.n < e.mesh.instanceMatrix.count) return e;
    const cap = e ? e.mesh.instanceMatrix.count * 2 : 64;
    const mesh = new THREE.InstancedMesh(geo, material, cap);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false; mesh.matrixAutoUpdate = false;
    mesh.castShadow = sharp; mesh.receiveShadow = sharp;
    mesh.count = 0;
    if (e) { mesh.instanceMatrix.array.set(e.mesh.instanceMatrix.array.subarray(0, e.n * 16)); scene.remove(e.mesh); e.mesh.dispose(); }
    scene.add(mesh);
    e = { mesh, n: e ? e.n : 0 };
    sets.set(geo, e);
    return e;
  }
  // every frame, after the cars have been placed (render/scene.js), before drawing
  function update(pool) {
    for (const e of sets.values()) e.n = 0;
    for (const o of pool.values()) {
      const u = o.userData;
      if (!u.real || !u.wheels || !o.visible || !o.parent) continue;
      let placed = false;
      for (const w of u.wheels) {
        if (w.material !== CARMAT_WHEEL) { if (w.layers.mask !== 1) w.layers.set(0); continue; }   // (burnt out: drawn as it is)
        if (w.layers.mask === 1) w.layers.set(HIDDEN);
        if (!w.visible) continue;
        if (!placed) { o.updateMatrix(); placed = true; }   // (the scene itself never moves: the car's matrix is its world matrix)
        w.updateMatrix();
        M.multiplyMatrices(o.matrix, w.matrix);
        const e = setFor(w.geometry);
        M.toArray(e.mesh.instanceMatrix.array, e.n * 16);
        e.n++;
      }
    }
    for (const e of sets.values()) { e.mesh.count = e.n; if (e.n) e.mesh.instanceMatrix.needsUpdate = true; }
  }
  return { update, material, count: () => { let n = 0; for (const e of sets.values()) n += e.n; return n; } };
}
