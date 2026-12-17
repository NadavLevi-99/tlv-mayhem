// Chase set pieces (builder chase2): things that happen AHEAD of you on the road, placed by walking the street
// network from where you are in the direction you drive. Each one comes with a warning (a 'setpiece' event the
// HUD turns into a banner) and a way past it:
//   roadblock (3★+): two police cars across the street with a gap on one side; one of them is light enough to
//                    smash out of the way (that is a takedown).
//   ambush    (2★+): a police car slides out of a side street at the next junction.
//   spikes    (4★+): a spike strip over most of the road; swerve through the gap. Hit it: flat tyres.
// Never on the beach, the promenade, the market streets or inside a building. Pure logic (no DOM / three.js).
import { nearestRoad, buildingAt } from './map.js';
import { offLimits } from './surface.js';
import { emit } from './score.js';
import { CHASERS } from './heat.js';
import { spawnVehicle, VEHICLE_TYPES } from './vehicle.js';
import { wrapAngle, angleTo } from './geom.js';

// seconds between set pieces of each kind, by stars (0 = never)
export const ROADBLOCK_GAP = [0, 0, 0, 26, 18, 15];
export const AMBUSH_GAP = [0, 0, 30, 20, 16, 14];
export const SPIKES_GAP = [0, 0, 0, 0, 24, 20];
export const SPIKES_LIFE = 40;
export const PIECE_START = 7;    // seconds into a chase before the first set piece
export const WEAK_MASS = 650;    // the car in a roadblock you can smash aside
const yawOf = (dx, dz) => Math.atan2(dx, dz);

// a street point is fine for a set piece: a car street, not the beach / promenade / market, not in a building
export function goodSpot(map, x, z, r = 1.5) {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
  if (offLimits(map, x, z)) return false;
  const b = buildingAt(map, x, z, r);
  if (b && !b.tree) return false;
  const n = nearestRoad(map, x, z);
  return !!(n && !n.road.noCars && n.d < n.road.width / 2 + 0.5);
}

// Walk the streets `dist` metres from (x, z) heading `yaw`, keeping as straight as the streets allow.
// Returns { x, z, dir (heading of the street there), road, width, junctions: [{ x, z, at (metres), sides: [{ road, i, dir }] }] }
export function roadAhead(map, x, z, yaw, dist) {
  // (a few metres ahead first: standing on a junction, the street you drive along is the one ahead of you)
  const n = nearestRoad(map, x + Math.sin(yaw) * 5, z + Math.cos(yaw) * 5);
  if (!n || n.road.noCars) return null;
  let road = n.road;
  const a = road.pts[n.i], b = road.pts[n.i + 1];
  let dir = Math.cos(wrapAngle(yawOf(b[0] - a[0], b[1] - a[1]) - yaw)) >= 0 ? 1 : -1;
  let idx = dir > 0 ? n.i + 1 : n.i;
  let cx = n.x, cz = n.z, left = dist, heading = yawOf(b[0] - a[0], b[1] - a[1]) + (dir < 0 ? Math.PI : 0);
  const junctions = [];
  for (let guard = 0; guard < 80; guard++) {
    const q = road.pts[idx];
    const len = Math.hypot(q[0] - cx, q[1] - cz);
    if (len > 0.01) heading = yawOf(q[0] - cx, q[1] - cz);
    if (len >= left) {
      const k = left / (len || 1);
      return { x: cx + (q[0] - cx) * k, z: cz + (q[1] - cz) * k, dir: heading, road, width: road.width, junctions };
    }
    left -= len; cx = q[0]; cz = q[1];
    // at this point: carry straight on if the street goes on, else the straightest turn
    const opts = [];
    const ni = idx + dir;
    if (ni >= 0 && ni < road.pts.length) opts.push({ road, i: ni, dir, straight: true });
    for (const l of map.links(road, idx)) for (const d of [1, -1]) {
      const li = l.i + d;
      if (li >= 0 && li < l.road.pts.length && !l.road.noCars) opts.push({ road: l.road, i: li, dir: d });
    }
    let best = null, bt = Infinity;
    const sides = [];
    for (const o of opts) {
      const p2 = o.road.pts[o.i], turn = Math.abs(wrapAngle(yawOf(p2[0] - cx, p2[1] - cz) - heading));
      if (turn > 2.5) continue;   // straight back
      if (!o.straight && turn > 0.8) sides.push({ ...o, turn });
      const score = turn - (o.straight ? 0.35 : 0);
      if (score < bt) { bt = score; best = o; }
    }
    if (sides.length) junctions.push({ x: cx, z: cz, at: dist - left, sides });
    if (!best) return null;
    road = best.road; idx = best.i; dir = best.dir;
  }
  return null;
}

