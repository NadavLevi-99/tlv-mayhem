// Vehicles: the one you drive, traffic, and police cars.
import { clamp, angleTo, wrapAngle, turnTowards } from './geom.js';
import { resolveCircle, nearestRoad, lineClear, randomRoadPointNear } from './map.js';
import { crime, emit } from './score.js';
import { explode, damagePed, damagePlayer } from './combat.js';
import { spawnPed, knockPed, PED_CAP } from './ped.js';
import { SURFACES, surfaceAt, featuresNear, groundHeight, crossedBump, offLimits } from './surface.js';
import { signalAtPoint, lightFor, axisOf, stopDist, checkRedLight } from './traffic.js';
import { stepGps } from './gps.js';
import { stepParking } from './parking.js';

// turn: how fast it can turn (rad/s), grip: sideways grip (m/s²), steer: how fast the wheel turns,
// yawResp: how quickly the body follows the wheel, brake: braking (m/s²)
export const VEHICLE_TYPES = {
  car: { len: 4.2, wid: 1.9, maxSpeed: 24, accel: 9, hp: 100, mass: 1200, turn: 2.3, grip: 26, steer: 5, yawResp: 9, brake: 20 },
  taxi: { len: 4.4, wid: 1.9, maxSpeed: 26, accel: 10, hp: 100, mass: 1300, turn: 2.3, grip: 26, steer: 5, yawResp: 9, brake: 20 },
  sherut: { len: 5.4, wid: 2.0, maxSpeed: 22, accel: 7, hp: 150, mass: 2200, turn: 1.6, grip: 13, steer: 3.2, yawResp: 5, brake: 15 },   // shared taxi van
  bus: { len: 10, wid: 2.6, maxSpeed: 16, accel: 4, hp: 300, mass: 9000, turn: 1.05, grip: 9, steer: 2.2, yawResp: 3, brake: 11 },
  moped: { len: 1.9, wid: 0.8, maxSpeed: 22, accel: 11, hp: 40, mass: 150, turn: 3.3, grip: 20, steer: 9, yawResp: 14, brake: 18 },
  scooter: { len: 1.2, wid: 0.5, maxSpeed: 9, accel: 7, hp: 20, mass: 30, turn: 3.6, grip: 16, steer: 10, yawResp: 15, brake: 14 },
  tank: { len: 7, wid: 3.4, maxSpeed: 13, accel: 5, hp: 1500, mass: 40000, tank: true, turn: 1.4, grip: 30, steer: 4, yawResp: 6, brake: 14 },
  police: { len: 4.5, wid: 1.9, maxSpeed: 28, accel: 12, hp: 140, mass: 1400, turn: 2.5, grip: 28, steer: 6, yawResp: 10, brake: 24 },
};
export const BURN_TIME = 8;   // seconds a wrecked vehicle burns before it blows up: time to get out
export const PLAYER_ARMOR = 0.5;   // the car you drive takes this share of the damage
export const WALL_SAFE = 11, BUMP_SAFE = 8;   // impacts slower than this (m/s) do no harm
export const GRAVITY = 20;
const CAR_COLORS = 8;
// engines: gears (0 = twist-and-go, no gears), idle and red-line rpm. Only the sound and the dial use the rpm.
export const ENGINES = {
  car: { gears: 5, idle: 850, red: 6500, shift: 0.22 },
  taxi: { gears: 5, idle: 800, red: 5600, shift: 0.24 },
  police: { gears: 6, idle: 750, red: 6800, shift: 0.18 },
  sherut: { gears: 5, idle: 700, red: 4300, shift: 0.3 },
  bus: { gears: 4, idle: 600, red: 2600, shift: 0.45 },
  moped: { gears: 0, idle: 1900, red: 9500, shift: 0 },
  scooter: { gears: 0, idle: 0, red: 7000, shift: 0 },
  tank: { gears: 3, idle: 500, red: 2400, shift: 0.5 },
};

export function spawnVehicle(world, type, x, z, yaw, driver = null) {
  const T = VEHICLE_TYPES[type];
  // traffic and police never appear on the beach or the promenade: put them on the nearest street
  if ((driver === 'ai' || driver === 'cop' || driver === 'block') && offLimits(world.map, x, z)) {
    const n = nearestRoad(world.map, x, z);
    if (n) { x = n.x; z = n.z; }
  }
  const v = {
    id: world.nextId++, type, T, x, z, yaw, speed: 0, hp: T.hp, driver,
    burning: false, burnT: 0, dead: false, deadT: 0, byPlayer: false,
    color: Math.floor(world.rng() * CAR_COLORS), ai: null, stuckT: 0, panicT: 0, shootT: 0,
    // sideways slide (m/s, + = to the right), turning speed, steering wheel (-1..1)
    slip: 0, yawRate: 0, steer: 0,
    // height above the ground, its speed, nose-up pitch, roll and how fast it spins over
    y: 0, vy: 0, pitch: 0, roll: 0, rollV: 0, air: false,
    // springy body on the wheels (looks only): pitch, roll, squash and their speeds
    sp: 0, spv: 0, sr: 0, srv: 0, sy: 0, syv: 0,
    // engine (player only): gear (-1 = reverse), rpm as a share of the red line; dmg: dents by side (see dent())
    gear: 1, rpm: 0, shiftT: 0, lean: 0, wheelie: 0, dmg: null,
  };
  world.vehicles.push(v);
  return v;
}

// circles along the body used for collisions: [offset along the length, radius]
function circles(v) {
  const r = v.T.wid / 2 + 0.25, e = Math.max(0, v.T.len / 2 - r);
  if (v.T.len > 7) return [[-e, r], [0, r], [e, r]];
  if (v.T.len > 3) return [[-e, r], [e, r]];
  return [[0, r]];
}

export function damageVehicle(world, v, amount, byPlayer = false) {
  if (v.dead || amount <= 0) return;
  if (v.driver === 'player') amount *= PLAYER_ARMOR;
  v.hp -= amount;
  if (byPlayer) v.byPlayer = true;
  if (v.hp <= 0 && !v.burning) {
    v.burning = true;
    v.burnT = 0;
    emit(world, 'fire', v.x, v.z);
    if (v.driver === 'ai' || v.driver === 'cop' || v.driver === 'block') bail(world, v, v.driver === 'cop');
  }
}

