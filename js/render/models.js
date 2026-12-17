// Blocky people, vehicles and pickups made of plain boxes.
import * as THREE from 'three';
import { BODIES, carGeometry, wheelGeometry, plateMaterial, GLASS_MAT, GLASS_CRACKED, GLASS_FAR } from './carmodels.js';
import { GEO, buildRig, faceTexture } from './bodyparts.js';
import { DEBUG } from '../debug.js';
import { bake, plainChildren } from './bake.js';
import { CARMAT, loadCarModels, makeRealCar, makeRealBike, updateRealCar, carModelsVersion, carModelsState } from './carglb.js';

const BOX = new THREE.BoxGeometry(1, 1, 1);
const LIMB = new THREE.BoxGeometry(1, 1, 1).translate(0, -0.5, 0); // hangs from its top, so it can swing
const mats = new Map();
export function mat(color, basic = false) {
  const k = color + (basic ? 'b' : '');
  if (!mats.has(k)) mats.set(k, basic ? new THREE.MeshBasicMaterial({ color }) : new THREE.MeshLambertMaterial({ color }));
  return mats.get(k);
}
export const CHARRED = new THREE.MeshLambertMaterial({ color: 0x1c1a18 });
export const paintMaterials = () => [PAINTED, CARMAT];   // the car body materials, for the shine added in render/citylook.js

function box(parent, color, w, h, d, x, y, z, basic = false) {
  const m = new THREE.Mesh(BOX, mat(color, basic));
  m.scale.set(w, h, d); m.position.set(x, y, z);
  parent.add(m);
  return m;
}
function limb(parent, color, w, h, d, x, y, z) {
  const m = new THREE.Mesh(LIMB, mat(color));
  m.scale.set(w, h, d); m.position.set(x, y, z);
  parent.add(m);
  return m;
}

// ---- people ----
// Shaped low-poly bodies from render/bodyparts.js (torso, hips, limbs with elbows and knees, hands, shoes, a head
// with a face, hair). The crowd renderer (render/crowd.js) draws everyone else from the same rig, instanced.
export const SHIRTS = [0xd94f4f, 0x4f86d9, 0xf2f2f2, 0x3a3a3a, 0xe8b23a, 0x58b368, 0xc77dcf, 0xf08a4b,
  0x2bb3b1, 0xf4e04d, 0x8e5a3c, 0x1f3f7a, 0xff8fb0, 0x9fd36b, 0x6a4c93, 0xffffff];
export const PANTS = [0x2d3a55, 0x3b3b3b, 0x6b5a45, 0x24406b, 0x8a8f99, 0x2f2f38, 0x4a3b2a, 0x1f2a44, 0xc8b48a, 0x5c6b3c, 0xe6e0d0, 0x7a2e2e];
export const SKINS = [0xf1c9a5, 0xd9a577, 0xb07a4f, 0x7a4f30];
export const HAIRS = [0x2a1d14, 0x111111, 0x6b4a2a, 0xb9b9b9, 0xc9a25a, 0x8a3b1e];

let faceMat = null;
function faceMaterial() {
  if (!faceMat) faceMat = new THREE.MeshLambertMaterial({ color: 0xffffff, map: faceTexture(), alphaTest: 0.5, transparent: false });
  return faceMat;
}
// what is in the player's hand, in the old arm units (an arm 0.16 x 0.62 x 0.18 hung from the shoulder), put in the hand
function inHand(hand, color, w, h, d, x, y, z) { return box(hand, color, w * 0.16, h * 0.62, d * 0.18, x * 0.16, y * 0.62 + 0.54, z * 0.18); }

// kind: 'player', 'cop' or 'ped' (a simple person, e.g. a scooter rider)
export function makePerson(kind, colorIdx = 0, skinIdx = 0) {
  const g = new THREE.Group();
  let shirt = SHIRTS[colorIdx % 8], pants = PANTS[colorIdx % 8], hair = HAIRS[colorIdx % 4];
  const skin = SKINS[skinIdx % 4];
  if (kind === 'cop') { shirt = 0x8fb8e8; pants = 0x1c2b4a; hair = 0x1c2b4a; }
  if (kind === 'player') { shirt = 0xffffff; pants = 0x111111; hair = 0xc0392b; }
  const col = { skin, hair, top: shirt, sleeve: shirt, farm: skin, pants, thigh: pants, shin: pants, shoe: 0x222222, hat: 0x1c2b4a };
  const show = new Set(['torsoM', 'farmPlain', 'hairShort', 'shoe', 'face']);
  if (kind === 'cop') show.add('copcap');
  buildRig(g, (parent, key, slot, tag, p = [0, 0, 0], s = [1, 1, 1], r = null) => {
    const color = typeof slot === 'number' ? slot : col[slot] ?? 0x888888;
    const m = new THREE.Mesh(GEO[key], key === 'face' ? faceMaterial() : mat(color));
    m.position.set(p[0], p[1], p[2]); m.scale.set(s[0], s[1], s[2]);
    if (r) m.rotation.set(r[0], r[1], r[2]);
    if (tag && !show.has(tag)) m.visible = false;
    m.userData.tag = tag; m.userData.slot = slot;   // (render/progressfx.js dresses the player as a character by these)
    if (tag === 'face') m.castShadow = false;
    parent.add(m);
    return m;
  });
  const u = g.userData;
  if (kind === 'player') {
    const h = u.armR.userData.hand;
    u.bat = inHand(h, 0x9b6a3a, 0.6, 0.16, 5, 0, -0.95, 2.3);
    u.pistol = inHand(h, 0x222222, 0.6, 0.25, 2, 0, -0.95, 1);
    u.smg = inHand(h, 0x1a1a1a, 0.7, 0.34, 3.4, 0, -0.95, 1.5);
    u.rocket = inHand(h, 0x4b5a3a, 1.1, 0.3, 7, 0, -0.75, 0.6);
    u.shotgun = inHand(h, 0x5a3a22, 0.7, 0.3, 5, 0, -0.95, 2.2);
    u.minigun = inHand(h, 0x3a3a3a, 1.3, 0.5, 5.5, 0, -0.9, 2.2);
    u.flame = inHand(h, 0xb5371f, 1.0, 0.4, 4.5, 0, -0.9, 1.8);
    for (const w of ['bat', 'pistol', 'smg', 'rocket', 'shotgun', 'minigun', 'flame']) u[w].visible = false;
  }
  if (kind === 'cop') u.pistol = inHand(u.armR.userData.hand, 0x222222, 0.6, 0.25, 2, 0, -0.95, 1);
  u.far = [u.legL, u.legR, u.armL, u.armR, u.hair];
  return g;
}

