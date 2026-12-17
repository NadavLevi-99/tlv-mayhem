// Street furniture that is really there: lamps, traffic lights, bus shelters, benches, bins, dumpsters, café chairs,
// tables and umbrellas, fire hydrants and the Carmel market stalls. Standing, they are just a list (map.street etc.);
// hit one with a car, a blast, bullets or the bat and it turns into simple rigid bodies (boxes and balls with spin)
// that tumble, bounce off the ground and walls, roll, and go to sleep when still. Pooled and capped.
//
// API for other modules (keep stable):
//   hitProps(world, x, z, radius, vx, vz, mass) -> { hits, mass, solid, nx, nz }   a moving thing (a car) at x,z
//   blast(world, x, z, radius, byPlayer)        an explosion throws everything near
//   rayFurniture(world, o, d, maxT)             bullets (sim/shoot.js)
//   shootFurniture(world, hit, d, dmg, byPlayer), meleeFurniture(world, x, z, yaw, range, power, byPlayer)
//   stepDebris(world, dt)                        once per step (world.js)
// Fields the renderer reads: world.debris (bodies), world.geysers, item.broken / item.glassBroken on map items.
import { resolveCircle, coastAt, onRoad, buildingAt } from './map.js';
import { crime, emit } from './score.js';
import { knockPed } from './ped.js';

export const DEBRIS = { maxBodies: 260, maxAwake: 150, far: 220, life: 90, restoreAfter: 60, restoreFar: 160, cell: 8 };
export const GRAV = 20;
const SLEEP_V = 0.5, SLEEP_W = 1.0, SLEEP_T = 0.4;

// collision sizes of each loose piece (half sizes), mass (kg), material; r = a ball
export const MODELS = {
  lamp: { h: [0.09, 3.6, 0.09], m: 120, mat: 'metal' },
  tlight: { h: [0.1, 2.8, 0.1], m: 150, mat: 'metal' },
  bin: { h: [0.28, 0.48, 0.28], m: 12, mat: 'plastic' },
  litter: { h: [0.09, 0.02, 0.11], m: 0.3, mat: 'paper' },
  can: { h: [0.04, 0.06, 0.04], m: 0.3, mat: 'metal' },
  bag: { h: [0.24, 0.24, 0.24], m: 4, mat: 'plastic' },
  dumpster: { h: [0.6, 0.66, 0.75], m: 250, mat: 'metal' },
  bench: { h: [0.9, 0.45, 0.27], m: 40, mat: 'wood' },
  plank: { h: [0.9, 0.04, 0.12], m: 7, mat: 'wood' },
  post: { h: [0.05, 1.25, 0.05], m: 10, mat: 'metal' },
  roof: { h: [2.2, 0.08, 0.8], m: 60, mat: 'metal' },
  glass: { h: [0.22, 0.012, 0.18], m: 1, mat: 'glass' },
  pole: { h: [0.04, 1.45, 0.04], m: 6, mat: 'metal' },
  chair: { h: [0.2, 0.47, 0.2], m: 4, mat: 'metal' },
  table: { h: [0.4, 0.37, 0.4], m: 9, mat: 'metal' },
  umbrella: { h: [0.6, 1.25, 0.6], m: 6, mat: 'cloth' },
  hydrant: { h: [0.17, 0.4, 0.17], m: 50, mat: 'metal' },
  cap: { h: [0.15, 0.15, 0.15], m: 10, mat: 'metal' },
  crate: { h: [0.3, 0.2, 0.22], m: 6, mat: 'wood' },
  canopy: { h: [1.5, 0.03, 1.6], m: 8, mat: 'cloth' },
  stallpost: { h: [0.05, 1.3, 0.05], m: 5, mat: 'wood' },
  counter: { h: [0.8, 0.45, 1.4], m: 40, mat: 'wood' },
  box: { h: [0.25, 0.2, 0.25], m: 2, mat: 'cardboard' },
  rack: { h: [0.35, 0.6, 0.2], m: 15, mat: 'metal' },
  paper: { h: [0.2, 0.01, 0.15], m: 0.2, mat: 'paper' },
  melon: { r: 0.17, m: 4, mat: 'fruit' }, orange: { r: 0.06, m: 0.25, mat: 'fruit' }, tomato: { r: 0.05, m: 0.15, mat: 'fruit' },
  apple: { r: 0.05, m: 0.2, mat: 'fruit' }, pepper: { r: 0.05, m: 0.15, mat: 'fruit' },
};
const FRUIT = ['melon', 'orange', 'tomato', 'apple', 'pepper', 'orange', 'melon'];