// Visible damage. A blow at a point on the body dents that side: f(ront), r(ear), l(eft), s (right side).
// 0 = like new, 1 = crushed. The lamps on a dented end break, a bumper hangs and then falls off.
export function dent(world, v, px, pz, amount) {
  if (v.dead || !(amount > 0) || v.T.tank) return;
  const d = v.dmg || (v.dmg = { f: 0, r: 0, l: 0, s: 0, ver: 0 });
  const sn = Math.sin(v.yaw), cs = Math.cos(v.yaw), ox = px - v.x, oz = pz - v.z;
  const a = (ox * sn + oz * cs) / (v.T.len / 2), c = (-ox * cs + oz * sn) / (v.T.wid / 2);
  const k = Math.min(0.6, (amount / v.T.hp) * 2.2);
  const side = Math.abs(a) >= Math.abs(c) * 0.8 ? (a >= 0 ? 'f' : 'r') : c >= 0 ? 's' : 'l';
  const before = d[side];
  d[side] = Math.min(1, d[side] + k);
  // the stage of each end: 1 = lamps broken, 2 = bumper hanging, 3 = bumper gone
  const stage = (x) => (x > 0.8 ? 3 : x > 0.5 ? 2 : x > 0.28 ? 1 : 0);
  if ((side === 'f' || side === 'r') && stage(d[side]) !== stage(before)) {
    d.ver++;
    if (stage(d[side]) === 3) emit(world, 'bumperoff', px, pz, { id: v.id, rear: side === 'r' });
    else if (stage(d[side]) === 1) emit(world, 'glass', px, pz);
  } else if (Math.abs(d[side] - before) > 0.04) d.ver++;
}

// The garage: good as new again (hp, dents, lamps, bumpers, a fire under the bonnet).
export function repairVehicle(world, v) {
  if (!v || v.dead) return false;
  v.hp = v.T.hp;
  v.dmg = null;
  v.burning = false; v.burnT = 0;
  if (v.flipped) { v.flipped = false; v.roll = 0; }
  if (world) emit(world, 'repair', v.x, v.z, { id: v.id });
  return true;
}

function sidePoint(world, v, side = 1) {
  const off = v.T.wid / 2 + 0.9;
  return resolveCircle(world.map, v.x - Math.cos(v.yaw) * off * side * -1, v.z + Math.sin(v.yaw) * off * side * -1, 0.4);
}

function bail(world, v, cop) {
  v.driver = null;
  if (world.peds.length >= PED_CAP) return null;
  const s = sidePoint(world, v, 1);
  const ped = spawnPed(world, s.x, s.z, { cop });
  if (!cop) { ped.state = 'flee'; ped.fleeX = v.x; ped.fleeZ = v.z; ped.fleeT = 8; }
  v.driver = null;
  return ped;
}

function destroyVehicle(world, v) {
  v.dead = true; v.burning = false; v.speed = 0; v.slip = 0; v.yawRate = 0; v.deadT = 0;
  const p = world.player;
  if (p.inVehicle === v) { p.inVehicle = null; v.driver = null; p.hp = 0; }
  v.driver = null;
  if (v.byPlayer) { world.stats.wrecks++; crime(world, 10, v.type === 'police' ? 40 : 25); }
  explode(world, v.x, v.z, 8, v.byPlayer);
}

export function tryEnterExit(world) {
  const p = world.player;
  if (p.dead) return;
  if (p.inVehicle) {
    const v = p.inVehicle;
    const s = sidePoint(world, v, 1);
    p.x = s.x; p.z = s.z; p.yaw = v.yaw;
    if (Math.abs(v.speed) > 8) damagePlayer(world, Math.abs(v.speed) * 1.5);
    v.driver = null; p.inVehicle = null;
    emit(world, 'door', p.x, p.z);
    return;
  }
  let best = null, bd = Infinity;
  for (const v of world.vehicles) {
    if (v.dead) continue;
    const d = Math.hypot(v.x - p.x, v.z - p.z);
    if (d < Math.max(3, v.T.len / 2 + 1.5) && d < bd) { bd = d; best = v; }
  }
  if (!best) return;
  if (best.driver === 'ai') { bail(world, best, false); crime(world, 8, 5); emit(world, 'steal', best.x, best.z); }
  else if (best.driver === 'cop') { bail(world, best, true); crime(world, 30, 15); emit(world, 'steal', best.x, best.z); }
  // swapping cars where no officer can see you throws the search off
  const h = world.hunt;
  if (h && world.heat > 0 && world.t - h.seenT > 1) h.seenT -= SWAP_BONUS;
  best.driver = 'player'; best.ai = null;
  p.inVehicle = best; p.x = best.x; p.z = best.z;
  emit(world, 'door', p.x, p.z);
}
export const SWAP_BONUS = 4;   // seconds knocked off the search when you change cars unseen

// ---- driving by computer ----

function initAi(world, v, towards) {
  const n = nearestRoad(world.map, v.x, v.z);
  if (!n) return null;
  const a = n.road.pts[n.i], b = n.road.pts[n.i + 1];
  let dir;
  if (towards) dir = Math.hypot(b[0] - towards.x, b[1] - towards.z) < Math.hypot(a[0] - towards.x, a[1] - towards.z) ? 1 : -1;
  else dir = Math.abs(wrapAngle(angleTo(a[0], a[1], b[0], b[1]) - v.yaw)) < Math.PI / 2 ? 1 : -1;
  v.ai = { road: n.road, i: dir === 1 ? n.i + 1 : n.i, dir, direct: false };
  return v.ai;
}

// shift: metres further right (+) or left (-) of the normal lane
function laneTarget(a, shift = 0) {
  const pts = a.road.pts, p = pts[a.i], q = pts[a.i - a.dir] || p;
  let fx = p[0] - q[0], fz = p[1] - q[1];
  const len = Math.hypot(fx, fz) || 1;
  fx /= len; fz /= len;
  const lane = (a.road.width >= 9 ? a.road.width / 4 : 1.3) + shift;
  return [p[0] - fz * lane, p[1] + fx * lane];
}

// pick where to go after reaching point a.i; `score` (optional) rates an option, lower is better
function advance(world, a, score) {
  const pts = a.road.pts, map = world.map;
  const options = [];
  const ni = a.i + a.dir;
  if (ni >= 0 && ni < pts.length) options.push({ road: a.road, i: ni, dir: a.dir, straight: true });
  for (const l of map.links(a.road, a.i)) {
    for (const d of [1, -1]) {
      const li = l.i + d;
      if (li >= 0 && li < l.road.pts.length) options.push({ road: l.road, i: li, dir: d });
    }
  }
  const back = a.i - a.dir;
  let pick;
  if (score) {
    let bs = Infinity;
    for (const o of options) { const s = score(o); if (s < bs) { bs = s; pick = o; } }
  } else {
    const straight = options.find((o) => o.straight);
    const turns = options.filter((o) => !o.straight);
    pick = straight && (!turns.length || world.rng() > 0.3) ? straight : turns.length ? world.rng.pick(turns) : null;
  }
  if (!pick && back >= 0 && back < pts.length) pick = { road: a.road, i: back, dir: -a.dir };
  if (pick) { a.road = pick.road; a.i = pick.i; a.dir = pick.dir; }
}