const _v = new THREE.Vector3();
// Puts a person's body in its pose: walking, running, swinging, flying through the air, lying, sitting.
// The caller sets position x/z and rotation.y first; this adds the tumble around the middle of the body.
// gait (optional, crowd): { stride, swing, bounce } per person, so not everybody walks the same way.
export function posePerson(g, e, now, gait = null) {
  const u = g.userData;
  const dead = e.dead || e.state === 'dead';
  const id = e.id || 0, player = !!e.weapons;
  const legL = u.legL, legR = u.legR, kL = legL.userData.knee, kR = legR.userData.knee;
  const eL = u.armL.userData.elbow, eR = u.armR.userData.elbow;
  u.armL.rotation.set(0, 0, 0); u.armR.rotation.set(0, 0, 0);
  if (eL) { eL.rotation.set(-0.12, 0, 0); eR.rotation.set(-0.12, 0, 0); }
  legL.rotation.set(0, 0, 0); legR.rotation.set(0, 0, 0);
  if (kL) { kL.rotation.x = 0; kR.rotation.x = 0; }
  u.head.rotation.set(0, 0, 0);
  if (u.spine) u.spine.rotation.set(0, 0, 0);
  let rx = e.rx || 0, rz = e.rz || 0, drop = 0;
  if (player && e.downT > 0) rx = -Math.PI / 2 * Math.min(1, e.downT / 0.25);
  if (e.pose === 'lie') rx = id % 3 === 0 ? Math.PI / 2 : -Math.PI / 2;
  if (dead && !e.air && !e.lying && Math.abs(rx) < 0.01) rx = -Math.PI / 2;
  if (!e.air && !e.lying && e.stagT > 0) rx = -0.4 * Math.min(1, e.stagT / 0.3);
  const flail = Math.sin(now * 17 + id), flail2 = Math.cos(now * 13 + id * 2);
  if (e.air) {
    // flying: arms and legs everywhere
    u.armL.rotation.x = -2.4 + flail * 0.9; u.armR.rotation.x = -2.2 - flail * 0.9;
    u.armL.rotation.z = -0.7 - flail2 * 0.3; u.armR.rotation.z = 0.7 + flail2 * 0.3;
    if (eL) { eL.rotation.x = -0.6 - flail2 * 0.5; eR.rotation.x = -0.4 + flail * 0.4; }
    legL.rotation.x = 0.6 * flail; legR.rotation.x = -0.6 * flail - 0.3;
    legL.rotation.z = -0.25; legR.rotation.z = 0.25;
    if (kL) { kL.rotation.x = 0.8 + flail2 * 0.4; kR.rotation.x = 0.5 - flail2 * 0.4; }
  } else if (dead || e.lying || (player && e.downT > 0.25) || e.pose === 'lie') {
    // lying there: limbs splayed (the living ones twitch)
    const tw = dead || e.pose === 'lie' ? 0 : Math.sin(now * 9 + id) * 0.15;
    const back = rx < 0;
    if (e.pose === 'lie' && id % 2 === 0 && back) { u.armL.rotation.x = u.armR.rotation.x = -2.9; if (eL) eL.rotation.x = eR.rotation.x = -2; }   // hands behind the head, sunbathing
    else { u.armL.rotation.z = -(back ? 1.1 : 0.5) - tw; u.armR.rotation.z = (back ? 0.9 : 0.6) + tw; u.armL.rotation.x = back ? -0.3 : 0.3; }
    legL.rotation.z = -0.18 - (id % 3) * 0.06; legR.rotation.z = 0.15;
    if (kL && !dead && e.pose !== 'lie') kR.rotation.x = 0.5 + tw;
    if (kL && id % 4 === 1 && e.pose !== 'lie') { kL.rotation.x = 0.9; legL.rotation.x = back ? -0.5 : 0.5; }
  } else if (e.upT > 0 || (player && e.downT > 0)) {
    // getting up: knees bent
    legL.rotation.x = legR.rotation.x = -0.9; if (kL) kL.rotation.x = kR.rotation.x = 1.4;
    u.armL.rotation.x = u.armR.rotation.x = -0.6;
  } else if (e.pose === 'bench') {
    // asleep on a bench, on one side, knees drawn up, a hand under the head
    rz = Math.PI / 2; drop = -0.32;
    legL.rotation.x = legR.rotation.x = -0.9; if (kL) { kL.rotation.x = 1.3; kR.rotation.x = 1.2; }
    u.armR.rotation.x = -2.6; if (eR) eR.rotation.x = -1.8; u.armL.rotation.x = -0.8; if (eL) eL.rotation.x = -0.7;
  } else if (e.pose === 'chair' || e.pose === 'ground') {
    // sitting: on a café chair, or on the sand leaning back on the hands
    const chair = e.pose === 'chair';
    legL.rotation.x = legR.rotation.x = -1.45;
    if (kL) { kL.rotation.x = chair ? 1.45 : 0.35; kR.rotation.x = chair ? 1.35 : 0.5; }
    drop = chair ? 0.36 : 0.7;
    if (chair) {
      u.armL.rotation.x = -0.35; if (eL) eL.rotation.x = -0.9;
      const sip = Math.max(0, Math.sin(now * 0.7 + id));   // a sip of coffee now and then
      u.armR.rotation.x = -0.35 - sip * 0.5; if (eR) eR.rotation.x = -0.9 - sip * 1.2;
    } else { u.armL.rotation.x = u.armR.rotation.x = 0.55; u.armL.rotation.z = -0.3; u.armR.rotation.z = 0.3; }
  } else {
    const run = e.state === 'flee' || e.role === 'jog' || e.state === 'fight' || e.hopT > 0 ? 1.1 : 0.7;
    const G = gait || { stride: 1, swing: 1, bounce: 1 };
    const s = e.moving ? Math.sin(e.walkPhase) * run * G.stride : 0;
    legL.rotation.x = s; legR.rotation.x = -s;
    if (kL && e.moving) { kL.rotation.x = Math.max(0, -Math.cos(e.walkPhase)) * run * 1.15; kR.rotation.x = Math.max(0, Math.cos(e.walkPhase)) * run * 1.15; }
    u.armL.rotation.x = -s * 0.8 * G.swing; u.armR.rotation.x = s * 0.8 * G.swing;
    if (eL) { eL.rotation.x = run > 1 && e.moving ? -1.3 : -0.2 - Math.max(0, s) * 0.4; eR.rotation.x = run > 1 && e.moving ? -1.3 : -0.2 - Math.max(0, -s) * 0.4; }
    if (e.moving && u.spine && !player) { u.spine.rotation.y = s * 0.12; u.spine.rotation.x = run > 1 ? 0.18 : 0.03; }   // (the player's hats and glasses sit on the body: render/progressfx.js)
    if (e.moving) drop = -Math.abs(Math.cos(e.walkPhase)) * 0.03 * run * G.bounce;
    if (e.state === 'flee' && !player && e.moving) { u.armL.rotation.x = -2.6 + s * 0.3; u.armR.rotation.x = -2.6 - s * 0.3; if (eL) eL.rotation.x = eR.rotation.x = -0.5; }   // panicking, arms up
    if (e.dizzyT > 0) { rz = Math.sin(now * 4 + id) * 0.18; u.head.rotation.z = Math.sin(now * 6 + id) * 0.3; }
    if (e.phone && (e.state === 'walk' || e.state === 'sit' || e.state === 'browse')) {
      // looking at the phone (or talking on it)
      if (id % 3) { u.armL.rotation.x = -0.5; if (eL) eL.rotation.x = -1.2; u.head.rotation.x = 0.4; }
      else { u.armL.rotation.x = -0.3; u.armL.rotation.z = -0.15; if (eL) eL.rotation.x = -2.3; }
    }
    // the player records when they swung; other people record it as swingT (and wind up first)
    const t = now - (player ? e.attackT : (e.swingT ?? -10));
    if (!player && e.windT != null && now - (e.windStart ?? -10) < 0.3) { u.armR.rotation.x = -2.7; u.armR.rotation.z = 0.3; }
    else if (t >= 0 && t < 0.22 && (player || e.state === 'fight' || e.cop)) {
      if (player && e.weapon === 'fist') {
        // jab, cross, and a big uppercut to finish the combo
        const arm = e.combo === 2 ? u.armL : u.armR, k = t / 0.22;
        if (e.combo === 3) { arm.rotation.x = -3.0 + k * 1.2; rx = 0.15; }
        else arm.rotation.x = -1.6 + k * k * 1.6;
        if (arm.userData.elbow) arm.userData.elbow.rotation.x = -0.1;
      } else if (player && e.weapon === 'bat') { u.armR.rotation.x = -2.9 + t * 11; u.armL.rotation.x = -2.6 + t * 10; }
      else u.armR.rotation.x = -1.7 + t * 3;
    } else if (player && (e.weapon === 'pistol' || ['smg', 'rifle', 'rocket', 'shotgun', 'minigun', 'flame'].includes(e.weapon))) { u.armR.rotation.x = -1.35; if (eR) eR.rotation.x = 0; }
    else if (e.cop && u.pistol && e.state !== 'walk') { u.armR.rotation.x = -1.35; if (eR) eR.rotation.x = 0; }
    else if (e.state === 'fight' && e.arm) u.armR.rotation.x = -0.9;
    else if (player && !e.moving) { u.armL.rotation.z = -0.08; u.armR.rotation.z = 0.08; }
    if (e.role === 'matkot' && e.state === 'play') { u.armR.rotation.x = -1 + (t >= 0 && t < 0.25 ? -1.2 + t * 4 : 0); if (eR) eR.rotation.x = -0.5; legL.rotation.x = -0.2; legR.rotation.x = 0.2; }
    if (!e.moving) { u.armL.rotation.z -= 0.06; u.armR.rotation.z += 0.06; }
  }
  // turn about the middle of the body, not the feet, and keep it on the ground
  g.rotation.x = rx; g.rotation.z = rz;
  const upright = Math.abs(Math.cos(rx) * Math.cos(rz));
  _v.set(0, 0.9, 0).applyEuler(g.rotation);
  g.position.x -= _v.x; g.position.z -= _v.z;
  g.position.y = (e.y || 0) + 0.16 + 0.74 * upright - _v.y - drop;
}

