// Police response: how many come, when they shoot, roadblocks, and cooling off.
// Escaping is a skill anyone can learn (owner feedback, round 4): the police must SEE you, for a moment,
// with the car pointing your way; break the line of sight and a short timer runs (5 s at one star, 8 s at
// two...); stay far from every unit and the stars also melt away on their own. One to two stars are easy
// to shake off, three is a real chase, four and five are hard.
import { randomRoadPointNear, lineClear, resolveCircle, buildingAt } from './map.js';
import { heatLevel, COPS_PER_LEVEL, HEAT_LEVELS, emit } from './score.js';
import { spawnVehicle } from './vehicle.js';
import { spawnPed, PED_CAP } from './ped.js';
import { CAPS } from './spawn.js';
import { angleTo } from './geom.js';
import { offLimits } from './surface.js';
import { copCarShot } from './copai.js';
import { stepPursuit, underCover, isNight, atSpot } from './pursuit.js';

export const QUIET_TIME = 10;   // below one star: seconds without crime before heat starts to drop
export const HEAT_DECAY = 6;    // heat points per second after that
// With stars, the police must SEE you. Unseen this long (by stars) and they give up.
export const ESCAPE_TIME = [0, 5, 8, 12, 13, 22];
// how far police see you (clear line needed, except from the air); fewer stars, shorter sight
export const SIGHT_BY = { car: [0, 34, 40, 45, 50, 60], ped: [0, 22, 26, 32, 35, 35] };
export const SIGHT = { car: 55, ped: 35, heli: 65 };   // (the four-star values, for anything that wants one number)
export const BLOCK_SIGHT = 0.7;   // officers at a roadblock watch the street, not every alley: they see this much less far
export const NIGHT_SIGHT = 0.75;   // in the dark they see this much less far (the helicopter's spotlight does not care)
// while they are searching, a unit must keep you in view this long before it counts as spotting you again
export const SPOT_TIME = [0, 0.8, 0.6, 0.4, 0.4, 0.2];
export const FRESH = 1.5;       // a unit that has just arrived needs a moment before it can spot anyone
export const SEEN_MEMORY = 1;   // seconds a sighting counts as "they know where you are"
export const REVEAL_HEAT = 6;   // a crime this big (heat gained at once) gives your position away while they search
// far from every unit the stars melt away slowly, even if someone far off technically sees you
export const FAR = 38, FAR_AFTER = 3, DRIFT = [0, 2.6, 2.2, 1.3, 3, 0.3];
export const SPAWN_GAP = [0, 7, 5, 3, 2.5, 1.2];   // seconds between fresh units, by stars
export const DISPATCH = [0, 3, 3, 1.5, 1, 1];        // the first unit takes this long to arrive
export const MAX_POLICE_CARS = 8;
// how many units chase you at once (four stars: four cars and the helicopter, with roadblocks and spike strips ahead)
export const CHASERS = COPS_PER_LEVEL.map((n, i) => (i === 4 ? Math.min(n, 4) : n));                    // police cars with a crew (chasing + roadblocks)
const MAX_COP_PEDS = 4;

// When the streets are full, a police car takes the place of the oldest wreck, or else of the farthest empty vehicle.
function makeRoom(world, need = 1) {
  const p = world.player;
  while (world.vehicles.length + need > CAPS.vehicles) {
    let pick = -1, score = -1;
    world.vehicles.forEach((v, i) => {
      if (v === p.inVehicle || v.driver === 'cop' || v.driver === 'block' || v.driver === 'player') return;
      const d = Math.hypot(v.x - p.x, v.z - p.z);
      if (d < 40) return;   // never something right next to the player
      const s = (v.dead ? 100000 + v.deadT : v.driver === null ? 1000 : 0) + d;
      if (s > score) { score = s; pick = i; }
    });
    if (pick < 0) return false;
    world.vehicles.splice(pick, 1);
  }
  return true;
}

// is there a clear view between two points: walls block it, street trees do not
export function canSee(map, ax, az, bx, bz) {
  const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 2));
  for (let i = 1; i < n; i++) {
    const b = buildingAt(map, ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n);
    if (b && !b.tree) return false;
  }
  return true;
}

