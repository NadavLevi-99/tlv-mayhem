// Real low-poly car bodies, built in code: each body is lofted from cross-sections along its length, so bonnets,
// windscreens, roofs and boots slope and the wheel arches are cut round the tyres. Flat-shaded faces with vertex
// colours, one shared paint material (so the paint shine from render/citylook.js still works). The glass is a
// second, tinted see-through mesh with a hint of the inside (seats, steering wheel, the driver's head).
// Proportions of the everyday Israeli fleet; no badges or brand shapes anywhere.
import * as THREE from 'three';

export const GLASS_TINT = 0x1d2a36, SILL = 0x232426, DARK = 0x141517, CHROME = 0xb9bdc2, LAMP = 0xfff4c2, TAIL = 0xc81e1e;
const SEAT = 0x2b2c30, SKIN = [0xf1c9a5, 0xd9a577, 0xb07a4f, 0x7a4f30], HAIR = 0x1f1a16;

// Side silhouettes. z: share of the drawn length (+0.5 = front), y: metres. belt: bottom of the side windows,
// rw: roof width (share), pillars: B-pillars (z share), glassZ: where the side windows are, floor: sill height,
// k: drawn length / physics length, r: wheel radius, axle: axle set-back from the ends, roof: roof top (for signs)
export const BODIES = {
  city: { k: 0.86, r: 0.3, axle: 0.62, floor: 0.3, belt: 0.95, rw: 0.84, roof: 1.52, pillars: [0.0], glassZ: [-0.44, 0.2],
    top: [[0.5, 0.55], [0.47, 0.78], [0.38, 0.86], [0.24, 0.96], [0.1, 1.48], [-0.36, 1.52], [-0.47, 1.36], [-0.5, 0.95]] },
  hatch: { k: 0.94, r: 0.31, axle: 0.7, floor: 0.3, belt: 0.93, rw: 0.82, roof: 1.46, pillars: [-0.04], glassZ: [-0.4, 0.14],
    top: [[0.5, 0.55], [0.47, 0.76], [0.3, 0.88], [0.17, 0.94], [0.01, 1.43], [-0.3, 1.44], [-0.46, 1.22], [-0.5, 0.86]] },
  sedan: { k: 1.05, r: 0.32, axle: 0.82, floor: 0.3, belt: 0.92, rw: 0.8, roof: 1.44, pillars: [-0.06], glassZ: [-0.3, 0.14],
    top: [[0.5, 0.55], [0.47, 0.76], [0.36, 0.84], [0.19, 0.92], [0.03, 1.42], [-0.21, 1.43], [-0.34, 1.0], [-0.47, 0.96], [-0.5, 0.74]] },
  suv: { k: 1.03, r: 0.37, axle: 0.8, floor: 0.4, belt: 1.13, rw: 0.84, roof: 1.73, pillars: [-0.06], glassZ: [-0.42, 0.18], clad: true,
    top: [[0.5, 0.68], [0.47, 0.98], [0.32, 1.08], [0.21, 1.14], [0.06, 1.69], [-0.42, 1.72], [-0.5, 1.5], [-0.5, 0.95]] },
  van: { k: 1.08, r: 0.35, axle: 0.78, floor: 0.34, belt: 1.18, rw: 0.95, roof: 1.98, pillars: [], glassZ: [0.17, 0.31],
    top: [[0.5, 0.62], [0.47, 0.98], [0.4, 1.12], [0.31, 1.45], [0.22, 1.94], [-0.48, 1.98], [-0.5, 1.9], [-0.5, 0.75]] },
  pickup: { k: 1.15, r: 0.38, axle: 0.9, floor: 0.44, belt: 1.18, rw: 0.88, roof: 1.76, pillars: [0.08], glassZ: [-0.07, 0.24], clad: true, bed: -0.1,
    top: [[0.5, 0.82], [0.47, 1.08], [0.32, 1.16], [0.23, 1.2], [0.1, 1.72], [-0.07, 1.74], [-0.09, 1.24], [-0.5, 1.24]] },
  sherut: { k: 1.0, r: 0.36, axle: 0.9, floor: 0.36, belt: 1.22, rw: 0.95, winTop: 1.9, roofIn: 0.92, roof: 2.22, pillars: [0.18, -0.1], glassZ: [-0.46, 0.3],
    top: [[0.5, 0.66], [0.47, 1.02], [0.4, 1.16], [0.31, 1.55], [0.22, 2.18], [-0.48, 2.22], [-0.5, 2.1], [-0.5, 0.8]] },
  bus: { k: 1.0, r: 0.48, axle: 1.6, floor: 0.4, belt: 1.32, rw: 0.99, winTop: 2.5, roofIn: 0.96, roof: 3.0, pillars: [0.3, 0.1, -0.1, -0.3], glassZ: [-0.47, 0.5],
    top: [[0.5, 0.62], [0.495, 2.94], [0.48, 3.0], [-0.48, 3.0], [-0.5, 2.9], [-0.5, 0.62]] },
};
// the fancy ones (sim/vehicle.js FANCY): a low two-door sports coupe, an open convertible (deck behind the screen, the
// people show), a tall long luxury SUV and a long big saloon
Object.assign(BODIES, {
  coupe: { k: 1.02, r: 0.33, axle: 0.78, floor: 0.26, belt: 0.8, rw: 0.78, roof: 1.26, pillars: [], glassZ: [-0.24, 0.1],
    top: [[0.5, 0.47], [0.47, 0.64], [0.3, 0.74], [0.14, 0.8], [-0.03, 1.24], [-0.15, 1.26], [-0.37, 0.9], [-0.47, 0.84], [-0.5, 0.64]] },
  cabrio: { k: 0.98, r: 0.32, axle: 0.74, floor: 0.27, belt: 0.84, rw: 0.8, roof: 1.2, pillars: [], glassZ: [0.02, 0.04],
    top: [[0.5, 0.5], [0.47, 0.67], [0.3, 0.77], [0.15, 0.84], [0.05, 1.2], [0.03, 0.9], [-0.38, 0.9], [-0.47, 0.86], [-0.5, 0.66]] },
  luxsuv: { k: 1.1, r: 0.4, axle: 0.86, floor: 0.42, belt: 1.16, rw: 0.86, roof: 1.8, pillars: [-0.08], glassZ: [-0.44, 0.16],
    top: [[0.5, 0.72], [0.47, 1.02], [0.32, 1.12], [0.2, 1.18], [0.04, 1.76], [-0.42, 1.8], [-0.5, 1.6], [-0.5, 0.98]] },
  saloon: { k: 1.14, r: 0.34, axle: 0.86, floor: 0.3, belt: 0.95, rw: 0.8, roof: 1.46, pillars: [-0.08], glassZ: [-0.32, 0.12],
    top: [[0.5, 0.56], [0.47, 0.78], [0.36, 0.86], [0.2, 0.94], [0.02, 1.44], [-0.24, 1.46], [-0.36, 1.02], [-0.47, 0.98], [-0.5, 0.76]] },
});
const lerpTop = (pts, zf) => {
  if (zf >= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    const [z0, y0] = pts[i - 1], [z1, y1] = pts[i];
    if (zf >= z1) return z1 === z0 ? Math.max(y0, y1) : y0 + ((y1 - y0) * (zf - z0)) / (z1 - z0);
  }
  return pts[pts.length - 1][1];
};

