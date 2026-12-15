// Parked cars along the kerbs. Every parking spot is worked out from the map alone (same on every visit):
// plenty at blue-and-white kerbs, a few at plain grey ones, none at red-and-white, by bus stops, at junctions
// or near zebra crossings. Some are half up on the pavement, the Israeli way, and scooters stand on the pavement.
// Far away they are only data (the renderer draws them as cheap instanced bodies); close to you they become
// real vehicles you can steal, crash and blow up. Back far away, an untouched one goes back to being data;
// one that was moved or damaged is simply gone.
import { buildingAt } from './map.js';
import { offLimits } from './surface.js';
import { spawnVehicle } from './vehicle.js';
import { CAPS } from './spawn.js';

// Switched off: the owner did not enjoy it. Kept here, disabled, in case it is wanted again.
export const PARKING_ON = false;
export const LIVE_NEAR = 50, LIVE_FAR = 70;   // become real inside this, go back to data beyond that
export const PARK_LIVE = 12;                    // at most this many real parked vehicles at once
export const POLICE_ROOM = 8;                   // always leave this much of the vehicle cap for the police
const CELL = 60;
const cache = new WeakMap();
const hash = (a, b) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };   // the kerb painter's hash (render/city.js)
const SHOPPY = /Dizengoff|Allenby|King George|Ben Yehuda|Ibn Gabirol|Shenkin|Sheinkin|Herzl|Rothschild|Bograshov|Frishman|Gordon|Nahalat Binyamin|Yefet/i;
export const PARK_SHAPES = ['sedan', 'sedan', 'sedan', 'suv', 'suv', 'hatch', 'hatch', 'city', 'city', 'van', 'pickup', 'sedan'];

// the kerb paint on one side of one road piece, as the city renderer draws it
export function kerbKind(r, side, seg) {
  if (r.width <= 6) return 'none';
  if (r.level || r.width >= 16) return 'none';
  const h = hash(r.id * 3 + side, seg);
  if (r.width >= 12) return h < 0.5 ? 'rw' : 'grey';
  if (SHOPPY.test(r.name)) return h < 0.55 ? 'bw' : h < 0.8 ? 'rw' : 'grey';
  return h < 0.35 ? 'bw' : h < 0.5 ? 'rw' : 'grey';
}

export function parkingSpots(map) {
  let s = cache.get(map);
  if (s) return s;
  s = { list: [], grid: new Map() };
  // places nothing may park: bus stops, traffic lights, street furniture
  const keep = [];
  for (const q of map.street || []) keep.push(q);
  const kgrid = new Map();
  for (const q of keep) { const k = Math.floor(q.x / CELL) * 4096 + Math.floor(q.z / CELL); if (!kgrid.has(k)) kgrid.set(k, []); kgrid.get(k).push(q); }
  const clearOf = (x, z) => {
    const list = kgrid.get(Math.floor(x / CELL) * 4096 + Math.floor(z / CELL)) || [];
    for (const q of list) {
      const r = q.type === 'bus' ? 14 : q.type === 'light' ? 12 : 1.6;
      if (Math.abs(q.x - x) < r && Math.abs(q.z - z) < r && Math.hypot(q.x - x, q.z - z) < r) return false;
    }
    return true;
  };
  for (const seg of map.segs) {
    const r = seg.road, len = Math.hypot(seg.bx - seg.ax, seg.bz - seg.az);
    if (len < 26 || r.width < 5) continue;
    const dx = (seg.bx - seg.ax) / len, dz = (seg.bz - seg.az) / len;
    const linkW = (j) => Math.max(0, ...map.links(r, j).map((l) => l.road.width));
    const lw0 = linkW(seg.i), lw1 = linkW(seg.i + 1);
    const t0 = (lw0 ? lw0 / 2 : 0) + 7, t1 = len - (lw1 ? lw1 / 2 + 12 : 4);   // away from junctions and the zebra crossing
    for (const side of [1, -1]) {
      const kind = kerbKind(r, side, seg.i);
      const rate = kind === 'bw' ? 0.72 : kind === 'grey' ? (r.width >= 12 ? 0.12 : 0.3) : kind === 'none' && r.width <= 6 ? 0.25 : 0;
      if (!rate) continue;
      const rx = -dz * side, rz = dx * side;   // towards this kerb
      for (let d = t0; d < t1; d += 6.3) {
        const hh = hash(seg.ax * 0.13 + d, seg.az * 0.17 + side);
        if (hh > rate) continue;
        const h2 = hash(seg.az * 0.31 + d * 1.7, seg.ax * 0.07 - side);
        const bike = h2 < 0.1;
        // half up on the pavement on the narrow streets now and then
        // traffic drives this far from the middle: a parked car must leave it room
        const lane = r.width >= 9 ? r.width / 4 : 1.3;
        let half = !bike && (r.width <= 7 ? h2 < 0.55 : h2 < 0.22);
        let off = bike ? r.width / 2 + 1.5 : half ? r.width / 2 + 0.05 : r.width / 2 - 1.05;
        if (!bike && off < lane + 2.5) { off = Math.min(r.width / 2 + 0.6, lane + 2.5); half = true; }
        const x = seg.ax + dx * d + rx * off, z = seg.az + dz * d + rz * off;
        if (!clearOf(x, z) || buildingAt(map, x, z, bike ? 0.6 : 1.4)) continue;
        if (offLimits(map, x, z)) continue;   // not on the promenade or the sand
        if (bike && buildingAt(map, x, z, 1.2)) continue;
        const yaw = bike ? Math.atan2(rx, rz) + (h2 < 0.05 ? Math.PI : 0) : Math.atan2(dx, dz) + (hash(d, seg.ax) < 0.5 ? Math.PI : 0);
        const spot = {
          id: s.list.length, x, z, yaw, type: bike ? (h2 < 0.05 ? 'moped' : 'scooter') : 'car',
          shape: PARK_SHAPES[Math.floor(hash(x, z) * PARK_SHAPES.length)], paint: Math.floor(hash(z, x) * 20), half: half ? side : 0,
          // half on the kerb: the kerb side sits higher (roll, + lifts the car's left)
          tilt: half ? ((-Math.cos(yaw) * rx + Math.sin(yaw) * rz) > 0 ? -0.07 : 0.07) : 0,
          live: null, gone: false,
        };
        s.list.push(spot);
        const k = Math.floor(x / CELL) * 4096 + Math.floor(z / CELL);
        if (!s.grid.has(k)) s.grid.set(k, []);
        s.grid.get(k).push(spot);
      }
    }
  }
  cache.set(map, s);
  return s;
}