// Who can see the player right now: { any, near } (near: distance of the closest unit of any kind)
export function policeSee(world, level = heatLevel(world)) {
  const p = world.player, map = world.map;
  const out = { any: false, near: Infinity, by: null };
  if (world.isr && world.isr.inside) return out;   // inside a kiosk: off the street
  const dark = isNight(world) ? NIGHT_SIGHT : 1;
  const L = Math.max(1, level);
  const h = world.heli;
  if (h && !h.leaving) {
    const d = Math.hypot(h.x - p.x, h.z - p.z);
    out.near = Math.min(out.near, d);
    // from the air only cover hides you: trees, the market awnings, under a bridge
    if (d < SIGHT.heli && !underCover(map, p.x, p.z)) { out.any = true; out.by = 'heli'; }
  }
  for (const v of world.vehicles) {
    if (v.dead || (v.driver !== 'cop' && v.driver !== 'block')) continue;
    const dx = p.x - v.x, dz = p.z - v.z, d = Math.hypot(dx, dz);
    out.near = Math.min(out.near, d);
    if (out.any || d > SIGHT_BY.car[L] * dark * (v.piece === 'roadblock' ? BLOCK_SIGHT : 1)) continue;
    if (v.copBorn !== undefined && world.t - v.copBorn < FRESH) continue;
    // a driving car looks ahead and to the sides, not straight back (officers at a roadblock look all round)
    if (v.driver === 'cop' && d > 8 && (dx * Math.sin(v.yaw) + dz * Math.cos(v.yaw)) / d < -0.35) continue;
    if (canSee(map, v.x, v.z, p.x, p.z)) { out.any = true; out.by = v.id; }
  }
  for (const q of world.peds) {
    if (!q.cop || q.state === 'dead') continue;
    const d = Math.hypot(q.x - p.x, q.z - p.z);
    out.near = Math.min(out.near, d);
    if (out.any || d > SIGHT_BY.ped[L] * dark) continue;
    if (canSee(map, q.x, q.z, p.x, p.z)) { out.any = true; out.by = q.id; }
  }
  return out;
}

// world.hunt: where the police think you are. seen = they know right now; otherwise they search
// a circle (x, z, r) around the last sighting, and after ESCAPE_TIME unseen the stars are gone.
// h.left: seconds until they give up (for the HUD), h.lvl: the stars when they lost you.
function stepHunt(world, dt, level) {
  const p = world.player;
  let h = world.hunt;
  if (!h) h = world.hunt = { seen: true, searching: false, x: p.x, z: p.z, r: 0, seenT: world.t, crimeT: world.lastCrimeT, lookT: 0 };
  if (h.lastHeat === undefined) Object.assign(h, { lastHeat: world.heat, spot: 0, nearT: 0, lvl: level, lookT: h.lookT || 0 });
  const gain = world.heat - h.lastHeat;
  h.lastHeat = world.heat;
  if (level === 0 || p.dead) {
    Object.assign(h, { seen: true, searching: false, x: p.x, z: p.z, r: 0, seenT: world.t, crimeT: world.lastCrimeT, spot: 0, nearT: 0, lvl: 0, left: 0 });
    return;
  }
  // a real crime (not a bump) gives you away
  if (world.lastCrimeT > h.crimeT) { h.crimeT = world.lastCrimeT; if (gain >= REVEAL_HEAT) { h.seenT = world.t; h.by = 'crime'; } }
  h.lookT -= dt;
  if (h.lookT <= 0) {
    const step = 0.2 - h.lookT;
    h.lookT = 0.2;
    const s = policeSee(world, level);
    h.near = s.near;
    h.nearT = s.near < FAR ? 0 : h.nearT + step;
    const already = world.t - h.seenT < SEEN_MEMORY;
    if (s.any) {
      h.spot += step;
      // they keep you if they have you; while searching it takes a moment of clear view to spot you again
      if (already || h.spot >= SPOT_TIME[level]) {
        if (!already) emit(world, 'spotted', p.x, p.z, { by: s.by });
        h.seenT = world.t; h.by = s.by;
      }
    } else h.spot = 0;
  }
  const unseen = world.t - h.seenT;
  if (unseen <= 0.001) { h.x = p.x; h.z = p.z; h.lvl = level; }
  const was = h.searching;
  h.seen = unseen < SEEN_MEMORY;
  h.searching = !h.seen;
  if (h.searching && !was) emit(world, 'lost', h.x, h.z);
  const give = ESCAPE_TIME[Math.max(level, Math.min(h.lvl || level, 5))] || ESCAPE_TIME[level];
  h.r = h.searching ? Math.min(90, 20 + unseen * 4) : 0;
  h.left = Math.max(0, give - unseen);
  if (unseen > give) { escape(world); return; }
  // an escape spot (a garage, the market, a park...: pursuit.js) ends it at once, if nobody sees you get there
  const spot = atSpot(world);
  if (spot && h.searching) { escape(world, spot); return; }
  if (spot && world.t - (h.spotSeenT ?? -9) > 4) { h.spotSeenT = world.t; emit(world, 'spotSeen', p.x, p.z, { kind: spot.kind }); }
  // far from every unit: the stars melt away slowly
  if (h.nearT > FAR_AFTER) world.heat = Math.max(0, world.heat - DRIFT[level] * dt);
}

