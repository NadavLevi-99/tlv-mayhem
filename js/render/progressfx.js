// What the progress system shows in 3D: your clothes (shirt colour, hat, sunglasses: player.look, set by sim/progress.js)
// and the green marker at your safe house door (world.safeHouse). Called once per frame from the renderer.
import * as THREE from 'three';
import { mat } from './models.js';

const BOX = new THREE.BoxGeometry(1, 1, 1);
function box(parent, color, w, h, d, x, y, z) {
  const m = new THREE.Mesh(BOX, mat(color));
  m.scale.set(w, h, d); m.position.set(x, y, z);
  parent.add(m);
  return m;
}

export function createProgressFx(scene, playerMesh) {
  const u = playerMesh.userData;
  // hats and glasses, made once and switched on and off
  const hats = {};
  hats.cap = new THREE.Group();
  box(hats.cap, 0xc0392b, 0.35, 0.1, 0.35, 0, 1.82, 0);
  box(hats.cap, 0xc0392b, 0.3, 0.04, 0.2, 0, 1.79, 0.23);
  hats.tembel = new THREE.Group();   // the classic Israeli bucket hat
  box(hats.tembel, 0x5a82b8, 0.5, 0.05, 0.5, 0, 1.79, 0);
  box(hats.tembel, 0x5a82b8, 0.36, 0.16, 0.36, 0, 1.88, 0);
  box(hats.tembel, 0x4a6e9e, 0.26, 0.05, 0.26, 0, 1.97, 0);
  hats.crown = new THREE.Group();
  const gold = 0xe3b32a;
  box(hats.crown, gold, 0.36, 0.1, 0.36, 0, 1.84, 0);
  for (const [x, z] of [[-0.14, -0.14], [0.14, -0.14], [-0.14, 0.14], [0.14, 0.14], [0, 0.16], [0, -0.16], [0.16, 0], [-0.16, 0]]) box(hats.crown, gold, 0.07, 0.12, 0.07, x, 1.94, z);
  box(hats.crown, 0xd8263a, 0.06, 0.06, 0.03, 0, 1.85, 0.185);
  for (const h of Object.values(hats)) { h.visible = false; playerMesh.add(h); }
  const glasses = new THREE.Group();
  box(glasses, 0x0d0d0f, 0.32, 0.075, 0.04, 0, 1.635, 0.16);
  box(glasses, 0x0d0d0f, 0.03, 0.03, 0.2, -0.155, 1.65, 0.06);
  box(glasses, 0x0d0d0f, 0.03, 0.03, 0.2, 0.155, 1.65, 0.06);
  glasses.visible = false;
  glasses.position.z = -0.045;   // onto the shaped head's face (render/bodyparts.js)
  playerMesh.add(glasses);

  // the safe house: a soft green ring and a little house sign over the door
  const home = new THREE.Group();
  const ring = new THREE.Mesh(new THREE.TorusGeometry(2.2, 0.18, 6, 24), new THREE.MeshBasicMaterial({ color: 0x45e07a, transparent: true, opacity: 0.8 }));
  ring.rotation.x = Math.PI / 2; ring.position.y = 0.15;
  const cv = document.createElement('canvas');
  cv.width = 128; cv.height = 128;
  const x = cv.getContext('2d');
  x.fillStyle = '#2fbf62'; x.strokeStyle = '#fff'; x.lineWidth = 6;
  x.beginPath(); x.moveTo(64, 12); x.lineTo(116, 58); x.lineTo(100, 58); x.lineTo(100, 112); x.lineTo(28, 112); x.lineTo(28, 58); x.lineTo(12, 58); x.closePath(); x.fill(); x.stroke();
  x.fillStyle = '#fff'; x.fillRect(54, 76, 20, 36);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sign = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: true, fog: false }));
  sign.scale.set(1.6, 1.6, 1); sign.position.y = 3.6;
  home.add(ring, sign);
  home.visible = false;
  scene.add(home);

  let lookKey = '';
  function update(world) {
    const look = world.player.look;
    const key = look ? `${look.shirt}|${look.hat}|${look.glasses}` : '';
    if (key !== lookKey) {
      lookKey = key;
      const shirt = mat(look ? look.shirt : 0xffffff);
      u.torso.material = shirt; u.armL.material = shirt; u.armR.material = shirt;
      for (const [k, h] of Object.entries(hats)) h.visible = !!look && look.hat === k;
      glasses.visible = !!(look && look.glasses);
    }
    const h = world.safeHouse;
    home.visible = !!h;
    if (h) {
      home.position.set(h.x, 0, h.z);
      sign.position.y = 3.6 + Math.sin(world.t * 2) * 0.15;
    }
  }
  return { update };
}