// a dog for walking (scenery: nothing can hurt it). Drawn by the crowd renderer from these boxes, in metres.
export const DOG_COLORS = [0xc8a06a, 0x2b2b2b, 0xf0ece4, 0x8a5a32, 0xd9c49a];

// paint as on Israeli roads: mostly white, then silver and grey, some black, dark blue and red
const CAR_COLORS = [0xf4f4f2, 0xf0f1ee, 0xeceeeb, 0xf6f5f0, 0xe8e9e6, 0xf2f2f0, 0xc3c7cc, 0xb4b8bd, 0xa9adb2, 0xbfc2c4,
  0x7b8086, 0x6a6e74, 0x5a5e63, 0x1f2023, 0x26272a, 0x1f3354, 0x2b3f63, 0x8e1f22, 0xa8282b, 0x3d4a3a];
export const carColor = (v) => v.ownPaint ?? CAR_COLORS[v.paint !== undefined ? v.paint % CAR_COLORS.length : (v.id * 7 + v.color * 3) % CAR_COLORS.length];   // ownPaint: your own car's colour (sim/progress.js)
export const paintOf = (i) => CAR_COLORS[i % CAR_COLORS.length];
const GLASS = 0x1b2733, DARK = 0x202124, LAMP = 0xfff4c2, TAIL = 0xc81e1e;
const bodyCache = new Map();
const wheelCache = new Map();
const _m = new THREE.Matrix4(), _c = new THREE.Color();
// a handful of boxes baked into one geometry with vertex colours
function merged(parts) {
  const pos = [], nor = [], col = [], idx = [];
  for (const [color, w, h, d, x, y, z] of parts) {
    const g = BOX;
    const p = g.attributes.position, n = g.attributes.normal, base = pos.length / 3;
    _m.makeScale(w, h, d).setPosition(x, y, z);
    _c.setHex(color);
    const v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(_m);
      pos.push(v.x, v.y, v.z);
      nor.push(n.getX(i), n.getY(i), n.getZ(i));
      col.push(_c.r, _c.g, _c.b);
    }
    for (let i = 0; i < g.index.count; i++) idx.push(base + g.index.getX(i));
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeBoundingSphere();
  return geo;
}
const PAINTED = new THREE.MeshLambertMaterial({ vertexColors: true });

