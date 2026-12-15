// Low-poly people: shaped body parts (a torso with a waist and shoulders, hips, tapered arms and legs with elbows
// and knees, hands, shoes, a head with a jaw and a face, hair and hats), the things people carry, and the rig that
// puts them together. The same rig is used for the player (real meshes) and for the crowd (one instanced mesh
// per part shape: render/crowd.js), so everyone moves the same way.
import * as THREE from 'three';

// ---- geometry helpers ----
// A loft: rings of [y, rx, rz, cz?, cx?] joined round `seg` sides, closed at both ends. uv: around, along.
function loft(rings, seg = 8, phase = 0) {
  const pos = [], uv = [], idx = [];
  rings.forEach(([y, rx, rz, cz = 0, cx = 0], i) => {
    for (let k = 0; k <= seg; k++) {
      const a = (k / seg) * Math.PI * 2 + phase;
      pos.push(cx + Math.sin(a) * rx, y, cz + Math.cos(a) * rz);
      uv.push(k / seg, i / (rings.length - 1));
    }
  });
  const R = seg + 1;
  for (let i = 0; i < rings.length - 1; i++) for (let k = 0; k < seg; k++) {
    const a = i * R + k, b = a + 1, c = a + R, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  // caps
  for (const [i, flip] of [[0, true], [rings.length - 1, false]]) {
    const [y, , , cz = 0, cx = 0] = rings[i], centre = pos.length / 3;
    pos.push(cx, y, cz); uv.push(0.5, i ? 1 : 0);
    for (let k = 0; k < seg; k++) { const a = i * R + k, b = a + 1; if (flip) idx.push(centre, b, a); else idx.push(centre, a, b); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
// several geometries into one (position, normal, uv, index)
function merge(list) {
  const pos = [], nor = [], uv = [], idx = [];
  let base = 0;
  for (const g0 of list) {
    const g = g0.index ? g0 : g0;
    const P = g.attributes.position.array, N = g.attributes.normal.array, U = g.attributes.uv ? g.attributes.uv.array : null;
    for (let i = 0; i < P.length; i++) { pos.push(P[i]); nor.push(N[i]); }
    for (let i = 0; i < P.length / 3; i++) uv.push(U ? U[i * 2] : 0, U ? U[i * 2 + 1] : 0);
    if (g.index) for (const v of g.index.array) idx.push(v + base);
    else for (let i = 0; i < P.length / 3; i++) idx.push(i + base);
    base += P.length / 3;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}
const tf = (g, fn) => { fn(g); return g; };
const box = (w, h, d, x = 0, y = 0, z = 0) => tf(new THREE.BoxGeometry(w, h, d), (g) => g.translate(x, y, z));
const cyl = (rt, rb, h, seg = 8, x = 0, y = 0, z = 0) => tf(new THREE.CylinderGeometry(rt, rb, h, seg), (g) => g.translate(x, y, z));

// ---- the shapes (metres; each hangs from its joint) ----
export const GEO = {};
// hips and the top of the trousers (or shorts)
GEO.pelvis = loft([[0.79, 0.15, 0.1], [0.84, 0.17, 0.11], [0.92, 0.165, 0.105], [0.99, 0.15, 0.1]], 8);
// torsos, from the spine joint (y 0.95): man, woman, heavier build
GEO.torsoM = loft([[-0.06, 0.15, 0.1], [0.06, 0.148, 0.098], [0.2, 0.17, 0.11, 0.01], [0.33, 0.19, 0.115, 0.01], [0.43, 0.205, 0.105], [0.49, 0.17, 0.085], [0.52, 0.07, 0.055]], 10);
GEO.torsoF = loft([[-0.06, 0.16, 0.105], [0.06, 0.132, 0.09], [0.17, 0.145, 0.1], [0.27, 0.16, 0.125, 0.025], [0.34, 0.16, 0.11, 0.01], [0.43, 0.175, 0.095], [0.49, 0.145, 0.08], [0.52, 0.06, 0.05]], 10);
GEO.torsoH = loft([[-0.06, 0.18, 0.13], [0.05, 0.2, 0.16, 0.03], [0.16, 0.205, 0.165, 0.035], [0.28, 0.2, 0.14, 0.02], [0.42, 0.215, 0.115], [0.49, 0.18, 0.09], [0.52, 0.075, 0.06]], 10);
// an oversized tee hangs lower and wider
GEO.bigTee = loft([[-0.17, 0.2, 0.135], [0.06, 0.195, 0.125], [0.3, 0.205, 0.125], [0.43, 0.22, 0.115], [0.49, 0.18, 0.09], [0.52, 0.07, 0.055]], 10);
// limbs
GEO.thigh = loft([[0, 0.088, 0.09], [-0.12, 0.08, 0.085, 0.005], [-0.3, 0.066, 0.07], [-0.44, 0.055, 0.058]], 6);
GEO.shin = loft([[0, 0.056, 0.058], [-0.1, 0.058, 0.064, -0.008], [-0.25, 0.045, 0.048], [-0.39, 0.036, 0.04]], 6);
GEO.uarm = loft([[0.02, 0.06, 0.06], [-0.05, 0.058, 0.058], [-0.2, 0.048, 0.05], [-0.3, 0.042, 0.045]], 6);
GEO.farm = loft([[0, 0.042, 0.045], [-0.08, 0.044, 0.046], [-0.25, 0.031, 0.034]], 6);
GEO.hand = loft([[0.005, 0.033, 0.022], [-0.05, 0.04, 0.02], [-0.095, 0.03, 0.016]], 6);
// short sleeves and shorts legs (a cuff of cloth over the limb)
GEO.sleeve = loft([[0.03, 0.068, 0.068], [-0.06, 0.066, 0.066], [-0.15, 0.06, 0.062]], 6);
GEO.shortLeg = loft([[0.01, 0.097, 0.1], [-0.2, 0.09, 0.093], [-0.26, 0.088, 0.09]], 6);
GEO.bikeLeg = loft([[0.01, 0.093, 0.096], [-0.18, 0.084, 0.088], [-0.22, 0.082, 0.086]], 6);
// shoes: a sneaker with a toe, a flat sandal
GEO.shoe = tf(loft([[-0.075, 0.045, 0.03], [-0.02, 0.052, 0.04], [0.08, 0.05, 0.036], [0.15, 0.04, 0.024], [0.17, 0.02, 0.012]], 6), (g) => { g.rotateX(Math.PI / 2); g.translate(0, -0.012, 0); });
GEO.sandal = merge([box(0.095, 0.025, 0.25, 0, -0.035, 0.04), box(0.08, 0.02, 0.04, 0, -0.015, 0.08)]);
// head: neck, jaw, cheeks, crown (from the neck joint, y 1.48)
GEO.head = merge([
  loft([[-0.05, 0.048, 0.048], [0.01, 0.05, 0.052, 0.005], [0.04, 0.072, 0.08, 0.012], [0.09, 0.088, 0.1, 0.006], [0.15, 0.094, 0.106], [0.2, 0.09, 0.103, -0.004], [0.245, 0.072, 0.085, -0.006], [0.272, 0.032, 0.04, -0.006]], 10),
  tf(loft([[0, 0.016, 0.012], [0.05, 0.012, 0.012, 0.008]], 5), (g) => { g.rotateX(-0.35); g.translate(0, 0.095, 0.1); }),   // nose
  box(0.018, 0.045, 0.03, -0.093, 0.135, 0), box(0.018, 0.045, 0.03, 0.093, 0.135, 0),   // ears
]);
// the face: a little curved card in front of the head with eyes, brows and a mouth (texture, coloured by the skin)
GEO.face = tf(new THREE.PlaneGeometry(0.17, 0.15, 8, 2), (g) => {
  const p = g.attributes.position;
  // wrapped round the front of the head (an ellipse 0.094 x 0.106), a hair in front of it
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), k = Math.min(0.97, Math.abs(x) / 0.094); p.setZ(i, 0.106 * Math.sqrt(1 - k * k) + 0.0025); }
  g.translate(0, 0.135, 0); g.computeVertexNormals();
});
// hair
const hairCap = (r = 1) => loft([[0.13, 0.1 * r, 0.112 * r, -0.006], [0.2, 0.099 * r, 0.112 * r, -0.008], [0.255, 0.08 * r, 0.093 * r, -0.008], [0.29, 0.03 * r, 0.04 * r, -0.008]], 10);
const hairBack = (top, bottom, w = 0.1, d = 0.05) => loft([[bottom, w * 0.85, d * 0.8, -0.075], [top - 0.04, w, d, -0.07], [top, w * 0.95, d * 0.9, -0.06]], 8);
GEO.hairShort = merge([hairCap(), hairBack(0.16, 0.05, 0.095, 0.06)]);
GEO.hairBuzz = merge([loft([[0.15, 0.097, 0.108, -0.004], [0.22, 0.092, 0.104, -0.006], [0.265, 0.07, 0.08, -0.006], [0.28, 0.03, 0.035, -0.006]], 12)]);
GEO.hairLong = merge([hairCap(1.03), hairBack(0.2, -0.12, 0.11, 0.06)]);
GEO.hairBun = merge([hairCap(), loft([[0.24, 0.035, 0.035, -0.075], [0.29, 0.055, 0.05, -0.08], [0.33, 0.04, 0.04, -0.08], [0.35, 0.01, 0.01, -0.08]], 8)]);
GEO.hairPony = merge([hairCap(), tf(loft([[0, 0.03, 0.03], [-0.1, 0.035, 0.03], [-0.22, 0.015, 0.015]], 6), (g) => { g.rotateX(-0.35); g.translate(0, 0.22, -0.1); })]);
GEO.hairCurly = merge([loft([[0.11, 0.115, 0.125, -0.01], [0.19, 0.13, 0.135, -0.012], [0.27, 0.115, 0.12, -0.012], [0.33, 0.05, 0.06, -0.012]], 12)]);
GEO.beard = loft([[0.0, 0.05, 0.05, 0.06], [0.04, 0.078, 0.07, 0.04], [0.085, 0.09, 0.08, 0.035]], 10, 0);
GEO.stache = box(0.075, 0.016, 0.02, 0, 0.068, 0.108);
// hats and glasses (from the neck joint)
GEO.cap = merge([loft([[0.205, 0.104, 0.116, -0.006], [0.25, 0.098, 0.11, -0.006], [0.285, 0.06, 0.07, -0.006], [0.3, 0.02, 0.02, -0.006]], 12), box(0.15, 0.012, 0.1, 0, 0.21, 0.145)]);
GEO.beanie = loft([[0.17, 0.104, 0.116, -0.006], [0.25, 0.1, 0.112, -0.006], [0.31, 0.07, 0.08, -0.006], [0.34, 0.02, 0.025, -0.006]], 12);
GEO.kippah = loft([[0.262, 0.05, 0.05, -0.02], [0.276, 0.035, 0.035, -0.02], [0.282, 0.01, 0.01, -0.02]], 10);
GEO.sunhat = merge([cyl(0.2, 0.22, 0.015, 14, 0, 0.225, 0), loft([[0.225, 0.105, 0.115], [0.29, 0.095, 0.1], [0.31, 0.04, 0.04]], 12)]);
GEO.fedora = merge([cyl(0.15, 0.155, 0.014, 14, 0, 0.235, 0), loft([[0.235, 0.1, 0.11], [0.32, 0.095, 0.1], [0.335, 0.06, 0.07]], 12)]);
GEO.headscarf = merge([loft([[0.07, 0.102, 0.112, -0.01], [0.18, 0.106, 0.118, -0.012], [0.26, 0.09, 0.1, -0.012], [0.3, 0.035, 0.04, -0.012]], 12), loft([[0.1, 0.07, 0.04, -0.11], [0.17, 0.08, 0.05, -0.1]], 8)]);
GEO.helmet = loft([[0.19, 0.118, 0.13, -0.006], [0.26, 0.11, 0.124, -0.006], [0.31, 0.07, 0.08, -0.006], [0.33, 0.02, 0.02, -0.006]], 10);
GEO.flatcap = merge([loft([[0.215, 0.104, 0.116], [0.25, 0.104, 0.118, 0.01], [0.27, 0.06, 0.07]], 12), box(0.15, 0.012, 0.06, 0, 0.215, 0.12)]);
GEO.band = loft([[0.2, 0.1, 0.112, -0.004], [0.23, 0.1, 0.112, -0.004]], 12);
GEO.sunglasses = merge([box(0.075, 0.035, 0.012, -0.042, 0.148, 0.113), box(0.075, 0.035, 0.012, 0.042, 0.148, 0.113), box(0.19, 0.01, 0.01, 0, 0.162, 0.112), box(0.008, 0.01, 0.1, -0.096, 0.155, 0.06), box(0.008, 0.01, 0.1, 0.096, 0.155, 0.06)]);
GEO.roundglasses = merge([tf(cyl(0.027, 0.027, 0.008, 8), (g) => { g.rotateX(Math.PI / 2); g.translate(-0.042, 0.148, 0.112); }), tf(cyl(0.027, 0.027, 0.008, 8), (g) => { g.rotateX(Math.PI / 2); g.translate(0.042, 0.148, 0.112); }), box(0.18, 0.008, 0.008, 0, 0.152, 0.11), box(0.008, 0.008, 0.1, -0.093, 0.152, 0.06), box(0.008, 0.008, 0.1, 0.093, 0.152, 0.06)]);
// skirts and dresses (hang from the waist, in root space)
GEO.skirt = loft([[0.99, 0.155, 0.105], [0.9, 0.18, 0.125], [0.66, 0.235, 0.18]], 12);
GEO.longskirt = loft([[0.99, 0.155, 0.105], [0.85, 0.19, 0.135], [0.45, 0.24, 0.2], [0.2, 0.255, 0.215]], 12);
GEO.dress = loft([[0.99, 0.15, 0.1], [0.88, 0.185, 0.13], [0.55, 0.24, 0.195]], 12);
// generic shapes for the things people carry and the street furniture
GEO.box = new THREE.BoxGeometry(1, 1, 1);
GEO.cyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 10);
GEO.ball = new THREE.SphereGeometry(0.5, 8, 6);

// ---- textures: the face, tattoos ----
function canvasTex(w, h, draw) {
  if (typeof document === 'undefined') return null;
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  draw(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 2;
  return t;
}
let FACE = null, TATTOO = null;
export function faceTexture() {
  if (!FACE) FACE = canvasTex(64, 64, (x, w, h) => {
    x.clearRect(0, 0, w, h);
    // the card is skin coloured; the dark bits are multiplied by the skin
    x.fillStyle = '#ffffff'; x.globalAlpha = 1;
    x.beginPath(); x.ellipse(32, 32, 30, 30, 0, 0, 7); x.fill();
    // brows
    x.fillStyle = '#3a2a20'; x.fillRect(11, 14, 15, 4); x.fillRect(38, 14, 15, 4);
    // eyes: white, then iris
    x.fillStyle = '#f4f0ea'; x.beginPath(); x.ellipse(19, 24, 7, 4, 0, 0, 7); x.fill(); x.beginPath(); x.ellipse(45, 24, 7, 4, 0, 0, 7); x.fill();
    x.fillStyle = '#1d1410'; x.beginPath(); x.arc(20, 24, 3.5, 0, 7); x.fill(); x.beginPath(); x.arc(46, 24, 3.5, 0, 7); x.fill();
    // nose shade, mouth
    x.fillStyle = '#d8c0b0'; x.fillRect(29, 30, 6, 10);
    x.fillStyle = '#9a4a42'; x.beginPath(); x.ellipse(32, 50, 9, 3, 0, 0, 7); x.fill();
    x.fillStyle = '#6a2a28'; x.fillRect(24, 49, 16, 1.5);
  });
  return FACE;
}
export function tattooTexture() {
  if (!TATTOO) TATTOO = canvasTex(64, 64, (x, w, h) => {
    x.fillStyle = '#ffffff'; x.fillRect(0, 0, w, h);
    x.strokeStyle = '#26323e'; x.fillStyle = '#26323e'; x.lineWidth = 3;
    for (let i = 0; i < 9; i++) { x.beginPath(); x.arc((i * 23) % 64, (i * 37) % 64, 5 + (i % 3) * 3, 0, 7); x.stroke(); }
    x.fillStyle = '#7a2e3e'; for (let i = 0; i < 5; i++) { x.beginPath(); x.moveTo(i * 13, 10 + i * 11); x.lineTo(i * 13 + 8, 18 + i * 11); x.lineTo(i * 13 - 2, 22 + i * 11); x.fill(); }
    x.strokeStyle = '#26323e'; x.lineWidth = 2; for (let y = 4; y < 64; y += 16) { x.beginPath(); x.moveTo(0, y); x.bezierCurveTo(20, y - 8, 40, y + 8, 64, y); x.stroke(); }
  });
  return TATTOO;
}
GEO.farmTat = GEO.farm.clone();
GEO.uarmTat = GEO.uarm.clone();

// ---- the rig ----
// add(parent, geoKey, slot, tag, [x, y, z], [sx, sy, sz], rot) builds one part and returns it.
// Slots name the colour (skin, hair, top, sleeve, farm, pants, shin, shoe, hat...); a number is a fixed colour.
// Tags name optional parts: a person shows only the tags in their look.
export function buildRig(root, add) {
  const u = root.userData;
  root.rotation.order = 'YXZ';
  add(root, 'pelvis', 'pants', null);
  add(root, 'skirt', 'skirt', 'skirt');
  add(root, 'longskirt', 'skirt', 'longskirt');
  add(root, 'dress', 'skirt', 'dress');
  add(root, 'longskirt', 'sarong', 'sarong', [0, 0.02, 0], [1.05, 0.98, 1.05]);
  const leg = (sx) => {
    const hip = new THREE.Group();
    hip.position.set(sx * 0.095, 0.86, 0);
    root.add(hip);
    add(hip, 'thigh', 'thigh', null);
    add(hip, 'shortLeg', 'pants', 'shorts');
    add(hip, 'bikeLeg', 'pants', 'bike');
    const knee = new THREE.Group();
    knee.position.y = -0.43;
    hip.add(knee);
    add(knee, 'shin', 'shin', null);
    add(knee, 'shin', 0xf4f4f4, 'socks', [0, -0.24, 0], [1.08, 0.42, 1.08]);
    add(knee, 'shoe', 'shoe', 'shoe', [0, -0.4, 0]);
    add(knee, 'sandal', 'shoe', 'sandal', [0, -0.4, 0]);
    add(knee, 'shoe', 'shoe', 'boot', [0, -0.37, 0], [1.1, 1.6, 1.0]);
    hip.userData.knee = knee;
    return hip;
  };
  u.legL = leg(-1); u.legR = leg(1);
  const spine = new THREE.Group();
  spine.position.y = 0.95;
  root.add(spine);
  u.spine = spine;
  u.torso = add(spine, 'torsoM', 'top', 'torsoM');
  add(spine, 'torsoF', 'top', 'torsoF');
  add(spine, 'torsoH', 'top', 'torsoH');
  add(spine, 'bigTee', 'top', 'bigTee');
  // over the torso: a collar, an apron, a lanyard, tzitzit, a scarf, a belt, straps
  add(spine, 'box', 'collar', 'collar', [0, 0.5, 0.035], [0.13, 0.04, 0.12]);
  add(spine, 'box', 'apron', 'apron', [0, 0.06, 0.11], [0.28, 0.48, 0.02]);
  add(spine, 'box', 0x3a6ad8, 'lanyard', [0, 0.36, 0.1], [0.012, 0.2, 0.012], [0.15, 0, 0]);
  add(spine, 'box', 0xf2f2f2, 'lanyard', [0, 0.24, 0.125], [0.05, 0.07, 0.008]);
  for (const s of [-1, 1]) add(spine, 'box', 0xf4f4f0, 'tzitzit', [s * 0.14, -0.2, 0.03], [0.008, 0.2, 0.008]);
  add(spine, 'box', 'scarf1', 'scarf', [0, 0.48, 0.02], [0.24, 0.06, 0.2]);
  add(spine, 'box', 'scarf1', 'scarf', [-0.06, 0.26, 0.115], [0.06, 0.34, 0.02]);
  add(spine, 'box', 'scarf2', 'scarf', [0.06, 0.26, 0.115], [0.06, 0.34, 0.02]);
  add(spine, 'box', 'belt', 'belt', [0, -0.06, 0], [0.33, 0.045, 0.22]);
  for (const s of [-1, 1]) add(spine, 'box', 'strap', 'straps', [s * 0.09, 0.28, 0.105], [0.035, 0.4, 0.02]);
  // back: backpack, the soldier's huge pack, a guitar on the back
  add(spine, 'box', 'bag', 'backpack', [0, 0.25, -0.17], [0.28, 0.36, 0.14]);
  add(spine, 'box', 0x55623a, 'bigpack', [0, 0.32, -0.25], [0.38, 0.72, 0.3]);
  add(spine, 'box', 0x4b5733, 'bigpack', [0, 0.72, -0.25], [0.3, 0.1, 0.26]);
  add(spine, 'box', 0x4b5733, 'duffel', [0.05, 0.36, -0.18], [0.6, 0.26, 0.26], [0, 0, 0.35]);
  add(spine, 'box', 'baby', 'babycarrier', [0, 0.18, 0.17], [0.24, 0.26, 0.14]);
  add(spine, 'ball', 0xf0c8a8, 'babycarrier', [0, 0.36, 0.2], [0.13, 0.13, 0.13]);
  add(spine, 'box', 0xe8e0d0, 'parrot', [0.15, 0.56, -0.02], [0.08, 0.08, 0.14]);
  add(spine, 'box', 0x2fae4a, 'parrot', [0.15, 0.6, -0.02], [0.09, 0.14, 0.1]);
  add(spine, 'box', 0xe23a2a, 'parrot', [0.15, 0.68, 0.02], [0.07, 0.07, 0.08]);
  add(spine, 'box', 0x3a5ab8, 'parrot', [0.15, 0.54, -0.1], [0.05, 0.04, 0.16]);
  add(spine, 'cyl', 0xe8dcc8, 'drum', [0, -0.02, 0.27], [0.3, 0.26, 0.3], [Math.PI / 2, 0, 0]);
  add(spine, 'box', 0x8a5a32, 'guitarBack', [0.02, 0.22, -0.16], [0.3, 0.5, 0.08], [0, 0, 0.5]);
  // arms: shoulder joint, upper arm (the sleeve colour), elbow, forearm, hand
  const arm = (sx) => {
    const sh = add(spine, 'uarm', 'sleeve', null, [sx * 0.2, 0.44, 0]);
    add(sh, 'uarmTat', 'skin', 'tatU');
    add(sh, 'sleeve', 'cuff', 'sleeveShort');
    const elbow = new THREE.Group();
    elbow.position.y = -0.29;
    sh.add(elbow);
    add(elbow, 'farm', 'farm', 'farmPlain');
    add(elbow, 'farmTat', 'skin', 'tatF');
    const hand = new THREE.Group();
    hand.position.y = -0.25;
    elbow.add(hand);
    add(hand, 'hand', 'skin', null);
    sh.userData.elbow = elbow; sh.userData.hand = hand;
    return sh;
  };
  u.armL = arm(-1); u.armR = arm(1);
  const hL = u.armL.userData.hand, hR = u.armR.userData.hand;
  // in the hands (hand space: the palm faces in, fingers down; +z is forward)
  add(hR, 'cyl', 0xf4f4f4, 'coffee', [0, -0.07, 0.04], [0.065, 0.11, 0.065]);
  add(hR, 'cyl', 0x4a2e1e, 'coffee', [0, -0.01, 0.04], [0.068, 0.02, 0.068]);
  add(hR, 'cyl', 0xc8a070, 'icecoffee', [0, -0.08, 0.04], [0.075, 0.15, 0.075]);
  add(hR, 'cyl', 0xf4f4f4, 'icecoffee', [0, 0.0, 0.04], [0.078, 0.015, 0.078]);
  add(hR, 'box', 0x2a8a3a, 'icecoffee', [0, 0.03, 0.04], [0.008, 0.08, 0.008]);
  add(hL, 'box', 0x15161a, 'phone', [0, -0.06, 0.035], [0.075, 0.14, 0.012]);
  add(hR, 'box', 0x15161a, 'phoneR', [0, -0.06, 0.035], [0.075, 0.14, 0.012]);
  add(hR, 'cyl', 0xc89a3a, 'beer', [0, -0.08, 0.04], [0.06, 0.16, 0.06]);
  add(hR, 'box', 0xe8dcc0, 'pita', [0, -0.07, 0.05], [0.06, 0.15, 0.08]);
  add(hL, 'box', 0xf0ece0, 'paper', [0, -0.06, 0.06], [0.02, 0.26, 0.2]);
  add(hR, 'box', 'bag', 'tote', [0, -0.25, 0.02], [0.05, 0.36, 0.32]);
  add(hR, 'box', 'bag', 'tote', [0, -0.02, 0.02], [0.02, 0.18, 0.02]);
  add(hL, 'box', 'bag', 'handbag', [0, -0.12, 0.02], [0.1, 0.18, 0.26]);
  add(hR, 'box', 0xf4f4f4, 'shopbag', [0, -0.2, 0.02], [0.12, 0.28, 0.24]);
  add(hL, 'box', 0x5ab85a, 'shopbag2', [0, -0.18, 0.02], [0.12, 0.24, 0.22]);
  add(hL, 'box', 0x1a1a1a, 'laptop', [0, -0.15, 0], [0.06, 0.26, 0.36]);
  add(hR, 'box', 0x1a1a1a, 'camera', [0, -0.03, 0.08], [0.12, 0.08, 0.07]);
  add(hR, 'cyl', 0x2a2a2a, 'camera', [0, -0.03, 0.13], [0.05, 0.05, 0.05]);
  add(hR, 'box', 0xc89a5a, 'paddle', [0, -0.18, 0.02], [0.03, 0.26, 0.22]);
  add(hL, 'box', 0xc89a5a, 'paddleL', [0, -0.18, 0.02], [0.03, 0.26, 0.22]);
  add(hR, 'box', 'surf', 'surf', [0.06, -0.05, 0.1], [0.06, 0.5, 2.0]);
  add(hR, 'box', 0x3a2a22, 'board', [0.05, -0.05, 0.05], [0.02, 0.2, 0.8]);
  add(hR, 'box', 'towel', 'towel', [0, 0.0, 0.03], [0.04, 0.4, 0.22]);
  add(hL, 'box', 0x6a8ab8, 'mat', [0, 0.0, 0.0], [0.11, 0.62, 0.11]);
  add(hR, 'box', 0x8a5a32, 'guitar', [-0.15, -0.02, 0.18], [0.36, 0.1, 0.32], [0, 0.4, 0]);
  add(hR, 'box', 0x3a2a1e, 'guitar', [0.12, 0.0, 0.26], [0.42, 0.04, 0.05], [0, 0.4, 0]);
  add(hR, 'box', 0x6b4a2a, 'flag', [0, 0.45, 0.03], [0.025, 1.4, 0.025]);
  add(hR, 'box', 'flag1', 'flag', [0, 0.95, 0.4], [0.015, 0.36, 0.7]);
  add(hR, 'box', 'flag2', 'flag', [0, 0.95, 0.4], [0.017, 0.12, 0.7]);
  add(hR, 'box', 'scarf1', 'scarfUp', [0, 0.18, 0.02], [0.05, 0.4, 0.08]);
  add(hR, 'box', 0xd8261a, 'flare', [0, 0.06, 0.03], [0.04, 0.16, 0.04]);
  add(hR, 'ball', 0xffd36a, 'flare', [0, 0.17, 0.03], [0.1, 0.1, 0.1]);
  add(hR, 'cyl', 0xf4f0e8, 'cup', [0, -0.05, 0.06], [0.07, 0.09, 0.07]);
  add(hR, 'box', 0x222222, 'pistol', [0, -0.05, 0.18], [0.096, 0.155, 0.36]);
  add(hR, 'box', 0x9b6a3a, 'iBat', [0, -0.05, 0.4], [0.06, 0.06, 0.85]);
  add(hR, 'box', 0xd0d4d8, 'iKnife', [0, -0.05, 0.12], [0.015, 0.03, 0.2]);
  add(hR, 'box', 0x6a5a4a, 'tripodPhone', [0, -0.06, 0.035], [0.075, 0.14, 0.012]);
  // the big things you push: a stroller (protected), a market trolley; a kids' scooter; skates
  add(root, 'box', 'stroller', 'stroller', [0, 0.62, 0.78], [0.42, 0.34, 0.62]);
  add(root, 'box', 'stroller', 'stroller', [0, 0.82, 0.98], [0.42, 0.3, 0.22], [-0.5, 0, 0]);
  add(root, 'ball', 0xf0c8a8, 'stroller', [0, 0.78, 0.72], [0.12, 0.12, 0.12]);
  add(root, 'box', 0x2a2a2a, 'stroller', [0, 0.82, 0.42], [0.4, 0.03, 0.03]);
  for (const sx of [-0.2, 0.2]) {
    add(root, 'box', 0x2a2a2a, 'stroller', [sx, 0.55, 0.5], [0.025, 0.6, 0.025], [0.55, 0, 0]);
    for (const z of [0.55, 1.0]) add(root, 'cyl', 0x1a1a1a, 'stroller', [sx, 0.1, z], [0.18, 0.04, 0.18], [0, 0, Math.PI / 2]);
  }
  add(root, 'box', 'trolley', 'trolley', [0.25, 0.45, -0.4], [0.32, 0.5, 0.28]);
  add(root, 'box', 0x8a8a8a, 'trolley', [0.25, 0.68, -0.2], [0.02, 0.6, 0.02], [0.5, 0, 0]);
  add(root, 'cyl', 0x1a1a1a, 'trolley', [0.25, 0.09, -0.42], [0.18, 0.05, 0.18], [0, 0, Math.PI / 2]);
  add(root, 'box', 0x3a7ad8, 'kidscoot', [0, 0.07, 0.05], [0.13, 0.04, 0.62]);
  add(root, 'box', 0x9aa3ad, 'kidscoot', [0, 0.45, 0.36], [0.03, 0.8, 0.03]);
  add(root, 'box', 0x9aa3ad, 'kidscoot', [0, 0.85, 0.36], [0.38, 0.03, 0.03]);
  for (const z of [-0.22, 0.34]) add(root, 'cyl', 0xe84a8a, 'kidscoot', [0, 0.05, z], [0.1, 0.04, 0.1], [0, 0, Math.PI / 2]);
  // head: neck joint, head, face, hair, beards, hats, glasses
  const head = new THREE.Group();
  head.position.y = 0.53;
  spine.add(head);
  u.head = head;
  add(head, 'head', 'skin', null);
  add(head, 'face', 'skin', 'face');
  u.hair = add(head, 'hairShort', 'hair', 'hairShort');
  for (const k of ['hairBuzz', 'hairLong', 'hairBun', 'hairPony', 'hairCurly', 'beard', 'stache']) add(head, k, 'hair', k);
  for (const k of ['cap', 'beanie', 'kippah', 'sunhat', 'fedora', 'headscarf', 'helmet', 'flatcap', 'band']) add(head, k, 'hat', k);
  add(head, 'cap', 'hat', 'capBack', [0, 0, 0], [1, 1, 1], [0, Math.PI, 0]);
  add(head, 'sunglasses', 0x101114, 'sunglasses');
  add(head, 'roundglasses', 0x2a2420, 'roundglasses');
  add(head, 'box', 0x1c2b4a, 'copcap', [0, 0.24, 0.02], [0.22, 0.09, 0.24]);
  return root;
}