// standing things: footprint for cars and bullets (cylinder r/h, or a box), how much shove breaks them
// (kg*m/s), bullet hp, chaos for wrecking one, the sound
export const FURN = {
  lamp: { r: 0.18, h: 7.2, mass: 120, brk: 6000, hp: Infinity, chaos: 8, mat: 'metal', snd: 'clang' },
  light: { r: 0.2, h: 5.6, mass: 150, brk: 6500, hp: Infinity, chaos: 10, mat: 'metal', snd: 'clang' },
  bus: { box: [2.2, 0.8], h: 2.65, mass: 250, brk: 5000, hp: Infinity, chaos: 15, mat: 'glass', snd: 'shatter' },
  bench: { box: [0.9, 0.3], h: 0.9, mass: 40, brk: 600, hp: 120, chaos: 5, mat: 'wood', snd: 'wood' },
  dumpster: { box: [0.6, 0.75], h: 1.33, mass: 250, brk: 3500, hp: Infinity, chaos: 6, mat: 'metal', snd: 'clang' },
  bin: { r: 0.3, h: 0.95, mass: 12, brk: 60, hp: 30, chaos: 3, mat: 'plastic', snd: 'clatter' },
  chair: { r: 0.25, h: 0.95, mass: 4, brk: 20, hp: 15, chaos: 2, mat: 'metal', snd: 'clatter' },
  table: { r: 0.42, h: 0.75, mass: 9, brk: 40, hp: 25, chaos: 3, mat: 'metal', snd: 'clatter' },
  hydrant: { r: 0.2, h: 0.8, mass: 60, brk: 3000, hp: Infinity, chaos: 12, mat: 'metal', snd: 'clang' },
  stall: { box: [0.8, 1.5], h: 2.6, mass: 120, brk: 1500, hp: 220, chaos: 20, mat: 'wood', snd: 'wood' },
  other: { r: 0.35, h: 1, mass: 20, brk: 200, hp: 40, chaos: 2, mat: 'metal', snd: 'clatter' },
};
export const GEYSER = { time: 30, height: 9, push: 9 };

// ---------- the standing furniture, in a grid (built once per map) ----------
const key = (cx, cz) => cx * 100003 + cz;
export function furniture(world) {
  const map = world.map;
  if (map._furn) return map._furn;
  const cells = new Map(), all = [];
  const add = (type, x, z, yaw, src) => {
    const spec = FURN[type] || FURN.other;
    const rec = { type: FURN[type] ? type : 'other', x, z, yaw: yaw || 0, src, broken: false, hp: spec.hp, hits: 0 };
    all.push(rec);
    const c = DEBRIS.cell, k = key(Math.floor(x / c), Math.floor(z / c));
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(rec);
    return rec;
  };
  for (const s of map.street || []) add(s.type, s.x, s.z, s.yaw, s);
  for (const s of map.cafes || []) add('chair', s.x, s.z, s.yaw, s);
  for (const s of map.cafeTables || []) add('table', s.x, s.z, 0, s);
  for (const b of map.buildings || []) if (b.stall) add('stall', b.x, b.z, b.rot || 0, b).stall = { w: b.w, d: b.d };
  // fire hydrants: the city's real ones when the map has them, else one by some of the street lamps
  const hyd = map.hydrants || [];
  const cityHas = (map.street || []).some((q) => q.type === 'hydrant');   // the city plan already has the real ones
  if (hyd.length) for (const h of hyd) { const x = h.x ?? h[0], z = h.z ?? h[1]; add('hydrant', x, z, 0, h.x !== undefined ? h : { x, z }); }
  else if (!cityHas) {
    for (const s of map.street || []) {
      if (s.type !== 'lamp') continue;
      const v = Math.sin(s.x * 12.9898 + s.z * 78.233) * 43758.5453;
      if (v - Math.floor(v) > 0.2) continue;
      const x = s.x + Math.cos(s.yaw) * 1.4, z = s.z - Math.sin(s.yaw) * 1.4;
      if (!buildingAt(map, x, z, 0.2) && !onRoad(map, x, z, 0.2)) add('hydrant', x, z, 0, { x, z, made: true });
    }
  }
  map._furn = { cells, all };
  return map._furn;
}
export function furnNear(world, x, z, r, fn) {
  const F = furniture(world), c = DEBRIS.cell;
  for (let cx = Math.floor((x - r) / c); cx <= Math.floor((x + r) / c); cx++) {
    for (let cz = Math.floor((z - r) / c); cz <= Math.floor((z + r) / c); cz++) {
      const list = F.cells.get(key(cx, cz));
      if (list) for (const rec of list) if (!rec.broken) fn(rec);
    }
  }
}
export function hydrantsNear(world, x, z, r) { const out = []; furnNear(world, x, z, r, (f) => { if (f.type === 'hydrant') out.push(f); }); return out; }

// ---------- quaternion helpers (q = [x, y, z, w]) ----------
function qrot(q, v, out) {
  const x = q[0], y = q[1], z = q[2], w = q[3], vx = v[0], vy = v[1], vz = v[2];   // (no destructuring: this runs a lot)
  const ix = w * vx + y * vz - z * vy, iy = w * vy + z * vx - x * vz, iz = w * vz + x * vy - y * vx, iw = -x * vx - y * vy - z * vz;
  out[0] = ix * w + iw * -x + iy * -z - iz * -y;
  out[1] = iy * w + iw * -y + iz * -x - ix * -z;
  out[2] = iz * w + iw * -z + ix * -y - iy * -x;
  return out;
}
const qinv = (q) => [-q[0], -q[1], -q[2], q[3]];
const qyaw = (yaw) => [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)];