// the point `d` metres down a side street from a junction (for an ambush car to come out of)
function downSide(map, j, side, d) {
  const road = side.road, pts = road.pts;
  let idx = side.i, cx = j.x, cz = j.z, left = d;
  for (let g = 0; g < 20; g++) {
    const q = pts[idx];
    if (!q) return null;
    const len = Math.hypot(q[0] - cx, q[1] - cz);
    if (len >= left) { const k = left / (len || 1); return { x: cx + (q[0] - cx) * k, z: cz + (q[1] - cz) * k }; }
    left -= len; cx = q[0]; cz = q[1]; idx += side.dir;
  }
  return null;
}

// in front of you (not round a corner behind you)
const inFront = (p, yaw, x, z, min = 35) => (x - p.x) * Math.sin(yaw) + (z - p.z) * Math.cos(yaw) > min;
function heading(p) {
  const v = p.inVehicle;
  if (v && Math.abs(v.speed) > 1) return v.yaw + (v.speed < 0 ? Math.PI : 0);
  return v ? v.yaw : p.yaw;
}

// ---- the three set pieces (each returns what it made, or null when there was no good place) ----

export function placeRoadblock(world, dist = 120) {
  const p = world.player, map = world.map;
  const at = roadAhead(map, p.x, p.z, heading(p), dist);
  if (!at || at.width < 6 || !goodSpot(map, at.x, at.z, 2) || !inFront(p, heading(p), at.x, at.z)) return null;
  const across = at.dir + Math.PI / 2, ax = Math.sin(across), az = Math.cos(across);
  const L = VEHICLE_TYPES.police.len, W = at.width;
  // two cars in a V across the street, leaving a gap on one side (the pavement there is open too)
  const gapSide = world.rng() < 0.5 ? 1 : -1;
  const span = Math.max(3.2, W - 2.8);
  const n = Math.max(1, Math.min(3, Math.round(span / 4.6))), each = span / n;
  // tilt each car off square so it fits its share of the street (a narrower street: a sharper V)
  const tilt = Math.acos(Math.min(1, Math.max(0.35, (each - 0.6) / L)));
  const made = [];
  for (let k = 0; k < n; k++) {
    const off = -gapSide * (W / 2 - 0.2) + gapSide * each * (k + 0.5);
    const along = (k ? 1.2 : -1.2) * Math.sin(tilt);
    const x = at.x + ax * off + Math.sin(at.dir) * along, z = at.z + az * off + Math.cos(at.dir) * along;
    if (!goodSpot(map, x, z, 1.2)) continue;
    const v = spawnVehicle(world, 'police', x, z, across + (k ? tilt : -tilt) * gapSide, 'block');
    v.copBorn = world.t; v.piece = 'roadblock';
    made.push(v);
  }
  if (!made.length) return null;
  // the one nearer the gap is the light one: ram it aside
  const weak = made[made.length - 1];
  weak.T = { ...weak.T, mass: WEAK_MASS, hp: 80 };
  weak.weak = true; weak.hp = Math.min(weak.hp, 80);
  emit(world, 'setpiece', at.x, at.z, { kind: 'roadblock', ids: made.map((v) => v.id), gapX: at.x + ax * gapSide * (W / 2 - 1.2), gapZ: at.z + az * gapSide * (W / 2 - 1.2) });
  return made;
}

export function placeAmbush(world) {
  const p = world.player, map = world.map;
  const at = roadAhead(map, p.x, p.z, heading(p), 130);
  if (!at) return null;
  for (const j of at.junctions) {
    if (j.at < 45 || j.at > 115 || !inFront(p, heading(p), j.x, j.z, 25)) continue;
    const side = j.sides[Math.floor(world.rng() * j.sides.length)];
    const s = downSide(map, j, side, 26 + world.rng() * 10);
    if (!s || !goodSpot(map, s.x, s.z, 1.2)) continue;
    if (Math.hypot(s.x - p.x, s.z - p.z) < 40) continue;
    const v = spawnVehicle(world, 'police', s.x, s.z, angleTo(s.x, s.z, j.x, j.z), 'cop');
    v.speed = 13; v.copBorn = world.t; v.piece = 'ambush';
    // it shoots out of the side street: it does not see you until it is out
    emit(world, 'setpiece', j.x, j.z, { kind: 'ambush', id: v.id });
    emit(world, 'siren', s.x, s.z);
    return v;
  }
  return null;
}

export function placeSpikes(world, dist = 125) {
  const p = world.player, map = world.map;
  const at = roadAhead(map, p.x, p.z, heading(p), dist);
  if (!at || !goodSpot(map, at.x, at.z, 1.5) || !inFront(p, heading(p), at.x, at.z)) return null;
  const W = at.width, gapSide = world.rng() < 0.5 ? 1 : -1;
  const half = Math.max(2, W * 0.36);   // covers about 70% of the street
  const off = -gapSide * (W / 2 - half - 0.2);
  const across = at.dir + Math.PI / 2;
  const s = { id: world.nextId++, x: at.x + Math.sin(across) * off, z: at.z + Math.cos(across) * off, yaw: at.dir, half, t0: world.t, hits: 0 };
  (world.spikes || (world.spikes = [])).push(s);
  emit(world, 'setpiece', s.x, s.z, { kind: 'spikes', id: s.id });
  return s;
}

