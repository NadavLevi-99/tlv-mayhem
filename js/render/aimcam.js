// Aim mode's over-the-shoulder camera. scene.js lets its own camera run first (chase, far, hood: the driving
// builder's), then calls apply(): when you aim (world.player.aiming) the camera slides in behind your right
// shoulder, looks exactly along your aim and zooms a little. Also works out where the crosshair goes on screen.
import * as THREE from 'three';
import { buildingAt } from '../sim/map.js';

export function createAimCam() {
  const q0 = new THREE.Quaternion(), pos0 = new THREE.Vector3(), V = new THREE.Vector3();
  let k = 0;
  const screen = { x: 0, y: 0.16, on: false };   // where the crosshair sits (normalised device coordinates)
  function apply(camera, world, camYaw, frameDt, baseFov) {
    const p = world.player;
    const want = p.aiming && !p.dead ? 1 : 0;
    k += (want - k) * Math.min(1, frameDt * (want ? 12 : 8));
    if (k < 0.01) k = 0;
    const pitch = (p.aimPitch || 0) + (p.recoilP || 0) * 0.7;
    const dx = Math.sin(camYaw) * Math.cos(pitch), dy = Math.sin(pitch), dz = Math.cos(camYaw) * Math.cos(pitch);
    const rx = -Math.cos(camYaw), rz = Math.sin(camYaw);   // the camera's right, looking along camYaw
    const v = p.inVehicle;
    const px = p.x, py = v ? (v.y || 0) + 1.9 : (p.y || 0) + 1.62, pz = p.z;
    if (k > 0) {
      let back = v ? 5.5 : 3.2;   // (far enough that you do not hide half the view)
      // a wall right behind you: come in closer
      for (let s = 0.5; s <= back; s += 0.25) if (buildingAt(world.map, px - dx * s + rx * 0.6, pz - dz * s + rz * 0.6, 0.2)) { back = Math.max(0.4, s - 0.35); break; }
      const side = v ? 0.9 : 0.85;
      pos0.copy(camera.position); q0.copy(camera.quaternion);
      const cx = px - dx * back + rx * side, cy = Math.max(0.3, py - dy * back + 0.12), cz = pz - dz * back + rz * side;
      camera.position.set(cx, cy, cz);
      camera.lookAt(cx + dx * 20, cy + dy * 20, cz + dz * 20);
      camera.quaternion.slerpQuaternions(q0, camera.quaternion, k);
      camera.position.lerpVectors(pos0, V.set(cx, cy, cz), k);
      // camera kick from the recoil
      camera.rotateX((p.recoilP || 0) * 0.25 * k);
    }
    const fov = baseFov * (1 - 0.18 * k);
    if (Math.abs(camera.fov - fov) > 0.05) { camera.fov = fov; camera.updateProjectionMatrix(); }
    // the crosshair: where the aim line is, 30 m out
    camera.updateMatrixWorld();
    V.set(px + dx * 30, (v ? (v.y || 0) + 1.35 : (p.y || 0) + 1.45) + dy * 30, pz + dz * 30).project(camera);
    screen.x = Math.max(-0.9, Math.min(0.9, V.x)); screen.y = Math.max(-0.9, Math.min(0.9, V.y)); screen.on = V.z < 1;
    return k;
  }
  return { apply, screen, get blend() { return k; } };
}