// ---------- loose bodies ----------
export function spawnBody(world, kind, x, y, z, yaw = 0, vx = 0, vy = 0, vz = 0, opts = {}) {
  const M = MODELS[kind];
  if (!M) return null;
  const list = world.debris || (world.debris = []);
  if (list.length >= DEBRIS.maxBodies) {
    // make room: the oldest sleeping piece goes, else the oldest light one
    let k = -1, age = -1;
    for (let i = 0; i < list.length; i++) { const b = list[i], a = world.t - b.born + (b.asleep ? 1000 : 0) - b.m * 0.01; if (a > age) { age = a; k = i; } }
    list.splice(k, 1);
  }
  const b = {
    id: world.nextId++, kind, x, y, z, vx, vy, vz, q: opts.q || qyaw(yaw), wx: opts.wx || 0, wy: opts.wy || 0, wz: opts.wz || 0,
    h: M.h || null, r: M.r || 0, m: M.m, mat: M.mat, asleep: false, still: 0, born: world.t, col: opts.col ?? null, ground: false,
  };
  b.rad = b.r || Math.hypot(b.h[0], b.h[1], b.h[2]);
  if (b.h) { const [a, c, e] = b.h, k = b.m / 3; b.ii = [1 / (k * (c * c + e * e)), 1 / (k * (a * a + e * e)), 1 / (k * (a * a + c * c))]; }
  else { const I = 0.4 * b.m * b.r * b.r; b.ii = [1 / I, 1 / I, 1 / I]; }
  list.push(b);
  return b;
}

const _r = [0, 0, 0], _t = [0, 0, 0], _l = [0, 0, 0];
// apply an impulse J (world vector) at a point P (world)
export function impulse(b, jx, jy, jz, px, py, pz, wake = true) {
  if (wake) { b.asleep = false; b.still = 0; }
  b.vx += jx / b.m; b.vy += jy / b.m; b.vz += jz / b.m;
  const rx = px - b.x, ry = py - b.y, rz = pz - b.z;
  // torque r x J, through the inverse inertia in the body's own axes
  _t[0] = ry * jz - rz * jy; _t[1] = rz * jx - rx * jz; _t[2] = rx * jy - ry * jx;
  qrot(qinv(b.q), _t, _l);
  _l[0] *= b.ii[0]; _l[1] *= b.ii[1]; _l[2] *= b.ii[2];
  qrot(b.q, _l, _r);
  b.wx += _r[0]; b.wy += _r[1]; b.wz += _r[2];
}
// how hard a point on the body resists a push along n (effective inverse mass)
function invMassAt(b, rx, ry, rz, nx, ny, nz) {
  _t[0] = ry * nz - rz * ny; _t[1] = rz * nx - rx * nz; _t[2] = rx * ny - ry * nx;
  qrot(qinv(b.q), _t, _l);
  _l[0] *= b.ii[0]; _l[1] *= b.ii[1]; _l[2] *= b.ii[2];
  qrot(b.q, _l, _r);
  // (I^-1 (r x n)) x r . n
  const cx = _r[1] * rz - _r[2] * ry, cy = _r[2] * rx - _r[0] * rz, cz = _r[0] * ry - _r[1] * rx;
  return 1 / b.m + cx * nx + cy * ny + cz * nz;
}

