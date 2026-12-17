// Street races against crew drivers on real routes: a start grid, a 3-2-1 countdown, checkpoints (the yellow column
// and the GPS lead to the next one), your place (1st/4), rivals who drive well but make mistakes, a light rubber band.
// Traffic stays on. world.race = { route, cps, path, cum, racers, count, t, cp, done, order, place }.
// The rivals are crew cars (sim/crews.js) with v.race; sim/vehicle.js calls stepCrewCar -> stepRacer for them.
// Pure logic. Started and ended by sim/actions.js (the 'race' mission).
import { angleTo, wrapAngle } from './geom.js';
import { nearestRoad } from './map.js';
import { toXZ } from './plan.js';
import { findRoute } from './gps.js';
import { emit } from './score.js';
import { driveTo, spawnVehicle, VEHICLE_TYPES } from './vehicle.js';
import { crewCar, pathAhead, blocked, CREW_IDS } from './crews.js';

// [id, en, he, crew, [lat, lon]...] the first point is the start line, the last the finish
export const ROUTES = [
  ['ibn', 'Ibn Gvirol to Rabin Square', 'אבן גבירול לכיכר רבין', 'pool', [32.0905, 34.7827], [32.0850, 34.7820], [32.0805, 34.7815], [32.0782, 34.7762], [32.0835, 34.7740], [32.0872, 34.7790]],
  ['tayelet', 'Along the seafront', 'לאורך הטיילת', 'hawks', [32.0905, 34.7735], [32.0855, 34.7700], [32.0800, 34.7680], [32.0745, 34.7660], [32.0690, 34.7640]],
  ['roth', 'Rothschild, Allenby and the market', 'רוטשילד, אלנבי והשוק', 'lions', [32.0705, 34.7790], [32.0662, 34.7752], [32.0632, 34.7722], [32.0650, 34.7700], [32.0682, 34.7706], [32.0700, 34.7686]],
  ['jaffa', 'Jaffa port sprint', 'ספרינט בנמל יפו', 'hawks', [32.0575, 34.7625], [32.0553, 34.7575], [32.0533, 34.7530], [32.0505, 34.7540], [32.0480, 34.7560]],
  ['east', 'Night run on the east side', 'מרוץ לילה במזרח', 'towers', [32.0900, 34.7880], [32.0850, 34.7895], [32.0790, 34.7905], [32.0740, 34.7908], [32.0690, 34.7885]],
].map(([id, en, he, crew, ...pts]) => ({ id, en, he, crew, pts }));
export const RACE = { cp: 18, rivals: 3, pace: [24, 25.5, 27, 28.5, 30], count: 3, outOfCar: 8 };

const KX = 1;
// the route's checkpoints on this map (on a test map: along the roads)
export function routePoints(map, route) {
  if (map.origin) return route.pts.map(([lat, lon]) => { const [x, z] = toXZ(map, lat, lon); const n = nearestRoad(map, x, z); return n ? { x: n.x, z: n.z } : { x, z }; });
  // test maps: a loop through the road ends
  const pts = [];
  for (const r of map.roads) { pts.push({ x: r.pts[0][0], z: r.pts[0][1] }); pts.push({ x: r.pts[r.pts.length - 1][0], z: r.pts[r.pts.length - 1][1] }); }
  return pts.slice(0, 4).map((q) => { const n = nearestRoad(map, q.x, q.z); return n ? { x: n.x, z: n.z } : q; });
}
// one path through all the checkpoints, with the running length
export function buildPath(map, cps) {
  const path = [[cps[0].x, cps[0].z]], cpAt = [0];
  for (let i = 1; i < cps.length; i++) {
    const r = findRoute(map, cps[i - 1].x, cps[i - 1].z, cps[i].x, cps[i].z) || [[cps[i - 1].x, cps[i - 1].z], [cps[i].x, cps[i].z]];
    for (const q of r.slice(1)) if (Math.hypot(q[0] - path[path.length - 1][0], q[1] - path[path.length - 1][1]) > 0.5) path.push(q);
    cpAt.push(path.length - 1);
  }
  const cum = [0];
  for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
  return { path, cum, cpAt, len: cum[cum.length - 1] };
}
// metres along the path at (x, z), near piece i
function along(R, i, x, z) {
  const { path, cum } = R;
  const k = Math.max(0, Math.min(path.length - 2, i));
  const [ax, az] = path[k], [bx, bz] = path[k + 1];
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
  return cum[k] + Math.sqrt(l2) * t;
}