function driveTo(v, tx, tz, want, dt, turnRate) {
  const ang = angleTo(v.x, v.z, tx, tz);
  const diff = Math.abs(wrapAngle(ang - v.yaw));
  if (diff > 0.7) want = Math.min(want, 5);
  v.yaw = turnTowards(v.yaw, ang, turnRate * dt * clamp(Math.abs(v.speed) / 3, 0.35, 1));
  v.speed += clamp(want - v.speed, -v.T.accel * 2.5 * dt, v.T.accel * dt);
}

// what is in the way ahead: a vehicle, a person, the player, or null
function blockedAhead(world, v, ignore) {
  const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw);
  const reach = v.T.len / 2 + 4 + Math.abs(v.speed) * 0.5;
  const check = (x, z, pad) => {
    const dx = x - v.x, dz = z - v.z;
    const ahead = dx * fx + dz * fz;
    if (ahead < 0.5 || ahead > reach + pad) return false;
    return Math.abs(dx * fz - dz * fx) < v.T.wid / 2 + 0.6 + pad * 0.2;
  };
  for (const o of world.vehicles) {
    if (o === v || o === ignore || !check(o.x, o.z, o.T.len / 2)) continue;
    // a moving vehicle heading the other way is passing in its own lane, not blocking mine
    if (Math.abs(o.speed) > 1 && Math.cos(o.yaw - v.yaw) < 0) continue;
    return o;
  }
  for (const ped of world.peds) if (ped.state !== 'dead' && check(ped.x, ped.z, 0)) return ped;
  const p = world.player;
  return !p.inVehicle && !p.dead && check(p.x, p.z, 0) ? p : null;
}

// Israeli drivers honk: at you when you block them or cut them off, and now and then in a queue.
export const HONK_GAP = 0.5;   // at most one honk this often around you
function honk(world, v, angry = false) {
  if (world.t < (v.honkT || 0) || world.t < (world.honkT || 0)) return false;
  const p = world.player;
  if (Math.hypot(v.x - p.x, v.z - p.z) > 90) return false;
  v.honkT = world.t + 2.5 + ((v.id * 7.31 + world.t * 3.7) % 3);
  world.honkT = world.t + HONK_GAP;
  emit(world, 'honk', v.x, v.z, { id: v.id, angry, kind: v.id % 3, big: v.T.mass > 3000 });
  return true;
}

// a red (or amber) light ahead on my road: metres left to the stop line, or -1 when free to go
function lightAhead(world, v, a) {
  const pts = a.road.pts;
  let dist = Math.hypot(pts[a.i][0] - v.x, pts[a.i][1] - v.z);
  for (let j = a.i, n = 0; n < 3 && j >= 0 && j < pts.length && dist < 45; n++, j += a.dir) {
    if (n > 0) dist += Math.hypot(pts[j][0] - pts[j - a.dir][0], pts[j][1] - pts[j - a.dir][1]);
    const sig = signalAtPoint(world.map, a.road, j);
    if (!sig) continue;
    // once inside a junction, its other nodes (a bend, a wide crossing) do not stop me again
    const dSig = Math.hypot(v.x - sig.x, v.z - sig.z);
    if (dSig < stopDist(a.road) - 0.5) v.inSig = sig.id;
    if (v.inSig === sig.id && dSig < 30) return -1;
    const q = pts[j - a.dir] || pts[j + a.dir];
    const heading = j - a.dir >= 0 && j - a.dir < pts.length ? Math.atan2(pts[j][0] - q[0], pts[j][1] - q[1]) : v.yaw;
    const state = lightFor(sig, axisOf(sig, heading), world.t);
    const left = dist - stopDist(a.road);
    if (state === 'green') { if (left < 3) v.inSig = sig.id; return -1; }
    if (left < -1) { v.inSig = sig.id; return -1; }   // already in the junction: clear it
    // amber and too close to stop nicely: go through
    if (state === 'amber' && left < 2 + Math.abs(v.speed) * 0.35) { v.inSig = sig.id; return -1; }
    return Math.max(0, left);
  }
  return -1;
}

function stepAi(world, v, dt) {
  const a = v.ai || initAi(world, v);
  if (!a) return;
  v.asideT = Math.max(0, (v.asideT || 0) - dt);
  v.passT = Math.max(0, (v.passT || 0) - dt);
  // pull over to the right for a horn; swing out round something parked in the lane
  const shift = v.asideT > 0 ? 1.7 : v.passT > 0 ? -3.2 : 0;
  let [tx, tz] = laneTarget(a, shift);
  if (Math.hypot(tx - v.x, tz - v.z) < 4.5) advance(world, a);
  else if (shift) {
    // moving across: aim a few metres ahead on the shifted line, so the car really moves over
    const q = a.road.pts[a.i - a.dir];
    if (q) {
      const p0 = a.road.pts[a.i];
      let fx = p0[0] - q[0], fz = p0[1] - q[1];
      const l = Math.hypot(fx, fz) || 1; fx /= l; fz /= l;
      const along = (tx - v.x) * fx + (tz - v.z) * fz;
      if (along > 7) { tx -= fx * (along - 7); tz -= fz * (along - 7); }
    }
  }
  let want = Math.min(v.T.maxSpeed * 0.45, 10);
  v.panicT = Math.max(0, v.panicT - dt);
  v.waitLight = false;
  const p = world.player, pv = p.inVehicle;
  if (v.panicT > 0) want = v.T.maxSpeed * 0.8;
  else {
    const stop = lightAhead(world, v, a);
    if (stop >= 0) {
      want = Math.min(want, stop < 0.6 ? 0 : 1.5 + stop * 0.7);
      v.waitLight = stop < 8;
    }
    const block = blockedAhead(world, v, v.passT > 0 ? v.passing : null);
    if (block) {
      const veh = block.T ? block : null;
      v.queued = !!(veh && (veh.waitLight || veh.queued) && veh.driver === 'ai');
      want = 0;
      v.stuckT += dt;
      if (block === p || block === pv) {
        // you are in the way: lean on the horn
        if (v.stuckT > 0.8) honk(world, v, true);
      } else if (veh && !v.queued && Math.abs(veh.speed) < 0.5 && v.stuckT > 1.5 && !v.waitLight) {
        // a parked or broken-down car in my lane: go round it
        v.passT = 3.5; v.passing = veh; v.stuckT = 0;
      } else if (v.queued && v.stuckT > 4 && ((v.id * 13 + Math.floor(world.t * 2)) % 23) === 0) honk(world, v);
      if (v.stuckT > 9 && !v.queued) { a.dir = -a.dir; a.i = clamp(a.i + a.dir, 0, a.road.pts.length - 1); v.stuckT = 0; }
    } else {
      v.queued = false;
      v.stuckT = Math.max(0, v.stuckT - dt);
      if (v.passT > 0) want = Math.min(want, 6);
    }
    // your car right in front: cut off (honk at once) or just in the way (honk soon)
    if (pv && !block) {
      const dx = pv.x - v.x, dz = pv.z - v.z, fx = Math.sin(v.yaw), fz = Math.cos(v.yaw);
      const ahead = dx * fx + dz * fz;
      if (ahead > 0 && ahead < v.T.len / 2 + pv.T.len / 2 + 5 && Math.abs(dx * fz - dz * fx) < 2.5 && (Math.cos(pv.yaw - v.yaw) < 0.8 || Math.abs(pv.speed) < 1)) {
        want = 0;
        v.stuckT += 2 * dt;
        if (Math.abs(v.speed) > 4 || v.stuckT > 0.8) honk(world, v, true);
      }
    }
    if (v.asideT > 0) want = Math.min(want, 2.5);
  }
  driveTo(v, tx, tz, want, dt, 2.6);
}

