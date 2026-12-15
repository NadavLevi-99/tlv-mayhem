// Police response: how many come, when they shoot, roadblocks, and cooling off.
import { nearestRoad, randomRoadPointNear, lineClear, resolveCircle, buildingAt } from './map.js';
import { heatLevel, COPS_PER_LEVEL, emit } from './score.js';
import { spawnVehicle, damageVehicle } from './vehicle.js';
import { spawnPed, PED_CAP } from './ped.js';
import { CAPS } from './spawn.js';
import { damagePlayer } from './combat.js';
import { angleTo } from './geom.js';
import { offLimits } from './surface.js';
import { copCarShot } from './copai.js';

export const QUIET_TIME = 10;   // below one star: seconds without crime before heat starts to drop
export const HEAT_DECAY = 6;    // heat points per second after that
// With stars, the police must SEE you. Unseen this long (by stars) and they give up.
export const ESCAPE_TIME = [0, 8, 10, 14, 18, 22];
export const SIGHT = { car: 55, ped: 35, heli: 80 };   // how far police see you (clear line needed, except from the air)
export const SEEN_MEMORY = 1;   // seconds a sighting counts as "they know where you are"
export const MAX_POLICE_CARS = 8;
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

// Who can see the player right now
function policeSee(world) {
  const p = world.player, map = world.map;
  const h = world.heli;
  if (h && !h.leaving && Math.hypot(h.x - p.x, h.z - p.z) < SIGHT.heli) return true;
  for (const v of world.vehicles) {
    if (v.dead || (v.driver !== 'cop' && v.driver !== 'block')) continue;
    const d = Math.hypot(v.x - p.x, v.z - p.z);
    if (d < SIGHT.car && canSee(map, v.x, v.z, p.x, p.z)) return true;
  }
  for (const q of world.peds) {
    if (!q.cop || q.state === 'dead') continue;
    const d = Math.hypot(q.x - p.x, q.z - p.z);
    if (d < SIGHT.ped && canSee(map, q.x, q.z, p.x, p.z)) return true;
  }
  return false;
}

// world.hunt: where the police think you are. seen = they know right now; otherwise they search
// a circle (x, z, r) around the last sighting, and after ESCAPE_TIME unseen the stars are gone.
function stepHunt(world, dt, level) {
  const p = world.player;
  let h = world.hunt;
  if (!h) h = world.hunt = { seen: true, searching: false, x: p.x, z: p.z, r: 0, seenT: world.t, crimeT: world.lastCrimeT, lookT: 0 };
  if (level === 0 || p.dead) {
    Object.assign(h, { seen: true, searching: false, x: p.x, z: p.z, r: 0, seenT: world.t, crimeT: world.lastCrimeT });
    return;
  }
  // a crime gives you away
  if (world.lastCrimeT > h.crimeT) { h.crimeT = world.lastCrimeT; h.seenT = world.t; }
  h.lookT -= dt;
  if (h.lookT <= 0) {
    h.lookT = 0.2;
    if (policeSee(world)) h.seenT = world.t;
  }
  const unseen = world.t - h.seenT;
  if (unseen <= 0.001) { h.x = p.x; h.z = p.z; }
  h.seen = unseen < SEEN_MEMORY;
  h.searching = !h.seen;
  h.r = h.searching ? Math.min(90, 20 + unseen * 4) : 0;
  h.left = Math.max(0, ESCAPE_TIME[level] - unseen);
  if (unseen > ESCAPE_TIME[level]) {
    world.heat = 0;
    emit(world, 'escaped', p.x, p.z);
    Object.assign(h, { seen: true, searching: false, r: 0, seenT: world.t });
  }
}

