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

  // the character you play (sim/economy.js CHARS): body colours by rig slot, which rig parts show, a few extras
  const parts = [];
  playerMesh.traverse((o) => { if (o.isMesh && o.userData.slot !== undefined) parts.push(o); });
  const BASE_SHOW = ['torsoM', 'farmPlain', 'hairShort', 'shoe', 'face'];
  const HAIRS = ['hairShort', 'hairBuzz', 'hairLong', 'hairBun', 'hairPony', 'hairCurly'];
  const extras = {};
  extras.chain = new THREE.Group();
  for (let i = 0; i < 7; i++) { const a = -0.9 + i * 0.3; box(extras.chain, 0xe3b32a, 0.035, 0.035, 0.035, Math.sin(a) * 0.1, 0.47 - Math.cos(a) * 0.08 + 0.06, 0.13); }
  box(extras.chain, 0xe3b32a, 0.05, 0.07, 0.02, 0, 0.36, 0.14);
  u.spine.add(extras.chain);
  extras.headphones = new THREE.Group();
  box(extras.headphones, 0x1a1a1a, 0.34, 0.05, 0.05, 0, 0.27, 0);
  for (const sx of [-1, 1]) box(extras.headphones, 0xff3d8a, 0.06, 0.12, 0.12, sx * 0.15, 0.13, 0);
  u.head.add(extras.headphones);
  for (const [k, leg, sx] of [['sL', u.legL, -1], ['sR', u.legR, 1]]) { const g = new THREE.Group(); box(g, 0xf2f2f2, 0.02, 0.42, 0.04, sx * 0.085, -0.2, 0); leg.add(g); extras[k] = g; }   // tracksuit stripes
  for (const k of Object.keys(extras)) extras[k].visible = false;

  function dress(look) {
    const b = look && look.body;
    if (!b) return;
    const show = new Set(BASE_SHOW);
    if ((b.show || []).some((t) => HAIRS.includes(t))) show.delete('hairShort');
    for (const t of b.hide || []) show.delete(t);
    for (const t of b.show || []) show.add(t === 'carrier' ? 'babycarrier' : t);
    if (look.hat !== 'none') show.delete('capBack');
    if (look.glasses) { show.delete('sunglasses'); show.delete('roundglasses'); }
    const shorts = show.has('shorts');
    const col = { top: look.shirt, sleeve: b.sleeve ?? look.shirt, cuff: b.sleeve ?? look.shirt, pants: b.pants, thigh: shorts ? b.skin : b.pants, shin: shorts ? b.skin : b.pants,
      skin: b.skin, farm: b.skin, hair: b.hair, shoe: b.shoe, hat: b.hat ?? 0x222222, apron: b.apron ?? 0x3a2a1e, scarf1: (b.scarf || [0xffffff])[0], scarf2: (b.scarf || [0, 0xffffff])[1],
      trolley: b.trolley ?? 0x2e6fb8, baby: b.baby ?? 0x3a4a5a };
    for (const m of parts) {
      const { tag, slot } = m.userData;
      if (tag) m.visible = show.has(tag) && !(tag === 'babycarrier' && slot !== 'baby');   // the carrier is empty
      if (typeof slot === 'string' && col[slot] !== undefined && tag !== 'face') m.material = mat(col[slot]);
    }
    const ex = new Set(b.extras || []);
    extras.chain.visible = ex.has('chain'); extras.headphones.visible = ex.has('headphones') && look.hat === 'none';
    extras.sL.visible = extras.sR.visible = ex.has('stripes');
  }

  let lookKey = '';
  function update(world) {
    const look = world.player.look;
    const key = look ? `${look.shirt}|${look.hat}|${look.glasses}|${look.char || ''}` : '';
    if (key !== lookKey) {
      lookKey = key;
      const shirt = mat(look ? look.shirt : 0xffffff);
      u.torso.material = shirt; u.armL.material = shirt; u.armR.material = shirt;
      for (const [k, h] of Object.entries(hats)) h.visible = !!look && look.hat === k;
      glasses.visible = !!(look && look.glasses);
      dress(look);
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