// the player's horn: cars ahead of you move over to the right and let you by
function hornHeard(world, v) {
  if (world.t < (v.hornHeardT || 0)) return;
  v.hornHeardT = world.t + 0.25;
  const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw);
  for (const o of world.vehicles) {
    if (o === v || o.driver !== 'ai' || o.dead) continue;
    const dx = o.x - v.x, dz = o.z - v.z, d = Math.hypot(dx, dz);
    if (d > 32 || d < 0.1) continue;
    if ((dx * fx + dz * fz) / d < 0.35) continue;   // only those in front
    o.asideT = 3;
    o.passT = 0;
  }
  // people on the road step back too
  for (const q of world.peds) {
    if (q.state === 'dead' || q.cop) continue;
    const dx = q.x - v.x, dz = q.z - v.z, d = Math.hypot(dx, dz);
    if (d < 14 && d > 0.1 && (dx * fx + dz * fz) / d > 0.5) q.hornT = world.t;
  }
}

// The police drive to where you really are while someone sees you (world.hunt.seen), otherwise to
// where you were last seen, then search the streets around it. Close behind you they ram the back
// corner of your car to spin it out.
function stepCop(world, v, dt) {
  const p = world.player, map = world.map, h = world.hunt;
  const known = !h || h.seen;
  const d = Math.hypot(p.x - v.x, p.z - v.z);
  const fast = v.T.maxSpeed * 0.8;
  let goal;
  if (known) { goal = p; v.goal = null; }
  else {
    // search: first the spot where you vanished, then random streets around it
    const g = v.goal;
    if (!g || g.hunt !== h.seenT || Math.hypot(g.x - v.x, g.z - v.z) < 10 || world.t > g.until) {
      const first = !g || g.hunt !== h.seenT;
      const n = first ? null : randomRoadPointNear(map, h.x, h.z, 5, Math.max(20, h.r), world.rng);
      v.goal = { x: n ? n.x : h.x, z: n ? n.z : h.z, hunt: h.seenT, until: world.t + 9 };
      if (v.ai) v.ai.direct = true;   // pick a fresh route
    }
    goal = v.goal;
  }
  // you fled onto the beach: they come to the promenade edge (officers go on foot from there, see heat.js)
  const onBeach = offLimits(map, p.x, p.z);
  if (onBeach) {
    const n = nearestRoad(map, p.x, p.z);
    if (n) goal = { x: n.x, z: n.z };
  }
  const gd = Math.hypot(goal.x - v.x, goal.z - v.z);
  if (known && !onBeach && d < 50 && lineClear(map, v.x, v.z, p.x, p.z)) {
    if (v.ai) v.ai.direct = true;
    const stop = !p.inVehicle && d < 9;
    let tx = p.x, tz = p.z, want = stop ? 0 : fast;
    const pv = p.inVehicle;
    if (pv && !stop && Math.abs(pv.speed) < 3 && d < 11) want = 0;   // you stopped: box you in, no need to ram
    else if (pv && !stop) {
      // aim where the car is going, and when close at its back corner
      const sx = Math.sin(pv.yaw), cz = Math.cos(pv.yaw);
      const vx = sx * pv.speed - cz * pv.slip, vz = cz * pv.speed + sx * pv.slip;
      const lead = clamp(d / 25, 0.15, 0.8);
      tx += vx * lead; tz += vz * lead;
      if (d < 12) {
        if (!v.pitSide) v.pitSide = (v.x - p.x) * -cz + (v.z - p.z) * sx >= 0 ? 1 : -1;
        const side = v.pitSide;
        // line up beside the back corner, then turn into it
        const k = d < 6.5 ? 0.5 : 1.6;
        tx += -sx * 1.4 - cz * side * k; tz += -cz * 1.4 + sx * side * k;
        want = Math.max(fast, Math.abs(pv.speed) + 5);
      } else { want = v.T.maxSpeed * 0.95; v.pitSide = 0; }
    }
    driveTo(v, tx, tz, Math.min(want, v.T.maxSpeed), dt, 3.4);
  } else if (!known && gd < 60 && lineClear(map, v.x, v.z, goal.x, goal.z)) {
    if (v.ai) v.ai.direct = true;
    driveTo(v, goal.x, goal.z, fast * 0.6, dt, 3);
  } else {
    let a = v.ai;
    if (!a || a.direct) a = initAi(world, v, goal);
    if (!a) return;
    const [tx, tz] = laneTarget(a);
    if (Math.hypot(tx - v.x, tz - v.z) < 5) {
      const node = a.road.pts[a.i];
      const want = angleTo(node[0], node[1], goal.x, goal.z);
      advance(world, a, (o) => {
        const q = o.road.pts[o.i];
        return Math.abs(wrapAngle(angleTo(node[0], node[1], q[0], q[1]) - want));
      });
    }
    driveTo(v, tx, tz, fast * (known ? 0.85 : 0.65), dt, 3);
  }
  // wedged against something: hop back onto the street
  if (Math.abs(v.speed) < 1.2 && d > 12) {
    v.stuckT += dt;
    if (v.stuckT > 2.5) {
      const n = nearestRoad(map, v.x, v.z);
      if (n) { v.x = n.x; v.z = n.z; v.yaw = angleTo(v.x, v.z, goal.x, goal.z); v.ai = null; v.slip = 0; }
      v.stuckT = 0;
    }
  } else v.stuckT = 0;
}