// The everyday Israeli fleet, as blocky boxes: [paint, w, h, d, x, y, z, tag]. No badges or names anywhere.
// Tags let damage swap parts: lf/lr = front/rear lamps, bf/br = bumpers, gl = glass.
// Each shape also says how long it looks (k: share of the physics length), its wheel size and axle set-back.
const SILL = 0x2a2a2c, GRILLE = 0x18191b, CLAD = 0x2e2f31;
function arches(parts, W, zs, y, h = 0.42, d = 0.86, col = GRILLE) {
  for (const z of zs) {
    // a dark lip over the top of the wheel, a little proud of the body (not a box round the tyre)
    const top = y + h / 2;
    parts.push([col, W + 0.05, 0.09, d, 0, top - 0.02, z]);
    parts.push([col, W + 0.05, 0.14, d * 0.12, 0, top - 0.12, z + d * 0.47], [col, W + 0.05, 0.14, d * 0.12, 0, top - 0.12, z - d * 0.47]);
  }
}
// a glasshouse with pillars: windows from z0 (back) to z1 (front), belt at y0, roof at y1; slope: how far the screens lean
function cabin(parts, c, W, z0, z1, y0, y1, opt = {}) {
  const gw = W * (opt.narrow || 0.84), h = y1 - y0, mid = (z0 + z1) / 2, len = z1 - z0;
  const fs = opt.front ?? 0.22, rs = opt.rear ?? 0.15;   // screen rake (m)
  parts.push([GLASS, gw, h * 0.55, len, 0, y0 + h * 0.275, mid, 'gl']);
  parts.push([GLASS, gw * 0.97, h * 0.47, len - fs - rs, 0, y0 + h * 0.55 + h * 0.22, mid + (rs - fs) / 2, 'gl']);
  parts.push([c, gw * 0.96, 0.07, len - fs - rs + 0.04, 0, y1 + 0.02, mid + (rs - fs) / 2]);   // roof
  // pillars: A at the front, B between the doors, C at the back
  parts.push([c, gw + 0.02, h * 0.98, 0.09, 0, y0 + h / 2, z1 - fs * 0.55]);
  if (!opt.noB) parts.push([c, gw + 0.02, h * 0.98, 0.11, 0, y0 + h / 2, opt.b ?? mid + 0.05]);
  parts.push([c, gw + 0.02, h * 0.98, opt.c ?? 0.12, 0, y0 + h / 2, z0 + rs * 0.6]);
  if (opt.rails) for (const sx of [-1, 1]) parts.push([0x1c1c1e, 0.06, 0.06, len * 0.8, sx * gw * 0.42, y1 + 0.09, mid]);
}
function lamps(parts, W, L, front, rear) {
  const [fw, fh, fy, fx] = front, [rw, rh, ry, rx] = rear;
  for (const sx of [-1, 1]) {
    parts.push([LAMP, fw, fh, 0.06, sx * (W / 2 - fx), fy, L / 2 + 0.01, 'lf']);
    parts.push([TAIL, rw, rh, 0.06, sx * (W / 2 - rx), ry, -L / 2 - 0.01, 'lr']);
    parts.push([0x2b2b2b, 0.09, 0.1, 0.2, sx * (W / 2 + 0.04), front[4] ?? 1.02, front[5] ?? 0]);   // mirrors
  }
}
function bumpers(parts, c, W, L, y, h = 0.24, under = 0.18) {
  parts.push([c, W * 0.99, h, 0.16, 0, y, L / 2 - 0.06, 'bf'], [GRILLE, W * 0.6, 0.08, 0.04, 0, y - h * 0.25, L / 2 + 0.03, 'bf']);
  parts.push([c, W * 0.99, h, 0.16, 0, y, -L / 2 + 0.06, 'br'], [SILL, W * 0.7, 0.06, 0.04, 0, y - h * 0.3, -L / 2 - 0.03, 'br']);
  // what is left when a bumper falls off
  parts.push([0x3a3a3a, W * 0.86, under, 0.08, 0, y, L / 2 - 0.16], [0x3a3a3a, W * 0.86, under, 0.08, 0, y, -L / 2 + 0.16]);
}
const SHAPES = {
  // tiny city hatchback: short bonnet, tall glass, near-upright tail, small wheels
  city: { k: 0.86, r: 0.56, axle: 0.62, build(c, W, L) {
    W *= 0.9;
    const p = [[c, W, 0.5, L - 0.3, 0, 0.6, 0.02], [c, W * 0.98, 0.1, L * 0.3, 0, 0.88, L * 0.32]];
    arches(p, W, [L / 2 - 0.62, -L / 2 + 0.62], 0.47, 0.36, 0.74);
    cabin(p, c, W, -L / 2 + 0.12, L * 0.2, 0.85, 1.5, { front: 0.42, rear: 0.06, c: 0.2 });
    p.push([SILL, W + 0.01, 0.07, L * 0.4, 0, 0.36, 0]);
    lamps(p, W, L, [0.3, 0.18, 0.8, 0.2], [0.16, 0.34, 0.98, 0.1]);
    bumpers(p, c, W, L, 0.45, 0.24);
    p.push([GRILLE, W * 0.5, 0.1, 0.04, 0, 0.72, L / 2 - 0.13]);
    return p;
  } },
  // small hatch: a bit longer and lower, rising window line
  hatch: { k: 0.94, r: 0.6, axle: 0.7, build(c, W, L) {
    W *= 0.95;
    const p = [[c, W, 0.52, L - 0.3, 0, 0.6, 0], [c, W * 0.98, 0.08, L * 0.32, 0, 0.88, L * 0.3]];
    arches(p, W, [L / 2 - 0.7, -L / 2 + 0.7], 0.48, 0.38, 0.8);
    cabin(p, c, W, -L / 2 + 0.15, L * 0.14, 0.86, 1.44, { front: 0.48, rear: 0.2, c: 0.3 });
    p.push([SILL, W + 0.01, 0.07, L * 0.42, 0, 0.36, 0]);
    lamps(p, W, L, [0.38, 0.15, 0.78, 0.24], [0.26, 0.24, 0.94, 0.14]);
    bumpers(p, c, W, L, 0.45, 0.24);
    p.push([GRILLE, W * 0.55, 0.12, 0.04, 0, 0.66, L / 2 - 0.13]);
    return p;
  } },
  // compact sedan, the most common car here: long bonnet, cabin, a proper boot
  sedan: { k: 1.05, r: 0.62, axle: 0.82, build(c, W, L) {
    W *= 0.95;
    const p = [[c, W, 0.5, L - 0.3, 0, 0.6, 0], [c, W * 0.97, 0.06, L * 0.3, 0, 0.88, L * 0.33], [c, W * 0.97, 0.08, L * 0.2, 0, 0.89, -L * 0.38]];
    arches(p, W, [L / 2 - 0.82, -L / 2 + 0.82], 0.48, 0.4, 0.84);
    cabin(p, c, W, -L * 0.3, L * 0.18, 0.86, 1.42, { front: 0.5, rear: 0.42, c: 0.34 });
    p.push([SILL, W + 0.01, 0.07, L * 0.46, 0, 0.36, -0.05]);
    // a crease along the doors
    p.push([c, W + 0.02, 0.03, L * 0.75, 0, 0.78, 0]);
    lamps(p, W, L, [0.46, 0.13, 0.76, 0.26], [0.48, 0.14, 0.82, 0.25]);
    p.push([TAIL, W * 0.3, 0.05, 0.05, 0, 0.84, -L / 2 - 0.01, 'lr']);   // the light bar across the boot
    bumpers(p, c, W, L, 0.46, 0.24);
    p.push([GRILLE, W * 0.5, 0.1, 0.04, 0, 0.7, L / 2 - 0.13]);
    return p;
  } },
  // crossover: high, black plastic round the wheels and sills, roof rails, upright back
  suv: { k: 1.03, r: 0.74, axle: 0.8, build(c, W, L) {
    W *= 0.98;
    const p = [[c, W, 0.66, L - 0.3, 0, 0.8, 0], [c, W * 0.98, 0.08, L * 0.26, 0, 1.15, L * 0.34]];
    arches(p, W, [L / 2 - 0.8, -L / 2 + 0.8], 0.56, 0.5, 0.98, CLAD);
    p.push([CLAD, W + 0.02, 0.16, L * 0.5, 0, 0.5, 0]);
    cabin(p, c, W, -L / 2 + 0.2, L * 0.2, 1.13, 1.7, { front: 0.42, rear: 0.16, narrow: 0.88, c: 0.36, rails: true });
    lamps(p, W, L, [0.46, 0.12, 1.0, 0.25, 1.25, L * 0.17], [0.3, 0.16, 1.07, 0.18]);
    p.push([TAIL, W * 0.5, 0.04, 0.05, 0, 1.06, -L / 2 - 0.01, 'lr']);
    bumpers(p, CLAD, W, L, 0.56, 0.28);
    p.push([GRILLE, W * 0.62, 0.28, 0.04, 0, 0.86, L / 2 - 0.13]);
    return p;
  } },
  // the white work van: short nose, tall box, side glass only by the driver, sliding-door line
  van: { k: 1.08, r: 0.68, axle: 0.78, build(c, W, L) {
    const p = [[c, W, 0.55, L - 0.3, 0, 0.62, 0], [c, W, 1.08, L * 0.76, 0, 1.43, -L * 0.12]];
    p.push([c, W * 0.98, 0.25, L * 0.12, 0, 0.98, L * 0.38]);   // the short bonnet
    arches(p, W, [L / 2 - 0.78, -L / 2 + 0.78], 0.5, 0.42, 0.86);
    p.push([GLASS, W * 0.92, 0.55, 0.3, 0, 1.3, L * 0.27, 'gl'], [GLASS, W + 0.01, 0.42, L * 0.15, 0, 1.45, L * 0.17, 'gl']);
    p.push([c, W * 0.9, 0.18, 0.2, 0, 1.9, L * 0.24]);
    p.push([GRILLE, W + 0.02, 0.92, 0.03, 0, 1.25, -L * 0.05], [SILL, W + 0.01, 0.06, L * 0.5, 0, 0.36, 0]);   // door line, sill
    p.push([GRILLE, 0.03, 1.4, 0.03, 0, 1.25, -L / 2 - 0.02]);   // the two back doors
    lamps(p, W, L, [0.34, 0.2, 0.9, 0.22, 1.3, L * 0.32], [0.18, 0.42, 1.0, 0.1]);
    bumpers(p, SILL, W, L, 0.46, 0.26);
    p.push([GRILLE, W * 0.6, 0.14, 0.04, 0, 0.75, L / 2 - 0.13]);
    return p;
  } },
  // double-cab pickup: tall, four doors, open bed, big black grille
  pickup: { k: 1.15, r: 0.76, axle: 0.9, build(c, W, L) {
    const p = [[c, W, 0.62, L - 0.3, 0, 0.84, 0], [c, W * 0.98, 0.08, L * 0.22, 0, 1.18, L * 0.36]];
    arches(p, W, [L / 2 - 0.9, -L / 2 + 0.9], 0.56, 0.5, 1.0, CLAD);
    p.push([CLAD, W + 0.03, 0.12, L * 0.3, 0, 0.55, L * 0.05]);
    cabin(p, c, W, -L * 0.08, L * 0.26, 1.15, 1.72, { front: 0.42, rear: 0.05, narrow: 0.9, c: 0.14 });
    // the bed: dark floor, walls and the tailgate
    p.push([0x222224, W * 0.86, 0.06, L * 0.38, 0, 1.17, -L * 0.29]);
    for (const sx of [-1, 1]) p.push([c, 0.08, 0.34, L * 0.4, sx * (W / 2 - 0.04), 1.3, -L * 0.29]);
    p.push([c, W, 0.34, 0.08, 0, 1.3, -L / 2 + 0.2]);
    lamps(p, W, L, [0.42, 0.16, 1.02, 0.24, 1.3, L * 0.22], [0.14, 0.4, 1.12, 0.08]);
    bumpers(p, 0x8c9096, W, L, 0.55, 0.26);
    p.push([GRILLE, W * 0.7, 0.34, 0.04, 0, 0.92, L / 2 - 0.13]);
    return p;
  } },
};
// which civilian shape: compact sedans most, then crossovers and small hatches
const CIVIL = ['sedan', 'sedan', 'sedan', 'suv', 'suv', 'hatch', 'hatch', 'city', 'city', 'van', 'pickup', 'sedan', 'suv'];
export function vehicleShape(v) {
  if (v.shape && (SHAPES[v.shape] || BODIES[v.shape]) && v.type === 'car') return v.shape;   // (the fancy ones exist only as lofted bodies)
  if (v.type === 'taxi') return 'sedan';
  if (v.type === 'police') return v.id % 3 === 0 ? 'suv' : 'sedan';
  return CIVIL[(v.id * 7 + v.color) % CIVIL.length];
}
export const shapeInfo = (name) => SHAPES[name];