// a vehicle that moved from (x0, z0) to (x1, z1) this step: did it roll over the strip
export function crossedSpikes(s, x0, z0, x1, z1, wid = 1.9) {
  const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw);
  const a0 = (x0 - s.x) * fx + (z0 - s.z) * fz, a1 = (x1 - s.x) * fx + (z1 - s.z) * fz;
  if (Math.sign(a0) === Math.sign(a1) && Math.abs(a1) > 0.25) return false;
  const lat = (x1 - s.x) * fz - (z1 - s.z) * fx;
  return Math.abs(lat) < s.half + wid * 0.4;
}

function stepSpikes(world) {
  const list = world.spikes;
  if (!list || !list.length) return;
  const p = world.player;
  for (let k = list.length - 1; k >= 0; k--) {
    const s = list[k];
    if (world.t - s.t0 > SPIKES_LIFE || Math.hypot(s.x - p.x, s.z - p.z) > 260 || s.hits >= 3) { list.splice(k, 1); continue; }
    for (const v of world.vehicles) {
      if (v.dead || v.ox === undefined || (v.y || 0) > 0.6 || v.T.tank) continue;
      if (Math.abs(v.x - s.x) > 12 || Math.abs(v.z - s.z) > 12) continue;
      if (!crossedSpikes(s, v.ox, v.oz, v.x, v.z, v.T.wid)) continue;
      if (v.spikedBy === s.id) continue;
      v.spikedBy = s.id; s.hits++;
      if (!v.flat) v.flat = [0, 0, 0, 0];
      const a = Math.floor(world.rng() * 4), b = (a + 1 + Math.floor(world.rng() * 3)) % 4;
      for (const i of [a, b]) if (!v.flat[i]) { v.flat[i] = 1; emit(world, 'tyre', v.x, v.z, { id: v.id, i }); }
      if (v.driver === 'player') emit(world, 'spiked', v.x, v.z, { id: v.id });
      else if (v.driver === 'cop' || v.driver === 'block') {
        // their own strip: the police car slews round and is out of it
        v.speed *= 0.45; v.yawRate += (world.rng() < 0.5 ? -1 : 1) * 3.2; v.slip += (world.rng() - 0.5) * 6;
        v.driver = null; v.ai = null; v.down = world.t;
        emit(world, 'copcrash', v.x, v.z, { id: v.id, spikes: true, near: Math.hypot(v.x - p.x, v.z - p.z) < 40 });
      }
    }
  }
}

// once a step (from sim/pursuit.js): timers for each kind while they can see you
export function stepSetPieces(world, dt, level) {
  const c = world.chase, p = world.player;
  stepSpikes(world);
  // roadblock cars far behind you and out of sight are taken away (room for fresh units)
  for (let k = world.vehicles.length - 1; k >= 0; k--) {
    const v = world.vehicles[k];
    if (v.piece !== 'roadblock' || v.driver !== 'block') continue;
    const d = Math.hypot(v.x - p.x, v.z - p.z), behind = p.inVehicle && (v.x - p.x) * Math.sin(p.inVehicle.yaw) + (v.z - p.z) * Math.cos(p.inVehicle.yaw) < -30;
    if (d > 170 || (behind && d > 110)) world.vehicles.splice(k, 1);
  }
  if (!c || !c.on || p.dead || level === 0 || !p.inVehicle || (world.blockT ?? 0) > 1e6) return;   // (tests switch them off with blockT)
  const seen = !world.hunt || world.hunt.seen;
  const sp = Math.abs(p.inVehicle.speed);
  c.pieceT = c.pieceT ?? {};
  const T = c.pieceT;
  const since = world.t - c.t0;
  if (since < PIECE_START || !seen || sp < 9) return;
  // one set piece at a time: a few seconds between any two
  if (world.t - (c.lastPiece ?? -99) < 6) return;
  const due = (kind, gap) => gap[level] > 0 && world.t - (T[kind] ?? c.t0 - gap[level] * 0.4) >= gap[level];
  let blocks = 0, cars = 0;
  for (const v of world.vehicles) if (!v.dead) { if (v.driver === 'block') blocks++; else if (v.driver === 'cop') cars++; }
  if (due('spikes', SPIKES_GAP)) { const s = placeSpikes(world); T.spikes = s ? world.t : world.t - SPIKES_GAP[level] + 3; if (s) { c.lastPiece = world.t; return; } }
  if (due('roadblock', ROADBLOCK_GAP) && blocks <= 2 && cars + blocks + 2 <= 9) { const r = placeRoadblock(world); T.roadblock = r ? world.t : world.t - ROADBLOCK_GAP[level] + 3; if (r) { c.lastPiece = world.t; return; } }
  // (an ambush is how backup arrives: only while there is room for another unit at these stars)
  if (due('ambush', AMBUSH_GAP) && cars < CHASERS[level]) { const a = placeAmbush(world); T.ambush = a ? world.t : world.t - AMBUSH_GAP[level] + 3; if (a) { c.lastPiece = world.t; return; } }
}