export const NITRO_MAX = 3;
export const BURNOUT_SPEED = 4;   // throttle + brake below this (m/s): wheels spin on the spot
// top speed of each gear (m/s)
export function gearTop(v, g) {
  const E = ENGINES[v.type] || ENGINES.car;
  return v.T.maxSpeed * Math.pow(g / Math.max(1, E.gears), 0.75) * 1.02;
}
// automatic gearbox: shifts up near the red line (with a short cut in power: the dip you hear), down when slow
function stepGearbox(v, th, dt) {
  const E = ENGINES[v.type] || ENGINES.car, sp = Math.abs(v.speed);
  v.shiftT = Math.max(0, (v.shiftT || 0) - dt);
  let r;
  if (!E.gears) {
    v.gear = v.speed < -0.3 ? -1 : 1;
    r = 0.12 + Math.min(1, sp / v.T.maxSpeed) * 0.72 + Math.max(0, th) * 0.14;
  } else if (v.speed < -0.3) {
    v.gear = -1;
    r = 0.12 + Math.min(1, sp / (v.T.maxSpeed * 0.35)) * 0.78;
  } else {
    if (v.gear < 1) v.gear = 1;
    if (sp / gearTop(v, v.gear) > 0.94 && v.gear < E.gears && v.shiftT <= 0 && th > 0.05) { v.gear++; v.shiftT = E.shift; }
    else if (v.gear > 1 && sp < gearTop(v, v.gear - 1) * 0.6) v.gear--;
    const idle = E.idle / E.red;
    r = idle + (1 - idle) * Math.min(1, sp / gearTop(v, v.gear));
    if (v.shiftT > 0) r *= 0.9;
  }
  // revving with the wheels spinning (or stood still with the throttle down)
  if (th > 0.05 && (v.burnout || sp < 1.5)) r = Math.max(r, 0.3 + 0.62 * th);
  v.rpm += (Math.min(1, r) - v.rpm) * Math.min(1, 14 * dt);
}

// The car you drive: its velocity is kept apart from where it points, so the tyres can lose
// their grip and the car slides, drifts and spins.
function stepPlayerDriving(world, v, input, dt) {
  const T = v.T, th = clamp(input.moveZ || 0, -1, 1), st = clamp(input.moveX || 0, -1, 1);
  const S = SURFACES[T.tank ? 'road' : v.surf] || SURFACES.road;
  const flying = v.air && v.y > 0.3;
  const twoWheels = v.type === 'moped' || v.type === 'scooter';
  v.steer += clamp(st - v.steer, -T.steer * dt, T.steer * dt);
  const s0 = v.speed;
  const sp0 = Math.abs(v.speed);
  // burnout: throttle and brake together at a standstill spins the back wheels; steer to do donuts.
  // Let go of the brake and it launches.
  const burn = !!input.brake && th > 0.3 && sp0 < BURNOUT_SPEED && !flying && !T.tank && v.type !== 'bus' && v.type !== 'scooter';
  if (burn) {
    v.burnoutT = (v.burnoutT || 0) + dt;
    v.speed += (Math.min(1.2, v.speed + 0.3) - v.speed) * Math.min(1, 3 * dt);
  } else if (v.burnout && th > 0.3 && (v.burnoutT || 0) > 0.5 && !input.brake) {
    v.speed += T.accel * 0.6;   // the launch
    v.burnoutT = 0;
  } else v.burnoutT = 0;
  v.burnout = burn;
  if (!flying && !burn) {
    const cut = v.shiftT > 0 ? 0.45 : 1;
    if (th > 0.05) v.speed += (v.speed < 0 ? T.brake : T.accel * S.accel * cut) * th * dt;
    else if (th < -0.05) v.speed += (v.speed > 0.5 ? T.brake : T.accel * 0.6) * th * dt;
    else v.speed *= Math.max(0, 1 - 0.6 * dt);
    if (S.drag && Math.abs(v.speed) > 0.5) v.speed -= Math.sign(v.speed) * S.drag * dt;
  }
  // nitro: a few seconds of extra push and top speed, slowly filling up again
  v.nitro = v.nitro ?? NITRO_MAX;
  v.boosting = !!input.boost && v.nitro > 0 && th >= 0 && !T.tank;
  if (v.boosting) { if (!flying) v.speed += T.accel * 2.2 * dt; v.nitro = Math.max(0, v.nitro - dt); }
  else v.nitro = Math.min(NITRO_MAX, v.nitro + 0.2 * dt);
  const top = (v.boosting ? T.maxSpeed * 1.45 : T.maxSpeed) * S.top;
  v.speed = Math.max(-T.maxSpeed * 0.35, v.speed);
  if (v.speed > top) v.speed = Math.max(top, Math.min(v.speed, s0 - (S.top < 1 ? 14 : 8) * dt));   // ease back down
  // handbrake: slows and lets the back step out, for drifting round corners
  const sp = Math.abs(v.speed);
  const hand = !!input.brake && sp > 4 && !flying && !burn;
  if (hand) v.speed *= Math.max(0, 1 - 0.9 * dt);
  v.spinT = Math.max(0, (v.spinT || 0) - dt);
  stepGearbox(v, th, dt);

  // turning: the wheel sets how fast the body wants to turn; less lock at speed
  let rate = (T.turn * clamp(sp / 4, 0, 1)) / (1 + sp / 28);
  if (T.tank) rate = Math.max(rate, 0.8);   // tracks turn on the spot
  // backwards on the handbrake the nose swings right round: a J-turn (it keeps swinging until it faces the other way)
  if (hand && v.speed < -3) v.jturnT = 0.9;
  v.jturnT = Math.max(0, (v.jturnT || 0) - dt);
  const jturn = v.jturnT > 0 && input.brake && Math.hypot(v.speed, v.slip) > 2;
  if (jturn) rate = T.turn * 1.7;
  else if (hand) rate *= 1.8;
  let target = -v.steer * rate * (v.speed >= -0.1 && !jturn ? 1 : -1);
  if (burn) target = -v.steer * 2.4;   // donuts round the front wheels
  if (!flying) v.yawRate += (target - v.yawRate) * Math.min(1, T.yawResp * (v.spinT > 0 ? 0.12 : 1) * dt);
  const d = v.yawRate * dt;
  v.yaw = wrapAngle(v.yaw + d);
  // the velocity keeps its direction in the world, so turning the body turns it sideways...
  if (d !== 0) {
    const c = Math.cos(d), s = Math.sin(d);
    const f = v.speed * c - v.slip * s;
    v.slip = v.slip * c + v.speed * s;
    v.speed = f;
  }
  if (burn && Math.abs(v.steer) > 0.2) v.slip += v.steer * 3 * dt;   // the tail swings out
  // ...until the tyres pull it straight again. They hold less on the handbrake, on sand and after a hit
  let grip = T.grip * S.grip;
  if (jturn) grip *= 0.12;
  else if (hand) grip *= 0.22;
  // steering into a slide (counter-steer) catches it sooner: drifts are easier to hold and to end
  else if (Math.abs(v.slip) > 2 && v.steer * v.slip > 0.3) grip *= 1.5;
  if (burn) grip *= 0.4;
  if (v.spinT > 0) grip *= 0.3;
  if (flying) grip = 0;
  const l = Math.abs(v.slip);
  if (l > 0) {
    const lost = Math.min(l, (grip + (flying ? 0 : l * 3)) * dt);
    v.slip -= Math.sign(v.slip) * lost;
    if (Math.abs(v.speed) > 1) v.speed += Math.sign(v.speed) * lost * 0.3;   // some of the slide carries on forward
  }
  v.drifting = !flying && Math.abs(v.slip) > 2.2 && sp > 5;
  if ((v.drifting || burn) && world.t >= (v.skidT || 0)) { v.skidT = world.t + 0.12; emit(world, 'skid', v.x, v.z); }
  // two wheels lean into the turn, and stand up on the back wheel with nitro
  if (twoWheels) {
    const lean = clamp(v.yawRate * Math.min(sp, 14) * 0.045, -0.55, 0.55) * (v.speed >= 0 ? -1 : 1);
    v.lean += (lean - v.lean) * Math.min(1, 8 * dt);
    const up = v.type === 'moped' && v.boosting && !flying && sp > 3 ? 0.38 : 0;
    v.wheelie += (up - v.wheelie) * Math.min(1, (up > v.wheelie ? 3 : 6) * dt);
  }
  // the horn
  v.horn = !!input.horn;
  if (v.horn) {
    if (!v.hornWas) emit(world, 'horn', v.x, v.z);
    hornHeard(world, v);
  }
  v.hornWas = v.horn;
}

