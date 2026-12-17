// Little driving games that need no menu and no button, you just drive into them:
//  - speed cameras (מצלמת מהירות) on the big roads: they flash and score how fast you went past (best per camera)
//  - stunt jumps: every ramp in the city is one; take off from it and land after real air time to tick it off
// Pure logic: no DOM, no three.js. world.acts = { best: {camId: kmh}, stunts: Set of ramp ids }.
import { features } from './surface.js';
import { emit, crime } from './score.js';

// the main roads that get a camera, and how far apart the cameras are at the least
export const CAM_ROADS = /Ayalon|Namir|Menachem Begin|Ibn Gabirol|Kibbutz Galuyot|HaYarkon|Herbert Samuel|Yehezkel Kaufman|Jabotinsky|Rokach|Dizengoff|Derekh|Shaul HaMelekh|Eilat|Yefet|Main|Cross/;
export const CAM_GAP = 550, CAM_MAX = 18, CAM_REACH = 9, CAM_MIN_KMH = 50;
const cache = new WeakMap();

export function speedCameras(map) {
  let list = cache.get(map);
  if (list) return list;
  list = [];
  // longest roads first, a camera every CAM_GAP metres or so, never two close together
  const segs = map.segs.filter((s) => CAM_ROADS.test(s.road.name || '') && s.road.width >= 7)
    .map((s) => ({ s, len: Math.hypot(s.bx - s.ax, s.bz - s.az) })).filter((q) => q.len > 30).sort((a, b) => b.len - a.len);
  for (const { s } of segs) {
    if (list.length >= CAM_MAX) break;
    const x = (s.ax + s.bx) / 2, z = (s.az + s.bz) / 2;
    if (list.some((c) => Math.hypot(c.x - x, c.z - z) < CAM_GAP)) continue;
    const yaw = Math.atan2(s.bx - s.ax, s.bz - s.az), side = s.road.width / 2 + 1;
    list.push({ id: list.length, x, z, yaw, px: x - Math.cos(yaw) * side, pz: z + Math.sin(yaw) * side, road: s.road.name, roadHe: s.road.nameHe });
  }
  cache.set(map, list);
  return list;
}

// the ramp a stunt jump starts from: id = its index in the map's ramp list
export const STUNT_AIR = 0.8;   // seconds in the air for a jump to count
export const rampList = (map) => features(map).ramps;

function acts(world) {
  return world.acts || (world.acts = { best: {}, stunts: new Set(), camT: {}, total: 0 });
}

export function stepActivities(world, dt) {
  const p = world.player, v = p.inVehicle, A = acts(world);
  if (!v || p.dead) return;
  const kmh = Math.hypot(v.speed, v.slip || 0) * 3.6;
  // speed cameras: drive past within reach; one flash per camera every few seconds
  for (const c of speedCameras(world.map)) {
    if (Math.abs(c.x - v.x) > CAM_REACH || Math.abs(c.z - v.z) > CAM_REACH) continue;
    if (Math.hypot(c.x - v.x, c.z - v.z) > CAM_REACH || world.t - (A.camT[c.id] ?? -99) < 5 || kmh < CAM_MIN_KMH) continue;
    A.camT[c.id] = world.t;
    const k = Math.round(kmh), was = A.best[c.id] || 0, record = k > was;
    if (record) A.best[c.id] = k;
    const pts = Math.max(1, Math.round((k - CAM_MIN_KMH) / 5));
    crime(world, 0, pts);
    emit(world, 'speedcam', c.px, c.pz, { id: c.id, kmh: k, best: Math.max(k, was), record, pts, road: c.road, roadHe: c.roadHe });
  }
  // stunt jumps: remember the ramp you took off from, count it when you come down after real air time
  if (v.air && v.y > 0.3) {
    if (A.from === undefined) {
      const ramps = rampList(world.map);
      let best = -1, bd = 14;
      for (let i = 0; i < ramps.length; i++) { const d = Math.hypot(ramps[i].x - v.x, ramps[i].z - v.z); if (d < bd) { bd = d; best = i; } }
      A.from = best; A.airT = 0;
    }
    A.airT += dt;
  } else if (A.from !== undefined) {
    if (A.from >= 0 && A.airT >= STUNT_AIR) {
      const fresh = !A.stunts.has(A.from);
      A.stunts.add(A.from);
      const pts = fresh ? 25 : 5;
      crime(world, 0, pts);
      emit(world, 'stunt', v.x, v.z, { ramp: A.from, fresh, found: A.stunts.size, total: rampList(world.map).length, secs: A.airT, pts });
    }
    A.from = undefined;
  }
}