// one body: { body: BufferGeometry (paint, trim), glass: BufferGeometry (tinted, see-through) }
// paint: body colour; two: second colour below the belt (bus, police band handled with boxes); cracked: glass gone milky
export function loftBody(shape, paint, W, L, opt = {}) {
  const B = BODIES[shape];
  const out = { pos: [], col: [], gpos: [] };
  const c = new THREE.Color();
  const N = Math.max(18, Math.round(L / 0.15));
  const wheels = [L / 2 - B.axle, -L / 2 + B.axle], ar = B.r * 1.12;
  const lower = opt.lower ?? paint;
  // the cross-section at one station: 7 points up the right side (x >= 0)
  const section = (z) => {
    const zf = z / L, top = lerpTop(B.top, zf), half = (W / 2) * (1 - 0.1 * Math.max(0, (Math.abs(zf) - 0.4) / 0.1) ** 2);
    let bottom = B.floor;
    for (const wz of wheels) { const d = Math.abs(z - wz); if (d < ar) bottom = Math.max(bottom, B.r + Math.sqrt(ar * ar - d * d) * 0.98); }
    const cabin = top > B.belt + 0.1;
    const belt = Math.min(B.belt, top - 0.05), rw = cabin ? B.rw : 0.9;
    bottom = Math.min(bottom, belt - 0.12);
    return { z, top, cabin, pts: [
      [half * 0.93, bottom], [half, Math.min(bottom + 0.08, belt - 0.1)], [half, belt - 0.06], [half * 0.985, belt],
      [half * (cabin ? 0.95 : 0.94), Math.min(belt + 0.05, top - 0.02)], [half * rw, Math.min(top - (cabin ? 0.07 : 0.01), B.winTop ?? 99)], [half * rw * (B.roofIn ?? 0.82), top]] };
  };
  const S = [];
  for (let i = 0; i <= N; i++) S.push(section(-L / 2 + (L * i) / N));
  const tri = (list, a, b, d, color) => {
    if (color === null) { list.push(...a, ...b, ...d); return; }
    list.push(...a, ...b, ...d);
    c.setHex(color);
    for (let k = 0; k < 3; k++) out.col.push(c.r, c.g, c.b);
  };
  // a quad a-b-d-e; turned so its face points away from the car's middle line
  const quad = (a, b, d, e, color, glass = false) => {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const mx = (a[0] + d[0]) / 2, my = (a[1] + d[1]) / 2 - 0.9;
    const flip = nx * mx + ny * my + nz * 0 < 0;
    const list = glass ? out.gpos : out.pos, col = glass ? null : color;
    if (flip) { tri(list, a, d, b, col); tri(list, a, e, d, col); } else { tri(list, a, b, d, col); tri(list, a, d, e, col); }
  };
  const P = (s, k, side) => [s.pts[k][0] * side, s.pts[k][1], s.z];
  for (let i = 0; i < N; i++) {
    const s0 = S[i], s1 = S[i + 1], zm = (s0.z + s1.z) / 2 / L;
    const slope = Math.abs(s1.top - s0.top) / (s1.z - s0.z);
    const cab = s0.cabin && s1.cabin;
    const screen = (s0.cabin || s1.cabin) && slope > 0.45;   // windscreen or back window
    const sideGlass = cab && zm > B.glassZ[0] && zm < B.glassZ[1] && !screen;
    const pillar = B.pillars.some((p) => Math.abs(zm - p) < 0.022);
    const bed = B.bed !== undefined && zm < B.bed;
    for (const side of [1, -1]) {
      for (let k = 0; k < 6; k++) {
        let col = k === 0 ? SILL : k < 3 ? lower : paint;
        if (k <= 1 && B.clad) col = DARK;
        if (k === 4) {
          if (sideGlass && !pillar) { quad(P(s0, 4, side), P(s1, 4, side), P(s1, 5, side), P(s0, 5, side), 0, true); continue; }
          if (cab && pillar) col = DARK;
          if (screen) { quad(P(s0, 4, side), P(s1, 4, side), P(s1, 5, side), P(s0, 5, side), 0, true); continue; }
        }
        if (k === 5 && screen) { quad(P(s0, 5, side), P(s1, 5, side), P(s1, 6, side), P(s0, 6, side), 0, true); continue; }
        quad(P(s0, k, side), P(s1, k, side), P(s1, k + 1, side), P(s0, k + 1, side), col);
      }
    }
    // roof / bonnet / boot: across the top
    const topCol = bed ? 0x2a2b2e : paint;
    if (screen) quad(P(s0, 6, 1), P(s1, 6, 1), P(s1, 6, -1), P(s0, 6, -1), 0, true);
    else quad(P(s0, 6, 1), P(s1, 6, 1), P(s1, 6, -1), P(s0, 6, -1), topCol);
    // underneath (dark), so a low camera never sees through
    quad(P(s0, 0, 1), P(s1, 0, 1), P(s1, 0, -1), P(s0, 0, -1), DARK);
  }
  // the two ends: a fan round each end section
  for (const s of [S[0], S[N]]) {
    const ring = [];
    for (let k = 0; k <= 6; k++) ring.push(P(s, k, 1));
    for (let k = 6; k >= 0; k--) ring.push(P(s, k, -1));
    const my = (s.pts[0][1] + s.top) / 2, mid = [0, my, s.z];
    for (let k = 0; k < ring.length - 1; k++) {
      const a = ring[k], b = ring[k + 1];
      const lst = out.pos;
      lst.push(...mid, ...(s.z > 0 ? [...b, ...a] : [...a, ...b]));
      c.setHex(a[1] < s.pts[1][1] + 0.01 && b[1] < s.pts[1][1] + 0.01 ? SILL : paint);
      for (let q = 0; q < 3; q++) out.col.push(c.r, c.g, c.b);
    }
  }
  return out;
}