// set up the grid: you in the second row, the rivals around you. Returns world.race or null.
export function startRace(world, route, tier = 0) {
  const p = world.player, map = world.map;
  const cps = routePoints(map, route);
  if (cps.length < 2) return null;
  const P = buildPath(map, cps);
  if (P.len < 100) return null;
  const yaw = angleTo(P.path[0][0], P.path[0][1], P.path[Math.min(2, P.path.length - 1)][0], P.path[Math.min(2, P.path.length - 1)][1]);
  const fx = Math.sin(yaw), fz = Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
  const slot = (row, col) => ({ x: P.path[0][0] - fx * row * 7 + rx * (col ? 2.2 : -2.2), z: P.path[0][1] - fz * row * 7 + rz * (col ? 2.2 : -2.2) });
  // your car (or a quick one lent for the race)
  let v = p.inVehicle;
  const s = slot(1, 1);
  if (!v || v.T.len < 3 || v.T.tank) {
    if (v) { v.driver = null; p.inVehicle = null; }
    v = spawnVehicle(world, 'car', s.x, s.z, yaw, 'player');
    v.shape = 'coupe'; v.lux = 'coupe'; v.ownPaint = 0xc41a1a; v.T = { ...VEHICLE_TYPES.car, hp: VEHICLE_TYPES.car.hp * 1.3 }; v.hp = v.T.hp;
    v.lent = true;
    p.inVehicle = v;
  }
  Object.assign(v, { x: s.x, z: s.z, yaw, speed: 0, slip: 0, yawRate: 0 });
  p.x = v.x; p.z = v.z;
  world.lookYaw = yaw;
  const R = { route: route.id, cps, ...P, racers: [], count: RACE.count, t: 0, cp: 1, pi: 0, done: false, order: [], place: 0, vid: v.id, outT: 0, tier };
  const crews = [route.crew, ...CREW_IDS.filter((c) => c !== route.crew)];
  [[0, 0], [0, 1], [1, 0]].slice(0, RACE.rivals).forEach(([row, col], i) => {
    const q = slot(row, col);
    const c = crewCar(world, crews[i % crews.length], q.x, q.z, yaw, 'race', 1);
    c.shape = ['coupe', 'cabrio', 'saloon'][i % 3];
    c.race = { i: 0, skill: [1.0, 0.96, 0.92][i] * (0.98 + world.rng() * 0.04), slipT: 0, cp: 1, done: false };
    R.racers.push(c.id);
  });
  world.race = R;
  emit(world, 'raceStart', s.x, s.z, { route: route.id });
  return R;
}
const racerCars = (world, R) => R.racers.map((id) => world.vehicles.find((v) => v.id === id)).filter(Boolean);