const CORNERS = [[-1, -1, -1], [1, -1, -1], [-1, 1, -1], [1, 1, -1], [-1, -1, 1], [1, -1, 1], [-1, 1, 1], [1, 1, 1]];
const _c = [0, 0, 0], _o = [0, 0, 0];
function stepBody(world, b, dt) {
  b.vy -= GRAV * dt;
  // air drag, a little
  const drag = Math.max(0, 1 - 0.08 * dt);
  b.vx *= drag; b.vz *= drag;
  b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
  // turn by the spin
  const [qx, qy, qz, qw] = b.q, hx = b.wx * dt * 0.5, hy = b.wy * dt * 0.5, hz = b.wz * dt * 0.5;
  b.q[0] = qx + hx * qw + hy * qz - hz * qy; b.q[1] = qy + hy * qw + hz * qx - hx * qz;
  b.q[2] = qz + hz * qw + hx * qy - hy * qx; b.q[3] = qw - hx * qx - hy * qy - hz * qz;
  const n = Math.hypot(b.q[0], b.q[1], b.q[2], b.q[3]) || 1;
  b.q[0] /= n; b.q[1] /= n; b.q[2] /= n; b.q[3] /= n;
  // in the sea things float and drift
  const sea = b.x < coastAt(world.map, b.z);
  const floor = sea ? -0.15 : 0;
  b.ground = false;
  if (b.r) {
    if (b.y - b.r < floor) {
      b.y = floor + b.r; b.ground = true;
      if (b.vy < -2) { const bounce = -b.vy * (b.kind === 'melon' ? 0.35 : 0.3); b.vy = bounce; if (bounce > 2.5 && b.m > 1) emit(world, 'thunk', b.x, b.z, { mat: 'fruit' }); }
      else b.vy = 0;
      // rolling: spin follows the ground speed, a little rolling friction
      const roll = Math.max(0, 1 - (sea ? 2 : 0.25) * dt);
      b.vx *= roll; b.vz *= roll;
      b.wx = b.vz / b.r; b.wz = -b.vx / b.r; b.wy *= 0.9;
    }
  } else {
    // the box's corners that went under the ground push back (restitution + friction)
    let deepest = 0, contacts = 0;
    for (const k of CORNERS) {
      _c[0] = k[0] * b.h[0]; _c[1] = k[1] * b.h[1]; _c[2] = k[2] * b.h[2];
      qrot(b.q, _c, _o);
      const py = b.y + _o[1];
      if (py >= floor) continue;
      contacts++;
      deepest = Math.max(deepest, floor - py);
      const rx = _o[0], ry = _o[1], rz = _o[2];
      // velocity of that corner
      const vpx = b.vx + b.wy * rz - b.wz * ry, vpy = b.vy + b.wz * rx - b.wx * rz, vpz = b.vz + b.wx * ry - b.wy * rx;
      if (vpy < 0) {
        const e = vpy < -3 ? 0.25 : 0;
        const j = (-(1 + e) * vpy) / invMassAt(b, rx, ry, rz, 0, 1, 0);
        impulse(b, 0, j, 0, b.x + rx, b.y + ry, b.z + rz, false);
        // friction against the sliding
        const sp = Math.hypot(vpx, vpz);
        if (sp > 1e-3) {
          const mu = sea ? 0.1 : 0.55, tx = -vpx / sp, tz = -vpz / sp;
          const jt = Math.min(mu * j, sp / invMassAt(b, rx, ry, rz, tx, 0, tz));
          impulse(b, tx * jt, 0, tz * jt, b.x + rx, b.y + ry, b.z + rz, false);
        }
        if (vpy < -4 && b.m > 3 && world.t - (b.noiseT || 0) > 0.25) { b.noiseT = world.t; emit(world, 'thunk', b.x, b.z, { mat: b.mat, hard: -vpy }); }
      }
    }
    if (contacts) {
      b.y += deepest * 0.9; b.ground = true;
      // resting on the ground: calm the last little jitters quickly
      const slow = contacts >= 2 && b.vx * b.vx + b.vy * b.vy + b.vz * b.vz < 2.5 && b.wx * b.wx + b.wy * b.wy + b.wz * b.wz < 4;
      const k = Math.max(0, 1 - (slow ? 7 : 1.5) * dt), kw = Math.max(0, 1 - (slow && contacts >= 3 ? 25 : slow ? 7 : 1.5) * dt);
      b.wx *= kw; b.wy *= kw; b.wz *= kw;
      if (slow) { b.vx *= k; b.vz *= k; if (Math.abs(b.vy) < 1) b.vy = 0; }
    }
  }
  if (sea) { b.vx *= Math.max(0, 1 - 1.5 * dt); b.vz *= Math.max(0, 1 - 1.5 * dt); if (b.y < 0.1) b.vy = Math.max(b.vy, 0); }
  // walls: bounce off
  const rr = b.r || Math.min(b.h[0], b.h[2], 0.4);
  if (b.y < 30) {
    const res = resolveCircle(world.map, b.x, b.z, rr);
    if (res.hit && !sea) {
      const nx = res.x - b.x, nz = res.z - b.z, l = Math.hypot(nx, nz);
      if (l > 1e-4) {
        const ux = nx / l, uz = nz / l, vn = b.vx * ux + b.vz * uz;
        if (vn < 0) { b.vx -= 1.35 * vn * ux; b.vz -= 1.35 * vn * uz; b.wy += vn * 0.5; if (vn < -4) emit(world, 'thunk', b.x, b.z, { mat: b.mat, hard: -vn }); }
      }
      b.x = res.x; b.z = res.z;
    }
  }
  // asleep when it has been still for a moment
  const v2 = b.vx * b.vx + b.vy * b.vy + b.vz * b.vz, w2 = b.wx * b.wx + b.wy * b.wy + b.wz * b.wz;
  if (b.ground && v2 < SLEEP_V * SLEEP_V && w2 < SLEEP_W * SLEEP_W) {
    b.still += dt;
    if (b.still > SLEEP_T) { b.asleep = true; b.vx = b.vy = b.vz = b.wx = b.wy = b.wz = 0; }
  } else b.still = 0;
}

// throw a body: velocity plus a tumble
function fling(world, b, vx, vy, vz, spin) {
  b.vx = vx; b.vy = vy; b.vz = vz;
  b.wx = (world.rng() - 0.5) * spin; b.wy = (world.rng() - 0.5) * spin; b.wz = (world.rng() - 0.5) * spin;
  b.asleep = false; b.still = 0;
}

