// Vehicles: the one you drive, traffic, and police cars.
import { clamp, angleTo, wrapAngle, turnTowards } from './geom.js';
import { resolveCircle, nearestRoad, lineClear, randomRoadPointNear } from './map.js';
import { crime, emit } from './score.js';
import { explode, damagePed, damagePlayer } from './combat.js';
import { spawnPed, knockPed, PED_CAP } from './ped.js';
import { SURFACES, surfaceAt, featuresNear, groundHeight, crossedBump, offLimits, bikePathNear } from './surface.js';
import { signalAtPoint, lightFor, axisOf, stopDist, checkRedLight } from './traffic.js';
import { stepGps } from './gps.js';
import { stepParking } from './parking.js';
import { stepCrewCar } from './crews.js';
import { COP_PACE, COP_CAP, LAG, copLevel, trailPoint, CATCH_UP, CATCH_FROM, PIT_TELL } from './pursuit.js';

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
  police: { len: 4.5, wid: 1.9, maxSpeed: 34, accel: 12, hp: 140, mass: 1400, turn: 2.5, grip: 28, steer: 6, yawResp: 10, brake: 24 },
};
export const BURN_TIME = 8;   // seconds a wrecked vehicle burns before it blows up: time to get out
export const PLAYER_BURN_TIME = 11;   // yours burns longer: smoke, then small flames, then big ones (and GET OUT on screen)
export const burnTime = (v) => (v.driver === 'player' || v.wasMine ? PLAYER_BURN_TIME : BURN_TIME);
// Bumps and smashes on their own never wreck the car you drive: they dent it and make it smoke, but stop at this share
// of its health. Gunfire, explosions, fire, landing on the roof (or a beating from outside) can still finish it.
export const CRASH_FLOOR = 0.25, PLAYER_CRASH = 0.6;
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
  // which body: the everyday Israeli fleet (compact sedans most), some mopeds are big motorbikes,
  // e-scooters often carry two; each gets its own number plate. (render/models.js draws v.shape.)
  const hv = hash01(v.id * 3.17 + 0.5);
  if (type === 'car') v.shape = CIVIL[(v.id * 7 + v.color) % CIVIL.length];
  // now and then a fancy one in the traffic: a sports coupe, a convertible, a luxury SUV, a big saloon
  if (type === 'car' && driver === 'ai' && hash01(v.id * 5.31 + 2.2) < FANCY_SHARE) v.shape = FANCY[Math.floor(hash01(v.id * 2.77 + 0.9) * FANCY.length)];
  else if (type === 'police') v.shape = v.id % 3 === 0 ? 'suv' : 'sedan';
  else if (type === 'taxi') v.shape = 'sedan';
  else if (type === 'moped' && hv < 0.3) v.shape = 'motorbike';
  if (type === 'scooter' && driver === 'ai') { v.riders = hv < 0.35 ? 2 : 1; v.pave = hash01(v.id * 1.7) < 0.45; }
  v.plate = plateNumber(v.id);
  world.vehicles.push(v);
  return v;
}
const hash01 = (a) => { const x = Math.sin(a * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
// shapes of the civilian cars, the same pick render/models.js makes
export const CIVIL = ['sedan', 'sedan', 'sedan', 'suv', 'suv', 'hatch', 'hatch', 'city', 'city', 'van', 'pickup', 'sedan', 'suv'];
// the fancy cars (worth stealing): rare in traffic, quicker and grippier when yours
export const FANCY = ['coupe', 'cabrio', 'luxsuv', 'saloon'];
export const FANCY_SHARE = 0.06;
// Per-vehicle tuning the physics reads (upgrades multiply these; 1 = stock):
// power (pull and a little top speed), brakes, grip (tyres), nitro (tank size and push), armour (damage taken is divided by it)
export const TUNE_DEFAULT = Object.freeze({ power: 1, brakes: 1, grip: 1, nitro: 1, armour: 1 });
export function tuneOf(v) { return v.tune || TUNE_DEFAULT; }
export const nitroMax = (v) => NITRO_MAX * (tuneOf(v).nitro || 1);
// an Israeli private plate: 8 digits as 123-45-678
export function plateNumber(id) {
  const n = String(Math.floor(hash01(id * 9.13 + 4.2) * 9e7) + 1e7);
  return `${n.slice(0, 3)}-${n.slice(3, 5)}-${n.slice(5)}`;
}

// circles along the body used for collisions: [offset along the length, radius]
// (worked out once per body size and kept: these were new arrays for every vehicle, every step, twice)
const circleCache = new Map();
function circles(v) {
  const T = v.T, k = T.wid * 1000 + T.len;
  let c = circleCache.get(k);
  if (c) return c;
  const r = T.wid / 2 + 0.25, e = Math.max(0, T.len / 2 - r);
  c = T.len > 7 ? [[-e, r], [0, r], [e, r]] : T.len > 3 ? [[-e, r], [e, r]] : [[0, r]];
  circleCache.set(k, c);
  return c;
}

export function damageVehicle(world, v, amount, byPlayer = false) {
  if (v.dead || amount <= 0) return;
  if (v.driver === 'player') amount *= PLAYER_ARMOR;
  amount /= Math.max(0.2, tuneOf(v).armour || 1);
  v.hp -= amount;
  if (byPlayer) v.byPlayer = true;
  if (v.hp <= 0 && !v.burning) {
    v.burning = true;
    v.burnT = 0;
    emit(world, 'fire', v.x, v.z);
    if (v.driver === 'ai' || v.driver === 'cop' || v.driver === 'block') bail(world, v, v.driver === 'cop');
  }
}

// damage from a crash (a wall, another car, a hard landing): capped for the car you drive (CRASH_FLOOR)
export function crashDamage(world, v, amount, byPlayer = false) {
  if (v.driver === 'player') amount = Math.min(amount * PLAYER_CRASH, Math.max(0, v.hp - v.T.hp * CRASH_FLOOR));
  if (amount > 0) damageVehicle(world, v, amount, byPlayer);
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

// the riders of a two-wheeler go flying (they get up again unless the blow was a big one)
export function throwRiders(world, v, from) {
  if (v.thrown) return;
  v.thrown = true;
  const dx = v.x - from.x, dz = v.z - from.z, d = Math.hypot(dx, dz) || 1;
  const sp = Math.max(3.5, Math.abs(v.speed) + Math.abs(from.speed || 0) * 0.4);
  for (let i = 0; i < (v.riders || 1); i++) {
    if (world.peds.length >= PED_CAP) break;
    const q = spawnPed(world, v.x + (dx / d) * 0.6 * i, v.z + (dz / d) * 0.6 * i);
    knockPed(world, q, (dx / d) * sp * 0.6 + Math.sin(v.yaw) * v.speed * 0.5, 2.5 + sp * 0.15, (dz / d) * sp * 0.6 + Math.cos(v.yaw) * v.speed * 0.5);
  }
  v.driver = null; v.ai = null;
  v.yawRate += (world.rng() - 0.5) * 6;
  emit(world, 'scooterfall', v.x, v.z, { id: v.id, riders: v.riders || 1 });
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

export function initAi(world, v, towards) {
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
export function laneTarget(a, shift = 0) {
  const pts = a.road.pts, p = pts[a.i], q = pts[a.i - a.dir] || p;
  let fx = p[0] - q[0], fz = p[1] - q[1];
  const len = Math.hypot(fx, fz) || 1;
  fx /= len; fz /= len;
  const lane = (a.road.width >= 9 ? a.road.width / 4 : 1.3) + shift;
  return [p[0] - fz * lane, p[1] + fx * lane];
}

// pick where to go after reaching point a.i; `score` (optional) rates an option, lower is better
export function advance(world, a, score) {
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
  // pedestrian market streets (road.noCars: HaCarmel, Nahalat Binyamin): never turn into them
  for (let k = options.length - 1; k >= 0; k--) if (options[k].road.noCars && options[k].road !== a.road) options.splice(k, 1);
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

// Computer drivers steer like people: the turn builds up smoothly (no pivoting on the spot), they slow
// for the bend ahead, keep the turn within what the tyres hold, and brake firmly but not instantly
// (hard = an emergency stop).
export function driveTo(v, tx, tz, want, dt, turnRate, hard = false, cap = 22) {
  const ang = angleTo(v.x, v.z, tx, tz);
  const err = wrapAngle(ang - v.yaw), diff = Math.abs(err);
  want = Math.min(want, 4 + (cap - 4) * Math.max(0, 1 - diff / 0.95));   // (cap: police at four stars and up drive faster)
  const sp = Math.abs(v.speed);
  const maxRate = Math.min(turnRate, (hard ? 12 : 9) / Math.max(2.5, sp)) * clamp(sp / 3, 0.35, 1);
  const need = clamp(err * 2.6, -maxRate, maxRate);
  v.aiRate = (v.aiRate || 0) + (need - (v.aiRate || 0)) * Math.min(1, 7 * dt);
  v.yaw = wrapAngle(v.yaw + v.aiRate * dt);
  const dec = hard ? v.T.brake * 0.8 : Math.min(6.5, v.T.brake * 0.45);
  v.speed += clamp(want - v.speed, -dec * dt, v.T.accel * 0.7 * dt);
}

// what is in the way ahead: a vehicle, a person, the player, or null
// (a plain function, not a closure made on every call: this runs for every car, every step)
function inPath(v, fx, fz, reach, x, z, pad) {
  const dx = x - v.x, dz = z - v.z;
  const ahead = dx * fx + dz * fz;
  if (ahead < 0.5 || ahead > reach + pad) return false;
  return Math.abs(dx * fz - dz * fx) < v.T.wid / 2 + 0.6 + pad * 0.2;
}
function blockedAhead(world, v, ignore) {
  const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw);
  const reach = v.T.len / 2 + 5 + Math.abs(v.speed) * 1.1;   // room to stop gently
  const vs = world.vehicles;
  for (let i = 0; i < vs.length; i++) {
    const o = vs[i];
    if (o === v || o === ignore || !inPath(v, fx, fz, reach, o.x, o.z, o.T.len / 2)) continue;
    // a moving vehicle heading the other way is passing in its own lane, not blocking mine
    if (Math.abs(o.speed) > 1 && Math.cos(o.yaw - v.yaw) < 0) continue;
    return o;
  }
  // people: only those in the grid squares along the way (stepVehicles files them each step)
  const near = world._pedGrid ? pedsNear(world, v.x + fx * reach * 0.5, v.z + fz * reach * 0.5, reach * 0.5 + 2) : world.peds;
  for (let i = 0; i < near.length; i++) { const ped = near[i]; if (ped.state !== 'dead' && inPath(v, fx, fz, reach, ped.x, ped.z, 0)) return ped; }
  const p = world.player;
  return !p.inVehicle && !p.dead && inPath(v, fx, fz, reach, p.x, p.z, 0) ? p : null;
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

// a point 6 m on along the cycle lane under a bike, if the lane runs the way it is heading
function bikeLaneTarget(map, v) {
  const n = bikePathNear(map, v.x, v.z, 3);
  if (!n) return null;
  const s = n.seg;
  let dx = s.bx - s.ax, dz = s.bz - s.az;
  const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
  let dir = dx * Math.sin(v.yaw) + dz * Math.cos(v.yaw);
  if (Math.abs(dir) < 0.5) return null;
  dir = Math.sign(dir);
  const t = (v.x - s.ax) * dx + (v.z - s.az) * dz;
  if ((dir > 0 && t > l - 2) || (dir < 0 && t < 2)) return null;   // end of this piece: find the street again
  const k = clamp(t + dir * 6, 0, l), side = s.r * 0.4 * dir;
  return [s.ax + dx * k - dz * side, s.az + dz * k + dx * side];
}

export function stepAi(world, v, dt) {
  const a = v.ai || initAi(world, v);
  if (!a) return;
  v.asideT = Math.max(0, (v.asideT || 0) - dt);
  v.passT = Math.max(0, (v.passT || 0) - dt);
  // pull over to the right for a horn; swing out round something parked in the lane
  // e-scooters often ride the pavement (Tel Aviv style), weaving a little
  const paveShift = v.pave && a.road.width < 14 ? a.road.width / 2 + 1.3 - (a.road.width >= 9 ? a.road.width / 4 : 1.3) + Math.sin(world.t * 0.9 + v.id) * 0.4 : 0;
  const shift = v.asideT > 0 ? 1.7 : v.passT > 0 ? -3.2 : paveShift;
  let [tx, tz] = laneTarget(a, shift);
  // bikes and e-scooters take the cycle lanes (map.bikePaths) where one runs their way
  const bike = (v.type === 'scooter' || v.type === 'bicycle') && world.map.bikePaths ? bikeLaneTarget(world.map, v) : null;
  if (bike) { tx = bike[0]; tz = bike[1]; v.onBike = true; }
  else if (v.onBike) { v.onBike = false; v.ai = null; return; }   // off the lane: back onto the street network
  else if (Math.hypot(tx - v.x, tz - v.z) < 4.5) advance(world, a);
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
  let want = Math.min(v.T.maxSpeed * 0.45, 10), hard = false;
  v.panicT = Math.max(0, v.panicT - dt);
  v.waitLight = false;
  const p = world.player, pv = p.inVehicle;
  if (v.panicT > 0) want = Math.min(v.T.maxSpeed * 0.8, 16);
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
      // follow at a safe gap: match the speed of what is ahead, ease to a stop 2.5 m behind it
      const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw);
      const gap = (block.x - v.x) * fx + (block.z - v.z) * fz - v.T.len / 2 - (veh ? veh.T.len / 2 : 0.4);
      const lead = veh ? Math.max(0, veh.speed * Math.cos(veh.yaw - v.yaw)) : 0;
      const room = Math.max(0, gap - 2.5);
      want = Math.min(want, room < 0.6 ? lead * 0.8 : lead + Math.min(room * 1.5, Math.sqrt(2 * 4 * room)));
      if (gap < 2.5 + Math.abs(v.speed) * 0.35) { want = 0; hard = true; }
      // a slow bike or scooter ahead on a wide street: overtake it
      if (veh && veh.speed > 0.5 && veh.speed < 5 && a.road.width >= 9 && !v.waitLight) {
        v.slowT = (v.slowT || 0) + dt;
        if (v.slowT > 1.8) { v.passT = 3; v.passing = veh; v.slowT = 0; }
      }
      if (Math.abs(v.speed) < 0.8) v.stuckT += dt;
      if (!veh && block !== p && (v.type === 'scooter' || v.type === 'bicycle' || v.type === 'moped') && world.t > (v.bellT || 0)) {
        // someone walking in my way: ring and they hop aside
        v.bellT = world.t + 1.5; block.hornT = world.t;
        if (Math.hypot(v.x - p.x, v.z - p.z) < 40) emit(world, 'honk', v.x, v.z, { id: v.id, angry: false, kind: 3, bell: v.type !== 'moped' });
      }
      if (block === p || block === pv) {
        // you are in the way: lean on the horn
        if (v.stuckT > 0.8) honk(world, v, true);
      } else if (veh && !v.queued && Math.abs(veh.speed) < 0.5 && v.stuckT > 2.5 && !v.waitLight) {
        // a parked or broken-down car in my lane: go round it
        v.passT = 3.5; v.passing = veh; v.stuckT = 0;
      } else if (v.queued && v.stuckT > 4 && ((v.id * 13 + Math.floor(world.t * 2)) % 23) === 0) honk(world, v);
      if (v.stuckT > 9 && !v.queued) { a.dir = -a.dir; a.i = clamp(a.i + a.dir, 0, a.road.pts.length - 1); v.stuckT = 0; }
    } else {
      v.queued = false; v.slowT = 0;
      v.stuckT = Math.max(0, v.stuckT - dt);
      if (v.passT > 0) want = Math.min(want, 6);
    }
    // your car right in front: cut off (honk at once) or just in the way (honk soon)
    if (pv && !block) {
      const dx = pv.x - v.x, dz = pv.z - v.z, fx = Math.sin(v.yaw), fz = Math.cos(v.yaw);
      const ahead = dx * fx + dz * fz;
      if (ahead > 0 && ahead < v.T.len / 2 + pv.T.len / 2 + 5 && Math.abs(dx * fz - dz * fx) < 2.5 && (Math.cos(pv.yaw - v.yaw) < 0.8 || Math.abs(pv.speed) < 1)) {
        want = 0; hard = true;
        v.stuckT += 2 * dt;
        if (Math.abs(v.speed) > 4 || v.stuckT > 0.8) honk(world, v, true);
      }
    }
    if (v.asideT > 0) want = Math.min(want, 2.5);
  }
  driveTo(v, tx, tz, want, dt, 2.6, hard);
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
  // how hard they drive depends on the stars (sim/pursuit.js); a patrol answering an alarm at no stars goes there
  const lvl = copLevel(world);
  // (they close the gap when you pull away while they see you: in the picture, not trailing far behind; pursuit.js)
  let cap = COP_CAP[lvl];
  if (lvl > 0) v.respond = null;
  const known = lvl > 0 && (!h || h.seen);
  if (Math.abs(v.speed) > 6) hornHeard(world, v);   // the siren: traffic ahead pulls over to the right
  // the market streets are for people: a police car stops where one begins (checked twice a second)
  if (world.t >= (v.mktT || 0)) { v.mktT = world.t + 0.5; const n = nearestRoad(map, v.x, v.z); v.inMarket = !!(n && n.road.noCars && n.d < n.road.width / 2 + 1); }
  if (v.inMarket) { v.speed *= Math.max(0, 1 - 4 * dt); v.stuckT = 0; return; }
  const d = Math.hypot(p.x - v.x, p.z - v.z);
  const fast = Math.min(v.T.maxSpeed, COP_PACE[lvl]);
  let goal;
  if (known) { goal = p; v.goal = null; }
  else if (v.respond) goal = v.respond;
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
    const late = trailPoint(world, LAG[lvl]);   // (below four stars they react late: pursuit.js)
    let tx = late.x, tz = late.z, want = stop ? 0 : fast;
    const pv = p.inVehicle;
    // only the nearest car may try the PIT move, and after one it drops back a while (they don't all ram at once)
    const pitter = lvl >= 3 && world.t >= (v.pitBack || 0) && nearestCop(world, v);
    const catchUp = CATCH_UP[lvl] > 0 && d > CATCH_FROM ? Math.min(CATCH_UP[lvl], (d - CATCH_FROM) * 0.25) : 0;
    cap += catchUp;
    // the tell before a PIT: the car pulls alongside with a short siren yelp, and waits a moment before it turns in
    if (pitter && pv && !stop && d < 15 && Math.abs(pv.speed) > 6 && world.t >= (v.pitTellT ?? -99) + 5) { v.pitTellT = world.t; emit(world, 'pittell', v.x, v.z, { vid: v.id }); }
    const waiting = world.t - (v.pitTellT ?? -99) < PIT_TELL;
    if (pv && !stop && Math.abs(pv.speed) < 3 && d < (pitter ? 0 : 16)) want = 0;   // you stopped: they hold back (box you in at four stars)
    else if (pv && !stop) {
      // aim where the car is going, and when close at its back corner
      const sx = Math.sin(pv.yaw), cz = Math.cos(pv.yaw);
      const vx = sx * pv.speed - cz * pv.slip, vz = cz * pv.speed + sx * pv.slip;
      const lead = LAG[lvl] > 0 ? 0 : clamp(d / 25, 0.15, 0.8);
      tx += vx * lead; tz += vz * lead;
      if (d < 14 && !pitter) {
        // one or two stars (or not this car's turn): they follow and tell you to stop, they do not ram you
        tx = p.x - sx * 11; tz = p.z - cz * 11;
        want = Math.max(0, Math.abs(pv.speed) + (d > 12 ? 2 : -2));
      } else if (d < 12) {
        if (!v.pitSide) v.pitSide = (v.x - p.x) * -cz + (v.z - p.z) * sx >= 0 ? 1 : -1;
        const side = v.pitSide;
        // line up beside the back corner, then turn into it
        const k = d < 6.5 && !waiting ? 0.5 : 1.6;
        tx = p.x; tz = p.z;   // (the PIT car reads where you really are)
        tx += -sx * 1.4 - cz * side * k; tz += -cz * 1.4 + sx * side * k;
        want = Math.max(fast, Math.abs(pv.speed) + 5);
      } else { want = fast * 1.15 + catchUp; v.pitSide = 0; }
    }
    // the PIT car puts its foot down for the hit
    driveTo(v, tx, tz, Math.min(pitter && d < 16 ? want + 8 : want, v.T.maxSpeed), dt, lvl >= 4 ? 3.4 : lvl >= 3 ? 3 : 2.6, true, pitter && d < 16 ? cap + 8 : cap);
  } else if (!known && gd < 60 && lineClear(map, v.x, v.z, goal.x, goal.z)) {
    if (v.ai) v.ai.direct = true;
    driveTo(v, goal.x, goal.z, fast * 0.6, dt, 3, true, cap);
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
    driveTo(v, tx, tz, fast * (known ? 0.85 : 0.65), dt, 3, true, cap);
  }
  // wedged against something: hop back onto the street
  if (Math.abs(v.speed) < 1.2 && d > 12) {
    v.stuckT += dt;
    // (only where you cannot see it happen)
    if (v.stuckT > 2.5 && (d > 45 || !lineClear(map, v.x, v.z, p.x, p.z))) {
      const n = nearestRoad(map, v.x, v.z);
      if (n) { v.x = n.x; v.z = n.z; v.yaw = angleTo(v.x, v.z, goal.x, goal.z); v.ai = null; v.slip = 0; }
      v.stuckT = 0;
    }
  } else v.stuckT = 0;
}

// is this the police car closest to the player
function nearestCop(world, v) {
  const p = world.player, d = Math.hypot(v.x - p.x, v.z - p.z);
  for (const o of world.vehicles) if (o !== v && o.driver === 'cop' && !o.dead && Math.hypot(o.x - p.x, o.z - p.z) < d) return false;
  return true;
}

export const NITRO_MAX = 3;
export const BURNOUT_SPEED = 4;   // throttle + brake below this (m/s): wheels spin on the spot
export const LAT_G = 9.81;        // (sideways grip is in real g; jumps use their own, floatier GRAVITY)

// How each class of vehicle drives when it is yours, tuned by feel with tools/drivefeel.mjs.
// top: top speed (m/s), acc: pull from a standstill (m/s²), brake (m/s²), mu: tyre grip (g), wb: wheelbase (m),
// fr: share of the weight on the front wheels, lock: most steering angle (rad), h: weight shift (cg height / wheelbase),
// inertia: how lazily it rotates (1 = a normal car), power: how much the throttle loosens the back (drifts),
// bike: two wheels (lean, no handbrake slides), tank: tracks (turns on the spot, never slides), wheel: how quick the steering is (big ones are slow)
export const HANDLING = {
  city: { top: 36, acc: 6.2, brake: 12.5, mu: 1.02, wb: 2.4, fr: 0.6, lock: 0.62, h: 0.2, inertia: 0.85, power: 0.25 },
  hatch: { top: 38, acc: 6.8, brake: 12.5, mu: 1.04, wb: 2.5, fr: 0.6, lock: 0.6, h: 0.2, inertia: 0.9, power: 0.3 },
  sedan: { top: 40, acc: 7.3, brake: 13, mu: 1.05, wb: 2.7, fr: 0.56, lock: 0.58, h: 0.2, inertia: 1, power: 0.35 },
  suv: { top: 38, acc: 6.8, brake: 12, mu: 0.98, wb: 2.7, fr: 0.57, lock: 0.56, h: 0.26, inertia: 1.1, power: 0.3 },
  van: { top: 34, acc: 5.6, brake: 11, mu: 0.92, wb: 3.0, fr: 0.56, lock: 0.56, h: 0.3, inertia: 1.2, power: 0.3 },
  pickup: { top: 37, acc: 6.4, brake: 11.5, mu: 0.96, wb: 3.1, fr: 0.56, lock: 0.54, h: 0.27, inertia: 1.15, power: 0.45 },
  taxi: { top: 40, acc: 7.1, brake: 13, mu: 1.05, wb: 2.75, fr: 0.56, lock: 0.58, h: 0.2, inertia: 1, power: 0.35 },
  police: { top: 46, acc: 8.9, brake: 14, mu: 1.12, wb: 2.8, fr: 0.54, lock: 0.58, h: 0.19, inertia: 1, power: 0.45 },
  // the fancy ones: a low sports coupe (light tail, loves to drift), a convertible, a heavy fast luxury SUV, a long big saloon
  coupe: { top: 51, acc: 10.2, brake: 14.5, mu: 1.16, wb: 2.55, fr: 0.52, lock: 0.6, h: 0.16, inertia: 0.88, power: 0.65 },
  cabrio: { top: 47, acc: 9.0, brake: 14, mu: 1.12, wb: 2.5, fr: 0.52, lock: 0.6, h: 0.17, inertia: 0.88, power: 0.55 },
  luxsuv: { top: 45, acc: 8.8, brake: 13.5, mu: 1.04, wb: 2.95, fr: 0.55, lock: 0.56, h: 0.25, inertia: 1.15, power: 0.35 },
  saloon: { top: 48, acc: 8.6, brake: 14, mu: 1.1, wb: 3.0, fr: 0.53, lock: 0.57, h: 0.19, inertia: 1.1, power: 0.45 },
  sherut: { top: 33, acc: 5.4, brake: 10.5, mu: 0.88, wb: 3.3, fr: 0.55, lock: 0.56, h: 0.32, inertia: 1.3, power: 0.25, wheel: 0.75 },
  bus: { top: 23, acc: 3.2, brake: 8.5, mu: 0.8, wb: 5.6, fr: 0.45, lock: 0.62, h: 0.3, inertia: 1.5, power: 0.1, wheel: 0.45 },
  moped: { top: 27, acc: 7.5, brake: 10, mu: 1.0, wb: 1.3, fr: 0.45, lock: 0.7, h: 0.25, inertia: 0.8, power: 0.15, bike: true },
  motorbike: { top: 50, acc: 11.5, brake: 12.5, mu: 1.12, wb: 1.45, fr: 0.48, lock: 0.6, h: 0.3, inertia: 0.8, power: 0.2, bike: true },
  scooter: { top: 9.5, acc: 3.6, brake: 6.5, mu: 0.9, wb: 0.9, fr: 0.5, lock: 0.8, h: 0.3, inertia: 0.8, power: 0, bike: true },
  bicycle: { top: 11.5, acc: 3.4, brake: 7, mu: 0.95, wb: 1.1, fr: 0.5, lock: 0.8, h: 0.3, inertia: 0.8, power: 0, bike: true },
  tank: { top: 15, acc: 3.2, brake: 9, mu: 1.3, wb: 4, fr: 0.5, lock: 0.6, h: 0.2, inertia: 2, power: 0, tank: true },
};
// Steering help. easy: for the touch stick (catches slides for you), normal, pro: all yours.
// ay: how hard full lock may corner (share of the tyres' grip), cs: automatic counter-steer, yaw: how firmly the car
// follows the wheel, power: share of the throttle-oversteer, sustain: how much a drift on the throttle keeps sliding
export const PRESETS = {
  easy: { ay: 0.97, cs: 0.6, yaw: 6, power: 0.3, sustain: 0.22, digital: 5.6 },
  normal: { ay: 1.08, cs: 0.32, yaw: 3, power: 0.8, sustain: 0.28, digital: 7 },
  pro: { ay: 1.45, cs: 0, yaw: 0.8, power: 1.2, sustain: 0.32, digital: 8.5 },
};
export const HANDLING_NAMES = ['easy', 'normal', 'pro'];
export function handlingOf(v) {
  return HANDLING[v.type === 'car' ? v.shape || 'sedan' : v.type === 'moped' && v.shape === 'motorbike' ? 'motorbike' : v.type] || HANDLING.sedan;
}
export const topSpeed = (v) => handlingOf(v).top;
// top speed of each gear (m/s)
export function gearTop(v, g) {
  const E = ENGINES[v.type] || ENGINES.car;
  return topSpeed(v) * Math.pow(g / Math.max(1, E.gears), 0.75) * 1.02;
}
// automatic gearbox: shifts up near the red line (with a short cut in power: the dip you hear), down when slow
function stepGearbox(v, th, dt) {
  const E = ENGINES[v.type] || ENGINES.car, sp = Math.abs(v.speed), top = topSpeed(v);
  v.shiftT = Math.max(0, (v.shiftT || 0) - dt);
  let r;
  if (!E.gears) {
    v.gear = v.speed < -0.3 ? -1 : 1;
    r = 0.12 + Math.min(1, sp / top) * 0.72 + Math.max(0, th) * 0.14;
  } else if (v.speed < -0.3) {
    v.gear = -1;
    r = 0.12 + Math.min(1, sp / (top * 0.25)) * 0.78;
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

// The stick or keys, turned into a steering wheel position (-1..1, + = right).
// Stick: a dead zone, a gentle centre for fine corrections, a light filter against finger shake.
// Keys: the wheel winds on at a speed that is quick when slow and calmer when fast, and springs back quicker.
export const STICK_DEAD = 0.1;
export function shapeSteer(v, input, dt, P, k = 1) {
  let x = clamp(input.moveX || 0, -1, 1);
  const sp = Math.abs(v.speed);
  if (input.analog) {
    const m = Math.max(0, Math.abs(x) - STICK_DEAD) / (1 - STICK_DEAD);
    x = Math.sign(x) * m * (0.45 + 0.55 * m * m);
    v.steer += (x - v.steer) * Math.min(1, 24 * k * dt);   // (a light filter only: the wheel must answer at once)
  } else {
    const back = x === 0 || x * v.steer < 0;
    const rate = (back ? 8 : P.digital / (1 + sp / 30)) * k ** 1.5;   // (big ones: a slow heavy wheel)
    v.steer += clamp(x - v.steer, -rate * dt, rate * dt);
  }
  return v.steer;
}
const pac = (a) => Math.sin(1.25 * Math.atan(25 * a));   // tyre: grip builds over ~7°, then holds ~95% in a full slide

// The car you drive: a two-axle ("bicycle") model with real tyre grip, weight shift and yaw inertia,
// plus arcade help: speed-sensitive steering lock, counter-steer and yaw damping set by the handling preset.
// Its velocity is kept apart from where it points, so the tyres can lose their grip and the car slides, drifts and spins.
function stepPlayerDriving(world, v, input, dt) {
  const T = v.T, H0 = handlingOf(v), P = PRESETS[input.handling] || PRESETS.normal, tu = tuneOf(v);
  // upgrades (v.tune): more pull and a little more top speed, stronger brakes, stickier tyres
  const H = tu === TUNE_DEFAULT ? H0 : { ...H0, acc: H0.acc * tu.power, top: H0.top * (1 + (tu.power - 1) * 0.35), brake: H0.brake * tu.brakes, mu: H0.mu * tu.grip };
  const th = clamp(input.moveZ || 0, -1, 1);
  const S = SURFACES[T.tank ? 'road' : v.surf] || SURFACES.road;
  const flying = v.air && v.y > 0.3;
  const twoWheels = !!H.bike;
  const steer = shapeSteer(v, input, dt, P, H.wheel || 1);
  const s0 = v.speed;
  const sp0 = Math.abs(v.speed);
  const top = (v.boosting ? H.top * 1.3 : v.turboT > 0 ? H.top * 1.08 : H.top) * S.top * (twoWheels && v.surf === 'bike' ? 1.12 : 1) * (1 + 0.07 * (v.draft || 0));   // cycle lanes roll fast; a slipstream pulls
  // burnout: throttle and brake together at a standstill spins the back wheels; steer to do donuts.
  // Let go of the brake and it launches.
  const burn = !!input.brake && th > 0.3 && sp0 < BURNOUT_SPEED && !flying && !T.tank && v.type !== 'bus' && !twoWheels;
  if (burn) {
    v.burnoutT = (v.burnoutT || 0) + dt;
    v.speed += (Math.min(1.2, v.speed + 0.3) - v.speed) * Math.min(1, 3 * dt);
  } else if (v.burnout && th > 0.3 && (v.burnoutT || 0) > 0.5 && !input.brake) {
    v.speed += H.acc * 0.75;   // the launch
    v.burnoutT = 0;
  } else v.burnoutT = 0;
  v.burnout = burn;
  // nitro: a few seconds of extra push and top speed, slowly filling up again (drifts and close shaves fill it faster)
  const nmax = nitroMax(v);
  v.nitro = v.nitro ?? nmax;
  v.boosting = !!input.boost && v.nitro > 0 && th >= 0 && !T.tank;
  if (v.boosting) v.nitro = Math.max(0, v.nitro - dt);
  else v.nitro = Math.min(nmax, v.nitro + 0.2 * dt);
  // the drift reward: a short kick of extra pull when a long drift ends (sim/vehicle.js stepJoys sets v.turboT)
  v.turboT = Math.max(0, (v.turboT || 0) - dt);
  const hand = !!input.brake && sp0 > 4 && !flying && !burn;
  v.spinT = Math.max(0, (v.spinT || 0) - dt);
  // a drift you started (handbrake) stays "on" while you keep it sliding on the throttle: less help fights it
  v.driftT = Math.max(0, (v.driftT || 0) - dt);
  if (hand && !twoWheels) v.driftT = 1.2;
  else if (v.driftT > 0 && th > 0.3 && Math.abs(v.slip) > 0.12 * Math.abs(v.speed)) v.driftT = Math.max(v.driftT, 0.5);   // kept alive on the throttle
  // backwards on the handbrake the nose swings right round: a J-turn (it keeps swinging until it faces the other way)
  if (hand && v.speed < -3) v.jturnT = 0.9;
  v.jturnT = Math.max(0, (v.jturnT || 0) - dt);
  const jturn = v.jturnT > 0 && input.brake && Math.hypot(v.speed, v.slip) > 2;
  stepGearbox(v, th, dt);
  const cut = v.shiftT > 0 ? 0.45 : 1;

  if (flying) {
    // in the air: no grip, the wheels spin freely; the body keeps its spin
  } else if (burn || jturn || T.tank) {
    // the special cases stay simple: donuts round the front wheels, the J-turn swing, tracks that pivot on the spot
    let target;
    if (burn) target = -steer * 2.4;
    else if (jturn) target = T.turn * 1.7 * (steer >= 0 ? 1 : -1);
    else target = -steer * Math.max(0.8, H.lock * Math.abs(v.speed) / H.wb / (1 + Math.abs(v.speed) / 10)) * (v.speed >= -0.1 ? 1 : -1);
    v.yawRate += (target - v.yawRate) * Math.min(1, (jturn ? 9 : T.yawResp) * dt);
    if (T.tank && !burn && !jturn) {
      if (th > 0.05) v.speed += (v.speed < 0 ? H.brake : H.acc * Math.max(0, 1 - (v.speed / top) ** 2)) * th * dt;
      else if (th < -0.05) v.speed += (v.speed > 0.5 ? H.brake : H.acc * 0.6) * th * dt;
      else v.speed -= Math.sign(v.speed) * Math.min(Math.abs(v.speed), 3 * dt);
    }
    rotate(v, v.yawRate * dt);
    if (burn && Math.abs(steer) > 0.2) v.slip += steer * 3 * dt;   // the tail swings out
    const g = (jturn ? 0.12 : burn ? 0.4 : 3) * T.grip, l = Math.abs(v.slip);
    if (l > 0) v.slip -= Math.sign(v.slip) * Math.min(l, (g + l * 3) * dt);
  } else {
    const n = Math.max(1, Math.ceil(dt / 0.005)), h = dt / n;
    const L = H.wb, b = L * H.fr, a = L - b;   // centre of mass to the front and to the back axle
    const mu = H.mu * S.grip * (v.spinT > 0 ? 0.45 : 1);
    v.offWheelT = Math.abs(steer) < 0.15 && !hand ? (v.offWheelT || 0) + dt : 0;
    const drift = v.driftT > 0 && v.offWheelT < 0.2;   // let go of the wheel and the help straightens you out
    for (let k = 0; k < n; k++) {
      const vx = v.speed, vy = v.slip, r = v.yawRate, spd = Math.abs(vx), all = Math.hypot(vx, vy);
      const beta = Math.atan2(vy, Math.max(1, spd));   // + = sliding to the right of the nose
      // steering: the lock shrinks with speed so full stick corners at the grip limit (no snap spins), but
      // turning into a slide (counter-steer) may always go as far as the slide needs
      const limit = (L * mu * LAT_G * P.ay) / Math.max(1, spd * spd) + 0.05;
      let lock = Math.min(H.lock, hand || drift ? Math.max(limit, H.lock * 0.55) : limit);
      if (steer * beta > 0) lock = Math.max(lock, Math.min(H.lock, Math.abs(beta) + 0.1));
      let delta = steer * lock;
      if (spd > 3) delta += clamp(P.cs * (drift ? 0.45 : 1) * beta, -0.35, 0.35);   // the counter-steer help
      // driving force along the body
      let ax = 0;
      const fwd = vx > 0.5 ? 1 : vx < -0.5 ? -1 : 0;
      if (th > 0.05) {
        if (fwd < 0) ax = H.brake * th;
        else {
          const u = Math.max(0, vx) / top;
          ax = H.acc * S.accel * cut * th * Math.max(0, 1 - Math.pow(u, 1.6));
          if (v.boosting) ax += H.acc * 0.9 * (tu.nitro || 1) ** 0.5 * Math.max(0, 1 - u * u);
          if (v.turboT > 0) ax += H.acc * (0.35 + 0.25 * (v.turboLv || 1)) * Math.max(0, 1 - u * u * 0.8);
          ax += (v.draft || 0) * 1.4 * th;
        }
      } else if (th < -0.05) {
        if (fwd > 0) ax = -H.brake * -th;
        else ax = vx > -Math.min(top * 0.3, 9) ? H.acc * 0.6 * th : 0;
      } else ax = -Math.sign(vx) * Math.min(Math.abs(vx) / h, 0.9 + 0.0012 * vx * vx + 1.1);   // rolling, air and the engine holding back
      if (S.drag && Math.abs(vx) > 0.5) ax -= Math.sign(vx) * S.drag;
      if (hand) ax -= Math.sign(vx) * 2.2;
      if (vx > top) ax = Math.min(ax, -(S.top < 1 ? 14 : 6));   // ease back down to the top speed
      // weight moves forward under the brakes, back when accelerating
      const wf = clamp(H.fr - (H.h * ax) / LAT_G, 0.2, 0.8), wr = 1 - wf;
      let muF = mu, muR = mu;
      if (fwd > 0 && ax < -2) muF *= Math.sqrt(Math.max(0.35, 1 - Math.pow(Math.min(1, -ax / (mu * LAT_G)) * 0.75, 2)));
      if (th > 0.05 && fwd >= 0) muR *= 1 - H.power * P.power * th * 0.35 * Math.max(0, 1 - spd / top);
      if (drift && Math.abs(beta) > 0.08 && th > 0.3) muR *= 1 - P.sustain;
      if (hand && !twoWheels) muR *= 0.3 + 0.5 * Math.max(0, 1 - H.inertia * H.wb / 2.7);
      if (spd + Math.abs(vy) < 1.5) {
        // crawling: the wheels just roll where they point
        v.yawRate = (-vx * Math.tan(delta)) / L;
        v.slip *= Math.max(0, 1 - 10 * h);
      } else {
        // the tyres: front (steered) and back, each pushing against its own sideways slide
        const cd = Math.cos(delta), sd = Math.sin(delta), vfy = vy - r * a;
        const vlon = vx * cd + vfy * sd, vlat = -vx * sd + vfy * cd;
        const Ff = -muF * wf * LAT_G * pac(Math.atan2(vlat, Math.abs(vlon) + 0.5));
        const Fr = -muR * wr * LAT_G * pac(Math.atan2(vy + r * b, Math.abs(vx) + 0.5));
        const ay = Ff * cd + Fr;
        let yawAcc = (-a * Ff * cd + b * Fr) / (H.inertia * a * b);
        // yaw help: draws the turn towards what the wheel asks for (grip-limited), less while you hold a drift
        const ask = clamp((-vx * Math.tan(delta)) / L, -(mu * LAT_G * 1.1) / Math.max(2, all), (mu * LAT_G * 1.1) / Math.max(2, all));
        yawAcc += (ask - r) * P.yaw * (drift || hand ? 0.12 : 1) * Math.min(1, all / 6);
        if (hand && !twoWheels) yawAcc -= steer * 1.4 * Math.min(1, spd / 10);   // the handbrake flick swings the tail
        v.slip += ay * h;
        v.yawRate += yawAcc * h;
        ax -= Ff * sd;
        // under 5 m/s blend into simple rolling so parking and three-point turns stay tidy
        const w = clamp((all - 1.5) / 3.5, 0, 1);
        if (w < 1) { v.yawRate = v.yawRate * w + ((-vx * Math.tan(delta)) / L) * (1 - w); v.slip *= 1 - (1 - w) * Math.min(1, 8 * h); }
      }
      const nvx = v.speed + ax * h;
      v.speed = fwd !== 0 && Math.sign(nvx) !== fwd && th >= -0.05 && th <= 0.05 ? 0 : nvx;
      if (fwd > 0 && th < -0.05 && nvx < 0) v.speed = 0;   // the brake stops you; press again (held) to reverse
      rotate(v, v.yawRate * h);
    }
  }
  const sp = Math.abs(v.speed);
  v.drifting = !flying && Math.abs(v.slip) > 2.2 && sp > 5;
  if ((v.drifting || burn) && world.t >= (v.skidT || 0)) { v.skidT = world.t + 0.12; emit(world, 'skid', v.x, v.z); }
  // two wheels lean into the turn, and stand up on the back wheel with nitro
  if (twoWheels) {
    const lean = clamp(v.yawRate * Math.min(sp, 14) * 0.045, -0.55, 0.55) * (v.speed >= 0 ? -1 : 1);
    v.lean += (lean - v.lean) * Math.min(1, 8 * dt);
    const up = v.type === 'moped' && v.boosting && !flying && sp > 3 ? 0.38 : 0;
    v.wheelie += (up - v.wheelie) * Math.min(1, (up > v.wheelie ? 3 : 6) * dt);
  }
  stepJoys(world, v, dt, s0);
  // the horn
  v.horn = !!input.horn;
  if (v.horn) {
    if (!v.hornWas) emit(world, 'horn', v.x, v.z, { style: hornStyle(v) });
    hornHeard(world, v);
  }
  v.hornWas = v.horn;
}
// turn the body by d (rad) while the velocity keeps its direction in the world: the turn shows up as sideways slide
function rotate(v, d) {
  v.yaw = wrapAngle(v.yaw + d);
  if (d !== 0) {
    const c = Math.cos(d), s = Math.sin(d);
    const f = v.speed * c - v.slip * s;
    v.slip = v.slip * c + v.speed * s;
    v.speed = f;
  }
}

// ---- small joys: drift and air-time counters, near misses, slipstream ----
// They pay a few chaos points (with the combo) and send events the dash shows as pop-up text.
export const NEAR_MISS_GAP = 0.9;   // metres of clear air between the bodies for a close call
export const NEAR_CHAIN_GAP = 3;    // close shaves less than this many seconds apart chain up
export const NEAR_NITRO = 0.35, DRIFT_NITRO = 0.3;   // nitro (seconds) a close shave gives, and a drift per second
// the drift turbo: drift for 1.5 s / 3 s / 5 s and the end of it kicks you forward (level 1/2/3) for this long
export const TURBO_TIME = [0, 0.6, 0.9, 1.3];
export const turboLevel = (secs) => (secs >= 5 ? 3 : secs >= 3 ? 2 : secs >= 1.5 ? 1 : 0);
function stepJoys(world, v, dt) {
  const sp = Math.hypot(v.speed, v.slip || 0);
  // air time
  if (v.air && v.y > 0.3) v.airT = (v.airT || 0) + dt;
  else if (v.airT) {
    if (v.airT > 0.7) { const pts = Math.round(v.airT * 5); crime(world, 0, pts); emit(world, 'airtime', v.x, v.z, { secs: v.airT, pts }); }
    v.airT = 0;
  }
  // a drift held for a while; it tops up the nitro as you go, and a long one ends in a turbo kick
  if (v.drifting && sp > 7) {
    v.driftRun = (v.driftRun || 0) + dt; v.driftGap = 0;
    if (Number.isFinite(v.nitro)) v.nitro = Math.min(nitroMax(v), v.nitro + DRIFT_NITRO * dt);
  } else if (v.driftRun) {
    v.driftGap = (v.driftGap || 0) + dt;
    if (v.driftGap > 0.45) {
      if (v.driftRun > 1) {
        const pts = Math.round(v.driftRun * 4), lv = turboLevel(v.driftRun);
        crime(world, 0, pts);
        if (lv && !v.spinT) { v.turboT = TURBO_TIME[lv]; v.turboLv = lv; }
        emit(world, 'driftdone', v.x, v.z, { secs: v.driftRun, pts, turbo: v.spinT ? 0 : lv });
      }
      v.driftRun = 0;
    }
  }
  const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw);
  let draft = false;
  const clean = world.t - (v.touchT ?? -9) > 0.8;
  for (const o of world.vehicles) {
    if (o === v || o.dead) continue;
    const dx = o.x - v.x, dz = o.z - v.z;
    if (Math.abs(dx) > 24 || Math.abs(dz) > 24) continue;
    const along = dx * fx + dz * fz, across = dx * fz - dz * fx;
    const ofx = Math.sin(o.yaw), ofz = Math.cos(o.yaw);
    // a fast car just ahead, going my way: tuck in behind it
    if (along > 3 && along < 20 && Math.abs(across) < 1.6 && o.speed > 12 && ofx * fx + ofz * fz > 0.9 && sp > 14) draft = true;
    // passing close beside it without touching
    if (sp > 13 && Math.abs(along) < (v.T.len + o.T.len) / 2 && world.t > (o.nearT || 0) && clean && world.t - (o.touchT ?? -9) > 0.8) {
      const gap = Math.abs(across) - (v.T.wid + o.T.wid) / 2;
      const rel = Math.hypot(fx * v.speed - ofx * o.speed, fz * v.speed - ofz * o.speed);
      if (gap > 0 && gap < NEAR_MISS_GAP && rel > 8) {
        o.nearT = world.t + 4;
        // close shaves in a row make a chain: each one pays more, and each one squirts a little nitro in
        v.nearChain = world.t - (v.nearChainT ?? -9) < NEAR_CHAIN_GAP ? (v.nearChain || 1) + 1 : 1;
        v.nearChainT = world.t;
        const pts = (3 + Math.round(rel / 6)) * Math.min(4, v.nearChain);
        crime(world, 0, pts);
        if (Number.isFinite(v.nitro)) v.nitro = Math.min(nitroMax(v), v.nitro + NEAR_NITRO);
        world.stats.nearMiss = (world.stats.nearMiss || 0) + 1;
        emit(world, 'nearmiss', o.x, o.z, { pts, id: o.id, gap, chain: v.nearChain });
        if (o.driver === 'ai') {
          honk(world, o, true);
          emit(world, 'shout', o.x, o.z, { id: 'v' + o.id, kind: 1, line: (o.id + Math.floor(world.t)) % 6 });
        }
      }
    }
  }
  const was = v.draft || 0;
  v.draft = clamp(was + (draft ? dt : -dt * 2), 0, 1);
  if (v.draft >= 1 && was < 1) emit(world, 'slipstream', v.x, v.z);
}
// what the horn sounds like (carsound.js plays it)
export function hornStyle(v) {
  return { taxi: 'double', police: 'yelp', sherut: 'double', bus: 'air', moped: 'meep', scooter: 'bell', bicycle: 'bell', tank: 'deep' }[v.type] || 'beep';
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
        if (hit > 13 && !v.T.tank) crashDamage(world, v, (hit - 13) * 4, me);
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

// The people, filed in 8 m squares once a step, so each moving vehicle only looks at the people right round it
// (it used to check every person for every vehicle: 40 x 100 checks a step). The lists are reused, not rebuilt.
const PG = 8, pgOut = [];
function filePeds(world) {
  const G = world._pedGrid || (world._pedGrid = { m: new Map(), used: [] });
  for (const a of G.used) a.length = 0;
  G.used.length = 0;
  if (G.m.size > 3000) G.m.clear();   // (squares left behind as you cross the city)
  for (const ped of world.peds) {
    if (ped.state === 'dead') continue;
    const k = Math.floor(ped.x / PG) * 65536 + Math.floor(ped.z / PG);
    let a = G.m.get(k);
    if (!a) G.m.set(k, (a = []));
    if (!a.length) G.used.push(a);
    a.push(ped);
  }
}
function pedsNear(world, x, z, r) {
  const G = world._pedGrid;
  pgOut.length = 0;
  for (let cx = Math.floor((x - r) / PG); cx <= Math.floor((x + r) / PG); cx++) {
    for (let cz = Math.floor((z - r) / PG); cz <= Math.floor((z + r) / PG); cz++) {
      const a = G.m.get(cx * 65536 + cz);
      if (a) for (let i = 0; i < a.length; i++) pgOut.push(a[i]);
    }
  }
  return pgOut;
}

export function stepVehicles(world, input, dt) {
  const p = world.player, map = world.map;
  filePeds(world);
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
      if (v.driver === 'player') v.wasMine = true;
      if (v.burnT >= burnTime(v)) { destroyVehicle(world, v); continue; }
    }
    const pd = Math.hypot(v.x - p.x, v.z - p.z);
    if (pd > 170 && v.driver !== 'cop') continue;
    if (v.driver === 'ai' && world.off && world.off.simtraffic) continue;   // (debug switchboard: traffic stands still)
    const s0 = v.speed, yaw0 = v.yaw, x0 = v.x, z0 = v.z;
    if (v.slip === undefined) Object.assign(v, { slip: 0, yawRate: 0, steer: 0, y: 0, vy: 0, pitch: 0, roll: 0, rollV: 0, air: false, sp: 0, spv: 0, sr: 0, srv: 0, sy: 0, syv: 0 });
    const flying = v.air && v.y > 0.3;
    if (v.driver === 'player') stepPlayerDriving(world, v, input, dt);
    else {
      if (!flying) {
        if (v.driver === 'ai') stepAi(world, v, dt);
        else if (v.driver === 'cop') stepCop(world, v, dt);
        else if (v.driver === 'crew') stepCrewCar(world, v, dt);   // rival crews' cars and street racers (sim/crews.js)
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
    const circ = circles(v);
    for (let ci = 0; ci < circ.length; ci++) {
      const off = circ[ci][0], r = circ[ci][1];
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
        // the speed into the wall is lost (a little bounce); along the wall the car scrapes on, losing only
        // what the friction of that blow takes: a glancing hit slides along instead of stopping dead
        if (vn < 0) { wx -= 1.25 * vn * nx; wz -= 1.25 * vn * nz; }
        const tx = wx - (wx * nx + wz * nz) * nx, tz = wz - (wx * nx + wz * nz) * nz, tl = Math.hypot(tx, tz);
        if (tl > 1e-6) { const keep = Math.max(0, tl - 0.35 * impact - 0.25) / tl * 0.995; wx -= tx * (1 - keep); wz -= tz * (1 - keep); }
        const scrape = Math.hypot(wx, wz);
        if (v.driver === 'player' && scrape > 5 && world.t >= (v.scrapeT || 0)) { v.scrapeT = world.t + 0.08; emit(world, 'scrape', hx, hz); }
        v.speed = wx * sx + wz * cz; v.slip = -wx * cz + wz * sx;
        // a corner that hits turns the car: the nose swings away from the wall (squares it up for a scrape)
        if (impact > 1.5 && !v.T.tank) {
          const ox = hx - v.x, oz = hz - v.z, k = impact / (v.T.len * v.T.len / 12 + 0.3);
          v.yawRate = clamp((v.yawRate || 0) + (oz * nx - ox * nz) * k * 0.35, -4, 4);
        }
      } else { impact = Math.abs(v.speed); v.speed *= -0.3; }
      if (impact > WALL_SAFE && !v.T.tank && world.t >= (v.wallT || 0)) {
        // cars are tough: a wall at city speed only dents, a real smash does harm
        v.wallT = world.t + BUMP_COOLDOWN;
        crashDamage(world, v, (impact - WALL_SAFE) * 1.8, v.driver === 'player');
        dent(world, v, hx, hz, (impact - WALL_SAFE) * 1.8);
        emit(world, 'crash', v.x, v.z, { hard: impact, wall: true, mine: v.driver === 'player' });
        if (v.driver === 'player' && impact > 17) world.hitStop = Math.max(world.hitStop || 0, Math.min(0.12, impact * 0.004));   // a big smash: a split-second freeze
        if (v.driver === 'player' && impact > 24) world.slowMo = Math.max(world.slowMo || 0, 0.45);   // a huge one: a breath of slow motion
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
      const low = (q) => q === 'road' || q === 'bike';   // cycle lanes sit at road level
      if (was && was !== now && !v.air && sp > 3 && low(was) !== low(now) && (was === 'pave' || now === 'pave')) {
        v.vy = Math.max(v.vy, Math.min(1.4, 0.9 + sp * 0.02));   // a jolt, never a launch
        v.spv += now === 'road' ? -0.8 : 0.8; v.srv += (v.steer >= 0 ? 1 : -1) * 0.6; v.syv -= sp * 0.06;
        emit(world, 'curb', v.x, v.z, { speed: sp });
      }
    }

    // people in the way (not when flying over them): only the people in the grid squares round the vehicle
    if (Math.abs(v.speed) > 3 && v.y < 1.1) {
      const reach = v.T.len / 2 + 0.4;
      const me = v.driver === 'player';
      const near = pedsNear(world, v.x, v.z, reach);
      for (let k = 0; k < near.length; k++) {
        const ped = near[k];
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
      const cia = circles(a), cib = circles(b);
      for (let ia = 0; ia < cia.length; ia++) {
        const oa = cia[ia][0], ra = cia[ia][1];
        for (let ib = 0; ib < cib.length; ib++) {
          const ob = cib[ib][0], rb = cib[ib][1];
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
        if (victim.driver !== 'player' || hitter.driver !== 'cop' || rel < 1.5 || victim.T.tank || copLevel(world) < 3) return;   // (the PIT move: three stars and up)
        const s = Math.sin(victim.yaw), c = Math.cos(victim.yaw), ox = cx - victim.x, oz = cz - victim.z;
        const along = ox * s + oz * c, across = -ox * c + oz * s;
        if (along > -0.4 || Math.abs(across) < 0.25 || world.t < (victim.pitT || 0)) return;
        victim.pitT = world.t + 0.8;
        hitter.pitBack = world.t + 6;
        victim.yawRate += -Math.sign(across) * clamp(rel * 0.35, 0.7, 2.5);
        victim.spinT = Math.max(victim.spinT || 0, 0.6);
      };
      pit(a, b); pit(b, a);
      // scooter chaos: a knock off an e-scooter, moped or bike throws its riders off
      for (const [r, o] of [[a, b], [b, a]]) if (rel > 3 && r.driver === 'ai' && (r.type === 'scooter' || r.type === 'moped' || r.type === 'bicycle')) throwRiders(world, r, o);
      if (rel <= (a.T.tank || b.T.tank ? 2 : BUMP_SAFE)) continue;
      const byPlayer = playerSpeed > 3;
      let counted = false;
      // the heavier one does more of the harm
      if (world.t >= (a.bumpT || 0)) { a.bumpT = world.t + BUMP_COOLDOWN; counted = true; const h = b.T.tank ? 200 : (rel - BUMP_SAFE) * 1.5 * clamp(mb / ma, 0.3, 2.5); crashDamage(world, a, h, byPlayer); dent(world, a, cx, cz, h); }
      if (world.t >= (b.bumpT || 0)) { b.bumpT = world.t + BUMP_COOLDOWN; counted = true; const h = a.T.tank ? 200 : (rel - BUMP_SAFE) * 1.5 * clamp(ma / mb, 0.3, 2.5); crashDamage(world, b, h, byPlayer); dent(world, b, cx, cz, h); }
      if (counted) {
        emit(world, 'crash', cx, cz, { hard: rel, mine: a.driver === 'player' || b.driver === 'player' });
        if ((a.driver === 'player' || b.driver === 'player') && rel > 15) world.hitStop = Math.max(world.hitStop || 0, Math.min(0.12, rel * 0.004));
        if (byPlayer) crime(world, 2, 2);
      }
    }
  }
}
