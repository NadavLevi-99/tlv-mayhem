// Drawing the Israeli extras: speech bubbles (passengers, vendors, the lifeguard, angry drivers), job markers,
// delivery boxes on bikes and mopeds, garages, Dizengoff Center's bridge and signs, "to the beach" signs,
// volleyball courts and their ball, the beach gym, and surfers and kite-surfers on the sea.
// Reads the game state, never changes it. Static things are merged into a few meshes; moving things are pooled.
import * as THREE from 'three';
import { coastAt, shoreAt } from '../sim/map.js';
import { ROOM } from '../sim/plan.js';

const BUBBLES = 8, SURFERS = 7, KITES = 3;
const HONK = ['יא בהמה!', 'תזיז ת\'אוטו!', 'איפה למדת לנהוג?!', 'נו כבר!!!', 'יאללה יאללה!', 'רמזור ירוק, חביבי!', 'מה אתה עושה?!', 'שיגעת אותי!'];
const MOODS = [['#ffffff', '#111'], ['#ffd0d0', '#7a0000'], ['#fff27a', '#111'], ['#ffe6a8', '#4a2a00']];

// ---- a little builder for merged, vertex-coloured boxes and textured quads ----
class Merge {
  constructor() { this.p = []; this.c = []; this.u = []; }
  quad(a, b, c, d, col, uv) {
    for (const v of [a, b, c, a, c, d]) this.p.push(v[0], v[1], v[2]);
    for (let i = 0; i < 6; i++) this.c.push(col.r, col.g, col.b);
    if (uv) { const [u0, v0, u1, v1] = uv; this.u.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1); } else for (let i = 0; i < 6; i++) this.u.push(0, 0);
  }
  // a box at (x, z) turned by yaw; local offset (lx, lz), y from y0 to y0 + h
  box(x, z, yaw, lx, lz, w, h, d, y0, hex) {
    const col = new THREE.Color(hex), c = Math.cos(yaw), s = Math.sin(yaw);
    const P = (ax, y, az) => [x + (lx + ax) * c + (lz + az) * s, y, z - (lx + ax) * s + (lz + az) * c];
    const X = w / 2, Z = d / 2, Y0 = y0, Y1 = y0 + h;
    this.quad(P(-X, Y0, Z), P(X, Y0, Z), P(X, Y1, Z), P(-X, Y1, Z), col);
    this.quad(P(X, Y0, -Z), P(-X, Y0, -Z), P(-X, Y1, -Z), P(X, Y1, -Z), col);
    this.quad(P(X, Y0, Z), P(X, Y0, -Z), P(X, Y1, -Z), P(X, Y1, Z), col);
    this.quad(P(-X, Y0, -Z), P(-X, Y0, Z), P(-X, Y1, Z), P(-X, Y1, -Z), col);
    this.quad(P(-X, Y1, Z), P(X, Y1, Z), P(X, Y1, -Z), P(-X, Y1, -Z), col.clone().multiplyScalar(1.05));
  }
  // a picture standing up, facing yaw, centred at (x, y, z)
  sign(x, y, z, yaw, w, h, uv) {
    const c = Math.cos(yaw), s = Math.sin(yaw), rx = c * w / 2, rz = -s * w / 2, fx = s * 0.02, fz = c * 0.02;
    this.quad([x - rx + fx, y - h / 2, z - rz + fz], [x + rx + fx, y - h / 2, z + rz + fz], [x + rx + fx, y + h / 2, z + rz + fz], [x - rx + fx, y + h / 2, z - rz + fz], new THREE.Color(1, 1, 1), uv);
  }
  mesh(material) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, material);
    m.matrixAutoUpdate = false;
    return m;
  }
}