// ---------- breaking a standing thing into loose pieces ----------
// ux, uz: the push direction; sp: how fast the pieces leave (m/s); lift: upward
export function breakFurniture(world, rec, ux, uz, sp, byPlayer, how = 'car') {
  if (rec.broken) return;
  rec.broken = true; rec.brokenT = world.t;
  if (rec.src) rec.src.broken = true;
  const spec = FURN[rec.type] || FURN.other, x = rec.x, z = rec.z, yaw = rec.yaw, R = world.rng;
  const side = (k) => [-uz * k, ux * k];
  const go = (kind, px, py, pz, speed, up, spin, opts) => {
    const b = spawnBody(world, kind, px, py, pz, yaw + (opts && opts.turn || 0), 0, 0, 0, opts);
    if (b) fling(world, b, ux * speed + (R() - 0.5) * speed * 0.5, up, uz * speed + (R() - 0.5) * speed * 0.5, spin);
    return b;
  };
  const s = Math.min(sp, 30);
  switch (rec.type) {
    case 'lamp': case 'light': {
      // the pole snaps at the base and topples away from the hit, sparking
      const kind = rec.type === 'lamp' ? 'lamp' : 'tlight', hh = MODELS[kind].h[1];
      const b = spawnBody(world, kind, x, hh + 0.05, z, yaw);
      if (b) { b.vx = ux * s * 0.15; b.vz = uz * s * 0.15; b.vy = 0.5; b.wx = uz * (1.2 + s * 0.08); b.wz = -ux * (1.2 + s * 0.08); b.wy = (R() - 0.5) * 0.6; }
      emit(world, 'sparks', x, z, { y: 0.3 });
      break;
    }
    case 'bin': {
      go('bin', x, 0.5, z, s * 0.9, 2 + s * 0.3, 8);
      for (let i = 0; i < 5; i++) go(i % 2 ? 'litter' : 'can', x, 0.6, z, s * 0.6, 1.5 + R() * 3, 14);
      break;
    }
    case 'dumpster': {
      const b = go('dumpster', x, 0.67, z, s * 0.5, 0.5 + s * 0.08, 1.5);
      if (b) b.col = 0x2e7d32;
      for (let i = 0; i < 3; i++) go('bag', x, 1.2, z, s * 0.5, 2 + R() * 2, 6);
      for (let i = 0; i < 4; i++) go('litter', x, 1, z, s * 0.4, 2 + R() * 2, 12);
      break;
    }
    case 'bench':
      if (sp > 9) { for (const k of [-0.5, 0.5]) go('plank', x + side(k)[0], 0.5, z + side(k)[1], s * 0.8, 2 + s * 0.2, 10); go('plank', x, 0.8, z, s * 0.8, 3, 10); }
      else go('bench', x, 0.46, z, s * 0.7, 1.5 + s * 0.2, 4);
      break;
    case 'bus': {
      // the glass goes everywhere, the roof slides off, the posts fall
      for (let i = 0; i < 10; i++) {
        const k = (i / 9 - 0.5) * 4;
        go('glass', x + Math.sin(yaw + Math.PI / 2) * k * 0.5, 0.5 + R() * 1.8, z + Math.cos(yaw + Math.PI / 2) * k * 0.5, s * 0.5 + 2, 2 + R() * 3, 16);
      }
      go('roof', x, 2.6, z, s * 0.4, 1 + s * 0.1, 2);
      for (const k of [-2, 2]) go('post', x + Math.sin(yaw + Math.PI / 2) * k, 1.3, z + Math.cos(yaw + Math.PI / 2) * k, s * 0.4, 1, 3);
      go('plank', x, 0.5, z, s * 0.5, 1.5, 6);
      go('pole', x - Math.sin(yaw + Math.PI / 2) * 2.6, 1.5, z - Math.cos(yaw + Math.PI / 2) * 2.6, s * 0.3, 0.5, 2);
      emit(world, 'glass', x, z, { big: true });
      break;
    }
    case 'chair': go('chair', x, 0.48, z, s * 0.9 + 1, 2 + s * 0.35, 10, { col: rec.src && rec.src.color }); break;
    case 'table': {
      go('table', x, 0.38, z, s * 0.8 + 0.5, 1.5 + s * 0.3, 8);
      if (rec.src && rec.src.umbrella) go('umbrella', x, 1.4, z, s * 0.5 + 1, 2 + s * 0.3, 5, { col: rec.src.color });
      break;
    }
    case 'hydrant': {
      // snapped off: the top flies, the water shoots up
      go('cap', x, 0.7, z, s * 0.6 + 2, 6 + R() * 4, 12);
      (world.geysers || (world.geysers = [])).push({ id: world.nextId++, x, z, t0: world.t, until: world.t + GEYSER.time });
      emit(world, 'geyser', x, z);
      break;
    }
    case 'stall': {
      // the market stall collapses and the fruit goes rolling down the street
      if (rec.stall) { const b = rec.src; b.w = 0.01; b.d = 0.01; b.rad = 0.4; }
      go('canopy', x, 2.4, z, s * 0.3 + 1, 1, 2, { col: rec.src && rec.src.tint });
      for (const k of [-1.3, 1.3]) go('stallpost', x + Math.sin(yaw) * k, 1.3, z + Math.cos(yaw) * k, s * 0.4 + 1, 1, 3);
      go('counter', x, 0.46, z, s * 0.3, 0.5, 1.5);
      for (let i = 0; i < 3; i++) go('crate', x, 1, z, s * 0.6 + 1, 2 + R() * 2, 8);
      for (let i = 0; i < 16; i++) {
        const kind = FRUIT[i % FRUIT.length], a = R() * Math.PI * 2, v = 2 + R() * 5 + s * 0.3;
        const b = spawnBody(world, kind, x + (R() - 0.5), 1 + R() * 0.3, z + (R() - 0.5));
        if (b) { b.vx = ux * v * 0.6 + Math.sin(a) * v * 0.6; b.vz = uz * v * 0.6 + Math.cos(a) * v * 0.6; b.vy = 1 + R() * 3; }
      }
      break;
    }
    default: go('box', x, 0.3, z, s * 0.8 + 1, 2 + s * 0.2, 8);
  }
  emit(world, 'furnbreak', x, z, { kind: rec.type, mat: spec.mat, snd: spec.snd, how });
  if (byPlayer) crime(world, 1, spec.chaos);
}