// up and down: ramps, bumps, kerbs, landings, flips. x0/z0 = where the vehicle was before this step
function stepVertical(world, v, dt, x0, z0) {
  const map = world.map, near = featuresNear(map, v.x, v.z), sp = Math.abs(v.speed);
  const me = v.driver === 'player';
  if (!v.air && v.y < 0.05) {
    for (const b of near.bumps) {
      if (!crossedBump(b, x0, z0, v.x, v.z)) continue;
      // a speed bump: nothing at a crawl, a real kick taken fast
      v.vy = Math.max(v.vy, sp * 0.24 - 0.8);
      v.syv -= sp * 0.18; v.spv += sp * 0.05;
      if (me && sp > 3) emit(world, 'bump', v.x, v.z, { speed: sp });
    }
  }
  let gy = 0, gp = 0;
  if (near.ramps.length) {
    gy = groundHeight(map, v.x, v.z);
    if (gy > 0 || v.y > 0) {
      const sx = Math.sin(v.yaw) * v.T.len * 0.4, sz = Math.cos(v.yaw) * v.T.len * 0.4;
      gp = Math.atan2(groundHeight(map, v.x + sx, v.z + sz) - groundHeight(map, v.x - sx, v.z - sz), v.T.len * 0.8);
    }
  }
  const yPrev = v.y;
  if (v.air || v.vy > 0.01) {
    v.vy -= GRAVITY * dt; v.y += v.vy * dt; v.air = true;
    v.roll += v.rollV * dt;
    v.rollV *= Math.max(0, 1 - 0.3 * dt);
    // in the air the nose follows the arc
    const want = clamp(Math.atan2(v.vy, Math.max(4, sp)) * 0.8, -0.6, 0.5) * (v.speed < -0.5 ? -1 : 1);
    v.pitch += (want - v.pitch) * Math.min(1, 2.5 * dt) + (v.pitchV || 0) * dt;
  }
  if (v.y <= gy) {
    if (v.air) {
      const hit = -v.vy;
      const upside = Math.abs(wrapAngle(v.roll)) > 1.9 || Math.abs(wrapAngle(v.pitch)) > 1.9;
      if (hit > 3.5) {
        v.syv -= hit * 0.45; v.spv -= v.pitch * 2;
        if (me || hit > 7) emit(world, 'land', v.x, v.z, { hard: hit });
        if (hit > 13 && !v.T.tank) damageVehicle(world, v, (hit - 13) * 4, me);
      }
      if (upside && !v.dead) {
        // landed on its roof: it stays there, and catches fire
        v.roll = Math.PI; v.flipped = true;
        if (!v.burning) damageVehicle(world, v, v.hp + 999, v.byPlayer || me);
      }
      v.air = false; v.rollV = 0; v.pitchV = 0;
      if (hit > 5 && !upside && v.y + 0.01 >= gy) { v.vy = hit * 0.18; v.air = v.vy > 0.6; }   // a little bounce
      else v.vy = 0;
    }
    if (!v.air) {
      const rise = dt > 0 ? (gy - yPrev) / dt : 0;
      v.vy = rise > 0 ? Math.min(rise, 14) : 0;
    }
    v.y = gy;
  } else if (!v.air && v.y > gy) v.air = true;   // the ground fell away: fly with the speed we had
  if (!v.air) {
    // wheels on the ground: settle onto them (a roof stays a roof)
    v.pitch += (gp - v.pitch) * Math.min(1, 12 * dt);
    if (!v.flipped) v.roll *= Math.max(0, 1 - 8 * dt);
  }
}

// the springy body, for the renderer: leans back when you floor it, dives when you brake, rolls in turns
function stepSuspension(v, dt, s0, yaw0) {
  if (dt <= 0) return;
  const along = (v.speed - s0) / dt, turn = wrapAngle(v.yaw - yaw0) / dt;
  const big = v.T.len > 7 || v.type === 'sherut';
  const tp = clamp(along * 0.007, -0.09, 0.06), tr = big ? clamp(-v.speed * turn * 0.012, -0.15, 0.15) : clamp(-v.speed * turn * 0.006, -0.11, 0.11);
  const k = v.T.len > 7 ? 45 : 90, c = v.T.len > 7 ? 6 : 9;
  v.spv += ((tp - v.sp) * k - v.spv * c) * dt; v.sp = clamp(v.sp + v.spv * dt, -0.3, 0.3);
  v.srv += ((tr - v.sr) * k - v.srv * c) * dt; v.sr = clamp(v.sr + v.srv * dt, -0.3, 0.3);
  v.syv += (-v.sy * 140 - v.syv * 10) * dt; v.sy = clamp(v.sy + v.syv * dt, -0.35, 0.25);
}