export function spotsNear(map, x, z, r) {
  const s = parkingSpots(map), out = [];
  for (let cx = Math.floor((x - r) / CELL); cx <= Math.floor((x + r) / CELL); cx++) {
    for (let cz = Math.floor((z - r) / CELL); cz <= Math.floor((z + r) / CELL); cz++) {
      for (const q of s.grid.get(cx * 4096 + cz) || []) if (Math.abs(q.x - x) < r && Math.abs(q.z - z) < r) out.push(q);
    }
  }
  return out;
}

// turn spots near the player into real vehicles, and far ones back into data
export function stepParking(world, dt) {
  if (!PARKING_ON) return;
  world.parkT = (world.parkT || 0) - dt;
  if (world.parkT > 0) return;
  world.parkT = 0.4;
  const p = world.player, map = world.map;
  // back to data (or gone for good, when someone touched it)
  let live = 0;
  for (let i = world.vehicles.length - 1; i >= 0; i--) {
    const v = world.vehicles[i], spot = v.parkSpot;
    if (!spot) continue;
    const moved = Math.hypot(v.x - spot.x, v.z - spot.z) > 0.8 || v.hp < v.T.hp || v.dead || v.burning || v.driver !== null;
    if (moved && v.driver !== null) { spot.live = null; spot.gone = true; v.parkSpot = null; continue; }   // somebody drove off in it
    if (Math.hypot(v.x - p.x, v.z - p.z) > LIVE_FAR && v !== p.inVehicle) {
      world.vehicles.splice(i, 1);
      spot.live = null;
      if (moved) spot.gone = true;
      continue;
    }
    live++;
  }
  // spots whose vehicle was cleared away by someone else (wreck clean-up, making room for the police)
  for (const spot of spotsNear(map, p.x, p.z, LIVE_FAR + 10)) {
    if (spot.live && !world.vehicles.includes(spot.live)) { spot.live = null; spot.gone = true; }
  }
  if (!world.autoSpawn) return;
  const near = spotsNear(map, p.x, p.z, LIVE_NEAR);
  near.sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
  for (const spot of near) {
    if (live >= PARK_LIVE || world.vehicles.length >= CAPS.vehicles - POLICE_ROOM) break;
    if (spot.live || spot.gone || Math.hypot(spot.x - p.x, spot.z - p.z) > LIVE_NEAR) continue;
    // something is standing on the spot (a wreck, a car someone left): skip it for now
    if (world.vehicles.some((o) => Math.abs(o.x - spot.x) < 3.5 && Math.abs(o.z - spot.z) < 3.5)) continue;
    const v = spawnVehicle(world, spot.type, spot.x, spot.z, spot.yaw, null);
    v.parkSpot = spot; v.shape = spot.shape; v.paint = spot.paint; v.tilt = spot.tilt;
    spot.live = v;
    live++;
  }
}

// is this one of the real parked vehicles (for the vehicle caps)
export const isParked = (v) => !!v.parkSpot;
