// What is under the wheels: tarmac, the kerb and pavement, beach sand, the promenade paving,
// plus the speed bumps and jump ramps. Everything here is worked out from the map alone,
// so it is the same on every visit and the renderer can draw exactly what the cars feel.
import { coastAt, onRoad, buildingAt } from './map.js';
import { coastSurface } from './plan.js';

// top: share of top speed, accel: share of pulling power, grip: share of sideways grip,
// drag: extra slowing in m/s², rumble: how much the body shakes (for the renderer)
export const SURFACES = {
  road: { top: 1, accel: 1, grip: 1, drag: 0, rumble: 0 },
  ground: { top: 1, accel: 1, grip: 0.95, drag: 0, rumble: 0.15 },
  pave: { top: 0.8, accel: 0.85, grip: 0.9, drag: 0.4, rumble: 0.5 },
  prom: { top: 0.9, accel: 0.95, grip: 0.9, drag: 0.15, rumble: 0.8 },
  sand: { top: 0.55, accel: 0.6, grip: 0.42, drag: 1.6, rumble: 0.35 },
  grass: { top: 0.85, accel: 0.85, grip: 0.72, drag: 0.6, rumble: 0.45 },   // Charles Clore lawns
  rocks: { top: 0.5, accel: 0.6, grip: 0.6, drag: 2.2, rumble: 1.3 },     // breakwater stones
  quay: { top: 0.95, accel: 1, grip: 0.95, drag: 0.1, rumble: 0.35 },     // harbour concrete
  bike: { top: 1, accel: 1, grip: 1, drag: 0, rumble: 0.05 },   // smooth red cycle lane (fast rolling for bikes and scooters)
};

export function surfaceAt(map, x, z) {
  if (map.bikePaths && onBikePath(map, x, z)) return 'bike';
  if (onRoad(map, x, z, 0)) return 'road';
  // by the sea the map knows what the shore is: sand, promenade, lawns, rocks or quay (sim/plan.js)
  const cs = coastSurface(map, x, z);
  if (cs && SURFACES[cs]) return cs;
  const c = coastAt(map, z);
  if (x < c + 62) return 'sand';
  if (x < c + 76) return 'prom';
  if (onRoad(map, x, z, 3)) return 'pave';
  return 'ground';
}

export const RAMP = { len: 7, wid: 3.6, h: 1.6, back: 1.2 };
export const BUMP = { depth: 0.9, h: 0.12 };
const CELL = 50;
const cache = new WeakMap();
const EMPTY = { ramps: [], bumps: [] };
const hash = (a, b) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };

// all ramps and bumps of a map: { ramps: [{x,z,yaw,len,wid,h,kind}], bumps: [{x,z,yaw,wid}] }
export function features(map) {
  let f = cache.get(map);
  if (f) return f;
  f = { ramps: [], bumps: [], grid: new Map() };
  const clear = (x, z, r) => f.ramps.every((o) => Math.hypot(o.x - x, o.z - z) > r);
  // nothing to hit on the run-up or where you come down
  const open = (x, z, yaw, back, ahead) => {
    const s = Math.sin(yaw), c = Math.cos(yaw);
    for (let t = -back; t <= ahead; t += 2) if (buildingAt(map, x + s * t, z + c * t, 3)) return false;
    return true;
  };
  // sand kickers on the beach, facing along the shore
  for (let z = 90, k = 0; z < map.h - 90; z += 320, k++) {
    const yaw = k % 2 ? 0 : Math.PI;
    for (const off of [34, 22, 46]) {
      const c = coastAt(map, z), x = c + off;
      if (c < 3 || x > map.w - 10 || onRoad(map, x, z, 12) || !open(x, z, yaw, 30, 35)) continue;
      if (coastSurface(map, x, z) !== 'sand' || coastSurface(map, x + 10, z) !== 'sand') continue;   // only on real beach sand
      f.ramps.push({ x, z, yaw, ...RAMP, len: 7.5, h: 2.1, kind: 'sand' });
      break;
    }
  }
  // construction ramps down the middle of the big streets (clear of both lanes)
  let n = 0;
  map.segs.forEach((s, i) => {
    if (n >= 16 || s.road.width < 12) return;
    const dx = s.bx - s.ax, dz = s.bz - s.az, len = Math.hypot(dx, dz);
    if (len < 60 || hash(i, 3) > 0.4) return;
    const x = s.ax + dx * 0.5, z = s.az + dz * 0.5;
    let yaw = Math.atan2(dx, dz);
    if (hash(i, 7) < 0.5) yaw += Math.PI;
    if (!clear(x, z, 120) || !open(x, z, yaw, 25, 30)) return;
    f.ramps.push({ x, z, yaw, ...RAMP, kind: 'site' });
    n++;
  });
  // yellow-and-black speed bumps across the small streets, away from the junctions
  map.segs.forEach((s, i) => {
    if (f.bumps.length >= 140 || s.road.width < 5 || s.road.width >= 9) return;
    const dx = s.bx - s.ax, dz = s.bz - s.az, len = Math.hypot(dx, dz);
    if (len < 50 || hash(i, 11) > 0.35) return;
    f.bumps.push({ x: s.ax + dx * 0.5, z: s.az + dz * 0.5, yaw: Math.atan2(dx, dz), wid: s.road.width + 0.4 });
  });
  const add = (list, o, r) => {
    for (let cx = Math.floor((o.x - r) / CELL); cx <= Math.floor((o.x + r) / CELL); cx++) {
      for (let cz = Math.floor((o.z - r) / CELL); cz <= Math.floor((o.z + r) / CELL); cz++) {
        const k = cx * 4096 + cz;
        if (!f.grid.has(k)) f.grid.set(k, { ramps: [], bumps: [] });
        f.grid.get(k)[list].push(o);
      }
    }
  };
  for (const r of f.ramps) add('ramps', r, r.len / 2 + r.back + 3);
  for (const b of f.bumps) add('bumps', b, b.wid / 2 + 3);
  cache.set(map, f);
  return f;
}