export function stepHeat(world, dt) {
  const p = world.player, map = world.map;
  if (heatLevel(world) === 0 && world.t - world.lastCrimeT > QUIET_TIME) world.heat = Math.max(0, world.heat - HEAT_DECAY * dt);
  stepHunt(world, dt, heatLevel(world));
  const level = heatLevel(world);

  let cars = 0, blocks = 0, policeTotal = 0, copPeds = 0;
  // officers on foot far behind are out of the chase: they do not hold back fresh cars
  for (const ped of world.peds) if (ped.cop && ped.state !== 'dead' && Math.hypot(ped.x - p.x, ped.z - p.z) < 60) copPeds++;
  for (const v of world.vehicles) {
    if (v.dead) continue;
    // only police cars with someone in them count: wrecks and abandoned cars are not chasing anybody
    if (v.driver === 'block') { if (level === 0) { v.driver = null; continue; } blocks++; policeTotal++; }
    if (v.driver !== 'cop') continue;
    if (level === 0) { v.driver = 'ai'; v.ai = null; continue; }
    policeTotal++;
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
    // from level 3 they shoot out of the car
    // from level 3 they shoot out of the car: a tell first, then the shot; at 4 stars they go for your tyres (copai.js)
    if (level >= 3 && !v.T.tank && d < 30 && world.t >= v.shootT && lineClear(map, v.x, v.z, p.x, p.z)) copCarShot(world, v, level);
    else if (v.tellT && (d >= 30 || !lineClear(map, v.x, v.z, p.x, p.z))) v.tellT = null;
  }

  if (p.dead || level === 0) return;
  // at five stars the army joins in with a tank that fires shells
  world.tankT = (world.tankT || 0) - dt;
  const armyTank = world.vehicles.find((v) => v.type === 'tank' && v.driver === 'cop' && !v.dead);
  if (level >= 5 && !armyTank && world.tankT <= 0 && policeTotal < MAX_POLICE_CARS && makeRoom(world)) {
    world.tankT = 25;
    const n = randomRoadPointNear(map, p.x, p.z, 80, 120, world.rng);
    if (n && !(n.road && n.road.noCars)) { spawnVehicle(world, 'tank', n.x, n.z, angleTo(n.x, n.z, p.x, p.z), 'cop'); policeTotal++; }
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

  world.copSpawnT -= dt;
  if (world.copSpawnT <= 0 && cars + copPeds < COPS_PER_LEVEL[level] && policeTotal < MAX_POLICE_CARS - (level >= 5 && !armyTank ? 1 : 0) && makeRoom(world)) {
    world.copSpawnT = 1.5;
    // backup heads for where you are thought to be
    const h = world.hunt, cx = h && h.searching ? h.x : p.x, cz = h && h.searching ? h.z : p.z;
    const n = randomRoadPointNear(map, cx, cz, 70, 120, world.rng);
    if (n && !(n.road && n.road.noCars) && (!h || !h.searching || Math.hypot(n.x - p.x, n.z - p.z) > 45)) {
      const v = spawnVehicle(world, 'police', n.x, n.z, angleTo(n.x, n.z, cx, cz), 'cop');
      v.speed = 8;
      emit(world, 'siren', n.x, n.z);
    }
  }

  // roadblocks on the street ahead of you
  world.blockT -= dt;
  if (level >= 4 && world.blockT <= 0 && !(world.hunt && world.hunt.searching) && blocks < 4 && policeTotal + 3 <= MAX_POLICE_CARS && makeRoom(world, 2)) {
    world.blockT = 20;
    const yaw = p.inVehicle ? p.inVehicle.yaw : p.yaw;
    const n = nearestRoad(map, p.x + Math.sin(yaw) * 90, p.z + Math.cos(yaw) * 90);
    if (n && n.d < 12 && !(n.road && n.road.noCars) && Math.hypot(n.x - p.x, n.z - p.z) > 50) {
      const across = n.dir + Math.PI / 2;
      for (const s of [-2.4, 2.4]) {
        spawnVehicle(world, 'police', n.x + Math.sin(across) * s, n.z + Math.cos(across) * s, across, 'block');
      }
    }
  }
}
