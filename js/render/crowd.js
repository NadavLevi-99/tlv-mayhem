// All the people (and their dogs, café tables, beach towels and matkot balls) drawn as ONE instanced mesh of boxes:
// one draw call however busy the street is, which keeps phones smooth.
import * as THREE from 'three';
import { makePerson, posePerson, SHIRTS, PANTS, SKINS, HAIRS, DOG_COLORS, BOX } from './models.js';
import { dice } from '../sim/ped.js';

const MAX = 3600;
const TOWELS = [0xe53935, 0x1e88e5, 0xfdd835, 0x43a047, 0xff7eb6, 0xffffff];
const CAFE = [[0xf2f2f2, 0x8a6a48], [0x2a2a2a, 0xb07a4f], [0x6f8fa8, 0xd9d4c8], [0x9b4a2a, 0x3a3a3a]];
const COOLERS = [0x1e88e5, 0xe53935, 0xf2f2f2];
const EXTRA_ROLES = new Set(['foot', 'courier', 'escoot', 'fare', 'customer', 'drum', 'dance', 'volley', 'gym', 'artik']);

export function createCrowd(scene, sharp) {
  const mesh = new THREE.InstancedMesh(BOX, new THREE.MeshLambertMaterial({ color: 0xffffff }), MAX);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.setColorAt(0, new THREE.Color(1, 1, 1));
  mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.castShadow = mesh.receiveShadow = sharp;
  mesh.count = 0;
  scene.add(mesh);

  // the template person: every part, flattened to a list
  const tpl = makePerson('crowd');
  const parts = [];
  tpl.traverse((o) => {
    if (!o.isMesh) return;
    parts.push({ o, slot: o.userData.slot, part: o.userData.part || null, limb: o.geometry !== BOX, color: o.material.color.getHex(),
      detail: ['forearm', 'shoe', 'glasses', 'kippah', 'phone', 'iKnife', 'pistol'].includes(o.userData.part) });
  });
  const head = tpl.userData.head;

  const M = new THREE.Matrix4(), LIMB = new THREE.Matrix4().makeTranslation(0, -0.5, 0), S = new THREE.Vector3(), C = new THREE.Color(), E = new THREE.Euler(0, 0, 0, 'YXZ');
  let n = 0;
  function emit(hex) { mesh.setMatrixAt(n, M); C.setHex(hex); mesh.setColorAt(n, C); n++; }
  // a box at (x0 + rotated local offset), turned by yaw
  function boxAt(x0, z0, yaw, lx, ly, lz, w, h, d, hex) {
    if (n >= MAX) return;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    M.makeRotationY(yaw); M.scale(S.set(w, h, d));
    M.setPosition(x0 + lx * c + lz * s, ly, z0 - lx * s + lz * c);
    emit(hex);
  }
  // a thin box from point a to point b (a dog's lead)
  function line(ax, ay, az, bx, by, bz, t, hex) {
    if (n >= MAX) return;
    const dx = bx - ax, dy = by - ay, dz = bz - az, len = Math.hypot(dx, dy, dz) || 0.01;
    E.set(-Math.atan2(dy, Math.hypot(dx, dz)), Math.atan2(dx, dz), 0);
    M.makeRotationFromEuler(E); M.scale(S.set(t, t, len)); M.setPosition((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
    emit(hex);
  }

  // how each person looks: picked once from their id, kept
  const looks = new Map();
  function lookFor(e) {
    let L = looks.get(e.id);
    if (L) return L;
    const r = (k) => dice(e.id, 20 + k);
    const swim = e.role === 'sun' || e.role === 'matkot' || e.role === 'volley' || e.role === 'foot', jog = e.role === 'jog' || e.role === 'gym';
    const female = r(0) < 0.5;
    const skin = SKINS[e.skin % 4];
    const show = new Set(['hair']);
    let shirt = SHIRTS[(e.color + Math.floor(r(1) * 16)) % 16], pants = PANTS[Math.floor(r(2) * PANTS.length)];
    let hair = HAIRS[Math.floor(r(3) * HAIRS.length) % (r(4) < 0.85 ? 3 : 6)];
    const sleeves = r(5) < 0.65 || swim || jog;
    let shorts = r(6) < 0.38 || swim || jog, arm = shirt, hat = [0x2a2a2a, 0xffffff, 0xd94f4f, 0x1f3f7a, 0xe8b23a][Math.floor(r(7) * 5)];
    if (sleeves) show.add('forearm');
    if (female ? r(8) < 0.75 : r(8) < 0.06) show.add('longHair');
    if (!female && r(9) < 0.1) show.delete('hair');
    if (!female && !swim && r(10) < 0.12) show.add('kippah');
    else if (r(11) < (jog ? 0.4 : 0.16)) show.add('cap');
    else if ((swim || e.role === 'stroll') && r(12) < 0.35) { show.add('sunhat'); hat = 0xf2e2b0; }
    if (r(13) < (swim ? 0.55 : 0.22)) show.add('glasses');
    if (!swim && !jog && r(14) < 0.18) show.add('bag');
    if (female && !swim && !jog && r(15) < 0.32) { show.add('skirt'); shorts = true; pants = skin; }
    show.add('shoe');
    if (swim) {
      // swimwear: bare arms and legs, a swimsuit or just shorts
      const suit = [0xe53935, 0x1e88e5, 0x111111, 0xff7eb6, 0x43a047, 0xfdd835][Math.floor(r(16) * 6)];
      shirt = female ? suit : skin; pants = suit; arm = skin; show.delete('forearm'); show.delete('shoe');
    }
    if (jog) { shirt = [0xff5a1f, 0x2bb3b1, 0xf4e04d, 0xff8fb0, 0x111111][Math.floor(r(17) * 5)]; pants = 0x1a1a1a; }
    const col = { shirt, arm, pants, shin: shorts ? skin : pants, skin, hair, shoe: [0x222222, 0xf2f2f2, 0x6b4a2a, 0x3a5a8a][Math.floor(r(18) * 4)], hat, kippah: [0x1a1a1a, 0xf2f2f2, 0x1f3f7a, 0x6a4c93][Math.floor(r(19) * 4)], glasses: 0x111111, bag: [0x3a5a8a, 0x8a3b1e, 0x2a2a2a, 0x5c6b3c][Math.floor(r(20) * 4)] };
    if (e.cop) {
      Object.assign(col, { shirt: 0x8fb8e8, arm: 0x8fb8e8, pants: 0x1c2b4a, shin: 0x1c2b4a, hat: 0x1c2b4a, shoe: 0x111111 });
      show.clear(); show.add('hair'); show.add('cap'); show.add('shoe'); show.add('pistol'); show.add('forearm');
    }
    if (e.tough) {
      Object.assign(col, { shirt: r(21) < 0.5 ? 0x111111 : 0xf2f2f2, arm: skin, pants: 0x2f2f38, shin: 0x2f2f38, hair: 0x111111 });
      show.delete('longHair'); show.delete('skirt'); show.delete('bag'); show.delete('forearm');
      if (r(22) < 0.6) show.add('glasses');
    }
    if (e.arm === 'bat') show.add('iBat');
    if (e.arm === 'knife') show.add('iKnife');
    if (e.phone) show.add('phone');
    if (e.role === 'matkot') show.add('iPaddle');
    // Israeli street people (sim/israel.js): bike couriers in light blue, the ice-cream seller in white
    if (e.role === 'courier') { col.shirt = col.arm = 0x5ec8f2; show.delete('longHair'); show.delete('skirt'); show.add('cap'); col.hat = 0x2a8fc0; }
    if (e.role === 'artik') { col.shirt = col.arm = 0xffffff; col.hat = 0xffffff; show.add('cap'); show.delete('bag'); }
    if (e.role === 'drum') { col.shirt = [0xe8b23a, 0xd94f4f, 0x58b368, 0xffffff][Math.floor(r(25) * 4)]; }
    const tall = 0.93 + r(23) * 0.13, wide = e.tough ? 1.18 : 0.96 + r(24) * 0.1;
    L = { col, show, tall, wide };
    looks.set(e.id, L);
    return L;
  }

  function person(e, now, dist) {
    const L = lookFor(e);
    tpl.position.set(e.x, 0, e.z);
    tpl.rotation.set(0, e.yaw, 0);
    tpl.scale.set(L.wide, L.tall, L.wide);
    posePerson(tpl, e, now);
    if (e.role && EXTRA_ROLES.has(e.role)) extraPose(tpl, e, now);
    tpl.updateMatrixWorld(true);
    const lod = dist > 70 ? (dist > 130 ? 2 : 1) : 0;
    for (const q of parts) {
      if (n >= MAX) return;
      if (q.part && !L.show.has(q.part)) continue;
      if (lod && q.detail) continue;
      if (lod === 2 && (q.slot === 'arm' || q.slot === 'hair' || q.part)) continue;
      if (q.limb) M.multiplyMatrices(q.o.matrixWorld, LIMB); else M.copy(q.o.matrixWorld);
      emit(q.slot === 'fixed' ? q.color : L.col[q.slot] ?? q.color);
    }
    if (e.role && EXTRA_ROLES.has(e.role) && dist < 110) extraBoxes(e, now);
    if (e.dizzyT > 0 && dist < 60) {
      // little stars going round the head
      const hx = head.matrixWorld.elements[12], hy = head.matrixWorld.elements[13], hz = head.matrixWorld.elements[14];
      for (let k = 0; k < 3; k++) {
        const a = now * 6 + k * 2.1;
        boxAt(hx + Math.cos(a) * 0.3, hz + Math.sin(a) * 0.3, a, 0, hy + 0.32, 0, 0.09, 0.09, 0.09, 0xffe066);
      }
    }
  }

  // ---- Israeli street roles: poses and the things they carry ----
  const upright = (e) => !e.air && !e.lying && e.state !== 'dead' && !(e.downT > 0);
  function extraPose(g, e, now) {
    const u = g.userData, id = e.id;
    if (!upright(e)) return;
    const wave = Math.sin(now * 9 + id);
    if ((e.role === 'courier' || e.role === 'escoot') && e.state === 'walk') {
      // riding: legs still (one forward on the bike), hands on the bars
      u.legL.rotation.x = e.role === 'courier' ? Math.sin(e.walkPhase * 0.8) * 0.5 - 0.4 : 0; u.legR.rotation.x = e.role === 'courier' ? -Math.sin(e.walkPhase * 0.8) * 0.5 - 0.4 : 0.15;
      u.armL.rotation.x = u.armR.rotation.x = -1.1;
      g.position.y += e.role === 'courier' ? 0.35 : 0.15;
    } else if ((e.role === 'fare' || e.role === 'customer') && e.state === 'wait') {
      u.armR.rotation.x = -2.8; u.armR.rotation.z = 0.35 + wave * 0.35;   // waving you down
    } else if (e.role === 'drum' && e.state === 'sit') {
      const k = now - (e.swingT ?? -10) < 0.1;
      u.armL.rotation.x = k ? -0.9 : -0.5; u.armR.rotation.x = k ? -0.4 : -0.9;
    } else if (e.role === 'dance' && e.state === 'sit') {
      u.armL.rotation.x = -2.6 + Math.sin(now * 5 + id) * 0.5; u.armR.rotation.x = -2.6 - Math.sin(now * 5 + id) * 0.5;
      u.legL.rotation.x = Math.sin(now * 5 + id) * 0.3; g.rotation.z = Math.sin(now * 2.5 + id) * 0.12;
      g.position.y += Math.abs(Math.sin(now * 5 + id)) * 0.12;
    } else if (e.role === 'volley' && e.state === 'volley') {
      const t = now - (e.swingT ?? -10);
      u.armL.rotation.x = u.armR.rotation.x = t < 0.4 ? -2.9 : -0.6; u.armL.rotation.z = -0.15; u.armR.rotation.z = 0.15;
    } else if (e.role === 'foot' && e.state === 'volley') {
      // footvolley and keepy-uppy: a kick (or a header), arms out for balance
      const t = now - (e.swingT ?? -10);
      if (t < 0.35 && e.kick) { u.legR.rotation.x = -1.3 * Math.sin((t / 0.35) * Math.PI); }
      u.armL.rotation.z = -0.5; u.armR.rotation.z = 0.5;
    } else if (e.role === 'gym' && e.state === 'gym') {
      const dip = e.gymAt && e.gymAt.type === 'bars';
      u.armL.rotation.x = u.armR.rotation.x = dip ? 0 : Math.PI;
      g.position.y += dip ? 0.5 + Math.abs(Math.sin(now * 2.2 + id)) * 0.3 : 0.25 + Math.abs(Math.sin(now * 1.6 + id)) * 0.55;
      u.legL.rotation.x = u.legR.rotation.x = 0.3;
    } else if (e.role === 'artik') {
      u.armL.rotation.x = -0.4;
    }
  }
  function extraBoxes(e, now) {
    if (!upright(e)) return;
    const y = e.yaw, x = e.x, z = e.z;
    if (e.role === 'courier' && e.state === 'walk') {
      // a city bike, and the big light-blue food box on the back
      for (const lz of [0.55, -0.55]) boxAt(x, z, y, 0, 0.34, lz, 0.05, 0.68, 0.68, 0x1a1a1a);
      boxAt(x, z, y, 0, 0.6, 0, 0.06, 0.06, 1.05, 0x9aa3ad);
      boxAt(x, z, y, 0, 0.95, 0.45, 0.5, 0.05, 0.05, 0x333333);
      boxAt(x, z, y, 0, 1.5, -0.32, 0.55, 0.55, 0.45, 0x5ec8f2);
      boxAt(x, z, y, 0, 1.79, -0.32, 0.56, 0.04, 0.46, 0x3aa6d6);
    } else if (e.role === 'escoot' && e.state === 'walk') {
      boxAt(x, z, y, 0, 0.12, 0, 0.18, 0.05, 0.95, 0x2a2a2a);
      boxAt(x, z, y, 0, 0.6, 0.45, 0.05, 1.0, 0.05, 0x2a2a2a);
      boxAt(x, z, y, 0, 1.1, 0.45, 0.48, 0.05, 0.05, 0x2a2a2a);
      for (const lz of [0.45, -0.45]) boxAt(x, z, y, 0, 0.09, lz, 0.06, 0.18, 0.18, 0x111111);
    } else if (e.role === 'drum' && e.state === 'sit') {
      boxAt(x, z, y, 0, 0.3, 0.45, 0.34, 0.5, 0.34, 0x8a5a32);   // a darbuka-style hand drum between the knees
      boxAt(x, z, y, 0, 0.56, 0.45, 0.36, 0.03, 0.36, 0xf0e6d0);
    } else if (e.role === 'artik') {
      boxAt(x, z, y, 0.42, 0.85, 0, 0.32, 0.4, 0.55, 0x1e88e5);   // the cooler box on a strap
      boxAt(x, z, y, 0.42, 1.06, 0, 0.34, 0.04, 0.57, 0xffffff);
    }
  }

  function dog(d, now) {
    const k = d.big ? 1.35 : 1, col = DOG_COLORS[d.color % DOG_COLORS.length], y = d.yaw;
    const step = d.moving ? Math.sin(now * 16 + d.id) * 0.07 * k : 0;
    boxAt(d.x, d.z, y, 0, 0.32 * k, 0, 0.24 * k, 0.22 * k, 0.55 * k, col);
    boxAt(d.x, d.z, y, 0, 0.45 * k, 0.33 * k, 0.2 * k, 0.2 * k, 0.2 * k, col);
    boxAt(d.x, d.z, y, 0, 0.41 * k, 0.47 * k, 0.11 * k, 0.1 * k, 0.12 * k, 0x2a2018);
    for (const sx of [-1, 1]) boxAt(d.x, d.z, y, sx * 0.08 * k, 0.53 * k, 0.29 * k, 0.05 * k, 0.12 * k, 0.07 * k, 0x3a2a1a);
    const wag = Math.sin(now * (d.moving ? 18 : 9) + d.id) * 0.08;
    boxAt(d.x, d.z, y + wag * 3, 0, 0.42 * k, -0.33 * k, 0.05 * k, 0.05 * k, 0.2 * k, col);
    for (const [sx, sz, ph] of [[-1, 1, 1], [1, 1, -1], [-1, -1, -1], [1, -1, 1]]) boxAt(d.x, d.z, y, sx * 0.08 * k, 0.11 * k, sz * 0.19 * k + step * ph, 0.06 * k, 0.22 * k, 0.07 * k, col);
    if (!d.free && d.owner && d.owner.state !== 'dead' && !d.owner.air) {
      const o = d.owner, c = Math.cos(o.yaw), s = Math.sin(o.yaw);
      line(o.x + c * 0.36, 0.78, o.z - s * 0.36, d.x + Math.sin(y) * 0.38 * k, 0.45 * k, d.z + Math.cos(y) * 0.38 * k, 0.025, 0xd23a3a);
    }
  }

  function decor(d) {
    const y = d.yaw;
    if (d.kind === 'table') {
      const [top, leg] = CAFE[d.color % CAFE.length];
      boxAt(d.x, d.z, y, 0, 0.74, 0, 0.75, 0.05, 0.75, top);
      boxAt(d.x, d.z, y, 0, 0.37, 0, 0.07, 0.72, 0.07, leg);
      boxAt(d.x, d.z, y, 0, 0.02, 0, 0.45, 0.04, 0.45, leg);
      boxAt(d.x, d.z, y, 0.12, 0.8, 0.05, 0.08, 0.1, 0.08, 0xffffff);   // a coffee cup
    } else if (d.kind === 'chair') {
      const [, wood] = CAFE[d.color % CAFE.length];
      boxAt(d.x, d.z, y, 0, 0.44, 0, 0.44, 0.05, 0.44, wood);
      boxAt(d.x, d.z, y, 0, 0.7, -0.2, 0.44, 0.5, 0.05, wood);
      for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) boxAt(d.x, d.z, y, a * 0.18, 0.21, b * 0.18, 0.04, 0.42, 0.04, wood);
    } else if (d.kind === 'towel') {
      boxAt(d.x, d.z, y, 0, -0.035, 0, 0.85, 0.02, 1.9, TOWELS[d.color % TOWELS.length]);
      boxAt(d.x, d.z, y, 0, -0.03, 0.5, 0.86, 0.02, 0.2, 0xffffff);
    } else if (d.kind === 'cooler') {
      boxAt(d.x, d.z, y, 0, 0.2, 0, 0.55, 0.36, 0.38, COOLERS[d.color % 3]);
      boxAt(d.x, d.z, y, 0, 0.4, 0, 0.58, 0.06, 0.41, 0xf2f2f2);
    }
  }

  // the ball flying between two matkot players, in a high arc
  function ball(e, now) {
    const r = e.rally, a = r.a, b = r.b;
    const u = (now - r.t0) / r.period, k = Math.floor(u), f = u - k;
    const from = k % 2 ? b : a, to = k % 2 ? a : b;
    const hand = (q) => [q.x + Math.sin(q.yaw) * 0.45 + Math.cos(q.yaw) * 0.35, q.z + Math.cos(q.yaw) * 0.45 - Math.sin(q.yaw) * 0.35];
    const [fx, fz] = hand(from), [tx, tz] = hand(to);
    boxAt(fx + (tx - fx) * f, fz + (tz - fz) * f, 0, 0, 1.3 + Math.sin(Math.PI * f) * r.h, 0, 0.09, 0.09, 0.09, 0x1a1a1a);
  }

  let tidyT = 0;
  function update(world, now, px, pz, camYaw) {
    n = 0;
    const fx = Math.sin(camYaw), fz = Math.cos(camYaw);
    // skip what is well behind the camera, and what is far away
    const visible = (x, z, r) => {
      const dx = x - px, dz = z - pz;
      if (Math.abs(dx) > r || Math.abs(dz) > r) return -1;
      if (dx * fx + dz * fz < -14) return -1;
      return Math.hypot(dx, dz);
    };
    for (const e of world.peds) {
      const d = visible(e.x, e.z, 170);
      if (d >= 0) person(e, now, d);
      if (d >= 0 && e.role === 'matkot' && e.rally && e.rally.a === e && e.state === 'play' && e.mate && e.mate.state === 'play') ball(e, now);
    }
    if (world.dogs) for (const d of world.dogs) if (visible(d.x, d.z, 90) >= 0) dog(d, now);
    if (world.decor) for (const d of world.decor) if (visible(d.x, d.z, 120) >= 0) decor(d);
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
    // forget the looks of people long gone
    if ((tidyT += 1) > 600) {
      tidyT = 0;
      const live = new Set(world.peds.map((e) => e.id));
      for (const id of looks.keys()) if (!live.has(id)) looks.delete(id);
    }
  }

  return { update, count: () => n };
}