export function stepVehicles(world, input, dt) {
  const p = world.player, map = world.map;
  stepParking(world, dt);
  for (const v of world.vehicles) { v.ox = v.x; v.oz = v.z; }
  for (const ev of world.events) {
    if (ev.type !== 'explosion' && ev.type !== 'shot') continue;
    for (const v of world.vehicles) if (v.driver === 'ai' && Math.hypot(v.x - ev.x, v.z - ev.z) < 30) v.panicT = 6;
  }
  for (const v of world.vehicles) {
    if (v.dead) {
      v.deadT += dt;
      if (v.air || v.vy > 0) stepVertical(world, v, dt, v.x, v.z);
      continue;
    }
    if (v.burning) {
      v.burnT += dt;
      if (v.burnT >= BURN_TIME) { destroyVehicle(world, v); continue; }
    }
    const pd = Math.hypot(v.x - p.x, v.z - p.z);
    if (pd > 170 && v.driver !== 'cop') continue;
    const s0 = v.speed, yaw0 = v.yaw, x0 = v.x, z0 = v.z;
    if (v.slip === undefined) Object.assign(v, { slip: 0, yawRate: 0, steer: 0, y: 0, vy: 0, pitch: 0, roll: 0, rollV: 0, air: false, sp: 0, spv: 0, sr: 0, srv: 0, sy: 0, syv: 0 });
    const flying = v.air && v.y > 0.3;
    if (v.driver === 'player') stepPlayerDriving(world, v, input, dt);
    else {
      if (!flying) {
        if (v.driver === 'ai') stepAi(world, v, dt);
        else if (v.driver === 'cop') stepCop(world, v, dt);
        else v.speed *= Math.max(0, 1 - 3 * dt);
      }
      // knocked sideways or spun by a hit: that fades quickly for cars nobody is steering by hand
      v.yaw = wrapAngle(v.yaw + v.yawRate * dt);
      v.yawRate *= Math.max(0, 1 - 4 * dt);
      if (v.slip) { const l = Math.abs(v.slip), lost = Math.min(l, (flying ? 0 : v.T.grip + l * 3) * dt); v.slip -= Math.sign(v.slip) * lost; }
      v.drifting = false;
    }
    if (Math.abs(v.speed) < 0.01 && v.driver !== 'player') { v.speed = 0; }

    const sx = Math.sin(v.yaw), cz = Math.cos(v.yaw);
    v.x += (sx * v.speed - cz * v.slip) * dt; v.z += (cz * v.speed + sx * v.slip) * dt;

    // buildings, sea, map edge: lose the speed going into the wall, keep some of the speed along it
    let hit = false, impact = 0, nxs = 0, nzs = 0, hx = 0, hz = 0;
    for (const [off, r] of circles(v)) {
      const px = v.x + sx * off, pz = v.z + cz * off;
      const res = resolveCircle(map, px, pz, r);
      if (res.hit) {
        const mx = res.x - px, mz = res.z - pz;
        v.x += mx; v.z += mz; hit = true;
        const m = Math.hypot(mx, mz);
        if (m > 1e-6) { nxs += mx / m; nzs += mz / m; }
        hx = px - (m > 1e-6 ? (mx / m) * r : 0); hz = pz - (m > 1e-6 ? (mz / m) * r : 0);
      }
    }
    if (hit) {
      let wx = sx * v.speed - cz * v.slip, wz = cz * v.speed + sx * v.slip;
      const nl = Math.hypot(nxs, nzs);
      if (nl > 1e-6) {
        const nx = nxs / nl, nz = nzs / nl, vn = wx * nx + wz * nz;
        impact = Math.max(0, -vn);
        if (vn < 0) { wx -= 1.3 * vn * nx; wz -= 1.3 * vn * nz; }
        const scrape = Math.hypot(wx, wz);
        wx *= 0.9; wz *= 0.9;
        if (v.driver === 'player' && scrape > 5 && world.t >= (v.scrapeT || 0)) { v.scrapeT = world.t + 0.08; emit(world, 'scrape', hx, hz); }
        v.speed = wx * sx + wz * cz; v.slip = -wx * cz + wz * sx;
      } else { impact = Math.abs(v.speed); v.speed *= -0.3; }
      if (impact > WALL_SAFE && !v.T.tank && world.t >= (v.wallT || 0)) {
        // cars are tough: a wall at city speed only dents, a real smash does harm
        v.wallT = world.t + BUMP_COOLDOWN;
        damageVehicle(world, v, (impact - WALL_SAFE) * 1.8, v.driver === 'player');
        dent(world, v, hx, hz, (impact - WALL_SAFE) * 1.8);
        emit(world, 'crash', v.x, v.z, { hard: impact, wall: true, mine: v.driver === 'player' });
        if (v.driver === 'player' && impact > 17) world.hitStop = Math.max(world.hitStop || 0, Math.min(0.12, impact * 0.004));   // a big smash: a split-second freeze
        v.spv -= impact * 0.02; v.syv -= impact * 0.03;
      }
    }

    // only you may drive onto the sand or the promenade: anything else stops at the edge as if at a wall
    if (v.driver !== 'player' && (v.x !== x0 || v.z !== z0) && offLimits(map, v.x, v.z) && !offLimits(map, x0, z0)) {
      v.x = x0; v.z = z0; v.speed *= -0.2; v.slip = 0;
      v.edgeT = world.t;
    }
    if (pd < 120 || v.driver === 'player') {
      stepVertical(world, v, dt, x0, z0);
      if (pd < 90) stepSuspension(v, dt, s0, yaw0);
    }
    // what is under the wheels, and the jolt of going up or down the kerb
    if (v.driver === 'player') {
      const was = v.surf, now = surfaceAt(map, v.x, v.z);
      v.surf = now;
      const sp = Math.abs(v.speed);
      if (was && was !== now && !v.air && sp > 3 && (was === 'road') !== (now === 'road') && (was === 'pave' || now === 'pave')) {
        v.vy = Math.max(v.vy, 1 + sp * 0.05);
        v.spv += now === 'road' ? -0.8 : 0.8; v.srv += (v.steer >= 0 ? 1 : -1) * 0.6; v.syv -= sp * 0.06;
        emit(world, 'curb', v.x, v.z, { speed: sp });
      }
    }

    // people in the way (not when flying over them)
    if (Math.abs(v.speed) > 3 && v.y < 1.1) {
      const reach = v.T.len / 2 + 0.4;
      const me = v.driver === 'player';
      for (const ped of world.peds) {
        if (ped.state === 'dead') continue;
        const dx = ped.x - v.x, dz = ped.z - v.z;
        if (Math.abs(dx) > reach || Math.abs(dz) > reach) continue;
        if (Math.abs(dx * sx + dz * cz) < reach && Math.abs(dx * cz - dz * sx) < v.T.wid / 2 + 0.35) {
          const sp = Math.abs(v.speed), dir = v.speed >= 0 ? 1 : -1;
          emit(world, 'hit', ped.x, ped.z);
          knockPed(world, ped, sx * v.speed * 0.9 - cz * v.slip, 2 + sp * 0.25, cz * v.speed * 0.9 + sx * v.slip);
          damagePed(world, ped, 999, me, v.x, v.z);
          v.speed *= v.T.mass > 3000 ? 0.99 : 0.92;
          v.spv += 0.6 * dir; v.syv -= 0.4 + sp * 0.05;
          if (sp > 7 && v.T.mass < 3000) v.vy = Math.max(v.vy, 0.8);
          if (me) emit(world, 'runover', ped.x, ped.z, { speed: sp });
        }
      }
      if (!p.inVehicle && !p.dead && v.driver !== 'player' && world.t > (p.hitT || 0)) {
        const dx = p.x - v.x, dz = p.z - v.z;
        if (Math.abs(dx * sx + dz * cz) < reach && Math.abs(dx * cz - dz * sx) < v.T.wid / 2 + 0.35) {
          damagePlayer(world, Math.abs(v.speed) * 3);
          emit(world, 'hit', p.x, p.z);
          p.hitT = world.t + 1;
          const side = dx * cz - dz * sx >= 0 ? 1 : -1;
          const r = resolveCircle(map, p.x + cz * side * 2, p.z - sx * side * 2, 0.4);
          p.x = r.x; p.z = r.z;
          v.speed *= 0.5;
        }
      }
    }
  }
  collidePairs(world);
  // a push in a crash may not shove anything but your own vehicle onto the beach either
  for (const v of world.vehicles) {
    if (v.driver === 'player' || v.ox === undefined || (v.x === v.ox && v.z === v.oz)) continue;
    if (offLimits(map, v.x, v.z) && !offLimits(map, v.ox, v.oz)) { v.x = v.ox; v.z = v.oz; v.slip = 0; }
  }
  if (p.inVehicle) {
    const v = p.inVehicle;
    checkRedLight(world, v, p.x, p.z);
    p.x = v.x; p.z = v.z; p.yaw = v.yaw;
  }
  stepGps(world, dt);
}