function toGeo(pos, col) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  if (col) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();   // (non-indexed: every face keeps its own, flat-shaded low-poly look)
  g.computeBoundingSphere();
  return g;
}

// add plain boxes [color, w, h, d, x, y, z] to a lofted body's arrays
const BOXG = new THREE.BoxGeometry(1, 1, 1).toNonIndexed();
const _m = new THREE.Matrix4(), _v = new THREE.Vector3(), _c = new THREE.Color();
function addBoxes(out, parts, toGlass = false) {
  const p = BOXG.attributes.position;
  for (const [color, w, h, d, x, y, z, , ry] of parts) {
    _m.makeRotationY(ry || 0).scale(_v.set(w, h, d)).setPosition(x, y, z);
    _c.setHex(color);
    for (let i = 0; i < p.count; i++) {
      _v.fromBufferAttribute(p, i).applyMatrix4(_m);
      (toGlass ? out.gpos : out.pos).push(_v.x, _v.y, _v.z);
      if (!toGlass) out.col.push(_c.r, _c.g, _c.b);
    }
  }
}

// Everything on a body besides the shell: lamps, grille, bumpers, mirrors, handles, the inside.
// parts carry damage tags like models.js: lf/lr lamps, bf/br bumpers.
export function trimParts(shape, paint, W, L, extra) {
  const B = BODIES[shape], p = [];
  const fy = lerpTop(B.top, 0.49) - 0.12, ry = lerpTop(B.top, -0.49) - 0.14;
  const big = shape === 'bus' || shape === 'van' || shape === 'sherut';
  for (const sx of [-1, 1]) {
    // headlamps and tail lamps, sitting into the rounded corners
    p.push([LAMP, big ? 0.36 : 0.42, big ? 0.2 : 0.13, 0.1, sx * (W / 2 - (big ? 0.3 : 0.36)), fy, L / 2 - 0.03, 'lf']);
    p.push([TAIL, big ? 0.2 : 0.36, big ? 0.38 : 0.14, 0.1, sx * (W / 2 - (big ? 0.18 : 0.3)), ry, -L / 2 + 0.03, 'lr']);
    // door mirrors on little arms
    const mz = L * (B.glassZ[1] - 0.02);
    if (shape !== 'bus') p.push([DARK, 0.16, 0.12, 0.1, sx * (W / 2 + 0.08), B.belt + 0.1, mz], [paint, 0.1, 0.03, 0.05, sx * (W / 2 + 0.02), B.belt + 0.06, mz]);
    // door handles
    if (shape !== 'bus') for (const hz of [0.06, -0.16]) if (hz > B.glassZ[0] && hz < B.glassZ[1]) p.push([CHROME, 0.02, 0.03, 0.14, sx * (W / 2 + 0.005), B.belt - 0.12, L * hz]);
  }
  // grille and bumpers (the bumper is trim-coloured on the bigger ones)
  const bc = B.clad || big ? DARK : paint, by = B.floor + 0.12;
  p.push([DARK, W * 0.5, big ? 0.22 : 0.12, 0.06, 0, fy - (big ? 0.05 : 0.1), L / 2 - 0.01]);
  p.push([bc, W * 0.98, 0.22, 0.14, 0, by, L / 2 - 0.05, 'bf'], [DARK, W * 0.55, 0.06, 0.05, 0, by - 0.05, L / 2 + 0.02, 'bf']);
  p.push([bc, W * 0.98, 0.22, 0.14, 0, by, -L / 2 + 0.05, 'br'], [SILL, W * 0.6, 0.05, 0.05, 0, by - 0.06, -L / 2 - 0.02, 'br']);
  p.push([0x3a3a3a, W * 0.86, 0.14, 0.08, 0, by, L / 2 - 0.16], [0x3a3a3a, W * 0.86, 0.14, 0.08, 0, by, -L / 2 + 0.16]);   // left when a bumper falls off
  if (shape === 'pickup') {   // the open bed: walls round the dark floor, a tailgate
    const bz0 = -L / 2 + 0.05, bz1 = L * B.bed, bl = bz1 - bz0, top = lerpTop(B.top, -0.3);
    for (const sx of [-1, 1]) p.push([paint, 0.08, 0.3, bl, sx * (W / 2 - 0.04), top + 0.14, (bz0 + bz1) / 2]);
    p.push([paint, W, 0.3, 0.08, 0, top + 0.14, bz0 + 0.04], [paint, W, 0.34, 0.08, 0, top + 0.16, bz1]);
    p.push([DARK, 0.06, 0.06, 0.9, 0.6, top + 0.33, bz1 + 0.4], [DARK, 0.06, 0.06, 0.9, -0.6, top + 0.33, bz1 + 0.4]);   // a roll bar
  }
  if (shape === 'coupe') {   // a low wing on the boot lid, two fat exhausts
    const by2 = lerpTop(B.top, -0.44);
    p.push([DARK, W * 0.86, 0.04, 0.22, 0, by2 + 0.14, -L * 0.45], [DARK, 0.05, 0.12, 0.08, W * 0.3, by2 + 0.07, -L * 0.45], [DARK, 0.05, 0.12, 0.08, -W * 0.3, by2 + 0.07, -L * 0.45]);
  }
  if (shape === 'coupe' || shape === 'saloon' || shape === 'luxsuv') for (const sx of [-1, 1]) p.push([CHROME, 0.09, 0.07, 0.12, sx * W * 0.3, B.floor + 0.04, -L / 2 - 0.04]);
  if (shape === 'cabrio') p.push([DARK, W * 0.8, 0.12, 0.08, 0, 1.0, -L * 0.12]);   // roll hoops behind the seats
  if (shape === 'saloon' || shape === 'luxsuv') p.push([CHROME, W * 0.52, 0.03, 0.04, 0, B.belt - 0.03, L / 2 - 0.02]);   // a chrome line over the grille
  if (shape === 'suv' || shape === 'pickup' || shape === 'luxsuv') for (const sx of [-1, 1]) p.push([DARK, 0.05, 0.05, L * 0.5, sx * W * 0.36, B.roof + 0.04, -L * 0.12]);   // roof rails
  if (shape === 'van') p.push([DARK, 0.03, 0.8, 0.02, W / 2 + 0.005, 1.25, -L * 0.04], [DARK, 0.02, 1.3, 0.02, 0, 1.2, -L / 2 - 0.005]);   // sliding-door line, back doors
  if (shape === 'bus') {
    p.push([DARK, W * 0.9, 0.3, 0.05, 0, 2.75, L / 2 + 0.005]);   // the route sign over the windscreen
    for (const dz of [0.36, -0.04]) p.push([0x33404a, 0.03, 2.0, 1.1, W / 2 + 0.005, 1.4, L * dz], [0x9aa0a6, 0.035, 2.0, 0.04, W / 2 + 0.01, 1.4, L * dz]);   // glass doors
  }
  return p;
}
// the inside, seen through the glass: seats, a steering wheel on the left, the driver's head
export function interiorParts(shape, W, L, seed = 0) {
  const B = BODIES[shape], p = [];
  if (shape === 'bus') return p;
  const fz = L * (B.glassZ[1] - 0.12), seatY = B.belt - 0.28, dx = W * 0.22;
  for (const sx of [-1, 1]) {
    p.push([SEAT, 0.46, 0.5, 0.12, sx * dx, seatY + 0.25, fz - 0.42], [SEAT, 0.46, 0.14, 0.5, sx * dx, seatY - 0.05, fz - 0.2]);
    if (shape !== 'van' && shape !== 'pickup' && B.glassZ[0] < -0.2) p.push([SEAT, 0.46, 0.45, 0.12, sx * dx, seatY + 0.22, fz - 1.25]);
  }
  p.push([DARK, 0.34, 0.34, 0.05, dx, B.belt + 0.02, fz + 0.18], [DARK, W * 0.86, 0.16, 0.3, 0, B.belt - 0.06, fz + 0.36]);   // wheel, dashboard
  p.push([SKIN[seed % 4], 0.2, 0.24, 0.22, dx, B.belt + 0.3, fz - 0.28], [HAIR, 0.21, 0.07, 0.22, dx, B.belt + 0.44, fz - 0.3]);   // the driver
  return p;
}