function escape(world, spot = null) {
  const p = world.player;
  world.heat = 0;
  emit(world, 'escaped', p.x, p.z, { ...(world.chase ? { stars: world.chase.peak, dur: world.t - world.chase.t0 } : {}), ...(spot ? { via: spot.kind, en: spot.en, he: spot.he } : {}) });
  if (world.chase) world.chase.on = false;
  Object.assign(world.hunt, { seen: true, searching: false, r: 0, seenT: world.t, spot: 0, nearT: 0, left: 0 });
}

export function stepHeat(world, dt) {
  const p = world.player, map = world.map;
  const before = heatLevel(world);
  if (before === 0 && world.t - world.lastCrimeT > QUIET_TIME) world.heat = Math.max(0, world.heat - HEAT_DECAY * dt);
  stepHunt(world, dt, heatLevel(world));
  const level = heatLevel(world);
  // the stars melted away (or a garage cleared them) while they were looking for you: that is an escape too
  if (level === 0 && world.chase && world.chase.on && !p.dead && !world.events.some((e) => e.type === 'escaped')) escape(world);
  // a fresh chase: the first unit needs a moment to get there
  if (before === 0 && level > 0 && !(world.chase && world.chase.on)) world.copSpawnT = Math.max(world.copSpawnT, DISPATCH[level]);
  stepPursuit(world, dt, level);   // chase stats, escape rewards, alarms, megaphone, hot cash (pursuit.js)

  let cars = 0, blocks = 0, copPeds = 0;
  // officers on foot far behind are out of the chase: they do not hold back fresh cars
  for (const ped of world.peds) if (ped.cop && ped.state !== 'dead' && Math.hypot(ped.x - p.x, ped.z - p.z) < 60) copPeds++;
  for (const v of world.vehicles) {
    if (v.dead) continue;
    // only police cars with someone in them count: wrecks and abandoned cars are not chasing anybody
    if (v.driver === 'block') { if (level === 0) { v.driver = null; continue; } blocks++; }
    if (v.driver !== 'cop') continue;
    if (level === 0 && !v.respond) { v.driver = 'ai'; v.ai = null; continue; }
    if (level === 0) continue;   // a patrol on its way to an alarm (pursuit.js)
    cars++;
    const d = Math.hypot(v.x - p.x, v.z - p.z);
    if (p.dead) continue;
    // officers jump out next to a player on foot, or at the promenade edge when you fled onto the beach
    const beach = offLimits(map, p.x, p.z) && d < 70 && (Math.abs(v.speed) < 3 || world.t - (v.edgeT ?? -9) < 1);
    if ((beach || (!p.inVehicle && d < 12 && Math.abs(v.speed) < 3)) && !v.T.tank && copPeds < MAX_COP_PEDS && world.peds.length < PED_CAP) {
      const s = resolveCircle(map, v.x + Math.cos(v.yaw) * 1.9, v.z - Math.sin(v.yaw) * 1.9, 0.4);
      spawnPed(world, s.x, s.z, { cop: true });
      copPeds++; v.driver = null; cars--;
      continue;
    }
    // from level 3 they shoot out of the car: a tell first, then the shot; at 4 stars they go for your tyres (copai.js)
    const seen = !world.hunt || world.hunt.seen;
    if (level >= 3 && seen && !v.T.tank && d < 30 && world.t >= v.shootT && lineClear(map, v.x, v.z, p.x, p.z)) copCarShot(world, v, level);
    else if (v.tellT && (d >= 30 || !seen || !lineClear(map, v.x, v.z, p.x, p.z))) v.tellT = null;
  }

  if (p.dead || level === 0) return;
  // at five stars the army joins in with a tank that fires shells
  world.tankT = (world.tankT || 0) - dt;
  const armyTank = world.vehicles.find((v) => v.type === 'tank' && v.driver === 'cop' && !v.dead);
  if (level >= 5 && !armyTank && world.tankT <= 0 && cars + blocks < MAX_POLICE_CARS && makeRoom(world)) {
    world.tankT = 1;   // (tried again soon if there was no road for it)
    const n = randomRoadPointNear(map, p.x, p.z, 80, 120, world.rng);
    if (n && !(n.road && n.road.noCars)) { world.tankT = 25; const t = spawnVehicle(world, 'tank', n.x, n.z, angleTo(n.x, n.z, p.x, p.z), 'cop'); t.copBorn = world.t; cars++; }
  }
  if (armyTank && world.t >= armyTank.shootT) {
    const d = Math.hypot(armyTank.x - p.x, armyTank.z - p.z);
    if (d < 55 && d > 9 && lineClear(map, armyTank.x, armyTank.z, p.x, p.z)) {
      armyTank.shootT = world.t + 4;
      const yaw = angleTo(armyTank.x, armyTank.z, p.x, p.z) + (world.rng() - 0.5) * 0.12;
      world.projectiles.push({ id: world.nextId++, kind: 'rocket', owner: armyTank.id, byPlayer: false, x: armyTank.x + Math.sin(yaw) * 4.6, z: armyTank.z + Math.cos(yaw) * 4.6, y: 2.1, t: 0, yaw, vx: Math.sin(yaw) * 45, vz: Math.cos(yaw) * 45 });
      emit(world, 'rocket', armyTank.x, armyTank.z);
    }
  }

  // fresh units. At one or two stars no new ones join while they search for you: the ones there look.
  world.copSpawnT -= dt;
  const h = world.hunt, searching = !!(h && h.searching);
  if (world.copSpawnT <= 0 && !(searching && level <= 2) && cars + copPeds < CHASERS[level] && cars + blocks < MAX_POLICE_CARS && makeRoom(world)) {
    world.copSpawnT = SPAWN_GAP[level];
    // backup heads for where you are thought to be, and comes from far enough that you get a head start
    const cx = searching ? h.x : p.x, cz = searching ? h.z : p.z;
    for (let k = 0; k < (level >= 4 ? 4 : 2); k++) {
      const n = randomRoadPointNear(map, cx, cz, 85, 140, world.rng);
      if (!n || (n.road && n.road.noCars) || offLimits(map, n.x, n.z) || Math.hypot(n.x - p.x, n.z - p.z) < 75) continue;
      // below five stars backup never appears in front of you: it comes from behind or the side (ahead: set pieces, setpiece.js)
      if (level <= 4 && p.inVehicle && !searching && (n.x - p.x) * Math.sin(p.inVehicle.yaw) + (n.z - p.z) * Math.cos(p.inVehicle.yaw) > 20) continue;
      const v = spawnVehicle(world, 'police', n.x, n.z, angleTo(n.x, n.z, cx, cz), 'cop');
      v.speed = 8; v.copBorn = world.t;
      emit(world, 'siren', n.x, n.z);
      break;
    }
  }

  // roadblocks, ambushes and spike strips ahead of you: sim/setpiece.js (called from pursuit.js)
}

export { HEAT_LEVELS };