export const BUMP_COOLDOWN = 0.6;   // a vehicle takes crash damage at most this often

function collidePairs(world) {
  const vs = world.vehicles;
  for (let i = 0; i < vs.length; i++) {
    const a = vs[i];
    for (let j = i + 1; j < vs.length; j++) {
      const b = vs[j];
      const dx = b.x - a.x, dz = b.z - a.z;
      const lim = (a.T.len + b.T.len) / 2 + 1;
      if (Math.abs(dx) > lim || Math.abs(dz) > lim) continue;
      if (a.speed === 0 && b.speed === 0 && !a.slip && !b.slip) continue;
      if (Math.abs((a.y || 0) - (b.y || 0)) > 1.4) continue;   // one flew over the other
      // push the two bodies apart, remembering the deepest contact
      let deep = 0, cnx = 0, cnz = 0, cx = 0, cz = 0;
      const ma = a.dead ? a.T.mass * 3 : a.T.mass, mb = b.dead ? b.T.mass * 3 : b.T.mass;
      const wa = mb / (ma + mb), wb = ma / (ma + mb);
      for (const [oa, ra] of circles(a)) {
        for (const [ob, rb] of circles(b)) {
          const ax = a.x + Math.sin(a.yaw) * oa, az = a.z + Math.cos(a.yaw) * oa;
          const bx = b.x + Math.sin(b.yaw) * ob, bz = b.z + Math.cos(b.yaw) * ob;
          const ddx = bx - ax, ddz = bz - az;
          const dist = Math.hypot(ddx, ddz), pen = ra + rb - dist;
          if (pen <= 0) continue;
          const nx = dist > 0.001 ? ddx / dist : Math.sin(a.yaw), nz = dist > 0.001 ? ddz / dist : Math.cos(a.yaw);
          a.x -= nx * pen * wa; a.z -= nz * pen * wa;
          b.x += nx * pen * wb; b.z += nz * pen * wb;
          if (pen > deep) { deep = pen; cnx = nx; cnz = nz; cx = (ax + bx) / 2; cz = (az + bz) / 2; }
        }
      }
      if (deep <= 0) continue;
      // one impact for the pair, on the full velocities (sliding included)
      const sa = Math.sin(a.yaw), ca = Math.cos(a.yaw), sb = Math.sin(b.yaw), cb = Math.cos(b.yaw);
      const slA = a.slip || 0, slB = b.slip || 0;
      let vax = sa * a.speed - ca * slA, vaz = ca * a.speed + sa * slA;
      let vbx = sb * b.speed - cb * slB, vbz = cb * b.speed + sb * slB;
      const rel = (vax - vbx) * cnx + (vaz - vbz) * cnz;   // closing speed
      if (rel <= 0.3) continue;
      const impulse = (rel * 1.2) / (1 / ma + 1 / mb);
      const playerSpeed = a.driver === 'player' ? Math.abs(a.speed) : b.driver === 'player' ? Math.abs(b.speed) : 0;
      const kick = (v, m, sign, vx, vz) => {
        if (v.dead) return;
        vx -= sign * cnx * impulse / m; vz -= sign * cnz * impulse / m;
        const s = Math.sin(v.yaw), c = Math.cos(v.yaw);
        v.speed = vx * s + vz * c;
        v.slip = -vx * c + vz * s;
        // a hit off the centre spins the car (that is how the police spin you out)
        const ox = cx - v.x, oz = cz - v.z, fx = -sign * cnx * impulse, fz = -sign * cnz * impulse;
        const inertia = (m * (v.T.len * v.T.len + v.T.wid * v.T.wid)) / 12;
        const spin = clamp(((fx * oz - fz * ox) / inertia) * 0.9, -4, 4);
        v.yawRate = (v.yawRate || 0) + spin;
        if (Math.abs(spin) > 0.8 || Math.abs(v.slip) > 3) v.spinT = Math.max(v.spinT || 0, 0.5);
        v.srv = (v.srv || 0) + clamp(v.slip, -6, 6) * 0.25;
      };
      kick(a, ma, 1, vax, vaz);
      kick(b, mb, -1, vbx, vbz);
      // a police car nudging the back corner of your car swings its tail round (the PIT move)
      const pit = (victim, hitter) => {
        if (victim.driver !== 'player' || hitter.driver !== 'cop' || rel < 1.5 || victim.T.tank) return;
        const s = Math.sin(victim.yaw), c = Math.cos(victim.yaw), ox = cx - victim.x, oz = cz - victim.z;
        const along = ox * s + oz * c, across = -ox * c + oz * s;
        if (along > -0.4 || Math.abs(across) < 0.25 || world.t < (victim.pitT || 0)) return;
        victim.pitT = world.t + 0.8;
        victim.yawRate += -Math.sign(across) * clamp(rel * 0.35, 0.7, 2.5);
        victim.spinT = Math.max(victim.spinT || 0, 0.6);
      };
      pit(a, b); pit(b, a);
      if (rel <= (a.T.tank || b.T.tank ? 2 : BUMP_SAFE)) continue;
      const byPlayer = playerSpeed > 3;
      let counted = false;
      // the heavier one does more of the harm
      if (world.t >= (a.bumpT || 0)) { a.bumpT = world.t + BUMP_COOLDOWN; counted = true; const h = b.T.tank ? 200 : (rel - BUMP_SAFE) * 1.5 * clamp(mb / ma, 0.3, 2.5); damageVehicle(world, a, h, byPlayer); dent(world, a, cx, cz, h); }
      if (world.t >= (b.bumpT || 0)) { b.bumpT = world.t + BUMP_COOLDOWN; counted = true; const h = a.T.tank ? 200 : (rel - BUMP_SAFE) * 1.5 * clamp(ma / mb, 0.3, 2.5); damageVehicle(world, b, h, byPlayer); dent(world, b, cx, cz, h); }
      if (counted) {
        emit(world, 'crash', cx, cz, { hard: rel, mine: a.driver === 'player' || b.driver === 'player' });
        if ((a.driver === 'player' || b.driver === 'player') && rel > 15) world.hitStop = Math.max(world.hitStop || 0, Math.min(0.12, rel * 0.004));
        if (byPlayer) crime(world, 2, 2);
      }
    }
  }
}