const cache = new Map();
// cached per look: { body, glass } geometries
export function carGeometry(shape, paint, W, L, extra = '', dmg = '', seed = 0) {
  const key = [shape, paint, W, L.toFixed(2), extra, dmg, seed % 4].join('|');
  let g = cache.get(key);
  if (g) return g;
  const lower = extra === 'bus' ? 0xf2f2f0 : paint;
  const out = loftBody(shape, paint, W, L, { lower });
  let parts = trimParts(shape, paint, W, L, extra);
  if (extra === 'police') {
    // white with the blue band and a thin yellow line along the sides, light bar on the roof (lamps are separate meshes)
    const B = BODIES[shape], y = B.belt - 0.26;
    parts.push([0x1d4fb0, W + 0.03, 0.22, L * 0.86, 0, y, -0.05], [0xf2c417, W + 0.035, 0.04, L * 0.86, 0, y - 0.15, -0.05]);
    parts.push([0x2b2b2b, W * 0.72, 0.06, 0.34, 0, B.roof + 0.02, -L * 0.04]);
  }
  if (dmg) {
    const f = +dmg[0], r = +dmg[1];
    parts = parts.filter((q) => !((q[7] === 'bf' && f >= 2) || (q[7] === 'br' && r >= 2)))
      .map((q) => ((q[7] === 'lf' && f >= 1) || (q[7] === 'lr' && r >= 1) ? [q[7] === 'lf' ? 0x3c3b36 : 0x3a1414, ...q.slice(1)] : q));
  }
  addBoxes(out, parts);
  addBoxes(out, interiorParts(shape, W, L, seed));
  g = { body: toGeo(out.pos, out.col), glass: toGeo(out.gpos, null), cracked: dmg.includes('g') };
  if (cache.size > 300) cache.clear();
  cache.set(key, g);
  return g;
}