// signs painted once: each row of the picture is one sign
function signAtlas() {
  const cv = document.createElement('canvas'), W = 512, H = 128, rows = 6;
  cv.width = W; cv.height = H * rows;
  const x = cv.getContext('2d');
  const row = (i, bg, fg, top, bottom, arrow) => {
    const y = i * H;
    x.fillStyle = bg; x.fillRect(0, y, W, H);
    x.strokeStyle = fg; x.lineWidth = 6; x.strokeRect(5, y + 5, W - 10, H - 10);
    x.fillStyle = fg; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.font = 'bold 56px Arial, sans-serif'; x.direction = 'rtl'; x.fillText(top, W / 2 + (arrow === 'right' ? -40 : arrow ? 40 : 0), y + 44);
    x.font = 'bold 30px Arial, sans-serif'; x.direction = 'ltr'; x.fillText(bottom, W / 2 + (arrow === 'right' ? -40 : arrow ? 40 : 0), y + 98);
    if (arrow === 'right') { x.save(); x.translate(W, 0); x.scale(-1, 1); }
    if (arrow) { x.beginPath(); x.moveTo(24, y + 64); x.lineTo(84, y + 24); x.lineTo(84, y + 46); x.lineTo(124, y + 46); x.lineTo(124, y + 82); x.lineTo(84, y + 82); x.lineTo(84, y + 104); x.closePath(); x.fill(); }
    if (arrow === 'right') x.restore();
  };
  row(0, '#1565c0', '#ffffff', 'לים', 'To the beach  🏖', true);
  row(1, '#f2c230', '#1a1a1a', 'מוסך', 'GARAGE · fix & paint', false);
  row(2, '#d84a2a', '#ffffff', 'דיזנגוף סנטר', 'DIZENGOFF CENTER', false);
  row(3, '#2e7d32', '#ffffff', 'פארק כושר', 'OUTDOOR GYM', false);
  row(4, '#c62828', '#ffe082', 'פיצוציה', 'KIOSK · 24/7', false);
  row(5, '#1565c0', '#ffffff', 'לים', 'To the beach  🏖', 'right');
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return { tex, uv: (i) => [0, 1 - (i + 1) / rows, 1, 1 - i / rows] };
}

