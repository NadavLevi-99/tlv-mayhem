// All the people (and their dogs, café tables, beach towels, market and street things) drawn as a handful of
// instanced meshes: one per body-part shape (render/bodyparts.js), so a packed market costs the same few draw
// calls as an empty street. Each person is posed on one shared skeleton, then every part they show is written
// out as an instance with its colour (their look comes from sim/folk.js).
import * as THREE from 'three';
import { posePerson, DOG_COLORS } from './models.js';
import { GEO, buildRig, faceTexture, tattooTexture } from './bodyparts.js';
import { dice } from '../sim/ped.js';
import { makeLook } from '../sim/folk.js';
import { OFF } from '../debug.js';
import { bake } from './bake.js';

const TOWELS = [0xe53935, 0x1e88e5, 0xfdd835, 0x43a047, 0xff7eb6, 0xffffff];
const CAFE = [[0xf2f2f2, 0x8a6a48], [0x2a2a2a, 0xb07a4f], [0x6f8fa8, 0xd9d4c8], [0x9b4a2a, 0x3a3a3a]];
const COOLERS = [0x1e88e5, 0xe53935, 0xf2f2f2];
const PLASTIC = [0xf4f4f0, 0x2e6fb8, 0xd8402a];
const BAGS = [0x3a5a8a, 0x8a3b1e, 0x2a2a2a, 0x5c6b3c, 0xe8dcc0, 0xc8a070, 0x1a1a1a, 0x9a6ab0];
const EXTRA_ROLES = new Set(['foot', 'courier', 'escoot', 'fare', 'customer', 'drum', 'dance', 'volley', 'gym', 'artik']);
// parts left out further away: small details (beyond NEAR), everything but the body (beyond FAR)
const DETAIL = new Set(['face', 'hand', 'sunglasses', 'roundglasses', 'stache', 'beard', 'lanyard', 'tzitzit', 'collar', 'coffee', 'icecoffee', 'phone', 'phoneR', 'beer', 'pita',
  'paper', 'camera', 'iKnife', 'kippah', 'socks', 'belt', 'straps', 'cup', 'flare', 'parrot', 'band', 'sleeveShort', 'tatF', 'pistol']);
const CORE = new Set(['pelvis', 'torsoM', 'torsoF', 'torsoH', 'bigTee', 'thigh', 'shin', 'uarm', 'farmPlain', 'tatF', 'head', 'skirt', 'longskirt', 'dress', 'stroller', 'bigpack', 'hairLong', 'hairShort', 'hairCurly', 'headscarf', 'sunhat', 'shorts']);
// (phones on low / retro pixels get less detail: closer limits, and people further off are left out)
// [all details, body and clothes, seen at all, dogs, café tables and other things]
const LOD = { pixel: [22, 55, 120, 60, 60], low: [28, 65, 130, 70, 70], medium: [48, 105, 170, 90, 100], high: [60, 120, 170, 90, 120] };
let NEAR = 48, FAR = 105, SEE = 170, DOGS = 90, THINGS = 120;

// The people riding scooters and mopeds (models.js makeVehicle) are full person rigs of ~150 parts, most of them hidden
// (weapons, other hair and hats). They never move on the bike, so the hidden parts are dropped and the rest is
// frozen in place: a street full of couriers no longer costs thousands of matrix updates a frame.
// (If something starts posing riders' joints, call part.updateMatrix() after changing them.)
export function freezeRiders(g) {
  const u = g.userData;
  for (const r of [u.rider, u.rider2]) {
    if (!r) continue;
    const drop = [];
    r.traverse((o) => { if (o !== r && o.visible === false) drop.push(o); });
    for (const o of drop) if (o.parent) o.parent.remove(o);
    r.traverse((o) => { if (o !== r) { o.updateMatrix(); o.matrixAutoUpdate = false; } });
    // and its plain-coloured parts become one mesh (the face keeps its picture): ~20 draw calls become 2 (render/bake.js)
    const parts = [];
    r.traverse((o) => { if (o.isMesh && o.userData.tag !== 'face') parts.push(o); });
    bake(r, parts);
    // the joints left with nothing on them go too (fewer objects to walk through every frame)
    const prune = (o) => { for (let i = o.children.length - 1; i >= 0; i--) { const c = o.children[i]; prune(c); if (!c.isMesh && !c.children.length) o.remove(c); } };
    prune(r);
  }
  return g;
}