// damage state of a body: lamps broken front/rear, bumpers (0 on, 1 hanging, 2 gone), cracked glass
export function damageKey(v) {
  const d = v.dmg, hp = v.hp / v.T.hp;
  if (!d && hp > 0.45) return '';
  const st = (x) => (x > 0.8 ? 3 : x > 0.5 ? 2 : x > 0.28 ? 1 : 0);
  const f = d ? st(d.f) : 0, r = d ? st(d.r) : 0;
  const glass = hp < 0.45 || (d && Math.max(d.f, d.r, d.l, d.s) > 0.55);
  return `${f}${r}${glass ? 'g' : ''}`;
}

function carBody(shape, color, W, L, extra, dmg = '') {
  const k = shape + color + (extra || '') + dmg;
  if (!bodyCache.has(k)) {
    let parts = SHAPES[shape].build(color, W, L);
    const top = parts.filter((q) => q[0] === color).reduce((m, q) => Math.max(m, q[5] + q[2] / 2), 0);
    if (extra === 'police') {
      // white with the blue-and-yellow side band, light bar on the roof
      parts.push([0x1d4fb0, W * 0.96 + 0.03, 0.2, L * 0.9, 0, shape === 'suv' ? 0.92 : 0.72, 0], [0xf2c417, W * 0.96 + 0.035, 0.05, L * 0.9, 0, shape === 'suv' ? 0.79 : 0.6, 0]);
      parts.push([0x2b2b2b, W * 0.7, 0.07, 0.32, 0, top + 0.04, -L * 0.04]);
    }
    if (dmg) {
      const f = +dmg[0], r = +dmg[1], glass = dmg.includes('g');
      parts = parts.filter((q) => !((q[7] === 'bf' && f >= 2) || (q[7] === 'br' && r >= 2)))
        .map((q) => {
          if ((q[7] === 'lf' && f >= 1) || (q[7] === 'lr' && r >= 1)) return [q[7] === 'lf' ? 0x3c3b36 : 0x3a1414, ...q.slice(1)];
          if (q[7] === 'gl' && glass) return [0x9aa6ae, ...q.slice(1)];
          return q;
        });
    }
    bodyCache.set(k, merged(parts));
  }
  return bodyCache.get(k);
}
// one merged white body with its wheels, for the far-off parked cars drawn many at once (paint comes per copy)
export function parkedGeometry(shape, W = 1.9, Lphys = 4.2) {
  const S = SHAPES[shape], L = Lphys * S.k, parts = S.build(0xffffff, W, L), r = S.r, w = W * (shape === 'city' ? 0.9 : 0.97);
  for (const sz of [1, -1]) for (const sx of [-1, 1]) parts.push([0x141414, 0.26, r, r, sx * (w / 2 - 0.08), r / 2, sz * (L / 2 - S.axle)]);
  return merged(parts);
}
export function parkedBikeGeometry() {
  return merged([[0xc0392b, 0.36, 0.42, 1.2, 0, 0.62, -0.05], [0x333333, 0.62, 0.06, 0.08, 0, 1.08, 0.6], [0x333333, 0.08, 0.6, 0.08, 0, 0.8, 0.62],
    [0x141414, 0.16, 0.5, 0.5, 0, 0.25, 0.7], [0x141414, 0.16, 0.5, 0.5, 0, 0.25, -0.65]]);
}
// a loose bumper, for one that hangs off after a crash
export function looseBumper(color, W) {
  const m = new THREE.Mesh(BOX, mat(color));
  m.scale.set(W * 0.99, 0.24, 0.16);
  return m;
}

function wheelGeo(r, w) {
  const k = r + ',' + w;
  if (!wheelCache.has(k)) {
    // tyre, hub cap and one dark spoke so the turning shows
    wheelCache.set(k, merged([[0x141414, w, r, r, 0, 0, 0], [0x141414, w, r * 0.72, r * 1.12, 0, 0, 0], [0x141414, w, r * 1.12, r * 0.72, 0, 0, 0],
      [0xb7bbc0, w + 0.04, r * 0.5, r * 0.5, 0, 0, 0], [0x3a3a3a, w + 0.06, r * 0.5, r * 0.1, 0, 0, 0]]));
  }
  return wheelCache.get(k);
}
function wheels(g, wid, len, r = 0.62, axle = 0.75, w = 0.26) {
  const u = g.userData;
  u.wheels = []; u.wheelR = r;
  for (const sz of [1, -1]) for (const sx of [-1, 1]) {
    const m = new THREE.Mesh(wheelGeo(r, w), PAINTED);
    m.rotation.order = 'YXZ';
    m.position.set(sx * (wid / 2 - 0.08), r / 2, sz * (len / 2 - axle));
    m.userData.front = sz > 0;
    g.add(m);
    u.wheels.push(m);
  }
}