export function createIsrael(scene, map, sharp) {
  const atlas = signAtlas();
  const flatMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const signMat = new THREE.MeshBasicMaterial({ map: atlas.tex, side: THREE.DoubleSide });
  const st = new Merge(), sg = new Merge();

  // garages: a dark roller door with a yellow sign over it
  for (const g of map.garages || []) {
    const b = g.b, f = b.face || 1, yaw = g.yaw;
    const fx = b.x + f * (b.w / 2 + 0.05) * b.c, fz = b.z - f * (b.w / 2 + 0.05) * b.s;
    st.box(fx, fz, yaw, 0, 0, 4.6, 3.1, 0.12, 0, 0x4a4f55);
    for (let k = 0; k < 7; k++) st.box(fx, fz, yaw, 0, 0.08, 4.5, 0.05, 0.06, 0.3 + k * 0.42, 0x2f3338);
    sg.sign(fx + Math.sin(yaw) * 0.12, 3.6, fz + Math.cos(yaw) * 0.12, yaw, 3.6, 0.9, atlas.uv(1));
    st.box(g.x, g.z, yaw, 0, 0, 0.12, 0.02, 3, 0.01, 0xf2c230);   // a yellow line on the ground where you stop
  }
  // Dizengoff Center: the bridge over the street and the big signs
  for (const br of map.bridges || []) {
    const len = Math.hypot(br.bx - br.ax, br.bz - br.az), yaw = Math.atan2(br.bx - br.ax, br.bz - br.az);
    const mx = (br.ax + br.bx) / 2, mz = (br.az + br.bz) / 2;
    st.box(mx, mz, yaw, 0, 0, br.w, 0.5, len + 1, br.y, 0xc9c2b8);
    st.box(mx, mz, yaw, 0, 0, br.w, 2.4, len + 1, br.y + 0.5, 0x8fb4c9);
    st.box(mx, mz, yaw, 0, 0, br.w + 0.2, 0.25, len + 1.2, br.y + 2.9, 0xd84a2a);
  }
  for (const b of map.buildings) {
    if (b.landmark !== 'dizcenter') continue;
    const f = b.face || 1, yaw = b.rot + (f > 0 ? Math.PI / 2 : -Math.PI / 2);
    const x = b.x + f * (b.w / 2 + 0.1) * b.c, z = b.z - f * (b.w / 2 + 0.1) * b.s;
    for (const along of [-b.d * 0.28, b.d * 0.28]) sg.sign(x + b.s * along, b.h - 3, z + b.c * along, yaw, 12, 3, atlas.uv(2));
  }
  // "to the beach" signs: a pole and a blue sign, the arrow towards the sea
  for (const s of map.beachSigns || []) {
    st.box(s.x, s.z, 0, 0, 0, 0.1, 3.4, 0.1, 0, 0x8a8f96);
    // the sign faces along the street; its arrow (drawn on the left) points west, to the sea
    sg.sign(s.x, 2.9, s.z, Math.PI, 2.2, 0.55, atlas.uv(5));   // seen from the north: the sea is to your right
    sg.sign(s.x, 2.9, s.z + 0.01, 0, 2.2, 0.55, atlas.uv(0));  // seen from the south: the sea is to your left
  }
  // volleyball courts: lines in the sand, two poles and a net
  for (const c of map.courts || []) {
    if (c.kind === 'circle') continue;
    for (const [lx, lz, w, d] of [[-4, 0, 0.08, 16], [4, 0, 0.08, 16], [0, -8, 8, 0.08], [0, 8, 8, 0.08]]) st.box(c.x, c.z, 0, lx, lz, w, 0.02, d, 0.01, 0x2a6fd6);
    for (const lx of [-4.6, 4.6]) st.box(c.x, c.z, 0, lx, 0, 0.12, 2.5, 0.12, 0, 0xdddddd);
    for (let k = 0; k < 4; k++) st.box(c.x, c.z, 0, 0, 0, 9.2, 0.05, 0.03, 1.6 + k * 0.27, 0x333333);   // the net, in strands
    for (let k = -4; k <= 4; k++) st.box(c.x, c.z, 0, k, 0, 0.04, 0.85, 0.03, 1.58, 0x333333);
    st.box(c.x, c.z, 0, 0, 0, 9.2, 0.08, 0.05, 2.43, 0xffffff);
  }
  // the outdoor gym: green bars on a rubber floor
  if (map.gymPark) {
    const g = map.gymPark;
    st.box(g.x, g.z, 0, 0, 0, g.w, 0.04, g.d, 0, 0x3f7f5a);
    sg.sign(g.x + g.w / 2 + 0.6, 2.6, g.z, Math.PI / 2, 3.2, 0.8, atlas.uv(3));
    sg.sign(g.x + g.w / 2 + 0.58, 2.6, g.z, -Math.PI / 2, 3.2, 0.8, atlas.uv(3));   // readable from both sides
    st.box(g.x + g.w / 2 + 0.6, g.z - 1.2, 0, 0, 0, 0.1, 3, 0.1, 0, 0x555555);
    for (const e of map.gym) {
      if (e.type === 'pullup') { for (const lz of [-0.8, 0.8]) st.box(e.x, e.z, 0, 0, lz, 0.1, 2.4, 0.1, 0, 0x2e8b57); st.box(e.x, e.z, 0, 0, 0, 0.07, 0.07, 1.7, 2.35, 0xc0c0c0); }
      else if (e.type === 'bars') { for (const lx of [-0.3, 0.3]) { for (const lz of [-0.9, 0.9]) st.box(e.x, e.z, 0, lx, lz, 0.08, 1.2, 0.08, 0, 0x2e8b57); st.box(e.x, e.z, 0, lx, 0, 0.07, 0.07, 1.9, 1.17, 0xc0c0c0); } }
      else { for (const lz of [-1, 1]) st.box(e.x, e.z, 0, 0, lz, 0.1, 2.8, 0.1, 0, 0x2e8b57); st.box(e.x, e.z, 0, 0, 0, 0.08, 0.08, 2.1, 2.75, 0x2e8b57); for (const lz of [-0.3, 0.3]) { st.box(e.x, e.z, 0, 0, lz, 0.02, 0.9, 0.02, 1.85, 0x222222); st.box(e.x, e.z, 0, 0, lz, 0.2, 0.2, 0.05, 1.7, 0x111111); } }
    }
  }
  // parks: gravel paths, playgrounds, fenced dog parks, drinking fountains (sim/plan.js placeParks)
  for (const pth of map.parkPaths || []) {
    const len = Math.hypot(pth.bx - pth.ax, pth.bz - pth.az), yaw = Math.atan2(pth.bx - pth.ax, pth.bz - pth.az);
    st.box((pth.ax + pth.bx) / 2, (pth.az + pth.bz) / 2, yaw, 0, 0, pth.w, 0.03, len, -0.08, 0xd8c8a0);
  }
  for (const t of map.parkThings || []) {
    const x = t.x, z = t.z;
    if (t.type === 'playground') {
      st.box(x, z, 0, 0, 0, 9, 0.03, 7, -0.07, 0xd9b56a);                                   // soft sand underneath
      for (const lx of [-3.6, -0.6]) for (const lz of [-0.8, 0.8]) st.box(x, z, 0, lx, lz - 2, 0.1, 2.4, 0.1, 0, 0xe53935);   // swing frame
      st.box(x, z, 0, -2.1, -2, 3.1, 0.12, 0.12, 2.35, 0xe53935);
      for (const lx of [-2.9, -1.3]) { for (const s2 of [-0.2, 0.2]) st.box(x, z, 0, lx + s2, -2, 0.03, 1.8, 0.03, 0.55, 0x777777); st.box(x, z, 0, lx, -2, 0.55, 0.06, 0.3, 0.52, 0x1e88e5); }
      st.box(x, z, 0, 2.6, 1.2, 1.2, 1.6, 1.2, 0, 0x43a047);                                 // slide tower and slide
      st.box(x, z, 0, 2.6, 1.2, 1.3, 0.1, 1.3, 1.6, 0xfdd835);
      st.box(x, z, 0, 2.6, -0.6, 0.6, 0.08, 2.6, 0.75, 0xfdd835);
      st.box(x, z, 0, 2.6, 2.1, 0.6, 1.6, 0.15, 0, 0x8a6a48);
      st.box(x, z, 0, 0, 2.4, 2.2, 0.25, 2.2, 0, 0x8a6a48);                                 // sandbox
      st.box(x, z, 0, 0, 2.4, 2, 0.05, 2, 0.2, 0xe8d29a);
    } else if (t.type === 'dogpark') {
      st.box(x, z, 0, 0, 0, t.w, 0.02, t.d, -0.06, 0x9a8a62);
      const fenceAt = (lx, lz, w, d) => { st.box(x, z, 0, lx, lz, w, 0.06, d, 1.15, 0x3a5a3a); st.box(x, z, 0, lx, lz, w, 0.04, d, 0.6, 0x3a5a3a); };
      fenceAt(0, -t.d / 2, t.w, 0.06); fenceAt(-t.w / 2, 0, 0.06, t.d); fenceAt(t.w / 2, 0, 0.06, t.d);
      fenceAt(-4.25, t.d / 2, 5.5, 0.06); fenceAt(4.25, t.d / 2, 5.5, 0.06);
      for (let i = -7; i <= 7; i += 1.75) { st.box(x, z, 0, i, -t.d / 2, 0.08, 1.2, 0.08, 0, 0x2f4f2f); if (Math.abs(i) > 1.4) st.box(x, z, 0, i, t.d / 2, 0.08, 1.2, 0.08, 0, 0x2f4f2f); }
      for (let i = -5; i <= 5; i += 1.67) for (const sx of [-1, 1]) st.box(x, z, 0, sx * t.w / 2, i, 0.08, 1.2, 0.08, 0, 0x2f4f2f);
      st.box(x, z, 0, 3, -2, 0.12, 0.5, 2.4, 0, 0xe0a030);                                 // a little jump for the dogs
      st.box(x, z, 0, -4.5, -3.5, 0.5, 0.25, 0.5, 0, 0x8a8f96);                            // water bowl stand
    } else if (t.type === 'water') {
      st.box(x, z, 0, 0, 0, 0.35, 0.9, 0.35, 0, 0x9aa3ad);
      st.box(x, z, 0, 0, 0, 0.55, 0.12, 0.55, 0.9, 0xb8c0c8);
      st.box(x, z, 0, 0.1, 0, 0.05, 0.12, 0.05, 1.0, 0x4fa3d9);
    }
  }
  // the kiosk room, high above the city (sim: map.room, ROOM): floor, walls with the door, ceiling, counter, fridges, shelves
  if (map.room) {
    const R = map.room, Y = ROOM.depth, hw = ROOM.w / 2, hd = ROOM.d / 2, H = 4.2, x0 = R.x, z0 = R.z;
    for (let i = -hw; i < hw; i += 1) for (let j = -hd; j < hd; j += 1) st.box(x0, z0, 0, i + 0.5, j + 0.5, 1, 0.05, 1, Y - 0.05, (Math.floor(i) + Math.floor(j)) % 2 ? 0xe9e4da : 0xbfb6a6);
    st.box(x0, z0, 0, 0, -hd - 0.1, ROOM.w, H, 0.2, Y, 0xf3e7c9);
    for (const sx of [-1, 1]) st.box(x0, z0, 0, sx * (hw + 0.1), 0, 0.2, H, ROOM.d, Y, 0xf3e7c9);
    const side = (ROOM.w - 2 * ROOM.door) / 2;
    for (const sx of [-1, 1]) st.box(x0, z0, 0, sx * (hw - side / 2), hd + 0.1, side, H, 0.2, Y, 0xf3e7c9);
    st.box(x0, z0, 0, 0, hd + 0.1, ROOM.door * 2, H - 2.6, 0.2, Y + 2.6, 0xf3e7c9);
    st.box(x0, z0, 0, 0, hd + 0.6, ROOM.door * 2 + 0.2, 2.6, 0.05, Y, 0xfff6d8);          // daylight through the door
    st.box(x0, z0, 0, 0, 0, ROOM.w + 0.4, 0.2, ROOM.d + 0.4, Y + H, 0xdedad2);             // ceiling
    for (const lz of [-1.5, 1.5]) st.box(x0, z0, 0, 0, lz, 3, 0.05, 0.4, Y + H - 0.06, 0xffffff);
    // the counter with the till, gum and the scratch-card stand
    st.box(x0, z0, 0, 0, -1.65, 4.4, 1.1, 0.7, Y, 0xb5463a);
    st.box(x0, z0, 0, 0, -1.65, 4.5, 0.06, 0.8, Y + 1.1, 0x3a3a3a);
    st.box(x0, z0, 0, 1.1, -1.7, 0.5, 0.35, 0.4, Y + 1.16, 0x2a2a2a);
    st.box(x0, z0, 0, -1.4, -1.75, 0.9, 0.9, 0.12, Y + 1.16, 0x1e88e5);
    for (let k = 0; k < 12; k++) st.box(x0, z0, 0, -1.75 + (k % 4) * 0.23, -1.68, 0.18, 0.22, 0.02, Y + 1.3 + Math.floor(k / 4) * 0.26, [0xffd23a, 0xff5a8a, 0x5ef2a0, 0xff9a3a][k % 4]);
    for (let k = 0; k < 6; k++) st.box(x0, z0, 0, 0.1 + k * 0.14, -1.45, 0.1, 0.12, 0.1, Y + 1.16, [0xff3d3d, 0x3dafff, 0xfff23d][k % 3]);
    // cigarettes-free back wall: a shelf of coffee and candy, and the big sign
    for (const y of [1.5, 2.1]) st.box(x0, z0, 0, 0, -hd + 0.2, 4, 0.05, 0.4, Y + y, 0x8a6a48);
    for (let k = 0; k < 16; k++) st.box(x0, z0, 0, -1.8 + (k % 8) * 0.5, -hd + 0.25, 0.3, 0.35, 0.25, Y + 1.55 + Math.floor(k / 8) * 0.6, [0x6a3a1a, 0xe8c050, 0xd94f4f, 0x4f86d9][k % 4]);
    sg.sign(x0, Y + 3.3, z0 - hd + 0.05, 0, 3.6, 0.9, atlas.uv(4));
    // the fridges (glass doors, a lit top) and the snack shelves
    st.box(x0, z0, 0, hw - 0.45, -0.5, 0.9, 2.3, 5, Y, 0xd0d6dc);
    st.box(x0, z0, 0, hw - 0.92, -0.5, 0.04, 2.1, 4.8, Y + 0.1, 0x9fd3ee);
    st.box(x0, z0, 0, hw - 0.45, -0.5, 0.92, 0.25, 5.02, Y + 2.3, 0x3a7fd0);
    for (let k = 1; k < 4; k++) st.box(x0, z0, 0, hw - 0.94, -3 + k * 1.25, 0.05, 2.1, 0.06, Y + 0.1, 0x8a8f96);
    for (let shelf = 0; shelf < 4; shelf++) st.box(x0, z0, 0, -hw + 0.35, -0.5, 0.7, 0.05, 5, Y + 0.3 + shelf * 0.45, 0x9a9a9a);
    st.box(x0, z0, 0, -hw + 0.1, -0.5, 0.15, 2.1, 5, Y, 0x7a7a7a);
    // the newspaper rack by the door
    st.box(x0, z0, 0, -3, 2.3, 0.8, 1.0, 0.5, Y, 0x555555);
    for (let k = 0; k < 4; k++) st.box(x0, z0, 0, -3.25 + k * 0.17, 2.3, 0.14, 0.45, 0.42, Y + 1.0, [0xf2f2f2, 0xffe0e0, 0xf2f2f2, 0xe0f0ff][k]);
  }
  const statics = [st.mesh(flatMat), sg.mesh(signMat)];
  for (const m of statics) { m.castShadow = sharp; m.receiveShadow = sharp; scene.add(m); }

  // ---- moving things ----
  const BOX = new THREE.BoxGeometry(1, 1, 1);
  const boxes = new THREE.InstancedMesh(BOX, new THREE.MeshLambertMaterial({ color: 0xffffff }), 400);
  boxes.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  boxes.setColorAt(0, new THREE.Color(1, 1, 1));
  boxes.frustumCulled = false; boxes.castShadow = sharp;
  scene.add(boxes);
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, 'YXZ'), S = new THREE.Vector3(), P = new THREE.Vector3(), C = new THREE.Color();
  let n = 0;
  const put = (x, y, z, yaw, w, h, d, hex, pitch = 0, roll = 0) => {
    if (n >= 400) return;
    E.set(pitch, yaw, roll); Q.setFromEuler(E); M.compose(P.set(x, y, z), Q, S.set(w, h, d));
    boxes.setMatrixAt(n, M); boxes.setColorAt(n, C.setHex(hex)); n++;
  };
  // a box in a thing's own directions
  const local = (x, z, yaw, lx, y, lz, w, h, d, hex, pitch = 0, roll = 0) => put(x + lx * Math.cos(yaw) + lz * Math.sin(yaw), y, z - lx * Math.sin(yaw) + lz * Math.cos(yaw), yaw, w, h, d, hex, pitch, roll);

  // job target: a green beam and ring (the race beam is yellow)
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 50, 10, 1, true), new THREE.MeshBasicMaterial({ color: 0x33e07a, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide, fog: false }));
  const ring = new THREE.Mesh(new THREE.TorusGeometry(3.2, 0.25, 6, 24), new THREE.MeshBasicMaterial({ color: 0x33e07a }));
  ring.geometry.rotateX(Math.PI / 2);
  scene.add(beam, ring);
  beam.visible = ring.visible = false;

  // speech bubbles with any text (made on demand, kept for reuse)
  const bubbleMats = new Map();
  function bubbleMat(text, mood = 0) {
    const key = mood + text;
    let m = bubbleMats.get(key);
    if (m) return m;
    if (bubbleMats.size > 80) { const k0 = bubbleMats.keys().next().value; bubbleMats.get(k0).map.dispose(); bubbleMats.get(k0).dispose(); bubbleMats.delete(k0); }
    const cv = document.createElement('canvas'); cv.width = 512; cv.height = 96;
    const x = cv.getContext('2d');
    x.font = 'bold 36px Arial, sans-serif';
    const tw = Math.min(496, x.measureText(text).width + 40);
    const [bg, fg] = MOODS[mood] || MOODS[0];
    x.fillStyle = bg; x.strokeStyle = 'rgba(0,0,0,.5)'; x.lineWidth = 3;
    x.beginPath(); x.roundRect ? x.roundRect(256 - tw / 2, 8, tw, 64, 20) : x.rect(256 - tw / 2, 8, tw, 64); x.fill(); x.stroke();
    x.beginPath(); x.moveTo(244, 70); x.lineTo(268, 70); x.lineTo(256, 90); x.fill();
    x.fillStyle = fg; x.textAlign = 'center'; x.textBaseline = 'middle'; x.direction = 'rtl';
    x.fillText(text, 256, 41, 480);
    const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace;
    m = new THREE.SpriteMaterial({ map: tx, depthTest: false, fog: false });
    bubbleMats.set(key, m);
    return m;
  }
  const bubbles = [];
  for (let i = 0; i < BUBBLES; i++) { const sp = new THREE.Sprite(); sp.visible = false; sp.renderOrder = 10; scene.add(sp); bubbles.push({ sp, t: 99, life: 2.6 }); }
  const queue = [];
  function bubble(ev, text, mood, life = 2.6) {
    let b = bubbles.find((q) => q.t >= q.life) || bubbles.reduce((a, q) => (q.t > a.t ? q : a));
    b.sp.material = bubbleMat(text, mood);
    b.sp.visible = true;
    const big = ev.big ? 1.6 : 1;
    b.sp.scale.set(6 * big, 1.12 * big, 1);
    Object.assign(b, { t: 0, life, x: ev.x, z: ev.z, y: ev.y || 2.6, id: ev.id, vid: ev.vid });
  }

  function update(world, now, dt, camYaw) {
    const p = world.player;
    n = 0;
    // ---- bubbles ----
    for (const ev of world.events) {
      const d = Math.hypot(ev.x - p.x, ev.z - p.z);
      if (ev.type === 'say' && d < (ev.big ? 140 : 90)) {
        if (ev.late) queue.push({ ev, at: now + 1.3 });   // a second line from the same person waits its turn
        else bubble(ev, ev.text, ev.mood || 0, ev.big ? 3.5 : 2.6);
      }
      // other drivers yell when they honk at you or you hit them
      if ((ev.type === 'honk' || ev.type === 'crash') && d < 40 && Math.random() < (ev.type === 'honk' ? 0.5 : 0.3)) {
        const car = ev.id != null ? world.vehicles.find((v) => v.id === ev.id) : world.vehicles.find((v) => v.driver === 'ai' && Math.hypot(v.x - ev.x, v.z - ev.z) < 5);
        if (car && car.driver === 'ai') bubble({ x: car.x, z: car.z, vid: car.id, y: 2.4 }, HONK[Math.floor(Math.random() * HONK.length)], 1);
      }
    }
    for (let i = queue.length - 1; i >= 0; i--) if (now >= queue[i].at || queue[i].at - now > 5) { const q = queue.splice(i, 1)[0]; bubble(q.ev, q.ev.text, q.ev.mood || 0); }
    for (const b of bubbles) {
      if (b.t >= b.life) { b.sp.visible = false; continue; }
      b.t += dt;
      if (b.id === 0) { b.x = p.x; b.z = p.z; }
      else if (b.id) { const q = world.peds.find((e) => e.id === b.id); if (q) { b.x = q.x; b.z = q.z; } }
      if (b.vid) { const v = world.vehicles.find((e) => e.id === b.vid); if (v) { b.x = v.x; b.z = v.z; } }
      b.sp.position.set(b.x, b.y + 0.6 + Math.min(b.t, 0.6) * 0.5, b.z);
      b.sp.material.opacity = b.t > b.life - 0.4 ? (b.life - b.t) / 0.4 : 1;
    }

    // ---- job marker ----
    const m = world.mission;
    beam.visible = !!(m && m.job);
    if (beam.visible) {
      const dx = m.x - p.x, dz = m.z - p.z, d = Math.hypot(dx, dz), k = d > 250 ? 250 / d : 1;
      beam.position.set(p.x + dx * k, 25, p.z + dz * k);
      beam.material.color.setHex(m.phase === 'pickup' ? 0x33e07a : 0xffa53a);
      ring.material.color.copy(beam.material.color);
      beam.material.opacity = 0.3 + Math.sin(now * 4) * 0.1;
      ring.position.set(m.x, 0.15, m.z); ring.rotation.y = now;
      // a bouncing arrow over whoever is waiting for you
      if (d < 120) for (let k2 = 0; k2 < 3; k2++) put(m.x, 3.1 + Math.sin(now * 5) * 0.25 - k2 * 0.22, m.z, now * 2, 0.7 - k2 * 0.22, 0.2, 0.7 - k2 * 0.22, m.phase === 'pickup' ? 0x33e07a : 0xffa53a);
    }
    ring.visible = beam.visible;

    // ---- delivery boxes on bikes and mopeds ----
    for (const v of world.vehicles) {
      if (!v.box || v.dead || Math.abs(v.x - p.x) > 120 || Math.abs(v.z - p.z) > 120) continue;
      const bike = v.type === 'bicycle';
      local(v.x, v.z, v.yaw, 0, (v.y || 0) + (bike ? 1.3 : 1.35), bike ? -0.5 : -0.68, 0.55, 0.52, 0.52, 0x5ec8f2, 0, v.roll || 0);
    }
    // the player's own bicycle: frame and wheels (other vehicles of this kind too)
    for (const v of world.vehicles) {
      if (v.type !== 'bicycle' || v.dead || Math.abs(v.x - p.x) > 120 || Math.abs(v.z - p.z) > 120) continue;
      const y = v.y || 0, yaw = v.yaw;
      for (const lz of [0.62, -0.62]) local(v.x, v.z, yaw, 0, y + 0.36, lz, 0.06, 0.72, 0.72, 0x222222);
      local(v.x, v.z, yaw, 0, y + 0.62, 0, 0.07, 0.07, 1.1, 0x4fa3d9);
      local(v.x, v.z, yaw, 0, y + 0.55, -0.25, 0.07, 0.5, 0.07, 0x4fa3d9);
      local(v.x, v.z, yaw, 0, y + 0.85, -0.3, 0.2, 0.06, 0.28, 0x222222);
      local(v.x, v.z, yaw, 0, y + 0.98, 0.5, 0.55, 0.05, 0.05, 0x333333);
    }

    // ---- volleyball balls ----
    if (world.isr) for (const c of world.isr.courts) {
      const B = c.ball;
      if (!B) continue;
      const a = world.peds.find((q) => q.id === B.from), b = world.peds.find((q) => q.id === B.to);
      if (!a || !b) continue;
      const f = Math.min(1, (world.t - B.t0) / B.period);
      // a volleyball comes off the hands high up; a football off the foot (or the head) lower down
      const y0 = B.foot ? (B.head ? 1.9 : 0.5) : 2.6, y1 = B.foot ? 0.6 : 2.6, h = B.h || 4.5;
      put(B.fx + (b.x - B.fx) * f, y0 + (y1 - y0) * f + Math.sin(Math.PI * f) * h, B.fz + (b.z - B.fz) * f, f * 9, 0.24, 0.24, 0.24, B.foot ? (f * 9 % 2 < 1 ? 0xffffff : 0x222222) : f * 7 % 2 < 1 ? 0xfff2a8 : 0x3a6fd8);
    }

    // ---- inside the kiosk: the things on the shelves (and on the floor), and the kiosk guy ----
    const K = world.isr && world.isr.inside;
    if (K && map.room) {
      const R = map.room, Y = ROOM.depth;
      const SNACK = [0xff3d3d, 0xffd23a, 0x3dafff, 0x5ef28a, 0xff8a3d, 0xc77dcf], BOTTLE = [0x2ecc71, 0xe74c3c, 0x3498db, 0xf39c12, 0x9b59b6];
      for (const it of K.items) {
        if (it.kind === 0) put(R.x + it.x, Y + it.y + 0.17, R.z + it.z, it.rot || 0, 0.28, 0.34, 0.4, SNACK[it.c], it.down ? (it.rot || 0) * 0.5 : 0);
        else put(R.x + it.x, Y + it.y + 0.15, R.z + it.z, 0, 0.12, 0.3, 0.12, BOTTLE[it.c], it.down && it.y < 0.1 ? Math.PI / 2 : (it.rot || 0));
      }
      const duck = K.duckT > 0 && !K.handsUp ? 0.85 : 0, gx = R.x + Math.sin(now * 0.6) * 0.4, gz = R.z - 2.65, gy = Y - duck;
      put(gx, gy + 0.45, gz, 0, 0.45, 0.9, 0.28, 0x2d3a55);                        // legs
      put(gx, gy + 1.25, gz, 0, 0.55, 0.7, 0.3, 0x58b368);                         // shirt
      put(gx, gy + 1.8, gz, 0, 0.36, 0.38, 0.36, 0xd9a577);                       // head
      put(gx, gy + 2.02, gz, 0, 0.38, 0.1, 0.38, 0x111111);                       // hair
      for (const sx of [-1, 1]) put(gx + sx * (K.handsUp ? 0.3 : 0.36), gy + (K.handsUp ? 2.05 : duck ? 1.75 : 1.2), gz + 0.05, 0, 0.14, 0.62, 0.16, duck || K.handsUp ? 0xd9a577 : 0x58b368);   // hands up in a hold-up (sim/heist.js)   // arms (over the head when he ducks)
    }

    // ---- surfers and kite-surfers off the beach ----
    const coast = coastAt(map, p.z);
    if (coast > 6 && p.x - coast < 400 && map.origin) {
      for (let i = 0; i < SURFERS + KITES; i++) {
        const kite = i >= SURFERS;
        const base = Math.floor(p.z / 60) * 60 + (i - (SURFERS + KITES) / 2) * 46;
        let z = base + Math.sin(now * (kite ? 0.08 : 0.03) + i * 1.7) * (kite ? 60 : 8);
        if (shoreAt(map, z) !== 'beach') continue;
        const cz = coastAt(map, z);
        const x = cz - (kite ? 70 + (i % 3) * 25 : 18 + (i * 13) % 40) + Math.sin(now * 0.2 + i) * 4;
        const yaw = kite ? (Math.cos(now * (0.08) + i * 1.7) > 0 ? 0 : Math.PI) : Math.PI / 2 + Math.sin(now * 0.5 + i) * 0.4;
        const bob = Math.sin(now * 1.6 + i) * 0.12;
        const lying = !kite && Math.sin(now * 0.15 + i * 2) > 0.2;   // paddling on the board, or standing on a wave
        put(x, -0.02 + bob, z, yaw, 0.55, 0.08, 2.2, [0xffffff, 0xff7043, 0x4fc3f7, 0xfdd835][i % 4]);
        const skin = [0xf1c9a5, 0xd9a577, 0xb07a4f][i % 3];
        if (lying) { local(x, z, yaw, 0, 0.18 + bob, -0.1, 0.4, 0.22, 1.5, 0x1a1a1a); local(x, z, yaw, 0, 0.22 + bob, 0.75, 0.24, 0.24, 0.24, skin); }
        else {
          const ly = 0.05 + bob;
          local(x, z, yaw, 0, ly + 0.45, 0, 0.3, 0.8, 0.3, 0x1a1a1a, 0, 0.15);
          local(x, z, yaw, 0, ly + 1.1, 0, 0.4, 0.6, 0.26, kite ? 0x1a1a1a : skin, 0, 0.15);
          local(x, z, yaw, 0, ly + 1.55, 0, 0.26, 0.26, 0.26, skin);
          local(x, z, yaw, 0, ly + 1.2, 0, 1.3, 0.1, 0.1, skin, 0, 0.2);
        }
        if (kite) {
          // the kite high up on the wind, and its lines
          const kx = x - 22, ky = 16 + Math.sin(now * 0.7 + i) * 2;
          for (let s = -2; s <= 2; s++) put(kx, ky - Math.abs(s) * 0.6, z + s * 1.7, 0, 0.3, 0.25, 1.8, s % 2 ? 0xff3d7f : 0xffd23a, 0, s * 0.3);
          const dx = kx - x, dy = ky - 1.3, len = Math.hypot(dx, dy);
          put((x + kx) / 2, (1.3 + ky) / 2, z, -Math.PI / 2, 0.03, 0.03, len, 0x333333, -Math.atan2(dy, Math.abs(dx)));
        }
      }
    }
    boxes.count = n;
    boxes.instanceMatrix.needsUpdate = true;
    if (boxes.instanceColor) boxes.instanceColor.needsUpdate = true;
  }

  return { update };
}
