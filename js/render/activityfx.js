// What the driving games look like in the city: the speed cameras (a grey pole with a camera box and a yellow-black
// band, flashing white when you go past fast). Only the ones near you are drawn; a handful of meshes at most.
import * as THREE from 'three';
import { speedCameras } from '../sim/activities.js';

export function createActivityFx(scene) {
  const poleG = new THREE.BoxGeometry(0.16, 3.4, 0.16), headG = new THREE.BoxGeometry(0.5, 0.42, 0.7), bandG = new THREE.BoxGeometry(0.2, 0.5, 0.2), lensG = new THREE.BoxGeometry(0.3, 0.22, 0.06);
  const grey = new THREE.MeshLambertMaterial({ color: 0x8d949a }), dark = new THREE.MeshLambertMaterial({ color: 0x2a2d31 }), yellow = new THREE.MeshLambertMaterial({ color: 0xf2c417 });
  const lensOff = new THREE.MeshBasicMaterial({ color: 0x223344 }), lensOn = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false });
  const pool = [];
  const flashT = new Map();
  for (let i = 0; i < 6; i++) {
    const g = new THREE.Group();
    const pole = new THREE.Mesh(poleG, grey); pole.position.y = 1.7;
    const band = new THREE.Mesh(bandG, yellow); band.position.y = 1.2;
    const head = new THREE.Mesh(headG, dark); head.position.y = 3.4;
    const lens = new THREE.Mesh(lensG, lensOff); lens.position.set(0, 3.4, 0.36);
    g.add(pole, band, head, lens);
    g.userData.lens = lens;
    g.visible = false;
    scene.add(g); pool.push(g);
  }
  function update(world, now) {
    const p = world.player, cams = speedCameras(world.map);
    for (const e of world.events) if (e.type === 'speedcam') flashT.set(e.id, now + 0.18);
    let n = 0;
    for (const c of cams) {
      if (n >= pool.length) break;
      if (Math.abs(c.px - p.x) > 220 || Math.abs(c.pz - p.z) > 220) continue;
      const g = pool[n++];
      g.visible = true;
      g.position.set(c.px, 0, c.pz);
      // the camera looks back up the road at the cars coming
      g.rotation.y = c.yaw + Math.PI + 0.35;
      g.userData.lens.material = (flashT.get(c.id) || 0) > now ? lensOn : lensOff;
    }
    for (; n < pool.length; n++) pool[n].visible = false;
  }
  return { update };
}