export function createCrowd(scene, sharp, puff = null, level = () => 'medium') {
  // ---- one instanced mesh per shape ----
  const meshes = {};
  const caps = {};
  const tpl = new THREE.Group();
  const entries = [];
  buildRig(tpl, (parent, key, slot, tag, p = [0, 0, 0], s = [1, 1, 1], r = null) => {
    const o = new THREE.Object3D();
    o.position.set(p[0], p[1], p[2]); o.scale.set(s[0], s[1], s[2]);
    if (r) o.rotation.set(r[0], r[1], r[2]);
    parent.add(o);
    entries.push({ o, key, slot, tag, name: tag || key });
    caps[key] = (caps[key] || 0) + 1;
    return o;
  });
  // parts that carry nothing are taken off the skeleton: their place on their joint is fixed
  for (const en of entries) {
    if (en.o.children.length) { en.joint = en.o; en.local = new THREE.Matrix4(); }
    else { en.joint = en.o.parent; en.o.updateMatrix(); en.local = en.o.matrix.clone(); en.o.parent.remove(en.o); }
    en.lod = CORE.has(en.name) || CORE.has(en.key) ? 0 : DETAIL.has(en.name) || en.key === 'hand' || en.key === 'face' ? 2 : 1;
  }
  const byTag = new Map();
  entries.forEach((en, i) => { if (en.tag) { if (!byTag.has(en.tag)) byTag.set(en.tag, []); byTag.get(en.tag).push(i); } });
  const always = entries.map((en, i) => (en.tag ? -1 : i)).filter((i) => i >= 0);

  const base = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const C = new THREE.Color();
  function meshFor(key) {
    if (meshes[key]) return meshes[key];
    const n = key === 'box' ? 7000 : key === 'cyl' ? 1600 : key === 'ball' ? 600 : Math.max(96, (caps[key] || 1) * 150);
    const material = key === 'face' ? new THREE.MeshLambertMaterial({ color: 0xffffff, map: faceTexture(), alphaTest: 0.5 })
      : key === 'farmTat' || key === 'uarmTat' ? new THREE.MeshLambertMaterial({ color: 0xffffff, map: tattooTexture() }) : base;
    const m = new THREE.InstancedMesh(GEO[key], material, n);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.setColorAt(0, C.setHex(0xffffff));
    m.instanceColor.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false;
    m.matrixAutoUpdate = false;   // (the instances carry their own places; the mesh itself never moves)
    m.castShadow = sharp && key !== 'face';
    m.receiveShadow = sharp;
    m.count = 0; m.n = 0; m.cap = n;
    scene.add(m);
    meshes[key] = m;
    return m;
  }
  for (const k of Object.keys(caps)) meshFor(k);
  meshFor('box'); meshFor('cyl');

  for (const en of entries) en.mesh = meshes[en.key];
  const M = new THREE.Matrix4(), S = new THREE.Vector3(), E = new THREE.Euler(0, 0, 0, 'YXZ');
  // colours in the renderer's working (linear) space, worked out once per hex
  const linear = new Map();
  function lin(hex) {
    let c = linear.get(hex);
    if (!c) { C.setHex(hex); c = [C.r, C.g, C.b]; linear.set(hex, c); }
    return c;
  }
  function putRGB(m, e, r, g, b) {
    const i = m.n;
    if (i >= m.cap) return;
    m.instanceMatrix.array.set(e, i * 16);
    const a = m.instanceColor.array, j = i * 3;
    a[j] = r; a[j + 1] = g; a[j + 2] = b;
    m.n = i + 1;
  }
  function put(key, matrix, hex) {
    const m = meshes[key] || meshFor(key), c = lin(hex);
    putRGB(m, matrix.elements, c[0], c[1], c[2]);
  }
  // a box at (x0 + rotated local offset), turned by yaw (furniture, dogs, little things)
  function boxAt(x0, z0, yaw, lx, ly, lz, w, h, d, hex, key = 'box') {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    M.makeRotationY(yaw); M.scale(S.set(w, h, d));
    M.setPosition(x0 + lx * c + lz * s, ly, z0 - lx * s + lz * c);
    put(key, M, hex);
  }
  // a thin box from point a to point b (a dog's lead)
  function line(ax, ay, az, bx, by, bz, t, hex) {
    const dx = bx - ax, dy = by - ay, dz = bz - az, len = Math.hypot(dx, dy, dz) || 0.01;
    E.set(-Math.atan2(dy, Math.hypot(dx, dz)), Math.atan2(dx, dz), 0);
    M.makeRotationFromEuler(E); M.scale(S.set(t, t, len)); M.setPosition((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
    put('box', M, hex);
  }

  // ---- how each person looks: worked out once from their look (sim/folk.js), kept ----
  const looks = new Map();
  function lookFor(e) {
    const key = (e.bag ? 1 : 0) + (e.food ? 2 : 0) + (e.phone ? 4 : 0) + '|' + (e.act || '') + '|' + (e.arm || '') + '|' + (e.cop ? 1 : 0) + (e.gun ? 1 : 0);
    let V = looks.get(e.id);
    if (V && V.key === key) return V;
    const L = e.look || makeLook(e.id, e.cop ? 'cop' : e.tough ? 'tough' : 'local');
    const r = (k) => dice(e.id, 600 + k);
    const show = new Set();
    const long = L.long || L.topKind === 'jacket';
    const bare = L.topKind === 'tank' || L.topKind === 'swim';
    show.add(L.topKind === 'big' ? 'bigTee' : L.heavy ? 'torsoH' : L.female ? 'torsoF' : 'torsoM');
    if (!long && !bare) show.add('sleeveShort');
    show.add(L.tattoo && !long ? 'tatF' : 'farmPlain');
    show.add('face');
    const legs = L.legs;
    if (legs === 'shorts' || (legs === 'swim' && !L.female)) show.add('shorts');
    if (legs === 'bike') show.add('bike');
    if (legs === 'skirt') show.add('skirt');
    if (legs === 'longskirt') show.add('longskirt');
    if (legs === 'dress') show.add('dress');
    if (L.sarong) show.add('sarong');
    if (L.socks) show.add('socks');
    show.add(L.shoeKind === 'sandal' || L.shoeKind === 'flip' ? 'sandal' : L.shoeKind === 'boot' ? 'boot' : 'shoe');
    const hairKind = { short: 'hairShort', buzz: 'hairBuzz', long: 'hairLong', bun: 'hairBun', pony: 'hairPony', curly: 'hairCurly', bald: null }[L.hair.kind];
    const HAT = { cap: 'cap', capBack: 'capBack', beanie: 'beanie', kippah: 'kippah', sunhat: 'sunhat', fedora: 'fedora', scarf: 'headscarf', helmet: 'helmet', flat: 'flatcap', band: 'band' };
    if (L.hat) show.add(HAT[L.hat]);
    if (hairKind && L.hat !== 'scarf' && L.hat !== 'helmet' && !(L.hat === 'beanie' && hairKind === 'hairBuzz')) show.add(hairKind === 'hairBun' && (L.hat === 'cap' || L.hat === 'sunhat') ? 'hairPony' : hairKind);
    if (L.beard === 'beard' || L.beard === 'stubble') show.add('beard');
    if (L.beard === 'stache') show.add('stache');
    if (L.glasses === 'sun') show.add('sunglasses'); else if (L.glasses === 'round') show.add('roundglasses');
    if (L.collar) show.add('collar');
    if (L.apron) show.add('apron');
    if (L.lanyard) show.add('lanyard');
    if (L.tzitzit) show.add('tzitzit');
    if (L.scarf) show.add('scarf');
    if (L.belt) show.add('belt');
    const act = e.act;
    // what they carry
    const carry = new Set(L.carry);
    for (const c of carry) {
      if (c === 'shopbags') { show.add('shopbag'); show.add('shopbag2'); }
      else if (c === 'paddles') show.add('paddle');
      else if (c === 'backpack') { show.add('backpack'); show.add('straps'); }
      else if (c === 'bigpack') { show.add('bigpack'); show.add('straps'); }
      else if (c === 'guitar') show.add(act === 'busk' ? 'guitar' : 'guitarBack');
      else if (c === 'phone') { /* (ped.phone decides) */ }
      else show.add(c);
    }
    if (e.phone) show.add('phone');
    if (e.bag) show.add('shopbag');
    if (e.food) show.add('pita');
    if (act === 'flare') show.add('flare');
    if (act === 'fan' && r(1) < 0.35) show.add('scarfUp');
    if (act === 'selfie' || act === 'film' || act === 'speaker' || act === 'check') { show.add('phoneR'); show.delete('coffee'); show.delete('icecoffee'); }
    if (act === 'drum') show.add('drum');
    if (act === 'coffee') show.add('coffee');
    if (act === 'paper') show.add('paper');
    if (act === 'drink') show.add('beer');
    if (act === 'parrot') show.add('parrot');
    if (act === 'suitScoot') show.add('kidscoot');
    if (act === 'busk') show.delete('guitarBack');
    if (e.arm === 'bat') show.add('iBat');
    if (e.arm === 'knife') show.add('iKnife');
    if (e.cop || e.gun) show.add('pistol');   // (armed toughs and rival crews carry one too)
    if (show.has('phoneR') || show.has('pita') || show.has('beer')) { show.delete('coffee'); show.delete('icecoffee'); show.delete('tote'); show.delete('shopbag'); }
    if (show.has('phone') && (show.has('handbag') || show.has('paper') || show.has('shopbag2'))) show.delete('phone');
    // colours
    const skin = L.skin;
    const mix = (a, b, k) => { const ca = new THREE.Color(a), cb = new THREE.Color(b); return ca.lerp(cb, k).getHex(); };
    const covered = legs === 'long' || legs === 'leggings';
    const col = {
      skin, hair: L.hair.c, top: L.top, sleeve: long ? L.sleeve : skin, cuff: L.sleeve, farm: long ? L.sleeve : skin,
      pants: L.pants, thigh: covered ? L.pants : skin, shin: covered ? L.pants : skin, shoe: L.shoe, hat: L.hatC,
      skirt: legs === 'dress' ? L.top : L.pants, sarong: L.sarong || 0xffffff, collar: L.collar || 0xffffff, apron: L.apron || 0xffffff,
      scarf1: L.scarf ? L.scarf[0] : 0xffffff, scarf2: L.scarf ? L.scarf[1] : 0xffffff, flag1: L.flagC ? L.flagC[0] : 0xffffff, flag2: L.flagC ? L.flagC[1] : 0xffffff,
      belt: L.belt || 0x222222, strap: L.uniform ? 0x4b5733 : 0x2a2a2a, bag: BAGS[Math.floor(r(2) * BAGS.length)], surf: [0xf4f4f0, 0x3ab8d8, 0xf2c84a][Math.floor(r(3) * 3)],
      towel: TOWELS[Math.floor(r(4) * TOWELS.length)], stroller: [0x2a2a2a, 0x5a6a7a, 0xb8a890, 0x6a8a6a][Math.floor(r(5) * 4)], trolley: [0x2a5a9a, 0xb83a3a, 0x3a3a3a, 0x6a4a8a][Math.floor(r(6) * 4)],
      baby: L.babyC || 0xbfe3d0,
    };
    if (L.beard === 'stubble') col.hair = L.hair.c;
    const beardC = L.beard === 'stubble' ? mix(skin, L.hair.c, 0.45) : L.hair.c;
    const idx = [], hexes = [];
    for (const i of always) { idx.push(i); hexes.push(colourOf(entries[i], col)); }
    for (const t of show) for (const i of byTag.get(t) || []) { idx.push(i); hexes.push(t === 'beard' ? beardC : colourOf(entries[i], col)); }
    const ents = idx.map((i) => entries[i]), rgb = new Float32Array(hexes.length * 3);
    hexes.forEach((h, k) => { const c = lin(h); rgb[k * 3] = c[0]; rgb[k * 3 + 1] = c[1]; rgb[k * 3 + 2] = c[2]; });
    // shape and gait: not everybody walks the same way
    const gait = { stride: (L.old ? 0.65 : 0.85) + r(7) * 0.3, swing: 0.6 + r(8) * 0.7, bounce: 0.5 + r(9) * 1.1, look: r(10) };
    V = { key, ents, rgb, L, gait, tall: L.tall, wide: L.wide, heavy: L.heavy, old: L.old, push: carry.has('stroller') ? 'stroller' : carry.has('trolley') ? 'trolley' : null };
    looks.set(e.id, V);
    return V;
  }
  const colourOf = (en, col) => (typeof en.slot === 'number' ? en.slot : col[en.slot] ?? 0x888888);

  // ---- a person ----
  const u = tpl.userData, head = u.head;
  let frame = 0;
  // last frame's body parts again (far people: see person)
  function replay(V) {
    const ents = V.ents, rgb = V.rgb, memo = V.memo, lod = V.memoLod;
    let m = 0;
    for (let k = 0; k < ents.length; k++) {
      const en = ents[k];
      if (en.lod > lod) continue;
      const mesh = en.mesh, i = mesh.n;
      if (i < mesh.cap) {
        const A = mesh.instanceMatrix.array, o = i * 16, q = m * 16;
        for (let j = 0; j < 16; j++) A[o + j] = memo[q + j];
        const C = mesh.instanceColor.array, j3 = i * 3;
        C[j3] = rgb[k * 3]; C[j3 + 1] = rgb[k * 3 + 1]; C[j3 + 2] = rgb[k * 3 + 2];
        mesh.n = i + 1;
      }
      m++;
    }
    V.memoF = -9;   // (posed for real next frame)
  }
  function person(e, now, dist) {
    const V = lookFor(e);
    // people further off (beyond the near ones with all their small details): posed every other frame, the frame in
    // between draws last frame's pose again (a walker moves ~2 cm in a frame: nobody sees that 30 m+ away, and it
    // halves the cost of the people down the street)
    if (dist > NEAR && V.memoF === frame - 1 && ((e.id + frame) & 1) && V.memoLod === (dist > FAR ? 0 : 1)) { replay(V); return; }
    tpl.position.set(e.x, 0, e.z);
    tpl.rotation.set(0, e.yaw, 0);
    tpl.scale.set(V.wide, V.tall, V.wide);
    const thick = V.heavy ? 1.14 : 1;
    u.legL.scale.set(thick, 1, thick); u.legR.scale.set(thick, 1, thick);
    u.armL.scale.set(thick, 1, thick); u.armR.scale.set(thick, 1, thick);
    posePerson(tpl, e, now, V.gait);
    if (dist < FAR) actPose(e, V, now);
    if (e.role && EXTRA_ROLES.has(e.role)) extraPose(tpl, e, now);
    tpl.updateMatrixWorld(true);
    const lod = dist > FAR ? 0 : dist > NEAR ? 1 : 2;
    const ents = V.ents, rgb = V.rgb, me = M.elements;
    const memo = lod < 2 ? (V.memo || (V.memo = new Float32Array(ents.length * 16))) : null;
    let m = 0;
    for (let k = 0; k < ents.length; k++) {
      const en = ents[k];
      if (en.lod > lod) continue;
      M.multiplyMatrices(en.joint.matrixWorld, en.local);
      putRGB(en.mesh, me, rgb[k * 3], rgb[k * 3 + 1], rgb[k * 3 + 2]);
      if (memo) { memo.set(me, m * 16); m++; }
    }
    V.memoF = memo ? frame : -9; V.memoLod = lod;
    if (e.role && EXTRA_ROLES.has(e.role) && dist < 110) extraBoxes(e, now);
    if (e.dizzyT > 0 && dist < 60) {
      // little stars going round the head
      const hx = head.matrixWorld.elements[12], hy = head.matrixWorld.elements[13], hz = head.matrixWorld.elements[14];
      for (let k = 0; k < 3; k++) {
        const a = now * 6 + k * 2.1;
        boxAt(hx + Math.cos(a) * 0.3, hz + Math.sin(a) * 0.3, a, 0, hy + 0.45, 0, 0.09, 0.09, 0.09, 0xffe066);
      }
    }
  }

  // ---- what people are doing: arms, heads, little bounces ----
  const upright = (e) => !e.air && !e.lying && e.state !== 'dead' && !(e.downT > 0) && !(e.upT > 0);
  function actPose(e, V, now) {
    if (!upright(e)) return;
    const L = u.armL, R = u.armR, eL = L.userData.elbow, eR = R.userData.elbow, sp = u.spine, id = e.id, act = e.act;
    const walking = e.moving && (e.state === 'walk' || e.state === 'browse' || e.state === 'queue');
    const since = now - (e.swingT ?? -10);
    // carrying something: the arm holding it stops swinging
    if (walking || e.state === 'sit' && e.pose === 'stand') {
      if (V.push === 'stroller') { L.rotation.x = R.rotation.x = -1.0; eL.rotation.x = eR.rotation.x = -0.45; L.rotation.z = 0.12; R.rotation.z = -0.12; }
      else if (V.push === 'trolley') { R.rotation.x = 0.35; eR.rotation.x = -0.1; R.rotation.z = 0.15; }
      else if (V.L.carry.includes('coffee') || V.L.carry.includes('icecoffee')) { R.rotation.x = -0.35; eR.rotation.x = -1.35; }
      else if (V.L.carry.includes('surf')) { R.rotation.x = 0; R.rotation.z = 0.32; eR.rotation.x = -0.2; }
      if (V.L.carry.includes('babycarrier')) { L.rotation.x = -0.4; eL.rotation.x = -1.6; L.rotation.z = 0.25; }
    }
    if (V.old && e.state !== 'flee') sp.rotation.x += 0.16;
    // heads: people look around, at shop windows, at each other
    if (walking && V.gait.look < 0.5) head.rotation.y = Math.sin(now * 0.35 + id) * 0.55 * Math.max(0, Math.sin(now * 0.13 + id * 3));
    if (e.lead && !e.lead.moving) head.rotation.y = 0.3 * Math.sin(now * 0.7 + id);
    if (e.pauseT > 0 && !e.phone) head.rotation.y = Math.sin(now * 0.6 + id) * 0.6;
    if (e.hopT > 0) { L.rotation.x = -2.2; R.rotation.x = -2.0; L.rotation.z = -0.4; R.rotation.z = 0.4; }
    if (e.food && walking && Math.sin(now * 0.9 + id) > 0.6) { R.rotation.x = -0.6; eR.rotation.x = -2.0; }
    if (e.state === 'duck') {
      // the seller ducks down behind the stall, hands over the head
      tpl.position.y -= 0.5; sp.rotation.x = 0.7;
      u.legL.rotation.x = u.legR.rotation.x = -1.5; u.legL.userData.knee.rotation.x = u.legR.userData.knee.rotation.x = 2.1;
      L.rotation.x = R.rotation.x = -2.6; eL.rotation.x = eR.rotation.x = -1.8;
      return;
    }
    if (!act || e.state === 'flee') return;
    const w = Math.sin(now * 6 + id);
    switch (act) {
      case 'vend': {
        if (now - (e.sell ?? -10) < 2.4) { R.rotation.x = -1.3; eR.rotation.x = -0.3; }   // handing the bag over
        else if (since < 1.6) { R.rotation.x = -2.5 + Math.sin(now * 9) * 0.35; R.rotation.z = 0.3; eR.rotation.x = -0.5; L.rotation.x = -1.0; eL.rotation.x = -0.8; head.rotation.x = -0.15; }
        else { L.rotation.x = R.rotation.x = -0.55; eL.rotation.x = eR.rotation.x = -0.9; head.rotation.y = Math.sin(now * 0.5 + id) * 0.5; }
        break;
      }
      case 'craft': L.rotation.x = R.rotation.x = -0.5; eL.rotation.x = eR.rotation.x = -1.0; if (since < 1.6) { R.rotation.x = -1.6 + w * 0.3; } break;
      case 'argue': {
        // big Israeli hand gestures: both hands, fingers together, up and down
        const k = since < 1.8 ? 1 : 0.45;
        L.rotation.x = -1.0 - Math.max(0, Math.sin(now * 5.5 + id)) * 0.9 * k; L.rotation.z = -0.35; eL.rotation.x = -1.4 + Math.sin(now * 7 + id) * 0.4 * k;
        R.rotation.x = -0.9 - Math.max(0, Math.sin(now * 5.5 + id + 2)) * 1.0 * k; R.rotation.z = 0.35; eR.rotation.x = -1.3 + Math.sin(now * 6 + id) * 0.5 * k;
        sp.rotation.x = 0.08 * k; head.rotation.x = -0.1 + Math.sin(now * 4 + id) * 0.1 * k; head.rotation.y = Math.sin(now * 1.3 + id) * 0.25;
        break;
      }
      case 'fan': case 'flare': case 'drum': {
        // jumping in time with their side, scarves and arms up
        const ph = now * 4.2 + (e.fanSide || 0) * 1.7, jump = Math.max(0, Math.sin(ph));
        if (act !== 'drum') { tpl.position.y += jump * 0.22; u.legL.userData.knee.rotation.x = u.legR.userData.knee.rotation.x = (1 - jump) * 0.5; u.legL.rotation.x = u.legR.rotation.x = -(1 - jump) * 0.3; }
        if (act === 'drum') { L.rotation.x = -0.7; R.rotation.x = -0.7; eL.rotation.x = -0.9 - Math.max(0, Math.sin(now * 12)) * 0.6; eR.rotation.x = -0.9 - Math.max(0, Math.sin(now * 12 + Math.PI)) * 0.6; }
        else if (act === 'flare' || V.L.carry.includes('flag')) { R.rotation.x = -2.9 + Math.sin(ph) * 0.3; eR.rotation.x = -0.1; L.rotation.x = -2.4 + Math.sin(ph + 1) * 0.4; L.rotation.z = -0.3; }
        else if (id % 2) { L.rotation.x = R.rotation.x = -2.9; L.rotation.z = -0.25; R.rotation.z = 0.25; eL.rotation.x = eR.rotation.x = -0.2 - jump * 0.3; }
        else { R.rotation.x = -2.8 + Math.sin(ph) * 0.4; eR.rotation.x = -0.4; L.rotation.x = -0.8; eL.rotation.x = -1.2; }
        break;
      }
      case 'tavla': {
        // over the backgammon board: one hand moves the pieces, slams the dice
        L.rotation.x = -0.6; eL.rotation.x = -1.0; head.rotation.x = 0.35; sp.rotation.x = 0.2;
        R.rotation.x = -1.0 - (since < 0.6 ? 0.8 * (1 - since / 0.6) : Math.max(0, Math.sin(now * 1.3 + id)) * 0.3); eR.rotation.x = -0.6;
        break;
      }
      case 'busk': L.rotation.x = -0.7; eL.rotation.x = -1.4; L.rotation.z = 0.2; R.rotation.x = -0.45; eR.rotation.x = -1.0 + Math.sin(now * 10) * 0.18; head.rotation.z = Math.sin(now * 2 + id) * 0.12; tpl.position.y += Math.abs(Math.sin(now * 3)) * 0.02; break;
      case 'listen': head.rotation.x = Math.max(0, Math.sin(now * 3 + id)) * 0.15; L.rotation.z = -0.05; tpl.rotation.y += Math.sin(now * 1.5 + id) * 0.05; break;
      case 'film': case 'selfie': R.rotation.x = act === 'selfie' ? -2.3 : -1.5; R.rotation.z = act === 'selfie' ? 0.45 : 0; eR.rotation.x = act === 'selfie' ? -0.2 : -0.5; head.rotation.z = act === 'selfie' ? 0.15 : 0; if (act === 'selfie') head.rotation.y = 0.35; break;
      case 'handsup': L.rotation.x = R.rotation.x = -2.9; L.rotation.z = -0.25; R.rotation.z = 0.25; eL.rotation.x = eR.rotation.x = -0.25 + Math.sin(now * 9 + id) * 0.08; head.rotation.x = -0.1; break;   // a hold-up (sim/heist.js)
      case 'pose': L.rotation.x = -0.4; L.rotation.z = -0.9; eL.rotation.x = -1.6; head.rotation.z = -0.15; break;
      case 'check': R.rotation.x = -0.8; eR.rotation.x = -1.3; head.rotation.x = 0.45; L.rotation.z = -0.5; eL.rotation.x = -1.6; break;
      case 'dance': {
        // a take for the camera: bounce, arms, a turn
        const b = now * 5 + id;
        tpl.position.y += Math.abs(Math.sin(b)) * 0.08;
        L.rotation.x = -1.6 + Math.sin(b) * 1.2; R.rotation.x = -1.6 - Math.sin(b) * 1.2; L.rotation.z = -0.5; R.rotation.z = 0.5; eL.rotation.x = eR.rotation.x = -0.6;
        sp.rotation.y = Math.sin(b * 0.5) * 0.35; u.legL.rotation.x = Math.sin(b) * 0.3; u.legR.rotation.x = -Math.sin(b) * 0.3; head.rotation.z = Math.sin(b * 0.5) * 0.2;
        break;
      }
      case 'taichi': {
        const b = now * 0.7 + (e.life || 0);
        L.rotation.x = -1.2 + Math.sin(b) * 0.6; R.rotation.x = -1.2 + Math.sin(b + 1.2) * 0.6; L.rotation.z = -0.4 - Math.cos(b) * 0.3; R.rotation.z = 0.4 + Math.cos(b + 1.2) * 0.3;
        eL.rotation.x = eR.rotation.x = -0.5; u.legL.rotation.x = -0.3; u.legR.rotation.x = 0.2; u.legL.userData.knee.rotation.x = u.legR.userData.knee.rotation.x = 0.5; tpl.position.y -= 0.06;
        break;
      }
      case 'feed': {
        tpl.position.y -= 0.32; sp.rotation.x = 0.55; u.legL.rotation.x = -1.2; u.legR.rotation.x = -0.6; u.legL.userData.knee.rotation.x = 1.9; u.legR.userData.knee.rotation.x = 1.6;
        R.rotation.x = -0.9; eR.rotation.x = -0.3; head.rotation.x = 0.3;
        break;
      }
      case 'cup': L.rotation.x = R.rotation.x = -0.5; eL.rotation.x = eR.rotation.x = -1.1; head.rotation.x = 0.35; break;
      case 'paper': L.rotation.x = R.rotation.x = -0.75; eL.rotation.x = eR.rotation.x = -1.1; L.rotation.z = 0.25; R.rotation.z = -0.25; head.rotation.x = 0.3; break;
      case 'chat': if (Math.sin(now * 0.8 + id) > 0.3) { R.rotation.x = -0.8; eR.rotation.x = -1.3 + Math.sin(now * 6 + id) * 0.3; } head.rotation.y = Math.sin(now * 0.4 + id) * 0.4; break;
      case 'order': if (Math.sin(now * 0.7 + id) > 0.2) { R.rotation.x = -1.6; eR.rotation.x = -0.4; } break;
      case 'drink': R.rotation.x = -0.4; eR.rotation.x = -1.5 - Math.max(0, Math.sin(now * 0.6 + id)) * 0.8; break;
      case 'look': head.rotation.x = 0.45; sp.rotation.x = 0.15; R.rotation.x = -0.7; eR.rotation.x = -0.6; break;
      case 'eat': break;
      case 'speaker': R.rotation.x = -1.2; eR.rotation.x = -1.3; L.rotation.x = -0.6 - Math.max(0, w) * 0.6; eL.rotation.x = -1.0; L.rotation.z = -0.3; break;
      case 'roller': {
        // gliding on skates: long slow pushes out to the side, arms swinging wide
        const s = Math.sin(e.walkPhase * 0.45);
        u.legL.rotation.x = u.legR.rotation.x = 0; u.legL.rotation.z = -Math.max(0, s) * 0.35; u.legR.rotation.z = Math.max(0, -s) * 0.35;
        u.legL.userData.knee.rotation.x = u.legR.userData.knee.rotation.x = 0.35; sp.rotation.x = 0.3; L.rotation.x = s * 0.9; R.rotation.x = -s * 0.9; L.rotation.z = -0.2; R.rotation.z = 0.2; tpl.position.y += 0.04;
        break;
      }
      case 'suitScoot': {
        u.legL.rotation.x = 0; u.legL.userData.knee.rotation.x = 0.1; u.legR.rotation.x = Math.sin(e.walkPhase * 0.6) * 0.7 - 0.1; u.legR.userData.knee.rotation.x = 0.3;
        L.rotation.x = R.rotation.x = -0.95; eL.rotation.x = eR.rotation.x = -0.3; tpl.position.y += 0.08; sp.rotation.x = 0.12;
        break;
      }
    }
  }

  // ---- Israeli street roles: poses and the things they carry ----
  function extraPose(g, e, now) {
    const id = e.id, L = u.armL, R = u.armR;
    if (!upright(e)) return;
    const wave = Math.sin(now * 9 + id);
    if ((e.role === 'courier' || e.role === 'escoot') && e.state === 'walk') {
      // riding: legs still (one forward on the bike), hands on the bars
      u.legL.rotation.x = e.role === 'courier' ? Math.sin(e.walkPhase * 0.8) * 0.5 - 0.4 : 0; u.legR.rotation.x = e.role === 'courier' ? -Math.sin(e.walkPhase * 0.8) * 0.5 - 0.4 : 0.15;
      u.legL.userData.knee.rotation.x = e.role === 'courier' ? 0.7 : 0; u.legR.userData.knee.rotation.x = e.role === 'courier' ? 0.9 : 0;
      L.rotation.x = R.rotation.x = -1.1; L.userData.elbow.rotation.x = R.userData.elbow.rotation.x = -0.2;
      g.position.y += e.role === 'courier' ? 0.35 : 0.15;
    } else if ((e.role === 'fare' || e.role === 'customer') && e.state === 'wait') {
      R.rotation.x = -2.8; R.rotation.z = 0.35 + wave * 0.35;   // waving you down
    } else if (e.role === 'drum' && e.state === 'sit') {
      const k = now - (e.swingT ?? -10) < 0.1;
      L.rotation.x = k ? -0.9 : -0.5; R.rotation.x = k ? -0.4 : -0.9;
    } else if (e.role === 'dance' && e.state === 'sit') {
      L.rotation.x = -2.6 + Math.sin(now * 5 + id) * 0.5; R.rotation.x = -2.6 - Math.sin(now * 5 + id) * 0.5;
      u.legL.rotation.x = Math.sin(now * 5 + id) * 0.3; g.rotation.z = Math.sin(now * 2.5 + id) * 0.12;
      g.position.y += Math.abs(Math.sin(now * 5 + id)) * 0.12;
    } else if (e.role === 'volley' && e.state === 'volley') {
      const t = now - (e.swingT ?? -10);
      L.rotation.x = R.rotation.x = t < 0.4 ? -2.9 : -0.6; L.rotation.z = -0.15; R.rotation.z = 0.15;
    } else if (e.role === 'foot' && e.state === 'volley') {
      // footvolley and keepy-uppy: a kick (or a header), arms out for balance
      const t = now - (e.swingT ?? -10);
      if (t < 0.35 && e.kick) { u.legR.rotation.x = -1.3 * Math.sin((t / 0.35) * Math.PI); }
      L.rotation.z = -0.5; R.rotation.z = 0.5;
    } else if (e.role === 'gym' && e.state === 'gym') {
      const dip = e.gymAt && e.gymAt.type === 'bars';
      L.rotation.x = R.rotation.x = dip ? 0 : Math.PI;
      g.position.y += dip ? 0.5 + Math.abs(Math.sin(now * 2.2 + id)) * 0.3 : 0.25 + Math.abs(Math.sin(now * 1.6 + id)) * 0.55;
      u.legL.rotation.x = u.legR.rotation.x = 0.3;
    } else if (e.role === 'artik') {
      L.rotation.x = -0.4;
    }
  }
  function extraBoxes(e, now) {
    if (!upright(e)) return;
    const y = e.yaw, x = e.x, z = e.z;
    if (e.role === 'courier' && e.state === 'walk') {
      // a city bike, and the big light-blue food box on the back
      for (const lz of [0.55, -0.55]) boxAt(x, z, y, 0, 0.34, lz, 0.05, 0.68, 0.68, 0x1a1a1a, 'cyl');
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
      boxAt(x, z, y, 0, 0.3, 0.45, 0.34, 0.5, 0.34, 0x8a5a32, 'cyl');   // a darbuka-style hand drum between the knees
      boxAt(x, z, y, 0, 0.56, 0.45, 0.36, 0.03, 0.36, 0xf0e6d0, 'cyl');
    } else if (e.role === 'artik') {
      boxAt(x, z, y, 0.42, 0.85, 0, 0.32, 0.4, 0.55, 0x1e88e5);   // the cooler box on a strap
      boxAt(x, z, y, 0.42, 1.06, 0, 0.34, 0.04, 0.57, 0xffffff);
    }
  }

  function dog(d, now) {
    const k = d.big ? 1.35 : d.small ? 0.7 : 1, col = DOG_COLORS[d.color % DOG_COLORS.length], y = d.yaw;
    const lie = !d.moving && d.lie;
    const step = d.moving ? Math.sin(now * 16 + d.id) * 0.07 * k : 0, low = lie ? -0.17 * k : 0;
    boxAt(d.x, d.z, y, 0, 0.32 * k + low, 0, 0.24 * k, 0.22 * k, 0.55 * k, col);
    boxAt(d.x, d.z, y, 0, 0.45 * k + low * (lie ? 1.3 : 1), 0.33 * k, 0.2 * k, 0.2 * k, 0.2 * k, col);
    boxAt(d.x, d.z, y, 0, 0.41 * k + low * 1.3, 0.47 * k, 0.11 * k, 0.1 * k, 0.12 * k, 0x2a2018);
    for (const sx of [-1, 1]) boxAt(d.x, d.z, y, sx * 0.08 * k, 0.53 * k + low * 1.3, 0.29 * k, 0.05 * k, 0.12 * k, 0.07 * k, 0x3a2a1a);
    const wag = Math.sin(now * (d.moving ? 18 : 9) + d.id) * 0.08;
    boxAt(d.x, d.z, y + wag * 3, 0, 0.42 * k + low, -0.33 * k, 0.05 * k, 0.05 * k, 0.2 * k, col);
    if (lie) for (const sx of [-1, 1]) boxAt(d.x, d.z, y, sx * 0.08 * k, 0.05 * k, 0.3 * k, 0.06 * k, 0.06 * k, 0.22 * k, col);
    else for (const [sx, sz, ph] of [[-1, 1, 1], [1, 1, -1], [-1, -1, -1], [1, -1, 1]]) boxAt(d.x, d.z, y, sx * 0.08 * k, 0.11 * k, sz * 0.19 * k + step * ph, 0.06 * k, 0.22 * k, 0.07 * k, col);
    if (!d.free && d.owner && d.owner.state !== 'dead' && !d.owner.air && !lie) {
      const o = d.owner, c = Math.cos(o.yaw), s = Math.sin(o.yaw);
      line(o.x + c * 0.3, 0.78, o.z - s * 0.3, d.x + Math.sin(y) * 0.38 * k, 0.45 * k, d.z + Math.cos(y) * 0.38 * k, 0.02, 0xd23a3a);
    }
  }

  function decor(d, now) {
    const y = d.yaw, x = d.x, z = d.z;
    switch (d.kind) {
      case 'table': {
        const [top, leg] = CAFE[d.color % CAFE.length];
        boxAt(x, z, y, 0, 0.74, 0, 0.75, 0.04, 0.75, top, 'cyl');
        boxAt(x, z, y, 0, 0.37, 0, 0.07, 0.72, 0.07, leg);
        boxAt(x, z, y, 0, 0.02, 0, 0.45, 0.04, 0.45, leg, 'cyl');
        boxAt(x, z, y, 0.12, 0.8, 0.05, 0.08, 0.1, 0.08, 0xffffff, 'cyl');   // a coffee cup
        break;
      }
      case 'chair': {
        const [, wood] = CAFE[d.color % CAFE.length];
        boxAt(x, z, y, 0, 0.44, 0, 0.44, 0.05, 0.44, wood);
        boxAt(x, z, y, 0, 0.7, -0.2, 0.44, 0.5, 0.05, wood);
        for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) boxAt(x, z, y, a * 0.18, 0.21, b * 0.18, 0.04, 0.42, 0.04, wood);
        break;
      }
      case 'plastic': {
        // the white (or blue, or red) plastic chair outside every door in Kerem HaTeimanim
        const c = PLASTIC[d.color % PLASTIC.length];
        boxAt(x, z, y, 0, 0.42, 0, 0.46, 0.04, 0.44, c);
        boxAt(x, z, y, 0, 0.68, -0.21, 0.46, 0.48, 0.03, c);
        for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) boxAt(x, z, y, a * 0.2, 0.2, b * 0.19, 0.04, 0.42, 0.04, c);
        for (const a of [-1, 1]) boxAt(x, z, y, a * 0.23, 0.58, 0, 0.04, 0.03, 0.4, c);
        break;
      }
      case 'tavla': {
        // a folding backgammon board on a stool between the chairs
        boxAt(x, z, y, 0, 0.25, 0, 0.36, 0.5, 0.36, 0x6a4a2a);
        boxAt(x, z, y, 0, 0.52, 0, 0.62, 0.04, 0.42, 0x8a5a2a);
        boxAt(x, z, y, 0, 0.545, 0, 0.56, 0.01, 0.36, 0xe8d8b0);
        for (let i = 0; i < 6; i++) boxAt(x, z, y, -0.24 + i * 0.096, 0.555, 0.1, 0.035, 0.02, 0.035, i % 2 ? 0x1a1a1a : 0xf4f4f0, 'cyl');
        boxAt(x, z, y, 0.05, 0.56, -0.05, 0.025, 0.025, 0.025, 0xffffff);
        break;
      }
      case 'ledge': boxAt(x, z, y, 0, 0.21, -0.1, d.len || 2, 0.42, 0.5, 0xd8d0c0); break;
      case 'case': boxAt(x, z, y, 0, 0.05, 0, 0.42, 0.1, 0.95, 0x2a2a2a); boxAt(x, z, y, 0, 0.1, 0, 0.36, 0.02, 0.85, 0x8a2a3a); break;
      case 'craft': {
        boxAt(x, z, y, 0, 0.72, 0, 0.8, 0.04, 1.7, 0xf4f0e4);
        for (const a of [-0.7, 0.7]) boxAt(x, z, y, 0, 0.36, a, 0.7, 0.7, 0.04, 0xe8e0d0);
        const goods = [0xd84a4a, 0x4a8ad8, 0xe8b23a, 0x58b368, 0xb07ad8, 0xffffff];
        for (let i = 0; i < 6; i++) boxAt(x, z, y, (i % 2 - 0.5) * 0.35, 0.78, -0.6 + Math.floor(i / 2) * 0.55, 0.18, 0.08 + (i % 3) * 0.04, 0.22, goods[(i + d.color) % goods.length]);
        boxAt(x, z, y, 0, 1.9, 0, 1.0, 0.03, 1.9, [0xf2f2f2, 0xe8c070, 0x9ad0e0, 0xe8a0a0][d.color % 4]);   // a little sunshade
        for (const a of [-0.85, 0.85]) boxAt(x, z, y, 0.45, 0.95, a, 0.03, 1.9, 0.03, 0x8a8a8a);
        break;
      }
      case 'tripod': {
        boxAt(x, z, y, 0, 0.75, 0, 0.03, 1.5, 0.03, 0x1a1a1a);
        for (let i = 0; i < 3; i++) { const a = i * 2.1; line(x, 0.75, z, x + Math.sin(a) * 0.35, 0, z + Math.cos(a) * 0.35, 0.025, 0x1a1a1a); }
        boxAt(x, z, y, 0, 1.55, 0, 0.08, 0.15, 0.015, 0x15161a);
        boxAt(x, z, y, 0, 1.55, -0.02, 0.36, 0.36, 0.03, 0xfff6e0, 'cyl');   // the ring light
        break;
      }
      case 'bowl': boxAt(x, z, y, 0, 0.03, 0, 0.18, 0.05, 0.18, 0xd8d8d8, 'cyl'); boxAt(x, z, y, 0, 0.06, 0, 0.14, 0.02, 0.14, 0x8a5a32, 'cyl'); break;
      case 'cup': boxAt(x, z, y, 0, 0.05, 0, 0.08, 0.1, 0.08, 0xf4f0e8, 'cyl'); break;
      case 'bags': boxAt(x, z, y, 0, 0.2, 0, 0.4, 0.4, 0.3, 0x5a5a6a); boxAt(x, z, y, 0.15, 0.14, 0.3, 0.3, 0.28, 0.25, 0x3a4a3a); break;
      case 'barrier': {
        // a blue police crowd barrier
        boxAt(x, z, y, 0, 1.0, 0, 2.0, 0.05, 0.05, 0x2a5aa8);
        boxAt(x, z, y, 0, 0.55, 0, 2.0, 0.05, 0.05, 0x2a5aa8);
        for (let i = -4; i <= 4; i++) boxAt(x, z, y, i * 0.22, 0.6, 0, 0.025, 0.85, 0.025, 0xc0c8d0);
        for (const a of [-0.95, 0.95]) boxAt(x, z, y, a, 0.05, 0, 0.06, 0.1, 0.6, 0x2a5aa8);
        break;
      }
      case 'towel': boxAt(x, z, y, 0, -0.035, 0, 0.85, 0.02, 1.9, TOWELS[d.color % TOWELS.length]); boxAt(x, z, y, 0, -0.03, 0.5, 0.86, 0.02, 0.2, 0xffffff); break;
      case 'cooler': boxAt(x, z, y, 0, 0.2, 0, 0.55, 0.36, 0.38, COOLERS[d.color % 3]); boxAt(x, z, y, 0, 0.4, 0, 0.58, 0.06, 0.41, 0xf2f2f2); break;
    }
  }

  // the ball flying between two matkot players, in a high arc
  function ball(e, now) {
    const r = e.rally, a = r.a, b = r.b;
    const t = (now - r.t0) / r.period, k = Math.floor(t), f = t - k;
    const from = k % 2 ? b : a, to = k % 2 ? a : b;
    const hand = (q) => [q.x + Math.sin(q.yaw) * 0.45 + Math.cos(q.yaw) * 0.3, q.z + Math.cos(q.yaw) * 0.45 - Math.sin(q.yaw) * 0.3];
    const [fx, fz] = hand(from), [tx, tz] = hand(to);
    boxAt(fx + (tx - fx) * f, fz + (tz - fz) * f, 0, 0, 1.3 + Math.sin(Math.PI * f) * r.h, 0, 0.08, 0.08, 0.08, 0x1a1a1a, 'ball');
  }

  let tidyT = 0, people = 0;
  function update(world, now, px, pz, camYaw) {
    frame++;
    for (const k in meshes) meshes[k].n = 0;
    people = 0;
    [NEAR, FAR, SEE, DOGS, THINGS] = LOD[level()] || LOD.medium;
    const fx = Math.sin(camYaw), fz = Math.cos(camYaw);
    // skip what is well behind the camera, and what is far away
    const visible = (x, z, r) => {
      const dx = x - px, dz = z - pz;
      if (Math.abs(dx) > r || Math.abs(dz) > r) return -1;
      if (dx * fx + dz * fz < -14) return -1;
      return Math.hypot(dx, dz);
    };
    if (!OFF.crowd) for (const e of world.peds) {
      const d = visible(e.x, e.z, SEE);
      if (d >= 0) { person(e, now, d); people++; }
      if (d >= 0 && e.role === 'matkot' && e.rally && e.rally.a === e && e.state === 'play' && e.mate && e.mate.state === 'play') ball(e, now);
    }
    if (world.dogs && !OFF.pets) for (const d of world.dogs) if (visible(d.x, d.z, DOGS) >= 0) dog(d, now);
    if (world.decor && !OFF.extras) for (const d of world.decor) if (visible(d.x, d.z, THINGS) >= 0) decor(d, now);
    // football flares: red light and smoke
    if (puff) for (const ev of world.events) if (ev.type === 'flare' && Math.abs(ev.x - px) < 120 && Math.abs(ev.z - pz) < 120) {
      const q = world.peds.find((e) => e.id === ev.id);
      const x = q ? q.x + Math.sin(q.yaw) * 0.25 + Math.cos(q.yaw) * 0.3 : ev.x, z = q ? q.z + Math.cos(q.yaw) * 0.25 - Math.sin(q.yaw) * 0.3 : ev.z;
      puff('ember', x, 2.45, z, (Math.random() - 0.5) * 0.6, 1 + Math.random(), (Math.random() - 0.5) * 0.6, 0.35, 0.18);
      puff(ev.side ? 'grey' : 'smoke', x, 2.6, z, (Math.random() - 0.5) * 0.8, 1.6 + Math.random(), (Math.random() - 0.5) * 0.8, 2.6, 0.9);
    }
    for (const k in meshes) {
      const m = meshes[k];
      m.count = m.n;
      // only the part of the buffers in use is sent to the graphics chip (not all of the thousands of slots)
      if (m.n) {
        m.instanceMatrix.clearUpdateRanges(); m.instanceMatrix.addUpdateRange(0, m.n * 16); m.instanceMatrix.needsUpdate = true;
        m.instanceColor.clearUpdateRanges(); m.instanceColor.addUpdateRange(0, m.n * 3); m.instanceColor.needsUpdate = true;
      }
    }
    // forget the looks of people long gone
    if ((tidyT += 1) > 600) {
      tidyT = 0;
      const live = new Set(world.peds.map((e) => e.id));
      for (const id of looks.keys()) if (!live.has(id)) looks.delete(id);
    }
  }

  return { update, count: () => people, meshes };
}