// ---------- things that push ----------
// A moving thing (a car: mass kg, velocity vx, vz) covering a circle at x, z. Breaks or shoves what it touches.
// Returns how much it hit: { hits, mass (kg of loose things shoved), solid (a sturdy thing it could not break), nx, nz }
export function hitProps(world, x, z, radius, vx, vz, mass, byPlayer = false) {
  world.propHitT = world.t;
  const out = { hits: 0, mass: 0, solid: false, nx: 0, nz: 0 };
  const sp = Math.hypot(vx, vz), ux = sp > 0.01 ? vx / sp : 0, uz = sp > 0.01 ? vz / sp : 0;
  furnNear(world, x, z, radius + 3, (rec) => {
    const spec = FURN[rec.type] || FURN.other;
    let reach = radius + (spec.r || Math.max(spec.box[0], spec.box[1]) * 0.8);
    const dx = rec.x - x, dz = rec.z - z, d = Math.hypot(dx, dz);
    if (d > reach) return;
    // only what lies ahead of the movement
    if (sp > 0.5 && (dx * ux + dz * uz) < -radius * 0.3) return;
    const shove = mass * sp;
    if (shove >= spec.brk || spec.mass < 30) {
      if (shove < spec.brk && sp < 1.5) return;   // walking pace: just bump it
      breakFurniture(world, rec, ux, uz, sp * Math.min(1.3, 1 + mass / (spec.mass * 40)), byPlayer);
      out.hits++; out.mass += spec.mass;
    } else { out.solid = true; out.nx = -dx / (d || 1); out.nz = -dz / (d || 1); }
  });
  // loose things are shoved by mass: a light thing leaves at about twice the car's speed, a heavy one barely moves
  for (const b of world.debris || []) {
    const dx = b.x - x, dz = b.z - z, d = Math.hypot(dx, dz);
    if (d > radius + b.rad * 0.7 || b.y > 2.5) continue;
    const nx = d > 0.01 ? dx / d : ux, nz = d > 0.01 ? dz / d : uz;
    const vrel = (b.vx - vx) * nx + (b.vz - vz) * nz;
    if (vrel >= 0) continue;
    const j = (-(1.4) * vrel) / (1 / b.m + 1 / mass);
    impulse(b, nx * j, j * 0.25 + b.m * Math.min(4, sp * 0.15), nz * j, b.x - nx * b.rad * 0.5, b.y + (world.rng() - 0.3) * b.rad, b.z - nz * b.rad * 0.5);
    out.mass += b.m;
    if (b.r && b.m < 6 && mass > 400 && sp > 3 && world.rng() < 0.5) { squash(world, b); continue; }
    // pushed out so it is not left inside the car
    b.x = x + nx * (radius + b.rad * 0.7); b.z = z + nz * (radius + b.rad * 0.7);
  }
  return out;
}
function squash(world, b) {
  emit(world, 'squash', b.x, b.z, { kind: b.kind });
  const i = world.debris.indexOf(b);
  if (i >= 0) world.debris.splice(i, 1);
}

// an explosion: everything near breaks free and is thrown
export function blast(world, x, z, radius, byPlayer) {
  furnNear(world, x, z, radius * 1.1, (rec) => {
    const dx = rec.x - x, dz = rec.z - z, d = Math.hypot(dx, dz);
    if (d > radius * 1.1) return;
    const k = 1 - d / (radius * 1.1);
    breakFurniture(world, rec, d > 0.01 ? dx / d : 1, d > 0.01 ? dz / d : 0, 6 + 16 * k, byPlayer, 'blast');
  });
  for (const b of world.debris || []) {
    const dx = b.x - x, dz = b.z - z, dy = b.y - 0.5, d = Math.hypot(dx, dz, dy);
    if (d > radius * 1.4) continue;
    const k = 1 - d / (radius * 1.4), dv = Math.min(28, (900 * k) / Math.sqrt(b.m + 1));
    const nx = d > 0.01 ? dx / d : 0, nz = d > 0.01 ? dz / d : 0;
    b.asleep = false; b.still = 0;
    b.vx += nx * dv; b.vz += nz * dv; b.vy += dv * 0.7 + 2;
    b.wx += (world.rng() - 0.5) * 14 * k; b.wy += (world.rng() - 0.5) * 8 * k; b.wz += (world.rng() - 0.5) * 14 * k;
  }
}

// ---------- bullets and the bat ----------
function rayCyl(o, d, cx, cz, r, y1) {
  const ox = o[0] - cx, oz = o[2] - cz, a = d[0] * d[0] + d[2] * d[2];
  if (a < 1e-9) return -1;
  const b = ox * d[0] + oz * d[2], c = ox * ox + oz * oz - r * r, disc = b * b - a * c;
  if (disc < 0) return -1;
  const t = (-b - Math.sqrt(disc)) / a;
  if (t < 0) return -1;
  const y = o[1] + d[1] * t;
  return y >= 0 && y <= y1 ? t : -1;
}
function raySph(o, d, cx, cy, cz, r) {
  const ox = o[0] - cx, oy = o[1] - cy, oz = o[2] - cz, b = ox * d[0] + oy * d[1] + oz * d[2], c = ox * ox + oy * oy + oz * oz - r * r, disc = b * b - c;
  if (disc < 0) return -1;
  const t = -b - Math.sqrt(disc);
  return t >= 0 ? t : -1;
}
export function rayFurniture(world, o, d, maxT) {
  let best = null;
  // walk the grid cells along the ray
  const c = DEBRIS.cell, seen = new Set();
  for (let t = 0; t <= maxT + c; t += c / 2) {
    const tt = Math.min(t, maxT), x = o[0] + d[0] * tt, z = o[2] + d[2] * tt;
    const cx = Math.floor(x / c), cz = Math.floor(z / c);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const k = key(cx + i, cz + j);
      if (seen.has(k)) continue;
      seen.add(k);
      const list = furniture(world).cells.get(k);
      if (!list) continue;
      for (const rec of list) {
        if (rec.broken) continue;
        const spec = FURN[rec.type] || FURN.other;
        const tt2 = rayCyl(o, d, rec.x, rec.z, spec.r || Math.min(spec.box[0], spec.box[1]) * 0.9, spec.h);
        if (tt2 >= 0 && tt2 < maxT && (!best || tt2 < best.t)) best = { kind: 'furn', ent: rec, t: tt2, mat: rec.type === 'bus' && rec.src && rec.src.glassBroken ? 'metal' : spec.mat };
      }
    }
    if (tt >= maxT || (best && best.t < t - c)) break;
  }
  for (const b of world.debris || []) {
    if (Math.abs(b.x - o[0]) > maxT + 2 || Math.abs(b.z - o[2]) > maxT + 2) continue;
    const t = raySph(o, d, b.x, b.y, b.z, b.r || Math.max(0.12, Math.min(b.rad, Math.max(b.h[0], b.h[2]) + 0.05)));
    if (t >= 0 && t < (best ? best.t : maxT)) best = { kind: 'body', ent: b, t, mat: b.mat };
  }
  return best;
}