export function featuresNear(map, x, z) {
  return features(map).grid.get(Math.floor(x / CELL) * 4096 + Math.floor(z / CELL)) || EMPTY;
}

// height of a ramp's surface at a point (0 when off it)
export function rampHeight(r, x, z) {
  const dx = x - r.x, dz = z - r.z, s = Math.sin(r.yaw), c = Math.cos(r.yaw);
  if (Math.abs(-dx * c + dz * s) > r.wid / 2) return 0;
  const a = dx * s + dz * c + r.len / 2;   // 0 at the low end
  if (a < 0 || a > r.len + r.back) return 0;
  return a <= r.len ? (r.h * a) / r.len : r.h * (1 - (a - r.len) / r.back);
}

export function groundHeight(map, x, z) {
  const near = featuresNear(map, x, z).ramps;
  let h = 0;
  for (let i = 0; i < near.length; i++) { const y = rampHeight(near[i], x, z); if (y > h) h = y; }
  return h;
}

// did the straight move (x0,z0)->(x1,z1) roll over the bump line
export function crossedBump(b, x0, z0, x1, z1) {
  const s = Math.sin(b.yaw), c = Math.cos(b.yaw);
  const a0 = (x0 - b.x) * s + (z0 - b.z) * c, a1 = (x1 - b.x) * s + (z1 - b.z) * c;
  if ((a0 > 0) === (a1 > 0)) return false;
  const t = a0 / (a0 - a1 || 1e-9);
  const x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t;
  return Math.abs(-(x - b.x) * c + (z - b.z) * s) < b.wid / 2;
}

// The beach and the promenade are for people (and for you, if you insist): no other vehicle may
// be put there or drive there. True on sand/promenade/sea, away from any street.
export const BEACH_EDGE = 76;
export function offLimits(map, x, z) {
  return x < coastAt(map, z) + BEACH_EDGE && !onRoad(map, x, z, 0.5);
}

// The real cycle network (map.bikePaths: [{ pts: [[x, z], ...], width }], from the map builder when present).
// A grid of path pieces, worked out once per map.
const bikeCache = new WeakMap();
function bikeGrid(map) {
  let g = bikeCache.get(map);
  if (g) return g;
  g = new Map();
  for (const path of Array.isArray(map.bikePaths) ? map.bikePaths : []) {
    const pts = path && (path.pts || path), w = (path && (path.width || path.w)) || 2.5;
    if (!Array.isArray(pts)) continue;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      if (!a || !b || !Number.isFinite(a[0] + a[1] + b[0] + b[1])) continue;
      const seg = { ax: a[0], az: a[1], bx: b[0], bz: b[1], r: w / 2 };
      for (let cx = Math.floor((Math.min(a[0], b[0]) - 3) / CELL); cx <= Math.floor((Math.max(a[0], b[0]) + 3) / CELL); cx++) {
        for (let cz = Math.floor((Math.min(a[1], b[1]) - 3) / CELL); cz <= Math.floor((Math.max(a[1], b[1]) + 3) / CELL); cz++) {
          const k = cx * 4096 + cz;
          if (!g.has(k)) g.set(k, []);
          g.get(k).push(seg);
        }
      }
    }
  }
  bikeCache.set(map, g);
  return g;
}
// the nearest cycle-lane piece within reach: { seg, d } or null
export function bikePathNear(map, x, z, reach = 0) {
  const list = bikeGrid(map).get(Math.floor(x / CELL) * 4096 + Math.floor(z / CELL));
  if (!list) return null;
  let best = null, bd = Infinity;
  for (const s of list) {
    const dx = s.bx - s.ax, dz = s.bz - s.az, l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / l2));
    const d = Math.hypot(x - s.ax - dx * t, z - s.az - dz * t) - s.r;
    if (d < bd) { bd = d; best = s; }
  }
  return best && bd <= reach ? { seg: best, d: bd } : null;
}
export const onBikePath = (map, x, z) => !!bikePathNear(map, x, z, 0);