// a rival at the wheel (sim/vehicle.js -> crews.js stepCrewCar)
export function stepRacer(world, v, dt) {
  const R = world.race, r = v.race;
  if (!R || R.count > 0 || r.done) { v.speed *= Math.max(0, 1 - 4 * dt); return; }
  const t = pathAhead(R.path, r.i, v.x, v.z, 9 + Math.abs(v.speed) * 0.7);
  r.i = t.i;
  // slow for the bends ahead
  const far = pathAhead(R.path, r.i, v.x, v.z, 22 + Math.abs(v.speed) * 1.2);
  let want = RACE.pace[Math.min(R.tier, RACE.pace.length - 1)] * r.skill;
  const bend = Math.max(t.turn, far.turn);
  if (bend > 0.35) want *= Math.max(0.42, 1 - bend * 0.55);
  // a light rubber band: never far ahead of you, never hopelessly behind
  const me = along(R, r.i, v.x, v.z), you = R.youAt || 0;
  if (me - you > 70) want *= 0.88; else if (you - me > 90) want *= 1.12;
  // mistakes: a wobble, an overcooked corner
  r.slipT = Math.max(0, r.slipT - dt);
  if (r.slipT <= 0 && world.rng() < dt * 0.035) { r.slipT = 1.1; v.yawRate += (world.rng() - 0.5) * 1.6; }
  if (r.slipT > 0) want *= 0.55;
  const b = blocked(world, v, 5);
  if (b && b.driver !== 'player') want = Math.min(want, Math.max(4, Math.abs(b.speed)));
  driveTo(v, t.x, t.z, want, dt, 3.4, true, 34);
  // stuck: out of your sight, back on the line
  if (Math.abs(v.speed) < 1) r.stuckT = (r.stuckT || 0) + dt; else r.stuckT = 0;
  if (r.stuckT > 3) { r.stuckT = 0; const q = R.path[Math.min(R.path.length - 1, r.i + 1)]; v.x = q[0]; v.z = q[1]; v.yaw = angleTo(v.x, v.z, R.path[Math.min(R.path.length - 1, r.i + 2)][0], R.path[Math.min(R.path.length - 1, r.i + 2)][1]); v.speed = 6; v.slip = 0; }
  // checkpoints and the line
  const cp = R.cps[r.cp];
  if (cp && Math.hypot(cp.x - v.x, cp.z - v.z) < RACE.cp + 4) {
    r.cp++;
    if (r.cp >= R.cps.length) { r.done = true; R.order.push(v.id); }
  }
}

// every step, while a race runs. Returns 'win' | 'lose' | 'fail' | null (still going)
export function stepRace(world, dt) {
  const R = world.race, p = world.player;
  if (!R) return 'fail';
  const v = world.vehicles.find((q) => q.id === R.vid);
  if (R.count > 0) {
    const before = Math.ceil(R.count);
    R.count -= dt;
    if (v) { v.speed = 0; v.x = v.x; }
    if (Math.ceil(R.count) !== before) emit(world, 'raceCount', p.x, p.z, { n: Math.max(0, Math.ceil(R.count)) });
    if (R.count <= 0) emit(world, 'raceGo', p.x, p.z);
    return null;
  }
  R.t += dt;
  if (!v || v.dead || v.burning) return 'fail';
  if (p.inVehicle !== v) { R.outT += dt; if (R.outT > RACE.outOfCar) return 'fail'; } else R.outT = 0;
  const x = v.x, z = v.z;
  const t = pathAhead(R.path, R.pi, x, z, 0);
  R.pi = t.i;
  R.youAt = along(R, R.pi, x, z);
  const cp = R.cps[R.cp];
  if (cp && Math.hypot(cp.x - x, cp.z - z) < RACE.cp) {
    R.cp++;
    emit(world, 'checkpoint', x, z, { n: R.cp - 1, of: R.cps.length - 1 });
    if (R.cp >= R.cps.length) {
      R.done = true;
      R.place = R.order.length + 1;
      return R.place === 1 ? 'win' : 'lose';
    }
  }
  // your place right now
  let ahead = 0;
  for (const c of racerCars(world, R)) {
    if (c.race.done) { ahead++; continue; }
    const a = along(R, c.race.i, c.x, c.z);
    if (c.race.cp > R.cp || (c.race.cp === R.cp && a > R.youAt)) ahead++;
  }
  R.place = ahead + 1;
  return null;
}
export function endRace(world) {
  const R = world.race, p = world.player;
  if (!R) return;
  for (const c of racerCars(world, R)) { c.race = null; c.crewMode = 'cruise'; c.ai = null; }
  world.race = null;
  void p; void wrapAngle; void KX;
}
export const nextCp = (world) => { const R = world.race; return R && R.cps[R.cp] ? R.cps[R.cp] : null; };