export function shootFurniture(world, hit, d, dmg, byPlayer) {
  if (hit.kind === 'body') {
    const b = hit.ent, j = Math.min(b.m * 8, dmg * 0.25 + 1);
    impulse(b, d[0] * j, Math.max(d[1], 0.3) * j, d[2] * j, hit.x, hit.y, hit.z);
    if (b.r && b.m < 6 && world.rng() < 0.35) squash(world, b);
    return;
  }
  const rec = hit.ent, spec = FURN[rec.type] || FURN.other;
  rec.hits++;
  if (rec.type === 'bus' && rec.src && !rec.src.glassBroken && hit.y > 0.3 && hit.y < 2.4) {
    rec.src.glassBroken = true;
    emit(world, 'furnglass', rec.x, rec.z, { y: hit.y });
    emit(world, 'glass', rec.x, rec.z, { big: true });
    if (byPlayer) crime(world, 1, 4);
    return;
  }
  if (rec.type === 'stall' && rec.hits % 2 === 1) {
    // each hit knocks a piece of fruit off the counter
    const kind = FRUIT[rec.hits % FRUIT.length], b = spawnBody(world, kind, rec.x, 1.15, rec.z);
    if (b) { b.vx = d[0] * 3 + (world.rng() - 0.5) * 2; b.vz = d[2] * 3 + (world.rng() - 0.5) * 2; b.vy = 2; }
  }
  rec.hp -= dmg;
  if (rec.hp <= 0) breakFurniture(world, rec, d[0], d[2], 4 + Math.min(10, dmg * 0.08), byPlayer, 'shot');
}

// the bat (or a fist): the nearest thing in front within reach
export function meleeFurniture(world, x, z, yaw, range, power, byPlayer) {
  let best = null, bd = Infinity;
  const fx = Math.sin(yaw), fz = Math.cos(yaw);
  furnNear(world, x, z, range + 1, (rec) => {
    const spec = FURN[rec.type] || FURN.other;
    const dx = rec.x - x, dz = rec.z - z, d = Math.hypot(dx, dz) - (spec.r || 0.5);
    if (d > range || (dx * fx + dz * fz) < 0) return;
    if (d < bd) { bd = d; best = { rec }; }
  });
  for (const b of world.debris || []) {
    const dx = b.x - x, dz = b.z - z, d = Math.hypot(dx, dz) - b.rad * 0.6;
    if (d > range || (dx * fx + dz * fz) < 0 || b.y > 2) continue;
    if (d < bd) { bd = d; best = { body: b }; }
  }
  if (!best) return false;
  if (best.body) {
    const b = best.body, j = Math.min(b.m * 14, power * 6);
    impulse(b, fx * j, j * 0.45, fz * j, b.x - fx * 0.1, b.y - 0.05, b.z - fz * 0.1);
    emit(world, 'thunk', b.x, b.z, { mat: b.mat, hard: 8 });
    return true;
  }
  const rec = best.rec, spec = FURN[rec.type] || FURN.other;
  emit(world, 'thunk', rec.x, rec.z, { mat: spec.mat, hard: 8 });
  if (spec.mass <= 60 && rec.type !== 'hydrant') {
    rec.hp -= power;
    if (rec.hp <= 0 || spec.mass < 20) breakFurniture(world, rec, fx, fz, 4 + power * 0.08, byPlayer, 'bat');
  } else if (rec.type === 'bus' && rec.src && !rec.src.glassBroken) { rec.src.glassBroken = true; emit(world, 'furnglass', rec.x, rec.z, { y: 1.3 }); emit(world, 'glass', rec.x, rec.z, { big: true }); if (byPlayer) crime(world, 1, 4); }
  return true;
}

