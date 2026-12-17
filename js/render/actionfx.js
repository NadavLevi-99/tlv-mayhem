// What the action missions look like in the street: each mission's letter marker (a coloured ring on the ground,
// a soft column of light and a floating letter you can read from far off), and the fight club's boxing ring
// (canvas floor, corner posts, ropes) while a fight is on. A dozen meshes at most; only markers near you are drawn.
import * as THREE from 'three';
import { actionMarks } from '../sim/actions.js';

function letterTex(letter, color) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = color; g.beginPath(); g.arc(64, 64, 58, 0, 7); g.fill();
  g.lineWidth = 8; g.strokeStyle = '#111'; g.stroke();
  g.fillStyle = '#111'; g.font = 'bold 80px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(letter, 64, 70);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createActionFx(scene) {
  const ringG = new THREE.RingGeometry(1.6, 2.2, 32), colG = new THREE.CylinderGeometry(1.5, 1.5, 6, 20, 1, true);
  const pool = [], mats = new Map();
  const matsFor = (q) => {
    let m = mats.get(q.kind);
    if (!m) {
      const col = new THREE.Color(q.color);
      m = {
        ring: new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false }),
        col: new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }),
        sprite: new THREE.SpriteMaterial({ map: letterTex(q.letter, q.color), depthTest: true, transparent: true }),
      };
      mats.set(q.kind, m);
    }
    return m;
  };
  for (let i = 0; i < 6; i++) {
    const g = new THREE.Group();
    const ring = new THREE.Mesh(ringG); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.08;
    const col = new THREE.Mesh(colG); col.position.y = 3;
    const sp = new THREE.Sprite(); sp.scale.set(2.2, 2.2, 1); sp.position.y = 4.2;
    g.add(ring, col, sp); g.userData = { ring, col, sp };
    g.visible = false; scene.add(g); pool.push(g);
  }
  // the boxing ring
  const boxRing = new THREE.Group();
  const lam = (c) => new THREE.MeshLambertMaterial({ color: c });
  const floor = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.1, 9.6), lam(0xd8cfb8)); floor.position.y = 0.0; boxRing.add(floor);
  const apron = new THREE.Mesh(new THREE.BoxGeometry(10.2, 0.1, 10.2), lam(0x1f3f7a)); apron.position.y = -0.03; boxRing.add(apron);
  const postG = new THREE.BoxGeometry(0.22, 1.6, 0.22), postM = [lam(0xd42a2a), lam(0x1f4fb0), lam(0xd42a2a), lam(0x1f4fb0)];
  [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([a, b], i) => { const m = new THREE.Mesh(postG, postM[i]); m.position.set(a * 4.7, 0.8, b * 4.7); boxRing.add(m); });
  const ropeM = lam(0xf2f2f2);
  for (const h of [0.6, 1.0, 1.4]) for (const [x, z, w, d] of [[0, -4.7, 9.4, 0.05], [0, 4.7, 9.4, 0.05], [-4.7, 0, 0.05, 9.4], [4.7, 0, 0.05, 9.4]]) {
    const r = new THREE.Mesh(new THREE.BoxGeometry(w, 0.05, d), ropeM); r.position.set(x, h, z); boxRing.add(r);
  }
  boxRing.visible = false; scene.add(boxRing);

  function update(world, now) {
    const p = world.player;
    let n = 0;
    if (!world.action) {
      const list = actionMarks(world).filter((q) => q.open && Math.abs(q.x - p.x) < 200 && Math.abs(q.z - p.z) < 200);
      for (const q of list) {
        if (n >= pool.length) break;
        const g = pool[n++], u = g.userData, m = matsFor(q);
        g.visible = true; g.position.set(q.x, 0, q.z);
        u.ring.material = m.ring; u.col.material = m.col; u.sp.material = m.sprite;
        u.ring.rotation.z = now * 0.8;
        u.sp.position.y = 4.2 + Math.sin(now * 2 + q.x) * 0.25;
        m.col.opacity = 0.14 + Math.sin(now * 3) * 0.05;
      }
    }
    for (; n < pool.length; n++) pool[n].visible = false;
    const B = world.box;
    boxRing.visible = !!B;
    if (B) boxRing.position.set(B.x, 0, B.z);
  }
  return { update };
}