export const GLASS_MAT = new THREE.MeshLambertMaterial({ color: GLASS_TINT, transparent: true, opacity: 0.74, depthWrite: false });
export const GLASS_FAR = new THREE.MeshLambertMaterial({ color: GLASS_TINT });
export const GLASS_CRACKED = new THREE.MeshLambertMaterial({ color: 0xa7b2ba, transparent: true, opacity: 0.85 });

// a wheel: tyre with a tread ring, a silver rim with spokes (so the turning shows), a dark hub
const wheelCache = new Map();
export function wheelGeometry(r, w, rim = CHROME) {
  const k = r + ',' + w + ',' + rim;
  if (wheelCache.has(k)) return wheelCache.get(k);
  const pos = [], col = [];
  const put = (geo, color, m) => {
    const g = geo.index ? geo.toNonIndexed() : geo, p = g.attributes.position;
    _c.setHex(color);
    for (let i = 0; i < p.count; i++) { _v.fromBufferAttribute(p, i).applyMatrix4(m); pos.push(_v.x, _v.y, _v.z); col.push(_c.r, _c.g, _c.b); }
  };
  const side = new THREE.Matrix4().makeRotationZ(Math.PI / 2);
  put(new THREE.CylinderGeometry(r, r, w, 14, 1), 0x161616, side);
  put(new THREE.CylinderGeometry(r * 0.64, r * 0.64, w + 0.02, 12, 1), rim, side);
  put(new THREE.CylinderGeometry(r * 0.2, r * 0.2, w + 0.05, 8, 1), 0x2a2a2a, side);
  for (let i = 0; i < 5; i++) {
    const m = new THREE.Matrix4().makeRotationX((i / 5) * Math.PI * 2).multiply(new THREE.Matrix4().makeScale(w + 0.04, r * 1.1, r * 0.12));
    put(BOXG, 0x55585c, m);
  }
  const g = toGeo(pos, col);
  wheelCache.set(k, g);
  return g;
}

// Israeli yellow number plates, a few different numbers drawn once and shared
const plates = [];
export function plateMaterial(n) {
  const i = Math.abs(n | 0) % 16;
  if (plates[i]) return plates[i];
  const cv = document.createElement('canvas');
  cv.width = 128; cv.height = 32;
  const x = cv.getContext('2d');
  x.fillStyle = '#f5c400'; x.fillRect(0, 0, 128, 32);
  x.fillStyle = '#1d4fb0'; x.fillRect(0, 0, 17, 32);
  x.fillStyle = '#fff'; x.font = 'bold 9px Arial'; x.textAlign = 'center'; x.fillText('IL', 8.5, 27);
  x.strokeStyle = '#111'; x.lineWidth = 2; x.strokeRect(1, 1, 126, 30);
  const d = String(10000000 + ((i * 7919 + 1234567) * 2654435761 >>> 0) % 89999999);
  x.fillStyle = '#111'; x.font = 'bold 21px Arial'; x.textBaseline = 'middle';
  x.fillText(`${d.slice(0, 3)}-${d.slice(3, 5)}-${d.slice(5, 8)}`, 72, 17);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 2;
  plates[i] = new THREE.MeshBasicMaterial({ map: t });
  return plates[i];
}