// ---------- every step ----------
export function stepDebris(world, dt) {
  const p = world.player, list = world.debris || (world.debris = []);
  const px = p.x, pz = p.z;
  world.debrisTick = (world.debrisTick || 0) + 1;
  // cars smash into the furniture (unless the driving code already called hitProps this step)
  if (world.propHitT !== world.t) {
    for (const v of world.vehicles) {
      if (v.dead && !(v.vy > 0)) continue;
      const vx = Math.sin(v.yaw) * v.speed - Math.cos(v.yaw) * (v.slip || 0), vz = Math.cos(v.yaw) * v.speed + Math.sin(v.yaw) * (v.slip || 0);
      const sp = Math.hypot(vx, vz);
      if (sp < 1 || (v.y || 0) > 1.5 || Math.abs(v.x - px) > 160 || Math.abs(v.z - pz) > 160) continue;
      const mine = v === p.inVehicle;
      // a few circles along the body
      const half = v.T.len / 2 - v.T.wid / 2, r = v.T.wid / 2 + 0.1;
      const nk = half > 0.3 ? 3 : 1;   // (front, middle, back: counted, not a new array per car per step)
      for (let q = 0; q < nk; q++) {
        const k = nk === 3 ? half * (1 - q) : 0;
        const cx = v.x + Math.sin(v.yaw) * k, cz = v.z + Math.cos(v.yaw) * k;
        const res = hitProps(world, cx, cz, r, vx, vz, v.T.mass, mine);
        if (res.mass > 0) {
          // shoving things costs speed by mass
          const lose = Math.min(0.5, (res.mass / v.T.mass) * 0.9);
          v.speed *= 1 - lose;
        }
        if (res.solid && !v.T.tank) {
          // a lamp post too stout to snap at this speed: the car stops against it
          const push = 0.25;
          v.x += res.nx * push; v.z += res.nz * push;
          if (Math.abs(v.speed) > 2) emit(world, 'crash', cx, cz, { hard: Math.abs(v.speed) });
          v.speed *= -0.15;
          break;
        }
      }
      world.propHitT = -1;
    }
    world.propHitT = -1;
  }
  // you (and people sent flying) kick small things around
  if (!p.inVehicle && !p.dead && p.moving) {
    const sp = p.run === false ? 4 : 8, fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
    for (const b of list) {
      if (b.m > 15 || b.y > 1) continue;
      const dx = b.x - px, dz = b.z - pz, d = Math.hypot(dx, dz);
      if (d > 0.45 + (b.r || Math.max(b.h[0], b.h[2]))) continue;
      if (b.vx * fx + b.vz * fz > sp) continue;
      fling(world, b, fx * sp * 1.1 + (world.rng() - 0.5) * 2, 1.5 + world.rng() * 2, fz * sp * 1.1 + (world.rng() - 0.5) * 2, 8);
      if (b.m > 1) emit(world, 'thunk', b.x, b.z, { mat: b.mat, hard: 5 });
    }
    // running into a café chair or a bin knocks it over
    furnNear(world, px, pz, 1.2, (rec) => {
      const spec = FURN[rec.type] || FURN.other;
      if (spec.mass > 15 || rec.type === 'hydrant') return;
      if (Math.hypot(rec.x - px, rec.z - pz) < 0.45 + (spec.r || 0.4)) breakFurniture(world, rec, fx, fz, 5, false, 'kick');
    });
  }
  // the water from a broken hydrant throws people and lifts cars
  const gs = world.geysers || [];
  for (let i = gs.length - 1; i >= 0; i--) {
    const g = gs[i];
    if (world.t > g.until) { gs.splice(i, 1); continue; }
    for (const ped of world.peds) {
      if (ped.state === 'dead' || ped.air || Math.abs(ped.x - g.x) > 1.2 || Math.abs(ped.z - g.z) > 1.2) continue;
      if (ped.safe || ped.protected || ped.kid || ped.soldier) continue;
      knockPed(world, ped, (ped.x - g.x) * 3, GEYSER.push, (ped.z - g.z) * 3);
    }
    for (const v of world.vehicles) {
      if (v.T.mass > 3000 || Math.hypot(v.x - g.x, v.z - g.z) > v.T.wid / 2 + 0.6) continue;
      v.vy = Math.max(v.vy || 0, 3.5 * Math.min(1, 1600 / v.T.mass));
    }
    for (const b of list) if (Math.abs(b.x - g.x) < 0.8 && Math.abs(b.z - g.z) < 0.8 && b.y < GEYSER.height) { b.vy = Math.max(b.vy, 12 / Math.sqrt(b.m + 1) + 3); b.asleep = false; b.still = 0; }
    if (world.t >= (g.hissT || 0)) { g.hissT = world.t + 0.6; emit(world, 'hiss', g.x, g.z); }
  }
  // move the awake ones (small steps keep fast pieces honest), drop far and old ones
  let awake = 0;
  const steps = Math.max(1, Math.ceil(dt / (1 / 60)));
  for (let i = list.length - 1; i >= 0; i--) {
    const b = list[i];
    const far = Math.abs(b.x - px) > DEBRIS.far || Math.abs(b.z - pz) > DEBRIS.far;
    if (far || (b.asleep && world.t - b.born > DEBRIS.life) || b.y < -20) { list.splice(i, 1); continue; }
    if (b.asleep) continue;
    if (++awake > DEBRIS.maxAwake) { b.asleep = true; b.vx = b.vy = b.vz = b.wx = b.wy = b.wz = 0; continue; }
    for (let s = 0; s < steps && !b.asleep; s++) stepBody(world, b, dt / steps);
  }
  // furniture comes back once you are far away and it has been a while
  if (world.t >= (world.furnFixT || 0)) {
    world.furnFixT = world.t + 2;
    const F = world.map._furn;
    if (F) for (const rec of F.all) {
      if (!rec.broken || world.t - rec.brokenT < DEBRIS.restoreAfter) continue;
      if (Math.hypot(rec.x - px, rec.z - pz) < DEBRIS.restoreFar) continue;
      rec.broken = false; rec.hp = (FURN[rec.type] || FURN.other).hp; rec.hits = 0;
      if (rec.src) { rec.src.broken = false; rec.src.glassBroken = false; }
      if (rec.stall) { rec.src.w = rec.stall.w; rec.src.d = rec.stall.d; rec.src.rad = Math.hypot(rec.stall.w, rec.stall.d) / 2; }
      emit(world, 'furnfix', rec.x, rec.z, { kind: rec.type });
    }
  }
}