// two wheels in line (front, back), radius r
function twoWheels(g, u, r, w, zf, zr) {
  u.wheels = []; u.wheelR = r * 2;
  const geo = wheelGeometry(r, w, 0x9a9da2);
  for (const z of [zf, zr]) {
    const m = new THREE.Mesh(geo, PAINTED);
    m.rotation.order = 'YXZ'; m.position.set(0, r, z); m.userData.front = z > 0;
    g.add(m); u.wheels.push(m);
  }
}
// wheels for the lofted bodies: r is the real radius; the arches are cut to fit (render/carmodels.js)
function loftWheels(g, wid, len, r, axle, w) {
  const u = g.userData;
  u.wheels = []; u.wheelR = r * 2;
  const geo = wheelGeometry(r, w);
  for (const sz of [1, -1]) for (const sx of [-1, 1]) {
    const m = new THREE.Mesh(geo, PAINTED);
    m.rotation.order = 'YXZ';
    m.position.set(sx * (wid / 2 - w / 2 - 0.04), r, sz * (len / 2 - axle));
    m.userData.front = sz > 0;
    g.add(m);
    u.wheels.push(m);
  }
}

// canvas pictures shared by every car: number plate, police lettering, taxi roof sign
const pics = {};
function pic(name, w, h, paint) {
  if (pics[name]) return pics[name];
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  paint(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 2;
  pics[name] = new THREE.MeshBasicMaterial({ map: t, transparent: true });
  return pics[name];
}
const plateMat = () => pic('plate', 128, 32, (x, w, h) => {
  x.fillStyle = '#f5c400'; x.fillRect(0, 0, w, h);
  x.fillStyle = '#1d4fb0'; x.fillRect(0, 0, 16, h);
  x.fillStyle = '#fff'; x.font = 'bold 9px Arial'; x.textAlign = 'center'; x.fillText('IL', 8, 26);
  x.strokeStyle = '#111'; x.lineWidth = 2; x.strokeRect(1, 1, w - 2, h - 2);
  x.fillStyle = '#111'; x.font = 'bold 22px Arial'; x.textBaseline = 'middle'; x.fillText('12-345-67', 72, 17);
});
const policeText = () => pic('police', 256, 64, (x, w, h) => {
  x.fillStyle = '#1d4fb0'; x.font = 'bold 44px Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.direction = 'rtl';
  x.fillText('משטרה', w / 2, h / 2 + 2);
});
const taxiSign = () => pic('taxi', 128, 48, (x, w, h) => {
  x.fillStyle = '#f5c518'; x.fillRect(0, 0, w, h);
  x.strokeStyle = '#222'; x.lineWidth = 4; x.strokeRect(2, 2, w - 4, h - 4);
  x.fillStyle = '#111'; x.font = 'bold 30px Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.direction = 'rtl';
  x.fillText('מונית', w / 2, h / 2 + 2);
});
const PLANE = new THREE.PlaneGeometry(1, 1);
function decal(parent, material, w, h, x, y, z, ry) {
  const m = new THREE.Mesh(PLANE, material);
  m.scale.set(w, h, 1); m.position.set(x, y, z); m.rotation.y = ry;
  parent.add(m);
  return m;
}
function plates(body, len, y = 0.45) {
  const mt = plateMat();
  decal(body, mt, 0.52, 0.13, 0, y, len / 2 + 0.04, 0);
  decal(body, mt, 0.52, 0.13, 0, y, -len / 2 - 0.04, Math.PI);
}

export function makeVehicle(v) {
  const g = new THREE.Group();
  g.rotation.order = 'YXZ';
  const { len, wid } = v.T;
  const u = g.userData;
  // the body sits on springs: it pitches and rolls on its own, the wheels stay put
  const body = u.body = new THREE.Group();
  g.add(body);
  u.paint = [];
  if (v.type === 'car' || v.type === 'taxi' || v.type === 'police' || v.type === 'sherut' || v.type === 'bus') {
    // lofted low-poly bodies (render/carmodels.js): real bonnets, roofs, arches, tinted glass with the driver inside
    const shape = v.type === 'sherut' || v.type === 'bus' ? v.type : vehicleShape(v), Bd = BODIES[shape];
    const col = v.type === 'car' ? carColor(v) : v.type === 'sherut' ? 0xf2c417 : v.type === 'bus' ? 0x2e8b57 : 0xf6f6f4;
    loadCarModels(4000);   // (the real models: they load in the background, render/carglb.js)
    if (DEBUG.cars === 'box') { box(body, col, wid, 1.45, len, 0, 0.85, 0); Object.assign(u, { shape, col, L: len }); }   // (debug switchboard ?cars=box)
    else if (makeRealCar(g, v, shape, col)) Object.assign(u, { shape, col, extra: v.type === 'car' ? '' : v.type });
    else {
    const L = len * (v.type === 'car' ? Bd.k : v.type === 'taxi' || v.type === 'police' ? 1.02 : Bd.k);   // the look; the physics keep their own size
    const extra = v.type === 'car' ? '' : v.type;
    const geo = carGeometry(shape, col, wid, L, extra, '', v.id);
    u.shell = new THREE.Mesh(geo.body, PAINTED);
    u.glass = new THREE.Mesh(geo.glass, v.type === 'bus' ? GLASS_FAR : GLASS_MAT);   // (a bus has no inside to see: tinted solid glass)
    Object.assign(u, { shape, col, L, extra, dkey: '', loft: true });
    body.add(u.shell, u.glass);
    loftWheels(g, wid, L, Bd.r, Bd.axle, shape === 'suv' || shape === 'pickup' ? 0.28 : shape === 'bus' ? 0.34 : 0.24);
    const pm = plateMaterial(v.id);
    const py = Bd.floor + 0.22;
    u.decals = [decal(body, pm, 0.52, 0.13, 0, py, L / 2 + 0.035, 0), decal(body, pm, 0.52, 0.13, 0, py + 0.05, -L / 2 - 0.035, Math.PI)];
    const roof = Bd.roof;
    if (v.type === 'taxi') {
      // the yellow roof sign of an Israeli taxi
      box(body, 0xf5c518, 0.66, 0.26, 0.3, 0, roof + 0.15, -L * 0.04);
      const s = taxiSign();
      decal(body, s, 0.62, 0.24, 0, roof + 0.15, -L * 0.04 + 0.16, 0);
      decal(body, s, 0.62, 0.24, 0, roof + 0.15, -L * 0.04 - 0.16, Math.PI);
    }
    if (v.type === 'police') {
      const t = policeText();
      const y = Bd.belt - 0.26;
      decal(body, t, 1.5, 0.36, wid / 2 + 0.03, y, -0.05, Math.PI / 2);
      decal(body, t, 1.5, 0.36, -wid / 2 - 0.03, y, -0.05, -Math.PI / 2);
      const top = roof + 0.12;
      u.lightA = box(body, 0x2a5bff, 0.5, 0.15, 0.26, -0.3, top, -L * 0.04, true);
      u.lightB = box(body, 0xff2a2a, 0.5, 0.15, 0.26, 0.3, top, -L * 0.04, true);
    }
    if (v.type === 'sherut') box(body, 0xffffff, 0.34, 0.2, 0.02, -wid * 0.28, 1.5, L * 0.31, true);   // the route card in the windscreen
    }
  } else if (v.type === 'tank') {
    const green = 0x5b6b3a, dark = 0x3d4a28;
    box(body, green, wid - 0.9, 1.0, len, 0, 1.15, 0);
    box(body, dark, wid - 0.8, 0.3, len * 0.5, 0, 1.75, -0.6);
    for (const sx of [-1, 1]) {
      box(g, 0x1c1c1c, 0.75, 0.95, len + 0.2, sx * (wid / 2 - 0.38), 0.5, 0);
      for (let k = -2; k <= 2; k++) box(g, 0x3a3a3a, 0.8, 0.5, 0.5, sx * (wid / 2 - 0.38), 0.45, k * 1.35);
    }
    u.turret = new THREE.Group();
    u.turret.position.y = 1.65;
    body.add(u.turret);
    box(u.turret, green, 2.1, 0.8, 2.6, 0, 0.5, 0);
    box(u.turret, dark, 0.7, 0.25, 0.7, 0.4, 1.0, -0.3);
    box(u.turret, 0x2c331f, 0.26, 0.26, 4.2, 0, 0.5, 3.2);
    box(u.turret, 0x1c1c1c, 0.36, 0.36, 0.5, 0, 0.5, 5.1);
    bake(body, plainChildren(body)); bake(g, plainChildren(g)); bake(u.turret, u.turret.children);
  } else if (v.type === 'moped' && v.shape === 'motorbike') {
    // a road motorbike: tank, seat, engine block, fairing with a lamp, exhaust
    const c = [0x1f1f22, 0xb3262a, 0x24407a, 0xe8e8e6][v.id % 4];
    box(body, 0x2a2a2c, 0.3, 0.34, 0.6, 0, 0.5, 0.05);            // engine
    box(body, c, 0.36, 0.24, 0.5, 0, 0.86, 0.22);                 // tank
    box(body, 0x141414, 0.28, 0.1, 0.6, 0, 0.84, -0.3);           // seat
    box(body, c, 0.3, 0.16, 0.42, 0, 0.78, -0.62);                // tail
    box(body, c, 0.4, 0.36, 0.22, 0, 1.0, 0.66);                  // fairing
    box(body, LAMP, 0.16, 0.1, 0.04, 0, 0.96, 0.78, true);
    box(body, TAIL, 0.12, 0.06, 0.04, 0, 0.8, -0.84, true);
    box(body, 0x333333, 0.66, 0.05, 0.05, 0, 1.12, 0.5);          // bars
    box(body, 0x9a9da2, 0.08, 0.08, 0.7, 0.18, 0.38, -0.35);      // exhaust
    twoWheels(g, u, 0.33, 0.2, 0.74, -0.7);
  } else if (v.type === 'moped' && makeRealBike(g, v)) {
    // a real model of a city scooter (render/carglb.js)
  } else if (v.type === 'moped') {
    // a step-through city moped with a delivery box
    box(body, 0xc0392b, 0.36, 0.42, 1.0, 0, 0.62, -0.1);
    box(body, 0xc0392b, 0.4, 0.62, 0.16, 0, 0.78, 0.5);           // leg shield
    box(body, 0x161616, 0.3, 0.08, 0.5, 0, 0.88, -0.25);          // seat
    box(body, 0x333333, 0.62, 0.05, 0.06, 0, 1.12, 0.58);
    box(body, 0x333333, 0.06, 0.5, 0.06, 0, 0.85, 0.6);
    box(body, LAMP, 0.14, 0.1, 0.04, 0, 1.05, 0.64, true);
    box(body, 0xf08a1e, 0.5, 0.46, 0.48, 0, 1.12, -0.66);         // delivery box
    twoWheels(g, u, 0.25, 0.14, 0.66, -0.62);
  } else if (v.type !== 'bicycle') {   // (the delivery bicycle is drawn by render/israel.js)
    // a shared electric scooter: deck, stem, bars, a lamp; green or black (no names on it)
    const c = v.id % 2 ? 0x2fbf71 : 0x1c1d1f;
    box(body, c, 0.18, 0.06, 0.9, 0, 0.14, 0);
    box(body, 0x111111, 0.16, 0.02, 0.7, 0, 0.18, -0.02);
    box(body, c, 0.05, 1.0, 0.05, 0, 0.64, 0.44, 0, -0.18);
    box(body, 0x222222, 0.52, 0.04, 0.04, 0, 1.13, 0.52);
    box(body, LAMP, 0.08, 0.06, 0.04, 0, 1.06, 0.55, true);
    twoWheels(g, u, 0.11, 0.06, 0.44, -0.42);
  }
  if (v.type === 'scooter' && v.riders === 2) {
    // two on one scooter: the second holds on behind
    u.rider2 = makePerson('ped', (v.color + 3) % 8, (v.color + 1) % 4);
    u.rider2.position.set(0, 0.2, -0.42);
    u.rider2.scale.setScalar(0.93);
    u.rider2.userData.armL.rotation.x = u.rider2.userData.armR.rotation.x = -0.9;
    body.add(u.rider2);
  }
  if ((v.type === 'moped' || v.type === 'scooter') && !u.real) bake(body, plainChildren(body));   // (render/bake.js: one mesh, not 5-10)
  if (v.type === 'moped' || v.type === 'scooter' || v.type === 'bicycle') {
    u.rider = makePerson('ped', v.color, v.color);
    u.rider.position.set(0, v.type === 'moped' ? 0.12 : 0.2, v.type === 'moped' ? -0.1 : v.riders === 2 ? 0.02 : -0.1);
    u.rider.scale.setScalar(0.95);
    u.rider.userData.armL.rotation.x = u.rider.userData.armR.rotation.x = -1.1;
    body.add(u.rider);
  }
  return g;
}

// swap the body for its damaged look (broken lamps, missing bumpers, cracked glass); cached per look
export function damageBody(g, v) {
  let u = g.userData;
  // the real models have just arrived: swap the built-in body for one (once per car)
  if (u.loft && u.mver !== carModelsVersion() && upgradeSlot()) { u.mver = carModelsVersion(); if (carModelsState() === 'ready') u = upgradeVehicle(g, v); }
  if (!u.shell) return;
  const k = damageKey(v);
  if (u.real) { updateRealCar(g, v, k); return; }
  if (k === u.dkey) return;
  u.dkey = k;
  if (u.loft) {
    const geo = carGeometry(u.shape, u.col, v.T.wid, u.L, u.extra, k, v.id);
    u.shell.geometry = geo.body; u.glass.geometry = geo.glass;
    u.glass.material = geo.cracked ? GLASS_CRACKED : u.far || u.shape === 'bus' ? GLASS_FAR : GLASS_MAT;
    return;
  }
  u.shell.geometry = carBody(u.shape, u.col, v.T.wid, u.L, u.extra, k);
}

// a few swaps per frame at most, so the moment the models arrive does not stutter
let slotT = 0, slots = 0;
function upgradeSlot() {
  const t = performance.now();
  if (t - slotT > 12) { slotT = t; slots = 0; }
  return slots++ < 4;
}
// rebuild a car in place with its real model (the group stays the same object: the scene's pools keep it)
function upgradeVehicle(g, v) {
  const fresh = makeVehicle(v), nu = fresh.userData;
  if (!nu.real) return g.userData;
  const old = g.userData;
  for (const c of [...g.children]) g.remove(c);
  for (const c of [...fresh.children]) g.add(c);
  for (const k of ['live', 'lastYaw', 'spin', 'trail', 'mver']) if (old[k] !== undefined) nu[k] = old[k];
  g.userData = nu;
  g.traverse((o) => { if (o.isMesh && o !== nu.glass && !o.material.transparent) o.castShadow = o.receiveShadow = true; });
  return nu;
}

export function charVehicle(g) {
  g.traverse((o) => { if (o.isMesh) o.material = CHARRED; });
  if (g.userData.rider) g.userData.rider.visible = false;
}

export function makePickup(kind) {
  const g = new THREE.Group();
  const spin = new THREE.Group();
  spin.position.y = 0.9;
  g.add(spin);
  g.userData.spin = spin;
  const glow = { bat: 0xffd24a, pistol: 0xffd24a, smg: 0xffd24a, rifle: 0xffd24a, ammo: 0xffd24a, shotgun: 0xffd24a, minigun: 0xff4a3a, flame: 0xff7a3a, rocket: 0xff4a3a, grenades: 0xff7a3a, cash: 0x6dff8a, health: 0xff6b8a }[kind];
  const ring = new THREE.Mesh(BOX, new THREE.MeshBasicMaterial({ color: glow, transparent: true, opacity: 0.55 }));
  ring.scale.set(1.3, 0.03, 1.3); ring.position.y = 0.06;
  g.add(ring);
  if (kind === 'bat') box(spin, 0x9b6a3a, 0.12, 1.0, 0.12, 0, 0, 0).rotation.z = 0.5;
  else if (kind === 'pistol') { box(spin, 0x222222, 0.12, 0.2, 0.6, 0, 0.1, 0); box(spin, 0x222222, 0.12, 0.35, 0.16, 0, -0.1, -0.2); }
  else if (kind === 'smg') { box(spin, 0x1a1a1a, 0.14, 0.24, 0.9, 0, 0.1, 0); box(spin, 0x1a1a1a, 0.12, 0.4, 0.14, 0, -0.15, -0.15); box(spin, 0x333333, 0.1, 0.34, 0.12, 0, -0.15, 0.15); }
  else if (kind === 'shotgun') { box(spin, 0x333333, 0.12, 0.14, 1.1, 0, 0.08, 0.1); box(spin, 0x5a3a22, 0.14, 0.26, 0.45, 0, 0, -0.5); }
  else if (kind === 'minigun') { for (const [a, b] of [[-0.08, 0], [0.08, 0], [0, 0.12]]) box(spin, 0x3a3a3a, 0.08, 0.08, 1.2, a, b, 0.2); box(spin, 0x222222, 0.3, 0.34, 0.5, 0, 0.03, -0.45); }
  else if (kind === 'flame') { box(spin, 0xb5371f, 0.3, 0.6, 0.3, 0, 0, -0.3); box(spin, 0x333333, 0.1, 0.1, 1.0, 0, 0.1, 0.3); box(spin, 0xff8a1e, 0.14, 0.14, 0.14, 0, 0.1, 0.85); }
  else if (kind === 'rocket') { box(spin, 0x4b5a3a, 0.24, 0.24, 1.3, 0, 0, 0); box(spin, 0xcc3322, 0.2, 0.2, 0.3, 0, 0, 0.75); }
  else if (kind === 'grenades') { box(spin, 0x3d6b35, 0.34, 0.42, 0.34, 0, 0, 0); box(spin, 0xbbbbbb, 0.12, 0.12, 0.12, 0, 0.27, 0); }
  else if (kind === 'rifle') { box(spin, 0x2a2d2a, 0.12, 0.2, 1.25, 0, 0.1, 0.1); box(spin, 0x2a2d2a, 0.11, 0.38, 0.12, 0, -0.14, 0.05); box(spin, 0x4a3f30, 0.13, 0.26, 0.4, 0, 0.02, -0.62); }
  else if (kind === 'ammo') { box(spin, 0x4b5a3a, 0.5, 0.3, 0.3, 0, 0, 0); box(spin, 0xd8b24a, 0.3, 0.06, 0.2, 0, 0.18, 0); }   // (gunplay builder)
  else if (kind === 'cash') { box(spin, 0x2fae4e, 0.6, 0.3, 0.1, 0, 0, 0); box(spin, 0xd9ffd9, 0.2, 0.2, 0.11, 0, 0, 0, true); }
  else { box(spin, 0xffffff, 0.5, 0.5, 0.5, 0, 0, 0); box(spin, 0xe02020, 0.52, 0.16, 0.36, 0, 0, 0, true); box(spin, 0xe02020, 0.52, 0.36, 0.16, 0, 0, 0, true); }
  bake(spin, spin.children);
  return g;
}

export { BOX };

// a pair-friendly grey cooking-gas cylinder with a valve cap
export function makeGas(e) {
  const g = new THREE.Group();
  if (e && e.kind === 'barrel') {
    // a red fuel drum (gunplay builder): ribs, a lid, a yellow warning band
    box(g, 0xc0281e, 0.62, 0.92, 0.62, 0, 0.46, 0);
    box(g, 0x8e1c14, 0.66, 0.05, 0.66, 0, 0.3, 0); box(g, 0x8e1c14, 0.66, 0.05, 0.66, 0, 0.62, 0);
    box(g, 0xf2c230, 0.635, 0.12, 0.635, 0, 0.46, 0);
    box(g, 0x7a1810, 0.5, 0.03, 0.5, 0, 0.935, 0); box(g, 0x222222, 0.1, 0.05, 0.1, 0.15, 0.96, 0.12);
    bake(g, g.children);   // one mesh, not six (render/bake.js)
    return g;
  }
  box(g, 0xb8bec4, 0.55, 1.25, 0.55, 0, 0.62, 0);
  box(g, 0xa3aab0, 0.42, 0.14, 0.42, 0, 1.31, 0);
  box(g, 0xd8352a, 0.16, 0.16, 0.16, 0, 1.44, 0, true);
  box(g, 0x2a2a2a, 0.04, 0.5, 0.04, 0.22, 1.1, 0.25);
  bake(g, g.children);
  return g;
}

// the police helicopter: white and blue, with a spinning rotor
export function makeHeli() {
  const g = new THREE.Group();
  const u = g.userData;
  box(g, 0xf2f2f2, 2.2, 1.9, 4.2, 0, 0, 0);
  box(g, 0x1d4fa0, 2.22, 0.5, 4.22, 0, -0.35, 0);
  box(g, 0x16212b, 2.0, 0.9, 1.2, 0, 0.3, 1.7);
  box(g, 0xf2f2f2, 0.5, 0.6, 4.5, 0, 0.35, -4.2);
  box(g, 0x1d4fa0, 0.12, 1.4, 0.8, 0.2, 0.9, -6.3);
  for (const sx of [-1, 1]) box(g, 0x333333, 0.12, 0.12, 3.4, sx * 0.9, -1.3, 0);
  u.rotor = new THREE.Group();
  u.rotor.position.y = 1.25;
  g.add(u.rotor);
  box(u.rotor, 0x222222, 11, 0.08, 0.35, 0, 0, 0);
  box(u.rotor, 0x222222, 0.35, 0.08, 11, 0, 0, 0);
  u.light = box(g, 0xff2a2a, 0.3, 0.2, 0.3, 0, 1.0, 0.6, true);
  bake(g, plainChildren(g)); bake(u.rotor, u.rotor.children);
  return g;
}

// a street cat: body, head, ears and an upright tail
const CAT_COLORS = [0xd98c3a, 0x2b2b2b, 0xe9e4da, 0x8a8a8a];
export function makeCat(color = 0) {
  const g = new THREE.Group();
  const col = CAT_COLORS[color % 4];
  box(g, col, 0.22, 0.2, 0.5, 0, 0.25, 0);
  box(g, col, 0.2, 0.18, 0.18, 0, 0.38, 0.3);
  for (const sx of [-1, 1]) box(g, col, 0.05, 0.08, 0.04, sx * 0.06, 0.5, 0.3);
  box(g, col, 0.05, 0.3, 0.05, 0, 0.4, -0.26);
  for (const [sx, sz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) box(g, col, 0.05, 0.16, 0.05, sx * 0.07, 0.08, sz * 0.17);
  bake(g, g.children);   // one mesh, not nine (render/bake.js)
  return g;
}
